import {
  canteenReportTotals,
  canteenRights,
  canteenTotals,
  canteenWeekOf,
} from "@/shared/canteen";
import { notFound, validation } from "@/shared/errors";
import { allows } from "@/shared/permissions";
import { inPeriod, periodProblem } from "@/shared/reports";
import type {
  CanteenPurchase,
  CanteenRevenue,
  Id,
  IsoDate,
} from "@/shared/schemas";
import {
  cancelCanteenPurchase,
  cancelCanteenRevenue,
  createCanteenPurchase,
  createCanteenRevenue,
  updateCanteenPurchase,
  updateCanteenRevenue,
} from "@/mocks/ops/canteen";
import { reportBranches } from "@/mocks/ops/reports";
import type { CanteenRepository } from "../contracts";
import type { Kernel } from "./kernel";

/** «المقصف» (DEC-049): its own account, apart from the school's books. */
export function mockCanteen(k: Kernel): CanteenRepository {
  type Row = CanteenRevenue | CanteenPurchase;

  const mayCreate = (branchId: Id) => {
    k.access("create", "canteen");
    k.requireRow("create", "canteen", { branchId }, "الفرع");
  };

  /** The stored row, once the caller may see its branch and do this to it. */
  const reach = <T extends Row>(
    rows: readonly T[],
    id: Id,
    action: "update" | "cancel",
    what: string,
  ): T => {
    const row = rows.find((r) => r.id === id);
    if (!row) throw notFound(what);
    k.access("view", "canteen");
    k.requireRow("view", "canteen", { branchId: row.branchId }, what);
    k.require(action, "canteen", { branchId: row.branchId });
    return row;
  };
  const revenue = (id: Id, action: "update" | "cancel") =>
    reach(k.db().canteenRevenues, id, action, "إيراد اليوم");
  const purchase = (id: Id, action: "update" | "cancel") =>
    reach(k.db().canteenPurchases, id, action, "سجل المشتريات");

  /** The rows of these branches in a period, by day then by entry. */
  const between = (branchId: Id | null, period: { from: IsoDate; to: IsoDate }) => {
    const f = k.access("view", "canteen");
    const db = k.db();
    const branches = reportBranches(
      db,
      branchId,
      (id) => id !== null && allows(f, { branchId: id }),
    );
    const ids = new Set(branches.map((b) => b.id));
    const pick = <T extends Row>(rows: readonly T[]) =>
      rows
        .filter((r) => ids.has(r.branchId) && inPeriod(r.date, period))
        .sort(
          (a, b) =>
            a.date.localeCompare(b.date) ||
            a.createdAt.localeCompare(b.createdAt) ||
            a.id.localeCompare(b.id),
        );
    const revenues = pick(db.canteenRevenues);
    const purchases = pick(db.canteenPurchases);
    return {
      branches,
      revenues,
      purchases,
      totals: canteenTotals({
        currencies: branches.map((b) => b.currency),
        revenues,
        purchases,
      }),
    };
  };

  return {
    week: ({ branchId, date }) =>
      k.run(() => {
        const today = k.today(branchId);
        const week = canteenWeekOf(date ?? today);
        const { branches, revenues, purchases, totals } = between(
          branchId,
          week,
        );
        const { grants } = k.actor();
        const item = <T extends Row>(r: T) => ({
          ...r,
          createdByName:
            k.db().users.find((u) => u.id === r.createdBy)?.fullName ?? "",
          ...canteenRights(r, grants),
        });
        const only = branches.length === 1 ? branches[0] : undefined;
        return {
          ...week,
          today,
          branch: only ? { id: only.id, currency: only.currency } : null,
          revenues: revenues.map(item),
          purchases: purchases.map(item),
          totals,
        };
      }),

    summary: ({ branchId, from, to }) =>
      k.run(() => {
        k.access("view", "canteen");
        const why = periodProblem({ kind: "custom", from, to });
        if (why) throw validation(why);
        return { from, to, totals: between(branchId, { from, to }).totals };
      }),

    report: ({ branchId, from, to, step }) =>
      k.run(() => {
        k.access("view", "canteen");
        const why = periodProblem({ kind: "custom", from, to });
        if (why) throw validation(why);
        const { branches, ...rows } = between(branchId, { from, to });
        const live = <T extends Row>(all: readonly T[]) =>
          all.filter((r) => r.status === "recorded");
        const revenues = live(rows.revenues);
        const purchases = live(rows.purchases);
        return {
          from,
          to,
          today: k.today(branchId),
          step,
          totals: canteenReportTotals({
            step,
            currencies: branches.map((b) => b.currency),
            revenues,
            purchases,
          }),
          purchases:
            step === "month"
              ? []
              : purchases.map((p) => ({
                  id: p.id,
                  branchId: p.branchId,
                  date: p.date,
                  currency: p.currency,
                  amountMinor: p.amountMinor,
                  description: p.description,
                })),
        };
      }),

    createRevenue: (input, key) =>
      k.write("canteen.createRevenue", key, input, () => {
        mayCreate(input.branchId);
        return k.transaction(() =>
          createCanteenRevenue(k.opContext(input.branchId), input),
        );
      }),
    updateRevenue: (id, input, key) =>
      k.write("canteen.updateRevenue", key, { id, input }, () => {
        const row = revenue(id, "update");
        return k.transaction(() =>
          updateCanteenRevenue(k.opContext(row.branchId), row, input),
        );
      }),
    cancelRevenue: (id, input, key) =>
      k.write("canteen.cancelRevenue", key, { id, input }, () => {
        const row = revenue(id, "cancel");
        return k.transaction(() =>
          cancelCanteenRevenue(k.opContext(row.branchId), row, input),
        );
      }),
    createPurchase: (input, key) =>
      k.write("canteen.createPurchase", key, input, () => {
        mayCreate(input.branchId);
        return k.transaction(() =>
          createCanteenPurchase(k.opContext(input.branchId), input),
        );
      }),
    updatePurchase: (id, input, key) =>
      k.write("canteen.updatePurchase", key, { id, input }, () => {
        const row = purchase(id, "update");
        return k.transaction(() =>
          updateCanteenPurchase(k.opContext(row.branchId), row, input),
        );
      }),
    cancelPurchase: (id, input, key) =>
      k.write("canteen.cancelPurchase", key, { id, input }, () => {
        const row = purchase(id, "cancel");
        return k.transaction(() =>
          cancelCanteenPurchase(k.opContext(row.branchId), row, input),
        );
      }),
  };
}
