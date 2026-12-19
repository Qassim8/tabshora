import { useState } from "react";
import { BanknoteIcon } from "lucide-react";
import type { ButtonProps } from "@/components/ui/button";
import { WriteButton } from "@/components/ui/write-button";
import { usePermission } from "@/auth/usePermission";
import { cn } from "@/lib/utils";
import type { Id } from "@/shared/schemas";
import { ReceivePaymentSheet } from "./ReceivePaymentSheet";

/**
 * «استلام دفعة»: opens the payment sheet for one payer. Hidden for users
 * who cannot take payments (the service checks again); disabled on «كل
 * الفروع» and in an archived year.
 */
export function ReceivePaymentButton({
  familyAccountId,
  label = "استلام دفعة",
  className,
  ...props
}: {
  familyAccountId: Id;
  label?: string;
} & Omit<ButtonProps, "onClick" | "children">) {
  const allowed = usePermission("create", "payments");
  const [open, setOpen] = useState(false);
  if (!allowed) return null;
  return (
    <>
      <WriteButton
        needsBranch
        {...props}
        className={cn(className)}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        <BanknoteIcon />
        {label}
      </WriteButton>
      {open && (
        <ReceivePaymentSheet familyAccountId={familyAccountId} onOpenChange={setOpen} />
      )}
    </>
  );
}
