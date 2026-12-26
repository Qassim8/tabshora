/**
 * Changing students and guardians (docs/server/02-api.md §7.4): the student's
 * own data, health notes, identity, the guardian's data, and who is linked to
 * a child and who pays. Each change is one transaction that also writes the
 * audit entry; health and identity values never reach the audit log
 * (DEC-012, DEC-015): only the names of the fields that changed.
 */
import { sql } from "kysely";
import { AppError, conflict, forbidden, notFound, validation } from "@/shared/errors";
import { GUARDIAN_IDENTITY_KEYS, hasGuardianIdentityInput, withoutGuardianIdentity } from "@/shared/identity";
import { deriveFullName } from "@/shared/names";
import { can } from "@/shared/permissions";
import {
  AddGuardianLinkInput,
  MAX_GUARDIANS_PER_STUDENT,
  UpdateGuardianInput,
  UpdateStudentInput,
  UpdateStudentIdentityInput,
  UpdateStudentSensitiveInput,
  type Guardian,
  type Id,
  type Student,
  type StudentGuardian,
  type StudentIdentity,
  type StudentSensitive,
} from "@/shared/schemas";
import type { Db, Tx } from "../../db";
import type { Json } from "../../db/types";
import { listAccess, requireModule, requirePermission } from "../access";
import { requireOwnPhoto } from "../attachments";
import { writeAudit } from "../audit";
import { inTransaction } from "../../db/transaction";
import { familyOfGuardian } from "../fees/common";
import { assertPayerStill, lockFamilies, payerOf } from "../fees/locks";
import { blankToNull, parse, whenTables, type Ctx } from "../setup/common";
import {
  cleanDocument,
  ensureFamilyAccount,
  guardianIdentityAllowed,
  guardianOf,
  guardianReachableOf,
  identityOf,
  linkOf,
  lockGuardianPhone,
  placementOf,
  sensitiveOf,
  shapeGuardian,
  storedPhone,
  studentOf,
} from "./common";
import { guardiansWithPhone } from "./read";

async function lockedStudent(tx: Tx, id: Id) {
  const s = await tx.selectFrom("students").selectAll().where("id", "=", id).forUpdate().executeTakeFirst();
  if (!s) throw notFound("الطالب");
  return s;
}

/* ---------- the student ---------- */

