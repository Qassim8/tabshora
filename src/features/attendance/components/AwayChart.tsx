import { ColumnsChart } from "@/components/charts/ColumnsChart";
import { dayMonthAr, formatDateAr } from "@/shared/dates";
import type { AbsenceReport } from "@/shared/schemas";

/**
 * Who was not in class on time, day by day. The absences themselves, not the
 * rate: between 90 and 100 every day of a rate looks the same.
 */
export function AwayChart({ days }: { days: AbsenceReport["days"] }) {
  return (
    <ColumnsChart
      caption="الغياب والتأخر يوماً بيوم"
      rowHeader="اليوم"
      stacked
      whole
      series={[
        { label: "غائب", color: "var(--chart-2)" },
        { label: "غائب بعذر", color: "var(--chart-3)" },
        { label: "متأخر", color: "var(--chart-4)" },
      ]}
      columns={days.map((d) => ({
        id: d.date,
        label: dayMonthAr(d.date),
        title: formatDateAr(d.date),
        values: [d.counts.absent, d.counts.excused, d.counts.late],
      }))}
      format={(n) => n}
      emptyText={
        days.length === 0
          ? "لا حضور مسجَّل في هذه الأيام."
          : "لا غياب ولا تأخر في هذه الأيام."
      }
    />
  );
}
