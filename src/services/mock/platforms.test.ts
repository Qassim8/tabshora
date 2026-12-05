import { beforeEach, describe, expect, it } from "vitest";
import type { Id } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { nextInQueue } from "@/shared/platformEntry";
import { resetDb } from "@/mocks/db";
import { SEED_NOW, type Seed } from "@/mocks/seed";
import type { MockDb } from "@/mocks/types";
import { createMockServices } from ".";

let seed: Seed;
let db: MockDb;
let actor: Id | null;
let nowMs: number;
let svc: ReturnType<typeof createMockServices>;

const as = (who: keyof Seed["users"]) => {
  actor = seed.users[who];
};
const year = () => seed.scenarios.currentYear;
const jeddah = () => seed.scenarios.branches.jeddah;
const expectCode = async (p: Promise<unknown>, code: AppError["code"]) => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  expect((err as AppError).code).toBe(code);
};

beforeEach(() => {
  seed = resetDb("all");
  db = seed.db;
  nowMs = Date.parse(SEED_NOW);
  svc = createMockServices({
    getDb: () => db,
    getActorId: () => actor,
    minDelay: 0,
    maxDelay: 0,
    now: () => new Date(nowMs),
  });
  as("owner");
});

const platform = () => {
  const p = db.externalPlatforms[0];
  if (!p) throw new Error("seed: no platform");
  return p;
};
const queue = (over: Record<string, unknown> = {}) =>
  svc.platforms.queue({
    platformId: platform().id,
    branchId: jeddah(),
    academicYearId: year(),
    ...over,
  });
const pending = async () => {
  const q = await queue();
  const row = q.rows.find((r) => r.status === "pending");
  if (!row) throw new Error("no pending student");
  return row;
};
const entered = { status: "entered", externalReference: "NR-1", note: null } as const;

describe("external platforms", () => {
  it("lists platforms, and only an editor can save one", async () => {
    as("studentAffairs");
    expect((await svc.platforms.list()).length).toBeGreaterThan(0);
    await expectCode(
      svc.platforms.save(null, {
        name: "منصة جديدة",
        fields: [{ source: "fullName", label: "الاسم", format: "text", required: true }],
      }),
      "forbidden",
    );
    as("teacher");
    await expectCode(svc.platforms.list(), "forbidden");
  });

  it("keeps the field order it is given and audits the change", async () => {
    as("owner");
    const before = db.auditLogs.length;
    const saved = await svc.platforms.save(null, {
      name: "منصة جديدة",
      fields: [
        { source: "birthDate", label: "تاريخ الميلاد", format: "date_dmy", required: true },
        { source: "firstName", label: "الاسم الأول", format: "text", required: true },
        { source: "familyName", label: "اسم العائلة", format: "text", required: true },
      ],
    });
    expect(saved.fields.map((f) => f.source)).toEqual([
      "birthDate",
      "firstName",
      "familyName",
    ]);
    const edited = await svc.platforms.save(saved.id, {
      name: "منصة جديدة",
      fields: [...saved.fields].reverse(),
    });
    expect(edited.fields.map((f) => f.source)).toEqual([
      "familyName",
      "firstName",
      "birthDate",
    ]);
    expect(db.auditLogs.slice(before).map((l) => l.action)).toEqual([
      "platform.create",
      "platform.update",
    ]);
  });
});

describe("the entry queue", () => {
  it("is limited to students the caller may view and edit identity for", async () => {
    as("studentAffairs"); // Jeddah
    const q = await queue();
    expect(q.rows.length).toBeGreaterThan(0);
    as("teacher");
    await expectCode(queue(), "forbidden");
  });

  it("counts progress per section and overall", async () => {
    as("owner");
    const row = await pending();
    await svc.platforms.mark(platform().id, row.studentId, year(), entered);
    const q = await queue();
    const section = q.sections.find((s) => s.sectionId === row.sectionId);
    expect(section?.entered).toBeGreaterThanOrEqual(1);
    for (const s of q.sections) {
      expect(s.entered + s.needsFix + s.pending).toBe(s.total);
      expect(s.percent).toBe(
        s.total === 0 ? 0 : Math.round((s.entered / s.total) * 100),
      );
    }
    expect(q.total.total).toBe(q.rows.length);
    expect(q.total.entered).toBe(q.rows.filter((r) => r.status === "entered").length);
  });

  it("filters by status and counts the fields a student is still missing", async () => {
    as("owner");
    const q = await queue({ status: "pending" });
    expect(q.rows.every((r) => r.status === "pending")).toBe(true);
    // The overall total ignores the status filter.
    const all = await queue();
    expect(q.total).toEqual(all.total);
    const empty = all.rows.find(
      (r) => r.studentId === seed.scenarios.identity.empty,
    );
    if (empty) expect(empty.missingCount).toBeGreaterThan(0);
  });

  it("only shows the sections assigned to the caller when asked", async () => {
    as("owner");
    const first = (await queue()).rows[0];
    if (!first?.sectionId) throw new Error("seed");
    await svc.platforms.assign(platform().id, year(), first.sectionId, seed.users.studentAffairs);
    as("studentAffairs");
    const mine = await queue({ mine: true });
    expect(mine.rows.length).toBeGreaterThan(0);
    expect(mine.rows.every((r) => r.sectionId === first.sectionId)).toBe(true);
    expect(mine.sections[0]?.assignedTo?.id).toBe(seed.users.studentAffairs);
  });
});

