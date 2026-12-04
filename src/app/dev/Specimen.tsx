import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A showcase section with an anchor. */
export function ShowcaseSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="grid scroll-mt-24 gap-5 border-t pt-8"
    >
      <div className="grid gap-1">
        <h2 id={`${id}-title`} className="text-h2 font-semibold">
          {title}
        </h2>
        {description && (
          <p className="max-w-prose text-body text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      {children}
    </section>
  );
}

/** One component (or state) with its name above it. */
export function Specimen({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <figure className={cn("grid content-start gap-2", className)}>
      <figcaption className="text-caption font-medium text-muted-foreground">
        {label}
      </figcaption>
      <div className="flex flex-wrap items-start gap-3">{children}</div>
    </figure>
  );
}

/** A responsive grid of specimens. */
export function SpecimenGrid({
  children,
  cols = 3,
}: {
  children: ReactNode;
  cols?: 2 | 3 | 4;
}) {
  return (
    <div
      className={cn(
        "grid gap-x-6 gap-y-8 rounded-xl border bg-card p-5",
        cols === 2 && "md:grid-cols-2",
        cols === 3 && "md:grid-cols-2 xl:grid-cols-3",
        cols === 4 && "sm:grid-cols-2 xl:grid-cols-4",
      )}
    >
      {children}
    </div>
  );
}
