import { useLayoutEffect, useRef, useState } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Form, FormRootError } from "@/components/ui/form";
import { FormField } from "@/components/ui/form-field";
import { PageSection } from "@/components/ui/page-section";
import { SubmitButton } from "@/components/ui/submit-button";
import { Textarea } from "@/components/ui/textarea";
import { useUpdateMessageTemplates } from "@/hooks/queries";
import {
  MESSAGE_VARIABLES,
  monthReminderMessage,
  receiptMessage,
  reminderMessage,
  sampleReceipt,
  stripDirectionMarks,
  type MessageVariable,
} from "@/shared/messages";
import { changedFields } from "@/shared/patch";
import {
  DEFAULT_MESSAGE_TEMPLATES,
  MessageTemplates,
  type AccountSummary,
  type CurrencyCode,
} from "@/shared/schemas";

const RECEIPT_VARS: MessageVariable[] = [
  "الاسم",
  "المبلغ",
  "رقم_الإيصال",
  "التاريخ",
  "المتبقي",
  "الموعد_القادم",
  "المدرسة",
];
const REMINDER_VARS: MessageVariable[] = ["الاسم", "المبلغ", "المدرسة"];

/**
 * The message ordered as WhatsApp will order it: each isolated number in its
 * own <bdi>, without the direction marks themselves.
 */
function MessagePreview({ text }: { text: string }) {
  // The split keeps the isolated runs at the odd positions.
  return text.split(/\u2066([^\u2069]*)\u2069/).map((part, i) =>
    i % 2 ? (
      <bdi key={i} dir="ltr">
        {part}
      </bdi>
    ) : (
      stripDirectionMarks(part)
    ),
  );
}

/**
 * «رسائل واتساب»: the receipt and reminder texts, with the variables as
 * buttons (inserted where the cursor is) and how the message will read.
 * The title «أ.» is part of the text, so it can be changed or removed.
 */
export function MessagesSection({
  templates,
  schoolName,
  currency,
  canEdit,
}: {
  templates: MessageTemplates;
  schoolName: string;
  currency: CurrencyCode;
  canEdit: boolean;
}) {
  const save = useUpdateMessageTemplates();
  // What the form was opened with: only the texts that differ are saved.
  const [opened, setOpened] = useState(templates);
  const form = useForm<MessageTemplates>({
    resolver: zodResolver(MessageTemplates),
    defaultValues: opened,
  });
  const [receipt, reminder, dueSoon] = useWatch({
    control: form.control,
    name: ["receipt", "reminder", "dueSoon"],
  });
  const sample = sampleReceipt(schoolName, currency);
  const sampleSummary: AccountSummary = {
    currency,
    grossMinor: 1500000,
    discountMinor: 0,
    surchargeMinor: 0,
    netMinor: 1500000,
    paidMinor: 600000,
    remainingMinor: 900000,
    overdueMinor: 300000,
    scheduledMinor: 1500000,
    unscheduledMinor: 0,
    creditMinor: 0,
    hasSchedule: true,
  };

  return (
    <FormProvider {...form}>
      <Form
        form={form}
        onSubmit={async (v) => {
          const saved = await save.mutateAsync(changedFields(opened, v));
          setOpened(saved);
          form.reset(saved);
          toast.success("حُفظت الرسائل");
        }}
      >
        <PageSection
          title="رسائل واتساب"
          description="النص الذي يُفتح في واتساب عند إرسال الإيصال أو التذكير. اضغط متغيراً ليُضاف حيث المؤشر."
        >
          <TemplateField
            name="receipt"
            label="رسالة الإيصال"
            vars={RECEIPT_VARS}
            canEdit={canEdit}
            preview={receiptMessage(receipt ?? "", sample.receipt, sample.payment)}
            onReset={() =>
              form.setValue("receipt", DEFAULT_MESSAGE_TEMPLATES.receipt, {
                shouldDirty: true,
              })
            }
          />
          <TemplateField
            name="reminder"
            label="رسالة التذكير بالمتأخر"
            vars={REMINDER_VARS}
            canEdit={canEdit}
            preview={
              reminderMessage(
                reminder ?? "",
                sample.receipt.payer.fullName,
                [sampleSummary],
                schoolName,
              ) ?? ""
            }
            onReset={() =>
              form.setValue("reminder", DEFAULT_MESSAGE_TEMPLATES.reminder, {
                shouldDirty: true,
              })
            }
          />
          <TemplateField
            name="dueSoon"
            label="رسالة التذكير بموعد هذا الشهر"
            vars={REMINDER_VARS}
            canEdit={canEdit}
            preview={monthReminderMessage(
              { reminder: "", dueSoon: dueSoon ?? "" },
              {
                guardianName: sample.receipt.payer.fullName,
                askMinor: sampleSummary.scheduledMinor / 5,
                currency,
                late: false,
              },
              schoolName,
            )}
            onReset={() =>
              form.setValue("dueSoon", DEFAULT_MESSAGE_TEMPLATES.dueSoon, {
                shouldDirty: true,
              })
            }
          />
          <FormRootError />
          {canEdit && (
            <div>
              <SubmitButton schoolWide>حفظ الرسائل</SubmitButton>
            </div>
          )}
        </PageSection>
      </Form>
    </FormProvider>
  );
}

function TemplateField({
  name,
  label,
  vars,
  preview,
  canEdit,
  onReset,
}: {
  name: keyof MessageTemplates;
  label: string;
  vars: MessageVariable[];
  preview: string;
  canEdit: boolean;
  onReset: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const pendingSelection = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (pendingSelection.current === null) return;
    const position = pendingSelection.current;
    pendingSelection.current = null;
    ref.current?.focus();
    ref.current?.setSelectionRange(position, position);
  }, [preview]);
  return (
    <FormField<MessageTemplates, typeof name>
      name={name}
      label={label}
      render={({ field, a11y }) => {
        const insert = (key: string) => {
          const el = ref.current;
          const token = `{${key}}`;
          const v = field.value ?? "";
          const at = el ? el.selectionStart : v.length;
          const end = el ? el.selectionEnd : v.length;
          field.onChange(v.slice(0, at) + token + v.slice(end));
          pendingSelection.current = at + token.length;
        };
        return (
          <div className="grid gap-2">
            <Textarea
              {...field}
              {...a11y}
              ref={(el) => {
                ref.current = el;
                field.ref(el);
              }}
              rows={8}
              disabled={!canEdit}
            />
            {canEdit && (
              <div className="flex flex-wrap items-center gap-2" aria-label={`متغيرات ${label}`}>
                {vars.map((k) => (
                  <Button
                    key={k}
                    type="button"
                    variant="outline"
                    size="sm"
                    title={MESSAGE_VARIABLES.find((m) => m.key === k)?.hint}
                    onClick={() => insert(k)}
                  >
                    {`{${k}}`}
                  </Button>
                ))}
                <Button type="button" variant="link" size="sm" onClick={onReset}>
                  استعادة النص الأصلي
                </Button>
              </div>
            )}
            <div className="grid gap-1 rounded-xl bg-success/10 p-3">
              <span className="text-caption text-muted-foreground">
                كيف ستظهر (بقيم تجريبية)
              </span>
              <p className="text-body whitespace-pre-wrap" data-testid={`preview-${name}`}>
                <MessagePreview text={preview} />
              </p>
            </div>
          </div>
        );
      }}
    />
  );
}
