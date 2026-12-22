import { beforeEach, describe, expect, it } from "vitest";
import type { Id } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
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
  seed = resetDb("all");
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
      "not_found", // a student outside the scope does not exist for this user (02-api §4)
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
    expect((await svc.finance.getStudentAccount(sid, year())).asOf).toBe(
      "2026-12-05",
    );
  });

  it("a branch zone overrides the school's", async () => {
    const intl = db.branches.find(
      (b) => b.id === seed.scenarios.branches.international,
    );
    if (!intl) throw new Error("no branch");
    intl.timezone = "America/New_York";
    svc = make({ now: late });
    const sid = branchStudent(intl.id);
    expect((await svc.finance.getStudentAccount(sid, year())).asOf).toBe(
      "2026-12-04",
    );
    const ryd = branchStudent(seed.scenarios.branches.riyadh);
    expect((await svc.finance.getStudentAccount(ryd, year())).asOf).toBe(
      "2026-12-05",
    );
  });
});

describe("mutations write audit rows", () => {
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
        familyAccountId: seed.scenarios.families.threeKids,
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
