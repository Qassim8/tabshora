import { useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { usePermission } from "@/auth/usePermission";
import { useModule } from "@/hooks/useModule";
import { Combobox } from "@/components/ui/combobox";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useUpdateGuardian } from "@/hooks/queries";
import { useResidenceCountry } from "@/hooks/useResidenceCountry";
import { COUNTRY_OPTIONS } from "@/shared/countries";
import { checkDocument } from "@/shared/identity";
import { documentTypeLabels, preferredContactLabels } from "@/shared/labels";
import {
  formatPhoneDisplay,
  normalizePhone,
  toWesternDigits,
} from "@/shared/phone";
import {
  DocumentType,
  PreferredContact,
  type CountryCode,
  type Guardian,
} from "@/shared/schemas";

const Schema = z.object({
  fullName: z.string().trim().min(2, "اكتب اسم ولي الأمر"),
  phone: z
    .string()
    .trim()
    .refine((v) => normalizePhone(v) !== null, "أدخل رقم هاتف صالحاً"),
  altPhone: z
    .string()
    .trim()
    .refine(
      (v) => v === "" || normalizePhone(v) !== null,
      "الرقم البديل غير صالح",
    ),
  email: z
    .string()
    .trim()
    .refine(
      (v) => v === "" || z.email().safeParse(v).success,
      "البريد الإلكتروني غير صالح",
    ),
  address: z.string().trim(),
  preferredContact: PreferredContact,
  nationality: z.string(),
  documentType: z.string(),
  documentNumber: z.string().trim(),
});
type Values = z.infer<typeof Schema>;

type EditGuardianSheetProps = {
  guardian: Guardian;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** A guardian's own data. Their links to students are edited from each student. */
export function EditGuardianSheet({
  guardian,
  open,
  onOpenChange,
}: EditGuardianSheetProps) {
  const update = useUpdateGuardian();
  const identityOn = useModule("identity");
  const canIdentity = usePermission("update", "student_identity") && identityOn;
  const residence = useResidenceCountry();
  const schema = useMemo(
    () =>
      Schema.superRefine((v, ctx) => {
        if (!canIdentity || !v.documentNumber) return;
        if (!v.documentType) {
          ctx.addIssue({
            code: "custom",
            path: ["documentType"],
            message: "اختر نوع الوثيقة",
          });
          return;
        }
        const { errors } = checkDocument({
          documentType: v.documentType as DocumentType,
          documentNumber: v.documentNumber,
          nationality: (v.nationality || null) as CountryCode | null,
          residenceCountry: residence,
        });
        for (const message of errors)
          ctx.addIssue({ code: "custom", path: ["documentNumber"], message });
      }),
    [canIdentity, residence],
  );
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      fullName: guardian.fullName,
      phone: formatPhoneDisplay(guardian.phone),
      altPhone: guardian.altPhone ? formatPhoneDisplay(guardian.altPhone) : "",
      email: guardian.email ?? "",
      address: guardian.address ?? "",
      preferredContact: guardian.preferredContact,
      nationality: guardian.nationality ?? "",
      documentType: guardian.documentType ?? "",
      documentNumber: guardian.documentNumber ?? "",
    },
  });
  const blank = (s: string) => (s === "" ? null : s);

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="تعديل بيانات ولي الأمر"
      form={form}
      onSubmit={async (v) => {
        await update.mutateAsync({
          id: guardian.id,
          input: {
            fullName: v.fullName,
            phone: v.phone,
            altPhone: blank(v.altPhone),
            email: blank(v.email),
            address: blank(v.address),
            preferredContact: v.preferredContact,
            // Sent only by those allowed to; the service refuses it otherwise.
            ...(canIdentity
              ? {
                  nationality: (v.nationality || null) as CountryCode | null,
                  documentType: (v.documentType || null) as DocumentType | null,
                  documentNumber: blank(v.documentNumber),
                }
              : {}),
          },
        });
        toast.success("تم حفظ بيانات ولي الأمر");
        onOpenChange(false);
      }}
    >
      <FormField
        control={form.control}
        name="fullName"
        label="الاسم"
        required
        render={({ field, a11y }) => <Input {...field} {...a11y} />}
      />
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField
          control={form.control}
          name="phone"
          label="رقم الهاتف"
          required
          render={({ field, a11y }) => <PhoneInput {...field} {...a11y} />}
        />
        <FormField
          control={form.control}
          name="altPhone"
          label="رقم بديل"
          render={({ field, a11y }) => <PhoneInput {...field} {...a11y} />}
        />
      </div>
      <FormField
        control={form.control}
        name="email"
        label="البريد الإلكتروني"
        render={({ field, a11y }) => (
          <Input
            {...field}
            {...a11y}
            dir="ltr"
            type="email"
            className="text-end"
          />
        )}
      />
      <FormField
        control={form.control}
        name="preferredContact"
        label="وسيلة التواصل المفضلة"
        render={({ field, a11y }) => (
          <Select value={field.value} onValueChange={field.onChange}>
            <SelectTrigger {...a11y} className="w-full sm:w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PreferredContact.options.map((o) => (
                <SelectItem key={o} value={o}>
                  {preferredContactLabels[o]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />
      <FormField
        control={form.control}
        name="address"
        label="العنوان"
        render={({ field, a11y }) => <Textarea {...field} {...a11y} rows={2} />}
      />
      {canIdentity && (
        <fieldset className="grid gap-4">
          <legend className="mb-1 text-small font-medium">بيانات الهوية</legend>
          <div className="grid gap-5 sm:grid-cols-3">
            <FormField
              control={form.control}
              name="nationality"
              label="الجنسية"
              render={({ field, a11y }) => (
                <Combobox
                  {...a11y}
                  value={field.value || null}
                  onChange={(code) => field.onChange(code ?? "")}
                  options={COUNTRY_OPTIONS}
                  clearable
                  placeholder="اختر الجنسية"
                  searchPlaceholder="ابحث عن دولة"
                  emptyText="لا توجد دولة بهذا الاسم"
                />
              )}
            />
            <FormField
              control={form.control}
              name="documentType"
              label="نوع الوثيقة"
              render={({ field, a11y }) => (
                <Select
                  value={field.value || undefined}
                  onValueChange={field.onChange}
                >
                  <SelectTrigger {...a11y} className="w-full">
                    <SelectValue placeholder="اختر" />
                  </SelectTrigger>
                  <SelectContent>
                    {DocumentType.options.map((o) => (
                      <SelectItem key={o} value={o}>
                        {documentTypeLabels[o]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            <FormField
              control={form.control}
              name="documentNumber"
              label="رقم الوثيقة"
              render={({ field, a11y }) => (
                <Input
                  {...field}
                  {...a11y}
                  dir="ltr"
                  className="text-end"
                  autoComplete="off"
                  onChange={(e) => {
                    e.target.value = toWesternDigits(e.target.value);
                    field.onChange(e);
                  }}
                />
              )}
            />
          </div>
        </fieldset>
      )}
    </FormSheet>
  );
}
