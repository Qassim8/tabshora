import { describe, expect, it } from "vitest";
import { pageCuts } from "./documentOutput";

describe("pageCuts", () => {
  it("a document that fits is one page", () => {
    expect(pageCuts(1000, 1123, [200, 900])).toEqual([1000]);
  });

  it("cuts after the last whole row that fits the page, never through one", () => {
    // Page 1000 px; rows end at 300, 600, 960, 1100, 1500.
    expect(pageCuts(1900, 1000, [300, 600, 960, 1100, 1500])).toEqual([
      960, 1900,
    ]);
  });

  it("falls back to the page end when no row end is near it", () => {
    expect(pageCuts(2500, 1000, [100, 200])).toEqual([1000, 2000, 2500]);
  });

  it("never makes a sliver: a row end in the first 40% is not a cut", () => {
    expect(pageCuts(1600, 1000, [350])).toEqual([1000, 1600]);
  });

  it("keeps cutting while the rest is taller than a page", () => {
    const cuts = pageCuts(3200, 1000, [900, 1800, 2700]);
    expect(cuts).toEqual([900, 1800, 2700, 3200]);
  });
});
