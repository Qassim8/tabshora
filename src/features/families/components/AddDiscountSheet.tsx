import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/ui/money-input";
import { MoneyText } from "@/components/ui/money-text";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAddDiscount, useDiscountPresets } from "@/hooks/queries";
import { useFormKey } from "@/hooks/useFormKey";
import { percentOf } from "@/shared/finance";
import { adjustmentKindLabels } from "@/shared/labels";
import { money } from "@/shared/money";
import {
  DiscountKind,
  type ChargeView,
  type DiscountPreset,
  type FamilyDetail,
  type Id,
} from "@/shared/schemas";

const NONE = "__none__";

const Schema = z
  .object({
    chargeId: z.string().min(1, "اختر الرسوم"),
    kind: DiscountKind,
    inputMode: z.enum(["amount", "percent"]),
    amountMinor: z.int().nullable(),
    percent: z.number().nullable(),
    presetId: z.string().nullable(),
    reason: z.string().trim().min(3, "اكتب السبب (3 أحرف على الأقل)"),
  })
  .superRefine((v, ctx) => {
    if (v.inputMode === "amount" && !(v.amountMinor && v.amountMinor > 0))
      ctx.addIssue({
        code: "custom",
        path: ["amountMinor"],
        message: "أدخل مبلغ الخصم",
      });
    if (
      v.inputMode === "percent" &&
      !(v.percent && v.percent > 0 && v.percent <= 100)
    )
      ctx.addIssue({
        code: "custom",
        path: ["percent"],
        message: "النسبة بين 0 و100",
      });
  });
type Values = z.infer<typeof Schema>;

/** Charges that can take a discount, with the child they belong to. */
function discountable(family: FamilyDetail) {
  return [
    ...family.children.flatMap((c) =>
      c.charges.map((v) => ({ view: v, childName: c.fullName })),
    ),
    ...family.openingBalances.map((v) => ({ view: v, childName: null })),
  ].filter(
    ({ view }) =>
      view.charge.lifecycle === "active" && view.netMinor > 0 && !view.frozen,
  );
}

/**
 * A discount on one charge: an amount or a percent, from a preset or by
 * hand, always with a reason. Sibling suggestions are shown, never applied.
 */
