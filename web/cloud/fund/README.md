# web/cloud/fund: the fund ledger

The money core of GPU budgets for funded groups (classes first): the class GPU budget design, r5 §3 and §4, with
r6 §D's ledger conditions. A **fund** (one payer's money, made by our admin) pays for its **groups'** members' GPU
time. Each member has a **weekly allowance** under the group's amount and the fund's caps. A running resource holds
money in a **reservation** before any provider call, and only provider-observed usage is ever **charged**.

**Status: DEV only.** No deployed Worker binds this ledger or its database (`test-fund.mjs` checks every deploy
config for that). Applying `migrations/0001_fund_ledger.sql` to PROD needs William's OK for that file. This holds
no money and calls no provider, Stripe or LMS. The provisioner, the instructor page and admin actions come later,
each with its own review. Invoicing stays with the payer's BillingCustomer queue (billing-design §2.4); this only
closes a month and freezes its total.

## The pieces

- `migrations/0001_fund_ledger.sql`: the tables:
  - `fund`, `fund_group`, `member_amount`, `allowance`, `reservation`, `segment`, `credit`, `month_close` and `platform_overrun`;
  - the empty `fence` table that guards every batch.

  Every amount is an integer in the fund currency's minor units.
- `ledger.ts`: `FundLedger`, one Durable Object per fund, **the only writer of that fund's rows**. An object refuses
  any fund but the first it serves. It can't stop a second object binding the same fund, so **every entry that
  reaches it must name the object by `idFromName(fund_id)`, with the fund id validated first**. The fences still
  hold if two objects race; the tests race two on purpose.
- `test-entry.ts`, `test-fund.mjs`: the tests, in Miniflare with a real D1 and the SQLite-backed object.

## How a change is made

Each operation runs one at a time in the fund's object. It reads what it needs, and refuses with a specific code
(`allowance_ceiling`, `stale_generation`, `busy`, ...). Then it commits as **one D1 batch**. The batch repeats every
precondition as a **fence** statement: `INSERT INTO fence SELECT 1 WHERE NOT coalesce((cond), 0)`. The `fence`
table's CHECK then aborts the whole batch when any condition is false, or NULL because a row is missing. So a
stale read can't half-write: a second instance of the object, or a condition that changed between the read and
the commit, both end up refused. The tests run each guarded operation a second time with its prechecks switched
off (a test-only seam), to show the fence alone refuses it.

## The rules it keeps

- **Invariants:**
  - per allowance, `spent + reserved <= ceiling` whenever money is added. A lowered ceiling applies to the next money added; nothing is clawed back;
  - per fund, `spent + reserved <= ceiling`, also a CHECK;
  - per group and week, at most `seat_ceiling` funded members, whose ceilings sum to at most `weekly_max`, and what they
    hold and have spent sums to at most `weekly_max` too. This is fenced on every write that can change either side:
    reserve, renew, save window, the manager's amounts, and our admin's caps. A lower cap is refused
    (`group_cap_below_allocated`) while this week's allocation is above it; nothing is clawed back, and the admin
    retries after the week turns;
  - per member, at most one reservation that may still bill (`active` or `uncertain`).
- **Allocation** (the group's manager): the version they saw must still be current. Each amount is at most the fund's per-member maximum. Overcommit is off: a full group at the amounts must fit the weekly maximum. A zero override funds no one and fills no seat. This week's allowances, as written, must fit too.
- **The manager is never a member:** our admin can't make a funded member the manager, and a manager's own reservation can't be made or renewed.
- **Generations:**
  - the kill switch bumps the fund's (and disables it);
  - a revocation bumps the member's allowance's.

  A renewal must match both, as its reservation was made. It must also be the reservation's next renewal number, in the same week, and within the fund's end.
- **The save window** (an idle stop's save, r6 §C.7): once per **run** (the resource and its generation, across all its reservations), at most `SAVE_WINDOW_MAX_MS` (5 minutes, a constant). It ends the reservation's renewals.
- **Settlement:** written once per business key (resource, generation, interval). What the reservation holds pays; the rest is a `platform_overrun` row, never the member's or the institution's. A key already used by another reservation is refused.
- **Uncertain reservations** (a lost provider reply) keep their money and block new starts until inventory answers. They are never released before that.
- **Provider credits** go back to the fund, once per ref, never to an allowance.
- **Reconciliation excess** is an overrun row, never a re-rating.
- **Months** belong to when a segment or credit is **written** (settled or credited), not when the usage ran. A closed month takes no new row (`month_closed`, by precheck and fence). Closing freezes the month's exact sums (a row written since the reads aborts the close). Months close in order, after they end; closing twice is a no-op.
- **Invoicing is on the cumulative net:** settled charges less credits, through the month. The institution owes $\min(\max(\text{net}, 0), \text{ceiling})$ in all, and each month invoices what that adds to the months before. When credits make it fall, the month invoices nothing and records `credit_carry`, owed back. Later usage uses it up; what is left at the fund's end (`creditCarry`) is a credit note through the BillingCustomer queue. `creditCarry` reports the carry after the latest **closed** month, so the credit note is issued only once every month through the fund's `ends_at` is closed; a credit in an unclosed final month would otherwise be missed. Net usage past the ceiling, which the fund's own invariant prevents, would be a month overrun.

## Tests

    node web/cloud/fund/test-fund.mjs     (after `cd web/cloud/site && npm ci`)

The rows are design §7's Caps, Money and Concurrency rows, plus controlled races between two objects bound to one fund (test-only pause points), in both orders. Also covered: the week boundary, the fund's end, the save window, uncertainty, one fund per object, ISO weeks in a time zone, and that no deploy config binds the ledger. After each scenario, the books must balance: the fund's totals equal its allowances', its live reservations' and its segments', less credits. Every group's every week must also be within its seats and weekly maximum.
