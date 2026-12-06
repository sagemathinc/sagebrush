-- The fund ledger (class GPU budget design r5 §3 and §4, with r6 §D): funds, their groups, each member's weekly
-- allowance, reservations, usage segments, provider credits, closed months and platform overruns.  Every amount is
-- an integer in the fund's currency's minor units.  One FundLedger Durable Object per fund is the only writer of a
-- fund's rows (ledger.ts); each of its changes is one D1 batch, guarded by `fence`.
--
-- DEV only for now: no deployed Worker binds this database, and applying it to PROD needs William's OK for this file.

-- A guard: a batch inserts a row here exactly when one of its preconditions fails, and the CHECK then aborts the
-- whole batch (D1 runs a batch as one transaction).  The table stays empty.
CREATE TABLE fence (
  x INTEGER NOT NULL CONSTRAINT fund_fence CHECK (x = 0)
);

CREATE TABLE fund (
  fund_id TEXT PRIMARY KEY CHECK (length(fund_id) BETWEEN 1 AND 64),
  currency TEXT NOT NULL CHECK (currency IN ('GBP', 'EUR')),
  ceiling INTEGER NOT NULL CHECK (typeof(ceiling) = 'integer' AND ceiling BETWEEN 0 AND 1000000000000),
  starts_at INTEGER NOT NULL CHECK (typeof(starts_at) = 'integer'),
  ends_at INTEGER NOT NULL CHECK (typeof(ends_at) = 'integer' AND ends_at > starts_at),
  per_member_weekly_max INTEGER NOT NULL CHECK (typeof(per_member_weekly_max) = 'integer' AND per_member_weekly_max BETWEEN 0 AND ceiling),
  markup_bp INTEGER NOT NULL CHECK (typeof(markup_bp) = 'integer' AND markup_bp BETWEEN 0 AND 100000),
  -- what the fund has paid out (settled usage, less provider credits) and what it holds for running resources
  spent INTEGER NOT NULL DEFAULT 0 CHECK (typeof(spent) = 'integer' AND spent >= 0),
  reserved INTEGER NOT NULL DEFAULT 0 CHECK (typeof(reserved) = 'integer' AND reserved >= 0),
  generation INTEGER NOT NULL DEFAULT 1 CHECK (generation >= 1),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created INTEGER NOT NULL,
  CHECK (spent + reserved <= ceiling)
);

CREATE TABLE fund_group (
  fund_id TEXT NOT NULL REFERENCES fund (fund_id),
  group_id TEXT NOT NULL CHECK (length(group_id) BETWEEN 1 AND 128),
  manager TEXT NOT NULL CHECK (length(manager) BETWEEN 1 AND 128),
  weekly_max INTEGER NOT NULL CHECK (typeof(weekly_max) = 'integer' AND weekly_max >= 0),
  seat_ceiling INTEGER NOT NULL CHECK (typeof(seat_ceiling) = 'integer' AND seat_ceiling BETWEEN 0 AND 10000),
  tz TEXT NOT NULL CHECK (length(tz) BETWEEN 1 AND 64),
  -- the manager's group-wide weekly amount, and the version every change of it or of an override must name
  default_amount INTEGER NOT NULL DEFAULT 0 CHECK (typeof(default_amount) = 'integer' AND default_amount >= 0),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  PRIMARY KEY (fund_id, group_id)
);

-- per-member overrides of the group's amount (0 revokes a member's budget)
CREATE TABLE member_amount (
  fund_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  account TEXT NOT NULL CHECK (length(account) BETWEEN 1 AND 128),
  amount INTEGER NOT NULL CHECK (typeof(amount) = 'integer' AND amount >= 0),
  PRIMARY KEY (fund_id, group_id, account),
  FOREIGN KEY (fund_id, group_id) REFERENCES fund_group (fund_id, group_id)
);

