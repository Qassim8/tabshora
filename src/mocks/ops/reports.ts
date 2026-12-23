/**
 * Report read models over the mock tables (DEC-031): collected against due,
 * expenses, the cash-basis net, discounts and oversight events. Read only:
 * nothing here writes. Callers pass which branches the user may see.
 */
import type {
  CashMovement,
  Charge,
  DiscountReport,
  DiscountRow,
  Id,
  IsoDate,
  OversightEvent,
  OversightReport,
  PeriodReport,
} from "@/shared/schemas";
import { chargeTotals, liveAdjustments } from "@/shared/finance";
import {
  CASH_NET_NOTE,
  REPORTED_DISCOUNT_KINDS,
  arrearsAt,
  asOfOf,
  cashNetRows,
  classifyAudit,
  collectionRows,
  discountPercentOf,
  dueInPeriod,
  expenseBreakdown,
  groupTotals,
  inPeriod,
  ledgerTotals,
  netTotalsByCurrency,
  oversightKindLabels,
  totalsByCurrency,
  type BranchRef,
  type DueFact,
  type OversightKind,
  type ReportPeriod,
} from "@/shared/reports";
import { effectiveTimezone, formatDateAr, today as todayIn } from "@/shared/dates";
import { adjustmentKindLabels } from "@/shared/labels";
import type { MockDb } from "../types";
import { categoryOfExpense } from "./cash";
import { datedAllocations, paymentAmountMinor } from "./family";
import { branchCurrency } from "./queries";

/** The note under the net (kept here so the service and the UI say the same). */
export { CASH_NET_NOTE };

type Period = Pick<ReportPeriod, "from" | "to">;
type Visible = (branchId: Id | null) => boolean;

/** The branches a report covers: visible, not archived, and the one picked. */
export function reportBranches(
  db: MockDb,
  branchId: Id | null,
  visible: Visible,
): BranchRef[] {
  return db.branches
    .filter(
      (b) =>
        b.archivedAt === null &&
        visible(b.id) &&
        (branchId === null || b.id === branchId),
    )
    .map((b) => ({
      id: b.id,
      name: b.name,
      currency: branchCurrency(db, b.id),
    }));
}

const guardianName = (db: MockDb, familyId: Id) => {
  const f = db.familyAccounts.find((x) => x.id === familyId);
  return db.guardians.find((g) => g.id === f?.guardianId)?.fullName ?? "";
};

/** The date, in the branch's (or the school's) zone, of a stored instant. */
export function localDate(
  db: MockDb,
  branchId: Id | null,
  at: string,
): IsoDate {
  const branch = branchId ? db.branches.find((b) => b.id === branchId) : null;
  return todayIn(effectiveTimezone(db.school, branch), new Date(at));
}

/* ---------- due and arrears ---------- */

/**
 * One fact per family schedule (a year and a currency): what it asks for in
 * the period and its cumulative arrears at `asOf`. A family belongs to the
 * branch holding most of that year's net fees (the lowest id on a tie), since
 * a schedule has no branch of its own.
 */
export function dueFacts(
  db: MockDb,
  period: Period,
  asOf: IsoDate,
  branches: readonly BranchRef[],
): DueFact[] {
  const wanted = new Set(branches.map((b) => b.id));
  const allocations = datedAllocations(db);
  const allocsByCharge = new Map<Id, typeof allocations>();
  for (const a of allocations)
    allocsByCharge.set(a.chargeId, [...(allocsByCharge.get(a.chargeId) ?? []), a]);
  const adjustmentsByCharge = new Map<Id, typeof db.chargeAdjustments>();
  for (const a of db.chargeAdjustments)
    adjustmentsByCharge.set(a.chargeId, [
      ...(adjustmentsByCharge.get(a.chargeId) ?? []),
      a,
    ]);

  const facts: DueFact[] = [];
  for (const schedule of db.paymentSchedules) {
    if (schedule.lines.length === 0) continue;
    const group = db.charges.filter(
      (c: Charge) =>
        c.familyAccountId === schedule.familyAccountId &&
        c.academicYearId === schedule.academicYearId &&
        c.currency === schedule.currency &&
        c.lifecycle === "active",
    );
    if (group.length === 0) continue;
    const adjustments = group.flatMap((c) => adjustmentsByCharge.get(c.id) ?? []);
    const dated = group.flatMap((c) => allocsByCharge.get(c.id) ?? []);
    const [totals] = chargeTotals(group, adjustments, dated);
    if (!totals) continue;

    const netByBranch = new Map<Id, number>();
    for (const c of group) {
      const own = chargeTotals([c], adjustments, []);
      netByBranch.set(c.branchId, (netByBranch.get(c.branchId) ?? 0) + (own[0]?.netMinor ?? 0));
    }
    const [branchId] = [...netByBranch].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    )[0] ?? [null];
    if (!branchId || !wanted.has(branchId)) continue;

    const paidUpTo = dated
      .filter((a) => a.receivedOn === undefined || a.receivedOn <= asOf)
      .reduce((s, a) => s + a.amountMinor, 0);
    facts.push({
      branchId,
      currency: schedule.currency,
      dueMinor: dueInPeriod(schedule.lines, totals.netMinor, period),
      arrearsMinor: arrearsAt(schedule.lines, totals.netMinor, paidUpTo, asOf),
    });
  }
  return facts;
}

