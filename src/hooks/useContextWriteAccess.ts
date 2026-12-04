import { useAcademicYears } from "@/hooks/queries";
import { useAppContext } from "@/stores/appContext";

export type WriteAccess = { canWrite: boolean; reason: string | null };

/**
 * Whether the selected context accepts writes. An archived academic year is
 * read-only (analysis doc §1.4). The UI uses this to disable create/save
 * actions with the reason as a tooltip; services must enforce the same rule.
 */
export function useContextWriteAccess(): WriteAccess {
  const academicYearId = useAppContext((s) => s.academicYearId);
  const years = useAcademicYears();

  if (academicYearId === null)
    return { canWrite: false, reason: "اختر العام الدراسي أولاً" };
  if (years.isPending)
    return { canWrite: false, reason: "جارٍ التحقق من العام الدراسي…" };
  if (years.isError)
    return { canWrite: false, reason: "تعذّر التحقق من العام الدراسي" };

  const year = years.data.find((y) => y.id === academicYearId);
  if (!year)
    return { canWrite: false, reason: "العام الدراسي المحدد غير متاح" };
  if (year.archivedAt !== null)
    return {
      canWrite: false,
      reason: `العام ${year.name} مؤرشف: للعرض فقط`,
    };
  return { canWrite: true, reason: null };
}
