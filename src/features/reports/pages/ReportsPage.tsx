import { usePermission } from "@/auth/usePermission";
import { Notice } from "@/components/ui/notice";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { OversightReports } from "../components/OversightReports";
import { PeriodPicker } from "../components/PeriodPicker";
import { PeriodReports } from "../components/PeriodReports";
import { useReportPeriod } from "../hooks/useReportPeriod";

/**
 * «التقارير» (DEC-031): one page that scrolls. The period (this month by
 * default) and the branch of the context bar choose what every report
 * shows; each report has its own «تصدير وطباعة».
 */
export default function ReportsPage() {
  const { picker, range, incomplete } = useReportPeriod();
  const mayOversee = usePermission("view", "oversight");

  return (
    <PageContainer>
      <PageHeader
        title="التقارير"
        description="المحصّل والمستحق والمصروفات للفترة والفرع المحددين."
      />
      <PeriodPicker {...picker} />
      {incomplete && (
        <Notice tone="info">اختر تاريخ البداية والنهاية لعرض التقارير.</Notice>
      )}
      <PeriodReports range={range} />
      {mayOversee && <OversightReports range={range} />}
    </PageContainer>
  );
}
