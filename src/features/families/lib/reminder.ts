import { formatMoney, money } from "@/shared/money";
import { whatsappUrl } from "@/shared/phone";
import type { AccountSummary } from "@/shared/schemas";

/**
 * The WhatsApp message to a payer (DEC-028): a polite reminder of the
 * overdue amounts when there are any, otherwise an empty chat.
 */
export function reminderText(
  payerName: string,
  summaries: readonly AccountSummary[],
): string | undefined {
  const overdue = summaries
    .filter((s) => s.hasSchedule && s.overdueMinor > 0)
    // Without the direction marks the display adds: a plain message text.
    .map((s) =>
      formatMoney(money(s.overdueMinor, s.currency)).replace(/[‎‏؜]/g, ""),
    );
  if (overdue.length === 0) return undefined;
  return `السلام عليكم ${payerName}، نذكّركم بمبلغ متأخر من رسوم الأبناء قدره ${overdue.join(" و")}. شكراً لكم.`;
}

export function reminderUrl(
  phone: string,
  payerName: string,
  summaries: readonly AccountSummary[],
): string | null {
  return whatsappUrl(phone, reminderText(payerName, summaries));
}
