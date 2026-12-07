import { isModuleEnabled, type ModuleKey } from "@/shared/modules";
import { can } from "@/shared/permissions";
import type {
  Grant,
  PermissionAction,
  Resource,
  SetupFacts,
} from "@/shared/schemas";

/**
 * The first-time checklist ("تجهيز المدرسة"). One registry: each module adds
 * its step here when it is built (price list, users…), and the card, the
 * progress bar and the welcome line follow. Steps are in the order they
 * should be done.
 */
export type SetupStep = {
  id: string;
  title: string;
  /** What the step is for, in one line. */
  description: string;
  /** The page where the step is done. */
  href: string;
  /** Who may do it. */
  permission: { resource: Resource; action: PermissionAction };
  module: ModuleKey;
  isDone: (facts: SetupFacts) => boolean;
};

export const setupSteps: readonly SetupStep[] = [
  {
    id: "school",
    title: "بيانات المدرسة",
    description: "الاسم والشعار والهاتف والعنوان، وتظهر في رأس الإيصالات.",
    href: "/settings/school",
    permission: { resource: "school_settings", action: "update" },
    module: "core",
    isDone: (f) => f.schoolProfileDone,
  },
  {
    id: "branches",
    title: "الفروع",
    description: "أضف فرعاً واحداً على الأقل برمزه وسياسة الجنس فيه.",
    href: "/settings/branches",
    permission: { resource: "branches", action: "create" },
    module: "core",
    isDone: (f) => f.activeBranches > 0,
  },
  {
    id: "year",
    title: "العام الدراسي الحالي",
    description: "أنشئ العام الدراسي بتاريخيه، وفترات الدراسة إن أردت.",
    href: "/academic/years",
    permission: { resource: "academic", action: "create" },
    module: "core",
    isDone: (f) => f.currentYearId !== null,
  },
  {
    id: "structure",
    title: "المراحل والصفوف",
    description: "ابدأ بالهيكل السعودي المعتاد ثم عدّل عليه.",
    href: "/academic/structure",
    permission: { resource: "academic", action: "create" },
    module: "core",
    isDone: (f) => f.grades > 0,
  },
  {
    id: "sections",
    title: "الشعب",
    description: "أضف شعب الصفوف في الفرع والعام الحاليين.",
    href: "/academic/sections",
    permission: { resource: "academic", action: "create" },
    module: "core",
    isDone: (f) => f.sections > 0,
  },
  {
    id: "price-list",
    title: "أسعار الصفوف",
    description:
      "سعر كل نوع رسوم لكل صف في العام الحالي؛ تملأ رسوم الطالب عند تسجيله.",
    href: "/settings/finance?tab=prices",
    permission: { resource: "finance_settings", action: "update" },
    module: "fees",
    isDone: (f) => f.pricesThisYear > 0,
  },
];

export type StepState = "done" | "next" | "todo";

export type SetupItem = {
  step: SetupStep;
  state: StepState;
  /** The user may open the page to do it. */
  canDo: boolean;
};

export type SetupProgress = {
  items: SetupItem[];
  done: number;
  total: number;
  complete: boolean;
  /** Share done, 0..100. */
  percent: number;
};

/**
 * Steps of the switched-on modules with their state: done, the first undone
 * one is "next", the rest "todo".
 */
export function setupProgress(
  facts: SetupFacts,
  grants: readonly Grant[],
  modules: readonly ModuleKey[] | ReadonlySet<ModuleKey>,
  steps: readonly SetupStep[] = setupSteps,
): SetupProgress {
  const active = steps.filter((s) => isModuleEnabled(modules, s.module));
  const nextIndex = active.findIndex((s) => !s.isDone(facts));
  const items = active.map((step, i): SetupItem => ({
    step,
    state: step.isDone(facts) ? "done" : i === nextIndex ? "next" : "todo",
    canDo: can(grants, step.permission.action, step.permission.resource),
  }));
  const done = items.filter((i) => i.state === "done").length;
  return {
    items,
    done,
    total: items.length,
    complete: items.length > 0 && done === items.length,
    percent: items.length === 0 ? 100 : Math.round((done / items.length) * 100),
  };
}

/** Whether the card is for this user: something is left that they may do. */
export const canHelpSetup = (progress: SetupProgress): boolean =>
  progress.items.some((i) => i.state !== "done" && i.canDo);

const WORDS = [
  "",
  "خطوة واحدة",
  "خطوتان",
  "ثلاث خطوات",
  "أربع خطوات",
  "خمس خطوات",
  "ست خطوات",
  "سبع خطوات",
  "ثماني خطوات",
  "تسع خطوات",
  "عشر خطوات",
] as const;

/** "خمس خطوات" (the count in words, as Arabic needs the noun to agree). */
export const stepsInWords = (n: number): string => WORDS[n] || `${n} خطوة`;
