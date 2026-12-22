import { describe, expect, it } from "vitest";
import { receiptWhatsAppText } from "./receiptData";

describe("receiptWhatsAppText", () => {
  it("adds the public check link only with the real server", () => {
    expect(receiptWhatsAppText("نص", "tok", "http")).toBe(
      // A right-to-left line; the address itself is not wrapped (DEC-043).
      `نص\n\u200fللتحقق من الإيصال: ${window.location.origin}/r/tok`,
    );
    expect(receiptWhatsAppText("نص", "tok", "mock")).toBe("نص");
    expect(receiptWhatsAppText("نص", null, "http")).toBe("نص");
  });
});
