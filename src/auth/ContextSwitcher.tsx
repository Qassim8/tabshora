import { hasSchoolScope } from "@/shared/permissions";
import { ALL_BRANCHES, useAppContext } from "@/stores/appContext";
import { useAcademicYears, useBranches, useMe } from "@/hooks/queries";

const selectClass =
  "rounded-2xl border border-slate-200 bg-slate-100/70 px-3 py-2 text-sm text-slate-700 outline-none";

/** Branch and academic year are always visible (analysis doc §15.1). */
export function ContextSwitcher() {
  const { branch, academicYearId, setBranch, setAcademicYear } =
    useAppContext();
  const branches = useBranches();
  const years = useAcademicYears();
  const me = useMe();
  const schoolWide = me.data ? hasSchoolScope(me.data.grants) : false;

  return (
    <div className="flex items-center gap-2">
      <label className="sr-only" htmlFor="ctx-branch">
        الفرع
      </label>
      <select
        id="ctx-branch"
        className={selectClass}
        value={branch ?? ""}
        onChange={(e) => setBranch(e.target.value)}
        disabled={!branches.data}
      >
        {schoolWide && <option value={ALL_BRANCHES}>كل الفروع</option>}
        {branches.data?.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
      <label className="sr-only" htmlFor="ctx-year">
        العام الدراسي
      </label>
      <select
        id="ctx-year"
        className={selectClass}
        value={academicYearId ?? ""}
        onChange={(e) => setAcademicYear(e.target.value)}
        disabled={!years.data}
      >
        {years.data?.map((y) => (
          <option key={y.id} value={y.id}>
            {y.name}
            {y.archivedAt ? " (مؤرشف)" : ""}
          </option>
        ))}
      </select>
    </div>
  );
}
