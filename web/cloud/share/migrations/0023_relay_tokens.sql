-- The hosted relay's sign-in tokens and its metering (web/cloud/hostrelay): a person makes a token for each host (and
-- for a terminal or app client), signed in on the site; a host gives it to the relay when it registers, and the relay
-- admits the token's account.  Only the token's SHA-256 is stored, never the token.  A revoked token admits nothing
-- (its row stays, revoked, so the person's list says what it was).  last_host: the relay id that last registered with
-- it, so a revoke can end that registration at once.
-- relay_usage: each account's pipes and bytes per UTC day, as the relay meters them (no payload, no address).
-- Additive only: two new tables, read by no older code.
CREATE TABLE relay_tokens (
  id TEXT PRIMARY KEY,          -- a random id, shown in the person's list (never the token)
  hash TEXT NOT NULL UNIQUE,    -- sha256(token), hex
  account_id TEXT NOT NULL,
  label TEXT NOT NULL,          -- the person's name for it ("lite", "laptop")
  created INTEGER NOT NULL,     -- seconds
  last_used INTEGER,            -- seconds
  last_host TEXT,               -- the relay id that last registered with it
  revoked INTEGER               -- seconds, or NULL while it admits
);
CREATE INDEX relay_tokens_account ON relay_tokens(account_id);
CREATE TABLE relay_usage (
  account_id TEXT NOT NULL,
  day TEXT NOT NULL,            -- UTC, YYYY-MM-DD
  pipes INTEGER NOT NULL,
  bytes_up INTEGER NOT NULL,    -- client to host
  bytes_down INTEGER NOT NULL,  -- host to client
  PRIMARY KEY (account_id, day)
);
