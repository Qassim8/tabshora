import { Link } from "react-router";
import { cn } from "@/lib/utils";

/** The logo; `compact` keeps only the emblem (collapsed sidebar). */
export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      to="/"
      aria-label="طبشورة: الصفحة الرئيسية"
      className="flex items-center rounded-md focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      {/* The emblem sits at the image's left edge; crop to it when compact. */}
      <span
        dir="ltr"
        className={cn("block overflow-hidden", compact ? "h-9 w-9" : "h-10")}
      >
        <img
          src="/logo.png"
          alt=""
          className={cn("h-full max-w-none", compact && "-ms-0.5")}
        />
      </span>
    </Link>
  );
}
