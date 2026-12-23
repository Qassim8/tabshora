/**
 * Receiving a payment (docs/server/04-transactions.md §1, DEC-024/029/034/039):
 * one transaction under the form's key. Locks, in this order: the key's row,
 * the family, the cashbox (shared), the Bankak number (a unique index), the
 * receipt counter, and the school's row last, only to keep the last Bankak
 * rate. A refusal or a failure at any point leaves nothing, and gives the
 * number back. The rules and messages are the mock's `mocks/ops/payments.ts`.
 */
import crypto from "node:crypto";
import { sql } from "kysely";
import { BANKAK_CURRENCY, cashboxAccepts, normalizeBankakRef, parseBankakRate } from "@/shared/bankak";
import { cashDateBlocker } from "@/shared/cashDay";
import { conflict, notFound, validation } from "@/shared/errors";
import { allocatePayment } from "@/shared/finance";
import { NO_YEAR_FOR_RECEIPT, formatReceiptNumber, receiptYearOf } from "@/shared/receiptNumber";
import {
  CreatePaymentInput,
  type CurrencyCode,
  type Id,
  type IsoDate,
  type Payment,
  type PaymentLine,
  type PaymentMethod,
  type RateSnapshot,
} from "@/shared/schemas";
import type { Tx } from "../../db";
import { lockInOrder } from "../../db/locks";
import { listAccess, requirePermission } from "../access";
import { writeAudit } from "../audit";
import { financePolicyOf } from "../fees/common";
import { loadFamilies, type LoadedFamily } from "../fees/families";
import { lockFamilies } from "../fees/locks";
import { writeAllocations } from "../fees/money";
import { reachableFamily } from "../fees/read";
import { runIdempotent } from "../idempotency";
import { blankToNull, day, decimalText, type Ctx } from "../setup/common";
import { todayFor } from "../students/common";
import { amountOfLines, lineOf, onRow, paymentOf, withToken } from "./common";
import { openChargesOf, payrollAllowed } from "./family";
import { buildReceipt } from "./snapshot";
import { currentKeyVersion, receiptToken, receiptTokenHash, type ReceiptKeys } from "./token";

type Input = ReturnType<typeof CreatePaymentInput.parse>;

const EXCEEDS_NOW = "المبلغ أكبر من المتبقي على ولي الأمر الآن؛ عدّل المبلغ";

/** `POST /payments`. */
export async function createPayment(ctx: Ctx, keys: ReceiptKeys, key: string, raw: unknown): Promise<Payment> {
  const parsed = CreatePaymentInput.safeParse(raw);
  if (!parsed.success) throw validation("راجع بيانات الإيصال", parsed.error.issues);
  const input = parsed.data;
  if (input.idempotencyKey.toLowerCase() !== key) throw validation("مفتاح منع التكرار في الطلب لا يطابق النموذج؛ أعد المحاولة");
  const box = await ctx.db.selectFrom("cashboxes").select("branchId").where("id", "=", input.cashboxId).executeTakeFirst();
  if (!box) throw notFound("الصندوق");
  onRow(ctx, "create", box.branchId, "الصندوق");
  if (input.approve) requirePermission(ctx.actor, "approve", "payments", { branchId: box.branchId });
  const view = listAccess(ctx.actor, "view", "fees");
  await reachableFamily(ctx.db, input.familyAccountId, view);

  const out = await runIdempotent(
    ctx.db,
    { userId: ctx.actor.userId, key, route: "POST /payments", body: input, now: ctx.now },
    async (tx) => ({ status: 201, body: await receive(tx, ctx, keys, input) }),
  );
  return withToken(ctx.db, keys, out.body as Payment);
}

