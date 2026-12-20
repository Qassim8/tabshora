-- migrate:up

-- Refresh-token sessions (docs/server/03-auth-security.md §1). Only hashes
-- of the opaque tokens are stored.
CREATE TABLE sessions (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES users(id),
  family_id           uuid NOT NULL,
  family_started_at   timestamptz NOT NULL,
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
  actor_id    uuid REFERENCES users(id),
  email_hash  bytea,
  kind        text NOT NULL CHECK (kind IN (
                'login_ok','login_failed','locked','unlock','logout',
                'refresh_reuse','password_changed','password_reset_by_owner')),
  ip          inet,
  user_agent  text,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_events_user_at_idx ON auth_events (user_id, at DESC);
CREATE INDEX auth_events_at_idx ON auth_events (at DESC);

-- Never edited. Old rows are deleted after 12 months by tabshora_maintenance
-- only, so DELETE is controlled by privileges, not by the trigger.
CREATE TRIGGER auth_events_no_update BEFORE UPDATE ON auth_events
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

REVOKE UPDATE, DELETE ON auth_events FROM tabshora_app;
REVOKE DELETE ON sessions FROM tabshora_app;
GRANT SELECT, DELETE ON auth_events, sessions TO tabshora_maintenance;

-- migrate:down
DROP TABLE auth_events;
DROP TABLE sessions;
