-- The VAT number that a business in the EU gives before it pays (web/cloud/billing/vat.ts).  The number is kept at Stripe; here
-- is only what Stripe says of it, for an admin.  Additive only: read by no older code.
-- It must be on a site before the server that comes with it, also where payments are off: closing an account deletes from here.
CREATE TABLE billing_vat (
  account_id TEXT PRIMARY KEY CHECK (length(account_id) BETWEEN 1 AND 100),
  mark TEXT NOT NULL CHECK (length(mark) = 64),                                        -- a hash of the number with the account
  state TEXT NOT NULL CHECK (state IN ('pending', 'verified', 'unverified', 'unavailable')),
  at INTEGER NOT NULL CHECK (typeof(at) = 'integer'),                                  -- since when it stands like that
  asked_at INTEGER CHECK (asked_at IS NULL OR typeof(asked_at) = 'integer'),           -- the last time the daily run asked
  ok_at INTEGER CHECK (ok_at IS NULL OR typeof(ok_at) = 'integer'),                    -- an admin said yes to it all the same
  ok_by TEXT CHECK (ok_by IS NULL OR length(ok_by) = 64)                               -- who, by hash
);
CREATE INDEX billing_vat_state ON billing_vat(state, at) WHERE state != 'verified';
-- (the same hash with its payment page, for the days that a page is kept: two tabs go by the same number)
ALTER TABLE billing_checkouts ADD COLUMN vat TEXT CHECK (vat IS NULL OR length(vat) = 64);
-- (the person thought better of it: it can't be paid with any more)
ALTER TABLE billing_checkouts ADD COLUMN dropped_at INTEGER CHECK (dropped_at IS NULL OR typeof(dropped_at) = 'integer');
-- (a subscription was begun with it: once that is over, it takes another page to buy again)
ALTER TABLE billing_checkouts ADD COLUMN used_at INTEGER CHECK (used_at IS NULL OR typeof(used_at) = 'integer');

-- (a subscription that never was the account's plan: begun beside another, or after the person had taken their yes back)
ALTER TABLE billing_over ADD COLUMN never INTEGER NOT NULL DEFAULT 0 CHECK (never IN (0, 1));

-- When something was last said in the log that is said once a day.
CREATE TABLE billing_said (
  what TEXT PRIMARY KEY CHECK (length(what) BETWEEN 1 AND 40),
  at INTEGER NOT NULL CHECK (typeof(at) = 'integer')
);

-- How often an account asked for something that is looked up at Stripe, in the minute that began at `since` (server.ts).
CREATE TABLE billing_asks (
  account_id TEXT NOT NULL CHECK (length(account_id) BETWEEN 1 AND 100),
  what TEXT NOT NULL CHECK (what IN ('act', 'plan')),
  since INTEGER NOT NULL CHECK (typeof(since) = 'integer'),
  n INTEGER NOT NULL CHECK (typeof(n) = 'integer' AND n > 0),
  PRIMARY KEY (account_id, what)
) WITHOUT ROWID;
CREATE INDEX billing_asks_since ON billing_asks(since);

-- What a person said yes to before they paid: which words the page showed (terms.ts WORDS), which amounts and days, with which
-- card and VAT number (each as a hash), and when.  What is taken is held against it (buy.ts asAgreed).
-- Kept when the account is closed, with its hash in place of its id.
CREATE TABLE billing_agreed (
  account_id TEXT NOT NULL CHECK (length(account_id) BETWEEN 1 AND 100),
  quote TEXT NOT NULL CHECK (length(quote) = 32),
  words TEXT NOT NULL CHECK (length(words) BETWEEN 1 AND 40),
  shown TEXT NOT NULL CHECK (length(shown) <= 1000),
  at INTEGER NOT NULL CHECK (typeof(at) = 'integer'),
  last_at INTEGER NOT NULL CHECK (typeof(last_at) = 'integer'),                        -- the last time it was said again
  dropped_at INTEGER CHECK (dropped_at IS NULL OR typeof(dropped_at) = 'integer'),     -- the person took it back
  name TEXT CHECK (name IS NULL OR length(name) <= 100),                               -- the request to Stripe that follows, until its answer is here
  PRIMARY KEY (account_id, quote, words)
);

-- A payment that went through after the person had cancelled (web/cloud/billing/late.ts): a row for each, open until we and the
-- buyer were told.  What is owed for it is in billing_owed.  Kept when the account is closed, with its hash in place of its id.
CREATE TABLE billing_late (
  charge_id TEXT PRIMARY KEY CHECK (charge_id GLOB 'ch_*' AND length(charge_id) <= 255),
  account_id TEXT NOT NULL CHECK (length(account_id) BETWEEN 1 AND 100),
  cents INTEGER NOT NULL CHECK (typeof(cents) = 'integer' AND cents > 0),
  cancelled_at INTEGER NOT NULL CHECK (typeof(cancelled_at) = 'integer'),
  paid_at INTEGER NOT NULL CHECK (typeof(paid_at) = 'integer'),
  at INTEGER NOT NULL CHECK (typeof(at) = 'integer'),
  us_at INTEGER CHECK (us_at IS NULL OR typeof(us_at) = 'integer'),
  buyer_at INTEGER CHECK (buyer_at IS NULL OR typeof(buyer_at) = 'integer')
);
CREATE INDEX billing_late_open ON billing_late(at) WHERE us_at IS NULL OR buyer_at IS NULL;

-- Whose turn it is among an account's requests about buying (web/cloud/billing/lease.ts).
CREATE TABLE billing_turns (
  account_id TEXT PRIMARY KEY CHECK (length(account_id) BETWEEN 1 AND 100),
  holder TEXT NOT NULL CHECK (length(holder) = 26),
  until INTEGER NOT NULL CHECK (typeof(until) = 'integer')
);
