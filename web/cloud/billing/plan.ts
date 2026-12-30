// From what a customer has at Stripe to what the account may use: a plan or a trial is a grant (share/grants.ts, source
// 'stripe'), as an admin's is, so everything that asks for a plan asks one table.  look() reads Stripe, decides, and
// writes the grant; it is the only writer, whoever calls it: a message from Stripe, the person coming back from Stripe's
// page, or the daily look.  Calling it again, or twice at once, changes nothing more.
import type { D1 } from "../share/server.ts";
import { newGrantId } from "../share/grants.ts";
import { NOW_WINS } from "./block.ts";
import type { Charge, Stripe, Subscription } from "./stripe.ts";
import type { Terms } from "./terms.ts";

const DAY = 86400;
/** How long a plan outlasts what is paid for (seconds): Stripe's next message may be late, never the person's fault. */
export const SLACK_S = 2 * DAY;
/** How long a plan goes on after a charge that failed, from the month's first day.  Stripe tries again for a week and then
 * ends the subscription, as it is set there; this is for the day that it isn't. */
export const FAILED_CARD_S = 10 * DAY;
/** After how long a first payment that is still checked is said in the log at every look: a person has to decide (seconds). */
export const REVIEW_LATE_S = 7 * DAY;
/** Where we don't sell to people yet: the EU, by the country that issued the card (ISO 3166-1). */
export const EU: ReadonlySet<string> = new Set("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE".split(" "));

export type State =
  | "trial" | "plan" | "late" // (a grant; "late": the last charge failed, and there are some days left)
  | "review" | "disputed" | "paused" // (none for now, and why: it may come back by itself)
  | "ended" | "unpaid" | "short" | "refunded" | "country" | "card" | "blocked"; // (none, and why)
/** No plan with this subscription ever again, whatever is paid from now on or put right: so nothing more may be charged,
 * and it ends at Stripe too.  Who comes back starts a new one.  Neither a dispute nor a bank's warning is such a reason. */
const REFUSED: ReadonlySet<State> = new Set(["short", "refunded", "country", "card", "blocked"]);
/** `stop`: it's a plan to the end of what is paid, and nothing may be taken for a next month. */
export type Decision = { state: State; until: number; bytes: number; stop: boolean } | { state: State; until: null };
export interface Facts {
  sub: Subscription;
  /** what was paid for this subscription, never for an earlier one of the same customer: oldest first */
  charges: Charge[];
  /** those of them that a bank has taken back, or may: a dispute that is open or lost */
  against: ReadonlySet<string>;
}

const inEU = (country: string | null | undefined) => !!country && EU.has(country);
/** Whether a card from the EU has paid, or would pay next. */
const sawEU = ({ sub, charges }: Facts) => inEU(sub.country) || charges.some((c) => inEU(c.card?.country));

