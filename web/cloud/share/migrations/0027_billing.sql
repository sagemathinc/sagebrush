-- Payments (web/cloud/billing): which Stripe customer and subscription are an account's, and nothing Stripe itself knows
-- better: no amount, no card number, no address.  What an account may use isn't here but in its grants (0019, source
-- 'stripe').  Additive only: read by no older code.
CREATE TABLE billing_accounts (
  account_id TEXT PRIMARY KEY CHECK (length(account_id) BETWEEN 1 AND 100),
  customer_id TEXT NOT NULL UNIQUE CHECK (customer_id GLOB 'cus_*' AND length(customer_id) <= 255),
  subscription_id TEXT UNIQUE CHECK (subscription_id IS NULL OR (subscription_id GLOB 'sub_*' AND length(subscription_id) <= 255)),
  created_at INTEGER NOT NULL CHECK (typeof(created_at) = 'integer'),
  trial_at INTEGER CHECK (trial_at IS NULL OR typeof(trial_at) = 'integer'),       -- its one trial's start; never cleared
  state TEXT NOT NULL DEFAULT 'none' CHECK (length(state) <= 40),                  -- what the last look at Stripe said (plan.ts)
  checked_at INTEGER CHECK (checked_at IS NULL OR typeof(checked_at) = 'integer'), -- when that was
  fence TEXT NOT NULL CHECK (length(fence) = 26)  -- new at every write: a look that began before another's write writes nothing
);
CREATE INDEX billing_accounts_checked ON billing_accounts(checked_at) WHERE subscription_id IS NOT NULL;

-- One trial a card: Stripe's fingerprint of it (the same for one card number, whoever pays with it), and whose trial it
-- was.  Kept when the account is closed, with the account's hash in place of its id.
CREATE TABLE billing_trial_cards (
  fingerprint TEXT PRIMARY KEY CHECK (length(fingerprint) BETWEEN 1 AND 100),
  account_id TEXT NOT NULL CHECK (length(account_id) BETWEEN 1 AND 100),
  at INTEGER NOT NULL CHECK (typeof(at) = 'integer')
);

-- The payment pages opened at Stripe: one open at a time for an account, and a few a day (the limits are the code's).
CREATE TABLE billing_checkouts (
  session_id TEXT PRIMARY KEY CHECK (session_id GLOB 'cs_*' AND length(session_id) <= 255),
  account_id TEXT NOT NULL CHECK (length(account_id) BETWEEN 1 AND 100),
  created_at INTEGER NOT NULL CHECK (typeof(created_at) = 'integer'),
  expires_at INTEGER NOT NULL CHECK (typeof(expires_at) = 'integer')
);
CREATE INDEX billing_checkouts_account ON billing_checkouts(account_id, created_at);
CREATE INDEX billing_checkouts_at ON billing_checkouts(created_at);

-- Customers of closed accounts, to be deleted at Stripe, which ends their subscription at once and any payment page still
-- open.  Written in the very transaction that closes the account (share/server.ts closing), so an account can't be gone
-- and its card still be charged because Stripe wasn't reached: a row stays until Stripe has said yes.  It names no account.
CREATE TABLE billing_closed (
  customer_id TEXT PRIMARY KEY CHECK (customer_id GLOB 'cus_*' AND length(customer_id) <= 255),
  created_at INTEGER NOT NULL CHECK (typeof(created_at) = 'integer')
);
