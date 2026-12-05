/**
 * The one list of application pages: router, sidebar, command palette and
 * document titles all read it. Groups follow the analysis doc §15.
 */
import type { ComponentType } from "react";
import {
  BadgeCheckIcon,
  BadgeDollarSignIcon,
  BookOpenIcon,
  BusIcon,
  CalendarCheckIcon,
  CalendarRangeIcon,
  ChartColumnIcon,
  ClipboardListIcon,
  ClipboardPasteIcon,
  FileClockIcon,
  FileUpIcon,
  GraduationCapIcon,
  HandCoinsIcon,
  HistoryIcon,
  LandmarkIcon,
  LayoutDashboardIcon,
  MapIcon,
  ReceiptIcon,
  SchoolIcon,
  SettingsIcon,
  ShieldCheckIcon,
  TableIcon,
  UserCogIcon,
  UserRoundIcon,
  UsersIcon,
  WalletIcon,
  type LucideIcon,
} from "lucide-react";
import type { ModuleKey } from "@/shared/modules";
import type { PermissionAction, Resource } from "@/shared/schemas";

export type NavGroupId =
  | "home"
  | "students"
  | "academic"
  | "finance"
  | "cash"
  | "attendance"
  | "transport"
  | "staff"
  | "payroll"
  | "reports"
  | "settings";

/** Sidebar order and headings (§15). */
export const navGroups: readonly { id: NavGroupId; label: string }[] = [
  { id: "home", label: "الرئيسية" },
  { id: "students", label: "الطلاب" },
  { id: "academic", label: "الشؤون الأكاديمية" },
  { id: "finance", label: "الرسوم والتحصيل" },
  { id: "cash", label: "الصندوق والمصروفات" },
  { id: "attendance", label: "الحضور" },
  { id: "transport", label: "الترحيل" },
  { id: "staff", label: "الموظفون" },
  { id: "payroll", label: "الرواتب" },
  { id: "reports", label: "التقارير" },
  { id: "settings", label: "الإعدادات" },
];

export type RoutePermission = { resource: Resource; action: PermissionAction };

type LazyPage = () => Promise<{ default: ComponentType }>;

export type AppRoute = {
  id: string;
  /** Absolute path, no trailing slash. */
  path: string;
  title: string;
  icon: LucideIcon;
  group: NavGroupId;
  /** null = any signed-in user. */
  permission: RoutePermission | null;
  /** planned: shown in development only, as an "under construction" page. */
  status: "ready" | "planned";
  /** false for detail pages reached from a list (/students/:id). */
  inNav?: boolean;
  /** The product module this page belongs to (default: core). Off = hidden everywhere. */
  module?: ModuleKey;
  /** Ready pages only. */
  page?: LazyPage;
};

const view = (resource: Resource): RoutePermission => ({
  resource,
  action: "view",
});

