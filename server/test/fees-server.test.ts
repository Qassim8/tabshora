/**
 * What only the server can show for the finance writes: the rules on paid money
 * (settleFamily and the refusals) with receipts put on chosen charges, a
 * failure half way, the replay of a key, and the locks against a payer change.
 * The rules both sides share are in src/services/mock/family.parity.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/shared/errors";
import {
  ADJUSTMENT_EXCEEDS_FAMILY_PAID,
  CANCEL_EXCEEDS_FAMILY_PAID,
  SETTLEMENT_EXCESS_MESSAGE,
} from "@/shared/finance";
import { moduleRegistry } from "@/shared/modules";
import type { Id } from "@/shared/schemas";
import { parityTargets } from "@/test/parity";
import type { Parity } from "@/test/parityTypes";
import type { Db } from "../src/db";
import * as write from "../src/services/fees/write";
import { loadActor } from "../src/services/grants";
import type { Ctx } from "../src/services/setup/common";

const make = parityTargets[0]![1];
const NOW = new Date("2026-12-04T09:00:00Z");

type Charge = {
  id: Id;
  familyAccountId: Id;
  studentId: Id | null;
  enrollmentId: Id | null;
  feeItemId: Id | null;
  amountMinor: number;
  currency: string;
  lifecycle: string;
  movedFromChargeId: Id | null;
};
type Adjustment = { id: Id; chargeId: Id; amountMinor: number; kind: string };
type AuditRow = { action: string };

type Raw = { query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> };

/** Receipts written straight into the tables, on the charges the test names. */
function receipts(h: Parity, raw: Raw) {
  let n = 0;
  const sum = async (where: string, id: Id) =>
    Number((await raw.query(`select coalesce(sum(a.amount_minor), 0) as s from payment_allocations a join payments p on p.id = a.payment_id where ${where} = $1`, [id])).rows[0]?.s);
  return {
    rows: () => h.probe.rows<{ id: Id; amountMinor: number; reversesAllocationId: Id | null }>("paymentAllocations"),
    /** One approved receipt of the family, put on these charges. */
    async pay(familyId: Id, currency: string, put: { chargeId: Id; amountMinor: number }[]) {
      n += 1;
      const box = h.seed.db.cashboxes.find((b) => b.currency === currency)!;
      const by = h.seed.users.accountant;
      const at = "2026-12-01T08:00:00Z";
      const { rows } = await raw.query(
        `insert into payments (branch_id, academic_year_id, family_account_id, cashbox_id, status, currency, received_on, idempotency_key, created_by, created_at)
         values ($1, $2, $3, $4, 'draft', $5, '2026-12-01', gen_random_uuid(), $6, $7) returning id`,
        [box.branchId, h.seed.scenarios.currentYear, familyId, box.id, currency, by, at],
      );
      const id = rows[0]!.id;
      await raw.query("insert into payment_lines (payment_id, method, currency, amount_minor, created_by) values ($1, 'cash', $2, $3, $4)", [
        id, currency, put.reduce((s, p) => s + p.amountMinor, 0), by,
      ]);
      await raw.query(
        `update payments set status = 'approved', number = $2, sequence_no = $3, verification_token_hash = $4, verification_key_version = 1,
           receipt = '{}', approved_by = $5, approved_at = $6 where id = $1`,
        [id, `TEST-${n}`, 900_000 + n, Buffer.from(crypto.randomUUID()), by, at],
      );
      for (const p of put)
        await raw.query("insert into payment_allocations (payment_id, charge_id, amount_minor, created_by, created_at) values ($1, $2, $3, $4, $5)", [
          id, p.chargeId, p.amountMinor, by, at,
        ]);
    },
    on: (chargeId: Id) => sum("a.charge_id", chargeId),
    total: (familyId: Id) => sum("p.family_account_id", familyId),
    /** From now on the database refuses to write an allocation. */
    breakWrites: async () => {
      await raw.query("create function test_break() returns trigger language plpgsql as $$ begin raise exception 'the allocation write failed'; end $$");
      await raw.query("create trigger test_break before insert on payment_allocations for each row execute function test_break()");
    },
  };
}

