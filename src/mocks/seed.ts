/**
 * Deterministic demo data for one school with three branches.
 * Same SEED -> identical data on every load and in tests.
 * Financial history goes through the same ops the services use, so
 * balances, receipt numbers, reversals and audit rows stay consistent.
 */
import type {
  AcademicYear,
  Attachment,
  ExternalPlatform,
  PlatformField,
  PlatformSource,
  Branch,
  Employee,
  Enrollment,
  FeeItem,
  Gender,
  Grade,
  Guardian,
  Id,
  IsoDate,
  IsoDateTime,
  PaymentMethod,
  PermissionAction,
  Resource,
  Role,
  ScopeType,
  Section,
  Charge,
  ChargeAdjustment,
  DiscountPreset,
  ScheduleMode,
  Student,
  StudentSensitive,
  User,
} from "@/shared/schemas";
import { percentOf, siblingOrder, suggestSchedule } from "@/shared/finance";
import { SAUDI_STRUCTURE } from "@/shared/academicTemplate";
import { createRng } from "./rng";
import { deriveFullName } from "@/shared/names";
import { familyNames, femaleNames, maleNames, specialties } from "./names";
import type { MockDb, OpContext } from "./types";
import { cancelPayment, createPayment } from "./ops/payments";
import {
  cancelExpense,
  closeCashDay,
  closingsOf,
  createExpense,
  movementsOf,
  reopenCashDay,
  summaryOf,
} from "./ops/cash";
import { daysToClose } from "@/shared/cashDay";
import { DEFAULT_EXPENSE_CATEGORIES } from "@/shared/schemas";
import { defaultEnabledModules } from "@/shared/modules";
import {
  DEFAULT_FINANCE_POLICY,
  DEFAULT_MESSAGE_TEMPLATES,
} from "@/shared/schemas";
import { formatStudentNumber } from "./ops/students";
import {
  addOpeningBalance,
  ensureFamilyAccount,
  familyNetPaid,
} from "./ops/family";
import { writeAudit } from "./ops/audit";
import { isEnrolledOn } from "./ops/queries";

export const SEED = 20261204;
/** The "today" the demo data was written for. */
export const SEED_TODAY: IsoDate = "2026-12-04";
/** A morning instant on SEED_TODAY in the school zone (Asia/Riyadh). */
export const SEED_NOW: IsoDateTime = "2026-12-04T09:00:00+03:00";

export type DemoUsers = {
  owner: Id;
  branchManager: Id;
  accountant: Id;
  studentAffairs: Id;
  /** المسؤول المالي وشؤون الطلاب (DEC-028): registration, fees, collection. */
  financeAffairs: Id;
  teacher: Id;
};

export type SeedScenarios = {
  branches: { riyadh: Id; jeddah: Id; international: Id };
  previousYear: Id;
  currentYear: Id;
  guardianWithThreeChildren: Id;
  /** Family accounts (DEC-024) for the finance scenarios. */
  families: {
    /** Three children, five monthly payments. */
    threeKids: Id;
    fourKids: Id;
    /** Behind the schedule. */
    overdue: Id;
    /** Paid in full (single payment). */
    paid: Id;
    /** Has an opening balance. */
    openingBalance: Id;
    /** No schedule: a remaining balance only. */
    noSchedule: Id;
    /** Children in a SAR branch and in the USD branch. */
    multiCurrency: Id;
  };
  /** Has a StudentSensitive row (allergy, chronic condition, pickup restriction…). */
  sensitiveStudent: Id;
  /** Identity: all counted fields filled / an expired document / one expiring in 30 days / none. */
  identity: { complete: Id; expired: Id; expiring: Id; empty: Id };
  withdrawnStudent: Id;
  transferredStudent: Id;
  overdueStudent: Id;
  scholarshipStudent: Id;
  staffChildStudent: Id;
  partialPaymentStudent: Id;
  fullyPaidStudent: Id;
  cancelledPayment: Id;
  cancelledPaymentStudent: Id;
  draftPayment: Id;
};

export type Seed = { db: MockDb; users: DemoUsers; scenarios: SeedScenarios };

const must = <T>(v: T | undefined | null, what: string): T => {
  if (v === undefined || v === null) throw new Error(`seed: missing ${what}`);
  return v;
};

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

const at = (date: IsoDate, h = 9, m = 0): IsoDateTime =>
  `${date}T${pad(h)}:${pad(m)}:00+03:00`;

export const addDays = (date: IsoDate, days: number): IsoDate => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Sunday..Thursday is the school week. */
const isSchoolDay = (date: IsoDate) =>
  new Date(`${date}T00:00:00Z`).getUTCDay() <= 4;

const minor = (major: number) => Math.round(major * 100);

const ALL_RESOURCES: Resource[] = [
  "school_settings",
  "branches",
  "academic",
  "students",
  "student_sensitive",
  "student_identity",
  "external_platform",
  "guardians",
  "enrollments",
  "fees",
  "finance_settings",
  "payments",
  "cashboxes",
  "expenses",
  "expense_categories",
  "attendance",
  "transport",
  "employees",
  "payroll",
  "reports",
  "oversight",
  "users",
  "audit_log",
];
const ALL_ACTIONS: PermissionAction[] = [
  "view",
  "create",
  "update",
  "approve",
  "cancel",
  "export",
  "backdate",
  "refund",
  "close",
  "cancel_closed",
];

type RoleDef = {
  key: string;
  name: string;
  grants: [Resource, PermissionAction[]][];
};

const ROLE_DEFS: RoleDef[] = [
  {
    key: "owner",
    name: "مالك المدرسة",
    grants: ALL_RESOURCES.map((r) => [r, ALL_ACTIONS]),
  },
  {
    key: "general_manager",
    name: "المدير العام",
    grants: [
      ["branches", ["view"]],
      ["academic", ["view", "create", "update"]],
      ["students", ["view", "create", "update", "export"]],
      ["student_sensitive", ["view"]],
      ["student_identity", ["view", "update", "export"]],
      ["external_platform", ["view", "update"]],
      ["guardians", ["view", "create", "update"]],
      ["enrollments", ["view", "create", "update", "approve"]],
      ["fees", ["view", "approve"]],
      ["payments", ["view", "approve", "export"]],
      ["expenses", ["view", "approve"]],
      ["attendance", ["view", "export"]],
      ["transport", ["view"]],
      ["employees", ["view"]],
      ["reports", ["view", "export"]],
      ["audit_log", ["view"]],
    ],
  },
  {
    key: "branch_manager",
    name: "مدير الفرع",
    grants: [
      ["branches", ["view"]],
      ["academic", ["view"]],
      ["students", ["view", "create", "update", "export"]],
      ["student_sensitive", ["view"]],
      ["student_identity", ["view"]],
      ["guardians", ["view", "create", "update"]],
      ["enrollments", ["view", "create", "update"]],
      ["fees", ["view"]],
      ["payments", ["view"]],
      ["cashboxes", ["view"]],
      ["expenses", ["view"]],
      ["attendance", ["view", "create", "update", "export"]],
      ["transport", ["view"]],
      ["employees", ["view"]],
      ["reports", ["view", "export"]],
      ["audit_log", ["view"]],
    ],
  },
  {
    key: "accountant",
    name: "المحاسب",
    grants: [
      ["branches", ["view"]],
      ["academic", ["view"]],
      ["students", ["view"]],
      ["guardians", ["view"]],
      ["fees", ["view", "create", "update", "cancel"]],
      [
        "payments",
        [
          "view",
          "create",
          "approve",
          "cancel",
          "cancel_closed",
          "export",
          "backdate",
          "refund",
        ],
      ],
      ["cashboxes", ["view", "create", "update", "close"]],
      // «cancel» = cancelling after the day closed, or anyone's expense.
      ["expenses", ["view", "create", "update", "cancel"]],
      ["expense_categories", ["view", "create", "update"]],
      ["reports", ["view", "export"]],
      ["oversight", ["view", "export"]],
    ],
  },
  {
    key: "student_affairs",
    name: "شؤون الطلاب",
    grants: [
      ["branches", ["view"]],
      ["academic", ["view"]],
      ["students", ["view", "create", "update", "export"]],
      ["student_sensitive", ["view", "update"]],
      ["student_identity", ["view", "update", "export"]],
      ["external_platform", ["view"]],
      ["guardians", ["view", "create", "update"]],
      ["enrollments", ["view", "create", "update"]],
      ["attendance", ["view", "create", "update"]],
      ["employees", ["view"]],
    ],
  },
  {
    // One person doing the daily work of a small school (DEC-028):
    // registering students, fees and collection; no settings.
    key: "finance_affairs",
    name: "المسؤول المالي وشؤون الطلاب",
    grants: [
      ["branches", ["view"]],
      ["academic", ["view"]],
      ["students", ["view", "create", "update", "export"]],
      ["student_sensitive", ["view", "update"]],
      ["student_identity", ["view", "update", "export"]],
      ["external_platform", ["view"]],
      ["guardians", ["view", "create", "update"]],
      ["enrollments", ["view", "create", "update"]],
      ["fees", ["view", "create", "update", "cancel"]],
      ["payments", ["view", "create", "approve", "cancel"]],
      // Records and edits own expenses while the day is open; closes the
      // day and reopens the last one (DEC-030). No categories, no
      // cancelling after closing. The financial reports (collected against
      // due, expenses, net cash) but not the oversight ones (DEC-032).
      ["expenses", ["view", "create", "update"]],
      ["cashboxes", ["view", "close"]],
      ["reports", ["view", "export"]],
    ],
  },
  {
    key: "teacher",
    name: "معلم / مسؤول حضور",
    grants: [
      ["branches", ["view"]],
      ["academic", ["view"]],
      ["students", ["view"]],
      ["attendance", ["view", "create", "update"]],
    ],
  },
  {
    key: "transport_supervisor",
    name: "مشرف ترحيل",
    grants: [
      ["branches", ["view"]],
      ["students", ["view"]],
      ["transport", ["view", "update"]],
    ],
  },
  {
    key: "hr",
    name: "الموارد البشرية",
    grants: [
      ["branches", ["view"]],
      ["employees", ["view", "create", "update"]],
      ["payroll", ["view", "create", "update", "approve"]],
    ],
  },
];

