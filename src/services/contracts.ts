/**
 * Data-access contracts. The UI depends only on these interfaces; the mock
 * and (later) HTTP implementations are interchangeable behind them.
 * Every method is async and enforces the caller's permissions and scope.
 */
import type {
  AccountingOverview,
  CancelCanteenInput,
  CanteenPurchase,
  CanteenRevenue,
  CanteenReport,
  CanteenReportStep,
  CanteenSummary,
  CanteenWeek,
  CreateCanteenPurchaseInput,
  CreateCanteenRevenueInput,
  UpdateCanteenPurchaseInput,
  UpdateCanteenRevenueInput,
  ExpenseListResult,
  JournalEntryType,
  JournalPage,
  AcademicYearInput,
  AddSectionsInput,
  BranchAdminItem,
  BranchInput,
  CopySectionsInput,
  GradeInput,
  SectionInput,
  SetupFacts,
  StageAdminItem,
  StageInput,
  Term,
  UpdateSchoolInput,
  UpdateSectionInput,
  Section,
  ImportBatchInput,
  ImportResult,
  ImportRowResult,
  ExportGroup,
  StudentExport,
  Enrollment,
  ReenrollStudentInput,
  SettlementPreview,
  TransferStudentInput,
  WithdrawStudentInput,
  AccountStanding,
  AcademicYear,
  AbsenceFollowUp,
  AbsenceNoticeInput,
  AbsenceReport,
  AttendancePolicy,
  AttendancePolicyPatch,
  IsoMonth,
  SectionRegister,
  StudentAttendance,
  ActivityDashboard,
  AttendanceDay,
  AttendanceSheet,
  AuditLogItem,
  Branch,
  AddDiscountInput,
  ApplyPriceListInput,
  CancelChargeInput,
  CancelDiscountInput,
  CancelPaymentInput,
  ExpenseCategoryList,
  ChangePayerInput,
  Charge,
  ChargeAdjustment,
  CopyPriceListInput,
  FeeItemPatch,
  DiscountPreset,
  DiscountPresetPatch,
  FamilyDetail,
  FamilyFilter,
  FamilyListItem,
  FeeItem,
  FinancePolicy,
  FinancePolicyPatch,
  RegisterFamilyInput,
  RegisterFamilyResult,
  FamilyFeesDraft,
  FamilyFeesParams,
  DiscountSuggestionInput,
  OpeningBalanceInput,
  PaymentSchedule,
  PriceListApplyRow,
  PriceListEntry,
  SavePriceListInput,
  SaveScheduleInput,
  StudentFeesDraft,
  StudentFeesInput,
  CancelExpenseInput,
  CreateExpenseInput,
  ExpenseCategory,
  ExpenseCategoryInput,
  UpdateExpenseInput,
  CreatePaymentInput,
  Currency,
  CurrentUser,
  DemoUser,
  EmployeeKind,
  EmployeeListItem,
  ExchangeRate,
  Expense,
  Grade,
  Gender,
  Guardian,
  GuardianDetail,
  GuardianListItem,
  GuardianPhoneCheck,
  GuardianLookup,
  DuplicateStudentCheck,
  StudentGuardian,
  StudentSensitive,
  StudentIdentity,
  AttachmentContent,
  ExternalPlatform,
  ExternalRegistration,
  MarkRegistrationInput,
  PlatformEntry,
  PlatformQueue,
  RegistrationStatus,
  SavePlatformInput,
  StudentPlatformStatus,
  IdentityExportRow,
  IdentityField,
  IdentityReport,
  UploadAttachmentInput,
  UpdateStudentIdentityInput,
  CountryCode,
  DocumentType,
  UpdateGuardianInput,
  UpdateStudentSensitiveInput,
  AddGuardianLinkInput,
  Id,
  IsoDate,
  ListParams,
  Paginated,
  IsoDateTime,
  MessageTemplates,
  MessageTemplatesPatch,
  MoneyDashboard,
  MonthCollection,
  Payment,
  PaymentDraft,
  PaymentListResult,
  PaymentMethod,
  PaymentRefund,
  PaymentStatus,
  ReceiptVerification,
  ReceiptView,
  RefundPaymentInput,
  RouteListItem,
  SaveAttendanceInput,
  SchoolSettings,
  SectionListItem,
  Stage,
  Student,
  StudentAccount,
  StudentDetail,
  StudentListItem,
  StudentsDashboard,
  StudentStatus,
  DiscountReport,
  UserInput,
  UsersView,
  ChangePasswordInput,
  CreatedUser,
  LoginResult,
  TemporaryPassword,
  User,
  OversightReport,
  PeriodReport,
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
  /**
   * Sign-in. The mock (DEC-031) picks the account by email and does not
   * check the password; the API checks it (argon2id) and sets the session
   * cookies. `mustChangePassword`: a temporary password, change it first.
   */
  login(input: { email: string; password: string }): Promise<LoginResult>;
  /** Ends the session (the API revokes it and clears the cookies). */
  logout(): Promise<void>;
  /**
   * The signed-in user's own password. Also clears a temporary one and ends
   * every other session of the user. Allowed while `mustChangePassword`.
   */
  changePassword(input: ChangePasswordInput): Promise<void>;
}

