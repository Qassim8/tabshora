/**
 * Pure rules of the expenses (DEC-030, DEC-050), used by the mock and the
 * server. A day ends by itself: nobody counts or closes it. What it holds is
 * corrected by whoever recorded it while it lasts, and afterwards only by
 * the accountant or the owner.
 */
import { can } from "./permissions";
import type { CashMovement, Expense, Grant, Id, IsoDate } from "./schemas";

/** The day of a receipt or an expense is over (the branch's own day). */
export const dayPassed = (date: IsoDate, today: IsoDate): boolean =>
  date < today;

/** Why a collector cannot cancel an earlier day's receipt (on the disabled button). */
export const CANCEL_PAST_NOTE =
  "إيصال من يوم سابق؛ يلغيه المحاسب أو المالك";

/** Why someone else's expense is refused, and an earlier day's one. */
export const EDIT_OWN_EXPENSE_ONLY = "يعدّل المصروفَ من سجّله، أو المحاسب";
export const PAST_EXPENSE =
  "مصروف من يوم سابق؛ يعدّله أو يلغيه المحاسب أو المالك";

/**
 * Who may correct (edit or cancel) this expense now: who recorded it, while
 * its day lasts, or anyone with `expenses:cancel`, any day.
 */
export function mayCorrectExpense(input: {
  expense: Pick<Expense, "status" | "branchId" | "createdBy" | "date">;
  today: IsoDate;
  grants: readonly Grant[];
  actorId: Id;
}): boolean {
  const { expense: e, today, grants, actorId } = input;
  if (e.status !== "recorded") return false;
  const target = { branchId: e.branchId };
  if (can(grants, "cancel", "expenses", target)) return true;
  return (
    !dayPassed(e.date, today) &&
    e.createdBy === actorId &&
    can(grants, "update", "expenses", target)
  );
}

/** Why it may not, in words. */
export const correctionRefusal = (
  expense: Pick<Expense, "date">,
  today: IsoDate,
): string =>
  dayPassed(expense.date, today) ? PAST_EXPENSE : EDIT_OWN_EXPENSE_ONLY;

/**
 * What editing an expense leaves behind: each replaced movement and the
 * reversal that undid it (movements are append-only, DEC-038). They cancel
 * out on the same day in the same method, so no list shows them; only the
 * expense's last movement, and its cancellation if there is one, says
 * anything. A reversal whose original is not among `rows` is a cancellation
 * and stays.
 */
export function editedAwayIds(
  rows: readonly Pick<
    CashMovement,
    "id" | "kind" | "sourceId" | "reversesMovementId" | "createdAt"
  >[],
): Set<Id> {
  const reversalOf = new Map<Id, Id>();
  const byExpense = new Map<Id, { id: Id; createdAt: string }[]>();
  for (const m of rows) {
    if (m.kind === "expense_reversal" && m.reversesMovementId)
      reversalOf.set(m.reversesMovementId, m.id);
    if (m.kind !== "expense" || !m.sourceId) continue;
    const own = byExpense.get(m.sourceId);
    if (own) own.push(m);
    else byExpense.set(m.sourceId, [m]);
  }
  const gone = new Set<Id>();
  for (const own of byExpense.values()) {
    if (own.length < 2) continue;
    const last =
      own.find((m) => !reversalOf.has(m.id)) ??
      [...own].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
    for (const m of own) {
      const back = reversalOf.get(m.id);
      if (m === last || !back) continue;
      gone.add(m.id);
      gone.add(back);
    }
  }
  return gone;
}

export type CategoryRef = { id: Id; name: string };

/** «نقل» and « نقل » are one category name. */
export const sameCategoryName = (a: string, b: string): boolean => {
  const n = (x: string) => x.trim().replace(/\s+/g, " ").toLowerCase();
  return n(a) === n(b);
};
