# 02 — الـAPI

> جزء من DEC-038. العقد مصدره `src/services/contracts.ts`: كل دالة في كل Repository تقابل نقطة نهاية واحدة، وتُنفَّذ في الواجهة بـ`createHttpServices` (`src/services/http/index.ts`) بالتوقيع نفسه. لذلك لا تتغير الصفحات ولا الـhooks حين يُبدَّل `VITE_DATA_SOURCE` من `mock` إلى `http`.

## 1. الأعراف

| الموضوع | القرار |
| --- | --- |
| الإطار | Fastify 5 + `fastify-type-provider-zod`. لكل مسار `schema: { params, querystring, body, response }` من مخططات `src/shared/schemas` نفسها (المستوردة من `../src/shared` باسم مستعار؛ 05-delivery-plan §1). |
| المسار الأساسي | `/api/v1`. الواجهة والـAPI على النطاق نفسه خلف Caddy (`/` للواجهة الثابتة و`/api` للخادم)، فلا CORS ولا كوكيز طرف ثالث. |
| الصيغة | JSON بترميز UTF-8. التواريخ نصوص `YYYY-MM-DD`، والطوابع ISO مع offset. |
| المبالغ في JSON | **أعداد صحيحة** (`amountMinor: 1326000`)، فتُستعمل مخططات Zod كما هي. الخادم يحوّل bigint من `pg` بحارس `Number.isSafeInteger` (01-database §1). |
| أسماء الحقول | `camelCase` كما في Zod؛ التحويل من `snake_case` في طبقة المستودع. |
| التحقق | الطلب يُرفض قبل الخدمة إن خالف المخطط (`validation`). الاستجابة تُتحقق منها في التطوير والاختبار فقط (كلفة على الإنتاج بلا فائدة). |
| السياق | العام الدراسي `academicYearId` والفرع `branchId` في الاستعلام كما في عقد الـRepository (`YearFilter`، `BranchFilter`). `branchId` غائب أو `null` = «كل الفروع» لمن يملك نطاق المدرسة. |
| الإصدار | `/api/v1` ثابت؛ ما يكسر العقد يأتي في `/api/v2` مع إبقاء v1 حتى تُحدَّث الواجهة (نشر واحد يحمل الاثنين). |

## 2. المصادقة في كل طلب

كوكي `tb_access` (JWT قصير) وكوكي `tb_refresh` (رمز معتم)، كلاهما `HttpOnly; Secure; SameSite=Lax`. كل طلب غير `GET/HEAD` يحمل الترويسة `X-CSRF-Token` المطابقة لكوكي `tb_csrf`. التفاصيل في 03-auth-security.

الـhook `onRequest`:
1. يقرأ الجلسة، ويحمّل `grants` (من `user_roles` و`permissions` عبر `grantsFor` في `shared/permissions.ts`).
2. يرفض `unauthenticated`/`password_change_required`.
3. يضع `req.actor = { userId, grants, roleKeys }` ويولّد `requestId`.

## 3. الفرع الواحد (DEC-032)

- **الـhook `preValidation`:** حين يكون للمدرسة فرع نشط واحد (يُخزَّن في ذاكرة الخادم ويُبطل عند أي تعديل على `branches`)، يملأ `branchId` الغائب في الاستعلام والجسم بهذا الفرع قبل تحقق Zod.
- **أثره على الواجهة:** لا ترسل الفرع في هذا الوضع، وتعمل عمليات `needsBranch` (`SectionInput.branchId`، `OpeningBalanceInput.branchId`، `CreateExpenseInput.branchId`).
- **الأمان:** الفحص في الخدمة كما هو (`can(..., { branchId })`). الملء لا يمنح صلاحية.
- **عند أكثر من فرع:** الحقل إلزامي كما في المخطط.

## 4. الأخطاء

**الجسم في كل خطأ:**

```json
{ "error": { "code": "conflict", "message": "رقم عملية بنكك هذا مسجَّل في الإيصال RCPT-MAIN-2627-000041؛ تأكد أن التحويل لم يُسجَّل من قبل", "details": null, "requestId": "0193f2…" } }
```

**الرسالة:**
- `message` عربية تقول ماذا يفعل المستخدم (DEC-028)، وهي الرسائل نفسها في `mocks/ops` وتنتقل إلى الخادم كما هي.
- `details` لمسارات حقول Zod (`issues`).
- `requestId` يربط بسطر السجل.

| `AppError.code` (`shared/errors.ts`) | HTTP | متى |
| --- | --- | --- |
| `validation` | 422 | مخالفة مخطط Zod أو قاعدة عمل («لا يُسجَّل إيصال بتاريخ بعد اليوم»). JSON غير صالح أصلاً = 400 بالرمز نفسه. |
| `unauthenticated` | 401 | لا جلسة، أو انتهت، أو أُلغيت. الواجهة تحاول `/auth/refresh` مرة ثم تعرض الدخول. |
| `forbidden` | 403 | لا صلاحية أو خارج النطاق. |
| `module_disabled` | 403 | وحدة معطّلة (DEC-019). الرمز يميزها عن `forbidden` فتعرض الواجهة «هذه الميزة غير مفعّلة». |
| `not_found` | 404 | غير موجود، أو موجود لكن المستخدم لا يراه (لا نكشف الوجود). |
| `conflict` | 409 | تعارض حالة: سند غير مسودة، يوم مقفل من قبل، مفتاح تكرار بجسم مختلف، رقم بنكك مكرر، رفض trigger ثبات (`HINT tabshora:*`). |
| **`rate_limited`** (جديد) | 429 | تجاوز حد الطلبات (`/r/:token`، الدخول). مع `Retry-After`. |
| **`password_change_required`** (جديد) | 403 | كلمة مرور مؤقتة: كل المسارات مرفوضة عدا `/auth/change-password` و`/auth/logout` و`/me`. |
| `network` | — | للعميل فقط: انقطاع أو 5xx أو مهلة. الخادم يعيد 500 بلا تفاصيل داخلية ورسالة «حدث خطأ غير متوقع؛ حاول مرة أخرى»، ويكتب الخطأ كاملاً في السجل. |

