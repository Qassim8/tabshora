/**
 * The mock's seed (MockDb) loaded into PostgreSQL, so the same scenario ids
 * and rows exist on both sides of the parity harness (05-delivery-plan §3).
 *
 * Table by table: the rows are sent as JSON (keys in snake_case) and
 * `jsonb_populate_recordset` fills the columns, so uuid, date, timestamptz,
 * text[] and jsonb all convert in the database. A field the mock row has
 * that the table lacks is an error, not silently dropped: each table says
 * what it leaves out. The tables the server does not have yet are listed in
 * `PENDING`, which shrinks with every task (a test keeps the two lists
 * complete).
 */
import type pg from "pg";
import type { MockDb } from "@/mocks/types";

export type SeedLoadOptions = {
  /** Argon2id hash given to every user (the tests know the password). */
  passwordHash: string;
};

type Row = Record<string, unknown>;

type Spec = {
  mock: keyof MockDb;
  table: string;
  /** The mock keeps one object (the school), the table one row. */
  single?: boolean;
  /** Mock fields that have no column (and why, in the comment beside them). */
  omit?: readonly string[];
  /** Extra columns computed from the whole database. */
  extra?: (row: Row, db: MockDb, o: SeedLoadOptions) => Row;
};

/** In insertion order (foreign keys). `users.created_by` is deferred. */
export const SPECS: readonly Spec[] = [
  { mock: "currencies", table: "currencies" },
  {
    mock: "users",
    table: "users",
    extra: (row, db, o) => ({
      password_hash: o.passwordHash,
      must_change_password: db.mustChangePassword.includes(row.id as string),
      password_changed_at: db.mustChangePassword.includes(row.id as string)
        ? null
        : row.created_at,
    }),
  },
  { mock: "roles", table: "roles" },
  { mock: "permissions", table: "permissions" },
  { mock: "branches", table: "branches" },
  { mock: "userRoles", table: "user_roles" },
  // B2-2. `enabledModules` is the provider's ENABLED_MODULES, not a column (DEC-040).
  { mock: "school", table: "school_settings", single: true, omit: ["enabledModules"] },
  { mock: "branchCurrencySettings", table: "branch_currency_settings" },
  { mock: "exchangeRates", table: "exchange_rates" },
  { mock: "cashboxes", table: "cashboxes" },
  { mock: "academicYears", table: "academic_years" },
  { mock: "terms", table: "terms" },
  { mock: "stages", table: "stages" },
  { mock: "grades", table: "grades" },
  { mock: "sections", table: "sections" },
  // B2-3a. `fullName` is a generated column (DEC-016); the photo FK waits for attachments (B2-3c).
  { mock: "students", table: "students", omit: ["fullName"] },
  { mock: "guardians", table: "guardians" },
  { mock: "studentGuardians", table: "student_guardians" },
  { mock: "enrollments", table: "enrollments" },
  { mock: "studentSensitive", table: "student_sensitive" },
  { mock: "studentIdentity", table: "student_identity" },
  { mock: "familyAccounts", table: "family_accounts" },
];

/** MockDb keys with no server table yet, by the task that adds them. */
export const PENDING: Record<string, readonly (keyof MockDb)[]> = {
  // The audit read side (the AuditRepository) is built with the reports.
  "B3 audit read side": ["auditLogs"],
  "B2-3c": ["attachments"],
  "platforms module (later)": [
    "externalPlatforms",
    "externalRegistrations",
    "platformAssignments",
  ],
  "B2-4": [
    "feeItems",
    "charges",
    "priceListEntries",
    "paymentSchedules",
    "discountPresets",
    "chargeAdjustments",
    "discountSuggestionDismissals",
  ],
  "B3 (not in B2)": [
    "payments",
    "paymentLines",
    "paymentAllocations",
    "paymentRefunds",
    "paymentSequences",
    "cashMovements",
    "expenseCategories",
    "expenses",
    "cashDayClosings",
  ],
  "deferred modules": [
    "attendanceSessions",
    "attendanceRecords",
    "transportRoutes",
    "routeStops",
    "transportSubscriptions",
    "employees",
    "teacherAssignments",
  ],
  "folded into other tables": ["mustChangePassword", "studentSequence"],
};

export const pendingKeys = (): Set<string> =>
  new Set(Object.values(PENDING).flat() as string[]);

const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

const toSnake = (row: Row): Row =>
  Object.fromEntries(Object.entries(row).map(([k, v]) => [snake(k), v]));

async function columnsOf(c: pg.Pool | pg.PoolClient, table: string) {
  const r = await c.query<{ column_name: string }>(
    "select column_name from information_schema.columns where table_schema = 'public' and table_name = $1",
    [table],
  );
  return new Set(r.rows.map((x) => x.column_name));
}

/** Loads the seed as the database owner, in one transaction. */
export async function seedToSql(
  owner: pg.Pool,
  db: MockDb,
  o: SeedLoadOptions,
): Promise<void> {
  const client = await owner.connect();
  try {
    await client.query("begin");
    // The base migration may have added system roles; the seed brings its own.
    await client.query("delete from permissions");
    await client.query("delete from roles");
    // Reference currencies come with the migration too; the seed brings its own list.
    await client.query("delete from currencies");
    for (const spec of SPECS) {
      const raw = db[spec.mock] as unknown;
      const source = (spec.single ? [raw] : raw) as Row[];
      if (source.length === 0) continue;
      const cols = await columnsOf(client, spec.table);
      const omit = new Set((spec.omit ?? []).map(snake));
      const rows = source.map((r) => {
        const row = { ...toSnake(r), ...(spec.extra ? spec.extra(toSnake(r), db, o) : {}) };
        for (const k of Object.keys(row)) {
          if (omit.has(k)) delete row[k];
          else if (!cols.has(k))
            throw new Error(`seedToSql: ${spec.table}.${k} has no column (mock field ${spec.mock}.${k})`);
        }
        return row;
      });
      // Only the columns the rows carry: the others take their defaults.
      const list = [...new Set(rows.flatMap((r) => Object.keys(r)))].map((c) => `"${c}"`).join(", ");
      await client.query(
        `insert into ${spec.table} (${list}) select ${list} from jsonb_populate_recordset(null::${spec.table}, $1::jsonb)`,
        [JSON.stringify(rows)],
      );
    }
    // The student-number counter (a number in the mock, a row here).
    await client.query("update school_counters set last_value = $1 where name = 'student_number'", [
      db.studentSequence,
    ]);
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}
