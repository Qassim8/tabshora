/**
 * The finance writes of B2-4 (docs/server/02-api.md §7.7, 04-transactions
 * §8, §10, §11): the fees step, discounts and their suggestions, cancelling a
 * charge, the payment dates, the opening balance, changing the payer and the
 * withdrawal waiver. Each one is a transaction under an Idempotency-Key that
 * locks the family before reading its figures (§0.2), then settles it (§0.6).
 * The rules and the messages are the mock's `mocks/ops/family.ts`.
 */
import { conflict, forbidden, notFound, validation } from "@/shared/errors";
import {
  balanceOfCharge,
  discountTarget,
  familyNetPaid,
  netOfCharge,
  validateChargeCancellation,
} from "@/shared/finance";
import { siblingPositionText } from "@/shared/labels";
import {
  AddDiscountInput,
  CancelChargeInput,
  ChangePayerInput,
  DiscountSuggestionInput,
  OpeningBalanceInput,
  SaveScheduleInput,
  StudentFeesInput,
  type Charge,
  type ChargeAdjustment,
  type Id,
  type PaymentSchedule,
  type PermissionAction,
  type Resource,
} from "@/shared/schemas";
import { can } from "@/shared/permissions";
import { sql } from "kysely";
import type { Db, Tx } from "../../db";
import { listAccess } from "../access";
import { writeAudit } from "../audit";
import { runIdempotent } from "../idempotency";
import { parse, type Ctx } from "../setup/common";
import { ensureFamilyAccount, todayFor } from "../students/common";
import {
  assertMayGrantDiscount,
  branchCurrencyOf,
  chargeOf,
  familyLedger,
  financePolicyOf,
  presetOf,
  scheduleOf,
} from "./common";
import { familyAlerts, childFeeCharges, loadFamilies, sees, type Alert } from "./families";
import { pushDiscount, saveSchedule, setStudentFees, type DiscountSpec } from "./family";
import { applyWithdrawalWaiver, settleFamily } from "./settle";

/**
 * A row fetched by id: forbidden without the permission at all, not found
 * when it is outside the caller's scope (02-api §4).
 */
function onRow(ctx: Ctx, action: PermissionAction, resource: Resource, branchId: Id | null | undefined, what: string): void {
  listAccess(ctx.actor, action, resource);
  if (!can(ctx.actor.grants, action, resource, { branchId: branchId ?? undefined })) throw notFound(what);
}

async function run<T>(ctx: Ctx, key: string, route: string, body: unknown, status: number, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const out = await runIdempotent(ctx.db, { userId: ctx.actor.userId, key, route, body, now: ctx.now }, async (tx) => ({
    status,
    body: (await fn(tx)) ?? null,
  }));
  return out.body as T;
}

/** The lock of every money operation (04-transactions §0.2), ids ascending. */
async function lockFamilies(tx: Tx, ids: readonly Id[]): Promise<void> {
  for (const id of [...new Set(ids)].sort())
    await tx.selectFrom("familyAccounts").select("id").where("id", "=", id).forUpdate().execute();
}

async function chargeRow(q: Db | Tx, id: Id): Promise<Charge> {
  const r = await q.selectFrom("charges").selectAll().where("id", "=", id).executeTakeFirst();
  if (!r) throw notFound("نوع الرسوم");
  return chargeOf(r);
}

/** The family, when the caller may `action` on fees in one of its branches. */
async function familyFor(ctx: Ctx, q: Db | Tx, id: Id, action: "update" | "view") {
  const f = listAccess(ctx.actor, action, "fees");
  const [family] = await loadFamilies(ctx, q, [id]);
  if (!family || !sees(f, family)) throw notFound("ولي الأمر وأبناؤه");
  return family;
}

/* ---------- the fees step ---------- */

/** `PUT /students/:id/fees`. */
export async function saveStudentFees(ctx: Ctx, key: string, studentId: Id, raw: unknown): Promise<{ familyAccountId: Id }> {
  const input = parse(StudentFeesInput, raw);
  if (input.studentId !== studentId) throw validation("الطالب في الطلب لا يطابق المسار");
  const enr = await ctx.db.selectFrom("enrollments").select("branchId").where("id", "=", input.enrollmentId).executeTakeFirst();
  if (!enr) throw notFound("تسجيل الطالب");
  onRow(ctx, "update", "fees", enr.branchId, "تسجيل الطالب");
  return run(ctx, key, "PUT /students/:id/fees", input, 200, async (tx) => {
    const { familyAccountId } = await setStudentFees(tx, ctx, input);
    return { familyAccountId };
  });
}

