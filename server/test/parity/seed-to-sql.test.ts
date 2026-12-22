import crypto from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildSeed, type Seed } from "@/mocks/seed";
import { buildDemoSeed } from "@/mocks/seedDemo";
import { buildEmptySeed } from "@/mocks/seedEmpty";
import { hashPassword } from "../../src/auth/passwordHash";
import { parseReceiptKeys } from "../../src/env";
import { receiptToken, receiptTokenHash } from "../../src/services/payments/token";
import { createFileStore } from "../../src/files/store";
import { PENDING, SPECS, pendingKeys, seedToSql } from "../support/seedToSql";
import { createTestDb, type TestDb } from "../support/testDb";

const receiptKeys = parseReceiptKeys(`v1:${"k".repeat(40)}`);
let seed: Seed;
let t: TestDb;
const filesDir = mkdtempSync(path.join(tmpdir(), "tb-files-"));
beforeAll(async () => {
  seed = buildSeed();
  t = await createTestDb();
  await seedToSql(t.owner, seed.db, { passwordHash: await hashPassword("x".repeat(20)), filesDir, receiptKeys });
});
afterAll(async () => {
  await t.drop();
  rmSync(filesDir, { recursive: true, force: true });
});

describe("seedToSql", () => {
  it("every MockDb table is loaded or listed as pending, exactly once", () => {
    const loaded = SPECS.map((s) => s.mock as string);
    const pending = Object.values(PENDING).flat() as string[];
    expect(new Set(loaded).size).toBe(loaded.length);
    expect(new Set(pending).size).toBe(pending.length);
    expect(loaded.filter((k) => pending.includes(k))).toEqual([]);
    expect([...loaded, ...pending].sort()).toEqual(Object.keys(seed.db).sort());
    expect(pendingKeys().size).toBe(pending.length);
  });

  it("loads the same rows (ids) that the mock holds, table by table", async () => {
    for (const spec of SPECS) {
      const raw = seed.db[spec.mock] as unknown;
      const rows = (spec.single ? [raw] : raw) as { id?: string; code?: string }[];
      const key = rows[0] && !("id" in rows[0]) ? "code" : "id";
      const got = await t.owner.query(`select ${key} as k from ${spec.table}`);
      const want = rows.map((r) => String(r[key as "id"]));
      const have = got.rows.map((r: { k: string }) => String(r.k).trim());
      // The system user is created by the base migration, not the seed.
      const extra = spec.table === "users" ? have.filter((x) => x !== "00000000-0000-0000-0000-000000000000") : have;
      // The pound comes with the migration: a Bankak line refers to it.
      if (spec.table === "currencies" && !want.includes("SDG")) want.push("SDG");
      expect(extra.sort(), spec.table).toEqual(want.sort());
    }
  });

  it("keeps the seed's roles and permissions, not the migration's", async () => {
    const r = await t.owner.query("select count(*)::int n from permissions");
    expect(r.rows[0].n).toBe(seed.db.permissions.length);
  });

  it("users are active as in the mock, with a password and no forced change", async () => {
    const r = await t.owner.query(
      "select id, is_active, must_change_password, password_hash is not null as has_hash from users where id <> '00000000-0000-0000-0000-000000000000'",
    );
    for (const row of r.rows) {
      const u = seed.db.users.find((x) => x.id === row.id);
      expect(row.is_active).toBe(u?.isActive);
      expect(row.has_hash).toBe(true);
      expect(row.must_change_password).toBe(seed.db.mustChangePassword.includes(row.id));
    }
  });

  it("a mock field with no column is an error, not silently dropped", async () => {
    const bad = buildEmptySeed().db;
    const t2 = await createTestDb();
    try {
      (bad.currencies[0] as unknown as Record<string, unknown>).surprise = 1;
      await expect(
        seedToSql(t2.owner, bad, { passwordHash: "x", filesDir, receiptKeys }),
      ).rejects.toThrow(/currencies\.surprise has no column/);
    } finally {
      await t2.drop();
    }
  });

  it("the demo school loads too (npm run load-seed)", async () => {
    const demo = buildDemoSeed().db;
    const t2 = await createTestDb();
    try {
      await seedToSql(t2.owner, demo, { passwordHash: "x", filesDir, receiptKeys });
      const r = await t2.owner.query("select count(*)::int n from payments");
      expect(r.rows[0].n).toBe(demo.payments.length);
    } finally {
      await t2.drop();
    }
  });

  it("writes each attachment to disk, with its size and digest in the row", async () => {
    expect(seed.db.attachments.length).toBeGreaterThan(0);
    const files = createFileStore(filesDir);
    const rows = await t.owner.query("select storage_key, size_bytes, encode(sha256, 'hex') as digest from attachments");
    expect(rows.rows).toHaveLength(seed.db.attachments.length);
    for (const r of rows.rows as { storage_key: string; size_bytes: number; digest: string }[]) {
      const bytes = await files.read(r.storage_key);
      expect(bytes.length).toBe(r.size_bytes);
      expect(crypto.createHash("sha256").update(bytes).digest("hex")).toBe(r.digest);
    }
  });

  it("receipts: the counters, the number's parts and a code the server can give again", async () => {
    const approved = seed.db.payments.filter((p) => p.approvedAt !== null);
    expect(approved.length).toBeGreaterThan(5);
    const rows = await t.owner.query(
      "select p.id, p.number, p.sequence_no, c.last_value, p.verification_token_hash h from payments p left join receipt_counters c using (branch_id, academic_year_id)",
    );
    const byId = new Map(rows.rows.map((r: { id: string }) => [r.id, r as never]));
    for (const p of approved) {
      const r = byId.get(p.id) as unknown as { number: string; sequence_no: number; last_value: number; h: Buffer };
      expect(r.number.endsWith(String(r.sequence_no).padStart(6, "0"))).toBe(true);
      expect(r.last_value).toBeGreaterThanOrEqual(r.sequence_no);
      expect(r.h.equals(receiptTokenHash(receiptToken(receiptKeys, p.id)))).toBe(true);
    }
  });

  it("loads each payment schedule's dates as child rows, in order", async () => {
    const want = seed.db.paymentSchedules.reduce((n, p) => n + p.lines.length, 0);
    const got = await t.owner.query("select count(*)::int n from payment_schedule_lines");
    expect(got.rows[0].n).toBe(want);
    const one = seed.db.paymentSchedules.find((p) => p.lines.length > 1);
    if (one) {
      const r = await t.owner.query(
        "select due_date::text d, amount_minor::int a, position p from payment_schedule_lines where schedule_id = $1 order by position",
        [one.id],
      );
      expect(r.rows.map((x: { d: string; a: number }) => [x.d, x.a])).toEqual(one.lines.map((l) => [l.dueDate, l.amountMinor]));
      expect(r.rows.map((x: { p: number }) => x.p)).toEqual(one.lines.map((_, i) => i + 1));
    }
  });
});
