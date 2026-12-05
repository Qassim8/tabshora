import { describe, expect, it } from "vitest";
import { buildSheet, excelFileName, type ExcelColumn } from "./excel";

type Row = { name: string; doc: string | null; n: number };
const columns: ExcelColumn<Row>[] = [
  { header: "الاسم", value: (r) => r.name },
  { header: "الوثيقة", value: (r) => r.doc },
  { header: "العدد", value: (r) => r.n },
];

describe("excel sheet", () => {
  it("puts a bold header first, then one row per item in column order", () => {
    const sheet = buildSheet(columns, [
      { name: "أحمد", doc: "0123456789", n: 2 },
      { name: "سارة", doc: null, n: 0 },
    ]);
    expect(sheet).toHaveLength(3);
    expect(sheet[0]?.map((c) => (typeof c === "object" ? c?.value : c))).toEqual(
      ["الاسم", "الوثيقة", "العدد"],
    );
    expect(sheet[1]).toEqual(["أحمد", "0123456789", 2]);
    expect(sheet[2]).toEqual(["سارة", null, 0]);
  });

  it("keeps a document number as text so leading zeros survive", () => {
    const sheet = buildSheet(columns, [{ name: "x", doc: "0012", n: 1 }]);
    expect(sheet[1]?.[1]).toBe("0012");
    expect(typeof sheet[1]?.[1]).toBe("string");
  });

  it("names the file safely", () => {
    expect(excelFileName("بيانات الهوية: الرياض", "2026-12-05")).toBe(
      "بيانات-الهوية-الرياض-2026-12-05.xlsx",
    );
  });
});
