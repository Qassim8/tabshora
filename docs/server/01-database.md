# 01 — قاعدة البيانات (PostgreSQL 17)

> جزء من تصميم الخادم (DEC-038). المسودة الكاملة القابلة للتنفيذ: [`schema.sql`](schema.sql)، واختبار ثوابتها: [`schema-check.sql`](schema-check.sql).
>
> المرجع عند أي اختلاف: `docs/analysis-model.md` ثم مخططات `src/shared/schemas`. هذه الوثيقة تشرح **لماذا**، والـSQL هو **ماذا**.

## 1. الأعراف

| الموضوع | القاعدة |
| --- | --- |
| النطاق | مدرسة واحدة بفرع أو أكثر (DEC-018): لا `school_id`. `school_settings` صف واحد يفرضه `singleton boolean UNIQUE CHECK (singleton)`. |
| الأسماء | `snake_case` للجداول (جمع) والأعمدة. الخادم يحوّل إلى `camelCase` عند الحد، فتبقى أسماء Zod كما هي. |
| المعرّفات | `uuid` في كل جدول. التطبيق يولّد UUIDv7، والافتراضي في القاعدة `gen_random_uuid()` للسكربتات اليدوية فقط. العملات مفتاحها رمز ISO (`char(3)`). |
| المبالغ | `bigint` بالوحدة الصغرى + عمود `currency char(3)` مفتاح أجنبي إلى `currencies`. لا `numeric` للمبالغ ولا floats. |
| تحويل المبالغ | `pg` يعيد bigint نصاً، والخادم يحوّله إلى `number` مع حارس `Number.isSafeInteger` (يرفض ما فوق 2^53، أي نحو 90 تريليون ريال). المنطق المشترك (`finance.ts`) يعمل بـ`number`. |
| النِّسب والأسعار | `numeric` محدد الدقة: النسبة `numeric(5,2)`، سعر الصرف `numeric(20,10)`، سعر بنكك `numeric(18,6)` (مطابق لـ`BANKAK_RATE_MAX_FRACTION = 6`). |
| التواريخ | `date` لما بلا وقت (`IsoDate`)، و`timestamptz` للطوابع فقط. «اليوم» يحسبه الخادم بمنطقة الفرع (`shared/dates.today`)، لا `current_date` في القاعدة. |
| أعمدة كل جدول | `created_at`، و`updated_at` (يحدّثها trigger `touch_updated_at`)، و`created_by → users`. الجداول التي تُلحق فقط بلا `updated_at`. |
| الأرشفة | ما يُؤرشف له `archived_at timestamptz` بدل الحذف. |
| القيم الفارغة | `NULL` لا نص فارغ؛ وZod يقابلها بـ`nullable()`. |
| JSON | `jsonb` فقط لما هو لقطة أو إعداد تتحقق منه Zod عند الكتابة: `receipt`، و`summary`، و`finance_policy`، و`attendance_policy`، و`message_templates`، و`external_platforms.fields`، و`exchange_rate`، و`pickup_restrictions`. ما يُجمَّع أو يُبحث فيه بـSQL لا يوضع في jsonb (لهذا صارت خطوط مواعيد الدفع جدولاً). |

## 2. الجداول

الأعمدة الكاملة بأنواعها وقيودها في `schema.sql`. أدناه كل جدول مع المخطط الذي يقابله وأعمدته غير المعتادة. الأعمدة المعتادة `id` و`created_*` و`updated_at` و`archived_at` لا تتكرر.

### 2.1 المستخدمون والوصول

| الجدول | يقابل | الأعمدة والأنواع البارزة |
| --- | --- | --- |
| `users` | `User` | `full_name text`، `email citext UNIQUE`، `phone text (E.164)`، `employee_id uuid` (بلا FK، وحدة الموظفين مؤجلة)، `is_active`، **`password_hash text` (argon2id)، `must_change_password`، `password_changed_at`، `failed_login_count int`، `locked_until timestamptz`**، `last_login_at`. `created_by` مفتاح مؤجَّل (DEFERRABLE) ليُنشأ المالك الأول بنفسه. |
| `roles` | `Role` | `key text UNIQUE (^[a-z_]+$)`، `name`، `is_system`. |
| `permissions` | `Permission` | `role_id`، `resource text CHECK`، `action text CHECK`، وفريد (role, resource, action). |
| `user_roles` | `UserRole` | `scope_type CHECK (school/branch/section/route)`، `scope_id uuid`؛ `CHECK ((scope_type='school') = (scope_id IS NULL))`. |
| `sessions` | — جديد | جلسات التجديد: `family_id`، `refresh_token_hash bytea UNIQUE`، `expires_at`، `replaced_by`، `revoked_at`، `revoke_reason`، `ip inet`، `user_agent`. |
| `auth_events` | — جديد | أحداث الدخول: `user_id` (قد يكون NULL لبريد مجهول)، `email_hash bytea` (لا البريد نفسه)، `kind CHECK`، `ip`، `at`. |

