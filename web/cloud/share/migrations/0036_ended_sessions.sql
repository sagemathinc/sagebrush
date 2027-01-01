-- Why a session ended, for the browser that had it (web/cloud/share/server.ts endedWhy): written when a person signs out
-- everywhere or deletes the account, read only by whoever sends that session's own whole token, and gone when that session
-- would have ended.  It is no session: nothing that signs anybody in reads this table.  No address, browser, name or place.
-- Additive.  Required before the site that writes it is deployed.
CREATE TABLE ended_sessions (
  token_hash TEXT PRIMARY KEY,   -- the session's, as in sessions
  why TEXT NOT NULL CHECK (why IN ('everywhere', 'closed')),
  account_id TEXT,               -- with it deleted: null, and why is closed
  ends INTEGER NOT NULL          -- the latest time that session could have lasted to (seconds)
) WITHOUT ROWID;
CREATE INDEX ended_sessions_ends ON ended_sessions(ends);
CREATE INDEX ended_sessions_account ON ended_sessions(account_id) WHERE account_id IS NOT NULL;
