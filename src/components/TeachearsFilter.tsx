import { BiSearch } from "react-icons/bi";

const TeachearsFilter = () => {
  return (
    <div className="flex justify-start items-center gap-5 card-container">
      <form className="grow relative ">
        <BiSearch className="text-slate-400 text-lg absolute -translate-y-1/2 top-1/2 right-4 z-10" />
        <input
          type="text"
          placeholder="بحث سريع....."
          className="w-full py-2 ps-10 bg-slate-100/70 border border-slate-200 rounded-2xl placeholder:text-slate-400 focus:outline-1 focus:outline-emerald-400 z-0"
        />
      </form>
      <select
        name=""
        id=""
        className="p-2 text-slate-600 bg-slate-100/70 outline-none border border-slate-200 rounded-2xl"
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

export default TeachearsFilter;
