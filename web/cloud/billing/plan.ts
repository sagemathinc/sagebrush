// From what a customer has at Stripe to what the account may use: a plan or a trial is a grant (share/grants.ts, source
// 'stripe'), as an admin's is, so everything that asks for a plan asks one table.  look() reads Stripe, decides, and
// writes the grant; it is the only writer, whoever calls it: a message from Stripe, the person coming back from Stripe's
// page, or the daily look.  Calling it again, or twice at once, changes nothing more.
import type { D1 } from "../share/server.ts";
import { newGrantId } from "../share/grants.ts";
import type { Charge, Stripe, Subscription } from "./stripe.ts";

const GB = 1e9, HOUR = 3600, DAY = 24 * HOUR;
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
  | "ended" | "unpaid" | "short" | "refunded" | "disputed" | "fraud" | "country" | "card" | "blocked"; // (none, and why)
/** No plan with this subscription ever again, whatever is paid from now on or put right: so nothing more may be charged,
 * and it ends at Stripe too.  Who comes back starts a new one. */
const REFUSED: ReadonlySet<State> = new Set(["short", "refunded", "disputed", "fraud", "country", "card", "blocked"]);
/** `stop`: it's a plan to the end of what is paid, and nothing may be taken for a next month. */
export type Decision = { state: State; until: number; bytes: number; stop: boolean } | { state: State; until: null };
export interface Facts {
  sub: Subscription;
  /** what was paid for this subscription, never for an earlier one of the same customer: oldest first */
  charges: Charge[];
  /** a bank's warning about one of them */
  warned: boolean;
}

const inEU = (country: string | null | undefined) => !!country && EU.has(country);
/** Whether a card from the EU has paid, or would pay next. */
const sawEU = ({ sub, charges }: Facts) => inEU(sub.country) || charges.some((c) => inEU(c.card?.country));

/** What the account may use at `now` (seconds), from what Stripe says alone. */
export function decide(f: Facts, now: number): Decision {
  const { sub, charges, warned } = f;
  const none = (state: State): Decision => ({ state, until: null });
  const first = charges[0];
  if (!first) return none("unpaid");
  if (first.captured < FIRST_CENTS) return none("short");
  if (warned) return none("fraud");
  if (charges.some((c) => c.disputed)) return none("disputed");
  // (the first payment, given back in whole or in part.  A later one given back is goodwill of ours: the plan goes on, and
  // who wants to end it cancels)
  if (first.refunded > 0) return none("refunded");
  if (inEU(first.card?.country)) return none("country");
  // (a card from the EU later on, one that has paid or the one that would pay next: what is paid is kept to its end, and
  // nothing more is taken.  Where this month isn't paid yet, its end has come)
  const stop = sawEU(f);
  // (an hour: a first payment may be made a moment before its month is said to begin)
  const month = sub.status === "active" || sub.status === "past_due";
  if (stop && month && !charges.some((c) => c.at >= sub.periodStart - HOUR)) return none("country");
  // (one that has its end set ends then; one that goes on has the slack)
  const end = Math.min(sub.endsAt ?? Infinity, stop ? sub.periodEnd : Infinity);
  const give = (state: State, to: number, bytes: number): Decision => {
    const until = Math.min(to, end);
    return until > now ? { state, until, bytes, stop } : none("ended");
  };
  if (sub.status === "trialing") return sub.trialEnd === null ? none("ended") : give("trial", stop ? sub.trialEnd : sub.trialEnd + SLACK_S, TRIAL_BYTES);
  if (sub.status === "active") return give("plan", sub.periodEnd + SLACK_S, PLAN_BYTES);
  if (sub.status === "past_due") {
    // (the room of what was paid for: after a trial that no month followed, the trial's)
    const paid = sub.trialEnd === null || charges.some((c) => c.at >= sub.trialEnd!);
    return give("late", sub.periodStart + FAILED_CARD_S, paid ? PLAN_BYTES : TRIAL_BYTES);
  }
  return none("ended");
}

