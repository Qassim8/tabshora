import type { ReactNode } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

type IconButtonProps = Omit<ButtonProps, "children" | "size"> & {
  /** Required: becomes aria-label and the tooltip text. */
  label: string;
  icon: ReactNode;
  size?: "icon" | "icon-sm";
  /** Hide the tooltip (e.g. when a visible label is next to it). */
  noTooltip?: boolean;
};

/** Icon-only button that always has an accessible name. */
function IconButton({
  label,
  icon,
  size = "icon",
  variant = "ghost",
  noTooltip = false,
  ...props
}: IconButtonProps) {
  const button = (
    <Button size={size} variant={variant} aria-label={label} {...props}>
      {icon}
    </Button>
  );
  if (noTooltip) return button;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export { IconButton, type IconButtonProps };
