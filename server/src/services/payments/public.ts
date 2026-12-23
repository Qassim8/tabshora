/**
 * The public check of a receipt (docs/server/02-api.md §8): whoever holds the
 * QR sees six fields, as they are today. A malformed code, an unknown one and
 * a missing one give the same answer.
 */
import { notFound } from "@/shared/errors";
import { firstNameOf } from "@/shared/names";
import type { PaymentStatus, ReceiptSnapshot, ReceiptVerification } from "@/shared/schemas";
import type { Db } from "../../db";
import { day } from "../setup/common";
import { isReceiptToken, receiptTokenHash } from "./token";

export async function verifyReceipt(db: Db, token: string): Promise<ReceiptVerification> {
  // Always one query, so a malformed code takes about as long as an unknown one.
  const p = await db.selectFrom("payments").select(["status", "number", "receivedOn", "currency", "receipt"])
    .where("verificationTokenHash", "=", receiptTokenHash(token)).executeTakeFirst();
  if (!p?.number || !p.receipt || !isReceiptToken(token)) throw notFound("الإيصال");
  const receipt = p.receipt as ReceiptSnapshot;
  return {
    status: p.status as PaymentStatus,
    schoolName: receipt.school.name,
    number: p.number,
    receivedOn: day(p.receivedOn),
    amount: { amountMinor: receipt.amountMinor, currency: p.currency.trim() },
    payerFirstName: firstNameOf(receipt.payer.fullName),
  };
}
