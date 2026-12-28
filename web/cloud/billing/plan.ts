// From what a customer has at Stripe to what the account may use: a plan or a trial is a grant (share/grants.ts, source
// 'stripe'), as an admin's is, so everything that asks for a plan asks one table.  look() reads Stripe, decides, and
// writes the grant; it is the only writer, whoever calls it: a message from Stripe, the person coming back from Stripe's
// page, or the daily look.  Calling it again, or twice at once, changes nothing more.
import type { D1 } from "../share/server.ts";
import { newGrantId } from "../share/grants.ts";
import type { Charge, Stripe, Subscription } from "./stripe.ts";

const GB = 1e9, DAY = 86400;
/** The first payment (cents), all of it credited to the first month. */
export const FIRST_CENTS = 500;
export const TRIAL_BYTES = 20 * GB;
export const PLAN_BYTES = 100 * GB;
/** How long a plan outlasts what is paid for (seconds): Stripe's next message may be late, never the person's fault. */
export const SLACK_S = 2 * DAY;
/** How long a plan goes on after a charge that failed, from the month's first day. */
export const FAILED_CARD_S = 7 * DAY;
/** Where we don't sell to people yet: the EU, by the country that issued the card (ISO 3166-1). */
const EU = new Set("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE".split(" "));

export type State =
  | "trial" | "plan" | "late" // (a grant; "late": the last charge failed, and there are some days left)
  | "ended" | "unpaid" | "refunded" | "disputed" | "fraud" | "country" | "card" | "blocked"; // (none, and why)
/** No plan, whatever is paid from now on: so nothing more may be charged, and the subscription ends at Stripe too. */
export const REFUSED: ReadonlySet<State> = new Set(["refunded", "disputed", "fraud", "country", "card", "blocked"]);
export type Decision = { state: State; until: number; bytes: number } | { state: State; until: null };
export interface Facts {
  sub: Subscription;
  /** what was paid for this subscription, never for an earlier one of the same customer: oldest first */
  charges: Charge[];
  /** a bank's warning about one of them */
  warned: boolean;
}

/** What the account may use at `now` (seconds), from what Stripe says alone. */
export function decide({ sub, charges, warned }: Facts, now: number): Decision {
  const none = (state: State): Decision => ({ state, until: null });
  const first = charges[0];
  if (!first || first.captured < FIRST_CENTS) return none("unpaid");
  if (warned) return none("fraud");
  if (charges.some((c) => c.disputed)) return none("disputed");
  if (first.refunded > 0) return none("refunded");
  if (first.card?.country && EU.has(first.card.country)) return none("country");
  const give = (state: State, until: number, bytes: number): Decision => (until > now ? { state, until, bytes } : none("ended"));
  // (one that is ending ends on its day; one that goes on has the slack)
  const slack = sub.ending ? 0 : SLACK_S;
  if (sub.status === "trialing") return sub.trialEnd === null ? none("ended") : give("trial", sub.trialEnd + slack, TRIAL_BYTES);
  if (sub.status === "active") return give("plan", sub.periodEnd + slack, PLAN_BYTES);
  if (sub.status === "past_due") {
    // (the room of what was paid for: after a trial that no month followed, the trial's)
    const month = sub.trialEnd === null || charges.some((c) => c.at >= sub.trialEnd!);
    return give("late", sub.periodStart + FAILED_CARD_S, month ? PLAN_BYTES : TRIAL_BYTES);
  }
  return none("ended");
}

/** Everything decide() needs, from Stripe. */
export async function facts(stripe: Stripe, customer: string, subscription: string): Promise<Facts> {
  const [sub, charges] = await Promise.all([stripe.subscription(subscription), stripe.charges(subscription, customer)]);
  if (sub.customer !== customer) throw new Error("the subscription is another customer's");
  // (the first charge, which opened the plan, and the last two: a warning comes within weeks of its charge)
  const ask = [...new Set([charges[0], ...charges.slice(-2)].filter(Boolean).map((c) => c.id))];
  return { sub, charges, warned: (await Promise.all(ask.map((c) => stripe.warned(c)))).includes(true) };
}

