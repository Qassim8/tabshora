-- =====================================================================
-- Tabshora (طبشورة): PostgreSQL 17 schema draft (B0, DEC-038)
-- One school with one or more branches (DEC-018: no school_id).
-- Money: bigint minor units + ISO 4217 code (DEC-009). Ids: uuid (v7 from
-- the app, gen_random_uuid() as the default for hand-written SQL).
-- Enumerations: text + named CHECK (see 01-database.md §3).
-- This file is a draft; B1 splits it into dbmate migrations.
-- =====================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS citext;

-- ---------------------------------------------------------------------
-- 0. Helpers
-- ---------------------------------------------------------------------

-- Raised by every immutability trigger; the server maps it to `conflict`.
CREATE FUNCTION forbid_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'table % is append-only (% refused)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'P0001', HINT = 'tabshora:immutable';
END $$;

CREATE FUNCTION touch_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------
-- 1. Users and access (users first: every table has created_by)
-- ---------------------------------------------------------------------

CREATE TABLE users (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name             text NOT NULL CHECK (length(btrim(full_name)) >= 2),
  email                 citext NOT NULL,
  phone                 text CHECK (phone ~ '^\+[1-9][0-9]{6,14}$'),
  employee_id           uuid,             -- staff module deferred: no FK yet
  is_active             boolean NOT NULL DEFAULT true,
  password_hash         text,             -- argon2id PHC string
  must_change_password  boolean NOT NULL DEFAULT true,
  password_changed_at   timestamptz,
  failed_login_count    integer NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0),
  locked_until          timestamptz,
  last_login_at         timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  created_by            uuid NOT NULL,
  CONSTRAINT users_email_key UNIQUE (email)
);
ALTER TABLE users ADD CONSTRAINT users_created_by_fkey
  FOREIGN KEY (created_by) REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE roles (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key         text NOT NULL UNIQUE CHECK (key ~ '^[a-z_]+$'),
  name        text NOT NULL,
  is_system   boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid NOT NULL REFERENCES users(id)
);

CREATE TABLE permissions (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role_id   uuid NOT NULL REFERENCES roles(id),
  resource  text NOT NULL CONSTRAINT permissions_resource_check CHECK (resource IN (
    'school_settings','branches','academic','students','student_sensitive',
    'student_identity','external_platform','guardians','enrollments','fees',
    'finance_settings','payments','cashboxes','expenses','expense_categories',
    'canteen','attendance','transport','employees','payroll','reports','oversight',
    'users','audit_log')),
  action    text NOT NULL CONSTRAINT permissions_action_check CHECK (action IN (
    'view','create','update','approve','cancel','export','backdate','refund',
    'cancel_closed')),
  CONSTRAINT permissions_role_resource_action_key UNIQUE (role_id, resource, action)
);

-- ---------------------------------------------------------------------
-- 2. School, branches, currencies
-- ---------------------------------------------------------------------

CREATE TABLE currencies (
  code       char(3) PRIMARY KEY CHECK (code ~ '^[A-Z]{3}$'),
  name_ar    text NOT NULL,
  symbol     text NOT NULL,
  decimals   smallint NOT NULL CHECK (decimals BETWEEN 0 AND 4),
  is_active  boolean NOT NULL DEFAULT true
);

-- Exactly one row (the school). Policies are jsonb validated by the shared
-- Zod schemas (FinancePolicy, MessageTemplates) on every write.
CREATE TABLE school_settings (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  singleton             boolean NOT NULL DEFAULT true UNIQUE CHECK (singleton),
  name                  text NOT NULL,
  logo_attachment_id    uuid,             -- FK added after attachments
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
  enabled_modules       text[] NOT NULL,  -- provider-controlled (DEC-019)
  finance_policy        jsonb NOT NULL,   -- incl. lastBankakRate (DEC-034)
  receipt_paper_size    text NOT NULL DEFAULT 'a4' CHECK (receipt_paper_size IN ('a4','thermal80')),
  message_templates     jsonb NOT NULL,
  attendance_policy     jsonb,            -- DEC-052; NULL = the defaults of the shared schema
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  created_by            uuid NOT NULL REFERENCES users(id),
  CONSTRAINT school_finance_policy_is_object CHECK (jsonb_typeof(finance_policy) = 'object'),
  CONSTRAINT school_templates_is_object CHECK (jsonb_typeof(message_templates) = 'object'),
  CONSTRAINT school_attendance_policy_is_object CHECK (jsonb_typeof(attendance_policy) = 'object')
);

CREATE TABLE branches (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code                  text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{2,6}$'),
  name                  text NOT NULL,
  address               text,
  phone                 text CHECK (phone ~ '^\+[1-9][0-9]{6,14}$'),
  manager_employee_id   uuid,             -- staff module deferred
  status                text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  gender_policy         text NOT NULL CHECK (gender_policy IN ('mixed','boys','girls','separated')),
  operating_currency    char(3) REFERENCES currencies(code),  -- null = school's
  timezone              text,             -- null = school's
  default_country_code  text CHECK (default_country_code ~ '^[1-9][0-9]{0,3}$'),
  country               char(2) CHECK (country ~ '^[A-Z]{2}$'),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  created_by            uuid NOT NULL REFERENCES users(id),
  archived_at           timestamptz
);
-- Single-branch mode (DEC-032) = exactly one row matching this index.
CREATE INDEX branches_live_idx ON branches (id) WHERE archived_at IS NULL AND status = 'active';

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

-- One row per (user, role, scope). scope_id null only for school scope.
CREATE TABLE user_roles (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id),
  role_id     uuid NOT NULL REFERENCES roles(id),
  scope_type  text NOT NULL CHECK (scope_type IN ('school','branch','section','route')),
  scope_id    uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid NOT NULL REFERENCES users(id),
  CONSTRAINT user_roles_scope_check CHECK ((scope_type = 'school') = (scope_id IS NULL))
);
CREATE UNIQUE INDEX user_roles_unique_idx
  ON user_roles (user_id, role_id, scope_type, coalesce(scope_id, '00000000-0000-0000-0000-000000000000'));
CREATE INDEX user_roles_user_idx ON user_roles (user_id);

