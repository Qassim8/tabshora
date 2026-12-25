import {
  excelFileName,
  exportWorkbook,
  toCell,
  type BuiltSheet,
  type SheetCell,
} from "@/lib/excel";
import { formatDateAr } from "@/shared/dates";
import { currencyDecimals } from "@/shared/money";
import type { ReportContext } from "@/shared/schemas";
import {
  isLinkCell,
  isMoneyCell,
  type Cell,
  type ReportTable,
} from "./reportTables";

const cellOf = (c: Cell): SheetCell => {
  if (c === null) return { value: null };
  if (typeof c === "number") return toCell({ type: "number" }, c);
  if (typeof c === "string") return toCell({}, c);
  if (isMoneyCell(c))
    return toCell({ type: "money", decimals: currencyDecimals(c.currency) }, c.minor);
  return isLinkCell(c) ? toCell({}, c.text) : { value: null };
};

/** School, report, branch and period above the header, like every export. */
export const titleLines = (title: string, c: ReportContext): string[] => [
  c.schoolName,
  title,
  `الفرع: ${c.branchLabel}`,
  `الفترة: من ${formatDateAr(c.from)} إلى ${formatDateAr(c.to)}`,
  `استُخرج في ${formatDateAr(c.generatedOn)}`,
];

/** One sheet per table; names stay unique inside Excel's 31 letters. */
export function tablesToSheets(
  tables: readonly ReportTable[],
  reportTitle: string,
  context: ReportContext,
): BuiltSheet[] {
  const seen = new Set<string>();
  return tables.map((t, i) => {
    let name = t.title.slice(0, 31);
    if (seen.has(name)) name = `${t.title.slice(0, 27)} ${i + 1}`;
    seen.add(name);
    return {
      name,
      title: [...titleLines(reportTitle, context), ...(t.note ? [t.note] : [])],
      headers: t.headers,
      widths: t.headers.map((h, col) =>
        t.narrow?.[col]
          ? 5
          : Math.max(14, Math.min(40, h.length + 6, t.numeric[col] ? 18 : 40)),
      ),
      formats: t.headers.map((_, col) => {
        const sample = t.rows.find((r) => r.cells[col] !== null)?.cells[col];
        return sample !== undefined && sample !== null && isMoneyCell(sample)
          ? cellOf(sample).numFmt
          : undefined;
      }),
      rows: t.rows.map((r) => r.cells.map(cellOf)),
    };
  });
}

export async function exportReport(
  fileBase: string,
  reportTitle: string,
  tables: readonly ReportTable[],
  context: ReportContext,
): Promise<void> {
  await exportWorkbook(
    excelFileName(`${fileBase}-${context.branchLabel}`, `${context.from}_${context.to}`),
    tablesToSheets(tables, reportTitle, context),
  );
}