/** `POST /payments/:id/approve`: a saved draft becomes a receipt. */
export async function approvePayment(ctx: Ctx, keys: ReceiptKeys, key: string, id: Id): Promise<Payment> {
  const first = await ctx.db.selectFrom("payments").select(["branchId", "familyAccountId", "cashboxId"]).where("id", "=", id).executeTakeFirst();
  if (!first) throw notFound("الإيصال");
  onRow(ctx, "approve", first.branchId, "الإيصال");
  const out = await runIdempotent(
    ctx.db,
    { userId: ctx.actor.userId, key, route: "POST /payments/:id/approve", body: { id }, now: ctx.now },
    async (tx) => {
      await lockFamilies(tx, [first.familyAccountId]);
      await lockInOrder(tx, { cashboxes: [first.cashboxId], cashboxMode: "share" });
      const row = await tx.selectFrom("payments").selectAll().where("id", "=", id).forUpdate().executeTakeFirstOrThrow();
      if (row.status !== "draft") throw conflict("لا يُعتمد إلا سند في حالة مسودة");
      const lines = (await tx.selectFrom("paymentLines").selectAll().where("paymentId", "=", id).orderBy("createdAt").orderBy("id").execute()).map(lineOf);
      const today = await todayFor(tx, ctx.now, row.branchId);
      const family = await lockedFamily(tx, row.familyAccountId);
      const currency = row.currency.trim();
      let plan: Plan;
      try {
        plan = await planFor(tx, family, currency, amountOfLines(lines));
      } catch {
        throw conflict(EXCEEDS_NOW);
      }
      if (lines.some((l) => l.method === "cash")) await assertCashDateOpen(tx, row.cashboxId, day(row.receivedOn), today);
      return { status: 200, body: await approve(tx, ctx, keys, { draft: paymentOf(row), academicYearId: row.academicYearId, lines, family, plan, today }) };
    },
  );
  return withToken(ctx.db, keys, out.body as Payment);
}

/* ---------- inside the transaction ---------- */

type Plan = ReturnType<typeof allocatePayment>;

/** The family as it is now, under its lock. */
async function lockedFamily(tx: Tx, id: Id): Promise<LoadedFamily> {
  const [family] = await loadFamilies(tx, [id]);
  if (!family) throw notFound("ولي الأمر وأبناؤه");
  return family;
}

