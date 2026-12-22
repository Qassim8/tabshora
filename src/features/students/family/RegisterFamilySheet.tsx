import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { usePermission } from "@/auth/usePermission";
import { Button } from "@/components/ui/button";
import { Form, FormRootError } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { SheetPanel, useRequestSheetClose } from "@/components/ui/sheet";
import { SubmitButton } from "@/components/ui/submit-button";
import { ReceivePaymentSheet } from "@/features/payments/components/ReceivePaymentSheet";
import {
  useAcademicYears,
  useBranches,
  useGuardian,
  useGuardianPhoneCheck,
  useQueryScope,
  useRegisterFamily,
  useSections,
} from "@/hooks/queries";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useModule } from "@/hooks/useModule";
import { useToday } from "@/hooks/useToday";
import { deriveFullName } from "@/shared/names";
import { genderPlacementProblem } from "@/shared/placement";
import { normalizePhone } from "@/shared/phone";
import type {
  FamilyFeesDraft,
  FamilyFeesParams,
  Id,
  RegisterFamilyResult,
} from "@/shared/schemas";
import { nameValuesToParts } from "../forms/nameValues";
import { FamilyChildrenStep } from "./FamilyChildrenStep";
import { FamilyFeesStep } from "./FamilyFeesStep";
import { FamilyGuardianStep } from "./FamilyGuardianStep";
import {
  FAMILY_STEP_FIELDS,
  FAMILY_STEP_TITLES,
  blankChild,
  blankGuardian,
  makeFamilySchema,
  namesFromFather,
  newKey,
  stepOfFamilySaveError,
  toFamilyInput,
  type FamilyFormInput,
  type FamilyFormValues,
} from "./familyForm";
import { toFamilyFeesInput, type FamilyFeesValues } from "./familyFees";

const LAST = FAMILY_STEP_TITLES.length - 1;
const FORM_ID = "register-family-form";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** «إضافة ابن»: the payer is known, so the form starts at the children. */
  payerGuardianId?: Id | null;
};

/** A fresh form every time the panel opens: nothing left over from last time. */
export function RegisterFamilySheet(props: Props) {
  const [session, setSession] = useState(0);
  const [wasOpen, setWasOpen] = useState(props.open);
  if (props.open !== wasOpen) {
    setWasOpen(props.open);
    if (props.open) setSession((s) => s + 1);
  }
  return <FamilyFlow key={session} {...props} />;
}

function CancelButton() {
  const requestClose = useRequestSheetClose();
  return (
    <Button type="button" variant="ghost" onClick={requestClose}>
      إلغاء
    </Button>
  );
}

function Steps({
  step,
  last,
  reached,
  onGo,
}: {
  step: number;
  last: string;
  reached: number;
  onGo: (i: number) => void;
}) {
  const titles = [...FAMILY_STEP_TITLES.slice(0, LAST), last];
  return (
    <ol className="flex flex-wrap gap-x-4 gap-y-2" aria-label="خطوات التسجيل">
      {titles.map((title, i) => (
        <li
          key={title}
          aria-current={i === step ? "step" : undefined}
          className={
            i === step
              ? "flex items-center gap-2 font-medium text-foreground"
              : "flex items-center gap-2 text-muted-foreground"
          }
        >
          <button
            type="button"
            disabled={i > reached || i === step}
            onClick={() => onGo(i)}
            className="flex items-center gap-2 rounded-sm focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none enabled:hover:text-foreground"
          >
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
          </button>
        </li>
      ))}
    </ol>
  );
}

