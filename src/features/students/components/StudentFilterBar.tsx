import { useEffect, useMemo, useState } from "react";
import { FilterXIcon, SlidersHorizontalIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FilterSelect } from "@/components/ui/filter-select";
import { SearchField, Toolbar } from "@/components/ui/toolbar";
import { useGrades, useSections, useStages } from "@/hooks/queries";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  accountStandingLabels,
  genderLabels,
  studentStatusLabels,
} from "@/shared/labels";
import { AccountStanding, Gender, StudentStatus } from "@/shared/schemas";
import type { StudentFilters } from "../hooks/useStudentFilters";

const optionsOf = <K extends string>(labels: Record<K, string>) =>
  (Object.keys(labels) as K[]).map((value) => ({
    value,
    label: labels[value],
  }));

type StudentFilterBarProps = {
  filters: StudentFilters;
  onChange: (patch: Partial<StudentFilters>) => void;
  onClear: () => void;
  activeCount: number;
  /** Standing is a financial filter: only offered with fees:view. */
  canFilterStanding: boolean;
};

/** Search + stage → grade → section + status + gender (+ standing). */
export function StudentFilterBar({
  filters,
  onChange,
  onClear,
  activeCount,
  canFilterStanding,
}: StudentFilterBarProps) {
  const stages = useStages();
  const grades = useGrades();
  const sections = useSections({ pageSize: 200 });
  const [open, setOpen] = useState(false);

  // The text box types freely; the URL follows after a short pause.
  const [text, setText] = useState(filters.q);
  const debounced = useDebouncedValue(text.trim());
  useEffect(() => {
    if (debounced !== filters.q) onChange({ q: debounced });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the typed text settles
  }, [debounced]);
  // Cleared from outside (the "clear" button, back/forward).
  const [seenQ, setSeenQ] = useState(filters.q);
  if (seenQ !== filters.q) {
    setSeenQ(filters.q);
    if (filters.q !== text.trim()) setText(filters.q);
  }

  const stageOptions = useMemo(
    () =>
      (stages.data ?? [])
        .filter((s) => s.archivedAt === null)
        .sort((a, b) => a.order - b.order)
        .map((s) => ({ value: s.id, label: s.name })),
    [stages.data],
  );
  const gradeOptions = useMemo(
    () =>
      (grades.data ?? [])
        .filter(
          (g) =>
            g.archivedAt === null &&
            (!filters.stageId || g.stageId === filters.stageId),
        )
        .sort((a, b) => a.order - b.order)
        .map((g) => ({ value: g.id, label: g.name })),
    [grades.data, filters.stageId],
  );
  const sectionOptions = useMemo(() => {
    const gradeIds = new Set(
      (grades.data ?? [])
        .filter((g) => !filters.stageId || g.stageId === filters.stageId)
        .map((g) => g.id),
    );
    return (sections.data?.items ?? [])
      .filter(
        (s) =>
          s.archivedAt === null &&
          (filters.gradeId
            ? s.gradeId === filters.gradeId
            : gradeIds.has(s.gradeId)),
      )
      .sort(
        (a, b) =>
          a.gradeOrder - b.gradeOrder || a.name.localeCompare(b.name, "ar"),
      )
      .map((s) => ({
        value: s.id,
        label: filters.gradeId ? s.name : `${s.gradeName} - ${s.name}`,
      }));
  }, [sections.data, grades.data, filters.stageId, filters.gradeId]);

  return (
    <Toolbar className="w-full">
      <div className="flex w-full gap-2 sm:w-auto">
        <SearchField
          label="بحث بالاسم أو الرقم أو هاتف ولي الأمر"
          value={text}
          onChange={setText}
        />
        <Button
          variant="outline"
          className="sm:hidden"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <SlidersHorizontalIcon />
          تصفية{activeCount > 0 ? ` (${activeCount})` : ""}
        </Button>
      </div>
      <div
        className={
          open
            ? "grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap"
            : "hidden sm:flex sm:flex-wrap sm:gap-2"
        }
      >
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
          label="حالة الطالب"
          allLabel="كل الحالات"
          value={filters.status}
          onChange={(v) =>
            onChange({ status: StudentStatus.safeParse(v).data ?? null })
          }
          options={optionsOf(studentStatusLabels)}
        />
        <FilterSelect
          label="الجنس"
          allLabel="الجنسان"
          value={filters.gender}
          onChange={(v) =>
            onChange({ gender: Gender.safeParse(v).data ?? null })
          }
          options={optionsOf(genderLabels)}
        />
        {canFilterStanding && (
          <FilterSelect
            label="حالة الدفع"
            allLabel="كل حالات الدفع"
            value={filters.standing}
            onChange={(v) =>
              onChange({ standing: AccountStanding.safeParse(v).data ?? null })
            }
            options={optionsOf(accountStandingLabels)}
          />
        )}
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
