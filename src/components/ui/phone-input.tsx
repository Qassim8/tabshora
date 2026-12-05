import type { ComponentProps } from "react";
import { toWesternDigits } from "@/shared/phone";
import { cn } from "@/lib/utils";
import { Input } from "./input";

/**
 * A phone field: always left-to-right, numeric keypad on phones, and Arabic or
 * Persian digits are turned into Western ones as they are typed (so what the
 * user sees is what is validated and stored). Normalising to E.164 stays in
 * `normalizePhone`; this only keeps the text consistent.
 */
function PhoneInput({
  className,
  onChange,
  ...props
}: Omit<ComponentProps<typeof Input>, "type" | "dir" | "inputMode">) {
  return (
    <Input
      type="tel"
      dir="ltr"
      inputMode="tel"
      autoComplete="off"
      className={cn("text-end", className)}
      onChange={(event) => {
        const converted = toWesternDigits(event.target.value);
        if (converted !== event.target.value) event.target.value = converted;
        onChange?.(event);
      }}
      {...props}
    />
  );
}

export { PhoneInput };
