import { useMemo, useState } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { usePermission } from "@/auth/usePermission";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DateInput } from "@/components/ui/date-input";
import { Form, FormRootError } from "@/components/ui/form";
import { FormField } from "@/components/ui/form-field";
import { Notice } from "@/components/ui/notice";
import { QueryState } from "@/components/ui/query-state";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SheetPanel, useRequestSheetClose } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useSettlementPreview, useWithdrawStudent } from "@/hooks/queries";
import { useModule } from "@/hooks/useModule";
import { useToday } from "@/hooks/useToday";
import { formatDateAr } from "@/shared/dates";
import { withdrawalReasonLabels } from "@/shared/labels";
import {
  defaultCancellations,
  IsoDate,
  WithdrawalReason,
  type EnrollmentHistoryItem,
  type Id,
  type Student,
} from "@/shared/schemas";
import { SettlementReview } from "../components/SettlementReview";

const makeSchema = (start: IsoDate, today: IsoDate) =>
  z
    .object({
      date: IsoDate.nullable().refine((v) => v !== null, "أدخل تاريخ الانسحاب"),
      reasonCode: WithdrawalReason.nullable().refine(
        (v) => v !== null,
        "اختر سبب الانسحاب",
      ),
      reasonText: z.string().trim(),
    })
    .superRefine((v, ctx) => {
      if (v.reasonCode === "other" && v.reasonText.length < 3)
        ctx.addIssue({
          code: "custom",
          path: ["reasonText"],
          message: "اكتب سبب الانسحاب",
        });
      if (v.date === null) return;
      if (v.date < start)
        ctx.addIssue({
          code: "custom",
          path: ["date"],
          message: `لا يكون قبل بداية القيد (${formatDateAr(start)})`,
        });
      if (v.date > today)
        ctx.addIssue({
          code: "custom",
          path: ["date"],
          message: "لا يكون تاريخ الانسحاب بعد اليوم",
        });
    });
type Values = z.input<ReturnType<typeof makeSchema>>;

