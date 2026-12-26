/**
 * The receipt as it is printed, frozen when the payment is approved
 * (DEC-023): names, grades, the year's figures after the payment and the
 * next payment date. A reprint reads this copy, never today's data.
 */
import type {
  AcademicYear,
  IsoDate,
  Payment,
  ReceiptSnapshot,
} from "@/shared/schemas";
import { notFound } from "@/shared/errors";
import { scheduleStatus } from "@/shared/finance";
import { receiptYearOf } from "@/shared/receiptNumber";
import type { MockDb } from "../types";
import {
  childrenOfFamily,
  familyOrThrow,
  familySummaries,
  paymentAmountMinor,
  scheduleOf,
  yearNetPaid,
} from "./family";

/** 128 random bits, base64url, after the key version as on the server: printed in the QR, never guessable. */
export function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return `1${btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

/** The school year of a receipt date (DEC-039), else the current one. */
export function yearOfDate(
  db: MockDb,
  date: IsoDate,
): AcademicYear | undefined {
  return (
    receiptYearOf(db.academicYears, date) ??
    db.academicYears.find((y) => y.isCurrent)
  );
}

export function buildReceiptSnapshot(
  db: MockDb,
  payment: Payment,
  receivedById: string,
  today: IsoDate,
): ReceiptSnapshot {
  const family = familyOrThrow(db, payment.familyAccountId);
  const guardian = db.guardians.find((g) => g.id === family.guardianId);
  if (!guardian) throw notFound("ولي الأمر");
  const branch = db.branches.find((b) => b.id === payment.branchId);
  if (!branch) throw notFound("الفرع");
  const year = yearOfDate(db, payment.receivedOn);
  const school = db.school;

  const children: ReceiptSnapshot["children"] = [];
  for (const studentId of childrenOfFamily(db, family)) {
    const student = db.students.find((s) => s.id === studentId);
    if (!student) continue;
    const enrollments = db.enrollments
      .filter(
        (e) =>
          e.studentId === studentId &&
          (!year || e.academicYearId === year.id),
      )
      .sort(
        (a, b) =>
          Number(b.status === "active") - Number(a.status === "active") ||
          b.startDate.localeCompare(a.startDate),
      );
    const enr = enrollments[0];
    const hasCharges = db.charges.some(
      (c) =>
        c.studentId === studentId &&
        c.lifecycle === "active" &&
        (!year || c.academicYearId === year.id),
    );
    if (!enr && !hasCharges) continue;
    const section = db.sections.find((s) => s.id === enr?.sectionId);
    children.push({
      studentId,
      fullName: student.fullName,
      gradeName: db.grades.find((g) => g.id === section?.gradeId)?.name ?? null,
      sectionName: section?.name ?? null,
    });
  }

  const earlierPayments = db.payments
    .filter(
      (p) =>
        p.id !== payment.id &&
        p.familyAccountId === family.id &&
        p.currency === payment.currency &&
        p.status === "approved" &&
        p.number !== null &&
        (!year ||
          (p.receivedOn >= year.startDate && p.receivedOn <= year.endDate)),
    )
    .sort(
      (a, b) =>
        a.receivedOn.localeCompare(b.receivedOn) ||
        (a.approvedAt ?? "").localeCompare(b.approvedAt ?? ""),
    )
    .map((p) => ({
      number: p.number ?? "",
      receivedOn: p.receivedOn,
      amountMinor: paymentAmountMinor(db, p.id),
    }));

  const summary = familySummaries(db, family.id, today, year?.id).find(
    (s) => s.currency === payment.currency,
  );

  let nextDue: ReceiptSnapshot["nextDue"] = null;
  if (year) {
    const schedule = scheduleOf(db, family.id, year.id, payment.currency);
    if (schedule && schedule.lines.length > 0) {
      const { netMinor, paidMinor } = yearNetPaid(
        db,
        family.id,
        year.id,
        payment.currency,
      );
      const line = scheduleStatus(
        schedule.lines,
        netMinor,
        paidMinor,
        today,
      ).lines.find((l) => l.remainingMinor > 0 && l.dueDate > today);
      if (line)
        nextDue = { dueDate: line.dueDate, amountMinor: line.remainingMinor };
    }
  }

  const lines = db.paymentLines
    .filter((l) => l.paymentId === payment.id)
    .map((l) => ({
      method: l.method,
      amountMinor: l.convertedAmountMinor ?? l.amountMinor,
      reference: l.reference,
      foreign: l.foreign,
    }));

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
    branch: { name: branch.name, address: branch.address, phone: branch.phone },
    academicYearName: year?.name ?? null,
    payer: {
      guardianId: guardian.id,
      fullName: guardian.fullName,
      phone: guardian.phone,
      payerNumber: family.payerNumber,
    },
    children,
    amountMinor: paymentAmountMinor(db, payment.id),
    lines,
    receivedByName:
      db.users.find((u) => u.id === receivedById)?.fullName ?? "—",
    earlierPayments,
    totals: {
      netMinor: summary?.netMinor ?? 0,
      paidMinor: summary?.paidMinor ?? 0,
      remainingMinor: summary?.remainingMinor ?? 0,
      overdueMinor: summary?.hasSchedule ? summary.overdueMinor : 0,
      creditMinor: summary?.creditMinor ?? 0,
    },
    nextDue,
  };
}