function FamilyFlow({ open, onOpenChange, payerGuardianId = null }: Props) {
  const navigate = useNavigate();
  const today = useToday();
  const scope = useQueryScope();
  const branches = useBranches();
  const years = useAcademicYears();
  const sections = useSections({ pageSize: 200 });
  const register = useRegisterFamily();
  const schema = useMemo(() => makeFamilySchema(today), [today]);
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [saveError, setSaveError] = useState<{
    step: 0 | 1 | 2;
    message: string;
  } | null>(null);
  const [done, setDone] = useState<{
    result: RegisterFamilyResult;
    pay: boolean;
  } | null>(null);
  const idempotencyKey = useRef(newKey());
  const feesState = useRef<{
    values: FamilyFeesValues;
    draft: FamilyFeesDraft;
  } | null>(null);
  const onFeesState = useCallback(
    (s: { values: FamilyFeesValues; draft: FamilyFeesDraft }) => {
      feesState.current = s;
    },
    [],
  );

  const feesOn = useModule("fees");
  const canFees =
    usePermission("update", "fees", { branchId: scope.branchId }) && feesOn;
  const canPay =
    usePermission("create", "payments", { branchId: scope.branchId }) && feesOn;
  const branch = branches.data?.find((b) => b.id === scope.branchId);
  const yearName =
    years.data?.find((y) => y.id === scope.academicYearId)?.name ?? "";

  const form = useForm<FamilyFormInput, unknown, FamilyFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      guardian: blankGuardian(),
      children: [blankChild(today)],
    },
  });

  // «إضافة ابن»: the payer comes with the link; start at the children.
  const known = useGuardian(payerGuardianId);
  const prefilled = useRef(false);
  // An effect, not the render body: setting form values while rendering updates the
  // fields' watchers in the middle of this render (React warns, and a step can be lost).
  useEffect(() => {
    if (!known.data || prefilled.current) return;
    prefilled.current = true;
    const g = known.data.guardian;
    const relation =
      known.data.children.find((c) => c.isPayer)?.relation ?? "father";
    form.setValue("guardian", {
      mode: "existing",
      guardianId: g.id,
      fullName: g.fullName,
      phone: g.phone,
      altPhone: "",
      relation,
      confirmDuplicatePhone: false,
      childrenCount: known.data.children.length,
    });
    if (relation === "father") {
      const names = namesFromFather(g.fullName);
      if (names)
        for (const [k, v] of Object.entries(names))
          form.setValue(`children.0.${k as "fatherName"}`, v);
    }
    setStep(1);
    setReached(1);
  }, [known.data, form]);

  const guardian = useWatch({ control: form.control, name: "guardian" });
  const children = useWatch({ control: form.control, name: "children" });
  const typedPhone = useDebouncedValue(guardian.phone.trim(), 300);
  const phoneCheck = useGuardianPhoneCheck(
    typedPhone,
    guardian.mode === "new" && normalizePhone(typedPhone) !== null,
  );

  // «التالي» pressed while the phone check is still pending: remembered, not dropped.
  const phoneSettled =
    guardian.phone.trim() === typedPhone && !phoneCheck.isFetching;
  const waitingPhone = useRef(false);

  const go = (i: number) => {
    setStep(i);
    setReached((r) => Math.max(r, i));
  };

  const goNext = async () => {
    const valid = await form.trigger([...(FAMILY_STEP_FIELDS[step] ?? [])]);
    if (!valid) return;
    waitingPhone.current = false;
    if (step === 0 && guardian.mode === "new") {
      if (!phoneSettled) {
        waitingPhone.current = true;
        return;
      }
      if (phoneCheck.data?.exists && !guardian.confirmDuplicatePhone) {
        form.setError("guardian.confirmDuplicatePhone", {
          type: "custom",
          message:
            "هذا الرقم مسجّل لولي أمر. اختر «نعم اربطه» أو «لا، رقم مختلف» قبل المتابعة.",
        });
        return;
      }
    }
    if (step === 0) {
      // A father's name fills the children's father, grandfather and family names.
      const names =
        guardian.relation === "father" ? namesFromFather(guardian.fullName) : null;
      if (names)
        children.forEach((c, i) => {
          if (c.firstName || c.fatherName || c.familyName) return;
          for (const [k, v] of Object.entries(names))
            form.setValue(`children.${i}.${k as "fatherName"}`, v);
        });
    }
    if (step === 1) {
      // The service enforces this too; here the user learns it before saving.
      let bad = false;
      children.forEach((c, i) => {
        const section = sections.data?.items.find((s) => s.id === c.sectionId);
        const problem =
          c.gender && section
            ? genderPlacementProblem(
                c.gender,
                section,
                branch?.genderPolicy ?? "mixed",
              )
            : null;
        if (problem) {
          form.setError(`children.${i}.sectionId`, {
            type: "custom",
            message: problem,
          });
          bad = true;
        }
      });
      if (bad) return;
    }
    go(Math.min(LAST, step + 1));
  };

  useEffect(() => {
    if (waitingPhone.current && phoneSettled) void goNext();
    // goNext reads the latest render's values; this runs once the check has settled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phoneSettled]);

  const save = async (values: FamilyFormValues) => {
    if (step < LAST) return void goNext();
    if (scope.academicYearId === null)
      throw new Error("اختر العام الدراسي من أعلى الصفحة أولاً");
    setSaveError(null);
    let fees = null;
    if (canFees) {
      const s = feesState.current;
      if (!s) {
        setSaveError({ step: 2, message: "انتظر حتى تظهر الرسوم ثم احفظ." });
        return;
      }
      try {
        fees = toFamilyFeesInput(s.values, s.draft);
      } catch (e) {
        setSaveError({
          step: 2,
          message: e instanceof Error ? e.message : "راجع الرسوم",
        });
        return;
      }
    }
    let result: RegisterFamilyResult;
    try {
      result = await register.mutateAsync(
        toFamilyInput(values, scope.academicYearId, fees, idempotencyKey.current),
      );
    } catch (e) {
      // Nothing was saved and nothing typed is lost: say where to fix it.
      setSaveError(stepOfFamilySaveError(e));
      return;
    }
    const n = result.students.length;
    toast.success(
      n === 1
        ? `تم تسجيل الطالب ${result.students[0]?.fullName ?? ""}`
        : `تم تسجيل ${n} من الأبناء`,
    );
    // Saved: the form is no longer "unsaved" (so leaving is not blocked).
    form.reset(form.getValues());
    setDone({ result, pay: canPay && result.familyAccountId !== null });
  };

  const leaveTo = (r: RegisterFamilyResult) =>
    r.students.length === 1 && r.students[0]
      ? `/students/${r.students[0].id}`
      : r.familyAccountId
        ? `/families/${r.familyAccountId}`
        : "/students";

  useEffect(() => {
    if (!done) return;
    onOpenChange(false);
    if (!done.pay) void navigate(leaveTo(done.result));
    // Once per saved family.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  const names = children.map((c) =>
    deriveFullName(
      nameValuesToParts({
        firstName: c.firstName ?? "",
        fatherName: c.fatherName ?? "",
        grandfatherName: c.grandfatherName ?? "",
        familyName: c.familyName ?? "",
      }),
    ),
  );
  const feesParams: FamilyFeesParams | null =
    children.every((c) => c.sectionId !== "")
      ? {
          guardianId:
            guardian.mode === "existing" ? guardian.guardianId : null,
          children: children.map((c) => ({
            sectionId: c.sectionId,
            birthDate: c.birthDate,
          })),
        }
      : null;
  const lastTitle = canFees ? "الرسوم وخطة الدفع" : "المراجعة والحفظ";
  const stepName = (i: number) => (i === LAST ? lastTitle : (FAMILY_STEP_TITLES[i] ?? ""));

  const firstPayment = done?.pay && done.result.familyAccountId && (
    <ReceivePaymentSheet
      familyAccountId={done.result.familyAccountId}
      afterRegistration
      firstOfFamily={guardian.mode === "new"}
      onOpenChange={(o) => {
        if (!o) void navigate(leaveTo(done.result));
      }}
    />
  );

  return (
    <>
      {firstPayment}
      <FormProvider {...form}>
        <SheetPanel
          open={open}
          onOpenChange={onOpenChange}
          size="xl"
          title="تسجيل أسرة"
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
            <Steps
              step={step}
              last={lastTitle}
              reached={reached}
              onGo={setStep}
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
            {step === 0 && <FamilyGuardianStep />}
            {step === 1 && <FamilyChildrenStep />}
            {/* Kept mounted once reached, so going back loses no fees input. */}
            {canFees && reached >= LAST && feesParams && (
              <div
                hidden={step !== LAST}
                key={feesParams.children
                  .map((c) => `${c.sectionId}:${c.birthDate ?? ""}`)
                  .join("|")}
              >
                <FamilyFeesStep
                  params={feesParams}
                  names={names}
                  onState={onFeesState}
                />
              </div>
            )}
            {!canFees && step === LAST && (
              <ul className="grid gap-2" aria-label="الأبناء المراد تسجيلهم">
                {names.map((n, i) => (
                  <li key={i} className="rounded-lg border p-3 font-medium">
                    {n}
                  </li>
                ))}
              </ul>
            )}
            <FormRootError />
          </Form>
        </SheetPanel>
      </FormProvider>
    </>
  );
}
