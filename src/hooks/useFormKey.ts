import { useState } from "react";
import type { Id } from "@/shared/schemas";

/**
 * The key a form sends with its change (02-api §6): made once when the form
 * opens, so a double click or a retry after a lost answer is done once. Call
 * it in the component that is mounted per opening. A dialog that lives on its
 * page makes its key in the click that opens it instead.
 */
export function useFormKey(): Id {
  const [key] = useState(() => crypto.randomUUID());
  return key;
}
