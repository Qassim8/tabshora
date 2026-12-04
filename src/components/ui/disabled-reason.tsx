import type { ReactNode } from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * Explains why a control is disabled. Disabled buttons get no pointer or
 * focus events, so the tooltip hangs on a focusable wrapper instead.
 */
function DisabledReason({
  reason,
  children,
}: {
  /** null = not disabled for a reason: render the child as is. */
  reason: string | null;
  children: ReactNode;
}) {
  if (!reason) return children;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          aria-label={reason}
          className="inline-flex cursor-not-allowed rounded-md focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent>{reason}</TooltipContent>
    </Tooltip>
  );
}

export { DisabledReason };
