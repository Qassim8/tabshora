-- migrate:up
-- DEC-049: the school canteen. Its own account: the daily revenue in paper
-- notes and coins, and the purchases. Nothing here touches cash_movements.

ALTER TABLE permissions DROP CONSTRAINT permissions_resource_check;
ALTER TABLE permissions ADD CONSTRAINT permissions_resource_check CHECK (resource IN (
  'school_settings','branches','academic','students','student_sensitive',
  'student_identity','external_platform','guardians','enrollments','fees',
  'finance_settings','payments','cashboxes','expenses','expense_categories',
  'canteen','attendance','transport','employees','payroll','reports','oversight',
  'users','audit_log'));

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

CREATE TRIGGER canteen_revenues_touch BEFORE UPDATE ON canteen_revenues
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER canteen_purchases_touch BEFORE UPDATE ON canteen_purchases
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER canteen_revenues_no_truncate BEFORE TRUNCATE ON canteen_revenues
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
CREATE TRIGGER canteen_purchases_no_truncate BEFORE TRUNCATE ON canteen_purchases
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
REVOKE DELETE, TRUNCATE ON canteen_revenues, canteen_purchases FROM tabshora_app;

-- A school set up before this migration: its system roles get what
-- src/shared/roles.ts gives them (a new school's roles are seeded with it).
INSERT INTO permissions (role_id, resource, action)
SELECT r.id, 'canteen', a.action
  FROM roles r
  JOIN (VALUES
    ('owner', ARRAY['view','create','update','approve','cancel','export','backdate','refund','close','cancel_closed']),
    ('accountant', ARRAY['view','create','update','cancel']),
    ('finance_affairs', ARRAY['view','create','update'])
  ) AS g(key, actions) ON g.key = r.key
  CROSS JOIN LATERAL unnest(g.actions) AS a(action)
 WHERE r.is_system
ON CONFLICT DO NOTHING;

-- migrate:down
DROP TABLE canteen_purchases;
DROP TABLE canteen_revenues;
DELETE FROM permissions WHERE resource = 'canteen';
ALTER TABLE permissions DROP CONSTRAINT permissions_resource_check;
ALTER TABLE permissions ADD CONSTRAINT permissions_resource_check CHECK (resource IN (
  'school_settings','branches','academic','students','student_sensitive',
  'student_identity','external_platform','guardians','enrollments','fees',
  'finance_settings','payments','cashboxes','expenses','expense_categories',
  'attendance','transport','employees','payroll','reports','oversight',
  'users','audit_log'));
