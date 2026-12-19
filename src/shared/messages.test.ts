import { describe, expect, it } from "vitest";
import {
  DEFAULT_MESSAGE_TEMPLATES,
  type AccountSummary,
} from "@/shared/schemas";
import {
  closingMessage,
  receiptMessage,
  reminderMessage,
  renderTemplate,
  sampleReceipt,
} from "./messages";

/** Intl puts a no-break space between the number and the symbol. */
const plain = (s: string | undefined) => s?.replace(/[\u00a0\u202f]/g, " ");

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

describe("message templates", () => {
  it("fills the variables and drops unknown ones", () => {
    expect(
      renderTemplate("مرحباً أ. {الاسم}، {غير_معروف} شكراً — {المدرسة}", {
        الاسم: "سعد",
        المدرسة: "طبشورة",
      }),
    ).toBe("مرحباً أ. سعد، شكراً — طبشورة");
  });

  it("the receipt text has the name, amount, date, remaining, next date and school", () => {
    const { receipt, payment } = sampleReceipt("مدارس طبشورة", "SAR");
    const text = plain(
      receiptMessage(DEFAULT_MESSAGE_TEMPLATES.receipt, receipt, payment),
    );
    expect(text).toBe(
      "مرحباً أ. عبدالله محمد الشهري، تم استلام 1,000.00 ر.س. بتاريخ الجمعة 4 ديسمبر 2026. المتبقي: 9,000.00 ر.س. الموعد القادم: الجمعة 1 يناير 2027 بمبلغ 3,000.00 ر.س. شكراً لكم — مدارس طبشورة",
    );
    expect(text).not.toMatch(/[\u200e\u200f\u061c]/);
  });

  it("without a next date the sentence disappears cleanly", () => {
    const { receipt, payment } = sampleReceipt("مدارس طبشورة", "SAR");
    const text = plain(
      receiptMessage(
        DEFAULT_MESSAGE_TEMPLATES.receipt,
        { ...receipt, nextDue: null },
        payment,
      ),
    );
    expect(text).not.toContain("الموعد القادم");
    expect(text).not.toMatch(/ {2}/);
    expect(text).toContain("المتبقي: 9,000.00 ر.س. شكراً لكم");
    expect(text).not.toContain("..");
  });

  it("the courtesy title is part of the template", () => {
    const { receipt, payment } = sampleReceipt("س", "SAR");
    expect(receiptMessage("أهلاً د. {الاسم}", receipt, payment)).toBe(
      "أهلاً د. عبدالله محمد الشهري",
    );
  });

  it("the reminder uses the overdue amount, nothing when nothing is late", () => {
    const t = DEFAULT_MESSAGE_TEMPLATES.reminder;
    const text = plain(
      reminderMessage(t, "سعد", [summary({ overdueMinor: 15000 })], "طبشورة"),
    );
    expect(text).toBe(
      "السلام عليكم أ. سعد، نذكّركم بمبلغ متأخر من رسوم الأبناء قدره 150.00 ر.س. شكراً لكم — طبشورة",
    );
    expect(reminderMessage(t, "سعد", [summary({})], "طبشورة")).toBeUndefined();
  });
});

describe("closingMessage (DEC-030)", () => {
  it("says the day, expected, counted with the shortage, handed over and carried", () => {
    const text = closingMessage({
      schoolName: "طبشورة",
      branchName: "فرع الرياض",
      date: "2026-12-03",
      currency: "SAR",
      expectedMinor: 125_000,
      countedMinor: 120_000,
      differenceMinor: -5_000,
      handedOverMinor: 100_000,
      carriedMinor: 20_000,
    });
    expect(text).toContain("بيان إقفال الصندوق — فرع الرياض، طبشورة");
    expect(text).toMatch(/المعدود: 1,200\.00\sر\.س\. \(عجز 50\.00\sر\.س\.\)/);
    expect(text).toMatch(/المرحَّل لليوم التالي: 200\.00\sر\.س\./);
    expect(text).not.toMatch(/[\u200e\u200f\u061c]/);
  });
});
