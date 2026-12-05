import { useFieldArray, useFormContext } from "react-hook-form";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { SensitiveValues } from "./sensitiveValues";

/**
 * The structured health/private fields, shared by registration and the edit
 * sheet. Needs a surrounding form provider whose values include
 * SensitiveValues.
 */
export function SensitiveFields() {
  const { control } = useFormContext<SensitiveValues>();
  const restrictions = useFieldArray({ control, name: "pickupRestrictions" });
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          control={control}
          name="allergies"
          label="الحساسية"
          render={({ field, a11y }) => (
            <Input {...field} {...a11y} autoComplete="off" />
          )}
        />
        <FormField
          control={control}
          name="chronicConditions"
          label="الأمراض المزمنة"
          render={({ field, a11y }) => (
            <Input {...field} {...a11y} autoComplete="off" />
          )}
        />
      </div>
      <FormField
        control={control}
        name="medications"
        label="الأدوية"
        render={({ field, a11y }) => <Textarea {...field} {...a11y} rows={2} />}
      />

      <fieldset className="grid gap-3">
        <legend className="mb-1 text-small font-medium">
          قيود استلام الطالب
        </legend>
        <p className="text-caption text-muted-foreground">
          من لا يُسمح له باستلام الطالب، وسبب ذلك.
        </p>
        {restrictions.fields.map((item, index) => (
          <div
            key={item.id}
            className="grid items-start gap-3 sm:grid-cols-[1fr_1.5fr_auto]"
          >
            <FormField
              control={control}
              name={`pickupRestrictions.${index}.personName`}
              label="الاسم"
              render={({ field, a11y }) => (
                <Input {...field} {...a11y} autoComplete="off" />
              )}
            />
            <FormField
              control={control}
              name={`pickupRestrictions.${index}.reason`}
              label="السبب"
              render={({ field, a11y }) => (
                <Input {...field} {...a11y} autoComplete="off" />
              )}
            />
            <IconButton
              icon={<Trash2Icon />}
              label={`حذف القيد ${index + 1}`}
              type="button"
              className="sm:mt-6"
              onClick={() => restrictions.remove(index)}
            />
          </div>
        ))}
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => restrictions.append({ personName: "", reason: "" })}
          >
            <PlusIcon />
            إضافة قيد
          </Button>
        </div>
      </fieldset>

      <FormField
        control={control}
        name="otherNotes"
        label="ملاحظات أخرى"
        render={({ field, a11y }) => <Textarea {...field} {...a11y} rows={3} />}
      />
    </>
  );
}