/* ---------- discounts ---------- */

/** The discount on one charge; what was paid above the new net moves to the siblings. */
async function discountCharge(tx: Tx, ctx: Ctx, chargeId: Id, spec: DiscountSpec): Promise<ChargeAdjustment> {
  await assertMayGrantDiscount(tx, ctx);
  const first = await chargeRow(tx, chargeId);
  await lockFamilies(tx, [first.familyAccountId]);
  const charge = await chargeRow(tx, chargeId);
  const row = await pushDiscount(tx, ctx, charge, spec);
  await settleFamily(tx, ctx, charge.familyAccountId, charge.currency);
  await writeAudit(tx, {
    actorId: ctx.actor.userId,
    action: "charge.adjust",
    entityType: "charge",
    entityId: charge.id,
    branchId: charge.branchId,
    after: row,
    reason: row.reason,
    requestId: ctx.requestId,
  });
  return row;
}

export async function addDiscount(ctx: Ctx, key: string, raw: unknown): Promise<ChargeAdjustment> {
  const parsed = AddDiscountInput.safeParse(raw);
  if (!parsed.success) throw validation("بيانات الخصم غير صالحة", parsed.error.issues);
  const input = parsed.data;
  const charge = await chargeRow(ctx.db, input.chargeId);
  onRow(ctx, "update", "fees", charge.branchId, "نوع الرسوم");
  return run(ctx, key, "POST /discounts", input, 201, (tx) => discountCharge(tx, ctx, input.chargeId, input));
}

/** The open alert the input names, and the charge its discount goes on. */
async function openAlert(tx: Db | Tx, input: DiscountSuggestionInput): Promise<{ alert: Alert; target: Charge }> {
  const family = await tx.selectFrom("familyAccounts").select("guardianId").where("id", "=", input.familyAccountId).executeTakeFirst();
  if (!family) throw notFound("ولي الأمر وأبناؤه");
  const alert = (await familyAlerts(tx, input.familyAccountId, family.guardianId, input.academicYearId)).find(
    (a) => a.studentId === input.studentId && a.presetId === input.presetId,
  );
  if (!alert) throw conflict("لم يعد هذا الاقتراح قائماً");
  const charges = await childFeeCharges(tx, input.familyAccountId, input.studentId, input.academicYearId);
  const kinds = new Map(
    (await tx.selectFrom("feeItems").select(["id", "kind"]).execute()).map((f) => [f.id, f.kind]),
  );
  const target = discountTarget(charges.map((c) => ({ ...c, kind: kinds.get(c.feeItemId ?? "") ?? c.kind, charge: c })))?.charge;
  if (!target) throw notFound("رسوم الطالب لهذا العام");
  return { alert, target };
}

export async function applySuggestedDiscount(ctx: Ctx, key: string, raw: unknown): Promise<ChargeAdjustment> {
  const input = parse(DiscountSuggestionInput, raw);
  listAccess(ctx.actor, "update", "fees");
  return run(ctx, key, "POST /discount-suggestions/apply", input, 201, async (tx) => {
    await lockFamilies(tx, [input.familyAccountId]);
    const { alert, target } = await openAlert(tx, input);
    onRow(ctx, "update", "fees", target.branchId, "نوع الرسوم");
    const r = await tx.selectFrom("discountPresets").selectAll().where("id", "=", input.presetId).executeTakeFirst();
    if (!r) throw notFound("الخصم الجاهز");
    const preset = presetOf(r);
    const orderBy = (await financePolicyOf(tx)).siblingOrderBy;
    return discountCharge(tx, ctx, target.id, {
      kind: preset.kind,
      inputMode: preset.type,
      amountMinor: preset.type === "amount" ? preset.value : null,
      percent: preset.type === "percent" ? preset.value : null,
      presetId: preset.id,
      reason: `${preset.name} (${siblingPositionText(alert.order, orderBy)})`,
    });
  });
}

