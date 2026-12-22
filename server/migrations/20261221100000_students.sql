-- migrate:up
-- B2-3a: students, guardians, their links and enrollments. Source of the
-- design: docs/server/schema.sql §5. Left for B2-3c: `attachments` (the photo
-- column is a plain uuid until that table exists, like school_settings.logo_attachment_id).

-- Arabic search: the same folding as src/shared/text.ts `normalizeArabic`
-- (hamza and alef forms, ta marbuta, ya, diacritics and tatweel, case, spaces).
CREATE FUNCTION arabic_norm(t text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT lower(btrim(regexp_replace(
    translate(
      regexp_replace(normalize($1, NFKC), '[\u064B-\u0652\u0640]', '', 'g'),
      'أإآٱةىؤئ', 'اااهيوي'),
    '\s+', ' ', 'g')))
$$;

-- Gap-free counters (no SEQUENCE: a rolled-back transaction gives its number
-- back). `student_number` is school-wide (DEC-014).
CREATE TABLE school_counters (
  name        text PRIMARY KEY CHECK (name IN ('student_number')),
  last_value  bigint NOT NULL DEFAULT 0 CHECK (last_value >= 0)
);
INSERT INTO school_counters (name, last_value) VALUES ('student_number', 0);
REVOKE DELETE, TRUNCATE ON school_counters FROM tabshora_app;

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
  photo_attachment_id  uuid,              -- FK added with attachments (B2-3c)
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

-- DEC-015: own table behind the `student_identity` resource.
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
-- Duplicate document check (a warning, not a unique key: DEC-015 rules are advisory).
CREATE INDEX student_identity_document_idx
  ON student_identity (nationality, document_type, document_number) WHERE document_number IS NOT NULL;

-- The guardian's name is stored whole; the first name is derived for display
-- only (QR check, WhatsApp). A four-part name is never split.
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
CREATE INDEX guardians_phone_idx ON guardians (phone);
CREATE INDEX guardians_alt_phone_idx ON guardians (alt_phone) WHERE alt_phone IS NOT NULL;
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
-- Exactly one payer (the "at least one" half is the service's, inside the transaction).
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
CREATE INDEX enrollments_student_idx ON enrollments (student_id, academic_year_id);
CREATE INDEX enrollments_section_idx ON enrollments (section_id) WHERE status = 'active';
CREATE INDEX enrollments_year_branch_idx ON enrollments (academic_year_id, branch_id, status);

-- One per payer guardian, created with the first child (DEC-024); the lock
-- target of every money operation (docs/server/04-transactions.md).
CREATE TABLE family_accounts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guardian_id  uuid NOT NULL UNIQUE REFERENCES guardians(id),
  notes        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  created_by   uuid NOT NULL REFERENCES users(id)
);
REVOKE DELETE, TRUNCATE ON family_accounts FROM tabshora_app;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['family_accounts','students','student_sensitive','student_identity','guardians','student_guardians','enrollments']
  LOOP
    EXECUTE format('CREATE TRIGGER %I_touch BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_updated_at()', t, t);
  END LOOP;
END $$;

-- migrate:down
DROP TABLE family_accounts;
DROP TABLE enrollments;
DROP TABLE student_guardians;
DROP TABLE guardians;
DROP TABLE student_identity;
DROP TABLE student_sensitive;
DROP TABLE students;
DROP TABLE school_counters;
DROP FUNCTION arabic_norm(text);
