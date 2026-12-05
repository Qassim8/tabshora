import { useEffect, useState } from "react";
import { FilterXIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FilterSelect } from "@/components/ui/filter-select";
import { SearchField, Toolbar } from "@/components/ui/toolbar";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { identityFieldLabels } from "@/shared/labels";
import { IDENTITY_FIELDS, IdentityFieldSchema } from "@/shared/schemas";
import { useClassOptions } from "../hooks/useClassOptions";
import type {
  IdentityAlertFilter,
  IdentityFilters,
} from "../hooks/useIdentityFilters";

const ALERT_OPTIONS: { value: IdentityAlertFilter; label: string }[] = [
  { value: "any", label: "منتهية أو تنتهي قريباً" },
  { value: "expired", label: "منتهية" },
  { value: "expiring", label: "تنتهي خلال 60 يوماً" },
];

type Props = {
  filters: IdentityFilters;
  onChange: (patch: Partial<IdentityFilters>) => void;
  onClear: () => void;
  activeCount: number;
};

/** Search, stage → grade → section, a missing field, and expiry alerts. */
export function IdentityFilterBar({
  filters,
  onChange,
  onClear,
  activeCount,
}: Props) {
  const { stageOptions, gradeOptions, sectionOptions } = useClassOptions(
    filters.stageId,
    filters.gradeId,
  );
  const [text, setText] = useState(filters.q);
  const debounced = useDebouncedValue(text.trim());
  useEffect(() => {
    if (debounced !== filters.q) onChange({ q: debounced });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the typed text settles
  }, [debounced]);
  const [seenQ, setSeenQ] = useState(filters.q);
  if (seenQ !== filters.q) {
    setSeenQ(filters.q);
    if (filters.q !== text.trim()) setText(filters.q);
  }

  return (
    <Toolbar className="w-full">
      <SearchField
        label="بحث بالاسم أو رقم الطالب"
        value={text}
        onChange={setText}
      />
      <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
        <FilterSelect
          label="المرحلة"
          allLabel="كل المراحل"
          value={filters.stageId}
          onChange={(stageId) => onChange({ stageId })}
          options={stageOptions}
        />
        <FilterSelect
          label="الصف"
          allLabel="كل الصفوف"
          value={filters.gradeId}
          onChange={(gradeId) => onChange({ gradeId })}
          options={gradeOptions}
        />
        <FilterSelect
          label="الشعبة"
          allLabel="كل الشعب"
          value={filters.sectionId}
          onChange={(sectionId) => onChange({ sectionId })}
          options={sectionOptions}
        />
        <FilterSelect
          label="الحقل الناقص"
          allLabel="أي حقل ناقص"
          value={filters.missing}
          onChange={(v) =>
            onChange({ missing: IdentityFieldSchema.safeParse(v).data ?? null })
          }
          options={IDENTITY_FIELDS.map((f) => ({
            value: f,
            label: `ينقصه: ${identityFieldLabels[f]}`,
          }))}
          className="sm:w-48"
        />
        <FilterSelect
          label="انتهاء الوثيقة"
          allLabel="كل الوثائق"
          value={filters.alerts}
          onChange={(v) =>
            onChange({
              alerts: ALERT_OPTIONS.find((o) => o.value === v)?.value ?? null,
            })
          }
          options={ALERT_OPTIONS}
          className="sm:w-48"
        />
        {activeCount > 0 && (
          <Button variant="ghost" onClick={onClear}>
            <FilterXIcon />
            مسح التصفية
          </Button>
        )}
      </div>
    </Toolbar>
  );
}
