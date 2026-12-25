/**
 * The preview school (DEC-032): the data the shared link opens on. One
 * school with ONE branch («الرئيسي»), Sudanese families of different sizes,
 * the discounts a school like this gives (siblings, staff children, a
 * scholarship), payments by every route, the canteen and a few
 * expenses. Built from "today" instead of a fixed date, so a link opened in
 * any month still shows this month's dues and last week's cash.
 *
 * It never touches the test seed (`seed.ts`): tests keep their own school.
 * Money goes through the same ops the services use, so receipts, balances,
 * numbers and audit rows stay consistent.
 */
import type {
  Charge,
  ChargeAdjustment,
  DiscountPreset,
  Enrollment,
  FeeItem,
  Guardian,
  Id,
  IsoDate,
  IsoDateTime,
  PaymentMethod,
  ScheduleMode,
  Section,
  Student,
  User,
} from "@/shared/schemas";
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_FINANCE_POLICY,
  DEFAULT_ATTENDANCE_POLICY,
  DEFAULT_MESSAGE_TEMPLATES,
} from "@/shared/schemas";
import { SAUDI_STRUCTURE } from "@/shared/academicTemplate";
import { today as todayIn } from "@/shared/dates";
import {
  addMonths,
  percentOf,
  siblingOrder,
  suggestSchedule,
} from "@/shared/finance";
import { defaultEnabledModules } from "@/shared/modules";
import { deriveFullName } from "@/shared/names";
import { createRng } from "./rng";
import { addDays, demoCurrencies, emptyTables, seedRoles } from "./seed";
import type { MockDb, OpContext } from "./types";
import { attendanceDateProblem } from "@/shared/attendance";
import { canteenWeekOf, isCanteenDay } from "@/shared/canteen";
import { isEnrolledOn } from "./ops/queries";
import { createCanteenPurchase, createCanteenRevenue } from "./ops/canteen";
import { monthDue } from "@/shared/monthCollection";
import { writeAudit } from "./ops/audit";
import {
  addOpeningBalance,
  ensureFamilyAccount,
  familyNetPaid,
} from "./ops/family";
import { cancelPayment, createPayment } from "./ops/payments";
import {
  createExpense,
} from "./ops/cash";
import { formatStudentNumber } from "./ops/students";

const DEMO_SEED = 20270117;
const ZONE = "Asia/Riyadh";

export type DemoUsers = {
  owner: Id;
  branchManager: Id;
  accountant: Id;
  studentAffairs: Id;
  /** المسؤول المالي وشؤون الطلاب: the one person doing the daily work. */
  financeAffairs: Id;
  generalManager: Id;
  teacher: Id;
};

export type DemoScenarios = {
  branchId: Id;
  yearId: Id;
  /** The "today" the data was built for. */
  today: IsoDate;
  /** Family accounts of the stories the preview tells. */
  families: {
    /** Five children, sibling discounts on all but the eldest. */
    big: Id;
    /** Three children; the third's sibling discount is NOT applied yet. */
    siblingEligible: Id;
    staffChild: Id;
    scholarship: Id;
    /** Behind its payment dates. */
    overdue: Id;
    /** Paid the year in one payment. */
    paidFull: Id;
    openingBalance: Id;
    /** Has fees but no payment dates. */
    noSchedule: Id;
    /** A receipt cancelled for a wrong reference and issued again. */
    cancelledReceipt: Id;
    /** Registered in the last days with a first payment. */
    newThisWeek: Id;
    /** Registered, nothing paid, no dates yet. */
    newUnpaid: Id;
  };
  withdrawnStudent: Id;
};

export type DemoSeed = {
  db: MockDb;
  users: DemoUsers;
  scenarios: DemoScenarios;
};

const maleNames = [
  "محمد",
  "أحمد",
  "الطيب",
  "الفاتح",
  "معتصم",
  "مازن",
  "عثمان",
  "بشير",
  "حمزة",
  "يوسف",
  "إسماعيل",
  "مجدي",
  "صلاح",
  "عمار",
  "ياسر",
  "محجوب",
  "التجاني",
  "عبدالرحمن",
  "مصطفى",
  "إبراهيم",
  "الصادق",
  "هاشم",
  "خالد",
  "أسامة",
  "طارق",
  "عبدالله",
  "حاتم",
  "أنس",
  "زياد",
  "قصي",
] as const;
const femaleNames = [
  "آمنة",
  "سلمى",
  "رحاب",
  "إخلاص",
  "تسنيم",
  "مروة",
  "رهف",
  "نسيبة",
  "هديل",
  "ميسون",
  "فاطمة",
  "سارة",
  "رقية",
  "ليلى",
  "عفاف",
  "سعاد",
  "منى",
  "هبة",
  "زينب",
  "أسماء",
  "خلود",
  "رؤى",
  "مريم",
  "ريان",
] as const;
const familyNames = [
  "الحاج",
  "العوض",
  "بابكر",
  "الأمين",
  "إدريس",
  "الطاهر",
  "عثمان",
  "الشيخ",
  "مصطفى",
  "النور",
  "حسب الله",
  "الجعلي",
  "أبوبكر",
  "دفع الله",
  "الخليفة",
  "عبدالقادر",
  "أحمدين",
  "الزين",
] as const;

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
const minor = (major: number) => Math.round(major * 100);
const at = (date: IsoDate, h = 10, m = 0): IsoDateTime =>
  `${date}T${pad(h)}:${pad(m)}:00+03:00`;
