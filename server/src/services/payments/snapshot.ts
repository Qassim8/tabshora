/**
 * The receipt as it is printed, frozen when the payment is approved (DEC-023):
 * names, grades, the year's figures after the payment and the next date. A
 * reprint reads this copy, never today's data. The same content as the mock's
 * `buildReceiptSnapshot`.
 */
import { sql } from "kysely";
import type { AcademicYear, Id, IsoDate, PaymentLine, ReceiptSnapshot } from "@/shared/schemas";
import type { Tx } from "../../db";
import { summariesOf, type LoadedFamily } from "../fees/families";
import { day } from "../setup/common";
import { amountOfLines } from "./common";
import { nextDueOf } from "./family";

export async function buildReceipt(
  tx: Tx,
  a: {
    payment: { id: Id; branchId: Id; currency: string };
    lines: readonly PaymentLine[];
    /** The family with this payment already counted. */
    family: LoadedFamily;
    year: Pick<AcademicYear, "id" | "name" | "startDate" | "endDate">;
    receivedById: Id;
    today: IsoDate;
  },
): Promise<ReceiptSnapshot> {
  const { payment, family, year } = a;
  const school = await tx.selectFrom("schoolSettings").selectAll().executeTakeFirstOrThrow();
  const branch = await tx.selectFrom("branches").select(["name", "address", "phone"]).where("id", "=", payment.branchId).executeTakeFirstOrThrow();
  const user = await tx.selectFrom("users").select("fullName").where("id", "=", a.receivedById).executeTakeFirst();

  // The payer's children of that year: enrolled in it, or with fees of it.
  const children = await sql<{ studentId: Id; fullName: string; gradeName: string | null; sectionName: string | null }>`
    select s.id as "studentId", s.full_name as "fullName", e.grade_name as "gradeName", e.section_name as "sectionName"
    from student_guardians sg join students s on s.id = sg.student_id
    left join lateral (
      select g.name as grade_name, sec.name as section_name
      from enrollments e join sections sec on sec.id = e.section_id join grades g on g.id = sec.grade_id
      where e.student_id = s.id and e.academic_year_id = ${year.id}
      order by (e.status = 'active') desc, e.start_date desc, e.id limit 1) e on true
    where sg.guardian_id = ${family.guardian.id} and sg.is_payer
      and (e.section_name is not null
        or exists (select 1 from charges c where c.student_id = s.id and c.lifecycle = 'active' and c.academic_year_id = ${year.id}))
    order by sg.created_at, s.student_number`.execute(tx);

  const earlier = await sql<{ number: string; receivedOn: string; amountMinor: string }>`
    select p.number, p.received_on as "receivedOn",
      (select sum(coalesce(l.converted_amount_minor, l.amount_minor)) from payment_lines l where l.payment_id = p.id) as "amountMinor"
    from payments p
    where p.family_account_id = ${family.account.id} and p.currency = ${payment.currency} and p.status = 'approved'
      and p.id <> ${payment.id} and p.received_on between ${year.startDate} and ${year.endDate}
    order by p.received_on, p.approved_at, p.sequence_no`.execute(tx);

  const summary = summariesOf(family, a.today, year.id).find((s) => s.currency === payment.currency);
  return {
    school: {
      name: school.name,
      logoAttachmentId: school.logoAttachmentId,
      address: school.address,
      phone: school.phone,
      taxNumber: school.taxNumber,
      commercialRegister: school.commercialRegister,
      footer: school.receiptFooter,
    },
    branch,
    academicYearName: year.name,
    payer: { guardianId: family.guardian.id, fullName: family.guardian.fullName, phone: family.guardian.phone, payerNumber: family.account.payerNumber },
    children: children.rows,
    amountMinor: amountOfLines(a.lines),
    lines: a.lines.map((l) => ({
      method: l.method,
      amountMinor: l.convertedAmountMinor ?? l.amountMinor,
      reference: l.reference,
      foreign: l.foreign,
    })),
    receivedByName: user?.fullName ?? "—",
    earlierPayments: earlier.rows.map((p) => ({ number: p.number, receivedOn: day(p.receivedOn), amountMinor: Number(p.amountMinor) })),
    totals: {
      netMinor: summary?.netMinor ?? 0,
      paidMinor: summary?.paidMinor ?? 0,
      remainingMinor: summary?.remainingMinor ?? 0,
      overdueMinor: summary?.hasSchedule ? summary.overdueMinor : 0,
      creditMinor: summary?.creditMinor ?? 0,
    },
    nextDue: nextDueOf(family, year.id, payment.currency, a.today),
  };
}