/* ---------- school & branches ---------- */

export interface SchoolRepository {
  getSettings(): Promise<SchoolSettings>;
  listCurrencies(): Promise<Currency[]>;
  /** Only branches the caller can access (archived ones excluded). */
  listBranches(): Promise<Branch[]>;
  listExchangeRates(): Promise<ExchangeRate[]>;

  /* --- setup (school_settings / branches) --- */

  /** What the first-time checklist reads. Any signed-in user. */
  getSetupFacts(): Promise<SetupFacts>;
  /** `school_settings:update`. The currency cannot change once money exists. */
  updateSettings(input: UpdateSchoolInput): Promise<SchoolSettings>;
  /** Whether the school's currency is already locked by financial records. */
  isCurrencyLocked(): Promise<boolean>;
  /** Every branch the caller can see, archived included (`branches:view`). */
  listAllBranches(): Promise<BranchAdminItem[]>;
  /** `branches:create`, school scope. Code unique; upper-case Latin. */
  createBranch(input: BranchInput): Promise<Branch>;
  /** `branches:update`. The code is fixed after the first numbered receipt. */
  updateBranch(id: Id, input: BranchInput): Promise<Branch>;
  /** Refused while the branch has active enrollments, or is the last branch. */
  archiveBranch(id: Id): Promise<Branch>;
  restoreBranch(id: Id): Promise<Branch>;
}

/* ---------- academic ---------- */

export type SectionListParams = ListParams &
  BranchFilter &
  YearFilter & { gradeId?: Id; sortBy?: "name" | "grade" | "activeCount" };

export interface AcademicRepository {
  listYears(): Promise<AcademicYear[]>;
  listTerms(): Promise<Term[]>;
  listStages(): Promise<Stage[]>;
  listGrades(): Promise<Grade[]>;
  listSections(params: SectionListParams): Promise<Paginated<SectionListItem>>;

  /* --- years (`academic:create/update`, school scope) --- */

  createYear(input: AcademicYearInput): Promise<AcademicYear>;
  updateYear(id: Id, input: AcademicYearInput): Promise<AcademicYear>;
  /** Exactly one current year: the previous one is cleared in the same step. */
  setCurrentYear(id: Id): Promise<AcademicYear>;
  archiveYear(id: Id): Promise<AcademicYear>;

  /* --- stages and grades (school scope) --- */

  structure(): Promise<StageAdminItem[]>;
  /** Fills an empty structure with the usual Saudi stages and grades. */
  applyStructureTemplate(): Promise<StageAdminItem[]>;
  createStage(input: StageInput): Promise<Stage>;
  renameStage(id: Id, input: StageInput): Promise<Stage>;
  moveStage(id: Id, direction: "up" | "down"): Promise<void>;
  /** Only a stage with no grades; otherwise archive. */
  deleteStage(id: Id): Promise<void>;
  archiveStage(id: Id): Promise<void>;
  createGrade(input: GradeInput): Promise<Grade>;
  renameGrade(id: Id, input: { name: string }): Promise<Grade>;
  moveGrade(id: Id, direction: "up" | "down"): Promise<void>;
  /** Only a grade never used by a section or fee plan; otherwise archive. */
  deleteGrade(id: Id): Promise<void>;
  archiveGrade(id: Id): Promise<void>;

  /* --- sections (`academic:create/update` in the branch) --- */

  createSection(input: SectionInput): Promise<Section>;
  updateSection(id: Id, input: UpdateSectionInput): Promise<Section>;
  /** "Add N sections": consecutive names after the ones in use. */
  addSections(input: AddSectionsInput): Promise<Section[]>;
  /** Section structure only, into an empty year of the same branch. */
  copySections(
    input: CopySectionsInput,
  ): Promise<{ created: number; skipped: number }>;
  /** Refused while students are enrolled. */
  archiveSection(id: Id): Promise<Section>;
  /** Only a section that never had enrollments. */
  deleteSection(id: Id): Promise<void>;
}

/* ---------- students ---------- */

export type StudentListParams = ListParams &
  BranchFilter &
  YearFilter & {
    sectionId?: Id;
    gradeId?: Id;
    stageId?: Id;
    gender?: Gender;
    status?: StudentStatus;
    /** Ignored (and never computed) for callers without `fees:view`. */
    standing?: AccountStanding;
    sortBy?: "fullName" | "studentNumber" | "grade" | "attendanceRate";
  };

