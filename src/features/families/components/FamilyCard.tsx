import { Link } from "react-router";
import { ChevronLeftIcon } from "lucide-react";
import { PhoneText } from "@/components/ui/phone-text";
import { cn } from "@/lib/utils";
import type { FamilyListItem } from "@/shared/schemas";
import { MoneyStack } from "./MoneyStack";

const amounts = (f: FamilyListItem, key: "remainingMinor" | "overdueMinor") =>
  f.summaries.map((s) => ({ currency: s.currency, amountMinor: s[key] }));

/**
 * A payer and their children with what is left and what is late (DEC-028):
 * the result of "who came to pay?". The whole card opens the payer's page.
 */
export function FamilyCard({
  family: f,
  className,
}: {
  family: FamilyListItem;
  className?: string;
}) {
  const shown = f.children.slice(0, 4);
  const more = f.children.length - shown.length;
  return (
    <Link
      to={`/families/${f.familyAccountId}`}
      className={cn(
        "group grid gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-primary/50 hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="grid min-w-0 gap-0.5">
          <span className="truncate text-base font-semibold">
            {f.guardianName}
          </span>
          <PhoneText
            value={f.guardianPhone}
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
    </Link>
  );
}
