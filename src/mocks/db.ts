import {
  moduleRegistry,
  moduleSetProblem,
  type ModuleKey,
} from "@/shared/modules";
import { buildSeed, type Seed } from "./seed";
import { buildEmptySeed } from "./seedEmpty";
import { buildDemoSeed } from "./seedDemo";
import type { MockDb } from "./types";

/**
 * Which data the session starts from (development switch): "demo" is the
 * preview school (one branch, DEC-032), "full" the multi-branch school the
 * tests are written against, "empty" a new school.
 */
export type Dataset = "demo" | "full" | "empty";

const DATASET_KEY = "tabshora.dataset";

/** Development only: the chosen dataset survives a reload. */
export function storedDataset(): Dataset {
  // Tests build their own data with resetDb(); the app opens on the preview.
  const fallback: Dataset = import.meta.env.MODE === "test" ? "full" : "demo";
  try {
    if (!import.meta.env.DEV) return fallback;
    const v = globalThis.localStorage?.getItem(DATASET_KEY);
    return v === "empty" || v === "full" || v === "demo" ? v : fallback;
  } catch {
    return fallback;
  }
}

let current: Seed | null = null;
let empty: MockDb | null = null;
let preview: MockDb | null = null;
const dataset: Dataset = storedDataset();

/** The multi-branch seed (users and scenarios for tests and the switcher). */
export function getSeed(): Seed {
  current ??= buildSeed();
  return current;
}

/** The session's in-memory database: built lazily, gone on page reload. */
export const getDb = (): MockDb => {
  if (dataset === "empty") return (empty ??= buildEmptySeed().db);
  if (dataset === "demo") return (preview ??= buildDemoSeed().db);
  return getSeed().db;
};

/**
 * Development only: pick the dataset and reload (the in-memory database
 * is rebuilt, the saved working context is dropped).
 */
export function switchDataset(next: Dataset): void {
  try {
    globalThis.localStorage?.setItem(DATASET_KEY, next);
    globalThis.localStorage?.removeItem("tabshora.context");
  } catch {
    /* storage unavailable: the reload still rebuilds the demo */
  }
  globalThis.location?.reload();
}

/** Tests: start again from a fresh copy of the seed. */
export function resetDb(modules?: ModuleKey[] | "all"): Seed {
  current = buildSeed();
  if (modules)
    current.db.school.enabledModules =
      modules === "all" ? moduleRegistry.map((m) => m.key) : modules;
  return current;
}

/** Tests: a school with nothing set up. */
export function resetEmptyDb(modules?: ModuleKey[] | "all") {
  const seed = buildEmptySeed();
  if (modules)
    seed.db.school.enabledModules =
      modules === "all" ? moduleRegistry.map((m) => m.key) : modules;
  return seed;
}

/**
 * Development only: switch a module on or off in the session's database.
 * Returns why it was refused (dependencies), or null when applied. In the
 * real system this is a provider setting on the server (DEC-019).
 */
export function setDevModule(key: ModuleKey, on: boolean): string | null {
  const school = getDb().school;
  const next = on
    ? [...new Set([...school.enabledModules, key])]
    : school.enabledModules.filter((m) => m !== key);
  const problem = moduleSetProblem(next);
  if (problem) return problem;
  school.enabledModules = next;
  return null;
}