/** The list's filters and search, without paging (export: all pages). */
export type StudentFilterParams = Omit<
  StudentListParams,
  "page" | "pageSize" | "sortBy" | "sortDir"
>;

export type StudentExportParams = StudentFilterParams & {
  /** filtered: the list's filters and search; all: every student in scope. */
  scope: "filtered" | "all";
  groups: ExportGroup[];
};

export type GuardianListParams = ListParams & {
  sortBy?: "fullName" | "childrenCount";
};

export type IdentityReportParams = ListParams &
  BranchFilter &
  YearFilter & {
    stageId?: Id;
    gradeId?: Id;
    sectionId?: Id;
    /** Only students missing this counted field. */
    missing?: IdentityField;
    /** Only documents expired / expiring within 60 days / either. */
    alerts?: "expired" | "expiring" | "any";
    sortBy?: "fullName" | "studentNumber" | "grade" | "completeness";
  };

export type IdentityExportParams = Omit<
  IdentityReportParams,
  "page" | "pageSize" | "sortBy" | "sortDir"
>;

export interface StudentsRepository {
  list(params: StudentListParams): Promise<Paginated<StudentListItem>>;
  /** Without health/private notes: see getSensitive. */
  get(id: Id): Promise<StudentDetail>;
  /** Needs `student_sensitive:view`; forbidden otherwise. null = nothing recorded. */
  getSensitive(id: Id): Promise<StudentSensitive | null>;
  /** Needs `student_sensitive:update`. */
  updateSensitive(
    id: Id,
    input: UpdateStudentSensitiveInput,
  ): Promise<StudentSensitive>;
  /** Needs `student_identity:view`; forbidden otherwise. null = nothing recorded. */
  getIdentity(id: Id): Promise<StudentIdentity | null>;
  /** Needs `student_identity:update`. Wrong formats are rejected (DEC-015). */
  updateIdentity(
    id: Id,
    input: UpdateStudentIdentityInput,
  ): Promise<StudentIdentity>;
  /**
   * Same document (type + number + nationality) already held by another
   * student? Matches outside the caller's scope are only counted.
   */
  checkDocumentDuplicate(input: {
    nationality: CountryCode | null;
    documentType: DocumentType | null;
    documentNumber: string | null;
    excludeStudentId?: Id;
  }): Promise<DuplicateStudentCheck>;
  /** Needs `student_identity:view`; only students in the caller's scope. */
  identityReport(params: IdentityReportParams): Promise<IdentityReport>;
  /**
   * Full identity data of the filtered students. Needs
   * `student_identity:export`; every export is written to the audit log.
   */
  exportIdentity(params: IdentityExportParams): Promise<IdentityExportRow[]>;
  /**
   * Everything for the full Excel export in one call. Needs
   * `students:export`; each group is left out (or emptied per branch) when
   * the caller lacks its permission or its module is off. Audited (groups,
   * count, scope; never values).
   */
  exportAll(params: StudentExportParams): Promise<StudentExport>;
  /**
   * Data checks of an import (sections, existing students and guardians,
   * documents), row by row. Needs `students:create` and `enrollments:create`
   * in the branch. Identity is checked only with the module on and
   * `student_identity:update`; otherwise it is ignored.
   */
  importPreview(input: ImportBatchInput): Promise<ImportRowResult[]>;
  /**
   * Imports the rows in one transaction: all or nothing, refused if any row
   * has an error. No fee plan is applied. One audit entry with the count.
   */
  importBatch(input: ImportBatchInput): Promise<ImportResult>;
  /**
   * The registration unit is the family (DEC-042): the guardian (new or
   * registered) and one or more children, their fees with the sibling discount
   * over the whole family, and the family's payment dates, in one operation
   * that succeeds or fails as a whole. A repeated `idempotencyKey` returns the
   * first result (`replayed: true`). Needs `students:create` and
   * `enrollments:create` in the sections' branch (all children: one branch and
   * year); fees need `fees:update` and, for a sibling discount, the right to
   * grant discounts. A fees failure carries `details.step = "fees"`.
   */
  registerFamily(input: RegisterFamilyInput): Promise<RegisterFamilyResult>;
  update(id: Id, input: UpdateStudentInput): Promise<Student>;
  /** Only guardians the caller can reach (through children in their scope). */
  searchGuardians(query: string): Promise<Guardian[]>;
  /** Registration step 1: by phone or name, with children and their payer. */
  lookupGuardians(query: string): Promise<GuardianLookup[]>;
  /** Before creating a guardian: does this phone already exist? (§5.2) */
  checkGuardianPhone(
    phone: string,
    branchId: Id | null,
  ): Promise<GuardianPhoneCheck>;
  /** Before saving a student: same name + birth date already registered? */
  checkDuplicateStudent(input: {
    fullName: string;
    birthDate: IsoDate;
    excludeStudentId?: Id;
  }): Promise<DuplicateStudentCheck>;
  linkGuardian(
    studentId: Id,
    input: AddGuardianLinkInput,
  ): Promise<StudentGuardian>;
  /** Rejected for the payer and for the last guardian. */
  unlinkGuardian(studentId: Id, guardianId: Id): Promise<void>;
  /** Moves the payer role; there is always exactly one. */
  setPayer(studentId: Id, guardianId: Id): Promise<void>;
}

