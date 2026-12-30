// Buying a plan (POST /api/billing/checkout, /return, /pay, /drop).  Stripe's page only saves a card: no money moves there.
// Back here the person sees what is taken today and later, with its tax, and says yes to exactly that; only then is a
// subscription begun and charged.  So a card we can't sell to, or one that had its trial, is known before anything is paid.
//
// What a person gets for it is never decided here: that is look()'s (plan.ts), from what Stripe says was paid.
//
// - One subscription an account: Stripe is asked for a new one under a name that is the same for everybody who asks at the
//   same time, and one that it has for our customer already is taken over, whether or not we ever heard its answer.
// - No amount comes from the browser: it sends back the id of what it was shown, and where the amounts are others by now
//   it is shown the new ones instead.
import type { D1 } from "../share/server.ts";
import { newGrantId } from "../share/grants.ts";
import { NOW_WINS } from "./block.ts";
import { EU, look, trialTaken } from "./plan.ts";
import { SESSION, StripeError, type Bill, type Saved, type Stripe } from "./stripe.ts";
import type { Sale, Terms } from "./terms.ts";

const DAY = 86400;
/** The payment pages an account may open in a day, and all of them together: who tries out stolen cards needs many. */
export const PAGES_A_DAY = 3, PAGES_ALL = 200;
/** For how long a payment page is open (seconds; Stripe: 30 minutes to a day). */
export const PAGE_S = 3600;

export interface Site { db: D1; stripe: Stripe; nowS: () => number; terms: Terms }
export interface Shop extends Site { sale: Sale; origin: string }
export interface Quote {
  /** of these very amounts and this card: what /pay is sent */
  id: string;
  /** first: the first payment and the trial; month: this card or account had its trial, and a month begins at once */
  kind: "first" | "month";
  today: { cents: number; tax_cents: number };
  next: { at: number; cents: number; tax_cents: number };
  /** each month after that */
  later: { cents: number; tax_cents: number };
  card: { brand: string; last4: string };
}
export type Refusal = "has_plan" | "not_sold_to" | "too_many" | "blocked" | "no_page" | "address" | "changed";
export type Bought = { refused: Refusal; quote?: Quote } | { url: string } | { state: "open"; url: string } | { state: "confirm"; quote: Quote } | { state: "ok" | "none" };

type Row = { customer_id: string; subscription_id: string | null; over_id: string | null; state: string };
const OPEN = "EXISTS (SELECT 1 FROM accounts a WHERE a.account_id = ?1 AND a.disabled IS NULL AND a.deleting IS NULL)";
const row = (db: D1, account: string) => db.prepare("SELECT customer_id, subscription_id, over_id, state FROM billing_accounts WHERE account_id = ?1").bind(account).first<Row>();
const live = (r: Row | null) => !!r?.subscription_id && r.over_id !== r.subscription_id;
const mayBuy = async (db: D1, account: string) => (await db.prepare(`SELECT ${OPEN} AS x`).bind(account).first<{ x: number }>())?.x === 1;
const changed = (r: unknown) => Number((r as { meta?: { changes?: number } } | undefined)?.meta?.changes ?? 0);
export const sold = (sale: Sale, country: string | null) => country === null || !(EU.has(country) || sale.notTo.includes(country));
const hash = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");

/** The account's customer at Stripe, made where it has none: one, also when two ask at once. */
async function customerOf(s: Shop, account: string): Promise<string | null> {
  const was = await row(s.db, account);
  if (was) return was.customer_id;
  const made = await s.stripe.customer("customer-" + (await hash(account)));
  await s.db.prepare(`INSERT INTO billing_accounts (account_id, customer_id, created_at, fence) SELECT ?1, ?2, ?3, ?4 WHERE ${OPEN} ON CONFLICT DO NOTHING`).bind(account, made, s.nowS(), newGrantId()).run();
  // (null: the account was closed or shut out in between; that customer has no card and no payment)
  return (await row(s.db, account))?.customer_id ?? null;
}

