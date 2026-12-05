import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

const ALL = "__all__";

type FilterSelectProps = {
  /** Accessible name ("المرحلة"). */
  label: string;
  /** Text of the "no filter" choice ("كل المراحل"). */
  allLabel: string;
  value: string | null;
  onChange: (value: string | null) => void;
  options: readonly { value: string; label: string }[];
  disabled?: boolean;
  className?: string;
};

/** A select for list filters: one extra choice that clears the filter. */
function FilterSelect({
  label,
  allLabel,
  value,
  onChange,
  options,
  disabled,
  className,
}: FilterSelectProps) {
  return (
    <Select
      value={value ?? ALL}
      onValueChange={(v) => onChange(v === ALL ? null : v)}
      disabled={disabled}
    >
      <SelectTrigger
        aria-label={label}
        className={cn("w-full bg-card sm:w-40", className)}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{allLabel}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export { FilterSelect, type FilterSelectProps };
