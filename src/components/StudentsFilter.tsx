import { BiSearch } from "react-icons/bi";

type Option = { id: string; name: string };

type StudentsFilterProps = {
  search: string;
  onSearchChange: (value: string) => void;
  gradeId: string;
  onGradeChange: (value: string) => void;
  grades: Option[];
};

const StudentsFilter = ({
  search,
  onSearchChange,
  gradeId,
  onGradeChange,
  grades,
}: StudentsFilterProps) => {
  return (
    <div className="flex items-center justify-start gap-5 p-5">
      <form
        className="relative grow"
        role="search"
        onSubmit={(e) => e.preventDefault()}
      >
        <BiSearch className="absolute start-4 top-1/2 z-10 -translate-y-1/2 text-lg text-slate-400" />
        <input
          type="search"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="بحث بالاسم أو رقم الطالب أو جوال ولي الأمر"
          aria-label="بحث في الطلاب"
          className="z-0 w-full rounded-2xl border border-slate-200 bg-slate-100/70 py-2 ps-10 shadow placeholder:text-slate-400 focus:outline-1 focus:outline-emerald-400"
        />
      </form>
      <select
        value={gradeId}
        onChange={(e) => onGradeChange(e.target.value)}
        aria-label="تصفية حسب الصف"
        className="grow rounded-2xl border border-slate-200 bg-slate-100/70 p-2 text-slate-600 shadow outline-none"
      >
        <option value="">الصف: الكل</option>
        {grades.map((g) => (
          <option key={g.id} value={g.id}>
            الصف: {g.name}
          </option>
        ))}
      </select>
    </div>
  );
};

export default StudentsFilter;