### 2.2 المدرسة والفروع والعملات

| الجدول | يقابل | الأعمدة البارزة |
| --- | --- | --- |
| `currencies` | `Currency` | `code char(3) PK`، `decimals smallint 0..4`. |
| `school_settings` | `SchoolSettings` | `reference_currency`، `timezone`، `default_country_code`، `country char(2)`، `enabled_modules text[]` (DEC-019، للمزوّد)، `finance_policy jsonb` (يحمل `lastBankakRate`، DEC-034)، `message_templates jsonb`، `attendance_policy jsonb` (DEC-052: حد الغياب وأيامه ونص الرسالة؛ `NULL` = الافتراضي في `shared/schemas/attendance.ts`)، `receipt_paper_size CHECK`. |
| `branches` | `Branch` | `code text UNIQUE (^[A-Z0-9]{2,6}$)`، `status CHECK`، `gender_policy CHECK`، `operating_currency` و`timezone` و`default_country_code` و`country` (NULL = وراثة من المدرسة). |
| `branch_currency_settings` | `BranchCurrencySetting` | فريد (branch, currency). |
| `exchange_rates` | `ExchangeRate` | `rate numeric(20,10) > 0`، فريد (base, quote, effective_from)، و`base <> quote`. تُلحق فقط. |

### 2.3 المرفقات

| الجدول | يقابل | الأعمدة البارزة |
| --- | --- | --- |
| `attachments` | `Attachment` | **البايتات خارج القاعدة**: `storage_key text UNIQUE` (مسار على القرص أو مخزن S3)، `sha256 bytea`، `size_bytes ≤ 1,000,000` (`ATTACHMENT_MAX_BYTES`)، `mime_type CHECK`. الـmock يحفظ `dataUrl` في الصف، والخادم يعيد رابطاً قصير العمر (`AttachmentContent.url`). |

### 2.4 الهيكل الأكاديمي

| الجدول | يقابل | الأعمدة البارزة |
| --- | --- | --- |
| `academic_years` | `AcademicYear` | `start_date < end_date`؛ فهرس فريد جزئي: عام حالي واحد (`WHERE is_current`). |
| `terms` | `Term` | فريد (year, "order"). |
| `stages` / `grades` | `Stage` / `Grade` | `"order" smallint ≥ 1`. |
| `sections` | `Section` | `branch_id`، `academic_year_id`، `grade_id`، `capacity 1..500`، `gender CHECK`؛ فريد جزئي على الاسم الحي داخل (فرع، عام، صف). |

### 2.5 الطلاب وأولياء الأمور

| الجدول | يقابل | الأعمدة البارزة |
| --- | --- | --- |
| `school_counters` | — جديد | عدّادا `student_number` (DEC-014) و`payer_number` (DEC-053) على مستوى المدرسة. |
| `students` | `Student` | `student_number text UNIQUE`، والأجزاء الأربعة (DEC-016)، و**`full_name GENERATED ALWAYS AS (…) STORED`** بنفس منطق `shared/names.deriveFullName` (قص المسافات وإسقاط الجد الفارغ)، `gender CHECK`، `birth_date date`، `status CHECK`، `photo_attachment_id`. |
| `student_sensitive` | `StudentSensitive` | `student_id UNIQUE`، `pickup_restrictions jsonb (array)`. خلف `student_sensitive`، ولا يدخل التدقيق. |
| `student_identity` | `StudentIdentity` | `student_id UNIQUE`، `nationality char(2)`، `document_type CHECK`؛ و`expiry_date ≥ issue_date`. |
| `guardians` | `Guardian` | **`full_name text` وحده** (§11)، `phone text NOT NULL (E.164)`، `alt_phone`، `email citext`، `preferred_contact CHECK`، وهوية اختيارية (`nationality`، `document_type`، `document_number`). |
| `student_guardians` | `StudentGuardian` | فريد (student, guardian)؛ **فهرس فريد جزئي: دافع واحد لكل طالب** (`WHERE is_payer`)، وجهة اتصال أساسية واحدة. شرط «دافع واحد على الأقل» تفرضه الخدمة في معاملة التسجيل. |
| `enrollments` | `Enrollment` | `status CHECK`؛ `(status='active') = (end_date IS NULL)`؛ **قيد نشط واحد لكل طالب وعام** (فهرس فريد جزئي)، فالنقل إغلاق ثم فتح (DEC-020). |

### 2.6 المنصات الخارجية (وحدة `platforms`)

| الجدول | يقابل | الأعمدة البارزة |
| --- | --- | --- |
| `external_platforms` | `ExternalPlatform` | `fields jsonb` (مصفوفة مرتبة، يتحقق منها `SavePlatformInput`). |
| `external_registrations` | `ExternalRegistration` | فريد (platform, year, student)؛ `needs_fix` يشترط `note`؛ القفل الناعم `locked_by/locked_at`. |
| `platform_assignments` | `PlatformAssignment` | فريد (platform, year, section). |

