import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Id, Section } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { genderPlacementProblem } from "@/shared/placement";
import { studentAccountSummary } from "@/shared/finance";
import { defaultCancellations } from "@/shared/schemas";
import { resetDb } from "@/mocks/db";
import { armFault } from "@/mocks/faults";
import { effectiveAllocations } from "@/mocks/ops/queries";
import { SEED_NOW, SEED_TODAY, type Seed } from "@/mocks/seed";
import type { MockDb } from "@/mocks/types";
import type { ModuleKey } from "@/shared/modules";
import { createMockServices } from ".";

let seed: Seed;
let db: MockDb;
let actor: Id | null;
let svc: ReturnType<typeof createMockServices>;

const as = (who: keyof Seed["users"]) => {
  actor = seed.users[who];
};
const year = () => seed.scenarios.currentYear;
const codeOf = async (p: Promise<unknown>) => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  return (err as AppError).code;
};

function setup(modules: ModuleKey[] | "all" = "all") {
  seed = resetDb(modules);
  db = seed.db;
  svc = createMockServices({
    getDb: () => db,
    getActorId: () => actor,
    minDelay: 0,
    maxDelay: 0,
    now: () => new Date(SEED_NOW),
  });
  as("owner");
}

beforeEach(() => setup());
afterEach(() => armFault(null));

const openOf = (studentId: Id) =>
  db.enrollments.find(
    (e) =>
      e.studentId === studentId &&
      e.academicYearId === year() &&
      e.status === "active",
  );

