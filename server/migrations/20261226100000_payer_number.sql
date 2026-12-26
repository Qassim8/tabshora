-- migrate:up
-- DEC-053: the number the school gives a paying guardian. It sits on the
-- family account (one per payer), numbered from a counter row like the
-- students' numbers, so it has no gaps. Accounts from before get theirs in the
-- order they were opened.
ALTER TABLE family_accounts ADD COLUMN payer_number text;

WITH numbered AS (
  SELECT id, row_number() OVER (ORDER BY created_at, id) AS n FROM family_accounts
)
UPDATE family_accounts f SET payer_number = 'P-' || CASE WHEN x.n < 100000 THEN lpad(x.n::text, 5, '0') ELSE x.n::text END
FROM numbered x WHERE x.id = f.id;

ALTER TABLE family_accounts
  ALTER COLUMN payer_number SET NOT NULL,
  ADD CONSTRAINT family_accounts_payer_number_key UNIQUE (payer_number);

ALTER TABLE school_counters DROP CONSTRAINT school_counters_name_check,
  ADD CONSTRAINT school_counters_name_check CHECK (name IN ('student_number', 'payer_number'));
INSERT INTO school_counters (name, last_value) SELECT 'payer_number', count(*) FROM family_accounts;

-- migrate:down
DELETE FROM school_counters WHERE name = 'payer_number';
ALTER TABLE school_counters DROP CONSTRAINT school_counters_name_check,
  ADD CONSTRAINT school_counters_name_check CHECK (name IN ('student_number'));
ALTER TABLE family_accounts DROP COLUMN payer_number;
