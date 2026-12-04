import { useId, type ReactNode } from "react";
import {
  useController,
  type Control,
  type ControllerFieldState,
  type ControllerRenderProps,
  type FieldPath,
  type FieldValues,
} from "react-hook-form";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/** Spread onto the control so label, hint and error are announced. */
type FieldA11y = {
  id: string;
  "aria-invalid": boolean;
  "aria-required": boolean | undefined;
  "aria-describedby": string | undefined;
};

type FieldProps = {
  label: ReactNode;
  required?: boolean;
  hint?: ReactNode;
  error?: string;
  /** Optional fixed id for the control (defaults to a generated one). */
  id?: string;
  className?: string;
  children: (a11y: FieldA11y) => ReactNode;
};

/** Label, required marker, hint and error around any control. */
function Field({
  label,
  required = false,
  hint,
  error,
  id: idProp,
  className,
  children,
}: FieldProps) {
  const generated = useId();
  const id = idProp ?? generated;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy =
    [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ") ||
    undefined;

  return (
    <div
      data-slot="field"
      data-invalid={error ? true : undefined}
      className={cn("grid content-start gap-2", className)}
    >
      <Label htmlFor={id}>
        {label}
        {required && (
          <span aria-hidden className="text-destructive">
            *
          </span>
        )}
      </Label>
      {children({
        id,
        "aria-invalid": Boolean(error),
        "aria-required": required || undefined,
        "aria-describedby": describedBy,
      })}
      {hint && !error && (
        <p id={hintId} className="text-caption text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-caption font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

type FormFieldProps<
  T extends FieldValues,
  N extends FieldPath<T>,
  TOut = T,
> = Omit<FieldProps, "error" | "children"> & {
  name: N;
  /** Defaults to the surrounding <Form>. */
  control?: Control<T, unknown, TOut>;
  render: (props: {
    field: ControllerRenderProps<T, N>;
    fieldState: ControllerFieldState;
    a11y: FieldA11y;
  }) => ReactNode;
};

/** A Field bound to a React Hook Form field (value, onChange, error). */
function FormField<T extends FieldValues, N extends FieldPath<T>, TOut = T>({
  name,
  control,
  render,
  ...fieldProps
}: FormFieldProps<T, N, TOut>) {
  const { field, fieldState } = useController<T, N, TOut>({ name, control });
  return (
    <Field {...fieldProps} error={fieldState.error?.message}>
      {(a11y) => render({ field, fieldState, a11y })}
    </Field>
  );
}

export {
  Field,
  FormField,
  type FieldA11y,
  type FieldProps,
  type FormFieldProps,
};
