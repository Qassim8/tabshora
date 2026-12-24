/**
 * Read models returned by services (joins done "server side").
 * Not tables: they combine rows the UI would otherwise fetch separately.
 */
import { z } from "zod";
import {
  CurrencyCode,
  DecimalString,
  Gender,
  Id,
  IsoDate,
  IsoDateTime,
  Money,
  paginated,
} from "./common";
import { Grade, Section, Stage } from "./academic";
import {
  Branch,
  DefaultSchedule,
  RefundPolicy,
  SiblingOrderBy,
} from "./school";
import { Employee } from "./staff";
import { Enrollment, Guardian, Student, StudentGuardian } from "./students";
import {
  Charge,
  ChargeAdjustment,
  DiscountPreset,
  FamilyAccount,
  Payment,
  PaymentAllocation,
  PaymentLine,
  PaymentMethod,
  PaymentSchedule,
  PaymentStatus,
  ScheduleLine,
} from "./fees";
import { AuditLog, Grant, Role, User } from "./access";
import {
  CashDayClosing,
  CashDaySummary,
  CashDirection,
  CashMovementKind,
  Cashbox,
  Expense,
  ExpenseCategory,
} from "./cash";
import { AttendanceSession, AttendanceStatus } from "./attendance";
import { TransportRoute } from "./transport";
import { CountryCode, DocumentType, IdentityFieldSchema } from "./identity";

/** A charge has no due date: its timing is the family's schedule. */
export const ChargeStatus = z.enum(["paid", "partial", "unpaid", "cancelled"]);
export type ChargeStatus = z.infer<typeof ChargeStatus>;

/** Payment status of a family (and of each of its children), DEC-024. */
export const AccountStanding = z.enum(["overdue", "remaining", "paid", "none"]);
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
  /** From the payer's family account; null without `fees:view`. */
  standing: AccountStanding.nullable(),
  /** The payer's page (DEC-028); null without a payer or `fees:view`. */
  familyAccountId: Id.nullable(),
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
  /** Cumulative: expected by the schedule up to today minus paid up to today. */
  overdueMinor: z.int(),
  /** Covered by the schedule (trimmed to the net). */
  scheduledMinor: z.int(),
  /** Net the schedule does not cover ("غير مجدول"); 0 without a schedule. */
  unscheduledMinor: z.int(),
  /** Paid money not allocated (family credit or a pending refund). */
  creditMinor: z.int(),
  hasSchedule: z.boolean(),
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

/**
 * Step 1 of registration (DEC-028): a guardian found by phone or name, their
 * children and who pays for them (the new child joins that payer).
 */
export const GuardianLookup = z.object({
  guardian: Guardian,
  /** Their usual relation to their children (father, mother…). */
  relation: StudentGuardian.shape.relation,
  /** Pays for at least one child. */
  isPayer: z.boolean(),
  /** The children's payer when it is someone else (one payer only). */
  payer: z
    .object({ id: Id, fullName: z.string(), phone: z.string() })
    .nullable(),
  children: z.array(ChildRef.extend({ gradeName: z.string().nullable() })),
});
export type GuardianLookup = z.infer<typeof GuardianLookup>;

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
  /** The guardian's family account (when they pay for a child); null otherwise. */
  familyAccountId: Id.nullable(),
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

/** A charge with what the family's payments covered on it (automatic). */
export const ChargeView = z.object({
  charge: Charge,
  adjustments: z.array(ChargeAdjustment),
  status: ChargeStatus,
  netMinor: z.int(),
  /** The automatic internal allocation: shown for information only. */
  paidMinor: z.int(),
  remainingMinor: z.int(),
  feeItemName: z.string().nullable(),
  /**
   * On a former payer of the student (DEC-044): what they paid stays theirs,
   * so its amount, discounts and cancelling are closed.
   */
  frozen: z.boolean(),
});
export type ChargeView = z.infer<typeof ChargeView>;

/** Share of one child (or the opening balance) in one currency. */
export const ShareSummary = z.object({
  currency: CurrencyCode,
  netMinor: z.int(),
  paidMinor: z.int(),
  remainingMinor: z.int(),
});
export type ShareSummary = z.infer<typeof ShareSummary>;

/** The student's finance tab: their share of the family account. */
export const StudentAccount = z.object({
  studentId: Id,
  /** null when the student has no payer yet. */
  familyAccountId: Id.nullable(),
  guardianName: z.string().nullable(),
  asOf: IsoDate,
  shares: z.array(ShareSummary),
  charges: z.array(ChargeView),
  /** The family's standing (the student list shows the same). */
  standing: AccountStanding,
});
export type StudentAccount = z.infer<typeof StudentAccount>;

