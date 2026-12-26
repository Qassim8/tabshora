import { useEffect, useMemo, useRef, useState } from "react";
import {
  FormProvider,
  useFieldArray,
  useForm,
  useFormContext,
  useFormState,
  useWatch,
} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import {
  CheckCircle2Icon,
  ImageIcon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Form, FormRootError } from "@/components/ui/form";
import { Field, FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { MoneyText } from "@/components/ui/money-text";
import { Notice } from "@/components/ui/notice";
import { QueryState } from "@/components/ui/query-state";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PayerNumber } from "@/components/ui/payer-number";
import { SheetPanel, useRequestSheetClose } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { SubmitButton } from "@/components/ui/submit-button";
import {
  useCreatePayment,
  usePaymentDraft,
  useSchoolSettings,
  useUploadAttachment,
} from "@/hooks/queries";
import { useToday } from "@/hooks/useToday";
import { blobToDataUrl, shrinkToJpeg } from "@/lib/image";
import { cn } from "@/lib/utils";
import { formatDateAr } from "@/shared/dates";
import { paymentMethodLabels } from "@/shared/labels";
import { receiptMessage } from "@/shared/messages";
import { BANKAK_CURRENCY } from "@/shared/bankak";
import { currencySymbol, money, normalizeDecimalInput } from "@/shared/money";
import { whatsappUrl } from "@/shared/phone";
import {
  DEFAULT_MESSAGE_TEMPLATES,
  type Id,
  type Payment,
  type PaymentDraft,
  type PaymentDraftOption,
  type PaymentMethod,
} from "@/shared/schemas";
import {
  bankakEquivalentOf,
  emptyPaymentValues,
  mixedDifference,
  paymentModeLabels,
  receivePaymentSchema,
  suggestedFirstMinor,
  toCreatePaymentInput,
  type PaymentMode,
  type ReceivePaymentValues,
} from "../forms/receivePayment";
import { useReceiptOutput } from "../hooks/useReceiptOutput";
import { receiptDocData, receiptWhatsAppText } from "../lib/receiptData";
import { ReceiptButtons, ReceiptPreview } from "./ReceiptPreview";

/** Methods a cashbox takes that this payer may use. */
function methodsFor(draft: PaymentDraft, box: { methods: PaymentMethod[] }) {
  return box.methods.filter(
    (m) => m !== "payroll_deduction" || draft.payrollAllowed,
  );
}

/** «مختلط» mixes the ordinary methods; Bankak is taken on its own. */
const mixable = (methods: PaymentMethod[]) =>
  methods.filter((m) => m !== "bankak_sdg");

function modesFor(methods: PaymentMethod[]): PaymentMode[] {
  const out: PaymentMode[] = [];
  if (methods.includes("cash")) out.push("cash");
  if (methods.includes("bank_transfer")) out.push("bank_transfer");
  if (methods.includes("bankak_sdg")) out.push("bankak_sdg");
  if (mixable(methods).length >= 2) out.push("mixed");
  if (methods.includes("payroll_deduction")) out.push("payroll_deduction");
  return out;
}

/**
 * «استلام دفعة» (DEC-028): one sheet, full screen on a phone. The amount
 * (with one-tap suggestions), how it was paid, the date and a note, a line
 * with what is left after it, and one button that saves, approves and
 * issues the receipt. The request key is made when the sheet opens, so a
 * double click or a retry never makes two receipts. Then the receipt shows
 * with «طباعة»، «مشاركة الإيصال PDF»، «إرسال عبر واتساب»، «تم».
 */
