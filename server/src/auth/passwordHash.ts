import { hash, verify, type Algorithm } from "@node-rs/argon2";
import { ARGON2 } from "./config";

const options = { ...ARGON2, algorithm: 2 as Algorithm } as const; // 2 = Argon2id

export const hashPassword = (password: string): Promise<string> =>
  hash(password, options);

/** false for a wrong password and for a hash that cannot be read. */
export async function verifyPassword(
  stored: string,
  password: string,
): Promise<boolean> {
  try {
    return await verify(stored, password);
  } catch {
    return false;
  }
}

/** True when the stored hash was made with other parameters (rehash on the next sign-in). */
export function needsRehash(stored: string): boolean {
  const m = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$/.exec(stored);
  if (!m) return true;
  return (
    Number(m[1]) !== ARGON2.memoryCost ||
    Number(m[2]) !== ARGON2.timeCost ||
    Number(m[3]) !== ARGON2.parallelism
  );
}

let dummy: Promise<string> | null = null;
/**
 * A hash of a throwaway password: an unknown email costs the same argon2
 * work as a known one, so timing does not tell them apart.
 */
export const dummyHash = (): Promise<string> =>
  (dummy ??= hashPassword("tabshora-unknown-account-padding"));
