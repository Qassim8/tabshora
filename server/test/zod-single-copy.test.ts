import { build } from "tsup";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { Id } from "@/shared/schemas";

describe("one copy of zod (docs/server/05 §1)", () => {
  it("shared schemas are built from the same zod classes as the server's", () => {
    // Prototype identity, not instanceof (zod 4 answers instanceof by traits,
    // so it would pass even with two copies).
    expect(Object.getPrototypeOf(Id)).toBe(Object.getPrototypeOf(z.uuid()));
  });

  it("the build bundles src/shared and keeps zod external", async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "tabshora-build-"));
    try {
      await build({ config: path.resolve(import.meta.dirname, "../tsup.config.ts"), outDir: out, silent: true, sourcemap: false });
      const js = fs.readFileSync(path.join(out, "index.js"), "utf8");
      // shared code is inside the output
      expect(js).toContain("var AppError = class");
      expect(js).not.toMatch(/from "@\/shared/);
      // zod is imported, not inlined: one copy at run time
      expect(js).toMatch(/from "zod"/);
      expect(js).not.toContain("$constructor(");
      // A size guard only: an inlined zod adds far more than this (the `$constructor(` check above is the real one).
      expect(Buffer.byteLength(js)).toBeLessThan(650_000);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });
});
