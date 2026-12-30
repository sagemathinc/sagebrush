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
CREATE INDEX billing_owed_open ON billing_owed(customer_id) WHERE settled_at IS NULL;
CREATE INDEX billing_owed_account ON billing_owed(account_id);

-- The subscriptions that are over for good, and how many payments were seen before that: one that comes later, by a try
-- of Stripe's at that very moment or by the link in its mail, bought nothing and is owed back.  Kept as long as the
-- customer is at Stripe.
CREATE TABLE billing_over (
  subscription_id TEXT PRIMARY KEY CHECK (subscription_id GLOB 'sub_*' AND length(subscription_id) <= 255),
  customer_id TEXT NOT NULL CHECK (customer_id GLOB 'cus_*' AND length(customer_id) <= 255),
  account_id TEXT NOT NULL CHECK (length(account_id) BETWEEN 1 AND 100),                 -- its hash, once it's closed
  paid_n INTEGER NOT NULL CHECK (typeof(paid_n) = 'integer' AND paid_n >= 0),
  at INTEGER NOT NULL CHECK (typeof(at) = 'integer'),
  looked_at INTEGER CHECK (looked_at IS NULL OR typeof(looked_at) = 'integer')           -- the daily run's last look at its payments
);
CREATE INDEX billing_over_customer ON billing_over(customer_id);
CREATE INDEX billing_over_account ON billing_over(account_id);

-- How many payments the last look saw, and which subscription eu_at was last about.
ALTER TABLE billing_accounts ADD COLUMN paid_n INTEGER CHECK (paid_n IS NULL OR typeof(paid_n) = 'integer');
ALTER TABLE billing_accounts ADD COLUMN eu_id TEXT CHECK (eu_id IS NULL OR length(eu_id) <= 255);
-- The first charge of the account's subscription, which a refund needs.
ALTER TABLE billing_accounts ADD COLUMN charge_id TEXT CHECK (charge_id IS NULL OR (charge_id GLOB 'ch_*' AND length(charge_id) <= 255));

-- Whose it is that ends, and why: what is written to billing_owed then.
ALTER TABLE billing_ends ADD COLUMN customer_id TEXT CHECK (customer_id IS NULL OR (customer_id GLOB 'cus_*' AND length(customer_id) <= 255));
ALTER TABLE billing_ends ADD COLUMN charge_id TEXT CHECK (charge_id IS NULL OR (charge_id GLOB 'ch_*' AND length(charge_id) <= 255));
ALTER TABLE billing_ends ADD COLUMN account_id TEXT CHECK (account_id IS NULL OR length(account_id) BETWEEN 1 AND 100);
ALTER TABLE billing_ends ADD COLUMN why TEXT CHECK (why IS NULL OR length(why) BETWEEN 1 AND 40);
-- (a closed account's customer: the subscription it had then, the only one that its credit can be from)
ALTER TABLE billing_ends ADD COLUMN subscription_id TEXT CHECK (subscription_id IS NULL OR (subscription_id GLOB 'sub_*' AND length(subscription_id) <= 255));
-- (a closed account's customer whose subscriptions have ended, kept at Stripe since then, and what for: 'owed', until
-- that is settled; or 'open invoice', which could still be paid, until a person has voided it at Stripe)
ALTER TABLE billing_ends ADD COLUMN held_why TEXT CHECK (held_why IS NULL OR held_why IN ('owed', 'open invoice'));
ALTER TABLE billing_ends ADD COLUMN held_at INTEGER CHECK (held_at IS NULL OR typeof(held_at) = 'integer');
