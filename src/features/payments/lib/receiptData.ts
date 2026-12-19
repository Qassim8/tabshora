import type { Payment } from "@/shared/schemas";
import type { ReceiptDocData } from "../components/ReceiptDocument";

/** The verification page's full address (what the QR holds). */
export function verifyUrlOf(token: string | null): string | null {
  if (!token) return null;
  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://example.invalid";
  return new URL(`/r/${token}`, origin).toString();
}

/** What the receipt prints, from the saved payment and its frozen copy. */
export function receiptDocData(
  payment: Payment,
  refundedMinor = 0,
): ReceiptDocData | null {
  if (!payment.receipt) return null;
  return {
    number: payment.number,
    receivedOn: payment.receivedOn,
    currency: payment.currency,
    notes: payment.notes,
    status: payment.status,
    cancelReason: payment.cancelReason,
    receipt: payment.receipt,
    refundedMinor,
    verifyUrl: verifyUrlOf(payment.verificationToken),
  };
}
