/**
 * What the receipt screens read (docs/server/02-api.md §7.7): the list with
 * its totals, the figures of the «استلام دفعة» sheet, and one receipt as it
 * was printed with its state now. The public check is in ./public.ts.
 */
import { sql } from "kysely";
import { offeredMethods } from "@/shared/bankak";
import { dayPassed } from "@/shared/expenses";
import { conflict, notFound } from "@/shared/errors";
import { unallocatedCredit } from "@/shared/finance";
import { can } from "@/shared/permissions";
import type {
  Id,
  IsoDate,
  PaymentDraft,
  PaymentListItem,
  PaymentListResult,
  PaymentMethod,
  PaymentStatus,
  ReceiptView,
} from "@/shared/schemas";
import { isPayerNumberSearch } from "@/shared/payerNumber";
import { matchesSearch } from "@/shared/text";
import type { Tx } from "../../db";
import { listAccess, requirePermission, scopeCondition } from "../access";
import { financePolicyOf } from "../fees/common";
import { loadFamilies, summariesOf } from "../fees/families";
import { reachableFamily } from "../fees/read";
import { day, type Ctx } from "../setup/common";
import { todayFor } from "../students/common";
import { onRow, paymentOf, withToken } from "./common";
import { leftOn, nextDueOf, openChargesOf, payrollAllowed } from "./family";
import type { ReceiptKeys } from "./token";

/** Aggregated reads run in one snapshot (04-transactions §0.1). */
const snapshot = <T>(ctx: Ctx, fn: (tx: Tx) => Promise<T>): Promise<T> =>
  ctx.db.transaction().setIsolationLevel("repeatable read").setAccessMode("read only").execute(fn);

/* ---------- the list ---------- */

export type PaymentListParams = {
  branchId: Id | null;
  search?: string;
  status?: PaymentStatus;
  familyAccountId?: Id;
  from?: IsoDate;
  to?: IsoDate;
  method?: PaymentMethod;
  receivedBy?: Id;
  sortBy?: "receivedOn" | "number";
  sortDir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
};

type Row = {
  id: Id;
  number: string | null;
  status: PaymentStatus;
  currency: string;
  receivedOn: string;
  at: Date;
  payerName: string;
  payerNumber: string;
  receivedByName: string | null;
  amountMinor: string;
  refundedMinor: string;
  methods: PaymentMethod[];
};

/**
 * The filters run in SQL, the search on the names in the shared function (the
 * same Arabic normalization as everywhere). The printed copies are read for
 * the page's rows only.
 */
