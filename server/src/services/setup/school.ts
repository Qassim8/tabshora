/**
 * School profile and branches (docs/server/02-api.md §7.2). The rules are the
 * mock's (src/mocks/ops/setup.ts), written against PostgreSQL: each write is
 * one transaction with its AuditLog row, the unique rules are also database
 * constraints, and the checks that need a lock take it.
 */
import { sql } from "kysely";
import { conflict, notFound, validation } from "@/shared/errors";
import { isModuleEnabled } from "@/shared/modules";
import { normalizePhone } from "@/shared/phone";
import { sectionGenderProblem } from "@/shared/placement";
import {
  AttendancePolicy,
  DEFAULT_ATTENDANCE_POLICY,
  BranchInput as BranchSchema,
  SchoolSettings,
  UpdateSchoolInput as SchoolSchema,
  type Branch,
  type BranchAdminItem,
  type BranchInput,
  type Currency,
  type ExchangeRate,
  type SchoolSettings as SchoolSettingsT,
  type SetupFacts,
  type UpdateSchoolInput,
} from "@/shared/schemas";
import type { Db, Tx } from "../../db";
import type { Json } from "../../db/types";
import { inTransaction } from "../../db/transaction";
import { listAccess, requirePermission, scopeCondition } from "../access";
import { writeAudit } from "../audit";
import {
  anyRow,
  blankToNull,
  day,
  decimalText,
  lockSetup,
  parse,
  tsN,
  ts,
  whenTables,
  type Ctx,
} from "./common";

/* ---------- reads ---------- */

type SchoolRow = {
  id: string;
  name: string;
  logoAttachmentId: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  taxNumber: string | null;
  commercialRegister: string | null;
  receiptFooter: string | null;
  referenceCurrency: string;
  timezone: string;
  defaultCountryCode: string;
  country: string;
  financePolicy: Json;
  receiptPaperSize: string;
  messageTemplates: Json;
  attendancePolicy: Json | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  createdBy: string;
};

/** NULL until it is first changed: the defaults, also for a field added later. */
export const attendancePolicyOf = (stored: Json | null): AttendancePolicy =>
  AttendancePolicy.parse({ ...DEFAULT_ATTENDANCE_POLICY, ...(stored as object | null) });

const schoolOf = (r: SchoolRow, modules: Ctx["modules"]): SchoolSettingsT =>
  SchoolSettings.parse({
    id: r.id,
    name: r.name,
    logoAttachmentId: r.logoAttachmentId,
    phone: r.phone,
    email: r.email,
    address: r.address,
    taxNumber: r.taxNumber,
    commercialRegister: r.commercialRegister,
    receiptFooter: r.receiptFooter,
    referenceCurrency: r.referenceCurrency,
    timezone: r.timezone,
    defaultCountryCode: r.defaultCountryCode,
    country: r.country,
    enabledModules: [...modules],
    financePolicy: r.financePolicy,
    receiptPaperSize: r.receiptPaperSize,
    messageTemplates: r.messageTemplates,
    attendancePolicy: attendancePolicyOf(r.attendancePolicy),
    createdAt: ts(r.createdAt),
    updatedAt: ts(r.updatedAt),
    createdBy: r.createdBy,
  });

export async function getSettings(db: Db | Tx, modules: Ctx["modules"]): Promise<SchoolSettingsT> {
  const row = await db.selectFrom("schoolSettings").selectAll().executeTakeFirst();
  if (!row) throw notFound("إعداد المدرسة");
  return schoolOf(row, modules);
}

export async function listCurrencies(db: Db): Promise<Currency[]> {
  const rows = await db.selectFrom("currencies").selectAll().orderBy("code").execute();
  return rows.map((r) => ({
    code: r.code,
    nameAr: r.nameAr,
    symbol: r.symbol,
    decimals: r.decimals,
    isActive: r.isActive,
  }));
}

export const branchOf = (r: {
  id: string;
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  managerEmployeeId: string | null;
  status: string;
  genderPolicy: string;
  operatingCurrency: string | null;
  timezone: string | null;
  defaultCountryCode: string | null;
  country: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  createdBy: string;
  archivedAt: Date | string | null;
}): Branch => ({
  id: r.id,
  code: r.code,
  name: r.name,
  address: r.address,
  phone: r.phone,
  managerEmployeeId: r.managerEmployeeId,
  status: r.status as Branch["status"],
  genderPolicy: r.genderPolicy as Branch["genderPolicy"],
  operatingCurrency: r.operatingCurrency,
  timezone: r.timezone,
  defaultCountryCode: r.defaultCountryCode,
  country: r.country,
  createdAt: ts(r.createdAt),
  updatedAt: ts(r.updatedAt),
  createdBy: r.createdBy,
  archivedAt: tsN(r.archivedAt),
});