/** Sunday..Thursday is the school week. */
const isSchoolDay = (d: IsoDate) => new Date(`${d}T00:00:00Z`).getUTCDay() <= 4;
const must = <T>(v: T | undefined | null, what: string): T => {
  if (v === undefined || v === null) throw new Error(`demo seed: ${what}`);
  return v;
};

type FamilyPlan = {
  mode: ScheduleMode;
  count: number;
  interval: number;
  habit: "on_track" | "behind" | "full" | "lumps" | "none";
  /** Lines due from this date on were not paid (the story needs them open). */
  skipFrom?: IsoDate;
};

type FamilySpec = {
  kids: number;
  tag?: keyof DemoScenarios["families"] | "withdrawn" | "new";
  plan: FamilyPlan;
  mother?: boolean;
};

/** One entry per family: sizes 1 to 5, and the stories the preview shows. */
const FAMILIES: FamilySpec[] = [
  {
    kids: 5,
    tag: "big",
    plan: { mode: "installments", count: 5, interval: 1, habit: "on_track" },
    mother: true,
  },
  {
    kids: 3,
    tag: "siblingEligible",
    plan: { mode: "installments", count: 4, interval: 2, habit: "on_track" },
    mother: true,
  },
  {
    kids: 4,
    plan: { mode: "installments", count: 5, interval: 1, habit: "on_track" },
  },
  {
    kids: 3,
    plan: { mode: "installments", count: 5, interval: 1, habit: "behind" },
  },
  {
    kids: 3,
    plan: { mode: "installments", count: 4, interval: 2, habit: "on_track" },
  },
  {
    kids: 2,
    tag: "overdue",
    plan: { mode: "installments", count: 4, interval: 2, habit: "behind" },
  },
  {
    kids: 2,
    plan: { mode: "installments", count: 5, interval: 1, habit: "on_track" },
    mother: true,
  },
  {
    kids: 2,
    plan: { mode: "installments", count: 5, interval: 1, habit: "behind" },
  },
  {
    kids: 2,
    plan: { mode: "installments", count: 2, interval: 5, habit: "on_track" },
  },
  { kids: 2, plan: { mode: "single", count: 1, interval: 1, habit: "full" } },
  {
    kids: 2,
    tag: "withdrawn",
    plan: { mode: "installments", count: 5, interval: 1, habit: "on_track" },
  },
  {
    kids: 2,
    plan: { mode: "installments", count: 4, interval: 2, habit: "on_track" },
  },
  {
    kids: 1,
    tag: "staffChild",
    plan: { mode: "single", count: 1, interval: 1, habit: "full" },
  },
  {
    kids: 1,
    tag: "scholarship",
    plan: { mode: "none", count: 1, interval: 1, habit: "lumps" },
  },
  {
    kids: 1,
    tag: "paidFull",
    plan: { mode: "single", count: 1, interval: 1, habit: "full" },
  },
  {
    kids: 1,
    tag: "openingBalance",
    plan: { mode: "installments", count: 4, interval: 2, habit: "on_track" },
  },
  {
    kids: 1,
    tag: "noSchedule",
    plan: { mode: "none", count: 1, interval: 1, habit: "lumps" },
  },
  {
    kids: 1,
    tag: "cancelledReceipt",
    plan: { mode: "installments", count: 5, interval: 1, habit: "on_track" },
  },
  {
    kids: 1,
    plan: { mode: "installments", count: 5, interval: 1, habit: "on_track" },
  },
  {
    kids: 1,
    plan: { mode: "installments", count: 5, interval: 1, habit: "behind" },
  },
  {
    kids: 1,
    plan: { mode: "installments", count: 4, interval: 2, habit: "on_track" },
  },
  {
    kids: 1,
    plan: { mode: "installments", count: 2, interval: 5, habit: "on_track" },
  },
  {
    kids: 1,
    plan: { mode: "installments", count: 5, interval: 1, habit: "behind" },
  },
  { kids: 1, plan: { mode: "single", count: 1, interval: 1, habit: "full" } },
  {
    kids: 1,
    plan: { mode: "installments", count: 5, interval: 1, habit: "on_track" },
  },
  {
    kids: 1,
    tag: "newThisWeek",
    plan: { mode: "installments", count: 5, interval: 1, habit: "none" },
  },
  {
    kids: 1,
    tag: "newUnpaid",
    plan: { mode: "none", count: 1, interval: 1, habit: "none" },
  },
];

/** Sections of the current year: grade code -> section names. */
const SECTION_PLAN: [string, string[]][] = [
  ["G2", ["أ"]],
  ["G3", ["أ", "ب"]],
  ["G4", ["أ"]],
  ["G5", ["أ", "ب"]],
  ["G6", ["أ"]],
  ["G7", ["أ"]],
  ["G8", ["أ"]],
  ["G9", ["أ"]],
  ["G10", ["أ"]],
];

/** Yearly prices in major units by stage. */
const TUITION: Record<string, number> = { KG: 4500, P: 6000, M: 7500, S: 9000 };
const REGISTRATION = 500;
const BOOKS = 400;
const STAGE_KEYS = ["KG", "P", "M", "S"] as const;

