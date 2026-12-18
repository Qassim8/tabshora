import { describe, expect, it } from "vitest";
import {
  whatsappUrl,
  formatPhoneDisplay,
  looksLikePhone,
  normalizePhone,
  phoneMatchesQuery,
  samePhone,
} from "./phone";

describe("normalizePhone", () => {
  it.each([
    ["0501234567", "+966501234567"],
    ["+966501234567", "+966501234567"],
    ["00966501234567", "+966501234567"],
    ["050 123 4567", "+966501234567"],
    ["050-123-4567", "+966501234567"],
    ["(050) 123 4567", "+966501234567"],
    ["٠٥٠١٢٣٤٥٦٧", "+966501234567"],
    ["۰۵۰۱۲۳۴۵۶۷", "+966501234567"],
    ["+٩٦٦٥٠١٢٣٤٥٦٧", "+966501234567"],
    ["966501234567", "+966501234567"],
    ["501234567", "+966501234567"],
    ["+966 (0) 50 123 4567", "+966501234567"],
  ])("%s → %s", (raw, expected) => {
    expect(normalizePhone(raw, "966")).toBe(expected);
  });

  it("keeps another country's number as it is", () => {
    expect(normalizePhone("+249912345678", "966")).toBe("+249912345678");
    expect(normalizePhone("00249912345678", "966")).toBe("+249912345678");
    expect(normalizePhone("+249 91 234 5678", "966")).toBe("+249912345678");
  });

  it("uses the given country code for local numbers", () => {
    expect(normalizePhone("0912345678", "249")).toBe("+249912345678");
  });

  it.each(["", "abc", "12", "+", "05012x4567", "+966+501234567"])(
    "rejects %j",
    (raw) => {
      expect(normalizePhone(raw, "966")).toBeNull();
    },
  );

  it("treats different spellings of one number as the same", () => {
    expect(samePhone("0501234567", "00966 50 123 4567")).toBe(true);
    expect(samePhone("0501234567", "0501234568")).toBe(false);
  });
});

describe("phone search and display", () => {
  it("matches partial input on the stored number", () => {
    expect(phoneMatchesQuery("+966501234567", "050123")).toBe(true);
    expect(phoneMatchesQuery("+966501234567", "٠٥٠١٢٣")).toBe(true);
    expect(phoneMatchesQuery("+966501234567", "999")).toBe(false);
    expect(phoneMatchesQuery("+966501234567", "05")).toBe(false); // too short
  });

  it("tells a phone search from a name", () => {
    expect(looksLikePhone("0501234")).toBe(true);
    expect(looksLikePhone("أحمد")).toBe(false);
  });

  it("formats for reading", () => {
    expect(formatPhoneDisplay("+966501234567")).toBe("+966 50 123 4567");
    expect(formatPhoneDisplay("+249912345678")).toBe("+249 91 234 5678");
  });
});

describe("whatsappUrl", () => {
  it("builds a wa.me link from E.164, with optional text", () => {
    expect(whatsappUrl("+966501234567")).toBe("https://wa.me/966501234567");
    expect(whatsappUrl("+966501234567", "السلام عليكم")).toBe(
      `https://wa.me/966501234567?text=${encodeURIComponent("السلام عليكم")}`,
    );
    expect(whatsappUrl("0501234567")).toBeNull();
  });
});