export async function updateStudent(ctx: Ctx, id: Id, raw: unknown): Promise<Student> {
  const input = parse(UpdateStudentInput, raw);
  const stored = await ctx.db.selectFrom("students").select("id").where("id", "=", id).executeTakeFirst();
  if (!stored) throw notFound("الطالب");
  const place = await placementOf(ctx.db, id);
  requirePermission(ctx.actor, "update", "students", place ?? undefined);
  return inTransaction(ctx.db, async (tx) => {
    const before = studentOf(await lockedStudent(tx, id));
    const next = { ...before, ...input };
    const fullName = deriveFullName(next);
    if (input.photoAttachmentId) await requireOwnPhoto(tx, ctx, input.photoAttachmentId, id);
    if (fullName !== before.fullName || next.birthDate !== before.birthDate) {
      const dup = await sql<{ id: Id }>`
        select id from students where id <> ${id} and birth_date = ${next.birthDate}::date
          and arabic_norm(full_name) = arabic_norm(${fullName}) limit 1`.execute(tx);
      if (dup.rows[0]) throw conflict("يوجد طالب آخر بالاسم وتاريخ الميلاد نفسيهما");
    }
    // The phone is read in the country of the branch the student attends now.
    const phone =
      input.phone === undefined
        ? undefined
        : input.phone === null
          ? null
          : await storedPhone(tx, place?.branchId ?? null, input.phone, "هاتف الطالب");
    const patch = {
      ...(input.firstName !== undefined ? { firstName: input.firstName } : {}),
      ...(input.fatherName !== undefined ? { fatherName: input.fatherName } : {}),
      ...(input.grandfatherName !== undefined ? { grandfatherName: input.grandfatherName } : {}),
      ...(input.familyName !== undefined ? { familyName: input.familyName } : {}),
      ...(input.gender !== undefined ? { gender: input.gender } : {}),
      ...(input.birthDate !== undefined ? { birthDate: input.birthDate } : {}),
      ...(input.photoAttachmentId !== undefined ? { photoAttachmentId: input.photoAttachmentId } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      ...(phone !== undefined ? { phone } : {}),
    };
    const row =
      Object.keys(patch).length === 0
        ? await tx.selectFrom("students").selectAll().where("id", "=", id).executeTakeFirstOrThrow()
        : await tx
            .updateTable("students")
            .set({ ...patch, updatedAt: ctx.now })
            .where("id", "=", id)
            .returningAll()
            .executeTakeFirstOrThrow();
    const after = studentOf(row);
    await writeAudit(tx, {
      actorId: ctx.actor.userId,
      action: "student.update",
      entityType: "student",
      entityId: id,
      branchId: place?.branchId ?? null,
      before,
      after,
      requestId: ctx.requestId,
    });
    return after;
  });
}

const textKeys = ["allergies", "chronicConditions", "medications", "otherNotes"] as const;

export async function updateSensitive(ctx: Ctx, id: Id, raw: unknown): Promise<StudentSensitive> {
  const input = parse(UpdateStudentSensitiveInput, raw);
  const stored = await ctx.db.selectFrom("students").select("id").where("id", "=", id).executeTakeFirst();
  if (!stored) throw notFound("الطالب");
  const place = await placementOf(ctx.db, id);
  requirePermission(ctx.actor, "update", "student_sensitive", place ?? undefined);
  const values = {
    allergies: blankToNull(input.allergies),
    chronicConditions: blankToNull(input.chronicConditions),
    medications: blankToNull(input.medications),
    otherNotes: blankToNull(input.otherNotes),
    pickupRestrictions: input.pickupRestrictions,
  };
  return inTransaction(ctx.db, async (tx) => {
    await lockedStudent(tx, id);
    const row = await tx.selectFrom("studentSensitive").selectAll().where("studentId", "=", id).forUpdate().executeTakeFirst();
    const changed: string[] = textKeys.filter((k) => (row?.[k] ?? null) !== values[k]);
    if (JSON.stringify(row?.pickupRestrictions ?? []) !== JSON.stringify(values.pickupRestrictions))
      changed.push("pickupRestrictions");
    const set = { ...values, pickupRestrictions: sql<Json>`${JSON.stringify(values.pickupRestrictions)}::jsonb` };
    const saved = row
      ? await tx.updateTable("studentSensitive").set({ ...set, updatedAt: ctx.now }).where("studentId", "=", id).returningAll().executeTakeFirstOrThrow()
      : await tx
          .insertInto("studentSensitive")
          .values({ ...set, studentId: id, createdBy: ctx.actor.userId, createdAt: ctx.now, updatedAt: ctx.now })
          .returningAll()
          .executeTakeFirstOrThrow();
    if (changed.length > 0)
      await writeAudit(tx, {
        actorId: ctx.actor.userId,
        action: "student.sensitive.update",
        entityType: "student",
        entityId: id,
        branchId: place?.branchId ?? null,
        after: { changedFields: changed },
        requestId: ctx.requestId,
      });
    return sensitiveOf(saved);
  });
}

const IDENTITY_FIELDS = [
  "nationality",
  "documentType",
  "documentNumber",
  "issueDate",
  "expiryDate",
  "issuePlace",
  "placeOfBirth",
  "motherFullName",
] as const;

export async function updateIdentity(ctx: Ctx, id: Id, raw: unknown): Promise<StudentIdentity> {
  requireModule(ctx.modules, "identity");
  const input = parse(UpdateStudentIdentityInput, raw);
  const stored = await ctx.db.selectFrom("students").select("id").where("id", "=", id).executeTakeFirst();
  if (!stored) throw notFound("الطالب");
  const place = await placementOf(ctx.db, id);
  requirePermission(ctx.actor, "update", "student_identity", place ?? undefined);
  const documentNumber = await cleanDocument(ctx.db, place?.branchId ?? null, input);
  const values = { ...input, documentNumber: documentNumber ?? null };
  return inTransaction(ctx.db, async (tx) => {
    await lockedStudent(tx, id);
    const row = await tx.selectFrom("studentIdentity").selectAll().where("studentId", "=", id).forUpdate().executeTakeFirst();
    const current = row ? identityOf(row) : null;
    const changed = IDENTITY_FIELDS.filter((k) => (current?.[k] ?? null) !== values[k]);
    const saved = row
      ? await tx.updateTable("studentIdentity").set({ ...values, updatedAt: ctx.now }).where("studentId", "=", id).returningAll().executeTakeFirstOrThrow()
      : await tx
          .insertInto("studentIdentity")
          .values({ ...values, studentId: id, createdBy: ctx.actor.userId, createdAt: ctx.now, updatedAt: ctx.now })
          .returningAll()
          .executeTakeFirstOrThrow();
    if (changed.length > 0)
      await writeAudit(tx, {
        actorId: ctx.actor.userId,
        action: "student.identity.update",
        entityType: "student",
        entityId: id,
        branchId: place?.branchId ?? null,
        after: { changedFields: changed },
        requestId: ctx.requestId,
      });
    return identityOf(saved);
  });
}

/* ---------- the guardian ---------- */

/** New or edited guardian identity needs `student_identity:update`. */
export async function requireGuardianIdentityWrite(
  ctx: Ctx,
  guardianId: Id | null,
  input: Partial<Record<(typeof GUARDIAN_IDENTITY_KEYS)[number], unknown>>,
  branchId: Id | null,
): Promise<void> {
  if (!hasGuardianIdentityInput(input)) return;
  requireModule(ctx.modules, "identity");
  const ok = guardianId
    ? await guardianIdentityAllowed(ctx, guardianId, "update")
    : can(ctx.actor.grants, "update", "student_identity", { branchId });
  if (!ok) throw forbidden("ليست لديك صلاحية تعديل بيانات الهوية");
}

export async function updateGuardian(ctx: Ctx, id: Id, raw: unknown): Promise<Guardian> {
  const input = parse(UpdateGuardianInput, raw);
  const f = listAccess(ctx.actor, "update", "guardians");
  const g = await ctx.db.selectFrom("guardians").selectAll().where("id", "=", id).executeTakeFirst();
  const reach = g ? await guardianReachableOf(ctx.db, f, id) : false;
  if (!g || !reach) throw notFound("ولي الأمر");
  const first = await ctx.db
    .selectFrom("studentGuardians")
    .select("studentId")
    .where("guardianId", "=", id)
    .orderBy("createdAt")
    .orderBy("id")
    .executeTakeFirst();
  const branchId = first ? ((await placementOf(ctx.db, first.studentId))?.branchId ?? null) : null;
  await requireGuardianIdentityWrite(ctx, id, input, branchId);

  return inTransaction(ctx.db, async (tx) => {
    const current = await tx.selectFrom("guardians").selectAll().where("id", "=", id).forUpdate().executeTakeFirstOrThrow();
    const before = guardianOf(current);
    const { phone: rawPhone, altPhone: rawAlt, ...rest } = input;
    const patch: Record<string, unknown> = { ...rest };
    if (hasGuardianIdentityInput(rest)) {
      const merged = { ...before, ...rest };
      const number = await cleanDocument(tx, branchId, merged);
      if (typeof rest.documentNumber === "string") patch.documentNumber = number;
    }
    if (rawPhone !== undefined) {
      const phone = await storedPhone(tx, branchId, rawPhone, "رقم هاتف ولي الأمر");
      await lockGuardianPhone(tx, phone);
      const dup = (await guardiansWithPhone(tx, phone)).find((x) => x.id !== id);
      if (dup) throw conflict("رقم الهاتف مسجل لولي أمر آخر", { guardianId: dup.id });
      patch.phone = phone;
    }
    if (rawAlt !== undefined)
      patch.altPhone =
        rawAlt === null || rawAlt.trim() === "" ? null : await storedPhone(tx, branchId, rawAlt, "الرقم البديل");
    const row =
      Object.keys(patch).length === 0
        ? current
        : await tx
            .updateTable("guardians")
            .set({ ...patch, updatedAt: ctx.now })
            .where("id", "=", id)
            .returningAll()
            .executeTakeFirstOrThrow();
    const after = guardianOf(row);
    // Identity values never enter the audit log (DEC-012): field names only.
    await writeAudit(tx, {
      actorId: ctx.actor.userId,
      action: "guardian.update",
      entityType: "guardian",
      entityId: id,
      branchId,
      before: withoutGuardianIdentity(before),
      after: withoutGuardianIdentity(after),
      requestId: ctx.requestId,
    });
    const changed = GUARDIAN_IDENTITY_KEYS.filter((k) => k in patch && before[k] !== after[k]);
    if (changed.length > 0)
      await writeAudit(tx, {
        actorId: ctx.actor.userId,
        action: "guardian.identity.update",
        entityType: "guardian",
        entityId: id,
        branchId,
        after: { changedFields: changed },
        requestId: ctx.requestId,
      });
    return shapeGuardian({ ...ctx, db: ctx.db }, after);
  });
}

/* ---------- links and the payer ---------- */

async function linksOf(tx: Tx, studentId: Id) {
  return tx
    .selectFrom("studentGuardians")
    .selectAll()
    .where("studentId", "=", studentId)
    .orderBy("createdAt")
    .orderBy("id")
    .execute();
}

/** Link an existing or a new guardian. Never the payer: that is `setPayer`. */
export async function linkGuardian(ctx: Ctx, studentId: Id, raw: unknown): Promise<StudentGuardian> {
  const input = parse(AddGuardianLinkInput, raw);
  const s = await ctx.db.selectFrom("students").select("id").where("id", "=", studentId).executeTakeFirst();
  if (!s) throw notFound("الطالب");
  const place = await placementOf(ctx.db, studentId);
  const target = place ?? undefined;
  requirePermission(ctx.actor, "update", "students", target);
  requirePermission(ctx.actor, "update", "guardians", target);
  if (input.guardian.mode === "new") {
    requirePermission(ctx.actor, "create", "guardians", target);
    await requireGuardianIdentityWrite(ctx, null, input.guardian.data, place?.branchId ?? null);
  }
  const branchId = place?.branchId ?? null;
  return inTransaction(ctx.db, async (tx) => {
    await lockedStudent(tx, studentId);
    const existing = await linksOf(tx, studentId);
    if (existing.length >= MAX_GUARDIANS_PER_STUDENT)
      throw validation(`الحد الأقصى ${MAX_GUARDIANS_PER_STUDENT} أولياء أمور`);
    let guardianId: Id;
    if (input.guardian.mode === "existing") {
      const g = await tx.selectFrom("guardians").select("id").where("id", "=", input.guardian.guardianId).executeTakeFirst();
      if (!g) throw notFound("ولي الأمر");
      guardianId = g.id;
    } else {
      const data = input.guardian.data;
      const phone = await storedPhone(tx, branchId, data.phone, "رقم هاتف ولي الأمر");
      await lockGuardianPhone(tx, phone);
      const dup = (await guardiansWithPhone(tx, phone))[0];
      if (dup && !input.guardian.confirmDuplicatePhone)
        throw conflict("يوجد ولي أمر مسجل بنفس رقم الهاتف", { guardianId: dup.id });
      const altPhone = blankToNull(data.altPhone) === null ? null : await storedPhone(tx, branchId, data.altPhone ?? "", "الرقم البديل");
      const documentNumber = await cleanDocument(tx, branchId, data);
      const made = await tx
        .insertInto("guardians")
        .values({
          fullName: data.fullName,
          phone,
          altPhone,
          email: data.email,
          address: data.address,
          preferredContact: data.preferredContact,
          nationality: data.nationality ?? null,
          documentType: data.documentType ?? null,
          documentNumber: documentNumber ?? null,
          createdBy: ctx.actor.userId,
          createdAt: ctx.now,
          updatedAt: ctx.now,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      guardianId = made.id;
      await writeAudit(tx, {
        actorId: ctx.actor.userId,
        action: "guardian.create",
        entityType: "guardian",
        entityId: made.id,
        branchId,
        after: withoutGuardianIdentity(guardianOf(made)),
        requestId: ctx.requestId,
      });
    }
    if (existing.some((l) => l.guardianId === guardianId)) throw conflict("ولي الأمر مرتبط بهذا الطالب بالفعل");
    if (input.isPrimaryContact)
      await tx.updateTable("studentGuardians").set({ isPrimaryContact: false, updatedAt: ctx.now }).where("studentId", "=", studentId).execute();
    const link = await tx
      .insertInto("studentGuardians")
      .values({
        studentId,
        guardianId,
        relation: input.relation,
        isPayer: false,
        isPrimaryContact: input.isPrimaryContact || existing.length === 0,
        createdBy: ctx.actor.userId,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    await writeAudit(tx, {
      actorId: ctx.actor.userId,
      action: "student.guardian.link",
      entityType: "student",
      entityId: studentId,
      branchId,
      after: { guardianId, relation: link.relation, isPrimaryContact: link.isPrimaryContact },
      requestId: ctx.requestId,
    });
    return linkOf(link);
  });
}

export async function unlinkGuardian(ctx: Ctx, studentId: Id, guardianId: Id): Promise<void> {
  const s = await ctx.db.selectFrom("students").select("id").where("id", "=", studentId).executeTakeFirst();
  if (!s) throw notFound("الطالب");
  const place = await placementOf(ctx.db, studentId);
  requirePermission(ctx.actor, "update", "students", place ?? undefined);
  requirePermission(ctx.actor, "update", "guardians", place ?? undefined);
  await inTransaction(ctx.db, async (tx) => {
    await lockedStudent(tx, studentId);
    const links = await linksOf(tx, studentId);
    const link = links.find((l) => l.guardianId === guardianId);
    if (!link) throw notFound("ربط ولي الأمر");
    if (links.length === 1) throw conflict("يجب أن يبقى للطالب ولي أمر واحد على الأقل");
    if (link.isPayer) throw conflict("هذا هو الدافع للرسوم: غيّر الدافع إلى ولي أمر آخر أولاً");
    await tx.deleteFrom("studentGuardians").where("id", "=", link.id).execute();
    if (link.isPrimaryContact) {
      const next = links.find((l) => l.isPayer) ?? links.find((l) => l.id !== link.id);
      if (next)
        await tx.updateTable("studentGuardians").set({ isPrimaryContact: true, updatedAt: ctx.now }).where("id", "=", next.id).execute();
    }
    await writeAudit(tx, {
      actorId: ctx.actor.userId,
      action: "student.guardian.unlink",
      entityType: "student",
      entityId: studentId,
      branchId: place?.branchId ?? null,
      before: { guardianId, relation: link.relation },
      requestId: ctx.requestId,
    });
  });
}

/** Charges of the student that still hold money owed (the payer cannot change silently). */
async function hasUnpaidCharges(tx: Tx | Db, studentId: Id): Promise<boolean> {
  return whenTables(
    tx,
    ["charges", "charge_adjustments", "payment_allocations"],
    async () => {
      const r = await sql<{ n: string }>`
        select count(*) as n from charges c
        where c.student_id = ${studentId} and c.lifecycle = 'active'
          and c.amount_minor + coalesce((select sum(a.amount_minor) from charge_adjustments a where a.charge_id = c.id), 0)
            - coalesce((select sum(p.amount_minor) from payment_allocations p where p.charge_id = c.id), 0) > 0`.execute(tx);
      return Number(r.rows[0]?.n ?? 0) > 0;
    },
    false,
  );
}

/** Exactly one payer per student: the role moves, never doubles or disappears. */
export async function setPayer(ctx: Ctx, studentId: Id, guardianId: Id): Promise<void> {
  const s = await ctx.db.selectFrom("students").select("id").where("id", "=", studentId).executeTakeFirst();
  if (!s) throw notFound("الطالب");
  const place = await placementOf(ctx.db, studentId);
  requirePermission(ctx.actor, "update", "students", place ?? undefined);
  requirePermission(ctx.actor, "update", "guardians", place ?? undefined);
  await inTransaction(ctx.db, async (tx) => {
    // The new payer's account first: opening one takes the number counter,
    // which comes before any family lock (04 §0.2).
    if (!(await linksOf(tx, studentId)).some((l) => l.guardianId === guardianId)) throw notFound("ربط ولي الأمر");
    await ensureFamilyAccount(tx, ctx, guardianId);
    // The payer's family before the student, as every change of money (04 §0.2).
    const seenPayer = await payerOf(tx, studentId);
    const family = seenPayer ? await familyOfGuardian(tx, seenPayer) : undefined;
    if (family) await lockFamilies(tx, [family.id]);
    await lockedStudent(tx, studentId);
    await assertPayerStill(tx, studentId, seenPayer);
    const links = await linksOf(tx, studentId);
    const target = links.find((l) => l.guardianId === guardianId);
    if (!target) throw notFound("ربط ولي الأمر");
    const previous = links.find((l) => l.isPayer);
    if (previous?.id === target.id) return;
    if (await hasUnpaidCharges(tx, studentId))
      throw new AppError(
        "conflict",
        "للطالب رسوم غير مدفوعة: غيّر الدافع واذكر السبب لتنتقل الرسوم إلى ولي الأمر الجديد",
        { code: "payer_has_charges" },
      );
    // Two statements: the partial unique index never sees two payers.
    await tx.updateTable("studentGuardians").set({ isPayer: false, updatedAt: ctx.now }).where("studentId", "=", studentId).where("isPayer", "=", true).execute();
    await tx.updateTable("studentGuardians").set({ isPayer: true, updatedAt: ctx.now }).where("id", "=", target.id).execute();
    await writeAudit(tx, {
      actorId: ctx.actor.userId,
      action: "student.payer.change",
      entityType: "student",
      entityId: studentId,
      branchId: place?.branchId ?? null,
      before: { payerGuardianId: previous?.guardianId ?? null },
      after: { payerGuardianId: guardianId },
      requestId: ctx.requestId,
    });
  });
}
