import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureDeps, packagesToInstall } from "./ensure-deps.mjs";

let dir;
const write = (file, data) => {
  const to = path.join(dir, file);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, JSON.stringify(data));
};
const installed = (where, version) => write(`${where}/package.json`, { version });

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "tabshora deps "));
  write("package-lock.json", {
    packages: {
      "": { name: "app" },
      "node_modules/a": { version: "1.0.0" },
      "node_modules/@x/b": { version: "2.0.0" },
      "node_modules/a/node_modules/c": { version: "3.0.0" },
      "node_modules/other-system": { version: "1.0.0", optional: true },
    },
  });
  installed("node_modules/a", "1.0.0");
  installed("node_modules/@x/b", "2.0.0");
  installed("node_modules/a/node_modules/c", "3.0.0");
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("ensure-deps", () => {
  it("does nothing when all is installed", () => {
    const install = vi.fn();
    expect(ensureDeps(dir, { install, say: vi.fn() })).toBe(0);
    expect(install).not.toHaveBeenCalled();
  });

  it("finds what is missing and what is at another version", () => {
    fs.rmSync(path.join(dir, "node_modules/@x/b"), { recursive: true });
    installed("node_modules/a/node_modules/c", "2.9.0");
    expect(packagesToInstall(dir)).toEqual(["@x/b", "c"]);
  });

  it("installs once, then lets the server start", () => {
    fs.rmSync(path.join(dir, "node_modules/@x/b"), { recursive: true });
    const install = vi.fn(() => {
      installed("node_modules/@x/b", "2.0.0");
      return { status: 0 };
    });
    expect(ensureDeps(dir, { install, say: vi.fn() })).toBe(0);
    expect(install).toHaveBeenCalledExactlyOnceWith(dir);
  });

  it("stops and says what to do when the install fails", () => {
    fs.rmSync(path.join(dir, "node_modules/a"), { recursive: true });
    const say = vi.fn();
    expect(ensureDeps(dir, { install: () => ({ status: 1 }), say })).toBe(1);
    expect(say).toHaveBeenLastCalledWith(expect.stringContaining("npm install"));
  });
});
