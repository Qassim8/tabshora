import { useBranchMode } from "@/hooks/useBranchMode";
import { useFormKey } from "@/hooks/useFormKey";
import { useMemo, useState } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useGrants, usePermission } from "@/auth/usePermission";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DateInput } from "@/components/ui/date-input";
import { Form, FormRootError } from "@/components/ui/form";
import { FormField } from "@/components/ui/form-field";
import { Label } from "@/components/ui/label";
import { Notice } from "@/components/ui/notice";
import { QueryState } from "@/components/ui/query-state";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SheetPanel, useRequestSheetClose } from "@/components/ui/sheet";
import {
  useBranches,
  useSectionsIn,
  useSettlementPreview,
  useTransferStudent,
} from "@/hooks/queries";
import { useModule } from "@/hooks/useModule";
import { useToday } from "@/hooks/useToday";
import { addDays, formatDateAr } from "@/shared/dates";
import { can } from "@/shared/permissions";
import {
  IsoDate,
  type EnrollmentHistoryItem,
  type Student,
} from "@/shared/schemas";
import { StudentFeesStep } from "@/features/families/components/StudentFeesStep";
import { SettlementReview } from "../components/SettlementReview";
import { SectionStatus } from "./SectionStatus";
import { SectionPicker } from "./SectionPicker";

const makeSchema = (start: IsoDate, today: IsoDate) =>
  z
    .object({
      kind: z.enum(["section", "branch"]),
      branchId: z.string().min(1, "اختر الفرع"),
      sectionId: z.string().min(1, "اختر الشعبة"),
      date: IsoDate.nullable().refine((v) => v !== null, "أدخل تاريخ النقل"),
    })
    .superRefine((v, ctx) => {
      if (v.date === null) return;
      if (v.date <= start)
        ctx.addIssue({
          code: "custom",
          path: ["date"],
          message: `يجب أن يكون بعد بداية التسجيل الحالي (${formatDateAr(start)})`,
        });
      if (v.date > today)
        ctx.addIssue({
          code: "custom",
          path: ["date"],
          message: "لا يكون تاريخ النقل بعد اليوم",
        });
    });
type Values = z.input<ReturnType<typeof makeSchema>>;

