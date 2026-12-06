/**
 * Read models returned by services (joins done "server side").
 * Not tables: they combine rows the UI would otherwise fetch separately.
 */
import { z } from "zod";
import { CurrencyCode, Gender, Id, IsoDate, Money, paginated } from "./common";
import { Grade, Section, Stage } from "./academic";
import { Branch } from "./school";
import { Employee } from "./staff";
import { Enrollment, Guardian, Student, StudentGuardian } from "./students";
import {
  ChargeAdjustment,
  Payment,
  PaymentAllocation,
  PaymentLine,
  StudentCharge,
} from "./fees";
import { AuditLog, Grant, Role, User } from "./access";
import { Cashbox } from "./cash";
import { AttendanceSession, AttendanceStatus } from "./attendance";
import { TransportRoute } from "./transport";
import { CountryCode, DocumentType, IdentityFieldSchema } from "./identity";

export const ChargeStatus = z.enum([
  "paid",
  "partial",
  "due",
  "overdue",
  "cancelled",
]);
export type ChargeStatus = z.infer<typeof ChargeStatus>;

/** Student account standing, derived from its open charges. */
export const AccountStanding = z.enum(["clear", "due", "partial", "overdue"]);
export type AccountStanding = z.infer<typeof AccountStanding>;

export const StudentListItem = z.object({
  id: Id,
  studentNumber: z.string(),
  fullName: z.string(),
  photoAttachmentId: Id.nullable(),
  gender: Gender,
  birthDate: IsoDate,
  status: Student.shape.status,
  enrollmentId: Id.nullable(),
  branchId: Id.nullable(),
  sectionId: Id.nullable(),
  sectionName: z.string().nullable(),
  gradeName: z.string().nullable(),
  guardianName: z.string().nullable(),
  guardianPhone: z.string().nullable(),
  /** 0..100 over the current academic year, null if no sessions. */
  attendanceRate: z.number().min(0).max(100).nullable(),
  /** null when the caller lacks `fees:view`: the service does not compute it. */
  standing: AccountStanding.nullable(),
});
export type StudentListItem = z.infer<typeof StudentListItem>;

export const AccountSummary = z.object({
  currency: CurrencyCode,
  grossMinor: z.int(),
  discountMinor: z.int(),
  surchargeMinor: z.int(),
  netMinor: z.int(),
  paidMinor: z.int(),
  remainingMinor: z.int(),
  overdueMinor: z.int(),
});
export type AccountSummary = z.infer<typeof AccountSummary>;

/** A child shown under a guardian (only children the caller may see). */
export const ChildRef = z.object({
  id: Id,
  studentNumber: z.string(),
  fullName: z.string(),
  status: Student.shape.status,
});
export type ChildRef = z.infer<typeof ChildRef>;

export const EnrollmentHistoryItem = Enrollment.extend({
  academicYearName: z.string(),
  branchName: z.string(),
  sectionName: z.string(),
  gradeName: z.string(),
});
export type EnrollmentHistoryItem = z.infer<typeof EnrollmentHistoryItem>;

/**
 * Never contains health/private notes (see StudentSensitive): those come
 * from `getSensitive` and only for users with `student_sensitive:view`.
 */
export const StudentDetail = z.object({
  student: Student,
  enrollments: z.array(EnrollmentHistoryItem),
  guardians: z.array(
    z.object({
      link: StudentGuardian,
      guardian: Guardian,
      /** The guardian's other children (siblings of this student). */
      otherChildren: z.array(ChildRef),
    }),
  ),
});
export type StudentDetail = z.infer<typeof StudentDetail>;

/** Result of checking a typed phone against existing guardians. */
export const GuardianPhoneCheck = z.object({
  /** Normalised (E.164) form of what was typed; null if not a valid number. */
  phone: z.string().nullable(),
  /** A guardian already has this number. */
  exists: z.boolean(),
  /** Null when `exists` but the caller cannot see that guardian (other branch). */
  guardian: Guardian.nullable(),
  children: z.array(ChildRef),
});
export type GuardianPhoneCheck = z.infer<typeof GuardianPhoneCheck>;

export const DuplicateStudentCheck = z.object({
  matches: z.array(
    ChildRef.extend({ birthDate: IsoDate, branchName: z.string().nullable() }),
  ),
  /** Same name + birth date outside the caller's scope. */
  hiddenCount: z.int().nonnegative(),
});
export type DuplicateStudentCheck = z.infer<typeof DuplicateStudentCheck>;

export const GuardianListItem = Guardian.extend({
  childrenCount: z.int().nonnegative(),
  /** Branch names of the children the caller can see. */
  branchNames: z.array(z.string()),
});
export type GuardianListItem = z.infer<typeof GuardianListItem>;

