-- History of what reviewers did on a case: who opened the evidence, who decided and why.
CREATE TABLE IF NOT EXISTS case_events (
  id         BIGSERIAL    PRIMARY KEY,
  case_id    UUID         NOT NULL REFERENCES review_cases(id) ON DELETE CASCADE,
  actor      TEXT         NOT NULL,
  action     TEXT         NOT NULL,
  note       TEXT,
  created_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_case_events_case ON case_events (case_id, id);