-- Refresh-token sessions (03-auth-security.md §1). Only hashes are stored.
CREATE TABLE sessions (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES users(id),
  family_id           uuid NOT NULL,      -- rotation family; reuse revokes it
  family_started_at   timestamptz NOT NULL, -- first sign-in of the family: the 60-day absolute limit counts from it
  refresh_token_hash  bytea NOT NULL UNIQUE,
  user_agent          text,
  ip                  inet,
  created_at          timestamptz NOT NULL DEFAULT now(),
  last_used_at        timestamptz,
  expires_at          timestamptz NOT NULL,
  replaced_by         uuid REFERENCES sessions(id),
  revoked_at          timestamptz,
  revoke_reason       text
);
CREATE INDEX sessions_user_live_idx ON sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX sessions_family_idx ON sessions (family_id);

-- Sign-in events, including unknown emails (no user row to point at).
CREATE TABLE auth_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid REFERENCES users(id),
  actor_id    uuid REFERENCES users(id),  -- who did it when not the user (unlock, owner reset, CLI = system)
  email_hash  bytea,                      -- sha256(lower(email)); never the email
  kind        text NOT NULL CHECK (kind IN (
                'login_ok','login_failed','locked','unlock','logout',
                'refresh_reuse','password_changed','password_reset_by_owner')),
  ip          inet,
  user_agent  text,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_events_user_at_idx ON auth_events (user_id, at DESC);
CREATE INDEX auth_events_at_idx ON auth_events (at DESC);

-- ---------------------------------------------------------------------
-- 3. Attachments
-- ---------------------------------------------------------------------

-- Bytes live on disk/object storage under storage_key, never in the row.
CREATE TABLE attachments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_name    text NOT NULL,
  mime_type    text NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/svg+xml')),
  size_bytes   integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 1000000),
  sha256       bytea NOT NULL,
  storage_key  text NOT NULL UNIQUE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  created_by   uuid NOT NULL REFERENCES users(id)
);
ALTER TABLE school_settings ADD CONSTRAINT school_logo_fkey
  FOREIGN KEY (logo_attachment_id) REFERENCES attachments(id);

-- ---------------------------------------------------------------------
-- 4. Academic structure
-- ---------------------------------------------------------------------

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
-- Overlap of years is refused by shared/academicSetup; a btree_gist
-- exclusion constraint is possible later but not needed for one school.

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

-- ---------------------------------------------------------------------
-- 5. Students and guardians
-- ---------------------------------------------------------------------

-- Arabic search and duplicate checks fold the text like src/shared/text.ts
-- `normalizeArabic` (alef and hamza forms, ta marbuta, ya, diacritics, tatweel,
-- case, spaces). One function, so the index and the query agree (B2-3a).
CREATE FUNCTION arabic_norm(t text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT lower(btrim(regexp_replace(
    translate(
      regexp_replace(normalize($1, NFKC), '[\u064B-\u0652\u0640]', '', 'g'),
      'أإآٱةىؤئ', 'ااااهيوي'),
    '[\s\u1680\u2000-\u200A\u2028\u2029\uFEFF]+', ' ', 'g')))
$$;

-- Gap-free counters (no SEQUENCE: a rolled-back transaction gives its
-- number back). student_number is school-wide (DEC-014).
CREATE TABLE school_counters (
  name        text PRIMARY KEY CHECK (name IN ('student_number', 'payer_number')),
  last_value  bigint NOT NULL DEFAULT 0 CHECK (last_value >= 0)
);

CREATE TABLE students (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_number       text NOT NULL UNIQUE,
  first_name           text NOT NULL CHECK (length(btrim(first_name)) >= 1),
  father_name          text NOT NULL CHECK (length(btrim(father_name)) >= 1),
  grandfather_name     text CHECK (grandfather_name IS NULL OR length(btrim(grandfather_name)) >= 1),
  family_name          text NOT NULL CHECK (length(btrim(family_name)) >= 1),
  -- DEC-016: derived, never written. Must match shared/names.deriveFullName.
  full_name            text GENERATED ALWAYS AS (
                         btrim(first_name) || ' ' || btrim(father_name)
                         || coalesce(' ' || nullif(btrim(grandfather_name), ''), '')
                         || ' ' || btrim(family_name)) STORED,
  gender               text NOT NULL CHECK (gender IN ('male','female')),
  birth_date           date NOT NULL,
  phone                text CHECK (phone ~ '^\+[1-9][0-9]{6,14}$'),
  photo_attachment_id  uuid REFERENCES attachments(id),
  status               text NOT NULL DEFAULT 'active' CHECK (status IN ('active','withdrawn','graduated','suspended')),
  notes                text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  created_by           uuid NOT NULL REFERENCES users(id)
);
-- Duplicate-student check (same name + birth date) and name search.
CREATE INDEX students_name_birth_idx ON students (arabic_norm(full_name), birth_date);

-- DEC-012: own table, own resource, never in audit values.
CREATE TABLE student_sensitive (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id           uuid NOT NULL UNIQUE REFERENCES students(id),
  allergies            text,
  chronic_conditions   text,
  medications          text,
  pickup_restrictions  jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(pickup_restrictions) = 'array'),
  other_notes          text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  created_by           uuid NOT NULL REFERENCES users(id)
);

-- DEC-015: own table behind student_identity.
CREATE TABLE student_identity (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id        uuid NOT NULL UNIQUE REFERENCES students(id),
  nationality       char(2) CHECK (nationality ~ '^[A-Z]{2}$'),
  document_type     text CHECK (document_type IN ('national_id','residence_permit','passport','birth_certificate','other')),
  document_number   text,
  issue_date        date,
  expiry_date       date,
  issue_place       text,
  place_of_birth    text,
  mother_full_name  text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid NOT NULL REFERENCES users(id),
  CONSTRAINT student_identity_dates_check CHECK (expiry_date IS NULL OR issue_date IS NULL OR expiry_date >= issue_date)
);
-- Duplicate document check (warning, not unique: DEC-015 rules are advisory).
CREATE INDEX student_identity_document_idx
  ON student_identity (nationality, document_type, document_number) WHERE document_number IS NOT NULL;

-- Guardian name is stored whole; the first name is derived for display only
-- (QR check, WhatsApp). A four-part name is never split (B0 brief).
CREATE TABLE guardians (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name          text NOT NULL CHECK (length(btrim(full_name)) >= 2),
  phone              text NOT NULL CHECK (phone ~ '^\+[1-9][0-9]{6,14}$'),
  alt_phone          text CHECK (alt_phone ~ '^\+[1-9][0-9]{6,14}$'),
  email              citext,
  address            text,
  preferred_contact  text NOT NULL DEFAULT 'whatsapp' CHECK (preferred_contact IN ('phone','whatsapp','sms','email')),
  nationality        char(2) CHECK (nationality ~ '^[A-Z]{2}$'),
  document_type      text CHECK (document_type IN ('national_id','residence_permit','passport','birth_certificate','other')),
  document_number    text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  created_by         uuid NOT NULL REFERENCES users(id)
);
-- Phone lookup at registration (same phone = probably the same guardian).
CREATE INDEX guardians_phone_idx ON guardians (phone);
CREATE INDEX guardians_name_idx ON guardians (arabic_norm(full_name));