/* ---------- the three financial reports ---------- */

export const ledgerOfBranches = (
  db: MockDb,
  branches: readonly BranchRef[],
): CashMovement[] => {
  const ids = new Set(branches.map((b) => b.id));
  return db.cashMovements.filter((m) => ids.has(m.branchId));
};

export function periodReport(
  db: MockDb,
  input: {
    period: Period;
    branchId: Id | null;
    today: IsoDate;
    visible: Visible;
    /** Expenses belong to the cash module. */
    withExpenses: boolean;
  },
): PeriodReport {
  const { period, branchId, today, visible } = input;
  const branches = reportBranches(db, branchId, visible);
  const asOf = asOfOf({ kind: "custom", ...period }, today);
  const movements = ledgerOfBranches(db, branches);
  const ledger = ledgerTotals(movements, period);
  const rows = collectionRows(
    branches,
    dueFacts(db, period, asOf, branches),
    ledger,
  );
  const net = cashNetRows(branches, ledger);
  return {
    context: {
      schoolName: db.school.name,
      branchLabel:
        branchId === null
          ? "كل الفروع"
          : (branches[0]?.name ?? "كل الفروع"),
      from: period.from,
      to: period.to,
      asOf,
      generatedOn: today,
    },
    collection: { rows, totals: totalsByCurrency(rows) },
    expenses: input.withExpenses
      ? expenseBreakdown(movements, period, categoryOfExpense(db))
      : [],
    net: {
      rows: input.withExpenses
        ? net
        : net.map((r) => ({ ...r, spentMinor: 0, netMinor: r.collectedMinor })),
      totals: netTotalsByCurrency(net),
    },
  };
}

/* ---------- discounts ---------- */

export function discountReport(
  db: MockDb,
  input: {
    period: Period;
    branchId: Id | null;
    userId: Id | null;
    today: IsoDate;
    visible: Visible;
  },
): DiscountReport {
  const { period, branchId, userId, today, visible } = input;
  const branches = reportBranches(db, branchId, visible);
  const wanted = new Set(branches.map((b) => b.id));
  const kinds = new Set<string>(REPORTED_DISCOUNT_KINDS);
  const rows: DiscountRow[] = [];
  // A cancelled discount was given back: not in the report (DEC-044).
  for (const adj of liveAdjustments(db.chargeAdjustments)) {
    if (adj.amountMinor >= 0 || !kinds.has(adj.kind)) continue;
    const charge = db.charges.find((c) => c.id === adj.chargeId);
    if (!charge || !wanted.has(charge.branchId)) continue;
    const date = localDate(db, charge.branchId, adj.createdAt);
    if (!inPeriod(date, period)) continue;
    const student = charge.studentId
      ? db.students.find((s) => s.id === charge.studentId)
      : undefined;
    const amountMinor = -adj.amountMinor;
    rows.push({
      adjustmentId: adj.id,
      date,
      branchId: charge.branchId,
      familyAccountId: charge.familyAccountId,
      payerName: guardianName(db, charge.familyAccountId),
      studentId: charge.studentId,
      studentName: student?.fullName ?? "",
      kind: adj.kind,
      amountMinor,
      currency: charge.currency,
      percentOfFees: discountPercentOf(amountMinor, charge.amountMinor),
      fromPreset: adj.presetId !== null,
      grantedById: adj.createdBy,
      grantedByName:
        db.users.find((u) => u.id === adj.createdBy)?.fullName ?? "",
      reason: adj.reason,
    });
  }
  rows.sort((a, b) => b.date.localeCompare(a.date) || b.amountMinor - a.amountMinor);
  // The people filter lists everyone who granted one in the period, so a
  // choice never empties its own list.
  const people = [
    ...new Map(rows.map((r) => [r.grantedById, r.grantedByName])),
  ].map(([id, fullName]) => ({ id, fullName }));
  if (userId !== null) {
    const mine = rows.filter((r) => r.grantedById === userId);
    rows.length = 0;
    rows.push(...mine);
  }
  return {
    context: {
      schoolName: db.school.name,
      branchLabel:
        branchId === null ? "كل الفروع" : (branches[0]?.name ?? "كل الفروع"),
      from: period.from,
      to: period.to,
      asOf: asOfOf({ kind: "custom", ...period }, today),
      generatedOn: today,
    },
    people,
    rows,
    byGrantor: groupTotals(rows, (r) => ({
      key: r.grantedById,
      label: r.grantedByName,
    })),
    byKind: groupTotals(rows, (r) => ({
      key: r.kind,
      label: adjustmentKindLabels[r.kind],
    })),
  };
}

