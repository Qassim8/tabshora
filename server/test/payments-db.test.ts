/**
 * What the database itself refuses about money (docs/server/schema.sql §10),
 * whoever asks: the application role is stopped by its rights, and the owner,
 * who has them all, by the triggers.
 */
import crypto from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./support/testDb";

const USER = "00000000-0000-0000-0000-000000000000";
const uuid = () => crypto.randomUUID();

let t: TestDb;
const ids = { branch: uuid(), year: uuid(), guardian: uuid(), family: uuid(), box: uuid() };

beforeAll(async () => {
  t = await createTestDb();
  const q = (text: string, values: unknown[]) => t.owner.query(text, values);
  await q("insert into branches (id, name, code, gender_policy, created_by) values ($1,'الرئيسي','MN','mixed',$2)", [ids.branch, USER]);
  await q("insert into academic_years (id, name, start_date, end_date, is_current, created_by) values ($1,'2026–2027','2026-08-01','2027-06-30',true,$2)", [ids.year, USER]);
  await q("insert into guardians (id, full_name, phone, created_by) values ($1,'سامي علي الأمين','+966500000001',$2)", [ids.guardian, USER]);
  await q("insert into family_accounts (id, guardian_id, created_by) values ($1,$2,$3)", [ids.family, ids.guardian, USER]);
  await q("insert into cashboxes (id, branch_id, name, currency, methods, created_by) values ($1,$2,'الصندوق','SAR','{cash,bank_transfer}',$3)", [ids.box, ids.branch, USER]);
});
afterAll(() => t.drop());

