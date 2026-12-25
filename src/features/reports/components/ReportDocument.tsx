import {
  ReceiptHeader,
  type ReceiptHeaderData,
} from "@/features/setup/components/ReceiptHeader";
import { A4_LANDSCAPE_PX, PAPER_WIDTH_PX } from "@/features/payments/lib/paper";
import { formatDateAr } from "@/shared/dates";
import type { ReportContext } from "@/shared/schemas";
import { cellText, type ReportTable } from "../lib/reportTables";

const alignOf = (t: ReportTable, col: number) =>
  t.narrow?.[col]
    ? "tabular w-[2.4%] border-s border-neutral-200 px-0.5 text-center"
    : t.numeric[col]
      ? "tabular text-end"
      : "text-start";

/**
 * A report on A4, black on white so it prints and pictures the same: the
 * school's header, the title, branch and period, the tables, the date it was
 * drawn. Long tables flow onto more pages (rows are kept whole).
 */
export function ReportDocument({
  header,
  title,
  context,
  tables,
  landscape = false,
}: {
  header: ReceiptHeaderData;
  title: string;
  context: ReportContext;
  tables: readonly ReportTable[];
  /** A4 on its side, for a table of many columns. */
  landscape?: boolean;
}) {
  const titleBlock = (
    <div className="grid gap-0.5 text-end">
      <p className="text-xl font-bold">{title}</p>
      <p className="text-[12px]">الفرع: {context.branchLabel}</p>
      <p className="text-[12px]">
        من {formatDateAr(context.from)} إلى {formatDateAr(context.to)}
      </p>
    </div>
  );
  return (
    <article
      dir="rtl"
      lang="ar"
      aria-label={title}
      data-testid="report-document"
      data-print-margin="10mm 0"
      style={
        landscape
          ? { width: A4_LANDSCAPE_PX, minHeight: PAPER_WIDTH_PX.a4 }
          : { width: PAPER_WIDTH_PX.a4, minHeight: 1123 }
      }
      className="mx-auto grid content-start gap-5 bg-white p-10 text-[12px] leading-relaxed text-black"
    >
      <ReceiptHeader data={header} paper="a4" aside={titleBlock} />
      {tables.map((t) => (
        <section key={t.id} className="grid gap-1.5">
          <h3 className="text-[13px] font-bold">{t.title}</h3>
          {t.rows.length === 0 ? (
            <p className="text-neutral-600">لا شيء في هذه الفترة.</p>
          ) : (
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-y-2 border-black">
                  {t.headers.map((h, i) => (
                    <th
                      key={h + i}
                      className={`py-1.5 font-bold ${alignOf(t, i)}`}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.rows.map((r, ri) => (
                  <tr
                    key={ri}
                    className={`break-inside-avoid border-b border-neutral-300 ${r.strong ? "font-bold" : ""}`}
                  >
                    {r.cells.map((c, ci) => (
                      <td
                        key={ci}
                        className={`py-1.5 align-top ${alignOf(t, ci)}`}
                      >
                        {t.numeric[ci] ? <bdi>{cellText(c)}</bdi> : cellText(c)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {t.note && <p className="text-[11px] text-neutral-600">{t.note}</p>}
        </section>
      ))}
      <footer className="mt-4 text-[11px] text-neutral-600">
        استُخرج في {formatDateAr(context.generatedOn)}
      </footer>
    </article>
  );
}
