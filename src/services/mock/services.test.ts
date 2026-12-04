import { beforeEach, describe, expect, it } from "vitest";
import type { Id } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import {
  ADJUSTMENT_EXCEEDS_REMAINING,
  CHARGE_HAS_ALLOCATIONS,
  balanceOfCharge,
} from "@/shared/finance";
import { effectiveAllocations } from "@/mocks/ops/queries";
import { resetDb } from "@/mocks/db";
import { SEED_NOW, SEED_TODAY, type Seed } from "@/mocks/seed";
import type { MockDb } from "@/mocks/types";
import { createMockServices } from ".";

let seed: Seed;
let db: MockDb;
let actor: Id | null;

const make = (extra: { failRate?: number; now?: () => Date } = {}) =>
  createMockServices({
    getDb: () => db,
    getActorId: () => actor,
    minDelay: 0,
    maxDelay: 0,
    now: () => new Date(SEED_NOW),
    ...extra,
  });
let svc = make();

const as = (who: keyof Seed["users"]) => {
  actor = seed.users[who];
};

const expectCode = async (p: Promise<unknown>, code: AppError["code"]) => {
  await expect(p).rejects.toBeInstanceOf(AppError);
  await p.catch((e: AppError) => expect(e.code).toBe(code));
};

beforeEach(() => {
  seed = resetDb();
  db = seed.db;
  svc = make();
  as("owner");
});

const year = () => seed.scenarios.currentYear;
const allStudents = (branchId: Id | null = null) =>
  svc.students.list({ branchId, academicYearId: year(), pageSize: 200 });

describe("auth & scope", () => {
  it("rejects calls without a user", async () => {
    actor = null;
    await expectCode(svc.session.me(), "unauthenticated");
  });

  it("owner sees every branch and student", async () => {
    expect(await svc.school.listBranches()).toHaveLength(3);
    const res = await allStudents();
    expect(res.total).toBe(db.students.length);
  });

  it("branch manager sees only their branch", async () => {
    as("branchManager");
    const branches = await svc.school.listBranches();
    expect(branches.map((b) => b.id)).toEqual([seed.scenarios.branches.riyadh]);
    const res = await allStudents();
    expect(
      res.items.every((s) => s.branchId === seed.scenarios.branches.riyadh),
    ).toBe(true);
    // Asking for another branch explicitly returns nothing rather than leaking.
    expect((await allStudents(seed.scenarios.branches.jeddah)).total).toBe(0);
  });

  it("accountant with two branch rows sees both but not the third", async () => {
    as("accountant");
    const ids = (await svc.school.listBranches()).map((b) => b.id).sort();
    expect(ids).toEqual(
      [seed.scenarios.branches.riyadh, seed.scenarios.branches.jeddah].sort(),
    );
    const payments = await svc.finance.listPayments({
      branchId: null,
      pageSize: 200,
    });
    expect(
      payments.items.some(
        (p) => p.branchId === seed.scenarios.branches.international,
      ),
    ).toBe(false);
  });

  it("teacher sees only students of assigned sections", async () => {
    as("teacher");
    const sectionIds = new Set(
      db.userRoles
        .filter((r) => r.userId === seed.users.teacher)
        .map((r) => r.scopeId),
    );
    const res = await allStudents();
    expect(res.total).toBeGreaterThan(0);
    expect(res.items.every((s) => sectionIds.has(s.sectionId))).toBe(true);
  });

  it("forbids what the role cannot do", async () => {
    as("teacher");
    await expectCode(svc.finance.listPayments({ branchId: null }), "forbidden");
    as("studentAffairs");
    await expectCode(
      svc.students.get(seed.scenarios.overdueStudent),
      "forbidden",
    );
  });

  it("me() returns grants with scopes", async () => {
    as("accountant");
    const me = await svc.session.me();
    expect(
      me.grants.filter(
        (g) => g.resource === "payments" && g.action === "cancel",
      ),
    ).toHaveLength(2);
  });
});