CREATE TABLE student_guardians (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id          uuid NOT NULL REFERENCES students(id),
  guardian_id         uuid NOT NULL REFERENCES guardians(id),
  relation            text NOT NULL CHECK (relation IN ('father','mother','brother','sister','uncle','aunt','grandparent','other')),
  is_payer            boolean NOT NULL DEFAULT false,
  is_primary_contact  boolean NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid NOT NULL REFERENCES users(id),
  CONSTRAINT student_guardians_pair_key UNIQUE (student_id, guardian_id)
);
-- Exactly one payer (the "at least one" half is checked by the service).
CREATE UNIQUE INDEX student_guardians_one_payer_idx ON student_guardians (student_id) WHERE is_payer;
CREATE UNIQUE INDEX student_guardians_one_primary_idx ON student_guardians (student_id) WHERE is_primary_contact;
CREATE INDEX student_guardians_guardian_idx ON student_guardians (guardian_id);

CREATE TABLE enrollments (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id        uuid NOT NULL REFERENCES students(id),
  academic_year_id  uuid NOT NULL REFERENCES academic_years(id),
  section_id        uuid NOT NULL REFERENCES sections(id),
  branch_id         uuid NOT NULL REFERENCES branches(id),
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active','transferred','withdrawn','promoted','graduated')),
  start_date        date NOT NULL,
  end_date          date,
  end_reason        text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid NOT NULL REFERENCES users(id),
  CONSTRAINT enrollments_dates_check CHECK (end_date IS NULL OR end_date >= start_date),
  CONSTRAINT enrollments_closed_check CHECK ((status = 'active') = (end_date IS NULL))
);
-- One active placement per student and year (DEC-020: close, then open).
CREATE UNIQUE INDEX enrollments_one_active_idx ON enrollments (student_id, academic_year_id) WHERE status = 'active';
CREATE INDEX enrollments_section_idx ON enrollments (section_id) WHERE status = 'active';
CREATE INDEX enrollments_year_branch_idx ON enrollments (academic_year_id, branch_id, status);

-- ---------------------------------------------------------------------
-- 6. External platforms (DEC-017; module `platforms`)
-- ---------------------------------------------------------------------

CREATE TABLE external_platforms (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  fields      jsonb NOT NULL CHECK (jsonb_typeof(fields) = 'array'),  -- ordered PlatformField[]
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid NOT NULL REFERENCES users(id),
  archived_at timestamptz
);

CREATE TABLE external_registrations (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id          uuid NOT NULL REFERENCES students(id),
  academic_year_id    uuid NOT NULL REFERENCES academic_years(id),
  platform_id         uuid NOT NULL REFERENCES external_platforms(id),
  status              text NOT NULL CHECK (status IN ('pending','entered','needs_fix')),
  external_reference  text,
  note                text,
  entered_by          uuid REFERENCES users(id),
  entered_at          timestamptz,
  locked_by           uuid REFERENCES users(id),
  locked_at           timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid NOT NULL REFERENCES users(id),
  CONSTRAINT external_registrations_key UNIQUE (platform_id, academic_year_id, student_id),
  CONSTRAINT external_registrations_fix_note CHECK (status <> 'needs_fix' OR note IS NOT NULL)
);

CREATE TABLE platform_assignments (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform_id       uuid NOT NULL REFERENCES external_platforms(id),
  academic_year_id  uuid NOT NULL REFERENCES academic_years(id),
  section_id        uuid NOT NULL REFERENCES sections(id),
  user_id           uuid NOT NULL REFERENCES users(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid NOT NULL REFERENCES users(id),
  CONSTRAINT platform_assignments_key UNIQUE (platform_id, academic_year_id, section_id)
);

-- ---------------------------------------------------------------------
-- 7. Fees: items, prices, family accounts, charges (DEC-024..027)
-- ---------------------------------------------------------------------

CREATE TABLE fee_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('tuition','registration','books','uniform','activities','transport','other')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid NOT NULL REFERENCES users(id),
  archived_at timestamptz
);

CREATE TABLE price_list_entries (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  academic_year_id  uuid NOT NULL REFERENCES academic_years(id),
  branch_id         uuid NOT NULL REFERENCES branches(id),
  grade_id          uuid NOT NULL REFERENCES grades(id),
  fee_item_id       uuid NOT NULL REFERENCES fee_items(id),
  amount_minor      bigint NOT NULL CHECK (amount_minor > 0),
  currency          char(3) NOT NULL REFERENCES currencies(code),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid NOT NULL REFERENCES users(id),
  CONSTRAINT price_list_key UNIQUE (academic_year_id, branch_id, grade_id, fee_item_id)
);

CREATE TABLE discount_presets (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                   text NOT NULL,
  kind                   text NOT NULL CHECK (kind IN ('sibling','staff_child','scholarship','manual')),
  type                   text NOT NULL CHECK (type IN ('amount','percent')),
  value                  numeric(12,2) NOT NULL CHECK (value > 0),
  currency               char(3) REFERENCES currencies(code),
  sibling_order_at_least smallint CHECK (sibling_order_at_least >= 2),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  created_by             uuid NOT NULL REFERENCES users(id),
  archived_at            timestamptz,
  CONSTRAINT discount_presets_value_shape CHECK (
    (type = 'percent' AND value <= 100 AND currency IS NULL)
    OR (type = 'amount' AND value = trunc(value) AND currency IS NOT NULL))
);

-- One per payer guardian; the lock target of every money operation.
CREATE TABLE family_accounts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guardian_id  uuid NOT NULL UNIQUE REFERENCES guardians(id),
  payer_number text NOT NULL UNIQUE,  -- «رقم ولي الأمر» P-00001 (DEC-053)
  notes        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  created_by   uuid NOT NULL REFERENCES users(id)
);

