import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Label } from "@/components/ui/label";
import { MoneyText } from "@/components/ui/money-text";
import { QueryState } from "@/components/ui/query-state";
import { SheetPanel } from "@/components/ui/sheet";
import { EmptyState } from "@/components/ui/states";
import { WriteButton } from "@/components/ui/write-button";
import { useApplyPriceList, usePriceListApplyPreview } from "@/hooks/queries";
import { useFormKey } from "@/hooks/useFormKey";
import { money } from "@/shared/money";
import type { Id, PriceListApplyRow } from "@/shared/schemas";
import { useAppContext } from "@/stores/appContext";

const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "تعذّر تطبيق أسعار الصفوف؛ حاول مرة أخرى";

/** Sum of the chosen rows, one figure per currency. */
function totalsOf(rows: PriceListApplyRow[]) {
  const by = new Map<string, number>();
  for (const r of rows)
    by.set(r.currency, (by.get(r.currency) ?? 0) + r.totalMinor);
  return [...by.entries()].map(([currency, amountMinor]) => ({
    currency,
    amountMinor,
  }));
}

/**
 * Charges from the price list for enrolled students who have no fees this
 * year: a preview of each student's items, then a confirmation. Discounts
 * are not applied; the family gets the default schedule.
 */
export function ApplyPriceListSheet({
  onOpenChange,
}: {
  onOpenChange: (open: boolean) => void;
}) {
  const preview = usePriceListApplyPreview();
  const academicYearId = useAppContext((s) => s.academicYearId);
  const rows = preview.data ?? [];
  const ready = rows.filter((r) => r.blockedReason === null);
  const blocked = rows.filter((r) => r.blockedReason !== null);
  /** null = every ready student (the default once the preview loads). */
  const [picked, setPicked] = useState<Set<Id> | null>(null);
  const chosen = picked ?? new Set(ready.map((r) => r.studentId));
  const [confirming, setConfirming] = useState(false);
  const apply = useApplyPriceList();
  const key = useFormKey();
  const selected = ready.filter((r) => chosen.has(r.studentId));
  const allChosen = selected.length === ready.length && ready.length > 0;
  const setChosen = (next: Set<Id>) => setPicked(next);

  const toggle = (id: Id, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(id);
    else next.delete(id);
    setChosen(next);
  };

  return (
    <SheetPanel
      open
      onOpenChange={onOpenChange}
      size="lg"
      title="تطبيق أسعار الصفوف"
      description="على الطلاب المقيدين هذا العام ولا رسوم عليهم بعد."
      footer={
        <>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
          >
            إغلاق
          </Button>
          <div className="flex-1" />
          <WriteButton
            disabled={selected.length === 0}
            onClick={() => setConfirming(true)}
          >
            تطبيق على المحددين: {selected.length}
          </WriteButton>
        </>
      }
    >
      <QueryState query={preview}>
        {() =>
          rows.length === 0 ? (
            <EmptyState
              title="لا طلاب بلا رسوم"
              description="كل الطلاب المقيدين في هذا العام لهم رسوم محددة."
            />
          ) : (
            <div className="grid gap-5">
              <p className="text-small text-muted-foreground">
                يُسجَّل على كل طالب سعر صفه، وتُحدَّد لولي الأمر مواعيد الدفع
                الافتراضية إن لم تكن له مواعيد. الخصومات المقترحة لا تُطبَّق هنا؛
                تُمنح من صفحة ولي الأمر.
              </p>

              {ready.length > 0 && (
                <section aria-label="جاهزون للتطبيق" className="grid gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="apply-all"
                        checked={allChosen}
                        onCheckedChange={(c) =>
                          setChosen(
                            c === true
                              ? new Set(ready.map((r) => r.studentId))
                              : new Set(),
                          )
                        }
                      />
                      <Label htmlFor="apply-all">
                        تحديد الكل:{" "}
                        <span className="tabular">{ready.length}</span>
                      </Label>
                    </div>
                    <span className="text-small text-muted-foreground">
                      الإجمالي:{" "}
                      {totalsOf(selected).map((t, i) => (
                        <span key={t.currency}>
                          {i > 0 && " و"}
                          <MoneyText value={money(t.amountMinor, t.currency)} />
                        </span>
                      ))}
                      {selected.length === 0 && "—"}
                    </span>
                  </div>
                  <ul className="grid gap-2">
                    {ready.map((r) => {
                      const id = `apply-${r.studentId}`;
                      return (
                        <li
                          key={r.studentId}
                          className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-1 rounded-lg border p-3"
                        >
                          <Checkbox
                            id={id}
                            className="mt-0.5"
                            checked={chosen.has(r.studentId)}
                            onCheckedChange={(c) =>
                              toggle(r.studentId, c === true)
                            }
                          />
                          <div className="grid min-w-0 gap-1">
                            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                              <Label htmlFor={id} className="min-w-0">
                                {r.fullName}
                              </Label>
                              <MoneyText
                                value={money(r.totalMinor, r.currency)}
                                className="font-medium"
                              />
                            </div>
                            <p className="text-caption text-muted-foreground">
                              {r.gradeName} / {r.sectionName}
                              {r.guardianName &&
                                `، ولي الأمر ${r.guardianName}`}
                            </p>
                            <p className="text-caption text-muted-foreground">
                              {r.items.map((i, n) => (
                                <span key={i.feeItemId}>
                                  {n > 0 && "، "}
                                  {i.name}{" "}
                                  <MoneyText
                                    value={money(i.amountMinor, r.currency)}
                                  />
                                </span>
                              ))}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              {blocked.length > 0 && (
                <section
                  aria-label="لا يمكن التطبيق عليهم"
                  className="grid gap-2"
                >
                  <h3 className="font-medium">
                    لا يمكن التطبيق عليهم:{" "}
                    <span className="tabular">{blocked.length}</span>
                  </h3>
                  <ul className="grid gap-2">
                    {blocked.map((r) => (
                      <li
                        key={r.studentId}
                        className="grid gap-0.5 rounded-lg border border-dashed p-3"
                      >
                        <span className="font-medium">{r.fullName}</span>
                        <span className="text-caption text-muted-foreground">
                          {r.gradeName} / {r.sectionName}: {r.blockedReason}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )
        }
      </QueryState>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="تطبيق أسعار الصفوف على الطلاب المحددين؟"
        description={`الطلاب المحددون: ${selected.length}. تُسجَّل الرسوم على حسابات أسرهم وتظهر في جداولها، ويمكن تعديل رسوم أي طالب بعدها من ملفه.`}
        confirmLabel="تطبيق"
        onConfirm={async () => {
          if (!academicYearId) return;
          try {
            const { applied } = await apply.mutateAsync({
              key,
              input: {
                academicYearId,
                studentIds: selected.map((r) => r.studentId),
              },
            });
            toast.success(`طُبّقت أسعار الصفوف على الطلاب: ${applied}`);
            setConfirming(false);
            onOpenChange(false);
          } catch (e) {
            toast.error(errorText(e));
          }
        }}
      />
    </SheetPanel>
  );
}
