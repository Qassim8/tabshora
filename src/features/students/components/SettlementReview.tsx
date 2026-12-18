import { Link } from "react-router";
import { MoneyText } from "@/components/ui/money-text";
import { Notice } from "@/components/ui/notice";
import { useCurrencyVisibility } from "@/hooks/useCurrencyVisibility";
import { formatDateAr } from "@/shared/dates";
import { money } from "@/shared/money";
import type { SettlementPreview } from "@/shared/schemas";

type SettlementReviewProps = {
  preview: SettlementPreview;
  mode: "transfer" | "withdraw";
};

/**
 * Financial effect of closing an enrollment (§5.3, DEC-024/027): the child's
 * share of the family account (net, the paid part the system allocated to it,
 * remaining) and what the school's policies do with it.
 */
export function SettlementReview({ preview, mode }: SettlementReviewProps) {
  const { multi, isVisible } = useCurrencyVisibility();
  const shares = preview.shares.filter(
    (s) => isVisible(s.currency) || s.currency === preview.sourceCurrency,
  );
  const remaining = shares.filter((s) => s.remainingMinor > 0);
  const excess = preview.familyExcess.filter((e) => e.amountMinor > 0);
  const endLabel = formatDateAr(preview.endDate);
  const waive =
    mode === "withdraw" && preview.withdrawalPolicy === "waive_unpaid";

  return (
    <div className="grid gap-5">
      {shares.length === 0 ? (
        <p className="text-small text-muted-foreground">
          لا رسوم على الطالب في هذا العام.
        </p>
      ) : (
        <section aria-label="الحساب النهائي للطالب" className="grid gap-3">
          {shares.map((s) => (
            <dl
              key={s.currency}
              className="grid grid-cols-3 gap-3 rounded-xl border bg-muted/30 p-4"
            >
              {multi && shares.length > 1 && (
                <p className="col-span-full text-small font-medium">
                  <bdi>{s.currency}</bdi>
                </p>
              )}
              <SummaryItem
                label="المطلوب"
                value={money(s.netMinor, s.currency)}
              />
              <SummaryItem
                label="حصته من المدفوع"
                value={money(s.paidMinor, s.currency)}
              />
              <SummaryItem
                label="المتبقي"
                value={money(s.remainingMinor, s.currency)}
                danger={s.remainingMinor > 0}
              />
            </dl>
          ))}
          <p className="text-caption text-muted-foreground">
            الحصة من المدفوع للعلم فقط: دفعات ولي الأمر تُحسب على رسوم أبنائه
            تلقائياً، للعلم فقط.
          </p>
        </section>
      )}

      {preview.charges.length > 0 && (
        <details className="rounded-lg border p-3">
          <summary className="cursor-pointer text-small font-medium">
            الرسوم (<span className="tabular">{preview.charges.length}</span>)
          </summary>
          <ul className="mt-3 grid gap-2">
            {preview.charges.map((c) => (
              <li
                key={c.chargeId}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-small"
              >
                <span className="min-w-0">{c.description}</span>
                <span className="text-muted-foreground">
                  المطلوب <MoneyText value={money(c.netMinor, c.currency)} />،
                  المتبقي{" "}
                  <MoneyText value={money(c.remainingMinor, c.currency)} />
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {mode === "withdraw" && remaining.length > 0 && !waive && (
        <Notice tone="info" title="يبقى المتبقي على ولي الأمر الدافع">
          <p>
            سياسة الانسحاب: احتساب الرسوم كاملة. المتبقي على هذا الطالب يبقى في
            ولي الأمر ويظهر في المتأخرات بحسب مواعيد الدفع.
          </p>
        </Notice>
      )}

      {waive && preview.waiver.length > 0 && (
        <Notice
          tone={preview.canWaive ? "info" : "warning"}
          title="إعفاء عند الانسحاب"
        >
          <p>
            سياسة الانسحاب: إعفاء غير المدفوع. يُضاف خصم «إعفاء عند الانسحاب»
            بقيمة{" "}
            {preview.waiver.map((w, i) => (
              <span key={w.currency}>
                {i > 0 && " و"}
                <MoneyText value={money(w.amountMinor, w.currency)} />
              </span>
            ))}{" "}
            {preview.canWaive
              ? "مع تأكيد الانسحاب."
              : "— لا تملك صلاحية إلغاء الرسوم، يطبقه المحاسب من صفحة ولي الأمر."}
          </p>
        </Notice>
      )}

      {excess.length > 0 && preview.refundPolicy !== "none" && (
        <Notice tone="info" title="مدفوع زائد على ولي الأمر">
          <p>
            {excess.map((e, i) => (
              <span key={e.currency}>
                {i > 0 && " و"}
                <MoneyText value={money(e.amountMinor, e.currency)} />
              </span>
            ))}{" "}
            {preview.refundPolicy === "manual"
              ? "— الاسترداد يُسجَّل من وحدة التحصيل."
              : "— يبقى رصيداً للأسرة يُستخدم تلقائياً على رسوم أبنائها القادمة."}
          </p>
        </Notice>
      )}

      {preview.targetCurrency && (
        <Notice tone="warning" title="عملة الفرع الجديد مختلفة">
          <p>
            رسوم التسجيل القديم تبقى بعملتها <bdi>{preview.sourceCurrency}</bdi>{" "}
            على ولي الأمر ولا تُحوَّل إلى <bdi>{preview.targetCurrency}</bdi>.
          </p>
        </Notice>
      )}

      {mode === "transfer" && (
        <p className="text-caption text-muted-foreground">
          رسوم التسجيل القديم حتى {endLabel} تبقى كما هي على ولي الأمر، وتُحدَّد
          رسوم الشعبة الجديدة بعد النقل.
        </p>
      )}

      {preview.familyAccountId && (
        <Link
          to={`/families/${preview.familyAccountId}`}
          className="text-small font-medium text-primary underline-offset-4 hover:underline"
        >
          حساب الأسرة
        </Link>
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
    <div className="grid min-w-0 gap-0.5">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className={danger ? "font-medium text-destructive" : "font-medium"}>
        <MoneyText value={value} />
      </dd>
    </div>
  );
}
