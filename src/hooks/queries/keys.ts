/**
 * Single source of query keys. Every key starts with its module so a
 * mutation can invalidate a whole module with one prefix, and carries the
 * caller's scope (user, branch, year) so cached data never leaks between
 * users or contexts.
 */
import type { Id, IsoDate, IsoMonth } from "@/shared/schemas";
import type {
  CanteenReportParams,
  AuditListParams,
  EmployeeListParams,
  FamilyListParams,
  ExpenseListParams,
  JournalListParams,
  GuardianListParams,
  IdentityReportParams,
  PlatformQueueParams,
  OversightParams,
  PaymentListParams,
  ReportParams,
  RegistrationFeesParams,
  SectionListParams,
  SettlementParams,
  StudentListParams,
} from "@/services";
import type { FamilyFeesParams } from "@/shared/schemas";

export type QueryScope = {
  userId: Id | null;
  /** null = every branch the user can access. */
  branchId: Id | null;
  academicYearId: Id | null;
};

type Omit2<T, K extends PropertyKey> = Omit<T, K & keyof T>;
type Scoped<T> = Omit2<T, "branchId" | "academicYearId">;

export const queryKeys = {
  session: {
    all: ["session"] as const,
    me: (userId: Id | null) => ["session", "me", userId] as const,
    demoUsers: () => ["session", "demo-users"] as const,
  },
  school: {
    all: ["school"] as const,
    settings: (s: QueryScope) => ["school", "settings", s.userId] as const,
    currencies: (s: QueryScope) => ["school", "currencies", s.userId] as const,
    branches: (s: QueryScope) => ["school", "branches", s.userId] as const,
    exchangeRates: (s: QueryScope) =>
      ["school", "exchange-rates", s.userId] as const,
    allBranches: (s: QueryScope) =>
      ["school", "all-branches", s.userId] as const,
    setupFacts: (s: QueryScope) => ["school", "setup-facts", s.userId] as const,
    currencyLocked: (s: QueryScope) =>
      ["school", "currency-locked", s.userId] as const,
  },
  academic: {
    all: ["academic"] as const,
    years: (s: QueryScope) => ["academic", "years", s.userId] as const,
    terms: (s: QueryScope) => ["academic", "terms", s.userId] as const,
    structure: (s: QueryScope) => ["academic", "structure", s.userId] as const,
    stages: (s: QueryScope) => ["academic", "stages", s.userId] as const,
    grades: (s: QueryScope) => ["academic", "grades", s.userId] as const,
    sections: (s: QueryScope, p: Scoped<SectionListParams>) =>
      ["academic", "sections", s, p] as const,
    /** Sections of a branch other than the selected one (transfer target). */
    sectionsIn: (s: QueryScope, branchId: Id, academicYearId: Id) =>
      ["academic", "sections-in", s.userId, branchId, academicYearId] as const,
  },
  students: {
    all: ["students"] as const,
    lists: () => ["students", "list"] as const,
    list: (s: QueryScope, p: Scoped<StudentListParams>) =>
      ["students", "list", s, p] as const,
    detail: (s: QueryScope, id: Id) =>
      ["students", "detail", s.userId, id] as const,
    sensitive: (s: QueryScope, id: Id) =>
      ["students", "sensitive", s.userId, id] as const,
    identityReport: (s: QueryScope, p: Scoped<IdentityReportParams>) =>
      ["students", "identity-report", s, p] as const,
    identity: (s: QueryScope, id: Id) =>
      ["students", "identity", s.userId, id] as const,
    documentCheck: (s: QueryScope, key: string) =>
      ["students", "document-check", s.userId, key] as const,
    guardianSearch: (s: QueryScope, q: string) =>
      ["students", "guardian-search", s.userId, q] as const,
    guardianLookup: (s: QueryScope, q: string) =>
      ["students", "guardian-lookup", s.userId, q] as const,
    phoneCheck: (s: QueryScope, phone: string) =>
      ["students", "phone-check", s, phone] as const,
    duplicateCheck: (s: QueryScope, name: string, birthDate: string) =>
      ["students", "duplicate-check", s.userId, name, birthDate] as const,
  },
  enrollments: {
    all: ["enrollments"] as const,
    settlement: (s: QueryScope, p: SettlementParams) =>
      ["enrollments", "settlement", s.userId, p] as const,
  },
  platforms: {
    all: ["platforms"] as const,
    list: (s: QueryScope) => ["platforms", "list", s.userId] as const,
    queue: (
      s: QueryScope,
      p: Omit2<PlatformQueueParams, "branchId" | "academicYearId">,
    ) => ["platforms", "queue", s, p] as const,
    entry: (s: QueryScope, platformId: Id, studentId: Id) =>
      ["platforms", "entry", s, platformId, studentId] as const,
    assignees: (s: QueryScope) => ["platforms", "assignees", s.userId] as const,
    forStudent: (s: QueryScope, studentId: Id) =>
      ["platforms", "for-student", s, studentId] as const,
  },
  attachments: {
    all: ["attachments"] as const,
    one: (s: QueryScope, id: Id) => ["attachments", s.userId, id] as const,
  },
  guardians: {
    all: ["guardians"] as const,
    list: (s: QueryScope, p: GuardianListParams) =>
      ["guardians", "list", s.userId, p] as const,
    detail: (s: QueryScope, id: Id) =>
      ["guardians", "detail", s.userId, id] as const,
  },
  finance: {
    all: ["finance"] as const,
    account: (s: QueryScope, studentId: Id) =>
      ["finance", "account", s.userId, s.academicYearId, studentId] as const,
    payments: (s: QueryScope, p: Omit2<PaymentListParams, "branchId">) =>
      ["finance", "payments", s, p] as const,
    paymentDraft: (s: QueryScope, familyId: Id) =>
      ["finance", "payment-draft", s, familyId] as const,
    receipt: (s: QueryScope, paymentId: Id) =>
      ["finance", "receipt", s.userId, paymentId] as const,
    verify: (token: string) => ["finance", "verify", token] as const,
    families: (s: QueryScope, p: Scoped<FamilyListParams>) =>
      ["finance", "families", s, p] as const,
    family: (s: QueryScope, id: Id) =>
      ["finance", "family", s.userId, s.academicYearId, id] as const,
    familyCounts: (s: QueryScope, search: string) =>
      ["finance", "family-counts", s, search] as const,
    monthCollection: (s: QueryScope) =>
      ["finance", "month-collection", s] as const,
    familyOfGuardian: (s: QueryScope, guardianId: Id) =>
      ["finance", "family-of-guardian", s.userId, guardianId] as const,
    registrationFees: (s: QueryScope, p: RegistrationFeesParams) =>
      ["finance", "registration-fees", s.userId, s.academicYearId, p] as const,
    familyFees: (s: QueryScope, p: FamilyFeesParams) =>
      ["finance", "family-fees", s.userId, s.academicYearId, p] as const,
    feesDraft: (s: QueryScope, studentId: Id) =>
      ["finance", "fees-draft", s.userId, s.academicYearId, studentId] as const,
    presets: (s: QueryScope) => ["finance", "presets", s.userId] as const,
    priceListApply: (s: QueryScope) =>
      ["finance", "price-list-apply", s] as const,
    settings: (s: QueryScope) => ["finance", "settings", s.userId] as const,
    priceList: (s: QueryScope, yearId: Id, branchId: Id) =>
      ["finance", "price-list", s.userId, yearId, branchId] as const,
  },
  cash: {
    all: ["cash"] as const,
    expenses: (s: QueryScope, p: Omit2<ExpenseListParams, "branchId">) =>
      ["cash", "expenses", s, p] as const,
    journal: (s: QueryScope, p: Omit2<JournalListParams, "branchId">) =>
      ["cash", "journal", s.userId, s.branchId, p] as const,
    accounting: (s: QueryScope, p: { from: IsoDate; to: IsoDate }) =>
      ["cash", "accounting", s.userId, s.branchId, p] as const,
    categories: (s: QueryScope) => ["cash", "categories", s.userId] as const,
  },
  canteen: {
    all: ["canteen"] as const,
    week: (s: QueryScope, date: IsoDate | null) =>
      ["canteen", "week", s.userId, s.branchId, date] as const,
    summary: (s: QueryScope, p: { from: IsoDate; to: IsoDate }) =>
      ["canteen", "summary", s.userId, s.branchId, p] as const,
    report: (s: QueryScope, p: Omit2<CanteenReportParams, "branchId">) =>
      ["canteen", "report", s.userId, s.branchId, p] as const,
  },
  attendance: {
    all: ["attendance"] as const,
    day: (s: QueryScope, date: IsoDate | null) =>
      ["attendance", "day", s, date] as const,
    absences: (s: QueryScope, p: { from: IsoDate; to: IsoDate }) =>
      ["attendance", "absences", s, p] as const,
    sheet: (s: QueryScope, sectionId: Id, date: IsoDate) =>
      ["attendance", "sheet", s.userId, sectionId, date] as const,
    student: (s: QueryScope, studentId: Id) =>
      ["attendance", "student", s, studentId] as const,
    register: (s: QueryScope, sectionId: Id | null, month: IsoMonth) =>
      ["attendance", "register", s.userId, sectionId, month] as const,
    followUp: (s: QueryScope) => ["attendance", "follow-up", s] as const,
  },
  transport: {
    all: ["transport"] as const,
    routes: (s: QueryScope) => ["transport", "routes", s] as const,
    subscriptions: (s: QueryScope, routeId: Id) =>
      ["transport", "subscriptions", s.userId, routeId] as const,
  },
  employees: {
    all: ["employees"] as const,
    list: (s: QueryScope, p: Scoped<EmployeeListParams>) =>
      ["employees", "list", s, p] as const,
    detail: (s: QueryScope, id: Id) => ["employees", "detail", s, id] as const,
  },
  audit: {
    all: ["audit"] as const,
    list: (s: QueryScope, p: Omit2<AuditListParams, "branchId">) =>
      ["audit", "list", s, p] as const,
  },
  users: {
    all: ["users"] as const,
    list: (s: QueryScope) => ["users", "list", s.userId] as const,
  },
  reports: {
    all: ["reports"] as const,
    period: (s: QueryScope, p: ReportParams) =>
      ["reports", "period", s.userId, s.branchId, p] as const,
    discounts: (s: QueryScope, p: OversightParams) =>
      ["reports", "discounts", s.userId, s.branchId, p] as const,
    oversight: (s: QueryScope, p: OversightParams) =>
      ["reports", "oversight", s.userId, s.branchId, p] as const,
  },
  dashboard: {
    all: ["dashboard"] as const,
    money: (s: QueryScope) =>
      ["dashboard", "money", s.userId, s.branchId] as const,
    students: (s: QueryScope) => ["dashboard", "students", s] as const,
    activity: (s: QueryScope) =>
      ["dashboard", "activity", s.userId, s.branchId] as const,
  },
};
