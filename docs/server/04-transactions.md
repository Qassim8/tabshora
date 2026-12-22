# 04 — المعاملات المالية

> جزء من DEC-038. لكل عملية: الجداول، والعزل والأقفال، والثوابت، والفشل والتكرار. السلوك المرجعي هو `src/mocks/ops` (مختبر)، والخادم يعيد تنفيذ التنسيق نفسه فوق PostgreSQL ويستدعي الدوال النقية في `src/shared` كما هي.

## 0. قواعد عامة لكل عملية

### 0.1 المعاملة والعزل

- **العزل:** `READ COMMITTED` (الافتراضي) مع أقفال صريحة. كل عملية = معاملة واحدة تبدأ بفحص `Idempotency-Key` (02-api §6) وتنتهي بكتابة `audit_logs` ثم حفظ الاستجابة.
- **لماذا لا `SERIALIZABLE`؟** كل مال الأسرة يمر عبر قفل صفّها (`family_accounts FOR UPDATE`)، وكل نقد الصندوق عبر صفّه، فتتسلسل العمليات المتعارضة فعلاً بلا كلفة إعادة المحاولة العامة. `SERIALIZABLE` يعطي الضمان نفسه هنا بإعادة محاولات أكثر ورسائل أقل وضوحاً.
- **القراءات المجمَّعة** (التقارير، تحصيل الشهر، كشف الحساب) تعمل بـ`REPEATABLE READ READ ONLY` لتكون لقطة متسقة.

### 0.2 ترتيب الأقفال (يمنع deadlock)

يُؤخذ دائماً بهذا الترتيب:
1. `family_accounts` (إن تعددت الأسر، مرتبة تصاعدياً بالمعرّف)؛
2. `cashboxes` (مرتبة كذلك)؛
3. `receipt_counters`.

**تسجيل الأسرة (B2-3ب):** يسبق الأقفال أعلاه قفلان خاصان بهذه العملية وحدها: (أ) قفل استشاري على هاتف ولي الأمر الجديد (`pg_advisory_xact_lock` على `hashtext('tabshora:guardian-phone:'||phone)`)، ثم (ب) عدّاد رقم الطالب، ثم (1) `family_accounts FOR UPDATE` عند أول رسوم. لا تأخذ عملية أخرى قفل الأسرة قبل عدّاد الطالب، فلا دورة. الرسوم والخصومات والمواعيد تُكتب كلها في المعاملة نفسها؛ وفشل الرسوم يتراجع معه ولي الأمر والأبناء والأرقام (`details.step = "fees"`).

**الـtrigger** `cash_movement_open_day` يأخذ `FOR SHARE` على الصندوق. لذلك تأخذ الخدمة قفل الصندوق صراحة في موضعه من الترتيب قبل أي إدراج، فلا يأتي قفل الـtrigger متأخراً عن قفل آخر. `closeDay` لا يقفل أسرة، فلا دورة بينه وبين الدفعات.

### 0.3 الفشل وإعادة المحاولة

- **أي استثناء** = `ROLLBACK` كامل: لا صفوف جزئية، ويعود رقم الإيصال إلى العدّاد، ويُمحى صف `idempotency_keys` فيمكن إعادة المحاولة بالمفتاح نفسه. هذا ما تختبره اليوم نقاط `faultPoint` في الـmock، وتصير في B2 اختبارات تكامل تُسقط الاتصال في منتصف المعاملة.
- **`40P01`/`40001`:** يُعاد تنفيذ المعاملة كلها تلقائياً حتى 3 مرات (02-api §4).

### 0.4 «اليوم»

`today(branch.timezone ?? school.timezone)` من `shared/dates.ts` يُحسب مرة في بداية المعاملة ويُمرَّر لكل الدوال (DEC-011). لا `current_date` في SQL.

### 0.5 الحساب في الدوال المشتركة

