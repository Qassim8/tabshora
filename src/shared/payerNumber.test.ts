import { describe, expect, it } from "vitest";
import {
  formatPayerNumber,
  isPayerNumberSearch,
  isSearchable,
  payerNumberOf,
} from "./payerNumber";

describe("رقم ولي الأمر (DEC-053)", () => {
  it("is five digits, and longer when the school outgrows them", () => {
    expect(formatPayerNumber(1)).toBe("P-00001");
    expect(formatPayerNumber(123456)).toBe("P-123456");
  });

  it.each([
    ["125", "P-00125"],
    ["00125", "P-00125"],
    ["٠٠١٢٥", "P-00125"],
    ["١٢٥", "P-00125"],
    ["p-125", "P-00125"],
    ["P 00125", "P-00125"],
    [" P00125 ", "P-00125"],
    ["7", "P-00007"],
    ["123456", "P-123456"],
  ])("«%s» is read as %s", (typed, number) => {
    expect(payerNumberOf(typed)).toBe(number);
  });

  it.each(["", "0", "P-0", "محمد", "0501", "0501234567", "S-00125", "12a", "12 5"])(
    "«%s» is no payer's number",
    (typed) => {
      expect(payerNumberOf(typed)).toBeNull();
    },
  );

  it("matches the whole number only, never a part of it", () => {
    expect(isPayerNumberSearch("125", "P-00125")).toBe(true);
    expect(isPayerNumberSearch("12", "P-00125")).toBe(false);
    expect(isPayerNumberSearch("محمد", null)).toBe(false);
  });

  it("one digit can be searched, one letter cannot", () => {
    expect(isSearchable("7")).toBe(true);
    expect(isSearchable("م")).toBe(false);
    expect(isSearchable("مح")).toBe(true);
  });
});