async function receive(tx: Tx, ctx: Ctx, keys: ReceiptKeys, input: Input): Promise<Payment> {
  await lockFamilies(tx, [input.familyAccountId]);

  // The key's row is gone after a week; the receipt keeps the key for good.
  // Answered before the date is looked at: midnight may have passed.
  const saved = await tx.selectFrom("payments").selectAll().where("idempotencyKey", "=", input.idempotencyKey).executeTakeFirst();
  if (saved) {
    if (saved.familyAccountId !== input.familyAccountId || saved.createdBy !== ctx.actor.userId)
      throw conflict("مفتاح منع التكرار مستخدم لسند آخر");
    return paymentOf(saved);
  }

  await lockInOrder(tx, { cashboxes: [input.cashboxId], cashboxMode: "share" });
  const box = await tx.selectFrom("cashboxes").selectAll().where("id", "=", input.cashboxId).executeTakeFirstOrThrow();
  const branchId = box.branchId;
  const today = await todayFor(tx, ctx.now, branchId);
  if (input.receivedOn > today) throw validation("لا يُسجَّل إيصال بتاريخ بعد اليوم");
  if (input.receivedOn < today) requirePermission(ctx.actor, "backdate", "payments", { branchId });
  if (box.archivedAt) throw validation("الصندوق غير متاح");
  if (box.currency.trim() !== input.currency) throw validation("عملة الإيصال تختلف عن عملة الصندوق؛ اختر صندوقاً بنفس العملة");
  const accepted = await tx.selectFrom("branchCurrencySettings").select("id")
    .where("branchId", "=", branchId).where("currency", "=", input.currency).where("acceptsPayments", "=", true).executeTakeFirst();
  if (!accepted) throw validation(`العملة ${input.currency} غير مفعّلة للتحصيل في هذا الفرع`);
  if (input.lines.some((l) => l.currency !== input.currency)) throw validation("الدفع بعملة غير عملة الرسوم غير مفعّل بعد");

  const bankakReference = await checkBankak(tx, input.lines);
  for (const l of input.lines) {
    if (!cashboxAccepts(box.methods as PaymentMethod[], l.method)) throw validation("طريقة الدفع غير مقبولة في هذا الصندوق");
    if (l.attachmentId !== null) await assertOwnNotice(tx, ctx, l.attachmentId);
  }
  // Cash cannot land on a closed day (DEC-030); transfers are not counted.
  if (input.lines.some((l) => l.method === "cash")) await assertCashDateOpen(tx, box.id, input.receivedOn, today);

  const family = await lockedFamily(tx, input.familyAccountId);
  const policy = await financePolicyOf(tx);
  if (input.lines.some((l) => l.method === "payroll_deduction") && !payrollAllowed(family, policy.payrollDeductionForAll))
    throw validation("الخصم من الراتب لأبناء الموظفين فقط؛ اختر طريقة دفع أخرى");
  const exchangeRate = await rateSnapshot(tx, input.currency, input.receivedOn);
  // Checked for a draft as well, so a surplus is refused before anything is saved.
  const plan = await planFor(tx, family, input.currency, amountOfLines(input.lines.map((l) => ({ ...l, convertedAmountMinor: null }))));
  const years = (await tx.selectFrom("academicYears").select(["id", "startDate", "endDate"]).execute()).map((y) => ({
    id: y.id, startDate: day(y.startDate), endDate: day(y.endDate),
  }));
  const year = receiptYearOf(years, input.receivedOn);
  if (!year) throw conflict(NO_YEAR_FOR_RECEIPT);

  // The Bankak number is taken here, by its unique index: a second request
  // with the same number waits without holding the receipt counter.
  const row = await tx.insertInto("payments").values({
    id: crypto.randomUUID(),
    status: "draft",
    branchId,
    academicYearId: year.id,
    familyAccountId: family.account.id,
    cashboxId: box.id,
    currency: input.currency,
    exchangeRate: exchangeRate ? JSON.stringify(exchangeRate) : null,
    receivedOn: input.receivedOn,
    notes: blankToNull(input.notes),
    idempotencyKey: input.idempotencyKey,
    bankakReference,
    createdBy: ctx.actor.userId,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  }).returningAll().executeTakeFirstOrThrow();

  const lines: PaymentLine[] = [];
  for (const l of input.lines) {
    const rate = l.foreign ? (parseBankakRate(l.foreign.rate) ?? l.foreign.rate) : null;
    lines.push(lineOf(await tx.insertInto("paymentLines").values({
      paymentId: row.id,
      method: l.method,
      currency: l.currency,
      amountMinor: l.amountMinor,
      reference: l.method === "bankak_sdg" ? bankakReference : blankToNull(l.reference),
      attachmentId: l.attachmentId,
      foreignCurrency: l.foreign?.currency ?? null,
      foreignAmountMinor: l.foreign?.amountMinor ?? null,
      foreignRate: rate,
      createdBy: ctx.actor.userId,
      createdAt: ctx.now,
    }).returningAll().executeTakeFirstOrThrow()));
  }

  const draft = paymentOf(row);
  const entry = { actorId: ctx.actor.userId, entityType: "payment", entityId: row.id, branchId, requestId: ctx.requestId };
  await writeAudit(tx, { ...entry, action: "payment.create", after: auditOf(draft, lines) });
  if (input.receivedOn < today)
    await writeAudit(tx, { ...entry, action: "payment.backdate", before: { today }, after: { receivedOn: input.receivedOn } });

  const payment = input.approve
    ? await approve(tx, ctx, keys, { draft, academicYearId: year.id, lines, family, plan, today })
    : draft;
  await keepBankakRate(tx, lines, policy.lastBankakRate);
  return payment;
}

/**
 * Draft → receipt: the allocations, the printed copy, the number, the public
 * code's digest and one cash row per line. The caller holds the family's lock
 * and planned the allocation under it.
 */