| الحساب | الدالة |
| --- | --- |
| التوزيع | `allocatePayment` (`shared/finance.ts:240`) |
| إعادة التوزيع | `planRebalance` (`:307`) |
| المتبقي | `balanceOfCharge` (`:85`) |
| حالة مواعيد الدفع | `scheduleStatus` (`:427`) |
| تغيير التقسيط | `rescheduleRemaining` (`:517`) |
| رسوم الابن الجديد | `addToComingLines` (`:560`) |
| الصندوق | `closeBlocker`، `reopenBlocker`، `cashDateBlocker`، `summarizeCashDay`، `closingFigures` (`shared/cashDay.ts`) |
| بنكك | `bankakEquivalentMinor`، `normalizeBankakRef` (`shared/bankak.ts`) |
| تحصيل الشهر | `monthDue`، `monthRow` (`shared/monthCollection.ts`) |

**المتوقع والمتأخر يبقيان دالتين نقيتين مشتركتين:**
- الخادم يجلب الصفوف بـSQL، ويستدعي الدالة، ولا يعيد كتابة القاعدة في SQL.
- `yearNetPaid` و`familyNetPaid` يعيشان اليوم في `mocks/ops/family.ts:200,467` ويقرآن `MockDb`. في B2-1 يُنقل منطقهما النقي إلى `shared/finance.ts` بتوقيع يأخذ صفوفاً (`charges`، `adjustments`، `allocations`، `payments`)، ويستدعيه الـmock والخادم معاً.

### 0.6 `settleFamily`

يُستدعى بعد كل ما يغيّر صافي الأسرة: خصم، إلغاء رسوم، إلغاء إيصال، استرداد، تعديل رسوم، نقل دافع، إعفاء انسحاب.
- يقرأ تحت قفل الأسرة: رسومها وصافيها، والإيصالات المعتمدة وما تحمله (`held` = المبلغ − المسترد)، والتوزيعات الحية.
- يستدعي `planRebalance`.
- يُدرج صفوف العكس (سالبة) ثم الجديدة (موجبة)، بسجل تدقيق واحد `finance.reallocate` أو `finance.credit_applied`.
- **يرفض الزائد:** إن ظهر `excessMinor > 0` و`refundPolicy = none` يرفع `validation`: «يصير المطلوب من ولي الأمر أقل مما دفعه؛ ألغِ إيصالاً أولاً» (`mocks/ops/family.ts:261-262`)، فتتراجع العملية كلها.

## 1. استلام دفعة (`POST /payments`، `approve=true` عادةً)

**الجداول:**

| العملية | الجداول |
| --- | --- |
| إدراج | `payments`، `payment_lines`، `payment_allocations`، `cash_movements` (حركة لكل سطر)، `audit_logs` (`payment.create` و`payment.approve`، و`payment.backdate` إن كان بتاريخ سابق) |
| تحديث | `receipt_counters`، و`school_settings.finance_policy` (`lastBankakRate`) |

**الأقفال:**
1. `family_accounts FOR UPDATE`؛
2. `cashboxes FOR SHARE` (`FOR UPDATE` لا يلزم، فالـtrigger يتولى اليوم المقفل)؛
3. صف `receipt_counters` (ضمنياً بالـ`UPDATE`)؛
4. `school_settings FOR UPDATE` عند تحديث سعر بنكك فقط. هذا قفل على صف واحد للمدرسة، قصير، في آخر المعاملة.

**الخطوات والثوابت** (بترتيب `createPayment`/`approvePayment` في `mocks/ops/payments.ts:108,285`):
1. **التكرار:** إن وُجد إيصال بـ`idempotency_key` نفسه وللأسرة نفسها أُعيد كما هو. لأسرة أخرى: `conflict` (`:120-128`). هذا قبل فحص التاريخ.
2. **التاريخ:**
   - `received_on ≤ today`، وإلا «لا يُسجَّل إيصال بتاريخ بعد اليوم» (`:117-118`).
   - إن كان قبل اليوم فيلزم `payments:backdate` (§4).
