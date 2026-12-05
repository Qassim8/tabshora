import { useEffect, useMemo, useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { usePermission } from "@/auth/usePermission";
import { useModule } from "@/hooks/useModule";
import { Button } from "@/components/ui/button";
import { Form, FormRootError } from "@/components/ui/form";
import { SheetPanel, useRequestSheetClose } from "@/components/ui/sheet";
import { SubmitButton } from "@/components/ui/submit-button";
import {
  useAcademicYears,
  useBranches,
  useQueryScope,
  useRegisterStudent,
  useSections,
} from "@/hooks/queries";
import { useResidenceCountry } from "@/hooks/useResidenceCountry";
import { useToday } from "@/hooks/useToday";
import { genderPlacementProblem } from "@/shared/placement";
import type { Student } from "@/shared/schemas";
import { EMPTY_SENSITIVE } from "./sensitiveValues";
import { EMPTY_IDENTITY } from "./identityValues";
import {
  makeRegisterSchema,
  STEP_FIELDS,
  toRegisterInput,
  type RegisterFormInput,
  type RegisterFormValues,
} from "./registerSchema";
import {
  StepGuardians,
  StepPlacement,
  StepReview,
  StepStudent,
} from "./RegisterSteps";

const STEPS = [
  { title: "بيانات الطالب" },
  { title: "أولياء الأمور" },
  { title: "الصف والشعبة" },
  { title: "المراجعة" },
] as const;
const LAST = STEPS.length - 1;
const FORM_ID = "register-student-form";

export type OnEnrolled = (student: Student) => void | Promise<void>;

type RegisterStudentSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Runs after the student is saved, before the profile opens. This is where
   * the fees module will apply the fee plan (not part of this prompt).
   */
  onEnrolled?: OnEnrolled;
};

/** A fresh form every time the panel opens: nothing left over from last time. */
export function RegisterStudentSheet(props: RegisterStudentSheetProps) {
  const [session, setSession] = useState(0);
  const [wasOpen, setWasOpen] = useState(props.open);
  if (props.open !== wasOpen) {
    setWasOpen(props.open);
    if (props.open) setSession((s) => s + 1);
  }
  return <RegisterFlow key={session} {...props} />;
}

function StepIndicator({ step }: { step: number }) {
  return (
    <ol className="flex flex-wrap gap-x-4 gap-y-2" aria-label="خطوات التسجيل">
      {STEPS.map((s, i) => (
        <li
          key={s.title}
          aria-current={i === step ? "step" : undefined}
          className={
            i === step
              ? "flex items-center gap-2 font-medium text-foreground"
              : "flex items-center gap-2 text-muted-foreground"
          }
        >
          <span
            className={
              i <= step
                ? "tabular grid size-6 place-items-center rounded-full bg-primary text-caption text-primary-foreground"
                : "tabular grid size-6 place-items-center rounded-full bg-muted text-caption"
            }
          >
            {i + 1}
          </span>
          <span className="text-small">{s.title}</span>
        </li>
      ))}
    </ol>
  );
}

function CancelButton() {
  const requestClose = useRequestSheetClose();
  return (
    <Button type="button" variant="ghost" onClick={requestClose}>
      إلغاء
    </Button>
  );
}

