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
 * sheet. Needs a surrounding form provider whose values are SensitiveValues,
 * or hold them under `base` («children.0.sensitive»).
 */
export function SensitiveFields({ base }: { base?: string }) {
  const { control } = useFormContext<SensitiveValues>();
  // Typed as the plain form; the prefix only says where in the values it sits.
  const at = <K extends string>(name: K) =>
    (base ? `${base}.${name}` : name) as K;
  const restrictions = useFieldArray({
    control,
    name: at("pickupRestrictions"),
  });
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          control={control}
          name={at("allergies")}
          label="الحساسية"
          render={({ field, a11y }) => (
            <Input {...field} {...a11y} autoComplete="off" />
          )}
        />
        <FormField
          control={control}
          name={at("chronicConditions")}
          label="الأمراض المزمنة"
          render={({ field, a11y }) => (
            <Input {...field} {...a11y} autoComplete="off" />
          )}
        />
      </div>
      <FormField
        control={control}
        name={at("medications")}
        label="الأدوية"
        render={({ field, a11y }) => <Textarea {...field} {...a11y} rows={2} />}
      />

      <fieldset className="grid gap-3">
        <legend className="mb-1 text-small font-medium">
          من لا يُسمح له باستلام الطالب
        </legend>
        <p className="text-caption text-muted-foreground">
          اكتب اسم الشخص وسبب المنع.
        </p>
        {restrictions.fields.map((item, index) => (
          <div
            key={item.id}
            className="grid items-start gap-3 sm:grid-cols-[1fr_1.5fr_auto]"
          >
            <FormField
              control={control}
              name={at(`pickupRestrictions.${index}.personName`)}
              label="الاسم"
              render={({ field, a11y }) => (
                <Input {...field} {...a11y} autoComplete="off" />
              )}
            />
            <FormField
              control={control}
              name={at(`pickupRestrictions.${index}.reason`)}
              label="السبب"
              render={({ field, a11y }) => (
                <Input {...field} {...a11y} autoComplete="off" />
              )}
            />
            <IconButton
              icon={<Trash2Icon />}
              label={`حذف الشخص ${index + 1}`}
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
            إضافة شخص
          </Button>
        </div>
      </fieldset>

      <FormField
        control={control}
        name={at("otherNotes")}
        label="ملاحظات أخرى"
        render={({ field, a11y }) => <Textarea {...field} {...a11y} rows={3} />}
      />
    </>
  );
}