/** Branches the caller can reach (any grant at the branch, or through a section/route there), archived ones left out. */
export async function listBranches(ctx: Ctx): Promise<Branch[]> {
  const rows = await ctx.db
    .selectFrom("branches")
    .selectAll()
    .where("archivedAt", "is", null)
    .orderBy("name")
    .orderBy("id")
    .execute();
  const grants = ctx.actor.grants;
  const schoolWide = grants.some((g) => g.scopeType === "school");
  const ids = new Set(grants.filter((g) => g.scopeType === "branch").map((g) => g.scopeId));
  const sectionIds = grants.filter((g) => g.scopeType === "section").map((g) => g.scopeId);
  const routeIds = grants.filter((g) => g.scopeType === "route").map((g) => g.scopeId);
  const via = new Set<string>();
  if (!schoolWide && sectionIds.length > 0)
    for (const r of await ctx.db.selectFrom("sections").select("branchId").where("id", "in", sectionIds as string[]).execute())
      via.add(r.branchId);
  // Transport routes arrive with their module (deferred): nothing to look up yet.
  void routeIds;
  return rows
    .filter((b) => schoolWide || ids.has(b.id) || via.has(b.id))
    .map(branchOf);
}

export async function listExchangeRates(db: Db): Promise<ExchangeRate[]> {
  const rows = await db
    .selectFrom("exchangeRates")
    .selectAll()
    .orderBy("effectiveFrom", "desc")
    .orderBy("id")
    .execute();
  return rows.map((r) => ({
    id: r.id,
    baseCurrency: r.baseCurrency,
    quoteCurrency: r.quoteCurrency,
    rate: decimalText(String(r.rate)),
    effectiveFrom: day(r.effectiveFrom),
    enteredBy: r.enteredBy,
    createdAt: ts(r.createdAt),
  }));
}

/** Money exists: the school's currency can no longer change. */
export async function schoolCurrencyLocked(db: Db | Tx): Promise<boolean> {
  for (const t of ["charges", "payments", "cash_movements"])
    if (await anyRow(db, t)) return true;
  return false;
}

export async function isCurrencyLocked(ctx: Ctx): Promise<boolean> {
  requirePermission(ctx.actor, "view", "school_settings");
  return schoolCurrencyLocked(ctx.db);
}

export async function getSetupFacts(ctx: Ctx): Promise<SetupFacts> {
  const db = ctx.db;
  const school = await db.selectFrom("schoolSettings").selectAll().executeTakeFirst();
  const year = await db
    .selectFrom("academicYears")
    .select("id")
    .where("isCurrent", "=", true)
    .executeTakeFirst();
  const count = async (q: { execute(): Promise<{ n: string }[]> }) => Number((await q.execute())[0]?.n ?? 0);
  const activeBranches = await count(
    db.selectFrom("branches").select(sql<string>`count(*)`.as("n")).where("archivedAt", "is", null),
  );
  const grades = await count(
    db.selectFrom("grades").select(sql<string>`count(*)`.as("n")).where("archivedAt", "is", null),
  );
  const sections = year
    ? await count(
        db
          .selectFrom("sections")
          .select(sql<string>`count(*)`.as("n"))
          .where("academicYearId", "=", year.id)
          .where("archivedAt", "is", null),
      )
    : 0;
  const students = await whenTables(
    db,
    ["students"],
    async () => Number((await sql<{ n: string }>`select count(*) as n from students`.execute(db)).rows[0]?.n ?? 0),
    0,
  );
  const pricesThisYear = year
    ? await whenTables(
        db,
        ["price_list_entries"],
        async () =>
          Number(
            (await sql<{ n: string }>`select count(*) as n from price_list_entries where academic_year_id = ${year.id}`.execute(db))
              .rows[0]?.n ?? 0,
          ),
        0,
      )
    : 0;
  return {
    schoolProfileDone:
      !!school &&
      school.name.trim() !== "" &&
      school.phone !== null &&
      school.address !== null &&
      school.address.trim() !== "",
    activeBranches,
    currentYearId: year?.id ?? null,
    grades,
    sections,
    students,
    pricesThisYear,
  };
}

/* ---------- school ---------- */

