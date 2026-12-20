import type { Db, Tx } from "./index";
import { isRetryable } from "./errors";

export const MAX_ATTEMPTS = 3;

/**
 * One operation = one transaction. A deadlock or serialization failure runs
 * the whole function again, up to 3 attempts (docs/server/04-transactions §0.3);
 * any other error rolls back and is thrown as it is. `fn` must hold no side
 * effects outside the transaction, since it can run more than once.
 */
export async function inTransaction<T>(
  db: Db,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.transaction().execute(fn);
    } catch (e) {
      if (!isRetryable(e) || attempt >= MAX_ATTEMPTS) throw e;
    }
  }
}