export function buildDemoSeed(today: IsoDate = todayIn(ZONE)): DemoSeed {
  const rng = createRng(DEMO_SEED);
  const newId = () => rng.uuid();
  const tokenRng = createRng(DEMO_SEED + 1);
  const roleRng = createRng(DEMO_SEED + 3);
  const cashRng = createRng(DEMO_SEED + 2);
  const ownerId = newId();

  /* ---------- time ---------- */

  const [ty = 0, tm = 1] = today.split("-").map(Number);
  const startYear = tm >= 8 ? ty : ty - 1;
  const yearStart: IsoDate = `${startYear}-08-30`;
  const yearEnd: IsoDate = `${startYear + 1}-06-10`;
  const yesterday = addDays(today, -1);
  const schoolStart: IsoDate = `${startYear}-05-20`;
  // The last three school days before today: the only days with cash, so the
  // closings can be told apart (the first two closed, the last one open).
  const cashDays: IsoDate[] = [];
  for (let d = yesterday; cashDays.length < 3; d = addDays(d, -1))
    if (isSchoolDay(d)) cashDays.unshift(d);
  const [day1, day2, day3] = cashDays as [IsoDate, IsoDate, IsoDate];

  const base = (date: IsoDate, by: Id = ownerId) => ({
    createdAt: at(date, 9),
    updatedAt: at(date, 9),
    createdBy: by,
  });

  const db: MockDb = {
    school: {
      id: newId(),
      name: "مدرسة النيلين الأهلية",
      logoAttachmentId: null,
      phone: "+966114567890",
      email: "info@nilein-school.example",
      address: "الرياض، حي السلي",
      taxNumber: null,
      commercialRegister: null,
      receiptFooter: "جزاكم الله خيراً على ثقتكم",
      referenceCurrency: "SAR",
      timezone: ZONE,
      defaultCountryCode: "966",
      country: "SA",
      enabledModules: defaultEnabledModules(),
      financePolicy: structuredClone(DEFAULT_FINANCE_POLICY),
      receiptPaperSize: "a4",
      messageTemplates: structuredClone(DEFAULT_MESSAGE_TEMPLATES),
      attendancePolicy: structuredClone(DEFAULT_ATTENDANCE_POLICY),
      ...base(schoolStart),
    },
    currencies: demoCurrencies(),
    ...emptyTables(),
  };
  const opCtx = (actorId: Id, date: IsoDate, h = 10, m = 0): OpContext => ({
    db,
    actorId,
    now: at(date, h, m),
    today: date,
    newId,
    newToken: () => tokenRng.uuid().replace(/-/g, ""),
  });

  /* ---------- the branch, the year, the structure ---------- */

  const branch = {
    id: newId(),
    code: "MAIN",
    name: "الرئيسي",
    address: "الرياض، حي السلي",
    phone: null,
    managerEmployeeId: null,
    status: "active" as const,
    genderPolicy: "mixed" as const,
    operatingCurrency: null,
    timezone: null,
    defaultCountryCode: null,
    country: null,
    ...base(schoolStart),
    archivedAt: null,
  };
  db.branches.push(branch);
  db.branchCurrencySettings.push({
    id: newId(),
    branchId: branch.id,
    currency: "SAR",
    acceptsPayments: true,
    acceptsExpenses: true,
    ...base(schoolStart),
  });
  const box = {
    id: newId(),
    branchId: branch.id,
    name: "صندوق المدرسة",
    currency: "SAR",
    methods: [
      "cash",
      "bank_transfer",
      "card",
      "payroll_deduction",
    ] as PaymentMethod[],
    ...base(schoolStart),
    archivedAt: null,
  };
  db.cashboxes.push(box);

  const year = {
    id: newId(),
    name: `${startYear}–${startYear + 1}`,
    startDate: yearStart,
    endDate: yearEnd,
    isCurrent: true,
    ...base(schoolStart),
    archivedAt: null,
  };
  db.academicYears.push(year);
  const mid = addDays(yearStart, 140);
  db.terms.push(
    {
      id: newId(),
      academicYearId: year.id,
      name: "الفصل الدراسي الأول",
      order: 1,
      startDate: yearStart,
      endDate: mid,
      ...base(schoolStart),
    },
    {
      id: newId(),
      academicYearId: year.id,
      name: "الفصل الدراسي الثاني",
      order: 2,
      startDate: addDays(mid, 10),
      endDate: yearEnd,
      ...base(schoolStart),
    },
  );

  const gradeByCode = new Map<string, MockDb["grades"][number]>();
  const stageOfGrade = new Map<Id, string>();
  let order = 0;
  SAUDI_STRUCTURE.forEach((s, si) => {
    const stageId = newId();
    db.stages.push({
      id: stageId,
      name: s.name,
      order: si + 1,
      ...base(schoolStart),
      archivedAt: null,
    });
    for (const name of s.grades) {
      order += 1;
      const g = {
        id: newId(),
        stageId,
        name,
        order,
        ...base(schoolStart),
        archivedAt: null,
      };
      db.grades.push(g);
      gradeByCode.set(`G${order}`, g);
      stageOfGrade.set(g.id, STAGE_KEYS[si] ?? "S");
    }
  });
  const sections = new Map<string, Section[]>();
  for (const [code, names] of SECTION_PLAN) {
    const g = must(gradeByCode.get(code), code);
    const list: Section[] = names.map((name, i) => {
      const s: Section = {
        id: newId(),
        branchId: branch.id,
        academicYearId: year.id,
        gradeId: g.id,
        name,
        capacity: 30,
        gender: "mixed",
        homeroomEmployeeId: null,
        room: `${g.order}0${i + 1}`,
        ...base(schoolStart),
        archivedAt: null,
      };
      db.sections.push(s);
      return s;
    });
    sections.set(code, list);
  }

  /* ---------- fees, prices, discounts ---------- */

  const mkFee = (name: string, kind: FeeItem["kind"]): FeeItem => {
    const f: FeeItem = {
      id: newId(),
      name,
      kind,
      ...base(schoolStart),
      archivedAt: null,
    };
    db.feeItems.push(f);
    return f;
  };
  const feeRegistration = mkFee("رسوم التسجيل", "registration");
  const feeTuition = mkFee("الرسوم الدراسية", "tuition");
  const feeBooks = mkFee("الكتب", "books");
  mkFee("الزي المدرسي", "uniform");

  const pricesFor = (gradeId: Id): [FeeItem, number][] => {
    const stage = must(stageOfGrade.get(gradeId), "stage");
    const out: [FeeItem, number][] = [
      [feeRegistration, minor(REGISTRATION)],
      [feeTuition, minor(must(TUITION[stage], stage))],
    ];
    if (stage === "P") out.push([feeBooks, minor(BOOKS)]);
    return out;
  };
  for (const g of gradeByCode.values()) {
    if (!SECTION_PLAN.some(([code]) => gradeByCode.get(code) === g)) continue;
    for (const [fee, amountMinor] of pricesFor(g.id))
      db.priceListEntries.push({
        id: newId(),
        academicYearId: year.id,
        branchId: branch.id,
        gradeId: g.id,
        feeItemId: fee.id,
        amountMinor,
        currency: "SAR",
        ...base(schoolStart),
      });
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
      ...base(schoolStart),
      archivedAt: null,
    };
    db.discountPresets.push(p);
    return p;
  };
  const presetSecond = mkPreset("خصم الأخ الثاني 10%", "sibling", 10, 2);
  const presetThird = mkPreset("خصم الأخ الثالث فأكثر 15%", "sibling", 15, 3);
  const presetStaff = mkPreset("أبناء الموظفين 50%", "staff_child", 50, null);
  const presetMerit = mkPreset("منحة تفوق 50%", "scholarship", 50, null);

  for (const name of DEFAULT_EXPENSE_CATEGORIES)
    db.expenseCategories.push({
      id: newId(),
      name,
      ...base(schoolStart),
      archivedAt: null,
    });
  const cat = (name: (typeof DEFAULT_EXPENSE_CATEGORIES)[number]) =>
    must(
      db.expenseCategories.find((c) => c.name === name),
      name,
    ).id;

  /* ---------- people who use the system ---------- */

  const roleByKey = seedRoles(db, () => roleRng.uuid(), base(schoolStart));
  const mkUser = (id: Id, fullName: string, email: string): User => {
    const u: User = {
      id,
      fullName,
      email,
      phone: null,
      employeeId: null,
      isActive: true,
      lastLoginAt: null,
      ...base(schoolStart),
    };
    db.users.push(u);
    return u;
  };
  const assign = (
    userId: Id,
    roleKey: string,
    scopeType: "school" | "branch",
  ) =>
    db.userRoles.push({
      id: newId(),
      userId,
      roleId: must(roleByKey.get(roleKey), roleKey).id,
      scopeType,
      scopeId: scopeType === "school" ? null : branch.id,
      ...base(schoolStart),
    });
  const owner = mkUser(ownerId, "مصطفى الطيب", "owner@tabshora.example");
  assign(owner.id, "owner", "school");
  const accountant = mkUser(
    newId(),
    "الفاتح عبدالقادر",
    "accountant@tabshora.example",
  );
  assign(accountant.id, "accountant", "branch");
  const financeAffairs = mkUser(
    newId(),
    "رحاب محمد النور",
    "finance.affairs@tabshora.example",
  );
  assign(financeAffairs.id, "finance_affairs", "branch");
  const affairs = mkUser(newId(), "هدى بشير", "affairs@tabshora.example");
  assign(affairs.id, "student_affairs", "branch");
  const manager = mkUser(newId(), "عثمان حسب الله", "manager@tabshora.example");
  assign(manager.id, "branch_manager", "branch");

  /* ---------- families, students, fees ---------- */

  type Family = {
    spec: FamilySpec;
    guardian: Guardian;
    mother: Guardian | null;
    first: string;
    grand: string;
    familyName: string;
    kids: Id[];
  };
  const families: Family[] = [];
  const mkGuardian = (fullName: string, date: IsoDate): Guardian => {
    const g: Guardian = {
      id: newId(),
      fullName,
      phone: `+9665${rng.int(10000000, 99999999)}`,
      altPhone: null,
      email: null,
      address: null,
      preferredContact: "whatsapp",
      ...base(date, financeAffairs.id),
    };
    db.guardians.push(g);
    return g;
  };

  const registeredOn = (spec: FamilySpec, index: number): IsoDate => {
    if (spec.tag === "newThisWeek") return addDays(today, -3);
    if (spec.tag === "newUnpaid") return addDays(today, -1);
    // Most families registered in the weeks before the year started.
    return addDays(yearStart, -rng.int(5, 40) - (index % 3));
  };

  const usedFirst = new Set<string>();
  const studentRows: {
    student: Student;
    family: Family;
    enrollment: Enrollment;
  }[] = [];
  families.length = 0;
  FAMILIES.forEach((spec, fi) => {
    const first = rng.pick(maleNames);
    const grand = rng.pick(maleNames);
    const familyName = rng.pick(familyNames);
    const regDate = registeredOn(spec, fi);
    const fam: Family = {
      spec,
      guardian: mkGuardian(`${first} ${grand} ${familyName}`, regDate),
      mother: spec.mother
        ? mkGuardian(
            `${rng.pick(femaleNames)} ${rng.pick(maleNames)} ${rng.pick(familyNames)}`,
            regDate,
          )
        : null,
      first,
      grand,
      familyName,
      kids: [],
    };
    families.push(fam);
    // The eldest first; the others one to three grades below.
    let gradeNo = rng.int(spec.kids > 2 ? 6 : 3, 10);
    for (let k = 0; k < spec.kids; k += 1) {
      const code = `G${Math.max(2, Math.min(10, gradeNo))}`;
      gradeNo -= rng.int(1, 2);
      const list = must(sections.get(code), `section ${code}`);
      const section = must(list[(fi + k) % list.length], "section");
      const male = rng.chance(0.5);
      let name = rng.pick(male ? maleNames : femaleNames);
      while (usedFirst.has(`${fam.guardian.id}:${name}`))
        name = rng.pick(male ? maleNames : femaleNames);
      usedFirst.add(`${fam.guardian.id}:${name}`);
      db.studentSequence += 1;
      const g = must(
        db.grades.find((x) => x.id === section.gradeId),
        "grade",
      );
      const parts = {
        firstName: name,
        fatherName: first,
        grandfatherName: grand,
        familyName,
      };
      const student: Student = {
        id: newId(),
        studentNumber: formatStudentNumber(db.studentSequence),
        ...parts,
        fullName: deriveFullName(parts),
        gender: male ? "male" : "female",
        birthDate: `${startYear - 3 - g.order}-${pad(rng.int(1, 12))}-${pad(rng.int(1, 28))}`,
        phone: null,
        photoAttachmentId: null,
        status: "active",
        notes: null,
        ...base(regDate, financeAffairs.id),
      };
      db.students.push(student);
      fam.kids.push(student.id);
      db.studentGuardians.push({
        id: newId(),
        studentId: student.id,
        guardianId: fam.guardian.id,
        relation: "father",
        isPayer: true,
        isPrimaryContact: true,
        ...base(regDate, financeAffairs.id),
      });
      if (fam.mother)
        db.studentGuardians.push({
          id: newId(),
          studentId: student.id,
          guardianId: fam.mother.id,
          relation: "mother",
          isPayer: false,
          isPrimaryContact: false,
          ...base(regDate, financeAffairs.id),
        });
      const enrollment: Enrollment = {
        id: newId(),
        studentId: student.id,
        academicYearId: year.id,
        sectionId: section.id,
        branchId: branch.id,
        status: "active",
        startDate: regDate > yearStart ? regDate : yearStart,
        endDate: null,
        endReason: null,
        ...base(regDate, financeAffairs.id),
      };
      db.enrollments.push(enrollment);
      studentRows.push({ student, family: fam, enrollment });
      writeAudit(opCtx(financeAffairs.id, regDate, 11, k), {
        action: "student.register",
        entityType: "student",
        entityId: student.id,
        branchId: branch.id,
        after: student,
      });
    }
    ensureFamilyAccount(opCtx(financeAffairs.id, regDate), fam.guardian.id);
  });

  const accountOf = (fam: Family) =>
    must(
      db.familyAccounts.find((a) => a.guardianId === fam.guardian.id),
      "family account",
    );

  // The yearly fees of every child.
  for (const row of studentRows) {
    const chargedOn = row.student.createdAt.slice(0, 10) as IsoDate;
    const gradeId = must(
      db.sections.find((s) => s.id === row.enrollment.sectionId),
      "section",
    ).gradeId;
    for (const [fee, amountMinor] of pricesFor(gradeId)) {
      const c: Charge = {
        id: newId(),
        familyAccountId: accountOf(row.family).id,
        studentId: row.student.id,
        enrollmentId: row.enrollment.id,
        academicYearId: year.id,
        branchId: branch.id,
        feeItemId: fee.id,
        kind: "fee",
        description: fee.name,
        amountMinor,
        currency: "SAR",
        chargedOn,
        lifecycle: "active",
        cancelReason: null,
        cancelledBy: null,
        cancelledAt: null,
        ...base(chargedOn, financeAffairs.id),
      };
      db.charges.push(c);
    }
  }

  /* ---------- discounts ---------- */

  const tuitionOf = (studentId: Id) =>
    must(
      db.charges.find(
        (c) => c.studentId === studentId && c.feeItemId === feeTuition.id,
      ),
      "tuition",
    );
  const grant = (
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
      reversesAdjustmentId: null,
      createdBy: accountant.id,
      createdAt: at(date),
      approvedBy: accountant.id,
    };
    db.chargeAdjustments.push(row);
  };
  /** The default policy's order: first enrollment, then student number. */
  const bySiblingOrder = (ids: Id[]) => {
    const ranks = ids.map((id) => {
      const st = must(
        db.students.find((s) => s.id === id),
        "student",
      );
      return {
        studentId: id,
        studentNumber: st.studentNumber,
        birthDate: st.birthDate,
        firstEnrolledOn: st.createdAt.slice(0, 10),
      };
    });
    const by = db.school.financePolicy.siblingOrderBy;
    return [...ids].sort(
      (a, b) => siblingOrder(ranks, a, by) - siblingOrder(ranks, b, by),
    );
  };
  const tagged = (tag: FamilySpec["tag"]) =>
    must(
      families.find((f) => f.spec.tag === tag),
      `family ${String(tag)}`,
    );
  const eligibleFamily = tagged("siblingEligible");
  for (const fam of families) {
    if (fam.kids.length < 2) continue;
    bySiblingOrder(fam.kids).forEach((kid, i) => {
      if (i === 0) return;
      // One family is left eligible but not granted: the alert and the
      // suggestion at registration have something to show.
      if (fam === eligibleFamily && i >= 2) return;
      grant(
        tuitionOf(kid),
        i === 1 ? presetSecond : presetThird,
        "خصم إخوة",
        addDays(yearStart, -10),
      );
    });
  }
  const staffFam = tagged("staffChild");
  grant(
    tuitionOf(must(staffFam.kids[0], "kid")),
    presetStaff,
    "ابن معلمة في المدرسة",
    addDays(yearStart, -10),
  );
  const meritFam = tagged("scholarship");
  grant(
    tuitionOf(must(meritFam.kids[0], "kid")),
    presetMerit,
    "منحة تفوق دراسي",
    addDays(yearStart, -10),
  );

  /* ---------- opening balance, schedules ---------- */

  const openingFam = tagged("openingBalance");
  addOpeningBalance(
    opCtx(accountant.id, addDays(yearStart, -9), 9),
    {
      familyAccountId: accountOf(openingFam).id,
      branchId: branch.id,
      amountMinor: minor(1200),
      description: `رصيد سابق من العام ${startYear - 1}–${startYear}`,
    },
    year.id,
  );

  const planned: { fam: Family; date: IsoDate; amountMinor: number }[] = [];
  const firstPay: IsoDate = addDays(yearStart, -9);
  const clampDate = (d: IsoDate) =>
    d < firstPay ? firstPay : d > yesterday ? yesterday : d;
  const round50 = (n: number) =>
    Math.max(minor(50), Math.round(n / minor(50)) * minor(50));
  for (const fam of families) {
    const account = accountOf(fam);
    const { netMinor } = familyNetPaid(db, account.id, "SAR");
    if (netMinor <= 0) continue;
    const plan: FamilyPlan = { ...fam.spec.plan };
    const regDate = fam.guardian.createdAt.slice(0, 10) as IsoDate;
    const recent = regDate >= addDays(today, -10);
    const scheduleStart: IsoDate = recent
      ? addDays(today, 7)
      : `${startYear}-09-01`;
    const lines = suggestSchedule(
      netMinor,
      plan.mode,
      plan.count,
      plan.interval,
      scheduleStart,
    );
    if (lines.length > 0)
      db.paymentSchedules.push({
        id: newId(),
        familyAccountId: account.id,
        academicYearId: year.id,
        currency: "SAR",
        lines,
        ...base(regDate, accountant.id),
      });
    let left = netMinor;
    const add = (date: IsoDate, amount: number) => {
      const a = Math.min(left, amount);
      if (a <= 0) return;
      planned.push({ fam, date: clampDate(date), amountMinor: a });
      left -= a;
    };
    if (plan.habit === "none") continue;
    if (plan.habit === "full") {
      add(addDays(firstPay, rng.int(0, 6)), netMinor);
    } else if (plan.habit === "lumps") {
      add(
        addDays(`${startYear}-09-01`, rng.int(0, 10)),
        round50(netMinor * 0.3),
      );
      add(
        addDays(`${startYear}-11-01`, rng.int(0, 15)),
        round50(netMinor * 0.25),
      );
    } else {
      let expected = 0;
      for (const line of lines) {
        if (line.dueDate > yesterday) break;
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
  // The new family paid its first instalment when it registered.
  {
    const fam = tagged("newThisWeek");
    const account = accountOf(fam);
    const first = db.paymentSchedules.find(
      (s) => s.familyAccountId === account.id,
    )?.lines[0];
    if (first)
      planned.push({
        fam,
        date: addDays(today, -3),
        amountMinor: Math.min(first.amountMinor, minor(1500)),
      });
  }

  /* ---------- receipts ---------- */

  const windowStart = day1;
  const pay = (
    fam: Family,
    amountMinor: number,
    date: IsoDate,
    method: PaymentMethod,
    minute: number,
    reference: string | null = null,
  ) =>
    createPayment(opCtx(financeAffairs.id, date, 10, minute % 60), {
      idempotencyKey: newId(),
      familyAccountId: accountOf(fam).id,
      cashboxId: box.id,
      currency: "SAR",
      receivedOn: date,
      notes: null,
      lines: [
        {
          method,
          currency: "SAR",
          amountMinor,
          reference:
            method === "bank_transfer"
              ? (reference ?? `TRX${rng.int(100000, 999999)}`)
              : reference,
        },
      ],
      approve: true,
    });
  planned.sort((a, b) =>
    a.date === b.date
      ? accountOf(a.fam).id.localeCompare(accountOf(b.fam).id)
      : a.date.localeCompare(b.date),
  );
  // Bankak in Sudanese pounds: the rate drifts a little over the months, and
  // the last one becomes «آخر سعر بنكك» (DEC-032).
  const BANKAK_RATES = ["596", "602", "610", "618", "625"] as const;
  let bankakCount = 0;
  const payBankak = (
    fam: Family,
    amountMinor: number,
    date: IsoDate,
    minute: number,
  ) => {
    const rate = BANKAK_RATES[bankakCount % BANKAK_RATES.length] ?? "600";
    bankakCount += 1;
    return createPayment(opCtx(financeAffairs.id, date, 10, minute % 60), {
      idempotencyKey: newId(),
      familyAccountId: accountOf(fam).id,
      cashboxId: box.id,
      currency: "SAR",
      receivedOn: date,
      notes: null,
      lines: [
        {
          method: "bankak_sdg",
          currency: "SAR",
          amountMinor,
          reference: `BK${10_000_000 + bankakCount * 7919}`,
          foreign: {
            currency: "SDG",
            // pounds (minor) = riyals (minor) × rate, exact for whole rates
            amountMinor: amountMinor * Number(rate),
            rate,
          },
        },
      ],
      approve: true,
    });
  };
  planned.forEach((p, i) => {
    // Before the last school days the money came by transfer or card: the
    // drawer only holds the recent days, so two closed days are the whole
    // closing history and nothing older is left open.
    if (!cashDays.includes(p.date) && i % 4 === 1) {
      payBankak(p.fam, p.amountMinor, p.date, i);
      return;
    }
    const method: PaymentMethod = cashDays.includes(p.date)
      ? rng.pick(["cash", "cash", "card"] as const)
      : rng.pick(["bank_transfer", "bank_transfer", "card"] as const);
    pay(p.fam, p.amountMinor, p.date, method, i);
  });

  // Receipts of the last three school days, in cash: each family pays a part
  // of what is left, so the cash day has something to count.
  const payers = families.filter(
    (f) =>
      f.spec.plan.habit !== "none" &&
      f.spec.tag !== "withdrawn" &&
      f.spec.tag !== "paidFull",
  );
  cashDays.forEach((d, di) => {
    for (let i = 0; i < 4; i += 1) {
      const fam = must(payers[(di * 7 + i * 3) % payers.length], "payer");
      const { netMinor, paidMinor } = familyNetPaid(
        db,
        accountOf(fam).id,
        "SAR",
      );
      const left = netMinor - paidMinor;
      if (left < minor(100)) continue;
      pay(
        fam,
        Math.min(left, minor(250 * (1 + ((i + di) % 4)))),
        d,
        "cash",
        20 + i * 7 + di,
      );
    }
  });

  // A wrong transfer reference: approved, cancelled, issued again.
  {
    const fam = tagged("cancelledReceipt");
    const account = accountOf(fam);
    const { netMinor, paidMinor } = familyNetPaid(db, account.id, "SAR");
    const left = netMinor - paidMinor;
    if (left > minor(600)) {
      const date = addDays(windowStart, -9);
      const wrong = pay(
        fam,
        minor(500),
        date,
        "bank_transfer",
        41,
        "TRX000000",
      );
      cancelPayment(opCtx(accountant.id, addDays(date, 1), 13), wrong.id, {
        reason: "رقم مرجع التحويل غير صحيح",
      });
      pay(fam, minor(500), addDays(date, 2), "bank_transfer", 42, "TRX448812");
    }
  }

  // A withdrawn child (the family keeps the debt: keep_full).
  const withdrawn = tagged("withdrawn");
  const wStudentId = must(withdrawn.kids[1], "withdrawn kid");
  {
    const date = addDays(today, -35);
    const enr = must(
      db.enrollments.find((e) => e.studentId === wStudentId),
      "enrollment",
    );
    const st = must(
      db.students.find((s) => s.id === wStudentId),
      "student",
    );
    const ctx = opCtx(manager.id, date, 9);
    const before = { ...enr };
    enr.status = "withdrawn";
    enr.endDate = date;
    enr.endReason = "انتقال الأسرة إلى مدينة أخرى";
    enr.updatedAt = ctx.now;
    st.status = "withdrawn";
    st.updatedAt = ctx.now;
    writeAudit(ctx, {
      action: "enrollment.withdraw",
      entityType: "enrollment",
      entityId: enr.id,
      branchId: branch.id,
      before,
      after: { ...enr, withdrawalPolicy: "keep_full", waived: [] },
      reason: enr.endReason,
    });
  }

  /* ---------- expenses ---------- */

  const spend = (
    date: IsoDate,
    categoryId: Id,
    description: string,
    amountMinor: number,
    method: "cash" | "bank_transfer",
    by: Id = financeAffairs.id,
  ) =>
    createExpense(opCtx(by, date, 12, cashRng.int(0, 59)), {
      branchId: branch.id,
      categoryId,
      description,
      amountMinor,
      method,
      date,
    });
  // Rent and bills by transfer on the 1st of each month since the year began
  for (let i = 0; ; i += 1) {
    const m = addMonths(`${startYear}-09-01`, i);
    if (m >= windowStart) break;
    spend(
      m,
      cat("إيجار"),
      `إيجار المبنى — ${m.slice(0, 7)}`,
      minor(9000),
      "bank_transfer",
      accountant.id,
    );
    spend(
      addDays(m, 4),
      cat("فواتير وخدمات"),
      "فاتورة الكهرباء",
      minor(cashRng.int(40, 70) * 10),
      "bank_transfer",
      accountant.id,
    );
  }
  spend(day1, cat("مواد تموينية"), "مياه شرب وضيافة", minor(85), "cash");
  spend(day1, cat("قرطاسية"), "أوراق طباعة وأحبار", minor(240), "cash");
  spend(day2, cat("صيانة"), "إصلاح مكيف الفصل", minor(350), "cash");
  spend(day2, cat("مواد تموينية"), "منظفات ومواد نظافة", minor(120), "cash");
  spend(day3, cat("فواتير وخدمات"), "فاتورة المياه", minor(180), "cash");

  /* ---------- the canteen (DEC-049): four weeks up to yesterday ---------- */
  {
    // Its own generator, ids included: nothing else in the demo shifts.
    const rng = createRng(DEMO_SEED + 4);
    const ctx = (by: Id, date: IsoDate, h: number): OpContext => ({
      ...opCtx(by, date, h),
      newId: () => rng.uuid(),
    });
    const firstDay = addDays(canteenWeekOf(today).from, -21);
    for (let d = firstDay; d < today; d = addDays(d, 1)) {
      if (!isCanteenDay(d)) continue;
      createCanteenRevenue(ctx(accountant.id, d, 13), {
        branchId: branch.id,
        date: d,
        paperMinor: minor(rng.int(18, 42) * 10),
        coinsMinor: minor(rng.int(20, 90)),
      });
      const weekday = new Date(`${d}T00:00:00Z`).getUTCDay();
      if (weekday === 0 || weekday === 3)
        createCanteenPurchase(ctx(accountant.id, d, 9), {
          branchId: branch.id,
          date: d,
          amountMinor: minor(rng.int(30, 60) * 10),
          description:
            weekday === 0 ? "عصائر وبسكويت من المورّد" : "خبز وجبن للسندويتشات",
        });
    }
  }

  /* ---------- attendance (DEC-051): four weeks, today half recorded ---------- */

  // Their own generator, ids included: nothing else in the demo shifts.
  const dayRng = createRng(DEMO_SEED + 5);
  const generalManager = mkUser(
    dayRng.uuid(),
    "سامية عبدالرحيم",
    "general.manager@tabshora.example",
  );
  const teacher = mkUser(
    dayRng.uuid(),
    "أمل الصادق",
    "teacher@tabshora.example",
  );
  const placed = (sectionId: Id, date: IsoDate) =>
    db.enrollments.filter(
      (e) => e.sectionId === sectionId && isEnrolledOn(e, date),
    );
  const yearSections = db.sections.filter((s) => s.academicYearId === year.id);
  const teacherSections = yearSections
    .filter((s) => placed(s.id, today).length > 0)
    .slice(0, 2);
  const give = (
    userId: Id,
    roleKey: string,
    scopeType: "school" | "section",
    scopeId: Id | null,
  ) =>
    db.userRoles.push({
      id: dayRng.uuid(),
      userId,
      roleId: must(roleByKey.get(roleKey), roleKey).id,
      scopeType,
      scopeId,
      ...base(schoolStart),
    });
  give(generalManager.id, "general_manager", "school", null);
  for (const s of teacherSections) give(teacher.id, "teacher", "section", s.id);
  {
    // A few students are away often: the list of the most absent has a point.
    const often = new Set(
      db.enrollments.filter(() => dayRng.next() < 0.1).map((e) => e.id),
    );
    const firstDay = addDays(today, -27);
    for (let d = firstDay; d <= today; d = addDays(d, 1)) {
      if (attendanceDateProblem(d, today, year)) continue;
      yearSections.forEach((s, i) => {
        const enrolled = placed(s.id, d);
        if (enrolled.length === 0 || (d === today && i % 2 === 0)) return;
        const own = teacherSections.some((t) => t.id === s.id);
        const sessionId = dayRng.uuid();
        db.attendanceSessions.push({
          id: sessionId,
          sectionId: s.id,
          branchId: s.branchId,
          academicYearId: year.id,
          date: d,
          period: 0,
          takenBy: own ? teacher.id : affairs.id,
          // Today's is early, so it is never still to come.
          takenAt: d === today ? at(d, 0, 5) : at(d, 7, 40),
          updatedBy: null,
          updatedAt: null,
        });
        for (const e of enrolled) {
          const r = dayRng.next() * (often.has(e.id) ? 0.25 : 1);
          const status =
            r < 0.03
              ? "absent"
              : r < 0.05
                ? "excused"
                : r < 0.09
                  ? "late"
                  : "present";
          db.attendanceRecords.push({
            id: dayRng.uuid(),
            sessionId,
            enrollmentId: e.id,
            studentId: e.studentId,
            status,
            note: status === "excused" ? "إجازة مرضية" : null,
            editReason: null,
          });
        }
      });
    }
  }

  // Reminders already sent from «تحصيل الشهر»: some late payers were asked a
  // few days ago, some more than a week ago, the rest never.
  {
    let n = 0;
    for (const sch of db.paymentSchedules) {
      const { netMinor, paidMinor } = familyNetPaid(
        db,
        sch.familyAccountId,
        sch.currency,
      );
      const due = monthDue(sch.lines, netMinor, paidMinor, today);
      if (due.lateMinor <= 0) continue;
      n += 1;
      if (n % 3 === 0) continue;
      writeAudit(
        opCtx(financeAffairs.id, addDays(today, n % 3 === 1 ? -2 : -9), 12),
        {
          action: "family.remind",
          entityType: "family_account",
          entityId: sch.familyAccountId,
          branchId: branch.id,
          after: { channel: "whatsapp" },
        },
      );
    }
  }

  return {
    db,
    users: {
      owner: owner.id,
      branchManager: manager.id,
      accountant: accountant.id,
      studentAffairs: affairs.id,
      financeAffairs: financeAffairs.id,
      generalManager: generalManager.id,
      teacher: teacher.id,
    },
    scenarios: {
      branchId: branch.id,
      yearId: year.id,
      today,
      families: {
        big: accountOf(tagged("big")).id,
        siblingEligible: accountOf(eligibleFamily).id,
        staffChild: accountOf(staffFam).id,
        scholarship: accountOf(meritFam).id,
        overdue: accountOf(tagged("overdue")).id,
        paidFull: accountOf(tagged("paidFull")).id,
        openingBalance: accountOf(openingFam).id,
        noSchedule: accountOf(tagged("noSchedule")).id,
        cancelledReceipt: accountOf(tagged("cancelledReceipt")).id,
        newThisWeek: accountOf(tagged("newThisWeek")).id,
        newUnpaid: accountOf(tagged("newUnpaid")).id,
      },
      withdrawnStudent: wStudentId,
    },
  };
}
