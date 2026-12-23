/**
 * Receipt numbers by school year (DEC-039): `RCPT-{branch code}-{yyyy}-{6 digits}`
 * where `yyyy` is the school year's two start digits and two end digits
 * (`2627` = 2026/27). The counter is per (branch, school year).
 * Pure: the same code runs in the mock and in the server.
 */
import type { AcademicYear } from "./schemas";
import type { IsoDate } from "./schemas";

export const NO_YEAR_FOR_RECEIPT =
  "لا يوجد عام دراسي بعد؛ أضف العام الدراسي من إعدادات المدرسة ثم أعد المحاولة";

type YearSpan = Pick<AcademicYear, "id" | "startDate" | "endDate">;

/**
 * The school year of a receipt dated `date`: the year containing it; between
 * two years (a holiday) the nearest year before it; before the first year (fees
 * collected ahead of a school's first year) the first year; none only when the
 * school has no year at all. Overlapping years: the one that started last.
 */
export function receiptYearOf<T extends YearSpan>(
  years: readonly T[],
  date: IsoDate,
): T | null {
  const byStartDesc = [...years].sort((a, b) =>
    a.startDate < b.startDate ? 1 : a.startDate > b.startDate ? -1 : 0,
  );
  const containing = byStartDesc.find(
    (y) => y.startDate <= date && date <= y.endDate,
  );
  if (containing) return containing;
  const before = years
    .filter((y) => y.endDate < date)
    .sort((a, b) => (a.endDate < b.endDate ? 1 : a.endDate > b.endDate ? -1 : 0));
  if (before[0]) return before[0];
  const first = [...years].sort((a, b) =>
    a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0,
  )[0];
  return first ?? null;
}

/** `2627` for a year that starts in 2026 and ends in 2027. */
export function yearCode(year: Pick<AcademicYear, "startDate" | "endDate">) {
  const start = Number(year.startDate.slice(0, 4));
  const end = Number(year.endDate.slice(0, 4));
  const last = end > start ? end : start + 1;
  const two = (n: number) => String(n % 100).padStart(2, "0");
  return `${two(start)}${two(last)}`;
}

export function formatReceiptNumber(
  branchCode: string,
  year: Pick<AcademicYear, "startDate" | "endDate">,
  sequence: number,
): string {
  return `RCPT-${branchCode}-${yearCode(year)}-${String(sequence).padStart(6, "0")}`;
}

/** DEC-045: refusing a change of dates that changes the code printed on receipts already issued. */
export const yearCodeLocked = (year: Pick<AcademicYear, "startDate" | "endDate">) =>
  `صدرت إيصالات تحمل رمز هذا العام ${yearCode(year)}؛ غيّر اليوم والشهر فقط، وأبقِ سنة البداية وسنة النهاية كما هما`;

/** The counter key of the mock (`paymentSequences`). */
export const counterKey = (branchId: string, academicYearId: string) =>
  `${branchId}/${academicYearId}`;