type Row = { customer_id: string; subscription_id: string | null; fence: string; blocked: number };
/**
 * Reads what `account` has at Stripe and makes its grant say so.  null: it has no subscription.  Throws when Stripe or the
 * database can't be read, and then nothing was changed: a plan never ends because we couldn't ask.
 */
export async function look(db: D1, stripe: Stripe, account: string, nowS: () => number): Promise<State | null> {
  for (let i = 0; i < 5; i++) {
    // (the fence is read before Stripe is: whoever writes in between has asked later than we have, and we ask again)
    const row = await db.prepare("SELECT customer_id, subscription_id, fence, EXISTS (SELECT 1 FROM accounts a WHERE a.account_id = ?1 AND a.disabled IS NOT NULL) AS blocked FROM billing_accounts WHERE account_id = ?1").bind(account).first<Row>();
    if (!row?.subscription_id) return null;
    const f = await facts(stripe, row.customer_id, row.subscription_id), now = nowS();
    let d = decide(f, now);
    const card = f.charges[0]?.card?.fingerprint ?? null;
    // (one trial a card: a way to pay without a fingerprint gets none)
    const whose = async () => (card === null ? "?" : ((await db.prepare("SELECT account_id FROM billing_trial_cards WHERE fingerprint = ?1").bind(card).first<{ account_id: string }>())?.account_id ?? null));
    // (an account that an admin shut out can't use a plan, so it isn't charged for one)
    if (row.blocked === 1) d = { state: "blocked", until: null };
    if (d.state === "trial" && ![null, account].includes(await whose())) d = { state: "card", until: null };
    const over = f.sub.status === "canceled" || f.sub.status === "incomplete_expired";
    if (!(await write(db, account, row, d, card, now, REFUSED.has(d.state) && !over))) continue;
    // (another account took this card's trial between the question and the write, which then gave no grant: once more)
    if (d.state === "trial" && (await whose()) !== account) continue;
    return d.state;
  }
  throw new Error("others kept writing");
}

/** How many of them one run ends, and after how long one that won't end is said in the log (seconds). */
const END_MAX = 50, END_LATE_S = DAY;
/**
 * Ends at Stripe what must end there (migration 0027).  One that Stripe doesn't end now stays on the list, behind those
 * that weren't tried for longer, so none keeps another from its turn.  How many are left.
 */
export async function endAtStripe(db: D1, stripe: Stripe, now: number): Promise<number> {
  const l = (await db.prepare("SELECT id, created_at FROM billing_ends ORDER BY COALESCE(tried_at, 0), created_at, id LIMIT ?1").bind(END_MAX).all<{ id: string; created_at: number }>()).results;
  for (const e of l) {
    try {
      await stripe.end(e.id);
      await db.prepare("DELETE FROM billing_ends WHERE id = ?1").bind(e.id).run();
    } catch {
      await db.prepare("UPDATE billing_ends SET tried_at = ?2 WHERE id = ?1").bind(e.id, now).run();
      // (a person has to look: somebody may still be charged for nothing)
      if (now - e.created_at > END_LATE_S) console.log(JSON.stringify({ code: "billing_not_ended", id: e.id, since: e.created_at }));
    }
  }
  return (await db.prepare("SELECT COUNT(*) AS n FROM billing_ends").first<{ n: number }>())?.n ?? 0;
}

/** Forgets the trial cards of accounts closed more than `keepS` seconds ago; null: none, they are kept.  How many. */
export async function forgetCards(db: D1, now: number, keepS: number | null): Promise<number> {
  if (keepS === null) return 0;
  if (!Number.isSafeInteger(keepS) || keepS < DAY) throw new Error("cards are kept for a day at least");
  const r = await db.prepare("DELETE FROM billing_trial_cards WHERE closed_at < ?1").bind(now - keepS).run();
  return Number((r as { meta?: { changes?: number } })?.meta?.changes ?? 0);
}