function RegisterFlow({
  open,
  onOpenChange,
  onEnrolled,
}: RegisterStudentSheetProps) {
  const navigate = useNavigate();
  const today = useToday();
  const scope = useQueryScope();
  const branches = useBranches();
  const years = useAcademicYears();
  const sections = useSections({ pageSize: 200 });
  const register = useRegisterStudent();
  const residence = useResidenceCountry();
  const schema = useMemo(
    () => makeRegisterSchema(today, residence),
    [today, residence],
  );
  const [step, setStep] = useState(0);
  const [enrolled, setEnrolled] = useState<Student | null>(null);

  const branch = branches.data?.find((b) => b.id === scope.branchId);
  const yearName =
    years.data?.find((y) => y.id === scope.academicYearId)?.name ?? "";
  const canSensitive = usePermission("update", "student_sensitive", {
    branchId: scope.branchId,
  });

  const identityOn = useModule("identity");
  const canIdentity =
    usePermission("update", "student_identity", {
      branchId: scope.branchId,
    }) && identityOn;

  const form = useForm<RegisterFormInput, unknown, RegisterFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      firstName: "",
      fatherName: "",
      grandfatherName: "",
      familyName: "",
      gender: null,
      birthDate: null,
      phone: "",
      notes: "",
      ...EMPTY_SENSITIVE,
      ...EMPTY_IDENTITY,
      photoAttachmentId: null,
      guardians: [],
      stageId: "",
      gradeId: "",
      sectionId: "",
      startDate: today,
      confirmDuplicateStudent: false,
    },
  });

  const goNext = async () => {
    const valid = await form.trigger([...(STEP_FIELDS[step] ?? [])]);
    if (!valid) return;
    if (step === 2) {
      // The service enforces this too; here the user learns it before saving.
      const { gender, sectionId } = form.getValues();
      const section = sections.data?.items.find((s) => s.id === sectionId);
      const problem =
        gender && section
          ? genderPlacementProblem(
              gender,
              section,
              branch?.genderPolicy ?? "mixed",
            )
          : null;
      if (problem) {
        form.setError("sectionId", { type: "custom", message: problem });
        return;
      }
    }
    setStep((s) => Math.min(LAST, s + 1));
  };

  const save = async (values: RegisterFormValues) => {
    if (step < LAST) return void goNext();
    if (scope.academicYearId === null)
      throw new Error("اختر العام الدراسي أولاً");
    const student = await register.mutateAsync(
      toRegisterInput(values, scope.academicYearId, {
        includeSensitive: canSensitive,
        includeIdentity: canIdentity,
      }),
    );
    await onEnrolled?.(student);
    toast.success(`تم تسجيل الطالب ${student.fullName}`, {
      description: `رقم الطالب ${student.studentNumber}`,
    });
    // Saved: the form is no longer "unsaved". Leaving happens in the effect
    // below, once that has been published (navigating here would be blocked
    // by the unsaved-changes guard).
    form.reset(form.getValues());
    setEnrolled(student);
  };

  useEffect(() => {
    if (!enrolled) return;
    onOpenChange(false);
    void navigate(`/students/${enrolled.id}`);
    // Once per saved student.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enrolled]);

  // The footer sits outside the <form>, so the provider wraps the whole panel.
  return (
    <FormProvider {...form}>
      <SheetPanel
        open={open}
        onOpenChange={onOpenChange}
        size="xl"
        title="تسجيل طالب جديد"
        description={`${branch?.name ?? ""} — ${yearName}`}
        footer={
          <>
            <CancelButton />
            <div className="flex-1" />
            {step > 0 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep((s) => s - 1)}
              >
                السابق
              </Button>
            )}
            {step < LAST ? (
              <Button type="button" onClick={() => void goNext()}>
                التالي
              </Button>
            ) : (
              <SubmitButton form={FORM_ID} needsBranch>
                تسجيل الطالب
              </SubmitButton>
            )}
          </>
        }
      >
        <Form
          id={FORM_ID}
          form={form}
          onSubmit={save}
          onKeyDown={(e) => {
            // Enter moves on; it must not save from an earlier step.
            if (
              e.key === "Enter" &&
              step < LAST &&
              e.target instanceof HTMLInputElement
            ) {
              e.preventDefault();
              void goNext();
            }
          }}
          className="gap-6"
        >
          <StepIndicator step={step} />
          {step === 0 && (
            <StepStudent
              canSensitive={canSensitive}
              canIdentity={canIdentity}
              residenceCountry={residence}
            />
          )}
          {step === 1 && <StepGuardians />}
          {step === 2 && <StepPlacement branch={branch} yearName={yearName} />}
          {step === LAST && (
            <StepReview
              branch={branch}
              yearName={yearName}
              sections={sections.data?.items ?? []}
              canSensitive={canSensitive}
              saved={enrolled !== null}
            />
          )}
          <FormRootError />
        </Form>
      </SheetPanel>
    </FormProvider>
  );
}
