import util from "node:util";
import { describe, expect, it } from "vitest";
import { migrateRollback, migrateUp } from "../scripts/migrate";

/** The URL goes to dbmate as an argument, and an error that quotes the arguments would print it. */
describe("a failed migration does not print the database URL", () => {
  for (const [name, run] of [["up", migrateUp], ["rollback", migrateRollback]] as const)
    it(name, () => {
      let error: unknown;
      try {
        // A scheme dbmate has no driver for: it fails at once (`--wait` would sit on a closed port).
        run("nosuchdriver://someuser:not-a-real-password@127.0.0.1:1/nodb");
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(Error);
      const printed = `${util.inspect(error)}\n${JSON.stringify(error, Object.getOwnPropertyNames(error))}`;
      for (const part of ["not-a-real-password", "someuser", "nodb"]) expect(printed).not.toContain(part);
      expect((error as Error).message).toContain(`dbmate ${name} failed`);
    }, 120000);
});
