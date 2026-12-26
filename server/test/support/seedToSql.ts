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
import crypto from "node:crypto";
import type pg from "pg";
import type { MockDb } from "@/mocks/types";
import { BANKAK_CURRENCY, normalizeBankakRef } from "@/shared/bankak";
import { receiptYearOf } from "@/shared/receiptNumber";
import type { Attachment, ForeignAmount } from "@/shared/schemas";
import { createFileStore } from "../../src/files/store";
import { storageKeyOf } from "../../src/services/attachments";
import { currentKeyVersion, receiptToken, receiptTokenHash, type ReceiptKeys } from "../../src/services/payments/token";

export type SeedLoadOptions = {
  /** Argon2id hash given to every user (the tests know the password). */
  passwordHash: string;
  /** Where the seed's files are written (the mock keeps them as data URLs). */
  filesDir: string;
  /** The server's receipt keys: the seed's receipts get codes it can give again. */
  receiptKeys: ReceiptKeys;
};

type Row = Record<string, unknown>;

/** The bytes of a data URL, base64 or percent-encoded (the demo's SVG placeholders). */
export function dataUrlToBytes(dataUrl: string): Buffer {
  const comma = dataUrl.indexOf(",");
  const body = dataUrl.slice(comma + 1);
  return dataUrl.slice(0, comma).endsWith(";base64")
    ? Buffer.from(body, "base64")
    : Buffer.from(decodeURIComponent(body), "utf8");
}

type Spec = {
  mock: keyof MockDb;
  table: string;
  /** The mock keeps one object (the school), the table one row. */
  single?: boolean;
  /** Mock fields that have no column (and why, in the comment beside them). */
  omit?: readonly string[];
  /** Extra columns computed from the whole database. */
  extra?: (row: Row, db: MockDb, o: SeedLoadOptions) => Row;
  /** A list inside each mock row that is a child table here (its `position` is the index + 1). */
  child?: { field: string; table: string; fk: string };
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
  // B2-3c, before the rows that point at a file. The bytes go to disk.
  {
    mock: "attachments",
    table: "attachments",
    omit: ["dataUrl"],
    extra: (row) => {
      const bytes = dataUrlToBytes(row.data_url as string);
      return {
        size_bytes: bytes.length,
        sha256: `\\x${crypto.createHash("sha256").update(bytes).digest("hex")}`,
        storage_key: storageKeyOf(row.id as string, row.mime_type as Attachment["mimeType"]),
      };
    },
  },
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
  // B2-3a. `fullName` is a generated column (DEC-016).
  { mock: "students", table: "students", omit: ["fullName"] },
  { mock: "guardians", table: "guardians" },
  { mock: "studentGuardians", table: "student_guardians" },
  { mock: "enrollments", table: "enrollments" },
  { mock: "studentSensitive", table: "student_sensitive" },
  { mock: "studentIdentity", table: "student_identity" },
  { mock: "familyAccounts", table: "family_accounts" },
  // B2-3b: the fees a registration writes (the screens that edit them are B2-4).
  { mock: "feeItems", table: "fee_items" },
  { mock: "priceListEntries", table: "price_list_entries" },
  { mock: "discountPresets", table: "discount_presets" },
  { mock: "charges", table: "charges" },
  { mock: "chargeAdjustments", table: "charge_adjustments" },
  { mock: "discountSuggestionDismissals", table: "discount_suggestion_dismissals" },
  // The dates are a child table here, a `lines` array in the mock.
  {
    mock: "paymentSchedules",
    table: "payment_schedules",
    omit: ["lines"],
    child: { field: "lines", table: "payment_schedule_lines", fk: "schedule_id" },
  },
  // B3-1. The number's year and counter value are columns; the mock's code is
  // replaced by the server's own, of which only the digest is kept.
  {
    mock: "payments",
    table: "payments",
    omit: ["verificationToken"],
    extra: (row, db, o) => {
      const approved = row.approved_at !== null;
      const year = receiptYearOf(db.academicYears, row.received_on as string);
      const bankak = db.paymentLines.find((l) => l.paymentId === row.id && l.method === "bankak_sdg");
      return {
        academic_year_id: year?.id,
        sequence_no: approved ? Number((row.number as string).split("-").at(-1)) : null,
        bankak_reference: bankak ? normalizeBankakRef(bankak.reference ?? "") : null,
        verification_key_version: approved ? currentKeyVersion(o.receiptKeys) : null,
        verification_token_hash: approved
          ? `\\x${receiptTokenHash(receiptToken(o.receiptKeys, row.id as string)).toString("hex")}`
          : null,
      };
    },
  },
  {
    mock: "paymentLines",
    table: "payment_lines",
    omit: ["foreign"],
    extra: (row, db) => {
      const p = db.payments.find((x) => x.id === row.payment_id);
      const f = (row.foreign ?? null) as ForeignAmount | null;
      return {
        created_at: p?.createdAt,
        created_by: p?.createdBy,
        foreign_currency: f?.currency ?? null,
        foreign_amount_minor: f?.amountMinor ?? null,
        foreign_rate: f?.rate ?? null,
      };
    },
  },
  { mock: "paymentAllocations", table: "payment_allocations" },
  { mock: "paymentRefunds", table: "payment_refunds" },
  // B3-2, before the movements that point at them.
  { mock: "expenseCategories", table: "expense_categories" },
  { mock: "expenses", table: "expenses" },
  { mock: "canteenRevenues", table: "canteen_revenues" },
  { mock: "canteenPurchases", table: "canteen_purchases" },
  { mock: "attendanceSessions", table: "attendance_sessions" },
  { mock: "attendanceRecords", table: "attendance_records" },
  { mock: "cashMovements", table: "cash_movements" },
];

