import { useId, useState } from "react";
import { CalendarClockIcon, PencilIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/ui/money-input";
import { MoneyText } from "@/components/ui/money-text";
import { Notice } from "@/components/ui/notice";
import { StatusBadge } from "@/components/ui/status-badge";
import { useIsPhone } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { formatDateAr } from "@/shared/dates";
import { scheduleStatus, sortLines } from "@/shared/finance";
import { formatMoney, money } from "@/shared/money";
import type { CurrencyCode, Id, IsoDate, ScheduleLine } from "@/shared/schemas";
import { RescheduleDialog } from "./RescheduleDialog";

export type PaymentDatesProps = {
  currency: CurrencyCode;
  /** The saved (or proposed) lines; shown sorted by date. */
  lines: readonly ScheduleLine[];
  /** What is due this year for the payer, and what was paid of it. */
  netMinor: number;
  paidMinor: number;
  today: IsoDate;
  canEdit: boolean;
  /**
   * The whole new list. A rejected promise keeps the edit open and shows its
   * message; the family page saves (with the key made when the edit opened),
   * registration only keeps it in the form.
   */
  onChange: (lines: ScheduleLine[], key: Id) => void | Promise<void>;
  /** Who pays, for «المتبقي على [الاسم]». */
  payerName?: string;
};

type Draft = {
  index: number;
  dueDate: IsoDate | null;
  amountMinor: number | null;
  key: Id;
};

const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "تعذّر الحفظ. أعد المحاولة.";

/**
 * «مواعيد الدفع» (DEC-026/028): when each payment is due, in plain status
 * words. A date and amount are edited in place (a small dialog on a phone);
 * «تغيير التقسيط» spreads what is left over new dates with a live preview.
 * The same component serves the payer's page and the registration's fees step.
 */
export function PaymentDates({
  currency: cur,
  lines,
  netMinor,
  paidMinor,
  today,
  canEdit,
  onChange,
  payerName,
}: PaymentDatesProps) {
  const isPhone = useIsPhone();
  const sorted = sortLines(lines);
  const status = scheduleStatus(sorted, netMinor, paidMinor, today);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** The open «تغيير التقسيط» dialog's key, or null. */
  const [reschedule, setReschedule] = useState<Id | null>(null);
  const remaining = Math.max(0, netMinor - paidMinor);
  const scheduled = sorted.reduce((s, l) => s + l.amountMinor, 0);
  const unscheduled =
    sorted.length > 0 ? Math.max(0, netMinor - status.scheduledMinor) : 0;

  const open = (index: number) => {
    const l = sorted[index];
    if (!l) return;
    setError(null);
    setDraft({
      index,
      dueDate: l.dueDate,
      amountMinor: l.amountMinor,
      key: crypto.randomUUID(),
    });
  };
  const close = () => {
    setDraft(null);
    setError(null);
  };
  const save = async () => {
    if (!draft) return;
    if (draft.dueDate === null) return setError("اختر تاريخ الدفعة.");
    if (draft.amountMinor === null || draft.amountMinor <= 0)
      return setError("اكتب مبلغاً أكبر من صفر.");
    const next = sorted.map((l, i) =>
      i === draft.index
        ? {
            ...l,
            dueDate: draft.dueDate ?? l.dueDate,
            amountMinor: draft.amountMinor ?? 0,
          }
        : l,
    );
    const total = next.reduce((s, l) => s + l.amountMinor, 0);
    if (total > netMinor)
      return setError(
        `مجموع المواعيد سيصبح أكبر من المطلوب (${formatMoney(money(netMinor, cur))}). خفّض المبلغ.`,
      );
    setSaving(true);
    try {
      await onChange(sortLines(next), draft.key);
      close();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const editing = draft !== null;
  const editingLine = draft ? sorted[draft.index] : undefined;

  return (
    <div className="grid gap-3">
      {sorted.length === 0 ? (
        <p className="rounded-xl border border-dashed p-4 text-small text-muted-foreground">
          لا مواعيد دفع بعد: يظهر المتبقي فقط ولا يُحسب متأخر.
        </p>
      ) : (
        <ol className="grid gap-2" aria-label="مواعيد الدفع">
          {status.lines.map((l, i) => {
            const inline = !isPhone && draft?.index === i;
            const editable = canEdit && l.state !== "paid";
            return (
              <li
                key={`${l.dueDate}-${i}`}
                className={cn(
                  "rounded-xl border bg-card",
                  l.state === "overdue" &&
                    "border-warning/50 bg-warning-subtle",
                  l.effectiveMinor <= 0 && "opacity-60",
                )}
              >
                {inline ? (
                  <LineEditor
                    currency={cur}
                    label={l.label}
                    draft={draft}
                    onDraft={setDraft}
                    error={error}
                    saving={saving}
                    onSave={() => void save()}
                    onCancel={close}
                  />
                ) : (
                  <LineRow
                    line={l}
                    currency={cur}
                    editable={editable && !editing}
                    onEdit={() => open(i)}
                    tapToEdit={isPhone && editable}
                    stacked={isPhone}
                    today={today}
                  />
                )}
              </li>
            );
          })}
        </ol>
      )}

      {sorted.length > 0 && (
        <p className="text-small text-muted-foreground">
          مجموع المواعيد: <MoneyText value={money(scheduled, cur)} /> من المطلوب{" "}
          <MoneyText value={money(netMinor, cur)} />
        </p>
      )}
      {unscheduled > 0 && (
        <Notice tone="warning" title="مبلغ بلا موعد">
          <p>
            <MoneyText value={money(unscheduled, cur)} /> من المطلوب ليس له موعد
            دفع (رسوم أضيفت بعد تحديد المواعيد). لا يدخل في المتأخر حتى تضغط
            «تغيير التقسيط».
          </p>
        </Notice>
      )}

      {canEdit && remaining > 0 && (
        <Button
          type="button"
          variant="outline"
          className="h-11 justify-self-start sm:h-9"
          disabled={editing}
          onClick={() => setReschedule(crypto.randomUUID())}
        >
          <CalendarClockIcon />
          {sorted.length === 0 ? "تحديد مواعيد الدفع" : "تغيير التقسيط"}
        </Button>
      )}

      {isPhone && editingLine && (
        <Dialog open onOpenChange={(o) => !o && !saving && close()}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>تعديل {editingLine.label}</DialogTitle>
              <DialogDescription>
                غيّر التاريخ أو المبلغ ثم احفظ.
              </DialogDescription>
            </DialogHeader>
            <LineFields currency={cur} draft={draft} onDraft={setDraft} />
            {error && (
              <p role="alert" className="text-small text-destructive">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                className="h-11"
                disabled={saving}
                onClick={() => void save()}
              >
                {saving ? "جارٍ الحفظ…" : "حفظ"}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-11"
                disabled={saving}
                onClick={close}
              >
                إلغاء
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {reschedule && (
        <RescheduleDialog
          currency={cur}
          lines={sorted}
          netMinor={netMinor}
          paidMinor={paidMinor}
          today={today}
          payerName={payerName}
          onOpenChange={(o) => !o && setReschedule(null)}
          onSave={async (next) => {
            await onChange(next, reschedule);
            setReschedule(null);
          }}
        />
      )}
    </div>
  );
}

function LineRow({
  line: l,
  currency: cur,
  editable,
  onEdit,
  tapToEdit,
  stacked,
  today,
}: {
  today: IsoDate;
  line: ReturnType<typeof scheduleStatus>["lines"][number];
  currency: CurrencyCode;
  editable: boolean;
  onEdit: () => void;
  tapToEdit: boolean;
  /** Phones: the date on its own line, the amount and status below it. */
  stacked: boolean;
}) {
  const body = (
    <>
      <span
        className={cn(
          "grid min-w-0 gap-0.5 text-start",
          // On phones the date has the whole first line (no three-line wrap).
          stacked && "col-span-2",
        )}
      >
        <span className="font-medium">{formatDateAr(l.dueDate)}</span>
        <span className="text-small text-muted-foreground">{l.label}</span>
      </span>
      <span
        className={cn(
          "grid gap-1",
          stacked ? "justify-items-start" : "justify-items-end",
        )}
      >
        <MoneyText
          value={money(l.effectiveMinor, cur)}
          className="text-base font-semibold"
        />
        {l.coveredMinor > 0 && l.remainingMinor > 0 && (
          <span className="text-caption text-muted-foreground">
            الباقي منها: <MoneyText value={money(l.remainingMinor, cur)} />
          </span>
        )}
      </span>
      {l.state === "overdue" && l.dueDate === today ? (
        // Due today is still counted as late (DEC-026), but a payment that
        // has just been scheduled should not read as a failure.
        <Badge variant="warning" className="gap-1.5">
          <span aria-hidden className="size-1.5 rounded-full bg-warning" />
          مستحقة اليوم
        </Badge>
      ) : (
        <StatusBadge kind="scheduleLine" status={l.state} />
      )}
    </>
  );
  const grid = cn(
    "grid min-h-14 w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 px-4 py-2",
    stacked && "grid-cols-[minmax(0,1fr)_auto] gap-y-1 py-3",
  );
  if (tapToEdit)
    return (
      <button
        type="button"
        onClick={onEdit}
        disabled={!editable}
        aria-label={`تعديل ${l.label}: ${formatDateAr(l.dueDate)}`}
        className={cn(
          grid,
          "rounded-xl focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
        )}
      >
        {body}
      </button>
    );
  return (
    <div
      className={cn(
        grid,
        !stacked && "sm:grid-cols-[minmax(0,1fr)_auto_7rem_2.25rem]",
      )}
    >
      {body}
      {stacked ? null : editable ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`تعديل ${l.label}`}
          onClick={onEdit}
        >
          <PencilIcon />
        </Button>
      ) : (
        <span aria-hidden />
      )}
    </div>
  );
}

function LineFields({
  currency,
  draft,
  onDraft,
}: {
  currency: CurrencyCode;
  draft: Draft | null;
  onDraft: (d: Draft) => void;
}) {
  const id = useId();
  if (!draft) return null;
  return (
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-date`}>التاريخ</Label>
        <DateInput
          id={`${id}-date`}
          value={draft.dueDate}
          onChange={(v) => onDraft({ ...draft, dueDate: v })}
          showReadable={false}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-amount`}>المبلغ</Label>
        <MoneyInput
          id={`${id}-amount`}
          currency={currency}
          value={draft.amountMinor}
          onChange={(v) => onDraft({ ...draft, amountMinor: v })}
        />
      </div>
    </div>
  );
}

function LineEditor({
  currency,
  label,
  draft,
  onDraft,
  error,
  saving,
  onSave,
  onCancel,
}: {
  currency: CurrencyCode;
  label: string;
  draft: Draft | null;
  onDraft: (d: Draft) => void;
  error: string | null;
  saving: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      role="group"
      aria-label={`تعديل ${label}`}
      className="grid gap-3 p-4"
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancel();
        if (e.key === "Enter") {
          e.preventDefault();
          onSave();
        }
      }}
    >
      <p className="text-small font-medium">{label}</p>
      <LineFields currency={currency} draft={draft} onDraft={onDraft} />
      {error && (
        <p role="alert" className="text-small text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={saving} onClick={onSave}>
          {saving ? "جارٍ الحفظ…" : "حفظ"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={saving}
          onClick={onCancel}
        >
          إلغاء
        </Button>
      </div>
    </div>
  );
}