export const ScheduleLineView = ScheduleLine.extend({
  effectiveMinor: z.int(),
  coveredMinor: z.int(),
  remainingMinor: z.int(),
  state: z.enum(["paid", "partial", "upcoming", "overdue"]),
});
export type ScheduleLineView = z.infer<typeof ScheduleLineView>;

export const FamilyListItem = z.object({
  familyAccountId: Id,
  guardianId: Id,
  guardianName: z.string(),
  guardianPhone: z.string(),
  childrenCount: z.int().nonnegative(),
  /** This year's children, eldest first (for the search card). */
  children: z.array(z.object({ id: Id, fullName: z.string() })),
  /** Found through another guardian ("الأم: …"); null otherwise. */
  matchedVia: z.string().nullable(),
  /** Per currency, for the selected year. */
  summaries: z.array(AccountSummary),
  standing: AccountStanding,
  hasSchedule: z.boolean(),
  /** The date of the family's latest approved receipt (this year or not); null = none. */
  lastPaymentOn: IsoDate.nullable(),
});
export type FamilyListItem = z.infer<typeof FamilyListItem>;

/** «تحصيل الشهر» (DEC-032): هذا الشهر | متأخر | الكل. */
export const MonthCollectionFilter = z.enum(["month", "late", "all"]);
export type MonthCollectionFilter = z.infer<typeof MonthCollectionFilter>;

/** A payer who owes now: late, or falling due before the month ends. */
export const MonthCollectionRow = z.object({
  /** familyAccountId:currency (a payer has one row per currency). */
  key: z.string(),
  familyAccountId: Id,
  guardianName: z.string(),
  guardianPhone: z.string(),
  childrenCount: z.int().nonnegative(),
  currency: CurrencyCode,
  /** What to ask for: the late amount, else what falls due this month. */
  askMinor: z.int().positive(),
  late: z.boolean(),
  lateMinor: z.int().nonnegative(),
  thisMonthMinor: z.int().nonnegative(),
  oldestLateDate: IsoDate.nullable(),
  nextDueDate: IsoDate.nullable(),
  /** A payment date in this month still has something left on it. */
  dueThisMonth: z.boolean(),
  /** The last «تذكير» sent from the list (the operations log). */
  lastReminderAt: IsoDateTime.nullable(),
  lastReminderByName: z.string().nullable(),
});
export type MonthCollectionRow = z.infer<typeof MonthCollectionRow>;

export const MonthCollection = z.object({
  /** "Today" in the zone of the branch asked for (DEC-011). */
  today: IsoDate,
  from: IsoDate,
  to: IsoDate,
  rows: z.array(MonthCollectionRow),
});
export type MonthCollection = z.infer<typeof MonthCollection>;

export const FamilyFilter = z.enum([
  "overdue",
  "remaining",
  "paid",
  "no_schedule",
]);
export type FamilyFilter = z.infer<typeof FamilyFilter>;

export const FamilyChild = ChildRef.extend({
  birthDate: IsoDate,
  branchName: z.string().nullable(),
  gradeName: z.string().nullable(),
  sectionName: z.string().nullable(),
  enrollmentStatus: Enrollment.shape.status.nullable(),
  shares: z.array(ShareSummary),
  charges: z.array(ChargeView),
});
export type FamilyChild = z.infer<typeof FamilyChild>;

/** A line of the family's transactions log, newest first. */
export const FamilyLogEntry = z.object({
  at: IsoDateTime,
  date: IsoDate,
  kind: z.enum([
    "charge",
    "charge_cancelled",
    "adjustment",
    "payment",
    "payment_cancelled",
  ]),
  description: z.string(),
  /** Signed: + raises what the family owes, - lowers it. */
  amountMinor: z.int(),
  currency: CurrencyCode,
  studentName: z.string().nullable(),
  reference: z.string().nullable(),
});
export type FamilyLogEntry = z.infer<typeof FamilyLogEntry>;

export const FamilySchedule = z.object({
  currency: CurrencyCode,
  schedule: PaymentSchedule.nullable(),
  lines: z.array(ScheduleLineView),
  netMinor: z.int(),
  /** Paid on this year's charges up to today. */
  paidMinor: z.int(),
  unscheduledMinor: z.int(),
  overdueMinor: z.int(),
});
export type FamilySchedule = z.infer<typeof FamilySchedule>;

