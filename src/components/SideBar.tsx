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
    <aside className="sticky top-0 h-screen w-72 border-e border-e-slate-200 bg-white">
      <Link
        to={"/"}
        className="mb-10 flex h-20 max-w-full items-center justify-start p-3"
      >
        <img src="/logo.png" alt="logo" className="h-full w-full" />
      </Link>
      <div className="my-12 space-y-3 px-3">
        {links.map(({ name, href, icon }) => (
          <NavLink
            key={name}
            to={href}
            end
            className="flex items-center gap-4 p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700"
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
