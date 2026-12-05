import { Combobox } from "@/components/ui/combobox";
import { capacityState, genderPlacementProblem } from "@/shared/placement";
import type {
  Gender,
  GenderPolicy,
  Id,
  SectionListItem,
} from "@/shared/schemas";

type SectionPickerProps = {
  sections: readonly SectionListItem[];
  value: Id | null;
  onChange: (id: Id | null) => void;
  gender: Gender;
  policy: GenderPolicy;
  /** The student's current section (not a valid target). */
  excludeId?: Id | null;
  loading?: boolean;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  id?: string;
};

/**
 * One list "grade - section" with seats left. A section the gender rule
 * excludes is shown disabled with the reason; a full one is allowed (the
 * capacity warning is shown under the field, as in registration).
 */
export function SectionPicker({
  sections,
  value,
  onChange,
  gender,
  policy,
  excludeId,
  loading,
  ...a11y
}: SectionPickerProps) {
  const options = sections
    .filter((s) => s.id !== excludeId && s.archivedAt === null)
    .map((s) => {
      const problem = genderPlacementProblem(gender, s, policy);
      const cap = capacityState(s.capacity, s.activeCount);
      const seats =
        cap.capacity === null
          ? `${s.activeCount} طالب`
          : cap.isFull
            ? `ممتلئة (${s.activeCount}/${cap.capacity})`
            : `${s.activeCount}/${cap.capacity}`;
      return {
        value: s.id,
        label: `${s.gradeName} - ${s.name}`,
        description: problem ?? seats,
        disabled: problem !== null,
      };
    });
  return (
    <Combobox
      {...a11y}
      value={value}
      onChange={(v) => onChange(v)}
      options={options}
      loading={loading}
      placeholder="اختر الشعبة"
      searchPlaceholder="ابحث باسم الصف أو الشعبة"
      emptyText="لا توجد شعب متاحة"
    />
  );
}