- **الرمزان الجديدان:** يُضافان إلى `AppErrorCode` في B1، وتتعامل معهما الواجهة (المؤقت يعيد التوجيه إلى صفحة تغيير الكلمة).
- **أخطاء PostgreSQL:** تُترجم في مكان واحد:
  - `23505` (unique) يصير `conflict` برسالة بحسب اسم الفهرس، مثل `payments_bankak_reference_idx` إلى رسالة بنكك.
  - `23514` (check) يصير `validation`.
  - `P0001` بـ`HINT tabshora:*` يصير `conflict`.
  - `40001`/`40P01` (تسلسل أو deadlock) يُعاد تلقائياً حتى 3 مرات قبل أن يصل للمستخدم.

## 5. الترقيم والفرز

- **الطلب:** `?page=1&pageSize=20&search=…&sortBy=…&sortDir=asc` (`ListParams`؛ `pageSize ≤ 200`)، والمرشحات معاملات استعلام بأسمائها في العقد (`StudentListParams.status`…)، والمصفوفات تتكرر: `?groups=basic&groups=guardians`.
- **الاستجابة:** `Paginated<T>` = `{ items, total, page, pageSize }`.
- **`sortBy`:** قائمة بيضاء لكل مسار (من الأنواع في العقد: `"fullName" | "studentNumber" | …`) تقابلها أعمدة SQL ثابتة، فلا يُبنى SQL من نص المستخدم. الفرز الثانوي دائماً بـ`id` ليكون الترقيم مستقراً.
- **الإزاحة:** `OFFSET/LIMIT` يكفي لمدرسة (آلاف الصفوف). لا ترقيم بالمؤشر الآن.
- **`search`:** يمر بـ`text_pattern_ops` أو `lower()` بحسب الفهرس، والأرقام العربية تُطبَّع (`shared/text`) قبل البحث.

## 6. منع التكرار في الكتابات المالية

**الترويسة الإلزامية `Idempotency-Key: <uuid>`** على المسارات المعلَّمة 🔁 أدناه، وهي:
- كل ما يكتب مالاً أو صندوقاً؛
- التسجيل مع الرسوم؛
- النقل والانسحاب؛
- تسجيل التذكير.

الواجهة تولّد المفتاح عند فتح النموذج (كما تفعل لـ`CreatePaymentInput.idempotencyKey`) وتعيد استعماله عند إعادة المحاولة.

**في العقد (DEC-044):** كل كتابة مالية أو حياتية تأخذ `idempotencyKey` معاملاً صريحاً، ويرسله عميل http في الترويسة، ويطبّقه الـmock بالقاعدة نفسها (المفتاح نفسه بالجسم نفسه يعيد النتيجة، وبجسم مختلف `conflict`). الاستيراد مستثنى.

**الخادم، داخل معاملة العملية نفسها:**
1. `INSERT INTO idempotency_keys (user_id, key, route, request_hash, status) VALUES (…, 'in_progress') ON CONFLICT DO NOTHING RETURNING *`.
2. إن وُجد صف:
   - **`done` بالـ`request_hash` نفسه:** يعيد `response_code` و`response_body` المحفوظين، بلا تنفيذ.
   - **`done` بجسم مختلف:** `409 conflict` «مفتاح منع التكرار مستخدم لطلب آخر».
   - **`in_progress`:** طلب متزامن بالمفتاح نفسه ينتظر القفل ثم يجد `done`، أو يتراجع إن فشل الأول فيُنفَّذ هو.
3. بعد نجاح العملية: `UPDATE … SET status='done', response_code, response_body` في المعاملة نفسها. الفشل يتراجع بالصف كله، فيمكن إعادة المحاولة بالمفتاح نفسه.

**قواعد إضافية:**
- **الدفعات:** `CreatePaymentInput.idempotencyKey` في الجسم يجب أن يساوي الترويسة، وإلا `validation`. القيد الأقوى `payments.idempotency_key UNIQUE`، وتكراره يعيد الدفعة نفسها حتى بعد انتهاء صلاحية صف `idempotency_keys`، كما في `mocks/ops/payments.ts:120-123`. التكرار يُجاب قبل فحص التاريخ (قد يكون منتصف الليل مرّ) كما في `services/mock/finance.ts:1308-1314`.
- **الحفظ:** المفاتيح 7 أيام.

## 7. نقاط النهاية

**الرموز:**
- **الصلاحية:** `مورد:إجراء` بلغة `permissions.ts`، والنطاق بين قوسين.
- 🔁: يلزمه `Idempotency-Key`.
- 🔒: يكتب سجل العمليات.
- **المخططات:** بأسمائها في `src/shared/schemas`، وما لم يُسمَّ يعود `void` (204).

### 7.1 الجلسة — `SessionRepository`

