# Tabshora (طبشورة)

واجهة React + Vite + TypeScript + Tailwind 4 لنظام إدارة **مدرسة واحدة متعددة الفروع**.
المرجع: [docs/analysis-model.md](docs/analysis-model.md) — اقرأه قبل أي عمل. **أي تعارض يُحسم لصالح الوثيقة**، ولا يُغيَّر النطاق أو البنية دون اتفاق (تُحدَّث الوثيقة عند أي قرار جديد).

## النطاق الحالي

- **الإصدار الأول (تحصيل خفيف، مشروع مستقل لمدرسة واحدة — DEC-018):** الإعدادات والهيكل الأكاديمي، الطلاب وأولياء الأمور، الرسوم والأقساط والخصومات، التحصيل والإيصالات وكشف الحساب، الدفع العائلي، المتأخرات والتذكير عبر واتساب (wa.me) ووعود السداد، الصندوق والإقفال اليومي والمصروفات المبسطة، لوحة وتقارير التحصيل.
- **منفذة ومعطلة افتراضياً:** الهوية (`identity`) ومساعد المنصات (`platforms`) وتعدد العملات (`multi_currency`). **مؤجلة:** الحضور والترحيل والموظفون والرواتب والجدول والترحيل الجماعي.
- **لا تبنِ وحدة مؤجلة إلا بطلب صريح.**
- **قاعدة الوحدات (DEC-019):** كل ميزة جديدة تسجّل نفسها في `modules.ts` (`src/shared/modules.ts`، وتُعاد تصديرها من `src/app/modules.ts`)، وتربط مساراتها (`module` في `routes.ts`) وأقسامها (`useModule`/`<IfModule>`) وإجراءاتها السريعة (`quickActions.ts`) بمفتاحها، وترفض خدماتها العمل عند تعطيلها (`guardedByModule` أو `k.requireModule` ← `module_disabled`). الإعداد `enabledModules` للمزوّد فقط؛ في التطوير مبدّل تجريبي في قائمة المستخدم. في الاختبارات `resetDb("all")` يفعّل الكل.

## قرارات ثابتة

- مدرسة واحدة بفروع تابعة. **لا SaaS**، لا تعدد مدارس/مستأجرين، لا اشتراكات.
- **العملة لا تُكتب ثابتة أبداً** (لا "ر.س" ولا SAR في الكود). تأتي من إعدادات المدرسة/الفرع.
- المبالغ **أعداد صحيحة بالوحدة الصغرى (minor units)** مع `currencyCode`؛ لا floats. العرض عبر دالة تنسيق واحدة تعتمد العملة.
- **حالة الدفع تُحسب** من الأقساط والتوزيعات، ولا تُدخل يدوياً.
- **لا حذف لسند معتمد**: الإلغاء بسبب + حركة عكسية + سجل تدقيق.
- الفرع والسنة الدراسية سياق ظاهر دائماً؛ لا تفترض أن كل مستخدم يرى كل الفروع/الحقول.
- إخفاء عنصر في الواجهة لا يغني عن فحص الصلاحية (سيُفحص في الخادم لاحقاً).

## نموذج البيانات (DEC-009: Node.js + PostgreSQL)

