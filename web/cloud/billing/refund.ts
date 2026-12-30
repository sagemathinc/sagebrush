// Giving a payment back: for /admin, by a person, never by itself.
//
// - Always all that is left of a payment, never a part, as its tax goes back with it.
// - The request is written down (billing_refunds) before Stripe is asked, and its id is its name there: asked
//   again it is the same refund.  Stripe remembers a name for a day; after that it is only read, never sent again.
// - A key of its own (STRIPE_REFUND_KEY), used by nothing but these functions: the site's key can't give anything back.
//   No message of Stripe's and no daily run comes here with it.
// - The page names a payment by an id of ours; which charge that is, and that it is one of ours, is read anew here.
// - The first payment given back ends the plan (plan.ts); a later one changes nothing about it.
import type { D1 } from "../share/server.ts";
import { newGrantId } from "../share/grants.ts";
import { look } from "./plan.ts";
import { Stripe, StripeError, type Charge, type Fetch, type Refund } from "./stripe.ts";
import { payments, text, type Terms, type TermsEnv } from "./terms.ts";

const DAY = 86400;
/** The most that is given back in a day here; more than that is done at Stripe, by hand. */
export const REFUNDS_A_DAY = 20, REFUND_CENTS_A_DAY = 20_000;
/** For how long a request may be sent again under its name (seconds): Stripe forgets a name after a day. */
const AGAIN_S = 23 * 3600;
/** For how long another trial that was allowed can be begun (seconds). */
export const TRIAL_ALLOWED_S = 30 * DAY;
export const WHYS = ["asked for", "bought by mistake", "not sold there", "fraud", "other"] as const;
export type Why = (typeof WHYS)[number];

export interface RefundEnv extends TermsEnv { STRIPE_REFUND_KEY?: string }
export interface Desk { db: D1; stripe: Stripe; refunds: Stripe; terms: Terms; nowS: () => number }
/** null: payments are off, or there is no key for this. */
export function deskOf(env: RefundEnv, deps: { fetch?: Fetch; nowS?: () => number } = {}): Desk | null {
  const p = payments(env), key = text(env.STRIPE_REFUND_KEY).trim();
  // (the same key twice would give the site's own the right to do this)
  if (typeof p === "string" || !key || key === p.key) return null;
  try {
    return { db: p.db, terms: p.terms, stripe: new Stripe({ key: p.key, live: p.live }, deps.fetch), refunds: new Stripe({ key, live: p.live }, deps.fetch), nowS: () => deps.nowS?.() ?? Math.floor(Date.now() / 1000) };
  } catch {
    return null;
  }
}

export interface Payment {
  /** ours; nothing of Stripe's */
  id: string;
  at: number;
  /** what was paid, its tax in it; and what of it is still here */
  cents: number;
  left: number;
  /** the first of its plan: giving it back ends the plan, where that still runs */
  first: boolean;
  card: { last4: string } | null;
  /** its bank has taken it back, or may: nothing is given back twice */
  disputed: boolean;
  /** how giving it back stands, once somebody asked for that here */
  back: { state: "asked" | "pending" | "done" | "failed"; at: number; why: string } | null;
}
type Found = Payment & { charge: string; customer: string };
type Row = { id: string; charge_id: string; customer_id: string; account_id: string; cents: number; why: string; at: number; state: "asked" | "pending" | "done" | "failed"; refund_id: string | null };

const nameOf = async (charge: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("payment\n" + charge)))].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);

/** What an account has paid, the newest first.  `account`: its id, or the hash that a closed one is known by. */
async function find({ db, stripe }: Desk, account: string): Promise<Found[]> {
  const subs = (await db.prepare(`SELECT subscription_id AS sub, customer_id AS customer FROM billing_accounts WHERE account_id = ?1 AND subscription_id IS NOT NULL
    UNION SELECT subscription_id, customer_id FROM billing_over WHERE account_id = ?1`).bind(account).all<{ sub: string; customer: string }>()).results;
  const back = new Map((await db.prepare("SELECT * FROM billing_refunds WHERE account_id = ?1 ORDER BY at, id").bind(account).all<Row>()).results.map((r) => [r.charge_id, r]));
  const all = await Promise.all(subs.map(async ({ sub, customer }) => (await stripe.charges(sub, customer)).map((c: Charge, i) => ({ c, customer, first: i === 0 }))));
  return (await Promise.all(all.flat().map(async ({ c, customer, first }) => {
    const r = back.get(c.id);
    return { id: await nameOf(c.id), at: c.at, cents: c.captured, left: Math.max(0, c.captured - c.refunded), first, card: c.last4 ? { last4: c.last4 } : null, disputed: c.disputed, back: r ? { state: r.state, at: r.at, why: r.why } : null, charge: c.id, customer };
  }))).sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1));
}
export async function paymentsOf(desk: Desk, account: string): Promise<Payment[]> {
  return (await find(desk, account)).map(({ charge: _, customer: __, ...p }) => p);
}

export type Owed = { account: string; cents: number; why: string; at: number; payment: string | null };
/** What we owe and nobody has given back yet, the oldest first. */
export async function owedList(db: D1, most = 200): Promise<Owed[]> {
  const l = (await db.prepare("SELECT account_id AS account, cents, why, at, charge_id FROM billing_owed WHERE settled_at IS NULL ORDER BY at, ref LIMIT ?1").bind(most).all<Omit<Owed, "payment"> & { charge_id: string | null }>()).results;
  return Promise.all(l.map(async ({ charge_id, ...o }) => ({ ...o, payment: charge_id ? await nameOf(charge_id) : null })));
}

