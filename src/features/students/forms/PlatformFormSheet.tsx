import { useFieldArray, useForm, useFormContext } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useSavePlatform } from "@/hooks/queries";
import {
  copyFormatLabels,
  defaultFormatFor,
  formatsFor,
  platformSources,
} from "@/shared/platformEntry";
import {
  PlatformSource,
  SavePlatformInput,
  type ExternalPlatform,
} from "@/shared/schemas";

type Props = {
  /** null = new platform. */
  platform: ExternalPlatform | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const blankField = (): SavePlatformInput["fields"][number] => ({
  source: "firstName",
  label: platformSources.firstName.label,
  format: "text",
  required: true,
});

/** Name plus the ordered fields of the platform (order = the platform's own). */
export function PlatformFormSheet({ platform, open, onOpenChange }: Props) {
  const save = useSavePlatform();
  const form = useForm<SavePlatformInput>({
    resolver: zodResolver(SavePlatformInput),
    defaultValues: {
      name: platform?.name ?? "",
      fields: platform?.fields.map(({ source, label, format, required }) => ({
        source,
        label,
        format,
        required,
      })) ?? [blankField()],
    },
  });
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title={platform ? "تعديل المنصة" : "منصة جديدة"}
      description="رتّب الحقول كما تظهر على المنصة، فيعرضها المساعد بنفس الترتيب."
      size="xl"
      form={form}
      onSubmit={async (v) => {
        await save.mutateAsync({ id: platform?.id ?? null, input: v });
        toast.success(platform ? "تم حفظ المنصة" : "تمت إضافة المنصة");
        onOpenChange(false);
      }}
    >
      <FormField
        control={form.control}
        name="name"
        label="اسم المنصة"
        required
        render={({ field, a11y }) => (
          <Input {...field} {...a11y} autoComplete="off" />
        )}
      />
      <FieldsEditor />
    </FormSheet>
  );
}

function FieldsEditor() {
  const { control, setValue, getValues, formState } =
    useFormContext<SavePlatformInput>();
  const { fields, append, remove, move } = useFieldArray({
    control,
    name: "fields",
  });
  const rootError = formState.errors.fields?.root?.message ?? formState.errors.fields?.message;
  return (
    <fieldset className="grid gap-3">
      <legend className="mb-1 text-small font-medium">
        الحقول (<span className="tabular">{fields.length}</span>)
      </legend>
      <ol className="grid gap-3">
        {fields.map((item, i) => {
          const kind = platformSources[getValues(`fields.${i}.source`)].kind;
          return (
            <li
              key={item.id}
              className="grid gap-3 rounded-lg border bg-card p-3 sm:grid-cols-[auto_1fr_1fr_1fr_auto_auto] sm:items-start"
            >
              <span className="tabular grid size-7 place-items-center rounded-full bg-muted text-caption sm:mt-7">
                {i + 1}
              </span>
              <FormField
                control={control}
                name={`fields.${i}.source`}
                label="من أين تُؤخذ القيمة"
                render={({ field, a11y }) => (
                  <Select
                    value={field.value}
                    onValueChange={(v) => {
                      const source = PlatformSource.parse(v);
                      const oldLabel = platformSources[field.value].label;
                      field.onChange(source);
                      // Keep the label in step while it is still the default.
                      if (getValues(`fields.${i}.label`) === oldLabel)
                        setValue(
                          `fields.${i}.label`,
                          platformSources[source].label,
                        );
                      const allowed = formatsFor(platformSources[source].kind);
                      if (!allowed.includes(getValues(`fields.${i}.format`)))
                        setValue(`fields.${i}.format`, defaultFormatFor(source));
                    }}
                  >
                    <SelectTrigger {...a11y} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PlatformSource.options.map((o) => (
                        <SelectItem key={o} value={o}>
                          {platformSources[o].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <FormField
                control={control}
                name={`fields.${i}.label`}
                label="اسم الحقل كما في المنصة"
                required
                render={({ field, a11y }) => (
                  <Input {...field} {...a11y} autoComplete="off" />
                )}
              />
              <FormField
                control={control}
                name={`fields.${i}.format`}
                label="صيغة النسخ"
                render={({ field, a11y }) => (
                  <Select
                    value={field.value}
                    onValueChange={field.onChange}
                    disabled={formatsFor(kind).length < 2}
                  >
                    <SelectTrigger {...a11y} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {formatsFor(kind).map((o) => (
                        <SelectItem key={o} value={o}>
                          {copyFormatLabels[o]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <FormField
                control={control}
                name={`fields.${i}.required`}
                label="إلزامي"
                render={({ field, a11y }) => (
                  <Switch
                    id={a11y.id}
                    checked={field.value}
                    onCheckedChange={field.onChange}
                    aria-label={`الحقل ${i + 1} إلزامي`}
                  />
                )}
              />
              <div className="flex gap-1 sm:mt-7">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`رفع الحقل ${i + 1}`}
                  disabled={i === 0}
                  onClick={() => move(i, i - 1)}
                >
                  <ArrowUpIcon />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`إنزال الحقل ${i + 1}`}
                  disabled={i === fields.length - 1}
                  onClick={() => move(i, i + 1)}
                >
                  <ArrowDownIcon />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`حذف الحقل ${i + 1}`}
                  disabled={fields.length === 1}
                  onClick={() => remove(i)}
                >
                  <Trash2Icon />
                </Button>
              </div>
            </li>
          );
        })}
      </ol>
      {rootError && (
        <p role="alert" className="text-caption font-medium text-destructive">
          {rootError}
        </p>
      )}
      <Button
        type="button"
        variant="outline"
        className="justify-self-start"
        onClick={() => append(blankField())}
      >
        <PlusIcon />
        إضافة حقل
      </Button>
    </fieldset>
  );
}
