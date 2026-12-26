import { useState, type ReactNode } from "react";
import { Collapsible } from "radix-ui";
import { ChevronDownIcon } from "lucide-react";
import { cn } from "@/lib/utils";

type CollapsibleSectionProps = {
  title: string;
  description?: ReactNode;
  /** Optional sections start closed. */
  defaultOpen?: boolean;
  /** Stays open whatever was pressed (a field inside has an error to fix). */
  forceOpen?: boolean;
  /** Shown next to the title, e.g. "3/5" or a count. */
  badge?: ReactNode;
  className?: string;
  children: ReactNode;
};

/** An optional block of a form that stays folded until the user needs it. */
function CollapsibleSection({
  title,
  description,
  defaultOpen = false,
  forceOpen = false,
  badge,
  className,
  children,
}: CollapsibleSectionProps) {
  const [wanted, setOpen] = useState(defaultOpen);
  const open = wanted || forceOpen;
  return (
    <Collapsible.Root
      open={open}
      onOpenChange={setOpen}
      className={cn("rounded-xl border border-dashed", className)}
    >
      <Collapsible.Trigger className="flex w-full items-center gap-3 px-4 py-3 text-start">
        <span className="grid flex-1 gap-0.5">
          <span className="text-small font-medium">
            {title}
            {badge && <span className="ms-2">{badge}</span>}
          </span>
          {description && (
            <span className="text-caption text-muted-foreground">
              {description}
            </span>
          )}
        </span>
        <ChevronDownIcon
          aria-hidden
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-180",
          )}
        />
      </Collapsible.Trigger>
      <Collapsible.Content className="grid gap-4 border-t px-4 py-4">
        {children}
      </Collapsible.Content>
    </Collapsible.Root>
  );
}

export { CollapsibleSection };
