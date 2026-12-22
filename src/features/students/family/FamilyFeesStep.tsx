import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/ui/money-input";
import { MoneyText } from "@/components/ui/money-text";
import { Notice } from "@/components/ui/notice";
import { QueryState } from "@/components/ui/query-state";
import { PaymentDates } from "@/features/families/components/PaymentDates";
import { useFamilyFeesDraft } from "@/hooks/queries";
import { siblingPositionText } from "@/shared/labels";
import { money } from "@/shared/money";
import type { FamilyFeesDraft, FamilyFeesParams } from "@/shared/schemas";
import {
  familyLinesOf,
  familyTotalsOf,
  familyYearOf,
  feeRowsOf,
  type FamilyFeesValues,
} from "./familyFees";

type Props = {
  params: FamilyFeesParams;
  names: string[];
  /** The editor hands its state to the sheet on every change. */
  onState: (s: { values: FamilyFeesValues; draft: FamilyFeesDraft }) => void;
};

/** Step 3: the fees of every child, the sibling discount, one set of dates. */
export function FamilyFeesStep({ params, names, onState }: Props) {
  const q = useFamilyFeesDraft(params);
  return (
    <QueryState query={q}>
      {(draft) => (
        <FeesEditor draft={draft} names={names} onState={onState} />
      )}
    </QueryState>
  );
}

