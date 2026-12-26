import { Link } from "react-router";
import { ChevronLeftIcon } from "lucide-react";
import { PayerNumber } from "@/components/ui/payer-number";
import { PhoneText } from "@/components/ui/phone-text";
import { cn } from "@/lib/utils";
import { formatDateAr } from "@/shared/dates";
import { ReceivePaymentButton } from "@/features/payments/components/ReceivePaymentButton";
import type { FamilyListItem } from "@/shared/schemas";
import { MoneyStack } from "./MoneyStack";

const amounts = (f: FamilyListItem, key: "remainingMinor" | "overdueMinor") =>
  f.summaries.map((s) => ({ currency: s.currency, amountMinor: s[key] }));

/**
 * A payer and their children with what is left and what is late (DEC-028):
 * the result of "who came to pay?". The whole card opens the payer's page;
 * «استلام دفعة» sits on top of it (a sibling of the link, not inside it).
 */
export function FamilyCard({
  family: f,
  className,
  receive = true,
  showLastPayment = false,
}: {
  family: FamilyListItem;
  className?: string;
  /** Show «استلام دفعة» (when the user may take payments). */
  receive?: boolean;
  /** «آخر دفعة» under the amounts (the guardians list). */
  showLastPayment?: boolean;
}) {
  const shown = f.children.slice(0, 4);
  const more = f.children.length - shown.length;
  return (
    <article
      aria-label={f.guardianName}
      className={cn(
        "group relative grid gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-primary/50 hover:bg-accent/40 has-[a:focus-visible]:ring-[3px] has-[a:focus-visible]:ring-ring/50",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="grid min-w-0 gap-0.5">
          <Link
            to={`/families/${f.familyAccountId}`}
            className="truncate text-base font-semibold outline-none after:absolute after:inset-0 after:rounded-xl after:content-['']"
          >
            {f.guardianName}
          </Link>
          <PhoneText
            value={f.guardianPhone}
            className="text-small text-muted-foreground"
          />
          <PayerNumber
            value={f.payerNumber}
            className="text-small text-muted-foreground"
          />
          {f.matchedVia && (
            <span className="text-small text-muted-foreground">
              وُجد عبر {f.matchedVia}
            </span>
          )}
        </div>
        <ChevronLeftIcon
          aria-hidden
          className="mt-1 size-5 shrink-0 text-muted-foreground transition-transform group-hover:-translate-x-0.5"
        />
      </div>
      <p className="text-small text-muted-foreground">
        {f.children.length === 0 ? (
          "لا أبناء مسجلون هذا العام"
        ) : (
          <>
            أبناؤه: {shown.map((c) => c.fullName.split(" ")[0]).join("، ")}
            {more > 0 && ` +${more}`}
          </>
        )}
      </p>
      <dl className="grid grid-cols-2 gap-2">
        <div className="grid gap-0.5">
          <dt className="text-caption text-muted-foreground">المتبقي</dt>
          <dd className="text-lg font-semibold">
            <MoneyStack rows={amounts(f, "remainingMinor")} className="grid" />
          </dd>
        </div>
        <div className="grid gap-0.5">
          <dt className="text-caption text-muted-foreground">المتأخر</dt>
          <dd className="text-lg font-semibold">
            {f.hasSchedule ? (
              <MoneyStack
                rows={amounts(f, "overdueMinor")}
                className="grid"
                danger
              />
            ) : (
              <span className="text-small font-normal text-muted-foreground">
                بلا مواعيد دفع
              </span>
            )}
          </dd>
        </div>
      </dl>
      {showLastPayment && (
        <p className="text-small text-muted-foreground">
          آخر دفعة:{" "}
          {f.lastPaymentOn ? formatDateAr(f.lastPaymentOn) : "لا توجد دفعات بعد"}
        </p>
      )}
      {receive && (
        <ReceivePaymentButton
          familyAccountId={f.familyAccountId}
          size="lg"
          className="relative z-10 w-full"
        />
      )}
    </article>
  );
}