/** Remember that the user ignored this suggestion for this child and year. */
export async function dismissSuggestedDiscount(ctx: Ctx, key: string, raw: unknown): Promise<void> {
  const input = parse(DiscountSuggestionInput, raw);
  listAccess(ctx.actor, "update", "fees");
  await run(ctx, key, "POST /discount-suggestions/dismiss", input, 200, async (tx) => {
    await assertMayGrantDiscount(tx, ctx);
    await lockFamilies(tx, [input.familyAccountId]);
    const { target } = await openAlert(tx, input);
    onRow(ctx, "update", "fees", target.branchId, "نوع الرسوم");
    const row = await tx
      .insertInto("discountSuggestionDismissals")
      .values({ ...input, createdBy: ctx.actor.userId, createdAt: ctx.now, updatedAt: ctx.now })
      .returning("id")
      .executeTakeFirstOrThrow();
    await writeAudit(tx, {
      actorId: ctx.actor.userId,
      action: "discount_suggestion.dismiss",
      entityType: "family_account",
      entityId: input.familyAccountId,
      branchId: target.branchId,
      after: { id: row.id, ...input },
      requestId: ctx.requestId,
    });
  });
}

/* ---------- cancelling a charge ---------- */

export async function cancelCharge(ctx: Ctx, key: string, chargeId: Id, raw: unknown): Promise<Charge> {
  const parsed = CancelChargeInput.safeParse(raw);
  if (!parsed.success) throw validation("سبب الإلغاء مطلوب");
  const { reason } = parsed.data;
  const found = await chargeRow(ctx.db, chargeId);
  onRow(ctx, "cancel", "fees", found.branchId, "نوع الرسوم");
  return run(ctx, key, "POST /charges/:id/cancel", { chargeId, reason }, 200, async (tx) => {
    await lockFamilies(tx, [found.familyAccountId]);
    const charge = await chargeRow(tx, chargeId);
    const ledger = await familyLedger(ctx, tx, charge.familyAccountId);
    const family = familyNetPaid(ledger, charge.currency);
    try {
      validateChargeCancellation({
        chargeNetMinor: netOfCharge(charge, ledger.adjustments),
        familyNetMinor: family.netMinor,
        familyPaidMinor: family.paidMinor,
        refundPolicy: (await financePolicyOf(tx)).refundPolicy,
        alreadyCancelled: charge.lifecycle === "cancelled",
      });
    } catch (e) {
      throw conflict(e instanceof Error ? e.message : "لا يمكن إلغاء هذه الرسوم");
    }
    const updated = chargeOf(
      await tx
        .updateTable("charges")
        .set({ lifecycle: "cancelled", cancelReason: reason, cancelledBy: ctx.actor.userId, cancelledAt: ctx.now, updatedAt: ctx.now })
        .where("id", "=", chargeId)
        .returningAll()
        .executeTakeFirstOrThrow(),
    );
    await settleFamily(tx, ctx, charge.familyAccountId, charge.currency);
    await writeAudit(tx, {
      actorId: ctx.actor.userId,
      action: "charge.cancel",
      entityType: "charge",
      entityId: charge.id,
      branchId: charge.branchId,
      before: charge,
      after: updated,
      reason,
      requestId: ctx.requestId,
    });
    return updated;
  });
}

/* ---------- payment dates ---------- */

/** `PUT /schedules`: replaces the family's dates of a year and currency. */
export async function savePaymentDates(ctx: Ctx, key: string, raw: unknown): Promise<PaymentSchedule> {
  const parsed = SaveScheduleInput.safeParse(raw);
  if (!parsed.success) throw validation("راجع مواعيد الدفع", parsed.error.issues);
  const input = parsed.data;
  await familyFor(ctx, ctx.db, input.familyAccountId, "update");
  return run(ctx, key, "PUT /schedules", input, 200, async (tx) => {
    await lockFamilies(tx, [input.familyAccountId]);
    await saveSchedule(tx, ctx, input.familyAccountId, input.academicYearId, input.currency, input.lines);
    const row = await scheduleOf(tx, input.familyAccountId, input.academicYearId, input.currency);
    if (!row) throw notFound("مواعيد الدفع");
    return row;
  });
}

/* ---------- opening balance ---------- */