export async function listPayments(ctx: Ctx, params: PaymentListParams): Promise<PaymentListResult> {
  const f = listAccess(ctx.actor, "view", "payments");
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 20;
  return snapshot(ctx, async (tx) => {
    const visible = sql`p.status <> 'draft' and ${scopeCondition(f, { branch: "p.branch_id" })}
      and (${params.branchId}::uuid is null or p.branch_id = ${params.branchId})`;
    const receivers = await sql<{ id: Id; name: string }>`
      select u.id, u.full_name as name from users u
      where u.id in (select p.approved_by from payments p where ${visible})`.execute(tx);
    const found = await sql<Row>`
      select p.id, p.number, p.status, p.currency, p.received_on as "receivedOn", coalesce(p.approved_at, p.created_at) as at,
        g.full_name as "payerName", fa.payer_number as "payerNumber", u.full_name as "receivedByName", l.amount as "amountMinor", l.methods,
        coalesce((select sum(r.amount_minor) from payment_refunds r where r.payment_id = p.id), 0) as "refundedMinor"
      from payments p
        join family_accounts fa on fa.id = p.family_account_id
        join guardians g on g.id = fa.guardian_id
        left join users u on u.id = p.approved_by
        cross join lateral (
          select coalesce(sum(coalesce(x.converted_amount_minor, x.amount_minor)), 0) as amount,
            coalesce(array_agg(x.method order by x.created_at, x.id), '{}') as methods
          from payment_lines x where x.payment_id = p.id) l
      where ${visible}
        and (${params.status ?? null}::text is null or p.status = ${params.status ?? null})
        and (${params.familyAccountId ?? null}::uuid is null or p.family_account_id = ${params.familyAccountId ?? null})
        and (${params.from ?? null}::date is null or p.received_on >= ${params.from ?? null}::date)
        and (${params.to ?? null}::date is null or p.received_on <= ${params.to ?? null}::date)
        and (${params.receivedBy ?? null}::uuid is null or p.approved_by = ${params.receivedBy ?? null})
        and (${params.method ?? null}::text is null or ${params.method ?? null} = any(l.methods))
      order by p.id`.execute(tx);
    const rows = found.rows.filter(
      (r) => matchesSearch(params.search ?? "", r.payerName, r.number) || isPayerNumberSearch(params.search ?? "", r.payerNumber),
    );

    const totals = new Map<string, PaymentListResult["totals"][number]>();
    for (const r of rows) {
      if (r.status === "cancelled") continue;
      const currency = r.currency.trim();
      const t = totals.get(currency) ?? { currency, amountMinor: 0, count: 0 };
      t.amountMinor += Number(r.amountMinor) - Number(r.refundedMinor);
      t.count += 1;
      totals.set(currency, t);
    }

    const dir = (params.sortDir ?? "desc") === "desc" ? -1 : 1;
    const byDate = (a: Row, b: Row) => day(a.receivedOn).localeCompare(day(b.receivedOn)) || a.at.getTime() - b.at.getTime();
    const byNumber = (a: Row, b: Row) => (a.number ?? "").localeCompare(b.number ?? "", "ar");
    const by = params.sortBy === "number" ? byNumber : byDate;
    // «125» is in receipt numbers too: that payer's own come first (DEC-053).
    const theirs = (r: Row) => Number(isPayerNumberSearch(params.search ?? "", r.payerNumber));
    rows.sort((a, b) => theirs(b) - theirs(a) || dir * by(a, b));

    const shown = rows.slice((page - 1) * pageSize, page * pageSize);
    const full = shown.length
      ? await tx.selectFrom("payments").selectAll().where("id", "in", shown.map((r) => r.id)).execute()
      : [];
    const items = shown.map((r): PaymentListItem => {
      const row = full.find((x) => x.id === r.id);
      if (!row) throw new Error("a listed receipt is gone inside its snapshot");
      return {
        ...paymentOf(row),
        payerName: r.payerName,
        payerNumber: r.payerNumber,
        total: { amountMinor: Number(r.amountMinor), currency: r.currency.trim() },
        methods: [...new Set(r.methods)],
        receivedByName: r.receivedByName ?? "—",
        refundedMinor: Number(r.refundedMinor),
      };
    });
    return {
      items,
      total: rows.length,
      page,
      pageSize,
      totals: [...totals.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
      receivers: receivers.rows.sort((a, b) => a.name.localeCompare(b.name, "ar")),
    };
  });
}

/* ---------- the «استلام دفعة» sheet ---------- */

export async function getPaymentDraft(
  ctx: Ctx,
  familyId: Id,
  { academicYearId, branchId }: { academicYearId: Id; branchId: Id },
): Promise<PaymentDraft> {
  requirePermission(ctx.actor, "create", "payments", { branchId });
  const view = listAccess(ctx.actor, "view", "fees");
  return snapshot(ctx, async (tx) => {
    const family = await reachableFamily(tx, familyId, view);
    const today = await todayFor(tx, ctx.now, branchId);
    const policy = await financePolicyOf(tx);
    const summaries = summariesOf(family, today, academicYearId);
    const boxes = await tx.selectFrom("cashboxes").select(["id", "name", "currency", "methods"])
      .where("branchId", "=", branchId).where("archivedAt", "is", null).orderBy("createdAt").orderBy("id").execute();
    const currencies = [...new Set(boxes.map((b) => b.currency.trim()))].sort();
    const options: PaymentDraft["options"] = [];
    for (const currency of currencies) {
      const summary = summaries.find((s) => s.currency === currency);
      options.push({
        currency,
        cashboxes: boxes
          .filter((b) => b.currency.trim() === currency)
          .map((b) => ({ id: b.id, name: b.name, methods: offeredMethods(b.methods as PaymentMethod[]) })),
        remainingMinor: leftOn(await openChargesOf(tx, family, currency)),
        overdueMinor: summary?.hasSchedule ? summary.overdueMinor : 0,
        hasSchedule: summary?.hasSchedule ?? false,
        nextDue: nextDueOf(family, academicYearId, currency, today, today),
        creditMinor: summary?.creditMinor ?? 0,
      });
    }
    const school = await tx.selectFrom("schoolSettings").select("referenceCurrency").executeTakeFirstOrThrow();
    return {
      familyAccountId: family.account.id,
      payerNumber: family.account.payerNumber,
      payerName: family.guardian.fullName,
      payerPhone: family.guardian.phone,
      branchId,
      today,
      options,
      payrollAllowed: payrollAllowed(family, policy.payrollDeductionForAll),
      canBackdate: can(ctx.actor.grants, "backdate", "payments", { branchId }),
      refundPolicy: policy.refundPolicy,
      // Per unit of the school's currency: never offered for another one.
      lastBankakRate: currencies.every((c) => c === school.referenceCurrency.trim()) ? policy.lastBankakRate : null,
    };
  });
}

/* ---------- one receipt ---------- */

/** The frozen copy, and what the caller may do with the receipt now. */
export async function getReceipt(ctx: Ctx, keys: ReceiptKeys, id: Id): Promise<ReceiptView> {
  return snapshot(ctx, async (tx) => {
    const row = await tx.selectFrom("payments").selectAll().where("id", "=", id).executeTakeFirst();
    if (!row) throw notFound("الإيصال");
    onRow(ctx, "view", row.branchId, "الإيصال");
    const payment = await withToken(tx, keys, paymentOf(row));
    if (payment.status === "draft" || !payment.receipt) throw notFound("الإيصال");

    const [family] = await loadFamilies(tx, [payment.familyAccountId]);
    if (!family) throw conflict("تعذر فتح الإيصال: لا يوجد ولي أمر مرتبط به");
    const sums = await sql<{ amount: string; refunded: string }>`
      select (select coalesce(sum(coalesce(l.converted_amount_minor, l.amount_minor)), 0) from payment_lines l where l.payment_id = ${id}) as amount,
        (select coalesce(sum(r.amount_minor), 0) from payment_refunds r where r.payment_id = ${id}) as refunded`.execute(tx);
    const refundedMinor = Number(sums.rows[0]?.refunded ?? 0);
    const heldMinor = Number(sums.rows[0]?.amount ?? 0) - refundedMinor;
    const remainingNowMinor = leftOn(await openChargesOf(tx, family, payment.currency));
    // Cancelling first uses up the payer's credit, then reopens fees.
    const credit = unallocatedCredit(family.money.payments, family.money.allocations).get(payment.currency) ?? 0;
    const policy = await financePolicyOf(tx);
    const may = (action: "cancel" | "cancel_closed" | "refund") => can(ctx.actor.grants, action, "payments", { branchId: payment.branchId });
    return {
      payment,
      refundedMinor,
      payerName: family.guardian.fullName,
      payerPhone: family.guardian.phone,
      payerNumber: family.account.payerNumber,
      remainingNowMinor,
      remainingAfterCancelMinor: remainingNowMinor + Math.max(0, heldMinor - credit),
      heldMinor,
      verifyPath: payment.verificationToken ? `/r/${payment.verificationToken}` : null,
      dayPassed: payment.status === "approved" && dayPassed(payment.receivedOn, await todayFor(tx, ctx.now, payment.branchId)),
      can: {
        cancel: payment.status === "approved" && refundedMinor === 0 && may("cancel"),
        cancelPast: may("cancel_closed"),
        refund: payment.status === "approved" && policy.refundPolicy === "manual" && may("refund"),
      },
    };
  });
}
