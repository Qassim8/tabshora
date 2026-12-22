/**
 * What only the server can show for the finance writes of B2-4: the rules that
 * need paid money (settleFamily and the refusals), with a fake money source
 * until payments exist (B3); a failure half way; and the replay of a key.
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
import type { MoneySource, NewAllocation } from "../src/services/fees/money";
import * as write from "../src/services/fees/write";
import { loadActor } from "../src/services/grants";
import type { Ctx } from "../src/services/setup/common";

const make = parityTargets[0]![1];
const SEED_TODAY = "2026-12-04"; // the mock seed's day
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

/** Paid money kept in memory, shaped like what B3 will read from the database. */
function fakeMoney() {
  const payments: { id: Id; familyId: Id; currency: string; heldMinor: number }[] = [];
  const rows: (NewAllocation & { id: Id })[] = [];
  let failWrites = false;
  const source: MoneySource = {
    of: async (_q, familyId) => {
      const own = payments.filter((p) => p.familyId === familyId);
      const ids = new Set(own.map((p) => p.id));
      return {
        payments: own.map((p) => ({ id: p.id, currency: p.currency, receivedOn: SEED_TODAY, heldMinor: p.heldMinor })),
        allocations: rows
          .filter((r) => ids.has(r.paymentId))
          .map((r) => ({
            id: r.id,
            paymentId: r.paymentId,
            chargeId: r.chargeId,
            amountMinor: r.amountMinor,
            reversesAllocationId: r.reversesAllocationId,
            createdAt: r.createdAt.toISOString(),
            receivedOn: SEED_TODAY,
          })),
      };
    },
    writeAllocations: async (_tx, added) => {
      if (failWrites) throw new Error("the allocation write failed");
      return added.map((a) => {
        const id = crypto.randomUUID();
        rows.push({ ...a, id });
        return id;
      });
    },
  };
  return {
    source,
    rows,
    /** One approved payment of the family, put on these charges. */
    pay(familyId: Id, currency: string, put: { chargeId: Id; amountMinor: number }[]) {
      const id = crypto.randomUUID();
      payments.push({ id, familyId, currency, heldMinor: put.reduce((s, p) => s + p.amountMinor, 0) });
      for (const p of put)
        rows.push({
          id: crypto.randomUUID(),
          paymentId: id,
          chargeId: p.chargeId,
          amountMinor: p.amountMinor,
          reversesAllocationId: null,
          createdBy: "seed",
          createdAt: new Date("2026-12-01T08:00:00Z"),
        });
    },
    on: (chargeId: Id) => rows.filter((r) => r.chargeId === chargeId).reduce((s, r) => s + r.amountMinor, 0),
    total: () => rows.reduce((s, r) => s + r.amountMinor, 0),
    breakWrites: () => {
      failWrites = true;
    },
  };
}

