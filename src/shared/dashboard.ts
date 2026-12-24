/**
 * «الرئيسية» (DEC-051), pure and shared by the mock and the server: which home
 * a user gets, and the figures from the rows each side reads.
 */
import { addDays } from "./dates";
import { accountingFigures, type LedgerFact } from "./journal";
import { can } from "./permissions";
import { collectedSign, reportPeriod, type DueFact } from "./reports";
import type {
  CurrencyCode,
  Gender,
  Grant,
  Id,
  IsoDate,
  MoneyFigures,
  PaymentMethod,
  StudentsDashboard,
} from "./schemas";

/* ---------- whose home ---------- */

export type HomeProfile =
  | "management"
  | "finance"
  | "students"
  | "attendance"
  | "basic";

/**
 * By what the user may do, never by the role's name, so a role the school
 * edits later still gets the home of its work:
 * - runs the school (its settings), or reads the reports without taking money:
 *   the owner, the general manager, the branch manager;
 * - takes the money: the accountant and the finance clerk;
 * - keeps the students' files: student affairs;
 * - records attendance: the teacher.
 */
export function homeProfile(grants: readonly Grant[]): HomeProfile {
  if (can(grants, "view", "school_settings")) return "management";
  if (can(grants, "create", "payments")) return "finance";
  if (can(grants, "view", "reports")) return "management";
  if (can(grants, "update", "students")) return "students";
  if (can(grants, "create", "attendance")) return "attendance";
  return "basic";
}

/* ---------- money ---------- */

export const DAILY_DAYS = 14;

/** The same days of the month before `today`: from its 1st to today's day, or its end. */
export function sameDaysLastMonth(today: IsoDate): { from: IsoDate; to: IsoDate } {
  const last = reportPeriod("month", addDays(`${today.slice(0, 7)}-01`, -1));
  const to = `${last.from.slice(0, 7)}-${today.slice(8, 10)}`;
  return { from: last.from, to: to < last.to ? to : last.to };
}

/** One block per currency, in the order given, then any other the ledger holds. */
export function moneyFigures(input: {
  today: IsoDate;
  currencies: readonly CurrencyCode[];
  facts: readonly LedgerFact[];
  due: readonly Omit<DueFact, "branchId">[];
}): MoneyFigures[] {
  const { today, facts, due } = input;
  const month = reportPeriod("month", today);
  const before = sameDaysLastMonth(today);
  return accountingFigures({
    period: month,
    today,
    currencies: input.currencies,
    facts,
  }).map((f) => {
    const own = facts.filter((x) => x.currency === f.currency);
    const collected = (from: IsoDate, to: IsoDate) =>
      own.reduce(
        (s, x) =>
          x.occurredOn >= from && x.occurredOn <= to
            ? s + collectedSign(x.kind) * x.amountMinor
            : s,
        0,
      );
    const methods = new Map<PaymentMethod, number>();
    for (const x of own) {
      const sign = collectedSign(x.kind);
      if (sign === 0 || x.occurredOn < month.from || x.occurredOn > month.to)
        continue;
      methods.set(x.method, (methods.get(x.method) ?? 0) + sign * x.amountMinor);
    }
    const asked = due.filter((x) => x.currency === f.currency);
    return {
      currency: f.currency,
      todayMinor: collected(today, today),
      monthMinor: f.collectedMinor,
      lastMonthMinor: collected(before.from, before.to),
      dueMinor: asked.reduce((s, x) => s + x.dueMinor, 0),
      arrearsMinor: asked.reduce((s, x) => s + x.arrearsMinor, 0),
      spentMinor: f.spentMinor,
      netMinor: f.netMinor,
      daily: Array.from({ length: DAILY_DAYS }, (_, i) => {
        const date = addDays(today, i - DAILY_DAYS + 1);
        return { date, amountMinor: collected(date, date) };
      }),
      monthly: f.monthly,
      methods: [...methods]
        .filter(([, amountMinor]) => amountMinor !== 0)
        .map(([method, amountMinor]) => ({ method, amountMinor }))
        .sort(
          (a, b) =>
            b.amountMinor - a.amountMinor || a.method.localeCompare(b.method),
        ),
      expenses: f.expenses,
    };
  });
}

/* ---------- students ---------- */

/** One placement of the year. */
export type PlacementFact = {
  studentId: Id;
  gender: Gender;
  gradeId: Id;
  active: boolean;
  withdrawn: boolean;
  startDate: IsoDate;
  endDate: IsoDate | null;
  /** The student was enrolled in a year before this one. */
  returning: boolean;
};

export function studentFigures(input: {
  today: IsoDate;
  year: { startDate: IsoDate; endDate: IsoDate };
  placements: readonly PlacementFact[];
  /** In the school's order. */
  grades: readonly { id: Id; name: string }[];
  sections: number;
}): StudentsDashboard {
  const { today, year, placements } = input;
  // One active placement a year (DEC-020), so rows and students are the same.
  const active = placements.filter((p) => p.active);
  const boys = (list: readonly PlacementFact[]) =>
    list.filter((p) => p.gender === "male").length;

  const end = today < year.endDate ? today : year.endDate;
  const byMonth: StudentsDashboard["byMonth"] = [];
  for (
    let first = `${year.startDate.slice(0, 7)}-01`;
    first <= end;
    first = addDays(reportPeriod("month", first).to, 1)
  ) {
    const last = reportPeriod("month", first).to;
    const on = last < end ? last : end;
    byMonth.push({
      month: first.slice(0, 7),
      count: new Set(
        placements
          .filter(
            (p) =>
              p.startDate <= on && (p.endDate === null || p.endDate >= on),
          )
          .map((p) => p.studentId),
      ).size,
    });
  }

  return {
    today,
    active: active.length,
    boys: boys(active),
    girls: active.length - boys(active),
    fresh: active.filter((p) => !p.returning).length,
    withdrawn: new Set(
      placements.filter((p) => p.withdrawn).map((p) => p.studentId),
    ).size,
    sections: input.sections,
    byMonth,
    byGrade: input.grades.flatMap((g) => {
      const own = active.filter((p) => p.gradeId === g.id);
      return own.length === 0
        ? []
        : [
            {
              gradeId: g.id,
              name: g.name,
              boys: boys(own),
              girls: own.length - boys(own),
            },
          ];
    }),
  };
}

/** The home lists this many of the last operations. */
export const HOME_ACTIVITY = 6;
