-- migrate:up
-- DEC-052: how many days away call for a word with the guardian, over how
-- many days, and the message. NULL = the defaults of `shared/schemas/attendance.ts`.
ALTER TABLE school_settings ADD COLUMN attendance_policy jsonb
  CONSTRAINT school_attendance_policy_is_object CHECK (jsonb_typeof(attendance_policy) = 'object');

-- migrate:down
ALTER TABLE school_settings DROP COLUMN attendance_policy;
