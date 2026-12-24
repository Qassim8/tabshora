import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig([
  globalIgnores(["dist", "node_modules"]),
  {
    files: ["**/*.ts"],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: { globals: globals.node },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      // The server never imports the browser app.
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["react", "react-*", "@/components/*", "@/features/*", "@/stores/*", "@/hooks/*", "@/mocks/*", "@/services/*", "@/lib/*", "@/pages/*", "@/app/*"],
              message: "الخادم يستورد من @/shared فقط.",
            },
          ],
        },
      ],
    },
  },
  {
    // The parity harness is test code that runs the web app's own mock and
    // client against the server, and the development seed loader reads the
    // demo data; production code under src/ stays bound.
    files: ["test/support/parityHttp.ts", "test/support/seedToSql.ts", "test/support/bigSchool.ts", "test/bench/**/*.ts", "test/collection-figures.test.ts", "test/parity/**/*.ts", "test/setup-server.test.ts", "test/students-server.test.ts", "test/payments-server.test.ts", "test/undo-server.test.ts", "test/cash-server.test.ts", "test/canteen-server.test.ts", "test/attendance-server.test.ts", "test/payments-read-server.test.ts", "test/year-code-server.test.ts", "test/users-server.test.ts", "scripts/load-seed.ts"],
    rules: { "no-restricted-imports": "off" },
  },
]);
