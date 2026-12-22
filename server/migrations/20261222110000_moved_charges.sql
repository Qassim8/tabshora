-- migrate:up
-- B2-4: changing the payer copies the unpaid part of a charge to the new
-- family (04-transactions §10). The copy has the same student, fee type and
-- year, so "one live yearly charge" holds for the originals only; a copy
-- says which charge it came from (and a payer may change back and forth).

ALTER TABLE charges ADD COLUMN moved_from_charge_id uuid REFERENCES charges(id);

DROP INDEX charges_one_fee_idx;
CREATE UNIQUE INDEX charges_one_fee_idx
  ON charges (student_id, fee_item_id, academic_year_id)
  WHERE kind = 'fee' AND lifecycle = 'active' AND moved_from_charge_id IS NULL;

CREATE OR REPLACE FUNCTION charges_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a charge is never deleted' USING ERRCODE = 'P0001', HINT = 'tabshora:immutable';
  END IF;
  IF OLD.lifecycle = 'cancelled' THEN
    RAISE EXCEPTION 'charge % is cancelled and frozen', OLD.id USING ERRCODE = 'P0001', HINT = 'tabshora:immutable';
  END IF;
  IF (NEW.family_account_id, NEW.student_id, NEW.academic_year_id, NEW.branch_id,
      NEW.fee_item_id, NEW.kind, NEW.currency, NEW.created_by, NEW.created_at, NEW.moved_from_charge_id)
     IS DISTINCT FROM
     (OLD.family_account_id, OLD.student_id, OLD.academic_year_id, OLD.branch_id,
      OLD.fee_item_id, OLD.kind, OLD.currency, OLD.created_by, OLD.created_at, OLD.moved_from_charge_id) THEN
    RAISE EXCEPTION 'charge %: fixed columns cannot change', OLD.id USING ERRCODE = 'P0001', HINT = 'tabshora:immutable';
  END IF;
  RETURN NEW;
END $$;

-- migrate:down
CREATE OR REPLACE FUNCTION charges_guard() RETURNS trigger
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
DROP INDEX charges_one_fee_idx;
CREATE UNIQUE INDEX charges_one_fee_idx
  ON charges (student_id, fee_item_id, academic_year_id) WHERE kind = 'fee' AND lifecycle = 'active';
ALTER TABLE charges DROP COLUMN moved_from_charge_id;
