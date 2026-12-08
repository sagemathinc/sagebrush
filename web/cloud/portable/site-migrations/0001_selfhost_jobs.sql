-- A self-hosted site's daily jobs (web/cloud/portable/daily.ts): the last UTC day claimed for each, when that claim was made,
-- the last success and the last error.  last_attempt_day only moves forward, in the claim's own transaction.
CREATE TABLE selfhost_jobs (
  job TEXT PRIMARY KEY,
  last_attempt_day TEXT NOT NULL,
  last_attempt_at INTEGER,
  last_success_at INTEGER,
  last_error TEXT
);
