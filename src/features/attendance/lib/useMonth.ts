import { useSearchParams } from "react-router";
import { useAcademicYears } from "@/hooks/queries";
import { useToday } from "@/hooks/useToday";
import { attendanceMonthOf } from "@/shared/attendance";
import { IsoMonth } from "@/shared/schemas";
import { useAppContext } from "@/stores/appContext";

/**
 * The month of a page, kept in its address (`m`; this month when absent, or
 * the year's nearest one). `year` is null until the years are read.
 */
export function useMonth() {
  const [params, setParams] = useSearchParams();
  const today = useToday();
  const yearId = useAppContext((s) => s.academicYearId);
  const year = useAcademicYears().data?.find((y) => y.id === yearId) ?? null;
  const asked = IsoMonth.safeParse(params.get("m"));
  const inYear =
    asked.success &&
    year !== null &&
    asked.data >= year.startDate.slice(0, 7) &&
    asked.data <= year.endDate.slice(0, 7);
  const month = inYear
    ? asked.data
    : year
      ? attendanceMonthOf(today, year)
      : today.slice(0, 7);
  const setMonth = (m: IsoMonth) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("m", m);
        return next;
      },
      { replace: true },
    );
  return { month, setMonth, year, today };
}