/** What the account may use at `now` (seconds), from what Stripe says alone. */
export function decide(f: Facts, now: number, terms: Terms): Decision {
  const { sub, charges, against } = f, { trialBytes, planBytes } = terms;
  const none = (state: State): Decision => ({ state, until: null });
  const first = charges[0];
  if (!first) return none("unpaid");
  if (first.captured < terms.firstCents) return none("short");
  // (the first payment, given back in whole or in part.  A later one given back is goodwill of ours: the plan goes on, and
  // who wants to end it cancels)
  if (first.refunded > 0) return none("refunded");
  if (inEU(first.card?.country)) return none("country");
  // (its first payment is still checked: a plan once that is done)
  if (first.review) return none("review");
  // (a card from the EU later on, one that has paid or the one that would pay next: what is paid is kept to its end, and
  // nothing more is taken.  Where this month isn't paid yet, its end has come.  What a charge paid for is its invoice's
  // period, not the day it succeeded: an older month may be paid late)
  const stop = sawEU(f);
  const month = ["active", "past_due", "unpaid", "paused"].includes(sub.status);
  if (stop && month && !charges.some((c) => c.paidTo > sub.periodStart)) return none("country");
  // (one that has its end set ends then; one that goes on has the slack)
  const end = Math.min(sub.endsAt ?? Infinity, stop ? sub.periodEnd : Infinity);
  const give = (state: State, to: number, bytes: number): Decision => {
    const until = Math.min(to, end);
    return until > now ? { state, until, bytes, stop } : none("ended");
  };
  // (what is paid for now, but for what a bank has taken back, or may: that gives nothing meanwhile.  While nothing is taken
  // from the person, Stripe still says "active" of a month that nobody paid; and its invoice is void, so also after that)
  const running = sub.status === "trialing" || sub.status === "active", current = charges.filter((c) => c.paidTo > sub.periodStart);
  if (running && !current.some((c) => !against.has(c.id))) {
    if (current.length > 0) return none("disputed");
    if (sub.paused || against.size > 0) return none(against.size > 0 ? "disputed" : "paused");
    // (it goes on again: this month's charge may still be a moment away, or the month is one of those that were void)
    if (sub.status === "active" && charges.some((c) => c.disputed || c.reviewed)) return now < sub.periodStart + SLACK_S ? give("plan", sub.periodStart + SLACK_S, planBytes) : none("paused");
  }
  if (sub.status === "trialing") return sub.trialEnd === null ? none("ended") : give("trial", stop ? sub.trialEnd : sub.trialEnd + SLACK_S, trialBytes);
  if (sub.status === "active") return give("plan", sub.periodEnd + SLACK_S, planBytes);
  if (sub.status === "past_due") {
    // (the room of what was paid for: after a trial that no month followed, the trial's)
    const paid = sub.trialEnd === null || charges.some((c) => c.paidTo > sub.trialEnd!);
    return give("late", sub.periodStart + FAILED_CARD_S, paid ? planBytes : trialBytes);
  }
  return none("ended");
}

/** Everything decide() needs, from Stripe. */
export async function facts(stripe: Stripe, customer: string, subscription: string): Promise<Facts> {
  const [sub, charges] = await Promise.all([stripe.subscription(subscription), stripe.charges(subscription, customer)]);
  if (sub.customer !== customer) throw new Error("the subscription is another customer's");
  const against = new Set<string>();
  await Promise.all(charges.filter((c) => c.disputed).map(async (c) => { if ((await stripe.dispute(c.id)) !== "won") against.add(c.id); }));
  return { sub, charges, against };
}

type Row = { customer_id: string; subscription_id: string | null; state: State; over_id: string | null; eu_id: string | null; fence: string; blocked: number; allowed: number };
/** A trial that this card (?a) or this account (?b) had with another subscription (?c). */
const taken = (a: string, b: string, c: string) => `EXISTS (SELECT 1 FROM billing_trial_cards WHERE (fingerprint = ${a} OR account_id = ${b}) AND NOT (fingerprint = ${a} AND account_id = ${b} AND subscription_id IS ${c}))`;
/** An admin allowed this account another trial (refund.ts allowTrial), and none has used that: for the first one from now on. */
export const ALLOWED = "EXISTS (SELECT 1 FROM billing_trials_allowed t WHERE t.account_id = ?1 AND t.used_by IS NULL AND t.until > ?2)";
/** Whether a trial can't be had with this card, by this account, as one of them had its own; and nobody has allowed another. */
export const trialTaken = async (db: D1, account: string, card: string, now: number): Promise<boolean> =>
  (await db.prepare(`SELECT (${taken("?3", "?1", "''")} OR EXISTS (SELECT 1 FROM billing_trials_allowed WHERE account_id = ?1 AND used_by IS NOT NULL)) AND NOT ${ALLOWED} AS x`).bind(account, now, card).first<{ x: number }>())?.x === 1;
const BLOCKED = "EXISTS (SELECT 1 FROM accounts a WHERE a.account_id = ?1 AND a.disabled IS NOT NULL)";
/**
 * Reads what `account` has at Stripe and makes its grant say so.  null: it has no subscription.  Throws when Stripe or the
 * database can't be read, before anything is written: a plan never ends because we couldn't ask.
 */