const STAGE_KEYS = ["KG", "P", "M", "S"] as const;
const STAGES = SAUDI_STRUCTURE.map((s, i) => ({
  key: STAGE_KEYS[i] ?? `S${i}`,
  ...s,
}));

/** Yearly tuition per stage in major units, by currency. */
const TUITION: Record<string, Record<string, number>> = {
  KG: { SAR: 9000, USD: 2400 },
  P: { SAR: 12000, USD: 4200 },
  M: { SAR: 15000, USD: 4800 },
  S: { SAR: 18000, USD: 5400 },
};
const REGISTRATION: Record<string, number> = { SAR: 1000, USD: 300 };
const BOOKS: Record<string, number> = { SAR: 600, USD: 160 };

/** The currency catalog of a new or demo school. */
export const demoCurrencies = (): MockDb["currencies"] => [
  {
    code: "SAR",
    nameAr: "ريال سعودي",
    symbol: "ر.س",
    decimals: 2,
    isActive: true,
  },
  {
    code: "USD",
    nameAr: "دولار أمريكي",
    symbol: "$",
    decimals: 2,
    isActive: true,
  },
  {
    code: "AED",
    nameAr: "درهم إماراتي",
    symbol: "د.إ",
    decimals: 2,
    isActive: false,
  },
];

/** Every table that starts empty (a new school, and the demo before seeding). */
export const emptyTables = (): Omit<MockDb, "school" | "currencies"> => ({
  branches: [],
  branchCurrencySettings: [],
  exchangeRates: [],
  academicYears: [],
  terms: [],
  stages: [],
  grades: [],
  sections: [],
  students: [],
  guardians: [],
  studentGuardians: [],
  enrollments: [],
  feeItems: [],
  familyAccounts: [],
  charges: [],
  priceListEntries: [],
  paymentSchedules: [],
  discountPresets: [],
  chargeAdjustments: [],
  discountSuggestionDismissals: [],
  payments: [],
  paymentLines: [],
  paymentAllocations: [],
  paymentRefunds: [],
  cashboxes: [],
  cashMovements: [],
  expenseCategories: [],
  expenses: [],
  cashDayClosings: [],
  attendanceSessions: [],
  attendanceRecords: [],
  transportRoutes: [],
  routeStops: [],
  transportSubscriptions: [],
  employees: [],
  teacherAssignments: [],
  users: [],
  roles: [],
  permissions: [],
  userRoles: [],
  auditLogs: [],
  paymentSequences: {},
  studentSequence: 0,
  studentSensitive: [],
  studentIdentity: [],
  attachments: [],
  externalPlatforms: [],
  externalRegistrations: [],
  platformAssignments: [],
});

/** The system roles and their permissions (shared by the demo and a new school). */
export function seedRoles(
  db: Pick<MockDb, "roles" | "permissions">,
  newId: () => Id,
  audit: { createdAt: IsoDateTime; updatedAt: IsoDateTime; createdBy: Id },
): Map<string, Role> {
  const roleByKey = new Map<string, Role>();
  for (const r of ROLE_DEFS) {
    const role: Role = {
      id: newId(),
      key: r.key,
      name: r.name,
      isSystem: true,
      ...audit,
    };
    db.roles.push(role);
    roleByKey.set(r.key, role);
    for (const [resource, actions] of r.grants) {
      for (const action of actions) {
        db.permissions.push({ id: newId(), roleId: role.id, resource, action });
      }
    }
  }
  return roleByKey;
}