/** What Stripe has on sale must cost what our page says. */
async function asSaid({ stripe, terms, sale }: Shop): Promise<void> {
  const [first, month, off] = await Promise.all([stripe.price(sale.priceFirst), stripe.price(sale.priceMonth), stripe.off(sale.coupon)]);
  if (first.cents !== terms.firstCents || first.each !== null || month.cents !== terms.monthCents || month.each !== "month" || off !== terms.firstCents) throw new Error("the prices at Stripe aren't the settings'");
}

type Page = { session_id: string };
const lastPage = (db: D1, account: string, now: number) => db.prepare("SELECT session_id FROM billing_checkouts WHERE account_id = ?1 AND expires_at > ?2 ORDER BY created_at DESC, session_id LIMIT 1").bind(account, now).first<Page>();

/** The page at Stripe where the person gives a card.  Asked twice, by two tabs, it is the same page. */
export async function checkout(s: Shop, account: string, country: string): Promise<Bought> {
  const { db, stripe } = s, now = s.nowS();
  if (!sold(s.sale, country)) return { refused: "not_sold_to" };
  if (!(await mayBuy(db, account))) return { refused: "blocked" };
  await takeOver(s, account);
  if (live(await row(db, account))) return { refused: "has_plan" };
  const customer = await customerOf(s, account);
  if (customer === null) return { refused: "blocked" };
  const open = await lastPage(db, account, now);
  if (open) {
    const o = await stripe.opened(open.session_id, customer);
    if (o.status === "open") return { url: o.url };
    // (a card is saved there already, and not paid with yet: back to our own page, which asks)
    if (o.status === "complete") return { url: `${s.origin}/plan?session=${open.session_id}` };
  }
  const n = await db.prepare("SELECT COUNT(*) AS all_, COALESCE(SUM(account_id = ?1), 0) AS own FROM billing_checkouts WHERE created_at > ?2").bind(account, now - DAY).first<{ all_: number; own: number }>();
  if (n!.own >= PAGES_A_DAY || n!.all_ >= PAGES_ALL) {
    if (n!.all_ >= PAGES_ALL) console.log(JSON.stringify({ code: "billing_pages_all_used" }));
    return { refused: "too_many" };
  }
  await asSaid(s);
  const p = await stripe.open(customer, s.origin + "/plan", now + PAGE_S);
  // (counted once more as it is written: two tabs at once open one page between them, and never one too many)
  const r = await db.prepare(`INSERT INTO billing_checkouts (session_id, account_id, created_at, expires_at) SELECT ?2, ?1, ?3, ?4
    WHERE ${OPEN} AND NOT EXISTS (SELECT 1 FROM billing_checkouts WHERE account_id = ?1 AND expires_at > ?3) AND (SELECT COUNT(*) FROM billing_checkouts WHERE created_at > ?5) < ?6`).bind(account, p.session, now, now + PAGE_S, now - DAY, PAGES_ALL).run();
  if (changed(r) === 1) return { url: p.url };
  await stripe.close(p.session);
  const theirs = await lastPage(db, account, now), o = theirs && (await stripe.opened(theirs.session_id, customer));
  return o?.status === "open" ? { url: o.url } : { refused: "too_many" };
}

