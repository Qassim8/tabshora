-- migrate:up
-- B2-3c: attachments (docs/server/schema.sql §3). The bytes live on disk under
-- storage_key, never in the row. A row is written once and never changed or
-- removed: replacing a photo adds another one.
CREATE TABLE attachments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_name    text NOT NULL,
  mime_type    text NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/svg+xml')),
  size_bytes   integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 1000000),
  sha256       bytea NOT NULL,
  storage_key  text NOT NULL UNIQUE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  created_by   uuid NOT NULL REFERENCES users(id)
);
REVOKE UPDATE, DELETE, TRUNCATE ON attachments FROM tabshora_app;

ALTER TABLE school_settings ADD CONSTRAINT school_logo_fkey
  FOREIGN KEY (logo_attachment_id) REFERENCES attachments(id);
ALTER TABLE students ADD CONSTRAINT students_photo_fkey
  FOREIGN KEY (photo_attachment_id) REFERENCES attachments(id);

-- migrate:down
ALTER TABLE students DROP CONSTRAINT students_photo_fkey;
ALTER TABLE school_settings DROP CONSTRAINT school_logo_fkey;
DROP TABLE attachments;
