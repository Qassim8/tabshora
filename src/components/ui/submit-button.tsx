import { useFormState } from "react-hook-form";
import { Button, type ButtonProps } from "@/components/ui/button";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { useContextWriteAccess } from "@/hooks/useContextWriteAccess";

type SubmitButtonProps = Omit<ButtonProps, "type" | "loading" | "asChild"> & {
  /** false for forms that do not write (search, filters). Default true. */
  writes?: boolean;
  /** The form creates branch-owned data: blocked while on "all branches". */
  needsBranch?: boolean;
  /** Setup that is not tied to the selected year (see useContextWriteAccess). */
  schoolWide?: boolean;
};

/**
 * Submit button for a <Form>: busy while submitting (the Form also ignores
 * repeat submits), and disabled with a reason in a read-only context.
 */
function SubmitButton({
  writes = true,
  needsBranch,
  schoolWide,
  disabled,
  children = "حفظ",
  ...props
}: SubmitButtonProps) {
  const { isSubmitting } = useFormState();
  const { canWrite, reason } = useContextWriteAccess({ needsBranch, schoolWide });
  const blocked = writes && !canWrite;

  return (
    <DisabledReason reason={blocked ? reason : null}>
      <Button
        type="submit"
        loading={isSubmitting}
        disabled={disabled || blocked}
        {...props}
      >
        {children}
      </Button>
    </DisabledReason>
  );
}

export { SubmitButton, type SubmitButtonProps };
