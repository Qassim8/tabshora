-- What a restore must bring back, as `name|value` lines that `diff` compares:
-- everything written up to :until. Run on production and on the restored copy
-- with the same moment. Rows are only counted and summed; no names, no phones.
--   sudo -u postgres psql -XAtq -d tabshora -v ON_ERROR_STOP=1 \
--     -v until='2027-01-03 01:00:00+03' -f restore-counts.sql
-- Choose a moment when nobody worked: a transaction open at that very moment
-- is on production but, rightly, not in the restored copy.

SELECT 'migration', max(version) FROM schema_migrations;

SELECT 'students', count(*) FROM students WHERE created_at <= :'until';
SELECT 'guardians', count(*) FROM guardians WHERE created_at <= :'until';
SELECT 'enrollments', count(*) FROM enrollments WHERE created_at <= :'until';
SELECT 'attachments', count(*) FROM attachments WHERE created_at <= :'until';
SELECT 'audit_logs', count(*) FROM audit_logs WHERE at <= :'until';

SELECT 'charges ' || currency, count(*) || ' rows, ' || sum(amount_minor)
  FROM charges WHERE created_at <= :'until' GROUP BY currency ORDER BY currency;
SELECT 'cash_movements ' || currency || ' ' || direction, count(*) || ' rows, ' || sum(amount_minor)
  FROM cash_movements WHERE created_at <= :'until' GROUP BY currency, direction ORDER BY currency, direction;

-- The last receipt of each branch and school year.
SELECT 'last receipt ' || b.code || ' ' || y.name,
       (array_agg(p.number ORDER BY p.sequence_no DESC))[1] || ', ' || count(*) || ' receipts'
  FROM payments p
  JOIN branches b ON b.id = p.branch_id
  JOIN academic_years y ON y.id = p.academic_year_id
 WHERE p.approved_at <= :'until'
 GROUP BY b.code, y.name ORDER BY b.code, y.name;