describe("paging, search, sort", () => {
  it("paginates server side", async () => {
    const p1 = await svc.students.list({
      branchId: null,
      academicYearId: year(),
      page: 1,
      pageSize: 25,
    });
    const p2 = await svc.students.list({
      branchId: null,
      academicYearId: year(),
      page: 2,
      pageSize: 25,
    });
    expect(p1.items).toHaveLength(25);
    expect(p1.total).toBe(p2.total);
    expect(p1.items[0]?.id).not.toBe(p2.items[0]?.id);
  });

  it("searches Arabic text regardless of hamza forms", async () => {
    const someone = db.students.find((s) => s.fullName.includes("أ"));
    if (!someone) return;
    const query = someone.fullName.replace(/أ/g, "ا").split(" ")[0] ?? "";
    const res = await svc.students.list({
      branchId: null,
      academicYearId: year(),
      search: query,
      pageSize: 200,
    });
    expect(res.items.some((s) => s.id === someone.id)).toBe(true);
  });

  it("filters by standing and sorts", async () => {
    const res = await svc.students.list({
      branchId: null,
      academicYearId: year(),
      standing: "overdue",
      sortBy: "studentNumber",
      sortDir: "desc",
      pageSize: 200,
    });
    expect(res.items.some((s) => s.id === seed.scenarios.overdueStudent)).toBe(
      true,
    );
    const numbers = res.items.map((s) => s.studentNumber);
    expect(numbers).toEqual([...numbers].sort().reverse());
  });
});

describe("payments", () => {
  const studentWithDue = () => {
    const sid = seed.scenarios.partialPaymentStudent;
    const box = db.cashboxes.find(
      (c) => c.branchId === seed.scenarios.branches.riyadh,
    );
    if (!box) throw new Error("no cashbox");
    return { sid, box };
  };
  const cashBalance = async (cashboxId: Id) =>
    (await svc.cash.listCashboxes({ branchId: null })).find(
      (c) => c.id === cashboxId,
    )?.balance.amountMinor;

  it("is idempotent on idempotencyKey", async () => {
    as("accountant");
    const { sid, box } = studentWithDue();
    const input = {
      idempotencyKey: crypto.randomUUID(),
      studentId: sid,
      cashboxId: box.id,
      currency: "SAR",
      receivedOn: SEED_TODAY,
      notes: null,
      lines: [
        {
          method: "cash" as const,
          currency: "SAR",
          amountMinor: 10000,
          reference: null,
        },
      ],
      approve: true,
    };
    const before = db.payments.length;
    const a = await svc.finance.createPayment(input);
    const b = await svc.finance.createPayment(input);
    expect(b.id).toBe(a.id);
    expect(b.number).toBe(a.number);
    expect(db.payments.length).toBe(before + 1);
  });

  it("numbers only on approval, never reuses numbers, keeps the number on cancel", async () => {
    as("accountant");
    const { sid, box } = studentWithDue();
    const mk = (approve: boolean) =>
      svc.finance.createPayment({
        idempotencyKey: crypto.randomUUID(),
        studentId: sid,
        cashboxId: box.id,
        currency: "SAR",
        receivedOn: SEED_TODAY,
        notes: null,
        lines: [
          {
            method: "cash",
            currency: "SAR",
            amountMinor: 1000,
            reference: null,
          },
        ],
        approve,
      });
    const seq = db.paymentSequences[seed.scenarios.branches.riyadh] ?? 0;
    const draft = await mk(false);
    expect(draft.number).toBeNull();
    await mk(false); // abandoned draft: must not consume a number
    const approved = await svc.finance.approvePayment(draft.id);
    expect(approved.number).toBe(
      `RCPT-RYD-${String(seq + 1).padStart(6, "0")}`,
    );
    const cancelled = await svc.finance.cancelPayment(approved.id, {
      reason: "اختبار الإلغاء",
    });
    expect(cancelled.number).toBe(approved.number);
    const next = await mk(true);
    expect(next.number).toBe(`RCPT-RYD-${String(seq + 2).padStart(6, "0")}`);
  });

  it("cancelling restores the student and cashbox balances without deleting rows", async () => {
    as("accountant");
    const { sid, box } = studentWithDue();
    const accountBefore = await svc.finance.getStudentAccount(sid);
    const cashBefore = await cashBalance(box.id);
    const p = await svc.finance.createPayment({
      idempotencyKey: crypto.randomUUID(),
      studentId: sid,
      cashboxId: box.id,
      currency: "SAR",
      receivedOn: SEED_TODAY,
      notes: null,
      lines: [
        {
          method: "cash",
          currency: "SAR",
          amountMinor: 25000,
          reference: null,
        },
      ],
      approve: true,
    });
    const paid = await svc.finance.getStudentAccount(sid);
    expect(paid.summaries[0]?.paidMinor).toBe(
      (accountBefore.summaries[0]?.paidMinor ?? 0) + 25000,
    );
    expect(await cashBalance(box.id)).toBe((cashBefore ?? 0) + 25000);

    const rowsBefore = db.paymentAllocations.filter(
      (a) => a.paymentId === p.id,
    ).length;
    await svc.finance.cancelPayment(p.id, { reason: "إدخال خاطئ" });

    const after = await svc.finance.getStudentAccount(sid);
    expect(after.summaries).toEqual(accountBefore.summaries);
    expect(await cashBalance(box.id)).toBe(cashBefore);
    const allocs = db.paymentAllocations.filter((a) => a.paymentId === p.id);
    expect(allocs.length).toBe(rowsBefore * 2);
    expect(allocs.filter((a) => a.reversesAllocationId !== null)).toHaveLength(
      rowsBefore,
    );
    expect(db.payments.find((x) => x.id === p.id)?.cancelReason).toBe(
      "إدخال خاطئ",
    );
  });

  it("rejects paying more than is owed", async () => {
    as("accountant");
    const sid = seed.scenarios.fullyPaidStudent;
    const box = db.cashboxes.find(
      (c) => c.branchId === seed.scenarios.branches.riyadh,
    );
    await expectCode(
      svc.finance.createPayment({
        idempotencyKey: crypto.randomUUID(),
        studentId: sid,
        cashboxId: box?.id ?? "",
        currency: "SAR",
        receivedOn: SEED_TODAY,
        notes: null,
        lines: [
          {
            method: "cash",
            currency: "SAR",
            amountMinor: 100,
            reference: null,
          },
        ],
        approve: true,
      }),
      "validation",
    );
  });

  it("branch manager cannot record payments", async () => {
    as("branchManager");
    const { sid, box } = studentWithDue();
    await expectCode(
      svc.finance.createPayment({
        idempotencyKey: crypto.randomUUID(),
        studentId: sid,
        cashboxId: box.id,
        currency: "SAR",
        receivedOn: SEED_TODAY,
        notes: null,
        lines: [
          {
            method: "cash",
            currency: "SAR",
            amountMinor: 100,
            reference: null,
          },
        ],
        approve: true,
      }),
      "forbidden",
    );
  });
});

