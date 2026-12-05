import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useUpdateGuardian } from "@/hooks/queries";
import { preferredContactLabels } from "@/shared/labels";
import { formatPhoneDisplay, normalizePhone } from "@/shared/phone";
import { PreferredContact, type Guardian } from "@/shared/schemas";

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
  const form = useForm<Values>({
    resolver: zodResolver(Schema),
    defaultValues: {
      fullName: guardian.fullName,
      phone: formatPhoneDisplay(guardian.phone),
      altPhone: guardian.altPhone ? formatPhoneDisplay(guardian.altPhone) : "",
      email: guardian.email ?? "",
      address: guardian.address ?? "",
      preferredContact: guardian.preferredContact,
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
          render={({ field, a11y }) => (
            <Input
              {...field}
              {...a11y}
              dir="ltr"
              inputMode="tel"
              className="text-end"
            />
          )}
        />
        <FormField
          control={form.control}
          name="altPhone"
          label="رقم بديل"
          render={({ field, a11y }) => (
            <Input
              {...field}
              {...a11y}
              dir="ltr"
              inputMode="tel"
              className="text-end"
            />
          )}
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
    </FormSheet>
  );
}
