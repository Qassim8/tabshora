/**
 * Pure rules of the academic setup (years, terms, section names). The forms
 * and the services use the same functions, so a screen never allows what the
 * service would refuse.
 */
import { z } from "zod";
import { yearCode } from "./receiptNumber";
import { AcademicYearInput, type IsoDate } from "./schemas";

const rangesOverlap = (
  a: { startDate: IsoDate; endDate: IsoDate },
  b: { startDate: IsoDate; endDate: IsoDate },
) => a.startDate <= b.endDate && b.startDate <= a.endDate;

export type YearLike = {
  id?: string;
  name: string;
  startDate: IsoDate;
  endDate: IsoDate;
};

/**
 * The year form's schema for the years that already exist: dates in order,
 * no overlap with another year, no duplicate name, a receipt code of its own
 * (DEC-045: two years with one code would give two receipts the same number),
 * and terms that sit inside the year without overlapping each other.
 */
export function yearInputSchema(others: readonly YearLike[]) {
  return AcademicYearInput.superRefine((year, ctx) => {
    const add = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });
    const datesOk = year.startDate < year.endDate;
    if (!datesOk) add(["endDate"], "تاريخ النهاية يجب أن يكون بعد البداية");

    const sameName = others.find((o) => o.name.trim() === year.name.trim());
    if (sameName) add(["name"], "يوجد عام بهذا الاسم");

    if (datesOk) {
      const clash = others.find((o) => rangesOverlap(o, year));
      if (clash) add(["startDate"], `يتداخل العام مع «${clash.name}»`);
      const sameCode = clash ? undefined : others.find((o) => yearCode(o) === yearCode(year));
      if (sameCode)
        add(
          ["startDate"],
          `أرقام الإيصالات تحمل رمز العام ${yearCode(year)}، وهو رمز «${sameCode.name}»؛ اجعل هذه الفترة ضمن ذلك العام، أو صحّح التواريخ`,
        );
    }

    year.terms.forEach((t, i) => {
      if (t.startDate > t.endDate) {
        add(["terms", i, "endDate"], "نهاية الفترة قبل بدايتها");
        return;
      }
      if (datesOk && (t.startDate < year.startDate || t.endDate > year.endDate))
        add(["terms", i, "startDate"], "الفترة يجب أن تقع داخل العام");
      year.terms.slice(0, i).forEach((prev, j) => {
        if (prev.startDate <= prev.endDate && rangesOverlap(prev, t))
          add(
            ["terms", i, "startDate"],
            `تتداخل الفترة مع «${year.terms[j]?.name ?? ""}»`,
          );
      });
    });
  });
}
export type YearInputSchema = ReturnType<typeof yearInputSchema>;
export type YearFormValues = z.input<YearInputSchema>;

/** "2026–2027", or "2026" when the year starts and ends in the same one. */
export function suggestYearName(start: IsoDate, end: IsoDate): string {
  const a = start.slice(0, 4);
  const b = end.slice(0, 4);
  return a === b ? a : `${a}–${b}`;
}

const shiftYears = (date: IsoDate, years: number): IsoDate =>
  `${String(Number(date.slice(0, 4)) + years).padStart(4, "0")}${date.slice(4)}`;

/**
 * The next year to create: the latest year shifted by one, or, with no years
 * yet, a school year that starts at the end of August of the year `today`
 * belongs to (the second half of the year counts for the new year).
 */
export function suggestYear(
  years: readonly YearLike[],
  today: IsoDate,
): { name: string; startDate: IsoDate; endDate: IsoDate } {
  const last = [...years].sort((a, b) =>
    b.startDate.localeCompare(a.startDate),
  )[0];
  let startDate: IsoDate;
  let endDate: IsoDate;
  if (last) {
    startDate = shiftYears(last.startDate, 1);
    endDate = shiftYears(last.endDate, 1);
  } else {
    const year = Number(today.slice(0, 4)) - (today.slice(5, 7) < "07" ? 1 : 0);
    startDate = `${year}-08-30`;
    endDate = `${year + 1}-06-10`;
  }
  return { name: suggestYearName(startDate, endDate), startDate, endDate };
}

/** Section names in order: أ ب ج د هـ و ز ح ط ي ك ل م ن. */
export const SECTION_NAMES = [
  "أ",
  "ب",
  "ج",
  "د",
  "هـ",
  "و",
  "ز",
  "ح",
  "ط",
  "ي",
  "ك",
  "ل",
  "م",
  "ن",
] as const;

/**
 * The next `count` names after the ones in use: it continues after the
 * furthest name of the sequence already taken (أ، ب → ج، د), skipping any
 * name that is taken. Names outside the sequence are left alone. Returns
 * fewer than `count` when the sequence runs out.
 */
export function nextSectionNames(
  existing: readonly string[],
  count: number,
): string[] {
  const taken = new Set(existing.map((n) => n.trim()));
  let from = -1;
  SECTION_NAMES.forEach((n, i) => {
    if (taken.has(n)) from = i;
  });
  const out: string[] = [];
  for (let i = from + 1; i < SECTION_NAMES.length && out.length < count; i++) {
    const n = SECTION_NAMES[i];
    if (n && !taken.has(n)) out.push(n);
  }
  return out;
}
