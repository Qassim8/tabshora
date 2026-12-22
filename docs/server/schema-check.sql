\set VERBOSITY terse
-- ids: u=...01 branch=...b1 year=...a1 guardian=...c1 family=...f1 box=...d1
BEGIN;
SET CONSTRAINTS ALL DEFERRED;
INSERT INTO users (id, full_name, email, created_by, password_hash)
VALUES ('00000000-0000-0000-0000-000000000001','مالك المدرسة','owner@x.test','00000000-0000-0000-0000-000000000001','x');
COMMIT;
INSERT INTO currencies VALUES ('SAR','ريال','ر.س',2,true),('SDG','جنيه','ج.س',2,true);
INSERT INTO branches (id, code, name, gender_policy, created_by)
VALUES ('00000000-0000-0000-0000-0000000000b1','MAIN','الرئيسي','mixed','00000000-0000-0000-0000-000000000001');
INSERT INTO academic_years (id,name,start_date,end_date,is_current,created_by)
VALUES ('00000000-0000-0000-0000-0000000000a1','2026–2027','2026-08-01','2027-06-30',true,'00000000-0000-0000-0000-000000000001');
INSERT INTO guardians (id, full_name, phone, created_by)
VALUES ('00000000-0000-0000-0000-0000000000c1','عبدالله بشير بابكر الطيب','+966556703888','00000000-0000-0000-0000-000000000001');
INSERT INTO family_accounts (id, guardian_id, created_by)
VALUES ('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-000000000001');
INSERT INTO cashboxes (id, branch_id, name, currency, methods, created_by)
VALUES ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000b1','الصندوق الرئيسي','SAR',
        ARRAY['cash','bank_transfer','bankak_sdg'],'00000000-0000-0000-0000-000000000001');
INSERT INTO receipt_counters VALUES ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a1',0);

\echo '--- T1 generated full_name (DEC-016)'
INSERT INTO students (student_number, first_name, father_name, grandfather_name, family_name, gender, birth_date, created_by)
VALUES ('S-00001',' سلمى','عبدالله',NULL,'بابكر','female','2018-02-09','00000000-0000-0000-0000-000000000001')
RETURNING full_name;

\echo '--- T2 gap-free receipt counter (branch, year)'
UPDATE receipt_counters SET last_value = last_value + 1
 WHERE branch_id='00000000-0000-0000-0000-0000000000b1' AND academic_year_id='00000000-0000-0000-0000-0000000000a1'
RETURNING last_value;

\echo '--- T3 Bankak payment #1 (draft) with BK123'
INSERT INTO payments (id, branch_id, academic_year_id, family_account_id, cashbox_id, currency, received_on, idempotency_key, bankak_reference, created_by)
VALUES ('00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a1',
        '00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000d1','SAR','2026-12-20',gen_random_uuid(),'BK123',
        '00000000-0000-0000-0000-000000000001');
\echo '--- T3a Bankak line with another number -> must FAIL'
INSERT INTO payment_lines (payment_id, method, currency, amount_minor, reference, foreign_currency, foreign_amount_minor, foreign_rate, created_by)
VALUES ('00000000-0000-0000-0000-0000000000e1','bankak_sdg','SAR',1326000,'BK999','SDG',808860000,610,'00000000-0000-0000-0000-000000000001');
\echo '--- T3b Bankak line with the same number -> ok'
INSERT INTO payment_lines (payment_id, method, currency, amount_minor, reference, foreign_currency, foreign_amount_minor, foreign_rate, created_by)
VALUES ('00000000-0000-0000-0000-0000000000e1','bankak_sdg','SAR',1326000,'BK123','SDG',808860000,610,'00000000-0000-0000-0000-000000000001');
\echo '--- T3c Bankak line without pounds -> must FAIL'
INSERT INTO payment_lines (payment_id, method, currency, amount_minor, reference, created_by)
VALUES ('00000000-0000-0000-0000-0000000000e1','bankak_sdg','SAR',100,'BK123','00000000-0000-0000-0000-000000000001');
\echo '--- T4 second payment with BK123 -> must FAIL (unique)'
INSERT INTO payments (id, branch_id, academic_year_id, family_account_id, cashbox_id, currency, received_on, idempotency_key, bankak_reference, created_by)
VALUES ('00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a1',
        '00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000d1','SAR','2026-12-20',gen_random_uuid(),'BK123',
        '00000000-0000-0000-0000-000000000001');
