import { Outlet } from "react-router";
import Navbar from "../components/Navbar";
import SideBar from "../components/SideBar";

const Layout = () => {
  return (
    <div className="flex">
      <SideBar />
      <div className="w-full bg-slate-50">
        <Navbar />
        <Outlet />
      </div>
    </div>
  );
};

export default Layout;
