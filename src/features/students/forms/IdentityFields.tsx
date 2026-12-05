import { useFormContext, useWatch } from "react-hook-form";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useDocumentDuplicateCheck } from "@/hooks/queries";
import { COUNTRY_OPTIONS } from "@/shared/countries";
import { checkDocument, normalizeDocumentNumber } from "@/shared/identity";
import { documentTypeLabels } from "@/shared/labels";
import { toWesternDigits } from "@/shared/phone";
import { DocumentType, type CountryCode, type Id } from "@/shared/schemas";
import type { IdentityValues } from "./identityValues";

type IdentityFieldsProps = {
  /** Where residence permits are issued (branch, else school country). */
  residenceCountry: CountryCode;
  /** The student being edited, so they do not match themselves. */
  excludeStudentId?: Id;
};

/**
 * Nationality, document, places and mother's name. Shared by the identity
 * sheet and the registration step; needs a form provider whose values
 * include IdentityValues. Format problems are blocked by the form schema;
 * unverified rules and duplicate documents are only shown here.
 */
export function IdentityFields({
  residenceCountry,
  excludeStudentId,
}: IdentityFieldsProps) {
  const { control } = useFormContext<IdentityValues>();
  const v = useWatch({ control });
  const typed = v.documentNumber ?? "";
  const debounced = useDebouncedValue(typed);

  const warnings =
    v.documentType && typed.trim()
      ? checkDocument({
          documentType: v.documentType,
          documentNumber: typed,
          nationality: v.nationality || null,
          residenceCountry,
        })
      : null;

  const duplicates = useDocumentDuplicateCheck({
    nationality: v.nationality || null,
    documentType: v.documentType || null,
    documentNumber: debounced ? normalizeDocumentNumber(debounced) : null,
    excludeStudentId,
  });
  const found =
    typed === debounced && duplicates.data
      ? duplicates.data
      : { matches: [], hiddenCount: 0 };

  return (
    <div className="grid gap-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField
          control={control}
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
          control={control}
          name="documentType"
          label="نوع الوثيقة"
          render={({ field, a11y }) => (
            <Select
              value={field.value || undefined}
              onValueChange={field.onChange}
            >
              <SelectTrigger {...a11y} className="w-full">
                <SelectValue placeholder="اختر نوع الوثيقة" />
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
          control={control}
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
        <FormField
          control={control}
          name="issuePlace"
          label="مكان الإصدار"
          render={({ field, a11y }) => (
            <Input {...field} {...a11y} autoComplete="off" />
          )}
        />
        <FormField
          control={control}
          name="issueDate"
          label="تاريخ الإصدار"
          render={({ field, a11y }) => (
            <DateInput
              {...a11y}
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
            />
          )}
        />
        <FormField
          control={control}
          name="expiryDate"
          label="تاريخ الانتهاء"
          hint="اختياري — بعض الوثائق لا تنتهي"
          render={({ field, a11y }) => (
            <DateInput
              {...a11y}
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
            />
          )}
        />
        <FormField
          control={control}
          name="placeOfBirth"
          label="مكان الميلاد"
          render={({ field, a11y }) => (
            <Input {...field} {...a11y} autoComplete="off" />
          )}
        />
        <FormField
          control={control}
          name="motherFullName"
          label="اسم الأم الكامل"
          render={({ field, a11y }) => (
            <Input {...field} {...a11y} autoComplete="off" />
          )}
        />
      </div>

      {warnings && warnings.errors.length === 0 && warnings.warnings.length > 0 && (
        <Notice tone="warning" title="تحقق من رقم الوثيقة">
          {warnings.warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </Notice>
      )}

      {(found.matches.length > 0 || found.hiddenCount > 0) && (
        <Notice tone="warning" title="رقم الوثيقة مسجل لطالب آخر">
          {found.matches.map((m) => (
            <p key={m.id}>
              {m.fullName}{" "}
              <span className="text-muted-foreground">
                ({m.studentNumber}
                {m.branchName ? ` — ${m.branchName}` : ""})
              </span>
            </p>
          ))}
          {found.hiddenCount > 0 && (
            <p className="text-muted-foreground">
              {found.matches.length > 0 ? "وعدد " : "يوجد "}
              {found.hiddenCount} آخر خارج صلاحياتك.
            </p>
          )}
          <p className="text-muted-foreground">
            قد يكون الأخوة يشتركون في وثيقة واحدة؛ تأكد قبل الحفظ.
          </p>
        </Notice>
      )}
    </div>
  );
}
