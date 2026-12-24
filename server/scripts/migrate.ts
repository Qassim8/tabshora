import { spawnSync } from "node:child_process";
import path from "node:path";
import { resolveBinary } from "dbmate";

const migrationsDir = path.resolve(import.meta.dirname, "../migrations");

/**
 * The URL holds the password and is an argument of dbmate. spawnSync, because
 * execFileSync's error quotes the arguments. dbmate's own reason is on stderr.
 */
function dbmate(url: string, command: "up" | "rollback", ...flags: string[]): void {
  // dbmate asks for TLS unless told otherwise; local and CI clusters have none.
  const u = new URL(url);
  if (!u.searchParams.has("sslmode")) u.searchParams.set("sslmode", "disable");
  const { status } = spawnSync(
    resolveBinary(),
    ["--url", u.toString(), "--migrations-dir", migrationsDir, "--no-dump-schema", ...flags, command],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  if (status !== 0) throw new Error(`dbmate ${command} failed (exit ${status ?? "unknown"}); the reason is above`);
}

/** Runs `dbmate up` against `url` (the owner's connection). */
export function migrateUp(url: string): void {
  dbmate(url, "up", "--wait");
}

/** Rolls back the last migration (`dbmate rollback`). */
export function migrateRollback(url: string): void {
  dbmate(url, "rollback");
}