/** How long after a charge its bank may still warn of it, with room to spare (seconds): disputes have 120 days. */
export const WARN_S = 180 * DAY;
/** Everything decide() needs, from Stripe. */
export async function facts(stripe: Stripe, customer: string, subscription: string, now: number): Promise<Facts> {
  const [sub, charges] = await Promise.all([stripe.subscription(subscription), stripe.charges(subscription, customer)]);
  if (sub.customer !== customer) throw new Error("the subscription is another customer's");
  // (the first charge, which opened the plan, and every one that a warning may still come for; one seen before has ended
  // the subscription for good, so it needn't be found again)
  const ask = charges.filter((c, i) => i === 0 || c.at > now - WARN_S);
  return { sub, charges, warned: (await Promise.all(ask.map((c) => stripe.warned(c.id)))).includes(true) };
}

type Row = { customer_id: string; subscription_id: string | null; state: State; over_id: string | null; eu_id: string | null; fence: string; blocked: number };
const BLOCKED = "EXISTS (SELECT 1 FROM accounts a WHERE a.account_id = ?1 AND a.disabled IS NOT NULL)";
/**
 * Reads what `account` has at Stripe and makes its grant say so.  null: it has no subscription.  Throws when Stripe or the
 * database can't be read, before anything is written: a plan never ends because we couldn't ask.
 */
export async function look(db: D1, stripe: Stripe, account: string, nowS: () => number): Promise<State | null> {
  for (let i = 0; i < 5; i++) {
    // (the fence is read before Stripe is: whoever writes in between has asked later than we have, and we ask again)
    const row = await db.prepare(`SELECT customer_id, subscription_id, state, over_id, eu_id, fence, ${BLOCKED} AS blocked FROM billing_accounts WHERE account_id = ?1`).bind(account).first<Row>();
    if (!row?.subscription_id) return null;
    // (over for good: what Stripe says of it now changes nothing)
    if (row.over_id === row.subscription_id) return row.state;
    const f = await facts(stripe, row.customer_id, row.subscription_id, nowS()), now = nowS();
    let d = decide(f, now);
    // (an account that an admin shut out can't use a plan, so it isn't charged for one)
    if (row.blocked === 1) d = { state: "blocked", until: null };
    // (one trial a card and one an account, each with one subscription; a way to pay without a fingerprint gets none)
    const card = f.charges[0]?.card?.fingerprint ?? null;
    if (d.state === "trial" && (card === null || (await db.prepare("SELECT 1 AS x FROM billing_trial_cards WHERE (fingerprint = ?2 OR account_id = ?1) AND NOT (fingerprint = ?2 AND account_id = ?1 AND subscription_id IS ?3)").bind(account, card, row.subscription_id).first()))) d = { state: "card", until: null };
    // (false too when, since the row and the card were read, an admin shut the account out or let it in, or another
    // account took the card's trial)
    if (await write(db, account, row, f, d, card, now)) return d.state;
  }
  throw new Error("others kept writing");
}

/** How many of them one run ends, and after how long one that won't end is said in the log (seconds). */
const END_MAX = 50, END_LATE_S = DAY;
type End = { id: string; how: string; created_at: number; customer_id: string | null; charge_id: string | null };
/** (a closed account's customer that is only kept until what we owe it is settled: nothing to do before) */
const DUE = "(e.held_why IS NOT 'owed' OR NOT EXISTS (SELECT 1 FROM billing_owed o WHERE o.customer_id = e.id AND o.settled_at IS NULL))";
/**
 * Ends at Stripe what must end there, or stop with its period (migration 0027), and writes down what we owe back for it
 * (0028).  One that isn't done stays on the list, behind those that weren't tried for longer, so none keeps another from
 * its turn.  How many are left.
 *
 * Where Stripe doesn't say what is unused, a subscription ends all the same, so that nobody is charged again, and stays on
 * the list until it's written down.  A customer is deleted only once nothing is owed, as Stripe's documentation doesn't
 * say whether a payment can be given back after that; and once no invoice of its can still be paid.  Our key can't void
 * one, since it could then void CoCalc's: a person does.
 */
