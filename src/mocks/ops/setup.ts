/**
 * School setup operations (profile, branches, years, structure, sections).
 * Services check permission and scope first, then call these inside a
 * transaction. Every change writes an AuditLog row.
 */
import { nextSectionNames, yearInputSchema } from "@/shared/academicSetup";
import { yearCode, yearCodeLocked } from "@/shared/receiptNumber";
import { SAUDI_STRUCTURE } from "@/shared/academicTemplate";
import { conflict, notFound, validation } from "@/shared/errors";
import { isModuleEnabled } from "@/shared/modules";
import { normalizePhone } from "@/shared/phone";
import { sectionGenderProblem } from "@/shared/placement";
import {
  AddSectionsInput as AddSectionsSchema,
  BranchInput as BranchSchema,
  CopySectionsInput as CopySectionsSchema,
  GradeInput as GradeSchema,
  SectionInput as SectionSchema,
  StageInput as StageSchema,
  UpdateSchoolInput as SchoolSchema,
  UpdateSectionInput as UpdateSectionSchema,
} from "@/shared/schemas";
import type { z } from "zod";
import type {
  AcademicYear,
  AcademicYearInput,
  AddSectionsInput,
  Branch,
  BranchAdminItem,
  BranchInput,
  CopySectionsInput,
  Grade,
  GradeInput,
  Id,
  SchoolSettings,
  Section,
  SectionInput,
  SetupFacts,
  Stage,
  StageAdminItem,
  StageInput,
  UpdateSchoolInput,
  UpdateSectionInput,
} from "@/shared/schemas";
import type { MockDb, OpContext } from "../types";
import { writeAudit } from "./audit";
import { currentYear } from "./queries";

const stamp = (ctx: OpContext) => ({
  createdAt: ctx.now,
  updatedAt: ctx.now,
  createdBy: ctx.actorId,
});

/** Services never trust the form: the same schema runs again here. */
function parse<S extends z.ZodType>(schema: S, raw: unknown): z.output<S> {
  const r = schema.safeParse(raw);
  if (!r.success) throw validation(firstIssue(r.error));
  return r.data;
}

const firstIssue = (e: { issues: { message: string }[] }) =>
  e.issues[0]?.message ?? "بيانات غير صالحة";

/* ---------- school ---------- */

/** Money exists: the school's currency can no longer change. */
export const schoolCurrencyLocked = (db: MockDb): boolean =>
  db.charges.length > 0 ||
  db.payments.length > 0 ||
  db.cashMovements.length > 0;

function phoneOrNull(raw: string | null, countryCode: string): string | null {
  if (raw === null || raw.trim() === "") return null;
  const e164 = normalizePhone(raw, countryCode);
  if (!e164) throw validation("رقم الهاتف غير صالح");
  return e164;
}

const blankToNull = (v: string | null) =>
  v === null || v.trim() === "" ? null : v.trim();

export function updateSchool(
  ctx: OpContext,
  raw: UpdateSchoolInput,
): SchoolSettings {
  const input = parse(SchoolSchema, raw);
  const { db } = ctx;
  const school = db.school;
  const currency = db.currencies.find(
    (c) => c.code === input.referenceCurrency,
  );
  if (!currency || !currency.isActive)
    throw validation("العملة غير متاحة في قائمة العملات");
  if (
    input.referenceCurrency !== school.referenceCurrency &&
    schoolCurrencyLocked(db)
  )
    throw conflict("لا تتغير عملة المدرسة بعد تسجيل أقساط أو سندات");
  if (input.logoAttachmentId !== null) {
    if (!db.attachments.some((a) => a.id === input.logoAttachmentId))
      throw notFound("الشعار");
  }
  const before = structuredClone(school);
  const next = {
    name: input.name.trim(),
    logoAttachmentId: input.logoAttachmentId,
    phone: phoneOrNull(input.phone, input.defaultCountryCode),
    email: blankToNull(input.email),
    address: blankToNull(input.address),
    taxNumber: blankToNull(input.taxNumber),
    commercialRegister: blankToNull(input.commercialRegister),
    receiptFooter: blankToNull(input.receiptFooter),
    receiptPaperSize: input.receiptPaperSize,
    timezone: input.timezone,
    defaultCountryCode: input.defaultCountryCode,
    referenceCurrency: input.referenceCurrency,
  };
  Object.assign(school, next, { updatedAt: ctx.now });
  // Branches that follow the school's currency keep their accepted-currency row in step.
  if (before.referenceCurrency !== next.referenceCurrency) {
    for (const b of db.branches.filter((x) => x.operatingCurrency === null)) {
      for (const row of db.branchCurrencySettings.filter(
        (r) => r.branchId === b.id && r.currency === before.referenceCurrency,
      )) {
        row.currency = next.referenceCurrency;
        row.updatedAt = ctx.now;
      }
      syncUnusedCashboxes(db, b.id, ctx.now);
    }
  }
  const changed = (Object.keys(next) as (keyof typeof next)[]).filter(
    (k) => before[k] !== next[k],
  );
  writeAudit(ctx, {
    action: "school.update",
    entityType: "school",
    entityId: school.id,
    branchId: null,
    before: Object.fromEntries(changed.map((k) => [k, before[k]])),
    after: Object.fromEntries(changed.map((k) => [k, next[k]])),
  });
  return school;
}

