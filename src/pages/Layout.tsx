import { Outlet } from "react-router";
import Navbar from "../components/Navbar";
import SideBar from "../components/SideBar";

const Layout = () => {
  return (
    <div className="flex">
      <SideBar />
      <div className="bg-slate-50 w-full">
        <Navbar />
        <Outlet />
      </div>
    </div>
  );
};

export default Layout;
