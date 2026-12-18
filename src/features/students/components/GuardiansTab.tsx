import { useState } from "react";
import { Link } from "react-router";
import { BanknoteIcon, Trash2Icon, UserPlusIcon } from "lucide-react";
import { toast } from "sonner";
import { usePermission } from "@/auth/usePermission";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { EmptyState } from "@/components/ui/states";
import { IconButton } from "@/components/ui/icon-button";
import { PhoneText } from "@/components/ui/phone-text";
import { WriteButton } from "@/components/ui/write-button";
import { useUnlinkGuardian } from "@/hooks/queries";
import { guardianRelationLabels } from "@/shared/labels";
import type { StudentDetail } from "@/shared/schemas";
import { AddGuardianSheet } from "../forms/AddGuardianSheet";
import { ChangePayerSheet } from "../forms/ChangePayerSheet";
import { PersonAvatar } from "./PersonAvatar";

type Entry = StudentDetail["guardians"][number];

/** Guardians of the student, each with their other children as links. */
export function GuardiansTab({ detail }: { detail: StudentDetail }) {
  const { student, guardians } = detail;
  const canEdit = usePermission("update", "guardians");
  const [adding, setAdding] = useState(false);
  const [changingPayer, setChangingPayer] = useState(false);
  const [removing, setRemoving] = useState<Entry | null>(null);
  const unlink = useUnlinkGuardian();

  const removeBlock = (g: Entry): string | null =>
    g.link.isPayer
      ? "هذا هو الدافع للرسوم: غيّر الدافع أولاً"
      : guardians.length === 1
        ? "يجب أن يبقى للطالب ولي أمر واحد على الأقل"
        : null;

  return (
    <div className="grid gap-4">
      {canEdit && (
        <div className="flex flex-wrap justify-end gap-2">
          {guardians.length > 1 && (
            <WriteButton
              variant="outline"
              onClick={() => setChangingPayer(true)}
            >
              <BanknoteIcon />
              تغيير الدافع
            </WriteButton>
          )}
          <WriteButton variant="outline" onClick={() => setAdding(true)}>
            <UserPlusIcon />
            ربط ولي أمر
          </WriteButton>
        </div>
      )}

      {guardians.length === 0 ? (
        <EmptyState
          title="لا يوجد ولي أمر مرتبط بهذا الطالب"
          description="اربط ولي أمر ليظهر الدافع وجهة الاتصال."
        />
      ) : (
        <ul className="grid gap-3">
          {guardians.map((g) => {
            const block = removeBlock(g);
            return (
              <li
                key={g.guardian.id}
                className="grid gap-3 rounded-xl border bg-card p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <PersonAvatar name={g.guardian.fullName} />
                    <div className="grid min-w-0 gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/guardians/${g.guardian.id}`}
                          className="rounded-sm font-medium hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                        >
                          {g.guardian.fullName}
                        </Link>
                        <span className="text-small text-muted-foreground">
                          {guardianRelationLabels[g.link.relation]}
                        </span>
                        {g.link.isPayer && <Badge>الدافع للرسوم</Badge>}
                        {g.link.isPrimaryContact && (
                          <Badge variant="secondary">
                            جهة الاتصال الأساسية
                          </Badge>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-x-4 text-small text-muted-foreground">
                        <PhoneText value={g.guardian.phone} />
                        {g.guardian.altPhone && (
                          <PhoneText value={g.guardian.altPhone} />
                        )}
                      </div>
                    </div>
                  </div>
                  {canEdit && (
                    <DisabledReason reason={block}>
                      <IconButton
                        label={`فك ربط ${g.guardian.fullName}`}
                        icon={<Trash2Icon />}
                        variant="ghost"
                        disabled={block !== null}
                        onClick={() => setRemoving(g)}
                      />
                    </DisabledReason>
                  )}
                </div>
                {g.otherChildren.length > 0 && (
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small">
                    <span className="text-muted-foreground">أبناء آخرون:</span>
                    {g.otherChildren.map((c) => (
                      <Link
                        key={c.id}
                        to={`/students/${c.id}`}
                        className="rounded-sm underline-offset-2 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                      >
                        {c.fullName}
                      </Link>
                    ))}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <AddGuardianSheet
        studentId={student.id}
        linkedIds={new Set(guardians.map((g) => g.guardian.id))}
        linkedPhones={new Set(guardians.map((g) => g.guardian.phone))}
        open={adding}
        onOpenChange={setAdding}
      />
      <ChangePayerSheet
        studentId={student.id}
        guardians={guardians}
        open={changingPayer}
        onOpenChange={setChangingPayer}
      />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="فك ربط ولي الأمر؟"
        description={
          removing &&
          `سيُفك ربط ${removing.guardian.fullName} بالطالب ${student.fullName}. لا يُحذف سجل ولي الأمر نفسه.`
        }
        confirmLabel="فك الربط"
        tone="destructive"
        onConfirm={async () => {
          if (!removing) return;
          try {
            await unlink.mutateAsync({
              studentId: student.id,
              guardianId: removing.guardian.id,
            });
            toast.success("تم فك ربط ولي الأمر");
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "تعذّر فك الربط");
            throw e;
          }
        }}
      />
    </div>
  );
}
