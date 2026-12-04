/**
 * Sample values for /dev/ui only. Pages never import this file: their data
 * comes from services through hooks.
 */
import type { CurrencyCode, Money } from "@/shared/schemas";

/** Currencies with 2, 3 and 0 decimals, to show MoneyInput's limits. */
export const demoCurrencies: Record<"two" | "three" | "zero", CurrencyCode> = {
  two: "SAR",
  three: "KWD",
  zero: "JPY",
};

export type Swatch = { token: string; role: string; on?: string };

export const swatchGroups: { title: string; swatches: Swatch[] }[] = [
  {
    title: "الأساس",
    swatches: [
      { token: "background", role: "خلفية الصفحات" },
      { token: "card", role: "الأسطح والجداول" },
      { token: "foreground", role: "النص الأساسي", on: "background" },
      { token: "muted-foreground", role: "النص الثانوي", on: "background" },
      { token: "border", role: "الحدود والفواصل" },
      { token: "input", role: "حدود الحقول" },
    ],
  },
  {
    title: "العلامة والتفاعل",
    swatches: [
      { token: "primary", role: "الإجراء الرئيسي", on: "primary-foreground" },
      { token: "primary-hover", role: "مرور المؤشر" },
      { token: "primary-subtle", role: "تحديد وتظليل" },
      { token: "ring", role: "حلقة التركيز" },
      { token: "context", role: "شريط السياق", on: "context-foreground" },
      {
        token: "context-readonly",
        role: "شريط سياق مؤرشف",
        on: "context-readonly-foreground",
      },
    ],
  },
  {
    title: "الحالات",
    swatches: [
      { token: "success", role: "مكتمل، نشط" },
      { token: "warning", role: "يحتاج انتباهاً" },
      { token: "destructive", role: "متأخر، ملغى، خطأ" },
      { token: "info", role: "معلومة، جزئي" },
      { token: "neutral", role: "منتهٍ، غير نشط" },
    ],
  },
  {
    title: "الرسوم البيانية",
    swatches: [
      { token: "chart-1", role: "السلسلة 1" },
      { token: "chart-2", role: "السلسلة 2" },
      { token: "chart-3", role: "السلسلة 3" },
      { token: "chart-4", role: "السلسلة 4" },
      { token: "chart-5", role: "السلسلة 5" },
    ],
  },
];

export const typeScale = [
  { className: "text-h1", name: "h1", px: 28, use: "عنوان الصفحة" },
  {
    className: "text-h2",
    name: "h2",
    px: 22,
    use: "أرقام المؤشرات، عناوين الحالات",
  },
  { className: "text-title", name: "title", px: 18, use: "عنوان قسم" },
  { className: "text-lead", name: "lead", px: 16, use: "نص بارز، أزرار كبيرة" },
  {
    className: "text-body",
    name: "body",
    px: 14,
    use: "النص الأساسي والجداول",
  },
  {
    className: "text-small",
    name: "small",
    px: 13,
    use: "رؤوس الأعمدة، أزرار صغيرة",
  },
  {
    className: "text-caption",
    name: "caption",
    px: 12,
    use: "تلميحات، أخطاء الحقول",
  },
] as const;

export const radii = [
  { className: "rounded-sm", name: "sm", use: "شارات صغيرة" },
  { className: "rounded-md", name: "md", use: "الحقول والأزرار" },
  { className: "rounded-xl", name: "xl", use: "البطاقات والجداول" },
  { className: "rounded-2xl", name: "2xl", use: "النوافذ" },
] as const;

export const sampleAmounts: { label: string; value: Money }[] = [
  {
    label: "رسوم الفصل الأول",
    value: { amountMinor: 1_250_000, currency: "SAR" },
  },
  { label: "خصم إخوة", value: { amountMinor: -125_000, currency: "SAR" } },
  { label: "رسوم بالدولار", value: { amountMinor: 85_050, currency: "USD" } },
  {
    label: "دينار كويتي (3 منازل)",
    value: { amountMinor: 1_234_567, currency: "KWD" },
  },
];

export const collectedThisMonth: Money = {
  amountMinor: 48_215_000,
  currency: "SAR",
};

export const sampleDetails = [
  { label: "رقم الطالب", value: "ST-2026-0042" },
  { label: "الصف والشعبة", value: "الثالث الابتدائي - أ" },
  { label: "ولي الأمر", value: "سامي الشمري" },
  { label: "هاتف ولي الأمر", value: "0551234567" },
  { label: "البريد الإلكتروني", value: null },
  { label: "العنوان", value: "حي الروضة، شارع 12", wide: true },
];

export const localOptions = [
  { value: "1", label: "الأول الابتدائي" },
  { value: "2", label: "الثاني الابتدائي" },
  { value: "3", label: "الثالث الابتدائي" },
  { value: "4", label: "الرابع الابتدائي", description: "شعبتان" },
  { value: "5", label: "الخامس الابتدائي", disabled: true },
];