- المعرّفات UUID strings. العملات مفتاحها رمز ISO 4217 (`SAR`).
- مخططات Zod في `src/shared/schemas` تقابل جداول علائقية: علاقات بمفاتيح `xxxId`، وجداول وسيطة صريحة (`StudentGuardian`, `UserRole` صف لكل نطاق)، والقيم الفارغة `null` لا `undefined`.
- `Money = { amountMinor, currency }`؛ `amountMinor` عدد صحيح (bigint في القاعدة، يُحوَّل من نص في طبقة http).
- التواريخ بلا وقت `YYYY-MM-DD` (`IsoDate`)؛ الطوابع الزمنية فقط datetime مع offset.
- كل جدول: `createdAt/updatedAt/createdBy`؛ ما يُؤرشف له `archivedAt` بدل الحذف.
- الخصومات والغرامات في `ChargeAdjustment` (سالب = خصم؛ مبلغ أو نسبة `inputMode/percent/presetId`، والسبب إلزامي)، والصافي محسوب. لا حقول خصم داخل `Charge`.
- سعر التحويل `1 base = rate quote` كنص عشري، ونسخة منه تُحفظ داخل الحركة. التقريب half-up مؤقتاً (قرار مفتوح §20).
- السند: المسودة بلا رقم؛ الرقم تسلسل لكل فرع يُمنح عند الاعتماد ولا يُعاد استخدامه. الإلغاء = حركة صندوق وتوزيعات عكسية، لا حذف. `idempotencyKey` يولّده العميل.
- كل تعديل يكتب `AuditLog`. الحسابات المالية في `src/shared/money.ts` و`finance.ts` فقط.
- **لا رصيد دائن افتراضياً (DEC-010 معدَّل بـDEC-027)**: مع `refundPolicy = none` يُرفض الدفع الزائد والخصم أو الإلغاء الذي يجعل صافي الأسرة أقل من مدفوعها؛ `manual` و`family_credit` يسمحان بالزائد. `balanceOfCharge` يرمي `FinanceInvariantError` بدل القص عند الصفر.
- **حساب الأسرة (DEC-024)**: `Charge` لكل طالب، والرصيد والجدول والدفعات على `FamilyAccount` لولي الأمر الدافع. التوزيع آلي حتمي (`allocatePayment`/`planRebalance` في `finance.ts`: الافتتاحي ← الأقدم ← `FEE_KIND_ORDER`) ولا يُعرض للمحصل؛ إعادة التوزيع صفوف عكسية + جديدة بسجل تدقيق واحد عبر `settleFamily` (`mocks/ops/family.ts`). «حصته من المدفوع» للعلم فقط. لا زر «تسجيل دفعة» في صفحة الأسرة.
- **الرسوم المرنة والجدول (DEC-025/026)**: قائمة الأسعار اختيارية تملأ خطوة «الرسوم» (`StudentFeesStep` بعد التسجيل وإعادة القيد والنقل، و`StudentFeesSheet` من ملف الطالب) والمبالغ قابلة للتعديل؛ خصم الإخوة اقتراح لا يُطبَّق إلا باختيار. الجدول التراكمي اختياري لكل أسرة/عام: المتأخر = max(0, المتوقع حتى اليوم − المدفوع حتى اليوم)، وبلا جدول لا متأخرات، والفرق «غير مجدول».
- **سياسات المالية (DEC-027)** في `school.financePolicy` (الانسحاب، الاسترداد، `discountGrantRoles`، الرصيد الافتتاحي، الجدول الافتراضي، `siblingOrderBy` لترتيب الأبناء: التسجيل افتراضياً أو العمر؛ تنبيهات الخصم وتجاهلها في `mocks/ops/discountAlerts.ts`)، تُعدَّل من `/settings/finance` (`features/finance-settings`، المورد `finance_settings` للمالك) مع البنود وشبكة الأسعار والخصومات الجاهزة. لا تكتب سياسة في الكود: اقرأها من الإعداد.
- **الهاتف (DEC-013)**: يُخزَّن E.164 عبر `normalizePhone` في `src/shared/phone.ts` (رمز الدولة من إعدادات المدرسة/الفرع)، ويُعرض بـ`formatPhoneDisplay` داخل `dir="ltr"`. لا تقارن أرقاماً مكتوبة يدوياً. حقول الإدخال تستخدم `PhoneInput` (يحوّل الأرقام العربية إلى غربية أثناء الكتابة).
- **البيانات الحساسة (DEC-012)**: الصحة والملاحظات الخاصة في `StudentSensitive` خلف المورد `student_sensitive`؛ لا تدخل في `Student`/`StudentDetail` ولا في سجل التدقيق.
- **اسم الطالب (DEC-016)**: أجزاء `firstName/fatherName/grandfatherName?/familyName`؛ `fullName` مشتق (في PostgreSQL عمود `GENERATED ALWAYS AS ... STORED`) فلا يُكتب مباشرة. استخدم `NameFields` في النماذج.
- **بيانات الهوية (DEC-015)**: `StudentIdentity` خلف المورد `student_identity` (عرض/تعديل/تصدير)، لا تدخل في `Student` ولا يسجّل التدقيق قيمها (أسماء الحقول فقط). هوية ولي الأمر الاختيارية على `Guardian` خلف الصلاحية نفسها (`withoutGuardianIdentity`). الصورة `Student.photoAttachmentId` (مرفق 4:5، ≤300KB، `shared/photo.ts` و`lib/image.ts`) يراها كل من يرى الطالب. قواعد رقم الوثيقة بحسب الدولة تحذيرية.
- **المنصات الخارجية (DEC-017)**: `ExternalPlatform` (حقول مرتبة: مصدر، اسم كما في المنصة، صيغة نسخ) و`ExternalRegistration` و`PlatformAssignment` خلف المورد `external_platform`. القيم والصيغ والاختصارات والقفل الناعم في `shared/platformEntry.ts` (نقية ومختبرة)، والصفحة `/students/platform-entry` وإدارة المنصات `/settings/platforms`. كل تغيير حالة يكتب `AuditLog`. الأرقام المنسوخة لاتينية دائماً. ترتيب حقول المنصات الحكومية الفعلية سؤال مفتوح (§20)، والمنصتان في الـmock أمثلة.
- **Excel (DEC-021)**: عبر `lib/excel.ts` فقط، مكتبة `exceljs` تُحمَّل كسولاً. الكتابة: `exportToExcel`/`exportWorkbook` مع `ExcelColumn` مُنمّط (`text|phone|date|number|money`)؛ `guardText` يحمي من حقن الصيغ. القراءة: `readWorkbook` ثم `cellText`/`dateFromCell`/`numberMayBeDamaged` قبل Zod. كل تصدير لبيانات حساسة يُسجَّل في التدقيق بالعدد والمرشحات دون القيم. الاستيراد في `features/students/import` (منطق نقي مختبر) و`mocks/ops/studentImport.ts`.
- **إعداد المدرسة (DEC-022)**: صفحات `features/setup` (المدرسة، الفروع، الأعوام، المراحل والصفوف، الشعب) صلاحياتها على نطاق المدرسة، فتستخدم `schoolWide` في `SubmitButton`/`WriteButton`/`FormSheet`/`createAction` لتعمل بلا عام أو في عام مؤرشف؛ الشعب وحدها تستخدم `needsBranch`. المسارات التي تعمل بلا عام دراسي تُعلَّم `contextFree` في `routes.ts` وغيرها يمر عبر `RequireYear`. الحذف مسموح لما لم يُستخدم قط وإلا أرشفة. **قائمة التجهيز الأول**: خطوات `app/setupSteps.ts` (سجل واحد؛ كل وحدة تضيف خطوتها بـ`module` و`permission` و`isDone` على `SetupFacts`) وبطاقتها `SetupChecklistCard` أول ما في الرئيسية؛ إخفاؤها في `ui` store لكل مستخدم. شعار المدرسة عبر `cropToLogo` و`LogoField`، ومعاينة الرأس `ReceiptHeaderPreview` (A4 و80 مم).
- **بيانات التطوير**: مبدّل قائمة المستخدم «بيانات تجريبية كاملة / مدرسة جديدة فارغة» (`switchDataset` في `mocks/db.ts`، مفتاح `tabshora.dataset`) والمدرسة الفارغة من `buildEmptySeed`. في الاختبارات `resetEmptyDb()`.
- **العمليات الذرية في الـmock**: `k.transaction(fn)` (نسخة من الجداول تُعاد عند أي فشل)، ونقاط `faultPoint` في `mocks/faults.ts` لاختبار الذرية بـ`armFault`.
- **"اليوم" (DEC-011)** = `today(timezone)` من `src/shared/dates.ts` بمنطقة الفرع (أو المدرسة)، لا تاريخ المتصفح/الخادم. في الواجهة `useToday()`.