/** What this card would be charged, today and later. */
async function quoteOf(s: Shop, account: string, customer: string, session: string, saved: Saved): Promise<Quote> {
  const { stripe, terms, sale } = s, now = s.nowS();
  const kind = saved.fingerprint === null || (await trialTaken(s.db, account, saved.fingerprint, now)) ? "month" : "first";
  const m = ({ cents, tax }: Bill) => ({ cents, tax_cents: tax });
  const end = now + terms.trialDays * DAY;
  const [today, next, later] = await Promise.all([
    kind === "first" ? stripe.preview(customer, sale.priceMonth, { first: sale.priceFirst, trialTo: end }) : stripe.preview(customer, sale.priceMonth, {}),
    kind === "first" ? stripe.preview(customer, sale.priceMonth, { coupon: sale.coupon }) : null,
    stripe.preview(customer, sale.priceMonth, {}),
  ]);
  const what = { kind, today: m(today), later: m(later) } as const, after = m(next ?? later);
  return { id: (await hash(JSON.stringify([session, saved.way, what, after]))).slice(0, 32), ...what, next: { at: kind === "first" ? end : later.at, ...after }, card: saved.card };
}

/** What a payment page of this account's has brought: `state` "confirm" with what is to be paid, or how it stands. */
export async function comeBack(s: Shop, account: string, session: string): Promise<Bought & { saved?: Saved; before?: string | null }> {
  const { db, stripe } = s;
  // (the last one only: a tab with an earlier page doesn't pay beside it, with another card)
  const ours = SESSION.test(session) && (await db.prepare("SELECT session_id FROM billing_checkouts WHERE account_id = ?1 ORDER BY created_at DESC, session_id LIMIT 1").bind(account).first<Page>())?.session_id === session;
  const r = await row(db, account);
  if (!ours || !r) return { refused: "no_page" };
  if (!(await mayBuy(db, account))) return { refused: "blocked" };
  await takeOver(s, account);
  const now = await row(db, account);
  // (paid already, or on its way: nothing is asked for a second time)
  if (live(now)) return { state: "ok" };
  const o = await stripe.opened(session, r.customer_id);
  if (o.status === "open") return { state: "open", url: o.url };
  if (o.status === "expired") return { state: "none" };
  if (!sold(s.sale, o.saved.country) || !sold(s.sale, o.saved.address.country)) return { refused: "not_sold_to" };
  try {
    await stripe.use(r.customer_id, o.saved);
  } catch (e) {
    if (e instanceof StripeError && e.kind === "invalid") return { refused: "address" };
    throw e;
  }
  return { state: "confirm", quote: await quoteOf(s, account, r.customer_id, session, o.saved), saved: o.saved, before: now!.subscription_id };
}

/** Takes what the person said yes to, once, however often it is asked.  `url`: the bank has a question, or said no. */
export async function pay(s: Shop, account: string, session: string, quote: string): Promise<Bought> {
  const { db, stripe, sale, terms } = s;
  const b = await comeBack(s, account, session);
  if ("state" in b && b.state === "ok") return payMore(s, account);
  if (!("state" in b) || b.state !== "confirm" || !b.saved) return b;
  if (b.quote.id !== quote) return { refused: "changed", quote: b.quote };
  await asSaid(s);
  // (asked again, as time has passed: another tab may have paid, or the account may be shut out)
  if (!(await mayBuy(db, account))) return { refused: "blocked" };
  const r = (await row(db, account))!, before = b.before ?? null;
  if (live(r)) return payMore(s, account);
  if (r.subscription_id !== before) return { refused: "changed", quote: b.quote };
  // (the same name for whoever asks now, whichever tab: Stripe begins one.  It goes by the subscription that was there when we
  // saw that nothing runs, never by one that another tab has begun since)
  const sub = await stripe.begin(r.customer_id, sale.priceMonth, b.quote.kind === "first" ? { first: sale.priceFirst, days: terms.trialDays } : null, `begin-${await hash([r.customer_id, before, b.saved.way, b.quote.kind].join())}`);
  if (!(await attach(s, account, r.customer_id, sub))) return { refused: "blocked" };
  return payMore(s, account);
}
/** After the subscription is there: what it gives; or where the rest is paid. */
async function payMore(s: Shop, account: string): Promise<Bought> {
  const state = await look(s.db, s.stripe, account, s.nowS, s.terms), r = await row(s.db, account);
  const url = state === "unpaid" && live(r) ? await s.stripe.payAt(r!.subscription_id!) : null;
  return url ? { url } : { state: "ok" };
}