/* ---------- oversight events ---------- */

function eventOf(
  db: MockDb,
  log: MockDb["auditLogs"][number],
  kind: OversightKind,
  afterClosing: boolean,
): OversightEvent {
  const branchName =
    db.branches.find((b) => b.id === log.branchId)?.name ?? "";
  const actorName = db.users.find((u) => u.id === log.actorId)?.fullName ?? "";
  const base = {
    id: log.id,
    kind,
    afterClosing,
    at: log.at,
    date: localDate(db, log.branchId, log.at),
    actorId: log.actorId,
    actorName,
    branchId: log.branchId,
    branchName,
    reason: log.reason,
  };
  const noLink = {
    familyAccountId: null,
    paymentId: null,
    cashboxId: null,
    date: null,
  };

  if (log.entityType === "payment") {
    const p = db.payments.find((x) => x.id === log.entityId);
    const refund = (log.after?.refund ?? null) as { amountMinor?: number } | null;
    const amountMinor =
      kind === "refund" && typeof refund?.amountMinor === "number"
        ? refund.amountMinor
        : p
          ? paymentAmountMinor(db, p.id)
          : null;
    const payer = p ? guardianName(db, p.familyAccountId) : "";
    return {
      ...base,
      title: `إيصال رقم ${p?.number ?? ""}${payer ? ` — ${payer}` : ""}`,
      currency: p?.currency ?? null,
      amountMinor,
      link: {
        ...noLink,
        familyAccountId: p?.familyAccountId ?? null,
        paymentId: p?.id ?? null,
      },
    };
  }
  if (log.entityType === "expense") {
    const e = db.expenses.find((x) => x.id === log.entityId);
    return {
      ...base,
      title: `مصروف: ${e?.description ?? ""}`,
      currency: e?.currency ?? null,
      amountMinor: e?.amountMinor ?? null,
      link: {
        ...noLink,
        cashboxId: e?.cashboxId ?? null,
        date: e?.date ?? null,
      },
    };
  }
  // A cash day: its closing, reopened or with a difference.
  const closing = db.cashDayClosings.find((c) => c.id === log.entityId);
  const diff =
    kind === "cash_shortage" || kind === "cash_surplus"
      ? Math.abs(closing?.differenceMinor ?? 0)
      : null;
  return {
    ...base,
    title: `يوم ${closing ? formatDateAr(closing.date) : ""}`,
    currency: closing?.currency ?? null,
    amountMinor: diff,
    link: {
      ...noLink,
      cashboxId: closing?.cashboxId ?? null,
      date: closing?.date ?? null,
    },
  };
}

/** Oversight events from the audit log, newest first. */
export function oversightEvents(
  db: MockDb,
  input: {
    period: Period | null;
    branchId: Id | null;
    userId: Id | null;
    visible: Visible;
    limit?: number;
  },
): OversightEvent[] {
  const out: OversightEvent[] = [];
  for (const log of db.auditLogs) {
    const facts = classifyAudit(log);
    if (!facts) continue;
    if (log.branchId === null || !input.visible(log.branchId)) continue;
    if (input.branchId !== null && log.branchId !== input.branchId) continue;
    if (input.userId !== null && log.actorId !== input.userId) continue;
    if (input.period && !inPeriod(localDate(db, log.branchId, log.at), input.period))
      continue;
    out.push(eventOf(db, log, facts.kind, facts.afterClosing));
  }
  out.sort((a, b) => b.at.localeCompare(a.at));
  return input.limit ? out.slice(0, input.limit) : out;
}

export function oversightReport(
  db: MockDb,
  input: {
    period: Period;
    branchId: Id | null;
    userId: Id | null;
    today: IsoDate;
    visible: Visible;
  },
): OversightReport {
  const branches = reportBranches(db, input.branchId, input.visible);
  const all = oversightEvents(db, { ...input, userId: null });
  const people = [
    ...new Map(all.map((e) => [e.actorId, e.actorName])),
  ].map(([id, fullName]) => ({ id, fullName }));
  const events =
    input.userId === null ? all : all.filter((e) => e.actorId === input.userId);
  const counts = (Object.keys(oversightKindLabels) as OversightKind[])
    .map((kind) => ({
      kind,
      count: events.filter((e) => e.kind === kind).length,
    }))
    .filter((c) => c.count > 0);
  return {
    context: {
      schoolName: db.school.name,
      branchLabel:
        input.branchId === null
          ? "كل الفروع"
          : (branches[0]?.name ?? "كل الفروع"),
      from: input.period.from,
      to: input.period.to,
      asOf: asOfOf({ kind: "custom", ...input.period }, input.today),
      generatedOn: input.today,
    },
    people,
    events,
    counts,
  };
}
