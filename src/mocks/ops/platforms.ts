import {
  MarkRegistrationInput,
  SavePlatformInput,
  type ExternalPlatform,
  type ExternalRegistration,
  type Id,
} from "@/shared/schemas";
import { conflict, notFound, validation } from "@/shared/errors";
import { lockState } from "@/shared/platformEntry";
import type { MockDb, OpContext } from "../types";
import { writeAudit } from "./audit";

export function requirePlatform(db: MockDb, id: Id): ExternalPlatform {
  const p = db.externalPlatforms.find((x) => x.id === id && x.archivedAt === null);
  if (!p) throw notFound("المنصة");
  return p;
}

export const registrationOf = (
  db: MockDb,
  platformId: Id,
  studentId: Id,
  academicYearId: Id,
): ExternalRegistration | undefined =>
  db.externalRegistrations.find(
    (r) =>
      r.platformId === platformId &&
      r.studentId === studentId &&
      r.academicYearId === academicYearId,
  );

const nameOf = (db: MockDb, userId: Id | null) =>
  db.users.find((u) => u.id === userId)?.fullName ?? "زميل";

/** Creates (or edits) a platform. The field order is the order given. */
export function savePlatform(
  ctx: OpContext,
  id: Id | null,
  raw: SavePlatformInput,
): ExternalPlatform {
  const parsed = SavePlatformInput.safeParse(raw);
  if (!parsed.success)
    throw validation("بيانات المنصة غير صالحة", parsed.error.issues);
  const { name, fields } = parsed.data;
  if (
    ctx.db.externalPlatforms.some(
      (p) => p.id !== id && p.archivedAt === null && p.name === name,
    )
  )
    throw conflict("توجد منصة بهذا الاسم");
  const withIds = fields.map((f) => ({ ...f, id: ctx.newId() }));
  let row = id ? ctx.db.externalPlatforms.find((p) => p.id === id) : undefined;
  if (id && !row) throw notFound("المنصة");
  if (row) {
    Object.assign(row, { name, fields: withIds, updatedAt: ctx.now });
  } else {
    row = {
      id: ctx.newId(),
      name,
      fields: withIds,
      archivedAt: null,
      createdAt: ctx.now,
      updatedAt: ctx.now,
      createdBy: ctx.actorId,
    };
    ctx.db.externalPlatforms.push(row);
  }
  writeAudit(ctx, {
    action: id ? "platform.update" : "platform.create",
    entityType: "external_platform",
    entityId: row.id,
    branchId: null,
    after: { name, fieldCount: fields.length },
  });
  return row;
}

const blankRegistration = (
  ctx: OpContext,
  platformId: Id,
  studentId: Id,
  academicYearId: Id,
): ExternalRegistration => {
  const row: ExternalRegistration = {
    id: ctx.newId(),
    studentId,
    academicYearId,
    platformId,
    status: "pending",
    externalReference: null,
    note: null,
    enteredBy: null,
    enteredAt: null,
    lockedBy: null,
    lockedAt: null,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    createdBy: ctx.actorId,
  };
  ctx.db.externalRegistrations.push(row);
  return row;
};

/**
 * Soft lock: tells colleagues this student is being keyed in. A lock held by
 * someone else is refused; an old one (see LOCK_MINUTES) is taken over.
 * Calling it again renews the lock.
 */
export function lockRegistration(
  ctx: OpContext,
  platformId: Id,
  studentId: Id,
  academicYearId: Id,
): ExternalRegistration {
  requirePlatform(ctx.db, platformId);
  const row =
    registrationOf(ctx.db, platformId, studentId, academicYearId) ??
    blankRegistration(ctx, platformId, studentId, academicYearId);
  if (lockState(row, ctx.actorId, ctx.now) === "other")
    throw conflict(`قيد الإدخال لدى ${nameOf(ctx.db, row.lockedBy)}`, {
      lockedBy: row.lockedBy,
    });
  row.lockedBy = ctx.actorId;
  row.lockedAt = ctx.now;
  return row;
}

