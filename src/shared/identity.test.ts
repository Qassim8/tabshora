import { describe, expect, it } from "vitest";
import {
  checkDocument,
  expiryState,
  identityCompleteness,
  normalizeDocumentNumber,
} from "./identity";

const doc = (
  documentType: Parameters<typeof checkDocument>[0]["documentType"],
  documentNumber: string,
  nationality: "SA" | "SD" | null = "SA",
) =>
  checkDocument({
    documentType,
    documentNumber,
    nationality,
    residenceCountry: "SA",
  });

describe("normalizeDocumentNumber", () => {
  it("turns Arabic digits into Western and strips separators", () => {
    expect(normalizeDocumentNumber("١٠٢٣ ٤٥٦-٧٨٩٠")).toBe(
      "1023456789 0".replace(" ", ""),
    );
    expect(normalizeDocumentNumber("ab-123")).toBe("AB123");
  });
});

describe("checkDocument", () => {
  it("accepts a Saudi national ID: 10 digits starting with 1", () => {
    expect(doc("national_id", "1000000008").errors).toEqual([]);
  });
  it("rejects a Saudi national ID with the wrong length or prefix", () => {
    expect(doc("national_id", "100000008").errors).toHaveLength(1);
    expect(doc("national_id", "2000000007").errors).toHaveLength(1);
  });
  it("accepts a residence permit starting with 2, whatever the nationality", () => {
    expect(doc("residence_permit", "2000000007", "SD").errors).toEqual([]);
    expect(doc("residence_permit", "1000000008", "SD").errors).toHaveLength(1);
  });
  it("makes a wrong check digit a warning, never an error", () => {
    const r = doc("national_id", "1000000001");
    expect(r.errors).toEqual([]);
    expect(r.warnings).toHaveLength(1);
  });
  it("uses the generic rule for other countries", () => {
    expect(doc("national_id", "123456789012", "SD").errors).toEqual([]);
    expect(doc("national_id", "12", "SD").errors).toHaveLength(1);
    expect(doc("passport", "A1234567", "SD").errors).toEqual([]);
    expect(doc("passport", "A12 #", "SD").errors).toHaveLength(1);
  });
  it("needs a type when there is a number", () => {
    expect(doc(null, "1000000008").errors).toHaveLength(1);
  });
  it("accepts an empty number", () => {
    expect(doc("national_id", "").errors).toEqual([]);
  });
});

describe("identityCompleteness", () => {
  it("counts filled fields out of eight, including the photo", () => {
    const empty = identityCompleteness(null, false);
    expect(empty).toMatchObject({ filled: 0, total: 8 });
    const some = identityCompleteness(
      {
        nationality: "SA",
        documentType: "national_id",
        documentNumber: "1000000008",
        issueDate: null,
        issuePlace: " ",
        placeOfBirth: "الرياض",
        motherFullName: null,
      },
      true,
    );
    expect(some.filled).toBe(5);
    expect(some.missing).toEqual(["issueDate", "issuePlace", "motherFullName"]);
  });
});

describe("expiryState", () => {
  it("is relative to the given date, not the clock", () => {
    expect(expiryState("2026-12-05", "2026-12-05")).toMatchObject({
      state: "expiring",
      daysLeft: 0,
    });
    expect(expiryState("2026-12-04", "2026-12-05").state).toBe("expired");
    expect(expiryState("2027-02-03", "2026-12-05").state).toBe("expiring"); // 60 days
    expect(expiryState("2027-02-04", "2026-12-05").state).toBe("ok"); // 61 days
    expect(expiryState(null, "2026-12-05").state).toBe("none");
  });
});
