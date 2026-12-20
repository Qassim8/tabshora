-- migrate:up
-- B2-2: school settings, branch currencies and cashboxes, exchange rates and
-- the academic structure. Source of the design: docs/server/schema.sql.
-- `school_settings.enabled_modules` is NOT a column: the provider sets the
-- modules in ENABLED_MODULES (DEC-040).

-- Exactly one row (the school). Policies are jsonb validated by the shared
-- Zod schemas (FinancePolicy, MessageTemplates) on every write.
CREATE TABLE school_settings (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  singleton             boolean NOT NULL DEFAULT true UNIQUE CHECK (singleton),
  name                  text NOT NULL,
  logo_attachment_id    uuid,             -- FK added with attachments (B2-3)
  phone                 text CHECK (phone ~ '^\+[1-9][0-9]{6,14}$'),
  email                 citext,
  address               text,
  tax_number            text,
  commercial_register   text,
  receipt_footer        text,
  reference_currency    char(3) NOT NULL REFERENCES currencies(code),
  timezone              text NOT NULL DEFAULT 'Asia/Riyadh',
  default_country_code  text NOT NULL DEFAULT '966' CHECK (default_country_code ~ '^[1-9][0-9]{0,3}$'),
  country               char(2) NOT NULL DEFAULT 'SA' CHECK (country ~ '^[A-Z]{2}$'),
  finance_policy        jsonb NOT NULL,   -- incl. lastBankakRate (DEC-034)
  receipt_paper_size    text NOT NULL DEFAULT 'a4' CHECK (receipt_paper_size IN ('a4','thermal80')),
  message_templates     jsonb NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  created_by            uuid NOT NULL REFERENCES users(id),
  CONSTRAINT school_finance_policy_is_object CHECK (jsonb_typeof(finance_policy) = 'object'),
  CONSTRAINT school_templates_is_object CHECK (jsonb_typeof(message_templates) = 'object')
);

CREATE TABLE branch_currency_settings (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id         uuid NOT NULL REFERENCES branches(id),
  currency          char(3) NOT NULL REFERENCES currencies(code),
  accepts_payments  boolean NOT NULL DEFAULT true,
  accepts_expenses  boolean NOT NULL DEFAULT true,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid NOT NULL REFERENCES users(id),
  CONSTRAINT branch_currency_key UNIQUE (branch_id, currency)
);

-- 1 base = rate quote. Rows are never edited; a new rate is a new row.
CREATE TABLE exchange_rates (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  base_currency   char(3) NOT NULL REFERENCES currencies(code),
  quote_currency  char(3) NOT NULL REFERENCES currencies(code),
  rate            numeric(20,10) NOT NULL CHECK (rate > 0),
  effective_from  date NOT NULL,
  entered_by      uuid NOT NULL REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT exchange_rates_pair_check CHECK (base_currency <> quote_currency),
  CONSTRAINT exchange_rates_pair_day_key UNIQUE (base_currency, quote_currency, effective_from)
);

-- Every branch gets a main cashbox at creation (the cash module adds more).
CREATE TABLE cashboxes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id   uuid NOT NULL REFERENCES branches(id),
  name        text NOT NULL,
  currency    char(3) NOT NULL REFERENCES currencies(code),
  methods     text[] NOT NULL CHECK (cardinality(methods) >= 1 AND methods <@ ARRAY[
                'cash','bank_transfer','card','cheque','payroll_deduction','bankak_sdg']::text[]),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid NOT NULL REFERENCES users(id),
  archived_at timestamptz
);
CREATE INDEX cashboxes_branch_idx ON cashboxes (branch_id);

CREATE TABLE academic_years (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  start_date  date NOT NULL,
  end_date    date NOT NULL,
  is_current  boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid NOT NULL REFERENCES users(id),
  archived_at timestamptz,
  CONSTRAINT academic_years_dates_check CHECK (start_date < end_date)
);
CREATE UNIQUE INDEX academic_years_one_current_idx ON academic_years (is_current) WHERE is_current;

CREATE TABLE terms (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  academic_year_id  uuid NOT NULL REFERENCES academic_years(id),
  name              text NOT NULL,
  "order"           smallint NOT NULL CHECK ("order" >= 1),
  start_date        date NOT NULL,
  end_date          date NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid NOT NULL REFERENCES users(id),
  CONSTRAINT terms_dates_check CHECK (start_date <= end_date),
  CONSTRAINT terms_year_order_key UNIQUE (academic_year_id, "order")
);

CREATE TABLE stages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  "order"     smallint NOT NULL CHECK ("order" >= 1),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid NOT NULL REFERENCES users(id),
  archived_at timestamptz
);

CREATE TABLE grades (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stage_id    uuid NOT NULL REFERENCES stages(id),
  name        text NOT NULL,
  "order"     smallint NOT NULL CHECK ("order" >= 1),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid NOT NULL REFERENCES users(id),
  archived_at timestamptz
);
CREATE INDEX grades_stage_idx ON grades (stage_id);

CREATE TABLE sections (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id             uuid NOT NULL REFERENCES branches(id),
  academic_year_id      uuid NOT NULL REFERENCES academic_years(id),
  grade_id              uuid NOT NULL REFERENCES grades(id),
  name                  text NOT NULL,
  capacity              integer CHECK (capacity > 0 AND capacity <= 500),
  gender                text NOT NULL CHECK (gender IN ('mixed','boys','girls')),
  homeroom_employee_id  uuid,             -- staff module deferred
  room                  text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  created_by            uuid NOT NULL REFERENCES users(id),
  archived_at           timestamptz
);
CREATE UNIQUE INDEX sections_name_live_idx
  ON sections (branch_id, academic_year_id, grade_id, name) WHERE archived_at IS NULL;
CREATE INDEX sections_year_branch_idx ON sections (academic_year_id, branch_id);

-- The currencies a school can pick (reference data; the school's own currency
-- is chosen at install time with `create-school`).
INSERT INTO currencies (code, name_ar, symbol, decimals, is_active) VALUES
  ('SAR', 'ريال سعودي', 'ر.س', 2, true),
  ('USD', 'دولار أمريكي', '$', 2, true),
  ('AED', 'درهم إماراتي', 'د.إ', 2, true),
  ('SDG', 'جنيه سوداني', 'ج.س', 2, true),
  ('EGP', 'جنيه مصري', 'ج.م', 2, true),
  ('QAR', 'ريال قطري', 'ر.ق', 2, true),
  ('KWD', 'دينار كويتي', 'د.ك', 3, true),
  ('EUR', 'يورو', '€', 2, true);

-- migrate:down
DELETE FROM currencies WHERE code IN ('SAR','USD','AED','SDG','EGP','QAR','KWD','EUR');
DROP TABLE sections;
DROP TABLE grades;
DROP TABLE stages;
DROP TABLE terms;
DROP TABLE academic_years;
DROP TABLE cashboxes;
DROP TABLE exchange_rates;
DROP TABLE branch_currency_settings;
DROP TABLE school_settings;
