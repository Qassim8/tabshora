/**
 * Excel files for every list that exports or imports (identity data, the
 * students record, the students import). One library, exceljs, loaded only
 * when someone exports or reads a file (it never enters the main bundle).
 *
 * The pure parts (cell typing, the formula-injection guard, reading cell
 * values back) are plain functions so they can be tested without a file.
 */
import { toWesternDigits } from "@/shared/phone";
import type { IsoDate } from "@/shared/schemas";

type ExcelJsModule = typeof import("exceljs");

/** Lazy: the library is fetched the first time a file is built or read. */
async function loadExcel(): Promise<ExcelJsModule> {
  const mod = (await import("exceljs")) as ExcelJsModule & {
    default?: ExcelJsModule;
  };
  return mod.default ?? mod;
}

/* ---------- writing ---------- */

/**
 * How a column is written:
 * - text: always text ("@"), e.g. document numbers keep leading zeros;
 * - phone: text; a validated E.164 number (+digits only) is the one text
 *   that may start with "+" without the injection guard;
 * - date: an IsoDate becomes a real Excel date (no time, no zone);
 * - number: a plain number;
 * - money: minor units become a number with the currency's decimals.
 * Without a type, strings are text and numbers are numbers.
 */
export type ExcelColumnType = "text" | "phone" | "date" | "number" | "money";

export type ExcelColumn<T> = {
  header: string;
  /** Width in characters. */
  width?: number;
  type?: ExcelColumnType;
  /** money: decimals of the currency (from its settings, never assumed). */
  decimals?: number;
  value: (row: T) => string | number | boolean | null;
};

/** One cell as it will be written: a value and an optional number format. */
export type SheetCell = {
  value: string | number | boolean | Date | null;
  numFmt?: string;
};

export type SheetSpec<T> = {
  name: string;
  columns: readonly ExcelColumn<T>[];
  rows: readonly T[];
  /** Lines above the header (school, filters, date…), merged across. */
  title?: readonly string[];
};

/** A sheet with its typed cells, ready to write (row type erased). */
export type BuiltSheet = {
  name: string;
  title: readonly string[];
  headers: string[];
  widths: number[];
  /** Number format per column ("@" text, dates, money). */
  formats: (string | undefined)[];
  rows: SheetCell[][];
};

/**
 * Formula injection guard (CSV/Excel): a text starting with = + - @ Tab or
 * CR could run as a formula once someone edits or re-saves the cell. A
 * leading apostrophe keeps it text. Numbers, amounts and real dates are not
 * strings, so they are never touched.
 */