export async function addOpeningBalance(ctx: Ctx, key: string, raw: unknown): Promise<Charge> {
  const parsed = OpeningBalanceInput.safeParse(raw);
  if (!parsed.success) throw validation("بيانات الرصيد الافتتاحي غير صالحة", parsed.error.issues);
  const input = parsed.data;
  if (!can(ctx.actor.grants, "update", "fees", { branchId: input.branchId })) throw forbidden();
  await familyFor(ctx, ctx.db, input.familyAccountId, "update");
  return run(ctx, key, "POST /opening-balances", input, 201, async (tx) => {
    await lockFamilies(tx, [input.familyAccountId]);
    const year = await tx.selectFrom("academicYears").select("id").where("isCurrent", "=", true).where("archivedAt", "is", null).executeTakeFirst();
    if (!year) throw validation("لا يوجد عام دراسي حالي");
    if (!(await financePolicyOf(tx)).allowOpeningBalance) throw forbidden("السياسة الحالية لا تسمح بإدخال رصيد افتتاحي");
    const branch = await tx.selectFrom("branches").select("id").where("id", "=", input.branchId).executeTakeFirst();
    if (!branch) throw notFound("الفرع");
    const charge = chargeOf(
      await tx
        .insertInto("charges")
        .values({
          familyAccountId: input.familyAccountId,
          studentId: null,
          enrollmentId: null,
          academicYearId: year.id,
          branchId: input.branchId,
          feeItemId: null,
          kind: "opening_balance",
          description: input.description,
          amountMinor: input.amountMinor,
          currency: await branchCurrencyOf(tx, input.branchId),
          chargedOn: await todayFor(tx, ctx.now, input.branchId),
          lifecycle: "active",
          createdBy: ctx.actor.userId,
          createdAt: ctx.now,
          updatedAt: ctx.now,
        })
        .returningAll()
        .executeTakeFirstOrThrow(),
    );
    await settleFamily(tx, ctx, input.familyAccountId, charge.currency);
    await writeAudit(tx, {
      actorId: ctx.actor.userId,
      action: "family.opening_balance",
      entityType: "family_account",
      entityId: input.familyAccountId,
      branchId: input.branchId,
      after: charge,
      requestId: ctx.requestId,
    });
    return charge;
  });
}

/* ---------- changing the payer ---------- */

/**
 * The new payer takes over what is left of the student's charges: each old
 * charge gets a `payer_transfer` adjustment for it and the new family a copy
 * with that amount. What was paid stays where it is.
 */
