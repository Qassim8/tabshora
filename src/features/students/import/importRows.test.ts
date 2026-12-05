// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  buildSheet,
  buildWorkbook,
  readWorkbook,
  type ReadRow,
} from "@/lib/excel";
import {
  IMPORT_FIELDS,
  autoMap,
  errorWorkbook,
  identityColumnsInFile,
  importFields,
  parseRow,
  splitHeader,
  templateWorkbook,
} from "./importRows";

const HEADERS = [
  "الاسم الأول",
  "اسم الأب",
  "اسم العائلة",
  "الجنس",
  "تاريخ الميلاد",
  "الصف",
  "الشعبة",
  "اسم ولي الأمر",
  "هاتف ولي الأمر",
  "صلة القرابة",
];
const VALID = [
  "سالم",
  "فهد",
  "الحربي",
  "ذكر",
  "14/03/2016",
  "الثالث الابتدائي",
  "أ",
  "فهد الحربي",
  "0501234567",
  "الأب",
];
const mapping = autoMap(HEADERS);
const rowOf = (cells: ReadRow["cells"], number = 2): ReadRow => ({
  number,
  cells,
});
const parse = (cells: ReadRow["cells"]) =>
  parseRow(rowOf(cells), mapping, { identity: false });
const errors = (r: ReturnType<typeof parse>) =>
  r.issues.filter((i) => i.level === "error");

describe("column mapping", () => {
  it("matches headers by name, in any order, with aliases and spelling variants", () => {
    const m = autoMap(["جوال ولي الأمر", "الاسم الاول ", "اللقب", "x"]);
    expect(m.guardianPhone).toBe(0);
    expect(m.firstName).toBe(1);
    expect(m.familyName).toBe(2);
    expect(m.fatherName).toBeNull();
  });

  it("lists identity columns present in the file (to ignore them with a warning)", () => {
    expect(
      identityColumnsInFile([...HEADERS, "رقم الوثيقة", "الجنسية"]),
    ).toEqual(["الجنسية", "رقم الوثيقة"]);
    expect(importFields(false).some((f) => f.identity)).toBe(false);
  });
});

describe("row parsing", () => {
  it("a valid row becomes an ImportRowInput with labels mapped and dates normalised", () => {
    const r = parse(VALID);
    expect(errors(r)).toEqual([]);
    expect(r.input).toMatchObject({
      rowNumber: 2,
      gender: "male",
      birthDate: "2016-03-14",
      guardianRelation: "father",
      guardianPhone: "0501234567",
      identity: null,
    });
  });

  it("reads Arabic digits, Date cells (UTC) and Excel serials", () => {
    const arabic = [...VALID];
    arabic[4] = "١٤/٠٣/٢٠١٦";
    arabic[8] = "٠٥٠١٢٣٤٥٦٧";
    expect(parse(arabic).input).toMatchObject({
      birthDate: "2016-03-14",
      guardianPhone: "0501234567",
    });
    const asDate = [...VALID] as ReadRow["cells"];
    asDate[4] = new Date(Date.UTC(2016, 2, 14));
    expect(parse(asDate).input?.birthDate).toBe("2016-03-14");
    const serial = [...VALID] as ReadRow["cells"];
    serial[4] = 42443; // 2016-03-14
    expect(parse(serial).input?.birthDate).toBe("2016-03-14");
  });

  it("errors per field in Arabic: missing name, unknown gender, bad date", () => {
    const bad = [...VALID];
    bad[0] = "";
    bad[3] = "غير معروف";
    bad[4] = "31/02/2016";
    const r = parse(bad);
    expect(r.input).toBeNull();
    const byField = Object.fromEntries(
      errors(r).map((i) => [i.field, i.message]),
    );
    expect(byField.firstName).toContain("الاسم الأول");
    expect(byField.gender).toContain("الجنس");
    expect(byField.birthDate).toContain("تاريخ الميلاد");
  });

  it("a phone that came as a number is kept but flagged for review", () => {
    const n = [...VALID] as ReadRow["cells"];
    n[8] = 501234567; // the leading zero is gone
    const r = parse(n);
    expect(r.input?.guardianPhone).toBe("501234567");
    expect(r.issues).toContainEqual({
      level: "warning",
      field: "guardianPhone",
      message: "هاتف ولي الأمر: قد يكون الرقم فقد صفره البادئ — راجعه",
    });
    const sci = [...VALID] as ReadRow["cells"];
    sci[8] = 9.66501234567e11;
    expect(parse(sci).issues.some((i) => i.level === "warning")).toBe(true);
  });

  it("identity columns: read when allowed, ignored when not", () => {
    const headers = [...HEADERS, "الجنسية", "نوع الوثيقة", "رقم الوثيقة"];
    const cells = [...VALID, "السعودية", "الهوية الوطنية", 1012345678];
    const full = autoMap(headers);
    const allowed = parseRow(rowOf(cells), full, { identity: true });
    expect(allowed.issues.filter((i) => i.level === "error")).toEqual([]);
    expect(allowed.input?.identity).toMatchObject({
      nationality: "SA",
      documentType: "national_id",
      documentNumber: "1012345678",
    });
    expect(allowed.issues.some((i) => i.field === "documentNumber")).toBe(true);
    const ignored = parseRow(rowOf(cells), full, { identity: false });
    expect(ignored.input?.identity).toBeNull();
    expect(ignored.issues).toEqual([]);
  });
});

describe("files", () => {
  it("template: columns and instructions; identity columns only when allowed", () => {
    const [students, help] = templateWorkbook(false);
    expect(students?.headers).toEqual(importFields(false).map((f) => f.header));
    expect(students?.headers).not.toContain("رقم الوثيقة");
    expect(help?.name).toBe("تعليمات");
    expect(templateWorkbook(true)[0]?.headers).toContain("رقم الوثيقة");
    expect(templateWorkbook(true)[0]?.headers).toHaveLength(
      IMPORT_FIELDS.length,
    );
  });

  it("a written file reads back: row numbers kept, errors found, error file built", async () => {
    type R = string[];
    const bad = [...VALID];
    bad[3] = "؟";
    const buffer = await buildWorkbook([
      buildSheet({
        name: "الطلاب",
        columns: HEADERS.map((header, i) => ({
          header,
          type: "text" as const,
          value: (r: R) => r[i] ?? null,
        })),
        rows: [VALID, bad, VALID.map((c, i) => (i === 0 ? "ريان" : c))],
      }),
    ]);
    const [sheet] = await readWorkbook(buffer);
    const { headers, body } = splitHeader(sheet?.rows ?? []);
    expect(headers).toEqual(HEADERS);
    const rows = body.map((r) =>
      parseRow(r, autoMap(headers), { identity: false }),
    );
    expect(rows.map((r) => r.rowNumber)).toEqual([2, 3, 4]);
    expect(rows.map((r) => r.input !== null)).toEqual([true, false, true]);

    const failed = rows.filter((r) => r.input === null);
    const [errorSheet] = errorWorkbook(headers, failed);
    expect(errorSheet?.headers.slice(0, 2)).toEqual([
      "رقم الصف في الملف",
      "الأخطاء",
    ]);
    expect(errorSheet?.rows[0]?.[0]?.value).toBe(3);
    expect(String(errorSheet?.rows[0]?.[1]?.value)).toContain("الجنس");
    expect(errorSheet?.rows[0]?.[2]?.value).toBe("سالم");
  });
});
