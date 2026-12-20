import { CopyIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { copyText } from "@/lib/clipboard";

export type RevealedPassword = {
  name: string;
  email: string;
  password: string;
  /** New account or a reset: only the wording differs. */
  kind: "created" | "reset";
};

/**
 * The temporary password is shown once, here, and nowhere else: the server
 * keeps only its hash. The owner hands it to the person, who must change it
 * at the first sign-in.
 */
export function TemporaryPasswordDialog({
  value,
  onClose,
}: {
  value: RevealedPassword | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={value !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        {value && (
          <>
            <DialogHeader>
              <DialogTitle>
                {value.kind === "created"
                  ? `تمت إضافة ${value.name}`
                  : `كلمة مرور جديدة لـ${value.name}`}
              </DialogTitle>
              <DialogDescription>
                سلّمها له الآن: لن تظهر مرة أخرى. سيختار كلمة مرور جديدة عند أول
                دخول.
              </DialogDescription>
            </DialogHeader>
            <dl className="grid gap-3 rounded-lg border bg-muted/40 p-4">
              <div className="grid gap-0.5">
                <dt className="text-small text-muted-foreground">البريد</dt>
                <dd dir="ltr" className="text-start">
                  {value.email}
                </dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-small text-muted-foreground">
                  كلمة المرور المؤقتة
                </dt>
                <dd
                  dir="ltr"
                  className="select-all text-start font-mono text-h2 font-semibold tracking-wider"
                >
                  {value.password}
                </dd>
              </div>
            </dl>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={async () =>
                  (await copyText(value.password))
                    ? toast.success("تم النسخ")
                    : toast.error("تعذّر النسخ، انسخها يدوياً")
                }
              >
                <CopyIcon aria-hidden />
                نسخ
              </Button>
              <Button onClick={onClose}>تم، سلّمتها</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
