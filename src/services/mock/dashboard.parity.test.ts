/** The figures of «الرئيسية» (DEC-051) on the mock and on the real server. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { moneyFigures } from "@/shared/dashboard";
import { AppError } from "@/shared/errors";
import { reportPeriod } from "@/shared/reports";
import { SEED_TODAY } from "@/mocks/seed";
import { dueFacts, ledgerOfBranches, reportBranches } from "@/mocks/ops/reports";
import { categoryOfExpense } from "@/mocks/ops/cash";
import { parityTargets, type Parity } from "@/test/parity";

const code = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => (e instanceof AppError ? e.code : e),
  );

describe.each(parityTargets)("dashboard (%s)", (_kind, make) => {
  let h: Parity;
  beforeEach(async () => {
    h = await make();
    await h.as("owner");
  });
  afterEach(() => h.close());

  const api = () => h.services.dashboard;
  const ryd = () => h.seed.scenarios.branches.riyadh;
  const yearId = () => h.seed.db.academicYears.find((y) => y.isCurrent)!.id;

  /** What the figures should be, from the rows both sides were loaded with. */
  const expected = (branchId: string | null) => {
    const { db } = h.seed;
    const branches = reportBranches(db, branchId, () => true);
    const category = categoryOfExpense(db);
    return moneyFigures({
      today: SEED_TODAY,
      currencies: [...new Set(branches.map((b) => b.currency))].sort(),
      facts: ledgerOfBranches(db, branches).map((m) => ({
        ...m,
        category: m.sourceType === "expense" && m.sourceId ? category(m.sourceId) : null,
      })),
      due: dueFacts(db, reportPeriod("month", SEED_TODAY), SEED_TODAY, branches),
    });
  };

  it("shows the money of every branch, one block per currency", async () => {
    const m = await api().money({ branchId: null });
    expect(m).toMatchObject({ today: SEED_TODAY, month: SEED_TODAY.slice(0, 7) });
    expect(m.currencies.map((c) => c.currency)).toEqual(["SAR", "USD"]);
    expect(m.currencies).toEqual(expected(null));
    expect(m.currencies[0]?.arrearsMinor).toBeGreaterThan(0);
  });

  it("shows a branch manager their branch alone", async () => {
    await h.as("branchManager");
    const m = await api().money({ branchId: null });
    // The zone of «all branches» is the school's, and so is Riyadh's.
    expect(m.currencies).toEqual(expected(ryd()));
  });

  it("counts the students, their grades and their months", async () => {
    const s = await api().students({ branchId: ryd(), academicYearId: yearId() });
    const own = h.seed.db.enrollments.filter((e) => e.branchId === ryd() && e.academicYearId === yearId());
    const active = own.filter((e) => e.status === "active");
    expect(s.active).toBe(active.length);
    expect(s.boys + s.girls).toBe(s.active);
    expect(s.withdrawn).toBe(new Set(own.filter((e) => e.status === "withdrawn").map((e) => e.studentId)).size);
    expect(s.byGrade.reduce((n, g) => n + g.boys + g.girls, 0)).toBe(s.active);
    expect(s.byMonth.at(-1)).toEqual({ month: SEED_TODAY.slice(0, 7), count: s.active });
    const order = h.seed.db.grades.map((g) => g.id);
    expect(s.byGrade.map((g) => order.indexOf(g.gradeId))).toEqual(
      s.byGrade.map((g) => order.indexOf(g.gradeId)).sort((a, b) => a - b),
    );
    const before = new Set(h.seed.db.enrollments.filter((e) => e.academicYearId !== yearId()).map((e) => e.studentId));
    expect(s.fresh).toBe(active.filter((e) => !before.has(e.studentId)).length);
  });

  it("counts a teacher's own sections", async () => {
    await h.as("teacher");
    const mine = new Set(h.seed.db.userRoles.filter((r) => r.userId === h.seed.users.teacher).map((r) => r.scopeId));
    const s = await api().students({ branchId: null, academicYearId: yearId() });
    expect(s.sections).toBe(mine.size);
    expect(s.active).toBe(h.seed.db.enrollments.filter((e) => mine.has(e.sectionId) && e.status === "active").length);
  });

  it("lists cancellations for the owner, and the whole log for a manager", async () => {
    const box = h.seed.db.payments.find((p) => p.branchId === ryd() && p.status === "approved")!;
    await h.services.finance.cancelPayment(box.id, { reason: "سُجّل مرتين" }, crypto.randomUUID());
    const mine = await api().activity({ branchId: null });
    expect(mine.kind).toBe("oversight");
    expect(mine.items[0]).toMatchObject({
      entityType: "payment",
      entityId: box.id,
      reason: "سُجّل مرتين",
      actorName: h.seed.db.users.find((u) => u.id === h.seed.users.owner)?.fullName,
    });
    expect(mine.items[0]?.action).toMatch(/^payment\.cancel/);
    await h.as("branchManager");
    const all = await api().activity({ branchId: null });
    expect(all.kind).toBe("all");
    expect(all.items[0]?.entityId).toBe(box.id);
  });

  it("gives each only what their work needs", async () => {
    await h.as("studentAffairs");
    expect(await code(api().money({ branchId: null }))).toBe("forbidden");
    expect(await code(api().activity({ branchId: null }))).toBe("forbidden");
    await h.as("financeAffairs");
    expect((await api().money({ branchId: null })).currencies.length).toBeGreaterThan(0);
    expect(await code(api().activity({ branchId: null }))).toBe("forbidden");
  });

  it("money needs the fees module; the students do not", async () => {
    const off = await make({ modules: ["core"] });
    try {
      await off.as("owner");
      expect(await code(off.services.dashboard.money({ branchId: null }))).toBe("module_disabled");
      expect((await off.services.dashboard.students({ branchId: null, academicYearId: yearId() })).active).toBeGreaterThan(0);
    } finally {
      await off.close();
    }
  });
});