export const GuardianChild = ChildRef.extend({
  relation: StudentGuardian.shape.relation,
  isPayer: z.boolean(),
  branchName: z.string().nullable(),
  gradeName: z.string().nullable(),
  sectionName: z.string().nullable(),
  /** null without `fees:view`. */
  standing: AccountStanding.nullable(),
});
export type GuardianChild = z.infer<typeof GuardianChild>;

export const GuardianDetail = z.object({
  guardian: Guardian,
  children: z.array(GuardianChild),
  /** Open balances per currency across the visible children; null without `fees:view`. */
  balances: z
    .array(
      z.object({
        currency: CurrencyCode,
        remainingMinor: z.int(),
        overdueMinor: z.int(),
      }),
    )
    .nullable(),
});
export type GuardianDetail = z.infer<typeof GuardianDetail>;

export const StudentAccount = z.object({
  studentId: Id,
  asOf: IsoDate,
  /** One entry per currency; never summed across currencies. */
  summaries: z.array(AccountSummary),
  charges: z.array(
    z.object({
      charge: StudentCharge,
      adjustments: z.array(ChargeAdjustment),
      status: ChargeStatus,
      balance: Money,
    }),
  ),
  payments: z.array(
    z.object({
      payment: Payment,
      lines: z.array(PaymentLine),
      allocations: z.array(PaymentAllocation),
    }),
  ),
});
export type StudentAccount = z.infer<typeof StudentAccount>;

export const SectionListItem = Section.extend({
  gradeName: z.string(),
  stageName: z.string(),
  stageOrder: z.int(),
  gradeOrder: z.int(),
  branchName: z.string(),
  homeroomName: z.string().nullable(),
  activeCount: z.int().nonnegative(),
});
export type SectionListItem = z.infer<typeof SectionListItem>;

export const EmployeeListItem = Employee.extend({
  branchName: z.string(),
  sections: z.array(z.object({ id: Id, name: z.string() })),
});
export type EmployeeListItem = z.infer<typeof EmployeeListItem>;

export const CurrentUser = z.object({
  user: User,
  roles: z.array(Role),
  grants: z.array(Grant),
});
export type CurrentUser = z.infer<typeof CurrentUser>;

export const DashboardSummary = z.object({
  activeStudents: z.int(),
  newStudents: z.int(),
  withdrawnStudents: z.int(),
  teachers: z.int(),
  activeSections: z.int(),
  /** Rate over the last recorded school day, null if none. */
  lastDayAttendanceRate: z.number().nullable(),
  /** Change vs the previous recorded day, in percentage points. */
  attendanceRateChange: z.number().nullable(),
  attendanceByDay: z.array(
    z.object({
      date: IsoDate,
      present: z.int(),
      absent: z.int(),
      late: z.int(),
      excused: z.int(),
    }),
  ),
  /** Active enrollments per month of the year (cumulative by start date). */
  enrollmentByMonth: z.array(z.object({ month: z.string(), count: z.int() })),
  /** Per currency, never summed across currencies. */
  collections: z.array(
    z.object({
      currency: CurrencyCode,
      collectedMinor: z.int(),
      overdueMinor: z.int(),
    }),
  ),
  recentActivity: z.array(AuditLog.extend({ actorName: z.string() })),
});
export type DashboardSummary = z.infer<typeof DashboardSummary>;

export const PaymentListItem = Payment.extend({
  studentName: z.string(),
  studentNumber: z.string(),
  total: Money,
});
export type PaymentListItem = z.infer<typeof PaymentListItem>;

export const CashboxWithBalance = Cashbox.extend({
  balance: Money,
});
export type CashboxWithBalance = z.infer<typeof CashboxWithBalance>;

export const AttendanceSheet = z.object({
  sectionId: Id,
  date: IsoDate,
  session: AttendanceSession.nullable(),
  rows: z.array(
    z.object({
      enrollmentId: Id,
      studentId: Id,
      fullName: z.string(),
      status: AttendanceStatus.nullable(),
      note: z.string().nullable(),
    }),
  ),
});
export type AttendanceSheet = z.infer<typeof AttendanceSheet>;

export const RouteListItem = TransportRoute.extend({
  branchName: z.string(),
  stopsCount: z.int(),
  activeSubscribers: z.int(),
});
export type RouteListItem = z.infer<typeof RouteListItem>;

export const AuditLogItem = AuditLog.extend({ actorName: z.string() });
export type AuditLogItem = z.infer<typeof AuditLogItem>;