/** MockDb keys with no server table yet, by the task that adds them. */
export const PENDING: Record<string, readonly (keyof MockDb)[]> = {
  // The audit read side (the AuditRepository) is built with the reports.
  "B3 audit read side": ["auditLogs"],
  "platforms module (later)": [
    "externalPlatforms",
    "externalRegistrations",
    "platformAssignments",
  ],
  "deferred modules": [
    "transportRoutes",
    "routeStops",
    "transportSubscriptions",
    "employees",
    "teacherAssignments",
  ],
  "folded into other tables": ["mustChangePassword", "accountLocks", "studentSequence", "payerSequence", "paymentSequences"],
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

async function insertRows(c: pg.PoolClient, table: string, rows: Row[]) {
  // Only the columns the rows carry: the others take their defaults.
  const list = [...new Set(rows.flatMap((r) => Object.keys(r)))].map((k) => `"${k}"`).join(", ");
  await c.query(
    `insert into ${table} (${list}) select ${list} from jsonb_populate_recordset(null::${table}, $1::jsonb)`,
    [JSON.stringify(rows)],
  );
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
    // Reference currencies come with the migration too; the seed brings its own
    // list. The pound stays when the seed has none: the mock's Bankak lines name
    // it without a currency row, here it is a foreign key.
    await client.query("delete from currencies where code <> $1 or $2", [
      BANKAK_CURRENCY,
      db.currencies.some((c) => c.code === BANKAK_CURRENCY),
    ]);
    // The seed's receipts come already approved, their lines after them.
    await client.query("alter table payment_lines disable trigger payment_line_guard");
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
      await insertRows(client, spec.table, rows);
      if (spec.child) {
        const { field, table, fk } = spec.child;
        const childCols = await columnsOf(client, table);
        const children = source.flatMap((r) =>
          ((r[field] ?? []) as Row[]).map((line, i) => {
            const row = { ...toSnake(line), [fk]: r.id, position: i + 1 };
            for (const k of Object.keys(row))
              if (!childCols.has(k)) throw new Error(`seedToSql: ${table}.${k} has no column (mock field ${spec.mock}.${field}.${k})`);
            return row;
          }),
        );
        if (children.length > 0) await insertRows(client, table, children);
      }
    }
    await client.query("alter table payment_lines enable trigger payment_line_guard");
    // The student-number counter (a number in the mock, a row here).
    await client.query("update school_counters set last_value = $1 where name = 'student_number'", [
      db.studentSequence,
    ]);
    await client.query("update school_counters set last_value = $1 where name = 'payer_number'", [db.payerSequence]);
    // The receipt counters (`branch/year` -> last number; a row per pair here).
    for (const [key, last] of Object.entries(db.paymentSequences)) {
      const [branch, year] = key.split("/");
      await client.query("insert into receipt_counters (branch_id, academic_year_id, last_value) values ($1, $2, $3)", [
        branch,
        year,
        last,
      ]);
    }
    const files = createFileStore(o.filesDir);
    for (const a of db.attachments)
      await files.write(storageKeyOf(a.id, a.mimeType), dataUrlToBytes(a.dataUrl));
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}