| الدالة | الطريقة والمسار | الطلب → الاستجابة | الصلاحية |
| --- | --- | --- | --- |
| `login` | `POST /auth/login` | `{ email, password }` → `{ userId }` + الكوكيز. كلمة مؤقتة: 200 مع `mustChangePassword: true` (حقل إضافي) وجلسة مقيدة | عامة، **محدودة المعدّل** (03 §4) |
| — | `POST /auth/refresh` | — → 204 مع تدوير الكوكيز | كوكي التجديد |
| — | `POST /auth/logout` | — → 204 | جلسة |
| — | `POST /auth/change-password` | `{ currentPassword, newPassword }` → 204 (تُلغى الجلسات الأخرى) | جلسة (حتى المقيدة) 🔒 |
| `me` | `GET /me` | → `CurrentUser` | جلسة |
| `listDemoUsers` | `GET /auth/demo-users` | → `DemoUser[]` | **بيئة العرض فقط** (`DEMO_MODE=1`)؛ 404 في الإنتاج |

**تغيير في العقد:**
- `login` في الـmock يقبل أي كلمة مرور، وفي الخادم argon2id.
- «حسابات العرض» تبقى لبيئة العرض وحدها.
- مبدّل المستخدم للتطوير لا يُبنى في الخادم.

### 7.2 المدرسة والفروع — `SchoolRepository`

| الدالة | المسار | الطلب → الاستجابة | الصلاحية |
| --- | --- | --- | --- |
| `getSettings` | `GET /school` | → `SchoolSettings` | جلسة (كل مستخدم يحتاج العملة والمنطقة) |
| `updateSettings` | `PUT /school` | `UpdateSchoolInput` → `SchoolSettings` | `school_settings:update` (مدرسة) 🔒 |
| `listCurrencies` | `GET /currencies` | → `Currency[]` | جلسة |
| `listBranches` | `GET /branches` | → `Branch[]` (المرئية للمستخدم) | جلسة |
| `listExchangeRates` | `GET /exchange-rates` | → `ExchangeRate[]` | `multi_currency` |
| `getSetupFacts` | `GET /setup/facts` | → `SetupFacts` | جلسة |
| `isCurrencyLocked` | `GET /school/currency-locked` | → `boolean` | `school_settings:view` |
| `listAllBranches` | `GET /admin/branches` | → `BranchAdminItem[]` | `branches:view` (مدرسة) |
| `createBranch` | `POST /branches` | `BranchInput` → `Branch` | `branches:create` 🔒 |
| `updateBranch` | `PUT /branches/:id` | `BranchInput` → `Branch` | `branches:update` 🔒 |
| `archiveBranch` / `restoreBranch` | `POST /branches/:id/archive` · `/restore` | → `Branch` | `branches:update` 🔒 |

### 7.3 الهيكل الأكاديمي — `AcademicRepository`

| الدالة | المسار | الصلاحية |
| --- | --- | --- |
| `listYears` · `listTerms` · `listStages` · `listGrades` | `GET /years` · `/terms` · `/stages` · `/grades` | جلسة |
| `listSections` | `GET /sections?branchId&academicYearId&gradeId&…` → `Paginated<SectionListItem>` | `academic:view` (فرع) |
| `createYear` / `updateYear` | `POST /years` · `PUT /years/:id` (`AcademicYearInput`؛ يُرفض `validation` إن تكرر رمز العام، و`conflict` إن تغيّر رمز عام صدر فيه إيصال، DEC-045) | `academic:create/update` (مدرسة) 🔒 |
| `setCurrentYear` / `archiveYear` | `POST /years/:id/set-current` · `/archive` | `academic:update` 🔒 |
| `structure` / `applyStructureTemplate` | `GET /structure` · `POST /structure/apply-template` | `academic:view` / `create` 🔒 |
| مراحل وصفوف | `POST /stages`، `PATCH /stages/:id`، `POST /stages/:id/move {direction}`، `DELETE /stages/:id` (لما لم يُستخدم قط)، `POST /stages/:id/archive`؛ والأنماط نفسها تحت `/grades` | `academic:*` (مدرسة) 🔒 |
| شعب | `POST /sections`، `PATCH /sections/:id`، `POST /sections/batch` (`AddSectionsInput`)، `POST /sections/copy`، `POST /sections/:id/archive`، `DELETE /sections/:id` | `academic:*` (الفرع) 🔒 |

### 7.4 الطلاب — `StudentsRepository`

| الدالة | المسار | الطلب → الاستجابة | الصلاحية |
| --- | --- | --- | --- |
| `list` | `GET /students?…` | `StudentListParams` → `Paginated<StudentListItem>` | `students:view` (فرع/شعبة) |
| `get` | `GET /students/:id` | → `StudentDetail` (بلا حساس ولا هوية) | `students:view` |
| `getSensitive` / `updateSensitive` | `GET` · `PUT /students/:id/sensitive` | → `StudentSensitive \| null` | `student_sensitive:view/update` 🔒 (أسماء الحقول فقط) |
| `getIdentity` / `updateIdentity` | `GET` · `PUT /students/:id/identity` | → `StudentIdentity \| null` | `student_identity:view/update` 🔒 (أسماء الحقول فقط) |
| `checkDocumentDuplicate` | `POST /students/document-check` | → `DuplicateStudentCheck` | `student_identity:view` |
| `identityReport` / `exportIdentity` | `GET /identity-report?…` · `POST /identity-report/export` | → `IdentityReport` / `IdentityExportRow[]` | `student_identity:view/export` 🔒 (العدد والمرشحات) |
| `exportAll` | `POST /students/export` | `StudentExportParams` → `StudentExport` | `students:export` 🔒 حين يشمل حساساً |
| `importPreview` / `importBatch` | `POST /students/import/preview` · `/students/import` | `ImportBatchInput` → … | `students:create` 🔁 للدفعة 🔒 |
| `registerFamily` | `POST /registrations/family` | `RegisterFamilyInput` → `RegisterFamilyResult` | `students:create` + `enrollments:create` (+ `fees:update` وحق المنح إن طُلب خصم) 🔁 🔒 (DEC-042، §7.4.1) |
| `update` | `PATCH /students/:id` | `UpdateStudentInput` → `Student` | `students:update` 🔒 |
| `searchGuardians` / `lookupGuardians` | `GET /guardians/search?q=` · `/guardians/lookup?q=` | → `Guardian[]` / `GuardianLookup[]` | `guardians:view` |
| `checkGuardianPhone` | `POST /guardians/phone-check` | `{ phone, branchId }` → `GuardianPhoneCheck` | `guardians:view` |
| `checkDuplicateStudent` | `POST /students/duplicate-check` | → `DuplicateStudentCheck` | `students:view` |
| `linkGuardian` / `unlinkGuardian` | `POST /students/:id/guardians` · `DELETE /students/:id/guardians/:guardianId` | → `StudentGuardian` | `students:update` 🔒 |
| `setPayer` | `PUT /students/:id/payer` | `{ guardianId }` | `students:update` (بلا رسوم؛ مع رسوم يمر بـ`changePayer`) 🔒 |