CREATE TABLE charges (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_account_id  uuid NOT NULL REFERENCES family_accounts(id),
  student_id         uuid REFERENCES students(id),
  enrollment_id      uuid REFERENCES enrollments(id),
  academic_year_id   uuid NOT NULL REFERENCES academic_years(id),
  branch_id          uuid NOT NULL REFERENCES branches(id),
  fee_item_id        uuid REFERENCES fee_items(id),
  kind               text NOT NULL CHECK (kind IN ('fee','opening_balance')),
  description        text NOT NULL,
  amount_minor       bigint NOT NULL CHECK (amount_minor > 0),  -- gross
  currency           char(3) NOT NULL REFERENCES currencies(code),
  charged_on         date NOT NULL,
  lifecycle          text NOT NULL DEFAULT 'active' CHECK (lifecycle IN ('active','cancelled')),
  cancel_reason      text,
  cancelled_by       uuid REFERENCES users(id),
  cancelled_at       timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  created_by         uuid NOT NULL REFERENCES users(id),
  moved_from_charge_id uuid REFERENCES charges(id),  -- payer change
  CONSTRAINT charges_kind_shape CHECK (
    (kind = 'fee' AND student_id IS NOT NULL AND fee_item_id IS NOT NULL)
    OR (kind = 'opening_balance' AND student_id IS NULL AND fee_item_id IS NULL)),
  CONSTRAINT charges_cancel_shape CHECK (
    (lifecycle = 'cancelled') = (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL AND cancelled_by IS NOT NULL))
);
-- One live yearly charge per student, fee item and year. The copy a payer
-- change makes (moved_from_charge_id) is the same fee in the new family.
CREATE UNIQUE INDEX charges_one_fee_idx
  ON charges (student_id, fee_item_id, academic_year_id)
  WHERE kind = 'fee' AND lifecycle = 'active' AND moved_from_charge_id IS NULL;
-- Family figures and allocation: all charges of a family in a currency.
CREATE INDEX charges_family_idx ON charges (family_account_id, currency, academic_year_id);
CREATE INDEX charges_student_year_idx ON charges (student_id, academic_year_id);

-- Discounts (negative) and surcharges (positive). Append-only: a discount
-- is undone by a new opposite row, never edited (01-database.md §6).
CREATE TABLE charge_adjustments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  charge_id     uuid NOT NULL REFERENCES charges(id),
  kind          text NOT NULL CHECK (kind IN ('sibling','staff_child','scholarship','manual','late_fee','withdrawal_waiver','payer_transfer')),
  amount_minor  bigint NOT NULL CHECK (amount_minor <> 0),
  input_mode    text NOT NULL DEFAULT 'amount' CHECK (input_mode IN ('amount','percent')),
  percent       numeric(5,2) CHECK (percent > 0 AND percent <= 100),
  preset_id     uuid REFERENCES discount_presets(id),
  reason        text NOT NULL CHECK (length(btrim(reason)) >= 1),
  approved_by   uuid REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  created_by    uuid NOT NULL REFERENCES users(id),
  -- A cancelled discount (DEC-044): one opposite row, never an edit.
  reverses_adjustment_id uuid REFERENCES charge_adjustments(id),
  CONSTRAINT charge_adjustments_percent_shape CHECK ((input_mode = 'percent') = (percent IS NOT NULL)),
  CONSTRAINT charge_adjustments_reversal_shape CHECK (
    reverses_adjustment_id IS NULL
    OR (amount_minor > 0 AND input_mode = 'amount' AND preset_id IS NULL
        AND kind IN ('sibling','staff_child','scholarship','manual')))
);
CREATE UNIQUE INDEX charge_adjustments_reverses_idx
  ON charge_adjustments (reverses_adjustment_id) WHERE reverses_adjustment_id IS NOT NULL;
CREATE INDEX charge_adjustments_charge_idx ON charge_adjustments (charge_id);
-- Discounts report (oversight) by period.
CREATE INDEX charge_adjustments_created_idx ON charge_adjustments (created_at);

