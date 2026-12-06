-- A self-hosted site's admin-created accounts (built-in sign-in, and WorkOS admission on the same table).  Applied by
-- the portable server after the share database's own migrations; never on Sagebrush's hosted sites.
--
-- One row per account the site's admin created: its canonical email (auth/email.ts) the key, its account_id random
-- and immutable (made with the row, the same form as every account id, so account hashes and storage never change).
-- verifier_*: all three NULL (invited, no password: built-in sign-in refuses it, WorkOS admission claims it) or all
-- three set (a scrypt verifier, its parameters fixed by verifier_version).  status mirrors accounts.disabled in the
-- same transaction: 'locked' (an account-wide change in progress) and 'disabled' both set it.
CREATE TABLE selfhost_accounts (
  email_canon TEXT PRIMARY KEY CHECK (length(email_canon) BETWEEN 3 AND 254),
  account_id TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
  status TEXT NOT NULL CHECK (status IN ('active', 'locked', 'disabled')),
  credential_generation INTEGER NOT NULL DEFAULT 0 CHECK (credential_generation >= 0),
  verifier_version INTEGER,
  verifier_salt BLOB,
  verifier_key BLOB,
  must_change INTEGER NOT NULL DEFAULT 0 CHECK (must_change IN (0, 1)),
  otp_expires INTEGER,
  workos_linked TEXT UNIQUE,
  pending_op TEXT,
  created_by TEXT NOT NULL,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  CHECK ((verifier_version IS NULL AND verifier_salt IS NULL AND verifier_key IS NULL) OR (verifier_version IS NOT NULL AND verifier_salt IS NOT NULL AND verifier_key IS NOT NULL))
);

-- A forced change's restricted session: only change-password and logout accept it; core never reads this table.
-- Valid only while its credential_generation is the account's.
CREATE TABLE selfhost_pending (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  credential_generation INTEGER NOT NULL,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX selfhost_pending_account ON selfhost_pending(account_id);

-- Who did what to whom, when: never a credential, a token or a one-time password.
CREATE TABLE selfhost_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT
);

-- The site's own facts: 'bootstrapped' (its one row makes the first admin's creation happen once).
CREATE TABLE selfhost_meta (
  k TEXT PRIMARY KEY,
  v TEXT
);

-- Sign-in failures, in fixed windows, kept across restarts: per canonical email ('e:'), per source address ('a:'),
-- and the site's total ('g').
CREATE TABLE selfhost_failures (
  k TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL,
  locked_until INTEGER
);