`GuardiansRepository`:
- `list`: `GET /guardians`.
- `get`: `GET /guardians/:id`.
- `update`: `PATCH /guardians/:id`، بصلاحية `guardians:*` 🔒. الهوية تُحذف من الاستجابة لمن لا يملك `student_identity:view`.

#### 7.4.1 تسجيل الأسرة — عملية ذرية واحدة (DEC-042)

`POST /registrations/family` بترويسة `Idempotency-Key` (= `idempotencyKey` في الجسم، §6). **معاملة واحدة** (`k.transaction` في الـmock):

1. تحقق: كل الأبناء في فرع وعام واحد (وإلا `validation`)؛ صلاحية `students:create` و`enrollments:create` لكل ابن؛ إن وُجدت `fees` فـ`fees:update` ووحدة الرسوم.
2. ولي الأمر: `existing` يُقفل صفه `FOR UPDATE`؛ `new` يُنشأ، وهاتف مسجّل لغيره يرفض (`conflict`) ما لم تُرسل `confirmDuplicatePhone`. و`otherGuardian` الاختياري `{ guardian, relation }` بالقاعدة نفسها، يُربط بكل الأبناء بلا دفع ولا أولوية تواصل، ولا يكون هو الدافع نفسه (DEC-053).
3. الأبناء بالترتيب: `registerStudent` لكل ابن (رقم الطالب من العدّاد، `student_guardians` بالدافع وولي الأمر الآخر، و`sensitive` لمن يملك `student_sensitive:update`، حساب الأسرة ورقمه `payer_number` مرة واحدة، فحص التكرار بالاسم وتاريخ الميلاد ما لم يؤكد). الترتيب في الطلب هو ترتيب التسجيل.
4. الرسوم (إن وُجدت): `setStudentFees` لكل ابن؛ الخصم `applySiblingDiscount` يحسبه الخادم من `suggestDiscounts` على الترتيب **الفعلي بعد إدراج الأبناء** (يشمل أبناء الولي السابقين، `siblingOrderBy`)، ويتطلب `assertMayGrantDiscount`؛ الجدول: `keep` لكل ابن إلا الأخير فيطبّق `schedule`/`scheduleLines` على مجموع الأسرة (DEC-026).
5. سجل واحد `family.register` {`idempotencyKey`، معرّفات الأبناء، `withFees`} بجانب سجلات `guardian.create` و`student.register` و`fee.set` المعتادة.

أي خطأ في أي خطوة يتراجع كل شيء. خطأ الرسوم يحمل `details.step = "fees"`. تكرار المفتاح يعيد `RegisterFamilyResult` الأول بـ`replayed: true` بلا كتابة (يُخزَّن في `idempotency_keys` §6؛ في الـmock يُبحث عن `family.register` بالمفتاح). الاستجابة: `{ guardianId, familyAccountId | null, students[], replayed }`.

`previewFamilyFees` (قراءة): لكل ابن بنود صفه وأسعاره، وترتيبه بين إخوته **افتراضياً بعد المسجّلين** (أبناء وهميون يُرتَّبون بعدهم حسب `siblingOrderBy`)، والإخوة المسجّلون وما استحقوه حديثاً، والجدول الحالي للأسرة، وهل يملك المستدعي حق المنح.

### 7.5 النقل والانسحاب — `EnrollmentsRepository`

| الدالة | المسار | الصلاحية |
| --- | --- | --- |
| `previewSettlement` | `GET /students/:id/settlement-preview?academicYearId&kind&date&targetBranchId` → `SettlementPreview` | `enrollments:update` |
| `transfer` | `POST /students/:id/transfer?academicYearId` (`TransferStudentInput`) → `Enrollment` | `enrollments:update` في الفرعين 🔁 🔒 |
| `withdraw` | `POST /students/:id/withdraw?academicYearId` (`WithdrawStudentInput`) | `enrollments:update` (+ `fees:cancel` للإعفاء) 🔁 🔒 |
| `reenroll` | `POST /students/:id/reenroll` (`ReenrollStudentInput`) | `enrollments:create` + `students:update` 🔁 🔒 |

### 7.6 المرفقات والمنصات

