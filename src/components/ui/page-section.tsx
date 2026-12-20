import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type PageSectionProps = {
  title?: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** Draw a bordered surface (default) or sit directly on the page. */
  bare?: boolean;
  className?: string;
  children: ReactNode;
};

/** A titled block of a page. */
function PageSection({
  title,
  description,
  actions,
  bare = false,
  className,
  children,
}: PageSectionProps) {
  const titleId = useId();
  return (
    <section
      data-slot="page-section"
      aria-labelledby={title ? titleId : undefined}
      className={cn(
        // A single column that may shrink (a wide table scrolls in its box
        // instead of widening the page on a phone).
        "grid min-w-0 grid-cols-1 gap-4",
        !bare && "rounded-xl border bg-card p-5",
        className,
      )}
    >
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid gap-1">
            {title && (
              <h2 id={titleId} className="text-title font-semibold">
                {title}
              </h2>
            )}
            {description && (
              <p className="text-small text-muted-foreground">{description}</p>
            )}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export { PageSection, type PageSectionProps };
