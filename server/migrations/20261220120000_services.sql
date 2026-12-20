-- migrate:up

-- Who did what (DEC-038: every change writes one row). Append-only.
CREATE TABLE audit_logs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id     uuid NOT NULL REFERENCES users(id),
  action       text NOT NULL,
  entity_type  text NOT NULL,
  entity_id    uuid NOT NULL,
  branch_id    uuid REFERENCES branches(id),
  before       jsonb,
  after        jsonb,
  reason       text,
  request_id   uuid,
  at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_type, entity_id, at DESC);
CREATE INDEX audit_logs_branch_at_idx ON audit_logs (branch_id, at DESC);
CREATE INDEX audit_logs_remind_idx ON audit_logs (entity_id, at DESC) WHERE action = 'family.remind';
CREATE INDEX audit_logs_action_at_idx ON audit_logs (action, at DESC);
CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
REVOKE UPDATE, DELETE ON audit_logs FROM tabshora_app;

-- A repeated financial request returns the stored answer (02-api.md §6).
CREATE TABLE idempotency_keys (
  key            uuid NOT NULL,
  user_id        uuid NOT NULL REFERENCES users(id),
  route          text NOT NULL,
  request_hash   bytea NOT NULL,
  status         text NOT NULL CHECK (status IN ('in_progress','done')),
  response_code  smallint,
  response_body  jsonb,
  created_at     timestamptz NOT NULL DEFAULT now(),
  expires_at     timestamptz NOT NULL DEFAULT now() + interval '7 days',
  PRIMARY KEY (user_id, key)
);
CREATE INDEX idempotency_keys_expiry_idx ON idempotency_keys (expires_at);
GRANT SELECT, DELETE ON idempotency_keys TO tabshora_maintenance;

-- migrate:down
DROP TABLE idempotency_keys;
DROP TABLE audit_logs;