function phoneOrNull(raw: string | null, countryCode: string): string | null {
  if (raw === null || raw.trim() === "") return null;
  const e164 = normalizePhone(raw, countryCode);
  if (!e164) throw validation("رقم الهاتف غير صالح");
  return e164;
}

export async function updateSettings(ctx: Ctx, raw: UpdateSchoolInput): Promise<SchoolSettingsT> {
  requirePermission(ctx.actor, "update", "school_settings", { branchId: null });
  const input = parse(SchoolSchema, raw);
  return inTransaction(ctx.db, async (tx) => {
    // The row lock also serialises two edits of the profile.
    const before = await tx.selectFrom("schoolSettings").selectAll().forUpdate().executeTakeFirst();
    if (!before) throw notFound("إعداد المدرسة");
    const currency = await tx
      .selectFrom("currencies")
      .selectAll()
      .where("code", "=", input.referenceCurrency)
      .executeTakeFirst();
    if (!currency || !currency.isActive) throw validation("العملة غير متاحة في قائمة العملات");
    if (input.referenceCurrency !== before.referenceCurrency && (await schoolCurrencyLocked(tx)))
      throw conflict("لا تتغير عملة المدرسة بعد تسجيل أقساط أو سندات");
    if (input.logoAttachmentId !== null) {
      const known = await tx.selectFrom("attachments").select("id").where("id", "=", input.logoAttachmentId).executeTakeFirst();
      if (!known) throw notFound("الشعار");
    }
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
    const row = await tx
      .updateTable("schoolSettings")
      .set({ ...next, updatedAt: ctx.now })
      .where("id", "=", before.id)
      .returningAll()
      .executeTakeFirstOrThrow();
    // Branches that follow the school's currency keep their accepted-currency row in step.
    if (before.referenceCurrency !== next.referenceCurrency) {
      const following = await tx.selectFrom("branches").select("id").where("operatingCurrency", "is", null).execute();
      for (const b of following) {
        await tx
          .updateTable("branchCurrencySettings")
          .set({ currency: next.referenceCurrency, updatedAt: ctx.now })
          .where("branchId", "=", b.id)
          .where("currency", "=", before.referenceCurrency)
          .execute();
        await syncUnusedCashboxes(tx, ctx, b.id);
      }
    }
    const changed = (Object.keys(next) as (keyof typeof next)[]).filter(
      (k) => (before as Record<string, unknown>)[k] !== next[k],
    );
    await writeAudit(tx, {
      actorId: ctx.actor.userId,
      requestId: ctx.requestId,
      action: "school.update",
      entityType: "school",
      entityId: before.id,
      branchId: null,
      before: Object.fromEntries(changed.map((k) => [k, (before as Record<string, unknown>)[k]])),
      after: Object.fromEntries(changed.map((k) => [k, next[k]])),
    });
    return schoolOf(row, ctx.modules);
  });
}

/* ---------- branches ---------- */

const branchCodeLocked = (db: Db | Tx, branchId: string): Promise<boolean> =>
  whenTables(
    db,
    ["payments"],
    async () =>
      (
        await sql<{ e: boolean }>`select exists(select 1 from payments where branch_id = ${branchId} and number is not null) as e`.execute(db)
      ).rows[0]?.e === true,
    false,
  );

const activeEnrollmentsIn = (db: Db | Tx, branchId: string, yearId: string | null): Promise<number> =>
  yearId === null
    ? Promise.resolve(0)
    : whenTables(
        db,
        ["enrollments"],
        async () =>
          Number(
            (
              await sql<{ n: string }>`select count(*) as n from enrollments
                where branch_id = ${branchId} and academic_year_id = ${yearId} and status = 'active'`.execute(db)
            ).rows[0]?.n ?? 0,
          ),
        0,
      );

const currentYearId = async (db: Db | Tx): Promise<string | null> =>
  (await db.selectFrom("academicYears").select("id").where("isCurrent", "=", true).executeTakeFirst())?.id ?? null;

export async function listAllBranches(ctx: Ctx): Promise<BranchAdminItem[]> {
  const f = listAccess(ctx.actor, "view", "branches");
  const rows = await ctx.db
    .selectFrom("branches")
    .selectAll()
    .where(scopeCondition(f, { branch: "id" }))
    .orderBy("name")
    .orderBy("id")
    .execute();
  const year = await currentYearId(ctx.db);
  const out: BranchAdminItem[] = [];
  for (const b of rows) {
    const sectionCount = Number(
      (
        await ctx.db
          .selectFrom("sections")
          .select(sql<string>`count(*)`.as("n"))
          .where("branchId", "=", b.id)
          .where("archivedAt", "is", null)
          .executeTakeFirstOrThrow()
      ).n,
    );
    out.push({
      ...branchOf(b),
      codeLocked: await branchCodeLocked(ctx.db, b.id),
      activeEnrollments: await activeEnrollmentsIn(ctx.db, b.id, year),
      sectionCount,
    });
  }
  return out;
}

