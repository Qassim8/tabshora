import { createDb, createPool } from "../db";
import { loadEnv } from "../env";
import { runAdmin } from "./admin";

const env = loadEnv();
const pool = createPool(env.DATABASE_URL, 2);
const code = await runAdmin(
  process.argv.slice(2),
  { db: createDb(pool), clock: () => new Date(), jwtSecret: env.JWT_SECRET },
  (line) => process.stdout.write(`${line}\n`),
);
await pool.end();
process.exit(code);
