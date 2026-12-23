import { describe, expect, it } from "vitest";
import {
  cashDateBlocker,
  closeBlocker,
  closingFigures,
  dayState,
  editedAwayIds,
  expenseRights,
  sameCategoryName,
  daysToClose,
  isCashDayLocked,
  LOCKED_DAY_MESSAGE,
  openingOf,
  reopenBlocker,
  summarizeCashDay,
  TODAY_CLOSED_MESSAGE,
  type CashRow,
  type ClosingRow,
} from "./cashDay";
import { formatDateAr } from "./dates";
import type { Grant, PermissionAction } from "./schemas";

let made = 0;
const mv = (
  occurredOn: string,
  kind: CashRow["kind"],
  amountMinor: number,
  extra: Partial<CashRow> = {},
): CashRow => ({
  id: `m${++made}`,
  createdAt: `2026-12-14T08:00:00.${String(made).padStart(3, "0")}Z`,
  reversesMovementId: null,
  occurredOn,
  kind,
  amountMinor,
  direction:
    kind === "payment" || kind === "expense_reversal" || kind === "opening"
      ? "in"
      : "out",
  method: "cash",
  sourceType: kind.startsWith("expense") ? "expense" : "payment",
  sourceId: `${kind}-${occurredOn}-${amountMinor}`,
  ...extra,
});

const closed = (
  date: string,
  carriedMinor: number,
  reopened = false,
): ClosingRow => ({
  date,
  carriedMinor,
  reopenedAt: reopened ? "2026-12-10T10:00:00+03:00" : null,
});

const categoryOf = (id: string) =>
  id.includes("elec")
    ? { id: "c1", name: "فواتير وخدمات" }
    : { id: "c2", name: "صيانة" };

describe("expected cash (DEC-030)", () => {
  it("is opening + cash receipts − refunds − cash expenses, nothing stored", () => {
    const movements = [
      mv("2026-12-14", "payment", 100_000),
      mv("2026-12-14", "payment", 50_000),
      mv("2026-12-14", "refund", 10_000),
      mv("2026-12-14", "expense", 35_000, { sourceId: "elec-1" }),
      mv("2026-12-14", "expense", 5_000, { sourceId: "fix-1" }),
    ];
    const s = summarizeCashDay({
      date: "2026-12-14",
      currency: "SAR",
      movements,
      closings: [closed("2026-12-13", 20_000)],
      categoryOf,
    });
    expect(s.openingMinor).toBe(20_000);
    expect(s.receipts).toEqual({ count: 2, amountMinor: 150_000 });
    expect(s.refunds.amountMinor).toBe(10_000);
    expect(s.expenses.amountMinor).toBe(40_000);
    expect(s.expenses.byCategory).toEqual([
      { categoryId: "c1", name: "فواتير وخدمات", amountMinor: 35_000 },
      { categoryId: "c2", name: "صيانة", amountMinor: 5_000 },
    ]);
    expect(s.expectedMinor).toBe(20_000 + 150_000 - 10_000 - 40_000);
  });

  it("leaves transfers, cards and payroll deductions out of the drawer", () => {
    const movements = [
      mv("2026-12-14", "payment", 100_000),
      mv("2026-12-14", "payment", 70_000, { method: "bank_transfer" }),
      mv("2026-12-14", "payment", 30_000, { method: "payroll_deduction" }),
      mv("2026-12-14", "expense", 9_000, { method: "bank_transfer" }),
    ];
    const s = summarizeCashDay({
      date: "2026-12-14",
      currency: "SAR",
      movements,
      closings: [],
      categoryOf,
    });
    expect(s.expectedMinor).toBe(100_000);
    expect(s.expenses.amountMinor).toBe(0);
    expect(s.nonCash).toEqual([
      { method: "bank_transfer", count: 2, inMinor: 70_000, outMinor: 9_000 },
      { method: "payroll_deduction", count: 1, inMinor: 30_000, outMinor: 0 },
    ]);
    // A transfer on an earlier day does not move the next opening either.
    expect(openingOf("2026-12-15", movements, [])).toBe(100_000);
  });

  describe("an edited expense that was not cash", () => {
    const transfer = { method: "bank_transfer", sourceId: "e1" } as const;
    const first = mv("2026-12-14", "expense", 40_000, transfer);
    const undone = mv("2026-12-14", "expense_reversal", 40_000, { ...transfer, reversesMovementId: first.id });
    const second = mv("2026-12-14", "expense", 25_000, transfer);
    const nonCashOf = (movements: CashRow[], date = "2026-12-14") =>
      summarizeCashDay({ date, currency: "SAR", movements, closings: [], categoryOf }).nonCash;

    it("counts once, with its last amount", () => {
      expect(nonCashOf([first, undone, second])).toEqual([
        { method: "bank_transfer", count: 1, inMinor: 0, outMinor: 25_000 },
      ]);
    });

    it("moved to another day leaves nothing on the first one", () => {
      const moved = { ...second, occurredOn: "2026-12-15" };
      expect(nonCashOf([first, undone, moved])).toEqual([]);
      expect(nonCashOf([first, undone, moved], "2026-12-15")).toEqual([
        { method: "bank_transfer", count: 1, inMinor: 0, outMinor: 25_000 },
      ]);
    });

    it("changed to cash leaves the transfers and enters the drawer", () => {
      const cash = { ...second, method: "cash" as const };
      const s = summarizeCashDay({ date: "2026-12-14", currency: "SAR", movements: [first, undone, cash], closings: [], categoryOf });
      expect(s.nonCash).toEqual([]);
      expect(s.expenses).toMatchObject({ count: 1, amountMinor: 25_000 });
    });

    it("then cancelled: its last amount out and back in, nothing of the edit", () => {
      const back = mv("2026-12-14", "expense_reversal", 25_000, { ...transfer, reversesMovementId: second.id });
      expect(nonCashOf([first, undone, second, back])).toEqual([
        { method: "bank_transfer", count: 2, inMinor: 25_000, outMinor: 25_000 },
      ]);
      expect(editedAwayIds([first, undone, second, back])).toEqual(new Set([first.id, undone.id]));
    });

    it("a cancellation whose expense is on another day stays", () => {
      const back = mv("2026-12-16", "expense_reversal", 25_000, { ...transfer, reversesMovementId: "elsewhere" });
      expect(nonCashOf([back], "2026-12-16")).toEqual([
        { method: "bank_transfer", count: 1, inMinor: 25_000, outMinor: 0 },
      ]);
    });
  });

  it("takes cancelled receipts and cancelled expenses of the day into account", () => {
    const s = summarizeCashDay({
      date: "2026-12-14",
      currency: "SAR",
      movements: [
        mv("2026-12-14", "payment", 40_000),
        mv("2026-12-14", "payment_reversal", 25_000, { sourceId: "old" }),
        mv("2026-12-14", "expense_reversal", 5_000, { sourceId: "fix-9" }),
      ],
      closings: [],
      categoryOf,
    });
    expect(s.cancelledReceipts).toEqual({ count: 1, amountMinor: 25_000 });
    expect(s.expenses.amountMinor).toBe(-5_000);
    expect(s.expectedMinor).toBe(40_000 - 25_000 + 5_000);
  });

  it("opens on what the last closing carried plus the open days after it", () => {
    const movements = [
      mv("2026-12-10", "payment", 999_999), // before the closing: inside its count
      mv("2026-12-12", "payment", 30_000),
      mv("2026-12-12", "expense", 2_000),
    ];
    const closings = [
      closed("2026-12-11", 15_000),
      closed("2026-12-09", 1, true),
    ];
    expect(openingOf("2026-12-14", movements, closings)).toBe(15_000 + 28_000);
    expect(openingOf("2026-12-12", movements, closings)).toBe(15_000);
  });
});