export function guardText(text: string): string {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

const E164 = /^\+\d{6,15}$/;

const isoToDate = (iso: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
};

const moneyFormat = (decimals: number) =>
  decimals > 0 ? `#,##0.${"0".repeat(decimals)}` : "#,##0";

const formatOf = (c: ExcelColumn<never>): string | undefined => {
  switch (c.type) {
    case "text":
    case "phone":
      return "@";
    case "date":
      return "yyyy-mm-dd";
    case "money":
      return moneyFormat(c.decimals ?? 2);
    default:
      return undefined;
  }
};

/** The cell for one value of a column (typing + injection guard). */
export function toCell(
  column: Pick<ExcelColumn<never>, "type" | "decimals">,
  raw: string | number | boolean | null,
): SheetCell {
  if (raw === null || raw === "") return { value: null };
  switch (column.type) {
    case "date": {
      const d = typeof raw === "string" ? isoToDate(raw) : null;
      return d ? { value: d, numFmt: "yyyy-mm-dd" } : { value: guardText(String(raw)) };
    }
    case "money": {
      const decimals = column.decimals ?? 2;
      if (typeof raw !== "number") return { value: guardText(String(raw)) };
      return { value: raw / 10 ** decimals, numFmt: moneyFormat(decimals) };
    }
    case "number":
      return typeof raw === "number"
        ? { value: raw }
        : { value: guardText(String(raw)) };
    case "phone": {
      const text = String(raw);
      return { value: E164.test(text) ? text : guardText(text), numFmt: "@" };
    }
    case "text":
      return { value: guardText(String(raw)), numFmt: "@" };
    default:
      return typeof raw === "string" ? { value: guardText(raw) } : { value: raw };
  }
}

export function buildSheet<T>(spec: SheetSpec<T>): BuiltSheet {
  const columns = spec.columns as readonly ExcelColumn<never>[];
  return {
    name: spec.name,
    title: spec.title ?? [],
    headers: spec.columns.map((c) => c.header),
    widths: spec.columns.map((c) => c.width ?? 16),
    formats: columns.map(formatOf),
    rows: spec.rows.map((row) =>
      spec.columns.map((c) => toCell(c, c.value(row))),
    ),
  };
}

/** A file name safe on every system, with the extension. */
export const excelFileName = (base: string, date: string): string =>
  `${base.replace(/[/\\:*?"<>|\s]+/g, "-")}-${date}.xlsx`;

/** Sheet names: at most 31 characters, none of : \ / ? * [ ]. */
const sheetName = (name: string) =>
  name.replace(/[:\\/?*[\]]/g, "-").slice(0, 31) || "Sheet";

/**
 * Builds the .xlsx: right-to-left, title lines merged, header bold and
 * frozen, autofilter on the header, sensible widths, typed cells.
 */
export async function buildWorkbook(
  sheets: readonly BuiltSheet[],
): Promise<ArrayBuffer> {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();
  for (const s of sheets) {
    const width = Math.max(1, s.headers.length);
    const headerRow = s.title.length + 1;
    const ws = wb.addWorksheet(sheetName(s.name), {
      views: [{ state: "frozen", ySplit: headerRow, rightToLeft: true }],
    });
    ws.columns = s.widths.map((w, i) => ({
      width: w,
      style: s.formats[i] ? { numFmt: s.formats[i] } : {},
    }));
    s.title.forEach((line, i) => {
      const row = ws.getRow(i + 1);
      row.getCell(1).value = guardText(line);
      row.getCell(1).font = { bold: i === 0, size: i === 0 ? 13 : 11 };
      row.getCell(1).alignment = { horizontal: "right" };
      if (width > 1) ws.mergeCells(i + 1, 1, i + 1, width);
    });
    const header = ws.getRow(headerRow);
    s.headers.forEach((h, i) => {
      const cell = header.getCell(i + 1);
      cell.value = h;
      cell.font = { bold: true };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFE8EFE9" },
      };
    });
    s.rows.forEach((cells, r) => {
      const row = ws.getRow(headerRow + 1 + r);
      cells.forEach((c, i) => {
        if (c.value === null) return;
        const cell = row.getCell(i + 1);
        cell.value = c.value;
        if (c.numFmt) cell.numFmt = c.numFmt;
      });
    });
    if (s.headers.length > 0)
      ws.autoFilter = {
        from: { row: headerRow, column: 1 },
        to: { row: headerRow, column: s.headers.length },
      };
  }
  return wb.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}

const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function toExcelBlob(sheets: readonly BuiltSheet[]): Promise<Blob> {
  return new Blob([await buildWorkbook(sheets)], { type: XLSX_MIME });
}

/** Hands a Blob to the browser as a download. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** One sheet, the common case (identity export). */
export async function exportToExcel<T>(
  fileName: string,
  spec: SheetSpec<T>,
): Promise<void> {
  downloadBlob(await toExcelBlob([buildSheet(spec)]), fileName);
}

export async function exportWorkbook(
  fileName: string,
  sheets: readonly BuiltSheet[],
): Promise<void> {
  downloadBlob(await toExcelBlob(sheets), fileName);
}

/* ---------- reading ---------- */

/** A cell value after unwrapping rich text, hyperlinks and formulas. */
export type CellInput = string | number | boolean | Date | null;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null;

