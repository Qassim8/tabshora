/** What only the real database can show about attendance (DEC-051). */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { ATTENDANCE_CHANGED } from "@/shared/attendance";
import { AppError } from "@/shared/errors";
import { SYSTEM_ROLES } from "@/shared/roles";
import { createDb } from "../src/db";
import { seedSystemRoles } from "../src/db/systemRoles";
import { parityTargets, type Parity } from "./support/parityHttp";
import { createTestDb } from "./support/testDb";

describe("attendance in PostgreSQL", () => {
  let h: Parity & { rawPool: pg.Pool };
  beforeEach(async () => {
    h = (await parityTargets[0]![1]()) as Parity & { rawPool: pg.Pool };
    await h.as("owner");
  });
  afterEach(() => h.close());

  it("two people recording the same section at once: one is told it changed", async () => {
    const day = await h.services.attendance.day({
      branchId: h.seed.scenarios.branches.riyadh,
      academicYearId: h.seed.scenarios.currentYear,
      // A Saturday: a school day here, and one the seed leaves unrecorded.
      date: "2026-11-28",
    });
    const section = day.sections.find((s) => !s.session)!;
    const sheet = await h.services.attendance.getSheet(section.sectionId, day.date);
    const input = {
      sectionId: section.sectionId,
      date: day.date,
      version: null,
      records: sheet.rows.map((r) => ({ enrollmentId: r.enrollmentId, status: "present" as const, note: null })),
      editReason: null,
    };
    const count = async (table: string) => (await h.rawPool.query(`select 1 from ${table}`)).rowCount ?? 0;
    const before = [await count("attendance_sessions"), await count("attendance_records")] as const;
    const out = await Promise.allSettled(
      Array.from({ length: 4 }, () => h.services.attendance.save(input, crypto.randomUUID())),
    );
    expect(out.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of out)
      if (r.status === "rejected") {
        expect(r.reason).toBeInstanceOf(AppError);
        expect((r.reason as AppError).message).toBe(ATTENDANCE_CHANGED);
      }
    expect(await count("attendance_sessions")).toBe(before[0] + 1);
    expect(await count("attendance_records")).toBe(before[1] + input.records.length);
  });

  it("the application's role cannot delete the rows", async () => {
    const { rows } = await h.rawPool.query<{ ok: boolean }>(
      `select has_table_privilege('tabshora_app', t, 'DELETE') as ok
       from unnest(array['attendance_sessions','attendance_records']) t`,
    );
    expect(rows.map((r) => r.ok)).toEqual([false, false]);
  });
});

it("a school already running gets student affairs' export from the migration", async () => {
  const file = fs.readFileSync(
    path.resolve(import.meta.dirname, "../migrations/20261224150000_attendance.sql"),
    "utf8",
  );
  const [up, down] = file.split("-- migrate:down");
  const t = await createTestDb();
  const granted = async () =>
    (
      await t.owner.query<{ k: string }>(
        "select r.key || ':' || p.action as k from permissions p join roles r on r.id = p.role_id where p.resource = 'attendance'",
      )
    ).rows
      .map((r) => r.k)
      .sort();
  const wanted = SYSTEM_ROLES.flatMap((r) =>
    r.grants.filter(([res]) => res === "attendance").flatMap(([, actions]) => actions.map((a) => `${r.key}:${a}`)),
  ).sort();
  try {
    await seedSystemRoles(createDb(t.owner));
    await t.owner.query(down!);
    expect(await granted()).toEqual(wanted.filter((k) => k !== "student_affairs:export"));
    await t.owner.query(up!);
    expect(await granted()).toEqual(wanted);
  } finally {
    await t.drop();
  }
});
