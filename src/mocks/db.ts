import { moduleRegistry, moduleSetProblem, type ModuleKey } from "@/shared/modules";
import { buildSeed, type Seed } from "./seed";

let current: Seed | null = null;

/** The session's in-memory database: built lazily, gone on page reload. */
export function getSeed(): Seed {
  current ??= buildSeed();
  return current;
}

export const getDb = () => getSeed().db;

/** Tests: start again from a fresh copy of the seed. */
export function resetDb(modules?: ModuleKey[] | "all"): Seed {
  current = buildSeed();
  if (modules)
    current.db.school.enabledModules =
      modules === "all" ? moduleRegistry.map((m) => m.key) : modules;
  return current;
}

/**
 * Development only: switch a module on or off in the session's database.
 * Returns why it was refused (dependencies), or null when applied. In the
 * real system this is a provider setting on the server (DEC-019).
 */
export function setDevModule(key: ModuleKey, on: boolean): string | null {
  const school = getSeed().db.school;
  const next = on
    ? [...new Set([...school.enabledModules, key])]
    : school.enabledModules.filter((m) => m !== key);
  const problem = moduleSetProblem(next);
  if (problem) return problem;
  school.enabledModules = next;
  return null;
}
