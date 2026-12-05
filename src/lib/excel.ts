/**
 * Excel export shared by every list that offers it (identity data now, the
 * students list next). The sheet is built by a plain function so it can be
 * tested; the file library is loaded only when someone presses "export".
 */

export type ExcelColumn<T> = {
  header: string;
  /** Width in characters. */
  width?: number;
  /** Text stays text (document numbers keep their leading zeros). */
  value: (row: T) => string | number | boolean | null;
};

export type SheetCell =
  | string
  | number
  | boolean
  | null
  | { value: string; fontWeight: "bold"; backgroundColor?: string };

/** Header row then one row per item. Missing values are empty cells. */
export function buildSheet<T>(
  columns: readonly ExcelColumn<T>[],
  rows: readonly T[],
): SheetCell[][] {
  const header: SheetCell[] = columns.map((c) => ({
    value: c.header,
    fontWeight: "bold",
    backgroundColor: "#e8efe9",
  }));
  return [header, ...rows.map((row) => columns.map((c) => c.value(row)))];
}

/** A file name safe on every system, with the extension. */
export const excelFileName = (base: string, date: string): string =>
  `${base.replace(/[/\\:*?"<>|\s]+/g, "-")}-${date}.xlsx`;

type ExportOptions<T> = {
  sheetName: string;
  columns: readonly ExcelColumn<T>[];
  rows: readonly T[];
};

/** Builds the .xlsx (right-to-left, header frozen) as a Blob. */
export async function toExcelBlob<T>({
  sheetName,
  columns,
  rows,
}: ExportOptions<T>): Promise<Blob> {
  const { default: writeExcelFile } = await import("write-excel-file/browser");
  return writeExcelFile(buildSheet(columns, rows), {
    sheet: sheetName,
    columns: columns.map((c) => ({ width: c.width ?? 16 })),
    stickyRowsCount: 1,
    rightToLeft: true,
  }).toBlob();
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

export async function exportToExcel<T>(
  fileName: string,
  options: ExportOptions<T>,
): Promise<void> {
  downloadBlob(await toExcelBlob(options), fileName);
}
