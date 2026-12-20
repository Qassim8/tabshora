import { describe, expect, it } from "vitest";
import type { OversightEvent, PeriodReport, ReportContext } from "@/shared/schemas";
import { tablesToSheets } from "./reportExcel";
import {
  cellText,
  collectionTables,
  eventCells,
  expenseTables,
  netTables,
  summaryMessage,
  withoutBranchColumn,
} from "./reportTables";

const context: ReportContext = {
  schoolName: "مدرسة الأمل",
  branchLabel: "كل الفروع",
  from: "2026-12-01",
  to: "2026-12-31",
  asOf: "2026-12-19",
  generatedOn: "2026-12-19",
};

const report: PeriodReport = {
  context,
  collection: {
    rows: [
      { branchId: "a", branchName: "الرياض", currency: "SAR", dueMinor: 150000, collectedMinor: 60000, differenceMinor: 90000, arrearsMinor: 30000 },
      { branchId: "b", branchName: "جدة", currency: "SAR", dueMinor: 50000, collectedMinor: 80000, differenceMinor: -30000, arrearsMinor: 0 },
      { branchId: "c", branchName: "المنامة", currency: "BHD", dueMinor: 1000, collectedMinor: 500, differenceMinor: 500, arrearsMinor: 0 },
    ],
    totals: [
      { currency: "BHD", dueMinor: 1000, collectedMinor: 500, differenceMinor: 500, arrearsMinor: 0 },
      { currency: "SAR", dueMinor: 200000, collectedMinor: 140000, differenceMinor: 60000, arrearsMinor: 30000 },
    ],
  },
  expenses: [
    {
      currency: "SAR",
      totalMinor: 100000,
      slices: [
        { categoryId: "x", name: "إيجار", amountMinor: 75000, percent: 75 },
        { categoryId: "y", name: "قرطاسية", amountMinor: 25000, percent: 25 },
      ],
    },
  ],
  net: {
    rows: [
      { branchId: "a", branchName: "الرياض", currency: "SAR", collectedMinor: 60000, spentMinor: 100000, netMinor: -40000 },
    ],
    totals: [{ currency: "SAR", collectedMinor: 60000, spentMinor: 100000, netMinor: -40000 }],
  },
};

describe("report tables", () => {
  it("collected against due: one table per currency, a total only when there are several branches", () => {
    const [bhd, sar] = collectionTables(report);
    expect(bhd?.title).toBe("المحصّل مقابل المستحق (BHD)");
    expect(bhd?.rows).toHaveLength(1);
    expect(sar?.rows).toHaveLength(3);
    expect(sar?.rows.at(-1)?.strong).toBe(true);
    expect(cellText(sar?.rows.at(-1)?.cells[0] ?? null)).toBe("المجموع");
    expect(sar?.headers[4]).toContain("متأخرات حتى");
  });

  it("a single currency keeps the plain title", () => {
    const one = { ...report, collection: { ...report.collection, rows: report.collection.rows.slice(0, 2) } };
    expect(collectionTables(one)).toHaveLength(1);
    expect(collectionTables(one)[0]?.title).toBe("المحصّل مقابل المستحق");
  });

  it("expenses: the shares and a closing total of 100%", () => {
    const [t] = expenseTables(report);
    expect(t?.rows.map((r) => cellText(r.cells[2] ?? null))).toEqual(["75%", "25%", "100%"]);
  });

  it("net: says in a note that it is cash, and shows a loss as negative", () => {
    const [t] = netTables(report, "هذا صافٍ على أساس نقدي");
    expect(t?.note).toContain("نقدي");
    expect(t?.rows[0]?.cells[3]).toEqual({ minor: -40000, currency: "SAR" });
  });

  it("the WhatsApp text names the period and quotes each table's last row", () => {
    const text = summaryMessage("المحصّل مقابل المستحق", context, collectionTables(report));
    expect(text).toContain("مدرسة الأمل");
    expect(text).toContain("المحصّل مقابل المستحق (SAR)");
    expect(text.split("\n").length).toBeGreaterThan(3);
  });
});

