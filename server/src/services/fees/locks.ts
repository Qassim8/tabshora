/**
 * The locks of a change to one child's money (04-transactions §0.2): the
 * families first, ids ascending, then the student. The payer is known only by
 * reading it, so it is read, its family locked, and read again: whoever
 * changed it in between held that same family lock.
 */
import { sql } from "kysely";
import { conflict, notFound } from "@/shared/errors";
import type { Id } from "@/shared/schemas";
import type { Tx } from "../../db";
import { lockInOrder } from "../../db/locks";

export const PAYER_MOVED = "تغيّر ولي الأمر الدافع الآن؛ أعد المحاولة";

export async function lockFamilies(tx: Tx, ids: readonly Id[]): Promise<void> {
  await lockInOrder(tx, { families: ids });
}

/** One change at a time per student; after the families, never before them. */
export async function lockStudent(tx: Tx, studentId: Id) {
  const s = await tx.selectFrom("students").selectAll().where("id", "=", studentId).forUpdate().executeTakeFirst();
  if (!s) throw notFound("الطالب");
  return s;
}

export async function payerOf(tx: Tx, studentId: Id): Promise<Id | null> {
  const r = await tx.selectFrom("studentGuardians").select("guardianId").where("studentId", "=", studentId).where("isPayer", "=", true).executeTakeFirst();
  return r?.guardianId ?? null;
}

/** Refuses when the payer is no longer the one whose family was locked. */
export async function assertPayerStill(tx: Tx, studentId: Id, expected: Id | null): Promise<void> {
  if ((await payerOf(tx, studentId)) !== expected) throw conflict(PAYER_MOVED);
}

const familiesOfChild = async (tx: Tx, studentId: Id, academicYearId: Id) =>
  (
    await sql<{ id: Id; currency: string }>`
      select distinct family_account_id as id, currency from charges
      where student_id = ${studentId} and academic_year_id = ${academicYearId}`.execute(tx)
  ).rows.map((r) => ({ id: r.id, currency: r.currency.trim() }));

/**
 * Every family that holds a charge of the child this year (more than one after
 * a payer change), then the child. A payer change that finished while this one
 * waited may have added a family: refused, to be tried again on the new state.
 */
export async function lockChildFamilies(tx: Tx, studentId: Id, academicYearId: Id) {
  const locked = new Set((await familiesOfChild(tx, studentId, academicYearId)).map((f) => f.id));
  await lockFamilies(tx, [...locked]);
  const student = await lockStudent(tx, studentId);
  const families = await familiesOfChild(tx, studentId, academicYearId);
  if (families.some((f) => !locked.has(f.id))) throw conflict(PAYER_MOVED);
  return { student, families };
}