| الدالة | المسار | ملاحظة |
| --- | --- | --- |
| `attachments.upload` | `POST /attachments` (`UploadAttachmentInput`، dataUrl) → `{ id }` | حد الجسم 1.5 MB. الخادم يفك الترميز ويتحقق من النوع بالبايتات (لا بالامتداد) ويحفظ الملف. صورة الطالب المقبولة: ملف رفعه المستخدم نفسه، أو صورة الطالب الحالية (وإلا `not_found`)؛ فلا يُلحق أحد ملف غيره بطالب ليقرأه. |
| `attachments.get` | `GET /attachments/:id` → `AttachmentContent` | `url` رابط موقَّع قصير العمر `/api/v1/files/:id?exp&sig` (HMAC، 5 دقائق)، بفحص أن المستخدم يرى الكيان المالك. |
| `platforms.*` | `GET /platforms`، `POST /platforms`، `PUT /platforms/:id`، `GET /platforms/:id/queue?…`، `GET /platforms/:id/students/:studentId?academicYearId`، `POST`/`DELETE …/lock`، `PUT …/registration` (`MarkRegistrationInput`)، `PUT /platforms/:id/assignments`، `GET /platforms/assignees`، `GET /students/:id/platforms?academicYearId` | وحدة `platforms` و`external_platform:*` 🔒 لتغيير الحالة |

### 7.7 الرسوم والتحصيل — `FinanceRepository`

| الدالة | المسار | الطلب → الاستجابة | الصلاحية |
| --- | --- | --- | --- |
| `getStudentAccount` | `GET /students/:id/account?academicYearId` | → `StudentAccount` | `fees:view` |
| `listFamilies` / `countFamilies` | `GET /families?…` · `GET /families/counts?…` | → `Paginated<FamilyListItem>` / `FamilyCounts` | `fees:view` |
| `monthCollection` | `GET /month-collection?branchId&academicYearId` | → `MonthCollection` (01-database §10) | `fees:view` |
| `recordReminder` | `POST /families/:id/reminders` | → `{ at }` | `fees:view` 🔁 🔒 (`family.remind`) |
| `familyOfGuardian` | `GET /guardians/:id/families` | → `{ familyAccountId, guardianName }[]` | `fees:view` |
| `getFamily` | `GET /families/:id?academicYearId` | → `FamilyDetail` | `fees:view` |
| `getStudentFeesDraft` | `GET /students/:id/fees-draft?academicYearId` | → `StudentFeesDraft` | `fees:view` |
| `previewRegistrationFees` | `GET /registration-fees/preview?sectionId&payerGuardianId&birthDate&academicYearId` | → `StudentFeesDraft` | `fees:view` |
| `previewFamilyFees` | `POST /registration-fees/family-preview` | `{ guardianId, children[{sectionId,birthDate}], academicYearId }` → `FamilyFeesDraft` | `fees:view` (قراءة؛ DEC-042) |
| `setStudentFees` | `PUT /students/:id/fees` | `StudentFeesInput` → `{ familyAccountId }` | `fees:create/update` (+ مانح الخصم) 🔁 🔒 |
| `addDiscount` | `POST /discounts` | `AddDiscountInput` → `ChargeAdjustment` | `fees:update` + دور في `discountGrantRoles` 🔁 🔒 |
| `applySuggestedDiscount` / `dismissSuggestedDiscount` | `POST /discount-suggestions/apply` · `/dismiss` | `DiscountSuggestionInput` | كما سبق 🔁 🔒 |
| `cancelDiscount` (DEC-044) | `POST /discounts/:id/cancel` | `CancelDiscountInput` (السبب) → `ChargeAdjustment` (الصف المعاكس) | كـ`addDiscount` 🔁 🔒 (`charge.adjust_cancel`) |
| `cancelCharge` | `POST /charges/:id/cancel` | `CancelChargeInput` → `Charge` | `fees:cancel` 🔁 🔒 |
| `saveSchedule` | `PUT /schedules` | `SaveScheduleInput` → `PaymentSchedule` | `fees:update` 🔁 🔒 |
| `addOpeningBalance` | `POST /opening-balances` | `OpeningBalanceInput` → `Charge` | `fees:create` + `allowOpeningBalance` 🔁 🔒 |
| `changePayer` | `POST /students/:id/payer-change` | `ChangePayerInput` | `fees:update` + `students:update` 🔁 🔒 |
| `applyWithdrawalWaiver` | `POST /enrollments/:id/withdrawal-waiver` | — | `fees:cancel` 🔁 🔒 |
| `listDiscountPresets` | `GET /discount-presets` | → `DiscountPreset[]` | `fees:view` |
| `previewPriceListApply` / `applyPriceList` | `GET /price-list/apply-preview?…` · `POST /price-list/apply` | → `PriceListApplyRow[]` / `{ applied }` | `fees:create` 🔁 🔒 |
| `listPayments` | `GET /payments?…` | `PaymentListParams` → `PaymentListResult` | `payments:view` |
| `getPaymentDraft` | `GET /families/:id/payment-draft?academicYearId&branchId` | → `PaymentDraft` (فيه `lastBankakRate` و`payrollAllowed` و`canBackdate`) | `payments:create` |
| `createPayment` | `POST /payments` | `CreatePaymentInput` → `Payment` | `payments:create` (+ `approve` إن `approve=true`، + `backdate` لتاريخ قبل اليوم) 🔁 🔒 |
| `approvePayment` | `POST /payments/:id/approve` | → `Payment` | `payments:approve` 🔁 🔒 |
| `getReceipt` | `GET /payments/:id/receipt` | → `ReceiptView` (`verifyPath` يُعاد اشتقاقه، §8) | `payments:view` |
| `cancelPayment` | `POST /payments/:id/cancel` | `CancelPaymentInput` → `Payment` | `payments:cancel` (+ `cancel_closed` ليوم سابق) 🔁 🔒 |
| `refundPayment` | `POST /payments/:id/refunds` | `RefundPaymentInput` → `PaymentRefund` | `payments:refund` + `refundPolicy='manual'` 🔁 🔒 |