describe("the finance writes on the server, with paid money", () => {
  let h: Parity;
  let money: ReturnType<typeof receipts>;
  let raw: Raw;
  let ctx: Ctx;

  beforeEach(async () => {
    h = await make();
    await h.as("owner");
    raw = (h as Parity & { rawPool: Raw }).rawPool;
    money = receipts(h, raw);
    // A family with two open fee charges: the one the test pays, and room beside it.
    const found = await raw.query(
      `select c.family_account_id as id from charges c
       where c.academic_year_id = $1 and c.lifecycle = 'active' and c.student_id is not null and c.fee_item_id is not null and ${LEFT} >= 2000
       group by c.family_account_id having count(*) >= 2 and count(distinct c.currency) = 1 order by 1 limit 1`,
      [h.seed.scenarios.currentYear],
    );
    if (!found.rows[0]) throw new Error("seed: no family with two open charges");
    family = found.rows[0].id as Id;
    const db = (h as Parity & { fixture: { db: Db } }).fixture.db;
    ctx = {
      db,
      actor: await loadActor(db, h.seed.users.owner),
      modules: moduleRegistry.map((m) => m.key),
      now: NOW,
      requestId: null,
    };
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await h.close();
  });

  const year = () => h.seed.scenarios.currentYear;
  /** What a charge still owes, in SQL. */
  const LEFT = `c.amount_minor + coalesce((select sum(a.amount_minor) from charge_adjustments a where a.charge_id = c.id), 0)
    - coalesce((select sum(a.amount_minor) from payment_allocations a where a.charge_id = c.id), 0)`;
  let family: Id;
  const familyId = () => family;
  const key = () => crypto.randomUUID();

  const charges = (id = familyId()) =>
    h.probe.rows<Charge>("charges", { familyAccountId: id, academicYearId: year(), lifecycle: "active" });
  const adjustments = () => h.probe.rows<Adjustment>("chargeAdjustments");
  const audits = async (action: string) =>
    (await h.probe.rows<AuditRow>("auditLogs")).filter((a) => a.action === action);
  const netOf = async (c: Charge) =>
    c.amountMinor + (await adjustments()).filter((a) => a.chargeId === c.id).reduce((s, a) => s + a.amountMinor, 0);

  /** Two fee charges of the family that still have a net: the one paid, and the room beside it. */
  const two = async () => {
    const open: { charge: Charge; net: number; left: number }[] = [];
    for (const c of await charges()) {
      const net = await netOf(c);
      const left = net - (await money.on(c.id));
      if (c.studentId && c.feeItemId && left >= 2000) open.push({ charge: c, net, left });
    }
    const [a, b] = open.sort((x, y) => y.left - x.left);
    if (!a || !b) throw new Error("seed: the family needs two open charges");
    return { paid: a, other: b, open };
  };
  const familyNet = async () => {
    let s = 0;
    for (const c of await charges()) s += await netOf(c);
    return s;
  };
  const discount = (chargeId: Id, amountMinor: number) => ({
    chargeId,
    kind: "manual" as const,
    inputMode: "amount" as const,
    amountMinor,
    percent: null,
    presetId: null,
    reason: "خصم استثنائي",
  });
  const feesInput = (c: Charge, amountMinor: number) => ({
    studentId: c.studentId!,
    enrollmentId: c.enrollmentId!,
    items: [{ feeItemId: c.feeItemId!, amountMinor }],
    discounts: [],
    schedule: "keep" as const,
    scheduleLines: null,
  });
  /** The family has paid everything it owes. */
  const payInFull = async () => {
    const put = [];
    for (const c of await charges()) {
      const left = (await netOf(c)) - (await money.on(c.id));
      if (left > 0) put.push({ chargeId: c.id, amountMinor: left });
    }
    await money.pay(familyId(), (await charges())[0]!.currency, put);
  };
  const rejects = async (p: Promise<unknown>, code: AppError["code"], message: string) => {
    const e: unknown = await p.then(
      () => null,
      (x: unknown) => x,
    );
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe(code);
    expect((e as AppError).message).toBe(message);
  };

  it("a discount on a covered charge moves the excess to a sibling: reversals, new rows, one audit", async () => {
    const { paid } = await two();
    await money.pay(familyId(), paid.charge.currency, [{ chargeId: paid.charge.id, amountMinor: paid.left }]);
    const before = await money.rows();
    const total = await money.total(familyId());

    await write.addDiscount(ctx, key(), discount(paid.charge.id, 500));

    const now = await money.rows();
    for (const r of before) expect(now).toContainEqual(r); // nothing edited or deleted
    expect(await money.on(paid.charge.id)).toBe(paid.net - 500);
    expect(await money.total(familyId())).toBe(total);
    expect(now.slice(before.length).some((r) => r.reversesAllocationId !== null)).toBe(true);
    expect(await audits("finance.reallocate")).toHaveLength(1);
    expect(await audits("charge.adjust")).toHaveLength(1);
  });

  it("refuses a discount that leaves what is required less than what was paid", async () => {
    const { paid } = await two();
    await payInFull();
    const rows = (await money.rows()).length;
    const count = (await adjustments()).length;
    await rejects(
      write.addDiscount(ctx, key(), discount(paid.charge.id, 100)),
      "validation",
      ADJUSTMENT_EXCEEDS_FAMILY_PAID,
    );
    expect(await adjustments()).toHaveLength(count);
    expect(await money.rows()).toHaveLength(rows);
  });

  it("settleFamily refuses a lower amount that would leave paid above required, and nothing changes", async () => {
    const { paid } = await two();
    await payInFull();
    const rows = (await money.rows()).length;
    // The fees step has no check of its own on the family's paid: settleFamily is the guard.
    await rejects(
      write.saveStudentFees(ctx, key(), paid.charge.studentId!, feesInput(paid.charge, paid.charge.amountMinor - 100)),
      "validation",
      SETTLEMENT_EXCESS_MESSAGE,
    );
    expect((await charges()).find((c) => c.id === paid.charge.id)?.amountMinor).toBe(paid.charge.amountMinor);
    expect(await money.rows()).toHaveLength(rows);
    expect(await audits("student.fees")).toHaveLength(0);
  });

  it("keeps the excess as credit when the policy allows it, and uses it on a new charge", async () => {
    await h.arrange.financePolicy({ refundPolicy: "family_credit" });
    const { paid } = await two();
    await payInFull();
    const total = await money.total(familyId());

    await write.addDiscount(ctx, key(), discount(paid.charge.id, 1000));
    expect(await money.total(familyId())).toBe(total - 1000);
    expect(await money.on(paid.charge.id)).toBe(paid.net - 1000);

    const branch = (await h.probe.rows<{ id: Id; branchId: Id }>("charges", { id: paid.charge.id }))[0]!.branchId;
    const opening = await write.addOpeningBalance(ctx, key(), {
      familyAccountId: familyId(),
      branchId: branch,
      amountMinor: 600,
      description: "رسوم سابقة غير مسجلة",
    });
    expect(await money.on(opening.id)).toBe(600);
    expect(await money.total(familyId())).toBe(total - 400);
    expect(await audits("finance.credit_applied")).toHaveLength(1);
  });

  it("cancelling a paid charge moves its money; refused when the family's paid would exceed its net", async () => {
    const { other } = await two();
    const held = Math.min(other.left, (await familyNet()) - (await money.total(familyId())) - other.left);
    const total = await money.total(familyId());
    await money.pay(familyId(), other.charge.currency, [{ chargeId: other.charge.id, amountMinor: held }]);
    await write.cancelCharge(ctx, key(), other.charge.id, { reason: "أضيف بالخطأ" });
    expect(await money.on(other.charge.id)).toBe(0);
    expect(await money.total(familyId())).toBe(total + held);

    await payInFull();
    let next = (await charges())[0]!;
    for (const c of await charges()) if ((await money.on(c.id)) > 0) next = c;
    await rejects(
      write.cancelCharge(ctx, key(), next.id, { reason: "إلغاء تجريبي" }),
      "conflict",
      CANCEL_EXCEEDS_FAMILY_PAID,
    );
    expect((await charges()).some((c) => c.id === next.id)).toBe(true);
  });

  it("changing the payer moves only what is left; the paid part stays with the former family", async () => {
    const found = await raw.query(
      `select l.student_id as "studentId", l.guardian_id as "guardianId", c.family_account_id as "familyId" from charges c
       join student_guardians l on l.student_id = c.student_id and l.relation = 'mother' and not l.is_payer
       join student_guardians p on p.student_id = c.student_id and p.is_payer
       join family_accounts fa on fa.id = c.family_account_id and fa.guardian_id = p.guardian_id
       where c.academic_year_id = $1 and c.lifecycle = 'active' and ${LEFT} >= 2000 order by c.id limit 1`,
      [year()],
    );
    const link = found.rows[0] as { studentId: Id; guardianId: Id; familyId: Id };
    const former = link.familyId;
    const own = (await charges(former)).filter((c) => c.studentId === link.studentId);
    const nets = await Promise.all(own.map(async (c) => ({ c, net: await netOf(c), paid: await money.on(c.id) })));
    const target = nets.find((x) => x.net - x.paid >= 2000)!;
    await money.pay(former, target.c.currency, [{ chargeId: target.c.id, amountMinor: 700 }]);

    await write.changePayer(ctx, key(), link.studentId, { guardianId: link.guardianId, reason: "انفصال الوالدين" });

    const [newFamily] = await h.probe.rows<{ id: Id }>("familyAccounts", { guardianId: link.guardianId });
    const copy = (await charges(newFamily!.id)).find((c) => c.movedFromChargeId === target.c.id);
    expect(copy?.amountMinor).toBe(target.net - target.paid - 700);
    expect(await money.on(target.c.id)).toBe(target.paid + 700);
    const transfer = (await adjustments()).find((a) => a.chargeId === target.c.id && a.kind === "payer_transfer");
    expect(transfer?.amountMinor).toBe(-(target.net - target.paid - 700));
  });

  it("a failure while settling rolls the whole operation back, and the key can be used again", async () => {
    const { paid } = await two();
    await money.pay(familyId(), paid.charge.currency, [{ chargeId: paid.charge.id, amountMinor: paid.left }]);
    await money.breakWrites();
    const count = (await adjustments()).length;
    const k = key();
    await expect(write.addDiscount(ctx, k, discount(paid.charge.id, 500))).rejects.toThrow("allocation write failed");
    expect(await adjustments()).toHaveLength(count);
    expect(await audits("charge.adjust")).toHaveLength(0);
    expect((await raw.query("select 1 from idempotency_keys where key = $1", [k])).rows).toHaveLength(0);
  });

  it("the same key writes once and returns the first answer", async () => {
    const { paid } = await two();
    const k = key();
    const count = (await adjustments()).length;
    const a = await write.addDiscount(ctx, k, discount(paid.charge.id, 300));
    const b = await write.addDiscount(ctx, k, discount(paid.charge.id, 300));
    expect(b.id).toBe(a.id);
    expect(await adjustments()).toHaveLength(count + 1);
  });
});
