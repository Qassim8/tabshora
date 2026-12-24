# الخادم: تشغيل وفحص

الخادم في `server/` بحزمته الخاصة (بلا npm workspaces)، ويستورد `src/shared` باسم مستعار `@/shared` ويضمّها في ناتج بنائه (التصميم: `05-delivery-plan.md` §1).

## أوامر من جذر المستودع

| الأمر | ماذا يفعل |
| --- | --- |
| `npm run server:install` | تثبيت حزم الخادم (`npm ci --prefix server`) |
| `npm run server:lint` | ESLint للخادم |
| `npm run server:typecheck` | فحص الأنواع |
| `npm run server:build` | بناء `server/dist/index.js` |
| **`npm run server:test`** | **كل اختبارات الخادم** (الوحدة والتكامل على PostgreSQL حقيقي) |

أوامر الجذر (`lint`، `typecheck`، `test`، `build`) لا تلتقط `server/`.

## متطلبات الاختبار

اختبارات التكامل تحتاج PostgreSQL 17 (برامج `initdb` و`pg_ctl` و`postgres`):
- **محلياً:** تُنشئ العدّة عنقوداً مؤقتاً بـ`initdb` في مجلد مؤقت على منفذ حر وتحذفه بعد الاختبار؛ لا تمس قاعدة مثبتة ولا تحتاج كلمة مرور. المسار من `PG_BIN` أو من `PATH` أو من `C:\Program Files\PostgreSQL\*\bin`.
- **في CI:** `TEST_DATABASE_ADMIN_URL` يشير إلى خادم PostgreSQL قائم (حاوية `postgres:17`)، فلا يُنشأ عنقود.

## الأسرار

لا أسرار في git. للتطوير: انسخ `server/.env.example` إلى `server/.env` (غير متتبَّع) واملأه.

## اختبار الدخان (يدوي)

```powershell
npm run smoke --prefix server
```

يشغّل النظام كله على الجهاز ثم يوقفه: عنقود PostgreSQL مؤقت، والترحيلات، وبيانات العرض (`load-seed`)، والخادم، والواجهة مبنيةً (`vite build` ثم `vite preview`) بـ`VITE_DATA_SOURCE=http`، ثم يقود Edge أو Chrome **المثبّت على الجهاز** في الشاشات الأساسية (الدخول، الطلاب، تسجيل أسرة، صفحة ولي الأمر، استلام دفعة وإلغاء إيصال واسترداد، منح خصم وإلغاؤه، المقصف، الأسعار، بقية الصفحات). ينتهي بالرمز 1 إن فشلت خطوة أو رمت صفحة خطأ أو ردّ الخادم بخطأ غير متوقع، ويطبع مجلد اللقطات والسجلات.

- خطوات بعينها: `npm run smoke --prefix server -- register-family family-page` (الدخول يسبقها دائماً).
- لتجربة النظام بيدك: `npm run smoke --prefix server -- --open` يطبع العنوان وبيانات الدخول المؤقتة وينتظر Ctrl+C.
- `playwright-core` حزمة تطوير في `server` فقط ولا تنزّل متصفحاً، والاختبار **لا يعمل في CI**.
- ما لم يُبنَ في الخادم بعد مذكور في `KNOWN` داخل `server/scripts/smoke/run.ts` ويُحذف مع كل مهمة.
- الأسرار كلها تُولَّد لكل تشغيل ولا تُكتب في ملف.

## الترحيلات

- dbmate، ملفات SQL في `server/migrations/` باسم `YYYYMMDDHHMMSS_اسم.sql` بقسمي `-- migrate:up` و`-- migrate:down`. ملف لكل مهمة، وبجداول ما تحتاجه المهمة فقط (`schema.sql` مرجع التصميم لا يُنفَّذ كله).
- `npm run migrate --prefix server -- --url "<رابط المالك>" up` (أو `rollback`). يُدخَل `?sslmode=disable` للعناقيد المحلية.
- بعد تغيير ترحيل: `npm run codegen --prefix server` يعيد توليد `server/src/db/types.ts` على عنقود مؤقت.
- الأدوار: `tabshora_app` و`tabshora_maintenance` تُنشأ بلا دخول في الترحيل الأول؛ كلماتها تُضبط خارج الترحيلات (الاختبارات تضبط كلمة عشوائية لكل تشغيل).

