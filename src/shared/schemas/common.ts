import { z } from "zod";

/** UUID primary/foreign key (PostgreSQL `uuid`). */
export const Id = z.uuid();
export type Id = z.infer<typeof Id>;

/** Calendar date without time: "YYYY-MM-DD" (PostgreSQL `date`). */
export const IsoDate = z.iso.date();
export type IsoDate = z.infer<typeof IsoDate>;

/** Timestamp with offset (PostgreSQL `timestamptz`). */
export const IsoDateTime = z.iso.datetime({ offset: true });
export type IsoDateTime = z.infer<typeof IsoDateTime>;

const isTimezone = (tz: string): boolean => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/** IANA time zone, e.g. "Asia/Riyadh". Decides what "today" is (DEC-011). */
export const Timezone = z
  .string()
  .min(1)
  .refine(isTimezone, "منطقة زمنية غير صالحة");
export type Timezone = z.infer<typeof Timezone>;
export const DEFAULT_TIMEZONE: Timezone = "Asia/Riyadh";

/** ISO 4217 code. Currencies are keyed by code, not UUID. */
export const CurrencyCode = z.string().regex(/^[A-Z]{3}$/);
export type CurrencyCode = z.infer<typeof CurrencyCode>;

/** Integer amount in minor units (PostgreSQL `bigint`). */
export const MinorAmount = z.int();

/** Exact decimal as string (PostgreSQL `numeric`), e.g. "3.75". */
export const DecimalString = z.string().regex(/^\d+(\.\d+)?$/);

export const Money = z.object({
  amountMinor: MinorAmount,
  currency: CurrencyCode,
});
export type Money = z.infer<typeof Money>;

export const Gender = z.enum(["male", "female"]);
export type Gender = z.infer<typeof Gender>;

/** Columns every table carries. */
export const auditFields = {
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  createdBy: Id,
};

/** Soft-archive instead of delete. */
export const archiveFields = {
  archivedAt: IsoDateTime.nullable(),
};

/** Keys stripped from an entity to get its create input. */
export const systemKeys = {
  id: true,
  createdAt: true,
  updatedAt: true,
  createdBy: true,
} as const;

export const SortDir = z.enum(["asc", "desc"]);

export const ListParams = z.object({
  page: z.int().min(1).default(1),
  pageSize: z.int().min(1).max(200).default(20),
  search: z.string().trim().optional(),
  sortBy: z.string().optional(),
  sortDir: SortDir.default("asc"),
});
export type ListParams = z.input<typeof ListParams>;

export type Paginated<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};

export const paginated = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    total: z.int().nonnegative(),
    page: z.int().min(1),
    pageSize: z.int().min(1),
  });
