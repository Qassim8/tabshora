import { useState } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Form, FormRootError } from "@/components/ui/form";
import { PageSection } from "@/components/ui/page-section";
import { SubmitButton } from "@/components/ui/submit-button";
import { TemplateField } from "@/components/ui/template-field";
import { useUpdateMessageTemplates } from "@/hooks/queries";
import {
  MESSAGE_VARIABLES,
  monthReminderMessage,
  receiptMessage,
  reminderMessage,
  sampleReceipt,
  type MessageVariable,
} from "@/shared/messages";
import { changedFields } from "@/shared/patch";
import {
  DEFAULT_MESSAGE_TEMPLATES,
  MessageTemplates,
  type AccountSummary,
  type CurrencyCode,
} from "@/shared/schemas";

const varsOf = (...keys: MessageVariable[]) =>
  MESSAGE_VARIABLES.filter((v) => keys.includes(v.key));
const RECEIPT_VARS = varsOf(
  "الاسم",
  "المبلغ",
  "رقم_الإيصال",
  "التاريخ",
  "المتبقي",
  "الموعد_القادم",
  "المدرسة",
);
const REMINDER_VARS = varsOf("الاسم", "المبلغ", "المدرسة");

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
          <TemplateField<MessageTemplates>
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
          <TemplateField<MessageTemplates>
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
          <TemplateField<MessageTemplates>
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