export const appRoutes: readonly AppRoute[] = [
  // الرئيسية
  {
    id: "dashboard",
    path: "/",
    title: "لوحة التحكم",
    icon: LayoutDashboardIcon,
    group: "home",
    permission: null,
    status: "ready",
    page: () => import("@/pages/Dashboard"),
  },

  // الطلاب
  {
    id: "students",
    path: "/students",
    title: "قائمة الطلاب",
    icon: GraduationCapIcon,
    group: "students",
    permission: view("students"),
    status: "ready",
    page: () => import("@/features/students/pages/StudentsListPage"),
  },
  {
    id: "student-profile",
    path: "/students/:studentId",
    title: "ملف الطالب",
    icon: UserRoundIcon,
    group: "students",
    permission: view("students"),
    status: "ready",
    inNav: false,
    page: () => import("@/features/students/pages/StudentProfilePage"),
  },
  {
    id: "students-import",
    path: "/students/import",
    title: "استيراد طلاب",
    icon: FileUpIcon,
    group: "students",
    permission: { resource: "students", action: "create" },
    status: "ready",
    inNav: false,
    page: () => import("@/features/students/pages/ImportStudentsPage"),
  },
  {
    id: "identity-completeness",
    module: "identity",
    path: "/students/identity-completeness",
    title: "اكتمال بيانات الهوية",
    icon: BadgeCheckIcon,
    group: "students",
    permission: view("student_identity"),
    status: "ready",
    page: () => import("@/features/students/pages/IdentityCompletenessPage"),
  },
  {
    id: "platform-entry",
    module: "platforms",
    path: "/students/platform-entry",
    title: "مساعد الإدخال في المنصات",
    icon: ClipboardPasteIcon,
    group: "students",
    permission: { resource: "student_identity", action: "update" },
    status: "ready",
    page: () => import("@/features/students/pages/PlatformEntryPage"),
  },
  {
    id: "guardians",
    path: "/guardians",
    title: "أولياء الأمور",
    icon: UsersIcon,
    group: "students",
    permission: view("guardians"),
    status: "ready",
    page: () => import("@/features/students/pages/GuardiansListPage"),
  },
  {
    id: "guardian-profile",
    path: "/guardians/:guardianId",
    title: "ولي الأمر",
    icon: UserRoundIcon,
    group: "students",
    permission: view("guardians"),
    status: "ready",
    inNav: false,
    page: () => import("@/features/students/pages/GuardianProfilePage"),
  },
  {
    id: "enrollments",
    path: "/enrollments",
    title: "التسجيلات والنقل",
    icon: ClipboardListIcon,
    group: "students",
    permission: view("enrollments"),
    status: "planned",
  },

  // الشؤون الأكاديمية
  {
    id: "classes",
    path: "/classes",
    title: "الصفوف والشعب",
    icon: SchoolIcon,
    group: "academic",
    permission: view("academic"),
    status: "ready",
    page: () => import("@/pages/Classes"),
  },
  {
    id: "academic-years",
    path: "/academic/years",
    title: "الأعوام الدراسية",
    icon: CalendarRangeIcon,
    group: "academic",
    permission: view("academic"),
    status: "planned",
  },
  {
    id: "subjects",
    path: "/academic/subjects",
    title: "المواد",
    icon: BookOpenIcon,
    group: "academic",
    permission: view("academic"),
    status: "planned",
  },
  {
    id: "timetables",
    module: "staff",
    path: "/academic/timetables",
    title: "الجداول",
    icon: TableIcon,
    group: "academic",
    permission: view("academic"),
    status: "planned",
  },

  // الرسوم والتحصيل
  {
    id: "fees",
    module: "fees",
    path: "/fees",
    title: "الرسوم",
    icon: WalletIcon,
    group: "finance",
    permission: view("fees"),
    status: "ready",
    page: () => import("@/pages/Fees"),
  },
  {
    id: "payments",
    module: "fees",
    path: "/payments",
    title: "سندات القبض",
    icon: ReceiptIcon,
    group: "finance",
    permission: view("payments"),
    status: "planned",
  },
  {
    id: "arrears",
    module: "fees",
    path: "/fees/arrears",
    title: "المتأخرات",
    icon: FileClockIcon,
    group: "finance",
    permission: view("fees"),
    status: "planned",
  },

  // الصندوق والمصروفات
  {
    id: "cashboxes",
    module: "cash",
    path: "/cashboxes",
    title: "الصناديق",
    icon: LandmarkIcon,
    group: "cash",
    permission: view("cashboxes"),
    status: "planned",
  },
  {
    id: "expenses",
    module: "cash",
    path: "/expenses",
    title: "المصروفات",
    icon: HandCoinsIcon,
    group: "cash",
    permission: view("expenses"),
    status: "planned",
  },

  // الحضور
  {
    id: "attendance",
    module: "attendance",
    path: "/attendance",
    title: "الحضور",
    icon: CalendarCheckIcon,
    group: "attendance",
    permission: view("attendance"),
    status: "ready",
    page: () => import("@/pages/Attendance"),
  },

  // الترحيل
  {
    id: "transport-routes",
    module: "transport",
    path: "/transport/routes",
    title: "المسارات والمشتركون",
    icon: BusIcon,
    group: "transport",
    permission: view("transport"),
    status: "planned",
  },
  {
    id: "transport-manifests",
    module: "transport",
    path: "/transport/manifests",
    title: "كشوف الركاب",
    icon: MapIcon,
    group: "transport",
    permission: view("transport"),
    status: "planned",
  },

  // الموظفون
  {
    id: "teachers",
    module: "staff",
    path: "/teachers",
    title: "المعلمون",
    icon: UsersIcon,
    group: "staff",
    permission: view("employees"),
    status: "ready",
    page: () => import("@/pages/Teachers"),
  },
  {
    id: "employees",
    module: "staff",
    path: "/employees",
    title: "كل الموظفين",
    icon: UserCogIcon,
    group: "staff",
    permission: view("employees"),
    status: "planned",
  },

  // الرواتب
  {
    id: "payroll",
    module: "staff",
    path: "/payroll",
    title: "مسيرات الرواتب",
    icon: BadgeDollarSignIcon,
    group: "payroll",
    permission: view("payroll"),
    status: "planned",
  },

  // التقارير
  {
    id: "reports",
    module: "fees",
    path: "/reports",
    title: "التقارير",
    icon: ChartColumnIcon,
    group: "reports",
    permission: view("reports"),
    status: "planned",
  },

  // الإعدادات
  {
    id: "settings",
    path: "/settings",
    title: "الإعدادات",
    icon: SettingsIcon,
    group: "settings",
    permission: null,
    status: "ready",
    page: () => import("@/pages/Settings"),
  },
  {
    id: "external-platforms",
    module: "platforms",
    path: "/settings/platforms",
    title: "المنصات الخارجية",
    icon: ClipboardPasteIcon,
    group: "settings",
    permission: view("external_platform"),
    status: "ready",
    page: () => import("@/features/students/pages/PlatformsAdminPage"),
  },
  {
    id: "users",
    path: "/settings/users",
    title: "المستخدمون والأدوار",
    icon: ShieldCheckIcon,
    group: "settings",
    permission: view("users"),
    status: "planned",
  },
  {
    id: "audit-log",
    path: "/settings/audit-log",
    title: "سجل التدقيق",
    icon: HistoryIcon,
    group: "settings",
    permission: view("audit_log"),
    status: "planned",
  },
];
