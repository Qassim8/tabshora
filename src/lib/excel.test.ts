// @vitest-environment node
import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import {
  buildSheet,
  buildWorkbook,
  cellText,
  dateFromCell,
  excelFileName,
  guardText,
  numberMayBeDamaged,
  readWorkbook,
  toCell,
  unwrapCell,
  type ExcelColumn,
} from "./excel";

type Row = {
  name: string;
  doc: string | null;
  phone: string;
  birth: string;
  due: number;
  n: number;
  notes: string;
};
const columns: ExcelColumn<Row>[] = [
  { header: "الاسم", value: (r) => r.name },
  { header: "الوثيقة", type: "text", value: (r) => r.doc },
  { header: "الهاتف", type: "phone", value: (r) => r.phone },
  { header: "الميلاد", type: "date", value: (r) => r.birth },
  { header: "المستحق", type: "money", decimals: 2, value: (r) => r.due },
  { header: "العدد", type: "number", value: (r) => r.n },
  { header: "ملاحظات", value: (r) => r.notes },
];
const row: Row = {
  name: "أحمد",
  doc: "0012345678",
  phone: "+966501234567",
  birth: "2015-03-01",
  due: 1250050,
  n: 2,
  notes: '=HYPERLINK("http://evil.example","انقر")',
};

