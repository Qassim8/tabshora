import { useState } from "react";
import { useSearchParams } from "react-router";
import { ChevronLeftIcon, ChevronRightIcon, PrinterIcon } from "lucide-react";
import { usePermission } from "@/auth/usePermission";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState } from "@/components/ui/states";
import { ReportOutputSheet } from "@/features/reports/components/ReportOutputSheet";
import {
  useAttendanceDay,
  useSchoolSettings,
  useSectionRegister,
} from "@/hooks/queries";
import { useBranchMode } from "@/hooks/useBranchMode";
import { addDays, monthNameAr, monthRange } from "@/shared/dates";
import type { AttendanceDaySection, SectionRegister } from "@/shared/schemas";
import { MARKS_NOTE, registerTable } from "../lib/registerTable";
import { useMonth } from "../lib/useMonth";
import { AttendanceTabs } from "./AttendanceTabs";
import { RegisterTable } from "./RegisterTable";

/**
 * «كشف الشعبة» (DEC-052): the paper register. A section's students against
 * the month's school days, on screen, on an A4 page on its side, and in Excel.
 */
export function RegisterView() {
  const [params, setParams] = useSearchParams();
  // The sections the caller may see; the last school day has them all.
  const sections = useAttendanceDay(null);
  const choose = (id: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("section", id);
        return next;
      },
      { replace: true },
    );
  return (
    <PageContainer>
      <PageHeader
        title="كشف الشعبة"
        description="حضور طلاب الشعبة في كل أيام الشهر، للطباعة والحفظ."
      />
      <AttendanceTabs current="section" />
      <QueryState
        query={sections}
        isEmpty={(d) => d.sections.length === 0}
        empty={
          <EmptyState
            title="لا شعب فيها طلاب مسجلون"
            description="سجّل الطلاب أولاً من صفحة الطلاب."
          />
        }
      >
        {(d) => {
          const section =
            d.sections.find((s) => s.sectionId === params.get("section")) ??
            d.sections[0];
          return (
            section && (
              <Register
                section={section}
                sections={d.sections}
                onChoose={choose}
              />
            )
          );
        }}
      </QueryState>
    </PageContainer>
  );
}

function Register({
  section,
  sections,
  onChoose,
}: {
  section: AttendanceDaySection;
  sections: readonly AttendanceDaySection[];
  onChoose: (id: string) => void;
}) {
  const { month, setMonth, year } = useMonth();
  const register = useSectionRegister(section.sectionId, month);
  const { single } = useBranchMode();
  const several = new Set(sections.map((s) => s.branchId)).size > 1;
  const mayExport = usePermission("export", "attendance");
  const [printing, setPrinting] = useState(false);
  const { from, to } = monthRange(month);
  const before = addDays(from, -1);
  const after = addDays(to, 1);

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Select value={section.sectionId} onValueChange={onChoose}>
          <SelectTrigger aria-label="الشعبة" className="w-full bg-card sm:w-72">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {sections.map((s) => (
              <SelectItem key={s.sectionId} value={s.sectionId}>
                {s.gradeName} — {s.sectionName}
                {!single && several ? ` (${s.branchName})` : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <nav
          aria-label="اختيار الشهر"
          className="flex items-center gap-3 max-sm:w-full"
        >
          <IconButton
            variant="outline"
            label="الشهر السابق"
            icon={<ChevronRightIcon />}
            disabled={!year || before < year.startDate}
            onClick={() => setMonth(before.slice(0, 7))}
          />
          <span
            aria-live="polite"
            className="min-w-32 text-center font-semibold max-sm:flex-1"
          >
            {monthNameAr(month, true)}
          </span>
          <IconButton
            variant="outline"
            label="الشهر التالي"
            icon={<ChevronLeftIcon />}
            disabled={!year || after > year.endDate}
            onClick={() => setMonth(after.slice(0, 7))}
          />
        </nav>
      </div>
      <QueryState query={register}>
        {(r) => (
          <>
            <PageSection
              title={`${r.gradeName} — ${r.sectionName}`}
              description={`أيام مسجَّلة: ${r.days.filter((d) => d.recorded).length} · عدد الطلاب: ${r.students.length}`}
              actions={
                mayExport && (
                  <Button
                    disabled={r.students.length === 0}
                    onClick={() => setPrinting(true)}
                  >
                    <PrinterIcon aria-hidden />
                    تصدير وطباعة
                  </Button>
                )
              }
            >
              {r.students.length === 0 ? (
                <p className="text-muted-foreground">
                  لا طلاب في هذه الشعبة في هذا الشهر.
                </p>
              ) : (
                <RegisterTable register={r} />
              )}
              <p className="text-small text-muted-foreground">{MARKS_NOTE}</p>
            </PageSection>
            {printing && (
              <Output register={r} onOpenChange={setPrinting} />
            )}
          </>
        )}
      </QueryState>
    </>
  );
}

function Output({
  register: r,
  onOpenChange,
}: {
  register: SectionRegister;
  onOpenChange: (open: boolean) => void;
}) {
  const school = useSchoolSettings();
  const { single } = useBranchMode();
  const title = `كشف حضور ${r.gradeName} — ${r.sectionName}`;
  const { from, to } = monthRange(r.month);
  const schoolName = school.data?.name ?? "";
  return (
    <ReportOutputSheet
      landscape
      title={title}
      fileBase={`كشف-حضور-${r.gradeName}-${r.sectionName}`.replace(/\s+/g, "-")}
      context={{
        schoolName,
        branchLabel: single ? schoolName : r.branchName,
        from,
        to,
        asOf: to < r.today ? to : r.today,
        generatedOn: r.today,
      }}
      tables={[registerTable(r)]}
      whatsappText={[
        `${title} — ${schoolName}`,
        `الشهر: ${monthNameAr(r.month, true)}`,
        `عدد الطلاب: ${r.students.length}`,
      ].join("\n")}
      onOpenChange={onOpenChange}
    />
  );
}
