import { useRef, type ComponentProps, type FormEvent } from "react";
import {
  FormProvider,
  useFormState,
  type FieldValues,
  type SubmitHandler,
  type UseFormReturn,
} from "react-hook-form";
import { AlertCircleIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTrackUnsaved } from "@/stores/unsavedChanges";

/** TOut differs from T when the schema narrows or transforms (Zod refine). */
type FormProps<T extends FieldValues, TOut = T> = Omit<
  ComponentProps<"form">,
  "onSubmit"
> & {
  form: UseFormReturn<T, unknown, TOut>;
  /**
   * May return a promise. While it runs, further submits are ignored (double
   * click, Enter twice). A thrown error becomes the form's root error.
   */
  onSubmit: SubmitHandler<TOut>;
  /**
   * Ask before switching branch/year or leaving the page while edited.
   * Default true; turn off for filter/search forms.
   */
  trackUnsaved?: boolean;
};

/** RHF provider + <form> with a double-submit guard. */
function Form<T extends FieldValues, TOut = T>({
  form,
  onSubmit,
  trackUnsaved = true,
  className,
  children,
  ...props
}: FormProps<T, TOut>) {
  const { isDirty, isSubmitSuccessful } = form.formState;
  useTrackUnsaved(trackUnsaved && isDirty && !isSubmitSuccessful);

  // A ref, not state: two submit events can arrive before a re-render.
  const inFlight = useRef(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    form.clearErrors("root");
    try {
      await form.handleSubmit(onSubmit)(event);
    } catch (error) {
      form.setError("root", {
        type: "server",
        message: error instanceof Error ? error.message : "تعذّر الحفظ",
      });
    } finally {
      inFlight.current = false;
    }
  };

  return (
    <FormProvider {...form}>
      <form
        noValidate
        className={cn("grid gap-5", className)}
        onSubmit={(e) => void submit(e)}
        {...props}
      >
        {children}
      </form>
    </FormProvider>
  );
}

/** Shows the form-level error (server rejection) when there is one. */
function FormRootError({ className }: { className?: string }) {
  const { errors } = useFormState();
  const message = errors.root?.message;
  if (!message) return null;
  return (
    <div
      role="alert"
      className={cn(
        "flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive-subtle px-3 py-2 text-small text-destructive",
        className,
      )}
    >
      <AlertCircleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p>{message}</p>
    </div>
  );
}

export { Form, FormRootError, type FormProps };
