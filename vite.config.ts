import path from "node:path";
import { defineConfig } from "vite";
import { configDefaults } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  test: {
    environment: "jsdom",
    globals: false,
    setupFiles: ["./src/test/setup.ts"],
    // Agent worktrees under .claude/ are other checkouts, not this project's tests.
    exclude: [...configDefaults.exclude, ".claude/**", "server/**"],
    // UI flows run through the mock services and are slow under parallel load.
    testTimeout: 20000,
  },
});
