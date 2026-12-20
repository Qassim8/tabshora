import { defineConfig } from "tsup";
import path from "node:path";

// Shared code (../src/shared) is bundled into the output; npm packages stay
// external (loaded from server/node_modules), which keeps one copy of zod
// at run time. See docs/server/05-delivery-plan.md §1.
export default defineConfig({
  entry: { index: "src/index.ts" },
  format: ["esm"],
  target: "node22",
  platform: "node",
  clean: true,
  sourcemap: true,
  esbuildOptions(o) {
    o.alias = {
      "@/shared": path.resolve(import.meta.dirname, "../src/shared"),
    };
  },
});
