import type { ReactNode } from "react";
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  InfoIcon,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

type NoticeTone = "info" | "warning" | "danger";

const tones: Record<NoticeTone, { box: string; icon: LucideIcon }> = {
  info: {
    box: "border-info/30 bg-info-subtle text-foreground",
    icon: InfoIcon,
  },
  warning: {
    box: "border-warning/40 bg-warning-subtle text-foreground",
    icon: AlertTriangleIcon,
  },
  danger: {
    box: "border-destructive/30 bg-destructive-subtle text-foreground",
    icon: AlertCircleIcon,
  },
};

type NoticeProps = {
  tone?: NoticeTone;
  title?: string;
  /** Buttons under the text. */
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
};

/**
 * A message inside a form or page that needs the reader's attention (a
 * warning before saving, a duplicate found). Announced politely.
 */
function Notice({
  tone = "info",
  title,
  actions,
  className,
  children,
}: NoticeProps) {
  const { box, icon: Icon } = tones[tone];
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      data-slot="notice"
      className={cn(
        "flex items-start gap-3 rounded-lg border px-4 py-3 text-small",
        box,
        className,
      )}
    >
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div className="grid min-w-0 flex-1 gap-2">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className="grid gap-1">{children}</div>}
        {actions && <div className="flex flex-wrap gap-2 pt-1">{actions}</div>}
      </div>
    </div>
  );
}

export { Notice, type NoticeProps };
