import { formatDateAr } from "@/shared/dates";
import type { HomeBranchCash } from "@/shared/schemas";

/** What a branch's cash needs a look at, in plain words, most urgent first. */
export function cashAlerts(b: HomeBranchCash): string[] {
  const out: string[] = [];
  const [first] = b.unclosedDays;
  if (first)
    out.push(
      b.unclosedDays.length > 1
        ? `لم يُقفل يوم ${formatDateAr(first)} وأيام أخرى: ${b.unclosedDays.length - 1}`
        : `لم يُقفل يوم ${formatDateAr(first)}`,
    );
  if (b.recentDifferences > 0)
    out.push(`فروق في الصندوق آخر 30 يوماً: ${b.recentDifferences}`);
  return out;
}
