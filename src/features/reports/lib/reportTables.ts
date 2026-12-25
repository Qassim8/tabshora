/**
 * The reports as plain tables (DEC-031): one structure drawn on screen, on
 * the A4 page, and written to Excel, so the three always agree. Money cells
 * keep minor units and their currency; a table never mixes currencies.
 */
import type {
  CurrencyCode,
  DiscountReport,
  Id,
  IsoDate,
  OversightEvent,
  OversightReport,
  PeriodReport,
} from "@/shared/schemas";
import { formatDateAr } from "@/shared/dates";
import { adjustmentKindLabels } from "@/shared/labels";
import { formatMoney, money } from "@/shared/money";
import { oversightKindLabels } from "@/shared/reports";

export type MoneyCell = { minor: number; currency: CurrencyCode };
/** A text that opens something: a page, or a receipt in place. */
export type LinkCell = { text: string; to?: string; receiptId?: Id };
export type Cell = string | number | null | MoneyCell | LinkCell;

export const isMoneyCell = (c: Cell): c is MoneyCell =>
  typeof c === "object" && c !== null && "minor" in c;
export const isLinkCell = (c: Cell): c is LinkCell =>
  typeof c === "object" && c !== null && "text" in c;

export type TableRow = { cells: Cell[]; strong?: boolean };

export type ReportTable = {
  id: string;
  title: string;
  headers: string[];
  rows: TableRow[];
  note?: string;
  /** The currency of the table's money, when it has any. */
  currency: CurrencyCode | null;
  /** Columns that are numbers (right-aligned on the page). */
  numeric: boolean[];
  /** Columns of one letter (the days of a month): narrow and centred. */
  narrow?: boolean[];
};

/** A cell as text: what the page shows and the WhatsApp message quotes. */
export function cellText(c: Cell): string {
  if (c === null) return "";
  if (typeof c === "number") return String(c);
  if (typeof c === "string") return c;
  if (isMoneyCell(c)) return formatMoney(money(c.minor, c.currency));
  return c.text;
}

const m = (minor: number, currency: CurrencyCode): MoneyCell => ({
  minor,
  currency,
});

const currenciesOf = (codes: readonly CurrencyCode[]) =>
  [...new Set(codes)].sort();

/** «ديسمبر 2026 · المصروفات (SAR)»: the currency is named only when several. */
const titled = (base: string, currency: CurrencyCode, several: boolean) =>
  several ? `${base} (${currency})` : base;

/* ---------- collected against due ---------- */

export function collectionTables(r: PeriodReport): ReportTable[] {
  const codes = currenciesOf(r.collection.rows.map((x) => x.currency));
  return codes.map((currency) => {
    const rows = r.collection.rows.filter((x) => x.currency === currency);
    const total = r.collection.totals.find((t) => t.currency === currency);
    return {
      id: `collection-${currency}`,
      title: titled("المحصّل مقابل المستحق", currency, codes.length > 1),
      currency,
      headers: [
        "الفرع",
        "المستحق في الفترة",
        "المحصّل في الفترة",
        "الفرق",
        `متأخرات حتى ${formatDateAr(r.context.asOf)}`,
      ],
      numeric: [false, true, true, true, true],
      rows: [
        ...rows.map((x) => ({
          cells: [
            x.branchName,
            m(x.dueMinor, currency),
            m(x.collectedMinor, currency),
            m(x.differenceMinor, currency),
            m(x.arrearsMinor, currency),
          ],
        })),
        ...(total && rows.length > 1
          ? [
              {
                strong: true,
                cells: [
                  "المجموع",
                  m(total.dueMinor, currency),
                  m(total.collectedMinor, currency),
                  m(total.differenceMinor, currency),
                  m(total.arrearsMinor, currency),
                ],
              },
            ]
          : []),
      ],
      note:
        "الفرق = المستحق − المحصّل (سالب: حُصِّل أكثر مما استُحق في الفترة). " +
        "المستحق من مواعيد الدفع، والمتأخرات تراكمية.",
    };
  });
}

/* ---------- expenses by category ---------- */

export function expenseTables(r: PeriodReport): ReportTable[] {
  return r.expenses.map((b) => ({
    id: `expenses-${b.currency}`,
    title: titled("المصروفات حسب التصنيف", b.currency, r.expenses.length > 1),
    currency: b.currency,
    headers: ["التصنيف", "المبلغ", "النسبة"],
    numeric: [false, true, true],
    rows: [
      ...b.slices.map((s) => ({
        cells: [s.name, m(s.amountMinor, b.currency), `${s.percent}%`],
      })),
      { strong: true, cells: ["المجموع", m(b.totalMinor, b.currency), "100%"] },
    ],
  }));
}

/* ---------- net on a cash basis ---------- */

export function netTables(r: PeriodReport, note: string): ReportTable[] {
  const codes = currenciesOf(r.net.rows.map((x) => x.currency));
  return codes.map((currency) => {
    const rows = r.net.rows.filter((x) => x.currency === currency);
    const total = r.net.totals.find((t) => t.currency === currency);
    return {
      id: `net-${currency}`,
      title: titled("صافي الربح على أساس نقدي", currency, codes.length > 1),
      currency,
      headers: ["الفرع", "المحصّل", "المصروفات", "الصافي النقدي"],
      numeric: [false, true, true, true],
      rows: [
        ...rows.map((x) => ({
          cells: [
            x.branchName,
            m(x.collectedMinor, currency),
            m(x.spentMinor, currency),
            m(x.netMinor, currency),
          ],
        })),
        ...(total && rows.length > 1
          ? [
              {
                strong: true,
                cells: [
                  "المجموع",
                  m(total.collectedMinor, currency),
                  m(total.spentMinor, currency),
                  m(total.netMinor, currency),
                ],
              },
            ]
          : []),
      ],
      note,
    };
  });
}