/* ---------- enrollments: transfer, withdrawal, re-enrollment ---------- */

export type SettlementParams = {
  studentId: Id;
  academicYearId: Id;
  kind: "transfer" | "withdraw";
  /** Transfer: first day in the new section. Withdrawal: last day enrolled. */
  date: IsoDate;
  /** Transfer only: the destination branch (currency warning). */
  targetBranchId: Id | null;
};

/**
 * A key the form makes once when it opens and sends with every try of the same
 * change (02-api §6): the same key with the same input gives the first answer
 * back without doing it again; with another input it is refused (conflict).
 */
export type IdempotencyKey = Id;

export interface EnrollmentsRepository {
  /**
   * The child's net, paid share and remaining, and what the withdrawal
   * policy would do. Needs the fees module and `fees:view`. Read only.
   */
  previewSettlement(params: SettlementParams): Promise<SettlementPreview>;
  /**
   * Closes the open enrollment and opens one in the target section, in one
   * transaction. The old charges stay on the family account. Needs
   * `enrollments:update` in both branches. Returns the new enrollment.
   */
  transfer(
    studentId: Id,
    academicYearId: Id,
    input: TransferStudentInput,
    key: IdempotencyKey,
  ): Promise<Enrollment>;
  /**
   * Closes the enrollment as withdrawn and marks the student, in one
   * transaction. Needs `enrollments:update` and `students:update`.
   * Returns the closed enrollment.
   */
  withdraw(
    studentId: Id,
    academicYearId: Id,
    input: WithdrawStudentInput,
    key: IdempotencyKey,
  ): Promise<Enrollment>;
  /**
   * New enrollment for a withdrawn student (the old one is not revived).
   * Needs `enrollments:create` and `students:update` in the section's branch.
   */
  reenroll(
    studentId: Id,
    input: ReenrollStudentInput,
    key: IdempotencyKey,
  ): Promise<Enrollment>;
}

export interface AttachmentsRepository {
  /**
   * Stores a JPG/PNG (at most ATTACHMENT_MAX_BYTES). Needs permission to
   * create or edit students or identity data. Returns the new id.
   */
  upload(input: UploadAttachmentInput): Promise<{ id: Id }>;
  /**
   * A student photo needs the right to see that student; a file not yet
   * attached to anything is readable only by whoever uploaded it.
   */
  get(id: Id): Promise<AttachmentContent>;
}

export type PlatformQueueParams = BranchFilter &
  YearFilter & {
    platformId: Id;
    stageId?: Id;
    gradeId?: Id;
    sectionId?: Id;
    status?: RegistrationStatus;
    /** Only sections assigned to the caller. */
    mine?: boolean;
  };

export interface PlatformsRepository {
  /** Needs `external_platform:view`. */
  list(): Promise<ExternalPlatform[]>;
  /** Create (id null) or edit; field order = array order. Needs `external_platform:update`. */
  save(id: Id | null, input: SavePlatformInput): Promise<ExternalPlatform>;
  /**
   * Students still to be keyed in (and those done), with progress per section.
   * Needs `student_identity:view` and `external_platform:view`.
   */
  queue(params: PlatformQueueParams): Promise<PlatformQueue>;
  /** The data of one student for one platform. Needs `student_identity:view`. */
  getEntry(
    platformId: Id,
    studentId: Id,
    academicYearId: Id,
  ): Promise<PlatformEntry>;
  /**
   * Soft lock while someone keys a student in: refused (conflict) when a
   * colleague holds it; renew by calling again. Needs `student_identity:update`.
   */
  acquire(platformId: Id, studentId: Id, academicYearId: Id): Promise<void>;
  release(platformId: Id, studentId: Id, academicYearId: Id): Promise<void>;
  /** Entered / needs a fix (note required) / pending. Audited. */
  mark(
    platformId: Id,
    studentId: Id,
    academicYearId: Id,
    input: MarkRegistrationInput,
  ): Promise<ExternalRegistration>;
  /** Needs `external_platform:update`. userId null removes the assignment. */
  assign(
    platformId: Id,
    academicYearId: Id,
    sectionId: Id,
    userId: Id | null,
  ): Promise<void>;
  /** Employees who can key in (hold `student_identity:update`). */
  assignees(): Promise<{ id: Id; name: string }[]>;
  /** Status per platform for the student profile. Needs `student_identity:view`. */
  forStudent(
    studentId: Id,
    academicYearId: Id,
  ): Promise<StudentPlatformStatus[]>;
}

