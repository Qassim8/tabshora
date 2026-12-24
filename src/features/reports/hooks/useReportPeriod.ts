import { useMemo } from "react";
import { useSearchParams } from "react-router";
import { useAcademicYears } from "@/hooks/queries";
import { useToday } from "@/hooks/useToday";
import { periodProblem, reportPeriod, type PeriodKind } from "@/shared/reports";
import { IsoDate } from "@/shared/schemas";
import { useAppContext } from "@/stores/appContext";

const KINDS: readonly PeriodKind[] = ["month", "quarter", "year", "custom"];

/**
 * The period of a page, kept in its address (`p`, `from`, `to`; this month
 * when absent). `picker` is what <PeriodPicker> takes; `range` is null while
 * the dates make no period. A change goes back to the first `page`.
 */
export function useReportPeriod() {
  const [params, setParams] = useSearchParams();
  const today = useToday();
  const years = useAcademicYears();
  const yearId = useAppContext((s) => s.academicYearId);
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
  const range =
    incomplete || periodProblem(period)
      ? null
      : { from: period.from, to: period.to };

  const set = (patch: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v === null) next.delete(k);
          else next.set(k, v);
        }
        next.delete("page");
        return next;
      },
      { replace: true },
    );

  return {
    range,
    incomplete,
    picker: {
      kind,
      period,
      customFrom,
      customTo,
      onKind: (k: PeriodKind) =>
        set({
          p: k === "month" ? null : k,
          // Starting a custom period from the one just viewed.
          ...(k === "custom" && !customFrom
            ? { from: period.from, to: period.to }
            : {}),
        }),
      onCustom: (f: IsoDate | null, t: IsoDate | null) =>
        set({ from: f, to: t }),
    },
  };
}