`FinanceSettingsRepository` (المالك، `finance_settings:*` على نطاق المدرسة، وكل كتابة 🔒):

| المسار | الوصف |
| --- | --- |
| `GET /finance-settings` | يعيد `FinanceSettings`. |
| `GET /price-list?academicYearId&branchId` | قائمة الأسعار. |
| `PUT /price-list` | حفظ الأسعار. |
| `POST /price-list/copy` | نسخ الأسعار. |
| `POST /fee-items` | إضافة نوع رسوم. |
| `PUT /fee-items/:id` | تعديل نوع رسوم: الحقول المتغيّرة فقط (`FeeItemPatch`). |
| `POST /fee-items/:id/archive` | أرشفة نوع رسوم. |
| `/discount-presets` | الأنماط الثلاثة نفسها للخصومات الجاهزة (`DiscountPresetPatch` عند التعديل). |
| `PUT /finance-policy` | الحقول المتغيّرة فقط (`FinancePolicyPatch`)، تُدمج مع المحفوظ تحت قفل صفه. `lastBankakRate` مرفوض هنا: يكتبه استلام الدفعة وحده (DEC-046). |
| `PUT /message-templates` | النصوص المتغيّرة فقط (`MessageTemplatesPatch`). |

**قراءة «آخر سعر بنكك»:** `GET /finance-settings` لمن يملك `fees:view` أيضاً، كما في الـmock.

### 7.8 التحقق العام — `PublicReceiptsRepository`

| الدالة | المسار | الاستجابة |
| --- | --- | --- |
| `verify` | `GET /api/v1/public/receipts/:token` (والصفحة `/r/:token` من الواجهة الثابتة) | `ReceiptVerification`: **ستة حقول فقط**: `status`، `schoolName`، `number`، `receivedOn`، `amount`، `payerFirstName` |

التفاصيل في §8.

### 7.9 المصروفات والمحاسبة — `CashRepository`

لا نقاط للصندوق ولا للإقفال (DEC-050).

| الدالة | المسار | الصلاحية |
| --- | --- | --- |
| `listExpenses` | `GET /expenses?branchId&categoryId&from&to&page…` → `ExpenseListResult` (اسم التصنيف ومن سجّله، وما يجوز للمستخدم، ومجموع القائمة كلها بلا الملغى) | `expenses:view` |
| `journal` | `GET /journal?branchId&type&sourceId&from&to&search&page…` → `JournalPage`؛ مشتق من `cash_movements` (DEC-048) | `oversight:view` |
| `accountingOverview` | `GET /accounting/overview?branchId&from&to` → `AccountingOverview`؛ الفروع النشطة فقط كالتقارير | `oversight:view` |
| `listExpenseCategories` | `GET /expense-categories` | `expenses:view` |
| `createExpenseCategory` / `setExpenseCategoryActive` / `deleteExpenseCategory` | `POST /expense-categories` · `POST /expense-categories/:id/active {active}` · `DELETE /expense-categories/:id` (غير المستخدم فقط) | `expense_categories:*` 🔒 |
| `createExpense` | `POST /expenses` (`CreateExpenseInput`) → `Expense` | `expenses:create` 🔁 🔒 |
| `updateExpense` | `PUT /expenses/:id` (`UpdateExpenseInput`) | `expenses:update` (مصروفاته في يومها)، وإلا `expenses:cancel` 🔁 🔒 |
| `cancelExpense` | `POST /expenses/:id/cancel` (`CancelExpenseInput`) | `expenses:update` لمصروفاته في يومها، وإلا `expenses:cancel` 🔁 🔒 |

#### 7.9.1 المقصف — `CanteenRepository` (DEC-049)

الوحدة `canteen` والمورد `canteen`. كل كتابة بـ`Idempotency-Key` وسطر في سجل العمليات، ولا تكتب في `cash_movements`. للمالك والمدير العام والمحاسب. الأسبوع من السبت إلى الخميس، وتاريخ الجمعة ← `validation`.

| العملية | النقطة | الصلاحية |
| --- | --- | --- |
| `week` | `GET /canteen/week?branchId&date` → `CanteenWeek` (بلا `date` = هذا الأسبوع) | `canteen:view` |
| `summary` | `GET /canteen/summary?branchId&from&to` → `CanteenSummary` (بلا الملغى، ومجموع لكل عملة) | `canteen:view` |
| `report` | `GET /canteen/report?branchId&from&to&step` → `CanteenReport`؛ `step` = `day` (ومعه فواتير المشتريات) أو `month` (DEC-050) | `canteen:view` |
| `createRevenue` | `POST /canteen/revenues`؛ يوم له إيراد حي ← `conflict` | `canteen:create` |
| `updateRevenue` | `PUT /canteen/revenues/:id` | `canteen:update` |
| `cancelRevenue` | `POST /canteen/revenues/:id/cancel` (سبب إلزامي) | `canteen:cancel` |
| `createPurchase` | `POST /canteen/purchases` | `canteen:create` |
| `updatePurchase` | `PUT /canteen/purchases/:id` | `canteen:update` |
| `cancelPurchase` | `POST /canteen/purchases/:id/cancel` (سبب إلزامي) | `canteen:cancel` |

#### 7.9.2 الحضور — `AttendanceRepository` (DEC-051، DEC-052)

الوحدة `attendance` والمورد `attendance`، والنطاق حتى الشعبة (المعلم يرى شعبه وحدها). القواعد في `shared/attendance.ts` للجانبين.

