import { Badge } from "@/components/ui/badge";
import {
  accountStandingLabels,
  attendanceStatusLabels,
  chargeStatusLabels,
  employeeStatusLabels,
  enrollmentStatusLabels,
  expenseStatusLabels,
  paymentStatusLabels,
  registrationStatusLabels,
  scheduleLineStateLabels,
  studentStatusLabels,
  subscriptionStatusLabels,
} from "@/shared/labels";
import type {
  AccountStanding,
  AttendanceStatus,
  ChargeStatus,
  EmployeeStatus,
  EnrollmentStatus,
  ExpenseStatus,
  PaymentStatus,
  RegistrationStatus,
  StudentStatus,
  SubscriptionStatus,
} from "@/shared/schemas";
import { cn } from "@/lib/utils";

type StatusTone =
  "success" | "warning" | "danger" | "info" | "neutral" | "brand";

type StatusKinds = {
  student: StudentStatus;
  enrollment: EnrollmentStatus;
  charge: ChargeStatus;
  standing: AccountStanding;
  scheduleLine: "paid" | "partial" | "upcoming" | "overdue";
  payment: PaymentStatus;
  expense: ExpenseStatus;
  attendance: AttendanceStatus;
  employee: EmployeeStatus;
  subscription: SubscriptionStatus;
  registration: RegistrationStatus;
};
type StatusKind = keyof StatusKinds;

/**
 * The single source of status colors. A status means the same tone on every
 * page: green settled/active, amber needs attention, red overdue/void,
 * grey ended or inactive.
 */
const statusTones: { [K in StatusKind]: Record<StatusKinds[K], StatusTone> } = {
  student: {
    active: "success",
    suspended: "warning",
    withdrawn: "neutral",
    graduated: "info",
  },
  enrollment: {
    active: "success",
    transferred: "info",
    withdrawn: "neutral",
    promoted: "brand",
    graduated: "info",
  },
  charge: {
    paid: "success",
    partial: "info",
    unpaid: "warning",
    cancelled: "neutral",
  },
  standing: {
    overdue: "danger",
    remaining: "warning",
    paid: "success",
    none: "neutral",
  },
  scheduleLine: {
    paid: "success",
    partial: "info",
    upcoming: "neutral",
    overdue: "danger",
  },
  payment: {
    draft: "warning",
    approved: "success",
    cancelled: "danger",
    refunded: "neutral",
  },
  expense: { recorded: "success", cancelled: "danger" },
  attendance: {
    present: "success",
    late: "warning",
    excused: "info",
    absent: "danger",
  },
  employee: { active: "success", on_leave: "warning", terminated: "neutral" },
  subscription: { active: "success", suspended: "warning", ended: "neutral" },
  registration: {
    pending: "neutral",
    entered: "success",
    needs_fix: "warning",
  },
};

const statusLabels: { [K in StatusKind]: Record<StatusKinds[K], string> } = {
  student: studentStatusLabels,
  enrollment: enrollmentStatusLabels,
  charge: chargeStatusLabels,
  standing: accountStandingLabels,
  scheduleLine: scheduleLineStateLabels,
  payment: paymentStatusLabels,
  expense: expenseStatusLabels,
  attendance: attendanceStatusLabels,
  employee: employeeStatusLabels,
  subscription: subscriptionStatusLabels,
  registration: registrationStatusLabels,
};

const dotTone: Record<StatusTone, string> = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
  info: "bg-info",
  neutral: "bg-neutral",
  brand: "bg-primary",
};

type StatusBadgeProps<K extends StatusKind> = {
  kind: K;
  status: StatusKinds[K];
  className?: string;
};

/** Colored status label; color and text both come from the tables above. */
function StatusBadge<K extends StatusKind>({
  kind,
  status,
  className,
}: StatusBadgeProps<K>) {
  const tone = statusTones[kind][status];
  return (
    <Badge
      variant={tone}
      data-status={status}
      className={cn("gap-1.5", className)}
    >
      <span
        aria-hidden
        className={cn("size-1.5 rounded-full", dotTone[tone])}
      />
      {statusLabels[kind][status]}
    </Badge>
  );
}

export {
  StatusBadge,
  statusTones,
  type StatusKind,
  type StatusKinds,
  type StatusTone,
};