/** A child of the family eligible for a sibling preset they do not have (DEC-027). */
export const DiscountAlert = z.object({
  studentId: Id,
  studentName: z.string(),
  presetId: Id,
  presetName: z.string(),
  /** The child's rank in the family under the policy's order. */
  order: z.int(),
});
export type DiscountAlert = z.infer<typeof DiscountAlert>;

export const FamilyDetail = z.object({
  account: FamilyAccount,
  guardian: Guardian,
  asOf: IsoDate,
  academicYearId: Id,
  /** Only the children the caller may see. */
  children: z.array(FamilyChild),
  /** Opening balances (no student). */
  openingBalances: z.array(ChargeView),
  summaries: z.array(AccountSummary),
  standing: AccountStanding,
  /** One per currency of this year's charges. */
  schedules: z.array(FamilySchedule),
  payments: z.array(
    z.object({
      payment: Payment,
      lines: z.array(PaymentLine),
      allocations: z.array(PaymentAllocation),
      amountMinor: z.int(),
      /** Given back so far (refundPolicy = manual). */
      refundedMinor: z.int(),
    }),
  ),
  log: z.array(FamilyLogEntry),
  /** What the caller may do here (the service checks again). */
  can: z.object({
    grantDiscount: z.boolean(),
    cancelCharge: z.boolean(),
    editSchedule: z.boolean(),
    openingBalance: z.boolean(),
    /** payments:create in a branch of the family. */
    receivePayment: z.boolean(),
    /** payments:cancel (and payments:cancel_closed for a closed day). */
    cancelPayment: z.boolean(),
    /** payments:refund and refundPolicy = manual. */
    refundPayment: z.boolean(),
  }),
  refundPolicy: z.enum(["none", "manual", "family_credit"]),
  siblingOrderBy: SiblingOrderBy,
  /** The children's other guardians (mother…), for «تفاصيل أكثر». */
  otherGuardians: z.array(
    z.object({
      guardianId: Id,
      fullName: z.string(),
      phone: z.string(),
      relation: StudentGuardian.shape.relation,
      childNames: z.array(z.string()),
    }),
  ),
  /** May edit the payer's contact data. */
  canEditGuardian: z.boolean(),
  /** Not dismissed; only for children the caller may see. */
  discountAlerts: z.array(DiscountAlert),
});
export type FamilyDetail = z.infer<typeof FamilyDetail>;

/** A student with no fees this year and what the price list would charge. */
export const PriceListApplyRow = z.object({
  studentId: Id,
  studentNumber: z.string(),
  fullName: z.string(),
  gradeName: z.string(),
  sectionName: z.string(),
  branchName: z.string(),
  guardianName: z.string().nullable(),
  currency: CurrencyCode,
  items: z.array(
    z.object({ feeItemId: Id, name: z.string(), amountMinor: z.int() }),
  ),
  totalMinor: z.int(),
  /** Why it cannot be applied (no payer, no price for the grade); null = it can. */
  blockedReason: z.string().nullable(),
});
export type PriceListApplyRow = z.infer<typeof PriceListApplyRow>;

/** Pre-filled fees step of registration / re-enrollment. */
export const StudentFeesDraft = z.object({
  /** null while registering: the student is saved with the fees (DEC-028). */
  studentId: Id.nullable(),
  enrollmentId: Id.nullable(),
  academicYearId: Id,
  currency: CurrencyCode,
  /** Fee items with the price-list amount (null = no price), current amount if already charged. */
  items: z.array(
    z.object({
      feeItemId: Id,
      name: z.string(),
      kind: z.string(),
      priceMinor: z.int().nullable(),
      /** The whole yearly amount on the student, whoever pays it (DEC-044). */
      currentMinor: z.int().nullable(),
      /** The part of it billed before a payer change: it cannot change here. */
      frozenMinor: z.int(),
    }),
  ),
  /** Preset ids suggested for this child (sibling rule), less the ignored ones; never applied by themselves. */
  suggestedPresetIds: z.array(Id),
  /** Presets already applied on this child's charges this year. */
  appliedPresetIds: z.array(Id),
  /** Active presets (to show what a suggestion gives). */
  presets: z.array(DiscountPreset),
  /** The policy's default schedule (for a family without one). */
  defaultSchedule: DefaultSchedule,
  siblingOrder: z.int(),
  siblingOrderBy: SiblingOrderBy,
  /** Alerts for the family's other children (e.g. a younger one under the age order). */
  otherAlerts: z.array(DiscountAlert),
  /** The family already has a schedule for this year and currency. */
  hasSchedule: z.boolean(),
  /**
   * The payer's schedule and totals for the year and currency before this
   * step, to preview and edit the new schedule here (null = no payer yet).
   */
  familySchedule: z
    .object({
      lines: z.array(ScheduleLine),
      netMinor: z.int(),
      paidMinor: z.int(),
    })
    .nullable(),
  /** This student's current net in the year (0 when new). */
  studentNetMinor: z.int(),
  today: IsoDate,
  /** First due date of a new schedule. */
  scheduleStart: IsoDate,
  familyAccountId: Id.nullable(),
  guardianName: z.string().nullable(),
  canGrantDiscount: z.boolean(),
});
export type StudentFeesDraft = z.infer<typeof StudentFeesDraft>;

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
  /** A temporary password is still in use: only the change screen is open. */
  mustChangePassword: z.boolean(),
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
  /** The payer guardian (the receipt is the family's). */
  payerName: z.string(),
  total: Money,
  /** How it was paid (one per line; mixed = several). */
  methods: z.array(PaymentMethod),
  /** Who took the money. */
  receivedByName: z.string(),
  refundedMinor: z.int(),
});
export type PaymentListItem = z.infer<typeof PaymentListItem>;

