import { buildApp } from "./app";
import { createDb, createPool } from "./db";
import { loadEnv } from "./env";
import { assertReceiptKeys } from "./services/payments/bootGuard";

const env = loadEnv();
const pool = createPool(env.DATABASE_URL);
const db = createDb(pool);
const app = await buildApp({ env, db });
try {
  // DEC-044: a receipt whose key is lost or replaced stops the start.
  await assertReceiptKeys(db, env.RECEIPT_TOKEN_KEYS);
  await app.listen({ host: env.HOST, port: env.PORT });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
for (const sig of ["SIGINT", "SIGTERM"] as const)
  process.on(sig, () => {
    void app.close().then(() => pool.end()).then(() => process.exit(0));
  });
