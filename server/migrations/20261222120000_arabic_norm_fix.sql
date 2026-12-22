-- migrate:up
-- `translate` had 8 letters to replace and 7 replacements, so ta marbuta
-- became ya, alef maqsura waw, alef wasla ha, and the ya hamza was dropped:
-- the SQL side no longer matched `normalizeArabic`. Same function with the
-- missing alef, and the two expression indexes are rebuilt over it. Spaces are
-- listed, so they match JavaScript's `\s` (U+FEFF is not a space to PostgreSQL).
CREATE OR REPLACE FUNCTION arabic_norm(t text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT lower(btrim(regexp_replace(
    translate(
      regexp_replace(normalize($1, NFKC), '[\u064B-\u0652\u0640]', '', 'g'),
      'أإآٱةىؤئ', 'ااااهيوي'),
    '[\s\u1680\u2000-\u200A\u2028\u2029\uFEFF]+', ' ', 'g')))
$$;
REINDEX INDEX students_name_birth_idx;
REINDEX INDEX guardians_name_idx;

-- migrate:down
CREATE OR REPLACE FUNCTION arabic_norm(t text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT lower(btrim(regexp_replace(
    translate(
      regexp_replace(normalize($1, NFKC), '[\u064B-\u0652\u0640]', '', 'g'),
      'أإآٱةىؤئ', 'اااهيوي'),
    '\s+', ' ', 'g')))
$$;
REINDEX INDEX students_name_birth_idx;
REINDEX INDEX guardians_name_idx;