export async function look(db: D1, stripe: Stripe, account: string, nowS: () => number, terms: Terms): Promise<State | null> {
  let asked = false;
  for (let i = 0; i < 5; i++) {
    // (the fence is read before Stripe is: whoever writes in between has asked later than we have, and we ask again)
    const row = await db.prepare(`SELECT customer_id, subscription_id, state, over_id, eu_id, fence, ${BLOCKED} AS blocked, EXISTS (SELECT 1 FROM billing_trials_allowed t WHERE t.account_id = ?1 AND t.used_by = subscription_id) AS allowed FROM billing_accounts WHERE account_id = ?1`).bind(account).first<Row>();
    if (!row?.subscription_id) return null;
    // (over for good: what Stripe says of it now changes nothing)
    if (row.over_id === row.subscription_id) return row.state;
    const f = await facts(stripe, row.customer_id, row.subscription_id), now = nowS();
    let d = decide(f, now, terms);
    // (the first payment was checked, and is approved: the trial has all its days from now on, as nobody could use it
    // before.  Where the check outlasted it, Stripe took nothing for the months since, and it has its trial now)
    const { trialStart, trialEnd } = f.sub, waited = d.state === "trial" || (d.state === "paused" && f.sub.status === "active" && f.charges.length === 1);
    if (!f.sub.moved && row.state === "review" && row.blocked === 0 && trialStart !== null && trialEnd !== null && waited) {
      await stripe.trialTo(f.sub.id, now + trialEnd - trialStart);
      continue;
    }
    // (a payment for this very month has come in, and Stripe doesn't call it paid yet: not over.  Asked once more; if it
    // still says so this throws, and we ask again later)
    if (d.state === "ended" && (f.sub.status === "past_due" || f.sub.status === "unpaid") && f.charges.some((c) => c.paidTo > f.sub.periodStart)) {
      if (asked) throw new Error("this month is paid, and the subscription doesn't say so");
      asked = true;
      continue;
    }
    // (an account that an admin shut out can't use a plan, so it isn't charged for one)
    if (row.blocked === 1) d = { state: "blocked", until: null };
    // (one trial a card and one an account, each with one subscription; a way to pay without a fingerprint gets none.  One that
    // an admin allowed is beside that, and the card and the account stay known for the trial they had)
    const card = f.charges[0]?.card?.fingerprint ?? null;
    if (d.state === "trial" && row.allowed === 0 && (card === null || (await db.prepare(`SELECT ${taken("?2", "?1", "?3")} AS x`).bind(account, card, row.subscription_id).first<{ x: number }>())?.x === 1)) d = { state: "card", until: null };
    // (false too when, since the row and the card were read, an admin shut the account out or let it in, or
    // the card's trial was taken or forgotten)
    const fence = await write(db, account, row, f, d, card, now);
    if (fence === null) continue;
    // (the first payment comes off the first month: set once, in the trial.  If Stripe doesn't do it this throws, as below)
    if (d.state === "trial" && terms.coupon && !f.sub.off) await stripe.firstOff(f.sub.id, terms.coupon);
    // (a person has to look: somebody has paid, and waits for what they paid for)
    if (d.state === "review" && now - f.charges[0].at > REVIEW_LATE_S) console.log(JSON.stringify({ code: "billing_review_open", id: f.sub.id, since: f.charges[0].at }));
    // (while a dispute is open, or lost, or the first payment is still checked, nothing more is taken; won, or approved, it
    // goes on by itself.  One that a person paused, where nothing was ever disputed or checked, is theirs.  If Stripe doesn't do it this throws, and the message comes again, or the next day)
    const ends = REFUSED.has(d.state) || f.sub.status === "canceled" || f.sub.status === "incomplete_expired";
    const wait = f.against.size > 0 || !!f.charges[0]?.review;
    if (!ends && f.charges.some((c) => c.disputed || c.reviewed) && f.sub.paused !== wait) {
      await stripe.pause(f.sub.id, wait);
      // (another look may have read Stripe before this change, or know more than we did: a new fence sends the first back to
      // read again, and where the second has written already, we do)
      const r = await db.prepare("UPDATE billing_accounts SET fence = ?3 WHERE account_id = ?1 AND fence = ?2").bind(account, fence, newGrantId()).run();
      if (Number((r as { meta?: { changes?: number } })?.meta?.changes ?? 0) !== 1) continue;
    }
    return d.state;
  }
  throw new Error("others kept writing");
}

