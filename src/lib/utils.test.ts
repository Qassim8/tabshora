import { describe, expect, it } from "vitest";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "./utils";

// The `--text-*` tokens of index.css (Vitest does not load the CSS itself).
const sizes = ["caption", "small", "body", "lead", "title", "h2", "h1"];

describe("cn and the project's font sizes", () => {
  it.each(sizes)("keeps the colour next to text-%s", (size) => {
    expect(cn("text-primary-foreground", `text-${size}`)).toBe(
      `text-primary-foreground text-${size}`,
    );
  });

  it("lets the later size win", () => {
    expect(cn("text-body", "text-lead")).toBe("text-lead");
  });

  it.each(["sm", "md", "lg"] as const)(
    "a %s primary button keeps its text colour",
    (size) => {
      expect(cn(buttonVariants({ variant: "primary", size }))).toContain(
        "text-primary-foreground",
      );
    },
  );
});
