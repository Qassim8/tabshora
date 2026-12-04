import { BiSearch } from "react-icons/bi";

const StudentsFilter = () => {
  return (
    <div className="flex items-center justify-start gap-5 p-5">
      <form className="relative grow">
        <BiSearch className="absolute top-1/2 right-4 z-10 -translate-y-1/2 text-lg text-slate-400" />
        <input
          type="text"
          placeholder="بحث سريع....."
          className="z-0 w-full rounded-2xl border border-slate-200 bg-slate-100/70 py-2 ps-10 shadow placeholder:text-slate-400 focus:outline-1 focus:outline-emerald-400"
        />
      </form>
      <select
        name=""
        id=""
        className="grow rounded-2xl border border-slate-200 bg-slate-100/70 p-2 text-slate-600 shadow outline-none"
      >
        <option value="">الصف: الكل</option>
        <option value="">الصف: الاول ابتدائي</option>
        <option value="">الصف: الثاني ابتدائي</option>
        <option value="">الصف: الثالث ابتدائي</option>
      </select>
    </div>
  );
};

export default StudentsFilter;
