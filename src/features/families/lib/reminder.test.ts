import { describe, expect, it } from "vitest";
import type { AccountSummary } from "@/shared/schemas";
import { reminderText, reminderUrl } from "./reminder";

const summary = (o: Partial<AccountSummary>): AccountSummary => ({
  currency: "SAR",
  grossMinor: 0,
  discountMinor: 0,
  surchargeMinor: 0,
  netMinor: 0,
  paidMinor: 0,
  remainingMinor: 0,
  overdueMinor: 0,
  scheduledMinor: 0,
  unscheduledMinor: 0,
  creditMinor: 0,
  hasSchedule: true,
  ...o,
});

describe("WhatsApp reminder", () => {
  it("mentions the overdue amount", () => {
    const text = reminderText("سعد", [summary({ overdueMinor: 15000 })]);
    expect(text).toContain("سعد");
    // The amount isolated, the line right to left (DEC-043).
    expect(text).toContain("\u2066150.00\u2069");
    expect(text?.startsWith("\u200f")).toBe(true);
  });

  it("is an empty chat with nothing overdue or no payment dates", () => {
    expect(reminderText("سعد", [summary({})])).toBeUndefined();
    expect(
      reminderText("سعد", [summary({ overdueMinor: 100, hasSchedule: false })]),
    ).toBeUndefined();
    expect(reminderUrl("+966501112233", "سعد", [])).toBe(
      "https://wa.me/966501112233",
    );
  });
});