export function ReceivePaymentSheet({
  familyAccountId,
  onOpenChange,
  afterRegistration = false,
  firstOfFamily = false,
}: {
  familyAccountId: Id;
  onOpenChange: (open: boolean) => void;
  /**
   * Opened right after a student was registered (DEC-032): the amount starts
   * at the first instalment, «لاحقاً» replaces «إلغاء», and a family that
   * owes nothing (a full discount) skips the sheet.
   */
  afterRegistration?: boolean;
  /** The payer is new: it is «الدفعة الأولى». */
  firstOfFamily?: boolean;
}) {
  const draft = usePaymentDraft(familyAccountId);
  const [saved, setSaved] = useState<Payment | null>(null);
  const nothingOwed =
    afterRegistration &&
    draft.data !== undefined &&
    draft.data.options.every((o) => o.remainingMinor === 0);
  useEffect(() => {
    if (nothingOwed) onOpenChange(false);
    // Once, when the draft says nothing is owed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nothingOwed]);
  if (nothingOwed) return null;

  if (saved)
    return (
      <PaymentSuccess
        payment={saved}
        phone={draft.data?.payerPhone ?? saved.receipt?.payer.phone ?? ""}
        onClose={() => onOpenChange(false)}
      />
    );
  const kind = firstOfFamily ? "استلام الدفعة الأولى" : "استلام دفعة";
  const title = draft.data ? `${kind} من ${draft.data.payerName}` : kind;
  return draft.data ? (
    <PaymentFormPanel
      title={title}
      draft={draft.data}
      onOpenChange={onOpenChange}
      onSaved={setSaved}
      afterRegistration={afterRegistration}
    />
  ) : (
    <SheetPanel
      open
      onOpenChange={onOpenChange}
      title={title}
      size="lg"
      // The registration is saved: the user goes on even when this cannot load.
      footer={afterRegistration && draft.isError ? <CancelButton label="لاحقاً" /> : undefined}
    >
      <QueryState
        query={draft}
        loading={
          <div className="grid gap-4">
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-11 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
          </div>
        }
      >
        {() => null}
      </QueryState>
    </SheetPanel>
  );
}

function CancelButton({ label = "إلغاء" }: { label?: string }) {
  const requestClose = useRequestSheetClose();
  return (
    <Button type="button" variant="ghost" size="lg" onClick={requestClose}>
      {label}
    </Button>
  );
}

function PaymentFormPanel({
  title,
  draft,
  onOpenChange,
  onSaved,
  afterRegistration,
}: {
  title: string;
  draft: PaymentDraft;
  onOpenChange: (open: boolean) => void;
  onSaved: (p: Payment) => void;
  afterRegistration: boolean;
}) {
  const today = useToday();
  const create = useCreatePayment();
  // One key per opening: a double click or a retry returns the same receipt.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [currency, setCurrency] = useState(draft.options[0]?.currency ?? "");
  const option: PaymentDraftOption | undefined =
    draft.options.find((o) => o.currency === currency) ?? draft.options[0];
  const [cashboxId, setCashboxId] = useState(option?.cashboxes[0]?.id ?? "");
  const box =
    option?.cashboxes.find((b) => b.id === cashboxId) ?? option?.cashboxes[0];
  const methods = box ? methodsFor(draft, box) : [];
  const modes = modesFor(methods);

  const schema = useMemo(
    () =>
      receivePaymentSchema(
        option
          ? {
              currency: option.currency,
              remainingMinor: option.remainingMinor,
              allowCredit: draft.refundPolicy === "family_credit",
              payerName: draft.payerName,
              today: draft.today,
              canBackdate: draft.canBackdate,
            }
          : null,
      ),
    [option, draft],
  );
  const form = useForm<ReceivePaymentValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      ...emptyPaymentValues(draft.today || today, draft.lastBankakRate),
      mode: modes[0] ?? "cash",
      amountMinor:
        afterRegistration && option ? suggestedFirstMinor(option) : null,
    },
  });

  if (!option || !box)
    return (
      <SheetPanel open onOpenChange={onOpenChange} title={title} size="lg">
        <Notice tone="warning" title="لا يستلم هذا الفرع دفعات بعد">
          اطلب من مالك المدرسة مراجعة إعدادات الفرع، ثم أعد المحاولة.
        </Notice>
      </SheetPanel>
    );

  const onSubmit = async (v: ReceivePaymentValues) => {
    const payment = await create.mutateAsync(
      toCreatePaymentInput(v, {
        idempotencyKey,
        familyAccountId: draft.familyAccountId,
        cashboxId: box.id,
        currency: option.currency,
      }),
    );
    onSaved(payment);
  };

  return (
    <FormProvider {...form}>
      <SheetPanel
        open
        onOpenChange={onOpenChange}
        title={title}
        description={<PayerNumber value={draft.payerNumber} />}
        size="lg"
        footer={
          <>
            <CancelButton label={afterRegistration ? "لاحقاً" : "إلغاء"} />
            <SubmitButton
              form="receive-payment-form"
              size="lg"
              needsBranch
              className="max-sm:flex-1"
            >
              استلام وإصدار الإيصال
            </SubmitButton>
          </>
        }
      >
        <Form id="receive-payment-form" form={form} onSubmit={onSubmit}>
          {draft.options.length > 1 && (
            <Field label="العملة">
              {(a11y) => (
                <Select
                  value={option.currency}
                  onValueChange={(c) => {
                    setCurrency(c);
                    const next = draft.options.find((o) => o.currency === c);
                    setCashboxId(next?.cashboxes[0]?.id ?? "");
                  }}
                >
                  <SelectTrigger {...a11y} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {draft.options.map((o) => (
                      <SelectItem key={o.currency} value={o.currency}>
                        {o.currency}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
          )}
          <AmountField option={option} payerName={draft.payerName} />
          <MethodField
            modes={modes}
            methods={mixable(methods)}
            currency={option.currency}
          />
          <MoneyAfter
            option={option}
            refundPolicy={draft.refundPolicy}
            payerName={draft.payerName}
          />
          <FormField
            control={form.control}
            name="notes"
            label="ملاحظة (اختيارية)"
            render={({ field, a11y }) => (
              <Input
                {...field}
                {...a11y}
                placeholder="مثل: قسط شهر يونيو"
                maxLength={200}
              />
            )}
          />
          <DateField today={draft.today} canBackdate={draft.canBackdate} />
          {option.cashboxes.length > 1 && (
            <Field label="مكان الاستلام">
              {(a11y) => (
                <Select value={box.id} onValueChange={setCashboxId}>
                  <SelectTrigger {...a11y} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {option.cashboxes.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
          )}
          <FormRootError />
        </Form>
      </SheetPanel>
    </FormProvider>
  );
}

function AmountField({
  option,
  payerName,
}: {
  option: PaymentDraftOption;
  payerName: string;
}) {
  const c = option.currency;
  const form = useFormContext<ReceivePaymentValues>();
  const mode = useWatch<ReceivePaymentValues, "mode">({ name: "mode" });
  const bankak = mode === "bankak_sdg";
  const suggestions = bankak
    ? []
    : [
        option.overdueMinor > 0 && {
          label: "المتأخر",
          amountMinor: option.overdueMinor,
        },
        option.nextDue && {
          label: "الدفعة القادمة",
          amountMinor: option.nextDue.amountMinor,
        },
        option.remainingMinor > 0 && {
          label: "كامل المتبقي",
          amountMinor: option.remainingMinor,
        },
      ].filter((s): s is { label: string; amountMinor: number } => Boolean(s));
  return (
    <FormField<ReceivePaymentValues, "amountMinor">
      name="amountMinor"
      label={bankak ? "المعادل المستلم" : "المبلغ المستلم"}
      required
      hint={
        option.remainingMinor > 0 ? (
          <>
            المتبقي على {payerName}:{" "}
            <MoneyText value={money(option.remainingMinor, c)} />
          </>
        ) : (
          `لا متبقٍ على ${payerName}.`
        )
      }
      render={({ field, a11y }) => (
        <div className="grid gap-3">
          <MoneyInput
            {...a11y}
            currency={c}
            value={field.value}
            onChange={(v) => {
              field.onChange(v);
              // Typed by hand: the pounds and the rate stop recomputing it.
              if (bankak) form.setValue("equivalentEdited", true);
            }}
            onBlur={field.onBlur}
            autoFocus
            className="h-16 rounded-xl"
            inputClassName="text-3xl font-bold md:text-3xl"
          />
          {suggestions.length > 0 && (
            <div className="flex flex-wrap gap-2" aria-label="مبالغ مقترحة">
              {suggestions.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => field.onChange(s.amountMinor)}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-1 rounded-full border bg-card px-4 text-small font-medium transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none md:min-h-9",
                    field.value === s.amountMinor &&
                      "border-primary bg-primary-subtle",
                  )}
                >
                  {s.label}: <MoneyText value={money(s.amountMinor, c)} />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    />
  );
}

function MethodField({
  modes,
  methods,
  currency,
}: {
  modes: PaymentMode[];
  methods: PaymentMethod[];
  currency: string;
}) {
  const mode = useWatch<ReceivePaymentValues, "mode">({ name: "mode" });
  return (
    <div className="grid gap-4">
      <FormField<ReceivePaymentValues, "mode">
        name="mode"
        label="طريقة الدفع"
        render={({ field, a11y }) => (
          <div
            role="radiogroup"
            aria-labelledby={`${a11y.id}-label`}
            id={a11y.id}
            className="grid grid-cols-2 gap-2 sm:grid-cols-3"
          >
            {modes.map((m) => {
              const on = field.value === m;
              return (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => field.onChange(m)}
                  className={cn(
                    "min-h-12 rounded-xl border-2 px-3 text-body leading-snug font-semibold transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                    on
                      ? "border-primary bg-primary-subtle text-primary"
                      : "bg-card hover:bg-accent",
                  )}
                >
                  {paymentModeLabels[m]}
                </button>
              );
            })}
          </div>
        )}
      />
      {mode === "bank_transfer" && <TransferFields />}
      {mode === "bankak_sdg" && <BankakFields currency={currency} />}
      {mode === "mixed" && <MixedLines methods={methods} currency={currency} />}
    </div>
  );
}

/**
 * Bankak in Sudanese pounds (DEC-032): what was sent, the rate, and the
 * operation number. The equivalent (the amount above) follows the first two
 * until the collector types it; only the equivalent reaches the account.
 */
function BankakFields({ currency }: { currency: string }) {
  const form = useFormContext<ReceivePaymentValues>();
  const [pounds, rate, edited] = useWatch<
    ReceivePaymentValues,
    ["pounds", "rate", "equivalentEdited"]
  >({ name: ["pounds", "rate", "equivalentEdited"] });
  const equivalent = bankakEquivalentOf({ pounds, rate }, currency);
  useEffect(() => {
    if (edited || equivalent === null) return;
    form.setValue("amountMinor", equivalent, { shouldValidate: false });
  }, [edited, equivalent, form]);
  const sdg = currencySymbol(BANKAK_CURRENCY);
  const own = currencySymbol(currency);
  return (
    <div className="grid gap-4 rounded-xl border bg-muted/40 p-4 sm:grid-cols-2">
      <FormField<ReceivePaymentValues, "pounds">
        name="pounds"
        label={`المبلغ المحوَّل بالجنيه (${sdg})`}
        required
        render={({ field, a11y }) => (
          <Input
            {...field}
            {...a11y}
            inputMode="decimal"
            dir="ltr"
            className="text-end"
            autoComplete="off"
            onChange={(e) =>
              field.onChange(normalizeDecimalInput(e.target.value))
            }
          />
        )}
      />
      <FormField<ReceivePaymentValues, "rate">
        name="rate"
        label={`السعر: كم جنيهاً سودانياً مقابل 1 ${own}`}
        required
        render={({ field, a11y }) => (
          <Input
            {...field}
            {...a11y}
            inputMode="decimal"
            dir="ltr"
            className="text-end"
            autoComplete="off"
            onChange={(e) =>
              field.onChange(normalizeDecimalInput(e.target.value))
            }
          />
        )}
      />
      <FormField<ReceivePaymentValues, "reference">
        name="reference"
        label="رقم عملية بنكك"
        required
        render={({ field, a11y }) => (
          <Input
            {...field}
            {...a11y}
            dir="ltr"
            className="text-end"
            autoComplete="off"
          />
        )}
      />
      <NoticeUpload />
      <p
        className="text-small text-muted-foreground sm:col-span-2"
        aria-live="polite"
      >
        {equivalent === null ? (
          "اكتب المبلغ بالجنيه والسعر ليظهر المعادل."
        ) : edited ? (
          <>
            عدّلتَ المعادل بيدك.{" "}
            <Button
              type="button"
              variant="link"
              size="sm"
              className="h-auto px-0"
              onClick={() => form.setValue("equivalentEdited", false)}
            >
              احسبه من المبلغ والسعر
            </Button>
          </>
        ) : (
          <>
            المعادل المحسوب: <MoneyText value={money(equivalent, currency)} />
            {" — "}يمكنك تعديله من خانة المبلغ أعلاه.
          </>
        )}
      </p>
    </div>
  );
}

function TransferFields() {
  return (
    <div className="grid gap-4 rounded-xl border bg-muted/40 p-4 sm:grid-cols-2">
      <FormField<ReceivePaymentValues, "reference">
        name="reference"
        label="رقم المرجع (اختياري)"
        render={({ field, a11y }) => (
          <Input
            {...field}
            {...a11y}
            dir="ltr"
            className="text-end"
            autoComplete="off"
          />
        )}
      />
      <NoticeUpload />
    </div>
  );
}

/** The transfer notice: a photo, shrunk before upload. Optional. */
function NoticeUpload() {
  const upload = useUploadAttachment();
  const input = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState<string | null>(null);
  return (
    <FormField<ReceivePaymentValues, "attachmentId">
      name="attachmentId"
      label="صورة الإشعار (اختيارية)"
      render={({ field, a11y }) =>
        field.value ? (
          <div className="flex min-h-11 items-center justify-between gap-2 rounded-md border bg-card px-3">
            <span className="flex min-w-0 items-center gap-2 text-small">
              <ImageIcon className="size-4 shrink-0" aria-hidden />
              <span className="truncate">{name ?? "صورة الإشعار"}</span>
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="إزالة صورة الإشعار"
              onClick={() => field.onChange(null)}
            >
              <XIcon />
            </Button>
          </div>
        ) : (
          <div className="flex min-h-11 items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={upload.isPending}
              onClick={() => input.current?.click()}
            >
              <ImageIcon />
              {upload.isPending ? "جارٍ الرفع…" : "رفع صورة"}
            </Button>
            <input
              {...a11y}
              ref={input}
              type="file"
              accept="image/jpeg,image/png"
              className="sr-only"
              tabIndex={-1}
              disabled={upload.isPending}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                try {
                  const url = await blobToDataUrl(file);
                  const jpeg = await blobToDataUrl(await shrinkToJpeg(url));
                  const { id } = await upload.mutateAsync({
                    fileName: file.name,
                    mimeType: "image/jpeg",
                    dataUrl: jpeg,
                  });
                  setName(file.name);
                  field.onChange(id);
                } catch {
                  toast.error("تعذّر رفع الصورة. جرّب صورة أخرى أو تابع بدونها.");
                }
              }}
            />
          </div>
        )
      }
    />
  );
}

function MixedLines({
  methods,
  currency,
}: {
  methods: PaymentMethod[];
  currency: string;
}) {
  const { fields, append, remove } = useFieldArray<
    ReceivePaymentValues,
    "mixed"
  >({
    name: "mixed",
  });
  const [amountMinor, mixed] = useWatch<
    ReceivePaymentValues,
    ["amountMinor", "mixed"]
  >({
    name: ["amountMinor", "mixed"],
  });
  const diff = mixedDifference({ amountMinor, mixed });
  return (
    <div className="grid gap-3 rounded-xl border bg-muted/40 p-4">
      {fields.map((f, i) => (
        <div
          key={f.id}
          className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
        >
          <FormField<ReceivePaymentValues, `mixed.${number}.method`>
            name={`mixed.${i}.method`}
            label={`الطريقة ${i + 1}`}
            className="max-sm:col-span-2"
            render={({ field, a11y }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger {...a11y} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {methods.map((m) => (
                    <SelectItem key={m} value={m}>
                      {paymentMethodLabels[m]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
          <FormField<ReceivePaymentValues, `mixed.${number}.amountMinor`>
            name={`mixed.${i}.amountMinor`}
            label="المبلغ"
            render={({ field, a11y }) => (
              <MoneyInput
                {...a11y}
                currency={currency}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
              />
            )}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`حذف الطريقة ${i + 1}`}
            disabled={fields.length <= 2}
            onClick={() => remove(i)}
          >
            <Trash2Icon />
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            append({
              method:
                methods.find((m) => !mixed.some((l) => l.method === m)) ??
                methods[0] ??
                "cash",
              amountMinor: diff !== null && diff < 0 ? -diff : null,
            })
          }
        >
          <PlusIcon />
          إضافة طريقة
        </Button>
        <p
          aria-live="polite"
          className={cn(
            "text-small font-medium",
            diff === 0 ? "text-success" : "text-destructive",
          )}
        >
          {diff === null ? (
            <span className="text-muted-foreground">اكتب المبلغ أولاً</span>
          ) : diff === 0 ? (
            <span className="inline-flex items-center gap-1">
              <CheckCircle2Icon className="size-4" aria-hidden />
              المجموع يساوي المبلغ
            </span>
          ) : (
            <>
              الفرق: <MoneyText value={money(Math.abs(diff), currency)} />{" "}
              {diff < 0 ? "ناقص" : "زائد"}
            </>
          )}
        </p>
      </div>
      <MixedError />
    </div>
  );
}

/** The list-level message («ينقص …»), apart from the row errors. */
function MixedError() {
  const { errors } = useFormState<ReceivePaymentValues>({ name: "mixed" });
  const e = errors.mixed;
  const message = e?.message ?? e?.root?.message ?? null;
  return message ? (
    <p role="alert" className="text-caption font-medium text-destructive">
      {message}
    </p>
  ) : null;
}

function MoneyAfter({
  option,
  refundPolicy,
  payerName,
}: {
  option: PaymentDraftOption;
  refundPolicy: PaymentDraft["refundPolicy"];
  payerName: string;
}) {
  const amount = useWatch<ReceivePaymentValues, "amountMinor">({
    name: "amountMinor",
  });
  if (amount === null) return null;
  const c = option.currency;
  const left = option.remainingMinor - amount;
  if (left >= 0)
    return (
      <p className="rounded-xl bg-muted px-4 py-3 text-body" aria-live="polite">
        المتبقي بعد هذه الدفعة:{" "}
        <MoneyText value={money(left, c)} className="text-lead font-bold" />
      </p>
    );
  return refundPolicy === "family_credit" ? (
    <Notice tone="info">
      المبلغ أكبر من المتبقي؛ سيصبح{" "}
      <MoneyText value={money(-left, c)} className="font-bold" /> رصيداً لولي
      الأمر يُستخدم في رسوم قادمة.
    </Notice>
  ) : (
    <Notice tone="danger">
      المبلغ أكبر من المتبقي على {payerName} (
      <MoneyText value={money(option.remainingMinor, c)} />
      ). اكتب مبلغاً لا يزيد عليه.
    </Notice>
  );
}

function DateField({
  today,
  canBackdate,
}: {
  today: string;
  canBackdate: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const value = useWatch<ReceivePaymentValues, "receivedOn">({
    name: "receivedOn",
  });
  if (!editing)
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-muted-foreground">
        <span>
          التاريخ:{" "}
          <span className="font-medium text-foreground">
            {value === today
              ? `اليوم، ${formatDateAr(today)}`
              : formatDateAr(value)}
          </span>
        </span>
        {canBackdate && (
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto px-0"
            onClick={() => setEditing(true)}
          >
            تغيير التاريخ
          </Button>
        )}
      </div>
    );
  return (
    <FormField<ReceivePaymentValues, "receivedOn">
      name="receivedOn"
      label="تاريخ الدفعة"
      hint="التاريخ السابق يُكتب في سجل العمليات."
      render={({ field, a11y }) => (
        <DateInput
          {...a11y}
          value={field.value}
          onChange={(d) => field.onChange(d ?? today)}
          max={today}
        />
      )}
    />
  );
}

/** After saving: the receipt and the three big buttons. */
function PaymentSuccess({
  payment,
  phone,
  onClose,
}: {
  payment: Payment;
  phone: string;
  onClose: () => void;
}) {
  const school = useSchoolSettings().data;
  const data = receiptDocData(payment);
  const out = useReceiptOutput(data, school?.receiptPaperSize ?? "a4");
  const text =
    payment.receipt &&
    receiptMessage(
      school?.messageTemplates.receipt ?? DEFAULT_MESSAGE_TEMPLATES.receipt,
      payment.receipt,
      payment,
    );
  const message = text
    ? receiptWhatsAppText(text, payment.verificationToken)
    : null;
  const chatUrl = message ? whatsappUrl(phone, message) : null;
  return (
    <SheetPanel
      open
      onOpenChange={(o) => !o && onClose()}
      title="تم استلام الدفعة"
      size="lg"
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <ReceiptButtons
            pdf={out.pdf}
            onPrint={out.print}
            chatUrl={chatUrl}
            onSharePdf={message ? () => out.sharePdf(message) : null}
          />
          {/* One prominent button: WhatsApp when there is a number (DEC-028). */}
          <Button
            size="lg"
            variant={chatUrl ? "outline" : "primary"}
            onClick={onClose}
            className="max-sm:w-full"
          >
            تم
          </Button>
        </div>
      }
    >
      <div className="grid gap-4">
        <p
          className="flex items-center gap-2 text-lead font-semibold text-success"
          role="status"
        >
          <CheckCircle2Icon className="size-6 shrink-0" aria-hidden />
          <span>
            استُلم{" "}
            <MoneyText
              value={money(payment.receipt?.amountMinor ?? 0, payment.currency)}
            />{" "}
            — إيصال رقم <bdi className="tabular">{payment.number}</bdi>
          </span>
        </p>
        {data && (
          <ReceiptPreview
            data={data}
            paper={out.paper}
            onPaperChange={out.setPaper}
          />
        )}
        {out.copy}
      </div>
    </SheetPanel>
  );
}
