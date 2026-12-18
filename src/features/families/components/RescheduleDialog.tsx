import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MoneyText } from "@/components/ui/money-text";
import { formatDateAr } from "@/shared/dates";
import {
  addMonths,
  comingDates,
  datesFrom,
  rescheduleRemaining,
} from "@/shared/finance";
import { money } from "@/shared/money";
import type { CurrencyCode, IsoDate, ScheduleLine } from "@/shared/schemas";

const COUNTS = Array.from({ length: 12 }, (_, i) => i + 1);
const INTERVALS = [
  { months: 1, label: "شهر" },
  { months: 2, label: "شهرين" },
  { months: 3, label: "ثلاثة أشهر" },
] as const;

const selectClass =
  "h-11 rounded-md border bg-background px-3 text-base font-medium shadow-xs focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none sm:h-9 sm:text-sm";

/**
 * «تغيير التقسيط»: «قسّم المتبقي على [N] دفعات، كل [شهر]، ابتداءً من
 * [تاريخ]» with the new dates shown as you choose. What was paid keeps its
 * dates; the rest is split equally (the remainder on the last payment).
 */
export function RescheduleDialog({
  currency: cur,
  lines,
  netMinor,
  paidMinor,
  today,
  payerName,
  onOpenChange,
  onSave,
}: {
  currency: CurrencyCode;
  lines: readonly ScheduleLine[];
  netMinor: number;
  paidMinor: number;
  today: IsoDate;
  payerName?: string;
  onOpenChange: (open: boolean) => void;
  onSave: (lines: ScheduleLine[]) => Promise<void>;
}) {
  const id = useId();
  const coming = comingDates(lines, netMinor, paidMinor, today);
  const [count, setCount] = useState(
    Math.max(1, Math.min(12, lines.length > 0 ? coming.length : 5)),
  );
  const [every, setEvery] = useState(1);
  const [start, setStart] = useState<IsoDate | null>(
    coming[0] ?? addMonths(today, 1),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remaining = Math.max(0, netMinor - paidMinor);
  // Without dates yet, what was already paid becomes one paid line today.
  const base: ScheduleLine[] =
    lines.length > 0
      ? [...lines]
      : paidMinor > 0
        ? [{ dueDate: today, amountMinor: paidMinor, label: "ما دُفع" }]
        : [];
  const preview =
    start === null
      ? []
      : rescheduleRemaining(
          base,
          netMinor,
          paidMinor,
          datesFrom(start, count, every),
        );
  const kept = preview.filter((l) => start !== null && l.dueDate < start);
  const fresh = preview.filter((l) => start !== null && l.dueDate >= start);

  return (
    <Dialog open onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {lines.length > 0 ? "تغيير التقسيط" : "تحديد مواعيد الدفع"}
          </DialogTitle>
          <DialogDescription>
            {payerName ? `المتبقي على ${payerName}: ` : "المتبقي: "}
            <MoneyText
              value={money(remaining, cur)}
              className="font-semibold"
            />
          </DialogDescription>
        </DialogHeader>

        <fieldset className="grid gap-3">
          <legend className="sr-only">طريقة التقسيط</legend>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-3 text-base leading-loose">
            <label htmlFor={`${id}-count`}>قسّم المتبقي على</label>
            <select
              id={`${id}-count`}
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className={selectClass}
            >
              {COUNTS.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <span>{count === 1 ? "دفعة" : "دفعات"}،</span>
            {count > 1 && (
              <>
                <label htmlFor={`${id}-interval`}>كل</label>
                <select
                  id={`${id}-interval`}
                  value={every}
                  onChange={(e) => setEvery(Number(e.target.value))}
                  className={selectClass}
                >
                  {INTERVALS.map((o) => (
                    <option key={o.months} value={o.months}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </>
            )}
            <label htmlFor={`${id}-start`}>ابتداءً من</label>
          </p>
          <DateInput
            id={`${id}-start`}
            value={start}
            onChange={setStart}
            min={today}
            className="sm:max-w-56"
          />
        </fieldset>

        <section aria-label="المواعيد الجديدة" className="grid gap-2">
          <h3 className="text-small font-medium">المواعيد الجديدة</h3>
          {start === null ? (
            <p className="text-small text-muted-foreground">
              اختر تاريخ أول دفعة لترى المواعيد.
            </p>
          ) : (
            <ol className="grid max-h-64 gap-1 overflow-y-auto rounded-lg border p-3 text-small">
              {kept.map((l, i) => (
                <li
                  key={`k${i}`}
                  className="flex justify-between gap-3 text-muted-foreground"
                >
                  <span>{formatDateAr(l.dueDate)} (مدفوع، يبقى كما هو)</span>
                  <MoneyText value={money(l.amountMinor, cur)} />
                </li>
              ))}
              {fresh.map((l, i) => (
                <li key={`n${i}`} className="flex justify-between gap-3">
                  <span>{formatDateAr(l.dueDate)}</span>
                  <MoneyText
                    value={money(l.amountMinor, cur)}
                    className="font-medium"
                  />
                </li>
              ))}
            </ol>
          )}
        </section>

        {error && (
          <p role="alert" className="text-small text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button
            type="button"
            className="h-11 sm:h-9"
            disabled={saving || preview.length === 0}
            onClick={async () => {
              setSaving(true);
              setError(null);
              try {
                await onSave(preview);
              } catch (e) {
                setError(
                  e instanceof Error ? e.message : "تعذّر الحفظ. أعد المحاولة.",
                );
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving ? "جارٍ الحفظ…" : "حفظ المواعيد"}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-11 sm:h-9"
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            إلغاء
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
