import { useId, type ReactNode } from "react";
import { FormProvider } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Form, FormRootError } from "@/components/ui/form";
import { QueryState } from "@/components/ui/query-state";
import { SheetPanel } from "@/components/ui/sheet";
import { SubmitButton } from "@/components/ui/submit-button";
import { useSetStudentFees, useStudentFeesDraft } from "@/hooks/queries";
import { useFormKey } from "@/hooks/useFormKey";
import type { Id, StudentFeesDraft } from "@/shared/schemas";
import { useStudentFeesForm } from "../hooks/useStudentFeesForm";
import { StudentFeesFields } from "./StudentFeesForm";

type StepProps = {
  studentId: Id;
  title: string;
  description?: string;
  /** Above the fields (the wizard's step indicator). */
  header?: ReactNode;
  /** Saved or skipped: the caller moves on (opens the profile). */
  onDone: () => void;
};

function Loaded({
  draft,
  title,
  description,
  header,
  onDone,
}: Omit<StepProps, "studentId"> & { draft: StudentFeesDraft }) {
  const formId = useId();
  const { form, toInput } = useStudentFeesForm(draft);
  const save = useSetStudentFees();
  const key = useFormKey();
  return (
    <FormProvider {...form}>
      <SheetPanel
        open
        onOpenChange={(o) => !o && onDone()}
        size="xl"
        title={title}
        description={description}
        footer={
          <>
            <Button type="button" variant="ghost" onClick={onDone}>
              تخطي الآن
            </Button>
            <div className="flex-1" />
            <SubmitButton form={formId} needsBranch>
              حفظ الرسوم
            </SubmitButton>
          </>
        }
      >
        <Form
          id={formId}
          form={form}
          trackUnsaved={false}
          onSubmit={async (v) => {
            await save.mutateAsync({ input: toInput(v), key });
            toast.success("تم حفظ الرسوم");
            form.reset(v);
            onDone();
          }}
          className="gap-6"
        >
          {header}
          <StudentFeesFields draft={draft} form={form} />
          <p className="text-caption text-muted-foreground">
            «تخطي الآن» يترك الطالب بلا رسوم؛ تُحدَّد لاحقاً من ملفه أو بتطبيق أسعار
            الصفوف.
          </p>
          <FormRootError />
        </Form>
      </SheetPanel>
    </FormProvider>
  );
}

/**
 * The fees step that follows enrolling a student (registration, re-enrollment,
 * transfer): its own panel with "save" and "skip for now".
 */
export function StudentFeesStep(props: StepProps) {
  const draft = useStudentFeesDraft(props.studentId);
  if (draft.data) return <Loaded draft={draft.data} {...props} />;
  return (
    <SheetPanel
      open
      onOpenChange={(o) => !o && props.onDone()}
      size="xl"
      title={props.title}
      description={props.description}
      footer={
        <Button type="button" variant="ghost" onClick={props.onDone}>
          تخطي الآن
        </Button>
      }
    >
      <div className="grid gap-6">
        {props.header}
        <QueryState query={draft}>{() => null}</QueryState>
      </div>
    </SheetPanel>
  );
}
