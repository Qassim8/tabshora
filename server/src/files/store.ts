/**
 * The attachment files on disk (docs/server/01-database.md §2.3): under one
 * directory given by FILES_DIR. A key is made by the server and kept in the
 * row; every read and write still resolves it inside the directory and
 * refuses anything that would leave it.
 */
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

export class FileKeyError extends Error {
  constructor() {
    super("attachment storage key outside the files directory");
    this.name = "FileKeyError";
  }
}

export type FileStore = {
  /** The absolute path of a key; throws FileKeyError for a key that leaves the directory. */
  resolve(key: string): string;
  /** Writes a new file; an existing one is never overwritten. */
  write(key: string, bytes: Buffer): Promise<void>;
  read(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
};

export function createFileStore(directory: string): FileStore {
  const root = path.resolve(directory);
  const resolve = (key: string): string => {
    const full = path.resolve(root, key);
    const inside = path.relative(root, full);
    if (inside === "" || inside === ".." || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside))
      throw new FileKeyError();
    return full;
  };
  return {
    resolve,
    write: async (key, bytes) => {
      const full = resolve(key);
      await mkdir(path.dirname(full), { recursive: true });
      await writeFile(full, bytes, { flag: "wx" });
    },
    read: (key) => readFile(resolve(key)),
    remove: (key) => unlink(resolve(key)),
  };
}