/** Releases my lock (a lock held by someone else is left alone). */
export function releaseRegistration(
  ctx: OpContext,
  platformId: Id,
  studentId: Id,
  academicYearId: Id,
): void {
  const row = registrationOf(ctx.db, platformId, studentId, academicYearId);
  if (row?.lockedBy === ctx.actorId) {
    row.lockedBy = null;
    row.lockedAt = null;
  }
}

/** Entered / needs a fix / back to pending. Always audited. */
export function markRegistration(
  ctx: OpContext,
  platformId: Id,
  studentId: Id,
  academicYearId: Id,
  raw: MarkRegistrationInput,
): ExternalRegistration {
  const parsed = MarkRegistrationInput.safeParse(raw);
  if (!parsed.success)
    throw validation(
      parsed.error.issues[0]?.message ?? "بيانات غير صالحة",
      parsed.error.issues,
    );
  requirePlatform(ctx.db, platformId);
  const row =
    registrationOf(ctx.db, platformId, studentId, academicYearId) ??
    blankRegistration(ctx, platformId, studentId, academicYearId);
  if (lockState(row, ctx.actorId, ctx.now) === "other")
    throw conflict(`قيد الإدخال لدى ${nameOf(ctx.db, row.lockedBy)}`, {
      lockedBy: row.lockedBy,
    });
  const { status, externalReference, note } = parsed.data;
  const before = {
    status: row.status,
    hasReference: row.externalReference !== null,
  };
  row.status = status;
  row.externalReference = externalReference || null;
  row.note = status === "needs_fix" ? note : null;
  if (status === "entered") {
    row.enteredBy = ctx.actorId;
    row.enteredAt = ctx.now;
  } else if (status === "pending") {
    row.enteredBy = null;
    row.enteredAt = null;
  }
  row.lockedBy = null;
  row.lockedAt = null;
  row.updatedAt = ctx.now;
  const branchId =
    ctx.db.enrollments.find(
      (e) =>
        e.studentId === studentId &&
        e.academicYearId === academicYearId &&
        e.status === "active",
    )?.branchId ?? null;
  writeAudit(ctx, {
    action: `platform.registration.${status}`,
    entityType: "external_registration",
    entityId: row.id,
    branchId,
    before,
    after: {
      status,
      hasReference: row.externalReference !== null,
      platformId,
      studentId,
    },
    reason: row.note,
  });
  return row;
}

/** Gives a section to an employee for one platform and year (null = unassign). */
export function assignSection(
  ctx: OpContext,
  platformId: Id,
  academicYearId: Id,
  sectionId: Id,
  userId: Id | null,
): void {
  requirePlatform(ctx.db, platformId);
  const section = ctx.db.sections.find((s) => s.id === sectionId);
  if (!section) throw notFound("الشعبة");
  if (userId && !ctx.db.users.some((u) => u.id === userId && u.isActive))
    throw notFound("الموظف");
  const existing = ctx.db.platformAssignments.find(
    (a) =>
      a.platformId === platformId &&
      a.academicYearId === academicYearId &&
      a.sectionId === sectionId,
  );
  if (userId === null) {
    if (existing)
      ctx.db.platformAssignments = ctx.db.platformAssignments.filter(
        (a) => a !== existing,
      );
  } else if (existing) {
    existing.userId = userId;
    existing.updatedAt = ctx.now;
  } else {
    ctx.db.platformAssignments.push({
      id: ctx.newId(),
      platformId,
      academicYearId,
      sectionId,
      userId,
      createdAt: ctx.now,
      updatedAt: ctx.now,
      createdBy: ctx.actorId,
    });
  }
  writeAudit(ctx, {
    action: "platform.assign",
    entityType: "external_platform",
    entityId: platformId,
    branchId: section.branchId,
    after: { sectionId, userId },
  });
}
