/**
 * Regenerates src/db/types.ts from the migrations: migrates a throwaway
 * database and runs kysely-codegen on it. Run: npm run codegen
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { migrateUp } from "./migrate";
import { startCluster } from "./pgCluster";

const out = path.resolve(import.meta.dirname, "../src/db/types.ts");

const cluster = await startCluster();
try {
  const admin = new pg.Client({ connectionString: cluster.adminUrl });
  await admin.connect();
  await admin.query("CREATE DATABASE codegen");
  await admin.end();
  const url = new URL(cluster.adminUrl);
  url.pathname = "/codegen";
  migrateUp(url.toString());
  const bin = path.resolve(import.meta.dirname, "../node_modules/kysely-codegen/dist/cli/bin.js");
  execFileSync(
    process.execPath,
    [bin, "--dialect", "postgres", "--url", url.toString() + "?sslmode=disable", "--out-file", out, "--camel-case", "--runtime-enums", "false"],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  // bigint columns are read as numbers (guarded, see src/db/index.ts).
  let src = fs.readFileSync(out, "utf8");
  src = src.replace(/export type Int8 = [^;]+;/, "export type Int8 = ColumnType<number, number, number>;");
  fs.writeFileSync(out, src);
} finally {
  await cluster.stop();
}
