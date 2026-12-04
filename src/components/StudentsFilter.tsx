import { BiSearch } from "react-icons/bi";

const StudentsFilter = () => {
  return (
    <div className="flex justify-start items-center gap-5 p-5">
      <form className="grow relative ">
        <BiSearch className="text-slate-400 text-lg absolute -translate-y-1/2 top-1/2 right-4 z-10" />
        <input
          type="text"
          placeholder="بحث سريع....."
          className="w-full py-2 ps-10 bg-slate-100/70 shadow border border-slate-200 rounded-2xl placeholder:text-slate-400 focus:outline-1 focus:outline-emerald-400 z-0"
        />
      </form>
      <select
        name=""
        id=""
        className="grow p-2 text-slate-600 bg-slate-100/70 shadow outline-none border border-slate-200 rounded-2xl"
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
