import { BiSearch } from "react-icons/bi";

const SearchBar = () => {
  return (
    <form className="flex items-center relative">
      <BiSearch className="text-slate-400 text-lg absolute -translate-y-1/2 top-1/2 right-4 z-10" />
      <input
        type="text"
        placeholder="ابحث عن طلاب, مدرسين, معاملات مالية"
        className="py-2 ps-10 bg-slate-100/70 border border-slate-100 w-sm rounded-xl placeholder:text-slate-400 focus:outline-1 focus:outline-emerald-400 z-0"
      />
    </form>
  );
};

export default SearchBar;
