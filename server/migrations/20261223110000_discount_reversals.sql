-- migrate:up
-- B3-1 (DEC-044): a discount is cancelled by one opposite row, never by an
-- edit. The row says which discount it gives back, and gives back exactly
-- that, on the same charge (04-transactions §10ب).

ALTER TABLE charge_adjustments
  ADD COLUMN reverses_adjustment_id uuid REFERENCES charge_adjustments(id),
  ADD CONSTRAINT charge_adjustments_reversal_shape CHECK (
    reverses_adjustment_id IS NULL
    OR (amount_minor > 0 AND input_mode = 'amount' AND preset_id IS NULL
        AND kind IN ('sibling','staff_child','scholarship','manual')));

CREATE UNIQUE INDEX charge_adjustments_reverses_idx
  ON charge_adjustments (reverses_adjustment_id) WHERE reverses_adjustment_id IS NOT NULL;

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

-- migrate:down
DROP TRIGGER charge_adjustment_reversal_matches ON charge_adjustments;
DROP FUNCTION charge_adjustment_reversal_matches();
DROP INDEX charge_adjustments_reverses_idx;
ALTER TABLE charge_adjustments
  DROP CONSTRAINT charge_adjustments_reversal_shape,
  DROP COLUMN reverses_adjustment_id;
