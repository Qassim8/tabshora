import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppError } from "@/shared/errors";
import { UNIQUE_MESSAGES, translateDbError } from "../src/db/errors";
import { lockInOrder } from "../src/db/locks";
import { MAX_ATTEMPTS, inTransaction } from "../src/db/transaction";
import { SYSTEM_USER_ID } from "../src/db/systemRoles";
import {
  call,
  makeUser,
  signIn,
  startFixture,
  type Fixture,
} from "./support/appFixture";
import { sql } from "kysely";
import { randomUUID } from "node:crypto";

let f: Fixture;
beforeAll(async () => {
  f = await startFixture();
  // `demo`: an index named like the receipts' one, to read its message without a whole receipt.
  await f.t.owner.query(`
    create table lockdemo (id int primary key);
    insert into lockdemo values (1), (2);
    create schema demo;
    create table demo.bankak (ref text);
    create unique index payments_bankak_reference_idx on demo.bankak (ref);
  `);
  f.app.post("/api/v1/_dup", async (req) => {
    const body = req.body as { email: string };
    await f.db
      .insertInto("users")
      .values({
        fullName: "مكرر مكرر",
        email: body.email,
        createdBy: SYSTEM_USER_ID,
      })
      .execute();
    return { ok: true };
  });
});
afterAll(async () => {
  await f.close();
});

/** Real family accounts (B2-3a): each needs a guardian, which needs a user. */
async function makeFamilies(ids: string[]): Promise<void> {
  for (const id of ids) {
    const g = await f.t.owner.query<{ id: string }>(
      "insert into guardians (full_name, phone, created_by) values ('ولي أمر تجريبي', $1, $2) returning id",
      [`+9665${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`, SYSTEM_USER_ID],
    );
    await f.t.owner.query("insert into family_accounts (id, guardian_id, payer_number, created_by) values ($1, $2, 'T-' || $1::uuid, $3)", [
      id,
      g.rows[0]?.id,
      SYSTEM_USER_ID,
    ]);
  }
}

/** A branch with one receipt counter per year; the years' ids come sorted. */
async function makeCounters(code: string, years: number): Promise<{ branch: string; years: string[] }> {
  const b = await f.t.owner.query<{ id: string }>(
    "insert into branches (code, name, gender_policy, created_by) values ($1, 'ف', 'mixed', $2) returning id",
    [code, SYSTEM_USER_ID],
  );
  const branch = b.rows[0]?.id ?? "";
  const made: string[] = [];
  for (let i = 0; i < years; i++) {
    const start = 2000 + Math.floor(Math.random() * 1000);
    const y = await f.t.owner.query<{ id: string }>(
      "insert into academic_years (name, start_date, end_date, created_by) values ($1, $2, $3, $4) returning id",
      [`${code} ${i}`, `${start}-09-01`, `${start + 1}-06-30`, SYSTEM_USER_ID],
    );
    made.push(y.rows[0]?.id ?? "");
    await f.t.owner.query("insert into receipt_counters (branch_id, academic_year_id) values ($1, $2)", [branch, made.at(-1)]);
  }
  return { branch, years: made.sort() };
}

const pgError = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (e) {
    return e;
  }
  throw new Error("expected the database to refuse");
};