export async function endAtStripe(db: D1, stripe: Stripe, now: number): Promise<number> {
  const l = (await db.prepare(`SELECT id, how, created_at, customer_id, charge_id FROM billing_ends e WHERE ${DUE} ORDER BY COALESCE(tried_at, 0), created_at, id LIMIT ?1`).bind(END_MAX).all<End>()).results;
  for (const e of l) {
    let code = "billing_not_ended";
    try {
      if (e.how === "end") await stripe.endWithPeriod(e.id);
      else {
        const customer = e.id.startsWith("cus_");
        // (asked before anything ends; its failure is thrown after)
        let gone = false, failed: { x: unknown } | null = null;
        const ask = async (f: () => Promise<unknown>) => { try { await f(); } catch (x) { failed ??= { x }; } };
        await ask(async () => { gone = await owe(db, stripe, e, now); });
        // (the customer may have to stay, so its subscriptions end by themselves: also one that we never heard of)
        if (customer) for (const s of await stripe.subscriptionsOf(e.id)) await stripe.end(s);
        else await stripe.end(e.id);
        // (a payment may have come since the look, up to the moment it ended)
        if (e.customer_id) await ask(() => paidLate(db, stripe, e.customer_id!, now, customer ? null : e.id));
        if (failed) {
          code = "billing_owed_unknown";
          throw (failed as { x: unknown }).x;
        }
        if (customer) {
          const held = !gone && (await stripe.payable(e.id)) ? "open invoice"
            : (await db.prepare("SELECT 1 AS x FROM billing_owed WHERE customer_id = ?1 AND settled_at IS NULL").bind(e.id).first()) ? "owed" : null;
          if (held) {
            await db.prepare("UPDATE billing_ends SET held_at = COALESCE(held_at, ?2), held_why = ?3, tried_at = ?2 WHERE id = ?1").bind(e.id, now, held).run();
            continue;
          }
          await stripe.end(e.id);
          await db.prepare("DELETE FROM billing_over WHERE customer_id = ?1").bind(e.id).run();
        }
      }
      // (`how`: meanwhile it may have become one that must end now)
      await db.prepare("DELETE FROM billing_ends WHERE id = ?1 AND how = ?2").bind(e.id, e.how).run();
    } catch {
      await db.prepare("UPDATE billing_ends SET tried_at = ?2 WHERE id = ?1").bind(e.id, now).run();
      // (a person has to look: somebody may still be charged for nothing, or be owed what nobody knows of)
      if (now - e.created_at > END_LATE_S) console.log(JSON.stringify({ code, id: e.id, since: e.created_at }));
    }
  }
  return (await db.prepare(`SELECT COUNT(*) AS n FROM billing_ends e WHERE ${DUE}`).first<{ n: number }>())?.n ?? 0;
}

/** Writes down what we owe back for what ends, once: a payment that was listed before isn't listed again, settled or not.
 * Whether its customer is deleted already. */
async function owe(db: D1, stripe: Stripe, e: End, now: number): Promise<boolean> {
  if (!e.customer_id) return false;
  const cents = await stripe.unused(e.customer_id, e.charge_id);
  // (deleted already, by us a moment ago or by a person at Stripe: then only that person knows)
  if (cents === null) console.log(JSON.stringify({ code: "billing_customer_gone", id: e.id }));
  // (the account as the list names it at this moment: closing it puts its hash there)
  if (cents) await db.prepare(`INSERT INTO billing_owed (ref, customer_id, charge_id, account_id, cents, why, at)
    SELECT COALESCE(charge_id, customer_id), customer_id, charge_id, account_id, ?2, why, ?3 FROM billing_ends WHERE id = ?1 ON CONFLICT DO NOTHING`).bind(e.id, cents, now).run();
  return cents === null;
}

/** Writes down each payment for a subscription of this customer's (`only` one of them) that came after it was over, and the
 * credit that went into the same invoice, under the first payment, which it came from. */
