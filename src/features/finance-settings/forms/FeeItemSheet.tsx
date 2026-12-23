import { useState } from "react";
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
import { useSaveFeeItem } from "@/hooks/queries";
import { feeItemKindLabels } from "@/shared/labels";
import { changedFields } from "@/shared/patch";
import { FeeItemKind, type FeeItem } from "@/shared/schemas";

const Schema = z.object({
  name: z.string().trim().min(2, "اكتب اسم نوع الرسوم").max(60),
  kind: FeeItemKind,
});
type Values = z.infer<typeof Schema>;

/** Add or rename a fee item (school-wide, owner). */
export function FeeItemSheet({
  item,
  onOpenChange,
}: {
  item: FeeItem | null;
  onOpenChange: (open: boolean) => void;
}) {
  const save = useSaveFeeItem();
  // What the form was opened with: an edit saves only what differs (DEC-046).
  const [opened] = useState<Values>(() =>
    item
      ? { name: item.name, kind: item.kind }
      : { name: "", kind: "other" },
  );
  const form = useForm<Values>({
    resolver: zodResolver(Schema),
    defaultValues: opened,
  });
  return (
    <FormSheet
      open
      onOpenChange={onOpenChange}
      size="sm"
      title={item ? "تعديل نوع الرسوم" : "نوع رسوم جديد"}
      form={form}
      schoolWide
      submitLabel={item ? "حفظ نوع الرسوم" : "إضافة نوع الرسوم"}
      onSubmit={async (v) => {
        await save.mutateAsync(
          item
            ? { id: item.id, input: changedFields(opened, v) }
            : { id: null, input: v },
        );
        toast.success(item ? "تم حفظ نوع الرسوم" : "تمت إضافة نوع الرسوم");
        onOpenChange(false);
      }}
    >
      <FormField
        control={form.control}
        name="name"
        label="اسم نوع الرسوم"
        required
        hint="يظهر في رسوم الطالب وكشف الحساب."
        render={({ field, a11y }) => <Input {...field} {...a11y} />}
      />
      <FormField
        control={form.control}
        name="kind"
        label="النوع"
        hint="خصومات الإخوة تُحسب على الرسوم الدراسية."
        render={({ field, a11y }) => (
          <Select value={field.value} onValueChange={field.onChange}>
            <SelectTrigger {...a11y} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FeeItemKind.options.map((k) => (
                <SelectItem key={k} value={k}>
                  {feeItemKindLabels[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />
    </FormSheet>
  );
}
