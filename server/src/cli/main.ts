import { createDb, createPool } from "../db";
import { loadEnv } from "../env";
import { runAdmin } from "./admin";
import { runMaintenance } from "./maintenance";

const write = (line: string) => process.stdout.write(`${line}\n`);

if (process.argv[2] === "maintenance") {
  // A different connection: the maintenance role, never the application's.
  const url = process.env.MAINTENANCE_DATABASE_URL;
  if (!url || !/^postgres(ql)?:\/\//.test(url)) {
    write("MAINTENANCE_DATABASE_URL غير مضبوط.");
    process.exit(2);
  }
  const pool = createPool(url, 1);
  const r = await runMaintenance(createDb(pool), new Date());
  write(`auth_events: ${r.authEvents}، sessions: ${r.sessions}، idempotency_keys: ${r.idempotencyKeys}`);
  await pool.end();
  process.exit(0);
}

const env = loadEnv();
const pool = createPool(env.DATABASE_URL, 2);
const code = await runAdmin(
  process.argv.slice(2),
  { db: createDb(pool), clock: () => new Date(), jwtSecret: env.JWT_SECRET },
  write,
);
await pool.end();
process.exit(code);
