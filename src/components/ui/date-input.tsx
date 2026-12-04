import type { ComponentProps } from "react";
import { formatDateAr } from "@/shared/dates";
import { IsoDate } from "@/shared/schemas";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type DateInputProps = Omit<
  ComponentProps<"input">,
  "type" | "value" | "defaultValue" | "onChange" | "min" | "max"
> & {
  /** Calendar date "YYYY-MM-DD", or null when empty. */
  value: IsoDate | null;
  onChange: (value: IsoDate | null) => void;
  min?: IsoDate;
  max?: IsoDate;
  /** Show the date in words under the field. Default true. */
  showReadable?: boolean;
};

/**
 * Native date field: its value is already "YYYY-MM-DD", so there is no Date
 * object and no time zone to shift the day (DEC-011). Validate min/max in the
 * form schema too; the native constraint only guides the picker.
 */
function DateInput({
  value,
  onChange,
  min,
  max,
  showReadable = true,
  className,
  id,
  "aria-describedby": describedBy,
  ...props
}: DateInputProps) {
  const readableId = id ? `${id}-readable` : undefined;
  return (
    <div className="grid gap-1">
      <Input
        id={id}
        type="date"
        dir="ltr"
        value={value ?? ""}
        min={min}
        max={max}
        onChange={(e) => {
          const parsed = IsoDate.safeParse(e.target.value);
          onChange(parsed.success ? parsed.data : null);
        }}
        aria-describedby={
          [describedBy, showReadable && value ? readableId : null]
            .filter(Boolean)
            .join(" ") || undefined
        }
        className={cn("tabular text-end", className)}
        {...props}
      />
      {showReadable && (
        <p
          id={readableId}
          aria-live="polite"
          className="min-h-4 text-caption text-muted-foreground"
        >
          {value ? formatDateAr(value) : ""}
        </p>
      )}
    </div>
  );
}

export { DateInput, type DateInputProps };
