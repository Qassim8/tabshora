import { z } from "zod";
import { normalizePhone } from "@/shared/phone";
import {
  Id,
  ReceiptPaperSize,
  Timezone,
  type SchoolSettings,
} from "@/shared/schemas";

const text = (max: number) =>
  z.string().trim().max(max, `الحد الأقصى ${max} حرفاً`);

/** The school form keeps every text as a string ("" = not set); the output has nulls. */
export const SchoolFormSchema = z
  .object({
    name: z.string().trim().min(2, "اكتب اسم المدرسة").max(120),
    logoAttachmentId: Id.nullable(),
    phone: text(30),
    email: z
      .string()
      .trim()
      .refine((v) => v === "" || z.email().safeParse(v).success, {
        message: "بريد إلكتروني غير صالح",
      }),
    address: text(200),
    taxNumber: text(30),
    commercialRegister: text(30),
    receiptFooter: text(200),
    receiptPaperSize: ReceiptPaperSize,
    timezone: Timezone,
    defaultCountryCode: z.string().regex(/^[1-9]\d{0,2}$/, "اختر رمز الدولة"),
    referenceCurrency: z.string().regex(/^[A-Z]{3}$/, "اختر العملة"),
  })
  .superRefine((v, ctx) => {
    if (
      v.phone !== "" &&
      normalizePhone(v.phone, v.defaultCountryCode) === null
    )
      ctx.addIssue({
        code: "custom",
        path: ["phone"],
        message: "رقم الهاتف غير صالح",
      });
  })
  .transform((v) => ({
    ...v,
    phone: v.phone || null,
    email: v.email || null,
    address: v.address || null,
    taxNumber: v.taxNumber || null,
    commercialRegister: v.commercialRegister || null,
    receiptFooter: v.receiptFooter || null,
  }));

export type SchoolFormValues = z.input<typeof SchoolFormSchema>;
export type SchoolFormOutput = z.output<typeof SchoolFormSchema>;

export const schoolFormDefaults = (s: SchoolSettings): SchoolFormValues => ({
  name: s.name,
  logoAttachmentId: s.logoAttachmentId,
  phone: s.phone ?? "",
  email: s.email ?? "",
  address: s.address ?? "",
  taxNumber: s.taxNumber ?? "",
  commercialRegister: s.commercialRegister ?? "",
  receiptFooter: s.receiptFooter ?? "",
  receiptPaperSize: s.receiptPaperSize,
  timezone: s.timezone,
  defaultCountryCode: s.defaultCountryCode,
  referenceCurrency: s.referenceCurrency,
});
