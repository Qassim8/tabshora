import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
} from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

type PaginationProps = {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  /** Shows a page-size picker when given. */
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: readonly number[];
  disabled?: boolean;
  className?: string;
};

const pageCountOf = (total: number, pageSize: number) =>
  Math.max(1, Math.ceil(total / pageSize));

/** "عرض 1–20 من 134" with first/previous/next/last. Pages start at 1. */
function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50, 100],
  disabled = false,
  className,
}: PaginationProps) {
  const pageCount = pageCountOf(total, pageSize);
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const atFirst = page <= 1;
  const atLast = page >= pageCount;
  const go = (p: number) => onPageChange(Math.min(pageCount, Math.max(1, p)));

  return (
    <nav
      aria-label="التنقل بين الصفحات"
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 text-small text-muted-foreground",
        className,
      )}
    >
      <p aria-live="polite" className="tabular">
        عرض{" "}
        <bdi dir="ltr">
          {from}–{to}
        </bdi>{" "}
        من {total}
      </p>

      <div className="flex items-center gap-4">
        {onPageSizeChange && (
          <label className="flex items-center gap-2">
            <span className="max-sm:sr-only">لكل صفحة</span>
            <Select
              value={String(pageSize)}
              onValueChange={(v) => onPageSizeChange(Number(v))}
              disabled={disabled}
            >
              <SelectTrigger size="sm" className="tabular w-18">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {pageSizeOptions.map((n) => (
                  <SelectItem key={n} value={String(n)} className="tabular">
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
        )}

        <div className="flex items-center gap-1">
          {/* Icons point along the reading direction: flipped in RTL. */}
          <IconButton
            label="الصفحة الأولى"
            size="icon-sm"
            variant="outline"
            icon={<ChevronsLeftIcon className="rtl:rotate-180" />}
            disabled={disabled || atFirst}
            onClick={() => go(1)}
            className="max-sm:hidden"
          />
          <IconButton
            label="الصفحة السابقة"
            size="icon-sm"
            variant="outline"
            icon={<ChevronLeftIcon className="rtl:rotate-180" />}
            disabled={disabled || atFirst}
            onClick={() => go(page - 1)}
          />
          <span className="tabular px-2 text-foreground">
            صفحة {page} من {pageCount}
          </span>
          <IconButton
            label="الصفحة التالية"
            size="icon-sm"
            variant="outline"
            icon={<ChevronRightIcon className="rtl:rotate-180" />}
            disabled={disabled || atLast}
            onClick={() => go(page + 1)}
          />
          <IconButton
            label="الصفحة الأخيرة"
            size="icon-sm"
            variant="outline"
            icon={<ChevronsRightIcon className="rtl:rotate-180" />}
            disabled={disabled || atLast}
            onClick={() => go(pageCount)}
            className="max-sm:hidden"
          />
        </div>
      </div>
    </nav>
  );
}

export { Pagination, pageCountOf, type PaginationProps };
