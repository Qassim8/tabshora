import { useState } from "react";
import { toast } from "sonner";
import { LockIcon, PencilIcon, XCircleIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { MoneyText } from "@/components/ui/money-text";
import { PageSection } from "@/components/ui/page-section";
import { EmptyState } from "@/components/ui/states";
import { useCancelExpense } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { formatDateAr } from "@/shared/dates";
import { paymentMethodLabels } from "@/shared/labels";
import { money } from "@/shared/money";
import type { CashDayEntry, CashDayView, Expense } from "@/shared/schemas";

const timeOf = (iso: string) =>
  new Intl.DateTimeFormat("ar-u-nu-latn", {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));

/** «صندوق اليوم»: opening, in, out and the expected cash, the last one big. */
export function CashDayFigures({ view }: { view: CashDayView }) {
  const cur = view.cashbox.currency;
  const isToday = view.date === view.today;
  const s = view.summary;
  const backs = s.refunds.amountMinor + s.cancelledReceipts.amountMinor;
  return (
    <section
      aria-label={
        isToday ? "صندوق اليوم" : `صندوق يوم ${formatDateAr(view.date)}`
      }
      className="grid gap-4 rounded-xl border bg-card p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-title font-semibold">
          {isToday ? "صندوق اليوم" : `صندوق يوم ${formatDateAr(view.date)}`}
        </h2>
        {view.closing ? (
          <Badge variant="secondary" className="gap-1">
            <LockIcon className="size-3.5" aria-hidden />
            مقفل
          </Badge>
        ) : (
          <span className="text-small text-muted-foreground">
            {isToday ? formatDateAr(view.date) : "لم يُقفل بعد"}
          </span>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Figure label="الافتتاحي" value={money(s.openingMinor, cur)} />
        <Figure
          label="المقبوض نقداً"
          value={money(view.inMinor, cur)}
          hint={`عدد الإيصالات: ${s.receipts.count}`}
        />
        <Figure
          label="المصروف"
          value={money(view.outMinor, cur)}
          hint={backs > 0 ? "مع الاستردادات والإلغاءات" : undefined}
        />
        <Figure
          label="المتوقع في الصندوق"
          value={money(s.expectedMinor, cur)}
          strong
        />
      </dl>
      {view.closing && (
        <dl className="grid grid-cols-2 gap-3 border-t pt-4 md:grid-cols-4">
          <Figure
            label="المعدود"
            value={money(view.closing.countedMinor, cur)}
          />
          <Figure
            label={
              view.closing.differenceMinor < 0
                ? "العجز"
                : view.closing.differenceMinor > 0
                  ? "الزيادة"
                  : "الفرق"
            }
            value={money(Math.abs(view.closing.differenceMinor), cur)}
            tone={view.closing.differenceMinor === 0 ? undefined : "warn"}
          />
          <Figure
            label="المُسلَّم للإدارة"
            value={money(view.closing.handedOverMinor, cur)}
          />
          <Figure
            label="المرحَّل لليوم التالي"
            value={money(view.closing.carriedMinor, cur)}
          />
          {view.closing.notes && (
            <p className="col-span-full text-small text-muted-foreground">
              ملاحظة: {view.closing.notes}
            </p>
          )}
          <p className="col-span-full text-caption text-muted-foreground">
            أقفله {view.closing.closedByName}
          </p>
        </dl>
      )}
      {s.nonCash.length > 0 && (
        <div className="grid gap-1 border-t pt-4">
          <h3 className="text-small font-semibold">
            غير نقدي (لا يدخل الصندوق)
          </h3>
          <ul className="grid gap-1 text-small text-muted-foreground">
            {s.nonCash.map((n) => (
              <li
                key={n.method}
                className="flex flex-wrap justify-between gap-2"
              >
                <span>{paymentMethodLabels[n.method]}</span>
                <span className="flex gap-3">
                  {n.inMinor > 0 && <MoneyText value={money(n.inMinor, cur)} />}
                  {n.outMinor > 0 && (
                    <span>
                      خارج: <MoneyText value={money(n.outMinor, cur)} />
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function Figure({
  label,
  value,
  hint,
  strong,
  tone,
}: {
  label: string;
  value: { amountMinor: number; currency: string };
  hint?: string;
  strong?: boolean;
  tone?: "warn";
}) {
  return (
    <div
      className={cn(
        "grid content-start gap-1 rounded-lg p-3",
        strong ? "bg-primary-subtle" : "bg-muted/60",
      )}
    >
      <dt className="text-small text-muted-foreground">{label}</dt>
      <dd>
        <MoneyText
          value={value}
          className={cn(
            "font-bold",
            strong ? "text-title text-primary" : "text-lead",
            tone === "warn" && "text-destructive",
          )}
        />
      </dd>
      {hint && <dd className="text-caption text-muted-foreground">{hint}</dd>}
    </div>
  );
}

/**
 * What happened in the drawer this day, newest first, in plain words.
 * An expense can be edited or cancelled from here when allowed.
 */
export function CashDayEntries({
  view,
  onEdit,
  onOpenReceipt,
}: {
  view: CashDayView;
  onEdit: (e: Expense) => void;
  onOpenReceipt: (paymentId: string) => void;
}) {
  const [cancelling, setCancelling] = useState<CashDayEntry | null>(null);
  const [cancelKey, setCancelKey] = useState("");
  const cancel = useCancelExpense();
  const cur = view.cashbox.currency;
  return (
    <PageSection
      title={view.date === view.today ? "ما جرى اليوم" : "ما جرى في هذا اليوم"}
      description="الإيصالات والمصروفات، الأحدث أولاً."
    >
      {view.entries.length === 0 ? (
        <EmptyState
          title="لا شيء بعد"
          description="تظهر هنا الإيصالات والمصروفات عند تسجيلها."
        />
      ) : (
        <ul className="grid divide-y">
          {view.entries.map((e) => {
            const cash = e.method === "cash";
            return (
              <li
                key={e.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]"
              >
                <div className="grid min-w-0 gap-0.5">
                  <span className="flex flex-wrap items-center gap-2 font-medium">
                    {e.paymentId ? (
                      <button
                        type="button"
                        onClick={() => onOpenReceipt(e.paymentId ?? "")}
                        className="text-start hover:underline focus-visible:underline focus-visible:outline-none"
                      >
                        <bdi>{e.title}</bdi>
                      </button>
                    ) : (
                      <span>{e.title}</span>
                    )}
                    {!cash && (
                      <Badge variant="outline">
                        {paymentMethodLabels[e.method]} · لا يدخل الصندوق
                      </Badge>
                    )}
                    {e.expense?.status === "cancelled" &&
                      e.kind === "expense" && (
                        <Badge variant="secondary">ملغى</Badge>
                      )}
                  </span>
                  <span className="text-small break-words text-muted-foreground">
                    {[e.detail, timeOf(e.at)].filter(Boolean).join(" · ")}
                  </span>
                </div>
                <MoneyText
                  value={money(e.amountMinor, cur)}
                  signed
                  className={cn(
                    "text-lead font-semibold",
                    !cash && "text-muted-foreground",
                  )}
                />
                {e.expense && (e.expense.canEdit || e.expense.canCancel) && (
                  <div className="col-span-2 flex justify-end gap-1 sm:col-span-1">
                    {e.expense.canEdit && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => e.expense && onEdit(e.expense)}
                        aria-label={`تعديل المصروف: ${e.detail ?? ""}`}
                      >
                        <PencilIcon aria-hidden />
                        تعديل
                      </Button>
                    )}
                    {e.expense.canCancel && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive"
                        onClick={() => {
                          setCancelKey(crypto.randomUUID());
                          setCancelling(e);
                        }}
                        aria-label={`إلغاء المصروف: ${e.detail ?? ""}`}
                      >
                        <XCircleIcon aria-hidden />
                        إلغاء
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(o) => !o && setCancelling(null)}
        title="إلغاء المصروف"
        tone="destructive"
        description={
          cancelling?.expense?.dayClosed
            ? "يومه مقفل: يُسجَّل الإلغاء في صندوق اليوم، ويبقى اليوم المقفل كما هو."
            : "يعود المبلغ إلى نقد يومه، ويبقى المصروف في السجل ملغى."
        }
        confirmLabel="إلغاء المصروف"
        cancelLabel="تراجع"
        requireReason
        reasonLabel="سبب الإلغاء"
        reasonMinLength={3}
        onConfirm={async (reason) => {
          if (!cancelling?.expense) return;
          try {
            await cancel.mutateAsync({
              id: cancelling.expense.id,
              input: { reason: reason ?? "" },
              key: cancelKey,
            });
            toast.success("أُلغي المصروف");
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "تعذّر الإلغاء");
            throw err;
          }
        }}
      />
    </PageSection>
  );
}