/* ---------- branches ---------- */

export const branchCodeLocked = (db: MockDb, branchId: Id): boolean =>
  db.payments.some((p) => p.branchId === branchId && p.number !== null);

const activeEnrollmentsInCurrentYear = (db: MockDb, branchId: Id): number => {
  const year = currentYear(db);
  return year
    ? db.enrollments.filter(
        (e) =>
          e.branchId === branchId &&
          e.academicYearId === year.id &&
          e.status === "active",
      ).length
    : 0;
};

export function branchAdminItems(db: MockDb): BranchAdminItem[] {
  return db.branches.map((b) => ({
    ...b,
    codeLocked: branchCodeLocked(db, b.id),
    activeEnrollments: activeEnrollmentsInCurrentYear(db, b.id),
    sectionCount: db.sections.filter(
      (s) => s.branchId === b.id && s.archivedAt === null,
    ).length,
  }));
}

function checkBranchInput(
  db: MockDb,
  input: BranchInput,
  existing: Branch | null,
): void {
  if (db.branches.some((b) => b.id !== existing?.id && b.code === input.code))
    throw validation("الرمز مستخدم لفرع آخر");
  if (
    input.operatingCurrency !== null &&
    input.operatingCurrency !== existing?.operatingCurrency
  ) {
    if (!isModuleEnabled(db.school.enabledModules, "multi_currency"))
      throw validation("عملة الفرع تتطلب تفعيل ميزة تعدد العملات");
    const c = db.currencies.find((x) => x.code === input.operatingCurrency);
    if (!c || !c.isActive) throw validation("العملة غير متاحة");
  }
  if (input.managerEmployeeId !== null) {
    const e = db.employees.find((x) => x.id === input.managerEmployeeId);
    if (!e) throw notFound("المدير");
  }
}

export function createBranch(ctx: OpContext, raw: BranchInput): Branch {
  const input = parse(BranchSchema, raw);
  const { db } = ctx;
  checkBranchInput(db, input, null);
  const countryCode = input.defaultCountryCode ?? db.school.defaultCountryCode;
  const branch: Branch = {
    id: ctx.newId(),
    code: input.code,
    name: input.name.trim(),
    address: blankToNull(input.address),
    phone: phoneOrNull(input.phone, countryCode),
    managerEmployeeId: input.managerEmployeeId,
    status: "active",
    genderPolicy: input.genderPolicy,
    operatingCurrency: input.operatingCurrency,
    timezone: input.timezone,
    defaultCountryCode: input.defaultCountryCode,
    country: null,
    ...stamp(ctx),
    archivedAt: null,
  };
  db.branches.push(branch);
  db.branchCurrencySettings.push({
    id: ctx.newId(),
    branchId: branch.id,
    currency: branch.operatingCurrency ?? db.school.referenceCurrency,
    acceptsPayments: true,
    acceptsExpenses: true,
    ...stamp(ctx),
  });
  // Every branch can take payments from day one (the cash module may add more).
  db.cashboxes.push({
    id: ctx.newId(),
    branchId: branch.id,
    name: "الصندوق الرئيسي",
    currency: branch.operatingCurrency ?? db.school.referenceCurrency,
    methods: ["cash", "bank_transfer", "payroll_deduction"],
    ...stamp(ctx),
    archivedAt: null,
  });
  writeAudit(ctx, {
    action: "branch.create",
    entityType: "branch",
    entityId: branch.id,
    branchId: branch.id,
    after: { code: branch.code, name: branch.name },
  });
  return branch;
}

