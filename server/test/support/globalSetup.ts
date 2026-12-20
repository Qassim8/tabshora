import crypto from "node:crypto";
import pg from "pg";
import type { TestProject } from "vitest/node";
import { migrateUp } from "../../scripts/migrate";
import { startCluster, type Cluster } from "../../scripts/pgCluster";

declare module "vitest" {
  export interface ProvidedContext {
    adminUrl: string;
    templateDb: string;
    appPassword: string;
    maintenancePassword: string;
  }
}

const TEMPLATE = "tabshora_tpl";

const withDb = (adminUrl: string, db: string) => {
  const u = new URL(adminUrl);
  u.pathname = `/${db}`;
  return u.toString();
};

/**
 * One PostgreSQL for the whole run: a template database migrated once, then
 * every test file copies it (CREATE DATABASE … TEMPLATE) for a clean state.
 * TEST_DATABASE_ADMIN_URL (CI) uses an existing server; otherwise a
 * throwaway cluster is created with initdb and removed afterwards.
 */
export default async function setup(project: TestProject) {
  let cluster: Cluster | null = null;
  let adminUrl = process.env.TEST_DATABASE_ADMIN_URL ?? "";
  if (!adminUrl) {
    cluster = await startCluster();
    adminUrl = cluster.adminUrl;
  }
  try {
    return await prepare(project, adminUrl, cluster);
  } catch (e) {
    await cluster?.stop();
    throw e;
  }
}

async function prepare(project: TestProject, adminUrl: string, cluster: Cluster | null) {
  const admin = new pg.Client({ connectionString: adminUrl });
  admin.on("error", () => undefined);
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${TEMPLATE}`);
  await admin.query(`CREATE DATABASE ${TEMPLATE}`);
  migrateUp(withDb(adminUrl, TEMPLATE));
  // The application role gets a password only here, random per run.
  const appPassword = crypto.randomBytes(18).toString("base64url");
  await admin.query(`ALTER ROLE tabshora_app LOGIN PASSWORD '${appPassword}'`);
  const maintenancePassword = crypto.randomBytes(18).toString("base64url");
  await admin.query(`ALTER ROLE tabshora_maintenance LOGIN PASSWORD '${maintenancePassword}'`);
  await admin.end();

  project.provide("adminUrl", adminUrl);
  project.provide("templateDb", TEMPLATE);
  project.provide("appPassword", appPassword);
  project.provide("maintenancePassword", maintenancePassword);

  return async () => {
    if (cluster) await cluster.stop();
    else {
      const c = new pg.Client({ connectionString: adminUrl });
      await c.connect();
      await c.query(`DROP DATABASE IF EXISTS ${TEMPLATE}`);
      await c.end();
    }
  };
}
