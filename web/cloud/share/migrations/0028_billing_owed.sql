-- What we owe back: a first payment that nobody has had anything for, since its subscription ended before a month was paid
-- with it.  Written before its customer is deleted at Stripe (billing/plan.ts endAtStripe), and paid back by a person,
-- never by itself.  Additive only: read by no older code.
CREATE TABLE billing_owed (
  ref TEXT PRIMARY KEY CHECK (length(ref) <= 255),              -- the charge, or the customer where none is known: owed once
  customer_id TEXT NOT NULL CHECK (customer_id GLOB 'cus_*' AND length(customer_id) <= 255),
  charge_id TEXT CHECK (charge_id IS NULL OR (charge_id GLOB 'ch_*' AND length(charge_id) <= 255)),
  account_id TEXT NOT NULL CHECK (length(account_id) BETWEEN 1 AND 100),                 -- its hash, once it's closed
  cents INTEGER NOT NULL CHECK (typeof(cents) = 'integer' AND cents > 0),
  why TEXT NOT NULL CHECK (length(why) BETWEEN 1 AND 40),
  at INTEGER NOT NULL CHECK (typeof(at) = 'integer'),
  settled_at INTEGER CHECK (settled_at IS NULL OR typeof(settled_at) = 'integer')        -- when a person said it's done
);
-- (one customer's credit is one sum: it isn't listed again under another charge while it's still owed)
CREATE UNIQUE INDEX billing_owed_open ON billing_owed(customer_id) WHERE settled_at IS NULL;
CREATE INDEX billing_owed_account ON billing_owed(account_id);

-- The first charge of the account's subscription, which a refund needs.
ALTER TABLE billing_accounts ADD COLUMN charge_id TEXT CHECK (charge_id IS NULL OR (charge_id GLOB 'ch_*' AND length(charge_id) <= 255));

-- Whose it is that ends, and why: what is written to billing_owed then.
ALTER TABLE billing_ends ADD COLUMN customer_id TEXT CHECK (customer_id IS NULL OR (customer_id GLOB 'cus_*' AND length(customer_id) <= 255));
ALTER TABLE billing_ends ADD COLUMN charge_id TEXT CHECK (charge_id IS NULL OR (charge_id GLOB 'ch_*' AND length(charge_id) <= 255));
ALTER TABLE billing_ends ADD COLUMN account_id TEXT CHECK (account_id IS NULL OR length(account_id) BETWEEN 1 AND 100);
ALTER TABLE billing_ends ADD COLUMN why TEXT CHECK (why IS NULL OR length(why) BETWEEN 1 AND 40);
-- (a closed account's customer whose subscriptions have ended, kept at Stripe only until what is owed is settled)
ALTER TABLE billing_ends ADD COLUMN held_at INTEGER CHECK (held_at IS NULL OR typeof(held_at) = 'integer');
