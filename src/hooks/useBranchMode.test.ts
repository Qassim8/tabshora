import { describe, expect, it } from "vitest";
import type { Branch } from "@/shared/schemas";
import { branchModeOf } from "./useBranchMode";

const branch = (id: string, archivedAt: string | null = null): Branch =>
  ({ id, name: id, archivedAt }) as unknown as Branch;

describe("branchModeOf (one-branch school, DEC-032)", () => {
  it("is single when exactly one branch is active", () => {
    const m = branchModeOf([branch("a")]);
    expect(m.single).toBe(true);
    expect(m.showBranch).toBe(false);
    expect(m.only?.id).toBe("a");
  });

  it("ignores archived branches", () => {
    const m = branchModeOf([
      branch("a"),
      branch("b", "2026-01-01T00:00:00+00:00"),
    ]);
    expect(m.single).toBe(true);
    expect(m.only?.id).toBe("a");
  });

  it("shows the branch again as soon as there are two active ones", () => {
    const m = branchModeOf([branch("a"), branch("b")]);
    expect(m).toEqual({ single: false, only: null, showBranch: true });
  });

  it("does not guess while branches are loading or when there are none", () => {
    expect(branchModeOf(undefined).single).toBe(false);
    expect(branchModeOf([]).single).toBe(false);
  });
});
