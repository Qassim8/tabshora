import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@/shared": path.resolve(import.meta.dirname, "../src/shared"),
      // One copy of zod for server code and the shared code it imports.
      zod: path.resolve(import.meta.dirname, "node_modules/zod"),
    },
  },
  test: {
    environment: "node",
    globalSetup: ["./test/support/globalSetup.ts"],
    include: ["test/**/*.test.ts", "src/**/*.test.ts"],
    testTimeout: 30000,
  },
});
