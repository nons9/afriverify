-- Decision log for POST /v1/risk/decide. Stores keyed hashes only, never the phone or ID number itself.
CREATE TABLE IF NOT EXISTS risk_decisions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  api_key_id    UUID,
  platform      TEXT NOT NULL,
  event         TEXT NOT NULL,
  identity_id   UUID,
  phone_hash    TEXT,
  id_number_hash TEXT,
  score         INTEGER NOT NULL,
  action        TEXT NOT NULL CHECK (action IN ('allow','review','block')),
  confidence    TEXT NOT NULL CHECK (confidence IN ('high','medium','low')),
  reasons       JSONB NOT NULL DEFAULT '[]',
  signals       JSONB NOT NULL DEFAULT '{}',
  policy        JSONB NOT NULL DEFAULT '{}',
  request_id    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_risk_decisions_identity ON risk_decisions (identity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_risk_decisions_key ON risk_decisions (api_key_id, created_at DESC);

-- A decision is a record of what was said at the time. It is never edited (retention may still purge old rows).
CREATE RULE risk_decisions_no_update AS ON UPDATE TO risk_decisions DO INSTEAD NOTHING;