3. **الصندوق:** غير مؤرشف، ويقبل كل طريقة (`cashboxAccepts`)، والعملة مفعّلة للفرع.
4. **بنكك:** `checkBankakLines` (`:73-99`):
   - سطر بنكك وحده في الإيصال؛
   - `foreign.currency = SDG`، وسعر صالح، ورقم عملية؛
   - رقم غير محجوز.

   في القاعدة يُكتب الرقم المطبَّع في `payments.bankak_reference`، ويحرسه `payments_bankak_reference_idx`. سباق تسجيلين للرقم نفسه ينتهي بـ`23505` يصير رسالة «رقم عملية بنكك هذا مسجَّل…». السطر:
   - `amount_minor` = المعادل `bankakEquivalentMinor(foreign, rate)` بعملة المدرسة؛
   - و`foreign_*` مجمَّدة؛
   - و`reference` = الرقم نفسه (trigger التطابق).
5. **النقد:** إن وُجد سطر نقدي فـ`cashDateBlocker(received_on)` يعطي رسالة المستخدم (`:160-161`). الـtrigger حارس أخير.
6. **الخصم من الراتب** لأبناء الموظفين فقط (§4).
7. **العملة الأجنبية** (وحدة `multi_currency`): لقطة السعر في `payments.exchange_rate`.
8. **«آخر سعر بنكك»:** يُحدَّث في `finance_policy` (`:236`).
9. **الاعتماد:**
   - **الحالة:** `draft` فقط.
   - **التوزيع:** `planFor` ← `allocatePayment` على الرسوم المفتوحة (الافتتاحي ← الأقدم ← `FEE_KIND_ORDER`).
   - **لا زائد:** مع `refundPolicy = none` يُرفض المبلغ الأكبر من المتبقي: «المبلغ أكبر من المتبقي على ولي الأمر الآن؛ عدّل المبلغ» (`:302`). مع `manual`/`family_credit` يبقى الزائد غير موزَّع (رصيد).
   - **الرقم:** من `receipt_counters` على (الفرع، العام) (§4).
   - **الكتابة:**
     - صفوف `payment_allocations` الموجبة؛
     - حركة `cash_movements` لكل سطر (`kind='payment'`، `method` السطر، `occurred_on = received_on`). حركة بنكك `method='bankak_sdg'` فلا تدخل الدرج ولا يمسها قفل اليوم؛
     - `verification_token_hash`، والإصدار؛
     - `receipt` لقطة ثابتة من `buildReceiptSnapshot` (`mocks/ops/receipts.ts`): اسم الدافع والأبناء والمتبقي بعد الدفعة واسم المدرسة والفرع والشعار وقت الدفع. منها تُعاد الطباعة دائماً.
10. **الاستجابة:** `Payment` (والواجهة تطلب `ReceiptView` بعدها).

**التكرار:** المفتاح نفسه يعيد الدفعة نفسها بلا أي كتابة (القيد `payments.idempotency_key UNIQUE` يضمنه حتى لو انتهى صف `idempotency_keys`).

**الفشل:** أي رفض بعد حجز الرقم يتراجع به. لا ثغرة في التسلسل.

## 2. إلغاء إيصال (`POST /payments/:id/cancel`)

**الجداول:**
- `payments`: `status → cancelled` مع الحقول الثلاثة.
- `payment_allocations`: صف سالب لكل ما بقي حياً من كل توزيع.
- `cash_movements`: `payment_reversal` لكل حركة، بالـ`method` نفسه و`reverses_movement_id`، و**`occurred_on = today`**.
- `audit_logs`: `payment.cancel` أو `payment.cancel_after_closing`.
- ثم `settleFamily`.

**الأقفال:**
1. `family_accounts FOR UPDATE`؛
2. `cashboxes FOR SHARE`؛
3. `payments FOR UPDATE` على الإيصال.

**الثوابت** (`cancelPayment`، `mocks/ops/payments.ts:370`):
- **الحالة والسبب:**
  - `approved` فقط (المسودة تُلغى بلا حركات).
  - لا إلغاء لإيصال عليه أي استرداد (`:382`): «ألغِ الاسترداد…»، فالاسترداد قرار نهائي.
  - السبب إلزامي (`CancelPaymentInput`).
