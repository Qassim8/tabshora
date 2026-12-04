import SearchBar from "./SearchBar";
import { useState } from "react";
import UserInfoModal from "./UserInfoModal";
import { ContextSwitcher } from "@/auth/ContextSwitcher";
import { DevUserSwitcher } from "@/auth/DevUserSwitcher";
import { useMe } from "@/hooks/queries";

const Navbar = () => {
  const [openUser, setOpenUser] = useState(false);
  const me = useMe();

  return (
    <nav className="sticky top-0 z-20 border-b border-b-slate-200 bg-white/50 py-3 backdrop-blur-xl">
      <div className="container flex items-center justify-between">
        <SearchBar />
        <div className="flex items-center gap-3">
          <DevUserSwitcher />
          <ContextSwitcher />
        </div>
        <div className="flex items-center gap-2 border-s border-s-slate-300 ps-5">
          <button
            onClick={() => setOpenUser(true)}
            className="flex items-center gap-3"
          >
            <h2>{me.data?.user.fullName ?? ""}</h2>
            <div className="h-10 w-10 rounded-full bg-slate-500"></div>
          </button>
        </div>
      </div>

      <UserInfoModal open={openUser} onClose={() => setOpenUser(false)} />
    </nav>
  );
};

export default Navbar;
