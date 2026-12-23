import { mergeConfig } from "vitest/config";
import base from "./vitest.config";

/** `npm run bench`: response times on a large school; not part of the tests. */
const config = mergeConfig(base, { test: { testTimeout: 120_000, silent: false } });
config.test!.include = ["test/bench/**/*.bench.ts"];
export default config;