describe("the finance writes on the server, with paid money", () => {
  let h: Parity;
  let money: ReturnType<typeof fakeMoney>;
  let ctx: Ctx;

  beforeEach(async () => {
    h = await make();
    await h.as("owner");
    money = fakeMoney();
    const db = (h as Parity & { fixture: { db: Db } }).fixture.db;
    ctx = {
      db,
      actor: await loadActor(db, h.seed.users.owner),
      modules: moduleRegistry.map((m) => m.key),
      now: NOW,
      requestId: null,
      money: money.source,
    };
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await h.close();
  });

  const year = () => h.seed.scenarios.currentYear;
  const familyId = () => h.seed.scenarios.families.noSchedule;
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
    const open: { charge: Charge; net: number }[] = [];
    for (const c of await charges()) {
      const net = await netOf(c);
      if (c.studentId && c.feeItemId && net >= 2000) open.push({ charge: c, net });
    }
    const [a, b] = open.sort((x, y) => y.net - x.net);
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
      const left = (await netOf(c)) - money.on(c.id);
      if (left > 0) put.push({ chargeId: c.id, amountMinor: left });
    }
    money.pay(familyId(), (await charges())[0]!.currency, put);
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
    money.pay(familyId(), paid.charge.currency, [{ chargeId: paid.charge.id, amountMinor: paid.net }]);
    const before = money.rows.map((r) => ({ ...r }));

    await write.addDiscount(ctx, key(), discount(paid.charge.id, 500));

    for (const r of before) expect(money.rows).toContainEqual(r); // nothing edited or deleted
    expect(money.on(paid.charge.id)).toBe(paid.net - 500);
    expect(money.total()).toBe(paid.net);
    expect(money.rows.some((r) => r.reversesAllocationId !== null)).toBe(true);
    expect(await audits("finance.reallocate")).toHaveLength(1);
    expect(await audits("charge.adjust")).toHaveLength(1);
  });

  it("refuses a discount that leaves what is required less than what was paid", async () => {
    await payInFull();
    const { paid } = await two();
    const rows = money.rows.length;
    const count = (await adjustments()).length;
    await rejects(
      write.addDiscount(ctx, key(), discount(paid.charge.id, 100)),
      "validation",
      ADJUSTMENT_EXCEEDS_FAMILY_PAID,
    );
    expect(await adjustments()).toHaveLength(count);
    expect(money.rows).toHaveLength(rows);
  });

  it("settleFamily refuses a lower amount that would leave paid above required, and nothing changes", async () => {
    await payInFull();
    const { paid } = await two();
    const rows = money.rows.length;
    // The fees step has no check of its own on the family's paid: settleFamily is the guard.
    await rejects(
      write.saveStudentFees(ctx, key(), paid.charge.studentId!, feesInput(paid.charge, paid.charge.amountMinor - 100)),
      "validation",
      SETTLEMENT_EXCESS_MESSAGE,
    );
    expect((await charges()).find((c) => c.id === paid.charge.id)?.amountMinor).toBe(paid.charge.amountMinor);
    expect(money.rows).toHaveLength(rows);
    expect(await audits("student.fees")).toHaveLength(0);
  });

  it("keeps the excess as credit when the policy allows it, and uses it on a new charge", async () => {
    await h.arrange.financePolicy({ refundPolicy: "family_credit" });
    await payInFull();
    const { paid } = await two();
    const total = money.total();

    await write.addDiscount(ctx, key(), discount(paid.charge.id, 1000));
    expect(money.total()).toBe(total - 1000);
    expect(money.on(paid.charge.id)).toBe(paid.net - 1000);

    const branch = (await h.probe.rows<{ id: Id; branchId: Id }>("charges", { id: paid.charge.id }))[0]!.branchId;
    const opening = await write.addOpeningBalance(ctx, key(), {
      familyAccountId: familyId(),
      branchId: branch,
      amountMinor: 600,
      description: "رسوم سابقة غير مسجلة",
    });
    expect(money.on(opening.id)).toBe(600);
    expect(money.total()).toBe(total - 400);
    expect(await audits("finance.credit_applied")).toHaveLength(1);
  });

  it("cancelling a paid charge moves its money; refused when the family's paid would exceed its net", async () => {
    const { paid, other } = await two();
    const held = Math.min(other.net, (await familyNet()) - paid.net);
    money.pay(familyId(), other.charge.currency, [{ chargeId: other.charge.id, amountMinor: held }]);
    await write.cancelCharge(ctx, key(), other.charge.id, { reason: "أضيف بالخطأ" });
    expect(money.on(other.charge.id)).toBe(0);
    expect(money.total()).toBe(held);

    await payInFull();
    const next = (await charges()).find((c) => money.on(c.id) > 0)!;
    await rejects(
      write.cancelCharge(ctx, key(), next.id, { reason: "إلغاء تجريبي" }),
      "conflict",
      CANCEL_EXCEEDS_FAMILY_PAID,
    );
    expect((await charges()).some((c) => c.id === next.id)).toBe(true);
  });

  it("changing the payer moves only what is left; the paid part stays with the former family", async () => {
    const link = h.seed.db.studentGuardians.find((l) => !l.isPayer && l.relation === "mother")!;
    const [payerLink] = await h.probe.rows<{ guardianId: Id }>("studentGuardians", {
      studentId: link.studentId,
      isPayer: true,
    });
    const [family] = await h.probe.rows<{ id: Id }>("familyAccounts", { guardianId: payerLink!.guardianId });
    const own = (await charges(family!.id)).filter((c) => c.studentId === link.studentId);
    const nets = await Promise.all(own.map(async (c) => ({ c, net: await netOf(c) })));
    const target = nets.find((x) => x.net >= 2000)!;
    money.pay(family!.id, target.c.currency, [{ chargeId: target.c.id, amountMinor: 700 }]);

    await write.changePayer(ctx, key(), link.studentId, { guardianId: link.guardianId, reason: "انفصال الوالدين" });

    const [newFamily] = await h.probe.rows<{ id: Id }>("familyAccounts", { guardianId: link.guardianId });
    const copy = (await charges(newFamily!.id)).find((c) => c.movedFromChargeId === target.c.id);
    expect(copy?.amountMinor).toBe(target.net - 700);
    expect(money.on(target.c.id)).toBe(700);
    const transfer = (await adjustments()).find((a) => a.chargeId === target.c.id && a.kind === "payer_transfer");
    expect(transfer?.amountMinor).toBe(-(target.net - 700));
  });

  it("a failure while settling rolls the whole operation back, and the key can be used again", async () => {
    const { paid } = await two();
    money.pay(familyId(), paid.charge.currency, [{ chargeId: paid.charge.id, amountMinor: paid.net }]);
    money.breakWrites();
    const count = (await adjustments()).length;
    const k = key();
    await expect(write.addDiscount(ctx, k, discount(paid.charge.id, 500))).rejects.toThrow("allocation write failed");
    expect(await adjustments()).toHaveLength(count);
    expect(await audits("charge.adjust")).toHaveLength(0);
    const raw = (h as Parity & { rawPool: { query(text: string, values: unknown[]): Promise<{ rows: unknown[] }> } }).rawPool;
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
