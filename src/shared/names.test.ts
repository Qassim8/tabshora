import { describe, expect, it } from "vitest";
import { deriveFullName, firstNameOf, splitFullName } from "./names";
import { matchesNameSearch } from "./text";

describe("deriveFullName", () => {
  it("joins the parts and skips an empty grandfather", () => {
    expect(
      deriveFullName({
        firstName: "ليان",
        fatherName: "محمد",
        grandfatherName: null,
        familyName: "الحربي",
      }),
    ).toBe("ليان محمد الحربي");
    expect(
      deriveFullName({
        firstName: " ليان ",
        fatherName: "محمد",
        grandfatherName: "سعد",
        familyName: "الحربي",
      }),
    ).toBe("ليان محمد سعد الحربي");
  });
});

describe("splitFullName", () => {
  it("splits three words as first, father, family", () => {
    expect(splitFullName("ليان محمد الحربي")).toEqual({
      firstName: "ليان",
      fatherName: "محمد",
      grandfatherName: null,
      familyName: "الحربي",
    });
  });
  it("puts the extra middle words in the grandfather", () => {
    expect(splitFullName("ليان محمد سعد الحربي").grandfatherName).toBe("سعد");
  });
  it("keeps عبد الله together", () => {
    expect(splitFullName("عبد الله محمد العنزي")).toMatchObject({
      firstName: "عبد الله",
      fatherName: "محمد",
      familyName: "العنزي",
    });
  });
  it("copes with one and two words", () => {
    expect(splitFullName("ليان").familyName).toBe("");
    expect(splitFullName("ليان الحربي")).toMatchObject({
      firstName: "ليان",
      familyName: "الحربي",
    });
  });
  it("round-trips through deriveFullName", () => {
    const name = "سارة أحمد عبدالله الشهري";
    expect(deriveFullName(splitFullName(name))).toBe(name);
  });
});

describe("matchesNameSearch", () => {
  it("matches words in any part, skipping the middle names", () => {
    expect(matchesNameSearch("محمد الحربي", "ليان محمد سعد الحربي")).toBe(true);
    expect(matchesNameSearch("الحربى ليان", "ليان محمد سعد الحربي")).toBe(true);
  });
  it("is Arabic-aware (hamza, ta marbuta)", () => {
    expect(matchesNameSearch("احمد", "أحمد علي")).toBe(true);
    expect(matchesNameSearch("فاطمه", "فاطمة علي")).toBe(true);
  });
  it("needs every word", () => {
    expect(matchesNameSearch("محمد الشهري", "ليان محمد الحربي")).toBe(false);
  });
});

describe("firstNameOf (guardian, display only)", () => {
  it("takes the first word, keeping joining names together", () => {
    expect(firstNameOf("محمد أحمد الطاهر")).toBe("محمد");
    expect(firstNameOf("عبد الله محمد الشهري")).toBe("عبد الله");
    expect(firstNameOf("أبو بكر علي")).toBe("أبو بكر");
    expect(firstNameOf("  فاطمة  ")).toBe("فاطمة");
    expect(firstNameOf("عبد")).toBe("عبد");
    expect(firstNameOf("")).toBe("");
  });
});