export interface GuardiansRepository {
  list(params: GuardianListParams): Promise<Paginated<GuardianListItem>>;
  get(id: Id): Promise<GuardianDetail>;
  update(id: Id, input: UpdateGuardianInput): Promise<Guardian>;
}

/* ---------- fees & payments ---------- */

export type PaymentListParams = ListParams &
  BranchFilter & {
    status?: PaymentStatus;
    familyAccountId?: Id;
    from?: IsoDate;
    to?: IsoDate;
    method?: PaymentMethod;
    /** Who took the money (the approving user). */
    receivedBy?: Id;
    sortBy?: "receivedOn" | "number";
  };

/** The student being registered: section, payer (null = new), birth date. */
export type RegistrationFeesParams = {
  sectionId: Id;
  payerGuardianId: Id | null;
  birthDate: IsoDate | null;
};

export type FamilyCounts = {
  all: number;
  overdue: number;
  remaining: number;
  paid: number;
};

export type FamilyListParams = ListParams &
  BranchFilter &
  YearFilter & {
    filter?: FamilyFilter;
    sortBy?: "guardianName" | "remaining" | "overdue";
  };

/**
 * Family accounts (DEC-024): charges per student, balance and payments per
 * family, allocation automatic. Every write checks the permission, writes
 * AuditLog and is atomic. The whole repository needs the fees module.
 */