describe("database errors become the API's errors (02-api §4)", () => {
  it("a duplicate email: conflict, in Arabic, naming no table or index", async () => {
    const u = await makeUser(f);
    const e = await pgError(() =>
      f.t.app.query(
        "insert into users (full_name, email, created_by) values ('اسم ثان','" +
          u.email.toUpperCase() +
          "',$1)",
        [SYSTEM_USER_ID],
      ),
    );
    const t = translateDbError(e);
    expect(t).toBeInstanceOf(AppError);
    expect(t?.code).toBe("conflict");
    expect(t?.message).toBe(UNIQUE_MESSAGES.users_email_key);
    expect(t?.message).not.toMatch(/users_email|duplicate key/);
  });

  it("through the API: 409 with the same message and nothing technical", async () => {
    const u = await makeUser(f, { role: "owner" });
    const { jar } = await signIn(f, u);
    const other = await makeUser(f);
    const res = await call(f, "POST", "/api/v1/_dup", {
      jar,
      body: { email: other.email },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.message).toBe(UNIQUE_MESSAGES.users_email_key);
    expect(res.body).not.toMatch(
      /duplicate|constraint|users_email_key|insert into/i,
    );
  });

  it("the bankak reference index gives its own message", async () => {
    await f.t.owner.query("insert into demo.bankak values ('REF-1')");
    const e = await pgError(() =>
      f.t.owner.query("insert into demo.bankak values ('REF-1')"),
    );
    const t = translateDbError(e);
    expect(t?.code).toBe("conflict");
    expect(t?.message).toBe(UNIQUE_MESSAGES.payments_bankak_reference_idx);
    expect(t?.message).toMatch(/بنكك/);
  });

  it("a CHECK refusal is validation", async () => {
    const e = await pgError(() =>
      f.t.app.query(
        "insert into branches (code, name, gender_policy, status, created_by) values ('B9','فرع','mixed','weird',$1)",
        [SYSTEM_USER_ID],
      ),
    );
    expect(translateDbError(e)?.code).toBe("validation");
  });

  it("a foreign key refusal is a conflict", async () => {
    const e = await pgError(() =>
      f.t.app.query(
        "insert into user_roles (user_id, role_id, scope_type, created_by) values ($1,$1,'school',$1)",
        [SYSTEM_USER_ID],
      ),
    );
    expect(translateDbError(e)?.code).toBe("conflict");
  });

  it("an immutability trigger (P0001, HINT tabshora:*) is a conflict", async () => {
    await f.t.owner.query(
      "insert into audit_logs (actor_id, action, entity_type, entity_id) values ($1,'x','y',$1)",
      [SYSTEM_USER_ID],
    );
    const e = await pgError(() =>
      f.t.owner.query("update audit_logs set action = 'z'"),
    );
    const t = translateDbError(e);
    expect(t?.code).toBe("conflict");
    expect(t?.message).toMatch(/لا يُعدَّل/);
  });

  it("anything else is left alone (a server error), and AppError passes through", () => {
    expect(translateDbError(new Error("boom"))).toBeNull();
    expect(translateDbError({ code: "42P01" })).toBeNull();
    const a = new AppError("forbidden", "x");
    expect(translateDbError(a)).toBe(a);
  });
});

describe("transactions that lost a race run again (04 §0.3)", () => {
  it("a real deadlock: both operations finish, one of them on its second attempt", async () => {
    const db = f.db;
    let attempts = 0;
    let holding = 0;
    let release!: () => void;
    const both = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const survivorHasBoth = new Promise<void>((r) => (locked = r));
    const op = (first: number, second: number) => {
      let tries = 0;
      return inTransaction(db, async (tx) => {
        attempts += 1;
        // The victim's retry can lock its first row again before the survivor,
        // still waking up, takes it: a second real deadlock and a fourth
        // attempt. So the retry waits until the survivor holds both rows.
        if (++tries > 1) await survivorHasBoth;
        await sql`select id from lockdemo where id = ${first} for update`.execute(
          tx,
        );
        // Wait until both operations hold their first lock (first attempt only).
        if (holding < 2) {
          holding += 1;
          if (holding === 2) release();
          await both;
        }
        await sql`select id from lockdemo where id = ${second} for update`.execute(
          tx,
        );
        locked();
        return "done";
      });
    };
    const out = await Promise.all([op(1, 2), op(2, 1)]);
    expect(out).toEqual(["done", "done"]);
    expect(attempts).toBe(3); // 2 first attempts + the retry of the victim
  });

  it("any other error is not retried", async () => {
    let attempts = 0;
    await expect(
      inTransaction(f.db, async () => {
        attempts += 1;
        throw new AppError("validation", "no");
      }),
    ).rejects.toMatchObject({ code: "validation" });
    expect(attempts).toBe(1);
  });

  it("gives up after three attempts", async () => {
    let attempts = 0;
    await expect(
      inTransaction(f.db, async () => {
        attempts += 1;
        throw Object.assign(new Error("serialization"), { code: "40001" });
      }),
    ).rejects.toMatchObject({ code: "40001" });
    expect(attempts).toBe(MAX_ATTEMPTS);
  });

  it("a failure rolls everything back", async () => {
    await expect(
      inTransaction(f.db, async (tx) => {
        await sql`insert into lockdemo values (99)`.execute(tx);
        throw new Error("fail after write");
      }),
    ).rejects.toThrow("fail after write");
    expect(
      (await f.t.owner.query("select 1 from lockdemo where id = 99")).rowCount,
    ).toBe(0);
  });
});

describe("lock order helpers (04 §0.2)", () => {
  const ids = () => [randomUUID(), randomUUID()].sort();

  it("two operations naming the same rows in opposite orders never deadlock", async () => {
    const [a, b] = ids() as [string, string];
    await makeFamilies([a, b]);
    const run = (list: string[]) =>
      f.db.transaction().execute(async (tx) => {
        await lockInOrder(tx, { families: list });
        await new Promise((r) => setTimeout(r, 120));
        return true;
      });
    const out = await Promise.allSettled([
      run([a, b]),
      run([b, a]),
      run([a, b]),
      run([b, a]),
    ]);
    expect(out.map((o) => o.status)).toEqual([
      "fulfilled",
      "fulfilled",
      "fulfilled",
      "fulfilled",
    ]);
  });

  it("receipt counters (locked one by one) are taken in key order whatever order the caller names them", async () => {
    const { branch, years } = await makeCounters("CNT", 2);
    const [y1, y2] = years as [string, string];
    const k1 = { branchId: branch, academicYearId: y1 };
    const k2 = { branchId: branch, academicYearId: y2 };
    let gate!: () => void;
    const open = new Promise<void>((r) => (gate = r));
    let arrived = 0;
    const run = (keys: { branchId: string; academicYearId: string }[]) =>
      f.db.transaction().execute(async (tx) => {
        // Make both operations start taking locks at the same moment.
        arrived += 1;
        if (arrived === 2) gate();
        await open;
        return lockInOrder(tx, { receiptCounters: keys });
      });
    const out = await Promise.allSettled([run([k1, k2]), run([k2, k1])]);
    expect(out.map((o) => o.status)).toEqual(["fulfilled", "fulfilled"]);
  });

  it("the same two operations WITHOUT the helper do deadlock (the test is meaningful)", async () => {
    const [a, b] = ids() as [string, string];
    await makeFamilies([a, b]);
    let release!: () => void;
    const both = new Promise<void>((r) => (release = r));
    let held = 0;
    const naive = (first: string, second: string) =>
      f.db.transaction().execute(async (tx) => {
        await sql`select id from family_accounts where id = ${first} for update`.execute(
          tx,
        );
        held += 1;
        if (held === 2) release();
        await both;
        await sql`select id from family_accounts where id = ${second} for update`.execute(
          tx,
        );
      });
    const out = await Promise.allSettled([naive(a, b), naive(b, a)]);
    const failed = out.filter((o) => o.status === "rejected");
    expect(failed).toHaveLength(1);
    expect((failed[0] as PromiseRejectedResult).reason).toMatchObject({
      code: "40P01",
    });
  });

  it("takes families, then cashboxes, then the counter, and counts what it locked", async () => {
    const [fam1, fam2] = ids() as [string, string];
    const [box] = ids() as [string];
    await makeFamilies([fam1, fam2]);
    // A real cashbox (B2-2): it needs a branch, which needs a user.
    const { branch, years } = await makeCounters("TLK", 1);
    const [year] = years as [string];
    await f.t.owner.query(
      "insert into cashboxes (id, branch_id, name, currency, methods, created_by) values ($1, $2, 'ص', 'SAR', array['cash'], $3)",
      [box, branch, SYSTEM_USER_ID],
    );
    const locked = await f.db.transaction().execute((tx) =>
      lockInOrder(tx, {
        receiptCounters: [
          { branchId: branch, academicYearId: year },
          { branchId: branch, academicYearId: year },
        ],
        cashboxes: [box],
        families: [fam2, fam1, fam2],
      }),
    );
    expect(locked).toEqual({ families: 2, cashboxes: 1, receiptCounters: 1 });
    // A missing row shows as a smaller count for the caller to turn into not_found.
    const missing = await f.db
      .transaction()
      .execute((tx) => lockInOrder(tx, { families: [randomUUID()] }));
    expect(missing.families).toBe(0);
  });
});
