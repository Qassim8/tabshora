import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type KeyValueItem = {
  label: string;
  /** null/undefined/"" show as an em dash. */
  value: ReactNode;
  /** Span both columns (addresses, notes). */
  wide?: boolean;
};

type KeyValueListProps = {
  items: readonly KeyValueItem[];
  columns?: 1 | 2;
  className?: string;
};

const isBlank = (v: ReactNode) => v === null || v === undefined || v === "";

/** Label/value pairs for detail views (a description list). */
function KeyValueList({ items, columns = 2, className }: KeyValueListProps) {
  return (
    <dl
      data-slot="key-value-list"
      className={cn(
        "grid gap-x-8 gap-y-4",
        columns === 2 && "sm:grid-cols-2",
        className,
      )}
    >
      {items.map((item) => (
        <div
          key={item.label}
          className={cn("grid gap-1", item.wide && "sm:col-span-full")}
        >
          <dt className="text-caption text-muted-foreground">{item.label}</dt>
          <dd className="text-body">
            {isBlank(item.value) ? (
              <span className="text-muted-foreground">—</span>
            ) : (
              item.value
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export { KeyValueList, type KeyValueItem, type KeyValueListProps };
