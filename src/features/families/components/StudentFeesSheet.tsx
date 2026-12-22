import { toast } from "sonner";
import { FormSheet } from "@/components/ui/form-sheet";
import { SheetPanel } from "@/components/ui/sheet";
import { QueryState } from "@/components/ui/query-state";
import { useSetStudentFees, useStudentFeesDraft } from "@/hooks/queries";
import { useFormKey } from "@/hooks/useFormKey";
import type { Id, StudentFeesDraft } from "@/shared/schemas";
import { useStudentFeesForm } from "../hooks/useStudentFeesForm";
import { StudentFeesFields } from "./StudentFeesForm";

function Loaded({
  draft,
  title,
  onOpenChange,
}: {
  draft: StudentFeesDraft;
  title: string;
  onOpenChange: (open: boolean) => void;
}) {
  const { form, toInput } = useStudentFeesForm(draft);
  const save = useSetStudentFees();
  const key = useFormKey();
  return (
    <FormSheet
      open
      onOpenChange={onOpenChange}
      size="lg"
      title={title}
      description={draft.guardianName ? `على ${draft.guardianName}` : undefined}
      form={form}
      onSubmit={async (v) => {
        await save.mutateAsync({ input: toInput(v), key });
        toast.success("تم حفظ الرسوم");
        onOpenChange(false);
      }}
      submitLabel="حفظ الرسوم"
      needsBranch
    >
      <StudentFeesFields draft={draft} form={form} />
    </FormSheet>
  );
}

/** Set or change a student's yearly fees (registration, re-enrollment, transfer). */
export function StudentFeesSheet({
  studentId,
  title = "رسوم الطالب",
  onOpenChange,
}: {
  studentId: Id;
  title?: string;
  onOpenChange: (open: boolean) => void;
}) {
  const draft = useStudentFeesDraft(studentId);
  if (draft.data)
    return (
      <Loaded draft={draft.data} title={title} onOpenChange={onOpenChange} />
    );
  return (
    <SheetPanel open onOpenChange={onOpenChange} title={title} size="lg">
      <QueryState query={draft}>{() => null}</QueryState>
    </SheetPanel>
  );
}