describe("charges: no credit balance (DEC-010)", () => {
  const live = () => effectiveAllocations(db);
  const paidOn = (chargeId: Id) =>
    live()
      .filter((a) => a.chargeId === chargeId)
      .reduce((s, a) => s + a.amountMinor, 0);
  /** A charge of the fully paid student that has money allocated to it. */
  const paidCharge = () => {
    const c = db.studentCharges.find(
      (x) =>
        x.studentId === seed.scenarios.fullyPaidStudent &&
        x.lifecycle === "active" &&
        paidOn(x.id) > 0,
    );
    if (!c) throw new Error("no paid charge in seed");
    return c;
  };
  const expectRejected = async (
    p: Promise<unknown>,
    code: AppError["code"],
    message: string,
  ) => {
    const err: unknown = await p.then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe(code);
    expect((err as AppError).message).toBe(message);
  };

  it("every seeded charge satisfies the invariant", () => {
    for (const c of db.studentCharges) {
      expect(() =>
        balanceOfCharge(
          c,
          db.chargeAdjustments.filter((a) => a.chargeId === c.id),
          live().filter((a) => a.chargeId === c.id),
        ),
      ).not.toThrow();
    }
  });

  it("rejects a discount that would leave paid above net", async () => {
    as("accountant");
    const c = paidCharge();
    const before = db.chargeAdjustments.length;
    await expectRejected(
      svc.finance.addChargeAdjustment({
        chargeId: c.id,
        kind: "manual",
        amountMinor: -100,
        reason: "خصم بعد السداد",
      }),
      "validation",
      ADJUSTMENT_EXCEEDS_REMAINING,
    );
    expect(db.chargeAdjustments.length).toBe(before);
    // The account still computes: nothing was hidden.
    await expect(
      svc.finance.getStudentAccount(seed.scenarios.fullyPaidStudent),
    ).resolves.toBeDefined();
  });

  it("accepts a discount within the remaining amount and audits it", async () => {
    as("accountant");
    const sid = seed.scenarios.partialPaymentStudent;
    const before = await svc.finance.getStudentAccount(sid);
    const open = before.charges.find((x) => x.balance.amountMinor > 100);
    if (!open) throw new Error("no open charge");
    const audits = db.auditLogs.length;
    await svc.finance.addChargeAdjustment({
      chargeId: open.charge.id,
      kind: "manual",
      amountMinor: -100,
      reason: "خصم استثنائي",
    });
    const after = await svc.finance.getStudentAccount(sid);
    expect(after.summaries[0]?.remainingMinor).toBe(
      (before.summaries[0]?.remainingMinor ?? 0) - 100,
    );
    expect(db.auditLogs.at(-1)?.action).toBe("charge.adjust");
    expect(db.auditLogs.length).toBe(audits + 1);
  });

  it("refuses to cancel a charge with effective allocations until the receipt is cancelled", async () => {
    as("accountant");
    const c = paidCharge();
    await expectRejected(
      svc.finance.cancelCharge(c.id, { reason: "إلغاء تجريبي" }),
      "conflict",
      CHARGE_HAS_ALLOCATIONS,
    );
    expect(db.studentCharges.find((x) => x.id === c.id)?.lifecycle).toBe(
      "active",
    );

    const paymentIds = new Set(
      live()
        .filter((a) => a.chargeId === c.id)
        .map((a) => a.paymentId),
    );
    for (const id of paymentIds) {
      await svc.finance.cancelPayment(id, { reason: "إدخال خاطئ" });
    }
    const cancelled = await svc.finance.cancelCharge(c.id, {
      reason: "إلغاء بعد إلغاء السند",
    });
    expect(cancelled.lifecycle).toBe("cancelled");
    expect(cancelled.cancelledBy).toBe(seed.users.accountant);
    expect(db.auditLogs.at(-1)?.action).toBe("charge.cancel");
  });

  it("branch manager cannot adjust or cancel charges", async () => {
    as("branchManager");
    const c = paidCharge();
    await expectCode(
      svc.finance.addChargeAdjustment({
        chargeId: c.id,
        kind: "late_fee",
        amountMinor: 500,
        reason: "غرامة",
      }),
      "forbidden",
    );
    await expectCode(
      svc.finance.cancelCharge(c.id, { reason: "إلغاء" }),
      "forbidden",
    );
  });
});