export function AddDiscountSheet({
  family,
  chargeId,
  onOpenChange,
}: {
  family: FamilyDetail;
  chargeId: Id | null;
  onOpenChange: (open: boolean) => void;
}) {
  const add = useAddDiscount();
  const key = useFormKey();
  const presets = useDiscountPresets();
  const options = discountable(family);
  const form = useForm<Values>({
    resolver: zodResolver(Schema),
    defaultValues: {
      chargeId: chargeId ?? options[0]?.view.charge.id ?? "",
      kind: "manual",
      inputMode: "amount",
      amountMinor: null,
      percent: null,
      presetId: null,
      reason: "",
    },
  });
  const [selectedId, inputMode, amountMinor, percent, presetId] = useWatch({
    control: form.control,
    name: ["chargeId", "inputMode", "amountMinor", "percent", "presetId"],
  });
  const selected: ChargeView | undefined = options.find(
    (o) => o.view.charge.id === selectedId,
  )?.view;
  const cur = selected?.charge.currency ?? family.summaries[0]?.currency ?? "";
  const active = (presets.data ?? []).filter(
    (p) =>
      p.archivedAt === null && (p.type === "percent" || p.currency === cur),
  );
  // The family's open sibling alerts for this child (policy order, DEC-027).
  const suggested = family.discountAlerts
    .filter(
      (al) =>
        al.studentId === selected?.charge.studentId &&
        active.some((p) => p.id === al.presetId),
    )
    .map((al) => al.presetId);
  const amount =
    selected === undefined
      ? 0
      : inputMode === "percent"
        ? percentOf(selected.charge.amountMinor, percent ?? 0)
        : (amountMinor ?? 0);

  const applyPreset = (p: DiscountPreset | null) => {
    form.setValue("presetId", p?.id ?? null, { shouldDirty: true });
    if (!p) return;
    form.setValue("kind", p.kind);
    form.setValue("inputMode", p.type);
    if (p.type === "percent") form.setValue("percent", p.value);
    else form.setValue("amountMinor", Math.round(p.value));
    if (!form.getValues("reason")) form.setValue("reason", p.name);
  };

  return (
    <FormSheet
      open
      onOpenChange={onOpenChange}
      size="md"
      title="إضافة خصم"
      description="يُطرح من الرسوم المختارة، وما دُفع زائداً عليها يُحسب تلقائياً لرسوم الإخوة."
      form={form}
      submitLabel="إضافة الخصم"
      onSubmit={async (v) => {
        await add.mutateAsync({
          key,
          input: {
            chargeId: v.chargeId,
            kind: v.kind,
            inputMode: v.inputMode,
            amountMinor: v.inputMode === "amount" ? v.amountMinor : null,
            percent: v.inputMode === "percent" ? v.percent : null,
            presetId: v.presetId,
            reason: v.reason,
          },
        });
        toast.success("تمت إضافة الخصم");
        onOpenChange(false);
      }}
    >
      <FormField
        control={form.control}
        name="chargeId"
        label="الرسوم"
        required
        render={({ field, a11y }) => (
          <Select value={field.value} onValueChange={field.onChange}>
            <SelectTrigger {...a11y} className="w-full">
              <SelectValue placeholder="اختر الرسوم" />
            </SelectTrigger>
            <SelectContent>
              {options.map(({ view, childName }) => (
                <SelectItem key={view.charge.id} value={view.charge.id}>
                  {childName ? `${childName} — ` : ""}
                  {view.charge.description}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />

      {suggested.length > 0 && (
        <div className="grid gap-2 rounded-lg border border-dashed p-3">
          <p className="text-small font-medium">مقترح لهذا الابن</p>
          <div className="flex flex-wrap gap-2">
            {suggested.map((id) => {
              const p = active.find((x) => x.id === id);
              return p ? (
                <button
                  key={id}
                  type="button"
                  onClick={() => applyPreset(p)}
                  className="rounded-full border px-3 py-1 text-small hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none aria-pressed:border-primary aria-pressed:bg-primary/10"
                  aria-pressed={presetId === id}
                >
                  {p.name}
                </button>
              ) : null;
            })}
          </div>
          <p className="text-caption text-muted-foreground">
            الاقتراح لا يُطبَّق إلا إذا اخترته وحفظت.
          </p>
        </div>
      )}

      <FormField
        control={form.control}
        name="presetId"
        label="خصم جاهز"
        hint="اختياري: يملأ النوع والقيمة."
        render={({ field, a11y }) => (
          <Select
            value={field.value ?? NONE}
            onValueChange={(v) =>
              applyPreset(
                v === NONE ? null : (active.find((p) => p.id === v) ?? null),
              )
            }
          >
            <SelectTrigger {...a11y} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>بلا — خصم يدوي</SelectItem>
              {active.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />

      <FormField
        control={form.control}
        name="kind"
        label="نوع الخصم"
        render={({ field, a11y }) => (
          <Select value={field.value} onValueChange={field.onChange}>
            <SelectTrigger {...a11y} className="w-full sm:max-w-64">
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
        name="inputMode"
        label="القيمة"
        render={({ field, a11y }) => (
          <RadioGroup
            {...a11y}
            value={field.value}
            onValueChange={field.onChange}
            className="flex gap-4"
          >
            <div className="flex items-center gap-2">
              <RadioGroupItem value="amount" id="discount-amount" />
              <Label htmlFor="discount-amount">مبلغ</Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="percent" id="discount-percent" />
              <Label htmlFor="discount-percent">نسبة مئوية</Label>
            </div>
          </RadioGroup>
        )}
      />
      {inputMode === "amount" ? (
        <FormField
          control={form.control}
          name="amountMinor"
          label="مبلغ الخصم"
          required
          render={({ field, a11y }) => (
            <MoneyInput
              {...a11y}
              currency={cur}
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              className="sm:max-w-64"
            />
          )}
        />
      ) : (
        <FormField
          control={form.control}
          name="percent"
          label="النسبة %"
          required
          hint="من مبلغ الرسوم، والتقريب لأقرب وحدة."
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
      )}
      <FormField
        control={form.control}
        name="reason"
        label="السبب"
        required
        hint="يظهر في سجل العمليات."
        render={({ field, a11y }) => <Textarea {...field} {...a11y} rows={2} />}
      />
      {selected && amount > 0 && (
        <p className="rounded-lg bg-muted/50 p-3 text-small">
          الخصم <MoneyText value={money(amount, cur)} />، والمطلوب بعده{" "}
          <MoneyText value={money(selected.netMinor - amount, cur)} />
        </p>
      )}
    </FormSheet>
  );
}