- **بعد الإقفال:** إن كان يوم الإيصال مقفلاً (`paymentDayClosed`، `:388`) فيلزم `payments:cancel_closed`، ويُكتب `payment.cancel_after_closing` (`:444`). أرقام اليوم المقفل لا تتغير لأن العكس بتاريخ اليوم.
- **إن كان اليوم الحالي نفسه مقفلاً** وفي الإيصال نقد: `TODAY_CLOSED_MESSAGE`، أي أعد فتح اليوم أولاً.
- **رقم بنكك:** الإلغاء يُفرجه تلقائياً (الفهرس الجزئي يرى `status`).
- **الرصيد:** `settleFamily` بعد العكس قد يرفض إن صار صافي الأسرة أقل من مدفوعها، وهذا لا يحدث بالإلغاء لأنه ينقص المدفوع.

**التكرار:** المفتاح نفسه يعيد النتيجة. بلا مفتاح، الطلب الثاني يجد `cancelled` فيعيد `conflict` «الإيصال ملغى من قبل».

## 3. استرداد (`POST /payments/:id/refunds`)

**الجداول:**
- `payment_refunds`؛
- `payment_allocations`: سالبة، عند الحاجة فقط؛
- `cash_movements`: `kind='refund'`، `direction='out'`، `occurred_on = today`؛
- `payments.status → refunded` عند الاسترداد الكامل؛
- `audit_logs`: `payment.refund`؛
- ثم `settleFamily`.

**الأقفال:** كالإلغاء.

**الثوابت** (`refundPayment`، `mocks/ops/payments.ts:462`):
- **السياسة والصلاحية:** `refundPolicy = manual` فقط (`:472-473`)، و`payments:refund` (`services/mock/finance.ts:1343`).
- **الحالة:** `approved` فقط.
- **المبلغ:** ≤ ما يحمله الإيصال الآن (المبلغ − ما استُرد) (`:479`).
- **الطريقة:** نقد إن كان في الإيصال سطر نقدي، وإلا طريقة أول سطر (`:488-489`). النقد يشترط أن يكون اليوم الحالي مفتوحاً.
- **ترتيب الاسترداد:** أولاً المال غير الموزَّع، ثم عكس التوزيعات من الأحدث إلى الأقدم (`:457` و`:505-509`). §4 يفصّله.
- **الحالة النهائية:** `refunded` عند اكتمال الاسترداد (`:551`). الاسترداد الجزئي يُبقي `approved`.
- **رقم بنكك:** **لا يُفرج** (الفهرس يستثني `cancelled` وحده).

## 4. قرارات البرومبت 6 المستخرجة من الكود

`docs/reports/report-06.md` غير موجود في المستودع، فهذه القرارات مستخرجة من الكود مع مواضعها، وهي ملزمة للخادم كما هي.

