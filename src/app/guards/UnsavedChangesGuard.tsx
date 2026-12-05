import { useEffect } from "react";
import { useBlocker } from "react-router";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { hasUnsavedChanges, useUnsavedChanges } from "@/stores/unsavedChanges";

/**
 * Asks before unsaved edits are lost: switching branch/year (via
 * runDiscardingChanges), navigating to another page, or closing the tab.
 */
export function UnsavedChangesGuard() {
  const dirty = useUnsavedChanges((s) => s.dirty.size > 0);
  const pending = useUnsavedChanges((s) => s.pending);
  const confirm = useUnsavedChanges((s) => s.confirm);
  const dismiss = useUnsavedChanges((s) => s.dismiss);

  // Read the store when the navigation happens, not the value of the last
  // render: a form that was just saved clears its flag and leaves at once.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      hasUnsavedChanges() && currentLocation.pathname !== nextLocation.pathname,
  );

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const open = pending !== null || blocker.state === "blocked";

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => {
        if (next) return;
        dismiss();
        if (blocker.state === "blocked") blocker.reset();
      }}
      title="تجاهل التعديلات غير المحفوظة؟"
      description="في هذه الصفحة نموذج عدّلته ولم تحفظه. إن تابعت فستضيع هذه التعديلات."
      confirmLabel="تجاهل ومتابعة"
      cancelLabel="العودة إلى النموذج"
      tone="destructive"
      onConfirm={() => {
        if (blocker.state === "blocked") blocker.proceed();
        else confirm();
      }}
    />
  );
}