/** A page of receipts with the period's total per currency (cancelled left out). */
export const PaymentListResult = paginated(PaymentListItem).extend({
  totals: z.array(
    z.object({ currency: CurrencyCode, amountMinor: z.int(), count: z.int() }),
  ),
  /** Everyone who took a receipt the caller can see (the employee filter). */
  receivers: z.array(z.object({ id: Id, name: z.string() })),
});
export type PaymentListResult = z.infer<typeof PaymentListResult>;

/** One currency the collector may take money in, with the family's figures. */
export const PaymentDraftOption = z.object({
  currency: CurrencyCode,
  cashboxes: z.array(
    z.object({ id: Id, name: z.string(), methods: z.array(PaymentMethod) }),
  ),
  /** Everything still open (all years): the most a payment may be. */
  remainingMinor: z.int(),
  overdueMinor: z.int(),
  hasSchedule: z.boolean(),
  nextDue: z
    .object({ dueDate: IsoDate, amountMinor: z.int().positive() })
    .nullable(),
  creditMinor: z.int(),
});
export type PaymentDraftOption = z.infer<typeof PaymentDraftOption>;

/** What the «استلام دفعة» sheet needs for one payer in one branch. */
export const PaymentDraft = z.object({
  familyAccountId: Id,
  payerName: z.string(),
  payerPhone: z.string(),
  branchId: Id,
  /** "Today" in the branch's zone (DEC-011). */
  today: IsoDate,
  options: z.array(PaymentDraftOption),
  /** «خصم من الراتب» may be offered (staff child or policy). */
  payrollAllowed: z.boolean(),
  /** payments:backdate in the branch. */
  canBackdate: z.boolean(),
  refundPolicy: RefundPolicy,
  /** «آخر سعر بنكك»: offered again on the next Bankak payment (DEC-032). */
  lastBankakRate: DecimalString.nullable(),
});
export type PaymentDraft = z.infer<typeof PaymentDraft>;

/** A receipt to show, print or send again: the frozen copy plus its state now. */
export const ReceiptView = z.object({
  payment: Payment,
  refundedMinor: z.int(),
  /** The receipt's verification page, absolute. */
  verifyPath: z.string().nullable(),
  /**
   * `cancel`: payments:cancel. `cancelClosed`: payments:cancel_closed, needed
   * when `dayClosed` (the receipt's cash day is already closed, DEC-030).
   */
  can: z.object({
    cancel: z.boolean(),
    cancelClosed: z.boolean(),
    refund: z.boolean(),
  }),
  /** The receipt's day was closed: cancelling it needs `cancelClosed`. */
  dayClosed: z.boolean(),
  /** The payer's current name and phone (WhatsApp goes to today's number). */
  payerName: z.string(),
  payerPhone: z.string(),
  /** What is left on the payer now, all years, in the receipt's currency. */
  remainingNowMinor: z.int(),
  /** What would be left if this receipt were cancelled (the confirm text). */
  remainingAfterCancelMinor: z.int(),
  /** Still held by the school: amount − refunds (the refund limit). */
  heldMinor: z.int(),
});
export type ReceiptView = z.infer<typeof ReceiptView>;

/**
 * The public /r/:token page: only what proves the receipt (no phone, no
 * children, no balances), and the payer's first name.
 */
export const ReceiptVerification = z.object({
  status: PaymentStatus,
  schoolName: z.string(),
  number: z.string(),
  receivedOn: IsoDate,
  amount: Money,
  payerFirstName: z.string(),
});
export type ReceiptVerification = z.infer<typeof ReceiptVerification>;

