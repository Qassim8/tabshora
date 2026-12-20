import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Form, FormRootError } from "@/components/ui/form";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { useChangePassword } from "@/hooks/queries";
import {
  ChangePasswordFormSchema,
  type ChangePasswordFormValues,
} from "../forms/changePassword";

type Props = {
  /** The temporary password is the "current" one on a first sign-in. */
  currentLabel?: string;
  onDone: () => void;
};

/** Own-password form: used by the forced screen and by the account menu. */
export function ChangePasswordForm({
  currentLabel = "كلمة المرور الحالية",
  onDone,
}: Props) {
  const change = useChangePassword();
  const form = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(ChangePasswordFormSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirm: "" },
  });
  const field = (
    name: keyof ChangePasswordFormValues,
    label: string,
    autoComplete: string,
    hint?: string,
  ) => (
    <FormField
      control={form.control}
      name={name}
      label={label}
      required
      hint={hint}
      render={({ field: f, a11y }) => (
        <Input
          {...f}
          {...a11y}
          type="password"
          dir="ltr"
          autoComplete={autoComplete}
          className="text-end"
        />
      )}
    />
  );
  return (
    <Form
      form={form}
      trackUnsaved={false}
      onSubmit={async (v) => {
        await change.mutateAsync({
          currentPassword: v.currentPassword,
          newPassword: v.newPassword,
        });
        onDone();
      }}
    >
      {field("currentPassword", currentLabel, "current-password")}
      {field(
        "newPassword",
        "كلمة المرور الجديدة",
        "new-password",
        "10 أحرف على الأقل.",
      )}
      {field("confirm", "أعد كتابتها", "new-password")}
      <FormRootError />
      <SubmitButton writes={false} size="lg" className="w-full">
        حفظ كلمة المرور
      </SubmitButton>
    </Form>
  );
}