| القرار | السلوك | الموضع |
| --- | --- | --- |
| **ترتيب توزيع الاسترداد** | يُستهلك أولاً ما يحمله الإيصال ولم يُوزَّع على رسوم (الزائد المسموح مع `manual`). ما بقي يُؤخذ بعكس توزيعات الإيصال الحية **من الأحدث إلى الأقدم**، وما سبق أن عُكس جزئياً يُعكس بما بقي منه فقط. الأثر أن آخر ما غُطّي يعود متبقياً أولاً، والرسوم الأقدم تبقى مسددة. | `mocks/ops/payments.ts:457` (التعليق)، `:494-509` (`live` ثم `[...live].reverse()`) |
| **طريقة الاسترداد** | نقد إن كان في الإيصال نقد، وإلا طريقة أول سطر. تاريخه اليوم الحالي. | `:488-490` |
| **صلاحية الرجوع بتاريخ سابق** | تاريخ بعد اليوم مرفوض دائماً. تاريخ قبل اليوم (بمنطقة الفرع) يتطلب `payments:backdate` (المالك والمحاسب في الـseed)، ويُكتب `payment.backdate` بتاريخ اليوم في `before`. تكرار طلب محفوظ يُعفى من الفحص لأنه قد يصل بعد منتصف الليل. النقد بتاريخ سابق يبقى ممنوعاً في يوم مقفل. | الرفض `mocks/ops/payments.ts:117-118`؛ التدقيق `:246-252`؛ الصلاحية `services/mock/finance.ts:1308-1314`؛ عرض الحقل `canBackdate` `:1246` |
| **شروط الخصم من الراتب** | `payroll_deduction` مقبول فقط إن كانت `financePolicy.payrollDeductionForAll = true`، أو كان للأسرة خصم `staff_child` على رسوم حية. وإلا: «الخصم من الراتب لأبناء الموظفين فقط؛ اختر طريقة دفع أخرى». الطريقة غير نقدية فلا تدخل الدرج. | `mocks/ops/payments.ts:40-48` (`payrollDeductionAllowed`)، الفحص `:162-168` |
| **ترقيم الإيصال** | **كان في الكود:** عدّاد لكل فرع فقط، `RCPT-{رمز الفرع}-{6 أرقام}` (وُوئم في B2-1a). يُمنح عند الاعتماد ولا يُعاد استخدامه، ولا يتغير رمز الفرع بعد أول إيصال. **قرار B0 (بطلب المالك) ثم DEC-039:** العدّاد على **(الفرع، العام الدراسي)** والصيغة `RCPT-{رمز}-{سنتا العام مختصرتين}-{6 أرقام}`، مثل `RCPT-MAIN-2627-000001` (01-database §7). الفرق موثَّق، ويُوائَم الـmock في B2-1. | `mocks/ops/payments.ts:310-315`، `mocks/types.ts:106` (`paymentSequences`)، `mocks/ops/setup.ts:273` (قفل الرمز) |

## 5. إقفال اليوم (`POST /cash-closings`)

**الجداول:** إدراج `cash_day_closings` بلقطة `summary`، و`audit_logs` (`cash.close`).

**الأقفال:** `cashboxes FOR UPDATE`. هذا يمنع أي حركة نقدية للصندوق حتى نهاية المعاملة، لأن الـtrigger يأخذ `FOR SHARE` فينتظر. فالمتوقع المحسوب هو المتوقع المجمَّد.

**الثوابت** (`closeCashDay`، `mocks/ops/cash.ts:374`):
- **`closeBlocker`:**
  - التاريخ ≤ اليوم؛
  - غير مقفل؛
  - **الأيام بالترتيب**: لا يُقفل يوم وقبله يوم فيه نقد غير مقفل، والأيام بلا نقد تُتخطّى.
- **المتوقع:** `summarizeCashDay` من الحركات (الافتتاحي = المرحَّل من آخر إقفال حي). لا رصيد مخزَّن.
- **الأرقام:** `closingFigures`: الفرق = المعدود − المتوقع، والمرحَّل = المعدود − المسلَّم. الفرق يشترط ملاحظة. قيود CHECK تكرر هذه القواعد في القاعدة.
- **الفرادة:** صف حي واحد لكل (صندوق، تاريخ) بالفهرس الجزئي، فإقفالان متزامنان لليوم نفسه ينتهي ثانيهما بـ`23505` ← `conflict` «اليوم مقفل من قبل».

**التكرار:** بالمفتاح. بلا مفتاح ← `conflict`.

## 6. إعادة فتح اليوم (`POST /cash-closings/:id/reopen`)

**الجداول:** تحديث حقول إعادة الفتح الثلاثة في الصف، و`audit_logs` (`cash.reopen`).

**الأقفال:** `cashboxes FOR UPDATE`، ثم الصف.

**الثوابت** (`reopenCashDay`، `:434`؛ `reopenBlocker`):
- آخر يوم مقفل حي فقط، وبسبب، ومرة واحدة لكل صف. `cash_closings_guard` يرفض أي تعديل آخر أو ثانٍ.
- **الإقفال من جديد:** يكتب صفاً جديداً، والقديم يبقى سجلاً.
- **الصلاحية:** `cashboxes:close`.