-- one per member per week (ISO week in the group's time zone, e.g. 2026-W48); no carry-over
CREATE TABLE allowance (
  fund_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  account TEXT NOT NULL,
  week TEXT NOT NULL CHECK (length(week) = 8),
  ceiling INTEGER NOT NULL CHECK (typeof(ceiling) = 'integer' AND ceiling >= 0),
  spent INTEGER NOT NULL DEFAULT 0 CHECK (typeof(spent) = 'integer' AND spent >= 0),
  reserved INTEGER NOT NULL DEFAULT 0 CHECK (typeof(reserved) = 'integer' AND reserved >= 0),
  generation INTEGER NOT NULL DEFAULT 1 CHECK (generation >= 1),
  PRIMARY KEY (fund_id, group_id, account, week),
  FOREIGN KEY (fund_id, group_id) REFERENCES fund_group (fund_id, group_id)
);

-- money held for one running resource: reserved before any provider call, charged only by settlement
CREATE TABLE reservation (
  res_id TEXT PRIMARY KEY,
  fund_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  account TEXT NOT NULL,
  week TEXT NOT NULL,
  resource_id TEXT NOT NULL CHECK (length(resource_id) BETWEEN 1 AND 128),
  resource_gen INTEGER NOT NULL CHECK (resource_gen >= 1),
  -- what it still holds (each settlement moves its charge out of here into spent)
  held INTEGER NOT NULL CHECK (typeof(held) = 'integer' AND held >= 0),
  authorized_until INTEGER NOT NULL,
  -- the generations it was made under: a renewal must still match them
  fund_gen INTEGER NOT NULL,
  allowance_gen INTEGER NOT NULL,
  renewals INTEGER NOT NULL DEFAULT 0 CHECK (renewals >= 0),
  -- the idle stop's one save window (r6 §D.3, §C.7): at most once per run
  save_window INTEGER NOT NULL DEFAULT 0 CHECK (save_window IN (0, 1)),
  -- active: may renew; ended: no more renewals (it stays until settled and released); uncertain: a provider reply was
  -- lost, so its money stays held; closed: released
  state TEXT NOT NULL CHECK (state IN ('active', 'ended', 'uncertain', 'closed')),
  created INTEGER NOT NULL,
  FOREIGN KEY (fund_id, group_id, account, week) REFERENCES allowance (fund_id, group_id, account, week)
);
CREATE INDEX reservation_by_allowance ON reservation (fund_id, group_id, account, week, state);

-- usage, written once per business key (resource, generation, interval index)
CREATE TABLE segment (
  resource_id TEXT NOT NULL,
  resource_gen INTEGER NOT NULL,
  interval_idx INTEGER NOT NULL CHECK (interval_idx >= 0),
  res_id TEXT NOT NULL REFERENCES reservation (res_id),
  fund_id TEXT NOT NULL,
  -- what the provider-observed interval costs at the quote plus markup, what was charged against the reservation,
  -- and the rest, which is the platform's (an overrun row), never the member's or the institution's
  cost INTEGER NOT NULL CHECK (typeof(cost) = 'integer' AND cost >= 0),
  charged INTEGER NOT NULL CHECK (typeof(charged) = 'integer' AND charged BETWEEN 0 AND cost),
  month TEXT NOT NULL CHECK (length(month) = 7),
  at INTEGER NOT NULL,
  PRIMARY KEY (resource_id, resource_gen, interval_idx)
);
CREATE INDEX segment_by_month ON segment (fund_id, month);

-- a provider's credit goes back to the fund for its period, never to an allowance
CREATE TABLE credit (
  fund_id TEXT NOT NULL REFERENCES fund (fund_id),
  ref TEXT NOT NULL CHECK (length(ref) BETWEEN 1 AND 128),
  amount INTEGER NOT NULL CHECK (typeof(amount) = 'integer' AND amount > 0),
  month TEXT NOT NULL CHECK (length(month) = 7),
  at INTEGER NOT NULL,
  PRIMARY KEY (fund_id, ref)
);

-- a closed month (closed in order, after it ends).  Invoicing is on the cumulative NET: the institution is owed
-- min(max(net to date, 0), ceiling) in total, where net = settled charges - provider credits through this month.
-- The month invoices what that adds to the months before it; when credits make it fall, nothing is invoiced and the
-- shortfall is credit_carry, owed back to the institution (it is used up by later usage, and what is left at the
-- fund's end is a credit note through the payer's BillingCustomer queue).  Closing twice is a no-op on the key.
CREATE TABLE month_close (
  fund_id TEXT NOT NULL REFERENCES fund (fund_id),
  month TEXT NOT NULL CHECK (length(month) = 7),
  charged INTEGER NOT NULL CHECK (typeof(charged) = 'integer' AND charged >= 0),
  credited INTEGER NOT NULL CHECK (typeof(credited) = 'integer' AND credited >= 0),
  net_to_date INTEGER NOT NULL CHECK (typeof(net_to_date) = 'integer'),
  invoiced_total INTEGER NOT NULL CHECK (typeof(invoiced_total) = 'integer' AND invoiced_total >= 0),
  credit_carry INTEGER NOT NULL CHECK (typeof(credit_carry) = 'integer' AND credit_carry >= 0),
  at INTEGER NOT NULL,
  CHECK (invoiced_total = 0 OR credit_carry = 0),
  PRIMARY KEY (fund_id, month)
);

-- the platform's own losses (cost past an authorization, net usage past the ceiling at a month's close, a
-- reconciliation's excess), visible to
-- operators and never on an institution's invoice or a member's spend; one row per business key
CREATE TABLE platform_overrun (
  fund_id TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('settle', 'month', 'reconcile')),
  ref TEXT NOT NULL CHECK (length(ref) BETWEEN 1 AND 160),
  amount INTEGER NOT NULL CHECK (typeof(amount) = 'integer' AND amount > 0),
  at INTEGER NOT NULL,
  PRIMARY KEY (fund_id, source, ref)
);