export async function paidLate(db: D1, stripe: Stripe, customer: string, now: number, only: string | null = null): Promise<void> {
  const l = (await db.prepare("SELECT subscription_id AS sub, paid_n FROM billing_over WHERE customer_id = ?1 AND (?2 IS NULL OR subscription_id = ?2)").bind(customer, only).all<{ sub: string; paid_n: number }>()).results;
  for (const { sub, paid_n } of l) {
    const all = await stripe.charges(sub, customer);
    const put = async (c: Charge, most: number) => {
      const cents = c.disputed ? 0 : Math.min(most, c.captured - c.refunded);
      if (cents > 0) await db.prepare(`INSERT INTO billing_owed (ref, customer_id, charge_id, account_id, cents, why, at)
        SELECT ?2, customer_id, ?2, account_id, ?3, 'paid after the end', ?4 FROM billing_over WHERE subscription_id = ?1 ON CONFLICT DO NOTHING`).bind(sub, c.id, cents, now).run();
    };
    for (const c of all.slice(paid_n)) {
      await put(c, Infinity);
      if (c !== all[0]) await put(all[0], c.credit);
    }
  }
}

/** Forgets the trial cards of accounts closed more than `keepS` seconds ago; null: none, they are kept.  How many. */
export async function forgetCards(db: D1, now: number, keepS: number | null): Promise<number> {
  if (keepS === null) return 0;
  if (!Number.isSafeInteger(keepS) || keepS < DAY) throw new Error("cards are kept for a day at least");
  const r = await db.prepare("DELETE FROM billing_trial_cards WHERE closed_at < ?1").bind(now - keepS).run();
  return Number((r as { meta?: { changes?: number } })?.meta?.changes ?? 0);
}

/** Why a subscription that we didn't refuse is over, as the list of what we owe says it (0028). */
function whyOver({ sub, charges }: Facts): string {
  if (sub.trialEnd === null || charges.length > 1) return "ended";
  return sub.periodStart >= sub.trialEnd ? "first charge failed" : "cancelled in the trial";
}

