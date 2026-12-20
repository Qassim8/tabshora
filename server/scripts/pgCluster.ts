/**
 * A throwaway PostgreSQL cluster (initdb in a temp folder, random free port)
 * for tests and code generation. Nothing outside the temp folder is touched
 * and no password is involved: the cluster accepts local trust connections
 * from this machine only.
 */
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import pg from "pg";

function findBinDir(): string {
  const exe = process.platform === "win32" ? ".exe" : "";
  const candidates: string[] = [];
  if (process.env.PG_BIN) candidates.push(process.env.PG_BIN);
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) candidates.push(dir);
  if (process.platform === "win32") {
    const base = "C:\\Program Files\\PostgreSQL";
    if (fs.existsSync(base))
      for (const v of fs.readdirSync(base).sort().reverse()) candidates.push(path.join(base, v, "bin"));
  } else {
    candidates.push("/usr/lib/postgresql/17/bin", "/usr/local/bin", "/opt/homebrew/bin");
  }
  for (const dir of candidates)
    if (dir && fs.existsSync(path.join(dir, `initdb${exe}`)) && fs.existsSync(path.join(dir, `postgres${exe}`)))
      return dir;
  throw new Error("PostgreSQL binaries not found: set PG_BIN or TEST_DATABASE_ADMIN_URL");
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address() as net.AddressInfo;
      srv.close(() => resolve(port));
    });
  });

export type Cluster = {
  /** Superuser URL of the maintenance database. */
  adminUrl: string;
  stop: () => Promise<void>;
};

export async function startCluster(): Promise<Cluster> {
  const exe = process.platform === "win32" ? ".exe" : "";
  const bin = findBinDir();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tabshora-pg-"));
  const data = path.join(dir, "data");
  execFileSync(path.join(bin, `initdb${exe}`), ["-D", data, "-U", "postgres", "-A", "trust", "-E", "UTF8", "--no-locale"], { stdio: "ignore" });
  const port = await freePort();
  const log = fs.openSync(path.join(dir, "postgres.log"), "a");
  const child: ChildProcess = spawn(
    path.join(bin, `postgres${exe}`),
    ["-D", data, "-p", String(port), "-c", "listen_addresses=127.0.0.1", "-c", "fsync=off", "-c", "synchronous_commit=off", "-c", "full_page_writes=off", "-c", "max_connections=200"],
    { stdio: ["ignore", log, log] },
  );
  const adminUrl = `postgres://postgres@127.0.0.1:${port}/postgres`;
  const stop = async () => {
      try {
        execFileSync(path.join(bin, `pg_ctl${exe}`), ["-D", data, "stop", "-m", "immediate", "-w"], { stdio: "ignore" });
      } catch {
        child.kill();
      }
      await new Promise((r) => setTimeout(r, 200));
      fs.closeSync(log);
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
  const deadline = Date.now() + 60_000;
  for (;;) {
    if (child.exitCode !== null) {
      await stop();
      throw new Error("postgres exited early while starting");
    }
    if (await accepts(port)) break;
    if (Date.now() > deadline) {
      await stop();
      throw new Error("postgres did not start in 60s");
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return { adminUrl, stop };
}

/** Ready = a real query succeeds (the port opens before recovery ends). */
async function accepts(port: number): Promise<boolean> {
  const c = new pg.Client({ connectionString: `postgres://postgres@127.0.0.1:${port}/postgres`, connectionTimeoutMillis: 2000 });
  try {
    await c.connect();
    await c.query("select 1");
    return true;
  } catch {
    return false;
  } finally {
    await c.end().catch(() => undefined);
  }
}
