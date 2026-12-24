/**
 * The product's modules (DEC-019). One registry: key, Arabic name and what
 * each depends on. Which modules are on is a provider setting
 * (`SchoolSettings.enabledModules`); nothing here is editable by the owner.
 * Lives in `shared` because the services enforce it too.
 */
import { z } from "zod";

export const ModuleKey = z.enum([
  "core",
  "fees",
  "cash",
  "canteen",
  "identity",
  "platforms",
  "multi_currency",
  "attendance",
  "transport",
  "staff",
]);
export type ModuleKey = z.infer<typeof ModuleKey>;

export type ModuleDef = {
  key: ModuleKey;
  label: string;
  /** Modules that must be on for this one to work. */
  requires: readonly ModuleKey[];
  /** On in a fresh installation (the first release). */
  defaultEnabled: boolean;
};

export const moduleRegistry: readonly ModuleDef[] = [
  { key: "core", label: "الإعدادات والطلاب والهيكل الأكاديمي", requires: [], defaultEnabled: true },
  { key: "fees", label: "الرسوم والتحصيل", requires: ["core"], defaultEnabled: true },
  { key: "cash", label: "المحاسبة والمصروفات", requires: ["core"], defaultEnabled: true },
  { key: "canteen", label: "المقصف", requires: ["core"], defaultEnabled: true },
  { key: "identity", label: "بيانات الهوية", requires: ["core"], defaultEnabled: false },
  { key: "platforms", label: "المنصات الخارجية", requires: ["identity"], defaultEnabled: false },
  { key: "multi_currency", label: "تعدد العملات", requires: ["core"], defaultEnabled: false },
  { key: "attendance", label: "الحضور", requires: ["core"], defaultEnabled: false },
  { key: "transport", label: "الترحيل", requires: ["core"], defaultEnabled: false },
  { key: "staff", label: "الموظفون والرواتب والجدول", requires: ["core"], defaultEnabled: false },
];

export const defaultEnabledModules = (): ModuleKey[] =>
  moduleRegistry.filter((m) => m.defaultEnabled).map((m) => m.key);

export const moduleLabel = (key: ModuleKey): string =>
  moduleRegistry.find((m) => m.key === key)?.label ?? key;

/** null when the set is consistent, otherwise why it is not (Arabic). */
export function moduleSetProblem(enabled: Iterable<ModuleKey>): string | null {
  const set = new Set(enabled);
  if (!set.has("core")) return "وحدة الأساس لا يمكن تعطيلها";
  for (const def of moduleRegistry) {
    if (!set.has(def.key)) continue;
    for (const dep of def.requires)
      if (!set.has(dep))
        return `«${moduleLabel(def.key)}» تتطلب تفعيل «${moduleLabel(dep)}» أولاً`;
  }
  return null;
}

export const isModuleEnabled = (
  enabled: readonly ModuleKey[] | ReadonlySet<ModuleKey>,
  key: ModuleKey,
): boolean => (Array.isArray(enabled) ? enabled.includes(key) : (enabled as ReadonlySet<ModuleKey>).has(key));

/** Whether currency choices are offered; otherwise only the branch currency. */
export const offersCurrencyChoice = (
  enabled: readonly ModuleKey[] | ReadonlySet<ModuleKey>,
): boolean => isModuleEnabled(enabled, "multi_currency");

/** Is this currency shown? Everything with multi-currency; else only `only`. */
export const visibleCurrency = (
  multi: boolean,
  only: string | null,
  currency: string,
): boolean => multi || only === null || currency === only;