## 7. المصروف وإلغاؤه

### إنشاء (`POST /expenses`)

- **الجداول:** `expenses`، و`cash_movements` (`kind='expense'`، `direction='out'`، بـ`method` المصروف)، و`audit_logs` (`expense.create`).
- **الأقفال:** `cashboxes FOR SHARE`.
- **الثوابت:**
  - التاريخ ≤ اليوم؛
  - التصنيف نشط؛
  - النقد في يوم مفتوح (`assertCashDateOpen`، `mocks/ops/cash.ts:136`، والـtrigger).

### تعديل (`PUT /expenses/:id`): **يختلف عن الـmock**

- **الـmock** وُوئم في B2-1a ليفعل الشيء نفسه (عكس + حركة جديدة، والحركة الحية = آخر حركة `expense` لم تُعكس، وقائمة اليوم تخفي الزوج). كان يعدّل في مكانها.
- **في القاعدة** الحركات تُلحق فقط، فالتعديل:
  1. `expense_reversal` يعكس الحركة الحية بقيمتها وطريقتها **في تاريخها القديم** (يوم مفتوح بالشرط نفسه)؛
  2. حركة `expense` جديدة بالقيم الجديدة في التاريخ الجديد؛
  3. تحديث صف `expenses`؛
  4. `audit_logs` (`expense.update`، قبل وبعد).
- **الأثر على الأرقام:** المتوقع ومجاميع الأيام المفتوحة هي نفسها بالطريقتين. الفرق أن «ما جرى اليوم» يعرض صف عكس.
- **العرض:** تخفي الواجهة زوج (`expense_reversal` + `expense` جديد) لمصروف غير ملغى، بعلامة `source_id` نفسه والمصروف `recorded`. يُضاف ذلك إلى `summarizeCashDay` في B3.
- **«الحركة الحية»** = آخر حركة `expense` للمصروف لم تُعكس (لا `liveMovementOf` بأول مطابقة).
- **الصلاحية:** `expenses:update` لمصروفاتك ويومه مفتوح، وإلا `conflict`: «أُقفل يوم هذا المصروف فلا يُعدَّل؛ يلغيه المحاسب ثم يُسجَّل من جديد».

### إلغاء (`POST /expenses/:id/cancel`)

- **الجداول:**
  - `cash_movements`: `expense_reversal` في يوم المصروف إن كان مفتوحاً، وإلا **اليوم الحالي**؛
  - تحديث `expenses`: `status`، `cancel_*`، `cancelled_on`؛
  - `audit_logs`: `expense.cancel` أو `expense.cancel_after_closing`.
- **الأقفال:** `cashboxes FOR SHARE`، و`expenses FOR UPDATE`.
- **الثوابت:**
  - المصروف `recorded`؛
  - السبب إلزامي؛
  - النقد في يوم مفتوح؛
  - بعد الإقفال أو لغير صاحبه يلزم `expenses:cancel` (`mocks/ops/cash.ts:247-291`).

## 8. تطبيق الرسوم

**المسارات:**
- `PUT /students/:id/fees` (`setStudentFees`)؛
- `POST /registrations` (`registerWithFees`)؛
- `POST /price-list/apply` (`applyPriceList`).

**الجداول:**
- `charges`: إدراج الجديد، وتحديث `amount_minor` للرسوم الحية المعدَّلة؛
- `charge_adjustments`: الخصومات المختارة والمقترحة المطبَّقة؛
- `payment_allocations`: عبر `settleFamily`؛
- `payment_schedules` و`payment_schedule_lines`: الافتراضي، أو `addToComingLines`، أو «تغيير التقسيط»؛
- `audit_logs`: `student.fees`، و`charge.adjust`، و`family.schedule`.

**التسجيل مع الرسوم** يضيف في المعاملة نفسها:
- `school_counters` (رقم الطالب)؛
- `students`؛
- `guardians` (الجديد)؛
- `student_guardians`؛
- `enrollments`؛
- `family_accounts`.