export interface FinanceRepository {
  /** The student's share of the family account (`fees:view`). */
  getStudentAccount(studentId: Id, academicYearId: Id): Promise<StudentAccount>;
  /** Families with a child the caller may see (`fees:view`). */
  listFamilies(params: FamilyListParams): Promise<Paginated<FamilyListItem>>;
  /** How many families each status button would show (same search). */
  countFamilies(
    params: Omit<FamilyListParams, "filter" | "sortBy" | "page" | "pageSize">,
  ): Promise<FamilyCounts>;
  /**
   * «تحصيل الشهر» (DEC-032): the payers who are late or have a payment date
   * before the month ends, longest overdue first (`fees:view`).
   */
  monthCollection(params: {
    branchId: Id | null;
    academicYearId: Id;
  }): Promise<MonthCollection>;
  /**
   * The collector pressed «تذكير» for this payer: written to the operations
   * log (`family.remind`) so «آخر تذكير» can show it.
   */
  recordReminder(
    familyAccountId: Id,
    key: IdempotencyKey,
  ): Promise<{ at: IsoDateTime }>;
  /**
   * The payers' accounts a guardian leads to (their own, or their
   * children's payers'): old /guardians links resolve through it.
   */
  familyOfGuardian(
    guardianId: Id,
  ): Promise<{ familyAccountId: Id; guardianName: string }[]>;
  getFamily(id: Id, academicYearId: Id): Promise<FamilyDetail>;
  /**
   * The fees step (registration, re-enrollment, transfer, profile) for the
   * student's current enrollment in the year: price list, current charges,
   * suggested discounts.
   */
  getStudentFeesDraft(
    studentId: Id,
    academicYearId: Id,
  ): Promise<StudentFeesDraft>;
  /**
   * The fees step of a student not saved yet (registration, DEC-028): the
   * section's prices, the suggestion for the child's rank and the payer's
   * schedule. `fees:view` in the section's branch.
   */
  previewRegistrationFees(
    params: RegistrationFeesParams & YearFilter,
  ): Promise<StudentFeesDraft>;
  /**
   * The fees step of a family being registered (DEC-042): per child the grade
   * prices and the sibling order over the guardian's earlier children and the
   * new ones. Read only; needs `fees:view`.
   */
  previewFamilyFees(
    params: FamilyFeesParams & YearFilter,
  ): Promise<FamilyFeesDraft>;
  /** `fees:update` (+ a discountGrantRoles role for discounts). */
  setStudentFees(
    input: StudentFeesInput,
    key: IdempotencyKey,
  ): Promise<{ familyAccountId: Id }>;
  /** `fees:update` and a role listed in discountGrantRoles. */
  addDiscount(
    input: AddDiscountInput,
    key: IdempotencyKey,
  ): Promise<ChargeAdjustment>;
  /** An opposite row with a reason, once per discount (DEC-044; same rights as addDiscount). */
  cancelDiscount(
    id: Id,
    input: CancelDiscountInput,
    key: IdempotencyKey,
  ): Promise<ChargeAdjustment>;
  /** A family alert's preset on the child's tuition (same rights as addDiscount). */
  applySuggestedDiscount(
    input: DiscountSuggestionInput,
    key: IdempotencyKey,
  ): Promise<ChargeAdjustment>;
  /** Ignore a family alert for good (same rights as addDiscount). */
  dismissSuggestedDiscount(
    input: DiscountSuggestionInput,
    key: IdempotencyKey,
  ): Promise<void>;
  /** `fees:cancel`; paid money on it moves to the siblings' charges. */
  cancelCharge(
    id: Id,
    input: CancelChargeInput,
    key: IdempotencyKey,
  ): Promise<Charge>;
  /** `fees:update`; lines never exceed the year's net. */
  saveSchedule(
    input: SaveScheduleInput,
    key: IdempotencyKey,
  ): Promise<PaymentSchedule>;
  /** `fees:update` and allowOpeningBalance. */
  addOpeningBalance(
    input: OpeningBalanceInput,
    key: IdempotencyKey,
  ): Promise<Charge>;
  /** Explicit payer change moving the unpaid charges (`students:update` + `fees:update`). */
  changePayer(
    studentId: Id,
    input: ChangePayerInput,
    key: IdempotencyKey,
  ): Promise<void>;
  /** waive_unpaid applied later by the accountant (`fees:cancel`). */
  applyWithdrawalWaiver(enrollmentId: Id, key: IdempotencyKey): Promise<void>;
  /** Discount presets (to pick from; `fees:view`). */
  listDiscountPresets(): Promise<DiscountPreset[]>;
  /** Students with no fees this year and what the price list would add. */
  previewPriceListApply(
    params: BranchFilter & YearFilter,
  ): Promise<PriceListApplyRow[]>;
  /** `fees:update` in each student's branch. */
  applyPriceList(
    input: ApplyPriceListInput,
    key: IdempotencyKey,
  ): Promise<{ applied: number }>;
  /** `payments:view`; with the period's totals per currency. */
  listPayments(params: PaymentListParams): Promise<PaymentListResult>;
  /**
   * What the «استلام دفعة» sheet needs for a payer in a branch: the
   * cashboxes, what is left, late and next, and what the caller may do.
   * `payments:create` in the branch.
   */
  getPaymentDraft(
    familyAccountId: Id,
    academicYearId: Id,
    branchId: Id,
  ): Promise<PaymentDraft>;
  /**
   * Idempotent on input.idempotencyKey; allocated automatically on approval
   * (which freezes the receipt and gives it its verification token). A date
   * before today needs `payments:backdate`; after today is refused.
   */
  createPayment(input: CreatePaymentInput): Promise<Payment>;
  approvePayment(id: Id, key: IdempotencyKey): Promise<Payment>;
  /** The frozen receipt and its state now (`payments:view`). */
  getReceipt(id: Id): Promise<ReceiptView>;
  /** Reversal rows; the family's balances return to before. Never twice. */
  cancelPayment(
    id: Id,
    input: CancelPaymentInput,
    key: IdempotencyKey,
  ): Promise<Payment>;
  /** `payments:refund`, refundPolicy = manual only. */
  refundPayment(
    id: Id,
    input: RefundPaymentInput,
    key: IdempotencyKey,
  ): Promise<PaymentRefund>;
}

/**
 * The receipt QR's page (/r/:token): public, no session. The real server
 * serves it as a public, rate-limited route that returns only this.
 */
export interface PublicReceiptsRepository {
  verify(token: string): Promise<ReceiptVerification>;
}

export type FinanceSettings = {
  feeItems: FeeItem[];
  presets: DiscountPreset[];
  policy: FinancePolicy;
  templates: MessageTemplates;
  /** Roles that can be chosen for discountGrantRoles. */
  roles: { key: string; name: string }[];
};

/** /settings/finance: owner only (`finance_settings`). */
export interface FinanceSettingsRepository {
  get(): Promise<FinanceSettings>;
  getPriceList(academicYearId: Id, branchId: Id): Promise<PriceListEntry[]>;
  savePriceList(input: SavePriceListInput): Promise<PriceListEntry[]>;
  copyPriceList(input: CopyPriceListInput): Promise<{ copied: number }>;
  /** Editing (`id`) takes only the changed fields; adding takes them all. */
  saveFeeItem(id: Id | null, input: FeeItemPatch): Promise<FeeItem>;
  archiveFeeItem(id: Id): Promise<FeeItem>;
  /** Editing (`id`) takes only the changed fields; adding takes them all. */
  saveDiscountPreset(
    id: Id | null,
    input: DiscountPresetPatch,
  ): Promise<DiscountPreset>;
  archiveDiscountPreset(id: Id): Promise<DiscountPreset>;
  /** The changed policies only; the Bankak rate is not one of them. */
  updatePolicy(patch: FinancePolicyPatch): Promise<FinancePolicy>;
  /** The changed WhatsApp texts (receipt, reminder, dueSoon). */
  updateMessageTemplates(
    patch: MessageTemplatesPatch,
  ): Promise<MessageTemplates>;
}

