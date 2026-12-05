import { useFormContext, useWatch } from "react-hook-form";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { deriveFullName } from "@/shared/names";
import { nameValuesToParts, type NameValues } from "./nameValues";

/**
 * First, father, grandfather (optional) and family name. The full name is
 * derived and only shown, never typed. Needs a form provider whose values
 * include NameValues.
 */
export function NameFields({ autoFocus = false }: { autoFocus?: boolean }) {
  const { control } = useFormContext<NameValues>();
  const values = useWatch({ control });
  const full = deriveFullName(
    nameValuesToParts({
      firstName: values.firstName ?? "",
      fatherName: values.fatherName ?? "",
      grandfatherName: values.grandfatherName ?? "",
      familyName: values.familyName ?? "",
    }),
  );
  return (
    <div className="grid gap-3">
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField
          control={control}
          name="firstName"
          label="الاسم الأول"
          required
          render={({ field, a11y }) => (
            <Input
              {...field}
              {...a11y}
              autoComplete="off"
              autoFocus={autoFocus}
            />
          )}
        />
        <FormField
          control={control}
          name="fatherName"
          label="اسم الأب"
          required
          render={({ field, a11y }) => (
            <Input {...field} {...a11y} autoComplete="off" />
          )}
        />
        <FormField
          control={control}
          name="grandfatherName"
          label="اسم الجد"
          hint="اختياري"
          render={({ field, a11y }) => (
            <Input {...field} {...a11y} autoComplete="off" />
          )}
        />
        <FormField
          control={control}
          name="familyName"
          label="اسم العائلة"
          required
          render={({ field, a11y }) => (
            <Input {...field} {...a11y} autoComplete="off" />
          )}
        />
      </div>
      <p className="text-small text-muted-foreground">
        الاسم الكامل:{" "}
        <span className="font-medium text-foreground">{full || "—"}</span>
      </p>
    </div>
  );
}
