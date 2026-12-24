/**
 * The whole system on this machine for the smoke test: a throwaway PostgreSQL
 * (initdb in a temp folder), the migrations, the demo school, the API server
 * and the built web app with VITE_DATA_SOURCE=http. Every secret is made up here and
 * lives as long as the run; everything is on 127.0.0.1 and stops with `stop`.
 */
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import pg from "pg";
import { migrateUp } from "../migrate";
import { startCluster } from "../pgCluster";

const server = path.resolve(import.meta.dirname, "../..");
const root = path.resolve(server, "..");

export type Stack = {
  /** The web app; it proxies /api to the server. */
  origin: string;
  email: string;
  password: string;
  /** The database as its owner, to look at what was written. */
  ownerUrl: string;
  /** Logs of the server and the web app, and the screenshots. */
  dir: string;
  stop: () => Promise<void>;
};

const secret = (bytes = 48) => crypto.randomBytes(bytes).toString("base64url");

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = net.createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });

async function answers(url: string, child: ChildProcess, what: string, logFile: string): Promise<void> {
  const deadline = Date.now() + 90_000;
  for (;;) {
    if (child.exitCode !== null)
      throw new Error(`${what} stopped while starting (see ${logFile}):\n${fs.readFileSync(logFile, "utf8").slice(-1500)}`);
    const ok = await fetch(url).then(
      (r) => r.status < 500,
      () => false,
    );
    if (ok) return;
    if (Date.now() > deadline) throw new Error(`${what} did not answer in 90s (see ${logFile})`);
    await new Promise((r) => setTimeout(r, 300));
  }
}

export async function startStack(): Promise<Stack> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tabshora-smoke-"));
  const children: ChildProcess[] = [];
  const cluster = await startCluster();
  const stop = async () => {
    for (const c of children) c.kill();
    await cluster.stop();
    fs.rmSync(path.join(dir, "files"), { recursive: true, force: true });
  };
  try {
    const ownerUrl = cluster.adminUrl.replace(/\/postgres$/, "/tabshora");
    const appPassword = secret(18);
    const admin = new pg.Client({ connectionString: cluster.adminUrl });
    await admin.connect();
    await admin.query("create database tabshora");
    migrateUp(ownerUrl);
    await admin.query(`alter role tabshora_app login password '${appPassword}'`);
    await admin.end();

    const tsx = path.join(server, "node_modules/tsx/dist/cli.mjs");
    const password = secret(15);
    const filesDir = path.join(dir, "files");
    const receiptKeys = `v1:${secret()}`;
    const loaded = execFileSync(
      process.execPath,
      [tsx, "--tsconfig", "tsconfig.parity.json", "scripts/load-seed.ts"],
      {
        cwd: server,
        env: {
          ...process.env,
          FILES_DIR: filesDir,
          SEED_DATABASE_URL: ownerUrl,
          SEED_PASSWORD: password,
          RECEIPT_TOKEN_KEYS: receiptKeys,
        },
      },
    ).toString();
    const email = /sign in as (\S+)/.exec(loaded)?.[1];
    if (!email) throw new Error(`load-seed named no user: ${loaded}`);

    const [apiPort, webPort] = [await freePort(), await freePort()];
    const origin = `http://localhost:${webPort}`;
    const start = (name: string, args: string[], cwd: string, env: Record<string, string>) => {
      const file = path.join(dir, `${name}.log`);
      const log = fs.openSync(file, "w");
      const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", log, log] });
      fs.closeSync(log);
      children.push(child);
      return { child, file };
    };
    const api = start("api", [tsx, "src/index.ts"], server, {
      NODE_ENV: "development",
      HOST: "127.0.0.1",
      PORT: String(apiPort),
      APP_ORIGIN: origin,
      DATABASE_URL: ownerUrl.replace("postgres@", `tabshora_app:${appPassword}@`),
      JWT_SECRET: secret(),
      FILE_URL_SECRET: secret(),
      RECEIPT_TOKEN_KEYS: receiptKeys,
      FILES_DIR: filesDir,
      ENABLED_MODULES: "",
    });
    // The built app, as a school gets it. The development server sends every
    // module as its own file, hundreds a page: the browser runs out of
    // resources now and then, and the page stays blank.
    const vite = path.join(root, "node_modules/vite/bin/vite.js");
    const webDir = path.join(dir, "web");
    execFileSync(process.execPath, [vite, "build", "--outDir", webDir, "--logLevel", "error"], {
      cwd: root,
      env: { ...process.env, VITE_DATA_SOURCE: "http" },
      stdio: ["ignore", "ignore", "inherit"],
    });
    const web = start("web", [vite, "preview", "--outDir", webDir, "--port", String(webPort), "--strictPort"], root, {
      API_PROXY_TARGET: `http://127.0.0.1:${apiPort}`,
    });
    await answers(`http://127.0.0.1:${apiPort}/api/health`, api.child, "the server", api.file);
    await answers(origin, web.child, "the web app", web.file);
    return { origin, email, password, ownerUrl, dir, stop };
  } catch (e) {
    await stop();
    throw e;
  }
}