/* ---------- cash & expenses ---------- */

export type ExpenseListParams = ListParams &
  BranchFilter & { categoryId?: Id; from?: IsoDate; to?: IsoDate };

/** `type`: one kind of entry; `sourceId`: the entries of one receipt or expense. */
export type JournalListParams = ListParams &
  BranchFilter & {
    type?: JournalEntryType;
    sourceId?: Id;
    from?: IsoDate;
    to?: IsoDate;
  };

/** Expenses and the books (DEC-030, DEC-048): all of it read from the ledger. */
export interface CashRepository {
  /** With what the caller may do to each now, and the total of the filter. */
  listExpenses(params: ExpenseListParams): Promise<ExpenseListResult>;
  /**
   * «القيود اليومية» (DEC-048): the ledger in debit and credit, newest first.
   * What an edited expense replaced is left out.
   * `oversight:view` (owner, accountant).
   */
  journal(params: JournalListParams): Promise<JournalPage>;
  /** «نظرة عامة»: collected, spent and net of a period. `oversight:view`. */
  accountingOverview(
    params: BranchFilter & { from: IsoDate; to: IsoDate },
  ): Promise<AccountingOverview>;
  listExpenseCategories(): Promise<ExpenseCategoryList>;
  createExpenseCategory(input: ExpenseCategoryInput): Promise<ExpenseCategory>;
  setExpenseCategoryActive(id: Id, active: boolean): Promise<ExpenseCategory>;
  /** Only a category no expense used; a used one is switched off. */
  deleteExpenseCategory(id: Id): Promise<void>;
  createExpense(input: CreateExpenseInput, key: IdempotencyKey): Promise<Expense>;
  /** On its own day by who recorded it; any day by the accountant or the owner. */
  updateExpense(id: Id, input: UpdateExpenseInput, key: IdempotencyKey): Promise<Expense>;
  /** The same people; what is given back is written today. */
  cancelExpense(id: Id, input: CancelExpenseInput, key: IdempotencyKey): Promise<Expense>;
}

/* ---------- canteen ---------- */

export type CanteenReportParams = BranchFilter & {
  from: IsoDate;
  to: IsoDate;
  step: CanteenReportStep;
};

/**
 * «المقصف» (DEC-049): its own account of daily revenue (paper and coins) and
 * purchases. Nothing here reaches the cashbox, the reports or the journal.
 */
export interface CanteenRepository {
  /** The week (Saturday to Thursday) of `date`, or of today. `canteen:view`. */
  week(params: BranchFilter & { date?: IsoDate }): Promise<CanteenWeek>;
  /** What a period comes to, per currency (the accounting overview). */
  summary(
    params: BranchFilter & { from: IsoDate; to: IsoDate },
  ): Promise<CanteenSummary>;
  /** «تقرير المقصف»: a period by day or by month. `canteen:view`. */
  report(params: CanteenReportParams): Promise<CanteenReport>;
  /** One per branch and day; a second one for the day is refused. */
  createRevenue(input: CreateCanteenRevenueInput, key: IdempotencyKey): Promise<CanteenRevenue>;
  updateRevenue(id: Id, input: UpdateCanteenRevenueInput, key: IdempotencyKey): Promise<CanteenRevenue>;
  /** With a reason; the row stays, and its day may be entered again. */
  cancelRevenue(id: Id, input: CancelCanteenInput, key: IdempotencyKey): Promise<CanteenRevenue>;
  createPurchase(input: CreateCanteenPurchaseInput, key: IdempotencyKey): Promise<CanteenPurchase>;
  updatePurchase(id: Id, input: UpdateCanteenPurchaseInput, key: IdempotencyKey): Promise<CanteenPurchase>;
  cancelPurchase(id: Id, input: CancelCanteenInput, key: IdempotencyKey): Promise<CanteenPurchase>;
}

/* ---------- attendance ---------- */

/**
 * Daily attendance per section (DEC-051): one sheet a day, saved whole. Whoever
 * has it for a section (the teacher) sees and records that section alone.
 */
