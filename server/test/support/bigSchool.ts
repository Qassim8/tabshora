/**
 * A school the size the product is for (B3-3): families with their children,
 * fees, discounts, payment dates and receipts, added to the test seed's
 * branches and years. Everything follows from the family's number, so two
 * runs give the same school. The money is consistent: no fee is paid beyond
 * its net, and reversals cancel what they point at.
 */
import crypto from "node:crypto";
import type pg from "pg";
import type { Seed } from "@/mocks/seed";
import { addMonths } from "@/shared/finance";
import { SEED_TODAY } from "@/mocks/seed";

type Row = Record<string, unknown>;
const FIRST = ["محمد", "أحمد", "آمنة", "إبراهيم", "سارة", "عثمان", "هدى", "يوسف", "مريم", "خالد", "ليلى", "عمر"];
const LAST = ["الأمين", "بابكر", "الطيب", "إدريس", "عبد الله", "حسن", "الفاضل", "أبو زيد", "الشيخ", "مكي", "عوض"];
/** A fixed scramble of a number into 0..k-1. */
const pick = (n: number, k: number) => crypto.createHash("md5").update(String(n)).digest().readUInt32BE(0) % k;

async function fill(c: pg.PoolClient, table: string, rows: Row[]) {
  if (rows.length === 0) return;
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))].join(", ");
  await c.query(`insert into ${table} (${cols}) select ${cols} from jsonb_populate_recordset(null::${table}, $1::jsonb)`, [JSON.stringify(rows)]);
}

