import { describe, expect, it } from "vitest";
import {
  nextSectionNames,
  suggestYear,
  suggestYearName,
  yearInputSchema,
} from "./academicSetup";
import { sectionGenderProblem, sectionGendersFor } from "./placement";

const others = [
  { name: "2026–2027", startDate: "2026-08-30", endDate: "2027-06-10" },
];
const input = (over: Record<string, unknown> = {}) => ({
  name: "2027–2028",
  startDate: "2027-08-30",
  endDate: "2028-06-10",
  terms: [],
  ...over,
});
const messages = (value: unknown) => {
  const r = yearInputSchema(others).safeParse(value);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};

describe("year rules", () => {
  it("accepts a clean year with terms", () => {
    expect(
      messages(
        input({
          terms: [
            { name: "الأول", startDate: "2027-08-30", endDate: "2028-01-15" },
            { name: "الثاني", startDate: "2028-01-16", endDate: "2028-06-10" },
          ],
        }),
      ),
    ).toEqual([]);
  });

  it("end after start, no overlap, no duplicate name", () => {
    expect(messages(input({ endDate: "2027-08-30" }))[0]).toContain(
      "بعد البداية",
    );
    expect(messages(input({ startDate: "2027-06-10" }))[0]).toContain("يتداخل");
    expect(messages(input({ name: "2026–2027" }))).toContain(
      "يوجد عام بهذا الاسم",
    );
  });

  it("a receipt code of its own: a summer year beside 2026/27 is refused, the years around it are not", () => {
    const summer = input({ name: "صيف 2026", startDate: "2026-06-15", endDate: "2026-08-15" });
    expect(messages(summer)).toEqual([expect.stringContaining("رمز العام 2627، وهو رمز «2026–2027»")]);
    expect(messages(input({ name: "2025–2026", startDate: "2025-08-31", endDate: "2026-06-11" }))).toEqual([]);
    expect(messages(input({ name: "صيف 2027", startDate: "2027-06-15", endDate: "2027-08-15" }))).toEqual([]);
    // An overlap is said once, as an overlap.
    expect(messages(input({ name: "داخله", startDate: "2026-09-01", endDate: "2027-05-01" }))).toEqual([
      "يتداخل العام مع «2026–2027»",
    ]);
  });

  it("terms stay inside the year and do not overlap (touching dates overlap)", () => {
    expect(
      messages(
        input({
          terms: [
            { name: "أ", startDate: "2027-08-01", endDate: "2027-12-01" },
          ],
        }),
      ),
    ).toContain("الفترة يجب أن تقع داخل العام");
    expect(
      messages(
        input({
          terms: [
            { name: "أ", startDate: "2027-09-01", endDate: "2028-01-15" },
            { name: "ب", startDate: "2028-01-15", endDate: "2028-05-01" },
          ],
        }),
      )[0],
    ).toContain("تتداخل");
  });

  it("editing a year ignores itself", () => {
    const r = yearInputSchema([]).safeParse(
      input({
        name: "2026–2027",
        startDate: "2026-08-30",
        endDate: "2027-06-10",
      }),
    );
    expect(r.success).toBe(true);
  });
});

describe("year suggestions", () => {
  it("names", () => {
    expect(suggestYearName("2026-08-30", "2027-06-10")).toBe("2026–2027");
    expect(suggestYearName("2026-01-10", "2026-12-10")).toBe("2026");
  });

  it("the next year follows the latest one", () => {
    expect(suggestYear(others, "2026-12-04")).toEqual({
      name: "2027–2028",
      startDate: "2027-08-30",
      endDate: "2028-06-10",
    });
  });

  it("the first year follows today: after June it is this year's, before it last year's", () => {
    expect(suggestYear([], "2026-12-04").name).toBe("2026–2027");
    expect(suggestYear([], "2027-02-01").name).toBe("2026–2027");
    expect(suggestYear([], "2026-07-15").name).toBe("2026–2027");
  });
});

describe("section names", () => {
  it("continue the sequence", () => {
    expect(nextSectionNames([], 3)).toEqual(["أ", "ب", "ج"]);
    expect(nextSectionNames(["أ", "ب"], 2)).toEqual(["ج", "د"]);
  });

  it("go after the furthest name taken, skipping taken ones, ignoring other names", () => {
    expect(nextSectionNames(["أ", "ج"], 2)).toEqual(["د", "هـ"]);
    expect(nextSectionNames(["الفجر"], 1)).toEqual(["أ"]);
  });

  it("run out cleanly", () => {
    expect(nextSectionNames(["ل", "م"], 5)).toEqual(["ن"]);
  });
});

describe("section gender by branch policy", () => {
  it("lists what each policy allows", () => {
    expect(sectionGendersFor("mixed")).toEqual(["mixed", "boys", "girls"]);
    expect(sectionGendersFor("separated")).toEqual(["boys", "girls"]);
    expect(sectionGendersFor("boys")).toEqual(["boys"]);
    expect(sectionGendersFor("girls")).toEqual(["girls"]);
  });

  it("explains why not", () => {
    expect(sectionGenderProblem("separated", "mixed")).toContain("فصل");
    expect(sectionGenderProblem("boys", "girls")).toContain("للبنين");
    expect(sectionGenderProblem("girls", "boys")).toContain("للبنات");
    expect(sectionGenderProblem("mixed", "girls")).toBeNull();
  });
});
