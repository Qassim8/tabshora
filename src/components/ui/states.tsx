import type { ReactNode } from "react";
import {
  AlertTriangleIcon,
  InboxIcon,
  LockKeyholeIcon,
  RotateCwIcon,
  SearchXIcon,
} from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type StateFrameProps = {
  icon: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  tone?: "neutral" | "danger" | "warning";
  role?: "status" | "alert";
  className?: string;
};

const iconTone = {
  neutral: "bg-muted text-muted-foreground",
  danger: "bg-destructive-subtle text-destructive",
  warning: "bg-warning-subtle text-warning",
} as const;

function StateFrame({
  icon,
  title,
  description,
  action,
  tone = "neutral",
  role,
  className,
}: StateFrameProps) {
  return (
    <div
      role={role}
      className={cn(
        "grid justify-items-center gap-3 rounded-xl border border-dashed bg-card px-6 py-12 text-center",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "grid size-11 place-items-center rounded-full [&_svg]:size-5",
          iconTone[tone],
        )}
      >
        {icon}
      </span>
      <div className="grid max-w-sm gap-1">
        <p className="text-lead font-semibold">{title}</p>
        {description && (
          <p className="text-small text-muted-foreground">{description}</p>
        )}
      </div>
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}

type EmptyStateProps = {
  title?: string;
  description?: ReactNode;
  /** The next step, e.g. a create button or "clear filters". */
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
};

/** Nothing to show yet, or nothing matches the filters. */
function EmptyState({
  title = "لا توجد بيانات",
  description,
  action,
  icon = <InboxIcon />,
  className,
}: EmptyStateProps) {
  return (
    <StateFrame
      icon={icon}
      title={title}
      description={description}
      action={action}
      className={className}
    />
  );
}

type ErrorStateProps = {
  title?: string;
  /** The error message (already Arabic from services). */
  description?: ReactNode;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
};

/** Loading failed; offers a retry. */
function ErrorState({
  title = "تعذّر تحميل البيانات",
  description,
  onRetry,
  retrying = false,
  className,
}: ErrorStateProps) {
  return (
    <StateFrame
      role="alert"
      tone="danger"
      icon={<AlertTriangleIcon />}
      title={title}
      description={description}
      className={className}
      action={
        onRetry && (
          <Button variant="outline" onClick={onRetry} loading={retrying}>
            {!retrying && <RotateCwIcon />}
            إعادة المحاولة
          </Button>
        )
      }
    />
  );
}

type ForbiddenStateProps = {
  description?: ReactNode;
  className?: string;
};

/** The user lacks the permission or the scope for this data. */
function ForbiddenState({
  description = "اطلب الصلاحية من مدير النظام إن كنت تحتاج إليها في عملك.",
  className,
}: ForbiddenStateProps) {
  return (
    <StateFrame
      role="alert"
      tone="warning"
      icon={<LockKeyholeIcon />}
      title="ليست لديك صلاحية لعرض هذه البيانات"
      description={description}
      className={className}
    />
  );
}

type NotFoundStateProps = {
  title?: string;
  description?: ReactNode;
  /** The list to return to; without it no button is shown. */
  backTo?: string;
  className?: string;
};

/** The record does not exist (or was removed): not an error to retry. */
function NotFoundState({
  title = "غير موجود",
  description = "قد يكون الرابط قديماً أو السجل لم يعد موجوداً.",
  backTo,
  className,
}: NotFoundStateProps) {
  return (
    <StateFrame
      role="status"
      icon={<SearchXIcon />}
      title={title}
      description={description}
      className={className}
      action={
        backTo && (
          <Button variant="outline" asChild>
            <Link to={backTo}>العودة إلى القائمة</Link>
          </Button>
        )
      }
    />
  );
}

type LoadingStateProps = {
  /** Number of placeholder rows. */
  rows?: number;
  label?: string;
  className?: string;
};

/** Skeleton rows while the first load runs. */
function LoadingState({
  rows = 5,
  label = "جارٍ التحميل…",
  className,
}: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn("grid gap-3 rounded-xl border bg-card p-5", className)}
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4">
          <Skeleton className="size-8 rounded-full" />
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-4 w-24" />
        </div>
      ))}
    </div>
  );
}

export {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingState,
  NotFoundState,
  type EmptyStateProps,
  type ErrorStateProps,
  type ForbiddenStateProps,
  type LoadingStateProps,
  type NotFoundStateProps,
};
