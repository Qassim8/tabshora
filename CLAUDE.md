# Tabshora (تبشورة)

واجهة React + Vite + TypeScript + Tailwind 4 لنظام إدارة **مدرسة واحدة متعددة الفروع**.
المرجع: [docs/analysis-model.md](docs/analysis-model.md) — اقرأه قبل أي عمل. **أي تعارض يُحسم لصالح الوثيقة**، ولا يُغيَّر النطاق أو البنية دون اتفاق (تُحدَّث الوثيقة عند أي قرار جديد).

## قرارات ثابتة

- مدرسة واحدة بفروع تابعة. **لا SaaS**، لا تعدد مدارس/مستأجرين، لا اشتراكات.
- **العملة لا تُكتب ثابتة أبداً** (لا "ر.س" ولا SAR في الكود). تأتي من إعدادات المدرسة/الفرع.
- المبالغ **أعداد صحيحة بالوحدة الصغرى (minor units)** مع `currencyCode`؛ لا floats. العرض عبر دالة تنسيق واحدة تعتمد العملة.
- **حالة الدفع تُحسب** من الأقساط والتوزيعات، ولا تُدخل يدوياً.
- **لا حذف لسند معتمد**: الإلغاء بسبب + حركة عكسية + سجل تدقيق.
- الفرع والسنة الدراسية سياق ظاهر دائماً؛ لا تفترض أن كل مستخدم يرى كل الفروع/الحقول.
- إخفاء عنصر في الواجهة لا يغني عن فحص الصلاحية (سيُفحص في الخادم لاحقاً).

## الواجهة

- عربية RTL (`<html lang="ar" dir="rtl">`)، كل النصوص عربية.
- استخدم logical properties فقط: `ms-* me-* ps-* pe-* start-* end-* text-start border-s-*` — **لا** `left/right/ml/mr/pl/pr`.
- كل صفحة بيانات لها حالات: loading / error / empty / forbidden.
- كل نموذج: تحقق، رسائل خطأ، حالة حفظ، **ومنع الإرسال المكرر**.

## البنية المستهدفة

```
src/shared/          types + zod schemas (قابلة للنقل لاحقاً إلى packages/shared)
src/mocks/           بيانات تجريبية متنوعة (طالب منسحب، سند ملغى، فرع بعملة مختلفة…)
src/services/        واجهة الوصول للبيانات (مستبدلة لاحقاً بـ API)
src/hooks/queries/   TanStack Query hooks فوق services
src/stores/          Zustand: حالة الواجهة والسياق (الفرع/السنة) فقط
src/components/ui/   مكونات عامة بلا منطق عمل
src/features/<module>/  صفحات ومكونات كل وحدة
```

مسار الاستيراد: `@/*` → `src/*`. (الكود الحالي في `src/components` و`src/pages` يُرحَّل تدريجياً إلى `features`.)

## قواعد الكود

- **ممنوع `any`** (ESLint يمنعه). استخدم أنواع `src/shared` أو `unknown` مع تضييق.
- **ممنوع البيانات الثابتة داخل المكونات**؛ تأتي من services/mocks.
- التقنيات: TanStack Query لحالة الخادم، Zustand للواجهة/السياق فقط، React Hook Form + Zod للنماذج، TanStack Table للجداول.
- formik/yup قيد الإزالة: لا تستخدمهما في نماذج جديدة.

## الأوامر

```
npm run dev        # خادم التطوير
npm run build      # tsc -b + vite build
npm run lint       # ESLint
npm run typecheck  # tsc --noEmit -p tsconfig.app.json
npm run test       # Vitest (jsdom + Testing Library)
```

شغّل lint و typecheck و test قبل أي التزام.
