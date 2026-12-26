/**
 * What the student and guardian services share: row → contract mapping,
 * where a student "is" for permission checks, who may see whom (as SQL), and
 * the phone / identity rules that depend on the branch's country.
 */
import { sql, type Expression, type SqlBool } from "kysely";
import { effectiveTimezone, today } from "@/shared/dates";
import { validation } from "@/shared/errors";
import { checkDocument, normalizeDocumentNumber, withoutGuardianIdentity } from "@/shared/identity";
import { isModuleEnabled } from "@/shared/modules";
import { can, type AccessFilter } from "@/shared/permissions";
import { formatPayerNumber } from "@/shared/payerNumber";
import { normalizePhone } from "@/shared/phone";
import type {
  CountryCode,
  Enrollment,
  Guardian,
  Id,
  Student,
  StudentGuardian,
  StudentIdentity,
  StudentSensitive,
  UpdateStudentIdentityInput,
} from "@/shared/schemas";
import type { Db, Tx } from "../../db";
import type { DB } from "../../db/types";
import type { Selectable } from "kysely";
import { scopeCondition } from "../access";
import { day, ts, tsN, type Ctx } from "../setup/common";

type Q = Db | Tx;

/* ---------- row → contract ---------- */

export const studentOf = (r: Selectable<DB["students"]>): Student => ({
  id: r.id,
  studentNumber: r.studentNumber,
  firstName: r.firstName,
  fatherName: r.fatherName,
  grandfatherName: r.grandfatherName,
  familyName: r.familyName,
  fullName: r.fullName ?? "",
  gender: r.gender as Student["gender"],
  birthDate: day(r.birthDate),
  phone: r.phone,
  photoAttachmentId: r.photoAttachmentId,
  status: r.status as Student["status"],
  notes: r.notes,
  createdAt: ts(r.createdAt),
  updatedAt: ts(r.updatedAt),
  createdBy: r.createdBy,
});

export const guardianOf = (r: Selectable<DB["guardians"]>): Guardian => ({
  id: r.id,
  fullName: r.fullName,
  phone: r.phone,
  altPhone: r.altPhone,
  email: r.email,
  address: r.address,
  preferredContact: r.preferredContact as Guardian["preferredContact"],
  nationality: r.nationality,
  documentType: r.documentType as Guardian["documentType"],
  documentNumber: r.documentNumber,
  createdAt: ts(r.createdAt),
  updatedAt: ts(r.updatedAt),
  createdBy: r.createdBy,
});

export const linkOf = (r: Selectable<DB["studentGuardians"]>): StudentGuardian => ({
  id: r.id,
  studentId: r.studentId,
  guardianId: r.guardianId,
  relation: r.relation as StudentGuardian["relation"],
  isPayer: r.isPayer,
  isPrimaryContact: r.isPrimaryContact,
  createdAt: ts(r.createdAt),
  updatedAt: ts(r.updatedAt),
  createdBy: r.createdBy,
});

export const enrollmentOf = (r: Selectable<DB["enrollments"]>): Enrollment => ({
  id: r.id,
  studentId: r.studentId,
  academicYearId: r.academicYearId,
  sectionId: r.sectionId,
  branchId: r.branchId,
  status: r.status as Enrollment["status"],
  startDate: day(r.startDate),
  endDate: r.endDate === null ? null : day(r.endDate),
  endReason: r.endReason,
  createdAt: ts(r.createdAt),
  updatedAt: ts(r.updatedAt),
  createdBy: r.createdBy,
});

export const sensitiveOf = (r: Selectable<DB["studentSensitive"]>): StudentSensitive => ({
  id: r.id,
  studentId: r.studentId,
  allergies: r.allergies,
  chronicConditions: r.chronicConditions,
  medications: r.medications,
  pickupRestrictions: r.pickupRestrictions as StudentSensitive["pickupRestrictions"],
  otherNotes: r.otherNotes,
  createdAt: ts(r.createdAt),
  updatedAt: ts(r.updatedAt),
  createdBy: r.createdBy,
});

export const identityOf = (r: Selectable<DB["studentIdentity"]>): StudentIdentity => ({
  id: r.id,
  studentId: r.studentId,
  nationality: r.nationality,
  documentType: r.documentType as StudentIdentity["documentType"],
  documentNumber: r.documentNumber,
  issueDate: r.issueDate === null ? null : day(r.issueDate),
  expiryDate: r.expiryDate === null ? null : day(r.expiryDate),
  issuePlace: r.issuePlace,
  placeOfBirth: r.placeOfBirth,
  motherFullName: r.motherFullName,
  createdAt: ts(r.createdAt),
  updatedAt: ts(r.updatedAt),
  createdBy: r.createdBy,
});

/* ---------- where a student is ---------- */

export type Placement = { branchId: Id; sectionId: Id };