describe("closing a day", () => {
  it("without a difference: carried = counted − handed over", () => {
    expect(
      closingFigures({
        expectedMinor: 50_000,
        countedMinor: 50_000,
        handedOverMinor: 40_000,
        notes: null,
      }),
    ).toEqual({ differenceMinor: 0, carriedMinor: 10_000, issue: null });
  });

  it("with a difference: shortage or surplus, and a note is required", () => {
    const short = closingFigures({
      expectedMinor: 50_000,
      countedMinor: 49_000,
      handedOverMinor: 0,
      notes: " ",
    });
    expect(short.differenceMinor).toBe(-1_000);
    expect(short.issue).toBe("اكتب ملاحظة تشرح الفرق");
    const over = closingFigures({
      expectedMinor: 50_000,
      countedMinor: 50_500,
      handedOverMinor: 0,
      notes: "ورقة زائدة",
    });
    expect(over).toEqual({
      differenceMinor: 500,
      carriedMinor: 50_500,
      issue: null,
    });
  });

  it("never hands over more than was counted", () => {
    expect(
      closingFigures({
        expectedMinor: 100,
        countedMinor: 100,
        handedOverMinor: 200,
        notes: null,
      }).issue,
    ).toBe("المُسلَّم للإدارة أكبر من المبلغ المعدود");
  });
});