/** Another section in the branch the student may join (gender rule kept). */
function targetFor(studentId: Id, branchId: Id): Section {
  const student = db.students.find((s) => s.id === studentId);
  const branch = db.branches.find((b) => b.id === branchId);
  const current = openOf(studentId);
  const s = db.sections.find(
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
}

const chargesOf = (enrollmentId: Id) =>
  db.studentCharges.filter((c) => c.enrollmentId === enrollmentId);

describe("transfer", () => {
  it("keeps the previous enrollment's history (§19) and opens a new one", async () => {
    const id = seed.scenarios.overdueStudent;
    const old = openOf(id);
    if (!old) throw new Error("no enrollment");
    const oldCopy = { ...old };
    const to = targetFor(id, seed.scenarios.branches.jeddah);
    const preview = await svc.enrollments.previewSettlement({
      studentId: id,
      academicYearId: year(),
      kind: "transfer",
      date: SEED_TODAY,
      targetBranchId: to.branchId,
    });
    const cancel = defaultCancellations(preview);
    expect(cancel.length).toBeGreaterThan(0);

    const opened = await svc.enrollments.transfer(id, year(), {
      toSectionId: to.id,
      date: SEED_TODAY,
      reason: "طلب ولي الأمر",
      cancelChargeIds: cancel,
    });

    const closed = db.enrollments.find((e) => e.id === old.id);
    expect(closed).toMatchObject({
      status: "transferred",
      endDate: "2026-12-03",
      endReason: "طلب ولي الأمر",
      sectionId: oldCopy.sectionId,
      branchId: oldCopy.branchId,
      startDate: oldCopy.startDate,
    });
    expect(opened).toMatchObject({
      status: "active",
      branchId: to.branchId,
      sectionId: to.id,
      startDate: SEED_TODAY,
    });
    const detail = await svc.students.get(id);
    expect(detail.enrollments.map((e) => e.id)).toEqual([opened.id, old.id]);

    // Overdue stays as debt on the old enrollment; chosen future ones cancelled.
    const charges = chargesOf(old.id);
    const overdue = charges.filter(
      (c) => c.dueDate < SEED_TODAY && c.lifecycle === "active",
    );
    expect(overdue.length).toBeGreaterThan(0);
    for (const cid of cancel)
      expect(charges.find((c) => c.id === cid)?.lifecycle).toBe("cancelled");

    const audit = db.auditLogs.filter(
      (a) => a.action === "enrollment.transfer" && a.entityId === old.id,
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]?.reason).toBe("طلب ولي الأمر");
  });

  it("moves between sections of the same branch", async () => {
    const id = seed.scenarios.overdueStudent;
    const old = openOf(id);
    if (!old) throw new Error("no enrollment");
    const to = targetFor(id, old.branchId);
    const opened = await svc.enrollments.transfer(id, year(), {
      toSectionId: to.id,
      date: SEED_TODAY,
      reason: "توزيع الشعب",
    });
    expect(opened.branchId).toBe(old.branchId);
    expect(db.enrollments.find((e) => e.id === old.id)?.status).toBe(
      "transferred",
    );
    // Nothing cancelled when nothing was chosen.
    expect(
      chargesOf(old.id).filter((c) => c.lifecycle === "cancelled"),
    ).toHaveLength(0);
  });

  it("warns about a different currency and does not convert old dues", async () => {
    const id = seed.scenarios.overdueStudent;
    const to = targetFor(id, seed.scenarios.branches.international);
    const preview = await svc.enrollments.previewSettlement({
      studentId: id,
      academicYearId: year(),
      kind: "transfer",
      date: SEED_TODAY,
      targetBranchId: to.branchId,
    });
    expect(preview.targetCurrency).not.toBeNull();
    expect(preview.targetCurrency).not.toBe(preview.sourceCurrency);
    expect(
      preview.charges.every((c) => c.currency === preview.sourceCurrency),
    ).toBe(true);
  });

  it("refuses a date before the enrollment or after today", async () => {
    const id = seed.scenarios.overdueStudent;
    const old = openOf(id);
    if (!old) throw new Error("no enrollment");
    const to = targetFor(id, old.branchId);
    const base = { toSectionId: to.id, reason: "سبب النقل" };
    expect(
      await codeOf(
        svc.enrollments.transfer(id, year(), { ...base, date: old.startDate }),
      ),
    ).toBe("validation");
    expect(
      await codeOf(
        svc.enrollments.transfer(id, year(), { ...base, date: "2026-12-05" }),
      ),
    ).toBe("validation");
    expect(openOf(id)?.id).toBe(old.id);
  });

  it("a branch-restricted user cannot transfer to a branch outside their permission", async () => {
    as("branchManager");
    const id = seed.scenarios.overdueStudent; // Riyadh
    const to = targetFor(id, seed.scenarios.branches.jeddah);
    const before = structuredClone(db.enrollments);
    expect(
      await codeOf(
        svc.enrollments.transfer(id, year(), {
          toSectionId: to.id,
          date: SEED_TODAY,
          reason: "طلب ولي الأمر",
        }),
      ),
    ).toBe("forbidden");
    expect(db.enrollments).toEqual(before);
  });

  it("without fees:cancel the preview is read only and cancelling is refused", async () => {
    as("branchManager");
    const id = seed.scenarios.overdueStudent;
    const old = openOf(id);
    if (!old) throw new Error("no enrollment");
    const to = targetFor(id, old.branchId);
    const preview = await svc.enrollments.previewSettlement({
      studentId: id,
      academicYearId: year(),
      kind: "transfer",
      date: SEED_TODAY,
      targetBranchId: to.branchId,
    });
    expect(preview.canCancel).toBe(false);
    expect(defaultCancellations(preview)).toEqual([]);
    const future = preview.charges.find((c) => c.kind === "future");
    if (!future) throw new Error("no future charge");
    expect(
      await codeOf(
        svc.enrollments.transfer(id, year(), {
          toSectionId: to.id,
          date: SEED_TODAY,
          reason: "توزيع الشعب",
          cancelChargeIds: [future.chargeId],
        }),
      ),
    ).toBe("forbidden");
    // Without cancelling, the move itself is allowed.
    await svc.enrollments.transfer(id, year(), {
      toSectionId: to.id,
      date: SEED_TODAY,
      reason: "توزيع الشعب",
    });
    expect(openOf(id)?.sectionId).toBe(to.id);
  });

  it("is atomic: a failure after closing leaves the old enrollment open", async () => {
    const id = seed.scenarios.overdueStudent;
    const old = openOf(id);
    if (!old) throw new Error("no enrollment");
    const to = targetFor(id, seed.scenarios.branches.jeddah);
    const enrollments = structuredClone(db.enrollments);
    const charges = structuredClone(db.studentCharges);
    const audits = db.auditLogs.length;
    armFault("transfer.afterClose");
    await expect(
      svc.enrollments.transfer(id, year(), {
        toSectionId: to.id,
        date: SEED_TODAY,
        reason: "طلب ولي الأمر",
      }),
    ).rejects.toBeInstanceOf(AppError);
    expect(db.enrollments).toEqual(enrollments);
    expect(db.studentCharges).toEqual(charges);
    expect(db.auditLogs).toHaveLength(audits);
    expect(openOf(id)?.id).toBe(old.id);
  });

  it("rolls back when cancelling a chosen charge fails late", async () => {
    // The draft student has a draft receipt on a future charge.
    const draft = db.payments.find((p) => p.id === seed.scenarios.draftPayment);
    const studentId = draft?.studentId;
    if (!studentId) throw new Error("no draft student");
    const old = openOf(studentId);
    if (!old) throw new Error("no enrollment");
    const drafted = db.paymentAllocations.find(
      (a) => a.paymentId === draft.id,
    )?.chargeId;
    if (!drafted) throw new Error("no draft allocation");
    const to = targetFor(studentId, old.branchId);
    const enrollments = structuredClone(db.enrollments);
    expect(
      await codeOf(
        svc.enrollments.transfer(studentId, year(), {
          toSectionId: to.id,
          date: SEED_TODAY,
          reason: "توزيع الشعب",
          cancelChargeIds: [drafted],
        }),
      ),
    ).toBe("conflict");
    expect(db.enrollments).toEqual(enrollments);
  });
});

