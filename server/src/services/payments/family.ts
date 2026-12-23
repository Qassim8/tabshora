/** The payer's side of a receipt: what is open on them, and their figures with the new money on top. */
import { balanceOfCharge, liveAdjustments, yearNetPaid, scheduleStatus, type OpenCharge } from "@/shared/finance";
import type { AcademicYear, CurrencyCode, Id, IsoDate } from "@/shared/schemas";
import { ledgerOfLoaded, type LoadedFamily } from "../fees/families";
import { allocationKeys } from "../fees/settle";
import type { Q } from "./common";

/** The family's live charges in one currency with what is left on each, ready to be allocated on. */
export async function openChargesOf(q: Q, family: LoadedFamily, currency: CurrencyCode): Promise<OpenCharge[]> {
  const keys = await allocationKeys(q, family.account.id);
  return family.charges
    .filter((c) => c.currency === currency && c.lifecycle === "active")
    .map((c) => ({
      chargeId: c.id,
      kind: c.kind,
      chargedOn: c.chargedOn,
      studentNumber: keys.get(c.id)?.studentNumber ?? null,
      feeKind: keys.get(c.id)?.feeKind ?? null,
      currency,
      balanceMinor: balanceOfCharge(c, family.adjustments, family.money.allocations),
    }));
}

/** Everything still open on the payer: the most a payment may be. */
export const leftOn = (open: readonly OpenCharge[]): number => open.reduce((s, c) => s + Math.max(0, c.balanceMinor), 0);

/** The first payment date after `today` with something left on it. */
export function nextDueOf(family: LoadedFamily, academicYearId: AcademicYear["id"], currency: CurrencyCode, today: IsoDate, paidUntil?: IsoDate) {
  const schedule = family.schedules.find((s) => s.academicYearId === academicYearId && s.currency === currency);
  if (!schedule || schedule.lines.length === 0) return null;
  const { netMinor, paidMinor } = yearNetPaid(ledgerOfLoaded(family), academicYearId, currency, paidUntil);
  const line = scheduleStatus(schedule.lines, netMinor, paidMinor, today).lines.find((l) => l.remainingMinor > 0 && l.dueDate > today);
  return line ? { dueDate: line.dueDate, amountMinor: line.remainingMinor } : null;
}

/** «خصم من الراتب»: for families with a staff child, or for all by the policy. */
export function payrollAllowed(family: LoadedFamily, forAll: boolean): boolean {
  if (forAll) return true;
  const live = new Set<Id>(family.charges.filter((c) => c.lifecycle === "active").map((c) => c.id));
  return liveAdjustments(family.adjustments).some((a) => a.kind === "staff_child" && live.has(a.chargeId));
}
