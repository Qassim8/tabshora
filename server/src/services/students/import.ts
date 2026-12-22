/**
 * Students import (§5.4, §18.1; 02-api §7.4): the shared checks over what the
 * database holds, then all the valid rows in one transaction under the
 * client's `Idempotency-Key`. No fee plan is applied, and one audit entry
 * records the batch.
 */
import crypto from "node:crypto";
import { sql } from "kysely";
import { conflict, validation } from "@/shared/errors";
import { isModuleEnabled } from "@/shared/modules";
import { can } from "@/shared/permissions";
import { normalizePhone } from "@/shared/phone";
import {
  ImportBatchInput,
  type CountryCode,
  type GenderPolicy,
  type Id,
  type ImportIdentity,
  type ImportResult,
  type ImportRowResult,
  type SectionGender,
} from "@/shared/schemas";
import { checkImportRows, type ImportLookups } from "@/shared/studentImport";
import { normalizeArabic } from "@/shared/text";
import { normalizeDocumentNumber } from "@/shared/identity";
import type { Db, Tx } from "../../db";
import { requirePermission } from "../access";
import { writeAudit } from "../audit";
import { runIdempotent } from "../idempotency";
import { day, type Ctx } from "../setup/common";
import {
  countryCodeFor,
  countryFor,
  formatStudentNumber,
  lockGuardianPhone,
  sectionInfos,
  todayFor,
} from "./common";

type Q = Db | Tx;
type Batch = ReturnType<typeof parseBatch>;

/** The first problem's own message ("الحد الأقصى 2000 صف…"), as the mock says it. */
function parseBatch(raw: unknown) {
  const r = ImportBatchInput.safeParse(raw);
  if (!r.success) throw validation(r.error.issues[0]?.message ?? "بيانات الاستيراد غير صالحة", r.error.issues);
  return r.data;
}

/** Needs to create students and enrollments in the branch; identity is read only with its right. */
function importAccess(ctx: Ctx, branchId: Id): { identityAllowed: boolean } {
  requirePermission(ctx.actor, "create", "students", { branchId });
  requirePermission(ctx.actor, "create", "enrollments", { branchId });
  return {
    identityAllowed:
      isModuleEnabled(ctx.modules, "identity") && can(ctx.actor.grants, "update", "student_identity", { branchId }),
  };
}

const documentKey = (d: { documentType: string | null; nationality: string | null; documentNumber: string | null }) =>
  d.documentNumber && d.documentType
    ? `${d.documentType}|${d.nationality ?? ""}|${normalizeDocumentNumber(d.documentNumber)}`
    : null;

type KnownGuardian = { id: Id; fullName: string; phone: string; altPhone: string | null };