### 2.7 الرسوم

| الجدول | يقابل | الأعمدة البارزة |
| --- | --- | --- |
| `fee_items` | `FeeItem` | `kind CHECK` (يرتّب التوزيع بـ`FEE_KIND_ORDER`). |
| `price_list_entries` | `PriceListEntry` | فريد (year, branch, grade, fee_item)، `amount_minor > 0`. |
| `discount_presets` | `DiscountPreset` | `type CHECK`، `value numeric(12,2)`؛ قيد شكل: النسبة ≤ 100 بلا عملة، والمبلغ عدد صحيح بعملة. |
| `family_accounts` | `FamilyAccount` | `guardian_id UNIQUE`، و`payer_number UNIQUE` (DEC-053). **هدف القفل** في كل عملية مالية (04-transactions §0). |
| `charges` | `Charge` | `kind CHECK`؛ قيد شكل: `fee` بطالب وبند، و`opening_balance` بلا طالب ولا بند؛ `amount_minor > 0` (الإجمالي)؛ `lifecycle CHECK` مع قيد شكل للإلغاء؛ **رسوم حية واحدة لكل (طالب، بند، عام)**. |
| `charge_adjustments` | `ChargeAdjustment` | `amount_minor <> 0` (سالب خصم)؛ `percent numeric(5,2)` يلزم مع `input_mode='percent'`؛ `reason` إلزامي. `reverses_adjustment_id` = الخصم الذي يلغيه هذا الصف (مبلغ معاكس مطابق، مرة واحدة، DEC-044). **تُلحق فقط.** `reverses_adjustment_id` (DEC-044): صف معاكس واحد لكل خصم ملغى (فهرس فريد)، موجب وبوضع `amount` وبلا `preset_id`، وtrigger يفرض أنه يساوي الأصل بالضبط وعلى الرسم نفسه. |
| `discount_suggestion_dismissals` | `DiscountSuggestionDismissal` | فريد (student, preset, year). |
| `payment_schedules` | `PaymentSchedule` | فريد (family, year, currency). |
| `payment_schedule_lines` | `ScheduleLine` | **جدول فرعي بدل مصفوفة jsonb** ليُجمَّع بـSQL في «تحصيل الشهر» والتقارير؛ `position`، `due_date`، `amount_minor > 0`. الحفظ يستبدل الخطوط (خطة لا مال). |

### 2.8 الصندوق والدفعات

| الجدول | يقابل | الأعمدة البارزة |
| --- | --- | --- |
| `cashboxes` | `Cashbox` | `methods text[]` محصورة في طرق الدفع. |
| `receipt_counters` | — جديد | **(branch_id, academic_year_id) PK**، `last_value int` (§7). |
| `payments` | `Payment` | `number text` (عند الاعتماد)، `sequence_no int`، **`academic_year_id`** (نطاق الترقيم)، `status CHECK`، `idempotency_key uuid UNIQUE`، **`bankak_reference text`** (§12)، **`verification_token_hash bytea UNIQUE` + `verification_key_version`** بدل الرمز نفسه (02-api §8)، `receipt jsonb`. قيود شكل للاعتماد والإلغاء. |
| `payment_lines` | `PaymentLine` | `method CHECK`، `amount_minor > 0` (بعملة الإيصال، وهو المعادل في بنكك)، `reference text`، **`foreign_currency` و`foreign_amount_minor` و`foreign_rate`** (معاً أو لا شيء، ولازمة لـ`bankak_sdg` وحده). تُلحق فقط. أضفتُ `created_at/created_by`. |
| `payment_allocations` | `PaymentAllocation` | `amount_minor <> 0`؛ الموجب أصلي والسالب عكس يشير إلى أصله (قيد إشارة). تُلحق فقط. |
| `payment_refunds` | `PaymentRefund` | تُلحق فقط. |
| `expense_categories` | `ExpenseCategory` | اسم فريد بلا حساسية حالة. |
| `expenses` | `Expense` | `method CHECK (cash, bank_transfer)`؛ قيد شكل للإلغاء (`cancelled_on` إلزامي). |
| `cash_movements` | `CashMovement` | `direction`، `kind`، **`method` في كل صف (DEC-030)**، `occurred_on`؛ قيد: العكس وحده يحمل `reverses_movement_id`. تُلحق فقط. |
| `cash_day_closings` | — | إقفالات ما قبل DEC-050: سجل لا يقرؤه الخادم ولا يضيف إليه، ويحرسه `cash_closings_guard`. |
| `canteen_revenues` | `CanteenRevenue` | حساب المقصف المستقل (DEC-049): `paper_minor` و`coins_minor` (مجموعهما > 0)؛ صف حي واحد لكل (فرع، تاريخ) بفهرس جزئي `WHERE status = 'recorded'`، والملغى يُخلي اليوم. لا `DELETE`. |
| `canteen_purchases` | `CanteenPurchase` | فاتورة مشتريات: `amount_minor > 0` و`description` (3–200). قيد شكل للإلغاء. لا `DELETE`. |
| `attendance_sessions` | `AttendanceSession` | حضور شعبة في يوم (DEC-051): فهرس فريد على (شعبة، تاريخ، `period`)، و`period = 0` = اليوم كله. قيد يرفض الجمعة، و`updated_by`/`updated_at` معاً أو لا شيء. لا `DELETE`. |
| `attendance_records` | `AttendanceRecord` | حالة كل طالب في الجلسة: فريد على (جلسة، تسجيل)؛ `status` من أربع قيم، و`note` و`edit_reason` (≤ 200). لا `DELETE`. |

