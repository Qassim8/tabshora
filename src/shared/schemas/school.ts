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
  systemKeys,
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

export const SchoolSettings = z.object({
  id: Id,
  name: z.string().min(1),
  logoUrl: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.email().nullable(),
  address: z.string().nullable(),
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

export const CreateBranchInput = Branch.omit({
  ...systemKeys,
  archivedAt: true,
});
export type CreateBranchInput = z.infer<typeof CreateBranchInput>;
export const UpdateBranchInput = CreateBranchInput.partial();
export type UpdateBranchInput = z.infer<typeof UpdateBranchInput>;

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
