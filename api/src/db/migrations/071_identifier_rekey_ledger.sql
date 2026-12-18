-- Records which columns have been converted from plain SHA-256 to keyed hashes
-- (scripts/rekey-identifier-hashes.ts), so the conversion runs once per column and never twice.
CREATE TABLE IF NOT EXISTS identifier_rekey_ledger (
  table_name   VARCHAR(64)  NOT NULL,
  column_name  VARCHAR(64)  NOT NULL,
  key_id       VARCHAR(16)  NOT NULL,
  rows_updated INTEGER      NOT NULL,
  completed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  PRIMARY KEY (table_name, column_name)
);