let seq = 0;
type Over = Partial<{ status: string; bankak: string | null; receivedOn: string }>;
/** A receipt as the owner writes it (as the seed loader does). */
async function receipt(over: Over = {}): Promise<string> {
  const id = uuid();
  const status = over.status ?? "approved";
  const approved = status !== "draft";
  seq += 1;
  await t.owner.query(
    `insert into payments (id, number, sequence_no, branch_id, academic_year_id, family_account_id, cashbox_id, status, currency,
       received_on, idempotency_key, bankak_reference, verification_token_hash, verification_key_version, receipt, approved_by, approved_at, created_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,'SAR',$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
    [
      id, approved ? `RCPT-MN-2627-${String(seq).padStart(6, "0")}` : null, approved ? seq : null, ids.branch, ids.year, ids.family, ids.box, status,
      over.receivedOn ?? "2026-12-01", uuid(), over.bankak ?? null, approved ? crypto.randomBytes(32) : null, approved ? 1 : null,
      approved ? JSON.stringify({ amountMinor: 5000 }) : null, approved ? USER : null, approved ? new Date() : null, USER,
    ],
  );
  return id;
}
const line = (paymentId: string, method = "cash", reference: string | null = null) =>
  t.owner.query("insert into payment_lines (payment_id, method, currency, amount_minor, reference, created_by) values ($1,$2,'SAR',5000,$3,$4) returning id", [paymentId, method, reference, USER]);
/** A draft becomes the receipt `receipt()` writes at once; its lines are fixed from here. */
const approve = (id: string) => {
  seq += 1;
  return t.owner.query(
    `update payments set status = 'approved', number = $2, sequence_no = $3, verification_token_hash = $4, verification_key_version = 1,
       receipt = '{"amountMinor": 5000}', approved_by = $5, approved_at = now() where id = $1`,
    [id, `RCPT-MN-2627-${String(seq).padStart(6, "0")}`, seq, crypto.randomBytes(32), USER],
  );
};
const movement = (paymentId: string, on: string, method = "cash") =>
  t.owner.query(
    "insert into cash_movements (cashbox_id, branch_id, direction, kind, method, amount_minor, currency, source_type, source_id, occurred_on, created_by) values ($1,$2,'in','payment',$3,5000,'SAR','payment',$4,$5,$6) returning id",
    [ids.box, ids.branch, method, paymentId, on, USER],
  );
const cancel = (pool: pg.Pool, id: string) =>
  pool.query("update payments set status='cancelled', cancel_reason='سُجّل بالخطأ', cancelled_by=$2, cancelled_at=now() where id=$1", [id, USER]);

describe("a saved receipt in the database", () => {
  it.each([
    ["the number", "number = 'RCPT-MN-2627-999999'"],
    ["the counter value", "sequence_no = 99999"],
    ["the printed copy", `receipt = '{"amountMinor": 1}'`],
    ["the public code", "verification_token_hash = '\\x00'"],
    ["the date", "received_on = '2026-11-01'"],
    ["the payer", "family_account_id = gen_random_uuid()"],
    ["the Bankak number", "bankak_reference = 'X1'"],
    ["the approval", "approved_at = now() + interval '1 day'"],
    ["going back to a draft", "status = 'draft'"],
    ["the notes", "notes = 'تعديل'"],
  ])("cannot change %s, even as the owner", async (_what, set) => {
    const id = await receipt();
    for (const pool of [t.app, t.owner])
      await expect(pool.query(`update payments set ${set} where id = $1`, [id])).rejects.toMatchObject({ hint: "tabshora:immutable" });
  });

  it("cannot change those columns inside a cancellation either", async () => {
    const id = await receipt();
    await expect(
      t.app.query(
        "update payments set status='cancelled', cancel_reason='سُجّل بالخطأ', cancelled_by=$2, cancelled_at=now(), receipt='{}' where id=$1",
        [id, USER],
      ),
    ).rejects.toMatchObject({ hint: "tabshora:immutable" });
  });

  it("is cancelled once, with a reason and a name, and stays so", async () => {
    const id = await receipt();
    await expect(t.app.query("update payments set status='cancelled' where id=$1", [id])).rejects.toThrow(/payments_cancel_shape/);
    await cancel(t.app, id);
    await expect(cancel(t.app, id)).rejects.toMatchObject({ hint: "tabshora:immutable" });
    await expect(t.app.query("update payments set status='approved' where id=$1", [id])).rejects.toMatchObject({ hint: "tabshora:immutable" });
  });

  it("is not approved without its number, code and printed copy", async () => {
    const id = await receipt({ status: "draft" });
    await expect(t.app.query("update payments set status='approved', approved_by=$2, approved_at=now() where id=$1", [id, USER])).rejects.toThrow(
      /payments_approved_shape/,
    );
  });

  it("money rows are never edited, deleted or truncated", async () => {
    const id = await receipt({ status: "draft" });
    await line(id);
    await approve(id);
    await movement(id, "2026-12-01");
    for (const table of ["payment_lines", "payment_allocations", "payment_refunds", "cash_movements"]) {
      await expect(t.app.query(`update ${table} set amount_minor = 1`), table).rejects.toThrow(/permission denied/);
      await expect(t.app.query(`delete from ${table}`), table).rejects.toThrow(/permission denied/);
    }
    for (const table of ["payment_lines", "cash_movements"]) {
      await expect(t.owner.query(`update ${table} set amount_minor = 1`), table).rejects.toMatchObject({ code: "P0001" });
      await expect(t.owner.query(`delete from ${table}`), table).rejects.toMatchObject({ code: "P0001" });
    }
    for (const table of ["payments", "receipt_counters", "cash_day_closings"])
      await expect(t.app.query(`delete from ${table}`), table).rejects.toThrow(/permission denied/);
    await expect(t.owner.query("delete from payments where id = $1", [id])).rejects.toMatchObject({ hint: "tabshora:immutable" });
    for (const table of ["payments", "payment_lines", "payment_allocations", "payment_refunds", "cash_movements", "cash_day_closings", "receipt_counters"])
      await expect(t.owner.query(`truncate ${table} cascade`), table).rejects.toMatchObject({ code: "P0001" });
  });

  it("takes no line after it is approved, cancelled or refunded: its amount is fixed", async () => {
    const id = await receipt({ status: "draft" });
    await line(id);
    await approve(id);
    await expect(line(id)).rejects.toMatchObject({ hint: "tabshora:immutable" });
    const refunded = await receipt();
    await t.app.query("update payments set status='refunded' where id=$1", [refunded]);
    await expect(line(refunded)).rejects.toMatchObject({ hint: "tabshora:immutable" });
    await cancel(t.app, id);
    await expect(line(id)).rejects.toMatchObject({ hint: "tabshora:immutable" });
  });

  it("numbers never repeat, in the text or behind it", async () => {
    const id = await receipt();
    const { rows } = await t.owner.query("select number, sequence_no from payments where id=$1", [id]);
    const again = (number: string, sequence: number) =>
      t.owner.query(
        `insert into payments (number, sequence_no, branch_id, academic_year_id, family_account_id, cashbox_id, status, currency, received_on,
           idempotency_key, verification_token_hash, receipt, approved_by, approved_at, created_by)
         values ($1,$2,$3,$4,$5,$6,'approved','SAR','2026-12-01',$7,$8,'{}',$9,now(),$9)`,
        [number, sequence, ids.branch, ids.year, ids.family, ids.box, uuid(), crypto.randomBytes(32), USER],
      );
    await expect(again(rows[0].number, 90_001)).rejects.toThrow(/payments_number_idx/);
    await expect(again("RCPT-MN-2627-090002", rows[0].sequence_no)).rejects.toThrow(/payments_sequence_idx/);
  });
});

describe("the Bankak operation number in the database", () => {
  it("is held by one live receipt; a cancelled one frees it, a refunded one does not", async () => {
    const first = await receipt({ bankak: "FT100" });
    await expect(receipt({ bankak: "FT100" })).rejects.toThrow(/payments_bankak_reference_idx/);
    await cancel(t.app, first);
    const second = await receipt({ bankak: "FT100" });
    await t.app.query("update payments set status='refunded' where id=$1", [second]);
    await expect(receipt({ bankak: "FT100" })).rejects.toThrow(/payments_bankak_reference_idx/);
  });

  it("is the one on the line, with the pounds and the rate beside it", async () => {
    const id = await receipt({ status: "draft", bankak: "FT200" });
    const bankak = (reference: string, pounds: number | null) =>
      t.owner.query(
        "insert into payment_lines (payment_id, method, currency, amount_minor, reference, foreign_currency, foreign_amount_minor, foreign_rate, created_by) values ($1,'bankak_sdg','SAR',5000,$2,$3,$4,$5,$6)",
        [id, reference, pounds === null ? null : "SDG", pounds, pounds === null ? null : "600", USER],
      );
    await expect(bankak("FT201", 3_000_000)).rejects.toMatchObject({ hint: "tabshora:bankak_reference" });
    await expect(bankak("FT200", null)).rejects.toThrow(/payment_lines_bankak_shape/);
    await bankak("FT200", 3_000_000);
  });
});

describe("a closed cash day in the database", () => {
  it("takes no more cash on it or before it; transfers and later days go through", async () => {
    const id = await receipt();
    await t.owner.query(
      "insert into cash_day_closings (cashbox_id, branch_id, date, currency, opening_minor, expected_minor, counted_minor, difference_minor, carried_minor, summary, closed_by) values ($1,$2,'2026-12-05','SAR',0,0,0,0,0,'{}',$3)",
      [ids.box, ids.branch, USER],
    );
    for (const day of ["2026-12-04", "2026-12-05"])
      await expect(movement(id, day)).rejects.toMatchObject({ hint: "tabshora:cash_day_closed" });
    await movement(id, "2026-12-05", "bank_transfer");
    await movement(id, "2026-12-06");
    // Reopened: the day takes cash again; the row is never edited otherwise.
    await expect(t.app.query("update cash_day_closings set counted_minor = 1")).rejects.toMatchObject({ hint: "tabshora:immutable" });
    await t.app.query("update cash_day_closings set reopened_at = now(), reopened_by = $1, reopen_reason = 'تصحيح'", [USER]);
    await movement(id, "2026-12-05");
  });
});
