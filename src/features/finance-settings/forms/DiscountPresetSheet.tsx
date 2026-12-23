import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/ui/money-input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useSaveDiscountPreset } from "@/hooks/queries";
import { adjustmentKindLabels } from "@/shared/labels";
import { changedFields } from "@/shared/patch";
import {
  DiscountKind,
  type CurrencyCode,
  type DiscountPreset,
  type DiscountPresetInput,
  type DiscountPresetPatch,
} from "@/shared/schemas";

const NO_ORDER = "none";
const SIBLING_ORDERS = [2, 3, 4, 5] as const;

const Schema = z
  .object({
    name: z.string().trim().min(2, "اكتب اسم الخصم").max(60),
    kind: DiscountKind,
    type: z.enum(["amount", "percent"]),
    percent: z.number().nullable(),
    amountMinor: z.int().nullable(),
    currency: z.string().nullable(),
    siblingOrderAtLeast: z.int().min(2).nullable(),
  })
  .superRefine((v, ctx) => {
    if (
      v.type === "percent" &&
      !(v.percent && v.percent > 0 && v.percent <= 100)
    )
      ctx.addIssue({
        code: "custom",
        path: ["percent"],
        message: "النسبة بين 0 و100",
      });
    if (v.type === "amount" && !(v.amountMinor && v.amountMinor > 0))
      ctx.addIssue({
        code: "custom",
        path: ["amountMinor"],
        message: "أدخل مبلغ الخصم",
      });
  });
type Values = z.infer<typeof Schema>;

const inputOf = (v: Values): DiscountPresetInput => ({
  name: v.name,
  kind: v.kind,
  type: v.type,
  value: v.type === "percent" ? (v.percent ?? 0) : (v.amountMinor ?? 0),
  currency: v.type === "amount" ? v.currency : null,
  siblingOrderAtLeast: v.siblingOrderAtLeast,
});

/**
 * What an edit saves (DEC-046): the changed fields. The kind of value, the
 * value and its currency are one thing: 10 means nothing without its «٪».
 */
const patchOf = (opened: Values, now: Values): DiscountPresetPatch => {
  const input = inputOf(now);
  const patch = changedFields(inputOf(opened), input);
  if ("type" in patch || "value" in patch || "currency" in patch)
    return {
      ...patch,
      type: input.type,
      value: input.value,
      currency: input.currency,
    };
  return patch;
};

/**
 * A ready-made discount (DEC-025): a percent or an amount in one currency,
 * optionally suggested from the Nth child of a family. Suggestions are
 * shown at registration and on the family account, never applied alone.
 */
export function DiscountPresetSheet({
  preset,
  currencies,
  onOpenChange,
}: {
  preset: DiscountPreset | null;
  /** Currencies an amount preset may use (the school's and its branches'). */
  currencies: CurrencyCode[];
  onOpenChange: (open: boolean) => void;
}) {
  const save = useSaveDiscountPreset();
  const [opened] = useState<Values>(() => ({
    name: preset?.name ?? "",
    kind: preset?.kind ?? "sibling",
    type: preset?.type ?? "percent",
    percent: preset?.type === "percent" ? preset.value : null,
    amountMinor: preset?.type === "amount" ? preset.value : null,
    currency: preset?.currency ?? currencies[0] ?? null,
    siblingOrderAtLeast: preset?.siblingOrderAtLeast ?? null,
  }));
  const form = useForm<Values>({
    resolver: zodResolver(Schema),
    defaultValues: opened,
  });
  const [type, currency] = useWatch({
    control: form.control,
    name: ["type", "currency"],
  });

  return (
    <FormSheet
      open
      onOpenChange={onOpenChange}
      size="sm"
      title={preset ? "تعديل الخصم الجاهز" : "خصم جاهز جديد"}
      form={form}
      schoolWide
      submitLabel={preset ? "حفظ الخصم" : "إضافة الخصم"}
      onSubmit={async (v) => {
        await save.mutateAsync(
          preset
            ? { id: preset.id, input: patchOf(opened, v) }
            : { id: null, input: inputOf(v) },
        );
        toast.success(
          preset ? "تم حفظ الخصم الجاهز" : "تمت إضافة الخصم الجاهز",
        );
        onOpenChange(false);
      }}
    >
      <FormField
        control={form.control}
        name="name"
        label="اسم الخصم"
        required
        render={({ field, a11y }) => <Input {...field} {...a11y} />}
      />
      <FormField
        control={form.control}
        name="kind"
        label="نوع الخصم"
        render={({ field, a11y }) => (
          <Select value={field.value} onValueChange={field.onChange}>
            <SelectTrigger {...a11y} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DiscountKind.options.map((k) => (
                <SelectItem key={k} value={k}>
                  {adjustmentKindLabels[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />
      <FormField
        control={form.control}
        name="type"
        label="القيمة"
        render={({ field, a11y }) => (
          <RadioGroup
            {...a11y}
            value={field.value}
            onValueChange={field.onChange}
            className="flex gap-4"
          >
            <div className="flex items-center gap-2">
              <RadioGroupItem value="percent" id="preset-percent" />
              <Label htmlFor="preset-percent">نسبة مئوية</Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="amount" id="preset-amount" />
              <Label htmlFor="preset-amount">مبلغ</Label>
            </div>
          </RadioGroup>
        )}
      />
      {type === "percent" ? (
        <FormField
          control={form.control}
          name="percent"
          label="النسبة %"
          required
          hint="من مبلغ الرسوم الدراسية للطالب."
          render={({ field, a11y }) => (
            <Input
              {...a11y}
              type="number"
              inputMode="decimal"
              min={0}
              max={100}
              step={0.01}
              value={field.value ?? ""}
              onChange={(e) =>
                field.onChange(
                  Number.isNaN(e.target.valueAsNumber)
                    ? null
                    : e.target.valueAsNumber,
                )
              }
              onBlur={field.onBlur}
              className="sm:max-w-40"
            />
          )}
        />
      ) : (
        <>
          {currencies.length > 1 && (
            <FormField
              control={form.control}
              name="currency"
              label="العملة"
              hint="يُقترح الخصم بالمبلغ على رسوم بهذه العملة فقط."
              render={({ field, a11y }) => (
                <Select
                  value={field.value ?? undefined}
                  onValueChange={field.onChange}
                >
                  <SelectTrigger {...a11y} className="w-full sm:max-w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {currencies.map((c) => (
                      <SelectItem key={c} value={c}>
                        <bdi>{c}</bdi>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          )}
          <FormField
            control={form.control}
            name="amountMinor"
            label="مبلغ الخصم"
            required
            render={({ field, a11y }) => (
              <MoneyInput
                {...a11y}
                currency={currency ?? ""}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                className="sm:max-w-64"
              />
            )}
          />
        </>
      )}
      <FormField
        control={form.control}
        name="siblingOrderAtLeast"
        label="يُقترح تلقائياً"
        hint="يظهر اقتراحاً عند تسجيل الابن بهذا الترتيب بين أبناء ولي الأمر أو بعده، ولا يُطبَّق إلا إذا اختاره المستخدم."
        render={({ field, a11y }) => (
          <Select
            value={field.value === null ? NO_ORDER : String(field.value)}
            onValueChange={(v) =>
              field.onChange(v === NO_ORDER ? null : Number(v))
            }
          >
            <SelectTrigger {...a11y} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_ORDER}>لا يُقترح — يُختار يدوياً</SelectItem>
              {SIBLING_ORDERS.map((n) => (
                <SelectItem key={n} value={String(n)}>
                  من الابن رقم {n} في الأسرة
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />
    </FormSheet>
  );
}