/* ---------- discounts ---------- */

export function discountTables(r: DiscountReport): ReportTable[] {
  const codes = currenciesOf(r.rows.map((x) => x.currency));
  const several = codes.length > 1;
  const out: ReportTable[] = [];
  for (const currency of codes) {
    const rows = r.rows.filter((x) => x.currency === currency);
    for (const [key, label, list] of [
      ["grantor", "مجموع الخصومات حسب من منحها", r.byGrantor],
      ["kind", "مجموع الخصومات حسب النوع", r.byKind],
    ] as const) {
      const own = list.filter((g) => g.currency === currency);
      out.push({
        id: `discounts-${key}-${currency}`,
        title: titled(label, currency, several),
        currency,
        headers: [key === "grantor" ? "من منحها" : "النوع", "العدد", "المجموع"],
        numeric: [false, true, true],
        rows: own.map((g) => ({
          cells: [g.label, g.count, m(g.totalMinor, currency)],
        })),
      });
    }
    out.push({
      id: `discounts-${currency}`,
      title: titled("الخصومات", currency, several),
      currency,
      headers: [
        "التاريخ",
        "ولي الأمر",
        "الطالب",
        "النوع",
        "المبلغ",
        "من الرسوم",
        "منحه",
        "السبب",
      ],
      numeric: [false, false, false, false, true, true, false, false],
      rows: rows.map((x) => ({
        cells: [
          formatDateAr(x.date),
          { text: x.payerName, to: `/families/${x.familyAccountId}` },
          x.studentName,
          `${adjustmentKindLabels[x.kind]}${x.fromPreset ? "" : " (يدوي)"}`,
          m(x.amountMinor, currency),
          `${x.percentOfFees}%`,
          x.grantedByName,
          x.reason,
        ],
      })),
    });
  }
  return out;
}

/* ---------- oversight ---------- */

const eventKindText = (e: OversightEvent) =>
  `${oversightKindLabels[e.kind]}${e.late ? " (بعد يومه)" : ""}`;

/** «المصروفات» of one day. */
export const expensesOfDay = (date: IsoDate): string =>
  `/accounting?tab=expenses&p=custom&from=${date}&to=${date}`;

/** One line of the oversight table: where it leads is part of the line. */
export function eventCells(e: OversightEvent): Cell[] {
  const title: Cell = e.link.paymentId
    ? { text: e.title, receiptId: e.link.paymentId }
    : e.link.expenseDate
      ? { text: e.title, to: expensesOfDay(e.link.expenseDate) }
      : e.title;
  return [
    formatDateAr(e.date),
    eventKindText(e),
    title,
    e.currency && e.amountMinor !== null ? m(e.amountMinor, e.currency) : null,
    e.actorName,
    e.reason ?? "",
    e.branchName,
  ];
}

export function oversightTables(r: OversightReport): ReportTable[] {
  return [
    {
      id: "oversight",
      title: "الإلغاءات والتصحيحات",
      currency: null,
      headers: ["التاريخ", "النوع", "البيان", "المبلغ", "بواسطة", "السبب", "الفرع"],
      numeric: [false, false, false, true, false, false, false],
      rows: r.events.map((e) => ({ cells: eventCells(e) })),
    },
  ];
}

/* ---------- WhatsApp summaries ---------- */

/** A short message for the management: the period and the main figures. */
export function summaryMessage(
  title: string,
  context: { schoolName: string; branchLabel: string; from: string; to: string },
  tables: readonly ReportTable[],
): string {
  const lines = [
    `${title} — ${context.schoolName}`,
    `${context.branchLabel}: من ${formatDateAr(context.from)} إلى ${formatDateAr(context.to)}`,
  ];
  for (const t of tables) {
    const last = t.rows.at(-1);
    if (!last) continue;
    lines.push(
      `${t.title}: ` +
        t.headers
          .slice(1)
          .map((h, i) => `${h} ${cellText(last.cells[i + 1] ?? null)}`)
          .join("، "),
    );
  }
  return lines.join("\n");
}

/* ---------- one-branch school (DEC-032) ---------- */

export const BRANCH_HEADER = "الفرع";

/**
 * A school with one active branch has no use for the «الفرع» column: every
 * row would name the same branch. The tables drop it; the data is untouched.
 */
export function withoutBranchColumn(tables: ReportTable[]): ReportTable[] {
  return tables.map((t) => {
    const at = t.headers.indexOf(BRANCH_HEADER);
    if (at === -1) return t;
    const drop = <T,>(xs: readonly T[]) => xs.filter((_, i) => i !== at);
    return {
      ...t,
      headers: drop(t.headers),
      numeric: drop(t.numeric),
      rows: t.rows.map((r) => ({ ...r, cells: drop(r.cells) })),
    };
  });
}
