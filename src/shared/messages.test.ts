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
  stripDirectionMarks,
  LRI,
  PDI,
  RLM,
} from "./messages";

/**
 * The words alone: without the direction marks (tested on their own below),
 * and with plain spaces (Intl puts a no-break one before the symbol).
 */
const plain = (s: string | undefined) =>
  s === undefined
    ? undefined
    : stripDirectionMarks(s).replace(/[\u00a0\u202f]/g, " ");

const MARKS = /[\u200e\u200f\u061c\u2066-\u2069]/;
const isolated = (run: string) => `${LRI}${run}${PDI}`;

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
    ).toBe(`${RLM}مرحباً أ. سعد، شكراً — طبشورة`);
  });

  it("the receipt text has the name, amount, date, remaining, next date and school", () => {
    const { receipt, payment } = sampleReceipt("مدارس طبشورة", "SAR");
    const text = plain(
      receiptMessage(DEFAULT_MESSAGE_TEMPLATES.receipt, receipt, payment),
    );
    expect(text?.split("\n")).toEqual([
      "مرحباً أ. عبدالله محمد الشهري",
      "تم استلام دفعة الرسوم.",
      "رقم الإيصال: RCPT-RYD-2627-000123",
      "التاريخ: الجمعة 4 ديسمبر 2026",
      "المبلغ: 1,000.00 ر.س.",
      "المتبقي: 9,000.00 ر.س.",
      "الموعد القادم: الجمعة 1 يناير 2027 بمبلغ 3,000.00 ر.س.",
      "شكراً لكم — مدارس طبشورة",
    ]);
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
    expect(text).toContain("المتبقي: 9,000.00 ر.س.\nشكراً لكم");
    expect(text).not.toContain("..");
  });

  it("a «العنوان: القيمة» line with nothing to say goes; the author's blank line stays", () => {
    expect(
      plain(renderTemplate("أ\n\nالتاريخ: {التاريخ}\n{الموعد_القادم}\nب", {})),
    ).toBe("أ\n\nب");
  });

  it("the courtesy title is part of the template", () => {
    const { receipt, payment } = sampleReceipt("س", "SAR");
    expect(receiptMessage("أهلاً د. {الاسم}", receipt, payment)).toBe(
      `${RLM}أهلاً د. عبدالله محمد الشهري`,
    );
  });

  it("the reminder uses the overdue amount, nothing when nothing is late", () => {
    const t = DEFAULT_MESSAGE_TEMPLATES.reminder;
    const text = plain(
      reminderMessage(t, "سعد", [summary({ overdueMinor: 15000 })], "طبشورة"),
    );
    expect(text).toBe(
      "السلام عليكم أ. سعد\nنذكّركم بمبلغ متأخر من رسوم الأبناء.\nالمتأخر: 150.00 ر.س.\nشكراً لكم — طبشورة",
    );
    expect(reminderMessage(t, "سعد", [summary({})], "طبشورة")).toBeUndefined();
  });
});

describe("Arabic with numbers (DEC-043)", () => {
  const { receipt, payment } = sampleReceipt("مدارس طبشورة", "SAR");
  const text = receiptMessage(
    DEFAULT_MESSAGE_TEMPLATES.receipt,
    receipt,
    payment,
  );

  it("starts every line with RLM", () => {
    const lines = text.split("\n");
    expect(lines).toHaveLength(8);
    expect(lines.filter((l) => !l.startsWith(RLM))).toEqual([]);
  });

  it("isolates amounts, date numbers and the receipt number", () => {
    for (const run of [
      "RCPT-RYD-2627-000123",
      "4",
      "2026",
      "1,000.00",
      "9,000.00",
      "1",
      "2027",
      "3,000.00",
    ])
      expect(text).toContain(isolated(run));
    // Nothing numeric is left outside an isolate.
    expect(text.replace(/\u2066[^\u2069]*\u2069/g, "")).not.toMatch(/[0-9A-Za-z]/);
    // Arabic words are never inside one.
    expect(text).not.toMatch(/\u2066[^\u2069]*[\u0621-\u064a]/);
  });

  it("leaves the template as written: the marks are in the message only", () => {
    for (const raw of Object.values(DEFAULT_MESSAGE_TEMPLATES))
      expect(raw).not.toMatch(MARKS);
    // Digits the author typed, and names, are not wrapped.
    expect(
      renderTemplate("الحساب 12345 — {المدرسة}", { المدرسة: "Al Noor 2" }),
    ).toBe(`${RLM}الحساب 12345 — Al Noor 2`);
  });

  it("isolates a Latin currency sign apart from its number", () => {
    expect(
      renderTemplate("{المبلغ}", { المبلغ: "150.00\u00a0US$" }),
    ).toBe(`${RLM}${isolated("150.00")}\u00a0${isolated("US$")}`);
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
