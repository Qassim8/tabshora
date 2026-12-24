/**
 * PostgreSQL errors → AppError, in one place (docs/server/02-api.md §4).
 * Business rules live in the services; this catches what the database itself
 * refuses (duplicates, checks, the immutability triggers) and says it in words.
 */
import { AppError } from "@/shared/errors";
import { ATTENDANCE_CHANGED } from "@/shared/attendance";
import { CANTEEN_DAY_TAKEN } from "@/shared/canteen";
import { EMAIL_TAKEN_MESSAGE } from "@/shared/userRules";

type PgError = {
  code?: string;
  constraint?: string;
  hint?: string;
  message?: string;
};

const isPg = (e: unknown): e is PgError =>
  typeof e === "object" && e !== null && typeof (e as PgError).code === "string";

/** What the user reads when this unique index refuses a row. */
export const UNIQUE_MESSAGES: Record<string, string> = {
  users_email_key: EMAIL_TAKEN_MESSAGE,
  user_roles_unique_idx: "هذا الدور مسند للمستخدم في هذا النطاق من قبل",
  branches_code_key: "رمز الفرع مستخدم لفرع آخر",
  sections_name_live_idx: "يوجد شعبة بهذا الاسم لهذا الصف",
  academic_years_one_current_idx: "تغيّر العام الحالي في عملية أخرى؛ حاول مرة أخرى",
  terms_year_order_key: "تعارضت الفترات؛ حاول مرة أخرى",
  roles_key_key: "مفتاح الدور مستخدم من قبل",
  payments_bankak_reference_idx:
    "رقم عملية بنكك هذا مسجَّل في إيصال آخر؛ تأكد أن التحويل لم يُسجَّل من قبل",
  cash_closings_live_idx: "هذا اليوم مقفل من قبل",
  cash_movements_reverses_idx: "أُلغي هذا المبلغ أو عُدِّل من قبل؛ حدّث الصفحة",
  expense_categories_name_idx: "يوجد تصنيف بهذا الاسم",
  canteen_revenues_live_idx: CANTEEN_DAY_TAKEN,
  attendance_sessions_day_idx: ATTENDANCE_CHANGED,
  payments_idempotency_key_key: "مفتاح منع التكرار مستخدم لسند آخر",
  idempotency_keys_pkey: "مفتاح منع التكرار مستخدم من قبل",
};

/** Codes PostgreSQL gives to a transaction that lost a race and may simply run again. */
export const isRetryable = (e: unknown): boolean =>
  isPg(e) && (e.code === "40001" || e.code === "40P01");

/**
 * The AppError for a database error, or null when it is not one we translate
 * (the caller then treats it as a server error).
 */
export function translateDbError(e: unknown): AppError | null {
  if (e instanceof AppError) return e;
  if (!isPg(e)) return null;
  if (e.code === "23505")
    return new AppError(
      "conflict",
      (e.constraint && UNIQUE_MESSAGES[e.constraint]) || "هذه البيانات مسجَّلة من قبل",
    );
  if (e.code === "23514") return new AppError("validation", "قيمة غير مقبولة؛ راجع البيانات وحاول مرة أخرى");
  // A number past the column's range (a rate or an amount typed with too many digits).
  if (e.code === "22003") return new AppError("validation", "رقم أكبر من المسموح؛ راجع المبلغ والسعر");
  if (e.code === "23503") return new AppError("conflict", "مرتبط ببيانات أخرى؛ لا يمكن إكمال العملية");
  // The immutability triggers raise P0001 with HINT 'tabshora:<reason>'.
  if (e.code === "P0001" && e.hint?.startsWith("tabshora:"))
    return new AppError("conflict", triggerMessage(e));
  if (isRetryable(e)) return new AppError("conflict", "تعارضت العملية مع أخرى متزامنة؛ حاول مرة أخرى");
  return null;
}

const TRIGGER_MESSAGES: Record<string, string> = {
  "tabshora:immutable": "هذا السجل لا يُعدَّل ولا يُحذف",
  "tabshora:bankak_reference": "رقم عملية بنكك لا يطابق الإيصال؛ أعد المحاولة",
};

function triggerMessage(e: PgError): string {
  return (e.hint && TRIGGER_MESSAGES[e.hint]) || "العملية غير مسموحة في حالة هذا السجل";
}