async function approve(
  tx: Tx,
  ctx: Ctx,
  keys: ReceiptKeys,
  a: { draft: Payment; academicYearId: Id; lines: PaymentLine[]; family: LoadedFamily; plan: Plan; today: IsoDate },
): Promise<Payment> {
  const { draft, lines, family, plan } = a;
  const userId = ctx.actor.userId;
  const rows = plan.allocations.map((x) => ({ paymentId: draft.id, chargeId: x.chargeId, amountMinor: x.amountMinor, reversesAllocationId: null }));
  const ids = await writeAllocations(tx, rows.map((r) => ({ ...r, createdBy: userId, createdAt: ctx.now })));

  // The figures printed are those with this payment in.
  const paid: LoadedFamily = {
    ...family,
    money: {
      payments: [...family.money.payments, { id: draft.id, currency: draft.currency, receivedOn: draft.receivedOn, heldMinor: amountOfLines(lines) }],
      allocations: [
        ...family.money.allocations,
        ...rows.map((r, i) => ({ ...r, id: ids[i] ?? "", createdAt: ctx.now.toISOString(), receivedOn: draft.receivedOn })),
      ],
    },
  };
  // Held until the number is written, so the code in it cannot change meanwhile (DEC-045).
  const y = await tx.selectFrom("academicYears").select(["id", "name", "startDate", "endDate"]).where("id", "=", a.academicYearId).forKeyShare().executeTakeFirstOrThrow();
  const year = { id: y.id, name: y.name, startDate: day(y.startDate), endDate: day(y.endDate) };
  const receipt = await buildReceipt(tx, { payment: draft, lines, family: paid, year, receivedById: userId, today: a.today });

  // DEC-039: one counter per (branch, school year); its row is locked until the end.
  const branch = await tx.selectFrom("branches").select("code").where("id", "=", draft.branchId).forKeyShare().executeTakeFirstOrThrow();
  const counter = await tx.insertInto("receiptCounters")
    .values({ branchId: draft.branchId, academicYearId: year.id, lastValue: 1 })
    .onConflict((oc) => oc.columns(["branchId", "academicYearId"]).doUpdateSet({ lastValue: sql`receipt_counters.last_value + 1` }))
    .returning("lastValue").executeTakeFirstOrThrow();
  const version = currentKeyVersion(keys);
  const row = await tx.updateTable("payments").set({
    status: "approved",
    number: formatReceiptNumber(branch.code, year, counter.lastValue),
    sequenceNo: counter.lastValue,
    receipt: JSON.stringify(receipt),
    verificationTokenHash: receiptTokenHash(receiptToken(keys, draft.id, version)),
    verificationKeyVersion: version,
    approvedBy: userId,
    approvedAt: ctx.now,
    updatedAt: ctx.now,
  }).where("id", "=", draft.id).returningAll().executeTakeFirstOrThrow();

  await tx.insertInto("cashMovements").values(lines.map((l) => ({
    cashboxId: draft.cashboxId,
    branchId: draft.branchId,
    direction: "in",
    kind: "payment",
    method: l.method,
    amountMinor: l.amountMinor,
    currency: l.currency,
    sourceType: "payment",
    sourceId: draft.id,
    occurredOn: draft.receivedOn,
    createdBy: userId,
    createdAt: ctx.now,
  }))).execute();

  const payment = paymentOf(row);
  await writeAudit(tx, {
    actorId: userId,
    action: "payment.approve",
    entityType: "payment",
    entityId: draft.id,
    branchId: draft.branchId,
    before: { status: draft.status },
    after: { ...auditOf(payment, lines), allocations: plan.allocations, creditMinor: plan.creditMinor },
    requestId: ctx.requestId,
  });
  return payment;
}

/** What the log keeps: never the public code; the printed copy is on the receipt itself. */
function auditOf(p: Payment, lines: readonly PaymentLine[]) {
  return {
    id: p.id,
    number: p.number,
    status: p.status,
    familyAccountId: p.familyAccountId,
    cashboxId: p.cashboxId,
    currency: p.currency,
    amountMinor: amountOfLines(lines),
    receivedOn: p.receivedOn,
    notes: p.notes,
    lines: lines.map((l) => ({ method: l.method, amountMinor: l.amountMinor, reference: l.reference, attachmentId: l.attachmentId, foreign: l.foreign })),
  };
}

/* ---------- the rules ---------- */

/** The automatic allocation; a surplus only under family_credit (DEC-044). */
async function planFor(tx: Tx, family: LoadedFamily, currency: CurrencyCode, amountMinor: number): Promise<Plan> {
  const allowCredit = (await financePolicyOf(tx)).refundPolicy === "family_credit";
  const open = await openChargesOf(tx, family, currency);
  try {
    return allocatePayment(amountMinor, open, { allowCredit });
  } catch (e) {
    throw validation(e instanceof Error ? e.message : "تعذّر احتساب الدفعة على الرسوم");
  }
}

