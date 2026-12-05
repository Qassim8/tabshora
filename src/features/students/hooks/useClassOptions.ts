import { useMemo } from "react";
import { useGrades, useSections, useStages } from "@/hooks/queries";
import type { Id } from "@/shared/schemas";

type Option = { value: string; label: string };

/**
 * Stage → grade → section choices for list filters, narrowed by what is
 * already chosen above (a grade list for the chosen stage, and so on).
 */
export function useClassOptions(stageId: Id | null, gradeId: Id | null) {
  const stages = useStages();
  const grades = useGrades();
  const sections = useSections({ pageSize: 200 });

  const stageOptions = useMemo<Option[]>(
    () =>
      (stages.data ?? [])
        .filter((s) => s.archivedAt === null)
        .sort((a, b) => a.order - b.order)
        .map((s) => ({ value: s.id, label: s.name })),
    [stages.data],
  );
  const gradeOptions = useMemo<Option[]>(
    () =>
      (grades.data ?? [])
        .filter(
          (g) => g.archivedAt === null && (!stageId || g.stageId === stageId),
        )
        .sort((a, b) => a.order - b.order)
        .map((g) => ({ value: g.id, label: g.name })),
    [grades.data, stageId],
  );
  const sectionOptions = useMemo<Option[]>(() => {
    const gradeIds = new Set(
      (grades.data ?? [])
        .filter((g) => !stageId || g.stageId === stageId)
        .map((g) => g.id),
    );
    return (sections.data?.items ?? [])
      .filter(
        (s) =>
          s.archivedAt === null &&
          (gradeId ? s.gradeId === gradeId : gradeIds.has(s.gradeId)),
      )
      .sort(
        (a, b) =>
          a.gradeOrder - b.gradeOrder || a.name.localeCompare(b.name, "ar"),
      )
      .map((s) => ({
        value: s.id,
        label: gradeId ? s.name : `${s.gradeName} - ${s.name}`,
      }));
  }, [sections.data, grades.data, stageId, gradeId]);

  return { stageOptions, gradeOptions, sectionOptions };
}
