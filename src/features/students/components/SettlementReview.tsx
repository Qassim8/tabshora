import { Checkbox } from "@/components/ui/checkbox";
import { MoneyText } from "@/components/ui/money-text";
import { Notice } from "@/components/ui/notice";
import { StatusBadge } from "@/components/ui/status-badge";
import { useCurrencyVisibility } from "@/hooks/useCurrencyVisibility";
import { formatDateAr } from "@/shared/dates";
import { money } from "@/shared/money";
import type { Id, SettlementCharge, SettlementPreview } from "@/shared/schemas";

type SettlementReviewProps = {
  preview: SettlementPreview;
  /** Chosen future charges to cancel. */
  selected: ReadonlySet<Id>;
  onToggle: (chargeId: Id, cancel: boolean) => void;
  mode: "transfer" | "withdraw";
};

/**
 * Financial effect of closing an enrollment (§5.3): what stays as debt, what
 * may be cancelled, what was paid in advance. No refund in v1 (DEC-010).
 */
export function SettlementReview({
  preview,
  selected,
  onToggle,
  mode,
}: SettlementReviewProps) {
  const { multi, isVisible } = useCurrencyVisibility();
  const summary = preview.summary.filter(
    (s) => isVisible(s.currency) || s.currency === preview.sourceCurrency,
  );
  const byKind = (kind: SettlementCharge["kind"]) =>
    preview.charges.filter((c) => c.kind === kind);
  const debt = byKind("debt");
  const future = byKind("future");
  const prepaid = byKind("prepaid");
  const settled = byKind("settled");
  const endLabel = formatDateAr(preview.endDate);

  return (
    <div className="grid gap-5">
      {summary.length > 0 && (
        <section aria-label="ملخص الحساب" className="grid gap-3">
          {summary.map((s) => (
            <dl
              key={s.currency}
              className="grid grid-cols-2 gap-3 rounded-xl border bg-muted/30 p-4 sm:grid-cols-4"
            >
              {multi && summary.length > 1 && (
                <p className="col-span-full text-small font-medium">
                  <bdi>{s.currency}</bdi>
                </p>
              )}
              <SummaryItem
                label="إجمالي المستحق"
                value={money(s.netMinor, s.currency)}
              />
              <SummaryItem
                label="المدفوع"
                value={money(s.paidMinor, s.currency)}
              />
              <SummaryItem
                label="المتبقي"
                value={money(s.remainingMinor, s.currency)}
              />
              <SummaryItem
                label={`المتأخر حتى ${endLabel}`}
                value={money(s.overdueMinor, s.currency)}
                danger={s.overdueMinor > 0}
              />
            </dl>
          ))}
        </section>
      )}

      {preview.targetCurrency && (
        <Notice tone="warning" title="عملة الفرع الجديد مختلفة">
          <p>
            المستحقات السابقة تبقى بعملتها <bdi>{preview.sourceCurrency}</bdi>{" "}
            على القيد القديم ولا تُحوَّل إلى <bdi>{preview.targetCurrency}</bdi>.
          </p>
        </Notice>
      )}

      <Group
        title="تبقى ديناً"
        hint={`مستحقة حتى ${endLabel} ولم تُسدَّد كاملة. تبقى على القيد القديم وتظهر في المتأخرات.`}
        rows={debt}
      />

      <section className="grid gap-2" aria-labelledby="future-title">
        <h3 id="future-title" className="text-small font-medium">
          أقساط مستقبلية غير مدفوعة
        </h3>
        {future.length === 0 ? (
          <p className="text-small text-muted-foreground">لا توجد.</p>
        ) : (
          <>
            <p className="text-caption text-muted-foreground">
              {preview.canCancel
                ? "المحدَّد يُلغى مع العملية بالسبب نفسه. أزل التحديد لإبقاء القسط."
                : "لا تملك صلاحية إلغاء الأقساط: تبقى هذه الأقساط ويلغيها المحاسب لاحقاً."}
            </p>
            <ul className="grid gap-2">
              {future.map((c) => {
                const id = `cancel-${c.chargeId}`;
                const disabled = !preview.canCancel || c.blockedReason !== null;
                return (
                  <li
                    key={c.chargeId}
                    className="flex flex-wrap items-center gap-3 rounded-lg border p-3"
                  >
                    <Checkbox
                      id={id}
                      checked={selected.has(c.chargeId)}
                      disabled={disabled}
                      onCheckedChange={(v) => onToggle(c.chargeId, v === true)}
                      aria-describedby={
                        c.blockedReason ? `${id}-why` : undefined
                      }
                    />
                    <label htmlFor={id} className="grid flex-1 gap-0.5">
                      <span className="text-small font-medium">
                        إلغاء «{c.description}»
                      </span>
                      <span className="text-caption text-muted-foreground">
                        يستحق {formatDateAr(c.dueDate)}
                      </span>
                    </label>
                    <MoneyText value={money(c.netMinor, c.currency)} />
                    {c.blockedReason && (
                      <p
                        id={`${id}-why`}
                        className="w-full text-caption text-muted-foreground"
                      >
                        {c.blockedReason}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>

      {prepaid.length > 0 && (
        <Group
          title={
            mode === "withdraw"
              ? "مدفوع مقدماً عن فترة بعد الانسحاب"
              : "مدفوع مقدماً عن فترة بعد النقل"
          }
          hint="للعلم فقط: يبقى القسط كما هو، ولا استرداد في الإصدار الأول."
          rows={prepaid}
          showPaid
        />
      )}

      {settled.length > 0 && (
        <p className="text-caption text-muted-foreground">
          الأقساط المسدَّدة بالكامل حتى {endLabel} (
          <span className="tabular">{settled.length}</span>) تبقى في سجل القيد
          القديم.
        </p>
      )}

      {mode === "transfer" && (
        <p className="text-caption text-muted-foreground">
          رسوم الفرع أو الشعبة الجديدة تُطبَّق من وحدة الرسوم بعد النقل.
        </p>
      )}
    </div>
  );
}

function SummaryItem({
  label,
  value,
  danger = false,
}: {
  label: string;
  value: ReturnType<typeof money>;
  danger?: boolean;
}) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className={danger ? "font-medium text-destructive" : "font-medium"}>
        <MoneyText value={value} />
      </dd>
    </div>
  );
}

function Group({
  title,
  hint,
  rows,
  showPaid = false,
}: {
  title: string;
  hint: string;
  rows: readonly SettlementCharge[];
  showPaid?: boolean;
}) {
  return (
    <section className="grid gap-2">
      <h3 className="text-small font-medium">{title}</h3>
      <p className="text-caption text-muted-foreground">{hint}</p>
      {rows.length === 0 ? (
        <p className="text-small text-muted-foreground">لا توجد.</p>
      ) : (
        <ul className="grid gap-2">
          {rows.map((c) => (
            <li
              key={c.chargeId}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border p-3"
            >
              <span className="grid flex-1 gap-0.5">
                <span className="text-small font-medium">{c.description}</span>
                <span className="text-caption text-muted-foreground">
                  يستحق {formatDateAr(c.dueDate)}
                </span>
              </span>
              <StatusBadge kind="charge" status={c.status} />
              <span className="text-small">
                {showPaid ? "مدفوع " : "متبقٍ "}
                <MoneyText
                  value={money(
                    showPaid ? c.paidMinor : c.remainingMinor,
                    c.currency,
                  )}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