/** What is registered already, read once for the whole file. */
async function lookups(q: Q, input: Batch): Promise<ImportLookups & { guardians: Map<string, KnownGuardian> }> {
  const { branchId, academicYearId } = input;
  const branch = await q.selectFrom("branches").select(["name", "genderPolicy"]).where("id", "=", branchId).executeTakeFirst();
  if (!branch) throw validation("الفرع غير موجود");
  const dialCode = await countryCodeFor(q, branchId);

  const sections = await q
    .selectFrom("sections as s")
    .innerJoin("grades as g", "g.id", "s.gradeId")
    .select(["s.id", "s.name", "s.gender", "s.capacity", "g.name as gradeName"])
    .where("s.branchId", "=", branchId)
    .where("s.academicYearId", "=", academicYearId)
    .where("s.archivedAt", "is", null)
    .orderBy("s.createdAt")
    .orderBy("s.id")
    .execute();
  const seats = await q
    .selectFrom("enrollments")
    .select(["sectionId", sql<number>`count(*)::int`.as("n")])
    .where("academicYearId", "=", academicYearId)
    .where("status", "=", "active")
    .groupBy("sectionId")
    .execute();

  const birthDates = [...new Set(input.rows.map((r) => r.birthDate))];
  const same = await sql<{ fullName: string; studentNumber: string; birthDate: string }>`
    select full_name as "fullName", student_number as "studentNumber", birth_date::text as "birthDate"
    from students where birth_date = any(${birthDates}::date[]) order by created_at, student_number`.execute(q);
  const students = new Map<string, { fullName: string; studentNumber: string }>();
  for (const s of same.rows) {
    const k = `${normalizeArabic(s.fullName)}|${day(s.birthDate)}`;
    if (!students.has(k)) students.set(k, s);
  }

  const phones = [...new Set(input.rows.flatMap((r) => normalizePhone(r.guardianPhone, dialCode) ?? []))];
  const holders = phones.length
    ? await q
        .selectFrom("guardians")
        .select(["id", "fullName", "phone", "altPhone"])
        .where((eb) => eb.or([eb("phone", "in", phones), eb("altPhone", "in", phones)]))
        .orderBy("createdAt")
        .orderBy("id")
        .execute()
    : [];
  const guardians = new Map<string, KnownGuardian>();
  for (const g of holders)
    for (const p of [g.phone, g.altPhone]) if (p && !guardians.has(p)) guardians.set(p, g);

  const numbers = input.rows.flatMap((r) =>
    r.identity?.documentNumber ? [normalizeDocumentNumber(r.identity.documentNumber)] : [],
  );
  const documents = new Set<string>();
  if (numbers.length > 0) {
    const held = await q
      .selectFrom("studentIdentity")
      .select(["documentType", "nationality", "documentNumber"])
      .where("documentNumber", "in", numbers)
      .execute();
    for (const d of held) {
      const k = documentKey({ ...d, nationality: d.nationality });
      if (k) documents.add(k);
    }
  }

  return {
    branch: { name: branch.name, genderPolicy: branch.genderPolicy as GenderPolicy },
    dialCode,
    residenceCountry: (await countryFor(q, branchId)) as CountryCode,
    sections: sections.map((s) => ({ ...s, gender: s.gender as SectionGender })),
    seats: new Map(seats.map((s) => [s.sectionId, s.n])),
    existingStudent: (fullName, birthDate) => students.get(`${normalizeArabic(fullName)}|${birthDate}`),
    guardianByPhone: (phone) => guardians.get(phone),
    documentTaken: (identity: ImportIdentity) => {
      const k = documentKey(identity);
      return k !== null && documents.has(k);
    },
    guardians,
  };
}

export async function previewImport(ctx: Ctx, raw: unknown): Promise<ImportRowResult[]> {
  const input = parseBatch(raw);
  const options = importAccess(ctx, input.branchId);
  return checkImportRows(await lookups(ctx.db, input), input, options).results;
}

export async function importStudents(ctx: Ctx, key: string, raw: unknown): Promise<ImportResult> {
  const input = parseBatch(raw);
  const options = importAccess(ctx, input.branchId);
  const out = await runIdempotent(
    ctx.db,
    { userId: ctx.actor.userId, key, route: "POST /students/import", body: input, now: ctx.now },
    async (tx) => ({ status: 201, body: await importInTransaction(tx, ctx, input, options) }),
  );
  return out.body as ImportResult;
}