/** Cashboxes with no movement yet follow the branch's currency. */
function syncUnusedCashboxes(db: MockDb, branchId: Id, now: string) {
  const branch = db.branches.find((b) => b.id === branchId);
  if (!branch) return;
  const currency = branch.operatingCurrency ?? db.school.referenceCurrency;
  for (const box of db.cashboxes.filter((c) => c.branchId === branchId)) {
    if (box.currency === currency) continue;
    if (db.cashMovements.some((m) => m.cashboxId === box.id)) continue;
    box.currency = currency;
    box.updatedAt = now;
  }
}

const requireBranch = (db: MockDb, id: Id): Branch => {
  const b = db.branches.find((x) => x.id === id);
  if (!b) throw notFound("الفرع");
  return b;
};

export function updateBranch(ctx: OpContext, id: Id, raw: BranchInput): Branch {
  const input = parse(BranchSchema, raw);
  const { db } = ctx;
  const branch = requireBranch(db, id);
  if (branch.archivedAt !== null)
    throw conflict("الفرع مؤرشف: استعده قبل تعديله");
  checkBranchInput(db, input, branch);
  if (input.code !== branch.code && branchCodeLocked(db, id))
    throw conflict(
      `لا يتغير رمز الفرع بعد أول إيصال: يظهر في أرقام الإيصالات (RCPT-${branch.code}-سنتا العام-…)`,
    );
  if (input.genderPolicy !== branch.genderPolicy) {
    const clash = db.sections.filter(
      (s) =>
        s.branchId === id &&
        s.archivedAt === null &&
        sectionGenderProblem(input.genderPolicy, s.gender) !== null,
    );
    if (clash.length > 0)
      throw conflict(
        `لا تناسب السياسة الجديدة شعب الفرع القائمة (الشعب المخالفة: ${clash.length}). عدّل الشعب أولاً`,
      );
  }
  const countryCode = input.defaultCountryCode ?? db.school.defaultCountryCode;
  const before = {
    name: branch.name,
    code: branch.code,
    address: branch.address,
    phone: branch.phone,
    managerEmployeeId: branch.managerEmployeeId,
    genderPolicy: branch.genderPolicy,
    timezone: branch.timezone,
    defaultCountryCode: branch.defaultCountryCode,
    operatingCurrency: branch.operatingCurrency,
  };
  const next = {
    name: input.name.trim(),
    code: input.code,
    address: blankToNull(input.address),
    phone: phoneOrNull(input.phone, countryCode),
    managerEmployeeId: input.managerEmployeeId,
    genderPolicy: input.genderPolicy,
    timezone: input.timezone,
    defaultCountryCode: input.defaultCountryCode,
    operatingCurrency: input.operatingCurrency,
  };
  Object.assign(branch, next, { updatedAt: ctx.now });
  syncUnusedCashboxes(db, branch.id, ctx.now);
  writeAudit(ctx, {
    action: "branch.update",
    entityType: "branch",
    entityId: id,
    branchId: id,
    before,
    after: next,
  });
  return branch;
}

export function archiveBranch(ctx: OpContext, id: Id): Branch {
  const { db } = ctx;
  const branch = requireBranch(db, id);
  if (branch.archivedAt !== null) throw conflict("الفرع مؤرشف أصلاً");
  const active = activeEnrollmentsInCurrentYear(db, id);
  if (active > 0)
    throw conflict(
      `لا يُؤرشف فرع فيه تسجيلات نشطة في العام الحالي (عددها ${active}). انقل الطلاب أو أنهِ تسجيلاتهم أولاً`,
    );
  if (db.branches.filter((b) => b.archivedAt === null).length <= 1)
    throw conflict("هذا آخر فرع نشط: أنشئ فرعاً آخر قبل أرشفته");
  branch.archivedAt = ctx.now;
  branch.updatedAt = ctx.now;
  writeAudit(ctx, {
    action: "branch.archive",
    entityType: "branch",
    entityId: id,
    branchId: id,
    after: { code: branch.code },
  });
  return branch;
}

export function restoreBranch(ctx: OpContext, id: Id): Branch {
  const branch = requireBranch(ctx.db, id);
  if (branch.archivedAt === null) throw conflict("الفرع غير مؤرشف");
  branch.archivedAt = null;
  branch.updatedAt = ctx.now;
  writeAudit(ctx, {
    action: "branch.restore",
    entityType: "branch",
    entityId: id,
    branchId: id,
    after: { code: branch.code },
  });
  return branch;
}

/* ---------- academic years ---------- */

const requireYear = (db: MockDb, id: Id): AcademicYear => {
  const y = db.academicYears.find((x) => x.id === id);
  if (!y) throw notFound("العام الدراسي");
  return y;
};

