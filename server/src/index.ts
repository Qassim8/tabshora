import { buildApp } from "./app";
import { createDb, createPool } from "./db";
import { loadEnv } from "./env";

const env = loadEnv();
const pool = createPool(env.DATABASE_URL);
const app = await buildApp({ env, db: createDb(pool) });
try {
  await app.listen({ host: env.HOST, port: env.PORT });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
for (const sig of ["SIGINT", "SIGTERM"] as const)
  process.on(sig, () => {
    void app.close().then(() => pool.end()).then(() => process.exit(0));
  });