async function importInTransaction(
  tx: Tx,
  ctx: Ctx,
  input: Batch,
  options: { identityAllowed: boolean },
): Promise<ImportResult> {
  const { branchId, academicYearId } = input;
  const actorId = ctx.actor.userId;
  const stamp = { createdBy: actorId, createdAt: ctx.now, updatedAt: ctx.now };

  // The same phone lock as a registration, in one order so two imports cannot deadlock.
  const dialCode = await countryCodeFor(tx, branchId);
  const phones = [...new Set(input.rows.flatMap((r) => normalizePhone(r.guardianPhone, dialCode) ?? []))].sort();
  for (const p of phones) await lockGuardianPhone(tx, p);

  const data = await lookups(tx, input);
  const { results, sectionOf } = checkImportRows(data, input, options);
  const bad = results.filter((r) => r.issues.some((i) => i.level === "error"));
  if (bad.length > 0)
    throw conflict(`يوجد ${bad.length} صف بها أخطاء (أولها الصف ${bad[0]?.rowNumber}). أعد المعاينة.`);

  const sections = await sectionInfos(tx, [...new Set(sectionOf.values())], true);
  const today = await todayFor(tx, ctx.now, branchId);

  // The numbers of the whole file at once: still gap-free, the row stays locked to the end.
  const counter = await tx
    .updateTable("schoolCounters")
    .set((eb) => ({ lastValue: eb("lastValue", "+", input.rows.length) }))
    .where("name", "=", "student_number")
    .returning("lastValue")
    .executeTakeFirstOrThrow();
  const firstNumber = counter.lastValue - input.rows.length + 1;

  const known = new Map(data.guardians);
  const newGuardians = [];
  const students = [];
  const links = [];
  const enrollments = [];
  const identities = [];
  const payers = new Set<Id>();
  let linkedToExisting = 0;

  for (const [i, row] of input.rows.entries()) {
    const section = sections.get(sectionOf.get(row.rowNumber) ?? "");
    if (!section || section.archivedAt) throw validation(`الصف ${row.rowNumber}: الشعبة غير محددة`);
    if (section.yearArchived) throw conflict("العام الدراسي مؤرشف: لا يمكن التسجيل فيه");
    if (!section.branchActive) throw conflict("الفرع غير متاح للتسجيل");
    const phone = normalizePhone(row.guardianPhone, dialCode);
    if (!phone) throw validation(`الصف ${row.rowNumber}: هاتف ولي الأمر غير صالح`);

    let guardianId = known.get(phone)?.id;
    if (guardianId && data.guardians.get(phone)?.id === guardianId) linkedToExisting += 1;
    if (!guardianId) {
      guardianId = crypto.randomUUID();
      const altPhone = row.guardianAltPhone ? normalizePhone(row.guardianAltPhone, dialCode) : null;
      newGuardians.push({
        id: guardianId,
        fullName: row.guardianName.trim(),
        phone,
        altPhone,
        email: null,
        address: null,
        preferredContact: "whatsapp",
        ...stamp,
      });
      // A later sibling of the file finds this guardian.
      known.set(phone, { id: guardianId, fullName: row.guardianName, phone, altPhone });
    }
    payers.add(guardianId);

    const studentId = crypto.randomUUID();
    students.push({
      id: studentId,
      studentNumber: formatStudentNumber(firstNumber + i),
      firstName: row.firstName,
      fatherName: row.fatherName,
      grandfatherName: row.grandfatherName,
      familyName: row.familyName,
      gender: row.gender,
      birthDate: row.birthDate,
      phone: row.phone ? normalizePhone(row.phone, dialCode) : null,
      photoAttachmentId: null,
      notes: row.notes,
      ...stamp,
    });
    links.push({
      studentId,
      guardianId,
      relation: row.guardianRelation,
      isPayer: true,
      isPrimaryContact: true,
      ...stamp,
    });
    enrollments.push({
      studentId,
      academicYearId,
      sectionId: section.id,
      branchId: section.branchId,
      status: "active",
      startDate: row.startDate ?? today,
      ...stamp,
    });
    const identity = options.identityAllowed ? row.identity : null;
    if (identity && Object.values(identity).some((v) => v !== null))
      identities.push({
        ...identity,
        documentNumber: identity.documentNumber === null ? null : normalizeDocumentNumber(identity.documentNumber),
        studentId,
        ...stamp,
      });
  }

  // A thousand rows a statement keeps every insert far below the parameter limit.
  const chunks = <T>(list: T[]) =>
    Array.from({ length: Math.ceil(list.length / 1000) }, (_, i) => list.slice(i * 1000, (i + 1) * 1000));
  for (const c of chunks(newGuardians)) await tx.insertInto("guardians").values(c).execute();
  for (const c of chunks(students)) await tx.insertInto("students").values(c).execute();
  for (const c of chunks(links)) await tx.insertInto("studentGuardians").values(c).execute();
  for (const c of chunks(enrollments)) await tx.insertInto("enrollments").values(c).execute();
  for (const c of chunks(identities)) await tx.insertInto("studentIdentity").values(c).execute();
  // The payer's family account exists from the first child (DEC-024).
  for (const c of chunks([...payers]))
    await tx
      .insertInto("familyAccounts")
      .values(c.map((guardianId) => ({ guardianId, ...stamp })))
      .onConflict((oc) => oc.column("guardianId").doNothing())
      .execute();

  const result: ImportResult = {
    created: students.length,
    guardiansCreated: newGuardians.length,
    linkedToExisting,
    studentIds: students.map((s) => s.id),
  };
  await writeAudit(tx, {
    actorId,
    action: "student.import",
    entityType: "student",
    entityId: actorId,
    branchId,
    after: {
      count: result.created,
      guardiansCreated: result.guardiansCreated,
      linkedToExisting,
      academicYearId,
      studentIds: result.studentIds,
    },
    requestId: ctx.requestId,
  });
  return result;
}
