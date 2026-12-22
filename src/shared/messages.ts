/**
 * WhatsApp texts from the school's templates (no API: wa.me or the phone's
 * share sheet). Variables are Arabic words in braces so the person editing
 * the template reads them as they will print.
 *
 * Arabic mixed with numbers (DEC-043): WhatsApp guesses the direction of
 * each line, so every filled line starts with RLM, and the numbers inside
 * the filled values are isolated left to right. The marks are added to the
 * message only, never to the template or what is stored.
 */
import type {
  AccountSummary,
  CurrencyCode,
  IsoDate,
  ReceiptSnapshot,
} from "./schemas";
import { formatDateAr } from "./dates";
import { currencySymbol, formatMoney, money } from "./money";

export const MESSAGE_VARIABLES = [
  { key: "الاسم", hint: "اسم ولي الأمر" },
  { key: "المبلغ", hint: "المبلغ المستلم، أو المتأخر في التذكير" },
  { key: "المتبقي", hint: "المتبقي بعد الدفعة" },
  { key: "الموعد_القادم", hint: "الموعد القادم ومبلغه (يختفي إن لم يوجد)" },
  { key: "المدرسة", hint: "اسم المدرسة" },
  { key: "التاريخ", hint: "تاريخ الدفعة" },
  { key: "رقم_الإيصال", hint: "رقم الإيصال" },
] as const;

export type MessageVariable = (typeof MESSAGE_VARIABLES)[number]["key"];
export type MessageValues = Partial<Record<MessageVariable, string>>;

/** Plain text money: no direction marks (they show as boxes in some apps). */
export const plainMoney = (amountMinor: number, currency: CurrencyCode) =>
  formatMoney(money(amountMinor, currency)).replace(
    /[\u200e\u200f\u061c]/g,
    "",
  );

/** Right-to-left mark, left-to-right isolate and the end of an isolate. */
export const RLM = "\u200f";
export const LRI = "\u2066";
export const PDI = "\u2069";

/** The values that carry numbers; names are words and are left as written. */
const NUMERIC_VARIABLES: ReadonlySet<string> = new Set<MessageVariable>([
  "المبلغ",
  "المتبقي",
  "الموعد_القادم",
  "التاريخ",
  "رقم_الإيصال",
]);

/**
 * A run of digits or Latin letters with what holds it together («1,000.00»،
 * «US$»، «RCPT-RYD-2627-000123»). Spaces and Arabic end it, and so does the
 * sentence's own full stop.
 */
const LTR_RUN =
  /[+\-−]?[0-9A-Za-z$€£¥](?:[0-9A-Za-z$€£¥%.,:/_-]*[0-9A-Za-z$€£¥%])?/g;

export const isolateNumbers = (text: string) =>
  text.replace(LTR_RUN, (run) => `${LRI}${run}${PDI}`);

/** RLM at the start of every line that says something. */
export const rightToLeftLines = (text: string) =>
  text
    .split("\n")
    .map((line) => (line ? `${RLM}${line}` : line))
    .join("\n");

/** The text without direction marks (to show it, or to compare it). */
export const stripDirectionMarks = (text: string) =>
  text.replace(/[\u200e\u200f\u061c\u2066-\u2069]/g, "");

/**
 * Fills {المتغير} with its value; an unknown or missing one becomes empty.
 * Spaces left by an empty variable are folded and the ends trimmed, and a
 * line that had only empty values goes (also «العنوان:» with nothing after).
 */
export function renderTemplate(
  template: string,
  values: MessageValues,
): string {
  const lines = template.split(/\r?\n/).flatMap((line) => {
    let variables = 0;
    let filledIn = 0;
    const text = line
      .replace(/\{([^{}]+)\}/g, (_, key: string) => {
        const name = key.trim();
        const v = values[name as MessageVariable] ?? "";
        variables += 1;
        if (v) filledIn += 1;
        return NUMERIC_VARIABLES.has(name) ? isolateNumbers(v) : v;
      })
      .replace(/[ \t]{2,}/g, " ")
      .replace(/ +([.،,])/g, "$1")
      // "ر.س." then the template's own full stop: keep one.
      .replace(/(?<!\.)\.\.(?!\.)/g, ".")
      .trim();
    const gone =
      variables > 0 && filledIn === 0 && (text === "" || text.endsWith(":"));
    return gone ? [] : [text];
  });
  return rightToLeftLines(lines.join("\n").trim());
}

const nextDueText = (
  next: { dueDate: IsoDate; amountMinor: number } | null,
  currency: CurrencyCode,
) =>
  next
    ? `الموعد القادم: ${formatDateAr(next.dueDate)} بمبلغ ${plainMoney(next.amountMinor, currency)}.`
    : "";

/**
 * The Bankak line of a receipt, from its frozen lines (DEC-032):
 * «تحويل بنكك: 150,000.00 ج.س بسعر 600 ج.س لكل 1 ر.س = 250.00 ر.س».
 * Empty when no line was paid in pounds.
 */
