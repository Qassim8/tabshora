import { reminderMessage } from "@/shared/messages";
import { whatsappUrl } from "@/shared/phone";
import {
  DEFAULT_MESSAGE_TEMPLATES,
  type AccountSummary,
  type SchoolSettings,
} from "@/shared/schemas";

type School = Pick<SchoolSettings, "name" | "messageTemplates"> | undefined;

/**
 * The WhatsApp message to a payer (DEC-028), from the school's reminder
 * template: the overdue amounts when there are any, otherwise an empty chat.
 */
export function reminderText(
  payerName: string,
  summaries: readonly AccountSummary[],
  school?: School,
): string | undefined {
  return reminderMessage(
    school?.messageTemplates.reminder ?? DEFAULT_MESSAGE_TEMPLATES.reminder,
    payerName,
    summaries,
    school?.name ?? "",
  );
}

export function reminderUrl(
  phone: string,
  payerName: string,
  summaries: readonly AccountSummary[],
  school?: School,
): string | null {
  return whatsappUrl(phone, reminderText(payerName, summaries, school));
}