CREATE TABLE discount_suggestion_dismissals (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_account_id  uuid NOT NULL REFERENCES family_accounts(id),
  student_id         uuid NOT NULL REFERENCES students(id),
  preset_id          uuid NOT NULL REFERENCES discount_presets(id),
  academic_year_id   uuid NOT NULL REFERENCES academic_years(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  created_by         uuid NOT NULL REFERENCES users(id),
  CONSTRAINT discount_dismissals_key UNIQUE (student_id, preset_id, academic_year_id)
);

-- Cumulative schedule (DEC-026): one per family, year and currency. Lines
-- are a child table (not jsonb) so «تحصيل الشهر» can aggregate in SQL.
-- Saving a schedule replaces its lines (they are plans, not money).
CREATE TABLE payment_schedules (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_account_id  uuid NOT NULL REFERENCES family_accounts(id),
  academic_year_id   uuid NOT NULL REFERENCES academic_years(id),
  currency           char(3) NOT NULL REFERENCES currencies(code),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  created_by         uuid NOT NULL REFERENCES users(id),
  CONSTRAINT payment_schedules_key UNIQUE (family_account_id, academic_year_id, currency)
);

CREATE TABLE payment_schedule_lines (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  schedule_id   uuid NOT NULL REFERENCES payment_schedules(id) ON DELETE CASCADE,
  position      smallint NOT NULL CHECK (position >= 1),
  due_date      date NOT NULL,
  amount_minor  bigint NOT NULL CHECK (amount_minor > 0),
  label         text NOT NULL,
  CONSTRAINT payment_schedule_lines_position_key UNIQUE (schedule_id, position)
);
-- «تحصيل الشهر»: lines due up to the end of this month, per schedule.
CREATE INDEX payment_schedule_lines_due_idx ON payment_schedule_lines (due_date, schedule_id) INCLUDE (amount_minor);

-- ---------------------------------------------------------------------
-- 8. Cash: cashboxes, payments, movements, closings (DEC-029/030/034)
-- ---------------------------------------------------------------------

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

-- Receipt numbers: one gap-free counter per (branch, academic year).
CREATE TABLE receipt_counters (
  branch_id         uuid NOT NULL REFERENCES branches(id),
  academic_year_id  uuid NOT NULL REFERENCES academic_years(id),
  last_value        integer NOT NULL DEFAULT 0 CHECK (last_value >= 0),
  PRIMARY KEY (branch_id, academic_year_id)
);

CREATE TABLE payments (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number                   text,                 -- given on approval only
  sequence_no              integer,              -- the counter value behind `number`
  branch_id                uuid NOT NULL REFERENCES branches(id),
  academic_year_id         uuid NOT NULL REFERENCES academic_years(id),  -- numbering scope
  family_account_id        uuid NOT NULL REFERENCES family_accounts(id),
  cashbox_id               uuid NOT NULL REFERENCES cashboxes(id),
  status                   text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','cancelled','refunded')),
  currency                 char(3) NOT NULL REFERENCES currencies(code),
  exchange_rate            jsonb,                -- RateSnapshot copy (multi_currency)
  received_on              date NOT NULL,
  notes                    text,
  idempotency_key          uuid NOT NULL UNIQUE,
  -- Bankak operation number, normalized (shared/bankak.normalizeBankakRef).
  -- A receipt holds at most one Bankak line (DEC-034), so it lives here.
  bankak_reference         text CHECK (bankak_reference IS NULL OR bankak_reference ~ '^[0-9A-Z]+$'),
  verification_token_hash  bytea UNIQUE,         -- sha256(token); token = HMAC(key, id)
  verification_key_version smallint,
  receipt                  jsonb,                -- ReceiptSnapshot, frozen on approval
  approved_by              uuid REFERENCES users(id),
  approved_at              timestamptz,
  cancel_reason            text,
  cancelled_by             uuid REFERENCES users(id),
  cancelled_at             timestamptz,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  created_by               uuid NOT NULL REFERENCES users(id),
  CONSTRAINT payments_approved_shape CHECK (
    status = 'draft'
    OR (status = 'cancelled' AND approved_at IS NULL)            -- a cancelled draft
    OR (number IS NOT NULL AND sequence_no IS NOT NULL AND receipt IS NOT NULL
        AND verification_token_hash IS NOT NULL AND approved_at IS NOT NULL AND approved_by IS NOT NULL)),
  CONSTRAINT payments_cancel_shape CHECK (
    (status = 'cancelled') = (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL AND cancelled_by IS NOT NULL))
);
CREATE UNIQUE INDEX payments_number_idx ON payments (number) WHERE number IS NOT NULL;
CREATE UNIQUE INDEX payments_sequence_idx ON payments (branch_id, academic_year_id, sequence_no) WHERE sequence_no IS NOT NULL;
-- One Bankak operation number per school; a cancelled receipt frees it,
-- a refunded one does not (B0 brief).
CREATE UNIQUE INDEX payments_bankak_reference_idx
  ON payments (bankak_reference) WHERE bankak_reference IS NOT NULL AND status <> 'cancelled';
-- Family statement and receipts list.
CREATE INDEX payments_family_idx ON payments (family_account_id, currency, received_on);
-- Receipts page: branch + date range, newest first.
CREATE INDEX payments_branch_date_idx ON payments (branch_id, received_on DESC);

CREATE TABLE payment_lines (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id                uuid NOT NULL REFERENCES payments(id),
  method                    text NOT NULL CHECK (method IN ('cash','bank_transfer','card','cheque','payroll_deduction','bankak_sdg')),
  currency                  char(3) NOT NULL REFERENCES currencies(code),
  amount_minor              bigint NOT NULL CHECK (amount_minor > 0),  -- in the payment's currency
  rate_to_charge_currency   numeric(20,10),
  converted_amount_minor    bigint,
  reference                 text,                 -- transfer reference as typed (searchable)
  attachment_id             uuid REFERENCES attachments(id),
  -- Bankak in pounds (DEC-034): what was really paid, frozen.
  foreign_currency          char(3) REFERENCES currencies(code),
  foreign_amount_minor      bigint CHECK (foreign_amount_minor > 0),
  foreign_rate              numeric(18,6) CHECK (foreign_rate > 0),  -- pounds per 1 unit of `currency`
  created_at                timestamptz NOT NULL DEFAULT now(),
  created_by                uuid NOT NULL REFERENCES users(id),
  CONSTRAINT payment_lines_foreign_shape CHECK (
    (foreign_currency IS NULL AND foreign_amount_minor IS NULL AND foreign_rate IS NULL)
    OR (foreign_currency IS NOT NULL AND foreign_amount_minor IS NOT NULL AND foreign_rate IS NOT NULL)),
  CONSTRAINT payment_lines_bankak_shape CHECK (
    (method = 'bankak_sdg') = (foreign_currency IS NOT NULL)),
  CONSTRAINT payment_lines_bankak_reference CHECK (method <> 'bankak_sdg' OR reference IS NOT NULL)
);
CREATE INDEX payment_lines_payment_idx ON payment_lines (payment_id);
-- «ابحث برقم التحويل» across transfers (normalized like Bankak numbers).
CREATE INDEX payment_lines_reference_idx
  ON payment_lines (upper(regexp_replace(reference, '[-_. ]', '', 'g'))) WHERE reference IS NOT NULL;

-- System-written, append-only; reversals are negative rows.
CREATE TABLE payment_allocations (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id               uuid NOT NULL REFERENCES payments(id),
  charge_id                uuid NOT NULL REFERENCES charges(id),
  amount_minor             bigint NOT NULL CHECK (amount_minor <> 0),
  reverses_allocation_id   uuid REFERENCES payment_allocations(id),
  created_at               timestamptz NOT NULL DEFAULT now(),
  created_by               uuid NOT NULL REFERENCES users(id),
  CONSTRAINT payment_allocations_reversal_sign CHECK (
    (reverses_allocation_id IS NULL) = (amount_minor > 0))
);
CREATE INDEX payment_allocations_charge_idx ON payment_allocations (charge_id);
CREATE INDEX payment_allocations_payment_idx ON payment_allocations (payment_id);

CREATE TABLE payment_refunds (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id    uuid NOT NULL REFERENCES payments(id),
  amount_minor  bigint NOT NULL CHECK (amount_minor > 0),
  currency      char(3) NOT NULL REFERENCES currencies(code),
  method        text NOT NULL CHECK (method IN ('cash','bank_transfer','card','cheque','payroll_deduction','bankak_sdg')),
  reason        text NOT NULL CHECK (length(btrim(reason)) >= 3),
  refunded_on   date NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  created_by    uuid NOT NULL REFERENCES users(id)
);
CREATE INDEX payment_refunds_payment_idx ON payment_refunds (payment_id);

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

-- The cash ledger (DEC-030): append-only, one row per money line, every
-- method; only method = 'cash' is drawer money.
CREATE TABLE cash_movements (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cashbox_id            uuid NOT NULL REFERENCES cashboxes(id),
  branch_id             uuid NOT NULL REFERENCES branches(id),
  direction             text NOT NULL CHECK (direction IN ('in','out')),
  kind                  text NOT NULL CHECK (kind IN ('payment','payment_reversal','refund','expense','expense_reversal','opening','adjustment')),
  method                text NOT NULL CHECK (method IN ('cash','bank_transfer','card','cheque','payroll_deduction','bankak_sdg')),
  amount_minor          bigint NOT NULL CHECK (amount_minor > 0),
  currency              char(3) NOT NULL REFERENCES currencies(code),
  source_type           text NOT NULL CHECK (source_type IN ('payment','expense','closing','manual')),
  source_id             uuid,
  occurred_on           date NOT NULL,
  reverses_movement_id  uuid REFERENCES cash_movements(id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  created_by            uuid NOT NULL REFERENCES users(id),
  CONSTRAINT cash_movements_reversal_shape CHECK (
    (kind IN ('payment_reversal','expense_reversal')) = (reverses_movement_id IS NOT NULL))
);
-- The day view, expected cash and the closing summary: one cashbox, by day.
CREATE INDEX cash_movements_box_day_idx ON cash_movements (cashbox_id, occurred_on);
-- Collected report (DEC-031): by branch and date of the movement.
CREATE INDEX cash_movements_branch_day_idx ON cash_movements (branch_id, occurred_on) INCLUDE (kind, method, amount_minor, currency, direction);
CREATE INDEX cash_movements_source_idx ON cash_movements (source_type, source_id);
-- Money goes back once: a movement has one reversal at most (B3-2).
CREATE UNIQUE INDEX cash_movements_reverses_idx ON cash_movements (reverses_movement_id) WHERE reverses_movement_id IS NOT NULL;

-- One live row per cashbox and day; reopening keeps the row (the rows are
-- the reopen log).
CREATE TABLE cash_day_closings (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cashbox_id         uuid NOT NULL REFERENCES cashboxes(id),
  branch_id          uuid NOT NULL REFERENCES branches(id),
  date               date NOT NULL,
  currency           char(3) NOT NULL REFERENCES currencies(code),
  opening_minor      bigint NOT NULL,
  expected_minor     bigint NOT NULL,
  counted_minor      bigint NOT NULL CHECK (counted_minor >= 0),
  difference_minor   bigint NOT NULL,
  handed_over_minor  bigint NOT NULL DEFAULT 0 CHECK (handed_over_minor >= 0),
  carried_minor      bigint NOT NULL CHECK (carried_minor >= 0),
  notes              text,
  summary            jsonb NOT NULL,      -- CashDaySummary, the statement is printed from it
  closed_by          uuid NOT NULL REFERENCES users(id),
  closed_at          timestamptz NOT NULL DEFAULT now(),
  reopened_by        uuid REFERENCES users(id),
  reopened_at        timestamptz,
  reopen_reason      text,
  CONSTRAINT cash_closings_math CHECK (
    difference_minor = counted_minor - expected_minor
    AND carried_minor = counted_minor - handed_over_minor),
  CONSTRAINT cash_closings_note_on_difference CHECK (difference_minor = 0 OR notes IS NOT NULL),
  CONSTRAINT cash_closings_reopen_shape CHECK (
    (reopened_at IS NULL) = (reopened_by IS NULL) AND (reopened_at IS NULL) = (reopen_reason IS NULL))
);
CREATE UNIQUE INDEX cash_closings_live_idx ON cash_day_closings (cashbox_id, date) WHERE reopened_at IS NULL;
CREATE INDEX cash_closings_box_date_idx ON cash_day_closings (cashbox_id, date DESC);

-- The school canteen (DEC-049): its own account, never in cash_movements.
CREATE TABLE canteen_revenues (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id      uuid NOT NULL REFERENCES branches(id),
  date           date NOT NULL,
  currency       char(3) NOT NULL REFERENCES currencies(code),
  paper_minor    bigint NOT NULL CHECK (paper_minor >= 0),
  coins_minor    bigint NOT NULL CHECK (coins_minor >= 0),
  notes          text CHECK (length(notes) <= 200),
  status         text NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded','cancelled')),
  cancel_reason  text,
  cancelled_by   uuid REFERENCES users(id),
  cancelled_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  created_by     uuid NOT NULL REFERENCES users(id),
  CONSTRAINT canteen_revenues_some_money CHECK (paper_minor + coins_minor > 0),
  CONSTRAINT canteen_revenues_cancel_shape CHECK (
    (status = 'cancelled') = (cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL AND cancel_reason IS NOT NULL))
);
-- One live revenue per branch and day; a cancelled one leaves the day free.
CREATE UNIQUE INDEX canteen_revenues_live_idx ON canteen_revenues (branch_id, date) WHERE status = 'recorded';
CREATE INDEX canteen_revenues_branch_date_idx ON canteen_revenues (branch_id, date);

CREATE TABLE canteen_purchases (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id      uuid NOT NULL REFERENCES branches(id),
  date           date NOT NULL,
  currency       char(3) NOT NULL REFERENCES currencies(code),
  amount_minor   bigint NOT NULL CHECK (amount_minor > 0),
  description    text NOT NULL CHECK (length(btrim(description)) BETWEEN 3 AND 200),
  status         text NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded','cancelled')),
  cancel_reason  text,
  cancelled_by   uuid REFERENCES users(id),
  cancelled_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  created_by     uuid NOT NULL REFERENCES users(id),
  CONSTRAINT canteen_purchases_cancel_shape CHECK (
    (status = 'cancelled') = (cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL AND cancel_reason IS NOT NULL))
);
CREATE INDEX canteen_purchases_branch_date_idx ON canteen_purchases (branch_id, date);

-- Daily attendance per section (DEC-051): one sheet a day, one record a student.
CREATE TABLE attendance_sessions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  section_id        uuid NOT NULL REFERENCES sections(id),
  branch_id         uuid NOT NULL REFERENCES branches(id),
  academic_year_id  uuid NOT NULL REFERENCES academic_years(id),
  date              date NOT NULL,
  -- 0 = the whole day, the only one recorded; the others are kept for lesson periods.
  period            smallint NOT NULL DEFAULT 0 CHECK (period >= 0),
  taken_by          uuid NOT NULL REFERENCES users(id),
  taken_at          timestamptz NOT NULL DEFAULT now(),
  updated_by        uuid REFERENCES users(id),
  updated_at        timestamptz,
  CONSTRAINT attendance_sessions_no_friday CHECK (extract(isodow FROM date) <> 5),
  CONSTRAINT attendance_sessions_edit_shape CHECK ((updated_by IS NULL) = (updated_at IS NULL))
);
CREATE UNIQUE INDEX attendance_sessions_day_idx ON attendance_sessions (section_id, date, period);
CREATE INDEX attendance_sessions_year_date_idx ON attendance_sessions (academic_year_id, date);

CREATE TABLE attendance_records (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id     uuid NOT NULL REFERENCES attendance_sessions(id),
  enrollment_id  uuid NOT NULL REFERENCES enrollments(id),
  student_id     uuid NOT NULL REFERENCES students(id),
  status         text NOT NULL CHECK (status IN ('present','absent','late','excused')),
  note           text CHECK (length(note) <= 200),
  edit_reason    text CHECK (length(edit_reason) <= 200)
);
CREATE UNIQUE INDEX attendance_records_student_idx ON attendance_records (session_id, enrollment_id);
CREATE INDEX attendance_records_history_idx ON attendance_records (student_id, session_id);

-- ---------------------------------------------------------------------
-- 9. Audit and idempotency
-- ---------------------------------------------------------------------

CREATE TABLE audit_logs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id     uuid NOT NULL REFERENCES users(id),
  action       text NOT NULL,
  entity_type  text NOT NULL,
  entity_id    uuid NOT NULL,
  branch_id    uuid REFERENCES branches(id),
  before       jsonb,     -- never sensitive or identity values (DEC-012/015)
  after        jsonb,
  reason       text,
  request_id   uuid,      -- correlates with the server log line
  at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_type, entity_id, at DESC);
