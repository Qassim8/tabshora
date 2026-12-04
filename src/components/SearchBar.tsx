import { BiSearch } from "react-icons/bi";

const SearchBar = () => {
  return (
    <form className="relative flex items-center">
      <BiSearch className="absolute top-1/2 right-4 z-10 -translate-y-1/2 text-lg text-slate-400" />
      <input
        type="text"
        placeholder="ابحث عن طلاب, مدرسين, معاملات مالية"
        className="z-0 w-sm rounded-xl border border-slate-100 bg-slate-100/70 py-2 ps-10 placeholder:text-slate-400 focus:outline-1 focus:outline-emerald-400"
      />
    </form>
  );
};

export default SearchBar;
