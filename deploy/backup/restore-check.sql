-- The rules that the database itself keeps, looked at on a restored copy: one
-- `ok|…` or `BAD|…` line each. Read only. (docs/server/schema-check.sql tests
-- the same rules by writing, on an empty database; it cannot run on real data.)

-- Receipt numbers have no gap and none is missing: the counter of each branch
-- and year equals the number of receipts and the highest number.
SELECT CASE WHEN count(*) = 0 THEN 'ok' ELSE 'BAD' END, 'receipt counters that do not match the receipts: ' || count(*)
  FROM (SELECT c.last_value, count(p.id) AS n, coalesce(max(p.sequence_no), 0) AS top
          FROM receipt_counters c
          LEFT JOIN payments p ON p.branch_id = c.branch_id AND p.academic_year_id = c.academic_year_id
                              AND p.sequence_no IS NOT NULL
         GROUP BY c.branch_id, c.academic_year_id, c.last_value) x
 WHERE last_value <> n OR last_value <> top;

-- An approved receipt keeps its printed copy and the hash of its code.
SELECT CASE WHEN count(*) = 0 THEN 'ok' ELSE 'BAD' END, 'receipts without a copy or a code: ' || count(*)
  FROM payments WHERE status <> 'draft' AND (receipt IS NULL OR verification_token_hash IS NULL);

-- The triggers that make money and the audit log unchangeable are there and on.
SELECT CASE WHEN count(*) = 0 THEN 'ok' ELSE 'BAD' END, 'append-only tables without an active trigger: ' || count(*)
  FROM unnest(ARRAY['audit_logs','cash_movements','payment_allocations','payment_lines','payment_refunds','charge_adjustments']) t
 WHERE NOT EXISTS (SELECT 1 FROM pg_trigger g
                    WHERE g.tgrelid = to_regclass(t) AND NOT g.tgisinternal AND g.tgenabled = 'O'
                      AND g.tgtype & 2 = 2 AND g.tgtype & 24 = 24);  -- BEFORE, UPDATE and DELETE

-- And the server's role still may not delete from them.
SELECT CASE WHEN count(*) = 0 THEN 'ok' ELSE 'BAD' END, 'tables that tabshora_app may delete from but must not: ' || count(*)
  FROM unnest(ARRAY['audit_logs','auth_events','payments','payment_lines','payment_allocations','payment_refunds','cash_movements','charges','charge_adjustments']) t
 WHERE has_table_privilege('tabshora_app', t, 'DELETE') OR has_table_privilege('tabshora_app', t, 'TRUNCATE');

SELECT CASE WHEN count(*) = 0 THEN 'ok' ELSE 'BAD' END, 'constraints that were never validated: ' || count(*)
  FROM pg_constraint WHERE NOT convalidated;
