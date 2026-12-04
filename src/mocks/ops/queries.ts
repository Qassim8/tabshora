/** Read helpers shared by ops and services (joins over the in-memory tables). */
import type {
  CurrencyCode,
  Enrollment,
  ExchangeRate,
  Id,
  IsoDate,
  PaymentAllocation,
} from "@/shared/schemas";
import type { MockDb } from "../types";

export const currentYear = (db: MockDb) =>
  db.academicYears.find((y) => y.isCurrent && y.archivedAt === null);

export const branchCurrency = (db: MockDb, branchId: Id): CurrencyCode => {
  const b = db.branches.find((x) => x.id === branchId);
  return b?.operatingCurrency ?? db.school.referenceCurrency;
};

/** Enrollment of a student that is active, for a year (default: current). */
export function activeEnrollment(
  db: MockDb,
  studentId: Id,
  academicYearId?: Id,
): Enrollment | undefined {
  const yearId = academicYearId ?? currentYear(db)?.id;
  return db.enrollments.find(
    (e) =>
      e.studentId === studentId &&
      e.academicYearId === yearId &&
      e.status === "active",
  );
}

/** Latest enrollment of a student in a year, whatever its status. */
export function latestEnrollment(
  db: MockDb,
  studentId: Id,
  academicYearId: Id,
) {
  return db.enrollments
    .filter(
      (e) => e.studentId === studentId && e.academicYearId === academicYearId,
    )
    .sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
}

export const isEnrolledOn = (e: Enrollment, date: IsoDate) =>
  e.startDate <= date && (e.endDate === null || e.endDate >= date);

/**
 * Allocations that count toward balances: drafts are intentions only.
 * Cancelled payments keep their allocations plus negative reversals.
 */
export function effectiveAllocations(db: MockDb): PaymentAllocation[] {
  const live = new Set(
    db.payments.filter((p) => p.status !== "draft").map((p) => p.id),
  );
  return db.paymentAllocations.filter((a) => live.has(a.paymentId));
}

/** Latest rate on or before `date` for the pair, in either direction. */
export function findRate(
  db: MockDb,
  from: CurrencyCode,
  to: CurrencyCode,
  date: IsoDate,
): ExchangeRate | undefined {
  return db.exchangeRates
    .filter(
      (r) =>
        r.effectiveFrom <= date &&
        ((r.baseCurrency === from && r.quoteCurrency === to) ||
          (r.baseCurrency === to && r.quoteCurrency === from)),
    )
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
}