export interface AttendanceRepository {
  /** The sections of a day, recorded or not; no `date`: the last school day. `attendance:view`. */
  day(params: BranchFilter & YearFilter & { date?: IsoDate }): Promise<AttendanceDay>;
  getSheet(sectionId: Id, date: IsoDate): Promise<AttendanceSheet>;
  /**
   * `attendance:create` the first time, `attendance:update` after it. An
   * earlier day's correction needs a reason, and a sheet someone else saved
   * meanwhile is a `conflict`.
   */
  save(input: SaveAttendanceInput, key: IdempotencyKey): Promise<AttendanceSession>;
  /** «سجل الغياب»: the days of a period and who was away or late. `attendance:view`. */
  absences(
    params: BranchFilter & YearFilter & { from: IsoDate; to: IsoDate },
  ): Promise<AbsenceReport>;
  /** A student's days in a year; not found when their section is out of reach. */
  student(params: YearFilter & { studentId: Id }): Promise<StudentAttendance>;
  /** «كشف الشعبة»: a section's students against a month's school days. */
  register(params: { sectionId: Id; month: IsoMonth }): Promise<SectionRegister>;
  /**
   * «متابعة الغياب»: the students enrolled now who reached the policy's limit.
   * The guardian only for whoever may see guardians (DEC-052).
   */
  followUp(params: BranchFilter & YearFilter): Promise<AbsenceFollowUp>;
  /**
   * WhatsApp was opened to the student's guardian: one row in the operations
   * log (`attendance.notify`), read back as the last notice.
   * `attendance:update` and `guardians:view`.
   */
  recordNotice(
    input: AbsenceNoticeInput,
    key: IdempotencyKey,
  ): Promise<{ at: IsoDateTime }>;
  /** The limit, its days and the message; `school_settings:update`. */
  updatePolicy(patch: AttendancePolicyPatch): Promise<AttendancePolicy>;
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

/** The blocks of «الرئيسية» (DEC-051); attendance and the canteen have their own. */
export interface DashboardRepository {
  /** Collected, due, late, spent and the net, with the days and months. `reports:view`. */
  money(params: BranchFilter): Promise<MoneyDashboard>;
  /** How many, by grade and by month. `students:view`. */
  students(params: BranchFilter & YearFilter): Promise<StudentsDashboard>;
  /**
   * The last operations: cancellations and corrections for whoever has
   * `oversight:view`, else the log for whoever has `audit_log:view`.
   */
  activity(params: BranchFilter): Promise<ActivityDashboard>;
}

/* ---------- reports (DEC-031) ---------- */

export type ReportParams = BranchFilter & { from: IsoDate; to: IsoDate };
/** `userId`: only what this person did; null = everyone. */
export type OversightParams = ReportParams & { userId: Id | null };

export interface ReportsRepository {
  /**
   * Collected against due, expenses by category and the cash-basis net of a
   * period, per branch. `reports:view` in the branches shown.
   */
  periodReport(params: ReportParams): Promise<PeriodReport>;
  /** Every discount of the period. `oversight:view`. */
  discounts(params: OversightParams): Promise<DiscountReport>;
  /** Cancellations, refunds, back-dated receipts, reopened days, differences. `oversight:view`. */
  oversight(params: OversightParams): Promise<OversightReport>;
}

/* ---------- users (DEC-031) ---------- */

export interface UsersRepository {
  /** `users:view` at school scope. */
  list(): Promise<UsersView>;
  /**
   * `users:create`: role and branches from the current roles. The temporary
   * password comes back once; the user must change it at first sign-in. It is
   * not kept with the key, so repeating the key is a `conflict` that says to
   * give the user a new one. All writes take the form's key (DEC-044).
   */
  create(input: UserInput, idempotencyKey: Id): Promise<CreatedUser>;
  /** `users:update`: name, email, phone, role, branches. */
  update(id: Id, input: UserInput, idempotencyKey: Id): Promise<User>;
  /**
   * Disable or enable (`users:update`). Never yourself, never the last
   * owner; written to the audit log. Disabling ends the user's sessions.
   */
  setActive(id: Id, active: boolean, idempotencyKey: Id): Promise<User>;
  /**
   * `users:update`: a new temporary password (shown once) and the user's
   * sessions end. Never yourself: use `session.changePassword`.
   */
  resetPassword(id: Id, idempotencyKey: Id): Promise<TemporaryPassword>;
  /** `users:update`: ends the lock after wrong passwords, before its time. */
  unlock(id: Id, idempotencyKey: Id): Promise<void>;
}

export interface Services {
  session: SessionRepository;
  school: SchoolRepository;
  academic: AcademicRepository;
  students: StudentsRepository;
  enrollments: EnrollmentsRepository;
  platforms: PlatformsRepository;
  attachments: AttachmentsRepository;
  guardians: GuardiansRepository;
  finance: FinanceRepository;
  financeSettings: FinanceSettingsRepository;
  publicReceipts: PublicReceiptsRepository;
  cash: CashRepository;
  canteen: CanteenRepository;
  attendance: AttendanceRepository;
  transport: TransportRepository;
  employees: EmployeesRepository;
  audit: AuditRepository;
  dashboard: DashboardRepository;
  reports: ReportsRepository;
  users: UsersRepository;
}
