/**
 * Registering a family (DEC-042, docs/server/02-api.md §7.4.1): the guardian
 * (new or registered) and every child, in ONE transaction that writes
 * everything or nothing, under the client's `Idempotency-Key`: a repeat gets
 * the first answer without writing again.
 *
 * Order inside the transaction (04-transactions.md): the guardian's phone
 * lock (new guardian) or row lock (existing), then the student-number counter
 * (gap-free, so it serializes registrations), then the family account.
 */
import { AppError, conflict, forbidden, notFound, validation } from "@/shared/errors";
import { discountTarget, siblingOrder, suggestDiscounts } from "@/shared/finance";
import { siblingPositionText } from "@/shared/labels";
import { withoutGuardianIdentity } from "@/shared/identity";
import { deriveFullName } from "@/shared/names";
import { can } from "@/shared/permissions";
import { genderPlacementProblem } from "@/shared/placement";
import {
  RegisterFamilyInput,
  hasSensitiveContent,
  type Id,
  type RegisterFamilyResult,
  type Student,
} from "@/shared/schemas";
import { sql } from "kysely";
import type { Tx } from "../../db";
import type { Json } from "../../db/types";
import { requireModule, requirePermission } from "../access";
import { requireOwnPhoto } from "../attachments";
import { writeAudit } from "../audit";
import { runIdempotent } from "../idempotency";
import { blankToNull, parse, type Ctx } from "../setup/common";
import {
  cleanDocument,
  ensureFamilyAccount,
  formatStudentNumber,
  guardianOf,
  lockGuardianPhone,
  sectionInfos,
  storedPhone,
  studentOf,
} from "./common";
import { assertMayGrantDiscount, branchCurrencyOf, financePolicyOf, presetOf, siblingRanksOf } from "../fees/common";
import { setStudentFees } from "../fees/family";
import { guardiansWithPhone } from "./read";
import { requireGuardianIdentityWrite } from "./write";

type Parsed = ReturnType<typeof parseFamily>;
const parseFamily = (raw: unknown) => parse(RegisterFamilyInput, raw);

/**
 * Permission and shape checks that need no lock: every child in one branch
 * and year, and the caller allowed to create what the request carries.
 */
async function checkAccess(ctx: Ctx, data: Parsed): Promise<{ branchId: Id; academicYearId: Id }> {
  const sections = await sectionInfos(ctx.db, [...new Set(data.children.map((c) => c.placement.sectionId))], false);
  const infos = data.children.map((c) => sections.get(c.placement.sectionId));
  const first = infos[0];
  if (infos.some((s) => !s) || !first) throw notFound("الشعبة");
  if (infos.some((s) => s?.branchId !== first.branchId || s?.academicYearId !== first.academicYearId))
    throw validation("سجّل الأبناء في فرع وعام واحد في المرة الواحدة");
  for (const c of data.children) {
    const target = { branchId: first.branchId, sectionId: c.placement.sectionId };
    if (c.identity) requireModule(ctx.modules, "identity");
    requirePermission(ctx.actor, "create", "students", target);
    requirePermission(ctx.actor, "create", "enrollments", target);
    for (const g of [data.guardian, data.otherGuardian?.guardian])
      if (g?.mode === "new") {
        requirePermission(ctx.actor, "create", "guardians", target);
        await requireGuardianIdentityWrite(ctx, null, g.data, first.branchId);
      }
  }
  if (data.fees) {
    requireModule(ctx.modules, "fees");
    requirePermission(ctx.actor, "update", "fees", { branchId: first.branchId });
  }
  return { branchId: first.branchId, academicYearId: first.academicYearId };
}

/** Takes the next student number; the counter row lock lasts to the end of the transaction. */
async function nextStudentNumber(tx: Tx): Promise<string> {
  const r = await tx
    .updateTable("schoolCounters")
    .set((eb) => ({ lastValue: eb("lastValue", "+", 1) }))
    .where("name", "=", "student_number")
    .returning("lastValue")
    .executeTakeFirstOrThrow();
  return formatStudentNumber(r.lastValue);
}

