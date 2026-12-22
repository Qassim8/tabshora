import path from "node:path";
import { defineConfig } from "vitest/config";

const root = path.resolve(import.meta.dirname, "..");

export default defineConfig({
  resolve: {
    alias: [
      // The parity harness: the same service tests the web app runs on the
      // mock run here against the real server (05-delivery-plan §3).
      { find: "@/test/parity", replacement: path.resolve(import.meta.dirname, "test/support/parityHttp.ts") },
      // One copy of zod for server code and the shared code it imports.
      { find: /^zod$/, replacement: path.resolve(import.meta.dirname, "node_modules/zod") },
      { find: /^@\//, replacement: `${root}/src/` },
    ],
  },
  test: {
    environment: "node",
    globalSetup: ["./test/support/globalSetup.ts"],
    include: [
      "test/**/*.test.ts",
      "src/**/*.test.ts",
      // Service tests written against the parity harness.
      "../src/services/mock/**/*.parity.test.ts",
    ],
    testTimeout: 30000,
    // Building a database per test is slow on a busy or slow machine.
    hookTimeout: 60000,
  },
});