/** Writes down whose subscription it is.  false: it can't be this account's any more, as that was closed or shut out, or has
 * another by now; then it ends at Stripe, and what was paid for it is owed back. */
async function attach({ db, nowS }: Site, account: string, customer: string, sub: string): Promise<boolean> {
  const now = nowS();
  const mine = db.prepare(`UPDATE billing_accounts SET subscription_id = ?3, state = 'none', checked_at = NULL, charge_id = NULL, paid_n = NULL, fence = ?4
    WHERE account_id = ?1 AND customer_id = ?2 AND (subscription_id IS NULL OR subscription_id IS over_id) AND subscription_id IS NOT ?3 AND ${OPEN} AND NOT EXISTS (SELECT 1 FROM billing_over WHERE subscription_id = ?3)`).bind(account, customer, sub, newGrantId());
  // (another trial that was allowed is used by this one: written with it, so that no look sees one without the other)
  await db.batch([mine, db.prepare(`UPDATE billing_trials_allowed SET used_by = ?3 WHERE account_id = ?1 AND used_by IS NULL AND until > ?2 AND EXISTS (SELECT 1 FROM billing_accounts WHERE account_id = ?1 AND subscription_id = ?3)`).bind(account, now, sub)]);
  if ((await row(db, account))?.subscription_id === sub) return true;
  // (a closed account is named by its hash, as the end of its customer has it)
  const WHO = "COALESCE((SELECT account_id FROM billing_accounts WHERE customer_id = ?2), (SELECT account_id FROM billing_ends WHERE id = ?2), 'closed')";
  await db.batch([
    db.prepare(`INSERT INTO billing_ends (id, how, created_at, customer_id, account_id, why) SELECT ?1, 'now', ?3, ?2, ${WHO}, 'not begun' WHERE 1 ${NOW_WINS}`).bind(sub, customer, now),
    db.prepare(`INSERT INTO billing_over (subscription_id, customer_id, account_id, paid_n, at) SELECT ?1, ?2, ${WHO}, 0, ?3 WHERE 1 ON CONFLICT DO NOTHING`).bind(sub, customer, now),
  ]);
  return false;
}

/** A subscription that Stripe has for this account and we don't know of, as its answer never came: it becomes the account's.
 * Whether there was one. */
export async function takeOver(s: Site, account: string): Promise<boolean> {
  const r = await row(s.db, account);
  if (!r || live(r)) return false;
  const known = new Set((await s.db.prepare("SELECT id FROM billing_ends WHERE id = ?1 OR customer_id = ?1 UNION SELECT subscription_id FROM billing_over WHERE customer_id = ?1").bind(r.customer_id).all<{ id: string }>()).results.map((x) => x.id));
  let any = false;
  for (const sub of await s.stripe.subscriptionsOf(r.customer_id)) if (!known.has(sub)) any = (await attach(s, account, r.customer_id, sub)) || any;
  return any;
}

/** The person has thought better of it: no page stays open, no card is asked about, and one that was begun and never paid ends. */
export async function drop(s: Shop, account: string): Promise<Bought> {
  const { db, stripe } = s, now = s.nowS(), p = await lastPage(db, account, now);
  if (p) {
    await stripe.close(p.session_id);
    await db.prepare("UPDATE billing_checkouts SET expires_at = ?3 WHERE account_id = ?1 AND session_id = ?2").bind(account, p.session_id, now).run();
  }
  const r = await row(db, account);
  if (live(r) && (r!.state === "none" || r!.state === "unpaid") && (await stripe.charges(r!.subscription_id!, r!.customer_id)).length === 0) {
    // (a payment that comes in at this very moment is found by the look, and owed back)
    await stripe.end(r!.subscription_id!);
    await look(db, stripe, account, s.nowS, s.terms);
  }
  return { state: "none" };
}