export function bankakNotes(
  lines: readonly ReceiptSnapshot["lines"][number][],
  currency: CurrencyCode,
): string[] {
  return lines.flatMap((l) =>
    l.foreign
      ? [
          `تحويل بنكك: ${plainMoney(l.foreign.amountMinor, l.foreign.currency)} بسعر ${l.foreign.rate} ${currencySymbol(l.foreign.currency)} لكل 1 ${currencySymbol(currency)} = ${plainMoney(l.amountMinor, currency)}`,
        ]
      : [],
  );
}

/** The receipt message, from the receipt's frozen copy. */
export function receiptMessage(
  template: string,
  receipt: Pick<
    ReceiptSnapshot,
    "payer" | "amountMinor" | "totals" | "nextDue" | "school"
  > &
    Partial<Pick<ReceiptSnapshot, "lines">>,
  payment: {
    number: string | null;
    receivedOn: IsoDate;
    currency: CurrencyCode;
  },
): string {
  const c = payment.currency;
  const text = renderTemplate(template, {
    الاسم: receipt.payer.fullName,
    المبلغ: plainMoney(receipt.amountMinor, c),
    المتبقي: plainMoney(receipt.totals.remainingMinor, c),
    الموعد_القادم: nextDueText(receipt.nextDue, c),
    المدرسة: receipt.school.name,
    التاريخ: formatDateAr(payment.receivedOn),
    رقم_الإيصال: payment.number ?? "",
  });
  // A Bankak payment names the pounds and the rate under the message.
  const notes = bankakNotes(receipt.lines ?? [], c);
  return notes.length > 0
    ? `${text}\n${rightToLeftLines(notes.map(isolateNumbers).join("\n"))}`
    : text;
}

/**
 * The overdue reminder: undefined when nothing is late (the chat then opens
 * empty). Several currencies are joined with «و».
 */
export function reminderMessage(
  template: string,
  payerName: string,
  summaries: readonly AccountSummary[],
  schoolName: string,
): string | undefined {
  const late = summaries.filter((s) => s.hasSchedule && s.overdueMinor > 0);
  if (late.length === 0) return undefined;
  return renderTemplate(template, {
    الاسم: payerName,
    المبلغ: late.map((s) => plainMoney(s.overdueMinor, s.currency)).join(" و"),
    المتبقي: late
      .map((s) => plainMoney(s.remainingMinor, s.currency))
      .join(" و"),
    المدرسة: schoolName,
  });
}

/**
 * The message of «تحصيل الشهر» for one row: the late text when it is late,
 * else the «موعد هذا الشهر» one, quoting the amount the row asks for.
 */
export function monthReminderMessage(
  templates: { reminder: string; dueSoon: string },
  row: { guardianName: string; askMinor: number; currency: CurrencyCode; late: boolean },
  schoolName: string,
): string {
  return renderTemplate(row.late ? templates.reminder : templates.dueSoon, {
    الاسم: row.guardianName,
    المبلغ: plainMoney(row.askMinor, row.currency),
    المدرسة: schoolName,
  });
}

/** Sample values for the settings preview. */
export function sampleReceipt(schoolName: string, currency: CurrencyCode) {
  return {
    receipt: {
      payer: { guardianId: "", fullName: "عبدالله محمد الشهري", phone: "" },
      amountMinor: 100000,
      totals: {
        netMinor: 1500000,
        paidMinor: 600000,
        remainingMinor: 900000,
        overdueMinor: 0,
        creditMinor: 0,
      },
      nextDue: { dueDate: "2027-01-01", amountMinor: 300000 },
      school: {
        name: schoolName,
        logoAttachmentId: null,
        address: null,
        phone: null,
        taxNumber: null,
        commercialRegister: null,
        footer: null,
      },
    },
    payment: { number: "RCPT-RYD-2627-000123", receivedOn: "2026-12-04", currency },
  };
}

/**
 * The cash day statement sent to the management (DEC-030). An internal
 * report, not a parent message: fixed wording, no template.
 */
export function closingMessage(c: {
  schoolName: string;
  branchName: string;
  date: IsoDate;
  currency: CurrencyCode;
  expectedMinor: number;
  countedMinor: number;
  differenceMinor: number;
  handedOverMinor: number;
  carriedMinor: number;
}): string {
  const m = (v: number) => plainMoney(v, c.currency);
  const diff =
    c.differenceMinor === 0
      ? "بلا فرق"
      : `${c.differenceMinor < 0 ? "عجز" : "زيادة"} ${m(Math.abs(c.differenceMinor))}`;
  return [
    `بيان إقفال الصندوق — ${c.branchName}، ${c.schoolName}`,
    `اليوم: ${formatDateAr(c.date)}`,
    `المتوقع: ${m(c.expectedMinor)}`,
    `المعدود: ${m(c.countedMinor)} (${diff})`,
    `المُسلَّم للإدارة: ${m(c.handedOverMinor)}`,
    `المرحَّل لليوم التالي: ${m(c.carriedMinor)}`,
    "البيان مرفق بصيغة PDF.",
  ].join("\n");
}
