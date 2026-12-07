import { z } from "zod";
import { COUNTRY_CODE_PATTERN, DEFAULT_COUNTRY_CODE } from "../phone";
import { defaultEnabledModules, ModuleKey } from "../modules";
import {
  archiveFields,
  auditFields,
  CurrencyCode,
  DecimalString,
  DEFAULT_TIMEZONE,
  Id,
  IsoDate,
  IsoDateTime,
  Timezone,
} from "./common";
import { CountryCode } from "./identity";

export const Currency = z.object({
  code: CurrencyCode,
  nameAr: z.string().min(1),
  symbol: z.string().min(1),
  decimals: z.int().min(0).max(4),
  isActive: z.boolean(),
});
export type Currency = z.infer<typeof Currency>;

/* ---------- finance policies (DEC-027: settings, not code) ---------- */

export const WithdrawalPolicy = z.enum(["keep_full", "waive_unpaid"]);
export type WithdrawalPolicy = z.infer<typeof WithdrawalPolicy>;
export const RefundPolicy = z.enum(["none", "manual", "family_credit"]);
export type RefundPolicy = z.infer<typeof RefundPolicy>;

export const DefaultSchedule = z.object({
  mode: z.enum(["single", "installments", "none"]),
  count: z.int().min(2, "دفعتان على الأقل").max(12, "12 دفعة على الأكثر"),
  intervalMonths: z.int().min(1).max(6),
});
export type DefaultSchedule = z.infer<typeof DefaultSchedule>;

/**
 * Who is "the Nth child" for sibling discounts: enrollment = by each child's
 * first enrollment in the school (ties by student number); age = eldest first.
 */
export const SiblingOrderBy = z.enum(["enrollment", "age"]);
export type SiblingOrderBy = z.infer<typeof SiblingOrderBy>;

export const FinancePolicy = z.object({
  /** keep_full: a withdrawn child's remaining stays family debt. */
  withdrawalPolicy: WithdrawalPolicy,
  /**
   * none: no credit balance (DEC-010); manual: an excess waits for a refund
   * recorded from collection; family_credit: an excess becomes family credit.
   */
  refundPolicy: RefundPolicy,
  /** Role keys allowed to grant discounts (with fees:update). */
  discountGrantRoles: z.array(z.string().regex(/^[a-z_]+$/)).min(1),
  allowOpeningBalance: z.boolean(),
  defaultSchedule: DefaultSchedule,
  siblingOrderBy: SiblingOrderBy,
});
export type FinancePolicy = z.infer<typeof FinancePolicy>;

export const DEFAULT_FINANCE_POLICY: FinancePolicy = {
  withdrawalPolicy: "keep_full",
  refundPolicy: "none",
  discountGrantRoles: ["owner", "accountant", "finance_affairs"],
  allowOpeningBalance: true,
  defaultSchedule: { mode: "installments", count: 5, intervalMonths: 1 },
  siblingOrderBy: "enrollment",
};

export const SchoolSettings = z.object({
  id: Id,
  name: z.string().min(1),
  /** The logo: an uploaded square image (attachment). */
  logoAttachmentId: Id.nullable(),
  /** E.164 (DEC-013). */
  phone: z.string().nullable(),
  email: z.email().nullable(),
  address: z.string().nullable(),
  /** Printed in the receipt header when set. */
  taxNumber: z.string().nullable(),
  commercialRegister: z.string().nullable(),
  /** A line under the receipt (thanks, refund terms...). */
  receiptFooter: z.string().nullable(),
  /** Currency used for school-wide consolidated reports. */
  referenceCurrency: CurrencyCode,
  /** IANA zone for "today" (due dates, attendance). Branches may override. */
  timezone: Timezone.default(DEFAULT_TIMEZONE),
  /** Country calling code (no "+") assumed for local phone numbers. */
  defaultCountryCode: z
    .string()
    .regex(COUNTRY_CODE_PATTERN)
    .default(DEFAULT_COUNTRY_CODE),
  /** ISO country of the school: residence permits follow its rules (shared/identity). */
  country: CountryCode.default("SA"),
  /** Provider-controlled switch of product modules (DEC-019). */
  enabledModules: z.array(ModuleKey).default(defaultEnabledModules),
  financePolicy: FinancePolicy.default(DEFAULT_FINANCE_POLICY),
  ...auditFields,
});
export type SchoolSettings = z.infer<typeof SchoolSettings>;

export const BranchStatus = z.enum(["active", "suspended"]);
export const GenderPolicy = z.enum(["mixed", "boys", "girls", "separated"]);
export type GenderPolicy = z.infer<typeof GenderPolicy>;

