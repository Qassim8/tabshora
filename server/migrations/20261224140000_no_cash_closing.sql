-- migrate:up
-- DEC-050, decided by the owner: the cashbox screen and closing a day are
-- gone; accounting is the one place for the school's money. The ledger
-- (cashboxes, cash_movements) stays, and so do the closings already made:
-- history nothing reads or adds to, still guarded against any change.
DROP TRIGGER cash_movement_open_day ON cash_movements;
DROP FUNCTION cash_movement_open_day();
DELETE FROM permissions WHERE action = 'close';
ALTER TABLE permissions DROP CONSTRAINT permissions_action_check;
ALTER TABLE permissions ADD CONSTRAINT permissions_action_check CHECK (action IN (
  'view','create','update','approve','cancel','export','backdate','refund',
  'cancel_closed'));

-- migrate:down
CREATE FUNCTION cash_movement_open_day() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  last_closed date;
BEGIN
  IF NEW.method <> 'cash' THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM cashboxes WHERE id = NEW.cashbox_id FOR SHARE;
  SELECT max(date) INTO last_closed
    FROM cash_day_closings
   WHERE cashbox_id = NEW.cashbox_id AND reopened_at IS NULL;
  IF last_closed IS NOT NULL AND NEW.occurred_on <= last_closed THEN
    RAISE EXCEPTION 'cash day % of cashbox % is closed', NEW.occurred_on, NEW.cashbox_id
      USING ERRCODE = 'P0001', HINT = 'tabshora:cash_day_closed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cash_movement_open_day BEFORE INSERT ON cash_movements
  FOR EACH ROW EXECUTE FUNCTION cash_movement_open_day();
ALTER TABLE permissions DROP CONSTRAINT permissions_action_check;
ALTER TABLE permissions ADD CONSTRAINT permissions_action_check CHECK (action IN (
  'view','create','update','approve','cancel','export','backdate','refund',
  'close','cancel_closed'));
-- The owner held it on every resource; two roles closed the cash day.
INSERT INTO permissions (role_id, resource, action)
SELECT DISTINCT p.role_id, p.resource, 'close'
  FROM permissions p JOIN roles r ON r.id = p.role_id
 WHERE r.is_system
   AND (r.key = 'owner' OR (r.key IN ('accountant', 'finance_affairs') AND p.resource = 'cashboxes'))
ON CONFLICT DO NOTHING;
