-- migrate:up
-- B3-2: expenses and their categories. The cash ledger and the closings came
-- with B3-1. Source of the design: docs/server/schema.sql §8, §10 and §11.

CREATE TABLE expense_categories (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 40),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid NOT NULL REFERENCES users(id),
  archived_at timestamptz
);
CREATE UNIQUE INDEX expense_categories_name_idx ON expense_categories (lower(btrim(name)));

CREATE TABLE expenses (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id      uuid NOT NULL REFERENCES branches(id),
  cashbox_id     uuid NOT NULL REFERENCES cashboxes(id),
  category_id    uuid NOT NULL REFERENCES expense_categories(id),
  date           date NOT NULL,
  amount_minor   bigint NOT NULL CHECK (amount_minor > 0),
  currency       char(3) NOT NULL REFERENCES currencies(code),
  method         text NOT NULL CHECK (method IN ('cash','bank_transfer')),
  description    text NOT NULL CHECK (length(btrim(description)) BETWEEN 3 AND 200),
  status         text NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded','cancelled')),
  cancel_reason  text,
  cancelled_by   uuid REFERENCES users(id),
  cancelled_at   timestamptz,
  cancelled_on   date,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  created_by     uuid NOT NULL REFERENCES users(id),
  CONSTRAINT expenses_cancel_shape CHECK (
    (status = 'cancelled') = (cancelled_at IS NOT NULL AND cancelled_on IS NOT NULL AND cancel_reason IS NOT NULL))
);
CREATE INDEX expenses_branch_date_idx ON expenses (branch_id, date DESC);
CREATE INDEX expenses_category_idx ON expenses (category_id);

-- Money goes back once: a movement has one reversal at most.
CREATE UNIQUE INDEX cash_movements_reverses_idx ON cash_movements (reverses_movement_id) WHERE reverses_movement_id IS NOT NULL;

CREATE TRIGGER expense_categories_touch BEFORE UPDATE ON expense_categories
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER expenses_touch BEFORE UPDATE ON expenses
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER expenses_no_truncate BEFORE TRUNCATE ON expenses
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
REVOKE DELETE, TRUNCATE ON expenses FROM tabshora_app;

-- A school set up before this migration gets the default categories a new one
-- starts with (DEFAULT_EXPENSE_CATEGORIES; `admin create-school` writes them).
INSERT INTO expense_categories (name, created_by)
SELECT n, '00000000-0000-0000-0000-000000000000'
  FROM unnest(ARRAY['فواتير وخدمات','إيجار','مواد تموينية','صيانة','قرطاسية','رواتب']) AS n
 WHERE EXISTS (SELECT 1 FROM school_settings);

-- migrate:down
DROP INDEX cash_movements_reverses_idx;
DROP TABLE expenses;
DROP TABLE expense_categories;