/**
 * The scope a student's permission checks run against: the active enrollment
 * of the current year, else the latest enrollment of any year. null for a
 * student who was never enrolled.
 */
export async function placementOf(q: Q, studentId: Id): Promise<Placement | null> {
  const r = await sql<{ branchId: Id; sectionId: Id }>`
    select e.branch_id as "branchId", e.section_id as "sectionId"
    from enrollments e join academic_years y on y.id = e.academic_year_id
    where e.student_id = ${studentId}
    order by (e.status = 'active' and y.is_current and y.archived_at is null) desc,
             e.start_date desc, e.created_at asc, e.id
    limit 1`.execute(q);
  return r.rows[0] ?? null;
}

/** The student has an enrollment inside the caller's scope (any year). */
export const studentVisible = (f: AccessFilter, studentRef: string): Expression<SqlBool> =>
  sql<SqlBool>`exists (select 1 from enrollments ve where ve.student_id = ${sql.ref(studentRef)}
    and ${scopeCondition(f, { branch: "ve.branch_id", section: "ve.section_id" })})`;

/** A guardian is reachable through a visible child; a childless one only with school scope. */
export const guardianReachable = (f: AccessFilter, guardianRef: string): Expression<SqlBool> =>
  sql<SqlBool>`(
    (not exists (select 1 from student_guardians rl where rl.guardian_id = ${sql.ref(guardianRef)})
       and ${f.all ? sql<SqlBool>`true` : sql<SqlBool>`false`})
    or exists (select 1 from student_guardians rl where rl.guardian_id = ${sql.ref(guardianRef)}
       and ${studentVisible(f, "rl.student_id")}))`;

export async function guardianReachableOf(q: Q, f: AccessFilter, guardianId: Id): Promise<boolean> {
  const r = await sql<{ ok: boolean }>`select ${guardianReachable(f, "g.id")} as ok from guardians g where g.id = ${guardianId}`.execute(q);
  return r.rows[0]?.ok === true;
}

/* ---------- country, phone, identity ---------- */

export async function countryCodeFor(q: Q, branchId: Id | null): Promise<string> {
  const r = await sql<{ cc: string }>`
    select coalesce((select default_country_code from branches where id = ${branchId}), s.default_country_code) as cc
    from school_settings s`.execute(q);
  return r.rows[0]?.cc ?? "966";
}

/** ISO country whose rules apply to residence permits issued for this branch. */
export async function countryFor(q: Q, branchId: Id | null): Promise<CountryCode> {
  const r = await sql<{ c: string }>`
    select coalesce((select country from branches where id = ${branchId}), s.country) as c
    from school_settings s`.execute(q);
  return (r.rows[0]?.c ?? "SA").trim();
}

/** Typed number to E.164, or a validation error naming the field. */
export async function storedPhone(q: Q, branchId: Id | null, raw: string, label = "رقم الهاتف"): Promise<string> {
  const phone = normalizePhone(raw, await countryCodeFor(q, branchId));
  if (!phone) throw validation(`${label} غير صالح`);
  return phone;
}

/**
 * Checks a document the way the form does (wrong formats are errors, odd
 * ones only warn in the UI) and returns the number normalised.
 */
export async function cleanDocument(
  q: Q,
  branchId: Id | null,
  doc: {
    documentType?: UpdateStudentIdentityInput["documentType"] | undefined;
    documentNumber?: string | null | undefined;
    nationality?: string | null | undefined;
  },
): Promise<string | null | undefined> {
  const check = checkDocument({
    documentType: doc.documentType ?? null,
    documentNumber: doc.documentNumber ?? null,
    nationality: (doc.nationality ?? null) as CountryCode | null,
    residenceCountry: await countryFor(q, branchId),
  });
  if (check.errors.length > 0) throw validation(check.errors.join("، "));
  return typeof doc.documentNumber === "string" ? normalizeDocumentNumber(doc.documentNumber) : doc.documentNumber;
}

/**
 * Guardian identity (nationality, document) goes only to callers with
 * `student_identity:view` in the branch of the guardian's children, and only
 * while the identity module is on. For everyone else the keys are removed.
 */
export async function guardianIdentityAllowed(
  ctx: Ctx,
  guardianId: Id,
  action: "view" | "update",
): Promise<boolean> {
  if (!isModuleEnabled(ctx.modules, "identity")) return false;
  const r = await sql<{ studentId: Id }>`
    select student_id as "studentId" from student_guardians where guardian_id = ${guardianId}
    order by created_at, id limit 1`.execute(ctx.db);
  const link = r.rows[0];
  const branchId = link ? ((await placementOf(ctx.db, link.studentId))?.branchId ?? null) : null;
  return can(ctx.actor.grants, action, "student_identity", { branchId });
}

export async function shapeGuardian(ctx: Ctx, g: Guardian): Promise<Guardian> {
  return (await guardianIdentityAllowed(ctx, g.id, "view")) ? g : withoutGuardianIdentity(g);
}

