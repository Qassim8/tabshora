/**
 * The receipt screens' reads against the mock over the same data (every
 * receipt, payer and filter, not a few examples), and what only the server
 * can show of the public check (B3-1): its headers, limits, one answer for
 * every code that finds nothing, and no code in the log.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createMockServices } from "@/services/mock";
import type { PaymentListParams, Services } from "@/services/contracts";
import { SEED_NOW, SEED_TODAY } from "@/mocks/seed";
import { addDays } from "@/shared/dates";
import type { Payment } from "@/shared/schemas";
import { parityTargets } from "@/test/parity";
import type { Parity } from "@/test/parityTypes";
import { receiptToken } from "../src/services/payments/token";
import { RECEIPT_KEYS, type Fixture } from "./support/appFixture";

const make = parityTargets[0]![1];
type ServerParity = Parity & { fixture: Fixture; rawPool: { query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> } };

let h: ServerParity;
let mock: Services;
let who: "owner" | "accountant" | "financeAffairs" | "branchManager" = "owner";
beforeAll(async () => {
  h = (await make()) as ServerParity;
  mock = createMockServices({ getDb: () => h.seed.db, getActorId: () => h.seed.users[who], minDelay: 0, maxDelay: 0, now: () => new Date(SEED_NOW) });
});
afterAll(() => h.close());
const as = async (user: typeof who) => {
  who = user;
  await h.as(user);
};

/** The same moment, whatever zone it is written in. */
const at = (t: string | null) => (t === null ? null : new Date(t).toISOString());
/** The public code differs by design: the server derives its own, and the lists give none. */
const noCode = <T extends Payment>(p: T): T => ({
  ...p, verificationToken: null, updatedAt: "", createdAt: at(p.createdAt), approvedAt: at(p.approvedAt), cancelledAt: at(p.cancelledAt),
});