export async function changePayer(ctx: Ctx, key: string, studentId: Id, raw: unknown): Promise<void> {
  const parsed = ChangePayerInput.safeParse(raw);
  if (!parsed.success) throw validation("بيانات تغيير الدافع غير صالحة", parsed.error.issues);
  const { guardianId, reason } = parsed.data;
  const current = await sql<{ branchId: Id }>`
    select branch_id as "branchId" from enrollments where student_id = ${studentId}
    order by (status = 'active') desc, start_date desc limit 1`.execute(ctx.db);
  const branchId = current.rows[0]?.branchId ?? null;
  onRow(ctx, "update", "students", branchId, "الطالب");
  onRow(ctx, "update", "guardians", branchId, "الطالب");
  onRow(ctx, "update", "fees", branchId, "الطالب");

  await run(ctx, key, "POST /students/:id/payer-change", { studentId, guardianId, reason }, 200, async (tx) => {
    const student = await tx.selectFrom("students").select("id").where("id", "=", studentId).forUpdate().executeTakeFirst();
    if (!student) throw notFound("الطالب");
    const links = await tx.selectFrom("studentGuardians").select(["id", "guardianId", "isPayer"]).where("studentId", "=", studentId).execute();
    const target = links.find((l) => l.guardianId === guardianId);
    if (!target) throw notFound("ربط ولي الأمر");
    const previous = links.find((l) => l.isPayer);
    if (previous?.id === target.id) return;

    const oldFamily = previous
      ? await tx.selectFrom("familyAccounts").select("id").where("guardianId", "=", previous.guardianId).executeTakeFirst()
      : undefined;
    const newFamilyId = await ensureFamilyAccount(tx, ctx, guardianId);
    await lockFamilies(tx, [newFamilyId, ...(oldFamily ? [oldFamily.id] : [])]);

    const ledger = oldFamily ? await familyLedger(ctx, tx, oldFamily.id) : null;
    const unpaid = (ledger?.charges ?? [])
      .filter((c) => c.studentId === studentId && c.lifecycle === "active")
      .map((c) => ({ charge: c, remaining: balanceOfCharge(c, ledger!.adjustments, ledger!.allocations) }))
      .filter((x) => x.remaining > 0);

    const moved: Id[] = [];
    for (const { charge, remaining } of unpaid) {
      await tx
        .insertInto("chargeAdjustments")
        .values({
          chargeId: charge.id,
          kind: "payer_transfer",
          amountMinor: -remaining,
          inputMode: "amount",
          percent: null,
          presetId: null,
          reason: `نقل إلى حساب أسرة أخرى: ${reason}`,
          approvedBy: ctx.actor.userId,
          createdBy: ctx.actor.userId,
          createdAt: ctx.now,
        })
        .execute();
      const copy = await tx
        .insertInto("charges")
        .values({
          familyAccountId: newFamilyId,
          studentId: charge.studentId,
          enrollmentId: charge.enrollmentId,
          academicYearId: charge.academicYearId,
          branchId: charge.branchId,
          feeItemId: charge.feeItemId,
          kind: charge.kind,
          description: `${charge.description} (منقول)`,
          amountMinor: remaining,
          currency: charge.currency,
          chargedOn: charge.chargedOn,
          lifecycle: "active",
          movedFromChargeId: charge.id,
          createdBy: ctx.actor.userId,
          createdAt: ctx.now,
          updatedAt: ctx.now,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      moved.push(copy.id);
    }
    // One payer per student is a unique index: the old flag goes first.
    if (previous) await tx.updateTable("studentGuardians").set({ isPayer: false, updatedAt: ctx.now }).where("id", "=", previous.id).execute();
    await tx.updateTable("studentGuardians").set({ isPayer: true, updatedAt: ctx.now }).where("id", "=", target.id).execute();
    for (const currency of new Set(unpaid.map((u) => u.charge.currency))) await settleFamily(tx, ctx, newFamilyId, currency);
    await writeAudit(tx, {
      actorId: ctx.actor.userId,
      action: "student.payer_change",
      entityType: "student",
      entityId: studentId,
      branchId,
      before: { payerGuardianId: previous?.guardianId ?? null },
      after: {
        payerGuardianId: guardianId,
        familyAccountId: newFamilyId,
        movedChargeIds: moved,
        movedFromChargeIds: unpaid.map((u) => u.charge.id),
      },
      reason,
      requestId: ctx.requestId,
    });
  });
}

/* ---------- the withdrawal waiver, applied later ---------- */

export async function waiveWithdrawn(ctx: Ctx, key: string, enrollmentId: Id): Promise<void> {
  const enr = await ctx.db.selectFrom("enrollments").selectAll().where("id", "=", enrollmentId).executeTakeFirst();
  if (!enr) throw notFound("تسجيل الطالب");
  onRow(ctx, "cancel", "fees", enr.branchId, "تسجيل الطالب");
  await run(ctx, key, "POST /enrollments/:id/withdrawal-waiver", { enrollmentId }, 200, async (tx) => {
    // Every family holding one of the child's charges, ids ascending (§9).
    const families = await sql<{ id: Id; currency: string }>`
      select distinct family_account_id as id, currency from charges
      where student_id = ${enr.studentId} and academic_year_id = ${enr.academicYearId}`.execute(tx);
    await lockFamilies(tx, families.rows.map((r) => r.id));
    const row = await tx.selectFrom("enrollments").selectAll().where("id", "=", enrollmentId).forUpdate().executeTakeFirstOrThrow();
    if (row.status !== "withdrawn") throw validation("الطالب ليس منسحباً");
    if ((await financePolicyOf(tx)).withdrawalPolicy !== "waive_unpaid")
      throw validation("سياسة الانسحاب الحالية تُبقي المتبقي على ولي الأمر الدافع");
    const { waived } = await applyWithdrawalWaiver(tx, ctx, {
      id: row.id,
      studentId: row.studentId,
      academicYearId: row.academicYearId,
      branchId: row.branchId,
    });
    if (waived.length === 0) throw validation("لا متبقي لإعفائه");
    for (const f of families.rows) await settleFamily(tx, ctx, f.id, f.currency.trim());
  });
}