/** done, pending (the bank takes its time), failed (Stripe said no: a person may ask anew), asked (Stripe's answer isn't known:
 * asking again is safe).  Or why nothing was asked. */
export type Given = "done" | "pending" | "failed" | "asked" | "no_payment" | "nothing_left" | "disputed" | "too_many";

/** Gives back all that is left of a payment.  `by`: the admin's hash. */
export async function giveBack(desk: Desk, account: string, payment: string, by: string, why: Why): Promise<Given> {
  const { db, nowS } = desk, now = nowS();
  const p = (await find(desk, account)).find((x) => x.id === payment);
  if (!p) return "no_payment";
  const row = () => db.prepare("SELECT * FROM billing_refunds WHERE charge_id = ?1 AND state != 'failed'").bind(p.charge).first<Row>();
  let r = await row();
  if (!r) {
    if (p.left === 0) return "nothing_left";
    if (p.disputed) return "disputed";
    // (counted in the very statement that writes it: two at once are never one too many)
    await db.prepare(`INSERT INTO billing_refunds (id, charge_id, customer_id, account_id, cents, why, by_hash, at) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
      WHERE (SELECT COUNT(*) < ?10 AND COALESCE(SUM(cents), 0) + ?5 <= ?11 FROM billing_refunds WHERE at > ?9) ON CONFLICT DO NOTHING`)
      .bind(newGrantId(), p.charge, p.customer, account, p.left, why, by, now, now - DAY, REFUNDS_A_DAY, REFUND_CENTS_A_DAY).run();
    r = await row();
    if (!r) return "too_many";
  }
  if (r.state === "done") return "done";
  const state = await ask(desk, r, now);
  await db.prepare("UPDATE billing_refunds SET state = ?2, refund_id = COALESCE(?3, refund_id), told_at = ?4 WHERE id = ?1 AND state IN ('asked', 'pending')").bind(r.id, state.state, state.refund, now).run();
  if (state.state === "done") await settled(db, r.charge_id, now);
  // (the first payment's plan ends now, not at the next message.  What was given back stays so if this fails: the message
  // or the daily look comes)
  if (state.state !== "failed" && state.state !== "asked") await look(db, desk.stripe, account, nowS, desk.terms).catch(() => {});
  return state.state;
}
const HOW: Record<Refund["status"], Row["state"]> = { succeeded: "done", pending: "pending", requires_action: "pending", failed: "failed", canceled: "failed" };
async function ask({ refunds }: Desk, r: Row, now: number): Promise<{ state: Row["state"]; refund: string | null }> {
  const is = (x: Refund) => ({ state: HOW[x.status], refund: x.id });
  const known = async () => (await refunds.refundsOf(r.charge_id)).find((x) => x.ours === r.id);
  try {
    if (r.state === "asked" && now - r.at < AGAIN_S) {
      try {
        return is(await refunds.refund(r.charge_id, r.id));
      } catch (e) {
        if (!(e instanceof StripeError) || e.kind !== "invalid") throw e;
      }
    }
    // (sent before, or refused: what Stripe has of it.  Nothing there: it was never done, and a person may ask anew)
    const x = await known();
    return x ? is(x) : { state: "failed", refund: null };
  } catch (e) {
    if (!(e instanceof StripeError)) throw e;
    return { state: r.state, refund: null };
  }
}
const settled = (db: D1, charge: string, now: number) => db.prepare("UPDATE billing_owed SET settled_at = ?2 WHERE charge_id = ?1 AND settled_at IS NULL").bind(charge, now).run();

/** Another trial for this account, though it or its card had one: once, within 30 days.  false: it has a plan now, or is
 * closed or shut out. */
export async function allowTrial(db: D1, account: string, by: string, now: number): Promise<boolean> {
  const r = await db.prepare(`INSERT INTO billing_trials_allowed (account_id, by_hash, at, until) SELECT ?1, ?2, ?3, ?4
    WHERE EXISTS (SELECT 1 FROM accounts WHERE account_id = ?1 AND disabled IS NULL AND deleting IS NULL) AND NOT EXISTS (SELECT 1 FROM billing_accounts WHERE account_id = ?1 AND subscription_id IS NOT NULL AND subscription_id IS NOT over_id)
    ON CONFLICT (account_id) DO UPDATE SET by_hash = excluded.by_hash, at = excluded.at, until = excluded.until, used_by = NULL`).bind(account, by, now, now + TRIAL_ALLOWED_S).run();
  return Number((r as { meta?: { changes?: number } })?.meta?.changes ?? 0) === 1;
}

/** The daily run's part, with the site's own key, which only reads: what was given back in full, here or by hand at
 * Stripe, is settled. */
export async function settleOwed(db: D1, stripe: Stripe, now: number, most = 200): Promise<void> {
  const l = (await db.prepare(`SELECT charge_id AS c FROM billing_owed WHERE settled_at IS NULL AND charge_id IS NOT NULL UNION SELECT charge_id FROM billing_refunds WHERE state IN ('asked', 'pending') LIMIT ?1`).bind(most).all<{ c: string }>()).results;
  let failed: unknown = null;
  for (const { c } of l) {
    // (one that can't be read keeps no other from its turn)
    const left = await stripe.leftOf(c).catch((e) => { failed ??= e; return 1; });
    if (left > 0) continue;
    await db.batch([
      db.prepare("UPDATE billing_owed SET settled_at = ?2 WHERE charge_id = ?1 AND settled_at IS NULL").bind(c, now),
      db.prepare("UPDATE billing_refunds SET state = 'done', told_at = ?2 WHERE charge_id = ?1 AND state IN ('asked', 'pending')").bind(c, now),
    ]);
  }
  if (failed) throw failed;
}
