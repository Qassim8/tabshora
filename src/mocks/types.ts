import type {
  AcademicYear,
  AttendanceRecord,
  AttendanceSession,
  AuditLog,
  Branch,
  CanteenPurchase,
  CanteenRevenue,
  BranchCurrencySetting,
  Cashbox,
  CashMovement,
  ChargeAdjustment,
  Currency,
  Employee,
  Enrollment,
  ExchangeRate,
  Expense,
  ExpenseCategory,
  FeeItem,
  Charge,
  DiscountPreset,
  DiscountSuggestionDismissal,
  FamilyAccount,
  PaymentSchedule,
  PriceListEntry,
  Grade,
  Guardian,
  Id,
  IsoDate,
  IsoDateTime,
  Payment,
  PaymentAllocation,
  PaymentLine,
  PaymentRefund,
  Permission,
  Role,
  RouteStop,
  SchoolSettings,
  Section,
  Stage,
  Student,
  StudentGuardian,
  StudentIdentity,
  Attachment,
  ExternalPlatform,
  ExternalRegistration,
  PlatformAssignment,
  StudentSensitive,
  TeacherAssignment,
  Term,
  TransportRoute,
  TransportSubscription,
  User,
  UserRole,
} from "@/shared/schemas";

/** In-memory "database": one array per table, like the future PostgreSQL schema. */
export type MockDb = {
  school: SchoolSettings;
  currencies: Currency[];
  branches: Branch[];
  branchCurrencySettings: BranchCurrencySetting[];
  exchangeRates: ExchangeRate[];
  academicYears: AcademicYear[];
  terms: Term[];
  stages: Stage[];
  grades: Grade[];
  sections: Section[];
  students: Student[];
  guardians: Guardian[];
  studentGuardians: StudentGuardian[];
  enrollments: Enrollment[];
  feeItems: FeeItem[];
  /** One per payer guardian (DEC-024). */
  familyAccounts: FamilyAccount[];
  /** Yearly fee items per student and opening balances, on the family account. */
  charges: Charge[];
  priceListEntries: PriceListEntry[];
  paymentSchedules: PaymentSchedule[];
  discountPresets: DiscountPreset[];
  chargeAdjustments: ChargeAdjustment[];
  discountSuggestionDismissals: DiscountSuggestionDismissal[];
  payments: Payment[];
  paymentLines: PaymentLine[];
  paymentAllocations: PaymentAllocation[];
  /** Money given back from receipts (refundPolicy = manual). */
  paymentRefunds: PaymentRefund[];
  cashboxes: Cashbox[];
  cashMovements: CashMovement[];
  expenseCategories: ExpenseCategory[];
  expenses: Expense[];
  /** The canteen's own account (DEC-049): never in the cash ledger. */
  canteenRevenues: CanteenRevenue[];
  canteenPurchases: CanteenPurchase[];
  /** One live row per cashbox and day; reopened rows stay as history. */
  attendanceSessions: AttendanceSession[];
  attendanceRecords: AttendanceRecord[];
  transportRoutes: TransportRoute[];
  routeStops: RouteStop[];
  transportSubscriptions: TransportSubscription[];
  employees: Employee[];
  teacherAssignments: TeacherAssignment[];
  users: User[];
  roles: Role[];
  permissions: Permission[];
  userRoles: UserRole[];
  /** Users still on a temporary password (the API's `must_change_password`). */
  mustChangePassword: Id[];
  /**
   * Accounts locked after wrong passwords (the API's `locked_until`). The demo
   * sign-in takes any password, so nothing here locks by itself.
   */
  accountLocks: { userId: Id; lockedUntil: IsoDateTime; failedLogins: number }[];
  auditLogs: AuditLog[];
  /** Next receipt number per branch (like a PostgreSQL sequence). */
  /** Receipt counters, keyed `branchId/academicYearId` (DEC-039). */
  paymentSequences: Record<string, number>;
  studentSequence: number;
  /** The last «رقم ولي الأمر» given (DEC-053). */
  payerSequence: number;
  /** Health/private notes: a separate table behind `student_sensitive`. */
  studentSensitive: StudentSensitive[];
  /** Identity data: a separate table behind `student_identity`. */
  studentIdentity: StudentIdentity[];
  /** Uploaded files (student photos). */
  attachments: Attachment[];
  /** Government / exam platforms keyed in by hand, and the progress on them. */
  externalPlatforms: ExternalPlatform[];
  externalRegistrations: ExternalRegistration[];
  platformAssignments: PlatformAssignment[];
};

/** Everything an operation needs besides the data. */
export type OpContext = {
  db: MockDb;
  actorId: Id;
  now: IsoDateTime;
  today: IsoDate;
  newId: () => Id;
  /** Unguessable token (receipt verification); random when not given. */
  newToken?: () => string;
};
