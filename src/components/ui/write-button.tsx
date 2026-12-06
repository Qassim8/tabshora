import { Button, type ButtonProps } from "@/components/ui/button";
import { DisabledReason } from "@/components/ui/disabled-reason";
import {
  useContextWriteAccess,
  type WriteAccessOptions,
} from "@/hooks/useContextWriteAccess";

/**
 * A button for actions that write data (create, edit, approve). Disabled with
 * the reason as a tooltip when the context is read-only (archived year).
 * Pass `needsBranch` for actions that create branch-owned data.
 * Permission checks stay with the caller (hide or `<Can>`).
 */
function WriteButton({
  disabled,
  needsBranch,
  schoolWide,
  ...props
}: ButtonProps & WriteAccessOptions) {
  const { canWrite, reason } = useContextWriteAccess({ needsBranch, schoolWide });
  return (
    <DisabledReason reason={canWrite ? null : reason}>
      <Button disabled={disabled || !canWrite} {...props} />
    </DisabledReason>
  );
}

export { WriteButton };
