import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Undo2Icon, XCircleIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { MoneyInput } from "@/components/ui/money-input";
import { MoneyText } from "@/components/ui/money-text";
import { PayerNumber } from "@/components/ui/payer-number";
import { QueryState } from "@/components/ui/query-state";
import { SheetPanel } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/ui/status-badge";
import { Textarea } from "@/components/ui/textarea";
import { WriteButton } from "@/components/ui/write-button";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { CANCEL_PAST_NOTE } from "@/shared/expenses";
import {
  useCancelPayment,
  useReceipt,
  useRefundPayment,
  useSchoolSettings,
} from "@/hooks/queries";
import { useFormKey } from "@/hooks/useFormKey";
import { receiptMessage } from "@/shared/messages";
import { money, formatMoney } from "@/shared/money";
import { whatsappUrl } from "@/shared/phone";
import {
  DEFAULT_MESSAGE_TEMPLATES,
  type Id,
  type ReceiptView,
} from "@/shared/schemas";
import { useReceiptOutput } from "../hooks/useReceiptOutput";
import { receiptDocData, receiptWhatsAppText } from "../lib/receiptData";
import { ReceiptButtons, ReceiptPreview } from "./ReceiptPreview";

/**
 * A past receipt from the copy frozen at payment: shown, printed (A4 or
 * 80 mm), sent on WhatsApp or shared as a PDF, and, with the right, cancelled (reason, and
 * what will be left said before confirming) or partly given back.
 */
export function ReceiptSheet({
  paymentId,
  onOpenChange,
  autoPrint = false,
}: {
  paymentId: Id;
  onOpenChange: (open: boolean) => void;
  /** Opened from «طباعة»: the print dialog opens once the receipt is ready. */
  autoPrint?: boolean;
}) {
  const receipt = useReceipt(paymentId);
  if (receipt.data)
    return (
      <ReceiptPanel
        view={receipt.data}
        onOpenChange={onOpenChange}
        autoPrint={autoPrint}
      />
    );
  return (
    <SheetPanel open onOpenChange={onOpenChange} title="الإيصال" size="lg">
      <QueryState
        query={receipt}
        notFound={{ title: "لم نجد هذا الإيصال" }}
        loading={<Skeleton className="h-96 rounded-xl" />}
      >
        {() => null}
      </QueryState>
    </SheetPanel>
  );
}

function ReceiptPanel({
  view,
  onOpenChange,
  autoPrint,
}: {
  view: ReceiptView;
  onOpenChange: (open: boolean) => void;
  autoPrint: boolean;
}) {
  const school = useSchoolSettings().data;
  const p = view.payment;
  const data = receiptDocData(p, view.refundedMinor);
  const out = useReceiptOutput(data, school?.receiptPaperSize ?? "a4");
  const [cancelling, setCancelling] = useState(false);
  const [refunding, setRefunding] = useState(false);
  const [cancelKey, setCancelKey] = useState("");
  const cancel = useCancelPayment();
  const m = (n: number) => formatMoney(money(n, p.currency));
  const text =
    p.receipt &&
    receiptMessage(
      school?.messageTemplates.receipt ?? DEFAULT_MESSAGE_TEMPLATES.receipt,
      p.receipt,
      p,
    );
  // The message says the money was received: never for a cancelled receipt
  // (DEC-044). Its PDF, stamped «ملغى», may still be shared, without it.
  const cancelled = p.status === "cancelled";
  const message =
    text && !cancelled ? receiptWhatsAppText(text, p.verificationToken) : null;

  // «طباعة» from a list: open the print dialog once, after the copy paints.
  const { print } = out;
  useEffect(() => {
    if (!autoPrint) return;
    const t = window.setTimeout(print, 400);
    return () => window.clearTimeout(t);
    // Once, on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <SheetPanel
      open
      onOpenChange={onOpenChange}
      size="lg"
      title={`إيصال رقم ${p.number ?? ""}`}
      description={
        <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
          {view.payerName}
          <PayerNumber value={view.payerNumber} />
          {p.status !== "approved" && <StatusBadge kind="payment" status={p.status} />}
        </span>
      }
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          {(view.can.cancel || view.can.refund) && (
            <div className="flex flex-wrap gap-2 sm:me-auto">
              {view.can.cancel && (
                <DisabledReason
                  reason={
                    view.dayPassed && !view.can.cancelPast
                      ? CANCEL_PAST_NOTE
                      : null
                  }
                >
                  <WriteButton
                    variant="ghost"
                    className="text-destructive"
                    disabled={view.dayPassed && !view.can.cancelPast}
                    onClick={() => {
                      setCancelKey(crypto.randomUUID());
                      setCancelling(true);
                    }}
                  >
                    <XCircleIcon />
                    إلغاء الإيصال
                  </WriteButton>
                </DisabledReason>
              )}
              {view.can.refund && view.heldMinor > 0 && (
                <WriteButton variant="ghost" onClick={() => setRefunding(true)}>
                  <Undo2Icon />
                  استرداد
                </WriteButton>
              )}
            </div>
          )}
          <ReceiptButtons
            pdf={out.pdf}
            onPrint={out.print}
            chatUrl={message ? whatsappUrl(view.payerPhone, message) : null}
            onSharePdf={text ? () => out.sharePdf(message ?? "") : null}
          />
        </div>
      }
    >
      {data && (
        <ReceiptPreview data={data} paper={out.paper} onPaperChange={out.setPaper} />
      )}
      {out.copy}
      <ConfirmDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title={`إلغاء الإيصال رقم ${p.number ?? ""}؟`}
        description={
          <>
            سيعود المتبقي على {view.payerName} إلى{" "}
            <strong className="tabular">{m(view.remainingAfterCancelMinor)}</strong>.
            يبقى الإيصال برقمه ويُطبع بعلامة «ملغى»، ولا يمكن التراجع عن الإلغاء.
          </>
        }
        tone="destructive"
        confirmLabel="إلغاء الإيصال"
        requireReason
        reasonLabel="سبب الإلغاء"
        onConfirm={async (reason) => {
          try {
            await cancel.mutateAsync({ id: p.id, input: { reason: reason ?? "" }, key: cancelKey });
            toast.success(`أُلغي الإيصال رقم ${p.number ?? ""}`);
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "تعذّر الإلغاء. أعد المحاولة.");
            throw e;
          }
        }}
      />
      {refunding && (
        <RefundSheet view={view} onOpenChange={setRefunding} />
      )}
    </SheetPanel>
  );
}

