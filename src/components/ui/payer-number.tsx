import { PAYER_NUMBER_LABEL } from "@/shared/payerNumber";
import { cn } from "@/lib/utils";

/** «رقم ولي الأمر: P-00125», left-to-right inside the Arabic line (DEC-053). */
function PayerNumber({
  value,
  className,
}: {
  value: string | null | undefined;
  className?: string;
}) {
  if (!value) return null;
  return (
    <span className={cn("whitespace-nowrap", className)}>
      {PAYER_NUMBER_LABEL}:{" "}
      <bdi dir="ltr" className="tabular font-medium">
        {value}
      </bdi>
    </span>
  );
}

export { PayerNumber };
