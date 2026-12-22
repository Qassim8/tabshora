/**
 * Transfer, withdrawal and re-enrollment (§4.3, §5.3), run on the mock (root
 * `npm test`) and on the real server (`npm run server:test`) through the
 * parity harness. The server's own atomicity and race tests are in
 * server/test/lifecycle-server.test.ts.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { Charge, ChargeAdjustment, Enrollment, Id, Section, Student } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { genderPlacementProblem } from "@/shared/placement";
import { armFault } from "@/mocks/faults";
import { SEED_TODAY } from "@/mocks/seed";
import { parityTargets, type Parity, type ParityOptions } from "@/test/parity";

const codeOf = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  );
  expect(e).toBeInstanceOf(AppError);
  return (e as AppError).code;
};

describe.each(parityTargets)("transfer, withdrawal and re-enrollment (%s)", (kind, make) => {
  let h: Parity;
  const svc = () => h.services;
  const seed = () => h.seed;
  const db = () => h.seed.db;
  const year = () => seed().scenarios.currentYear;
  const later = (task: string, name: string, fn: () => Promise<void>) =>
    (kind === "http" ? it.skip : it)(`${name} [http after ${task}]`, fn);
  const mockOnly = (name: string, fn: () => Promise<void>) =>
    (kind === "mock" ? it : it.skip)(`${name} [mock only: fault injection]`, fn);

  const start = async (options?: ParityOptions) => {
    h = await make(options);
    await h.as("owner");
  };
  afterEach(async () => {
    armFault(null);
    await h.close();
  });

  const enrollmentsOf = (studentId: Id) => h.probe.rows<Enrollment>("enrollments", { studentId });
  const openOf = async (studentId: Id) =>
    (await enrollmentsOf(studentId)).find((e) => e.academicYearId === year() && e.status === "active");
  const mustOpen = async (studentId: Id) => {
    const e = await openOf(studentId);
    if (!e) throw new Error("no enrollment");
    return e;
  };

  /** Another section in the branch the student may join (gender rule kept). */
  const targetFor = async (studentId: Id, branchId: Id): Promise<Section> => {
    const student = db().students.find((s) => s.id === studentId);
    const branch = db().branches.find((b) => b.id === branchId);
    const current = await openOf(studentId);
    const s = db().sections.find(
      (x) =>
        x.branchId === branchId &&
        x.academicYearId === year() &&
        x.archivedAt === null &&
        x.id !== current?.sectionId &&
        student !== undefined &&
        branch !== undefined &&
        genderPlacementProblem(student.gender, x, branch.genderPolicy) === null,
    );
    if (!s) throw new Error("no target section");
    return s;
  };

  const chargesOf = (enrollmentId: Id) => h.probe.rows<Charge>("charges", { enrollmentId });
  const adjustmentsOf = async (enrollmentId: Id) => {
    const ids = new Set((await chargesOf(enrollmentId)).map((c) => c.id));
    return (await h.probe.rows<ChargeAdjustment>("chargeAdjustments")).filter((a) => ids.has(a.chargeId));
  };
  /** Paid money exists only on the mock until B3. */
  const paidOn = async (chargeId: Id) => {
    if (kind === "http") return 0;
    const live = new Set(db().payments.filter((p) => p.status === "approved").map((p) => p.id));
    return db()
      .paymentAllocations.filter((a) => a.chargeId === chargeId && live.has(a.paymentId))
      .reduce((s, a) => s + a.amountMinor, 0);
  };
  const childRemaining = async (enrollmentId: Id) => {
    let total = 0;
    const adjustments = await adjustmentsOf(enrollmentId);
    for (const c of await chargesOf(enrollmentId)) {
      if (c.lifecycle !== "active") continue;
      const net = c.amountMinor + adjustments.filter((a) => a.chargeId === c.id).reduce((t, a) => t + a.amountMinor, 0);
      total += net - (await paidOn(c.id));
    }
    return total;
  };

  const preview = (studentId: Id, kindOf: "transfer" | "withdraw", targetBranchId: Id | null = null) =>
    svc().enrollments.previewSettlement({ studentId, academicYearId: year(), kind: kindOf, date: SEED_TODAY, targetBranchId });
  const transfer = (studentId: Id, toSectionId: Id, over: { date?: string; reason?: string } = {}) =>
    svc().enrollments.transfer(studentId, year(), { toSectionId, date: SEED_TODAY, reason: "طلب ولي الأمر", ...over });
  const withdraw = (studentId: Id) =>
    svc().enrollments.withdraw(studentId, year(), { date: SEED_TODAY, reasonCode: "relocation", reasonText: "" });

  describe("transfer", () => {
    it("keeps the previous enrollment's history (§19) and opens a new one", async () => {
      await start();
      const id = seed().scenarios.overdueStudent;
      const old = await mustOpen(id);
      const to = await targetFor(id, seed().scenarios.branches.jeddah);
      const p = await preview(id, "transfer", to.branchId);
      // The child's share of the family account; nothing to choose any more.
      const [payer] = (await h.probe.rows<{ guardianId: Id; isPayer: boolean }>("studentGuardians", { studentId: id })).filter((l) => l.isPayer);
      const [family] = await h.probe.rows<{ id: Id }>("familyAccounts", { guardianId: payer?.guardianId });
      expect(p.familyAccountId).toBe(family?.id);
      expect(p.shares.length).toBeGreaterThan(0);
      const chargesBefore = await chargesOf(old.id);
      const adjustmentsBefore = await adjustmentsOf(old.id);

      const opened = await transfer(id, to.id);

      const closed = (await enrollmentsOf(id)).find((e) => e.id === old.id);
      expect(closed).toMatchObject({
        status: "transferred",
        endDate: "2026-12-03",
        endReason: "طلب ولي الأمر",
        sectionId: old.sectionId,
        branchId: old.branchId,
        startDate: old.startDate,
      });
      expect(opened).toMatchObject({ status: "active", branchId: to.branchId, sectionId: to.id, startDate: SEED_TODAY });
      const detail = await svc().students.get(id);
      expect(detail.enrollments.slice(0, 2).map((e) => e.id)).toEqual([opened.id, old.id]);

      // The old charges stay as they are, on the family account (DEC-024).
      expect(await chargesOf(old.id)).toEqual(chargesBefore);
      expect(await adjustmentsOf(old.id)).toEqual(adjustmentsBefore);
      expect(await chargesOf(opened.id)).toHaveLength(0);

      const audit = await h.probe.rows<{ reason: string }>("auditLogs", { action: "enrollment.transfer", entityId: old.id });
      expect(audit).toHaveLength(1);
      expect(audit[0]?.reason).toBe("طلب ولي الأمر");
    });

    it("moves between sections of the same branch", async () => {
      await start();
      const id = seed().scenarios.overdueStudent;
      const old = await mustOpen(id);
      const to = await targetFor(id, old.branchId);
      const opened = await transfer(id, to.id, { reason: "توزيع الشعب" });
      expect(opened.branchId).toBe(old.branchId);
      expect((await enrollmentsOf(id)).find((e) => e.id === old.id)?.status).toBe("transferred");
      expect((await chargesOf(old.id)).filter((c) => c.lifecycle === "cancelled")).toHaveLength(0);
    });

    it("warns about a different currency and does not convert old dues", async () => {
      await start();
      const id = seed().scenarios.overdueStudent;
      const to = await targetFor(id, seed().scenarios.branches.international);
      const p = await preview(id, "transfer", to.branchId);
      expect(p.targetCurrency).not.toBeNull();
      expect(p.targetCurrency).not.toBe(p.sourceCurrency);
      expect(p.charges.every((c) => c.currency === p.sourceCurrency)).toBe(true);
    });

    it("refuses a date before the enrollment or after today, and the same section", async () => {
      await start();
      const id = seed().scenarios.overdueStudent;
      const old = await mustOpen(id);
      const to = await targetFor(id, old.branchId);
      expect(await codeOf(transfer(id, to.id, { date: old.startDate }))).toBe("validation");
      expect(await codeOf(transfer(id, to.id, { date: "2026-12-05" }))).toBe("validation");
      expect(await codeOf(transfer(id, old.sectionId))).toBe("validation");
      expect((await openOf(id))?.id).toBe(old.id);
    });

    it("a branch-restricted user cannot transfer to a branch outside their permission", async () => {
      await start();
      await h.as("branchManager");
      const id = seed().scenarios.overdueStudent; // Riyadh
      const to = await targetFor(id, seed().scenarios.branches.jeddah);
      const before = await enrollmentsOf(id);
      expect(await codeOf(transfer(id, to.id))).toBe("forbidden");
      expect(await enrollmentsOf(id)).toEqual(before);
    });

    it("a user without fees:cancel can still transfer; the charges stay", async () => {
      await start();
      await h.as("branchManager");
      const id = seed().scenarios.overdueStudent;
      const old = await mustOpen(id);
      const to = await targetFor(id, old.branchId);
      const before = await chargesOf(old.id);
      await transfer(id, to.id, { reason: "توزيع الشعب" });
      expect((await openOf(id))?.sectionId).toBe(to.id);
      expect(await chargesOf(old.id)).toEqual(before);
    });

    mockOnly("is atomic: a failure after closing leaves the old enrollment open", async () => {
      await start();
      const id = seed().scenarios.overdueStudent;
      const old = await mustOpen(id);
      const to = await targetFor(id, seed().scenarios.branches.jeddah);
      const enrollments = await h.probe.rows("enrollments");
      const audits = (await h.probe.rows("auditLogs")).length;
      armFault("transfer.afterClose");
      await expect(transfer(id, to.id)).rejects.toBeInstanceOf(AppError);
      expect(await h.probe.rows("enrollments")).toEqual(enrollments);
      expect(await h.probe.rows("auditLogs")).toHaveLength(audits);
      expect((await openOf(id))?.id).toBe(old.id);
    });
  });

  describe("withdrawal", () => {
    it("keep_full: the remaining stays family debt", async () => {
      await start();
      await h.arrange.financePolicy({ withdrawalPolicy: "keep_full" });
      const id = seed().scenarios.overdueStudent;
      const enr = await mustOpen(id);
      const p = await preview(id, "withdraw");
      expect(p.withdrawalPolicy).toBe("keep_full");
      expect(p.waiver).toEqual([]);
      const share = p.shares.reduce((s, x) => s + x.remainingMinor, 0);
      expect(share).toBeGreaterThan(0);
      const adjustments = (await h.probe.rows("chargeAdjustments")).length;

      await withdraw(id);

      expect((await enrollmentsOf(id)).find((e) => e.id === enr.id)).toMatchObject({
        status: "withdrawn",
        endDate: SEED_TODAY,
        endReason: "انتقال الأسرة إلى مدينة أخرى",
      });
      expect((await h.probe.rows<Student>("students", { id }))[0]?.status).toBe("withdrawn");
      expect(await h.probe.rows("chargeAdjustments")).toHaveLength(adjustments);
      expect(await childRemaining(enr.id)).toBe(share);
      const audit = await h.probe.rows<{ action: string; after: Record<string, unknown> }>("auditLogs", { entityId: enr.id });
      expect(audit.at(-1)?.action).toBe("enrollment.withdraw");
      expect(audit.at(-1)?.after).toMatchObject({ withdrawalPolicy: "keep_full", waived: [] });
    });

    it("waive_unpaid: an automatic waiver clears the child's remaining", async () => {
      await start();
      await h.arrange.financePolicy({ withdrawalPolicy: "waive_unpaid" });
      const id = seed().scenarios.overdueStudent;
      const enr = await mustOpen(id);
      const p = await preview(id, "withdraw");
      expect(p.canWaive).toBe(true);
      const share = p.shares.reduce((s, x) => s + x.remainingMinor, 0);
      expect(p.waiver.reduce((s, w) => s + w.amountMinor, 0)).toBe(share);

      await withdraw(id);

      expect(await childRemaining(enr.id)).toBe(0);
      const waivers = (await adjustmentsOf(enr.id)).filter((a) => a.kind === "withdrawal_waiver");
      expect(waivers.reduce((s, a) => s - a.amountMinor, 0)).toBe(share);
      expect(waivers.every((a) => a.reason === "إعفاء عند الانسحاب")).toBe(true);
    });

    later("B2-4", "waive_unpaid without fees:cancel: no waiver now, the accountant applies it", async () => {
      await start();
      await h.arrange.financePolicy({ withdrawalPolicy: "waive_unpaid" });
      await h.as("branchManager");
      const id = seed().scenarios.overdueStudent;
      const enr = await mustOpen(id);
      const p = await preview(id, "withdraw");
      expect(p.canWaive).toBe(false);
      const share = p.shares.reduce((s, x) => s + x.remainingMinor, 0);
      await withdraw(id);
      expect(await childRemaining(enr.id)).toBe(share);
      expect(await codeOf(svc().finance.applyWithdrawalWaiver(enr.id))).toBe("forbidden");

      await h.as("accountant");
      await svc().finance.applyWithdrawalWaiver(enr.id);
      expect(await childRemaining(enr.id)).toBe(0);
    });

    mockOnly("is atomic: a failure after closing changes nothing", async () => {
      await start();
      const id = seed().scenarios.overdueStudent;
      const enrollments = await h.probe.rows("enrollments");
      const students = await h.probe.rows("students");
      armFault("withdraw.afterClose");
      await expect(withdraw(id)).rejects.toBeInstanceOf(AppError);
      expect(await h.probe.rows("enrollments")).toEqual(enrollments);
      expect(await h.probe.rows("students")).toEqual(students);
    });

    it("works with the fees module off, with no settlement", async () => {
      await start({ modules: ["core"] });
      const id = seed().scenarios.overdueStudent;
      expect(await codeOf(preview(id, "withdraw"))).toBe("module_disabled");
      await withdraw(id);
      expect((await h.probe.rows<Student>("students", { id }))[0]?.status).toBe("withdrawn");
    });

    it("transfer works with the fees module off too", async () => {
      await start({ modules: ["core"] });
      const id = seed().scenarios.overdueStudent;
      const to = await targetFor(id, seed().scenarios.branches.jeddah);
      const opened = await transfer(id, to.id);
      expect(opened.branchId).toBe(to.branchId);
    });
  });

  describe("re-enrollment", () => {
    it("creates a new enrollment and does not revive the old one", async () => {
      await start();
      const id = seed().scenarios.withdrawnStudent;
      const old = (await enrollmentsOf(id)).find((e) => e.academicYearId === year());
      if (!old) throw new Error("no enrollment");
      const section = await targetFor(id, old.branchId);
      const opened = await svc().enrollments.reenroll(id, { sectionId: section.id, startDate: SEED_TODAY });
      expect(opened.id).not.toBe(old.id);
      expect(opened.status).toBe("active");
      expect((await enrollmentsOf(id)).find((e) => e.id === old.id)?.status).toBe("withdrawn");
      expect((await h.probe.rows<Student>("students", { id }))[0]?.status).toBe("active");
      expect(await h.probe.rows("auditLogs", { action: "enrollment.reenroll", entityId: opened.id })).toHaveLength(1);
    });

    it("refuses an active student and a start before the withdrawal", async () => {
      await start();
      const active = seed().scenarios.overdueStudent;
      const enr = await mustOpen(active);
      expect(await codeOf(svc().enrollments.reenroll(active, { sectionId: enr.sectionId, startDate: SEED_TODAY }))).toBe("conflict");
      const id = seed().scenarios.withdrawnStudent;
      const old = (await enrollmentsOf(id)).find((e) => e.academicYearId === year());
      if (!old?.endDate) throw new Error("no withdrawal");
      expect(await codeOf(svc().enrollments.reenroll(id, { sectionId: old.sectionId, startDate: old.endDate }))).toBe("validation");
    });
  });
});
