import type React from "react";
import {
  LuBookOpen,
  LuCalendarCheck,
  LuGraduationCap,
  LuLayoutDashboard,
  LuSettings,
  LuUsers,
  LuWallet,
} from "react-icons/lu";

import { Link, NavLink } from "react-router";

interface links {
  name: string;
  href: string;
  icon: React.ReactNode | string;
}

const SideBar = () => {
  const links: links[] = [
    { name: "الرئيسية", href: "/dashboard", icon: <LuLayoutDashboard /> },
    { name: "الطلاب", href: "students", icon: <LuGraduationCap /> },
    { name: "الحضور", href: "attendance", icon: <LuCalendarCheck /> },
    { name: "المعلمين", href: "teachers", icon: <LuUsers /> },
    { name: "الفصول", href: "classes", icon: <LuBookOpen /> },
    { name: "المالية", href: "fees", icon: <LuWallet /> },
    { name: "الاعدادت", href: "settings", icon: <LuSettings /> },
  ];

  return (
    <aside className="bg-white sticky top-0 h-screen w-72 border-e border-e-slate-200">
      <Link
        to={"/"}
        className="max-w-full h-20 flex justify-start items-center p-3 mb-10"
      >
        <img src="/logo.png" alt="logo" className="w-full h-full" />
      </Link>
      <div className="my-12 space-y-3 px-3">
        {links.map(({ name, href, icon }) => (
          <NavLink
            key={name}
            to={href}
            end
            className="flex items-center gap-4 text-slate-500 p-2 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <div className="text-xl">{icon}</div>
            <span>{name}</span>
          </NavLink>
        ))}
      </div>
    </aside>
  );
};

export default SideBar;