\echo '--- T5 approve #1, then try to change its amount-bearing columns -> must FAIL'
UPDATE payments SET status='approved', number='RCPT-MAIN-2627-000001', sequence_no=1, receipt='{}'::jsonb,
       verification_token_hash=sha256('t1'), verification_key_version=1, approved_by='00000000-0000-0000-0000-000000000001', approved_at=now()
 WHERE id='00000000-0000-0000-0000-0000000000e1';
UPDATE payments SET received_on='2026-12-01' WHERE id='00000000-0000-0000-0000-0000000000e1';
UPDATE payments SET receipt='{"x":1}' WHERE id='00000000-0000-0000-0000-0000000000e1';
DELETE FROM payments WHERE id='00000000-0000-0000-0000-0000000000e1';
\echo '--- T6 refunded keeps the number taken'
UPDATE payments SET status='refunded' WHERE id='00000000-0000-0000-0000-0000000000e1';
INSERT INTO payments (id, branch_id, academic_year_id, family_account_id, cashbox_id, currency, received_on, idempotency_key, bankak_reference, created_by)
VALUES ('00000000-0000-0000-0000-0000000000e3','00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a1',
        '00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000d1','SAR','2026-12-20',gen_random_uuid(),'BK123',
        '00000000-0000-0000-0000-000000000001');
\echo '--- T7 a cancelled receipt frees the number'
INSERT INTO payments (id, branch_id, academic_year_id, family_account_id, cashbox_id, currency, received_on, idempotency_key, bankak_reference, created_by)
VALUES ('00000000-0000-0000-0000-0000000000e4','00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a1',
        '00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000d1','SAR','2026-12-20',gen_random_uuid(),'BK777',
        '00000000-0000-0000-0000-000000000001');
UPDATE payments SET status='cancelled', cancel_reason='خطأ في المبلغ', cancelled_by='00000000-0000-0000-0000-000000000001', cancelled_at=now()
 WHERE id='00000000-0000-0000-0000-0000000000e4';
INSERT INTO payments (id, branch_id, academic_year_id, family_account_id, cashbox_id, currency, received_on, idempotency_key, bankak_reference, created_by)
VALUES ('00000000-0000-0000-0000-0000000000e5','00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a1',
        '00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000d1','SAR','2026-12-20',gen_random_uuid(),'BK777',
        '00000000-0000-0000-0000-000000000001')
RETURNING 'BK777 reused after cancel' AS ok;
\echo '--- T7b cancelled is frozen -> must FAIL'
UPDATE payments SET status='approved' WHERE id='00000000-0000-0000-0000-0000000000e4';

\echo '--- T8 cash ledger is append-only -> UPDATE and DELETE must FAIL'
INSERT INTO cash_movements (id, cashbox_id, branch_id, direction, kind, method, amount_minor, currency, source_type, source_id, occurred_on, created_by)
VALUES ('00000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000b1','in','payment','cash',50000,'SAR','payment',
        '00000000-0000-0000-0000-0000000000e1','2026-12-18','00000000-0000-0000-0000-000000000001');
UPDATE cash_movements SET amount_minor=1 WHERE id='00000000-0000-0000-0000-000000000101';
DELETE FROM cash_movements WHERE id='00000000-0000-0000-0000-000000000101';

\echo '--- T9 close 2026-12-18, then cash dated 18th or 17th must FAIL; a transfer dated 17th is fine; 19th is fine'
INSERT INTO cash_day_closings (id, cashbox_id, branch_id, date, currency, opening_minor, expected_minor, counted_minor, difference_minor, handed_over_minor, carried_minor, summary, closed_by)
VALUES ('00000000-0000-0000-0000-000000000201','00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000b1','2026-12-18','SAR',0,50000,50000,0,0,50000,'{}','00000000-0000-0000-0000-000000000001');
INSERT INTO cash_movements (cashbox_id, branch_id, direction, kind, method, amount_minor, currency, source_type, occurred_on, created_by)
VALUES ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000b1','in','payment','cash',100,'SAR','payment','2026-12-18','00000000-0000-0000-0000-000000000001');
INSERT INTO cash_movements (cashbox_id, branch_id, direction, kind, method, amount_minor, currency, source_type, occurred_on, created_by)
VALUES ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000b1','in','payment','cash',100,'SAR','payment','2026-12-17','00000000-0000-0000-0000-000000000001');
INSERT INTO cash_movements (cashbox_id, branch_id, direction, kind, method, amount_minor, currency, source_type, occurred_on, created_by)
VALUES ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000b1','in','payment','bankak_sdg',100,'SAR','payment','2026-12-17','00000000-0000-0000-0000-000000000001')
RETURNING 'non-cash on a closed day accepted' AS ok;
INSERT INTO cash_movements (cashbox_id, branch_id, direction, kind, method, amount_minor, currency, source_type, occurred_on, created_by)
VALUES ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000b1','in','payment','cash',100,'SAR','payment','2026-12-19','00000000-0000-0000-0000-000000000001')
RETURNING 'cash on an open day accepted' AS ok;