export const Branch = z.object({
  id: Id,
  code: z.string().regex(/^[A-Z0-9]{2,6}$/),
  name: z.string().min(1),
  address: z.string().nullable(),
  phone: z.string().nullable(),
  managerEmployeeId: Id.nullable(),
  status: BranchStatus,
  genderPolicy: GenderPolicy,
  /** null = inherit the school's reference currency. */
  operatingCurrency: CurrencyCode.nullable(),
  /** null = inherit the school's timezone. */
  timezone: Timezone.nullable().default(null),
  /** null = inherit the school's default country code. */
  defaultCountryCode: z
    .string()
    .regex(COUNTRY_CODE_PATTERN)
    .nullable()
    .default(null),
  /** null = inherit the school's country. */
  country: CountryCode.nullable().default(null),
  ...auditFields,
  ...archiveFields,
});
export type Branch = z.infer<typeof Branch>;

const optionalText = (max: number) =>
  z.string().trim().max(max, `الحد الأقصى ${max} حرفاً`).nullable();

/** The school profile form. Phone is normalised by the service. */
export const UpdateSchoolInput = z.object({
  name: z.string().trim().min(2, "اكتب اسم المدرسة").max(120),
  logoAttachmentId: Id.nullable(),
  phone: optionalText(30),
  email: z.email("بريد إلكتروني غير صالح").nullable(),
  address: optionalText(200),
  taxNumber: optionalText(30),
  commercialRegister: optionalText(30),
  receiptFooter: optionalText(200),
  timezone: Timezone,
  defaultCountryCode: z
    .string()
    .regex(COUNTRY_CODE_PATTERN, "رمز الدولة أرقام فقط، مثل 966"),
  /** The school's currency; locked once a financial record exists. */
  referenceCurrency: CurrencyCode,
});
export type UpdateSchoolInput = z.infer<typeof UpdateSchoolInput>;

/** Branch code: printed in receipt numbers, so short, Latin and upper case. */
export const BRANCH_CODE_PATTERN = /^[A-Z0-9]{2,6}$/;

/** Create or edit a branch. */
export const BranchInput = z.object({
  name: z.string().trim().min(2, "اكتب اسم الفرع").max(80),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(BRANCH_CODE_PATTERN, "الرمز من 2 إلى 6 أحرف لاتينية كبيرة أو أرقام"),
  address: optionalText(200),
  phone: optionalText(30),
  managerEmployeeId: Id.nullable(),
  genderPolicy: GenderPolicy,
  /** null = the school's. */
  timezone: Timezone.nullable(),
  defaultCountryCode: z
    .string()
    .regex(COUNTRY_CODE_PATTERN, "رمز الدولة أرقام فقط، مثل 966")
    .nullable(),
  /** null = the school's currency (only offered with multi_currency). */
  operatingCurrency: CurrencyCode.nullable(),
});
export type BranchInput = z.infer<typeof BranchInput>;

/** Currencies a branch accepts (one row per branch + currency). */
export const BranchCurrencySetting = z.object({
  id: Id,
  branchId: Id,
  currency: CurrencyCode,
  acceptsPayments: z.boolean(),
  acceptsExpenses: z.boolean(),
  ...auditFields,
});
export type BranchCurrencySetting = z.infer<typeof BranchCurrencySetting>;

/** 1 `baseCurrency` = `rate` `quoteCurrency`. */
export const ExchangeRate = z.object({
  id: Id,
  baseCurrency: CurrencyCode,
  quoteCurrency: CurrencyCode,
  rate: DecimalString,
  effectiveFrom: IsoDate,
  enteredBy: Id,
  createdAt: IsoDateTime,
});
export type ExchangeRate = z.infer<typeof ExchangeRate>;

export const CreateExchangeRateInput = ExchangeRate.omit({
  id: true,
  enteredBy: true,
  createdAt: true,
}).refine((r) => r.baseCurrency !== r.quoteCurrency, {
  message: "عملة الأساس يجب أن تختلف عن عملة التسعير",
});
export type CreateExchangeRateInput = z.infer<typeof CreateExchangeRateInput>;

/**
 * Copy of the rate used, stored on the financial row itself so later
 * edits to ExchangeRate never change history.
 */
export const RateSnapshot = z.object({
  exchangeRateId: Id.nullable(),
  baseCurrency: CurrencyCode,
  quoteCurrency: CurrencyCode,
  rate: DecimalString,
  effectiveFrom: IsoDate,
});
export type RateSnapshot = z.infer<typeof RateSnapshot>;
