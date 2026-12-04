import type { ReactElement, ReactNode } from "react";
import { render } from "@testing-library/react";
import { DirectionProvider } from "@/components/ui/direction";
import { TooltipProvider } from "@/components/ui/tooltip";

/** The UI providers every shared component expects (RTL, tooltips). */
export function UiProviders({ children }: { children: ReactNode }) {
  return (
    <DirectionProvider dir="rtl">
      <TooltipProvider delayDuration={0}>{children}</TooltipProvider>
    </DirectionProvider>
  );
}

// Test helper, never hot-reloaded.
// eslint-disable-next-line react-refresh/only-export-components
export const renderUi = (ui: ReactElement) =>
  render(ui, { wrapper: UiProviders });