function parseYear(
  db: MockDb,
  input: AcademicYearInput,
  ownId: Id | null,
): AcademicYearInput {
  const parsed = yearInputSchema(
    db.academicYears.filter((y) => y.id !== ownId),
  ).safeParse(input);
  if (!parsed.success) throw validation(firstIssue(parsed.error));
  return parsed.data;
}

function writeTerms(ctx: OpContext, yearId: Id, input: AcademicYearInput) {
  const { db } = ctx;
  db.terms = db.terms.filter((t) => t.academicYearId !== yearId);
  [...input.terms]
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .forEach((t, i) =>
      db.terms.push({
        id: ctx.newId(),
        academicYearId: yearId,
        name: t.name.trim(),
        order: i + 1,
        startDate: t.startDate,
        endDate: t.endDate,
        ...stamp(ctx),
      }),
    );
}

export function createYear(
  ctx: OpContext,
  raw: AcademicYearInput,
): AcademicYear {
  const { db } = ctx;
  const input = parseYear(db, raw, null);
  const year: AcademicYear = {
    id: ctx.newId(),
    name: input.name.trim(),
    startDate: input.startDate,
    endDate: input.endDate,
    // The first year of a school is its current year.
    isCurrent: !db.academicYears.some((y) => y.isCurrent),
    ...stamp(ctx),
    archivedAt: null,
  };
  db.academicYears.push(year);
  writeTerms(ctx, year.id, input);
  writeAudit(ctx, {
    action: "year.create",
    entityType: "academic_year",
    entityId: year.id,
    branchId: null,
    after: {
      name: year.name,
      startDate: year.startDate,
      endDate: year.endDate,
      terms: input.terms.length,
    },
  });
  return year;
}

export function updateYear(
  ctx: OpContext,
  id: Id,
  raw: AcademicYearInput,
): AcademicYear {
  const { db } = ctx;
  const year = requireYear(db, id);
  if (year.archivedAt !== null)
    throw conflict("العام الدراسي مؤرشف: للقراءة فقط");
  const input = parseYear(db, raw, id);
  const issued = Object.entries(db.paymentSequences).some(([key, n]) => n > 0 && key.endsWith(`/${id}`));
  if (issued && yearCode(input) !== yearCode(year)) throw conflict(yearCodeLocked(year));
  const before = {
    name: year.name,
    startDate: year.startDate,
    endDate: year.endDate,
  };
  Object.assign(year, {
    name: input.name.trim(),
    startDate: input.startDate,
    endDate: input.endDate,
    updatedAt: ctx.now,
  });
  writeTerms(ctx, id, input);
  writeAudit(ctx, {
    action: "year.update",
    entityType: "academic_year",
    entityId: id,
    branchId: null,
    before,
    after: {
      name: year.name,
      startDate: year.startDate,
      endDate: year.endDate,
      terms: input.terms.length,
    },
  });
  return year;
}

/** Exactly one year is current: the others are cleared in the same step. */
export function setCurrentYear(ctx: OpContext, id: Id): AcademicYear {
  const { db } = ctx;
  const year = requireYear(db, id);
  if (year.archivedAt !== null)
    throw conflict("لا يصير العام المؤرشف عاماً حالياً");
  const previous = db.academicYears.find((y) => y.isCurrent);
  if (previous?.id === id) return year;
  for (const y of db.academicYears) {
    y.isCurrent = y.id === id;
    if (y.id === id || y.id === previous?.id) y.updatedAt = ctx.now;
  }
  writeAudit(ctx, {
    action: "year.set_current",
    entityType: "academic_year",
    entityId: id,
    branchId: null,
    before: { current: previous?.name ?? null },
    after: { current: year.name },
  });
  return year;
}

export function archiveYear(ctx: OpContext, id: Id): AcademicYear {
  const year = requireYear(ctx.db, id);
  if (year.archivedAt !== null) throw conflict("العام مؤرشف أصلاً");
  if (year.isCurrent)
    throw conflict("لا يُؤرشف العام الحالي: عيّن عاماً آخر حالياً أولاً");
  year.archivedAt = ctx.now;
  year.updatedAt = ctx.now;
  writeAudit(ctx, {
    action: "year.archive",
    entityType: "academic_year",
    entityId: id,
    branchId: null,
    after: { name: year.name },
  });
  return year;
}

/* ---------- stages and grades ---------- */

const liveStages = (db: MockDb) =>
  db.stages
    .filter((s) => s.archivedAt === null)
    .sort((a, b) => a.order - b.order);

