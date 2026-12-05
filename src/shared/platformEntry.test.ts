import { describe, expect, it } from "vitest";
import {
  copyShortcutIndex,
  defaultFormatFor,
  enterMeansNext,
  entryProgress,
  formatsFor,
  lockState,
  platformValue,
  shortcutLabel,
  type EntryContext,
} from "./platformEntry";

const ctx: EntryContext = {
  student: {
    studentNumber: "S-00047",
    firstName: "إبراهيم",
    fatherName: "زياد",
    grandfatherName: null,
    familyName: "الأحمدي",
    fullName: "إبراهيم زياد الأحمدي",
    gender: "male",
    birthDate: "2018-01-05",
    gradeName: "الثالث الابتدائي",
    sectionName: "أ",
  },
  identity: {
    nationality: "SA",
    documentType: "national_id",
    documentNumber: "١١٠٠٠١٧٠٢٧",
    issueDate: "2023-07-11",
    expiryDate: null,
    issuePlace: "الرياض",
    placeOfBirth: null,
    motherFullName: "سارة أحمد",
  },
  guardian: { fullName: "زياد سعود الأحمدي", phone: "+966527165099" },
};

const val = (source: Parameters<typeof platformValue>[0]["source"], format = defaultFormatFor(source)) =>
  platformValue({ source, format }, ctx);

describe("copy formatting per field type", () => {
  it("writes dates as YYYY-MM-DD or DD/MM/YYYY", () => {
    expect(val("birthDate", "date_iso")).toBe("2018-01-05");
    expect(val("birthDate", "date_dmy")).toBe("05/01/2018");
    expect(val("issueDate", "date_dmy")).toBe("11/07/2023");
  });

  it("keeps name parts separate and never invents a missing one", () => {
    expect(val("firstName")).toBe("إبراهيم");
    expect(val("fatherName")).toBe("زياد");
    expect(val("grandfatherName")).toBeNull();
    expect(val("familyName")).toBe("الأحمدي");
  });

  it("always copies Latin digits, even if stored with Arabic ones", () => {
    expect(val("documentNumber")).toBe("1100017027");
    expect(val("studentNumber")).toBe("S-00047");
  });

  it("writes phones locally or internationally", () => {
    expect(val("guardianPhone", "phone_local")).toBe("0527165099");
    expect(val("guardianPhone", "phone_e164")).toBe("+966527165099");
  });

  it("reads country, document type and gender as words or codes", () => {
    expect(val("nationality")).toBe("المملكة العربية السعودية");
    expect(val("nationalityCode")).toBe("SA");
    expect(val("documentType")).toBe("هوية وطنية");
    expect(val("gender")).toBe("ذكر");
  });

  it("returns null for what is missing, so the screen can say so", () => {
    expect(val("placeOfBirth")).toBeNull();
    expect(val("expiryDate", "date_iso")).toBeNull();
    expect(
      platformValue(
        { source: "motherFullName", format: "text" },
        { ...ctx, identity: null },
      ),
    ).toBeNull();
  });

  it("offers only the formats that fit the kind of value", () => {
    expect(formatsFor("date")).toEqual(["date_iso", "date_dmy"]);
    expect(formatsFor("phone")).toEqual(["phone_local", "phone_e164"]);
    expect(formatsFor("text")).toEqual(["text"]);
  });
});

describe("keyboard", () => {
  const key = (code: string, over: Partial<Parameters<typeof copyShortcutIndex>[0]> = {}) =>
    copyShortcutIndex({
      code,
      ctrlKey: true,
      metaKey: false,
      shiftKey: true,
      altKey: false,
      ...over,
    });

  it("Ctrl+Shift+digit (Cmd+Shift on Mac) copies that field", () => {
    expect(key("Digit1")).toBe(0);
    expect(key("Digit9")).toBe(8);
    expect(key("Digit0")).toBe(9);
    expect(key("Digit3", { ctrlKey: false, metaKey: true })).toBe(2);
  });

  it("ignores Alt+digit, a missing Shift, and non-digits", () => {
    expect(key("Digit1", { altKey: true })).toBeNull();
    expect(key("Digit1", { shiftKey: false })).toBeNull();
    expect(key("Digit1", { ctrlKey: false })).toBeNull();
    expect(key("KeyA")).toBeNull();
  });

  it("shows the shortcut next to the first ten buttons only", () => {
    expect(shortcutLabel(0, false)).toBe("Ctrl+Shift+1");
    expect(shortcutLabel(9, false)).toBe("Ctrl+Shift+0");
    expect(shortcutLabel(2, true)).toBe("⌘+Shift+3");
    expect(shortcutLabel(10, false)).toBeNull();
  });

  it("Enter means 'next' only outside text fields and buttons", () => {
    const el = (tag: string) => document.createElement(tag);
    expect(enterMeansNext(el("input"))).toBe(false);
    expect(enterMeansNext(el("textarea"))).toBe(false);
    expect(enterMeansNext(el("select"))).toBe(false);
    expect(enterMeansNext(el("button"))).toBe(false);
    expect(enterMeansNext(el("div"))).toBe(true);
    expect(enterMeansNext(document.body)).toBe(true);
  });
});

describe("soft lock", () => {
  const now = "2026-12-05T10:00:00+03:00";
  const lock = (by: string | null, at: string | null) => ({
    lockedBy: by,
    lockedAt: at,
  });
  const me = "11111111-1111-4111-8111-111111111111";
  const other = "22222222-2222-4222-8222-222222222222";

  it("is free with no lock, mine for the same user, other for a colleague", () => {
    expect(lockState(null, me, now)).toBe("free");
    expect(lockState(lock(null, null), me, now)).toBe("free");
    expect(lockState(lock(me, "2026-12-05T09:58:00+03:00"), me, now)).toBe("mine");
    expect(lockState(lock(other, "2026-12-05T09:58:00+03:00"), me, now)).toBe(
      "other",
    );
  });

  it("expires by itself after ten minutes", () => {
    expect(lockState(lock(other, "2026-12-05T09:49:00+03:00"), me, now)).toBe(
      "free",
    );
    expect(lockState(lock(other, "2026-12-05T09:50:30+03:00"), me, now)).toBe(
      "other",
    );
  });
});

describe("progress", () => {
  it("counts entered, needs-fix and pending, and the percentage entered", () => {
    const p = entryProgress([
      "entered",
      "entered",
      "needs_fix",
      "pending",
      "pending",
      "pending",
      "pending",
      "pending",
    ]);
    expect(p).toEqual({
      total: 8,
      entered: 2,
      needsFix: 1,
      pending: 5,
      percent: 25,
    });
    expect(entryProgress([])).toMatchObject({ total: 0, percent: 0 });
  });
});
