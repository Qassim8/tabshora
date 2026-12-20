-- migrate:up
-- B1-2: base. Helpers, database roles, users, roles, permissions, branches.
-- Source of truth for the design: docs/server/schema.sql.

CREATE EXTENSION IF NOT EXISTS citext;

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


-- Database roles (no login here; the deploy script sets passwords, 03 §9).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tabshora_app') THEN
    CREATE ROLE tabshora_app NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tabshora_maintenance') THEN
    CREATE ROLE tabshora_maintenance NOLOGIN;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO tabshora_app, tabshora_maintenance;
-- Tables created later by the migration role are readable and writable by
-- the app; migrations REVOKE what the app must never do (DELETE, TRUNCATE).
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO tabshora_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE TRUNCATE ON TABLES FROM tabshora_app;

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
    'attendance','transport','employees','payroll','reports','oversight',
    'users','audit_log')),
  action    text NOT NULL CONSTRAINT permissions_action_check CHECK (action IN (
    'view','create','update','approve','cancel','export','backdate','refund',
    'close','cancel_closed')),
  CONSTRAINT permissions_role_resource_action_key UNIQUE (role_id, resource, action)
);

CREATE TABLE currencies (
  code       char(3) PRIMARY KEY CHECK (code ~ '^[A-Z]{3}$'),
  name_ar    text NOT NULL,
  symbol     text NOT NULL,
  decimals   smallint NOT NULL CHECK (decimals BETWEEN 0 AND 4),
  is_active  boolean NOT NULL DEFAULT true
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

-- The system actor: created_by of seeded rows and the actor of command-line
-- operations. Inactive and without a password, it can never sign in.
INSERT INTO users (id, full_name, email, is_active, must_change_password, created_by)
VALUES ('00000000-0000-0000-0000-000000000000', 'النظام', 'system@tabshora.invalid',
        false, false, '00000000-0000-0000-0000-000000000000');

-- updated_at on mutable tables.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['users','roles','branches','user_roles'] LOOP
    EXECUTE format('CREATE TRIGGER %I_touch BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_updated_at()', t, t);
  END LOOP;
END $$;

-- migrate:down
DROP TABLE IF EXISTS user_roles, permissions, branches, currencies, roles CASCADE;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_created_by_fkey;
DROP TABLE IF EXISTS users CASCADE;
DROP FUNCTION IF EXISTS touch_updated_at();
DROP FUNCTION IF EXISTS forbid_change();
