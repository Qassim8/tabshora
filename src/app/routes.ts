/**
 * The one list of application pages: router, sidebar, command palette and
 * document titles all read it. Groups follow the analysis doc §15.
 */
import type { ComponentType } from "react";
import {
  BadgeCheckIcon,
  BadgeDollarSignIcon,
  BanknoteArrowDownIcon,
  BookOpenIcon,
  Building2Icon,
  BusIcon,
  CalendarCheckIcon,
  CalendarClockIcon,
  CalendarRangeIcon,
  ChartColumnIcon,
  ChartPieIcon,
  ClipboardListIcon,
  ClipboardPasteIcon,
  CoinsIcon,
  CupSodaIcon,
  FileClockIcon,
  FileUpIcon,
  GraduationCapIcon,
  HistoryIcon,
  LayersIcon,
  LayoutDashboardIcon,
  MapIcon,
  NotebookTextIcon,
  ReceiptIcon,
  ScaleIcon,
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
  | "accounting"
  | "transport"
  | "staff"
  | "payroll"
  | "settings";

/**
 * Sidebar order and headings (§15, DEC-050): the student first (the files,
 * then the attendance, DEC-051), then what is
 * asked of the parents, then the school's own money (its books, the canteen,
 * the reports), then the setup.
 */
export const navGroups: readonly { id: NavGroupId; label: string }[] = [
  { id: "home", label: "الرئيسية" },
  { id: "students", label: "الطلاب والحضور" },
  { id: "finance", label: "الرسوم" },
  { id: "accounting", label: "المالية" },
  { id: "transport", label: "الترحيل" },
  { id: "staff", label: "الموظفون" },
  { id: "payroll", label: "الرواتب" },
  { id: "academic", label: "الشؤون الأكاديمية" },
  { id: "settings", label: "الإعدادات" },
];

export type RoutePermission = { resource: Resource; action: PermissionAction };

type LazyPage = () => Promise<{ default: ComponentType }>;

/**
 * A link under a sidebar item that opens one view of its page (DEC-043).
 * It needs its page's permission and module, and its own on top.
 */
export type NavChild = {
  id: string;
  title: string;
  icon: LucideIcon;
  /** The `?tab=` of the view; none = the page as it opens. */
  tab?: string;
  permission?: RoutePermission;
  module?: ModuleKey;
};

export type AppRoute = {
  id: string;
  /** Absolute path, no trailing slash. */
  path: string;
  title: string;
  /** One line for the settings index card (setup pages only). */
  description?: string;
  icon: LucideIcon;
  group: NavGroupId;
  /** null = any signed-in user. */
  permission: RoutePermission | null;
  /**
   * Setup pages: listed in the menu only for those who manage them
   * (DEC-028); anyone with `permission` may still open them.
   */
  navPermission?: RoutePermission;
  /**
   * Leaves the sidebar when keeping it would push the menu past the flat
   * limit (DEC-032): the page stays reachable from the page that leads to
   * it, and the owner's longer, grouped menu keeps it.
   */
  foldable?: boolean;
  /**
   * Rarely used setup: the settings index folds it under «متقدم» (DEC-032).
   */
  advanced?: boolean;
  /**
   * Meaningless for a school with one active branch: out of the menu then
   * (the page still opens by address; DEC-032).
   */
  multiBranchOnly?: boolean;
  /** planned: shown in development only, as an "under construction" page. */
  status: "ready" | "planned";
  /** false for detail pages reached from a list (/students/:id). */
  inNav?: boolean;
  /**
   * The sidebar shows the item as a foldable group of these, when the user
   * may open at least two; otherwise it stays one plain link.
   */
  children?: readonly NavChild[];
  /** The product module this page belongs to (default: core). Off = hidden everywhere. */
  module?: ModuleKey;
  /**
   * Works before the school has an academic year (setup pages, dashboard).
   * Every other page shows "create the academic year first" until one exists.
   */
  contextFree?: boolean;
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
    title: "الرئيسية",
    icon: LayoutDashboardIcon,
    group: "home",
    permission: null,
    status: "ready",
    contextFree: true,
    page: () => import("@/features/home/pages/HomePage"),
  },

  // الطلاب
  {
    id: "students",
    path: "/students",
    title: "الطلاب",
    icon: GraduationCapIcon,
    group: "students",
    permission: view("students"),
    status: "ready",
    children: [
      { id: "students-list", title: "قائمة الطلاب", icon: GraduationCapIcon },
      {
        id: "students-guardians",
        title: "أولياء الأمور",
        icon: UsersIcon,
        tab: "guardians",
        permission: view("fees"),
        module: "fees",
      },
    ],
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
    inNav: false,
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
    inNav: false,
    page: () => import("@/features/students/pages/PlatformEntryPage"),
  },
  {
    // Old links (DEC-028): the guardians pages became «تحصيل الرسوم».
    id: "guardians",
    module: "fees",
    path: "/guardians",
    title: "تحصيل الرسوم",
    icon: UsersIcon,
    group: "finance",
    permission: view("fees"),
    status: "ready",
    inNav: false,
    page: () => import("@/features/families/pages/GuardiansListRedirect"),
  },
  {
    id: "guardian-profile",
    module: "fees",
    path: "/guardians/:guardianId",
    title: "ولي الأمر وأبناؤه",
    icon: UserRoundIcon,
    group: "finance",
    permission: view("fees"),
    status: "ready",
    inNav: false,
    page: () => import("@/features/families/pages/GuardianRedirectPage"),
  },
  {
    id: "attendance",
    module: "attendance",
    path: "/attendance",
    title: "الحضور",
    icon: CalendarCheckIcon,
    group: "students",
    permission: view("attendance"),
    status: "ready",
    page: () => import("@/features/attendance/pages/AttendancePage"),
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
    id: "academic-years",
    path: "/academic/years",
    title: "الأعوام الدراسية",
    description: "إنشاء الأعوام الدراسية وفتراتها وتعيين العام الحالي.",
    icon: CalendarRangeIcon,
    group: "academic",
    permission: view("academic"),
    navPermission: { resource: "academic", action: "update" },
    status: "ready",
    contextFree: true,
    page: () => import("@/features/setup/pages/AcademicYearsPage"),
  },
  {
    id: "academic-structure",
    path: "/academic/structure",
    title: "المراحل والصفوف",
    description: "المراحل والصفوف وترتيبها، أو الهيكل السعودي الجاهز.",
    icon: LayersIcon,
    group: "academic",
    permission: view("academic"),
    navPermission: { resource: "academic", action: "update" },
    status: "ready",
    contextFree: true,
    page: () => import("@/features/setup/pages/StructurePage"),
  },
  {
    id: "academic-sections",
    path: "/academic/sections",
    title: "الشعب",
    description: "شعب كل صف في الفرع والعام: السعة والجنس والقاعة.",
    icon: SchoolIcon,
    group: "academic",
    permission: view("academic"),
    navPermission: { resource: "academic", action: "update" },
    status: "ready",
    page: () => import("@/features/setup/pages/SectionsPage"),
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
    id: "families",
    module: "fees",
    path: "/families",
    title: "تحصيل الرسوم",
    icon: WalletIcon,
    group: "finance",
    permission: view("fees"),
    status: "ready",
    page: () => import("@/features/families/pages/FamiliesListPage"),
  },
  {
    // The clerk's weekly list (DEC-032): who to ask for money this month.
    id: "month-collection",
    module: "fees",
    path: "/month-collection",
    title: "تحصيل الشهر",
    icon: CalendarClockIcon,
    group: "finance",
    permission: view("fees"),
    status: "ready",
    page: () => import("@/features/collection/pages/MonthCollectionPage"),
  },
  {
    id: "family",
    module: "fees",
    path: "/families/:familyId",
    title: "ولي الأمر وأبناؤه",
    icon: UsersIcon,
    group: "finance",
    permission: view("fees"),
    status: "ready",
    inNav: false,
    page: () => import("@/features/families/pages/FamilyPage"),
  },
  {
    id: "payments",
    module: "fees",
    path: "/payments",
    title: "الإيصالات",
    icon: ReceiptIcon,
    group: "finance",
    permission: view("payments"),
    foldable: true,
    status: "ready",
    page: () => import("@/features/payments/pages/PaymentsPage"),
  },
  {
    // The school's books in one place (DEC-048). The expenses are for whoever
    // sees them; the overview and the journal for whoever oversees them.
    id: "accounting",
    module: "cash",
    path: "/accounting",
    title: "المحاسبة",
    icon: ScaleIcon,
    group: "accounting",
    permission: view("expenses"),
    status: "ready",
    children: [
      {
        id: "accounting-overview",
        title: "نظرة عامة",
        icon: ScaleIcon,
        permission: view("oversight"),
      },
      {
        id: "accounting-expenses",
        title: "المصروفات",
        icon: BanknoteArrowDownIcon,
        tab: "expenses",
      },
      {
        id: "accounting-journal",
        title: "القيود اليومية",
        icon: NotebookTextIcon,
        tab: "journal",
        permission: view("oversight"),
      },
    ],
    page: () => import("@/features/accounting/pages/AccountingPage"),
  },
  {
    // Its own account, apart from the school's books (DEC-049).
    id: "canteen",
    module: "canteen",
    path: "/canteen",
    title: "المقصف",
    icon: CupSodaIcon,
    group: "accounting",
    permission: view("canteen"),
    status: "ready",
    children: [
      { id: "canteen-week", title: "الإيراد والمشتريات", icon: CupSodaIcon },
      {
        id: "canteen-report",
        title: "تقرير المقصف",
        icon: ChartPieIcon,
        tab: "report",
      },
    ],
    page: () => import("@/features/canteen/pages/CanteenPage"),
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
    group: "accounting",
    permission: view("reports"),
    status: "ready",
    contextFree: true,
    page: () => import("@/features/reports/pages/ReportsPage"),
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
    inNav: false,
    contextFree: true,
    page: () => import("@/features/setup/pages/SettingsIndexPage"),
  },
  {
    id: "school-settings",
    path: "/settings/school",
    title: "بيانات المدرسة",
    description: "الاسم والشعار والعنوان والهاتف، وتظهر في الإيصالات.",
    icon: SchoolIcon,
    group: "settings",
    permission: view("school_settings"),
    navPermission: { resource: "school_settings", action: "update" },
    status: "ready",
    contextFree: true,
    page: () => import("@/features/setup/pages/SchoolSettingsPage"),
  },
  {
    id: "branches",
    path: "/settings/branches",
    title: "الفروع",
    description: "إضافة الفروع وسياساتها ورموزها وأرشفتها.",
    icon: Building2Icon,
    group: "settings",
    permission: view("branches"),
    navPermission: { resource: "branches", action: "update" },
    advanced: true,
    multiBranchOnly: true,
    status: "ready",
    contextFree: true,
    page: () => import("@/features/setup/pages/BranchesPage"),
  },
  {
    id: "finance-settings",
    module: "fees",
    path: "/settings/finance",
    title: "إعدادات المالية",
    description:
      "أنواع الرسوم وأسعار الصفوف والخصومات الجاهزة وسياسات الانسحاب والاسترداد.",
    icon: CoinsIcon,
    group: "settings",
    permission: view("finance_settings"),
    status: "ready",
    page: () => import("@/features/finance-settings/pages/FinanceSettingsPage"),
  },
  {
    id: "external-platforms",
    module: "platforms",
    path: "/settings/platforms",
    title: "المنصات الخارجية",
    description: "المنصات الحكومية وترتيب حقولها لمساعد الإدخال.",
    icon: ClipboardPasteIcon,
    group: "settings",
    permission: view("external_platform"),
    navPermission: { resource: "external_platform", action: "update" },
    status: "ready",
    contextFree: true,
    page: () => import("@/features/students/pages/PlatformsAdminPage"),
  },
  {
    id: "users",
    path: "/settings/users",
    title: "المستخدمون",
    description: "من يدخل النظام، ودوره، وفروعه.",
    icon: ShieldCheckIcon,
    group: "settings",
    permission: view("users"),
    status: "ready",
    contextFree: true,
    page: () => import("@/features/users/pages/UsersPage"),
  },
  {
    id: "audit-log",
    path: "/settings/audit-log",
    title: "سجل العمليات",
    description: "سجل كل تعديل: من فعل ماذا ومتى.",
    icon: HistoryIcon,
    group: "settings",
    permission: view("audit_log"),
    status: "planned",
    contextFree: true,
  },
];
