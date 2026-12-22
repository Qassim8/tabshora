/**
 * The paid side of a family's ledger, read from the receipts: the one source
 * of "what was paid" for every figure and every money rule on the server.
 * Nothing stores a paid amount or a status; both come from these rows and the
 * shared functions.
 */
import crypto from "node:crypto";
import { sql } from "kysely";
import type { AllocationRow } from "@/shared/finance";
import type { CurrencyCode, Id, IsoDate } from "@/shared/schemas";
import type { Db, Tx } from "../../db";
import { day, ts } from "../setup/common";

export type FamilyMoney = {
  /** Approved payments of the family, with what the school still holds of each. */
  payments: { id: Id; currency: CurrencyCode; receivedOn: IsoDate; heldMinor: number }[];
  /** Allocation rows that count (of payments past draft), reversals included. */
  allocations: (AllocationRow & { receivedOn: IsoDate })[];
};

export type NewAllocation = {
  paymentId: Id;
  chargeId: Id;
  /** Negative for a reversal row. */
  amountMinor: number;
  reversesAllocationId: Id | null;
  createdBy: Id;
  createdAt: Date;
};

/** In two queries, however many families are asked for. */
export async function moneyOfFamilies(q: Db | Tx, familyIds: readonly Id[]): Promise<Map<Id, FamilyMoney>> {
  const out = new Map<Id, FamilyMoney>(familyIds.map((id) => [id, { payments: [], allocations: [] }]));
  if (familyIds.length === 0) return out;
  const payments = await sql<{ id: Id; familyId: Id; currency: string; receivedOn: string; held: string }>`
    select p.id, p.family_account_id as "familyId", p.currency, p.received_on as "receivedOn",
      coalesce((select sum(coalesce(l.converted_amount_minor, l.amount_minor)) from payment_lines l where l.payment_id = p.id), 0)
      - coalesce((select sum(r.amount_minor) from payment_refunds r where r.payment_id = p.id), 0) as held
    from payments p
    where p.family_account_id = any(${[...familyIds]}::uuid[]) and p.status = 'approved'
    order by p.created_at, p.id`.execute(q);
  for (const p of payments.rows)
    out.get(p.familyId)?.payments.push({ id: p.id, currency: p.currency.trim(), receivedOn: day(p.receivedOn), heldMinor: Number(p.held) });
  const rows = await sql<{
    id: Id; familyId: Id; paymentId: Id; chargeId: Id; amountMinor: number; reversesAllocationId: Id | null; createdAt: Date; receivedOn: string;
  }>`
    select a.id, p.family_account_id as "familyId", a.payment_id as "paymentId", a.charge_id as "chargeId", a.amount_minor as "amountMinor",
      a.reverses_allocation_id as "reversesAllocationId", a.created_at as "createdAt", p.received_on as "receivedOn"
    from payment_allocations a join payments p on p.id = a.payment_id
    where p.family_account_id = any(${[...familyIds]}::uuid[]) and p.status <> 'draft'
    order by a.created_at, a.id`.execute(q);
  for (const { familyId, ...a } of rows.rows)
    out.get(familyId)?.allocations.push({ ...a, amountMinor: Number(a.amountMinor), createdAt: ts(a.createdAt), receivedOn: day(a.receivedOn) });
  return out;
}

export async function familyMoney(q: Db | Tx, familyId: Id): Promise<FamilyMoney> {
  return (await moneyOfFamilies(q, [familyId])).get(familyId) ?? { payments: [], allocations: [] };
}

/** Appends rows (never edits); returns their ids in order. */
export async function writeAllocations(tx: Tx, rows: readonly NewAllocation[]): Promise<Id[]> {
  if (rows.length === 0) return [];
  const withIds = rows.map((r) => ({ id: crypto.randomUUID(), ...r }));
  await tx.insertInto("paymentAllocations").values(withIds).execute();
  return withIds.map((r) => r.id);
}
