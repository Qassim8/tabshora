import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useCancelCanteen } from "@/hooks/queries";
import type { Id } from "@/shared/schemas";

const TEXT = {
  revenue: {
    title: "إلغاء إيراد اليوم",
    description:
      "لا يُحسب في الأسبوع، ويبقى في السجل ملغى. يمكنك إدخال إيراد اليوم من جديد.",
    done: "أُلغي الإيراد",
  },
  purchase: {
    title: "إلغاء الفاتورة",
    description: "لا تُحسب في الأسبوع، وتبقى في السجل ملغاة.",
    done: "أُلغيت الفاتورة",
  },
} as const;

/** Cancels a day's revenue or an invoice with a reason; mounted only while asking. */
export function CancelCanteenDialog({
  target,
  onClose,
}: {
  target: { kind: "revenue" | "purchase"; id: Id };
  onClose: () => void;
}) {
  // One key per opening: a second press of the button is the same request.
  const [key] = useState(() => crypto.randomUUID());
  const cancel = useCancelCanteen();
  const text = TEXT[target.kind];
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={text.title}
      tone="destructive"
      description={text.description}
      confirmLabel={text.title}
      cancelLabel="تراجع"
      requireReason
      reasonLabel="سبب الإلغاء"
      reasonMinLength={3}
      onConfirm={async (reason) => {
        try {
          await cancel.mutateAsync({
            ...target,
            input: { reason: reason ?? "" },
            key,
          });
          toast.success(text.done);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "تعذّر الإلغاء");
          throw err;
        }
      }}
    />
  );
}