/** Bankak's own rules (DEC-034); the normalized operation number, or null without Bankak. */
async function checkBankak(tx: Tx, lines: Input["lines"]): Promise<string | null> {
  if (lines.some((l) => l.method !== "bankak_sdg" && l.foreign !== null)) throw validation("المبلغ بالجنيه لتحويل بنكك فقط");
  const l = lines.find((x) => x.method === "bankak_sdg");
  if (!l) return null;
  if (lines.length > 1) throw validation("تحويل بنكك يُستلم وحده؛ سجّل الباقي في إيصال آخر");
  if (l.foreign === null || l.foreign.currency !== BANKAK_CURRENCY) throw validation("اكتب المبلغ بالجنيه وسعر التحويل");
  if (parseBankakRate(l.foreign.rate) === null) throw validation("سعر التحويل غير صالح؛ اكتب عدداً أكبر من صفر");
  const reference = normalizeBankakRef(l.reference ?? "");
  if (reference === "") throw validation("اكتب رقم عملية بنكك");
  if (!/^[0-9A-Z]+$/.test(reference)) throw validation("رقم عملية بنكك أرقام وحروف إنجليزية فقط؛ راجع الرقم");
  // Across the whole school, whatever the caller sees. Two at once: the index decides.
  const taken = await tx.selectFrom("payments").select("number")
    .where("bankakReference", "=", reference).where("status", "<>", "cancelled").executeTakeFirst();
  if (taken)
    throw conflict(`رقم عملية بنكك هذا مسجَّل في الإيصال ${taken.number ?? "(مسودة)"}؛ تأكد أن التحويل لم يُسجَّل من قبل`);
  return reference;
}

/** The transfer's picture: one this user uploaded, so nobody attaches another's file to read it. */
async function assertOwnNotice(tx: Tx, ctx: Ctx, attachmentId: Id): Promise<void> {
  const a = await tx.selectFrom("attachments").select("createdBy").where("id", "=", attachmentId).executeTakeFirst();
  if (a?.createdBy !== ctx.actor.userId) throw validation("صورة الإشعار غير موجودة؛ أرفقها من جديد");
}

/** The user's words for a closed day; the trigger on the ledger is the last guard. */
async function assertCashDateOpen(tx: Tx, cashboxId: Id, date: IsoDate, today: IsoDate): Promise<void> {
  const last = await tx.selectFrom("cashDayClosings").select(["date", "carriedMinor"])
    .where("cashboxId", "=", cashboxId).where("reopenedAt", "is", null).orderBy("date", "desc").limit(1).executeTakeFirst();
  const why = cashDateBlocker(date, today, last ? [{ date: day(last.date), carriedMinor: Number(last.carriedMinor), reopenedAt: null }] : []);
  if (why) throw validation(why);
}

/** The rate to the school's reference currency on the receipt's date, copied on the receipt; null in that currency. */
async function rateSnapshot(tx: Tx, currency: CurrencyCode, date: IsoDate): Promise<RateSnapshot | null> {
  const school = await tx.selectFrom("schoolSettings").select("referenceCurrency").executeTakeFirstOrThrow();
  const ref = school.referenceCurrency.trim();
  if (currency === ref) return null;
  const r = await tx.selectFrom("exchangeRates").selectAll()
    .where(sql<boolean>`effective_from <= ${date}::date`)
    .where((eb) => eb.or([
      eb.and([eb("baseCurrency", "=", currency), eb("quoteCurrency", "=", ref)]),
      eb.and([eb("baseCurrency", "=", ref), eb("quoteCurrency", "=", currency)]),
    ]))
    .orderBy("effectiveFrom", "desc").orderBy("createdAt", "desc").orderBy("id").limit(1).executeTakeFirst();
  if (!r) throw validation(`لا يوجد سعر تحويل صالح بين ${currency} و ${ref}`);
  return {
    exchangeRateId: r.id,
    baseCurrency: r.baseCurrency.trim(),
    quoteCurrency: r.quoteCurrency.trim(),
    rate: decimalText(String(r.rate)),
    effectiveFrom: day(r.effectiveFrom),
  };
}

/** «آخر سعر بنكك» for the next form: that field alone, so an owner saving the policies meanwhile loses nothing. */
async function keepBankakRate(tx: Tx, lines: readonly PaymentLine[], known: string | null): Promise<void> {
  const rate = lines.find((l) => l.foreign !== null)?.foreign?.rate;
  if (!rate || rate === known) return;
  await sql`update school_settings set finance_policy = jsonb_set(finance_policy, '{lastBankakRate}', to_jsonb(${rate}::text))`.execute(tx);
}
