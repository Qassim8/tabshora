import type { HomeBranchCash, OwnerHome } from "@/shared/schemas";
import { validation } from "@/shared/errors";
import { allows, can, type AccessFilter } from "@/shared/permissions";
import { isModuleEnabled } from "@/shared/modules";
import { addDays } from "@/shared/dates";
import { daysToClose, liveClosings, openingOf } from "@/shared/cashDay";
import {
  ledgerTotals,
  periodProblem,
  reportPeriod,
  type ReportPeriod,
} from "@/shared/reports";
import {
  discountReport,
  dueFacts,
  ledgerOfBranches,
  oversightEvents,
  oversightReport,
  periodReport,
  reportBranches,
} from "@/mocks/ops/reports";
import { closingsOf, movementsOf } from "@/mocks/ops/cash";
import type { ReportsRepository } from "../contracts";
import type { Kernel } from "./kernel";

/** Last N days whose closing differences the owner's home counts. */
const RECENT_DAYS = 30;
/** The home lists this many oversight events. */
const HOME_EVENTS = 5;

export function mockReports(k: Kernel): ReportsRepository {
  const checked = (from: string, to: string): ReportPeriod => {
    const p: ReportPeriod = { kind: "custom", from, to };
    const why = periodProblem(p);
    if (why) throw validation(why);
    return p;
  };
  const visibleOf = (f: AccessFilter) => (branchId: string | null) =>
    branchId !== null && allows(f, { branchId });

  return {
    periodReport: ({ branchId, from, to }) =>
      k.run(() => {
        const f = k.access("view", "reports");
        const period = checked(from, to);
        return periodReport(k.db(), {
          period,
          branchId,
          today: k.today(branchId),
          visible: visibleOf(f),
          withExpenses: isModuleEnabled(k.db().school.enabledModules, "cash"),
        });
      }),

    discounts: ({ branchId, from, to, userId }) =>
      k.run(() => {
        const f = k.access("view", "oversight");
        const period = checked(from, to);
        return discountReport(k.db(), {
          period,
          branchId,
          userId,
          today: k.today(branchId),
          visible: visibleOf(f),
        });
      }),

    oversight: ({ branchId, from, to, userId }) =>
      k.run(() => {
        const f = k.access("view", "oversight");
        const period = checked(from, to);
        return oversightReport(k.db(), {
          period,
          branchId,
          userId,
          today: k.today(branchId),
          visible: visibleOf(f),
        });
      }),

    ownerHome: ({ branchId }) =>
      k.run((): OwnerHome => {
        const f = k.access("view", "reports");
        const db = k.db();
        const visible = visibleOf(f);
        const today = k.today(branchId);
        const month = reportPeriod("month", today);
        const branches = reportBranches(db, branchId, visible);
        const movements = ledgerOfBranches(db, branches);
        const monthLedger = ledgerTotals(movements, month);
        const dayLedger = ledgerTotals(movements, { from: today, to: today });
        const facts = dueFacts(db, month, today, branches);

        const currencies = [...new Set(branches.map((b) => b.currency))].sort();
        const collection = currencies.map((currency) => {
          const mine = branches.filter((b) => b.currency === currency);
          const sum = (
            ledger: typeof dayLedger,
            key: "collectedMinor",
          ): number =>
            mine.reduce(
              (s, b) => s + (ledger.get(`${b.id}|${currency}`)?.[key] ?? 0),
              0,
            );
          const own = facts.filter((x) => x.currency === currency);
          return {
            currency,
            collectedTodayMinor: sum(dayLedger, "collectedMinor"),
            collectedMonthMinor: sum(monthLedger, "collectedMinor"),
            dueMonthMinor: own.reduce((s, x) => s + x.dueMinor, 0),
            arrearsMinor: own.reduce((s, x) => s + x.arrearsMinor, 0),
          };
        });

        const cashOn = isModuleEnabled(db.school.enabledModules, "cash");
        const since = addDays(today, -RECENT_DAYS);
        const cash: HomeBranchCash[] = cashOn
          ? db.cashboxes
              .filter(
                (c) =>
                  c.archivedAt === null && branches.some((b) => b.id === c.branchId),
              )
              .map((c) => {
                const branchToday = k.today(c.branchId);
                const closings = closingsOf(db, c.id);
                const live = liveClosings(closings);
                const last = live.at(-1) ?? null;
                return {
                  branchId: c.branchId,
                  branchName:
                    db.branches.find((b) => b.id === c.branchId)?.name ?? "",
                  cashboxId: c.id,
                  currency: c.currency,
                  expectedMinor: openingOf(
                    addDays(branchToday, 1),
                    movementsOf(db, c.id),
                    closings,
                  ),
                  unclosedDays: daysToClose(
                    branchToday,
                    movementsOf(db, c.id),
                    closings,
                  ).filter((d) => d < branchToday),
                  todayClosed: live.some((x) => x.date === branchToday),
                  lastDifferenceMinor: last?.differenceMinor ?? 0,
                  lastDifferenceDate: last?.date ?? null,
                  recentDifferences: live.filter(
                    (x) => x.date >= since && x.differenceMinor !== 0,
                  ).length,
                };
              })
          : [];

        const mayOversee = can(k.actor().grants, "view", "oversight");
        const events = mayOversee
          ? oversightEvents(db, {
              period: null,
              branchId,
              userId: null,
              visible: visibleOf(k.access("view", "oversight")),
              limit: HOME_EVENTS,
            })
          : [];
        return { today, collection, cash, events };
      }),
  };
}
