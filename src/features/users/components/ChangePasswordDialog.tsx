import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ChangePasswordForm } from "./ChangePasswordForm";

/** Own password, from the account menu. Other sessions end on success. */
export function ChangePasswordDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>تغيير كلمة المرور</DialogTitle>
          <DialogDescription>
            بعد التغيير تنتهي جلساتك على الأجهزة الأخرى.
          </DialogDescription>
        </DialogHeader>
        <ChangePasswordForm
          onDone={() => {
            toast.success("تم تغيير كلمة المرور");
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