## الواجهة

- عربية RTL (`<html lang="ar" dir="rtl">`)، كل النصوص عربية.
- استخدم logical properties فقط: `ms-* me-* ps-* pe-* start-* end-* text-start border-s-*` — **لا** `left/right/ml/mr/pl/pr`.
- **كل صفحة تلتف بـ`<PageContainer>`** (`components/ui/page-container.tsx`: `grid min-w-0 grid-cols-1 …`) والغلاف `AppShell` بعمود `minmax(0,1fr)`؛ لا تكتب غلاف `grid gap-6 p-4` يدوياً، وإلا اتسعت الصفحة على 375 بعنصر عريض. الجداول وأشرطة التبويب تتمرر داخل صندوقها.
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

**نمط وحدة العمل** (المرجع: `features/students`): `pages/` للصفحات (lazy من `app/routes.ts`)، `components/` لعناصر العرض، `forms/` لنماذج RHF+Zod داخل `SheetPanel`، `hooks/` لمنطق خاص بالوحدة. الصفحات تستدعي `hooks/queries` فقط، والخدمة تفحص الصلاحية والنطاق والعام المؤرشف وتحذف الحقول الحساسة/المالية قبل الإرسال لمن لا يملكها.
**الإنشاء المرتبط بفرع** يستخدم `needsBranch` (`WriteButton`/`SubmitButton`/`createAction`) فيتعطل على "كل الفروع"؛ ولا يوضع حقل فرع داخل النموذج. إغلاق `SheetPanel` وفيه نموذج معدَّل يسأل "تجاهل التعديلات؟"، وأزرار الإلغاء داخله تستخدم `useRequestSheetClose()`.