describe("marking and next", () => {
  it("entered keeps the reference and who/when; the next pending student follows", async () => {
    as("owner");
    const q = await queue();
    const first = q.rows.find((r) => r.status === "pending");
    if (!first) throw new Error("seed");
    const reg = await svc.platforms.mark(platform().id, first.studentId, year(), {
      status: "entered",
      externalReference: "NR-777",
      note: null,
    });
    expect(reg).toMatchObject({
      status: "entered",
      externalReference: "NR-777",
      enteredBy: seed.users.owner,
    });
    const after = await queue();
    const next = nextInQueue(after.rows, first.studentId);
    expect(next).not.toBeNull();
    expect(next).not.toBe(first.studentId);
    const nextRow = after.rows.find((r) => r.studentId === next);
    expect(nextRow?.status).not.toBe("entered");
  });

  it("needs_fix requires a reason", async () => {
    as("owner");
    const row = await pending();
    await expectCode(
      svc.platforms.mark(platform().id, row.studentId, year(), {
        status: "needs_fix",
        externalReference: null,
        note: null,
      }),
      "validation",
    );
    const ok = await svc.platforms.mark(platform().id, row.studentId, year(), {
      status: "needs_fix",
      externalReference: null,
      note: "الاسم لا يطابق الوثيقة",
    });
    expect(ok.status).toBe("needs_fix");
    expect(ok.note).toBe("الاسم لا يطابق الوثيقة");
  });

  it("every status change writes an audit entry", async () => {
    as("owner");
    const row = await pending();
    const before = db.auditLogs.length;
    await svc.platforms.mark(platform().id, row.studentId, year(), entered);
    await svc.platforms.mark(platform().id, row.studentId, year(), {
      status: "needs_fix",
      externalReference: null,
      note: "خطأ في التاريخ",
    });
    await svc.platforms.mark(platform().id, row.studentId, year(), {
      status: "pending",
      externalReference: null,
      note: null,
    });
    expect(db.auditLogs.slice(before).map((l) => l.action)).toEqual([
      "platform.registration.entered",
      "platform.registration.needs_fix",
      "platform.registration.pending",
    ]);
  });

  it("is refused to those who cannot edit identity data", async () => {
    as("owner");
    const row = await pending();
    // The branch manager may view identity data but has no platform access.
    as("branchManager");
    await expectCode(
      svc.platforms.mark(platform().id, row.studentId, year(), entered),
      "forbidden",
    );
    as("accountant");
    await expectCode(
      svc.platforms.mark(platform().id, row.studentId, year(), entered),
      "forbidden",
    );
  });
});

describe("soft lock between employees", () => {
  const SEC = (ms: number) => ms * 1000;

  it("a second employee is told who is keying the student in, then it frees up", async () => {
    as("owner");
    const row = await pending();
    await svc.platforms.acquire(platform().id, row.studentId, year());

    as("studentAffairs");
    await expectCode(
      svc.platforms.acquire(platform().id, row.studentId, year()),
      "conflict",
    );
    const seen = (await queue()).rows.find((r) => r.studentId === row.studentId);
    expect(seen?.lockedByName).toBeTruthy();
    await expectCode(
      svc.platforms.mark(platform().id, row.studentId, year(), entered),
      "conflict",
    );

    // The owner leaves the student: the colleague can take it.
    as("owner");
    await svc.platforms.release(platform().id, row.studentId, year());
    as("studentAffairs");
    await svc.platforms.acquire(platform().id, row.studentId, year());
  });

  it("expires by itself, and the same person can renew it", async () => {
    as("owner");
    const row = await pending();
    await svc.platforms.acquire(platform().id, row.studentId, year());
    await svc.platforms.acquire(platform().id, row.studentId, year()); // renew
    nowMs += SEC(11 * 60);
    as("studentAffairs");
    await svc.platforms.acquire(platform().id, row.studentId, year());
  });

  it("marking releases the lock", async () => {
    as("owner");
    const row = await pending();
    await svc.platforms.acquire(platform().id, row.studentId, year());
    await svc.platforms.mark(platform().id, row.studentId, year(), entered);
    as("studentAffairs");
    await svc.platforms.acquire(platform().id, row.studentId, year());
  });
});

describe("student profile", () => {
  it("shows the status and reference on each platform", async () => {
    as("owner");
    const row = await pending();
    await svc.platforms.mark(platform().id, row.studentId, year(), {
      status: "entered",
      externalReference: "NR-42",
      note: null,
    });
    const list = await svc.platforms.forStudent(row.studentId, year());
    const mine = list.find((p) => p.platformId === platform().id);
    expect(mine).toMatchObject({ status: "entered", externalReference: "NR-42" });
    expect(list.length).toBe(db.externalPlatforms.length);
    as("accountant");
    await expectCode(svc.platforms.forStudent(row.studentId, year()), "forbidden");
  });
});

