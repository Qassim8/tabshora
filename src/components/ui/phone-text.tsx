import { formatPhoneDisplay } from "@/shared/phone";
import { cn } from "@/lib/utils";

type PhoneTextProps = {
  /** Stored E.164 number; anything else is shown as it is. */
  value: string | null | undefined;
  className?: string;
};

/**
 * A phone number as people read it. Always left-to-right, or the "+" and the
 * groups jump around inside Arabic text.
 */
function PhoneText({ value, className }: PhoneTextProps) {
  if (!value) return <span className="text-muted-foreground">—</span>;
  return (
    <bdi dir="ltr" className={cn("tabular whitespace-nowrap", className)}>
      {formatPhoneDisplay(value)}
    </bdi>
  );
}

export { PhoneText, type PhoneTextProps };