const gradesOf = (db: MockDb, stageId: Id) =>
  db.grades
    .filter((g) => g.stageId === stageId && g.archivedAt === null)
    .sort((a, b) => a.order - b.order);

/**
 * Stages 1..n and grades numbered across the whole structure, so reports
 * can sort by grade without looking at the stage.
 */
function renumber(db: MockDb): void {
  let g = 0;
  liveStages(db).forEach((s, i) => {
    s.order = i + 1;
    for (const grade of gradesOf(db, s.id)) {
      g += 1;
      grade.order = g;
    }
  });
}

export function structureItems(db: MockDb): StageAdminItem[] {
  return liveStages(db).map((s) => ({
    ...s,
    grades: gradesOf(db, s.id).map((g) => ({
      ...g,
      sectionCount: db.sections.filter((x) => x.gradeId === g.id).length,
      priceCount: db.priceListEntries.filter((p) => p.gradeId === g.id).length,
    })),
  }));
}

const sameName = (a: string, b: string) => a.trim() === b.trim();

function requireStage(db: MockDb, id: Id): Stage {
  const s = db.stages.find((x) => x.id === id && x.archivedAt === null);
  if (!s) throw notFound("المرحلة");
  return s;
}
function requireGrade(db: MockDb, id: Id): Grade {
  const g = db.grades.find((x) => x.id === id && x.archivedAt === null);
  if (!g) throw notFound("الصف");
  return g;
}

export function createStage(ctx: OpContext, raw: StageInput): Stage {
  const input = parse(StageSchema, raw);
  const { db } = ctx;
  if (liveStages(db).some((s) => sameName(s.name, input.name)))
    throw validation("يوجد مرحلة بهذا الاسم");
  const stage: Stage = {
    id: ctx.newId(),
    name: input.name.trim(),
    order: liveStages(db).length + 1,
    ...stamp(ctx),
    archivedAt: null,
  };
  db.stages.push(stage);
  writeAudit(ctx, {
    action: "stage.create",
    entityType: "stage",
    entityId: stage.id,
    branchId: null,
    after: { name: stage.name },
  });
  return stage;
}

export function renameStage(ctx: OpContext, id: Id, raw: StageInput): Stage {
  const input = parse(StageSchema, raw);
  const { db } = ctx;
  const stage = requireStage(db, id);
  if (liveStages(db).some((s) => s.id !== id && sameName(s.name, input.name)))
    throw validation("يوجد مرحلة بهذا الاسم");
  const before = stage.name;
  stage.name = input.name.trim();
  stage.updatedAt = ctx.now;
  writeAudit(ctx, {
    action: "stage.rename",
    entityType: "stage",
    entityId: id,
    branchId: null,
    before: { name: before },
    after: { name: stage.name },
  });
  return stage;
}

function swap<T extends { order: number }>(
  list: T[],
  index: number,
  dir: "up" | "down",
): boolean {
  const other = list[dir === "up" ? index - 1 : index + 1];
  const item = list[index];
  if (!item || !other) return false;
  [item.order, other.order] = [other.order, item.order];
  return true;
}

export function moveStage(ctx: OpContext, id: Id, dir: "up" | "down"): void {
  const { db } = ctx;
  requireStage(db, id);
  const list = liveStages(db);
  if (
    !swap(
      list,
      list.findIndex((s) => s.id === id),
      dir,
    )
  )
    return;
  renumber(db);
  writeAudit(ctx, {
    action: "stage.reorder",
    entityType: "stage",
    entityId: id,
    branchId: null,
    after: { direction: dir },
  });
}

export function deleteStage(ctx: OpContext, id: Id): void {
  const { db } = ctx;
  const stage = requireStage(db, id);
  if (db.grades.some((g) => g.stageId === id))
    throw conflict("المرحلة فيها صفوف: لا تُحذف. أرشفها بدلاً من ذلك");
  db.stages = db.stages.filter((s) => s.id !== id);
  renumber(db);
  writeAudit(ctx, {
    action: "stage.delete",
    entityType: "stage",
    entityId: id,
    branchId: null,
    before: { name: stage.name },
  });
}

/** Archives the stage and its grades: they stay in old records, not in new work. */
export function archiveStage(ctx: OpContext, id: Id): void {
  const { db } = ctx;
  const stage = requireStage(db, id);
  for (const g of gradesOf(db, id)) {
    g.archivedAt = ctx.now;
    g.updatedAt = ctx.now;
  }
  stage.archivedAt = ctx.now;
  stage.updatedAt = ctx.now;
  renumber(db);
  writeAudit(ctx, {
    action: "stage.archive",
    entityType: "stage",
    entityId: id,
    branchId: null,
    after: { name: stage.name },
  });
}

