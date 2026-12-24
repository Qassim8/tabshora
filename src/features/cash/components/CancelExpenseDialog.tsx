import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useCancelExpense } from "@/hooks/queries";
import type { Id } from "@/shared/schemas";

/** Cancels an expense with a reason; mounted only while asking. */
export function CancelExpenseDialog({
  expense,
  onClose,
}: {
  expense: { id: Id; dayClosed: boolean };
  onClose: () => void;
}) {
  // One key per opening: a second press of the button is the same request.
  const [key] = useState(() => crypto.randomUUID());
  const cancel = useCancelExpense();
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="إلغاء المصروف"
      tone="destructive"
      description={
        expense.dayClosed
          ? "يومه مقفل: يُسجَّل الإلغاء في صندوق اليوم، ويبقى اليوم المقفل كما هو."
          : "يعود المبلغ إلى نقد يومه، ويبقى المصروف في السجل ملغى."
      }
      confirmLabel="إلغاء المصروف"
      cancelLabel="تراجع"
      requireReason
      reasonLabel="سبب الإلغاء"
      reasonMinLength={3}
      onConfirm={async (reason) => {
        try {
          await cancel.mutateAsync({
            id: expense.id,
            input: { reason: reason ?? "" },
            key,
          });
          toast.success("أُلغي المصروف");
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "تعذّر الإلغاء");
          throw err;
        }
      }}
    />
  );
}
