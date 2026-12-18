import type { ReactNode } from "react";
import { Link } from "react-router";
import { ChevronLeftIcon, PlusIcon } from "lucide-react";
import { WriteButton } from "@/components/ui/write-button";
import { cn } from "@/lib/utils";

type Crumb = { label: string; to?: string };

type PageHeaderProps = {
  title: string;
  description?: ReactNode;
  breadcrumb?: readonly Crumb[];
  /**
   * The page's main create action. Rendered as a WriteButton: disabled with
   * the reason when the year is archived. Omit when the user lacks the
   * permission (the caller checks it).
   */
  createAction?: {
    label: string;
    onClick: () => void;
    icon?: ReactNode;
    /** Creates branch-owned data: disabled while "all branches" is selected. */
    needsBranch?: boolean;
    /** Setup that is not tied to the selected year. */
    schoolWide?: boolean;
  };
  /** Other actions (export, filters…), placed before the create action. */
  actions?: ReactNode;
  className?: string;
};

/** Page title, context and actions. Replaces Title and CreateNewBtn. */
function PageHeader({
  title,
  description,
  breadcrumb,
  createAction,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <header
      data-slot="page-header"
      className={cn(
        "flex flex-wrap items-end justify-between gap-x-6 gap-y-4",
        className,
      )}
    >
      <div className="grid min-w-0 gap-1">
        {breadcrumb && breadcrumb.length > 0 && (
          <nav aria-label="مسار التنقل">
            <ol className="flex flex-wrap items-center gap-1 text-small text-muted-foreground">
              {breadcrumb.map((c, i) => (
                <li key={`${c.label}-${i}`} className="flex items-center gap-1">
                  {i > 0 && (
                    <ChevronLeftIcon
                      aria-hidden
                      className="size-3.5 ltr:rotate-180"
                    />
                  )}
                  {c.to ? (
                    <Link
                      to={c.to}
                      className="inline-block rounded-sm hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none max-md:-my-3 max-md:py-3"
                    >
                      {c.label}
                    </Link>
                  ) : (
                    <span aria-current="page">{c.label}</span>
                  )}
                </li>
              ))}
            </ol>
          </nav>
        )}
        <h1 className="text-h1 font-semibold text-foreground">{title}</h1>
        {description && (
          <p className="max-w-prose text-body text-muted-foreground">
            {description}
          </p>
        )}
      </div>

      {(actions || createAction) && (
        <div className="flex flex-wrap items-center gap-2">
          {actions}
          {createAction && (
            <WriteButton
              onClick={createAction.onClick}
              needsBranch={createAction.needsBranch}
              schoolWide={createAction.schoolWide}
            >
              {createAction.icon ?? <PlusIcon />}
              {createAction.label}
            </WriteButton>
          )}
        </div>
      )}
    </header>
  );
}

export { PageHeader, type Crumb, type PageHeaderProps };