async function checkBranchInput(
  tx: Tx,
  ctx: Ctx,
  input: BranchInput,
  existing: { id: string; operatingCurrency: string | null } | null,
): Promise<void> {
  // The unique index also refuses a duplicate; this gives the message first.
  const dup = await tx.selectFrom("branches").select("id").where("code", "=", input.code).executeTakeFirst();
  if (dup && dup.id !== existing?.id) throw validation("الرمز مستخدم لفرع آخر");
  if (input.operatingCurrency !== null && input.operatingCurrency !== existing?.operatingCurrency) {
    if (!isModuleEnabled(ctx.modules, "multi_currency"))
      throw validation("عملة الفرع تتطلب تفعيل ميزة تعدد العملات");
    const c = await tx.selectFrom("currencies").selectAll().where("code", "=", input.operatingCurrency).executeTakeFirst();
    if (!c || !c.isActive) throw validation("العملة غير متاحة");
  }
  // Staff are a deferred module: a manager id has nothing to point at yet.
  if (input.managerEmployeeId !== null) throw notFound("المدير");
}

/** Cashboxes with no movement yet follow the branch's currency. */
async function syncUnusedCashboxes(tx: Tx, ctx: Ctx, branchId: string): Promise<void> {
  const branch = await tx.selectFrom("branches").select("operatingCurrency").where("id", "=", branchId).executeTakeFirst();
  if (!branch) return;
  const school = await tx.selectFrom("schoolSettings").select("referenceCurrency").executeTakeFirstOrThrow();
  const currency = branch.operatingCurrency ?? school.referenceCurrency;
  const boxes = await tx.selectFrom("cashboxes").select(["id", "currency"]).where("branchId", "=", branchId).execute();
  for (const box of boxes) {
    if (box.currency === currency) continue;
    const used = await whenTables(
      tx,
      ["cash_movements"],
      async () =>
        (await sql<{ e: boolean }>`select exists(select 1 from cash_movements where cashbox_id = ${box.id}) as e`.execute(tx)).rows[0]?.e === true,
      false,
    );
    if (used) continue;
    await tx.updateTable("cashboxes").set({ currency, updatedAt: ctx.now }).where("id", "=", box.id).execute();
  }
}

