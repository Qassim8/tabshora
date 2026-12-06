import { z } from "zod";
import { normalizePhone } from "@/shared/phone";
import {
  BRANCH_CODE_PATTERN,
  GenderPolicy,
  type Branch,
  type BranchInput,
} from "@/shared/schemas";

/** The select value that means "same as the school". */
export const INHERIT = "inherit";

export const BranchFormSchema = z
  .object({
    name: z.string().trim().min(2, "اكتب اسم الفرع").max(80),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(
        BRANCH_CODE_PATTERN,
        "الرمز من 2 إلى 6 أحرف لاتينية كبيرة أو أرقام",
      ),
    address: z.string().trim().max(200),
    phone: z.string().trim().max(30),
    genderPolicy: GenderPolicy,
    timezone: z.string(),
    defaultCountryCode: z.string(),
    operatingCurrency: z.string(),
  })
  .superRefine((v, ctx) => {
    const cc = v.defaultCountryCode === INHERIT ? "966" : v.defaultCountryCode;
    if (v.phone !== "" && normalizePhone(v.phone, cc) === null)
      ctx.addIssue({
        code: "custom",
        path: ["phone"],
        message: "رقم الهاتف غير صالح",
      });
  });

export type BranchFormValues = z.input<typeof BranchFormSchema>;
export type BranchFormOutput = z.output<typeof BranchFormSchema>;

export const branchFormDefaults = (b: Branch | null): BranchFormValues => ({
  name: b?.name ?? "",
  code: b?.code ?? "",
  address: b?.address ?? "",
  phone: b?.phone ?? "",
  genderPolicy: b?.genderPolicy ?? "mixed",
  timezone: b?.timezone ?? INHERIT,
  defaultCountryCode: b?.defaultCountryCode ?? INHERIT,
  operatingCurrency: b?.operatingCurrency ?? INHERIT,
});

/** The service input; the manager is kept as it is (set with the staff module). */
export const toBranchInput = (
  v: BranchFormOutput,
  managerEmployeeId: string | null,
): BranchInput => ({
  name: v.name,
  code: v.code,
  address: v.address || null,
  phone: v.phone || null,
  managerEmployeeId,
  genderPolicy: v.genderPolicy,
  timezone: v.timezone === INHERIT ? null : v.timezone,
  defaultCountryCode:
    v.defaultCountryCode === INHERIT ? null : v.defaultCountryCode,
  operatingCurrency:
    v.operatingCurrency === INHERIT ? null : v.operatingCurrency,
});