export function createGrade(ctx: OpContext, raw: GradeInput): Grade {
  const input = parse(GradeSchema, raw);
  const { db } = ctx;
  requireStage(db, input.stageId);
  if (gradesOf(db, input.stageId).some((g) => sameName(g.name, input.name)))
    throw validation("يوجد صف بهذا الاسم في المرحلة");
  const grade: Grade = {
    id: ctx.newId(),
    stageId: input.stageId,
    name: input.name.trim(),
    order: Number.MAX_SAFE_INTEGER,
    ...stamp(ctx),
    archivedAt: null,
  };
  db.grades.push(grade);
  renumber(db);
  writeAudit(ctx, {
    action: "grade.create",
    entityType: "grade",
    entityId: grade.id,
    branchId: null,
    after: { name: grade.name },
  });
  return grade;
}

export function renameGrade(
  ctx: OpContext,
  id: Id,
  raw: { name: string },
): Grade {
  const input = parse(StageSchema, raw);
  const { db } = ctx;
  const grade = requireGrade(db, id);
  if (
    gradesOf(db, grade.stageId).some(
      (g) => g.id !== id && sameName(g.name, input.name),
    )
  )
    throw validation("يوجد صف بهذا الاسم في المرحلة");
  const before = grade.name;
  grade.name = input.name.trim();
  grade.updatedAt = ctx.now;
  writeAudit(ctx, {
    action: "grade.rename",
    entityType: "grade",
    entityId: id,
    branchId: null,
    before: { name: before },
    after: { name: grade.name },
  });
  return grade;
}

export function moveGrade(ctx: OpContext, id: Id, dir: "up" | "down"): void {
  const { db } = ctx;
  const grade = requireGrade(db, id);
  const list = gradesOf(db, grade.stageId);
  if (
    !swap(
      list,
      list.findIndex((g) => g.id === id),
      dir,
    )
  )
    return;
  renumber(db);
  writeAudit(ctx, {
    action: "grade.reorder",
    entityType: "grade",
    entityId: id,
    branchId: null,
    after: { direction: dir },
  });
}

export function deleteGrade(ctx: OpContext, id: Id): void {
  const { db } = ctx;
  const grade = requireGrade(db, id);
  const sections = db.sections.filter((s) => s.gradeId === id).length;
  const prices = db.priceListEntries.filter((p) => p.gradeId === id).length;
  if (sections > 0 || prices > 0)
    throw conflict(
      "الصف مستخدم في شعب أو أسعار الصفوف: لا يُحذف. أرشفه بدلاً من ذلك",
    );
  db.grades = db.grades.filter((g) => g.id !== id);
  renumber(db);
  writeAudit(ctx, {
    action: "grade.delete",
    entityType: "grade",
    entityId: id,
    branchId: null,
    before: { name: grade.name },
  });
}

export function archiveGrade(ctx: OpContext, id: Id): void {
  const { db } = ctx;
  const grade = requireGrade(db, id);
  grade.archivedAt = ctx.now;
  grade.updatedAt = ctx.now;
  renumber(db);
  writeAudit(ctx, {
    action: "grade.archive",
    entityType: "grade",
    entityId: id,
    branchId: null,
    after: { name: grade.name },
  });
}

/** Fills an empty structure with the usual Saudi stages and grades. */
export function applyStructureTemplate(ctx: OpContext): number {
  const { db } = ctx;
  if (db.stages.length > 0 || db.grades.length > 0)
    throw conflict("الهيكل غير فارغ: القالب يُنشأ على هيكل فارغ فقط");
  let grades = 0;
  SAUDI_STRUCTURE.forEach((s, si) => {
    const stage: Stage = {
      id: ctx.newId(),
      name: s.name,
      order: si + 1,
      ...stamp(ctx),
      archivedAt: null,
    };
    db.stages.push(stage);
    for (const name of s.grades) {
      grades += 1;
      db.grades.push({
        id: ctx.newId(),
        stageId: stage.id,
        name,
        order: grades,
        ...stamp(ctx),
        archivedAt: null,
      });
    }
  });
  writeAudit(ctx, {
    action: "structure.template",
    entityType: "stage",
    entityId: db.stages[0]?.id ?? ctx.newId(),
    branchId: null,
    after: { stages: SAUDI_STRUCTURE.length, grades },
  });
  return grades;
}

/* ---------- sections ---------- */

