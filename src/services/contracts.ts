/**
 * Data-access contracts. The UI depends only on these interfaces; the mock
 * and (later) HTTP implementations are interchangeable behind them.
 * Every method is async and enforces the caller's permissions and scope.
 */
import type {
  AccountStanding,
  AcademicYear,
  AttendanceSheet,
  AuditLogItem,
  Branch,
  CancelChargeInput,
  CancelPaymentInput,
  CashboxWithBalance,
  ChargeAdjustment,
  CreateChargeAdjustmentInput,
  CashMovement,
  CreatePaymentInput,
  Currency,
  CurrentUser,
  DashboardSummary,
  DemoUser,
  EmployeeKind,
  EmployeeListItem,
  ExchangeRate,
  Expense,
  Grade,
  Guardian,
  Id,
  IsoDate,
  ListParams,
  Paginated,
  Payment,
  StudentCharge,
  PaymentListItem,
  PaymentStatus,
  RegisterStudentInput,
  RouteListItem,
  SaveAttendanceInput,
  SchoolSettings,
  SectionListItem,
  Stage,
  Student,
  StudentAccount,
  StudentDetail,
  StudentListItem,
  StudentStatus,
  TransportSubscription,
  UpdateStudentInput,
  AttendanceSession,
} from "@/shared/schemas";

/** null = every branch the caller may see. */
export type BranchFilter = { branchId: Id | null };
export type YearFilter = { academicYearId: Id };

/* ---------- session ---------- */

export interface SessionRepository {
  me(): Promise<CurrentUser>;
  /** Mock/dev only: users available in the demo switcher. */
  listDemoUsers(): Promise<DemoUser[]>;
}

/* ---------- school & branches ---------- */

export interface SchoolRepository {
  getSettings(): Promise<SchoolSettings>;
  listCurrencies(): Promise<Currency[]>;
  /** Only branches the caller can access. */
  listBranches(): Promise<Branch[]>;
  listExchangeRates(): Promise<ExchangeRate[]>;
}

/* ---------- academic ---------- */

export type SectionListParams = ListParams &
  BranchFilter &
  YearFilter & { gradeId?: Id; sortBy?: "name" | "grade" | "activeCount" };

export interface AcademicRepository {
  listYears(): Promise<AcademicYear[]>;
  listStages(): Promise<Stage[]>;
  listGrades(): Promise<Grade[]>;
  listSections(params: SectionListParams): Promise<Paginated<SectionListItem>>;
}

/* ---------- students ---------- */

export type StudentListParams = ListParams &
  BranchFilter &
  YearFilter & {
    sectionId?: Id;
    gradeId?: Id;
    status?: StudentStatus;
    standing?: AccountStanding;
    sortBy?: "fullName" | "studentNumber" | "grade" | "attendanceRate";
  };

export interface StudentsRepository {
  list(params: StudentListParams): Promise<Paginated<StudentListItem>>;
  get(id: Id): Promise<StudentDetail>;
  register(input: RegisterStudentInput): Promise<Student>;
  update(id: Id, input: UpdateStudentInput): Promise<Student>;
  searchGuardians(query: string): Promise<Guardian[]>;
}

/* ---------- fees & payments ---------- */

export type PaymentListParams = ListParams &
  BranchFilter & {
    status?: PaymentStatus;
    studentId?: Id;
    from?: IsoDate;
    to?: IsoDate;
    sortBy?: "receivedOn" | "number";
  };

export interface FinanceRepository {
  getStudentAccount(studentId: Id): Promise<StudentAccount>;
  listPayments(params: PaymentListParams): Promise<Paginated<PaymentListItem>>;
  /** Idempotent on input.idempotencyKey. */
  createPayment(input: CreatePaymentInput): Promise<Payment>;
  approvePayment(id: Id): Promise<Payment>;
  cancelPayment(id: Id, input: CancelPaymentInput): Promise<Payment>;
  /** Rejected if a discount would take the net below what was paid (DEC-010). */
  addChargeAdjustment(
    input: CreateChargeAdjustmentInput,
  ): Promise<ChargeAdjustment>;
  /** Rejected while payments are effectively allocated to the charge. */
  cancelCharge(id: Id, input: CancelChargeInput): Promise<StudentCharge>;
}

/* ---------- cash & expenses ---------- */

export type MovementListParams = ListParams & {
  cashboxId: Id;
  from?: IsoDate;
  to?: IsoDate;
};
export type ExpenseListParams = ListParams &
  BranchFilter & { categoryId?: Id; from?: IsoDate; to?: IsoDate };

export interface CashRepository {
  listCashboxes(filter: BranchFilter): Promise<CashboxWithBalance[]>;
  listMovements(params: MovementListParams): Promise<Paginated<CashMovement>>;
  listExpenses(params: ExpenseListParams): Promise<Paginated<Expense>>;
}

/* ---------- attendance ---------- */

export type AttendanceDailyParams = BranchFilter &
  YearFilter & { from: IsoDate; to: IsoDate };

export interface AttendanceRepository {
  getSheet(sectionId: Id, date: IsoDate): Promise<AttendanceSheet>;
  save(input: SaveAttendanceInput): Promise<AttendanceSession>;
}

/* ---------- transport ---------- */

export interface TransportRepository {
  listRoutes(filter: BranchFilter): Promise<RouteListItem[]>;
  listSubscriptions(routeId: Id): Promise<TransportSubscription[]>;
}

/* ---------- employees ---------- */

export type EmployeeListParams = ListParams &
  BranchFilter &
  YearFilter & {
    kind?: EmployeeKind;
    specialty?: string;
    sortBy?: "fullName" | "hireDate";
  };

export interface EmployeesRepository {
  list(params: EmployeeListParams): Promise<Paginated<EmployeeListItem>>;
  get(id: Id, academicYearId: Id): Promise<EmployeeListItem>;
}

/* ---------- audit & dashboard ---------- */

export type AuditListParams = ListParams &
  BranchFilter & { entityType?: string; entityId?: Id };

export interface AuditRepository {
  list(params: AuditListParams): Promise<Paginated<AuditLogItem>>;
}

export interface DashboardRepository {
  summary(params: BranchFilter & YearFilter): Promise<DashboardSummary>;
}

export interface Services {
  session: SessionRepository;
  school: SchoolRepository;
  academic: AcademicRepository;
  students: StudentsRepository;
  finance: FinanceRepository;
  cash: CashRepository;
  attendance: AttendanceRepository;
  transport: TransportRepository;
  employees: EmployeesRepository;
  audit: AuditRepository;
  dashboard: DashboardRepository;
}