export const CashboxWithBalance = Cashbox.extend({
  balance: Money,
});
export type CashboxWithBalance = z.infer<typeof CashboxWithBalance>;

/* ---------- the cash day (DEC-030) ---------- */

export const ExpenseCategoryItem = ExpenseCategory.extend({
  /** Used by an expense: switched off, never deleted. */
  inUse: z.boolean(),
});
export type ExpenseCategoryItem = z.infer<typeof ExpenseCategoryItem>;

export const ExpenseCategoryList = z.object({
  categories: z.array(ExpenseCategoryItem),
  /** Owner and accountant only. */
  canManage: z.boolean(),
});
export type ExpenseCategoryList = z.infer<typeof ExpenseCategoryList>;

export const CashDayClosingItem = CashDayClosing.extend({
  closedByName: z.string(),
  reopenedByName: z.string().nullable(),
});
export type CashDayClosingItem = z.infer<typeof CashDayClosingItem>;

/** An expense as its lists show it, with what the caller may do to it now. */
const ExpenseView = Expense.extend({
  categoryName: z.string(),
  canEdit: z.boolean(),
  canCancel: z.boolean(),
  /** Its day is closed: cancelling writes on today. */
  dayClosed: z.boolean(),
});

export const ExpenseListItem = ExpenseView.extend({ createdByName: z.string() });
export type ExpenseListItem = z.infer<typeof ExpenseListItem>;

/** A page of expenses and what the whole filtered list comes to. */
export const ExpenseListResult = paginated(ExpenseListItem).extend({
  /** Per currency, cancelled ones left out. */
  totals: z.array(
    z.object({ currency: CurrencyCode, count: z.int(), amountMinor: z.int() }),
  ),
});
export type ExpenseListResult = z.infer<typeof ExpenseListResult>;

/** One line of the day in plain words (a receipt, an expense, a cancellation). */
export const CashDayEntry = z.object({
  id: Id,
  at: IsoDateTime,
  kind: CashMovementKind,
  direction: CashDirection,
  method: PaymentMethod,
  amountMinor: z.int(),
  title: z.string(),
  detail: z.string().nullable(),
  paymentId: Id.nullable(),
  expense: ExpenseView.nullable(),
});
export type CashDayEntry = z.infer<typeof CashDayEntry>;

export const CashDayView = z.object({
  cashbox: z.object({
    id: Id,
    name: z.string(),
    branchId: Id,
    branchName: z.string(),
    currency: CurrencyCode,
  }),
  date: IsoDate,
  today: IsoDate,
  /** Frozen from the closing when the day is closed, else computed now. */
  summary: CashDaySummary,
  inMinor: z.int(),
  outMinor: z.int(),
  closing: CashDayClosingItem.nullable(),
  entries: z.array(CashDayEntry),
  /** Days with cash still to close, oldest first (up to today). */
  pendingDays: z.array(IsoDate),
  /** Why this day cannot be closed now, or null. */
  closeBlocker: z.string().nullable(),
  /** The day that may be reopened (the last closed one). */
  lastClosing: z.object({ id: Id, date: IsoDate }).nullable(),
  can: z.object({
    addExpense: z.boolean(),
    close: z.boolean(),
    cancelAfterClosing: z.boolean(),
    manageCategories: z.boolean(),
  }),
});
export type CashDayView = z.infer<typeof CashDayView>;

/** The home card: each visible cashbox today, and what is left to close. */
export const CashOverviewItem = z.object({
  cashboxId: Id,
  cashboxName: z.string(),
  branchId: Id,
  branchName: z.string(),
  currency: CurrencyCode,
  today: IsoDate,
  openingMinor: z.int(),
  inMinor: z.int(),
  outMinor: z.int(),
  expectedMinor: z.int(),
  todayClosed: z.boolean(),
  pendingDays: z.array(IsoDate),
  /** Receipts and expenses of today, for «أين أنا من اليوم؟». */
  receiptsCount: z.int(),
  expensesCount: z.int(),
  /** Anything at all was written on today's day, in any method. */
  hasActivity: z.boolean(),
});
export type CashOverviewItem = z.infer<typeof CashOverviewItem>;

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
  /** The login: the demo accounts fill it on the sign-in screen. */
  email: z.string(),
  roleNames: z.array(z.string()),
  roleKeys: z.array(z.string()),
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
  /** Price-list cells (any year, any branch) for it. */
  priceCount: z.int().nonnegative(),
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
  /** Price-list cells of the current year (a step of the fees module). */
  pricesThisYear: z.int().nonnegative(),
});
export type SetupFacts = z.infer<typeof SetupFacts>;
