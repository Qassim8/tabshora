import { useState } from "react";
import { ArrowLeftRightIcon, LogOutIcon, RotateCcwIcon } from "lucide-react";
import { usePermission } from "@/auth/usePermission";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { Notice } from "@/components/ui/notice";
import { WriteButton } from "@/components/ui/write-button";
import { useQueryScope } from "@/hooks/queries";
import { formatDateAr } from "@/shared/dates";
import type { Id, StudentDetail } from "@/shared/schemas";
import { ReenrollSheet } from "../forms/ReenrollSheet";
import { TransferSheet } from "../forms/TransferSheet";
import { WithdrawSheet } from "../forms/WithdrawSheet";

type Props = { detail: StudentDetail; academicYearId: Id | null };

/** Transfer, withdrawal, re-enrollment buttons on the student profile. */
export function StudentLifecycleActions({ detail, academicYearId }: Props) {
  const { student, enrollments } = detail;
  const scope = useQueryScope();
  const open = enrollments.find(
    (e) => e.academicYearId === academicYearId && e.status === "active",
  );
  const target = open
    ? { branchId: open.branchId, sectionId: open.sectionId }
    : undefined;
  const canMove = usePermission("update", "enrollments", target);
  const canUpdateStudent = usePermission("update", "students", target);
  const here = { branchId: scope.branchId };
  const canCreateHere = usePermission("create", "enrollments", here);
  const canUpdateHere = usePermission("update", "students", here);
  const canReenroll = canCreateHere && canUpdateHere;
  const [sheet, setSheet] = useState<"transfer" | "withdraw" | "reenroll" | null>(
    null,
  );

  const withdrawn = student.status === "withdrawn";
  const why = withdrawn
    ? "الطالب منسحب؛ أعد قيده أولاً"
    : !open
      ? "لا يوجد قيد فعّال في العام الدراسي المحدد"
      : null;

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {canMove && (
          <DisabledReason reason={why}>
            <WriteButton
              variant="outline"
              disabled={why !== null}
              onClick={() => setSheet("transfer")}
            >
              <ArrowLeftRightIcon />
              نقل
            </WriteButton>
          </DisabledReason>
        )}
        {canMove && canUpdateStudent && (
          <DisabledReason reason={why}>
            <WriteButton
              variant="outline"
              disabled={why !== null}
              onClick={() => setSheet("withdraw")}
            >
              <LogOutIcon />
              انسحاب
            </WriteButton>
          </DisabledReason>
        )}
        {withdrawn && canReenroll && (
          <WriteButton needsBranch onClick={() => setSheet("reenroll")}>
            <RotateCcwIcon />
            إعادة قيد
          </WriteButton>
        )}
      </div>
      {open && (
        <>
          <TransferSheet
            student={student}
            enrollment={open}
            open={sheet === "transfer"}
            onOpenChange={(o) => setSheet(o ? "transfer" : null)}
          />
          <WithdrawSheet
            student={student}
            enrollment={open}
            open={sheet === "withdraw"}
            onOpenChange={(o) => setSheet(o ? "withdraw" : null)}
          />
        </>
      )}
      {withdrawn && (
        <ReenrollSheet
          student={student}
          withdrawnOn={lastEndIn(detail, academicYearId)}
          open={sheet === "reenroll"}
          onOpenChange={(o) => setSheet(o ? "reenroll" : null)}
        />
      )}
    </>
  );
}

const lastEndIn = (detail: StudentDetail, yearId: Id | null) =>
  detail.enrollments
    .filter((e) => e.academicYearId === yearId && e.endDate !== null)
    .map((e) => e.endDate as string)
    .sort()
    .at(-1) ?? null;

/** A clear banner on a withdrawn student's profile. */
export function WithdrawnNotice({ detail }: { detail: StudentDetail }) {
  if (detail.student.status !== "withdrawn") return null;
  const last = detail.enrollments.find((e) => e.status === "withdrawn");
  return (
    <Notice tone="warning" title="الطالب منسحب">
      <p>
        {last?.endDate
          ? `آخر يوم: ${formatDateAr(last.endDate)}${last.endReason ? ` — ${last.endReason}` : ""}.`
          : "لا يوجد قيد فعّال."}{" "}
        النقل والانسحاب معطلان. تبقى المستحقات السابقة في المتأخرات.
      </p>
    </Notice>
  );
}