const requireSection = (db: MockDb, id: Id): Section => {
  const s = db.sections.find((x) => x.id === id && x.archivedAt === null);
  if (!s) throw notFound("الشعبة");
  return s;
};

function requireWritableYear(db: MockDb, yearId: Id): AcademicYear {
  const y = requireYear(db, yearId);
  if (y.archivedAt !== null)
    throw conflict("العام الدراسي مؤرشف: لا يمكن تعديل شعبه");
  return y;
}

function requireLiveBranch(db: MockDb, id: Id): Branch {
  const b = requireBranch(db, id);
  if (b.archivedAt !== null) throw conflict("الفرع مؤرشف");
  return b;
}

const sectionTaken = (
  db: MockDb,
  s: { branchId: Id; academicYearId: Id; gradeId: Id; name: string },
  exceptId: Id | null,
) =>
  db.sections.some(
    (x) =>
      x.id !== exceptId &&
      x.archivedAt === null &&
      x.branchId === s.branchId &&
      x.academicYearId === s.academicYearId &&
      x.gradeId === s.gradeId &&
      sameName(x.name, s.name),
  );

const activeStudents = (db: MockDb, sectionId: Id) =>
  db.enrollments.filter(
    (e) => e.sectionId === sectionId && e.status === "active",
  );

export function createSection(ctx: OpContext, raw: SectionInput): Section {
  const input = parse(SectionSchema, raw);
  const { db } = ctx;
  requireWritableYear(db, input.academicYearId);
  const branch = requireLiveBranch(db, input.branchId);
  requireGrade(db, input.gradeId);
  const problem = sectionGenderProblem(branch.genderPolicy, input.gender);
  if (problem) throw validation(problem);
  if (sectionTaken(db, input, null))
    throw validation("يوجد شعبة بهذا الاسم لهذا الصف");
  const section: Section = {
    id: ctx.newId(),
    branchId: input.branchId,
    academicYearId: input.academicYearId,
    gradeId: input.gradeId,
    name: input.name.trim(),
    capacity: input.capacity,
    gender: input.gender,
    homeroomEmployeeId: null,
    room: blankToNull(input.room),
    ...stamp(ctx),
    archivedAt: null,
  };
  db.sections.push(section);
  writeAudit(ctx, {
    action: "section.create",
    entityType: "section",
    entityId: section.id,
    branchId: section.branchId,
    after: { name: section.name, gradeId: section.gradeId },
  });
  return section;
}

export function updateSection(
  ctx: OpContext,
  id: Id,
  raw: UpdateSectionInput,
): Section {
  const input = parse(UpdateSectionSchema, raw);
  const { db } = ctx;
  const section = requireSection(db, id);
  requireWritableYear(db, section.academicYearId);
  const branch = requireBranch(db, section.branchId);
  const problem = sectionGenderProblem(branch.genderPolicy, input.gender);
  if (problem) throw validation(problem);
  if (sectionTaken(db, { ...section, name: input.name }, id))
    throw validation("يوجد شعبة بهذا الاسم لهذا الصف");
  if (input.gender !== section.gender && input.gender !== "mixed") {
    const wanted = input.gender === "boys" ? "female" : "male";
    const clash = activeStudents(db, id).filter(
      (e) => db.students.find((s) => s.id === e.studentId)?.gender === wanted,
    );
    if (clash.length > 0)
      throw conflict(
        `في الشعبة طلاب من الجنس الآخر (عددهم ${clash.length}): انقلهم قبل تغيير جنس الشعبة`,
      );
  }
  const before = {
    name: section.name,
    capacity: section.capacity,
    gender: section.gender,
    room: section.room,
  };
  Object.assign(section, {
    name: input.name.trim(),
    capacity: input.capacity,
    gender: input.gender,
    room: blankToNull(input.room),
    updatedAt: ctx.now,
  });
  writeAudit(ctx, {
    action: "section.update",
    entityType: "section",
    entityId: id,
    branchId: section.branchId,
    before,
    after: {
      name: section.name,
      capacity: section.capacity,
      gender: section.gender,
      room: section.room,
    },
  });
  return section;
}