describe("withdrawal", () => {
  const withdraw = (id: Id, cancelChargeIds: Id[]) =>
    svc.enrollments.withdraw(id, year(), {
      date: SEED_TODAY,
      reasonCode: "relocation",
      reasonText: "",
      cancelChargeIds,
    });

  it("cancels future charges, keeps overdue ones, balances stay right", async () => {
    const id = seed.scenarios.overdueStudent;
    const enr = openOf(id);
    if (!enr) throw new Error("no enrollment");
    const preview = await svc.enrollments.previewSettlement({
      studentId: id,
      academicYearId: year(),
      kind: "withdraw",
      date: SEED_TODAY,
      targetBranchId: null,
    });
    const debt = preview.charges.filter((c) => c.kind === "debt");
    const future = preview.charges.filter((c) => c.kind === "future");
    expect(debt.length).toBeGreaterThan(0);
    expect(future.length).toBeGreaterThan(0);

    await withdraw(id, defaultCancellations(preview));

    expect(db.enrollments.find((e) => e.id === enr.id)).toMatchObject({
      status: "withdrawn",
      endDate: SEED_TODAY,
      endReason: "انتقال الأسرة إلى مدينة أخرى",
    });
    expect(db.students.find((s) => s.id === id)?.status).toBe("withdrawn");
    const charges = chargesOf(enr.id);
    for (const f of future)
      expect(charges.find((c) => c.id === f.chargeId)?.lifecycle).toBe(
        "cancelled",
      );
    for (const d of debt)
      expect(charges.find((c) => c.id === d.chargeId)?.lifecycle).toBe(
        "active",
      );

    // What is still owed = the debt rows exactly (as of the withdrawal date).
    const summary = studentAccountSummary(
      charges,
      db.chargeAdjustments,
      effectiveAllocations(db),
      SEED_TODAY,
    );
    const owed = debt.reduce((s, d) => s + d.remainingMinor, 0);
    expect(summary.reduce((s, x) => s + x.remainingMinor, 0)).toBe(owed);
    expect(summary.reduce((s, x) => s + x.overdueMinor, 0)).toBe(owed);
  });

  it("does not cancel a partly paid future charge (prepaid, information only)", async () => {
    const id = seed.scenarios.partialPaymentStudent;
    const preview = await svc.enrollments.previewSettlement({
      studentId: id,
      academicYearId: year(),
      kind: "withdraw",
      date: SEED_TODAY,
      targetBranchId: null,
    });
    const prepaid = preview.charges.find((c) => c.kind === "prepaid");
    if (!prepaid) throw new Error("no prepaid charge");
    expect(prepaid.blockedReason).not.toBeNull();
    expect(defaultCancellations(preview)).not.toContain(prepaid.chargeId);
    expect(await codeOf(withdraw(id, [prepaid.chargeId]))).toBe("validation");
    expect(openOf(id)).toBeDefined();
    expect(db.students.find((s) => s.id === id)?.status).toBe("active");

    await withdraw(id, defaultCancellations(preview));
    expect(
      db.studentCharges.find((c) => c.id === prepaid.chargeId)?.lifecycle,
    ).toBe("active");
  });

  it("is atomic: a failure after closing changes nothing", async () => {
    const id = seed.scenarios.overdueStudent;
    const enrollments = structuredClone(db.enrollments);
    const students = structuredClone(db.students);
    armFault("withdraw.afterClose");
    await expect(withdraw(id, [])).rejects.toBeInstanceOf(AppError);
    expect(db.enrollments).toEqual(enrollments);
    expect(db.students).toEqual(students);
  });

  it("works with the fees module off, with no settlement", async () => {
    setup(["core"]);
    const id = seed.scenarios.overdueStudent;
    expect(
      await codeOf(
        svc.enrollments.previewSettlement({
          studentId: id,
          academicYearId: year(),
          kind: "withdraw",
          date: SEED_TODAY,
          targetBranchId: null,
        }),
      ),
    ).toBe("module_disabled");
    const some = db.studentCharges.find((c) => c.studentId === id);
    if (!some) throw new Error("no charge");
    expect(await codeOf(withdraw(id, [some.id]))).toBe("module_disabled");
    await withdraw(id, []);
    expect(db.students.find((s) => s.id === id)?.status).toBe("withdrawn");
  });

  it("transfer works with the fees module off too", async () => {
    setup(["core"]);
    const id = seed.scenarios.overdueStudent;
    const to = targetFor(id, seed.scenarios.branches.jeddah);
    const opened = await svc.enrollments.transfer(id, year(), {
      toSectionId: to.id,
      date: SEED_TODAY,
      reason: "طلب ولي الأمر",
    });
    expect(opened.branchId).toBe(to.branchId);
  });
});