/** The same shaping for many guardians with one permission lookup per branch. */
export async function shapeGuardians(ctx: Ctx, list: Guardian[]): Promise<Guardian[]> {
  const out: Guardian[] = [];
  for (const g of list) out.push(await shapeGuardian(ctx, g));
  return out;
}

/* ---------- sections ---------- */

export type SectionInfo = {
  id: Id;
  branchId: Id;
  academicYearId: Id;
  gender: "mixed" | "boys" | "girls";
  archivedAt: Date | string | null;
  genderPolicy: "mixed" | "boys" | "girls" | "separated";
  branchActive: boolean;
  yearArchived: boolean;
};

export async function sectionInfos(tx: Tx | Ctx["db"], ids: Id[], lock: boolean): Promise<Map<Id, SectionInfo>> {
  const r = await sql<SectionInfo>`
    select sec.id, sec.branch_id as "branchId", sec.academic_year_id as "academicYearId", sec.gender,
      sec.archived_at as "archivedAt", b.gender_policy as "genderPolicy",
      (b.archived_at is null and b.status = 'active') as "branchActive",
      (y.archived_at is not null) as "yearArchived"
    from sections sec join branches b on b.id = sec.branch_id join academic_years y on y.id = sec.academic_year_id
    where sec.id = any(${ids}::uuid[]) ${lock ? sql`for share of sec` : sql``}`.execute(tx);
  return new Map(r.rows.map((x) => [x.id, x]));
}

/* ---------- misc ---------- */

export const formatStudentNumber = (n: number) => `S-${String(n).padStart(5, "0")}`;

export { tsN };

/* ---------- today, family account, phone lock ---------- */


/** "Today" in the branch's zone (else the school's), from the injected clock (DEC-011). */
export async function todayFor(q: Q, now: Date, branchId: Id | null): Promise<string> {
  const r = await sql<{ tz: string }>`
    select coalesce((select timezone from branches where id = ${branchId}), s.timezone) as tz
    from school_settings s`.execute(q);
  return today(effectiveTimezone({ timezone: r.rows[0]?.tz ?? "UTC" }, null), now);
}

/**
 * Two registrations with the same new phone must end with one guardian: the
 * second waits here for the first to commit, then sees its row and refuses.
 */
export async function lockGuardianPhone(tx: Tx, phone: string): Promise<void> {
  await sql`select pg_advisory_xact_lock(hashtext(${`tabshora:guardian-phone:${phone}`}))`.execute(tx);
}

/**
 * The family accounts of these payers, opened with their first child
 * (DEC-024) and numbered in the order given (DEC-053). Whoever opens one holds
 * the counter row to the end of the transaction, so the second look under it
 * sees every account there is and no number is skipped. The counter is taken
 * before any family lock, never after (04-transactions §0.2).
 */
export async function ensureFamilyAccounts(tx: Tx, ctx: Ctx, guardianIds: readonly Id[]): Promise<Map<Id, Id>> {
  const wanted = [...new Set(guardianIds)];
  const found = async () =>
    new Map(
      (
        await sql<{ id: Id; guardianId: Id }>`
          select id, guardian_id as "guardianId" from family_accounts where guardian_id = any(${wanted}::uuid[])`.execute(tx)
      ).rows.map((r) => [r.guardianId, r.id] as const),
    );
  const before = await found();
  if (wanted.every((id) => before.has(id))) return before;

  await sql`select 1 from school_counters where name = 'payer_number' for update`.execute(tx);
  const accounts = await found();
  const fresh = wanted.filter((id) => !accounts.has(id));
  if (fresh.length === 0) return accounts;
  const counter = await tx
    .updateTable("schoolCounters")
    .set((eb) => ({ lastValue: eb("lastValue", "+", fresh.length) }))
    .where("name", "=", "payer_number")
    .returning("lastValue")
    .executeTakeFirstOrThrow();
  const first = Number(counter.lastValue) - fresh.length + 1;
  const rows = fresh.map((guardianId, i) => ({
    guardianId,
    payerNumber: formatPayerNumber(first + i),
    createdBy: ctx.actor.userId,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  }));
  // A thousand rows a statement keeps the insert below the parameter limit.
  for (let i = 0; i < rows.length; i += 1000)
    for (const r of await tx.insertInto("familyAccounts").values(rows.slice(i, i + 1000)).returning(["id", "guardianId"]).execute())
      accounts.set(r.guardianId, r.id);
  return accounts;
}

export async function ensureFamilyAccount(tx: Tx, ctx: Ctx, guardianId: Id): Promise<Id> {
  const id = (await ensureFamilyAccounts(tx, ctx, [guardianId])).get(guardianId);
  if (!id) throw new Error("the family account was just opened");
  return id;
}