CREATE INDEX audit_logs_branch_at_idx ON audit_logs (branch_id, at DESC);
-- «آخر تذكير» per family (DEC-036) and oversight events (DEC-031).
CREATE INDEX audit_logs_remind_idx ON audit_logs (entity_id, at DESC) WHERE action = 'family.remind';
CREATE INDEX audit_logs_action_at_idx ON audit_logs (action, at DESC);

-- A repeated financial request returns the stored answer (02-api.md §6).
CREATE TABLE idempotency_keys (
  key            uuid NOT NULL,
  user_id        uuid NOT NULL REFERENCES users(id),
  route          text NOT NULL,           -- e.g. 'POST /payments'
  request_hash   bytea NOT NULL,          -- sha256 of the canonical body
  status         text NOT NULL CHECK (status IN ('in_progress','done')),
  response_code  smallint,
  response_body  jsonb,
  created_at     timestamptz NOT NULL DEFAULT now(),
  expires_at     timestamptz NOT NULL DEFAULT now() + interval '7 days',
  PRIMARY KEY (user_id, key)
);
CREATE INDEX idempotency_keys_expiry_idx ON idempotency_keys (expires_at);

-- ---------------------------------------------------------------------
-- 10. Invariants enforced by the database itself
-- ---------------------------------------------------------------------

