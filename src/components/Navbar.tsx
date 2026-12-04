import SearchBar from "./SearchBar";
import { useState } from "react";
import UserInfoModal from "./UserInfoModal";

const Navbar = () => {
  const [openUser, setOpenUser] = useState(false);

  return (
    <nav className="bg-white/50 backdrop-blur-xl border-b border-b-slate-200 py-3 sticky top-0 z-20">
      <div className="container flex justify-between items-center">
        <SearchBar />
        <div className="ps-5 border-s border-s-slate-300 flex items-center gap-2">
          <button
            onClick={() => setOpenUser(true)}
            className="flex items-center gap-3"
          >
            <h2>Amal Kabashi</h2>
            <div className="w-10 h-10 bg-slate-500 rounded-full"></div>
          </button>
        </div>
      </div>

      <UserInfoModal open={openUser} onClose={() => setOpenUser(false)} />
    </nav>
  );
};

export default Navbar;
