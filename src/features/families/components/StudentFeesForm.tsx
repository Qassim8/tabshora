import { useId } from "react";
import {
  useFieldArray,
  useFormState,
  useWatch,
  type UseFormReturn,
} from "react-hook-form";
import { CheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/ui/money-input";
import { MoneyText } from "@/components/ui/money-text";
import { Notice } from "@/components/ui/notice";
import { presetAmount } from "@/shared/finance";
import { siblingPositionText } from "@/shared/labels";
import { money } from "@/shared/money";
import type { StudentFeesDraft } from "@/shared/schemas";
import {
  linesOf,
  payerPart,
  payerYearOf,
  studentNetOf,
  suggestionsOf,
  targetItem,
  type FeesFormValues,
} from "../hooks/useStudentFeesForm";
import { DiscountAlerts } from "./DiscountAlerts";
import { PaymentDates } from "./PaymentDates";

/**
 * The fees of one student (DEC-025/028): the yearly fees from the grade
 * prices, editable; the suggested discount with a button to accept it; and
 * the payer's payment dates, editable with the payer page's component. The
 * caller supplies the <Form>.
 */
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
  const customLines =
    useWatch({ control: form.control, name: "customLines" }) ?? null;
  const { errors, isSubmitted } = useFormState({ control: form.control });

  const values = { items, acceptedPresetIds: accepted, customLines };
  const suggested = suggestionsOf(draft);
  const target = targetItem(items);
  const cur = draft.currency;
  const net = studentNetOf(values, draft);
  const year = payerYearOf(draft, net.netMinor);
  const lines = linesOf(values, draft);
  const linesTotal = lines.reduce((s, l) => s + l.amountMinor, 0);
  const tooMuch = customLines !== null && linesTotal > year.netMinor;
  const payer = draft.guardianName;

  return (
    <div className="grid gap-6">
      <section className="grid gap-3" aria-labelledby={`${formId}-items`}>
        <h3 id={`${formId}-items`} className="font-semibold">
          الرسوم السنوية
        </h3>
        <p className="text-small text-muted-foreground">
          المبالغ من أسعار الصفوف، ويمكن تعديلها لهذا الطالب.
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
                      مسجّلة من قبل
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
                {f.frozenMinor > 0 && (
                  <p className="col-span-full text-small text-muted-foreground">
                    منها{" "}
                    <MoneyText
                      value={money(f.frozenMinor, cur)}
                      className="font-medium text-foreground"
                    />{" "}
                    مسجّلة قبل تغيير ولي الأمر الدافع، ولا تتغيّر من هنا.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {suggested.length > 0 && (
        <section
          className="grid gap-3 rounded-xl border-2 border-primary/40 bg-primary/5 p-4"
          aria-labelledby={`${formId}-disc`}
        >
          <h3 id={`${formId}-disc`} className="text-lead font-semibold">
            خصم مقترح
          </h3>
          <p className="text-small text-muted-foreground">
            {siblingPositionText(draft.siblingOrder, draft.siblingOrderBy)}. لا
            يُطبَّق الخصم إلا إذا ضغطت «تطبيق».
          </p>
          {!draft.canGrantDiscount && (
            <Notice tone="info">
              الخصم يمنحه المالك أو المحاسب؛ يطبّقه أحدهما لاحقاً من صفحة ولي
              الأمر.
            </Notice>
          )}
          <ul className="grid gap-2">
            {suggested.map((p) => {
              const on = accepted.includes(p.id);
              const amount = target
                ? presetAmount(p, payerPart(target))
                : 0;
              return (
                <li
                  key={p.id}
                  className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3"
                >
                  <span className="grid min-w-0 gap-0.5">
                    <span className="font-medium">{p.name}</span>
                    {target && (
                      <span className="text-small text-muted-foreground">
                        يوفّر على {target.name}:{" "}
                        <MoneyText
                          value={money(Math.abs(amount), cur)}
                          className="font-semibold text-foreground"
                        />
                      </span>
                    )}
                  </span>
                  {draft.canGrantDiscount && target && (
                    <Button
                      type="button"
                      variant={on ? "outline" : "primary"}
                      className="h-11 min-w-28 sm:h-10"
                      aria-pressed={on}
                      onClick={() =>
                        form.setValue(
                          "acceptedPresetIds",
                          on
                            ? accepted.filter((x) => x !== p.id)
                            : [...accepted, p.id],
                          { shouldDirty: true },
                        )
                      }
                    >
                      {on ? (
                        <>
                          <CheckIcon />
                          مطبّق، إلغاء
                        </>
                      ) : (
                        "تطبيق"
                      )}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {draft.familyAccountId !== null && draft.otherAlerts.length > 0 && (
        <section className="grid gap-3" aria-labelledby={`${formId}-alerts`}>
          <h3 id={`${formId}-alerts`} className="font-semibold">
            خصومات لإخوته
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

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 p-3">
        <span className="text-muted-foreground">المطلوب لهذا الطالب</span>
        <MoneyText
          value={money(net.netMinor, cur)}
          className="text-lg font-semibold"
        />
      </div>

      <section className="grid gap-3" aria-labelledby={`${formId}-dates`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id={`${formId}-dates`} className="font-semibold">
            مواعيد الدفع
          </h3>
          {customLines !== null && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                form.setValue("customLines", null, { shouldDirty: true })
              }
            >
              إعادة حساب المواعيد
            </Button>
          )}
        </div>
        <p className="text-small text-muted-foreground">
          {payer
            ? `مواعيد ${payer} لكل أبنائه هذا العام، ومنها رسوم هذا الطالب.`
            : "مواعيد دفع ولي الأمر هذا العام. يمكنك تعديل أي موعد."}
        </p>
        {tooMuch && (
          <Notice tone="warning" title="الرسوم تغيّرت بعد تعديل المواعيد">
            مجموع المواعيد أكبر من المطلوب الآن. اضغط «إعادة حساب المواعيد».
          </Notice>
        )}
        <PaymentDates
          currency={cur}
          lines={lines}
          netMinor={year.netMinor}
          paidMinor={year.paidMinor}
          today={draft.today}
          canEdit
          payerName={payer ?? undefined}
          onChange={(next) =>
            form.setValue("customLines", next, { shouldDirty: true })
          }
        />
      </section>
    </div>
  );
}