export function buildSeed(): Seed {
  const rng = createRng(SEED);
  const newId = () => rng.uuid();
  const ownerId = newId();

  const base = (date: IsoDate, by: Id = ownerId) => ({
    createdAt: at(date),
    updatedAt: at(date),
    createdBy: by,
  });

  const db: MockDb = {
    school: {
      id: newId(),
      name: "مدارس طبشورة الأهلية",
      logoAttachmentId: null,
      phone: "+966112345678",
      email: "info@tabshora.example",
      address: "الرياض، حي النرجس",
      taxNumber: "300123456700003",
      commercialRegister: null,
      receiptFooter: "شكراً لثقتكم بنا",
      referenceCurrency: "SAR",
      timezone: "Asia/Riyadh",
      defaultCountryCode: "966",
      country: "SA",
      enabledModules: defaultEnabledModules(),
      financePolicy: structuredClone(DEFAULT_FINANCE_POLICY),
      receiptPaperSize: "a4",
      messageTemplates: structuredClone(DEFAULT_MESSAGE_TEMPLATES),
      ...base("2025-06-01"),
    },
    currencies: demoCurrencies(),
    ...emptyTables(),
  };

  // Its own generator, so receipt tokens never shift the rest of the seed.
  const tokenRng = createRng(SEED + 1);
  const opCtx = (actorId: Id, date: IsoDate, h = 10, m = 0): OpContext => ({
    db,
    actorId,
    now: at(date, h, m),
    today: date,
    newId,
    newToken: () => tokenRng.uuid().replace(/-/g, ""),
  });

  /* ---------- branches & currencies ---------- */

  const mkBranch = (
    code: string,
    name: string,
    address: string,
    operatingCurrency: string | null,
    genderPolicy: Branch["genderPolicy"],
  ): Branch => {
    const b: Branch = {
      id: newId(),
      code,
      name,
      address,
      phone: `011${rng.int(1000000, 9999999)}`,
      managerEmployeeId: null,
      status: "active",
      genderPolicy,
      operatingCurrency,
      timezone: null,
      defaultCountryCode: null,
      country: null,
      ...base("2025-06-01"),
      archivedAt: null,
    };
    db.branches.push(b);
    db.branchCurrencySettings.push({
      id: newId(),
      branchId: b.id,
      currency: operatingCurrency ?? db.school.referenceCurrency,
      acceptsPayments: true,
      acceptsExpenses: true,
      ...base("2025-06-01"),
    });
    return b;
  };
  const RYD = mkBranch(
    "RYD",
    "فرع الرياض",
    "الرياض، حي النرجس",
    null,
    "separated",
  );
  const JED = mkBranch("JED", "فرع جدة", "جدة، حي الحمراء", null, "mixed");
  const INT = mkBranch(
    "INT",
    "الفرع الدولي",
    "الرياض، حي السفارات",
    "USD",
    "mixed",
  );
  const BRANCHES = [RYD, JED, INT];
  const currencyOf = (b: Branch) =>
    b.operatingCurrency ?? db.school.referenceCurrency;

  db.exchangeRates.push({
    id: newId(),
    baseCurrency: "USD",
    quoteCurrency: "SAR",
    rate: "3.75",
    effectiveFrom: "2025-08-01",
    enteredBy: ownerId,
    createdAt: at("2025-08-01"),
  });

  /* ---------- academic structure ---------- */

  const mkYear = (
    name: string,
    start: IsoDate,
    end: IsoDate,
    current: boolean,
  ): AcademicYear => {
    const y: AcademicYear = {
      id: newId(),
      name,
      startDate: start,
      endDate: end,
      isCurrent: current,
      ...base("2025-06-01"),
      archivedAt: current ? null : at("2026-07-01"),
    };
    db.academicYears.push(y);
    return y;
  };
  const prevYear = mkYear("2025–2026", "2025-08-31", "2026-06-11", false);
  const curYear = mkYear("2026–2027", "2026-08-30", "2027-06-10", true);
  const termSplits: [AcademicYear, IsoDate, IsoDate][] = [
    [prevYear, "2026-01-15", "2026-01-25"],
    [curYear, "2027-01-14", "2027-01-24"],
  ];
  for (const [y, t1End, t2Start] of termSplits) {
    db.terms.push(
      {
        id: newId(),
        academicYearId: y.id,
        name: "الفصل الدراسي الأول",
        order: 1,
        startDate: y.startDate,
        endDate: t1End,
        ...base("2025-06-01"),
      },
      {
        id: newId(),
        academicYearId: y.id,
        name: "الفصل الدراسي الثاني",
        order: 2,
        startDate: t2Start,
        endDate: y.endDate,
        ...base("2025-06-01"),
      },
    );
  }

  // Grade codes: G1..G2 = KG, G3..G8 = primary 1..6, G9..G11 = intermediate, G12..G14 = secondary.
  const gradeByCode = new Map<string, Grade>();
  const stageKeyOfGrade = new Map<Id, string>();
  let order = 0;
  STAGES.forEach((s, si) => {
    const stageId = newId();
    db.stages.push({
      id: stageId,
      name: s.name,
      order: si + 1,
      ...base("2025-06-01"),
      archivedAt: null,
    });
    for (const name of s.grades) {
      order += 1;
      const g: Grade = {
        id: newId(),
        stageId,
        name,
        order,
        ...base("2025-06-01"),
        archivedAt: null,
      };
      db.grades.push(g);
      gradeByCode.set(`G${order}`, g);
      stageKeyOfGrade.set(g.id, s.key);
    }
  });
  const grade = (code: string) => must(gradeByCode.get(code), `grade ${code}`);
  const gradeOf = (id: Id) =>
    must(
      db.grades.find((g) => g.id === id),
      "grade",
    );

  /* ---------- employees ---------- */

  let empSeq = 0;
  const mkEmployee = (
    branch: Branch,
    kind: Employee["kind"],
    jobTitle: string,
    gender: Gender,
    specialty: string | null = null,
  ): Employee => {
    empSeq += 1;
    const first = rng.pick(gender === "male" ? maleNames : femaleNames);
    const e: Employee = {
      id: newId(),
      employeeNumber: `EMP-${pad(empSeq, 4)}`,
      fullName: `${first} ${rng.pick(maleNames)} ${rng.pick(familyNames)}`,
      gender,
      phone: `05${rng.int(10000000, 99999999)}`,
      email: `emp${empSeq}@tabshora.example`,
      branchId: branch.id,
      kind,
      jobTitle,
      specialty,
      hireDate: `${rng.int(2012, 2025)}-${pad(rng.int(1, 8))}-${pad(rng.int(1, 28))}`,
      status: "active",
      ...base("2025-06-01"),
    };
    db.employees.push(e);
    return e;
  };
  const staff = new Map<
    Id,
    { manager: Employee; accountant: Employee; affairs: Employee }
  >();
  for (const b of BRANCHES) {
    const manager = mkEmployee(
      b,
      "admin",
      "مدير الفرع",
      b === RYD || rng.chance(0.5) ? "male" : "female",
    );
    b.managerEmployeeId = manager.id;
    staff.set(b.id, {
      manager,
      accountant: mkEmployee(b, "admin", "محاسب", "male"),
      affairs: mkEmployee(b, "admin", "شؤون الطلاب", "female"),
    });
  }

  /* ---------- sections ---------- */

  type SectionSpec = {
    branch: Branch;
    grade: string;
    name: string;
    gender: Section["gender"];
    room: string;
  };
  const specs: SectionSpec[] = [
    { branch: RYD, grade: "G3", name: "أ", gender: "boys", room: "A101" },
    { branch: RYD, grade: "G3", name: "ب", gender: "girls", room: "B101" },
    { branch: RYD, grade: "G4", name: "أ", gender: "boys", room: "A102" },
    { branch: RYD, grade: "G4", name: "ب", gender: "girls", room: "B102" },
    { branch: RYD, grade: "G5", name: "أ", gender: "boys", room: "A103" },
    { branch: RYD, grade: "G9", name: "أ", gender: "girls", room: "B201" },
    { branch: JED, grade: "G2", name: "أ", gender: "mixed", room: "K1" },
    { branch: JED, grade: "G3", name: "أ", gender: "mixed", room: "101" },
    { branch: JED, grade: "G4", name: "أ", gender: "mixed", room: "102" },
    { branch: JED, grade: "G6", name: "أ", gender: "mixed", room: "104" },
    { branch: INT, grade: "G3", name: "أ", gender: "mixed", room: "I-1" },
    { branch: INT, grade: "G7", name: "أ", gender: "mixed", room: "I-5" },
  ];
  const genderFor = (s: Section["gender"]): Gender =>
    s === "boys"
      ? "male"
      : s === "girls"
        ? "female"
        : rng.chance(0.5)
          ? "male"
          : "female";

  const sections: Section[] = [];
  const prevSectionOf = new Map<Id, Section>();
  for (const sp of specs) {
    const g = grade(sp.grade);
    const teacher = mkEmployee(
      sp.branch,
      "teacher",
      "معلم",
      genderFor(sp.gender),
      rng.pick(specialties),
    );
    const s: Section = {
      id: newId(),
      branchId: sp.branch.id,
      academicYearId: curYear.id,
      gradeId: g.id,
      name: sp.name,
      capacity: sp.branch === INT ? 20 : 25,
      gender: sp.gender,
      homeroomEmployeeId: teacher.id,
      room: sp.room,
      ...base("2026-07-15"),
      archivedAt: null,
    };
    db.sections.push(s);
    sections.push(s);
    db.teacherAssignments.push({
      id: newId(),
      employeeId: teacher.id,
      sectionId: s.id,
      academicYearId: curYear.id,
      subjectName: teacher.specialty,
      isHomeroom: true,
      ...base("2026-07-15"),
    });
    const pg = db.grades.find((x) => x.order === g.order - 1);
    if (pg && sp.branch !== INT) {
      const ps: Section = {
        ...s,
        id: newId(),
        academicYearId: prevYear.id,
        gradeId: pg.id,
        homeroomEmployeeId: null,
        ...base("2025-07-15"),
        archivedAt: at("2026-07-01"),
      };
      db.sections.push(ps);
      prevSectionOf.set(s.id, ps);
    }
  }
  // Each homeroom teacher also teaches one other section in the same branch.
  sections.forEach((s, i) => {
    const sameBranch = sections.filter(
      (x) => x.branchId === s.branchId && x.id !== s.id,
    );
    const other =
      sections.slice(i + 1).find((x) => x.branchId === s.branchId) ??
      sameBranch[0];
    const empId = s.homeroomEmployeeId;
    if (!other || !empId) return;
    db.teacherAssignments.push({
      id: newId(),
      employeeId: empId,
      sectionId: other.id,
      academicYearId: curYear.id,
      subjectName: db.employees.find((e) => e.id === empId)?.specialty ?? null,
      isHomeroom: false,
      ...base("2026-07-15"),
    });
  });
  const sectionAt = (branch: Branch, gradeCode: string, name: string) =>
    must(
      sections.find(
        (s) =>
          s.branchId === branch.id &&
          s.gradeId === grade(gradeCode).id &&
          s.name === name,
      ),
      `section ${branch.code} ${gradeCode} ${name}`,
    );

  /* ---------- roles, permissions, users ---------- */

  // Roles take ids from their own generator: a permission added later
  // never shifts the names and ids of the rest of the demo data.
  const roleRng = createRng(SEED + 3);
  const roleByKey = seedRoles(db, () => roleRng.uuid(), base("2025-06-01"));
  const mkUser = (
    id: Id,
    fullName: string,
    email: string,
    employeeId: Id | null,
  ): User => {
    const u: User = {
      id,
      fullName,
      email,
      phone: null,
      employeeId,
      isActive: true,
      lastLoginAt: null,
      ...base("2025-06-01"),
    };
    db.users.push(u);
    return u;
  };
  const assign = (
    userId: Id,
    roleKey: string,
    scopeType: ScopeType,
    scopeId: Id | null,
  ) =>
    db.userRoles.push({
      id: newId(),
      userId,
      roleId: must(roleByKey.get(roleKey), roleKey).id,
      scopeType,
      scopeId,
      ...base("2025-06-01"),
    });

  const rydStaff = must(staff.get(RYD.id), "RYD staff");
  const jedStaff = must(staff.get(JED.id), "JED staff");
  const owner = mkUser(ownerId, "فاطمة الصادق", "owner@tabshora.example", null);
  assign(owner.id, "owner", "school", null);
  const manager = mkUser(
    newId(),
    rydStaff.manager.fullName,
    "manager.ryd@tabshora.example",
    rydStaff.manager.id,
  );
  assign(manager.id, "branch_manager", "branch", RYD.id);
  const accountant = mkUser(
    newId(),
    rydStaff.accountant.fullName,
    "accountant@tabshora.example",
    rydStaff.accountant.id,
  );
  assign(accountant.id, "accountant", "branch", RYD.id);
  assign(accountant.id, "accountant", "branch", JED.id);
  const affairs = mkUser(
    newId(),
    jedStaff.affairs.fullName,
    "affairs.jed@tabshora.example",
    jedStaff.affairs.id,
  );
  assign(affairs.id, "student_affairs", "branch", JED.id);
  const financeAffairs = mkUser(
    newId(),
    "سارة عبد الرحيم",
    "finance.affairs@tabshora.example",
    null,
  );
  assign(financeAffairs.id, "finance_affairs", "branch", RYD.id);
  const teacherSection = sectionAt(RYD, "G3", "أ");
  const teacherEmp = must(
    db.employees.find((e) => e.id === teacherSection.homeroomEmployeeId),
    "teacher employee",
  );
  const teacher = mkUser(
    newId(),
    teacherEmp.fullName,
    "teacher@tabshora.example",
    teacherEmp.id,
  );
  for (const ta of db.teacherAssignments.filter(
    (t) => t.employeeId === teacherEmp.id,
  )) {
    assign(teacher.id, "teacher", "section", ta.sectionId);
  }
  /** The international branch has no demo accountant; the owner records its receipts. */
  const cashierOf = (b: Branch) => (b === INT ? owner.id : accountant.id);

  /* ---------- fee items, price list, discount presets ---------- */

  const mkFeeItem = (name: string, kind: FeeItem["kind"]): FeeItem => {
    const f: FeeItem = {
      id: newId(),
      name,
      kind,
      ...base("2025-06-01"),
      archivedAt: null,
    };
    db.feeItems.push(f);
    return f;
  };
  const fiRegistration = mkFeeItem("رسوم التسجيل", "registration");
  const fiTuition = mkFeeItem("الرسوم الدراسية", "tuition");
  const fiBooks = mkFeeItem("الكتب", "books");
  const fiTransport = mkFeeItem("رسوم الترحيل", "transport");

  /** Yearly prices of a grade in a branch (books in Riyadh only). */
  const pricesFor = (b: Branch, gradeId: Id, factor = 1) => {
    const cur = currencyOf(b);
    const stageKey = must(stageKeyOfGrade.get(gradeId), "stage");
    const out: [FeeItem, number][] = [
      [fiRegistration, minor(must(REGISTRATION[cur], "registration") * factor)],
      [
        fiTuition,
        minor(must(TUITION[stageKey]?.[cur], `tuition ${stageKey}`) * factor),
      ],
    ];
    if (b === RYD && stageKey === "P")
      out.push([fiBooks, minor(must(BOOKS[cur], "books") * factor)]);
    return out;
  };
  for (const b of BRANCHES) {
    const gradeIds = new Set(
      sections.filter((s) => s.branchId === b.id).map((s) => s.gradeId),
    );
    for (const gid of gradeIds) {
      for (const [year, factor, date] of [
        [prevYear, 0.9, "2025-07-01"],
        [curYear, 1, "2026-07-01"],
      ] as const) {
        for (const [fee, amountMinor] of pricesFor(b, gid, factor)) {
          db.priceListEntries.push({
            id: newId(),
            academicYearId: year.id,
            branchId: b.id,
            gradeId: gid,
            feeItemId: fee.id,
            amountMinor,
            currency: currencyOf(b),
            ...base(date),
          });
        }
      }
    }
  }

  const mkPreset = (
    name: string,
    kind: DiscountPreset["kind"],
    value: number,
    siblingOrderAtLeast: number | null,
  ): DiscountPreset => {
    const p: DiscountPreset = {
      id: newId(),
      name,
      kind,
      type: "percent",
      value,
      currency: null,
      siblingOrderAtLeast,
      ...base("2026-07-01"),
      archivedAt: null,
    };
    db.discountPresets.push(p);
    return p;
  };
  const presetSecond = mkPreset("خصم الأخ الثاني 10%", "sibling", 10, 2);
  const presetThird = mkPreset("خصم الأخ الثالث فأكثر 15%", "sibling", 15, 3);
  const presetStaff = mkPreset("أبناء الموظفين 100%", "staff_child", 100, null);
  const presetMerit = mkPreset("منحة تفوق 50%", "scholarship", 50, null);

  /* ---------- cashboxes ---------- */

  const cashboxOf = new Map<Id, Id>();
  for (const b of BRANCHES) {
    const methods: PaymentMethod[] = [
      "cash",
      "bank_transfer",
      "card",
      "payroll_deduction",
    ];
    const cb = {
      id: newId(),
      branchId: b.id,
      name: "الصندوق الرئيسي",
      currency: currencyOf(b),
      methods,
      ...base("2025-06-01"),
      archivedAt: null,
    };
    db.cashboxes.push(cb);
    cashboxOf.set(b.id, cb.id);
  }

  /* ---------- families, students, enrollments ---------- */

  type Family = {
    guardian: Guardian;
    mother: Guardian | null;
    fatherFirst: string;
    familyName: string;
    branchId: Id;
    children: Id[];
    /** A finance scenario: never shared with another child by chance. */
    solo: boolean;
  };
  const families: Family[] = [];
  const mkGuardian = (fullName: string, date: IsoDate): Guardian => {
    const g: Guardian = {
      id: newId(),
      fullName,
      phone: `+9665${rng.int(10000000, 99999999)}`,
      altPhone: rng.chance(0.3) ? `+9665${rng.int(10000000, 99999999)}` : null,
      email: null,
      address: null,
      preferredContact: rng.pick([
        "phone",
        "whatsapp",
        "whatsapp",
        "sms",
      ] as const),
      ...base(date, ownerId),
    };
    db.guardians.push(g);
    return g;
  };
  /** Name parts + derived full name; every third student has a grandfather. */
  const studentName = (
    firstName: string,
    fatherName: string,
    familyName: string,
    seq: number,
  ) => {
    const grandfatherName =
      seq % 3 === 0 ? (maleNames[(seq * 7) % maleNames.length] ?? null) : null;
    const parts = { firstName, fatherName, grandfatherName, familyName };
    return { ...parts, fullName: deriveFullName(parts) };
  };
  const mkFamily = (branch: Branch, solo = false): Family => {
    const fatherFirst = rng.pick(maleNames);
    const familyName = rng.pick(familyNames);
    const fam: Family = {
      guardian: mkGuardian(
        `${fatherFirst} ${rng.pick(maleNames)} ${familyName}`,
        "2025-08-10",
      ),
      mother: null,
      fatherFirst,
      familyName,
      branchId: branch.id,
      children: [],
      solo,
    };
    families.push(fam);
    return fam;
  };
  const threeKids = mkFamily(RYD, true);
  const threeKidsSlots = new Set([
    `${sectionAt(RYD, "G3", "أ").id}:0`,
    `${sectionAt(RYD, "G5", "أ").id}:0`,
    `${sectionAt(RYD, "G9", "أ").id}:0`,
  ]);

  const fourKids = mkFamily(JED, true);
  const fourKidsSlots = new Set(
    ["G2", "G3", "G4", "G6"].map((g) => `${sectionAt(JED, g, "أ").id}:6`),
  );
  /** Students picked below for a finance scenario get a family of their own. */
  const soloSlots = new Set([
    `${sectionAt(RYD, "G3", "أ").id}:2`,
    `${sectionAt(RYD, "G4", "ب").id}:1`,
    `${sectionAt(RYD, "G3", "ب").id}:4`,
    `${sectionAt(RYD, "G4", "أ").id}:2`,
    `${sectionAt(RYD, "G5", "أ").id}:5`,
    `${sectionAt(JED, "G3", "أ").id}:1`,
    `${sectionAt(RYD, "G9", "أ").id}:3`,
    `${sectionAt(JED, "G2", "أ").id}:0`,
  ]);
  /** Yearly charges per student (no installments: DEC-024). */
  const mkCharge = (
    enr: Enrollment,
    fee: FeeItem,
    amountMinor: number,
    chargedOn: IsoDate,
    description = fee.name,
  ): Charge => {
    const st = must(
      db.students.find((x) => x.id === enr.studentId),
      "student",
    );
    const fam = must(
      families.find((f) => f.children.includes(st.id)),
      "family",
    );
    const account = ensureFamilyAccount(
      opCtx(affairs.id, chargedOn),
      fam.guardian.id,
    );
    const c: Charge = {
      id: newId(),
      familyAccountId: account.id,
      studentId: st.id,
      enrollmentId: enr.id,
      academicYearId: enr.academicYearId,
      branchId: enr.branchId,
      feeItemId: fee.id,
      kind: "fee",
      description,
      amountMinor,
      currency: branchCurrencyOf(enr.branchId),
      chargedOn,
      lifecycle: "active",
      cancelReason: null,
      cancelledBy: null,
      cancelledAt: null,
      ...base(chargedOn, affairs.id),
    };
    db.charges.push(c);
    return c;
  };
  const branchCurrencyOf = (branchId: Id) =>
    currencyOf(
      must(
        db.branches.find((b) => b.id === branchId),
        "branch",
      ),
    );

  const roster = new Map<Id, Id[]>();
  for (const s of sections) {
    const g = gradeOf(s.gradeId);
    const branch = must(
      db.branches.find((b) => b.id === s.branchId),
      "branch",
    );
    const prev = prevSectionOf.get(s.id);
    const list: Id[] = [];
    for (let i = 0; i < 10; i += 1) {
      const gender = genderFor(s.gender);
      let fam: Family;
      const slot = `${s.id}:${i}`;
      if (threeKidsSlots.has(slot)) {
        fam = threeKids;
      } else if (fourKidsSlots.has(slot)) {
        fam = fourKids;
      } else if (soloSlots.has(slot)) {
        fam = mkFamily(branch, true);
      } else {
        const candidates = families.filter(
          (f) =>
            f !== threeKids &&
            !f.solo &&
            f.branchId === branch.id &&
            f.children.length > 0 &&
            f.children.length < 2,
        );
        fam =
          candidates.length > 0 && rng.chance(0.2)
            ? rng.pick(candidates)
            : mkFamily(branch);
      }
      const returning = prev !== undefined && rng.chance(0.85);
      const created: IsoDate = returning
        ? "2025-08-20"
        : `2026-08-${pad(rng.int(10, 27))}`;
      db.studentSequence += 1;
      const st: Student = {
        id: newId(),
        studentNumber: formatStudentNumber(db.studentSequence),
        ...studentName(
          rng.pick(gender === "male" ? maleNames : femaleNames),
          fam.fatherFirst,
          fam.familyName,
          db.studentSequence,
        ),
        gender,
        birthDate: `${2023 - g.order}-${pad(rng.int(1, 12))}-${pad(rng.int(1, 28))}`,
        phone: null,
        photoAttachmentId: null,
        status: "active",
        notes: null,
        ...base(created, affairs.id),
      };
      db.students.push(st);
      fam.children.push(st.id);
      list.push(st.id);

      db.studentGuardians.push({
        id: newId(),
        studentId: st.id,
        guardianId: fam.guardian.id,
        relation: "father",
        isPayer: true,
        isPrimaryContact: true,
        ...base(created, affairs.id),
      });
      if (fam.children.length === 1 && rng.chance(0.3)) {
        fam.mother = mkGuardian(
          `${rng.pick(femaleNames)} ${rng.pick(maleNames)} ${rng.pick(familyNames)}`,
          created,
        );
      }
      if (fam.mother) {
        db.studentGuardians.push({
          id: newId(),
          studentId: st.id,
          guardianId: fam.mother.id,
          relation: "mother",
          isPayer: false,
          isPrimaryContact: false,
          ...base(created, affairs.id),
        });
      }

      if (returning && prev) {
        db.enrollments.push({
          id: newId(),
          studentId: st.id,
          academicYearId: prevYear.id,
          sectionId: prev.id,
          branchId: prev.branchId,
          status: "promoted",
          startDate: prevYear.startDate,
          endDate: prevYear.endDate,
          endReason: "ترفيع إلى الصف التالي",
          ...base("2025-08-20", affairs.id),
        });
      }
      const enr: Enrollment = {
        id: newId(),
        studentId: st.id,
        academicYearId: curYear.id,
        sectionId: s.id,
        branchId: s.branchId,
        status: "active",
        startDate: curYear.startDate,
        endDate: null,
        endReason: null,
        ...base(created, affairs.id),
      };
      db.enrollments.push(enr);
      const chargedOn: IsoDate = returning ? "2026-08-25" : created;
      for (const [fee, amount] of pricesFor(branch, s.gradeId))
        mkCharge(enr, fee, amount, chargedOn);
      if (!returning) {
        writeAudit(opCtx(affairs.id, created, 11, i), {
          action: "student.register",
          entityType: "student",
          entityId: st.id,
          branchId: s.branchId,
          after: st,
        });
      }
    }
    roster.set(s.id, list);
  }
  const studentAt = (s: Section, i: number) =>
    must(roster.get(s.id)?.[i], `student ${s.name} #${i}`);
  const firstMaleIn = (s: Section) =>
    must(
      roster
        .get(s.id)
        ?.find((id) => db.students.find((x) => x.id === id)?.gender === "male"),
      "male student",
    );

  /* ---------- discounts (presets, percent, half-up) ---------- */

  const tuitionOf = (studentId: Id) =>
    must(
      db.charges.find(
        (c) => c.studentId === studentId && c.feeItemId === fiTuition.id,
      ),
      "tuition",
    );
  const discount = (
    charge: Charge,
    preset: DiscountPreset,
    reason: string,
    date: IsoDate,
  ) => {
    const row: ChargeAdjustment = {
      id: newId(),
      chargeId: charge.id,
      kind: preset.kind,
      amountMinor: -percentOf(charge.amountMinor, preset.value),
      inputMode: "percent",
      percent: preset.value,
      presetId: preset.id,
      reason,
      createdBy: accountant.id,
      createdAt: at(date),
      approvedBy: accountant.id,
    };
    db.chargeAdjustments.push(row);
  };
  /** The default policy's order (DEC-027): first enrollment, then number. */
  const bySiblingOrder = (ids: Id[]) => {
    const ranks = ids.map((id) => {
      const st = must(
        db.students.find((s) => s.id === id),
        "s",
      );
      return {
        studentId: id,
        studentNumber: st.studentNumber,
        birthDate: st.birthDate,
        firstEnrolledOn:
          db.enrollments
            .filter((e) => e.studentId === id)
            .map((e) => e.startDate)
            .sort()[0] ?? "",
      };
    });
    const by = db.school.financePolicy.siblingOrderBy;
    return [...ids].sort(
      (a, b) => siblingOrder(ranks, a, by) - siblingOrder(ranks, b, by),
    );
  };

  const scholarshipStudent = studentAt(sectionAt(RYD, "G9", "أ"), 3);
  discount(
    tuitionOf(scholarshipStudent),
    presetMerit,
    "منحة تفوق دراسي",
    "2026-08-25",
  );
  for (const fam of [threeKids, fourKids]) {
    bySiblingOrder(fam.children).forEach((kid, i) => {
      if (i === 0) return;
      discount(
        tuitionOf(kid),
        i === 1 ? presetSecond : presetThird,
        "خصم إخوة",
        "2026-08-25",
      );
    });
  }
  const staffChildStudent = studentAt(sectionAt(JED, "G2", "أ"), 0);
  discount(
    tuitionOf(staffChildStudent),
    presetStaff,
    "ابن موظفة في فرع جدة",
    "2026-08-25",
  );

  /* ---------- transport ---------- */

  const mkRoute = (
    b: Branch,
    name: string,
    stops: string[],
    feeMajor: number,
    subscribers: number,
  ) => {
    const driver = mkEmployee(b, "driver", "سائق", "male");
    const route = {
      id: newId(),
      branchId: b.id,
      name,
      driverName: driver.fullName,
      driverPhone: driver.phone,
      supervisorEmployeeId: null,
      capacity: 14,
      feeMinor: minor(feeMajor),
      currency: currencyOf(b),
      billing: "termly" as const,
      ...base("2026-07-01"),
      archivedAt: null,
    };
    db.transportRoutes.push(route);
    const stopIds = stops.map((stop, i) => {
      const id = newId();
      db.routeStops.push({
        id,
        routeId: route.id,
        name: stop,
        order: i + 1,
        pickupTime: `06:${pad(10 + i * 8)}`,
        ...base("2026-07-01"),
      });
      return id;
    });
    const pool = db.enrollments.filter(
      (e) =>
        e.branchId === b.id &&
        e.academicYearId === curYear.id &&
        e.status === "active",
    );
    for (let i = 0; i < subscribers; i += 1) {
      const e = must(
        pool[(i * 7 + 3 + stops.length) % pool.length],
        "enrollment",
      );
      if (db.transportSubscriptions.some((s) => s.studentId === e.studentId))
        continue;
      db.transportSubscriptions.push({
        id: newId(),
        routeId: route.id,
        stopId: rng.pick(stopIds),
        studentId: e.studentId,
        enrollmentId: e.id,
        direction: rng.pick(["both", "both", "to_school"] as const),
        status: "active",
        startDate: "2026-08-30",
        endDate: null,
        ...base("2026-08-25", affairs.id),
      });
      mkCharge(
        e,
        fiTransport,
        route.feeMinor,
        "2026-08-25",
        "رسوم الترحيل — الفصل الأول",
      );
    }
  };
  mkRoute(
    RYD,
    "مسار النرجس",
    ["دوار النرجس", "شارع أنس بن مالك", "حي الياسمين"],
    1500,
    8,
  );
  mkRoute(RYD, "مسار الملقا", ["حي الملقا", "طريق الملك فهد"], 1500, 5);
  mkRoute(
    JED,
    "مسار الحمراء",
    ["حي الحمراء", "حي الروضة", "حي الزهراء"],
    1200,
    6,
  );

  /* ---------- payments (family receipts, automatic allocation) ---------- */

  const accountOf = (fam: Family) =>
    must(
      db.familyAccounts.find((a) => a.guardianId === fam.guardian.id),
      "family account",
    );
  const familyOf = (studentId: Id) =>
    must(
      families.find((f) => f.children.includes(studentId)),
      "family of student",
    );
  type PayOpts = {
    approve?: boolean;
    method?: PaymentMethod;
    reference?: string;
    minute?: number;
    /** Another branch of the family (another currency). */
    branchId?: Id;
  };
  const pay = (
    fam: Family,
    amountMinor: number,
    date: IsoDate,
    opts: PayOpts = {},
  ) => {
    const b = must(
      db.branches.find((x) => x.id === (opts.branchId ?? fam.branchId)),
      "branch",
    );
    const method =
      opts.method ??
      rng.pick(["cash", "cash", "bank_transfer", "card"] as const);
    const cur = currencyOf(b);
    return createPayment(opCtx(cashierOf(b), date, 10, opts.minute ?? 0), {
      idempotencyKey: newId(),
      familyAccountId: accountOf(fam).id,
      cashboxId: must(cashboxOf.get(b.id), "cashbox"),
      currency: cur,
      receivedOn: date,
      notes: null,
      lines: [
        {
          method,
          currency: cur,
          amountMinor,
          reference:
            method === "bank_transfer"
              ? (opts.reference ?? `TRX${rng.int(100000, 999999)}`)
              : null,
        },
      ],
      approve: opts.approve ?? true,
    });
  };

  const overdueStudent = studentAt(sectionAt(RYD, "G3", "أ"), 2);
  const partialPaymentStudent = studentAt(sectionAt(RYD, "G4", "ب"), 1);
  const fullyPaidStudent = studentAt(sectionAt(RYD, "G3", "ب"), 4);
  const cancelledPaymentStudent = studentAt(sectionAt(RYD, "G4", "أ"), 2);
  const withdrawnStudent = studentAt(sectionAt(RYD, "G5", "أ"), 5);
  const transferredStudent = firstMaleIn(sectionAt(JED, "G4", "أ"));
  const draftStudent = studentAt(sectionAt(JED, "G3", "أ"), 1);
  // Health/private notes live in their own table (resource student_sensitive).
  const sensitiveStudent = studentAt(sectionAt(RYD, "G3", "أ"), 0);
  const sensitiveRows: [
    Id,
    Pick<
      StudentSensitive,
      | "allergies"
      | "chronicConditions"
      | "medications"
      | "pickupRestrictions"
      | "otherNotes"
    >,
  ][] = [
    [
      sensitiveStudent,
      {
        allergies: "الفول السوداني",
        chronicConditions: "ربو خفيف",
        medications: "بخاخ عند اللزوم، يبقى في الحقيبة",
        pickupRestrictions: [
          {
            personName: "خالد سعد العتيبي",
            reason: "قرار أسري: لا يُسلَّم إلا للأب أو الأم",
          },
        ],
        otherNotes: "الأم تفضل الاتصال بعد الثانية ظهراً",
      },
    ],
    [
      overdueStudent,
      {
        allergies: "الحليب",
        chronicConditions: null,
        medications: null,
        pickupRestrictions: [],
        otherNotes: null,
      },
    ],
    [
      transferredStudent,
      {
        allergies: null,
        chronicConditions: "سكري من النوع الأول",
        medications: "إنسولين",
        pickupRestrictions: [],
        otherNotes: "بروتوكول طوارئ مع الممرضة",
      },
    ],
  ];
  for (const [studentId, fields] of sensitiveRows) {
    db.studentSensitive.push({
      id: newId(),
      studentId,
      ...fields,
      ...base("2026-08-20", affairs.id),
    });
  }
  /* identity data: a third complete, a third partial, a third missing */
  const saudiId = (prefix: "1" | "2", n: number) => {
    const body = `${prefix}${String(n).padStart(8, "0")}`;
    let sum = 0;
    for (let i = 0; i < 9; i++) {
      const d = Number(body[i]);
      sum += i % 2 === 0 ? (d * 2 > 9 ? d * 2 - 9 : d * 2) : d;
    }
    return `${body}${(10 - (sum % 10)) % 10}`;
  };
  const placesOfBirth = ["الرياض", "جدة", "الدمام", "المدينة المنورة"];
  const identityEmpty = db.students[5]?.id ?? "";
  const identityScenario = {
    complete: "",
    expired: "",
    expiring: "",
    empty: identityEmpty,
  };
  db.students.forEach((st, i) => {
    if (i % 3 === 2 || st.id === identityEmpty) return;
    const complete = i % 3 === 0;
    const foreign = i % 11 === 0;
    const issue = `${2019 + (i % 6)}-0${1 + (i % 8)}-1${i % 9}` as IsoDate;
    let expiry: IsoDate | null =
      `${2031 + (i % 4)}-0${1 + (i % 8)}-1${i % 9}` as IsoDate;
    if (i === 9) expiry = addDays(SEED_TODAY, -20); // expired
    if (i === 12) expiry = addDays(SEED_TODAY, 30); // expiring soon
    if (i === 9) identityScenario.expired = st.id;
    if (i === 12) identityScenario.expiring = st.id;
    if (complete && !identityScenario.complete)
      identityScenario.complete = st.id;
    db.studentIdentity.push({
      id: newId(),
      studentId: st.id,
      nationality: foreign ? "SD" : "SA",
      documentType: foreign ? "passport" : "national_id",
      documentNumber: foreign
        ? `P${100000 + i}`
        : saudiId("1", 10_000_000 + i * 37),
      issueDate: complete || i % 2 === 0 ? issue : null,
      expiryDate: expiry,
      issuePlace: complete ? "الرياض" : null,
      placeOfBirth:
        complete || i % 4 === 1 ? (placesOfBirth[i % 4] ?? null) : null,
      motherFullName: complete
        ? `${rng.pick(femaleNames)} ${rng.pick(maleNames)} ${rng.pick(familyNames)}`
        : null,
      ...base("2026-08-25", affairs.id),
    });
    // Complete records also have a photo (a plain placeholder portrait).
    if (complete) {
      const hue = (i * 47) % 360;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="300"><rect width="240" height="300" fill="hsl(${hue} 35% 82%)"/><circle cx="120" cy="115" r="45" fill="hsl(${hue} 30% 55%)"/><rect x="50" y="180" width="140" height="120" rx="60" fill="hsl(${hue} 30% 55%)"/></svg>`;
      const attachment: Attachment = {
        id: newId(),
        fileName: `${st.studentNumber}.svg`,
        mimeType: "image/svg+xml",
        sizeBytes: svg.length,
        dataUrl: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`,
        ...base("2026-08-25", affairs.id),
      };
      db.attachments.push(attachment);
      st.photoAttachmentId = attachment.id;
    }
  });
  /* Two EXAMPLE platforms. The real field order of the government platforms
     is an open question (§20): the school will provide it. */
  const platformField = (
    source: PlatformSource,
    label: string,
    format: PlatformField["format"],
    required = true,
  ): PlatformField => ({ id: newId(), source, label, format, required });
  const examplePlatform = (name: string, fields: PlatformField[]) => {
    const row: ExternalPlatform = {
      id: newId(),
      name,
      fields,
      archivedAt: null,
      ...base("2026-08-25", owner.id),
    };
    db.externalPlatforms.push(row);
    return row;
  };
  const platformA = examplePlatform("منصة تسجيل الطلاب (مثال)", [
    platformField("documentNumber", "رقم الهوية / الإقامة", "text"),
    platformField("firstName", "الاسم الأول", "text"),
    platformField("fatherName", "اسم الأب", "text"),
    platformField("grandfatherName", "اسم الجد", "text", false),
    platformField("familyName", "اسم العائلة", "text"),
    platformField("birthDate", "تاريخ الميلاد", "date_dmy"),
    platformField("gender", "الجنس", "text"),
    platformField("nationality", "الجنسية", "text"),
    platformField("guardianPhone", "جوال ولي الأمر", "phone_local"),
  ]);
  examplePlatform("منصة الاختبارات (مثال)", [
    platformField("studentNumber", "رقم الطالب", "text"),
    platformField("fullName", "اسم الطالب", "text"),
    platformField("birthDate", "تاريخ الميلاد", "date_iso"),
    platformField("motherFullName", "اسم الأم", "text"),
    platformField("placeOfBirth", "مكان الميلاد", "text"),
  ]);
  // A few already keyed in, so progress is not empty on first load.
  db.students.slice(0, 6).forEach((st, i) => {
    const enr = db.enrollments.find(
      (e) => e.studentId === st.id && e.status === "active",
    );
    if (!enr || i % 3 === 2) return;
    db.externalRegistrations.push({
      id: newId(),
      studentId: st.id,
      academicYearId: enr.academicYearId,
      platformId: platformA.id,
      status: i % 3 === 0 ? "entered" : "needs_fix",
      externalReference: i % 3 === 0 ? `NR-${200000 + i}` : null,
      note: i % 3 === 0 ? null : "رقم الهوية لا يطابق الوثيقة",
      enteredBy: i % 3 === 0 ? affairs.id : null,
      enteredAt: i % 3 === 0 ? at("2026-09-02", 11) : null,
      lockedBy: null,
      lockedAt: null,
      ...base("2026-09-02", affairs.id),
    });
  });
  /* ---------- opening balance, schedules, irregular payments ---------- */

  const openingFamily = must(
    families.find(
      (f) => f.branchId === JED.id && !f.solo && f.children.length >= 2,
    ) ?? families.find((f) => f.branchId === JED.id && !f.solo),
    "opening balance family",
  );
  addOpeningBalance(
    opCtx(accountant.id, "2026-08-25", 9),
    {
      familyAccountId: accountOf(openingFamily).id,
      branchId: JED.id,
      amountMinor: minor(1500),
      description: "رصيد سابق من العام 2025–2026",
    },
    curYear.id,
  );

  type Plan = {
    mode: ScheduleMode;
    count: number;
    interval: number;
    /** on_track: about each line, irregular; behind: much less; full: all at once. */
    habit: "on_track" | "behind" | "full" | "lumps";
    /** Lines paid separately later (the cancelled-receipt story). */
    skipFrom?: IsoDate;
  };
  const overdueFam = familyOf(overdueStudent);
  const paidFam = familyOf(fullyPaidStudent);
  const partialFam = familyOf(partialPaymentStudent);
  const cancelledFam = familyOf(cancelledPaymentStudent);
  const draftFam = familyOf(draftStudent);
  const noScheduleFam = familyOf(scholarshipStudent);
  const fixed = new Map<Family, Plan>([
    [
      threeKids,
      { mode: "installments", count: 5, interval: 1, habit: "on_track" },
    ],
    [
      fourKids,
      { mode: "installments", count: 4, interval: 2, habit: "on_track" },
    ],
    [
      overdueFam,
      { mode: "installments", count: 4, interval: 2, habit: "behind" },
    ],
    [paidFam, { mode: "single", count: 1, interval: 1, habit: "full" }],
    [
      partialFam,
      { mode: "installments", count: 2, interval: 5, habit: "on_track" },
    ],
    [
      cancelledFam,
      {
        mode: "installments",
        count: 5,
        interval: 1,
        habit: "on_track",
        skipFrom: "2026-11-01",
      },
    ],
    [
      draftFam,
      {
        mode: "installments",
        count: 5,
        interval: 1,
        habit: "on_track",
        skipFrom: "2026-12-01",
      },
    ],
    [noScheduleFam, { mode: "none", count: 1, interval: 1, habit: "lumps" }],
    [
      familyOf(staffChildStudent),
      { mode: "single", count: 1, interval: 1, habit: "full" },
    ],
    [
      openingFamily,
      { mode: "installments", count: 4, interval: 2, habit: "on_track" },
    ],
  ]);
  const randomPlan = (): Plan => {
    const mode = rng.pick([
      "single",
      "two",
      "four",
      "five",
      "five",
      "none",
    ] as const);
    const r = rng.next();
    const habit = r < 0.7 ? "on_track" : r < 0.85 ? "behind" : "full";
    if (mode === "none")
      return { mode: "none", count: 1, interval: 1, habit: "lumps" };
    if (mode === "single")
      return { mode: "single", count: 1, interval: 1, habit };
    const count = mode === "two" ? 2 : mode === "four" ? 4 : 5;
    return {
      mode: "installments",
      count,
      interval: count === 2 ? 5 : count === 4 ? 2 : 1,
      habit,
    };
  };
  /** Irregular amounts, rounded to 50 (major). */
  const round50 = (n: number) =>
    Math.max(minor(50), Math.round(n / minor(50)) * minor(50));
  const lastDay = addDays(SEED_TODAY, -1);
  const clampDate = (d: IsoDate) =>
    d < "2026-08-20" ? "2026-08-20" : d > lastDay ? lastDay : d;

  type Planned = { fam: Family; date: IsoDate; amountMinor: number };
  const planned: Planned[] = [];
  for (const fam of families) {
    if (fam.children.length === 0) continue;
    const account = accountOf(fam);
    const cur = currencyOf(
      must(
        db.branches.find((b) => b.id === fam.branchId),
        "branch",
      ),
    );
    const { netMinor } = familyNetPaid(db, account.id, cur);
    if (netMinor <= 0) continue;
    const plan = fixed.get(fam) ?? randomPlan();
    const lines = suggestSchedule(
      netMinor,
      plan.mode,
      plan.count,
      plan.interval,
      "2026-09-01",
    );
    if (lines.length > 0)
      db.paymentSchedules.push({
        id: newId(),
        familyAccountId: account.id,
        academicYearId: curYear.id,
        currency: cur,
        lines,
        ...base("2026-08-25", accountant.id),
      });
    let left = netMinor;
    const add = (date: IsoDate, amount: number) => {
      const a = Math.min(left, amount);
      if (a <= 0) return;
      planned.push({ fam, date: clampDate(date), amountMinor: a });
      left -= a;
    };
    if (plan.habit === "full") {
      add(addDays("2026-08-25", rng.int(0, 6)), netMinor);
    } else if (plan.habit === "lumps") {
      add(addDays("2026-09-01", rng.int(0, 10)), round50(netMinor * 0.3));
      add(addDays("2026-11-01", rng.int(0, 15)), round50(netMinor * 0.25));
    } else {
      // Irregular amounts around the cumulative expected (on track) or far
      // below it (behind, which stops after the first payment).
      let expected = 0;
      for (const line of lines) {
        if (line.dueDate > lastDay) break;
        if (plan.skipFrom && line.dueDate >= plan.skipFrom) break;
        expected += line.amountMinor;
        const factor =
          plan.habit === "behind"
            ? 0.35 + rng.next() * 0.25
            : 0.97 + rng.next() * 0.23;
        const due = expected * factor - (netMinor - left);
        if (due >= minor(50))
          add(addDays(line.dueDate, rng.int(-6, 8)), round50(due));
        if (plan.habit === "behind") break;
      }
    }
  }
  planned.sort((a, b) =>
    a.date === b.date
      ? accountOf(a.fam).id.localeCompare(accountOf(b.fam).id)
      : a.date.localeCompare(b.date),
  );
  planned.forEach((p, i) =>
    pay(p.fam, p.amountMinor, p.date, { minute: i % 60 }),
  );

  // Transfer JED -> RYD effective 2026-10-16: the old charges stay on the family account.
  {
    const old = must(
      db.enrollments.find(
        (e) =>
          e.studentId === transferredStudent && e.academicYearId === curYear.id,
      ),
      "transfer enrollment",
    );
    const c = opCtx(affairs.id, "2026-10-15", 12);
    const before = { ...old };
    old.status = "transferred";
    old.endDate = "2026-10-15";
    old.endReason = "نقل إلى فرع الرياض بطلب ولي الأمر";
    old.updatedAt = c.now;
    const target = sectionAt(RYD, "G4", "أ");
    const next: Enrollment = {
      id: newId(),
      studentId: transferredStudent,
      academicYearId: curYear.id,
      sectionId: target.id,
      branchId: RYD.id,
      status: "active",
      startDate: "2026-10-16",
      endDate: null,
      endReason: null,
      ...base("2026-10-15", affairs.id),
    };
    db.enrollments.push(next);
    writeAudit(c, {
      action: "enrollment.transfer",
      entityType: "enrollment",
      entityId: old.id,
      branchId: JED.id,
      before,
      after: old,
      reason: old.endReason,
    });
  }

  // Withdrawal on 2026-11-01 under keep_full: the remaining stays family debt.
  {
    const enr = must(
      db.enrollments.find(
        (e) =>
          e.studentId === withdrawnStudent && e.academicYearId === curYear.id,
      ),
      "withdraw enrollment",
    );
    const st = must(
      db.students.find((s) => s.id === withdrawnStudent),
      "withdrawn student",
    );
    const c = opCtx(manager.id, "2026-11-01", 9);
    const before = { ...enr };
    enr.status = "withdrawn";
    enr.endDate = "2026-11-01";
    enr.endReason = "انتقال الأسرة إلى مدينة أخرى";
    enr.updatedAt = c.now;
    st.status = "withdrawn";
    st.updatedAt = c.now;
    writeAudit(c, {
      action: "enrollment.withdraw",
      entityType: "enrollment",
      entityId: enr.id,
      branchId: RYD.id,
      before,
      after: { ...enr, withdrawalPolicy: "keep_full", waived: [] },
      reason: enr.endReason,
    });
  }

  // A family with a child in the Riyadh branch (SAR) and one in the
  // international branch (USD): one summary and one schedule per currency.
  const multiFam = mkFamily(RYD, true);
  {
    const placements: [Branch, Section][] = [
      [RYD, sectionAt(RYD, "G4", "ب")],
      [INT, sectionAt(INT, "G3", "أ")],
    ];
    for (const [i, [branch, section]] of placements.entries()) {
      db.studentSequence += 1;
      const st: Student = {
        id: newId(),
        studentNumber: formatStudentNumber(db.studentSequence),
        ...studentName(
          rng.pick(maleNames),
          multiFam.fatherFirst,
          multiFam.familyName,
          db.studentSequence,
        ),
        gender: "male",
        birthDate: i === 0 ? "2016-04-12" : "2018-09-03",
        phone: null,
        photoAttachmentId: null,
        status: "active",
        notes: null,
        ...base("2026-08-18", affairs.id),
      };
      db.students.push(st);
      multiFam.children.push(st.id);
      db.studentGuardians.push({
        id: newId(),
        studentId: st.id,
        guardianId: multiFam.guardian.id,
        relation: "father",
        isPayer: true,
        isPrimaryContact: true,
        ...base("2026-08-18", affairs.id),
      });
      const enr: Enrollment = {
        id: newId(),
        studentId: st.id,
        academicYearId: curYear.id,
        sectionId: section.id,
        branchId: branch.id,
        status: "active",
        startDate: curYear.startDate,
        endDate: null,
        endReason: null,
        ...base("2026-08-18", affairs.id),
      };
      db.enrollments.push(enr);
      for (const [fee, amount] of pricesFor(branch, section.gradeId))
        mkCharge(enr, fee, amount, "2026-08-18");
      const cur = currencyOf(branch);
      const { netMinor } = familyNetPaid(db, accountOf(multiFam).id, cur);
      const lines = suggestSchedule(
        netMinor,
        "installments",
        i === 0 ? 4 : 2,
        i === 0 ? 2 : 5,
        "2026-09-01",
      );
      db.paymentSchedules.push({
        id: newId(),
        familyAccountId: accountOf(multiFam).id,
        academicYearId: curYear.id,
        currency: cur,
        lines,
        ...base("2026-08-25", accountant.id),
      });
      const first = must(lines[0], "first line");
      pay(multiFam, first.amountMinor, "2026-09-03", {
        branchId: branch.id,
        minute: 40 + i,
      });
    }
  }

  const lineOf = (fam: Family, dueDate: IsoDate) =>
    must(
      db.paymentSchedules
        .find((s) => s.familyAccountId === accountOf(fam).id)
        ?.lines.find((l) => l.dueDate === dueDate),
      `schedule line ${dueDate}`,
    ).amountMinor;

  // Wrong transfer reference: approved, cancelled (reversals), then re-issued.
  const wrong = pay(
    cancelledFam,
    lineOf(cancelledFam, "2026-11-01"),
    "2026-11-10",
    {
      method: "bank_transfer",
      reference: "TRX000000",
    },
  );
  cancelPayment(opCtx(accountant.id, "2026-11-10", 13), wrong.id, {
    reason: "رقم مرجع التحويل غير صحيح",
  });
  pay(cancelledFam, lineOf(cancelledFam, "2026-11-01"), "2026-11-11", {
    method: "bank_transfer",
    reference: "TRX448812",
  });
  // Draft left unapproved (no number, no allocation yet).
  const draft = pay(draftFam, lineOf(draftFam, "2026-12-01"), "2026-12-02", {
    approve: false,
    method: "cash",
  });

  /* ---------- expenses & cash day closings (DEC-030) ---------- */

  // Their own generator: amounts and picks here never shift the rest.
  const cashRng = createRng(SEED + 2);
  const categories = new Map(
    DEFAULT_EXPENSE_CATEGORIES.map((name) => {
      const c = { id: newId(), name, ...base("2025-06-01"), archivedAt: null };
      db.expenseCategories.push(c);
      return [name, c] as const;
    }),
  );
  const cat = (name: (typeof DEFAULT_EXPENSE_CATEGORIES)[number]) =>
    must(categories.get(name), name).id;
  // A category used once, then switched off: kept for its expense.
  const fuel = {
    id: newId(),
    name: "وقود الحافلة",
    ...base("2025-06-01"),
    archivedAt: null as IsoDateTime | null,
  };
  db.expenseCategories.push(fuel);

  const EXPENSES: [Id, string, number, number][] = [
    [cat("فواتير وخدمات"), "فاتورة الكهرباء", 300, 900],
    [cat("فواتير وخدمات"), "فاتورة المياه", 80, 220],
    [cat("مواد تموينية"), "مياه شرب وضيافة للمعلمين", 40, 180],
    [cat("مواد تموينية"), "منظفات ومواد نظافة", 60, 250],
    [cat("صيانة"), "إصلاح مكيف الفصل", 150, 600],
    [cat("صيانة"), "سباكة دورات المياه", 100, 400],
    [cat("قرطاسية"), "أوراق طباعة وأحبار", 90, 350],
    [cat("قرطاسية"), "دفاتر وأقلام للمخزن", 50, 200],
    [cat("رواتب"), "أجر يومي لعامل الصيانة", 120, 200],
  ];
  const firstCashDay: IsoDate = "2026-11-01";
  const lastSeedDay = addDays(SEED_TODAY, -1);
  for (const b of BRANCHES) {
    const cashboxId = must(cashboxOf.get(b.id), "cashbox");
    const by = cashierOf(b);
    const spend = (
      date: IsoDate,
      categoryId: Id,
      description: string,
      amountMinor: number,
      method: "cash" | "bank_transfer" = "cash",
    ) =>
      createExpense(opCtx(by, date, 12, cashRng.int(0, 59)), {
        cashboxId,
        categoryId,
        description,
        amountMinor,
        method,
        date,
      });
    if (b === RYD) {
      spend("2026-09-14", fuel.id, "وقود الحافلة — سبتمبر", minor(450));
      fuel.archivedAt = at("2026-10-01", 9);
    }
    for (const month of ["2026-11-01", "2026-12-01"]) {
      spend(
        month,
        cat("إيجار"),
        `إيجار المبنى — ${month.slice(0, 7)}`,
        minor(12000),
        "bank_transfer",
      );
    }
    for (let d = firstCashDay; d <= lastSeedDay; d = addDays(d, 1)) {
      if (!isSchoolDay(d) || !cashRng.chance(0.5)) continue;
      const [categoryId, description, lo, hi] = cashRng.pick(EXPENSES);
      spend(
        d,
        categoryId,
        description,
        minor(cashRng.int(lo / 10, hi / 10) * 10),
        cashRng.chance(0.15) ? "bank_transfer" : "cash",
      );
    }
    // The last seeded day always has one, so «صندوق اليوم» looks alive.
    spend(
      lastSeedDay,
      cat("مواد تموينية"),
      "مياه شرب وضيافة للمعلمين",
      minor(85),
    );
  }
  {
    // Recorded twice by mistake, cancelled the same day before closing.
    const box = must(cashboxOf.get(RYD.id), "cashbox");
    const twice = createExpense(opCtx(accountant.id, "2026-11-18", 11), {
      cashboxId: box,
      categoryId: cat("قرطاسية"),
      description: "أوراق طباعة وأحبار",
      amountMinor: minor(240),
      method: "cash",
      date: "2026-11-18",
    });
    cancelExpense(opCtx(accountant.id, "2026-11-18", 14), twice.id, {
      reason: "سُجّل مرتين",
    });
  }

  // Every day with cash is closed in order up to two days before
  // SEED_TODAY; the last seeded day stays open (the home alert shows it).
  // Thursdays hand the drawer over, keeping a float; a few days are off.
  const FLOAT = minor(3000);
  const off = new Map<IsoDate, [number, string]>([
    ["2026-11-11", [-minor(50), "عجز 50 — ورقة لم تُسجَّل، قيد المتابعة"]],
    ["2026-11-24", [minor(20), "زيادة 20 — باقي لم يأخذه ولي أمر"]],
  ]);
  const closeUpTo = addDays(SEED_TODAY, -2);
  for (const b of BRANCHES) {
    const box = must(
      db.cashboxes.find((c) => c.branchId === b.id),
      "box",
    );
    const closer = b === RYD ? financeAffairs.id : cashierOf(b);
    for (const d of daysToClose(
      closeUpTo,
      movementsOf(db, box.id),
      closingsOf(db, box.id),
    )) {
      const expected = summaryOf(db, box, d).expectedMinor;
      const [diff, note] = (b === RYD && off.get(d)) || [0, null];
      const counted = Math.max(0, expected + diff);
      const thursday = new Date(`${d}T00:00:00Z`).getUTCDay() === 4;
      const close = (countedMinor: number, notes: string | null) =>
        closeCashDay(opCtx(closer, d, 18), {
          cashboxId: box.id,
          date: d,
          countedMinor,
          handedOverMinor: thursday ? Math.max(0, countedMinor - FLOAT) : 0,
          notes: notes ?? (countedMinor !== expected ? "فرق في العد" : null),
        });
      if (b === RYD && d === "2026-11-26") {
        // Closed with a typo, reopened by the accountant, closed again.
        const wrong = close(counted + minor(1000), "زيادة 1000");
        reopenCashDay(opCtx(accountant.id, d, 19), wrong.id, {
          reason: "خطأ في كتابة المبلغ المعدود",
        });
      }
      close(counted, note);
    }
  }

  /* ---------- attendance: last three school weeks ---------- */

  for (let d: IsoDate = "2026-11-15"; d <= "2026-12-03"; d = addDays(d, 1)) {
    if (!isSchoolDay(d)) continue;
    for (const s of sections) {
      const enrolled = db.enrollments.filter(
        (e) => e.sectionId === s.id && isEnrolledOn(e, d),
      );
      if (enrolled.length === 0) continue;
      const takenBy =
        teacher.employeeId === s.homeroomEmployeeId
          ? teacher.id
          : s.branchId === JED.id
            ? affairs.id
            : manager.id;
      const sessionId = newId();
      db.attendanceSessions.push({
        id: sessionId,
        sectionId: s.id,
        branchId: s.branchId,
        academicYearId: curYear.id,
        date: d,
        period: 0,
        takenBy,
        takenAt: at(d, 7, 30),
        updatedBy: null,
        updatedAt: null,
      });
      for (const e of enrolled) {
        const r = rng.next();
        db.attendanceRecords.push({
          id: newId(),
          sessionId,
          enrollmentId: e.id,
          studentId: e.studentId,
          status:
            r < 0.9
              ? "present"
              : r < 0.94
                ? "late"
                : r < 0.98
                  ? "absent"
                  : "excused",
          note: null,
          editReason: null,
        });
      }
    }
  }

  // Registered this month with no fees yet: the bulk "apply the price list"
  // action and the fees step have someone to work on.
  for (const [i, branch] of [RYD, JED, INT].entries()) {
    const section = must(
      db.sections.find(
        (x) => x.branchId === branch.id && x.academicYearId === curYear.id,
      ),
      `a section in ${branch.code}`,
    );
    const peer = db.students.find((x) =>
      db.enrollments.some(
        (e) =>
          e.studentId === x.id &&
          e.sectionId === section.id &&
          e.status === "active",
      ),
    );
    const fam = mkFamily(branch, true);
    const created: IsoDate = `2026-12-0${i + 1}`;
    db.studentSequence += 1;
    const st: Student = {
      id: newId(),
      studentNumber: formatStudentNumber(db.studentSequence),
      ...studentName(
        rng.pick(peer?.gender === "female" ? femaleNames : maleNames),
        fam.fatherFirst,
        fam.familyName,
        db.studentSequence,
      ),
      gender: peer?.gender ?? "male",
      birthDate: `2019-${pad(i + 3)}-1${i}`,
      phone: null,
      photoAttachmentId: null,
      status: "active",
      notes: null,
      ...base(created, affairs.id),
    };
    db.students.push(st);
    fam.children.push(st.id);
    db.studentGuardians.push({
      id: newId(),
      studentId: st.id,
      guardianId: fam.guardian.id,
      relation: "father",
      isPayer: true,
      isPrimaryContact: true,
      ...base(created, affairs.id),
    });
    ensureFamilyAccount(opCtx(affairs.id, created), fam.guardian.id);
    db.enrollments.push({
      id: newId(),
      studentId: st.id,
      academicYearId: curYear.id,
      sectionId: section.id,
      branchId: branch.id,
      status: "active",
      startDate: created,
      endDate: null,
      endReason: null,
      ...base(created, affairs.id),
    });
    writeAudit(opCtx(affairs.id, created, 11, i), {
      action: "student.register",
      entityType: "student",
      entityId: st.id,
      branchId: branch.id,
      after: st,
    });
  }

  return {
    db,
    users: {
      owner: owner.id,
      branchManager: manager.id,
      accountant: accountant.id,
      studentAffairs: affairs.id,
      financeAffairs: financeAffairs.id,
      teacher: teacher.id,
    },
    scenarios: {
      branches: { riyadh: RYD.id, jeddah: JED.id, international: INT.id },
      previousYear: prevYear.id,
      currentYear: curYear.id,
      guardianWithThreeChildren: threeKids.guardian.id,
      families: {
        threeKids: accountOf(threeKids).id,
        fourKids: accountOf(fourKids).id,
        overdue: accountOf(overdueFam).id,
        paid: accountOf(paidFam).id,
        openingBalance: accountOf(openingFamily).id,
        noSchedule: accountOf(noScheduleFam).id,
        multiCurrency: accountOf(multiFam).id,
      },
      sensitiveStudent,
      identity: identityScenario,
      withdrawnStudent,
      transferredStudent,
      overdueStudent,
      scholarshipStudent,
      staffChildStudent,
      partialPaymentStudent,
      fullyPaidStudent,
      cancelledPayment: wrong.id,
      cancelledPaymentStudent,
      draftPayment: draft.id,
    },
  };
}
