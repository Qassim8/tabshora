import { useEffect, useMemo, useRef, useState } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { usePermission } from "@/auth/usePermission";
import { useModule } from "@/hooks/useModule";
import {
  RegistrationFees,
  type RegistrationFeesApi,
} from "@/features/families/components/RegistrationFees";
import { Button } from "@/components/ui/button";
import { Form, FormRootError } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { SheetPanel, useRequestSheetClose } from "@/components/ui/sheet";
import { SubmitButton } from "@/components/ui/submit-button";
import {
  useAcademicYears,
  useBranches,
  useGuardian,
  useQueryScope,
  useRegisterStudent,
  useRegisterWithFees,
  useSections,
} from "@/hooks/queries";
import { ReceivePaymentSheet } from "@/features/payments/components/ReceivePaymentSheet";
import { useResidenceCountry } from "@/hooks/useResidenceCountry";
import { useToday } from "@/hooks/useToday";
import { genderPlacementProblem } from "@/shared/placement";
import type { Id, Student } from "@/shared/schemas";
import { EMPTY_SENSITIVE } from "./sensitiveValues";
import { EMPTY_IDENTITY } from "./identityValues";
import { entryFromGuardian, type GuardianEntry } from "./guardianEntry";
import {
  makeRegisterSchema,
  REGISTER_STEP_TITLES,
  STEP_FIELDS,
  stepOfSaveError,
  toRegisterInput,
  type RegisterFormInput,
  type RegisterFormValues,
} from "./registerSchema";
import { RegisterSummary, StepStudent } from "./RegisterSteps";
import { StepGuardian } from "./StepGuardian";

const LAST = REGISTER_STEP_TITLES.length - 1;
const FORM_ID = "register-student-form";

export type OnEnrolled = (student: Student) => void | Promise<void>;

type RegisterStudentSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Runs after the student is saved, before leaving for the profile. */
  onEnrolled?: OnEnrolled;
  /** «إضافة ابن»: the payer is known, so the form starts at the student. */
  payerGuardianId?: Id | null;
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

