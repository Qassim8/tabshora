import { beforeAll, describe, expect, it } from "vitest";
import {
  add,
  convert,
  CurrencyMismatchError,
  currencySymbol,
  formatMoney,
  fromMinor,
  money,
  normalizeDecimalInput,
  registerCurrencies,
  sub,
  toMinor,
} from "./money";

beforeAll(() => {
  registerCurrencies([
    {
      code: "SAR",
      nameAr: "ريال سعودي",
      symbol: "ر.س",
      decimals: 2,
      isActive: true,
    },
    {
      code: "USD",
      nameAr: "دولار أمريكي",
      symbol: "$",
      decimals: 2,
      isActive: true,
    },
    {
      code: "KWD",
      nameAr: "دينار كويتي",
      symbol: "د.ك",
      decimals: 3,
      isActive: true,
    },
    { code: "JPY", nameAr: "ين", symbol: "¥", decimals: 0, isActive: true },
  ]);
});

describe("toMinor / fromMinor", () => {
  it("parses decimal strings exactly", () => {
    expect(toMinor("1234.5", "SAR")).toBe(123450);
    expect(toMinor("0.1", "KWD")).toBe(100);
    expect(toMinor("15", "JPY")).toBe(15);
    expect(toMinor("-3.25", "USD")).toBe(-325);
  });
  it("handles float noise from numbers", () => {
    expect(toMinor(0.1 + 0.2, "SAR")).toBe(30);
  });
  it("rejects more decimals than the currency allows", () => {
    expect(() => toMinor("1.005", "SAR")).toThrow();
    expect(() => toMinor("1.5", "JPY")).toThrow();
  });
  it("rejects garbage", () => {
    expect(() => toMinor("1,000", "SAR")).toThrow();
  });
  it("round-trips", () => {
    expect(fromMinor(123450, "SAR")).toBe("1234.50");
    expect(fromMinor(5, "SAR")).toBe("0.05");
    expect(fromMinor(-5, "KWD")).toBe("-0.005");
    expect(fromMinor(42, "JPY")).toBe("42");
  });
  it("rejects non-integers", () => {
    expect(() => fromMinor(1.5, "SAR")).toThrow(RangeError);
  });
});

describe("add / sub", () => {
  it("works in the same currency", () => {
    expect(add(money(100, "SAR"), money(250, "SAR"))).toEqual(
      money(350, "SAR"),
    );
    expect(sub(money(100, "SAR"), money(250, "SAR"))).toEqual(
      money(-150, "SAR"),
    );
  });
  it("throws on different currencies", () => {
    expect(() => add(money(1, "SAR"), money(1, "USD"))).toThrow(
      CurrencyMismatchError,
    );
    expect(() => sub(money(1, "SAR"), money(1, "USD"))).toThrow(
      CurrencyMismatchError,
    );
  });
});

describe("convert", () => {
  const usdSar = { baseCurrency: "USD", quoteCurrency: "SAR", rate: "3.75" };
  it("converts base -> quote", () => {
    expect(convert(money(10000, "USD"), usdSar, "SAR")).toEqual(
      money(37500, "SAR"),
    );
  });
  it("converts quote -> base", () => {
    expect(convert(money(37500, "SAR"), usdSar, "USD")).toEqual(
      money(10000, "USD"),
    );
  });
  it("rounds half away from zero", () => {
    // 1 SAR = 0.2666.. USD -> 26.67 cents -> 27
    expect(convert(money(100, "SAR"), usdSar, "USD")).toEqual(money(27, "USD"));
    // 0.5 cent exactly rounds up
    expect(convert(money(1, "USD"), { ...usdSar, rate: "0.5" }, "SAR")).toEqual(
      money(1, "SAR"),
    );
    expect(
      convert(money(-1, "USD"), { ...usdSar, rate: "0.5" }, "SAR"),
    ).toEqual(money(-1, "SAR"));
  });
  it("respects different decimals", () => {
    const kwdSar = { baseCurrency: "KWD", quoteCurrency: "SAR", rate: "12.2" };
    expect(convert(money(1000, "KWD"), kwdSar, "SAR")).toEqual(
      money(1220, "SAR"),
    );
  });
  it("returns the same money for the same currency", () => {
    expect(convert(money(5, "SAR"), usdSar, "SAR")).toEqual(money(5, "SAR"));
  });
  it("rejects a rate that does not match the pair", () => {
    expect(() => convert(money(5, "KWD"), usdSar, "SAR")).toThrow();
  });
});

describe("formatMoney", () => {
  it("uses catalog decimals and Latin digits", () => {
    expect(formatMoney(money(123450, "SAR"))).toContain("1,234.50");
    expect(formatMoney(money(1500, "KWD"))).toContain("1.500");
    expect(formatMoney(money(15, "JPY"))).toMatch(/15(?![.\d])/);
  });
});

describe("input helpers", () => {
  it("uses the catalog symbol, then Intl", () => {
    expect(currencySymbol("SAR")).toBe("ر.س");
    expect(currencySymbol("EUR")).toBe("€");
  });

  it("normalizes Arabic digits and separators", () => {
    expect(normalizeDecimalInput("١٬٢٣٤٫٥٠")).toBe("1234.50");
    expect(normalizeDecimalInput("۱۲ ۳")).toBe("123");
    expect(normalizeDecimalInput("1,500.25")).toBe("1500.25");
  });
});
