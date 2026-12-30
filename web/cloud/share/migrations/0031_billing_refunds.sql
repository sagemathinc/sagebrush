-- Payments given back by an admin (web/cloud/billing/refund.ts).  A row is written before Stripe is asked, and its id is
-- the name of the request there: asked again, it is the same refund, never a second one.  Additive only: read by no older code.
-- It must be on a site before the server that comes with it, also where payments are off: closing an account writes here.
CREATE TABLE billing_refunds (
  id TEXT PRIMARY KEY CHECK (length(id) = 26),
  charge_id TEXT NOT NULL CHECK (charge_id GLOB 'ch_*' AND length(charge_id) <= 255),
  customer_id TEXT NOT NULL CHECK (customer_id GLOB 'cus_*' AND length(customer_id) <= 255),
  account_id TEXT NOT NULL CHECK (length(account_id) BETWEEN 1 AND 100),              -- its hash, once it's closed
  cents INTEGER NOT NULL CHECK (typeof(cents) = 'integer' AND cents > 0),             -- all that was left of the payment
  why TEXT NOT NULL CHECK (length(why) BETWEEN 1 AND 40),
  by_hash TEXT NOT NULL CHECK (length(by_hash) = 64),                                 -- the admin, by hash
  at INTEGER NOT NULL CHECK (typeof(at) = 'integer'),
  state TEXT NOT NULL DEFAULT 'asked' CHECK (state IN ('asked', 'pending', 'done', 'failed')),  -- asked: Stripe's answer isn't known
  refund_id TEXT CHECK (refund_id IS NULL OR length(refund_id) <= 255),
  told_at INTEGER CHECK (told_at IS NULL OR typeof(told_at) = 'integer')              -- when Stripe last said how it stands
);
-- (one for a payment, unless Stripe said that it failed)
CREATE UNIQUE INDEX billing_refunds_charge ON billing_refunds(charge_id) WHERE state != 'failed';
CREATE INDEX billing_refunds_at ON billing_refunds(at);
CREATE INDEX billing_refunds_account ON billing_refunds(account_id);

-- Another trial, allowed by an admin: once, for one account, for 30 days.  The account's first trial and its card's stay as
-- they are written down.
CREATE TABLE billing_trials_allowed (
  account_id TEXT PRIMARY KEY CHECK (length(account_id) BETWEEN 1 AND 100),
  by_hash TEXT NOT NULL CHECK (length(by_hash) = 64),
  at INTEGER NOT NULL CHECK (typeof(at) = 'integer'),
  until INTEGER NOT NULL CHECK (typeof(until) = 'integer' AND until > at),
  used_by TEXT CHECK (used_by IS NULL OR (used_by GLOB 'sub_*' AND length(used_by) <= 255))
);
