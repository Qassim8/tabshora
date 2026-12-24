import { useState } from "react";
import { PrinterIcon } from "lucide-react";
import { usePermission } from "@/auth/usePermission";
import { Button } from "@/components/ui/button";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import { PeriodPicker } from "@/features/reports/components/PeriodPicker";
import { ReportOutputSheet } from "@/features/reports/components/ReportOutputSheet";
import { ReportTableView } from "@/features/reports/components/ReportTableView";
import { useReportPeriod } from "@/features/reports/hooks/useReportPeriod";
import {
  useAbsences,
  useBranches,
  useQueryScope,
  useSchoolSettings,
} from "@/hooks/queries";
import { useBranchMode } from "@/hooks/useBranchMode";
import { formatDateAr } from "@/shared/dates";
import { asOfOf } from "@/shared/reports";
import type { IsoDate } from "@/shared/schemas";
import { absenceTables } from "../lib/attendanceTables";
import { AttendanceFigures } from "./AttendanceFigures";
import { AttendanceTabs } from "./AttendanceTabs";
import { AwayChart } from "./AwayChart";

const TITLE = "سجل الغياب";

/** «سجل الغياب» (DEC-051): who is away most in a period, then its days. */
export function AbsencesView() {
  const { range, incomplete, picker } = useReportPeriod();
  return (
    <PageContainer>
      <PageHeader
        title={TITLE}
        description="من تكرر غيابه أو تأخره، ونسبة الحضور يوماً بيوم."
      />
      <AttendanceTabs current="report" />
      <PeriodPicker {...picker} />
      {range ? (
        <Report range={range} />
      ) : (
        incomplete && (
          <p className="text-muted-foreground">اختر تاريخ البداية والنهاية.</p>
        )
      )}
    </PageContainer>
  );
}

function Report({ range }: { range: { from: IsoDate; to: IsoDate } }) {
  const report = useAbsences(range);
  const school = useSchoolSettings();
  const branches = useBranches();
  const { single } = useBranchMode();
  const { branchId } = useQueryScope();
  const mayExport = usePermission("export", "attendance");
  const mayOpen = usePermission("view", "students");
  const [printing, setPrinting] = useState(false);

  return (
    <QueryState query={report}>
      {(r) => {
        const branch =
          !single && new Set(r.students.map((s) => s.branchId)).size > 1;
        const { students, days } = absenceTables(r, { branch, links: mayOpen });
        const context = {
          schoolName: school.data?.name ?? "",
          branchLabel: single
            ? (school.data?.name ?? "")
            : branchId === null
              ? "كل الفروع"
              : (branches.data?.find((b) => b.id === branchId)?.name ?? ""),
          from: r.from,
          to: r.to,
          asOf: asOfOf({ kind: "custom", from: r.from, to: r.to }, r.today),
          generatedOn: r.today,
        };
        return (
          <>
            <AttendanceFigures
              label="أرقام الفترة"
              counts={r.counts}
              unit={`أيام مسجَّلة: ${r.days.length}، والسجلات`}
            />
            <PageSection title="الغياب والتأخر">
              <AwayChart days={r.days} />
            </PageSection>
            <PageSection
              title={students.title}
              actions={
                mayExport && (
                  <Button
                    variant="outline"
                    disabled={!school.data || r.days.length === 0}
                    onClick={() => setPrinting(true)}
                  >
                    <PrinterIcon aria-hidden />
                    تصدير وطباعة
                  </Button>
                )
              }
            >
              <ReportTableView
                table={{ ...students, title: "" }}
                emptyText="لا غياب ولا تأخر مسجَّل في هذه الفترة."
              />
            </PageSection>
            <PageSection title={days.title}>
              <ReportTableView
                table={{ ...days, title: "" }}
                emptyText="لا حضور مسجَّل في هذه الفترة."
              />
            </PageSection>
            {printing && (
              <ReportOutputSheet
                title={`${TITLE}: ${formatDateAr(r.from)} – ${formatDateAr(r.to)}`}
                fileBase="سجل-الغياب"
                context={context}
                tables={[students, days]}
                whatsappText={[
                  `${TITLE} — ${context.schoolName}`,
                  `من ${formatDateAr(r.from)} إلى ${formatDateAr(r.to)}`,
                  `نسبة الحضور: ${r.rate ?? 0}%`,
                  `غائب: ${r.counts.absent}`,
                  `غائب بعذر: ${r.counts.excused}`,
                  `متأخر: ${r.counts.late}`,
                ].join("\n")}
                onOpenChange={setPrinting}
              />
            )}
          </>
        );
      }}
    </QueryState>
  );
}