ولا رجوع جزئي: `stepOfSaveError` في الواجهة يعرف الخطوة من رسالة الخطأ.

**الأقفال:**
- **الأسرة موجودة:** `family_accounts FOR UPDATE`.
- **الأسرة جديدة:** `INSERT … ON CONFLICT (guardian_id) DO NOTHING` ثم `SELECT … FOR UPDATE`. هذا يحل سباق تسجيل ابنين لولي أمر جديد في اللحظة نفسها.
- **عدّاد رقم الطالب:** ضمني بالـ`UPDATE`.

**الثوابت:**
- **رسوم حية واحدة** لكل (طالب، بند، عام): `charges_one_fee_idx`. التعديل يغيّر المبلغ لا يضيف صفاً. بعد تغيير الدافع تُعدَّل نسخة أسرة الدافع الحالي (أحدثها)، لا رسوم الأسرة السابقة.
- **المبلغ الجديد** ≥ مجموع الخصومات عليه، وإلا «مبلغ «…» أقل من الخصومات المسجلة عليه» (`mocks/ops/family.ts:693`).
- **الخصم:** بدور في `discountGrantRoles` (`assertMayGrantDiscount`)، والسبب إلزامي. خصم الإخوة اقتراح لا يُطبَّق إلا باختيار.
- **رسوم الابن الجديد** تُضاف للمواعيد القادمة فقط (`addToComingLines`) فلا يختفي المتأخر. نقلها قرار صريح عبر «تغيير التقسيط».
- **`settleFamily`** يرفض ما يجعل المطلوب أقل من المدفوع مع `refundPolicy = none`.
- **مجموع خطوط المواعيد** ≤ صافي العام (`saveSchedule`، `:551-554`).

## 9. انسحاب الطالب ونقله

### النقل (`POST /students/:id/transfer`)

- **الجداول:** تحديث `enrollments` (القديم ← `transferred`، `end_date = date − 1`)، وإدراج تسجيل جديد، و`audit_logs` (`enrollment.transfer`).
- **الأقفال:** صف التسجيل النشط `FOR UPDATE`. الفهرس `enrollments_one_active_idx` يمنع تسجيلين نشطين لو تسابق نقلان.
- **الثوابت** (`transferStudent`، `mocks/ops/lifecycle.ts:201`):
  - داخل العام نفسه؛
  - شعبة أخرى لها سعة؛
  - التاريخ بعد بداية التسجيل الحالي و≤ اليوم.
- **المال:** **لا تغيير.** الرسوم على حساب الأسرة لا على الفرع. المعاينة `previewSettlement` (`settlementOf`، `:79`) للعرض فقط. ويتطلب الصلاحية في الفرعين.

### الانسحاب (`POST /students/:id/withdraw`)

- **الجداول:**
  - `enrollments` ← `withdrawn`؛
  - `students.status` ← `withdrawn`؛
  - مع `withdrawalPolicy = waive_unpaid` ولمن يملك الإعفاء: `charge_adjustments` (`withdrawal_waiver` = −المتبقي لكل رسوم حية للطالب في العام)، ثم `settleFamily` لكل (أسرة، عملة)؛
  - `audit_logs`: `enrollment.withdraw` و`charge.adjust`.
- **الأقفال:** كل الأسر المعنية `FOR UPDATE` بالترتيب (قد تكون أكثر من أسرة إن تغيّر الدافع خلال العام)، ثم التسجيل.
- **الثوابت:**
  - التاريخ بين بداية التسجيل واليوم.
  - مع `keep_full` يبقى المتبقي ديناً على الأسرة.
  - الإعفاء لا يمس المدفوع (`balanceOfCharge` يرمي `FinanceInvariantError` بدل القص عند الصفر).

## 10. تغيير الدافع (`POST /students/:id/payer-change`)