### 2.9 التدقيق والتكرار

| الجدول | يقابل | الأعمدة البارزة |
| --- | --- | --- |
| `audit_logs` | `AuditLog` | `before/after jsonb` بلا قيم حساسة أو هوية (DEC-012/015)، `request_id uuid` يربط بسطر سجل الخادم. تُلحق فقط. |
| `idempotency_keys` | — جديد | (user_id, key) PK، `route`، `request_hash bytea`، `status (in_progress/done)`، `response_code`، `response_body jsonb`، `expires_at` (7 أيام). |

**خارج المخطط الآن:** الحضور والترحيل والموظفون والرواتب مؤجلة (DEC-019)، فلا جداول لها. الأعمدة التي ستشير إليها (`employee_id`، `manager_employee_id`، `homeroom_employee_id`) أعمدة `uuid` بلا مفتاح أجنبي، ويُضاف المفتاح في ترحيل الوحدة.

## 3. القيم المعدودة

- **القرار:** `text` + قيد `CHECK (… IN (…))` مسمّى، لا أنواع `ENUM` في PostgreSQL.
- **السبب:**
  - إضافة قيمة (مثل `bankak_sdg`) ترحيل من سطرين: إسقاط القيد ثم إعادته.
  - حذف قيمة أو إعادة تسميتها ممكن، وهو شبه مستحيل مع `ENUM`.
  - مصدر الحقيقة واحد: `z.enum` في `src/shared/schemas`.
- **الحارس:** اختبار تكامل في B1 يقارن قائمة كل قيد بخيارات `z.enum` المقابلة، فلا تنحرف إحداهما عن الأخرى.

## 4. الفهارس وسبب كل منها

| الفهرس | السبب |
| --- | --- |
| `branches_live_idx` (جزئي: نشط وغير مؤرشف) | تحديد وضع الفرع الواحد بسرعة (DEC-032). |
| `user_roles_unique_idx` (مع `coalesce` للنطاق) / `user_roles_user_idx` | منع تكرار الإسناد؛ تحميل صلاحيات المستخدم عند كل طلب. |
| `sessions_user_live_idx` / `sessions_family_idx` | إلغاء جلسات المستخدم عند تعطيله أو تغيير كلمته؛ إلغاء عائلة التدوير عند كشف إعادة الاستخدام. |
| `auth_events_*` | سجل دخول المستخدم وتنبيه محاولات القفل. |
| `academic_years_one_current_idx` | عام حالي واحد. |
| `sections_name_live_idx` / `sections_year_branch_idx` | لا تتكرر الشعبة الحية؛ قوائم الشعب بالعام والفرع. |
| `students_name_birth_idx` | فحص الطالب المكرر (الاسم + الميلاد)، والبحث بالاسم. |
| `student_identity_document_idx` (جزئي) | فحص تكرار رقم الوثيقة (تحذيري، فليس فريداً). |
| `guardians_phone_idx` / `guardians_name_idx` | البحث برقم الهاتف عند التسجيل (DEC-013)، والبحث بأول الاسم في «تحصيل الرسوم». |
| `student_guardians_one_payer_idx` / `_one_primary_idx` / `_guardian_idx` | دافع واحد؛ جهة اتصال واحدة؛ أبناء ولي الأمر. |
| `enrollments_one_active_idx` | قيد نشط واحد لكل طالب وعام (DEC-020). |
| `enrollments_section_idx` / `_year_branch_idx` | عدد طلاب الشعبة؛ قوائم الطلاب بالفرع والعام. |
| `charges_one_fee_idx` (جزئي) | رسوم حية واحدة لكل طالب وبند وعام؛ نسخة تغيير الدافع (`moved_from_charge_id`) خارجه. |
| `charges_family_idx` | كل حساب للأسرة (الرصيد، التوزيع، الحساب النهائي) يبدأ برسومها في عملة. |
| `charge_adjustments_charge_idx` / `_created_idx` | صافي الرسوم؛ تقرير الخصومات بالفترة. |
| `payment_schedule_lines_due_idx` (`INCLUDE amount_minor`) | «تحصيل الشهر» والمستحق في التقارير: الخطوط حتى نهاية الشهر دون قراءة الجدول. |
| `payments_number_idx` / `payments_sequence_idx` | فرادة رقم الإيصال وتسلسله داخل (الفرع، العام). |
| **`payments_bankak_reference_idx`** (جزئي: `status <> 'cancelled'`) | رقم عملية بنكك مرة واحدة في المدرسة؛ الملغى يُفرجه والمسترد لا (§12). |
| `payments_family_idx` / `payments_branch_date_idx` | كشف حساب الأسرة؛ صفحة الإيصالات بالفرع والتاريخ. |
| `payment_lines_reference_idx` (تعبير مطبَّع، جزئي) | البحث برقم التحويل البنكي (قرار ثابت: مرجع اختياري مع فهرس بحث). |
| `payment_allocations_charge_idx` / `_payment_idx` | المدفوع على الرسوم؛ عكس توزيعات إيصال عند الإلغاء. |
| `cash_movements_box_day_idx` | نقد الفرع يوماً بيوم. |
| `cash_movements_branch_day_idx` (`INCLUDE`) | تقرير المحصّل بتاريخ الحركة (DEC-031) بلا قراءة الجدول. |
| `cash_movements_source_idx` | حركات إيصال أو مصروف (للعكس). |
| `cash_movements_reverses_idx` (فريد، جزئي) | الحركة تُعكس مرة واحدة: لا يعود مبلغ إيصال أو مصروف مرتين مهما فعلت الخدمة (B3-2). |
| `cash_closings_live_idx` (جزئي) / `_box_date_idx` | صف حي واحد لكل يوم؛ آخر يوم مقفل (يستعمله trigger النقد). |
| `audit_logs_entity_idx` / `_branch_at_idx` / `_action_at_idx` | سجل عمليات كيان؛ سجل الفرع؛ أحداث الرقابة بالنوع والفترة. |
| **`audit_logs_remind_idx`** (جزئي: `action='family.remind'`) | «آخر تذكير» لكل أسرة في «تحصيل الشهر» (DEC-036) بقراءة فهرس صغير. |
| `idempotency_keys_expiry_idx` | تنظيف المفاتيح المنتهية يومياً. |

