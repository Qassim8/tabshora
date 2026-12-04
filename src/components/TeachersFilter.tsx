import { BiSearch } from "react-icons/bi";

const TeachersFilter = () => {
  return (
    <div className="card-container flex items-center justify-start gap-5">
      <form className="relative grow">
        <BiSearch className="absolute top-1/2 right-4 z-10 -translate-y-1/2 text-lg text-slate-400" />
        <input
          type="text"
          placeholder="بحث سريع....."
          className="z-0 w-full rounded-2xl border border-slate-200 bg-slate-100/70 py-2 ps-10 placeholder:text-slate-400 focus:outline-1 focus:outline-emerald-400"
        />
      </form>
      <select
        name=""
        id=""
        className="rounded-2xl border border-slate-200 bg-slate-100/70 p-2 text-slate-600 outline-none"
      >
        <option value="">التخصص: الكل</option>
        <option value="">التخصص: العربية</option>
        <option value="">التخصص: التربية الاسلامية</option>
        <option value="">التخصص: الانجليزية</option>
        <option value="">التخصص: الكيمياء</option>
        <option value="">التخصص: الفيزياء</option>
        <option value="">التخصص: الاحياء</option>
      </select>
    </div>
  );
};

export default TeachersFilter;
