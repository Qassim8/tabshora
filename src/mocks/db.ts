import { buildSeed, type Seed } from "./seed";

let current: Seed | null = null;

/** The session's in-memory database: built lazily, gone on page reload. */
export function getSeed(): Seed {
  current ??= buildSeed();
  return current;
}

export const getDb = () => getSeed().db;

/** Tests: start again from a fresh copy of the seed. */
export function resetDb(): Seed {
  current = buildSeed();
  return current;
}