## 5. ما لا يُحذف أبداً

**يُرفض الحذف بالـtrigger وبسحب صلاحية DELETE معاً:**
- `payments`، و`payment_lines`، و`payment_allocations`، و`payment_refunds`؛
- `charges`، و`charge_adjustments`؛
- `cash_movements`، و`cash_day_closings`، و`expenses`؛
- `receipt_counters`، و`school_counters`، و`family_accounts`؛
- `audit_logs`، و`exchange_rates`. (`auth_events` لا يُعدَّل، ويُحذف منه ما تجاوز 12 شهراً بدور الصيانة وحده.)

**يُؤرشف ولا يُحذف إن استُخدم مرة (DEC-022):** الفروع والأعوام والمراحل والصفوف والشعب والبنود وتصنيفات المصروفات والخصومات الجاهزة. ما لم يُستخدم قط يُحذف (تفحصه الخدمة)، والمفاتيح الأجنبية بلا `ON DELETE CASCADE` تمنع حذف المستخدَم أصلاً.

**الاستثناء الوحيد للحذف المتسلسل:** `payment_schedule_lines` مع جدولها، لأنها خطة تُستبدل لا سجل مال.

## 6. الثبات على مستوى القاعدة لا في الكود وحده

الطبقة الأولى قيود CHECK، والثانية triggers، والثالثة صلاحيات مستخدم القاعدة. التطبيق المخترق أو الخاطئ لا يستطيع إعادة كتابة التاريخ المالي. كل رفض يرفع `P0001` مع `HINT` يبدأ بـ`tabshora:` فيحوّله الخادم إلى `conflict` (02-api §4).

| الثابت | كيف يُفرض |
| --- | --- |
| السجلات المالية تُلحق فقط | trigger `forbid_change()` قبل UPDATE/DELETE على `cash_movements` و`payment_lines` و`payment_allocations` و`payment_refunds` و`charge_adjustments` و`audit_logs` و`exchange_rates` (و`auth_events` للتعديل فقط؛ حذفه بعد 12 شهراً لدور الصيانة وحده). **الخصم يُتراجع عنه بصف معاكس**، فلا يُعدَّل صف خصم. |
| الإيصال المعتمد ثابت | `payments_guard`: لا حذف. الأعمدة الثابتة (الأسرة، الصندوق، الفرع، العام، التاريخ، العملة، مفتاح التكرار، رقم بنكك، الملاحظة) لا تتغير في أي انتقال. الانتقالات المسموحة فقط: `draft→approved|cancelled` و`approved→cancelled|refunded`، وفيها يبقى الرقم والتسلسل واللقطة والرمز والمعتمِد كما هي. `cancelled` و`refunded` نهائيتان. |
| لقطة الإقفال ثابتة | `cash_closings_guard`: لا حذف، والتعديل الوحيد ملء حقول إعادة الفتح الثلاثة مرة واحدة (يُقارَن الصف كله `to_jsonb` عدا هذه الحقول). |
| الرسوم الملغاة مجمَّدة | `charges_guard`: لا حذف؛ الأعمدة البنيوية ثابتة؛ الإجمالي يتغير والرسوم حية فقط (خطوة الرسوم، مع تدقيق)، ثم `active→cancelled` نهائي. |
| لا نقد في يوم مقفل | §9. |
| سطور الإيصال ثابتة من اعتماده | `payment_line_guard` قبل الإدراج: لا سطر جديد على إيصال غادر المسودة (سطر لاحق يغيّر مبلغه)، ومع `forbid_change()` لا يُعدَّل سطر ولا يُحذف. |
| سطر بنكك يحمل رقم إيصاله | `payment_line_guard` نفسه: `reference` = `payments.bankak_reference`. |
| TRUNCATE | يتخطى triggers الصفوف، فعليه trigger مستوى عبارة `BEFORE TRUNCATE … forbid_change()` على الجداول المالية والتاريخية (حتى للمالك)، **وتُسحب صلاحيته من مستخدم التطبيق** (أدناه). |