const RefundValues = z.object({
  amountMinor: z.int().positive("اكتب المبلغ المسترد").nullable(),
  reason: z.string().trim().min(3, "اكتب سبب الاسترداد (3 أحرف على الأقل)"),
});
type RefundValues = z.infer<typeof RefundValues>;

/** Money given back (refundPolicy = manual): all or part, with a reason. */
function RefundSheet({
  view,
  onOpenChange,
}: {
  view: ReceiptView;
  onOpenChange: (open: boolean) => void;
}) {
  const refund = useRefundPayment();
  const key = useFormKey();
  const p = view.payment;
  const schema = RefundValues.superRefine((v, ctx) => {
    if (v.amountMinor === null)
      ctx.addIssue({ code: "custom", path: ["amountMinor"], message: "اكتب المبلغ المسترد" });
    else if (v.amountMinor > view.heldMinor)
      ctx.addIssue({
        code: "custom",
        path: ["amountMinor"],
        message: `أقصى ما يُسترد من هذا الإيصال ${formatMoney(money(view.heldMinor, p.currency))}`,
      });
  });
  const form = useForm<RefundValues>({
    resolver: zodResolver(schema),
    defaultValues: { amountMinor: view.heldMinor, reason: "" },
  });
  return (
    <FormSheet
      open
      onOpenChange={onOpenChange}
      title={`استرداد من الإيصال رقم ${p.number ?? ""}`}
      description={
        <>
          يُسجَّل المبلغ مُعاداً بتاريخ اليوم، ويعود متبقياً على {view.payerName}.
          الحد الأقصى: <MoneyText value={money(view.heldMinor, p.currency)} />
        </>
      }
      form={form}
      submitLabel="تسجيل الاسترداد"
      onSubmit={async (v) => {
        await refund.mutateAsync({
          id: p.id,
          input: { amountMinor: v.amountMinor ?? 0, reason: v.reason },
          key,
        });
        toast.success("سُجّل الاسترداد");
        onOpenChange(false);
      }}
    >
      <FormField
        control={form.control}
        name="amountMinor"
        label="المبلغ المسترد"
        required
        render={({ field, a11y }) => (
          <div className="flex flex-wrap items-center gap-2">
            <MoneyInput
              {...a11y}
              currency={p.currency}
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              className="min-w-40 flex-1"
            />
            <Button type="button" variant="outline" onClick={() => field.onChange(view.heldMinor)}>
              كامل المبلغ
            </Button>
          </div>
        )}
      />
      <FormField
        control={form.control}
        name="reason"
        label="السبب"
        required
        render={({ field, a11y }) => <Textarea {...field} {...a11y} rows={3} />}
      />
    </FormSheet>
  );
}
