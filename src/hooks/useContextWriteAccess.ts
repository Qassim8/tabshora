import { useAcademicYears } from "@/hooks/queries";
import { useAppContext } from "@/stores/appContext";

export type WriteAccess = { canWrite: boolean; reason: string | null };

export type WriteAccessOptions = {
  /**
   * The action creates data that belongs to one branch (a student, a fee):
   * "all branches" cannot be the target. Edits of an existing record do not
   * need this, since the record already has its branch.
   */
  needsBranch?: boolean;
  /**
   * School-wide setup (profile, branches, years, structure): not tied to the
   * selected year, so it works before any year exists and in an archived one.
   */
  schoolWide?: boolean;
};

/**
 * Whether the selected context accepts writes. An archived academic year is
 * read-only (analysis doc §1.4). The UI uses this to disable create/save
 * actions with the reason as a tooltip; services must enforce the same rule.
 */
export function useContextWriteAccess(
  options: WriteAccessOptions = {},
): WriteAccess {
  const branch = useAppContext((s) => s.branch);
  const academicYearId = useAppContext((s) => s.academicYearId);
  const years = useAcademicYears();

  if (options.schoolWide) return { canWrite: true, reason: null };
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
  if (options.needsBranch && branch === "all")
    return { canWrite: false, reason: "اختر فرعاً محدداً لإضافة البيانات" };
  return { canWrite: true, reason: null };
}