**مستخدمو القاعدة:**

| الدور | يملك | لا يملك |
| --- | --- | --- |
| `tabshora_owner` | المخطط؛ تشغّله أداة الترحيلات فقط. | الاتصال من الخادم في وقت التشغيل. |
| `tabshora_app` (الخادم) | `SELECT, INSERT, UPDATE` على الجداول، و`DELETE` على غير المالية (مثل خطوط المواعيد ومفاتيح التكرار المنتهية والجلسات). | **`DELETE` و`TRUNCATE` على:** `payments`، `payment_lines`، `payment_allocations`، `payment_refunds`، `charges`، `charge_adjustments`، `cash_movements`، `cash_day_closings`، `expenses`، `receipt_counters`، `family_accounts`، `audit_logs`، `auth_events`، `exchange_rates`، `school_counters`. و**`UPDATE`** على الجداول التي تُلحق فقط. و**`TRUNCATE` على كل الجداول** (`REVOKE TRUNCATE ON ALL TABLES`). |
| `tabshora_maintenance` | `SELECT, DELETE` على `auth_events` (بعد 12 شهراً) و`idempotency_keys` و`sessions` المنتهية؛ تشغّله المهمة الليلية. | أي جدول آخر. |
| `tabshora_backup` | قراءة للنسخ (pgBackRest يعمل بمستخدم النظام `postgres` محلياً). | الكتابة. |

## 7. ترقيم الإيصالات

| البند | القرار |
| --- | --- |
| النطاق | **(الفرع، العام الدراسي)**: `receipt_counters (branch_id, academic_year_id, last_value)`. |
| العام | `receiptYearOf` في `shared/receiptNumber.ts` (DEC-039): العام الذي يقع فيه `received_on`؛ وإن وقع بين عامين فأقرب عام **سابق**؛ وإن سبق كل الأعوام فأول عام؛ ويُرفض الإيصال فقط إن لم يوجد أي عام. يُحفظ في `payments.academic_year_id` عند الإنشاء ولا يتغير. |
| الصيغة | `RCPT-{رمز الفرع}-{YYYY-YYYY مختصراً}-{التسلسل 6 أرقام}`، مثل `RCPT-MAIN-2627-000001`. الجزء الأوسط من سنتي بداية العام ونهايته، فلا يتكرر الرقم بين الأعوام. |
| بلا ثغرات | لا `SEQUENCE` (يحرق أرقاماً عند التراجع). داخل معاملة الاعتماد: `INSERT … ON CONFLICT DO NOTHING` ثم `UPDATE receipt_counters SET last_value = last_value + 1 WHERE … RETURNING last_value`. القفل الضمني على الصف يجعل اعتمادين متزامنين في الفرع والعام نفسيهما يتسلسلان، وإن فشلت المعاملة عاد الرقم معها. |
| الفرادة | `payments_number_idx` و`payments_sequence_idx (branch, year, sequence_no)`. |
| لا يُعاد الاستخدام | الإلغاء لا يمس الرقم، والحذف مرفوض. |

> **وُوئم الـmock في B2-1a:** `paymentSequences` بمفتاح `branchId/academicYearId` (`counterKey`)، والصيغة من `formatReceiptNumber`، والدوال النقية في `shared/receiptNumber.ts` يستعملها الخادم نفسها. رمز العام: سنتا البداية والنهاية (`2627`)، ولعام داخل سنة ميلادية واحدة تُقرأ بداية/بداية+1.

**رقم الطالب:** `school_counters('student_number')` بالطريقة نفسها، على مستوى المدرسة (DEC-014).

**رقم ولي الأمر:** `school_counters('payer_number')` كذلك، يُمنح عند فتح `family_accounts` (DEC-053).

## 8. جدول مفاتيح idempotency

