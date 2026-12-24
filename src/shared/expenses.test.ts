import { describe, expect, it } from "vitest";
import {
  correctionRefusal,
  dayPassed,
  EDIT_OWN_EXPENSE_ONLY,
  editedAwayIds,
  mayCorrectExpense,
  PAST_EXPENSE,
  sameCategoryName,
} from "./expenses";
import type { Grant, PermissionAction } from "./schemas";

const TODAY = "2026-12-14";
const YESTERDAY = "2026-12-13";

describe("a day ends by itself (DEC-050)", () => {
  it("is over from the next one on", () => {
    expect(dayPassed(YESTERDAY, TODAY)).toBe(true);
    expect(dayPassed(TODAY, TODAY)).toBe(false);
  });
});

describe("who may correct an expense", () => {
  const grant = (...actions: PermissionAction[]): Grant[] =>
    actions.map((action) => ({
      resource: "expenses",
      action,
      scopeType: "school",
      scopeId: null,
    }));
  const expense = {
    status: "recorded",
    branchId: "b1",
    createdBy: "me",
    date: TODAY,
  } as const;
  const may = (over: Partial<Parameters<typeof mayCorrectExpense>[0]> = {}) =>
    mayCorrectExpense({
      expense,
      today: TODAY,
      grants: grant("update"),
      actorId: "me",
      ...over,
    });

  it("who recorded it, on its own day", () => {
    expect(may()).toBe(true);
    expect(may({ actorId: "other" })).toBe(false);
    expect(may({ expense: { ...expense, date: YESTERDAY } })).toBe(false);
    expect(may({ grants: [] })).toBe(false);
  });

  it("with expenses:cancel, anyone's and any day's", () => {
    const grants = grant("cancel");
    expect(may({ grants, actorId: "other" })).toBe(true);
    expect(
      may({ grants, actorId: "other", expense: { ...expense, date: YESTERDAY } }),
    ).toBe(true);
  });

  it("nobody, once cancelled", () => {
    expect(
      may({
        grants: grant("update", "cancel"),
        expense: { ...expense, status: "cancelled" },
      }),
    ).toBe(false);
  });

  it("says whose it is, or that its day is over", () => {
    expect(correctionRefusal(expense, TODAY)).toBe(EDIT_OWN_EXPENSE_ONLY);
    expect(correctionRefusal({ date: YESTERDAY }, TODAY)).toBe(PAST_EXPENSE);
  });
});

describe("what editing an expense leaves behind", () => {
  const row = (
    id: string,
    kind: "expense" | "expense_reversal",
    reversesMovementId: string | null = null,
  ) => ({
    id,
    kind,
    reversesMovementId,
    sourceId: "e1",
    createdAt: `2026-12-14T08:00:0${id}.000Z`,
  });
  const first = row("1", "expense");
  const undone = row("2", "expense_reversal", "1");
  const second = row("3", "expense");
  const back = row("4", "expense_reversal", "3");

  it("is the replaced amount and its reversal; the last one stays", () => {
    expect(editedAwayIds([first, undone, second])).toEqual(new Set(["1", "2"]));
  });
  it("a cancellation after the edit stays with what it cancelled", () => {
    expect(editedAwayIds([first, undone, second, back])).toEqual(
      new Set(["1", "2"]),
    );
  });
  it("nothing for an expense never edited, nor a cancellation alone", () => {
    expect(editedAwayIds([first, undone])).toEqual(new Set());
    expect(editedAwayIds([back])).toEqual(new Set());
  });
});

it("one category name, however it is spaced or cased", () => {
  expect(sameCategoryName(" نقل  الطلاب ", "نقل الطلاب")).toBe(true);
  expect(sameCategoryName("Fuel", "fuel")).toBe(true);
  expect(sameCategoryName("نقل", "صيانة")).toBe(false);
});