describe("today follows the school/branch timezone (DEC-011)", () => {
  // 22:30 UTC on 4 Dec: already 5 Dec in Riyadh, still 4 Dec in New York.
  const late = () => new Date("2026-12-04T22:30:00Z");
  const branchStudent = (branchId: Id) => {
    const e = db.enrollments.find(
      (x) =>
        x.branchId === branchId &&
        x.academicYearId === year() &&
        x.status === "active",
    );
    if (!e) throw new Error("no student");
    return e.studentId;
  };

  it("uses the school zone, not UTC or the machine's date", async () => {
    svc = make({ now: late });
    const sid = branchStudent(seed.scenarios.branches.riyadh);
    expect((await svc.finance.getStudentAccount(sid)).asOf).toBe("2026-12-05");
  });

  it("a branch zone overrides the school's", async () => {
    const intl = db.branches.find(
      (b) => b.id === seed.scenarios.branches.international,
    );
    if (!intl) throw new Error("no branch");
    intl.timezone = "America/New_York";
    svc = make({ now: late });
    const sid = branchStudent(intl.id);
    expect((await svc.finance.getStudentAccount(sid)).asOf).toBe("2026-12-04");
    const ryd = branchStudent(seed.scenarios.branches.riyadh);
    expect((await svc.finance.getStudentAccount(ryd)).asOf).toBe("2026-12-05");
  });
});

