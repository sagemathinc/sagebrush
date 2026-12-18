-- The admin page's single-use form tokens (/admin/lti, web/cloud/site/src/admin/lti.ts): each form the page renders for
-- a state-changing operation carries a random token; this table holds only its SHA-256 (form_id), bound to the
-- admin's account, the session that rendered it, the form it belongs to and an expiry (10 minutes).  A POST takes
-- its row in one statement (DELETE ... RETURNING): a cross-site, replayed, expired or another session's token takes
-- nothing and the operation is refused.  Expired rows go when tokens are next issued.
-- Additive only: a new table, read by no older code.
CREATE TABLE admin_form_tokens (
  form_id TEXT PRIMARY KEY,     -- sha256(token), hex: the token itself is never stored
  account_id TEXT NOT NULL,     -- the admin's account id
  session TEXT NOT NULL,        -- the session's token hash (sessions.token_hash) that rendered the form
  form TEXT NOT NULL,           -- the operation the form is for (e.g. "codes"): a token opens no other
  expires INTEGER NOT NULL      -- seconds
);
CREATE INDEX admin_form_tokens_expires ON admin_form_tokens(expires);
CREATE INDEX admin_form_tokens_account ON admin_form_tokens(account_id, expires);
