import { useId, type ReactNode } from "react";
import {
  FormProvider,
  type FieldValues,
  type SubmitHandler,
  type UseFormReturn,
} from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Form, FormRootError } from "@/components/ui/form";
import { SheetPanel, useRequestSheetClose } from "@/components/ui/sheet";
import { SubmitButton } from "@/components/ui/submit-button";

function CancelButton() {
  const requestClose = useRequestSheetClose();
  return (
    <Button type="button" variant="ghost" onClick={requestClose}>
      إلغاء
    </Button>
  );
}

type FormSheetProps<T extends FieldValues, TOut = T> = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  form: UseFormReturn<T, unknown, TOut>;
  onSubmit: SubmitHandler<TOut>;
  submitLabel?: string;
  /** The save creates branch-owned data (blocked on "all branches"). */
  needsBranch?: boolean;
  /** Setup that is not tied to the selected year. */
  schoolWide?: boolean;
  children: ReactNode;
};

/**
 * A SheetPanel around one form: Cancel asks before throwing edits away,
 * the save button is pinned in the footer, double submits are ignored and a
 * rejection from the service shows at the bottom of the form.
 */
function FormSheet<T extends FieldValues, TOut = T>({
  open,
  onOpenChange,
  title,
  description,
  size = "md",
  form,
  onSubmit,
  submitLabel = "حفظ",
  needsBranch,
  schoolWide,
  children,
}: FormSheetProps<T, TOut>) {
  const formId = useId();
  return (
    // The footer sits outside the <form>, so the provider wraps the panel.
    <FormProvider {...form}>
      <SheetPanel
        open={open}
        onOpenChange={onOpenChange}
        size={size}
        title={title}
        description={description}
        footer={
          <>
            <CancelButton />
            <SubmitButton
              form={formId}
              needsBranch={needsBranch}
              schoolWide={schoolWide}
            >
              {submitLabel}
            </SubmitButton>
          </>
        }
      >
        <Form id={formId} form={form} onSubmit={onSubmit}>
          {children}
          <FormRootError />
        </Form>
      </SheetPanel>
    </FormProvider>
  );
}

export { FormSheet, type FormSheetProps };