type WithdrawSheetProps = {
  student: Student;
  enrollment: EnrollmentHistoryItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const FORM_ID = "withdraw-student-form";

/** Withdrawal (§5.3): settlement review, then close the enrollment. */
export function WithdrawSheet(props: WithdrawSheetProps) {
  const [session, setSession] = useState(0);
  const [wasOpen, setWasOpen] = useState(props.open);
  if (props.open !== wasOpen) {
    setWasOpen(props.open);
    if (props.open) setSession((s) => s + 1);
  }
  if (!props.open) return null;
  return <WithdrawFlow key={session} {...props} />;
}

function CancelButton() {
  const requestClose = useRequestSheetClose();
  return (
    <Button type="button" variant="ghost" onClick={requestClose}>
      إلغاء
    </Button>
  );
}

function WithdrawFlow({
  student,
  enrollment,
  open,
  onOpenChange,
}: WithdrawSheetProps) {
  const today = useToday(enrollment.branchId);
  const schema = useMemo(
    () => makeSchema(enrollment.startDate, today),
    [enrollment.startDate, today],
  );
  const feesOn = useModule("fees");
  const canSeeFees =
    usePermission("view", "fees", { branchId: enrollment.branchId }) && feesOn;
  const withdraw = useWithdrawStudent();

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { date: today, reasonCode: null, reasonText: "" },
  });
  const [date, reasonCode] = useWatch({
    control: form.control,
    name: ["date", "reasonCode"],
  });

  const [step, setStep] = useState<"details" | "finance">("details");
  const [confirming, setConfirming] = useState(false);
  const [chosen, setChosen] = useState<Set<Id> | null>(null);
  const preview = useSettlementPreview(
    step === "finance" && date
      ? {
          studentId: student.id,
          academicYearId: enrollment.academicYearId,
          kind: "withdraw",
          date,
          targetBranchId: null,
        }
      : null,
    canSeeFees,
  );
  const selected =
    chosen ?? new Set(preview.data ? defaultCancellations(preview.data) : []);

  const next = () => {
    if (canSeeFees) {
      setChosen(null);
      setStep("finance");
    } else setConfirming(true);
  };

  const confirm = async () => {
    const v = form.getValues();
    if (!v.date || !v.reasonCode) return;
    try {
      await withdraw.mutateAsync({
        studentId: student.id,
        academicYearId: enrollment.academicYearId,
        input: {
          date: v.date,
          reasonCode: v.reasonCode,
          reasonText: v.reasonText,
          cancelChargeIds: canSeeFees ? [...selected] : [],
        },
      });
    } catch (e) {
      toast.error("تعذّر تسجيل الانسحاب", {
        description: e instanceof Error ? e.message : undefined,
      });
      throw e;
    }
    toast.success(`سُجّل انسحاب ${student.fullName}`);
    form.reset(v);
    onOpenChange(false);
  };

  return (
    <FormProvider {...form}>
      <SheetPanel
        open={open}
        onOpenChange={onOpenChange}
        size="xl"
        title="انسحاب الطالب"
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
                  variant="destructive"
                  disabled={!preview.data}
                  onClick={() => setConfirming(true)}
                >
                  تسجيل الانسحاب
                </Button>
              </>
            ) : (
              <Button
                type="submit"
                form={FORM_ID}
                variant={canSeeFees ? "primary" : "destructive"}
              >
                {canSeeFees ? "التالي: التسوية المالية" : "تسجيل الانسحاب"}
              </Button>
            )}
          </>
        }
      >
        {step === "details" ? (
          <Form id={FORM_ID} form={form} onSubmit={next} className="gap-6">
            <FormField
              control={form.control}
              name="date"
              label="تاريخ الانسحاب"
              required
              hint="آخر يوم للطالب في المدرسة. الأقساط المستحقة حتى هذا التاريخ تبقى ديناً."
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
            <FormField
              control={form.control}
              name="reasonCode"
              label="سبب الانسحاب"
              required
              render={({ field, a11y }) => (
                <Select
                  value={field.value ?? ""}
                  onValueChange={(v) => field.onChange(v)}
                >
                  <SelectTrigger {...a11y} className="w-full sm:max-w-80">
                    <SelectValue placeholder="اختر السبب" />
                  </SelectTrigger>
                  <SelectContent>
                    {WithdrawalReason.options.map((r) => (
                      <SelectItem key={r} value={r}>
                        {withdrawalReasonLabels[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            <FormField
              control={form.control}
              name="reasonText"
              label={reasonCode === "other" ? "اكتب السبب" : "تفاصيل"}
              required={reasonCode === "other"}
              hint="تظهر في سجل التسجيل وسجل التدقيق."
              render={({ field, a11y }) => (
                <Textarea {...field} {...a11y} rows={2} />
              )}
            />
            {feesOn && !canSeeFees && (
              <Notice tone="info" title="الأقساط تبقى كما هي">
                <p>
                  لا تملك صلاحية الاطلاع على الرسوم. تبقى أقساط الطالب ويراجعها
                  المحاسب.
                </p>
              </Notice>
            )}
            <p className="text-caption text-muted-foreground">
              يُغلق القيد بحالة «منسحب» وتتغير حالة الطالب إلى «منسحب». لا يُحذف
              شيء، ويمكن إعادة قيده لاحقاً بقيد جديد.
            </p>
            <FormRootError />
          </Form>
        ) : (
          <QueryState query={preview}>
            {(data) => (
              <SettlementReview
                preview={data}
                mode="withdraw"
                selected={selected}
                onToggle={(id, cancel) => {
                  const s = new Set(selected);
                  if (cancel) s.add(id);
                  else s.delete(id);
                  setChosen(s);
                }}
              />
            )}
          </QueryState>
        )}
      </SheetPanel>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`تسجيل انسحاب ${student.fullName}؟`}
        description={`آخر يوم: ${date ? formatDateAr(date) : ""}.${
          canSeeFees && selected.size > 0
            ? ` الأقساط المستقبلية التي ستُلغى: ${selected.size}. تبقى المستحقات حتى تاريخ الانسحاب ديناً.`
            : ""
        }`}
        confirmLabel="تسجيل الانسحاب"
        tone="destructive"
        onConfirm={confirm}
      />
    </FormProvider>
  );
}
