import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Id, Section } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { genderPlacementProblem } from "@/shared/placement";
import { resetDb } from "@/mocks/db";
import { armFault } from "@/mocks/faults";
import { familyOfStudent, familySummaries } from "@/mocks/ops/family";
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
  db.charges.filter((c) => c.enrollmentId === enrollmentId);
const familyRemaining = (studentId: Id) => {
  const f = familyOfStudent(db, studentId);
  if (!f) throw new Error("no family");
  return familySummaries(db, f.id, SEED_TODAY, year()).reduce(
    (s, x) => s + x.remainingMinor,
    0,
  );
};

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
    // The child's share of the family account; nothing to choose any more.
    expect(preview.familyAccountId).toBe(familyOfStudent(db, id)?.id);
    expect(preview.shares.length).toBeGreaterThan(0);
    const chargesBefore = structuredClone(chargesOf(old.id));
    const remainingBefore = familyRemaining(id);

    const opened = await svc.enrollments.transfer(id, year(), {
      toSectionId: to.id,
      date: SEED_TODAY,
      reason: "طلب ولي الأمر",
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
    expect(detail.enrollments.slice(0, 2).map((e) => e.id)).toEqual([
      opened.id,
      old.id,
    ]);

    // The old charges stay as they are, on the family account (DEC-024).
    expect(chargesOf(old.id)).toEqual(chargesBefore);
    expect(familyRemaining(id)).toBe(remainingBefore);
    expect(chargesOf(opened.id)).toHaveLength(0);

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

  it("a user without fees:cancel can still transfer; the charges stay", async () => {
    as("branchManager");
    const id = seed.scenarios.overdueStudent;
    const old = openOf(id);
    if (!old) throw new Error("no enrollment");
    const to = targetFor(id, old.branchId);
    const before = structuredClone(chargesOf(old.id));
    await svc.enrollments.transfer(id, year(), {
      toSectionId: to.id,
      date: SEED_TODAY,
      reason: "توزيع الشعب",
    });
    expect(openOf(id)?.sectionId).toBe(to.id);
    expect(chargesOf(old.id)).toEqual(before);
  });

  it("is atomic: a failure after closing leaves the old enrollment open", async () => {
    const id = seed.scenarios.overdueStudent;
    const old = openOf(id);
    if (!old) throw new Error("no enrollment");
    const to = targetFor(id, seed.scenarios.branches.jeddah);
    const enrollments = structuredClone(db.enrollments);
    const charges = structuredClone(db.charges);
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
    expect(db.charges).toEqual(charges);
    expect(db.auditLogs).toHaveLength(audits);
    expect(openOf(id)?.id).toBe(old.id);
  });
});

describe("withdrawal", () => {
  const withdraw = (id: Id) =>
    svc.enrollments.withdraw(id, year(), {
      date: SEED_TODAY,
      reasonCode: "relocation",
      reasonText: "",
    });
  const preview = (id: Id) =>
    svc.enrollments.previewSettlement({
      studentId: id,
      academicYearId: year(),
      kind: "withdraw",
      date: SEED_TODAY,
      targetBranchId: null,
    });
  const childRemaining = (_id: Id, enrollmentId: Id) =>
    chargesOf(enrollmentId).reduce((s, c) => {
      const net =
        c.amountMinor +
        db.chargeAdjustments
          .filter((a) => a.chargeId === c.id)
          .reduce((t, a) => t + a.amountMinor, 0);
      const paid = db.paymentAllocations
        .filter(
          (a) =>
            a.chargeId === c.id &&
            db.payments.find((p) => p.id === a.paymentId)?.status ===
              "approved",
        )
        .reduce((t, a) => t + a.amountMinor, 0);
      return c.lifecycle === "active" ? s + net - paid : s;
    }, 0);

  it("keep_full: the remaining stays family debt", async () => {
    db.school.financePolicy.withdrawalPolicy = "keep_full";
    const id = seed.scenarios.overdueStudent;
    const enr = openOf(id);
    if (!enr) throw new Error("no enrollment");
    const p = await preview(id);
    expect(p.withdrawalPolicy).toBe("keep_full");
    expect(p.waiver).toEqual([]);
    const share = p.shares.reduce((s, x) => s + x.remainingMinor, 0);
    expect(share).toBeGreaterThan(0);
    const familyBefore = familyRemaining(id);
    const adjustments = db.chargeAdjustments.length;

    await withdraw(id);

    expect(db.enrollments.find((e) => e.id === enr.id)).toMatchObject({
      status: "withdrawn",
      endDate: SEED_TODAY,
      endReason: "انتقال الأسرة إلى مدينة أخرى",
    });
    expect(db.students.find((s) => s.id === id)?.status).toBe("withdrawn");
    expect(db.chargeAdjustments).toHaveLength(adjustments);
    expect(familyRemaining(id)).toBe(familyBefore);
    expect(childRemaining(id, enr.id)).toBe(share);
    const audit = db.auditLogs.at(-1);
    expect(audit?.action).toBe("enrollment.withdraw");
    expect(audit?.after).toMatchObject({
      withdrawalPolicy: "keep_full",
      waived: [],
    });
  });

  it("waive_unpaid: an automatic waiver clears the child's remaining", async () => {
    db.school.financePolicy.withdrawalPolicy = "waive_unpaid";
    const id = seed.scenarios.overdueStudent;
    const enr = openOf(id);
    if (!enr) throw new Error("no enrollment");
    const p = await preview(id);
    expect(p.canWaive).toBe(true);
    const share = p.shares.reduce((s, x) => s + x.remainingMinor, 0);
    expect(p.waiver.reduce((s, w) => s + w.amountMinor, 0)).toBe(share);
    const familyBefore = familyRemaining(id);

    await withdraw(id);

    expect(childRemaining(id, enr.id)).toBe(0);
    expect(familyRemaining(id)).toBe(familyBefore - share);
    const waivers = db.chargeAdjustments.filter(
      (a) =>
        a.kind === "withdrawal_waiver" &&
        chargesOf(enr.id).some((c) => c.id === a.chargeId),
    );
    expect(waivers.reduce((s, a) => s - a.amountMinor, 0)).toBe(share);
    expect(waivers.every((a) => a.reason === "إعفاء عند الانسحاب")).toBe(true);
  });

  it("waive_unpaid without fees:cancel: no waiver now, the accountant applies it", async () => {
    db.school.financePolicy.withdrawalPolicy = "waive_unpaid";
    as("branchManager");
    const id = seed.scenarios.overdueStudent;
    const enr = openOf(id);
    if (!enr) throw new Error("no enrollment");
    const p = await preview(id);
    expect(p.canWaive).toBe(false);
    const share = p.shares.reduce((s, x) => s + x.remainingMinor, 0);
    await withdraw(id);
    expect(childRemaining(id, enr.id)).toBe(share);
    expect(await codeOf(svc.finance.applyWithdrawalWaiver(enr.id))).toBe(
      "forbidden",
    );

    as("accountant");
    await svc.finance.applyWithdrawalWaiver(enr.id);
    expect(childRemaining(id, enr.id)).toBe(0);
  });

  it("is atomic: a failure after closing changes nothing", async () => {
    const id = seed.scenarios.overdueStudent;
    const enrollments = structuredClone(db.enrollments);
    const students = structuredClone(db.students);
    armFault("withdraw.afterClose");
    await expect(withdraw(id)).rejects.toBeInstanceOf(AppError);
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
    await withdraw(id);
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