describe("the receipt reads, compared with the mock", () => {
  it("the list: every filter, the totals and the employees", async () => {
    const some = h.seed.db.payments.find((p) => p.number !== null)!;
    const all: PaymentListParams = { branchId: null, pageSize: 200 };
    const queries: PaymentListParams[] = [
      all,
      { ...all, branchId: h.seed.scenarios.branches.jeddah },
      { ...all, status: "approved" },
      { ...all, status: "cancelled" },
      { ...all, status: "refunded" },
      { ...all, status: "draft" },
      { ...all, method: "cash" },
      { ...all, method: "bank_transfer" },
      { ...all, method: "bankak_sdg" },
      { ...all, from: addDays(SEED_TODAY, -60), to: addDays(SEED_TODAY, -5) },
      { ...all, familyAccountId: some.familyAccountId },
      { ...all, receivedBy: some.approvedBy ?? "" },
      { ...all, search: some.number ?? "" },
      { ...all, search: "أحمد" },
      { ...all, search: "احمد" },
      { ...all, search: "لا أحد بهذا الاسم" },
    ];
    for (const user of ["owner", "branchManager"] as const) {
      await as(user);
      for (const q of queries) {
        const [server, expected] = [await h.services.finance.listPayments(q), await mock.finance.listPayments(q)];
        const byId = (r: typeof server) => r.items.map(noCode).sort((a, b) => a.id.localeCompare(b.id));
        expect(byId(server), JSON.stringify(q)).toEqual(byId(expected));
        expect({ ...server, items: null }, JSON.stringify(q)).toEqual({ ...expected, items: null });
      }
    }
  });

  it("the list is in order both ways, and its pages join into the whole without a repeat", async () => {
    await as("owner");
    const whole = await h.services.finance.listPayments({ branchId: null, pageSize: 200 });
    expect(whole.total).toBe(whole.items.length);
    const key = (p: (typeof whole.items)[number]) => p.receivedOn + (p.approvedAt ?? p.createdAt);
    expect(whole.items.map(key)).toEqual(whole.items.map(key).sort().reverse());
    const pages = [];
    for (let page = 1; page <= Math.ceil(whole.total / 40); page++)
      pages.push(...(await h.services.finance.listPayments({ branchId: null, page, pageSize: 40 })).items);
    expect(pages.map((p) => p.id)).toEqual(whole.items.map((p) => p.id));
    const numbers = (await h.services.finance.listPayments({ branchId: null, sortBy: "number", sortDir: "asc", status: "approved", pageSize: 200 })).items.map((p) => p.number ?? "");
    expect(numbers).toEqual([...numbers].sort((a, b) => a.localeCompare(b, "ar")));
  });

  it("the sheet's draft, for every payer in every branch the collector works in", async () => {
    await as("accountant");
    const { riyadh, jeddah } = h.seed.scenarios.branches;
    let compared = 0;
    for (const family of h.seed.db.familyAccounts.slice(0, 40))
      for (const branch of [riyadh, jeddah]) {
        const args = [family.id, h.seed.scenarios.currentYear, branch] as const;
        const expected = await mock.finance.getPaymentDraft(...args).catch((e: { code: string }) => e.code);
        const server = await h.services.finance.getPaymentDraft(...args).catch((e: { code: string }) => e.code);
        expect(server, family.id).toEqual(expected);
        if (typeof expected !== "string") compared += 1;
      }
    expect(compared).toBeGreaterThan(20);
  });

  it("every saved receipt: its frozen copy, what is held, left and allowed now", async () => {
    // The manager sees one branch's receipts and may not cancel.
    for (const user of ["owner", "financeAffairs", "branchManager"] as const) {
      await as(user);
      for (const p of h.seed.db.payments.filter((x) => x.receipt !== null).slice(0, 60)) {
        const expected = await mock.finance.getReceipt(p.id).catch((e: { code: string }) => e.code);
        const server = await h.services.finance.getReceipt(p.id).catch((e: { code: string }) => e.code);
        if (typeof expected === "string" || typeof server === "string") expect(server, p.id).toEqual(expected);
        else expect({ ...server, payment: noCode(server.payment), verifyPath: null }, p.number ?? "").toEqual({ ...expected, payment: noCode(expected.payment), verifyPath: null });
      }
    }
  });

  it("money given back is out of the totals and of what the receipt holds", async () => {
    await as("owner");
    // Refunds are written from B3-1's second half; here the same row is put on both sides.
    const paid = h.seed.db.payments.find((p) => p.status === "approved" && p.familyAccountId === h.seed.scenarios.families.threeKids)!;
    const before = await h.services.finance.getReceipt(paid.id);
    const refund = {
      id: crypto.randomUUID(), paymentId: paid.id, amountMinor: 700, currency: paid.currency, method: "cash" as const,
      reason: "سبب تجريبي", refundedOn: SEED_TODAY, createdAt: SEED_NOW, updatedAt: SEED_NOW, createdBy: h.seed.users.owner,
    };
    h.seed.db.paymentRefunds.push(refund);
    await h.rawPool.query(
      "insert into payment_refunds (id, payment_id, amount_minor, currency, method, reason, refunded_on, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8)",
      [refund.id, refund.paymentId, refund.amountMinor, refund.currency, refund.method, refund.reason, refund.refundedOn, refund.createdBy],
    );
    const params: PaymentListParams = { branchId: null, familyAccountId: paid.familyAccountId, pageSize: 200 };
    const [server, expected] = [await h.services.finance.listPayments(params), await mock.finance.listPayments(params)];
    expect(server.totals).toEqual(expected.totals);
    expect(server.items.find((p) => p.id === paid.id)?.refundedMinor).toBe(700);
    const after = await h.services.finance.getReceipt(paid.id);
    expect(after).toMatchObject({ refundedMinor: 700, heldMinor: before.heldMinor - 700 });
    expect(after.can.cancel).toBe(false);
    expect({ ...after, payment: null, verifyPath: null }).toEqual({ ...(await mock.finance.getReceipt(paid.id)), payment: null, verifyPath: null });
  });
});

