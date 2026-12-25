import { useState } from "react";
import { Link } from "react-router";
import { MessageCircleIcon, SettingsIcon } from "lucide-react";
import { toast } from "sonner";
import { usePermission } from "@/auth/usePermission";
import { Button } from "@/components/ui/button";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import { EmptyState } from "@/components/ui/states";
import {
  useAbsenceFollowUp,
  useQueryScope,
  useRecordAbsenceNotice,
  useSchoolSettings,
} from "@/hooks/queries";
import { useBranchMode } from "@/hooks/useBranchMode";
import { formatDateAr, relativeTimeAr } from "@/shared/dates";
import { absenceMessage } from "@/shared/messages";
import { whatsappUrl } from "@/shared/phone";
import type { AttendancePolicy, FollowUpRow } from "@/shared/schemas";
import { AttendanceTabs } from "./AttendanceTabs";
import { FollowUpSettings } from "./FollowUpSettings";

/**
 * «متابعة الغياب» (DEC-052): who was away without an excuse as many days as the
 * school allows, and one press to tell the guardian on WhatsApp.
 */
export function FollowUpView() {
  const list = useAbsenceFollowUp();
  const maySet = usePermission("update", "school_settings");
  const [setting, setSetting] = useState(false);
  return (
    <PageContainer>
      <PageHeader
        title="متابعة الغياب"
        description="الطلاب الذين تكرر غيابهم بلا عذر، لإبلاغ أولياء أمورهم."
        actions={
          maySet &&
          list.data && (
            <Button variant="outline" onClick={() => setSetting(true)}>
              <SettingsIcon aria-hidden />
              إعدادات المتابعة
            </Button>
          )
        }
      />
      <AttendanceTabs current="follow" />
      <QueryState query={list}>
        {(d) => {
          const waiting = d.rows.filter((r) => !r.notified);
          const told = d.rows.filter((r) => r.notified);
          return (
            <>
              <p className="text-body text-muted-foreground">
                أيام الغياب بلا عذر: {d.policy.absenceLimit} أو أكثر، من{" "}
                {formatDateAr(d.from)} حتى اليوم.
              </p>
              {d.rows.length === 0 ? (
                <EmptyState
                  title="لا أحد يحتاج متابعة"
                  description="يظهر هنا كل طالب يبلغ غيابه بلا عذر هذا العدد من الأيام."
                />
              ) : (
                <>
                  <PageSection title={`يحتاج متابعة: ${waiting.length}`}>
                    <Rows
                      rows={waiting}
                      policy={d.policy}
                      emptyText="أُبلغ أولياء أمور الجميع بعد آخر غياب."
                    />
                  </PageSection>
                  {told.length > 0 && (
                    <PageSection
                      title={`أُبلغ ولي الأمر: ${told.length}`}
                      description="يعود الطالب إلى القائمة الأولى إن غاب بلا عذر بعد الإبلاغ."
                    >
                      <Rows rows={told} policy={d.policy} />
                    </PageSection>
                  )}
                </>
              )}
              {setting && (
                <FollowUpSettings
                  policy={d.policy}
                  onOpenChange={setSetting}
                />
              )}
            </>
          );
        }}
      </QueryState>
    </PageContainer>
  );
}

function Rows({
  rows,
  policy,
  emptyText,
}: {
  rows: readonly FollowUpRow[];
  policy: AttendancePolicy;
  emptyText?: string;
}) {
  if (rows.length === 0)
    return <p className="text-muted-foreground">{emptyText}</p>;
  return (
    <ul className="grid divide-y">
      {rows.map((r) => (
        <Row key={r.studentId} row={r} policy={policy} />
      ))}
    </ul>
  );
}

function Row({ row: r, policy }: { row: FollowUpRow; policy: AttendancePolicy }) {
  const mayOpen = usePermission("view", "students");
  const { single } = useBranchMode();
  const { academicYearId } = useQueryScope();
  const school = useSchoolSettings().data;
  const record = useRecordAbsenceNotice();
  const url =
    r.guardian && school
      ? whatsappUrl(
          r.guardian.phone,
          absenceMessage(
            policy.message,
            {
              guardianName: r.guardian.fullName,
              studentName: r.fullName,
              absentDays: r.counts.absent,
              lastAbsence: r.lastAbsence,
            },
            school.name,
          ),
        )
      : null;

  const notify = () => {
    if (!url || !academicYearId) return;
    // Open first (a pop-up blocker only allows it inside the tap), then log.
    const opened = window.open(url, "_blank");
    if (!opened) {
      toast.error("لم يُفتح واتساب. اسمح للموقع بفتح النوافذ ثم اضغط من جديد.");
      return;
    }
    opened.opener = null;
    record.mutate(
      {
        input: { studentId: r.studentId, academicYearId },
        key: crypto.randomUUID(),
      },
      {
        onError: () =>
          toast.error("فُتح واتساب لكن تعذّر تسجيل الإبلاغ. حاول مرة أخرى."),
      },
    );
  };

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4 first:pt-0 last:pb-0">
      <div className="grid min-w-0 flex-1 basis-64 gap-1">
        <p className="font-medium">
          {mayOpen ? (
            <Link
              to={`/students/${r.studentId}?tab=attendance`}
              className="text-primary underline-offset-4 hover:underline"
            >
              {r.fullName}
            </Link>
          ) : (
            r.fullName
          )}
        </p>
        <p className="text-small text-muted-foreground">
          {r.gradeName} — {r.sectionName}
          {!single && ` (${r.branchName})`}
          {r.guardian && ` · ولي الأمر: ${r.guardian.fullName}`}
        </p>
        <p className="text-small text-muted-foreground">
          {r.lastNoticeAt
            ? `آخر إبلاغ: ${relativeTimeAr(r.lastNoticeAt)}${r.lastNoticeByName ? ` — ${r.lastNoticeByName}` : ""}`
            : "آخر إبلاغ: لم يُرسل بعد"}
        </p>
      </div>
      <div className="grid gap-0.5 text-small">
        <span className="text-body font-semibold">
          غائب بلا عذر: {r.counts.absent}
        </span>
        <span className="text-muted-foreground">
          آخر غياب: {formatDateAr(r.lastAbsence)}
        </span>
      </div>
      {r.canNotify && (
        <Button
          variant={r.notified ? "outline" : "primary"}
          className="max-sm:w-full"
          aria-label={`إبلاغ ولي أمر ${r.fullName} عبر واتساب`}
          title={url ? undefined : "لا يوجد رقم هاتف صالح"}
          disabled={!url || record.isPending}
          onClick={notify}
        >
          <MessageCircleIcon aria-hidden />
          إبلاغ عبر واتساب
        </Button>
      )}
    </li>
  );
}
