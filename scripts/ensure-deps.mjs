/**
 * Runs before `npm run dev` (here and in server/): pulling brings new code,
 * not the packages it needs. Compares the lock file with what is installed and
 * runs `npm install` only when something is missing or at another version.
 *
 *   node scripts/ensure-deps.mjs [folder]
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

/** Names of the packages in the lock file that are not installed as it says. */
export function packagesToInstall(dir) {
  const lock = readJson(path.join(dir, "package-lock.json"));
  return Object.entries(lock?.packages ?? {})
    .filter(([where, wanted]) => {
      if (!where.startsWith("node_modules/") || wanted.link) return false;
      const version = readJson(path.join(dir, where, "package.json"))?.version;
      // Packages for other systems are optional: npm leaves them out.
      if (version === undefined) return !wanted.optional && !wanted.devOptional;
      return version !== wanted.version;
    })
    .map(([where]) => where.split("node_modules/").at(-1));
}

function npmInstall(dir) {
  // `npm run` says where npm itself is: no shell, whatever the folder is called.
  const npm = process.env.npm_execpath;
  // The lock file is read, never rewritten: a changed one gets in the way of the next pull.
  const args = ["install", "--prefix", dir, "--no-save", "--no-audit", "--no-fund"];
  return npm
    ? spawnSync(process.execPath, [npm, ...args], { cwd: dir, stdio: "inherit" })
    : spawnSync("npm", args, { cwd: dir, stdio: "inherit" });
}

export function ensureDeps(dir, { install = npmInstall, say = console.log } = {}) {
  const wanted = packagesToInstall(dir);
  if (wanted.length === 0) return 0;
  const more = wanted.length > 5 ? "، وغيرها" : "";
  say(`مكتبات ناقصة أو قديمة: ${wanted.length} (${wanted.slice(0, 5).join("، ")}${more}). يجري تثبيتها…`);
  const { status } = install(dir);
  if (status === 0 && packagesToInstall(dir).length === 0) {
    say("اكتمل تثبيت المكتبات.");
    return 0;
  }
  say("تعذّر تثبيت المكتبات. تأكد من الاتصال بالإنترنت، ثم شغّل: npm install");
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = ensureDeps(path.resolve(process.argv[2] ?? "."));
