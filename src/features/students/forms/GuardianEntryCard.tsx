import { useFormContext } from "react-hook-form";
import { Trash2Icon } from "lucide-react";
import { FormField } from "@/components/ui/form-field";
import { IconButton } from "@/components/ui/icon-button";
import { Notice } from "@/components/ui/notice";
import { PhoneText } from "@/components/ui/phone-text";
import { RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { useGuardian } from "@/hooks/queries";
import { guardianRelationLabels } from "@/shared/labels";
import { GuardianRelation } from "@/shared/schemas";
import { PersonAvatar } from "../components/PersonAvatar";
import type { GuardianEntry } from "./guardianEntry";
import type { RegisterFormInput } from "./registerSchema";

type GuardianEntryCardProps = {
  index: number;
  entry: GuardianEntry;
  onRemove: () => void;
};

/** One guardian in the registration list: relation, payer, remove. */
export function GuardianEntryCard({
  index,
  entry,
  onRemove,
}: GuardianEntryCardProps) {
  const { control } = useFormContext<RegisterFormInput>();
  const payerId = `payer-${entry.key}`;
  // An existing guardian may already have children: show them (§19).
  const details = useGuardian(
    entry.mode === "existing" ? entry.guardianId : null,
  );
  const children = details.data?.children ?? [];

  return (
    <li className="grid gap-3 rounded-xl border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <PersonAvatar name={entry.fullName} />
          <div className="grid min-w-0">
            <span className="truncate font-medium">{entry.fullName}</span>
            <span className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
              <PhoneText value={entry.phone} />
              <span>
                {entry.mode === "new" ? "سيُنشأ ولي أمر جديد" : "ولي أمر مسجل"}
              </span>
            </span>
          </div>
        </div>
        <IconButton
          label={`إزالة ${entry.fullName}`}
          icon={<Trash2Icon />}
          onClick={onRemove}
          variant="ghost"
        />
      </div>

      <div className="grid items-end gap-4 sm:grid-cols-2">
        <FormField
          control={control}
          name={`guardians.${index}.relation`}
          label="صلة القرابة"
          render={({ field, a11y }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger {...a11y} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {GuardianRelation.options.map((r) => (
                  <SelectItem key={r} value={r}>
                    {guardianRelationLabels[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
        <div className="flex h-9 items-center gap-2">
          <RadioGroupItem value={entry.key} id={payerId} />
          <Label htmlFor={payerId}>الدافع للرسوم</Label>
        </div>
      </div>

      {entry.mode === "existing" && children.length > 0 && (
        <Notice tone="info" title="لولي الأمر أبناء مسجلون">
          <p>{children.map((c) => c.fullName).join("، ")}</p>
        </Notice>
      )}
    </li>
  );
}