-- 10.1 Append-only tables: no UPDATE, no DELETE.
CREATE TRIGGER cash_movements_append_only BEFORE UPDATE OR DELETE ON cash_movements
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER payment_allocations_append_only BEFORE UPDATE OR DELETE ON payment_allocations
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER payment_refunds_append_only BEFORE UPDATE OR DELETE ON payment_refunds
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER payment_lines_append_only BEFORE UPDATE OR DELETE ON payment_lines
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER charge_adjustments_append_only BEFORE UPDATE OR DELETE ON charge_adjustments
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
-- auth_events: never edited; old rows are deleted after 12 months by the
-- tabshora_maintenance role only (03-auth-security §6), so DELETE is
-- controlled by privileges, not by this trigger.
CREATE TRIGGER auth_events_no_update BEFORE UPDATE ON auth_events
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER exchange_rates_append_only BEFORE UPDATE OR DELETE ON exchange_rates
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- 10.2 Payments: never deleted; the only changes are
--   draft    -> approved (number, token, receipt, approver) or cancelled
--   approved -> cancelled (cancel fields) or refunded
--   cancelled/refunded -> nothing.
CREATE FUNCTION payments_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a payment is never deleted' USING ERRCODE = 'P0001', HINT = 'tabshora:immutable';
  END IF;

  -- Columns no transition may touch.
  IF (NEW.id, NEW.branch_id, NEW.academic_year_id, NEW.family_account_id, NEW.cashbox_id,
      NEW.currency, NEW.received_on, NEW.idempotency_key, NEW.bankak_reference,
      NEW.created_at, NEW.created_by, NEW.notes, NEW.exchange_rate)
     IS DISTINCT FROM
     (OLD.id, OLD.branch_id, OLD.academic_year_id, OLD.family_account_id, OLD.cashbox_id,
      OLD.currency, OLD.received_on, OLD.idempotency_key, OLD.bankak_reference,
      OLD.created_at, OLD.created_by, OLD.notes, OLD.exchange_rate) THEN
    RAISE EXCEPTION 'payment % : fixed columns cannot change', OLD.id
      USING ERRCODE = 'P0001', HINT = 'tabshora:immutable';
  END IF;

  IF OLD.status = 'draft' AND NEW.status IN ('draft','approved','cancelled') THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'approved' AND NEW.status IN ('cancelled','refunded')
     AND (NEW.number, NEW.sequence_no, NEW.receipt, NEW.verification_token_hash,
          NEW.verification_key_version, NEW.approved_by, NEW.approved_at)
         IS NOT DISTINCT FROM
         (OLD.number, OLD.sequence_no, OLD.receipt, OLD.verification_token_hash,
          OLD.verification_key_version, OLD.approved_by, OLD.approved_at) THEN
    IF NEW.status = 'refunded' AND (NEW.cancelled_at IS NOT NULL) THEN
      RAISE EXCEPTION 'a refunded payment is not cancelled' USING ERRCODE = 'P0001', HINT = 'tabshora:immutable';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'payment %: % -> % is not allowed', OLD.id, OLD.status, NEW.status
    USING ERRCODE = 'P0001', HINT = 'tabshora:immutable';
END $$;
CREATE TRIGGER payments_guard BEFORE UPDATE OR DELETE ON payments
  FOR EACH ROW EXECUTE FUNCTION payments_guard();

-- 10.3 Closings: never deleted; once, the reopen fields go from null to set.
CREATE FUNCTION cash_closings_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a closing is never deleted' USING ERRCODE = 'P0001', HINT = 'tabshora:immutable';
  END IF;
  IF OLD.reopened_at IS NULL AND NEW.reopened_at IS NOT NULL
     AND (to_jsonb(NEW) - ARRAY['reopened_by','reopened_at','reopen_reason'])
         = (to_jsonb(OLD) - ARRAY['reopened_by','reopened_at','reopen_reason']) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'closing %: only a single reopen is allowed', OLD.id
    USING ERRCODE = 'P0001', HINT = 'tabshora:immutable';