describe("writing", () => {
  it("types cells: text keeps zeros, dates are dates, money has decimals", () => {
    const sheet = buildSheet({ name: "الطلاب", columns, rows: [row] });
    const cells = sheet.rows[0] ?? [];
    expect(cells[1]).toEqual({ value: "0012345678", numFmt: "@" });
    expect(cells[2]).toEqual({ value: "+966501234567", numFmt: "@" });
    expect(cells[3]?.value).toEqual(new Date(Date.UTC(2015, 2, 1)));
    expect(cells[4]).toEqual({ value: 12500.5, numFmt: "#,##0.00" });
    expect(cells[5]).toEqual({ value: 2 });
  });

  it("guards against formula injection in text, not in numbers or dates", () => {
    const sheet = buildSheet({ name: "x", columns, rows: [row] });
    expect(sheet.rows[0]?.[6]?.value).toBe(
      `'=HYPERLINK("http://evil.example","انقر")`,
    );
    for (const bad of ["=1+1", "+1", "-2", "@SUM(A1)", "\tx", "\rx"])
      expect(guardText(bad)).toBe(`'${bad}`);
    expect(guardText("أحمد")).toBe("أحمد");
    // A phone that is not strict E.164 gets the guard too.
    expect(toCell({ type: "phone" }, "+9665 = 1").value).toBe("'+9665 = 1");
    // Negative amounts and numbers stay numbers.
    expect(toCell({ type: "money", decimals: 2 }, -500).value).toBe(-5);
    expect(toCell({ type: "number" }, -3).value).toBe(-3);
  });

  it("writes RTL, a frozen header, an autofilter and merged title lines", async () => {
    const sheet = buildSheet({
      name: "الطلاب",
      columns,
      rows: [row, row],
      title: ["مدرسة طبشورة", "الفرع: الرياض"],
    });
    const buffer = await buildWorkbook([sheet]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.getWorksheet("الطلاب");
    if (!ws) throw new Error("no sheet");
    expect(ws.views[0]).toMatchObject({
      state: "frozen",
      ySplit: 3,
      rightToLeft: true,
    });
    expect(ws.autoFilter).toBeTruthy();
    expect(JSON.stringify(ws.autoFilter)).toContain("3");
    expect(ws.getCell("A1").value).toBe("مدرسة طبشورة");
    expect(ws.getCell("A1").isMerged).toBe(true);
    expect(ws.getRow(3).getCell(1).value).toBe("الاسم");
    expect(ws.getRow(4).getCell(2).value).toBe("0012345678");
    expect(ws.getRow(4).getCell(2).numFmt).toBe("@");
    expect(ws.getRow(4).getCell(4).value).toBeInstanceOf(Date);
    expect(ws.getRow(4).getCell(5).value).toBe(12500.5);
  });

  it("names the file safely", () => {
    expect(excelFileName("بيانات الهوية: الرياض", "2026-12-05")).toBe(
      "بيانات-الهوية-الرياض-2026-12-05.xlsx",
    );
  });
});

describe("reading (import normalisation)", () => {
  it("takes off the guard's apostrophe, so our own files read back as written", () => {
    expect(cellText("'+966 55 111 2233")).toBe("+966 55 111 2233");
    expect(cellText("'=HYPERLINK(1)")).toBe("=HYPERLINK(1)");
    expect(cellText("'أحمد")).toBe("'أحمد");
    expect(cellText(guardText("-5"))).toBe("-5");
  });

  it("reads a Date cell with its UTC parts, also at midnight", () => {
    // exceljs gives the calendar day at UTC midnight; local parts could
    // move it to the day before in zones west of UTC.
    expect(dateFromCell(new Date(Date.UTC(2015, 2, 1, 0, 0, 0)))).toBe(
      "2015-03-01",
    );
    expect(dateFromCell(new Date("2015-03-01T23:59:59Z"))).toBe("2015-03-01");
  });

  it("converts an Excel serial number in an unformatted cell", () => {
    expect(dateFromCell(42064)).toBe("2015-03-01");
    expect(dateFromCell(61)).toBe("1900-03-01");
    expect(dateFromCell(45658)).toBe("2025-01-01");
    expect(dateFromCell("42064")).toBe("2015-03-01");
  });

  it("accepts common date texts, Arabic digits included", () => {
    expect(dateFromCell("2015-03-01")).toBe("2015-03-01");
    expect(dateFromCell("2015/3/1")).toBe("2015-03-01");
    expect(dateFromCell("01/03/2015")).toBe("2015-03-01");
    expect(dateFromCell("١/٣/٢٠١٥")).toBe("2015-03-01");
    expect(dateFromCell("31/02/2015")).toBeNull();
    expect(dateFromCell("أمس")).toBeNull();
  });

  it("unwraps rich text, hyperlinks and formula results", () => {
    expect(
      unwrapCell({ richText: [{ text: "أحمد " }, { text: "علي" }] }),
    ).toBe("أحمد علي");
    expect(
      unwrapCell({ text: "رابط", hyperlink: "https://example.com" }),
    ).toBe("رابط");
    expect(unwrapCell({ formula: "A1+1", result: 5 })).toBe(5);
    expect(unwrapCell({ sharedFormula: "A1", result: "نص" })).toBe("نص");
    expect(unwrapCell({ formula: "A1" })).toBeNull();
    expect(unwrapCell({ error: "#N/A" })).toBeNull();
  });

  it("normalises Arabic digits in text cells", () => {
    expect(cellText(" ٠٥٠١٢٣٤٥٦٧ ")).toBe("0501234567");
    expect(cellText(501234567)).toBe("501234567");
  });

  it("flags numbers that may have lost a leading zero", () => {
    expect(numberMayBeDamaged(501234567)).toBe(true);
    expect(numberMayBeDamaged("9.66501E+11")).toBe(true);
    expect(numberMayBeDamaged("0501234567")).toBe(false);
  });

  it("reads back what it wrote", async () => {
    const sheet = buildSheet({ name: "s", columns, rows: [row] });
    const [read] = await readWorkbook(await buildWorkbook([sheet]));
    expect(read?.rows[0]?.cells).toEqual(columns.map((c) => c.header));
    expect(read?.rows[1]?.number).toBe(2);
    const values = read?.rows[1]?.cells ?? [];
    expect(values[1]).toBe("0012345678");
    expect(dateFromCell(values[3] ?? null)).toBe("2015-03-01");
  });
});