- **المفتاح:** `idempotency_keys (user_id, key)`، فلا يصطدم مفتاحا مستخدمين مختلفين.
- **القيد الأقوى:** `payments.idempotency_key UNIQUE`، وهو قيد العمل نفسه، فلا تُنشأ دفعتان بمفتاح واحد مهما حدث للجدول العام.
- **السلوك:** مفصَّل في 02-api §6.
  - الإدراج بـ`status='in_progress'` داخل معاملة العملية نفسها.
  - التكرار بالجسم نفسه يعيد `response_body` المحفوظ.
  - التكرار بجسم مختلف يعيد `conflict`.
- **الرمز العام لا يُحفظ هنا:** `response_body` لدفعة يُحفظ بلا `verificationToken`، ويُعاد اشتقاقه عند الرد (DEC-044).
- **التنظيف:** مهمة يومية تحذف المنتهي (`expires_at`، 7 أيام).

## 9. لا يوم مقفل (DEC-050)

كان trigger `cash_movement_open_day` يرفض النقد في يوم مقفل. أزاله الترحيل `20261224140000_no_cash_closing.sql` مع صلاحيات `close`؛ فالنقد يُكتب بأي تاريخ حتى اليوم، والحارس صلاحية في الخدمة (`payments:cancel_closed`، `expenses:cancel`، `payments:backdate`).

## 10. «تحصيل الرسوم» و«تحصيل الشهر» (DEC-036)

القائمتان تُقرَّران في SQL (`services/fees/collectionSql.ts`)، فلا يُحمَّل دفتر المدرسة كلها لعرض صفحة. والأرقام المعروضة تبقى من `shared/finance.ts`.

الأساس المشترك، مجمَّعاً مرة واحدة للعام كله:

```sql
-- $1 year, $2 as_of (today in the branch zone), $3 as_of for the list, month_end for the month
WITH year_charges AS MATERIALIZED (SELECT … FROM charges WHERE academic_year_id = $1),
adjusted  AS (…),   -- sum of adjustments per active charge
allocated AS (…),   -- per active charge: all of it, and only receipts with received_on <= $2 (draft left out)
totals    AS (…),   -- per family and currency: net, paid, paid_to_date
dates     AS (…)    -- per family and currency: sum of the lines with due_date <= $3
```

- **المتأخر** لكل أسرة وعملة = `greatest(0, least(dates, net) - greatest(0, paid_to_date))`، وهو نفسه `scheduleStatus`: الخطوط مرتبة بتاريخها، فما استحق منها يأتي أولاً ويقف عند المطلوب.
- **«تحصيل الرسوم»**: من هذا الأساس صف لكل أسرة (المتبقي، المتأخر، الحالة، هل له مواعيد)، وعليه الترشيح والعدّ والترتيب والصفحة في SQL. ثم تُحمَّل **أسر الصفحة وحدها** وتُحسب أرقامها بالدوال المشتركة. الترتيب بالاسم `COLLATE "ar-x-icu"`، وهو ترتيب المتصفح نفسه.
- **«تحصيل الشهر»**: المرشَّحون من لم يغطِّ مدفوعهم ما استحق حتى نهاية الشهر (`least(dates, net) > paid_to_date`)، ومع كل منهم خطوطه حتى نهاية الشهر (ما بعدها لا يغيّر شيئاً) وآخر تذكير. ثم `monthDue`/`monthRow`/`sortMonthRows` من `shared/monthCollection.ts` تقول ما المطلوب ومن الأقدم تأخراً.
- **القاعدة مكتوبة مرتين عن قصد** (SQL للاختيار، والدوال للأرقام)، ويربطهما اختبار `collection-figures.test.ts`: كل أسرة في مدرسة مولَّدة تُحسب بالطريقتين في خمسة تواريخ. من يغيّر قاعدة المتأخر يغيّر الاثنين.
- **الفهارس:** `payment_schedules_key` و`student_guardians_guardian_idx` و`audit_logs_remind_idx` ومفاتيح الجداول. الرسوم والتوزيعات تُقرأ كاملة لأن العام الواحد هو معظم الجدول، وهذا اختيار PostgreSQL الصحيح هنا.
- **الحجم:** 1000 أسرة تجيب دون 300 مللي ثانية (`npm run bench --prefix server`، والأرقام في تقرير B3)، بلا جداول مجمَّعة مسبقاً.

## 11. الاسم

- **ولي الأمر:** `full_name` وحده (كما في `Guardian`). الاسم الأول يُشتق للعرض فقط (`/r/:token` ورسائل واتساب) بأول كلمة مع مراعاة المركّبات مثل «عبد الله»، ولا يُخزَّن. **لا يُقسَّم الاسم الرباعي** في أي مكان. هذا يزيل خلل التقسيم المذكور في report-09 (هـ-4).
- **الطالب:** يبقى بأجزاء DEC-016 لأن المنصات الحكومية تطلبها منفصلة، و`full_name` عمود مولَّد لا يُكتب.

## 12. بنكك بالجنيه (DEC-034)