function FeesEditor({
  draft,
  names,
  onState,
}: {
  draft: FamilyFeesDraft;
  names: string[];
  onState: Props["onState"];
}) {
  const [values, setValues] = useState<FamilyFeesValues>(() => ({
    children: draft.children.map((c) => ({ items: feeRowsOf(c), apply: false })),
    customLines: null,
    datesLater: false,
  }));
  const update = (next: FamilyFeesValues) => setValues(next);
  // The sheet reads the state from a ref when saving.
  useEffect(() => {
    onState({ values, draft });
  }, [values, draft, onState]);

  const cur = draft.currency;
  const totals = familyTotalsOf(values, draft);
  const anyOffer = totals.perChild.some((r) => r.offered.length > 0);
  const allApplied = values.children.every(
    (c, i) =>
      c.apply || (totals.perChild[i]?.offered.length ?? 0) === 0,
  );
  const setApply = (apply: boolean) =>
    update({
      ...values,
      customLines: null,
      children: values.children.map((c) => ({ ...c, apply })),
    });
  const lines = familyLinesOf(values, draft);
  const year = familyYearOf(draft, totals.netMinor);
  const later = values.datesLater;

  return (
    <div className="grid gap-6">
      {draft.earlierChildren.length > 0 && (
        <Notice tone="info" title={`مع ${draft.guardianName ?? "ولي الأمر"}`}>
          <p>
            لديه {draft.earlierChildren.length} من الأبناء المسجّلين، وهم
            يُحتسبون في ترتيب الإخوة للخصم.
          </p>
        </Notice>
      )}

      {values.children.map((c, ci) => {
        const d = draft.children[ci];
        const r = totals.perChild[ci];
        return (
          <section
            key={ci}
            aria-label={`رسوم ${names[ci] ?? `الابن ${ci + 1}`}`}
            className="grid gap-3 rounded-xl border bg-card p-4"
          >
            <div className="grid gap-0.5">
              <h3 className="font-semibold">{names[ci] || `الابن ${ci + 1}`}</h3>
              {d && (
                <span className="text-small text-muted-foreground">
                  {siblingPositionText(d.siblingOrder, draft.siblingOrderBy)}
                </span>
              )}
            </div>
            {c.items.length === 0 && (
              <p className="text-small text-muted-foreground">
                لا توجد أسعار لهذا الصف. أضفها من «أسعار الصفوف» في الإعدادات.
              </p>
            )}
            {c.items.map((row, ri) => (
              <div
                key={row.feeItemId}
                className="grid grid-cols-[1fr_auto] items-center gap-3 sm:grid-cols-[1fr_12rem]"
              >
                <div className="flex items-center gap-3">
                  <Checkbox
                    id={`fee-${ci}-${ri}`}
                    checked={row.included}
                    onCheckedChange={(v) =>
                      update({
                        ...values,
                        customLines: null,
                        children: values.children.map((x, xi) =>
                          xi !== ci
                            ? x
                            : {
                                ...x,
                                items: x.items.map((y, yi) =>
                                  yi === ri
                                    ? { ...y, included: v === true }
                                    : y,
                                ),
                              },
                        ),
                      })
                    }
                  />
                  <Label htmlFor={`fee-${ci}-${ri}`}>{row.name}</Label>
                </div>
                <MoneyInput
                  currency={cur}
                  aria-label={`مبلغ ${row.name} لـ${names[ci] || `الابن ${ci + 1}`}`}
                  disabled={!row.included}
                  value={row.amountMinor}
                  onChange={(v) =>
                    update({
                      ...values,
                      customLines: null,
                      children: values.children.map((x, xi) =>
                        xi !== ci
                          ? x
                          : {
                              ...x,
                              items: x.items.map((y, yi) =>
                                yi === ri ? { ...y, amountMinor: v } : y,
                              ),
                            },
                      ),
                    })
                  }
                />
              </div>
            ))}
            {r && r.discountMinor > 0 && (
              <p className="text-small text-success">
                بعد الخصم: <MoneyText value={money(r.netMinor, cur)} />{" "}
                <span className="text-muted-foreground">
                  (وفّر <MoneyText value={money(r.discountMinor, cur)} />)
                </span>
              </p>
            )}
          </section>
        );
      })}

      {anyOffer && (
        <section
          aria-label="خصم الإخوة"
          className="grid gap-3 rounded-xl border-2 border-primary/50 bg-primary/5 p-4"
        >
          <h3 className="font-semibold">خصم الإخوة مقترح</h3>
          <ul className="grid gap-1 text-small">
            {totals.perChild.flatMap((r, i) =>
              r.offered.map((o) => (
                <li key={`${i}-${o.preset.id}`}>
                  {names[i] || `الابن ${i + 1}`}: {o.preset.name} ←{" "}
                  <MoneyText value={money(o.amountMinor, cur)} />
                </li>
              )),
            )}
          </ul>
          <p className="text-small">
            يوفّر على الأسرة:{" "}
            <strong>
              <MoneyText
                value={money(
                  totals.perChild.reduce(
                    (s, r) =>
                      s + r.offered.reduce((t, o) => t + o.amountMinor, 0),
                    0,
                  ),
                  cur,
                )}
              />
            </strong>
          </p>
          {draft.canGrantDiscount ? (
            allApplied ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-small font-medium text-success">
                  طُبّق الخصم على كل الأبناء المستحقين
                </span>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11"
                  onClick={() => setApply(false)}
                >
                  إلغاء الخصم
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                className="h-11 justify-self-start"
                onClick={() => setApply(true)}
              >
                تطبيق لكل الأبناء
              </Button>
            )
          ) : (
            <p className="text-small text-muted-foreground">
              الخصم يمنحه المالك أو المحاسب. سيظهر لهم الاقتراح في صفحة ولي الأمر.
            </p>
          )}
        </section>
      )}
      {draft.earlierChildren.some((e) => e.newlyEligiblePresetIds.length > 0) && (
        <Notice tone="info" title="تغيّر ترتيب الأبناء المسجّلين سابقاً">
          <p>
            بعد إضافة هؤلاء الأبناء يستحق{" "}
            {draft.earlierChildren
              .filter((e) => e.newlyEligiblePresetIds.length > 0)
              .map((e) => e.fullName)
              .join("، ")}{" "}
            خصماً لم يكن مطبقاً. يُطبَّق من صفحة ولي الأمر بعد الحفظ.
          </p>
        </Notice>
      )}

      <section className="grid gap-3" aria-label="مواعيد الدفع">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-semibold">مواعيد الدفع للأسرة كلها</h3>
          <span className="text-small">
            المطلوب:{" "}
            <strong>
              <MoneyText value={money(totals.netMinor, cur)} />
            </strong>
            {draft.familySchedule && (
              <span className="text-muted-foreground">
                {" "}
                (الإجمالي مع ما سبق{" "}
                <MoneyText value={money(year.netMinor, cur)} />)
              </span>
            )}
          </span>
        </div>
        {later ? (
          <Notice tone="info" title="المواعيد لاحقاً">
            <p>لن تُنشأ مواعيد الآن، ويمكنك ضبطها من صفحة ولي الأمر.</p>
            <Button
              type="button"
              variant="outline"
              className="mt-2 h-11"
              onClick={() => update({ ...values, datesLater: false })}
            >
              تحديد المواعيد الآن
            </Button>
          </Notice>
        ) : (
          <>
            <PaymentDates
              currency={cur}
              lines={lines}
              netMinor={year.netMinor}
              paidMinor={year.paidMinor}
              today={draft.today}
              canEdit
              payerName={draft.guardianName ?? undefined}
              onChange={(next) => update({ ...values, customLines: next })}
            />
            <div className="flex flex-wrap gap-2">
              {values.customLines && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-11"
                  onClick={() => update({ ...values, customLines: null })}
                >
                  إعادة حساب المواعيد
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                className="h-11"
                onClick={() => update({ ...values, datesLater: true })}
              >
                لاحقاً
              </Button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