مسار الاستيراد: `@/*` → `src/*`. (الكود الحالي في `src/components` و`src/pages` يُرحَّل تدريجياً إلى `features`.)

## قواعد الكود

- **تقارير نهاية المهمة تكون بالعربية** (ملخص القرارات، ما فُحص، الأسئلة المفتوحة).

- **ممنوع `any`** (ESLint يمنعه). استخدم أنواع `src/shared` أو `unknown` مع تضييق.
- **ممنوع البيانات الثابتة داخل المكونات**؛ تأتي من services/mocks.
- التقنيات: TanStack Query لحالة الخادم، Zustand للواجهة/السياق فقط، React Hook Form + Zod للنماذج، TanStack Table للجداول.
- formik/yup قيد الإزالة: لا تستخدمهما في نماذج جديدة.

## طبقة البيانات

- المكونات لا تستدعي services مباشرة: `hooks/queries` فقط. مفاتيح الاستعلام من `hooks/queries/keys.ts` (تتضمن المستخدم والفرع والسنة).
- `services/index.ts` يختار المصدر عبر `VITE_DATA_SOURCE` (`mock` | `http`). الـmock يطبّق الصلاحيات والنطاق كما سيفعل الخادم.
- `VITE_MOCK_FAIL_RATE` (0..1) لمحاكاة الأخطاء. انظر `.env.example`.
- المستخدم الحالي في Zustand مقبول في الوضع التجريبي فقط؛ مع الـAPI يأتي من الجلسة.

## الأوامر

```
npm run dev        # خادم التطوير
npm run build      # tsc -b + vite build
npm run lint       # ESLint
npm run typecheck  # tsc --noEmit -p tsconfig.app.json
npm run test       # Vitest (jsdom + Testing Library)
```

شغّل lint و typecheck و test قبل أي التزام.

## ديون تقنية معروفة

- اختبار «Enter لا ينتقل أثناء الكتابة» في مساعد المنصات متقلب تحت الضغط — يُعالج في برومبت الاختبارات.
- تحذير الكونسول "outdated JSX transform" مصدره `uncontrollable@7` عبر react-big-calendar؛ في التطوير فقط، ويُزال باستبدال التقويم في برومبت الحضور.
- استبدال react-big-calendar بشبكة شهر من مكوناتنا عند بناء وحدة الحضور، وحذف react-big-calendar و @types/react-big-calendar وقواعد .rbc-* من index.css.
- لا دالة لتمييز العدد بالعربية؛ العبارات الجديدة تُكتب «العنوان: N». بقيت عبارات قديمة غير متطابقة («N طالباً» في اكتمال الهوية، «(6 سنة)» في العمر، «N طالب» في اختيار الشعبة).
- اختبار «disables 'تسجيل طالب' in an archived year» فشل مرة تحت الضغط ونجح منفرداً وفي التشغيل التالي.
- بعد إزالة حزمة قد يبقى مخزن Vite المؤقت قديماً فيفشل الاستيراد الكسول في التطوير (504)؛ الحل حذف `node_modules/.vite` وإعادة تشغيل خادم التطوير.