/** Dev-only user switcher entry. */
export const DemoUser = z.object({
  id: Id,
  fullName: z.string(),
  roleNames: z.array(z.string()),
});
export type DemoUser = z.infer<typeof DemoUser>;

/* ---------- identity completeness report (DEC-015) ---------- */

export const ExpiryStateSchema = z.enum(["expired", "expiring", "ok", "none"]);

export const IdentityReportRow = z.object({
  studentId: Id,
  studentNumber: z.string(),
  fullName: z.string(),
  photoAttachmentId: Id.nullable(),
  branchId: Id.nullable(),
  sectionId: Id.nullable(),
  sectionName: z.string().nullable(),
  gradeName: z.string().nullable(),
  /** true = filled. Keys are the counted fields. */
  fields: z.record(IdentityFieldSchema, z.boolean()),
  filled: z.int().nonnegative(),
  total: z.int().positive(),
  expiryDate: IsoDate.nullable(),
  /** Judged against the student's own branch date (DEC-011). */
  expiry: ExpiryStateSchema,
  daysLeft: z.int().nullable(),
});
export type IdentityReportRow = z.infer<typeof IdentityReportRow>;

export const SectionCompleteness = z.object({
  sectionId: Id,
  sectionName: z.string(),
  gradeName: z.string(),
  branchId: Id,
  students: z.int().nonnegative(),
  /** Filled and total counted fields summed over the section's students. */
  filled: z.int().nonnegative(),
  total: z.int().nonnegative(),
  /** 0..100, whole number. */
  percent: z.int().min(0).max(100),
});
export type SectionCompleteness = z.infer<typeof SectionCompleteness>;

export const IdentityReport = z.object({
  rows: paginated(IdentityReportRow),
  sections: z.array(SectionCompleteness),
  /** Over every student in scope, whatever the "missing" filter says. */
  alerts: z.object({
    expired: z.int().nonnegative(),
    expiring: z.int().nonnegative(),
  }),
  /** Ids of the filtered students who are not complete, in table order. */
  incompleteIds: z.array(Id),
});
export type IdentityReport = z.infer<typeof IdentityReport>;

/** One line of the Excel export: full identity data. */
export const IdentityExportRow = z.object({
  studentNumber: z.string(),
  firstName: z.string(),
  fatherName: z.string(),
  grandfatherName: z.string().nullable(),
  familyName: z.string(),
  fullName: z.string(),
  gender: Gender,
  birthDate: IsoDate,
  branchName: z.string().nullable(),
  gradeName: z.string().nullable(),
  sectionName: z.string().nullable(),
  nationality: CountryCode.nullable(),
  documentType: DocumentType.nullable(),
  documentNumber: z.string().nullable(),
  issueDate: IsoDate.nullable(),
  expiryDate: IsoDate.nullable(),
  issuePlace: z.string().nullable(),
  placeOfBirth: z.string().nullable(),
  motherFullName: z.string().nullable(),
  hasPhoto: z.boolean(),
});
export type IdentityExportRow = z.infer<typeof IdentityExportRow>;

/* ---------- school setup ---------- */

/** A branch with what the admin screen needs to explain what is allowed. */
export const BranchAdminItem = Branch.extend({
  /** Receipts were numbered with the code: it can no longer change. */
  codeLocked: z.boolean(),
  /** Active enrollments in the current year (archiving needs 0). */
  activeEnrollments: z.int().nonnegative(),
  sectionCount: z.int().nonnegative(),
});
export type BranchAdminItem = z.infer<typeof BranchAdminItem>;

export const GradeAdminItem = Grade.extend({
  /** Sections (any year, any branch) built on this grade. */
  sectionCount: z.int().nonnegative(),
  /** Fee plans that target it. */
  feePlanCount: z.int().nonnegative(),
});
export type GradeAdminItem = z.infer<typeof GradeAdminItem>;

export const StageAdminItem = Stage.extend({
  grades: z.array(GradeAdminItem),
});
export type StageAdminItem = z.infer<typeof StageAdminItem>;

/**
 * What the first-time checklist looks at. Facts only: which steps exist and
 * what completes them is the UI's registry (app/setupSteps.ts), so later
 * modules add steps without touching the service.
 */
export const SetupFacts = z.object({
  schoolProfileDone: z.boolean(),
  activeBranches: z.int().nonnegative(),
  currentYearId: Id.nullable(),
  grades: z.int().nonnegative(),
  /** Sections in the current year (any branch). */
  sections: z.int().nonnegative(),
  /** Students ever registered (setup is "ready for students" before this). */
  students: z.int().nonnegative(),
  /** Fee plans (a step of the fees module). */
  feePlans: z.int().nonnegative(),
});
export type SetupFacts = z.infer<typeof SetupFacts>;
