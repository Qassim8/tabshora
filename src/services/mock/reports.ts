import { validation } from "@/shared/errors";
import { allows, type AccessFilter } from "@/shared/permissions";
import { isModuleEnabled } from "@/shared/modules";
import { periodProblem, type ReportPeriod } from "@/shared/reports";
import {
  discountReport,
  oversightReport,
  periodReport,
} from "@/mocks/ops/reports";
import type { ReportsRepository } from "../contracts";
import type { Kernel } from "./kernel";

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
  };
}
