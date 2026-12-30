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
  over_id TEXT CHECK (over_id IS NULL OR length(over_id) <= 255),                  -- a subscription that gets no plan ever again; why is in state
  eu_at INTEGER CHECK (eu_at IS NULL OR typeof(eu_at) = 'integer'),                -- when a card from the EU was first seen; never cleared (tax)
  checked_at INTEGER CHECK (checked_at IS NULL OR typeof(checked_at) = 'integer'), -- when that was
  fence TEXT NOT NULL CHECK (length(fence) = 26)  -- new at every write: a look that began before another's write writes nothing
);
CREATE INDEX billing_accounts_checked ON billing_accounts(checked_at) WHERE subscription_id IS NOT NULL;

-- One trial a card and one an account: Stripe's fingerprint of the card (the same for one card number, whoever pays with
-- it), and whose trial it was, with which subscription.  Kept when the account is closed, with the account's hash in place
-- of its id and no subscription, for as long as plan.ts forgetCards is told.
CREATE TABLE billing_trial_cards (
  fingerprint TEXT PRIMARY KEY CHECK (length(fingerprint) BETWEEN 1 AND 100),
  account_id TEXT NOT NULL UNIQUE CHECK (length(account_id) BETWEEN 1 AND 100),
  subscription_id TEXT CHECK (subscription_id IS NULL OR length(subscription_id) <= 255),
  at INTEGER NOT NULL CHECK (typeof(at) = 'integer'),
  closed_at INTEGER CHECK (closed_at IS NULL OR typeof(closed_at) = 'integer')     -- when that account was closed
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

-- What must end at Stripe, so that nobody is charged for nothing: a closed account's customer, to be deleted there, which
-- ends its subscription and any payment page still open; or a subscription whose account gets no plan for it.  Or a
-- subscription that is only to stop (how 'end'): it runs to the end of what is paid, and no month follows.  Written in
-- the very transaction that closes the account (share/server.ts closing) or takes the plan (billing/plan.ts): a row stays
-- until Stripe has said yes, whether or not it was reached at that moment.  It names no account.
CREATE TABLE billing_ends (
  id TEXT PRIMARY KEY CHECK ((id GLOB 'cus_*' OR id GLOB 'sub_*') AND length(id) <= 255),
  how TEXT NOT NULL DEFAULT 'now' CHECK (how = 'now' OR (how = 'end' AND id GLOB 'sub_*')),
  created_at INTEGER NOT NULL CHECK (typeof(created_at) = 'integer'),
  tried_at INTEGER CHECK (tried_at IS NULL OR typeof(tried_at) = 'integer')  -- the last try: the one tried longest ago is next
);
