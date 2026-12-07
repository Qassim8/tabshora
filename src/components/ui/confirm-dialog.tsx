import { useId, useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";

type ConfirmDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** "destructive" for cancel/void/delete-like actions. */
  tone?: "primary" | "destructive";
  /** Ask for a reason (cancellations, reversals). Confirm stays disabled until given. */
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  /** Minimum length after trimming. */
  reasonMinLength?: number;
  /**
   * Receives the trimmed reason (null when not required). A returned promise
   * keeps the dialog open and busy; it closes on success and stays open on
   * failure so the caller can show the error (toast) and the user can retry.
   */
  onConfirm: (reason: string | null) => void | Promise<void>;
};

/** Confirmation before an action, optionally with a mandatory reason. */
function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "تأكيد",
  cancelLabel = "تراجع",
  tone = "primary",
  requireReason = false,
  reasonLabel = "السبب",
  reasonPlaceholder = "اكتب سبباً واضحاً يظهر في سجل العمليات",
  reasonMinLength = 3,
  onConfirm,
}: ConfirmDialogProps) {
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const reasonId = useId();
  const hintId = useId();

  const trimmed = reason.trim();
  const reasonOk = !requireReason || trimmed.length >= reasonMinLength;

  const changeOpen = (next: boolean) => {
    if (pending) return; // never close mid-request
    if (!next) setReason("");
    onOpenChange(next);
  };

  const confirm = async () => {
    if (pending || !reasonOk) return;
    const result = onConfirm(requireReason ? trimmed : null);
    if (!(result instanceof Promise)) {
      changeOpen(false);
      return;
    }
    setPending(true);
    try {
      await result;
      setPending(false);
      setReason("");
      onOpenChange(false);
    } catch {
      // The caller reports the error; keep the dialog for a retry.
      setPending(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={changeOpen}>
      <AlertDialogContent
        onEscapeKeyDown={(e) => {
          if (pending) e.preventDefault();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description ? (
            <AlertDialogDescription>{description}</AlertDialogDescription>
          ) : (
            <AlertDialogDescription className="sr-only">
              {title}
            </AlertDialogDescription>
          )}
        </AlertDialogHeader>

        {requireReason && (
          <div className="grid gap-2">
            <Label htmlFor={reasonId}>
              {reasonLabel}
              <span aria-hidden className="text-destructive">
                *
              </span>
            </Label>
            <Textarea
              id={reasonId}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={reasonPlaceholder}
              aria-required
              aria-describedby={hintId}
              disabled={pending}
              rows={3}
              autoFocus
            />
            <p id={hintId} className="text-caption text-muted-foreground">
              {reasonMinLength > 1
                ? `مطلوب، ${reasonMinLength} أحرف على الأقل.`
                : "مطلوب."}
            </p>
          </div>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>
            {cancelLabel}
          </AlertDialogCancel>
          <Button
            variant={tone}
            loading={pending}
            disabled={!reasonOk}
            onClick={() => void confirm()}
          >
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export { ConfirmDialog, type ConfirmDialogProps };