## أوامر المدير (على الخادم)

```
npm run admin --prefix server -- create-owner --email <البريد> --name "<الاسم>"
npm run admin --prefix server -- reset-password <البريد>
```

كلاهما يعمل باسم `system` ويطبع كلمة المرور المؤقتة مرة واحدة على شاشة من شغّله، ولا يكتبها في سجل أو ملف. يحتاج ملف `server/.env` (غير متتبَّع) وصدفة على الجهاز.

## الصيانة الدورية (DEC-041)

```
npm run admin --prefix server -- maintenance
```

يعمل بدور القاعدة `tabshora_maintenance` عبر `MAINTENANCE_DATABASE_URL` (لا `DATABASE_URL`)، ويحذف `auth_events` الأقدم من 12 شهراً، والجلسات التي انتهت منذ أكثر من 7 أيام، ومفاتيح التكرار المنتهية، ثم يطبع الأعداد فقط. يُجدوَل بـ`deploy/systemd/tabshora-maintenance.timer`.

## النشر

[06-deploy.md](06-deploy.md): من خادم Ubuntu نظيف إلى التشغيل، والنسخ الاحتياطي، والتراجع، وقائمة ما قبل أول مدرسة. الملفات في `deploy/`.

## الوحدات المفعّلة (DEC-040)

المتغير `ENABLED_MODULES` (مفاتيح مفصولة بفواصل، الفارغ = الإصدار الأول `core,fees,cash,canteen,attendance`). مفتاح مجهول أو مجموعة غير متسقة توقف الإقلاع. تقرأها الخدمات من `app.modules` عبر `requireModule`.

## عُدّة التطابق (mock ↔ http)

اختبارات الخدمات المسماة `src/services/mock/*.parity.test.ts` تُكتب مرة واحدة وتعمل في مكانين:

- **الجذر** (`npm test`): `@/test/parity` يعيد الـmock (`src/test/parity.ts`).
- **الخادم** (`npm run server:test`): إعداد vitest في `server/` يبدّل `@/test/parity` إلى `server/test/support/parityHttp.ts`، فيجري الاختبار نفسه على Fastify حقيقي داخل العملية فوق PostgreSQL، عبر `createHttpServices` الحقيقي (طلبات `inject` وكوكيز كالمتصفح).

القاعدة المحمَّلة من **الـseed نفسه** (`test/support/seedToSql.ts`، من `MockDb` إلى إدراجات)، فالمعرّفات في الاختبارات صالحة على الجانبين. لكل اختبار قاعدة مستنسخة من قالب مُحمَّل مرة لكل ملف. الجداول التي لم يبنها الخادم بعد مدرجة في `PENDING` بحسب المهمة، ويحرس اختبار أن لا جدول يضيع بينهما.

ما لا يخرج من الواجهة العامة للخدمات يُقرأ عبر `probe.rows(table, where)` (حقول camelCase بقيم العقد). الفروق الحقيقية بين الجانبين تُكتب `it.runIf(kind === "http")` مع سبب في تعليق، وتُجمع في تقرير المهمة.

## تهيئة مدرسة جديدة (B2-2)

بعد الترحيلات (وفيها قائمة العملات المرجعية) وإنشاء المالك:

```powershell
npm run admin -- create-school --name "اسم المدرسة" --currency SAR --timezone Asia/Riyadh --country-code 966
```

ينشئ صف إعداد المدرسة (السياسات بقيمها الافتراضية) والفرع الرئيسي `MAIN` وصندوقه وعملته؛ ويكمل المالك بقية الإعداد (الشعار، الأعوام، المراحل والصفوف، الشعب) من التطبيق. يرفض الأمر إن كانت المدرسة مهيّأة. الوحدات المفعّلة من `ENABLED_MODULES` لا من الجدول (DEC-040).