/** How many of them one run ends, and after how long one that won't end is said in the log (seconds). */
const END_MAX = 50, END_LATE_S = DAY;
type End = { id: string; how: string; created_at: number; customer_id: string | null; charge_id: string | null; subscription_id: string | null };
/** (a closed account's customer that is only kept until what we owe it is settled: nothing to do before) */
const DUE = "(e.held_why IS NOT 'owed' OR NOT EXISTS (SELECT 1 FROM billing_owed o WHERE o.customer_id = e.id AND o.settled_at IS NULL))";
/**
 * Ends at Stripe what must end there, or stop with its period (migration 0027), and writes down what we owe back for it
 * (0028).  One that isn't done stays on the list, behind those that weren't tried for longer, so none keeps another from
 * its turn.  How many are left.
 *
 * Where Stripe doesn't say what is unused, a subscription ends all the same, so that nobody is charged again, and stays on
 * the list until it's written down.  A customer is deleted only once nothing is owed, as Stripe's documentation doesn't
 * say whether a payment can be given back after that; and once no invoice of its can still be paid.  Our key has
 * no right to void one: a person does.  The payments are read last, after nothing more can be paid.
 */
export async function endAtStripe(db: D1, stripe: Stripe, now: number, terms: Terms): Promise<number> {
  const l = (await db.prepare(`SELECT id, how, created_at, customer_id, charge_id, subscription_id FROM billing_ends e WHERE ${DUE} ORDER BY COALESCE(tried_at, 0), created_at, id LIMIT ?1`).bind(END_MAX).all<End>()).results;
  for (const e of l) {
    let code = "billing_not_ended";
    try {
      if (e.how === "end") await stripe.endWithPeriod(e.id);
      else {
        const customer = e.id.startsWith("cus_");
        // (asked before anything ends; its failure is thrown after)
        let gone = false, waits = false, failed: { x: unknown } | null = null;
        const ask = async (f: () => Promise<unknown>) => { try { await f(); } catch (x) { failed ??= { x }; } };
        await ask(async () => { ({ gone, waits } = await owe(db, stripe, e, now, terms)); });
        // (the customer may have to stay, so its subscriptions end by themselves: also one that we never heard of)
        if (customer) for (const s of await stripe.subscriptionsOf(e.id)) await stripe.end(s);
        else await stripe.end(e.id);
        // (an invoice that can still be paid keeps its customer; asked before the payments are read, so that one paid
        // in between is among them)
        let open = false;
        if (customer && !gone) await ask(async () => { open = await stripe.payable(e.id); });
        // (a payment may have come since the look, up to the moment it ended)
        if (e.customer_id) await ask(async () => { waits = (await paidLate(db, stripe, e.customer_id!, now, terms, customer ? null : e.id)) || waits; });
        if (failed) {
          code = "billing_owed_unknown";
          throw (failed as { x: unknown }).x;
        }
        // (a payment whose dispute is open: if it is won we owe it.  So this stays, and is asked for every day until the bank has
        // decided; and its customer stays till then too)
        const hold = (why: string) => db.prepare("UPDATE billing_ends SET held_at = COALESCE(held_at, ?2), held_why = ?3, tried_at = ?2 WHERE id = ?1").bind(e.id, now, why).run();
        if (waits && !customer) {
          await hold("owed");
          continue;
        }
        if (customer) {
          const held = open ? "open invoice" : waits ? "owed"
            : (await db.prepare("SELECT 1 AS x FROM billing_owed WHERE customer_id = ?1 AND settled_at IS NULL").bind(e.id).first()) ? "owed" : null;
          if (held) {
            await hold(held);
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

/** Whether the first payment bought something already: a month was paid after the trial, which had it as a discount; or
 * there was no trial, and it was a month itself (unless we refused it at once). */
function firstUsed(sub: Subscription, charges: Charge[], terms: Terms): boolean {
  if (sub.trialEnd !== null) return charges.some((c) => c.paidTo > sub.trialEnd!);
  return charges[0].captured >= terms.firstCents && !inEU(charges[0].card?.country);
}
/** What is left of a payment to give back (cents): nothing where its bank has taken it back; null: its dispute is open, and
 * nobody can say yet. */
async function left(stripe: Stripe, c: Charge): Promise<number | null> {
  const rest = Math.max(0, c.captured - c.refunded), how = c.disputed && rest > 0 ? await stripe.dispute(c.id) : "won";
  return how === "won" ? rest : how === "lost" ? 0 : null;
}

/** Writes down what we owe back for the subscription that ends, once: its first payment, where nobody has had anything for
 * it.  One that was listed before isn't listed again, settled or not.  `gone`: its customer is deleted already;
 * `waits`: its dispute is open, and it is asked for again (paidLate). */
async function owe(db: D1, stripe: Stripe, e: End, now: number, terms: Terms): Promise<{ gone: boolean; waits: boolean }> {
  if (!e.customer_id) return { gone: false, waits: false };
  const gone = await stripe.gone(e.customer_id);
  // (deleted already, by us a moment ago or by a person at Stripe)
  if (gone) console.log(JSON.stringify({ code: "billing_customer_gone", id: e.id }));
  // (a customer: the subscription it had as its account was closed.  An earlier one was seen to when it ended)
  const id = e.id.startsWith("sub_") ? e.id : e.subscription_id;
  if (id === null) return { gone, waits: false };
  let sub: Subscription, charges: Charge[];
  try {
    [sub, charges] = await Promise.all([stripe.subscription(id), stripe.charges(id, e.customer_id)]);
  } catch (x) {
    // (Stripe may say nothing more of a deleted customer's: the line above is what a person has to go by)
    if (gone && (x as { kind?: unknown })?.kind === "invalid") return { gone, waits: false };
    throw x;
  }
  const first = charges[0];
  const cents = first && !firstUsed(sub, charges, terms) ? await left(stripe, first) : 0;
  // (the account as the list names it at this moment: closing it puts its hash there)
  if (cents) await db.prepare(`INSERT INTO billing_owed (ref, customer_id, charge_id, account_id, cents, why, at)
    SELECT ?4, customer_id, ?4, account_id, ?2, why, ?3 FROM billing_ends WHERE id = ?1 ON CONFLICT DO NOTHING`).bind(e.id, cents, now, first.id).run();
  return { gone, waits: cents === null };
}

/** Writes down each payment for a subscription of this customer's (`only` one of them) that came after it was over; and
 * the first payment, where nothing had used that before: it was a discount in a month that was paid too late, or its dispute
 * was open then and has been won since.  Whether a dispute is still open. */
export async function paidLate(db: D1, stripe: Stripe, customer: string, now: number, terms: Terms, only: string | null = null): Promise<boolean> {
  const l = (await db.prepare("SELECT subscription_id AS sub, paid_n FROM billing_over WHERE customer_id = ?1 AND (?2 IS NULL OR subscription_id = ?2)").bind(customer, only).all<{ sub: string; paid_n: number }>()).results;
  let waits = false;
  for (const { sub, paid_n } of l) {
    const all = await stripe.charges(sub, customer), late = all.slice(paid_n);
    const before = all.slice(0, paid_n);
    if (late.length === 0 && !before[0]?.disputed) continue;
    const first = before.length > 0 && !firstUsed(await stripe.subscription(sub), before, terms) ? [before[0]] : [];
    for (const c of [...late, ...first]) {
      const cents = await left(stripe, c);
      if (cents === null) waits = true;
      else if (cents > 0) await db.prepare(`INSERT INTO billing_owed (ref, customer_id, charge_id, account_id, cents, why, at)
        SELECT ?2, customer_id, ?2, account_id, ?3, ?5, ?4 FROM billing_over WHERE subscription_id = ?1 ON CONFLICT DO NOTHING`).bind(sub, c.id, cents, now, late.length > 0 ? "paid after the end" : "dispute won").run();
    }
  }
  return waits;
}

/** Forgets the trial cards of accounts closed 12 months ago or more, by the calendar and counted on from the moment each
 * was closed: back from today, a run on February 29 would take one closed on March 1 a day early.  One closed on
 * February 29 goes on March 1 of the year after.  An account that is there (closed_at NULL) keeps its own.  How many. */
export async function forgetCards(db: D1, now: number): Promise<number> {
  const r = await db.prepare("DELETE FROM billing_trial_cards WHERE unixepoch(closed_at, 'unixepoch', '+12 months') <= ?1").bind(now).run();
  return Number((r as { meta?: { changes?: number } })?.meta?.changes ?? 0);
}

/** Why a subscription that we didn't refuse is over, as the list of what we owe says it (0028). */
function whyOver({ sub, charges }: Facts): string {
  if (sub.trialEnd === null || charges.length > 1) return "ended";
  return sub.periodStart >= sub.trialEnd ? "first charge failed" : "cancelled in the trial";
}

/** Writes the decision in one transaction, and gives the row's new fence; null: what it was made from has changed since, and nothing was written. */
async function write(db: D1, account: string, row: Row, f: Facts, d: Decision, card: string | null, now: number): Promise<string | null> {
  const fence = newGrantId(), grant = newGrantId();
  // (the grant this account should have now: its own, of this end and this room; none where there is no plan)
  const until = d.until ?? -1, bytes = d.until === null ? -1 : d.bytes, trial = d.state === "trial" && row.allowed === 0 ? 1 : 0, refused = REFUSED.has(d.state);
  const over = f.sub.status === "canceled" || f.sub.status === "incomplete_expired", stop = d.until !== null && d.stop;
  const eu = sawEU(f) ? 1 : 0;
  // (over for good: refused, ended at Stripe, or not paid in the days it had, so that no later month is charged either)
  const done = refused || over || (d.state === "ended" && (f.sub.status === "past_due" || f.sub.status === "unpaid"));
  // (what must happen at Stripe: it ends now, or it stops with its period where that isn't set yet.  One that has ended
  // there goes on the list as well: what it left unused is written down then, endAtStripe)
  const how = done ? "now" : stop && (f.sub.endsAt === null || f.sub.endsAt > f.sub.periodEnd) ? "end" : null;
  const SAME = `account_id = ?1 AND fence = ?2 AND subscription_id = ?3 AND ${BLOCKED} = ?4`;
  const OURS = "EXISTS (SELECT 1 FROM billing_accounts WHERE account_id = ?1 AND fence = ?2)";
  const RIGHT = "source = 'stripe' AND account_id = ?1 AND revoked_at IS NULL AND valid_until = ?3 AND storage_bytes = ?4 AND private_links = 1";
  const WRONG = "source = 'stripe' AND account_id = ?1 AND revoked_at IS NULL AND NOT (valid_until = ?3 AND storage_bytes = ?4 AND private_links IS 1)";
  // (the card first, then the row: a trial whose card is somebody else's changes no row, and then nothing else either)
  const l = [
    ...(trial ? [db.prepare(`INSERT INTO billing_trial_cards (fingerprint, account_id, subscription_id, at) SELECT ?5, ?1, ?3, ?6 WHERE EXISTS (SELECT 1 FROM billing_accounts WHERE ${SAME}) ON CONFLICT DO NOTHING`)
      .bind(account, row.fence, row.subscription_id, row.blocked, card, now)] : []),
    db.prepare(`UPDATE billing_accounts SET fence = ?5, state = ?6, checked_at = ?7, charge_id = ?12, paid_n = ?13, over_id = CASE WHEN ?8 = 1 THEN subscription_id ELSE over_id END,
      eu_at = CASE WHEN ?9 = 1 THEN COALESCE(eu_at, ?7) ELSE eu_at END, eu_id = CASE WHEN ?9 = 1 THEN subscription_id ELSE eu_id END, trial_at = CASE WHEN ?10 = 1 THEN COALESCE(trial_at, ?7) ELSE trial_at END
      WHERE ${SAME} AND (?10 = 0 OR EXISTS (SELECT 1 FROM billing_trial_cards c WHERE c.fingerprint = ?11 AND c.account_id = ?1 AND c.subscription_id = ?3))
      AND (?14 = 0 OR ${taken("?11", "?1", "?3")})`)
      .bind(account, row.fence, row.subscription_id, row.blocked, fence, d.state, now, done ? 1 : 0, eu, trial, card, f.charges[0]?.id ?? null, f.charges.length, d.state === "card" && card !== null ? 1 : 0),
    ...(how ? [db.prepare(`INSERT INTO billing_ends (id, how, created_at, customer_id, charge_id, account_id, why) SELECT ?3, ?4, ?5, ?6, ?7, ?1, ?8 WHERE ${OURS} ${NOW_WINS}`)
      .bind(account, fence, row.subscription_id, how, now, row.customer_id, f.charges[0]?.id ?? null, refused ? d.state : eu || row.eu_id === row.subscription_id ? "country" : whyOver(f))] : []),
    ...(done ? [db.prepare(`INSERT INTO billing_over (subscription_id, customer_id, account_id, paid_n, at) SELECT ?3, ?4, ?1, ?5, ?6 WHERE ${OURS} ON CONFLICT DO NOTHING`)
      .bind(account, fence, row.subscription_id, row.customer_id, f.charges.length, now)] : []),
    // (it was to stop for its next card, and that card was replaced before Stripe was told: it goes on)
    ...(eu ? [] : [db.prepare(`DELETE FROM billing_ends WHERE id = ?3 AND how = 'end' AND ${OURS}`).bind(account, fence, row.subscription_id)]),
    db.prepare(`INSERT INTO grant_audit (grant_id, at, actor, action, detail) SELECT id, ?5, 'stripe', 'revoke', ?6 FROM grants WHERE ${WRONG} AND ${OURS}`).bind(account, fence, until, bytes, now, d.state),
    db.prepare(`UPDATE grants SET revoked_at = ?5, revoked_by = 'stripe', revoke_reason = ?6 WHERE ${WRONG} AND ${OURS}`).bind(account, fence, until, bytes, now, d.state),
    ...(d.until === null ? [] : [
      // (its reference: the subscription, and its own id, so that one taken back can be given again)
      db.prepare(`INSERT INTO grants (id, account_id, storage_bytes, private_links, remote, valid_from, valid_until, source, source_ref, created_at, created_by)
        SELECT ?5, ?1, ?4, 1, 1, ?6, ?3, 'stripe', ?7 || ':' || ?5, ?6, 'stripe'
        WHERE ${OURS} AND NOT EXISTS (SELECT 1 FROM grants WHERE ${RIGHT})
        AND EXISTS (SELECT 1 FROM accounts WHERE account_id = ?1 AND deleting IS NULL)`)
        .bind(account, fence, until, bytes, grant, now, row.subscription_id),
      db.prepare("INSERT INTO grant_audit (grant_id, at, actor, action, detail) SELECT ?1, ?2, 'stripe', 'create', ?3 WHERE EXISTS (SELECT 1 FROM grants WHERE id = ?1)").bind(grant, now, d.state),
    ]),
  ];
  const r = await db.batch(l);
  return Number((r[trial] as { meta?: { changes?: number } })?.meta?.changes ?? 0) === 1 ? fence : null;
}
