/**
 * Applying the price list to students who have no fees this year (DEC-025):
 * the preview, and the write that charges the chosen ones in one transaction
 * with one `price_list.apply` audit row. Same rows and messages as the mock.
 */
import { sql } from "kysely";
import { conflict, validation } from "@/shared/errors";
import { allows, type AccessFilter } from "@/shared/permissions";
import { ApplyPriceListInput, type Id, type PriceListApplyRow } from "@/shared/schemas";
import { listAccess } from "../access";
import { writeAudit } from "../audit";
import { runIdempotent } from "../idempotency";
import { ensureFamilyAccount } from "../students/common";
import type { Ctx } from "../setup/common";
import { branchCurrencyOf, type Q } from "./common";
import { setStudentFees } from "./family";

type Candidate = {
  studentId: Id;
  enrollmentId: Id;
  studentNumber: string;
  fullName: string;
  gradeId: Id;
  gradeName: string;
  sectionName: string;
  branchId: Id;
  branchName: string;
  guardianId: Id | null;
  guardianName: string | null;
};

async function applyRows(q: Q, academicYearId: Id, branchIds: Id[]): Promise<(PriceListApplyRow & { enrollmentId: Id; guardianId: Id | null })[]> {
  if (branchIds.length === 0) return [];
  const found = await sql<Candidate>`
    select s.id as "studentId", e.id as "enrollmentId", s.student_number as "studentNumber", s.full_name as "fullName",
      g.id as "gradeId", g.name as "gradeName", sec.name as "sectionName", b.id as "branchId", b.name as "branchName",
      sg.guardian_id as "guardianId", gd.full_name as "guardianName"
    from enrollments e
    join students s on s.id = e.student_id
    join sections sec on sec.id = e.section_id
    join grades g on g.id = sec.grade_id
    join branches b on b.id = e.branch_id
    left join student_guardians sg on sg.student_id = s.id and sg.is_payer
    left join guardians gd on gd.id = sg.guardian_id
    where e.academic_year_id = ${academicYearId} and e.status = 'active' and e.branch_id = any(${branchIds}::uuid[])
      and not exists (select 1 from charges c where c.student_id = s.id and c.academic_year_id = ${academicYearId}
                      and c.kind = 'fee' and c.lifecycle = 'active')
    order by s.student_number, s.id`.execute(q);

  const prices = await sql<{ branchId: Id; gradeId: Id; feeItemId: Id; name: string; amountMinor: number; currency: string }>`
    select p.branch_id as "branchId", p.grade_id as "gradeId", p.fee_item_id as "feeItemId", f.name,
      p.amount_minor as "amountMinor", p.currency
    from price_list_entries p join fee_items f on f.id = p.fee_item_id and f.archived_at is null
    where p.academic_year_id = ${academicYearId} and p.branch_id = any(${branchIds}::uuid[])
    order by p.created_at, p.id`.execute(q);

  const currencies = new Map<Id, string>();
  for (const id of new Set(found.rows.map((r) => r.branchId))) currencies.set(id, await branchCurrencyOf(q, id));

  return found.rows.map((r) => {
    const currency = currencies.get(r.branchId) ?? "";
    const items = prices.rows
      .filter((p) => p.branchId === r.branchId && p.gradeId === r.gradeId && p.currency.trim() === currency)
      .map((p) => ({ feeItemId: p.feeItemId, name: p.name, amountMinor: Number(p.amountMinor) }));
    return {
      studentId: r.studentId,
      enrollmentId: r.enrollmentId,
      guardianId: r.guardianId,
      studentNumber: r.studentNumber,
      fullName: r.fullName,
      gradeName: r.gradeName,
      sectionName: r.sectionName,
      branchName: r.branchName,
      guardianName: r.guardianName,
      currency,
      items,
      totalMinor: items.reduce((s, i) => s + i.amountMinor, 0),
      blockedReason: !r.guardianId ? "لا يوجد ولي أمر دافع" : items.length === 0 ? "لا أسعار لهذا الصف في أسعار الصفوف" : null,
    };
  });
}

async function branchesIn(q: Q, f: AccessFilter, branchId: Id | null): Promise<Id[]> {
  const all = await q.selectFrom("branches").select("id").execute();
  return all.map((b) => b.id).filter((id) => allows(f, { branchId: id }) && (branchId === null || id === branchId));
}

const publicRow = (row: Awaited<ReturnType<typeof applyRows>>[number]): PriceListApplyRow => {
  const out: Partial<typeof row> = { ...row };
  delete out.enrollmentId;
  delete out.guardianId;
  return out as PriceListApplyRow;
};

export async function previewPriceListApply(ctx: Ctx, params: { academicYearId: Id; branchId: Id | null }): Promise<PriceListApplyRow[]> {
  const f = listAccess(ctx.actor, "view", "fees");
  const ids = await branchesIn(ctx.db, f, params.branchId);
  return (await applyRows(ctx.db, params.academicYearId, ids)).map(publicRow);
}

export async function applyPriceList(ctx: Ctx, key: string, raw: unknown): Promise<{ applied: number }> {
  const parsed = ApplyPriceListInput.safeParse(raw);
  if (!parsed.success) throw validation("اختر الطلاب أولاً", parsed.error.issues);
  const input = parsed.data;
  const f = listAccess(ctx.actor, "update", "fees");
  const out = await runIdempotent(
    ctx.db,
    { userId: ctx.actor.userId, key, route: "POST /price-list/apply", body: input, now: ctx.now },
    async (tx) => {
      const chosen = [...new Set(input.studentIds)];
      const ids = await branchesIn(tx, f, null);
      const rows = await applyRows(tx, input.academicYearId, ids);
      const picked = chosen.map((id) => {
        const row = rows.find((r) => r.studentId === id);
        if (!row) throw conflict("طالب لديه رسوم مسبقاً أو خارج نطاقك");
        if (row.blockedReason) throw validation(`${row.fullName}: ${row.blockedReason}`);
        return row;
      });
      // Every family first, ids ascending, so two bulk runs cannot deadlock (§0.2).
      const families: Id[] = [];
      for (const row of picked) if (row.guardianId) families.push(await ensureFamilyAccount(tx, ctx, row.guardianId));
      for (const id of [...new Set(families)].sort())
        await tx.selectFrom("familyAccounts").select("id").where("id", "=", id).forUpdate().execute();
      for (const row of picked)
        await setStudentFees(
          tx,
          ctx,
          {
            studentId: row.studentId,
            enrollmentId: row.enrollmentId,
            items: row.items.map((i) => ({ feeItemId: i.feeItemId, amountMinor: i.amountMinor })),
            discounts: [],
            schedule: "default",
            scheduleLines: null,
          },
          { audit: false },
        );
      await writeAudit(tx, {
        actorId: ctx.actor.userId,
        action: "price_list.apply",
        entityType: "price_list",
        entityId: input.academicYearId,
        after: { academicYearId: input.academicYearId, applied: chosen.length, studentIds: chosen },
        requestId: ctx.requestId,
      });
      return { status: 200, body: { applied: chosen.length } };
    },
  );
  return out.body as { applied: number };
}
