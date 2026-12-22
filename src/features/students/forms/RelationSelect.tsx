import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { guardianRelationLabels } from "@/shared/labels";
import { GuardianRelation } from "@/shared/schemas";

type Relation = GuardianRelation;

export const RelationSelect = ({
  value,
  onChange,
  ...a11y
}: {
  value: Relation;
  onChange: (v: Relation) => void;
  id?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) => (
  <Select
    value={value}
    onValueChange={(v) => {
      const parsed = GuardianRelation.safeParse(v);
      if (parsed.success) onChange(parsed.data);
    }}
  >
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
);