type TransferSheetProps = {
  student: Student;
  /** The open enrollment in the selected year. */
  enrollment: EnrollmentHistoryItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const FORM_ID = "transfer-student-form";

/** Move a student to another section or branch (§4.3): close + open. */
export function TransferSheet(props: TransferSheetProps) {
  // A fresh form each time the panel opens.
  const [session, setSession] = useState(0);
  const [wasOpen, setWasOpen] = useState(props.open);
  if (props.open !== wasOpen) {
    setWasOpen(props.open);
    if (props.open) setSession((s) => s + 1);
  }
  // After a transfer, the new placement gets its fees step (onEnrolled).
  const [feesStep, setFeesStep] = useState(false);
  if (!props.open)
    return feesStep ? (
      <StudentFeesStep
        studentId={props.student.id}
        title="رسوم الشعبة الجديدة"
        description={props.student.fullName}
        onDone={() => setFeesStep(false)}
      />
    ) : null;
  return (
    <TransferFlow
      key={session}
      {...props}
      onTransferred={(withFees) => setFeesStep(withFees)}
    />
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

function TransferFlow({
  student,
  enrollment,
  open,
  onOpenChange,
  onTransferred,
}: TransferSheetProps & { onTransferred: (withFees: boolean) => void }) {
  const today = useToday(enrollment.branchId);
  const schema = useMemo(
    () => makeSchema(enrollment.startDate, today),
    [enrollment.startDate, today],
  );
  const grants = useGrants();
  const branches = useBranches();
  const { single } = useBranchMode();
  const feesOn = useModule("fees");
  const canSeeFees =
    usePermission("view", "fees", { branchId: enrollment.branchId }) && feesOn;
  const transfer = useTransferStudent();
  const key = useFormKey();

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      kind: "section",
      branchId: enrollment.branchId,
      sectionId: "",
      date: today,
    },
  });
  const [kind, branchId, sectionId, date] = useWatch({
    control: form.control,
    name: ["kind", "branchId", "sectionId", "date"],
  });

  const targetBranches = (branches.data ?? []).filter(
    (b) =>
      b.id !== enrollment.branchId &&
      b.status === "active" &&
      b.archivedAt === null &&
      can(grants, "update", "enrollments", { branchId: b.id }),
  );
  const branch = branches.data?.find((b) => b.id === branchId);
  const sections = useSectionsIn(branchId || null, enrollment.academicYearId);
  const section = sections.data?.items.find((s) => s.id === sectionId);

  const [step, setStep] = useState<"details" | "finance">("details");
  const [confirming, setConfirming] = useState(false);
  const canSetFees =
    feesOn && can(grants, "update", "fees", { branchId: branchId || null });

  const previewParams =
    step === "finance" && date
      ? {
          studentId: student.id,
          academicYearId: enrollment.academicYearId,
          kind: "transfer" as const,
          date,
          targetBranchId: branchId,
        }
      : null;
  const preview = useSettlementPreview(previewParams, canSeeFees);

  // Valid details: review the money first when there is any to review.
  const next = () => {
    if (canSeeFees) setStep("finance");
    else setConfirming(true);
  };

  const confirm = async (reason: string | null) => {
    const v = form.getValues();
    if (!v.date || !reason) return;
    try {
      await transfer.mutateAsync({
        key,
        studentId: student.id,
        academicYearId: enrollment.academicYearId,
        input: {
          toSectionId: v.sectionId,
          date: v.date,
          reason,
        },
      });
    } catch (e) {
      toast.error("تعذّر نقل الطالب", {
        description: e instanceof Error ? e.message : undefined,
      });
      throw e;
    }
    toast.success(`نُقل ${student.fullName}`, {
      description: section
        ? `${section.branchName} · ${section.gradeName} - ${section.name}`
        : undefined,
    });
    form.reset(v);
    onTransferred(canSetFees);
    onOpenChange(false);
  };

  return (
    <FormProvider {...form}>
      <SheetPanel
        open={open}
        onOpenChange={onOpenChange}
        size="xl"
        title="نقل الطالب"
        description={`${student.fullName} · ${enrollment.branchName} · ${enrollment.gradeName} - ${enrollment.sectionName}`}
        footer={
          <>
            <CancelButton />
            <div className="flex-1" />
            {step === "finance" ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setStep("details")}
                >
                  السابق
                </Button>
                <Button
                  type="button"
                  disabled={!preview.data}
                  onClick={() => setConfirming(true)}
                >
                  نقل الطالب
                </Button>
              </>
            ) : (
              <Button type="submit" form={FORM_ID}>
                {canSeeFees ? "التالي: الأثر المالي" : "نقل الطالب"}
              </Button>
            )}
          </>
        }
      >
        {step === "details" ? (
          <Form id={FORM_ID} form={form} onSubmit={next} className="gap-6">
            {!single && (
              <FormField
                control={form.control}
                name="kind"
                label="نوع النقل"
                render={({ field, a11y }) => (
                  <RadioGroup
                    {...a11y}
                    value={field.value}
                    onValueChange={(v) => {
                      field.onChange(v);
                      form.setValue(
                        "branchId",
                        v === "section"
                          ? enrollment.branchId
                          : (targetBranches[0]?.id ?? ""),
                      );
                      form.setValue("sectionId", "");
                    }}
                    className="grid gap-3 sm:grid-cols-2"
                  >
                    <KindOption
                      value="section"
                      title="بين الشعب"
                      text={`داخل ${enrollment.branchName}`}
                    />
                    <KindOption
                      value="branch"
                      title="إلى فرع آخر"
                      text={
                        targetBranches.length === 0
                          ? "لا يوجد فرع آخر ضمن صلاحياتك"
                          : "ينتقل سجل الطالب إلى الفرع الجديد"
                      }
                      disabled={targetBranches.length === 0}
                    />
                  </RadioGroup>
                )}
              />
            )}
            {kind === "branch" && (
              <FormField
                control={form.control}
                name="branchId"
                label="الفرع الجديد"
                required
                render={({ field, a11y }) => (
                  <Select
                    value={field.value}
                    onValueChange={(v) => {
                      field.onChange(v);
                      form.setValue("sectionId", "");
                    }}
                  >
                    <SelectTrigger {...a11y} className="w-full sm:max-w-80">
                      <SelectValue placeholder="اختر الفرع" />
                    </SelectTrigger>
                    <SelectContent>
                      {targetBranches.map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {b.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            )}
            <FormField
              control={form.control}
              name="sectionId"
              label="الشعبة الجديدة"
              required
              render={({ field, a11y }) => (
                <SectionPicker
                  {...a11y}
                  sections={sections.data?.items ?? []}
                  loading={sections.isLoading}
                  value={field.value || null}
                  onChange={(v) => field.onChange(v ?? "")}
                  gender={student.gender}
                  policy={branch?.genderPolicy ?? "mixed"}
                  excludeId={enrollment.sectionId}
                />
              )}
            />
            {section && <SectionStatus section={section} />}
            <FormField
              control={form.control}
              name="date"
              label="تاريخ النقل"
              required
              hint={`أول يوم في الشعبة الجديدة؛ ينتهي التسجيل الحالي في اليوم السابق.${
                date
                  ? ` (آخر يوم في التسجيل الحالي: ${formatDateAr(addDays(date, -1))})`
                  : ""
              }`}
              render={({ field, a11y }) => (
                <DateInput
                  {...a11y}
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  className="sm:max-w-64"
                />
              )}
            />
            {feesOn && !canSeeFees && (
              <Notice tone="info" title="الرسوم تبقى كما هي">
                <p>
                  لا تملك صلاحية الاطلاع على الرسوم. تبقى رسوم التسجيل الحالي
                  على ولي الأمر ويراجعها المحاسب.
                </p>
              </Notice>
            )}
            <p className="text-caption text-muted-foreground">
              لا يُحذف شيء: يُغلق التسجيل الحالي بحالة «منقول» ويُفتح تسجيل جديد،
              ويبقى السجل السابق ظاهراً في «السجل الدراسي».
            </p>
            <FormRootError />
          </Form>
        ) : (
          <QueryState query={preview}>
            {(data) => <SettlementReview preview={data} mode="transfer" />}
          </QueryState>
        )}
      </SheetPanel>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`نقل ${student.fullName}؟`}
        description={
          section
            ? `إلى ${section.branchName} · ${section.gradeName} - ${section.name} اعتباراً من ${date ? formatDateAr(date) : ""}.${
                canSetFees ? " بعد النقل تُحدَّد رسوم الشعبة الجديدة." : ""
              }`
            : undefined
        }
        confirmLabel="نقل الطالب"
        requireReason
        reasonLabel="سبب النقل"
        onConfirm={confirm}
      />
    </FormProvider>
  );
}

function KindOption({
  value,
  title,
  text,
  disabled = false,
}: {
  value: string;
  title: string;
  text: string;
  disabled?: boolean;
}) {
  const id = `transfer-kind-${value}`;
  return (
    <div className="flex items-start gap-3 rounded-lg border p-3 has-[[data-state=checked]]:border-primary">
      <RadioGroupItem id={id} value={value} disabled={disabled} />
      <Label htmlFor={id} className="grid gap-0.5 font-normal">
        <span className="font-medium">{title}</span>
        <span className="text-caption text-muted-foreground">{text}</span>
      </Label>
    </div>
  );
}