export async function addBigSchool(pool: pg.Pool, seed: Seed, families: number): Promise<Record<string, number>> {
  const { db, users, scenarios } = seed;
  const by = { created_by: users.owner };
  const year = db.academicYears.find((y) => y.id === scenarios.currentYear)!;
  const lastYear = db.academicYears.filter((y) => y.endDate < year.startDate).sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  const feeItems = db.feeItems.slice(0, 2);
  const boxes = db.cashboxes.filter((b) => b.archivedAt === null && db.sections.some((s) => s.branchId === b.branchId && s.academicYearId === year.id));
  const t: Record<string, Row[]> = {};
  const add = (table: string, row: Row) => {
    const id = crypto.randomUUID();
    (t[table] ??= []).push({ id, ...row, ...by });
    return id;
  };

  let neighbour: string | null = null;
  for (let i = 0; i < families; i++) {
    const r = (salt: number, k: number) => pick(i * 1000 + salt, k);
    const box = boxes[i % boxes.length]!;
    const sections = db.sections.filter((s) => s.branchId === box.branchId && s.academicYearId === year.id);
    const name = `${FIRST[r(1, 12)]} ${FIRST[r(2, 12)]} ${LAST[r(3, 11)]}`;
    const guardian = add("guardians", { full_name: name, phone: `+9665${String(10_000_000 + i)}` });
    const mother = add("guardians", { full_name: `أم ${FIRST[r(4, 12)]} ${LAST[r(5, 11)]}`, phone: `+9665${String(20_000_000 + i)}` });
    const family = add("family_accounts", { guardian_id: guardian, payer_number: `BIG-${i}` });
    const currency = box.currency;
    const open: { id: string; left: number }[] = [];
    let net = 0;
    for (let k = 0; k <= r(6, 3); k++) {
      const student = add("students", {
        student_number: `BIG-${i}-${k}`, first_name: FIRST[r(10 + k, 12)], father_name: name.split(" ")[0], family_name: LAST[r(3, 11)],
        gender: "male", birth_date: `201${r(20 + k, 9)}-0${1 + r(30 + k, 9)}-15`, status: "active",
      });
      add("student_guardians", { student_id: student, guardian_id: guardian, relation: "father", is_payer: true, is_primary_contact: true });
      add("student_guardians", { student_id: student, guardian_id: mother, relation: "mother", is_payer: false, is_primary_contact: false });
      // A payer who is also an uncle in the family before, of another branch.
      if (k === 0) {
        if (neighbour && i % 9 === 4) add("student_guardians", { student_id: neighbour, guardian_id: guardian, relation: "uncle", is_payer: false, is_primary_contact: false });
        neighbour = student;
      }
      const section = sections[r(40 + k, sections.length)]!;
      const enrollment = add("enrollments", { student_id: student, academic_year_id: year.id, section_id: section.id, branch_id: box.branchId, status: "active", start_date: year.startDate });
      for (const [j, item] of feeItems.entries()) {
        const gross = (j === 0 ? 800_000 : 150_000) + r(50 + k, 10) * 10_000;
        const cancelled = r(60 + 10 * k + j, 40) === 0;
        const charge = add("charges", {
          family_account_id: family, student_id: student, enrollment_id: enrollment, academic_year_id: year.id, branch_id: box.branchId, fee_item_id: item.id,
          kind: "fee", description: item.name, amount_minor: gross, currency, charged_on: year.startDate, lifecycle: cancelled ? "cancelled" : "active",
          ...(cancelled ? { cancel_reason: "سُجّل خطأً", cancelled_by: users.owner, cancelled_at: `${year.startDate}T09:00:00Z` } : {}),
        });
        let left = gross;
        if (j === 0 && r(70 + k, 4) === 0) {
          const off = add("charge_adjustments", { charge_id: charge, kind: "manual", amount_minor: -80_000, reason: "خصم" });
          left -= 80_000;
          if (r(80 + k, 5) === 0) {
            add("charge_adjustments", { charge_id: charge, kind: "manual", amount_minor: 80_000, reason: "إلغاء", reverses_adjustment_id: off });
            left += 80_000;
          }
        }
        if (!cancelled) {
          open.push({ id: charge, left });
          net += left;
        }
      }
    }
    // What was left of last year, for some.
    if (lastYear && r(7, 6) === 0) {
      const id = add("charges", {
        family_account_id: family, academic_year_id: lastYear.id, branch_id: box.branchId, kind: "opening_balance", description: "رصيد سابق",
        amount_minor: 60_000, currency, charged_on: lastYear.startDate, lifecycle: "active",
      });
      open.unshift({ id, left: 60_000 });
    }
    // Most agreed on dates: one before the year, then monthly.
    if (r(8, 10) > 0 && net > 0) {
      const schedule = add("payment_schedules", { family_account_id: family, academic_year_id: year.id, currency });
      const parts = 4 + r(9, 6);
      // Agreed before a discount, or for part of the fees only: the dates and the net differ.
      const agreed = net + [200_000, -100_000, 0, 0, 0][r(92, 5)]!;
      for (let n = 0; n < parts; n++)
        add("payment_schedule_lines", {
          schedule_id: schedule, position: n + 1, due_date: addMonths(year.startDate, n), label: `الدفعة ${n + 1}`,
          amount_minor: n === parts - 1 ? agreed - Math.floor(agreed / parts) * n : Math.floor(agreed / parts),
        });
    }
    const receipts = r(90, 7);
    for (let n = 0; n < receipts; n++) {
      const receivedOn = [addMonths(year.startDate, n), SEED_TODAY].sort()[0]!;
      const amount = 100_000 + r(100 + n, 8) * 25_000;
      const fate = r(110 + n, 20);
      const at = `${receivedOn}T08:00:00Z`;
      const cancelled = fate === 0;
      const payment = add("payments", {
        number: `BIG-${i}-${n}`, sequence_no: 100_000 + i * 10 + n, branch_id: box.branchId, academic_year_id: year.id, family_account_id: family, cashbox_id: box.id,
        status: cancelled ? "cancelled" : "approved", currency, received_on: receivedOn, idempotency_key: crypto.randomUUID(),
        verification_token_hash: `\\x${crypto.randomBytes(32).toString("hex")}`, verification_key_version: 1, receipt: {}, approved_by: users.owner, approved_at: at,
        ...(cancelled ? { cancel_reason: "إيصال خاطئ", cancelled_by: users.owner, cancelled_at: at } : {}),
      });
      add("payment_lines", { payment_id: payment, method: "bank_transfer", currency, amount_minor: amount, reference: `T${i}-${n}` });
      let rest = amount;
      const rows: { id: string; charge: { id: string; left: number }; part: number }[] = [];
      for (const charge of open) {
        const part = Math.min(rest, charge.left);
        if (part <= 0) continue;
        rows.push({ id: add("payment_allocations", { payment_id: payment, charge_id: charge.id, amount_minor: part }), charge, part });
        charge.left -= part;
        rest -= part;
      }
      const undo = (x: (typeof rows)[number], part: number) => {
        add("payment_allocations", { payment_id: payment, charge_id: x.charge.id, amount_minor: -part, reverses_allocation_id: x.id });
        x.charge.left += part;
      };
      if (cancelled) for (const x of rows) undo(x, x.part);
      else if (fate === 1 && rows[0] && rows[0].part > 10_000) {
        add("payment_refunds", { payment_id: payment, amount_minor: 10_000, currency, method: "bank_transfer", reason: "استرداد", refunded_on: receivedOn });
        undo(rows[0], 10_000);
      }
    }
    for (let n = 0; n < r(91, 3); n++)
      add("audit_logs", { actor_id: users.owner, action: "family.remind", entity_type: "family_account", entity_id: family, branch_id: box.branchId, at: `${addMonths(year.startDate, n + 1)}T10:00:00Z` });
  }

  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("alter table payment_lines disable trigger payment_line_guard");
    const order = [
      "guardians", "family_accounts", "students", "student_guardians", "enrollments", "charges", "charge_adjustments", "payment_schedules",
      "payment_schedule_lines", "payments", "payment_lines", "payment_allocations", "payment_refunds", "audit_logs",
    ];
    for (const table of order) {
      const rows = t[table] ?? [];
      if (table === "payment_schedule_lines") for (const x of rows) delete x.created_by;
      if (table === "audit_logs") for (const x of rows) delete x.created_by;
      await fill(c, table, rows);
    }
    await c.query("alter table payment_lines enable trigger payment_line_guard");
    await c.query("commit");
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
  // Autovacuum does this in a real database within a minute of such a load.
  await pool.query("analyze");
  return Object.fromEntries(Object.entries(t).map(([k, rows]) => [k, rows.length]));
}