describe("the public check on the server", () => {
  const keys = new Map([[1, RECEIPT_KEYS.slice("v1:".length)]]);
  let n = 0;
  let ip = "";
  beforeEach(() => {
    n += 1;
    ip = `203.0.113.${n}`;
  });
  const get = (code: string, from = ip) =>
    h.fixture.app.inject({ method: "GET", url: `/api/v1/public/receipts/${code}`, remoteAddress: from });
  const saved = () => h.seed.db.payments.find((p) => p.status === "approved" && p.number !== null)!;

  it("answers without a session or a cookie, with headers that keep it out of caches, searches and referrers", async () => {
    const res = await get(receiptToken(keys, saved().id));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ number: saved().number, status: "approved" });
    expect(Object.keys(res.json())).toHaveLength(6);
    expect(res.headers).toMatchObject({ "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" });
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("shows the receipt as it is today: a cancelled one says so", async () => {
    const cancelled = h.seed.db.payments.find((p) => p.status === "cancelled" && p.number !== null)!;
    expect((await get(receiptToken(keys, cancelled.id))).json()).toMatchObject({ status: "cancelled", number: cancelled.number });
  });

  it("gives one answer to every code that finds nothing", async () => {
    const token = receiptToken(keys, saved().id);
    const last = token.at(-1) === "A" ? "B" : "A";
    const answers = [];
    for (const code of [`1${"x".repeat(22)}`, token.slice(0, -1), `${token.slice(0, -1)}${last}`, `2${token.slice(1)}`, `${token}x`, "0", "%00", "..%2f..", "a%20b"])
      answers.push(await get(code));
    const shape = answers.map((r) => {
      // Everything but the request's own id.
      const error = { ...r.json().error, requestId: null };
      return { status: r.statusCode, error, headers: [r.headers["cache-control"], r.headers["x-robots-tag"], r.headers["referrer-policy"]] };
    });
    for (const s of shape) expect(s).toEqual(shape[0]);
    expect(shape[0]).toMatchObject({ status: 404, error: { code: "not_found" } });
  });

  it("20 a minute and 200 a day for one address; another address is not held back", async () => {
    const token = receiptToken(keys, saved().id);
    const start = h.fixture.clock.now;
    try {
      let ok = 0;
      for (let minute = 0; minute < 11; minute++) {
        for (let i = 0; i < 20; i++) if ((await get(token)).statusCode === 200) ok += 1;
        const over = await get(token);
        expect(over.statusCode).toBe(429);
        expect(Number(over.headers["retry-after"])).toBeGreaterThan(0);
        expect(over.headers["cache-control"]).toBe("no-store");
        if (minute === 0) expect((await get(token, "203.0.113.250")).statusCode).toBe(200);
        h.fixture.clock.now = new Date(h.fixture.clock.now.getTime() + 61_000);
      }
      // Refused tries count too, so the day ends a little before 200 answers.
      expect(ok).toBeLessThanOrEqual(200);
      expect(ok).toBeGreaterThan(180);
      h.fixture.clock.now = new Date(start.getTime() + 86_400_000 + 61_000);
      expect((await get(token)).statusCode).toBe(200);
    } finally {
      h.fixture.clock.now = start;
    }
  });

  it("2000 a minute for everyone together, whatever the number of addresses", async () => {
    const start = h.fixture.clock.now;
    h.fixture.clock.now = new Date(start.getTime() + 3 * 86_400_000);
    try {
      const codes: number[] = [];
      for (let a = 0; a < 100; a++)
        codes.push(...(await Promise.all(Array.from({ length: 20 }, () => get("0", `198.51.100.${a}`)))).map((r) => r.statusCode));
      expect(new Set(codes)).toEqual(new Set([404]));
      expect((await get("0", "198.51.100.200")).statusCode).toBe(429);
    } finally {
      h.fixture.clock.now = start;
    }
  });

  it("the server's log has the route and never the code", async () => {
    const token = receiptToken(keys, saved().id);
    await get(token);
    await get(`1${"q".repeat(22)}`);
    const log = h.fixture.logs.join("");
    expect(log).toContain("/api/v1/public/receipts/:token");
    expect(log).not.toContain(token);
    expect(log).not.toContain("q".repeat(22));
  });
});