describe("Excel sheets", () => {
  it("title lines, typed money with the currency's own decimals, unique sheet names", () => {
    const sheets = tablesToSheets(collectionTables(report), "المحصّل مقابل المستحق", context);
    expect(sheets).toHaveLength(2);
    expect(sheets[0]?.title[0]).toBe("مدرسة الأمل");
    expect(sheets[0]?.title.join("\n")).toContain("الفترة: من");
    expect(new Set(sheets.map((s) => s.name)).size).toBe(2);
    // SAR has 2 decimals: 150000 minor = 1500.
    const sar = sheets[1];
    expect(sar?.rows[0]?.[1]?.value).toBe(1500);
    expect(sar?.rows[0]?.[1]?.numFmt).toBeDefined();
    // BHD has 3 decimals: 1000 minor = 1.
    expect(sheets[0]?.rows[0]?.[1]?.value).toBe(1);
  });
});

describe("oversight lines", () => {
  const event = (over: Partial<OversightEvent>): OversightEvent => ({
    id: "e",
    kind: "receipt_cancelled",
    afterClosing: true,
    at: "2026-12-10T09:00:00+03:00",
    date: "2026-12-10",
    actorId: "u",
    actorName: "سارة",
    branchId: "a",
    branchName: "الرياض",
    title: "إيصال رقم 12 — أحمد",
    currency: "SAR",
    amountMinor: 5000,
    reason: "مكرر",
    link: { familyAccountId: "f1", paymentId: "p1", cashboxId: null, date: null },
    ...over,
  });

  it("a receipt line opens the receipt, and says when it was after closing", () => {
    const cells = eventCells(event({}));
    expect(cells[1]).toBe("إلغاء إيصال (بعد الإقفال)");
    expect(cells[2]).toEqual({ text: "إيصال رقم 12 — أحمد", receiptId: "p1" });
  });

  it("a cash line opens the cash day", () => {
    const cells = eventCells(
      event({
        kind: "cash_shortage",
        afterClosing: false,
        link: { familyAccountId: null, paymentId: null, cashboxId: "box", date: "2026-12-03" },
      }),
    );
    expect(cells[2]).toEqual({ text: "إيصال رقم 12 — أحمد", to: "/cash?box=box&date=2026-12-03" });
    expect(cells[1]).toBe("عجز في الصندوق");
  });
});

import { cashAlerts } from "./homeAlerts";

describe("the owner's cash warnings", () => {
  const base = {
    branchId: "a",
    branchName: "الرياض",
    cashboxId: "box",
    currency: "SAR",
    expectedMinor: 1000,
    unclosedDays: [] as string[],
    todayClosed: false,
    lastDifferenceMinor: 0,
    lastDifferenceDate: null,
    recentDifferences: 0,
  };
  it("says nothing when every day is closed and nothing is off", () => {
    expect(cashAlerts(base)).toEqual([]);
  });
  it("names the first unclosed day and how many more", () => {
    const one = cashAlerts({ ...base, unclosedDays: ["2026-12-03"] });
    expect(one).toEqual(["لم يُقفل يوم الخميس 3 ديسمبر 2026"]);
    const two = cashAlerts({ ...base, unclosedDays: ["2026-12-02", "2026-12-03"] });
    expect(two[0]).toContain("وأيام أخرى: 1");
  });
  it("counts the recent differences", () => {
    expect(cashAlerts({ ...base, recentDifferences: 2 })).toEqual([
      "فروق في الصندوق آخر 30 يوماً: 2",
    ]);
  });
});

describe("withoutBranchColumn (one-branch school)", () => {
  it("drops the branch column from every row and keeps the rest aligned", () => {
    const [sar] = withoutBranchColumn(
      collectionTables({ ...report, collection: { ...report.collection, rows: report.collection.rows.filter((r) => r.currency === "SAR") } }),
    );
    expect(sar?.headers).not.toContain("الفرع");
    expect(sar?.headers).toHaveLength(sar?.numeric.length ?? -1);
    for (const r of sar?.rows ?? [])
      expect(r.cells).toHaveLength(sar?.headers.length ?? -1);
  });

  it("leaves a table without it as it was", () => {
    const [t] = expenseTables(report);
    expect(withoutBranchColumn([t as NonNullable<typeof t>])[0]).toBe(t);
  });
});