**الجداول:**
- `charge_adjustments`: `payer_transfer` = −المتبقي على كل رسوم غير مسددة في الأسرة القديمة؛
- `charges`: نسخة بالمتبقي في الأسرة الجديدة، بوصف «(منقول)»، و`moved_from_charge_id` = الأصل (فلا تصطدم بـ`charges_one_fee_idx`، ويصح تغيير الدافع ذهاباً وإياباً)؛
- `student_guardians`: `is_payer`؛
- `family_accounts`: إن كانت الأسرة جديدة؛
- `payment_allocations`: `settleFamily` للأسرة الجديدة (قد يستهلك رصيدها مع `family_credit`)؛
- `audit_logs`: `student.payer_change` بالمعرّفات قبل وبعد.

**الأقفال:**
- الأسرتان `FOR UPDATE` بترتيب المعرّف؛
- الأسرة الجديدة تُنشأ أولاً بـ`ON CONFLICT DO NOTHING` إن لم توجد.
- تغيير `is_payer` يحرسه `student_guardians_one_payer_idx`، فيُكتب بالترتيب: إلغاء القديم ثم تعيين الجديد في المعاملة نفسها.

**الثوابت** (`changePayer`، `mocks/ops/family.ts:858`):
- المدفوع يبقى في الأسرة القديمة كما هو، وينتقل المتبقي وحده.
- السبب إلزامي.
- تغيير إلى الدافع نفسه لا يفعل شيئاً.

## 11. تغيير التقسيط (`PUT /schedules`، أو `schedule: "redistribute"` في خطوة الرسوم)

**الجداول:**
- `payment_schedules`: إدراج أو تحديث `updated_at`؛
- `payment_schedule_lines`: حذف خطوط الجدول وإدراج الجديدة. مسموح، فهي خطة لا مال، والجدول خارج قائمة سحب `DELETE`؛
- `audit_logs`: `family.schedule` بالخطوط قبل وبعد كاملة. هي السجل الوحيد للخطة القديمة.

**الأقفال:** `family_accounts FOR UPDATE`. الصافي والمدفوع اللذان تُحسب عليهما الخطة يجب ألا يتغيرا أثناءها.

**الثوابت:**
- المجموع ≤ صافي العام.
- «تغيير التقسيط» يوزّع المتبقي فقط على المواعيد القادمة (`rescheduleRemaining`)، والمدفوع حتى اليوم يبقى على المواعيد التي غطّاها.
- **بلا جدول:** لا متأخرات، والفرق «غير مجدول» (DEC-026).

## 12. تسجيل تذكير (`POST /families/:id/reminders`)

**الجداول:** `audit_logs` فقط (`family.remind`، `after = { channel: "whatsapp" }`، فرع الأسرة الأول). يقرأه «آخر تذكير» عبر `audit_logs_remind_idx`.

**الأقفال:** لا شيء. إدراج واحد.

**الثوابت:**
- يُستدعى من الواجهة **بعد** فتح نافذة واتساب فعلاً. إن حُجبت النافذة لا يُرسل الطلب (DEC-036)، فالخادم لا يعرف ولا يحتاج أن يعرف.
- يلزم `fees:view` على الأسرة.

**التكرار:** المفتاح يولَّد لكل نقرة، فالنقر المزدوج يعيد `{ at }` نفسه ولا يكتب صفين.

## 13. ملخص الأقفال

| العملية | الأسرة | الصندوق | أخرى |
| --- | --- | --- | --- |
| استلام دفعة | UPDATE | SHARE | عدّاد الإيصال، و`school_settings` (بنكك) |
| إلغاء / استرداد | UPDATE | SHARE | الإيصال |
| إقفال / إعادة فتح | — | UPDATE | — |
| مصروف وإلغاؤه وتعديله | — | SHARE | المصروف |
| الرسوم والخصم والجدول | UPDATE | — | عدّاد الطالب (التسجيل) |
| الانسحاب / تغيير الدافع | UPDATE (أسرتان أو أكثر بالترتيب) | — | التسجيل، روابط ولي الأمر |
| النقل | — | — | التسجيل |
| التذكير | — | — | — |