export async function createBranch(ctx: Ctx, raw: BranchInput): Promise<Branch> {
  requirePermission(ctx.actor, "create", "branches", { branchId: null });
  const input = parse(BranchSchema, raw);
  return inTransaction(ctx.db, async (tx) => {
    await lockSetup(tx, "branches");
    await checkBranchInput(tx, ctx, input, null);
    const school = await tx.selectFrom("schoolSettings").selectAll().executeTakeFirst();
    if (!school) throw notFound("إعداد المدرسة");
    const countryCode = input.defaultCountryCode ?? school.defaultCountryCode;
    const row = await tx
      .insertInto("branches")
      .values({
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
        createdBy: ctx.actor.userId,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    const currency = row.operatingCurrency ?? school.referenceCurrency;
    await tx
      .insertInto("branchCurrencySettings")
      .values({
        branchId: row.id,
        currency,
        acceptsPayments: true,
        acceptsExpenses: true,
        createdBy: ctx.actor.userId,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      })
      .execute();
    // Every branch can take payments from day one (the cash module may add more).
    await tx
      .insertInto("cashboxes")
      .values({
        branchId: row.id,
        name: "الصندوق الرئيسي",
        currency,
        methods: ["cash", "bank_transfer", "payroll_deduction"],
        createdBy: ctx.actor.userId,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      })
      .execute();
    await writeAudit(tx, {
      actorId: ctx.actor.userId,
      requestId: ctx.requestId,
      action: "branch.create",
      entityType: "branch",
      entityId: row.id,
      branchId: row.id,
      after: { code: row.code, name: row.name },
    });
    return branchOf(row);
  });
}

export async function updateBranch(ctx: Ctx, id: string, raw: BranchInput): Promise<Branch> {
  requirePermission(ctx.actor, "update", "branches", { branchId: id });
  const input = parse(BranchSchema, raw);
  return inTransaction(ctx.db, async (tx) => {
    await lockSetup(tx, "branches");
    const branch = await tx.selectFrom("branches").selectAll().where("id", "=", id).forUpdate().executeTakeFirst();
    if (!branch) throw notFound("الفرع");
    if (branch.archivedAt !== null) throw conflict("الفرع مؤرشف: استعده قبل تعديله");
    await checkBranchInput(tx, ctx, input, branch);
    if (input.code !== branch.code && (await branchCodeLocked(tx, id)))
      throw conflict(
        `لا يتغير رمز الفرع بعد أول إيصال: يظهر في أرقام الإيصالات (RCPT-${branch.code}-سنتا العام-…)`,
      );
    if (input.genderPolicy !== branch.genderPolicy) {
      const sections = await tx
        .selectFrom("sections")
        .select("gender")
        .where("branchId", "=", id)
        .where("archivedAt", "is", null)
        .execute();
      const clash = sections.filter(
        (s) => sectionGenderProblem(input.genderPolicy, s.gender as "mixed" | "boys" | "girls") !== null,
      );
      if (clash.length > 0)
        throw conflict(
          `لا تناسب السياسة الجديدة شعب الفرع القائمة (الشعب المخالفة: ${clash.length}). عدّل الشعب أولاً`,
        );
    }
    const school = await tx.selectFrom("schoolSettings").selectAll().executeTakeFirstOrThrow();
    const countryCode = input.defaultCountryCode ?? school.defaultCountryCode;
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
    const row = await tx
      .updateTable("branches")
      .set({ ...next, updatedAt: ctx.now })
      .where("id", "=", id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await syncUnusedCashboxes(tx, ctx, id);
    await writeAudit(tx, {
      actorId: ctx.actor.userId,
      requestId: ctx.requestId,
      action: "branch.update",
      entityType: "branch",
      entityId: id,
      branchId: id,
      before,
      after: next,
    });
    return branchOf(row);
  });
}

export async function archiveBranch(ctx: Ctx, id: string): Promise<Branch> {
  requirePermission(ctx.actor, "update", "branches", { branchId: id });
  return inTransaction(ctx.db, async (tx) => {
    await lockSetup(tx, "branches");
    const branch = await tx.selectFrom("branches").selectAll().where("id", "=", id).forUpdate().executeTakeFirst();
    if (!branch) throw notFound("الفرع");
    if (branch.archivedAt !== null) throw conflict("الفرع مؤرشف أصلاً");
    const active = await activeEnrollmentsIn(tx, id, await currentYearId(tx));
    if (active > 0)
      throw conflict(
        `لا يُؤرشف فرع فيه تسجيلات نشطة في العام الحالي (عددها ${active}). انقل الطلاب أو أنهِ تسجيلاتهم أولاً`,
      );
    const live = Number(
      (
        await tx
          .selectFrom("branches")
          .select(sql<string>`count(*)`.as("n"))
          .where("archivedAt", "is", null)
          .executeTakeFirstOrThrow()
      ).n,
    );
    if (live <= 1) throw conflict("هذا آخر فرع نشط: أنشئ فرعاً آخر قبل أرشفته");
    const row = await tx
      .updateTable("branches")
      .set({ archivedAt: ctx.now, updatedAt: ctx.now })
      .where("id", "=", id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await writeAudit(tx, {
      actorId: ctx.actor.userId,
      requestId: ctx.requestId,
      action: "branch.archive",
      entityType: "branch",
      entityId: id,
      branchId: id,
      after: { code: row.code },
    });
    return branchOf(row);
  });
}

export async function restoreBranch(ctx: Ctx, id: string): Promise<Branch> {
  requirePermission(ctx.actor, "update", "branches", { branchId: id });
  return inTransaction(ctx.db, async (tx) => {
    await lockSetup(tx, "branches");
    const branch = await tx.selectFrom("branches").selectAll().where("id", "=", id).forUpdate().executeTakeFirst();
    if (!branch) throw notFound("الفرع");
    if (branch.archivedAt === null) throw conflict("الفرع غير مؤرشف");
    const row = await tx
      .updateTable("branches")
      .set({ archivedAt: null, updatedAt: ctx.now })
      .where("id", "=", id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await writeAudit(tx, {
      actorId: ctx.actor.userId,
      requestId: ctx.requestId,
      action: "branch.restore",
      entityType: "branch",
      entityId: id,
      branchId: id,
      after: { code: row.code },
    });
    return branchOf(row);
  });
}
