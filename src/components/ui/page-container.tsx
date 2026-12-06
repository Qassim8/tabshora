import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/**
 * The one wrapper of every page: standard padding, a single grid column that
 * may shrink (`grid-cols-1` = minmax(0,1fr)), so a wide child (tabs bar,
 * table) scrolls inside itself instead of widening the page.
 */
function PageContainer({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="page-container"
      className={cn(
        "grid min-w-0 grid-cols-1 content-start gap-6 p-4 sm:p-6 lg:p-8",
        className,
      )}
      {...props}
    />
  );
}

export { PageContainer };
