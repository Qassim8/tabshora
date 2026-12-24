-- migrate:up
-- DEC-051: daily attendance per section. One sheet a day for a section, and
-- one record in it for each student enrolled on that day.

CREATE TABLE attendance_sessions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  section_id        uuid NOT NULL REFERENCES sections(id),
  branch_id         uuid NOT NULL REFERENCES branches(id),
  academic_year_id  uuid NOT NULL REFERENCES academic_years(id),
  date              date NOT NULL,
  -- 0 = the whole day, the only one recorded; the others are kept for lesson periods.
  period            smallint NOT NULL DEFAULT 0 CHECK (period >= 0),
  taken_by          uuid NOT NULL REFERENCES users(id),
  taken_at          timestamptz NOT NULL DEFAULT now(),
  updated_by        uuid REFERENCES users(id),
  updated_at        timestamptz,
  CONSTRAINT attendance_sessions_no_friday CHECK (extract(isodow FROM date) <> 5),
  CONSTRAINT attendance_sessions_edit_shape CHECK ((updated_by IS NULL) = (updated_at IS NULL))
);
CREATE UNIQUE INDEX attendance_sessions_day_idx ON attendance_sessions (section_id, date, period);
CREATE INDEX attendance_sessions_year_date_idx ON attendance_sessions (academic_year_id, date);

CREATE TABLE attendance_records (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id     uuid NOT NULL REFERENCES attendance_sessions(id),
  enrollment_id  uuid NOT NULL REFERENCES enrollments(id),
  student_id     uuid NOT NULL REFERENCES students(id),
  status         text NOT NULL CHECK (status IN ('present','absent','late','excused')),
  note           text CHECK (length(note) <= 200),
  edit_reason    text CHECK (length(edit_reason) <= 200)
);
CREATE UNIQUE INDEX attendance_records_student_idx ON attendance_records (session_id, enrollment_id);
CREATE INDEX attendance_records_history_idx ON attendance_records (student_id, session_id);

CREATE TRIGGER attendance_sessions_no_truncate BEFORE TRUNCATE ON attendance_sessions
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
CREATE TRIGGER attendance_records_no_truncate BEFORE TRUNCATE ON attendance_records
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
REVOKE DELETE, TRUNCATE ON attendance_sessions, attendance_records FROM tabshora_app;

-- «سجل الغياب» is printed and exported by whoever keeps it.
INSERT INTO permissions (role_id, resource, action)
SELECT r.id, 'attendance', 'export' FROM roles r WHERE r.is_system AND r.key = 'student_affairs'
ON CONFLICT DO NOTHING;

-- migrate:down
DROP TABLE attendance_records;
DROP TABLE attendance_sessions;
DELETE FROM permissions p USING roles r
 WHERE r.id = p.role_id AND r.is_system AND r.key = 'student_affairs'
   AND p.resource = 'attendance' AND p.action = 'export';
