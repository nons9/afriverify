-- A live scan can be used for one photo match. Only the fact of use is kept: no photos, no scores.
CREATE TABLE IF NOT EXISTS photo_match_uses (
  liveness_session_id UUID PRIMARY KEY REFERENCES liveness_sessions (id) ON DELETE CASCADE,
  platform_name       VARCHAR(60) NOT NULL,
  photo_count         SMALLINT    NOT NULL,
  used_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