\echo '--- T10 closing: math check must FAIL; summary edit must FAIL; reopen once ok, twice FAIL'
INSERT INTO cash_day_closings (cashbox_id, branch_id, date, currency, opening_minor, expected_minor, counted_minor, difference_minor, handed_over_minor, carried_minor, summary, closed_by)
VALUES ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000b1','2026-12-19','SAR',0,100,90,0,0,90,'{}','00000000-0000-0000-0000-000000000001');
UPDATE cash_day_closings SET counted_minor=1 WHERE id='00000000-0000-0000-0000-000000000201';
UPDATE cash_day_closings SET reopened_by='00000000-0000-0000-0000-000000000001', reopened_at=now(), reopen_reason='خطأ في العد'
 WHERE id='00000000-0000-0000-0000-000000000201' RETURNING 'reopened' AS ok;
UPDATE cash_day_closings SET reopen_reason='مرة ثانية' WHERE id='00000000-0000-0000-0000-000000000201';
INSERT INTO cash_movements (cashbox_id, branch_id, direction, kind, method, amount_minor, currency, source_type, occurred_on, created_by)
VALUES ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000b1','in','payment','cash',100,'SAR','payment','2026-12-18','00000000-0000-0000-0000-000000000001')
RETURNING 'cash on the reopened day accepted' AS ok;

\echo '--- T10b a cancelled discount: a wrong amount and a second reversal must FAIL'
INSERT INTO charges (id, family_account_id, academic_year_id, branch_id, kind, description, amount_minor, currency, charged_on, created_by)
VALUES ('00000000-0000-0000-0000-000000000300','00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b1',
        'opening_balance','رصيد سابق',1000,'SAR','2026-12-19','00000000-0000-0000-0000-000000000001');
INSERT INTO charge_adjustments (id, charge_id, kind, amount_minor, reason, created_by)
VALUES ('00000000-0000-0000-0000-000000000301','00000000-0000-0000-0000-000000000300','manual',-100,'خصم','00000000-0000-0000-0000-000000000001');
INSERT INTO charge_adjustments (charge_id, kind, amount_minor, reason, reverses_adjustment_id, created_by)
SELECT charge_id, 'manual', 90, 'إلغاء', id, created_by FROM charge_adjustments WHERE id = '00000000-0000-0000-0000-000000000301';
INSERT INTO charge_adjustments (charge_id, kind, amount_minor, reason, reverses_adjustment_id, created_by)
SELECT charge_id, 'manual', 100, 'إلغاء', id, created_by FROM charge_adjustments WHERE id = '00000000-0000-0000-0000-000000000301'
RETURNING 'discount cancelled' AS ok;
INSERT INTO charge_adjustments (charge_id, kind, amount_minor, reason, reverses_adjustment_id, created_by)
SELECT charge_id, 'manual', 100, 'إلغاء', id, created_by FROM charge_adjustments WHERE id = '00000000-0000-0000-0000-000000000301';

\echo '--- T11 the app role: TRUNCATE and DELETE on money tables must FAIL'
SET ROLE tabshora_app;
TRUNCATE cash_movements;
TRUNCATE payments CASCADE;
DELETE FROM charges;
DELETE FROM audit_logs;
SELECT count(*) AS app_can_read_payments FROM payments;
RESET ROLE;

\echo '--- T12 one payer per student'
INSERT INTO student_guardians (student_id, guardian_id, relation, is_payer, created_by)
SELECT id, '00000000-0000-0000-0000-0000000000c1', 'father', true, '00000000-0000-0000-0000-000000000001' FROM students LIMIT 1;
INSERT INTO guardians (id, full_name, phone, created_by)
VALUES ('00000000-0000-0000-0000-0000000000c2','آمنة محمد','+966500000001','00000000-0000-0000-0000-000000000001');
INSERT INTO student_guardians (student_id, guardian_id, relation, is_payer, created_by)
SELECT id, '00000000-0000-0000-0000-0000000000c2', 'mother', true, '00000000-0000-0000-0000-000000000001' FROM students LIMIT 1;
