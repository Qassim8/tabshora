import { describe, expect, it } from "vitest";
import { z } from "zod";
import { changedFields, mergePatch } from "./patch";

describe("changedFields", () => {
  it("keeps only what differs, nested values and lists included", () => {
    const opened = { a: 1, b: { x: 1, y: 2 }, c: ["p"], d: null as string | null };
    expect(changedFields(opened, { ...opened, b: { x: 1, y: 2 }, c: ["p"] })).toEqual({});
    expect(changedFields(opened, { a: 2, b: { x: 1, y: 3 }, c: ["p", "q"], d: "" })).toEqual({
      a: 2,
      b: { x: 1, y: 3 },
      c: ["p", "q"],
      d: "",
    });
  });

  it("a value emptied to null is a change", () => {
    const opened: { phone: string | null } = { phone: "+966500000000" };
    expect(changedFields(opened, { phone: null })).toEqual({ phone: null });
  });
});

describe("mergePatch", () => {
  const Whole = z.object({ name: z.string().min(1), kind: z.enum(["a", "b"]) });
  const Patch = Whole.partial().strict();

  it("puts the changes over the current row", () => {
    expect(mergePatch(Whole, Patch, { name: "قديم", kind: "a" }, { kind: "b" }).data).toEqual({
      name: "قديم",
      kind: "b",
    });
  });

  it("refuses an unknown field and an incomplete new row", () => {
    expect(mergePatch(Whole, Patch, { name: "قديم", kind: "a" }, { rate: 1 }).success).toBe(false);
    expect(mergePatch(Whole, Patch, undefined, { kind: "b" }).success).toBe(false);
  });
});