export async function registerFamily(ctx: Ctx, raw: unknown): Promise<RegisterFamilyResult> {
  const data = parseFamily(raw);
  const { branchId, academicYearId } = await checkAccess(ctx, data);

  const out = await runIdempotent(
    ctx.db,
    {
      userId: ctx.actor.userId,
      key: data.idempotencyKey,
      route: "POST /registrations/family",
      body: data,
      now: ctx.now,
    },
    async (tx) => ({ status: 201, body: await registerInTransaction(tx, ctx, data, branchId, academicYearId) }),
  );
  const body = out.body as RegisterFamilyResult;
  return out.replayed ? { ...body, replayed: true } : body;
}

type GuardianInput = Parsed["guardian"];

/** Both phones before either is looked up, in one order, so two registrations never wait on each other. */
async function lockNewPhones(tx: Tx, branchId: Id, guardians: readonly (GuardianInput | undefined)[]): Promise<void> {
  const phones = new Set<string>();
  for (const g of guardians)
    if (g?.mode === "new") phones.add(await storedPhone(tx, branchId, g.data.phone, "رقم هاتف ولي الأمر"));
  for (const phone of [...phones].sort()) await lockGuardianPhone(tx, phone);
}

/** The guardian picked, or the one typed in (whose phone is already locked). */
async function resolveGuardian(tx: Tx, ctx: Ctx, branchId: Id, input: GuardianInput): Promise<Id> {
  if (input.mode === "existing") {
    const g = await tx.selectFrom("guardians").select("id").where("id", "=", input.guardianId).forUpdate().executeTakeFirst();
    if (!g) throw notFound("ولي الأمر");
    return g.id;
  }
  const g = input.data;
  const phone = await storedPhone(tx, branchId, g.phone, "رقم هاتف ولي الأمر");
  const altPhone = blankToNull(g.altPhone) === null ? null : await storedPhone(tx, branchId, g.altPhone ?? "", "الرقم البديل");
  const dup = (await guardiansWithPhone(tx, phone))[0];
  if (dup && !input.confirmDuplicatePhone)
    throw conflict("يوجد ولي أمر مسجل بنفس رقم الهاتف", { guardianId: dup.id });
  const documentNumber = await cleanDocument(tx, branchId, g);
  const made = await tx
    .insertInto("guardians")
    .values({
      fullName: g.fullName.trim(),
      phone,
      altPhone,
      email: g.email,
      address: g.address,
      preferredContact: g.preferredContact,
      nationality: g.nationality ?? null,
      documentType: g.documentType ?? null,
      documentNumber: documentNumber ?? null,
      createdBy: ctx.actor.userId,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  await writeAudit(tx, {
    actorId: ctx.actor.userId,
    action: "guardian.create",
    entityType: "guardian",
    entityId: made.id,
    branchId,
    after: withoutGuardianIdentity(guardianOf(made)),
    requestId: ctx.requestId,
  });
  return made.id;
}

async function registerInTransaction(
  tx: Tx,
  ctx: Ctx,
  data: Parsed,
  branchId: Id,
  academicYearId: Id,
): Promise<RegisterFamilyResult> {
  const actorId = ctx.actor.userId;
  const sections = await sectionInfos(tx, [...new Set(data.children.map((c) => c.placement.sectionId))], true);

  /* the guardians: the payer, then the other one */
  await lockNewPhones(tx, branchId, [data.guardian, data.otherGuardian?.guardian]);
  const guardianId = await resolveGuardian(tx, ctx, branchId, data.guardian);
  const other = data.otherGuardian
    ? { id: await resolveGuardian(tx, ctx, branchId, data.otherGuardian.guardian), relation: data.otherGuardian.relation }
    : null;
  if (other?.id === guardianId) throw validation("لا يُضاف ولي الأمر نفسه مرتين");

  /* the children, in the order sent (that is the order of registration) */
  const students: Student[] = [];
  const enrollmentIds: Id[] = [];
  for (const child of data.children) {
    const section = sections.get(child.placement.sectionId);
    if (!section || section.archivedAt) throw notFound("الشعبة");
    if (section.academicYearId !== child.placement.academicYearId)
      throw validation("الشعبة لا تتبع العام الدراسي المختار");
    if (section.yearArchived) throw conflict("العام الدراسي مؤرشف: لا يمكن التسجيل فيه");
    if (!section.branchActive) throw conflict("الفرع غير متاح للتسجيل");
    const problem = genderPlacementProblem(child.student.gender, section, section.genderPolicy);
    if (problem) throw validation(problem);
    if (child.student.photoAttachmentId) await requireOwnPhoto(tx, ctx, child.student.photoAttachmentId, null);

    const fullName = deriveFullName(child.student);
    if (!child.confirmDuplicateStudent) {
      const dup = await sql<{ id: Id }>`
        select id from students where birth_date = ${child.student.birthDate}::date
          and arabic_norm(full_name) = arabic_norm(${fullName}) order by created_at, id limit 1`.execute(tx);
      if (dup.rows[0]) throw conflict("يوجد طالب بالاسم وتاريخ الميلاد نفسيهما", { studentId: dup.rows[0].id });
    }
    const target = { branchId: section.branchId, sectionId: section.id };
    if (hasSensitiveContent(child.sensitive) && !can(ctx.actor.grants, "update", "student_sensitive", target))
      throw forbidden("ليست لديك صلاحية تسجيل البيانات الحساسة");
    let identity: (typeof child)["identity"] = null;
    if (child.identity) {
      const documentNumber = await cleanDocument(tx, section.branchId, child.identity);
      identity = { ...child.identity, documentNumber: documentNumber ?? null };
    }
    const hasIdentity = identity !== null && Object.values(identity).some((v) => v !== null);
    if (hasIdentity && !can(ctx.actor.grants, "update", "student_identity", target))
      throw forbidden("ليست لديك صلاحية تسجيل بيانات الهوية");

    const phone =
      child.student.phone === null ? null : await storedPhone(tx, section.branchId, child.student.phone, "هاتف الطالب");
    const studentNumber = await nextStudentNumber(tx);
    const row = await tx
      .insertInto("students")
      .values({
        studentNumber,
        firstName: child.student.firstName,
        fatherName: child.student.fatherName,
        grandfatherName: child.student.grandfatherName,
        familyName: child.student.familyName,
        gender: child.student.gender,
        birthDate: child.student.birthDate,
        phone,
        photoAttachmentId: child.student.photoAttachmentId,
        notes: child.student.notes,
        createdBy: actorId,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    await tx
      .insertInto("studentGuardians")
      .values({
        studentId: row.id,
        guardianId,
        relation: data.relation,
        isPayer: true,
        isPrimaryContact: true,
        createdBy: actorId,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      })
      .execute();
    if (other)
      await tx
        .insertInto("studentGuardians")
        .values({
          studentId: row.id,
          guardianId: other.id,
          relation: other.relation,
          isPayer: false,
          isPrimaryContact: false,
          createdBy: actorId,
          createdAt: ctx.now,
          updatedAt: ctx.now,
        })
        .execute();
    const enrollment = await tx
      .insertInto("enrollments")
      .values({
        studentId: row.id,
        academicYearId: section.academicYearId,
        sectionId: section.id,
        branchId: section.branchId,
        status: "active",
        startDate: child.placement.startDate,
        createdBy: actorId,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    enrollmentIds.push(enrollment.id);
    if (hasSensitiveContent(child.sensitive) && child.sensitive) {
      const s = child.sensitive;
      await tx
        .insertInto("studentSensitive")
        .values({
          studentId: row.id,
          allergies: blankToNull(s.allergies),
          chronicConditions: blankToNull(s.chronicConditions),
          medications: blankToNull(s.medications),
          otherNotes: blankToNull(s.otherNotes),
          pickupRestrictions: sql<Json>`${JSON.stringify(s.pickupRestrictions)}::jsonb`,
          createdBy: actorId,
          createdAt: ctx.now,
          updatedAt: ctx.now,
        })
        .execute();
    }
    if (hasIdentity && identity)
      await tx
        .insertInto("studentIdentity")
        .values({ ...identity, studentId: row.id, createdBy: actorId, createdAt: ctx.now, updatedAt: ctx.now })
        .execute();
    const student = studentOf(row);
    students.push(student);
    await writeAudit(tx, {
      actorId,
      action: "student.register",
      entityType: "student",
      entityId: row.id,
      branchId: section.branchId,
      after: { ...student, guardianIds: other ? [guardianId, other.id] : [guardianId], payerGuardianId: guardianId, sectionId: section.id },
      requestId: ctx.requestId,
    });
  }

  /* the payer's family account exists from the first child (DEC-024) */
  const familyAccountId = await ensureFamilyAccount(tx, ctx, guardianId);

  /* the fees, the sibling discount over the whole family and the dates */
  let feesFamilyId: Id | null = null;
  if (data.fees) {
    const fees = data.fees;
    try {
      // Ranks over every child of the guardian enrolled this year, the new ones included: the
      // discount follows the real order after the insert, not the order typed.
      const ranks = await siblingRanksOf(tx, guardianId, academicYearId);
      const policy = await financePolicyOf(tx);
      const presets = (await tx.selectFrom("discountPresets").selectAll().orderBy("createdAt").orderBy("id").execute()).map(presetOf);
      const feeKinds = new Map(
        (await tx.selectFrom("feeItems").select(["id", "kind"]).execute()).map((f) => [f.id, f.kind] as const),
      );
      for (const [i, student] of students.entries()) {
        const mine = fees.children[i];
        const enrollmentId = enrollmentIds[i];
        if (!mine || !enrollmentId) throw validation("رسوم كل ابن مطلوبة");
        const currency = await branchCurrencyOf(tx, branchId);
        const discounts = [];
        if (mine.applySiblingDiscount) {
          await assertMayGrantDiscount(tx, ctx);
          const target = discountTarget(mine.items.map((it) => ({ ...it, kind: feeKinds.get(it.feeItemId) ?? "" })));
          const order = siblingOrder(ranks, student.id, policy.siblingOrderBy);
          if (target)
            for (const presetId of suggestDiscounts({ children: ranks }, { studentId: student.id, currency }, presets, policy.siblingOrderBy)) {
              const p = presets.find((x) => x.id === presetId);
              if (!p) continue;
              discounts.push({
                feeItemId: target.feeItemId,
                kind: p.kind,
                inputMode: p.type,
                amountMinor: p.type === "amount" ? Math.round(p.value) : null,
                percent: p.type === "percent" ? p.value : null,
                presetId: p.id,
                reason: `${p.name} (${siblingPositionText(order, policy.siblingOrderBy)})`,
              });
            }
        }
        const last = i === students.length - 1;
        // The dates belong to the whole family: set once, after every charge.
        const res = await setStudentFees(tx, ctx, {
          studentId: student.id,
          enrollmentId,
          items: mine.items,
          discounts,
          schedule: last ? fees.schedule : "keep",
          scheduleLines: last ? fees.scheduleLines : null,
        });
        feesFamilyId = res.familyAccountId;
      }
    } catch (e) {
      // Nothing is saved; the form shows this on the fees step.
      if (e instanceof AppError) throw new AppError(e.code, e.message, { step: "fees", details: e.details });
      throw e;
    }
  }

  await writeAudit(tx, {
    actorId,
    action: "family.register",
    entityType: "guardian",
    entityId: guardianId,
    branchId,
    after: { idempotencyKey: data.idempotencyKey, studentIds: students.map((s) => s.id), withFees: data.fees !== null },
    requestId: ctx.requestId,
  });
  return { guardianId, familyAccountId: data.fees ? (feesFamilyId ?? familyAccountId) : null, students, replayed: false };
}