function StepIndicator({
  step,
  last,
  onGo,
}: {
  step: number;
  last: string;
  onGo: (i: number) => void;
}) {
  const titles = [...REGISTER_STEP_TITLES.slice(0, LAST), last];
  return (
    <ol className="flex flex-wrap gap-x-4 gap-y-2" aria-label="خطوات التسجيل">
      {titles.map((title, i) => {
        const done = i < step;
        const body = (
          <>
            <span
              className={
                i <= step
                  ? "tabular grid size-7 place-items-center rounded-full bg-primary text-caption text-primary-foreground"
                  : "tabular grid size-7 place-items-center rounded-full bg-muted text-caption"
              }
            >
              {i + 1}
            </span>
            <span className="text-small">{title}</span>
          </>
        );
        return (
          <li
            key={title}
            aria-current={i === step ? "step" : undefined}
            className={
              i === step
                ? "flex items-center gap-2 font-medium text-foreground"
                : "flex items-center gap-2 text-muted-foreground"
            }
          >
            {done ? (
              <button
                type="button"
                onClick={() => onGo(i)}
                className="flex items-center gap-2 rounded-sm hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                {body}
              </button>
            ) : (
              body
            )}
          </li>
        );
      })}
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

/** «محمد سعد الحربي» as a father gives the child «… محمد سعد الحربي». */
function namesFromFather(fullName: string) {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length < 2) return null;
  return {
    fatherName: parts[0] ?? "",
    grandfatherName: parts.length >= 3 ? (parts[1] ?? "") : "",
    familyName: parts[parts.length - 1] ?? "",
  };
}

function RegisterFlow({
  open,
  onOpenChange,
  onEnrolled,
  payerGuardianId = null,
}: RegisterStudentSheetProps) {
  const navigate = useNavigate();
  const today = useToday();
  const scope = useQueryScope();
  const branches = useBranches();
  const years = useAcademicYears();
  const sections = useSections({ pageSize: 200 });
  const register = useRegisterStudent();
  const registerWithFees = useRegisterWithFees();
  const residence = useResidenceCountry();
  const schema = useMemo(
    () => makeRegisterSchema(today, residence),
    [today, residence],
  );
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [saveError, setSaveError] = useState<{
    step: 0 | 1 | 2;
    message: string;
  } | null>(null);
  const [enrolled, setEnrolled] = useState<Student | null>(null);
  // After the save the first payment is offered in place (DEC-032).
  const [payAfter, setPayAfter] = useState<{
    familyAccountId: Id;
    newPayer: boolean;
  } | null>(null);
  const feesApi = useRef<RegistrationFeesApi | null>(null);
  const feesOn = useModule("fees");
  const canFees =
    usePermission("update", "fees", { branchId: scope.branchId }) && feesOn;
  const canPay =
    usePermission("create", "payments", { branchId: scope.branchId }) && feesOn;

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

  // «إضافة ابن»: the payer comes with the link; start at the student.
  const known = useGuardian(payerGuardianId);
  const [prefilled, setPrefilled] = useState(false);
  if (known.data && !prefilled) {
    setPrefilled(true);
    const relation =
      known.data.children.find((c) => c.isPayer)?.relation ?? "father";
    const entry: GuardianEntry = entryFromGuardian(
      known.data.guardian,
      relation,
      true,
      known.data.children.length,
    );
    form.setValue("guardians", [entry]);
    if (relation === "father") {
      const names = namesFromFather(entry.fullName);
      if (names)
        for (const [k, v] of Object.entries(names))
          form.setValue(k as "fatherName", v);
    }
    setStep(1);
    setReached(1);
  }

  const go = (i: number) => {
    setStep(i);
    setReached((r) => Math.max(r, i));
  };

  const goNext = async () => {
    const valid = await form.trigger([...(STEP_FIELDS[step] ?? [])]);
    if (!valid) return;
    if (step === 0) {
      // A father's name fills the child's father, grandfather and family names.
      const { guardians, firstName, fatherName, familyName } = form.getValues();
      const payer = guardians.find((g) => g.isPayer);
      if (
        payer?.relation === "father" &&
        !firstName &&
        !fatherName &&
        !familyName
      ) {
        const names = namesFromFather(payer.fullName);
        if (names)
          for (const [k, v] of Object.entries(names))
            form.setValue(k as "fatherName", v);
      }
    }
    if (step === 1) {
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
    go(Math.min(LAST, step + 1));
  };

  const save = async (values: RegisterFormValues) => {
    if (step < LAST) return void goNext();
    if (scope.academicYearId === null)
      throw new Error("اختر العام الدراسي من أعلى الصفحة أولاً");
    setSaveError(null);
    const registration = toRegisterInput(values, scope.academicYearId, {
      includeSensitive: canSensitive,
      includeIdentity: canIdentity,
    });
    let student: Student;
    let familyAccountId: Id | null = null;
    try {
      if (canFees) {
        let fees;
        try {
          fees = (await feesApi.current?.collect()) ?? null;
        } catch (e) {
          setSaveError({
            step: 2,
            message: e instanceof Error ? e.message : "راجع الرسوم",
          });
          return;
        }
        if (feesApi.current && fees === null) return; // a fees field shows what to fix
        const saved = await registerWithFees.mutateAsync({
          registration,
          fees,
        });
        student = saved.student;
        familyAccountId = saved.familyAccountId;
      } else {
        student = await register.mutateAsync(registration);
      }
    } catch (e) {
      // Nothing was saved and nothing typed is lost: say where to fix it.
      setSaveError(stepOfSaveError(e));
      return;
    }
    await onEnrolled?.(student);
    toast.success(`تم تسجيل الطالب ${student.fullName}`, {
      description: `رقم الطالب ${student.studentNumber}`,
    });
    // Saved: the form is no longer "unsaved". Leaving happens in the effect
    // below, once that has been published (navigating here would be blocked
    // by the unsaved-changes guard).
    const newPayer = values.guardians.some(
      (g) => g.isPayer && g.mode !== "existing",
    );
    if (canPay && familyAccountId) setPayAfter({ familyAccountId, newPayer });
    form.reset(form.getValues());
    setEnrolled(student);
  };

  useEffect(() => {
    if (!enrolled) return;
    onOpenChange(false);
    // With the first payment on offer the profile waits until it is taken or
    // put off («لاحقاً»).
    if (!payAfter) void navigate(`/students/${enrolled.id}`);
    // Once per saved student.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enrolled]);

  const [sectionId, birthDate, guardians] = useWatch({
    control: form.control,
    name: ["sectionId", "birthDate", "guardians"],
  });
  const payer = guardians.find((g) => g.isPayer);
  const feesParams =
    sectionId !== ""
      ? {
          sectionId,
          payerGuardianId:
            payer?.mode === "existing" ? (payer.guardianId ?? null) : null,
          birthDate: birthDate ?? null,
        }
      : null;
  const lastTitle = canFees ? "الرسوم والحفظ" : "المراجعة والحفظ";
  const stepName = (i: number) =>
    i === LAST ? lastTitle : (REGISTER_STEP_TITLES[i] ?? "");

  const firstPayment = enrolled && payAfter && (
    <ReceivePaymentSheet
      familyAccountId={payAfter.familyAccountId}
      afterRegistration
      firstOfFamily={payAfter.newPayer}
      onOpenChange={(o) => {
        if (!o) void navigate(`/students/${enrolled.id}`);
      }}
    />
  );

  // The footer sits outside the <form>, so the provider wraps the whole panel.
  return (
    <>
      {firstPayment}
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
                  حفظ التسجيل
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
            <StepIndicator
              step={step}
              last={lastTitle}
              onGo={(i) => i <= reached && setStep(i)}
            />
            {saveError && (
              <Notice
                tone="danger"
                title="لم يُحفظ التسجيل، وكل ما أدخلته باقٍ"
                actions={
                  saveError.step !== step ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setStep(saveError.step)}
                    >
                      الانتقال إلى «{stepName(saveError.step)}»
                    </Button>
                  ) : undefined
                }
              >
                <p>
                  {saveError.message}
                  {saveError.step !== step &&
                    ` صحّح ذلك في خطوة «${stepName(saveError.step)}» ثم احفظ.`}
                </p>
              </Notice>
            )}
            {step === 0 && <StepGuardian onContinue={() => go(1)} />}
            {step === 1 && (
              <StepStudent
                canSensitive={canSensitive}
                canIdentity={canIdentity}
                residenceCountry={residence}
                branch={branch}
                yearName={yearName}
              />
            )}
            {/* Kept mounted once reached, so going back loses no fees input. */}
            {canFees && reached >= LAST && feesParams && (
              <div
                hidden={step !== LAST}
                key={`${feesParams.sectionId}:${feesParams.payerGuardianId ?? "new"}:${feesParams.birthDate ?? ""}`}
              >
                <RegistrationFees
                  params={feesParams}
                  apiRef={feesApi}
                  renderSummary={(line) => (
                    <RegisterSummary
                      sections={sections.data?.items ?? []}
                      fees={line}
                    />
                  )}
                />
              </div>
            )}
            {!canFees && step === LAST && (
              <RegisterSummary
                sections={sections.data?.items ?? []}
                fees={null}
              />
            )}
            <FormRootError />
          </Form>
        </SheetPanel>
      </FormProvider>
    </>
  );
}