describe("mutations write audit rows", () => {
  it("register and update a student", async () => {
    as("studentAffairs");
    const section = db.sections.find(
      (s) =>
        s.branchId === seed.scenarios.branches.jeddah &&
        s.academicYearId === year(),
    );
    if (!section) throw new Error("no section");
    const before = db.auditLogs.length;
    const st = await svc.students.register({
      student: {
        fullName: "ليان محمد الحربي",
        gender: "female",
        birthDate: "2020-03-14",
        phone: null,
        photoUrl: null,
        notes: null,
      },
      guardian: {
        mode: "new",
        data: {
          fullName: "محمد سعد الحربي",
          phone: "0500000001",
          altPhone: null,
          email: null,
          address: null,
          preferredContact: "whatsapp",
        },
      },
      relation: "father",
      isPayer: true,
      placement: {
        academicYearId: year(),
        sectionId: section.id,
        startDate: SEED_TODAY,
      },
    });
    expect(st.studentNumber).toMatch(/^S-\d{5}$/);
    expect(db.studentCharges.some((c) => c.studentId === st.id)).toBe(true);
    await svc.students.update(st.id, { notes: "حساسية من الفول السوداني" });
    const logs = db.auditLogs.slice(before).map((l) => l.action);
    expect(logs).toEqual(["student.register", "student.update"]);
  });

  it("flags a duplicate guardian phone", async () => {
    as("studentAffairs");
    const existing = db.guardians[0];
    const section = db.sections.find(
      (s) =>
        s.branchId === seed.scenarios.branches.jeddah &&
        s.academicYearId === year(),
    );
    await expectCode(
      svc.students.register({
        student: {
          fullName: "طالب تجريبي",
          gender: "male",
          birthDate: "2020-01-01",
          phone: null,
          photoUrl: null,
          notes: null,
        },
        guardian: {
          mode: "new",
          data: {
            fullName: "ولي أمر",
            phone: existing?.phone ?? "",
            altPhone: null,
            email: null,
            address: null,
            preferredContact: "phone",
          },
        },
        relation: "father",
        isPayer: true,
        placement: {
          academicYearId: year(),
          sectionId: section?.id ?? "",
          startDate: SEED_TODAY,
        },
      }),
      "conflict",
    );
  });

  it("saving attendance twice requires an edit reason", async () => {
    as("teacher");
    const sectionId =
      db.userRoles.find((r) => r.userId === seed.users.teacher)?.scopeId ?? "";
    const sheet = await svc.attendance.getSheet(sectionId, "2026-12-06");
    const records = sheet.rows.map((r) => ({
      enrollmentId: r.enrollmentId,
      status: "present" as const,
      note: null,
    }));
    await svc.attendance.save({
      sectionId,
      date: "2026-12-06",
      period: 0,
      records,
      editReason: null,
    });
    await expectCode(
      svc.attendance.save({
        sectionId,
        date: "2026-12-06",
        period: 0,
        records,
        editReason: null,
      }),
      "validation",
    );
    await svc.attendance.save({
      sectionId,
      date: "2026-12-06",
      period: 0,
      records,
      editReason: "تصحيح",
    });
    expect(
      db.attendanceSessions.filter(
        (s) => s.sectionId === sectionId && s.date === "2026-12-06",
      ),
    ).toHaveLength(1);
  });
});

describe("network simulation", () => {
  it("fails before touching data", async () => {
    svc = make({ failRate: 1 });
    as("accountant");
    const before = db.payments.length;
    const box = db.cashboxes.find(
      (c) => c.branchId === seed.scenarios.branches.riyadh,
    );
    await expectCode(
      svc.finance.createPayment({
        idempotencyKey: crypto.randomUUID(),
        studentId: seed.scenarios.partialPaymentStudent,
        cashboxId: box?.id ?? "",
        currency: "SAR",
        receivedOn: SEED_TODAY,
        notes: null,
        lines: [
          {
            method: "cash",
            currency: "SAR",
            amountMinor: 100,
            reference: null,
          },
        ],
        approve: true,
      }),
      "network",
    );
    expect(db.payments.length).toBe(before);
  });

  it("returns copies, not live rows", async () => {
    const res = await allStudents();
    const first = res.items[0];
    if (first) first.fullName = "تعديل محلي";
    expect(db.students.some((s) => s.fullName === "تعديل محلي")).toBe(false);
  });
});

describe("dashboard", () => {
  it("keeps money per currency for the owner", async () => {
    const d = await svc.dashboard.summary({
      branchId: null,
      academicYearId: year(),
    });
    expect(d.collections.map((c) => c.currency).sort()).toEqual(["SAR", "USD"]);
    expect(d.activeStudents).toBeGreaterThan(100);
  });

  it("hides money and audit from a teacher", async () => {
    as("teacher");
    const d = await svc.dashboard.summary({
      branchId: null,
      academicYearId: year(),
    });
    expect(d.collections).toEqual([]);
    expect(d.recentActivity).toEqual([]);
  });
});