/**
 * exceljs gives rich text, hyperlinks, formulas (with their cached result)
 * and errors as objects; the import only needs the value the user sees.
 */
export function unwrapCell(raw: unknown): CellInput {
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Date) return raw;
  if (
    typeof raw === "string" ||
    typeof raw === "number" ||
    typeof raw === "boolean"
  )
    return raw;
  if (isObject(raw)) {
    if (Array.isArray(raw.richText))
      return raw.richText
        .map((p) => (isObject(p) && typeof p.text === "string" ? p.text : ""))
        .join("");
    if ("result" in raw) return unwrapCell(raw.result);
    if ("formula" in raw || "sharedFormula" in raw) return null;
    if ("text" in raw) return unwrapCell(raw.text);
    if ("error" in raw) return null;
  }
  return null;
}

/**
 * Text of a cell: trimmed, Arabic/Persian digits made Western, and the
 * apostrophe `guardText` puts before "+966…" or "=…" taken off again, so a
 * file we wrote (the error file) reads back as it was.
 */
export function cellText(v: CellInput): string {
  if (v === null) return "";
  if (v instanceof Date) return dateFromCell(v) ?? "";
  if (typeof v === "number")
    return Number.isInteger(v)
      ? BigInt(Math.round(v)).toString()
      : String(v);
  if (typeof v === "boolean") return v ? "نعم" : "لا";
  const text = toWesternDigits(v).trim();
  return /^'[=+\-@\t\r]/.test(text) ? text.slice(1).trim() : text;
}

const pad = (n: number) => String(n).padStart(2, "0");

const validIso = (y: number, m: number, d: number): IsoDate | null => {
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
};

/** Days from Excel's epoch (1899-12-30, which absorbs its 1900 leap bug). */
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);

/**
 * A date with no time (DEC-011): a Date cell is read with its UTC parts
 * (exceljs stores the calendar day at UTC midnight; the local zone would
 * shift it), a serial number is converted, and the usual texts are parsed:
 * YYYY-MM-DD, YYYY/MM/DD and DD/MM/YYYY (also with "-" or ".").
 */
export function dateFromCell(v: CellInput): IsoDate | null {
  if (v === null || typeof v === "boolean") return null;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    return validIso(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  }
  if (typeof v === "number") {
    if (!Number.isFinite(v) || v < 1 || v > 120_000) return null;
    const d = new Date(EXCEL_EPOCH_MS + Math.floor(v) * 86_400_000);
    return validIso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  const text = toWesternDigits(v).trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text);
  if (m) return validIso(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(text);
  if (m) return validIso(Number(m[3]), Number(m[2]), Number(m[1]));
  if (/^\d+(\.\d+)?$/.test(text)) return dateFromCell(Number(text));
  return null;
}

/**
 * A phone or document number that arrived as a number (or in scientific
 * notation) may have lost a leading zero or digits: the import warns rather
 * than accepting it silently.
 */
export function numberMayBeDamaged(v: CellInput): boolean {
  if (typeof v === "number") return true;
  return typeof v === "string" && /^\s*\d+(\.\d+)?e\+?\d+\s*$/i.test(v);
}

/** A row with its number in the file (1-based, as Excel shows it). */
export type ReadRow = { number: number; cells: CellInput[] };
export type ReadSheet = { name: string; rows: ReadRow[] };

/** Every sheet of an .xlsx as rows of plain values (empty rows dropped). */
export async function readWorkbook(data: ArrayBuffer): Promise<ReadSheet[]> {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data);
  return wb.worksheets.map((ws) => {
    const rows: ReadRow[] = [];
    const width = ws.actualColumnCount || ws.columnCount;
    ws.eachRow({ includeEmpty: false }, (row, number) => {
      const cells: CellInput[] = [];
      for (let c = 1; c <= width; c++) cells.push(unwrapCell(row.getCell(c).value));
      if (cells.some((v) => v !== null && v !== "")) rows.push({ number, cells });
    });
    return { name: ws.name, rows };
  });
}
