/**
 * What only the server can show for transfer, withdrawal and re-enrollment
 * (B2-3c): two requests at once on the same student, an operation that fails
 * half way, and the replay of a key. The rules both sides share are in
 * src/services/mock/lifecycle.parity.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/shared/errors";
import { genderPlacementProblem } from "@/shared/placement";
import type { Id, Section } from "@/shared/schemas";
import { parityTargets } from "@/test/parity";
import type { Parity } from "@/test/parityTypes";

const make = parityTargets[0]![1];
const SEED_TODAY = "2026-12-04"; // the mock seed's day
type Result = { rows: Record<string, unknown>[] };
type Client = { query(text: string, values?: unknown[]): Promise<Result>; release(): void };
type Raw = { query(text: string, values?: unknown[]): Promise<Result>; connect(): Promise<Client> };

describe("the student lifecycle on the server", () => {
  let h: Parity;
  const raw = (): Raw => (h as Parity & { rawPool: Raw }).rawPool;
  beforeEach(async () => {
    h = await make();
    await h.as("owner");
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await h.close();
  });

  const year = () => h.seed.scenarios.currentYear;
  const student = () => h.seed.scenarios.overdueStudent;
  const openOf = async (studentId: Id) =>
    (
      await raw().query(
        "select * from enrollments where student_id = $1 and academic_year_id = $2 and status = 'active'",
        [studentId, year()],
      )
    ).rows;
  /** Sections of the branch the student may move to. */
  const targets = async (branchId: Id): Promise<Section[]> => {
    const [current] = await openOf(student());
    const who = h.seed.db.students.find((s) => s.id === student())!;
    const branch = h.seed.db.branches.find((b) => b.id === branchId)!;
    return h.seed.db.sections.filter(
      (s) =>
        s.branchId === branchId &&
        s.academicYearId === year() &&
        s.archivedAt === null &&
        s.id !== current?.section_id &&
        genderPlacementProblem(who.gender, s, branch.genderPolicy) === null,
    );
  };
  const snapshot = async () =>
    JSON.stringify([
      (await raw().query("select * from enrollments order by id")).rows,
      (await raw().query("select id, status from students order by id")).rows,
      (await raw().query("select count(*)::int as n from audit_logs")).rows,
      (await raw().query("select count(*)::int as n from charge_adjustments")).rows,
      (await raw().query("select count(*)::int as n from idempotency_keys")).rows,
    ]);
  const transferTo = (sectionId: Id) =>
    h.services.enrollments.transfer(student(), year(), { toSectionId: sectionId, date: SEED_TODAY, reason: "طلب ولي الأمر" }, crypto.randomUUID());
  const withdraw = () =>
    h.services.enrollments.withdraw(student(), year(), { date: SEED_TODAY, reasonCode: "relocation", reasonText: "" }, crypto.randomUUID());
  /** Until this many requests wait on a lock in this database. */
  const blocked = async (n: number) => {
    for (let i = 0; i < 200; i++) {
      const r = await raw().query(
        "select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
      );
      if (Number(r.rows[0]?.n) >= n) return;
      await new Promise((done) => setTimeout(done, 25));
    }
    throw new Error("the requests never waited on a lock");
  };

  it("two transfers of one student at once: one moves it, the other is refused", async () => {
    const [old] = await openOf(student());
    const [a, b] = await targets(h.seed.scenarios.branches.jeddah);
    // Another writer holds the enrollment, so both requests are under way before either may write.
    const holder = await raw().connect();
    let results: PromiseSettledResult<unknown>[];
    try {
      await holder.query("begin");
      await holder.query("select id from enrollments where id = $1 for update", [old!.id]);
      const both = Promise.allSettled([transferTo(a!.id), transferTo((b ?? a!).id)]);
      await blocked(2);
      await holder.query("commit");
      results = await both;
    } finally {
      holder.release();
    }

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const refused = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(refused.reason).toBeInstanceOf(AppError);
    expect(["conflict", "validation"]).toContain((refused.reason as AppError).code);
    expect(await openOf(student())).toHaveLength(1);
    const all = await raw().query("select count(*)::int as n from enrollments where student_id = $1 and academic_year_id = $2", [student(), year()]);
    expect(all.rows[0]?.n).toBe(2);
    expect(await h.probe.rows("auditLogs", { action: "enrollment.transfer", entityId: old!.id })).toHaveLength(1);
  });

  it("the schema itself refuses a second active enrollment in a year", async () => {
    const [old] = await openOf(student());
    await expect(
      raw().query(
        `insert into enrollments (student_id, academic_year_id, section_id, branch_id, status, start_date, created_by)
         select student_id, academic_year_id, section_id, branch_id, 'active', start_date, created_by from enrollments where id = $1`,
        [old!.id],
      ),
    ).rejects.toThrow(/enrollments_one_active_idx/);
  });

  it("a transfer that fails after closing leaves the old enrollment open and nothing written", async () => {
    await raw().query(`
      create function boom() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$;
      create trigger boom before insert on enrollments for each row execute function boom();`);
    const [to] = await targets(h.seed.scenarios.branches.jeddah);
    const before = await snapshot();
    await expect(transferTo(to!.id)).rejects.toBeInstanceOf(AppError);
    expect(await snapshot()).toBe(before);
  });

  it("a withdrawal that fails on its audit row changes nothing: no closing, no waiver, no status", async () => {
    await h.arrange.financePolicy({ withdrawalPolicy: "waive_unpaid" });
    await raw().query(`
      create function boom() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$;
      create trigger boom before insert on audit_logs for each row
        when (new.action = 'enrollment.withdraw') execute function boom();`);
    const before = await snapshot();
    await expect(withdraw()).rejects.toBeInstanceOf(AppError);
    expect(await snapshot()).toBe(before);
  });

  it("the same key replays the stored answer, for a transfer and for a withdrawal", async () => {
    const [to] = await targets(h.seed.scenarios.branches.jeddah);
    const keys = [crypto.randomUUID(), crypto.randomUUID()];
    const uuid = vi.spyOn(crypto, "randomUUID");

    uuid.mockReturnValue(keys[0] as `${string}-${string}-${string}-${string}-${string}`);
    const moved = await transferTo(to!.id);
    const afterMove = await snapshot();
    expect((await transferTo(to!.id)).id).toBe(moved.id);
    expect(await snapshot()).toBe(afterMove);

    uuid.mockReturnValue(keys[1] as `${string}-${string}-${string}-${string}-${string}`);
    const closed = await withdraw();
    const afterWithdrawal = await snapshot();
    // The enrollment is closed now: the replay must still answer, not "no active enrollment".
    expect((await withdraw()).id).toBe(closed.id);
    expect(await snapshot()).toBe(afterWithdrawal);
  });
});
