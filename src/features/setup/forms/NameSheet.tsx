import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";

const NameForm = z.object({
  name: z
    .string()
    .trim()
    .min(1, "الاسم مطلوب")
    .max(80, "الاسم طويل (80 حرفاً كحد أقصى)"),
});
type NameValues = z.infer<typeof NameForm>;

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  label: string;
  initial?: string;
  submitLabel?: string;
  onSubmit: (name: string) => Promise<void>;
};

/** One required name: stages and grades. */
export function NameSheet({
  open,
  onOpenChange,
  title,
  description,
  label,
  initial = "",
  submitLabel,
  onSubmit,
}: Props) {
  const form = useForm<NameValues>({
    resolver: zodResolver(NameForm),
    defaultValues: { name: initial },
  });
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      submitLabel={submitLabel}
      schoolWide
      form={form}
      onSubmit={async (v) => {
        await onSubmit(v.name);
        onOpenChange(false);
      }}
    >
      <FormField
        control={form.control}
        name="name"
        label={label}
        required
        render={({ field, a11y }) => (
          <Input {...field} {...a11y} autoComplete="off" autoFocus />
        )}
      />
    </FormSheet>
  );
}
