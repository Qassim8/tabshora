import { execFileSync } from "node:child_process";
import path from "node:path";
import { resolveBinary } from "dbmate";

const migrationsDir = path.resolve(import.meta.dirname, "../migrations");

/** Runs `dbmate up` against `url` (the owner's connection). */
export function migrateUp(url: string): void {
  // dbmate asks for TLS unless told otherwise; local and CI clusters have none.
  const u = new URL(url);
  if (!u.searchParams.has("sslmode")) u.searchParams.set("sslmode", "disable");
  execFileSync(
    resolveBinary(),
    ["--url", u.toString(), "--migrations-dir", migrationsDir, "--no-dump-schema", "--wait", "up"],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
}

/** Rolls back the last migration (`dbmate rollback`). */
export function migrateRollback(url: string): void {
  const u = new URL(url);
  if (!u.searchParams.has("sslmode")) u.searchParams.set("sslmode", "disable");
  execFileSync(
    resolveBinary(),
    ["--url", u.toString(), "--migrations-dir", migrationsDir, "--no-dump-schema", "rollback"],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
}