| الدالة | المسار | الصلاحية |
| --- | --- | --- |
| `day` | `GET /attendance/day?branchId&academicYearId&date` → `AttendanceDay` (بلا `date` = اليوم، أو آخر يوم دراسي) | `attendance:view` |
| `getSheet` | `GET /attendance/sheet?sectionId&date` → `AttendanceSheet` | `attendance:view` |
| `save` | `PUT /attendance/sheet` (`SaveAttendanceInput`: الشعبة كلها) → `AttendanceSession` | `attendance:create`، وللمسجَّل `attendance:update` 🔁 🔒 |
| `absences` | `GET /attendance/absences?branchId&academicYearId&from&to` → `AbsenceReport` | `attendance:view` (وزر التصدير بـ`export`) |
| `student` | `GET /attendance/student?studentId&academicYearId` → `StudentAttendance` | `attendance:view` |
| `register` | `GET /attendance/register?sectionId&month` → `SectionRegister` (`month` = `YYYY-MM`) | `attendance:view` (وزر التصدير بـ`export`) |
| `followUp` | `GET /attendance/follow-up?branchId&academicYearId` → `AbsenceFollowUp` | `attendance:view`؛ ولي الأمر ورقمه مع `guardians:view` فقط |
| `recordNotice` | `POST /attendance/notices` (`AbsenceNoticeInput`) → وقت الإبلاغ | `attendance:update` و`guardians:view` 🔁 |
| `updatePolicy` | `PATCH /attendance/policy` (`AttendancePolicyPatch`، المتغيّر فقط) → `AttendancePolicy` | `school_settings:update` |

- **`version`** في `save` هو ما أعادته الورقة عند فتحها (`sheetVersion`)؛ إن تغيّرت بعده فالجواب `conflict`.
- قائمة الطلاب يجب أن تطابق المسجلين في الشعبة في ذلك اليوم، وإلا `validation`.
- `editReason` إلزامي لتعديل يوم سابق. نص الملاحظات لا يدخل سجل العمليات.
- **الإبلاغ** صف واحد في `audit_logs` (`attendance.notify`) بلا رقم الهاتف، ومنه تُقرأ `lastNoticeAt`؛ لا جدول له. `notified` = أُبلغ في يوم آخر غياب بلا عذر أو بعده.

### 7.10 التقارير والرئيسية والتدقيق والمستخدمون

| الدالة | المسار | الصلاحية |
| --- | --- | --- |
| `reports.periodReport` | `GET /reports/period?branchId&from&to` → `PeriodReport` | `reports:view` |
| `reports.discounts` / `reports.oversight` | `GET /reports/discounts?…&userId` · `/reports/oversight?…` | `oversight:view` (المالك والمحاسب) |
| `dashboard.money` | `GET /dashboard/money?branchId` → `MoneyDashboard` (لكل عملة: اليوم، الشهر، المستحق، المتأخر، الصافي، 14 يوماً، 12 شهراً، الطرق، المصروفات) | `reports:view` والوحدة `fees` |
| `dashboard.students` | `GET /dashboard/students?branchId&academicYearId` → `StudentsDashboard` | `students:view` |
| `dashboard.activity` | `GET /dashboard/activity?branchId` → `ActivityDashboard` | `oversight:view` (الإلغاءات والتصحيحات) أو `audit_log:view` (كل العمليات) |
| `audit.list` | `GET /audit-logs?branchId&entityType&entityId&page…` | `audit_log:view` |
| `users.list` | `GET /users` → `UsersView` | `users:view` (مدرسة) |
| `users.create` | `POST /users` (`UserInput`) → **`{ user, temporaryPassword }`** | `users:create` 🔁 🔒 (بلا الكلمة) |
| `users.update` | `PUT /users/:id` (`UserInput`) → `User` | `users:update` 🔁 🔒 |
| `users.setActive` | `POST /users/:id/active {active}` → `User` | `users:update` 🔁 🔒 (يلغي جلساته عند التعطيل) |
| `users.resetPassword` | `POST /users/:id/reset-password` → `{ temporaryPassword }` | `users:update` 🔁 🔒 (بلا الكلمة، ويلغي جلساته) |
| `users.unlock` | `POST /users/:id/unlock` → 204 | `users:update` 🔁 🔒 |

**تغيير في العقد:** `users.create` يعيد `{ user, temporaryPassword }` (الكلمة تظهر للمالك مرة واحدة، 03 §3). وتُضاف `users.resetPassword`. يُحدَّث `contracts.ts` والـmock في B4.

**المستخدمون على الخادم (B4-2):**
- **النطاق:** الصلاحية على نطاق المدرسة فقط (`managesUsers` في `shared/userRules.ts`). الصلاحية المحصورة بفرع لا تكفي، لأن الحساب ليس صفاً في فرع.
- **مفتاح التكرار** معامل صريح في كل كتابة، كبقية العقد (DEC-044).
- **الكلمة المؤقتة لا تُحفظ مع المفتاح.** `idempotency_keys.response_body` يحمل المستخدم وحده. فإعادة `create` أو `resetPassword` بالمفتاح نفسه لا تعيد الكلمة ولا تولّد غيرها، بل `409 conflict` برسالة تقول: أنشئ له «كلمة مرور جديدة» من بطاقته. هذا استثناء من قاعدة «التكرار يعيد الجواب نفسه» (§6)، والعملية نفسها لا تُنفَّذ مرتين.
- **التسلسل:** كل كتابات المستخدمين تأخذ قفلاً واحداً (`tabshora:users`) داخل معاملتها، ثم تعيد قراءة حالة الفاعل وصلاحيته ومن هم المالكون. فمالكان يعطّل كل منهما الآخر في اللحظة نفسها لا يتركان المدرسة بلا مالك.
- **`UserListItem`** يزيد حقلين: `lockedUntil` (القفل الساري أو `null`) و`failedLogins` (محاولات الدخول الفاشلة في آخر 24 ساعة، 03 §6).
- **مستخدم النظام** (`SYSTEM_USER_ID`) لا يظهر في القائمة، وأي عملية عليه `not_found`.

