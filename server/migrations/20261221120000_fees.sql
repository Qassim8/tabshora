-- migrate:up
-- B2-3b: what registering a family needs (fees, discounts, payment dates).
-- Source of the design: docs/server/schema.sql §7 and §10. Left for B2-4: the
-- finance settings screens that edit these tables (fee items, price list,
-- presets); left for B3: payments and allocations, which are what make a
-- charge "paid".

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
  CONSTRAINT charges_kind_shape CHECK (
    (kind = 'fee' AND student_id IS NOT NULL AND fee_item_id IS NOT NULL)
    OR (kind = 'opening_balance' AND student_id IS NULL AND fee_item_id IS NULL)),
  CONSTRAINT charges_cancel_shape CHECK (
    (lifecycle = 'cancelled') = (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL AND cancelled_by IS NOT NULL))
);
-- One live yearly charge per student, fee item and year.
CREATE UNIQUE INDEX charges_one_fee_idx
  ON charges (student_id, fee_item_id, academic_year_id) WHERE kind = 'fee' AND lifecycle = 'active';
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
  CONSTRAINT charge_adjustments_percent_shape CHECK ((input_mode = 'percent') = (percent IS NOT NULL))
);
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

-- Charges are never deleted; a cancelled one is frozen; an active one may
-- change its gross (the fees step, audited) or become cancelled.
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

CREATE TRIGGER charge_adjustments_append_only BEFORE UPDATE OR DELETE ON charge_adjustments
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER charges_no_truncate BEFORE TRUNCATE ON charges
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
CREATE TRIGGER charge_adjustments_no_truncate BEFORE TRUNCATE ON charge_adjustments
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['fee_items','price_list_entries','discount_presets','charges','discount_suggestion_dismissals','payment_schedules']
  LOOP
    EXECUTE format('CREATE TRIGGER %I_touch BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_updated_at()', t, t);
  END LOOP;
END $$;

-- Money and history: no DELETE, no TRUNCATE; append-only tables: no UPDATE.
REVOKE DELETE, TRUNCATE ON charges, charge_adjustments FROM tabshora_app;
REVOKE UPDATE ON charge_adjustments FROM tabshora_app;

-- migrate:down
DROP TABLE payment_schedule_lines;
DROP TABLE payment_schedules;
DROP TABLE discount_suggestion_dismissals;
DROP TABLE charge_adjustments;
DROP TABLE charges;
DROP FUNCTION charges_guard();
DROP TABLE discount_presets;
DROP TABLE price_list_entries;
DROP TABLE fee_items;