describe("days close once and in order", () => {
  const movements = [
    mv("2026-12-13", "payment", 10_000),
    mv("2026-12-15", "payment", 10_000),
    mv("2026-12-15", "payment", 10_000, { method: "bank_transfer" }),
    mv("2026-12-16", "payment", 10_000, { method: "bank_transfer" }),
  ];

  it("asks for the earlier day with cash first; days without cash are skipped", () => {
    expect(daysToClose("2026-12-17", movements, [])).toEqual([
      "2026-12-13",
      "2026-12-15",
    ]);
    expect(
      closeBlocker({
        date: "2026-12-15",
        today: "2026-12-17",
        movements,
        closings: [],
      }),
    ).toBe(`أقفل يوم ${formatDateAr("2026-12-13")} أولاً`);
    const after13 = [closed("2026-12-13", 10_000)];
    // 14th had nothing; 16th had only a transfer: neither needs closing.
    expect(
      closeBlocker({
        date: "2026-12-15",
        today: "2026-12-17",
        movements,
        closings: after13,
      }),
    ).toBeNull();
    expect(
      daysToClose("2026-12-17", movements, [
        ...after13,
        closed("2026-12-15", 0),
      ]),
    ).toEqual([]);
  });

  it("closes a day once, never a future day nor one before the last closed", () => {
    const closings = [closed("2026-12-15", 0)];
    expect(
      closeBlocker({
        date: "2026-12-15",
        today: "2026-12-17",
        movements,
        closings,
      }),
    ).toBe("هذا اليوم مقفل من قبل");
    expect(
      closeBlocker({
        date: "2026-12-18",
        today: "2026-12-17",
        movements,
        closings,
      }),
    ).toBe("لا يُقفل يوم لم يأتِ بعد");
    expect(
      closeBlocker({
        date: "2026-12-14",
        today: "2026-12-17",
        movements,
        closings,
      }),
    ).toMatch(/لا يُقفل يوم قبله$/);
  });
});

describe("cash on a closed day", () => {
  const closings = [closed("2026-12-15", 0)];

  it("is refused on the closed day and on any day before it", () => {
    expect(isCashDayLocked("2026-12-15", closings)).toBe(true);
    expect(isCashDayLocked("2026-12-14", closings)).toBe(true);
    expect(isCashDayLocked("2026-12-16", closings)).toBe(false);
    expect(cashDateBlocker("2026-12-14", "2026-12-16", closings)).toBe(
      LOCKED_DAY_MESSAGE,
    );
    expect(cashDateBlocker("2026-12-16", "2026-12-16", closings)).toBeNull();
  });

  it("says to reopen when today itself is closed", () => {
    expect(cashDateBlocker("2026-12-15", "2026-12-15", closings)).toBe(
      TODAY_CLOSED_MESSAGE,
    );
  });

  it("opens again once the day is reopened", () => {
    expect(isCashDayLocked("2026-12-15", [closed("2026-12-15", 0, true)])).toBe(
      false,
    );
  });
});

describe("reopening", () => {
  it("only the last closed day, and only once", () => {
    const a = closed("2026-12-14", 0);
    const b = closed("2026-12-15", 0);
    expect(reopenBlocker(a, [a, b])).toBe("لا يُعاد فتح إلا آخر يوم مقفل");
    expect(reopenBlocker(b, [a, b])).toBeNull();
    const reopened = closed("2026-12-15", 0, true);
    expect(reopenBlocker(reopened, [a, reopened])).toBe(
      "أُعيد فتح هذا اليوم من قبل",
    );
    // With the 15th reopened, the 14th is the last closed day again.
    expect(reopenBlocker(a, [a, reopened])).toBeNull();
  });
});

describe("the collector's day state", () => {
  it("not started until anything is written today", () => {
    expect(dayState({ todayClosed: false, hasActivity: false })).toBe("not_started");
  });
  it("working once a receipt or an expense exists", () => {
    expect(dayState({ todayClosed: false, hasActivity: true })).toBe("working");
  });
  it("closed wins over everything else", () => {
    expect(dayState({ todayClosed: true, hasActivity: true })).toBe("closed");
    expect(dayState({ todayClosed: true, hasActivity: false })).toBe("closed");
  });
});

describe("who may touch an expense", () => {
  const grant = (...actions: PermissionAction[]): Grant[] =>
    actions.map((action) => ({ resource: "expenses", action, scopeType: "school", scopeId: null }));
  const rights = (over: Partial<Parameters<typeof expenseRights>[0]> = {}) =>
    expenseRights({
      expense: { status: "recorded", branchId: "b1", createdBy: "me" },
      dayClosed: false,
      grants: grant("update"),
      actorId: "me",
      ...over,
    });

  it("who recorded it, while the day is open", () => {
    expect(rights()).toEqual({ canEdit: true, canCancel: true });
    expect(rights({ actorId: "other" })).toEqual({ canEdit: false, canCancel: false });
    expect(rights({ dayClosed: true })).toEqual({ canEdit: false, canCancel: false });
  });

  it("with expenses:cancel, anyone's; after closing only cancelling", () => {
    const grants = grant("cancel");
    expect(rights({ grants, actorId: "other" })).toEqual({ canEdit: true, canCancel: true });
    expect(rights({ grants, actorId: "other", dayClosed: true })).toEqual({ canEdit: false, canCancel: true });
  });

  it("nobody, once cancelled", () => {
    expect(rights({ grants: grant("update", "cancel"), expense: { status: "cancelled", branchId: "b1", createdBy: "me" } }))
      .toEqual({ canEdit: false, canCancel: false });
  });
});

it("one category name, however it is spaced or cased", () => {
  expect(sameCategoryName(" نقل  الطلاب ", "نقل الطلاب")).toBe(true);
  expect(sameCategoryName("Fuel", "fuel")).toBe(true);
  expect(sameCategoryName("نقل", "صيانة")).toBe(false);
});