**الرئيسية (DEC-051):** الأرقام من `shared/dashboard.ts` للجانبين. مسارات `reports.*` لم تُبنَ بعد (B4-1).

**الوحدات المؤجلة:** `transport` و`employees` لا تُبنى في الخادم. مساراتها تعيد `module_disabled` إلى أن تُفعَّل وحدة وتُبنى.

### 7.11 الصحة والتشغيل

| المسار | الوصف |
| --- | --- |
| `GET /api/health` | 200 حين تستجيب القاعدة (لـCaddy والمراقبة). بلا مصادقة، وبلا تفاصيل. |
| `GET /api/version` | رقم الإصدار و`commit`، للدعم. |

## 8. `/r/:token`: التحقق العام

**ما يُعاد:**
- الحقول الستة وحدها، وهي **حالة اليوم** (إيصال أُلغي يظهر «ملغى»). هذا سبب وجود الصفحة مع أن الإيصال المطبوع يحمل نسخة وقت الدفع.
- `payerFirstName` يُشتق من `receipt.payer.fullName` بأول اسم (مع المركّبات)، ولا يُعرض الاسم الكامل.
- رمز غير موجود ورمز غير صالح الصيغة يعيدان الاستجابة نفسها: `404` بالوقت نفسه تقريباً.

**الرمز وتخزينه:**

| البند | القرار |
| --- | --- |
| الاشتقاق | `token = v + base64url(HMAC-SHA256(K_v, payment_id))[0..22]`: حرف لإصدار المفتاح (1–9) ثم 22 حرفاً، فالطول 23، وكذلك في الـmock. `K_v` سر في بيئة الخادم. |
| التخزين | `payments.verification_token_hash = sha256(token)` و`verification_key_version = v`. **الرمز نفسه لا يُخزَّن** في أي جدول: لا في `payments` ولا في `idempotency_keys.response_body` ولا في `audit_logs`. |
| البحث | `sha256(token)` ثم فهرس فريد. مقارنة الـhash ثابتة الزمن بطبيعتها لأنها بحث فهرس على قيمة مجزأة. |
| إعادة الطباعة | `getReceipt` يعيد اشتقاق الرمز من `payment_id` و`K_v`، فيبقى رمز QR نفسه في كل طباعة. |
| تدوير المفتاح | الإيصالات الجديدة تأخذ إصداراً جديداً، والقديمة تبقى تتحقق لأن الـhash مخزن. المفتاح القديم يُحتفظ به لإعادة طباعة الإيصالات القديمة، و**لا يُحذف أبداً ما دام إيصال يستعمله**. |
| حارس الإقلاع (DEC-044) | إن وُجد إيصال بإصدار مفتاح غير موجود في `RECEIPT_TOKEN_KEYS` يرفض الخادم الإقلاع ويسمّي الإصدار الناقص. |

**لماذا مجزَّأ مع أن الإيصال يحمل نسخة وقت الدفع؟**
- الرمز سر حامل: من يملكه يرى الحقول الستة وحالتها.
- لو خُزِّن نصاً لصار كل نسخة احتياطية أو تفريغ للقاعدة قائمة روابط صالحة لكل إيصالات المدرسة، تكشف أسماء أولياء الأمور الأولى ومبالغهم لمن تسرّبت إليه.
- التجزئة تزيل ذلك بلا كلفة.
- الاشتقاق بـHMAC يحل المشكلة الوحيدة للتجزئة: الحاجة إلى الرمز عند إعادة الطباعة.
- البديل الأبسط، رمز عشوائي مخزَّن نصاً كما في الـmock، مقبول لمدرسة صغيرة لكنه يوسّع أثر أي تسرّب. الفرق في التنفيذ نحو 20 سطراً.

**حد الطلبات** (`@fastify/rate-limit`، مخزن في الذاكرة لأنه خادم واحد):
- 20 طلباً/دقيقة و200/يوم لكل IP على هذا المسار.
- حد عام 2000/دقيقة على المسار كله لحماية القاعدة.
- **الترويسات:**
  - `Cache-Control: no-store`؛
  - `X-Robots-Tag: noindex`؛
  - `Referrer-Policy: no-referrer`، فلا يتسرب الرمز إلى طرف ثالث.
- **السجلات:** الرمز لا يُكتب في سجل الوصول. Caddy وFastify يسجلان `/r/:token` و`/public/receipts/:token` بقناع `/r/***`.

## 9. العميل: `createHttpServices`

- **الطلب:** دالة `request(method, path, { query, body, idempotencyKey })` واحدة، و`credentials: 'same-origin'`. تضيف `X-CSRF-Token` من كوكي `tb_csrf` في غير GET.
- **عند 401:** تستدعي `/auth/refresh` مرة واحدة، ثم تعيد الطلب.
- **الأخطاء:** تحوّل جسم الخطأ إلى `AppError(code, message, details)`. الانقطاع و5xx يصيران `network()`.
- **التحقق من الاستجابة:** بالـschema في التطوير (`import.meta.env.DEV`).
- **الاختبار:** اختبارات الخدمات القائمة (`src/services/mock/*.test.ts`) تُشغَّل على `http` أيضاً ضد خادم حقيقي في CI (05-delivery-plan §3).