export function addSections(ctx: OpContext, raw: AddSectionsInput): Section[] {
  const input = parse(AddSectionsSchema, raw);
  const { db } = ctx;
  requireWritableYear(db, input.academicYearId);
  const branch = requireLiveBranch(db, input.branchId);
  requireGrade(db, input.gradeId);
  const problem = sectionGenderProblem(branch.genderPolicy, input.gender);
  if (problem) throw validation(problem);
  const names = nextSectionNames(
    db.sections
      .filter(
        (s) =>
          s.archivedAt === null &&
          s.branchId === input.branchId &&
          s.academicYearId === input.academicYearId &&
          s.gradeId === input.gradeId,
      )
      .map((s) => s.name),
    input.count,
  );
  if (names.length < input.count)
    throw conflict("لا تكفي أسماء الشعب المتتالية: أضف عدداً أقل");
  return names.map((name) =>
    createSection(ctx, {
      branchId: input.branchId,
      academicYearId: input.academicYearId,
      gradeId: input.gradeId,
      name,
      capacity: input.capacity,
      gender: input.gender,
      room: null,
    }),
  );
}

export function copySections(
  ctx: OpContext,
  raw: CopySectionsInput,
): { created: number; skipped: number } {
  const input = parse(CopySectionsSchema, raw);
  const { db } = ctx;
  if (input.fromYearId === input.toYearId)
    throw validation("اختر عاماً مختلفاً للنسخ منه");
  requireYear(db, input.fromYearId);
  requireWritableYear(db, input.toYearId);
  const branch = requireLiveBranch(db, input.branchId);
  if (
    db.sections.some(
      (s) =>
        s.archivedAt === null &&
        s.branchId === input.branchId &&
        s.academicYearId === input.toYearId,
    )
  )
    throw conflict(
      "للعام الهدف شعب في هذا الفرع: يُنسخ الهيكل إلى عام فارغ فقط",
    );
  const source = db.sections
    .filter(
      (s) =>
        s.archivedAt === null &&
        s.branchId === input.branchId &&
        s.academicYearId === input.fromYearId,
    )
    .sort((a, b) => a.name.localeCompare(b.name, "ar"));
  let created = 0;
  let skipped = 0;
  for (const s of source) {
    const gradeLive = db.grades.some(
      (g) => g.id === s.gradeId && g.archivedAt === null,
    );
    if (!gradeLive || sectionGenderProblem(branch.genderPolicy, s.gender)) {
      skipped += 1;
      continue;
    }
    db.sections.push({
      ...s,
      id: ctx.newId(),
      academicYearId: input.toYearId,
      homeroomEmployeeId: null,
      ...stamp(ctx),
    });
    created += 1;
  }
  writeAudit(ctx, {
    action: "section.copy",
    entityType: "section",
    entityId: input.toYearId,
    branchId: input.branchId,
    after: { from: input.fromYearId, to: input.toYearId, created, skipped },
  });
  return { created, skipped };
}

export function archiveSection(ctx: OpContext, id: Id): Section {
  const { db } = ctx;
  const section = requireSection(db, id);
  requireWritableYear(db, section.academicYearId);
  const active = activeStudents(db, id).length;
  if (active > 0)
    throw conflict(
      `في الشعبة طلاب مسجلون (عددهم ${active}): انقلهم أو أنهِ تسجيلاتهم قبل أرشفتها`,
    );
  section.archivedAt = ctx.now;
  section.updatedAt = ctx.now;
  writeAudit(ctx, {
    action: "section.archive",
    entityType: "section",
    entityId: id,
    branchId: section.branchId,
    after: { name: section.name },
  });
  return section;
}

export function deleteSection(ctx: OpContext, id: Id): void {
  const { db } = ctx;
  const section = requireSection(db, id);
  requireWritableYear(db, section.academicYearId);
  if (db.enrollments.some((e) => e.sectionId === id))
    throw conflict("للشعبة تسجيلات: لا تُحذف. أرشفها بدلاً من ذلك");
  db.sections = db.sections.filter((s) => s.id !== id);
  writeAudit(ctx, {
    action: "section.delete",
    entityType: "section",
    entityId: id,
    branchId: section.branchId,
    before: { name: section.name },
  });
}

/* ---------- first-time checklist ---------- */

export function setupFacts(db: MockDb): SetupFacts {
  const year = currentYear(db);
  const s = db.school;
  return {
    schoolProfileDone:
      s.name.trim() !== "" &&
      s.phone !== null &&
      s.address !== null &&
      s.address.trim() !== "",
    activeBranches: db.branches.filter((b) => b.archivedAt === null).length,
    currentYearId: year?.id ?? null,
    grades: db.grades.filter((g) => g.archivedAt === null).length,
    sections: year
      ? db.sections.filter(
          (x) => x.academicYearId === year.id && x.archivedAt === null,
        ).length
      : 0,
    students: db.students.length,
    pricesThisYear: year
      ? db.priceListEntries.filter((p) => p.academicYearId === year.id).length
      : 0,
  };
}
