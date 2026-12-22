-- migrate:up
-- B3-1: receipts, their money lines, what they pay (allocations), refunds, and
-- the cash ledger they write. Source of the design: docs/server/schema.sql §8
-- and §10. `cash_day_closings` comes now, although its screens are B3-2: no
-- cash may land on a closed day, and the trigger below reads it. Left for B3-2:
-- expenses and their categories.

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

CREATE TRIGGER cash_movements_append_only BEFORE UPDATE OR DELETE ON cash_movements
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER payment_allocations_append_only BEFORE UPDATE OR DELETE ON payment_allocations
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER payment_refunds_append_only BEFORE UPDATE OR DELETE ON payment_refunds
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER payment_lines_append_only BEFORE UPDATE OR DELETE ON payment_lines
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- Payments: never deleted; the only changes are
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

-- Closings: never deleted; once, the reopen fields go from null to set.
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

-- No drawer cash on a closed day or before the last closed day
-- (DEC-030, shared/cashDay.isCashDayLocked). FOR SHARE on the cashbox
-- serialises against closeDay, which takes FOR UPDATE on the same row.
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

-- TRUNCATE skips row triggers: refused on money and history, even for the owner.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['payments','payment_lines','payment_allocations','payment_refunds','cash_movements','cash_day_closings','receipt_counters']
  LOOP
    EXECUTE format('CREATE TRIGGER %I_no_truncate BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION forbid_change()', t, t);
  END LOOP;
END $$;

CREATE TRIGGER payments_touch BEFORE UPDATE ON payments
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Money and history: no DELETE, no TRUNCATE; append-only tables: no UPDATE.
REVOKE DELETE, TRUNCATE ON
  payments, payment_lines, payment_allocations, payment_refunds,
  cash_movements, cash_day_closings, receipt_counters
FROM tabshora_app;
REVOKE UPDATE ON payment_lines, payment_allocations, payment_refunds, cash_movements FROM tabshora_app;

-- migrate:down
DROP TABLE cash_day_closings;
DROP TABLE cash_movements;
DROP TABLE payment_refunds;
DROP TABLE payment_allocations;
DROP TABLE payment_lines;
DROP TABLE payments;
DROP TABLE receipt_counters;
DROP FUNCTION payment_line_guard();
DROP FUNCTION cash_movement_open_day();
DROP FUNCTION cash_closings_guard();
DROP FUNCTION payments_guard();
