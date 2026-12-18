import { useState, type ComponentProps } from "react";
import { CheckIcon, ChevronsUpDownIcon, XIcon } from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ComboboxOption = {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
  /** Options with the same group sit under one heading, in first-seen order. */
  group?: string;
};

type ComboboxProps = Omit<
  ComponentProps<"button">,
  "value" | "onChange" | "children"
> & {
  value: string | null;
  onChange: (value: string | null, option: ComboboxOption | null) => void;
  options: readonly ComboboxOption[];
  /**
   * Async mode: the parent receives the search text, fetches (debounced)
   * and passes new options. Without it, options are filtered locally.
   */
  onSearchChange?: (search: string) => void;
  loading?: boolean;
  /** Error text from the async source; shown with onRetry if given. */
  error?: string | null;
  onRetry?: () => void;
  /** Label for a value not in the current options (async, initial value). */
  selectedLabel?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  clearable?: boolean;
};

/** Options by group heading ("" = none), keeping the given order. */
function groupsOf(options: readonly ComboboxOption[]) {
  const groups = new Map<string, ComboboxOption[]>();
  for (const o of options) {
    const key = o.group ?? "";
    groups.set(key, [...(groups.get(key) ?? []), o]);
  }
  return [...groups.entries()];
}

/** Searchable select (Popover + cmdk) with optional server-side search. */
function Combobox({
  value,
  onChange,
  options,
  onSearchChange,
  loading = false,
  error = null,
  onRetry,
  selectedLabel,
  placeholder = "اختر…",
  searchPlaceholder = "ابحث…",
  emptyText = "لا نتائج مطابقة",
  clearable = false,
  disabled,
  className,
  ...triggerProps
}: ComboboxProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  // Remember the picked option: async results may no longer contain it.
  const [picked, setPicked] = useState<ComboboxOption | null>(null);

  const current =
    options.find((o) => o.value === value) ??
    (picked?.value === value ? picked : null);
  const label = value === null ? null : (current?.label ?? selectedLabel);

  const setQuery = (q: string) => {
    setSearch(q);
    onSearchChange?.(q);
  };

  const select = (option: ComboboxOption | null) => {
    setPicked(option);
    onChange(option?.value ?? null, option);
    setOpen(false);
    if (search) setQuery("");
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="relative">
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={disabled}
            className={cn(
              "w-full justify-between bg-card px-3 font-normal",
              "aria-invalid:border-destructive aria-invalid:ring-destructive/20",
              clearable && value !== null && "pe-14",
              className,
            )}
            {...triggerProps}
          >
            <span className={cn("truncate", !label && "text-muted-foreground")}>
              {label ?? placeholder}
            </span>
            <ChevronsUpDownIcon className="size-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        {clearable && value !== null && !disabled && (
          <button
            type="button"
            aria-label="مسح الاختيار"
            onClick={() => select(null)}
            className="absolute end-8 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <XIcon className="size-3.5" />
          </button>
        )}
      </div>
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) min-w-56 p-0"
      >
        <Command shouldFilter={!onSearchChange} loop>
          <CommandInput
            value={search}
            onValueChange={setQuery}
            placeholder={searchPlaceholder}
          />
          <CommandList aria-busy={loading}>
            {loading ? (
              <div
                role="status"
                className="py-6 text-center text-small text-muted-foreground"
              >
                جارٍ البحث…
              </div>
            ) : error ? (
              <div role="alert" className="grid gap-2 px-3 py-5 text-center">
                <p className="text-small text-destructive">{error}</p>
                {onRetry && (
                  <Button size="sm" variant="outline" onClick={onRetry}>
                    إعادة المحاولة
                  </Button>
                )}
              </div>
            ) : (
              <>
                <CommandEmpty>{emptyText}</CommandEmpty>
                {groupsOf(options).map(([heading, items]) => (
                  <CommandGroup key={heading} heading={heading || undefined}>
                    {items.map((o) => (
                      <CommandItem
                        key={o.value}
                        value={o.value}
                        keywords={[o.label, o.description ?? "", o.group ?? ""]}
                        disabled={o.disabled}
                        onSelect={() => select(o)}
                      >
                        <CheckIcon
                          className={cn(
                            "size-4",
                            o.value === value ? "opacity-100" : "opacity-0",
                          )}
                        />
                        <span className="grid">
                          <span>{o.label}</span>
                          {o.description && (
                            <span className="text-caption text-muted-foreground">
                              {o.description}
                            </span>
                          )}
                        </span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ))}
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export { Combobox, type ComboboxOption, type ComboboxProps };