describe("re-enrollment", () => {
  it("creates a new enrollment and does not revive the old one", async () => {
    const id = seed.scenarios.withdrawnStudent;
    const old = db.enrollments.find(
      (e) => e.studentId === id && e.academicYearId === year(),
    );
    if (!old) throw new Error("no enrollment");
    const section = targetFor(id, old.branchId);
    const opened = await svc.enrollments.reenroll(id, {
      sectionId: section.id,
      startDate: SEED_TODAY,
    });
    expect(opened.id).not.toBe(old.id);
    expect(opened.status).toBe("active");
    expect(db.enrollments.find((e) => e.id === old.id)?.status).toBe(
      "withdrawn",
    );
    expect(db.students.find((s) => s.id === id)?.status).toBe("active");
    expect(
      db.auditLogs.some(
        (a) => a.action === "enrollment.reenroll" && a.entityId === opened.id,
      ),
    ).toBe(true);
  });

  it("refuses an active student and a start before the withdrawal", async () => {
    const active = seed.scenarios.overdueStudent;
    const enr = openOf(active);
    if (!enr) throw new Error("no enrollment");
    expect(
      await codeOf(
        svc.enrollments.reenroll(active, {
          sectionId: enr.sectionId,
          startDate: SEED_TODAY,
        }),
      ),
    ).toBe("conflict");
    const id = seed.scenarios.withdrawnStudent;
    const old = db.enrollments.find(
      (e) => e.studentId === id && e.academicYearId === year(),
    );
    if (!old?.endDate) throw new Error("no withdrawal");
    expect(
      await codeOf(
        svc.enrollments.reenroll(id, {
          sectionId: old.sectionId,
          startDate: old.endDate,
        }),
      ),
    ).toBe("validation");
  });
});
