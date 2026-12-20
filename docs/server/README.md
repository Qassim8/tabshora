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
