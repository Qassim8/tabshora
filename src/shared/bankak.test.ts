import { describe, expect, it } from "vitest";
import {
  bankakEquivalentMinor,
  cashboxAccepts,
  normalizeBankakRef,
  offeredMethods,
  parseBankakRate,
} from "./bankak";

describe("the equivalent of the pounds", () => {
  it("divides the pounds by the rate, in minor units", () => {
    // 150,000.00 pounds at 600 pounds for 1 riyal = 250.00 riyals
    expect(bankakEquivalentMinor(15_000_000, "600", "SAR")).toBe(25_000);
    expect(bankakEquivalentMinor(15_000_000, "598.5", "SAR")).toBe(25_063);
  });

  it("rounds half up to the currency's minor unit", () => {
    // 100.00 / 3 = 33.333… → 33.33 ; 200.00 / 3 = 66.666… → 66.67
    expect(bankakEquivalentMinor(10_000, "3", "SAR")).toBe(3_333);
    expect(bankakEquivalentMinor(20_000, "3", "SAR")).toBe(6_667);
    // exactly half: 0.01 pound / 2 = 0.005 → 0.01
    expect(bankakEquivalentMinor(1, "2", "SAR")).toBe(1);
  });

  it("is null for an unusable rate or amount", () => {
    expect(bankakEquivalentMinor(10_000, "0", "SAR")).toBeNull();
    expect(bankakEquivalentMinor(10_000, "abc", "SAR")).toBeNull();
    expect(bankakEquivalentMinor(0, "600", "SAR")).toBeNull();
    expect(bankakEquivalentMinor(-5, "600", "SAR")).toBeNull();
  });
});

describe("the rate as typed", () => {
  it("accepts Arabic digits and keeps exact decimal text", () => {
    expect(parseBankakRate("٦٠٠")).toBe("600");
    expect(parseBankakRate("598.50")).toBe("598.5");
    expect(parseBankakRate("598٫5")).toBe("598.5");
  });
  it("refuses zero, text and too many decimals", () => {
    for (const bad of ["", "0", "0.000", "-3", "1e3", "1.1234567"])
      expect(parseBankakRate(bad), bad).toBeNull();
  });
});

describe("the operation number", () => {
  it("is one number however it was typed", () => {
    const a = normalizeBankakRef(" ١٢٣-456 789 ");
    expect(a).toBe("123456789");
    expect(normalizeBankakRef("ab-12")).toBe("AB12");
    expect(normalizeBankakRef("   ")).toBe("");
  });
});

describe("cashboxes", () => {
  it("a cashbox that takes transfers takes Bankak, and offers it", () => {
    expect(cashboxAccepts(["cash", "bank_transfer"], "bankak_sdg")).toBe(true);
    expect(cashboxAccepts(["cash"], "bankak_sdg")).toBe(false);
    expect(offeredMethods(["cash", "bank_transfer"])).toEqual([
      "cash",
      "bank_transfer",
      "bankak_sdg",
    ]);
    expect(offeredMethods(["cash"])).toEqual(["cash"]);
    expect(offeredMethods(["bank_transfer", "bankak_sdg"])).toEqual([
      "bank_transfer",
      "bankak_sdg",
    ]);
  });
});
