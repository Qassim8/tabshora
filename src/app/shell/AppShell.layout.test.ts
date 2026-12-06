import { describe, expect, it } from "vitest";
import shell from "./AppShell.tsx?raw";
import container from "../../components/ui/page-container.tsx?raw";

/**
 * jsdom has no layout, so the width fix cannot be measured here. This guards
 * the classes that make it work (the browser check covers the rest): a grid
 * track of minmax(0,1fr) and min-w-0 on every ancestor of the page, so a wide
 * table or tab strip scrolls inside its own box instead of widening the page.
 */
describe("page width guards", () => {
  it("keeps the shell columns shrinkable", () => {
    expect(shell).toContain("grid-cols-[minmax(0,1fr)]");
    expect(shell).toContain("lg:grid-cols-[auto_minmax(0,1fr)]");
    expect(shell).toMatch(/<main[^>]*min-w-0/);
  });
  it("gives every page one container with a single shrinkable column", () => {
    expect(container).toContain("min-w-0");
    expect(container).toContain("grid-cols-1");
  });
});