**تقييم:** هل يحمل الإيصال أكثر من سطر بنكك؟ لا: `checkBankakLines` في `mocks/ops/payments.ts:81-82` يرفض أي إيصال فيه سطر بنكك مع أي سطر آخر («تحويل بنكك يُستلم وحده»). فللإيصال رقم عملية واحد على الأكثر.

| البند | القرار |
| --- | --- |
| موضع الرقم | `payments.bankak_reference` (مطبَّعاً بـ`normalizeBankakRef`: أرقام لاتينية، بلا شرطات أو مسافات، أحرف كبيرة). |
| الفرادة | فهرس فريد جزئي `WHERE bankak_reference IS NOT NULL AND status <> 'cancelled'`. **الملغى يُفرج الرقم، والمسترد لا يُفرجه** (والمسودة تحجزه كما في `bankakRefTakenBy`). |
| بلا تكرار أعمدة | لا عمود `payment_cancelled` مكرّر، ولا استثناء في trigger ثبات `payment_lines`. الإلغاء يغيّر `payments.status` وحده، وهو ما يقرأه الفهرس. |
| السطر | `payment_lines.reference` يحمل الرقم نفسه للعرض والبحث، ويفرض trigger `payment_line_guard` تطابقهما. `foreign_currency='SDG'` و`foreign_amount_minor` و`foreign_rate` مجمَّدة، و`amount_minor` هو المعادل بعملة المدرسة. |
| الحساب والدرج | التوزيع على حساب الأسرة بالمعادل. حركة الصندوق بـ`method='bankak_sdg'`، فلا تُحسب في النقد. |
| «آخر سعر بنكك» | `school_settings.finance_policy->>'lastBankakRate'`، يُحدَّث في معاملة الدفعة نفسها (04-transactions §1). |

## 13. وضع الفرع الواحد (DEC-032)

- `branch_id` يبقى في كل الجداول والصلاحيات.
- حين يكون `count(*) FROM branches WHERE archived_at IS NULL AND status='active'` = 1، يحلّ الخادم الفرع تلقائياً لكل طلب لا يرسله (02-api §3). لا يتغير شيء في القاعدة.

## 14. فروق عن الـmock يجب أن يعرفها B2

| الموضوع | الـmock | القاعدة |
| --- | --- | --- |
| ترقيم الإيصال | فرع وحده | (فرع، عام) — §7 |
| تعديل مصروف | يعدّل حركة الصندوق في مكانها (`mocks/ops/cash.ts:225-230`) | الحركات تُلحق فقط، فالتعديل = حركة `expense_reversal` بقيمة القديمة في يومها + حركة `expense` جديدة. المجاميع لا تتغير. |
| خطوط المواعيد | مصفوفة داخل `PaymentSchedule` | جدول `payment_schedule_lines`، والعقد (`PaymentSchedule.lines`) كما هو |
| المرفق | `dataUrl` في الصف | ملف خارج القاعدة + `storage_key` |
| رمز التحقق | نصاً في `verificationToken` | مجزَّأً ومشتقاً (02-api §8) |

## 15. التحقق المنفَّذ

ما يلي تحقّق B0 كما جرى؛ اليوم المقفل فيه أُلغي بـDEC-050.

- **التنفيذ:** نُفِّذ `schema.sql` كاملاً على PostgreSQL 17.11 في عنقود مؤقت أُنشئ لذلك بـ`initdb` (منفذ 55432، داخل مجلد مؤقت، وحُذف بعدها)، دون المساس بخادم PostgreSQL المثبت. أنشأ 48 جدولاً بلا خطأ.
- **اختبار الثوابت:** نُفِّذ `schema-check.sql`، وجاءت النتائج كما صُممت، بعشرين رفضاً متوقعاً:
  - الاسم المولَّد؛
  - العدّاد؛
  - رفض سطر بنكك بلا جنيه أو برقم مختلف؛
  - رفض تكرار رقم بنكك، وثباته مع الاسترداد، وإفراجه بالإلغاء؛
  - رفض تعديل إيصال معتمد أو حذفه، وتجميد الملغى؛
  - رفض تعديل حركة صندوق أو حذفها؛
  - رفض النقد في اليوم المقفل وما قبله، مع قبول التحويل؛
  - القيد الحسابي للإقفال، وإعادة فتح مرة واحدة ثم قبول النقد في اليوم المُعاد فتحه؛
  - رفض `TRUNCATE`/`DELETE` لمستخدم التطبيق؛
  - رفض `TRUNCATE` للمالك؛
  - دافع واحد لكل طالب.
- **لم يُختبر هنا:** التزامن الفعلي بين معاملتين (يُختبر في B2 باتصالين متوازيين).

## 16. النسخ لمشروع المنصة لاحقاً

- يُنسخ المخطط بلا بيانات (DEC-018). لا شيء فيه يفترض أن المدرسة ستبقى واحدة إلا `school_settings.singleton` و`school_counters`، وكلاهما معزول في جدول.
- لا أبني لذلك الآن شيئاً: لا `school_id`، ولا RLS، ولا مخطط لكل مدرسة.
