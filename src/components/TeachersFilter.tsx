import { BiSearch } from "react-icons/bi";

type TeachersFilterProps = {
  search: string;
  onSearchChange: (value: string) => void;
  specialty: string;
  onSpecialtyChange: (value: string) => void;
  specialties: string[];
};

const TeachersFilter = ({
  search,
  onSearchChange,
  specialty,
  onSpecialtyChange,
  specialties,
}: TeachersFilterProps) => {
  return (
    <div className="card-container flex items-center justify-start gap-5">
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
          placeholder="بحث سريع....."
          aria-label="بحث في المعلمين"
          className="z-0 w-full rounded-2xl border border-slate-200 bg-slate-100/70 py-2 ps-10 placeholder:text-slate-400 focus:outline-1 focus:outline-emerald-400"
        />
      </form>
      <select
        value={specialty}
        onChange={(e) => onSpecialtyChange(e.target.value)}
        aria-label="تصفية حسب التخصص"
        className="rounded-2xl border border-slate-200 bg-slate-100/70 p-2 text-slate-600 outline-none"
      >
        <option value="">التخصص: الكل</option>
        {specialties.map((s) => (
          <option key={s} value={s}>
            التخصص: {s}
          </option>
        ))}
      </select>
    </div>
  );
};

export default TeachersFilter;
