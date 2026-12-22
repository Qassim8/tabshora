/**
 * The paid side of a family's ledger. Payments and allocations do not exist
 * on the server yet (B3): the default source answers "nothing was paid" and
 * refuses to write. Every money rule already runs on this source, so B3 only
 * replaces the default with queries, and the tests replace it with a fake to
 * exercise the rules that need paid money.
 */
import type { AllocationRow } from "@/shared/finance";
import type { CurrencyCode, Id, IsoDate } from "@/shared/schemas";
import type { Db, Tx } from "../../db";
import type { Ctx } from "../setup/common";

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

export type MoneySource = {
  of(q: Db | Tx, familyId: Id): Promise<FamilyMoney>;
  /** Appends rows (never edits); returns their ids in order. */
  writeAllocations(tx: Tx, rows: NewAllocation[]): Promise<Id[]>;
};

export const NO_PAYMENTS: MoneySource = {
  of: async () => ({ payments: [], allocations: [] }),
  writeAllocations: async () => {
    throw new Error("payments are not on the server yet (B3)");
  },
};

export const moneyOf = (ctx: Pick<Ctx, "money">): MoneySource => ctx.money ?? NO_PAYMENTS;
