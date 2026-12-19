import { useMemo } from "react";
import { useSearchParams } from "react-router";
import { Notice } from "@/components/ui/notice";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { useAcademicYears } from "@/hooks/queries";
import { useToday } from "@/hooks/useToday";
import {
  periodProblem,
  reportPeriod,
  type PeriodKind,
} from "@/shared/reports";
import { IsoDate } from "@/shared/schemas";
import { useAppContext } from "@/stores/appContext";
import { PeriodPicker } from "../components/PeriodPicker";
import { OversightReports } from "../components/OversightReports";
import { PeriodReports } from "../components/PeriodReports";
import { usePermission } from "@/auth/usePermission";

const KINDS: readonly PeriodKind[] = ["month", "quarter", "year", "custom"];

/**
 * «التقارير» (DEC-031): one page that scrolls. The period (this month by
 * default) and the branch of the context bar choose what every report
 * shows; each report has its own «تصدير وطباعة».
 */
export default function ReportsPage() {
  const [params, setParams] = useSearchParams();
  const today = useToday();
  const years = useAcademicYears();
  const yearId = useAppContext((s) => s.academicYearId);
  const mayOversee = usePermission("view", "oversight");
  const academicYear = years.data?.find((y) => y.id === yearId) ?? null;

  const kind = KINDS.find((k) => k === params.get("p")) ?? "month";
  const from = IsoDate.safeParse(params.get("from"));
  const to = IsoDate.safeParse(params.get("to"));
  const customFrom = from.success ? from.data : null;
  const customTo = to.success ? to.data : null;

  const period = useMemo(
    () =>
      reportPeriod(kind, today, {
        academicYear,
        custom:
          customFrom && customTo ? { from: customFrom, to: customTo } : null,
      }),
    [kind, today, academicYear, customFrom, customTo],
  );
  const incomplete = kind === "custom" && (!customFrom || !customTo);
  const problem = incomplete ? "اختر تاريخ البداية والنهاية" : periodProblem(period);
  const range = problem ? null : { from: period.from, to: period.to };

  const set = (patch: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v === null) next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace: true },
    );

  return (
    <PageContainer>
      <PageHeader
        title="التقارير"
        description="المحصّل والمستحق والمصروفات للفترة والفرع المحددين."
      />
      <PeriodPicker
        kind={kind}
        period={period}
        customFrom={customFrom}
        customTo={customTo}
        onKind={(k) =>
          set({
            p: k === "month" ? null : k,
            // Starting a custom period from the one just viewed.
            ...(k === "custom" && !customFrom
              ? { from: period.from, to: period.to }
              : {}),
          })
        }
        onCustom={(f, t) => set({ from: f, to: t })}
      />
      {incomplete && (
        <Notice tone="info">اختر تاريخ البداية والنهاية لعرض التقارير.</Notice>
      )}
      <PeriodReports range={range} />
      {mayOversee && <OversightReports range={range} />}
    </PageContainer>
  );
}