END $$;
CREATE TRIGGER cash_closings_guard BEFORE UPDATE OR DELETE ON cash_day_closings
  FOR EACH ROW EXECUTE FUNCTION cash_closings_guard();

-- 10.4 (No drawer cash on a closed day: dropped with DEC-050. The closings
-- already made stay as history.)

-- 10.5 Charges: never deleted; a cancelled charge is frozen; an active one
-- may change its gross (fees step, audited) or become cancelled.
CREATE FUNCTION charges_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a charge is never deleted' USING ERRCODE = 'P0001', HINT = 'tabshora:immutable';
  END IF;
  IF OLD.lifecycle = 'cancelled' THEN
    RAISE EXCEPTION 'charge % is cancelled and frozen', OLD.id USING ERRCODE = 'P0001', HINT = 'tabshora:immutable';
  END IF;
  IF (NEW.family_account_id, NEW.student_id, NEW.academic_year_id, NEW.branch_id,
      NEW.fee_item_id, NEW.kind, NEW.currency, NEW.created_by, NEW.created_at)
     IS DISTINCT FROM
     (OLD.family_account_id, OLD.student_id, OLD.academic_year_id, OLD.branch_id,
      OLD.fee_item_id, OLD.kind, OLD.currency, OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'charge %: fixed columns cannot change', OLD.id USING ERRCODE = 'P0001', HINT = 'tabshora:immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER charges_guard BEFORE UPDATE OR DELETE ON charges
  FOR EACH ROW EXECUTE FUNCTION charges_guard();

-- 10.5b A cancelled discount gives back exactly what it took, on the same
-- charge, and is not itself cancelled (DEC-044).
CREATE FUNCTION charge_adjustment_reversal_matches() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.reverses_adjustment_id IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM charge_adjustments o
   WHERE o.id = NEW.reverses_adjustment_id
     AND o.charge_id = NEW.charge_id AND o.kind = NEW.kind
     AND o.amount_minor = -NEW.amount_minor AND o.reverses_adjustment_id IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'the reversal does not match adjustment %', NEW.reverses_adjustment_id
      USING ERRCODE = 'P0001', HINT = 'tabshora:immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER charge_adjustment_reversal_matches BEFORE INSERT ON charge_adjustments
  FOR EACH ROW EXECUTE FUNCTION charge_adjustment_reversal_matches();

-- Lines are written with the draft and fixed from its approval on: a line added
-- later would change the receipt's amount. A Bankak line carries the payment's
-- operation number.
CREATE FUNCTION payment_line_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  p record;
BEGIN
  SELECT status, bankak_reference INTO p FROM payments WHERE id = NEW.payment_id;
  IF p.status <> 'draft' THEN
    RAISE EXCEPTION 'payment %: its lines are fixed', NEW.payment_id
      USING ERRCODE = 'P0001', HINT = 'tabshora:immutable';
  END IF;
  IF NEW.method = 'bankak_sdg' AND p.bankak_reference IS DISTINCT FROM NEW.reference THEN
    RAISE EXCEPTION 'Bankak line reference must equal payments.bankak_reference'
      USING ERRCODE = 'P0001', HINT = 'tabshora:bankak_reference';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_line_guard BEFORE INSERT ON payment_lines
  FOR EACH ROW EXECUTE FUNCTION payment_line_guard();

-- 10.6b TRUNCATE skips row triggers: refuse it on money and history
-- tables even for the owner role (a restore uses a fresh database).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'payments','payment_lines','payment_allocations','payment_refunds','charges',
    'charge_adjustments','cash_movements','cash_day_closings','expenses',
    'canteen_revenues','canteen_purchases','attendance_sessions','attendance_records','receipt_counters','audit_logs','auth_events','exchange_rates']
  LOOP
    EXECUTE format('CREATE TRIGGER %I_no_truncate BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION forbid_change()', t, t);
  END LOOP;
END $$;

-- 10.7 updated_at on mutable tables.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'users','roles','school_settings','branches','branch_currency_settings','user_roles',
    'attachments','academic_years','terms','stages','grades','sections','students',
    'student_sensitive','student_identity','guardians','student_guardians','enrollments',
    'external_platforms','external_registrations','platform_assignments','fee_items',
    'price_list_entries','discount_presets','family_accounts','charges',
    'discount_suggestion_dismissals','payment_schedules','cashboxes','payments',
    'expense_categories','expenses','canteen_revenues','canteen_purchases']
  LOOP
    EXECUTE format('CREATE TRIGGER %I_touch BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_updated_at()', t, t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- 11. Database roles (passwords are set outside this file)
-- ---------------------------------------------------------------------
-- tabshora_owner: owns the schema, runs migrations (dbmate).
-- tabshora_app:   the API. DML only; never DELETE/TRUNCATE on money tables.
-- tabshora_backup: pg_dump / pgBackRest reads.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tabshora_app') THEN
    CREATE ROLE tabshora_app NOLOGIN;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO tabshora_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO tabshora_app;
-- Money and history: no DELETE, no TRUNCATE (TRUNCATE skips row triggers).
REVOKE DELETE, TRUNCATE ON
  payments, payment_lines, payment_allocations, payment_refunds,
  charges, charge_adjustments, cash_movements, cash_day_closings,
  expenses, receipt_counters, family_accounts, audit_logs, auth_events,
  exchange_rates, school_counters, canteen_revenues, canteen_purchases,
  attendance_sessions, attendance_records
FROM tabshora_app;
-- Append-only tables: no UPDATE either (the triggers say the same).
REVOKE UPDATE ON
  payment_lines, payment_allocations, payment_refunds, charge_adjustments,
  cash_movements, audit_logs, auth_events, exchange_rates
FROM tabshora_app;
-- Belt and braces: TRUNCATE is never granted to the app on any table.
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM tabshora_app;

-- tabshora_maintenance: the nightly job. Deletes only what has a retention
-- period: sign-in events (12 months), expired idempotency keys and sessions.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tabshora_maintenance') THEN
    CREATE ROLE tabshora_maintenance NOLOGIN;
  END IF;
END $$;
GRANT USAGE ON SCHEMA public TO tabshora_maintenance;
GRANT SELECT, DELETE ON auth_events, idempotency_keys, sessions TO tabshora_maintenance;

COMMIT;