/** Writes the decision in one transaction; false: what it was made from has changed since, and nothing was written. */
async function write(db: D1, account: string, row: Row, f: Facts, d: Decision, card: string | null, now: number): Promise<boolean> {
  const fence = newGrantId(), grant = newGrantId();
  // (the grant this account should have now: its own, of this end and this room; none where there is no plan)
  const until = d.until ?? -1, bytes = d.until === null ? -1 : d.bytes, trial = d.state === "trial" ? 1 : 0, refused = REFUSED.has(d.state);
  const over = f.sub.status === "canceled" || f.sub.status === "incomplete_expired", stop = d.until !== null && d.stop;
  const eu = sawEU(f) ? 1 : 0;
  // (over for good: refused, ended at Stripe, or not paid in the days it had, so that no later month is charged either)
  const done = refused || over || (d.state === "ended" && (f.sub.status === "past_due" || f.sub.status === "unpaid"));
  // (what must happen at Stripe: it ends now, or it stops with its period where that isn't set yet.  One that has ended
  // there goes on the list as well: what it left unused is written down then, endAtStripe)
  const how = done ? "now" : stop && (f.sub.endsAt === null || f.sub.endsAt > f.sub.periodEnd) ? "end" : null;
  const SAME = `account_id = ?1 AND fence = ?2 AND subscription_id = ?3 AND ${BLOCKED} = ?4`;
  const OURS = "EXISTS (SELECT 1 FROM billing_accounts WHERE account_id = ?1 AND fence = ?2)";
  const RIGHT = "source = 'stripe' AND account_id = ?1 AND revoked_at IS NULL AND valid_until = ?3 AND storage_bytes = ?4";
  const WRONG = "source = 'stripe' AND account_id = ?1 AND revoked_at IS NULL AND NOT (valid_until = ?3 AND storage_bytes = ?4)";
  // (the card first, then the row: a trial whose card is somebody else's changes no row, and then nothing else either)
  const l = [
    ...(trial ? [db.prepare(`INSERT INTO billing_trial_cards (fingerprint, account_id, subscription_id, at) SELECT ?5, ?1, ?3, ?6 WHERE EXISTS (SELECT 1 FROM billing_accounts WHERE ${SAME}) ON CONFLICT DO NOTHING`)
      .bind(account, row.fence, row.subscription_id, row.blocked, card, now)] : []),
    db.prepare(`UPDATE billing_accounts SET fence = ?5, state = ?6, checked_at = ?7, charge_id = ?12, paid_n = ?13, over_id = CASE WHEN ?8 = 1 THEN subscription_id ELSE over_id END,
      eu_at = CASE WHEN ?9 = 1 THEN COALESCE(eu_at, ?7) ELSE eu_at END, eu_id = CASE WHEN ?9 = 1 THEN subscription_id ELSE eu_id END, trial_at = CASE WHEN ?10 = 1 THEN COALESCE(trial_at, ?7) ELSE trial_at END
      WHERE ${SAME} AND (?10 = 0 OR EXISTS (SELECT 1 FROM billing_trial_cards c WHERE c.fingerprint = ?11 AND c.account_id = ?1 AND c.subscription_id = ?3))`)
      .bind(account, row.fence, row.subscription_id, row.blocked, fence, d.state, now, done ? 1 : 0, eu, trial, card, f.charges[0]?.id ?? null, f.charges.length),
    // (one that was only to stop with its period may have to end now; never the reverse)
    ...(how ? [db.prepare(`INSERT INTO billing_ends (id, how, created_at, customer_id, charge_id, account_id, why) SELECT ?3, ?4, ?5, ?6, ?7, ?1, ?8 WHERE ${OURS}
      ON CONFLICT (id) DO UPDATE SET how = 'now', created_at = excluded.created_at, tried_at = NULL, charge_id = excluded.charge_id, why = excluded.why WHERE how = 'end' AND excluded.how = 'now'`)
      .bind(account, fence, row.subscription_id, how, now, row.customer_id, f.charges[0]?.id ?? null, refused ? d.state : eu || row.eu_id === row.subscription_id ? "country" : whyOver(f))] : []),
    ...(done ? [db.prepare(`INSERT INTO billing_over (subscription_id, customer_id, account_id, paid_n, at) SELECT ?3, ?4, ?1, ?5, ?6 WHERE ${OURS} ON CONFLICT DO NOTHING`)
      .bind(account, fence, row.subscription_id, row.customer_id, f.charges.length, now)] : []),
    db.prepare(`INSERT INTO grant_audit (grant_id, at, actor, action, detail) SELECT id, ?5, 'stripe', 'revoke', ?6 FROM grants WHERE ${WRONG} AND ${OURS}`).bind(account, fence, until, bytes, now, d.state),
    db.prepare(`UPDATE grants SET revoked_at = ?5, revoked_by = 'stripe', revoke_reason = ?6 WHERE ${WRONG} AND ${OURS}`).bind(account, fence, until, bytes, now, d.state),
    ...(d.until === null ? [] : [
      // (its reference: the subscription, and its own id, so that one taken back can be given again)
      db.prepare(`INSERT INTO grants (id, account_id, storage_bytes, remote, valid_from, valid_until, source, source_ref, created_at, created_by)
        SELECT ?5, ?1, ?4, 1, ?6, ?3, 'stripe', ?7 || ':' || ?5, ?6, 'stripe'
        WHERE ${OURS} AND NOT EXISTS (SELECT 1 FROM grants WHERE ${RIGHT})
        AND EXISTS (SELECT 1 FROM accounts WHERE account_id = ?1 AND deleting IS NULL)`)
        .bind(account, fence, until, bytes, grant, now, row.subscription_id),
      db.prepare("INSERT INTO grant_audit (grant_id, at, actor, action, detail) SELECT ?1, ?2, 'stripe', 'create', ?3 WHERE EXISTS (SELECT 1 FROM grants WHERE id = ?1)").bind(grant, now, d.state),
    ]),
  ];
  const r = await db.batch(l);
  return Number((r[trial] as { meta?: { changes?: number } })?.meta?.changes ?? 0) === 1;
}
