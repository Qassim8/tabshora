import path from "node:path";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const eslint = new ESLint({ cwd: root });

async function messages(code: string, file: string) {
  const [r] = await eslint.lintText(code, { filePath: path.join(root, file) });
  return r?.messages.map((m) => m.ruleId) ?? [];
}

describe("src/shared stays free of DOM and React (DEC-038)", () => {
  it("rejects importing react", async () => {
    expect(await messages('import { useState } from "react";\nexport const a = useState;\n', "src/shared/x.ts"))
      .toContain("no-restricted-imports");
  });

  it("rejects importing app code", async () => {
    expect(await messages('import { cn } from "@/lib/utils";\nexport const a = cn;\n', "src/shared/x.ts"))
      .toContain("no-restricted-imports");
  });

  it("rejects DOM globals", async () => {
    const m = await messages("export const a = () => document.title + window.name;\n", "src/shared/x.ts");
    expect(m.filter((r) => r === "no-restricted-globals").length).toBe(2);
  });

  it("allows plain code and zod", async () => {
    expect(await messages('import { z } from "zod";\nexport const a = z.string();\n', "src/shared/x.ts")).toEqual([]);
  });

  it("exempts test files, which run under jsdom", async () => {
    expect(await messages("export const a = () => document.title;\n", "src/shared/x.test.ts"))
      .not.toContain("no-restricted-globals");
  });

  it("does not apply outside src/shared", async () => {
    expect(await messages("export const a = () => document.title;\n", "src/lib/x.ts"))
      .not.toContain("no-restricted-globals");
  });
});
