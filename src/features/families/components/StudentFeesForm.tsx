import { useId } from "react";
import {
  useFieldArray,
  useFormState,
  useWatch,
  type UseFormReturn,
} from "react-hook-form";
import { Checkbox } from "@/components/ui/checkbox";
import { MoneyInput } from "@/components/ui/money-input";
import { MoneyText } from "@/components/ui/money-text";
import { Notice } from "@/components/ui/notice";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { presetAmount } from "@/shared/finance";
import { siblingPositionText } from "@/shared/labels";
import { money } from "@/shared/money";
import type { StudentFeesDraft } from "@/shared/schemas";
import {
  suggestionsOf,
  targetItem,
  type FeesFormValues,
} from "../hooks/useStudentFeesForm";
import { DiscountAlerts } from "./DiscountAlerts";

const scheduleText = (d: StudentFeesDraft["defaultSchedule"]) =>
  d.mode === "none"
    ? "بلا جدول: يبقى على الأسرة متبقٍ فقط"
    : d.mode === "single"
      ? "دفعة واحدة"
      : `الدفعات: ${d.count}، كل ${d.intervalMonths === 1 ? "شهر" : `${d.intervalMonths} أشهر`}`;

/** The fields of useStudentFeesForm; the caller supplies the <Form>. */
export function StudentFeesFields({
  draft,
  form,
}: {
  draft: StudentFeesDraft;
  form: UseFormReturn<FeesFormValues>;
}) {
  const formId = useId();
  const { fields } = useFieldArray({ control: form.control, name: "items" });
  const items = useWatch({ control: form.control, name: "items" }) ?? [];
  const accepted =
    useWatch({ control: form.control, name: "acceptedPresetIds" }) ?? [];
  const schedule = useWatch({ control: form.control, name: "schedule" });
  const { errors, isSubmitted } = useFormState({ control: form.control });

  const suggested = suggestionsOf(draft);
  const target = targetItem(items);
  const cur = draft.currency;
  const gross = items
    .filter((i) => i.included)
    .reduce((s, i) => s + (i.amountMinor ?? 0), 0);
  const discount = target
    ? suggested
        .filter((p) => accepted.includes(p.id))
        .reduce((s, p) => s + presetAmount(p, target.amountMinor ?? 0), 0)
    : 0;

  return (
    <div className="grid gap-6">
      <section className="grid gap-3" aria-labelledby={`${formId}-items`}>
        <h3 id={`${formId}-items`} className="font-medium">
          بنود الرسوم السنوية
        </h3>
        <p className="text-small text-muted-foreground">
          المبالغ من قائمة الأسعار، ويمكن تعديلها لهذا الطالب.
          {draft.guardianName && ` تُسجَّل على حساب أسرة ${draft.guardianName}.`}
        </p>
        <ul className="grid gap-2">
          {fields.map((f, i) => {
            const row = items[i];
            const error = errors.items?.[i]?.amountMinor?.message;
            return (
              <li
                key={f.id}
                className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 rounded-lg border p-3 sm:grid-cols-[auto_minmax(0,1fr)_12rem]"
              >
                <Checkbox
                  id={`${formId}-inc-${i}`}
                  checked={row?.included ?? false}
                  disabled={row?.locked}
                  onCheckedChange={(c) =>
                    form.setValue(`items.${i}.included`, c === true, {
                      shouldDirty: true,
                    })
                  }
                />
                <Label htmlFor={`${formId}-inc-${i}`} className="min-w-0">
                  {f.name}
                  {row?.locked && (
                    <span className="ms-2 text-caption text-muted-foreground">
                      مسجّل
                    </span>
                  )}
                </Label>
                <div className="col-span-2 grid gap-1 sm:col-span-1">
                  <MoneyInput
                    currency={cur}
                    aria-label={`مبلغ ${f.name}`}
                    aria-invalid={Boolean(error)}
                    disabled={!row?.included}
                    value={row?.amountMinor ?? null}
                    onChange={(v) =>
                      form.setValue(`items.${i}.amountMinor`, v, {
                        shouldDirty: true,
                        shouldValidate: isSubmitted,
                      })
                    }
                  />
                  {error && (
                    <p className="text-caption font-medium text-destructive">
                      {error}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {suggested.length > 0 && (
        <section className="grid gap-3" aria-labelledby={`${formId}-disc`}>
          <h3 id={`${formId}-disc`} className="font-medium">
            خصومات مقترحة
          </h3>
          <p className="text-small text-muted-foreground">
            الترتيب:{" "}
            {siblingPositionText(draft.siblingOrder, draft.siblingOrderBy)}.
            الاقتراح لا يُطبَّق إلا إذا اخترته.
          </p>
          {!draft.canGrantDiscount && (
            <Notice tone="info">
              منح الخصم مقصور على الأدوار المحددة في سياسات المالية؛ يطبقه
              المحاسب من حساب الأسرة.
            </Notice>
          )}
          <ul className="grid gap-2">
            {suggested.map((p) => (
              <li
                key={p.id}
                className="flex min-w-0 flex-wrap items-center gap-3 rounded-lg border border-dashed p-3"
              >
                <Checkbox
                  id={`${formId}-p-${p.id}`}
                  checked={accepted.includes(p.id)}
                  disabled={!draft.canGrantDiscount || !target}
                  onCheckedChange={(c) =>
                    form.setValue(
                      "acceptedPresetIds",
                      c === true
                        ? [...accepted, p.id]
                        : accepted.filter((x) => x !== p.id),
                      { shouldDirty: true },
                    )
                  }
                />
                <Label
                  htmlFor={`${formId}-p-${p.id}`}
                  className="min-w-0 flex-1"
                >
                  {p.name}
                  {target && (
                    <span className="ms-2 text-small text-muted-foreground">
                      على {target.name}:{" "}
                      <MoneyText
                        value={money(
                          presetAmount(p, target.amountMinor ?? 0),
                          cur,
                        )}
                      />
                    </span>
                  )}
                </Label>
              </li>
            ))}
          </ul>
        </section>
      )}

      {draft.familyAccountId !== null && draft.otherAlerts.length > 0 && (
        <section className="grid gap-3" aria-labelledby={`${formId}-alerts`}>
          <h3 id={`${formId}-alerts`} className="font-medium">
            خصومات لأبناء آخرين في الأسرة
          </h3>
          <DiscountAlerts
            alerts={draft.otherAlerts}
            familyAccountId={draft.familyAccountId}
            academicYearId={draft.academicYearId}
            orderBy={draft.siblingOrderBy}
            canGrant={draft.canGrantDiscount}
          />
        </section>
      )}

      <section className="grid gap-3" aria-labelledby={`${formId}-sched`}>
        <h3 id={`${formId}-sched`} className="font-medium">
          جدول دفعات الأسرة
        </h3>
        {draft.hasSchedule ? (
          <RadioGroup
            value={schedule}
            onValueChange={(v) =>
              form.setValue("schedule", v as FeesFormValues["schedule"], {
                shouldDirty: true,
              })
            }
            className="grid gap-2"
          >
            <div className="flex items-start gap-3 rounded-lg border p-3">
              <RadioGroupItem value="redistribute" id={`${formId}-redis`} />
              <Label htmlFor={`${formId}-redis`} className="grid gap-1">
                إعادة توزيع المتبقي على الجدول
                <span className="text-small font-normal text-muted-foreground">
                  تُوزَّع الرسوم الجديدة على الدفعات القادمة في جدول الأسرة.
                </span>
              </Label>
            </div>
            <div className="flex items-start gap-3 rounded-lg border p-3">
              <RadioGroupItem value="keep" id={`${formId}-keep`} />
              <Label htmlFor={`${formId}-keep`} className="grid gap-1">
                إبقاء الجدول كما هو
                <span className="text-small font-normal text-muted-foreground">
                  يظهر الفرق «غير مجدول» في حساب الأسرة حتى يُعدَّل الجدول.
                </span>
              </Label>
            </div>
          </RadioGroup>
        ) : (
          <p className="text-small text-muted-foreground">
            لا جدول للأسرة في هذا العام: يُنشأ الجدول الافتراضي من السياسة (
            {scheduleText(draft.defaultSchedule)}) ويمكن تعديله من حساب الأسرة.
          </p>
        )}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 p-3">
        <span className="text-muted-foreground">الصافي لهذا الطالب</span>
        <MoneyText
          value={money(gross + discount, cur)}
          className="font-semibold"
        />
      </div>
    </div>
  );
}