/** Writes the decision in one transaction; false: somebody wrote since `row` was read, and nothing was written. */
async function write(db: D1, account: string, row: Row, d: Decision, card: string | null, now: number, end: boolean): Promise<boolean> {
  const fence = newGrantId(), grant = newGrantId();
  // (the grant this account should have now: its own, of this end and this room; none where there is no plan)
  const until = d.until ?? -1, bytes = d.until === null ? -1 : d.bytes, trial = d.state === "trial" ? 1 : 0;
  const OURS = "EXISTS (SELECT 1 FROM billing_accounts WHERE account_id = ?1 AND fence = ?2)";
  const RIGHT = "source = 'stripe' AND account_id = ?1 AND revoked_at IS NULL AND valid_until = ?3 AND storage_bytes = ?4";
  const WRONG = "source = 'stripe' AND account_id = ?1 AND revoked_at IS NULL AND NOT (valid_until = ?3 AND storage_bytes = ?4)";
  const r = await db.batch([
    db.prepare("UPDATE billing_accounts SET fence = ?2, state = ?3, checked_at = ?4 WHERE account_id = ?1 AND fence = ?5 AND subscription_id = ?6")
      .bind(account, fence, d.state, now, row.fence, row.subscription_id),
    ...(end ? [db.prepare(`INSERT INTO billing_ends (id, created_at) SELECT ?3, ?4 WHERE ${OURS} ON CONFLICT DO NOTHING`).bind(account, fence, row.subscription_id, now)] : []),
    ...(trial ? [
      db.prepare(`INSERT INTO billing_trial_cards (fingerprint, account_id, at) SELECT ?3, ?1, ?4 WHERE ${OURS} ON CONFLICT (fingerprint) DO NOTHING`).bind(account, fence, card, now),
      db.prepare("UPDATE billing_accounts SET trial_at = COALESCE(trial_at, ?4) WHERE account_id = ?1 AND fence = ?2 AND EXISTS (SELECT 1 FROM billing_trial_cards WHERE fingerprint = ?3 AND account_id = ?1)").bind(account, fence, card, now),
    ] : []),
    db.prepare(`INSERT INTO grant_audit (grant_id, at, actor, action, detail) SELECT id, ?5, 'stripe', 'revoke', ?6 FROM grants WHERE ${WRONG} AND ${OURS}`).bind(account, fence, until, bytes, now, d.state),
    db.prepare(`UPDATE grants SET revoked_at = ?5, revoked_by = 'stripe', revoke_reason = ?6 WHERE ${WRONG} AND ${OURS}`).bind(account, fence, until, bytes, now, d.state),
    ...(d.until === null ? [] : [
      // (its reference: the subscription, and its own id, so that one taken back can be given again)
      db.prepare(`INSERT INTO grants (id, account_id, storage_bytes, remote, valid_from, valid_until, source, source_ref, created_at, created_by)
        SELECT ?5, ?1, ?4, 1, ?6, ?3, 'stripe', ?7 || ':' || ?5, ?6, 'stripe'
        WHERE ${OURS} AND NOT EXISTS (SELECT 1 FROM grants WHERE ${RIGHT})
        AND EXISTS (SELECT 1 FROM accounts WHERE account_id = ?1 AND deleting IS NULL)
        AND (?8 = 0 OR EXISTS (SELECT 1 FROM billing_trial_cards WHERE fingerprint = ?9 AND account_id = ?1))`)
        .bind(account, fence, until, bytes, grant, now, row.subscription_id, trial, card),
      db.prepare("INSERT INTO grant_audit (grant_id, at, actor, action, detail) SELECT ?1, ?2, 'stripe', 'create', ?3 WHERE EXISTS (SELECT 1 FROM grants WHERE id = ?1)").bind(grant, now, d.state),
    ]),
  ]);
  return Number((r[0] as { meta?: { changes?: number } })?.meta?.changes ?? 0) === 1;
}
