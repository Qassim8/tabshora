import { useId } from "react";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { formatDateAr } from "@/shared/dates";
import {
  periodKindLabels,
  periodProblem,
  type PeriodKind,
  type ReportPeriod,
} from "@/shared/reports";
import type { IsoDate } from "@/shared/schemas";

const KINDS: PeriodKind[] = ["month", "quarter", "year", "custom"];

/**
 * The report period: this month (the default), this quarter, this year or
 * two dates. The chosen days are written in words under the choice, with the
 * reason when the dates make no period.
 */
export function PeriodPicker({
  kind,
  period,
  customFrom,
  customTo,
  onKind,
  onCustom,
}: {
  kind: PeriodKind;
  period: ReportPeriod;
  customFrom: IsoDate | null;
  customTo: IsoDate | null;
  onKind: (kind: PeriodKind) => void;
  onCustom: (from: IsoDate | null, to: IsoDate | null) => void;
}) {
  const id = useId();
  const problem = kind === "custom" ? periodProblem(period) : null;
  return (
    <div className="grid gap-3 rounded-xl border bg-card p-4">
      <div role="group" aria-label="الفترة" className="flex flex-wrap gap-2">
        {KINDS.map((k) => (
          <Button
            key={k}
            type="button"
            size="md"
            variant={k === kind ? "primary" : "outline"}
            aria-pressed={k === kind}
            onClick={() => onKind(k)}
          >
            {periodKindLabels[k]}
          </Button>
        ))}
      </div>
      {kind === "custom" && (
        <div className="grid gap-3 sm:grid-cols-2 sm:max-w-xl">
          <label htmlFor={`${id}-from`} className="grid gap-1 text-small font-medium">
            من
            <DateInput
              id={`${id}-from`}
              value={customFrom}
              onChange={(v) => onCustom(v, customTo)}
              max={customTo ?? undefined}
            />
          </label>
          <label htmlFor={`${id}-to`} className="grid gap-1 text-small font-medium">
            إلى
            <DateInput
              id={`${id}-to`}
              value={customTo}
              onChange={(v) => onCustom(customFrom, v)}
              min={customFrom ?? undefined}
            />
          </label>
        </div>
      )}
      {problem ? (
        <p role="alert" className="text-small font-medium text-destructive">
          {problem}
        </p>
      ) : (
        <p className="text-small text-muted-foreground">
          من {formatDateAr(period.from)} إلى {formatDateAr(period.to)}
        </p>
      )}
    </div>
  );
}
