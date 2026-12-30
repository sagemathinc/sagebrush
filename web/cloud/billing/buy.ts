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
// - Who gives an address in the EU is asked for the VAT number of a business there, before anything is paid (vat.ts).
import type { D1 } from "../share/server.ts";
import { newGrantId } from "../share/grants.ts";
import { NOW_WINS } from "./block.ts";
import { look, trialTaken } from "./plan.ts";
import { SESSION, StripeError, type Bill, type Saved, type Stripe } from "./stripe.ts";
import { WORDS, type Sale, type Terms } from "./terms.ts";
import { EU, markOf, noteVat, vatGood, vatNumber } from "./vat.ts";

const DAY = 86400;
/** The payment pages an account may open in a day; how many all of them may together is a setting (Sale.pages). */
export const PAGES_A_DAY = 3;
/** For how long a payment page is open (seconds; Stripe: 30 minutes to a day). */
export const PAGE_S = 3600;

export interface Site { db: D1; stripe: Stripe; nowS: () => number; terms: Terms }
/** `turn`: this account's, among its requests (lease.ts) */
export interface Shop extends Site { sale: Sale; origin: string; turn: string }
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
  /** which words go with it (terms.ts): /pay is sent them back once the person has said yes to them */
  words: string;
}
export type Refusal = "has_plan" | "not_sold_to" | "too_many" | "stopped_today" | "blocked" | "no_page" | "address" | "vat_needed" | "vat_form" | "vat_set" | "vat_pending" | "vat_review" | "changed" | "not_agreed";
export type Bought = { refused: Refusal; quote?: Quote; country?: string } | { url: string } | { state: "open"; url: string } | { state: "confirm"; quote: Quote } | { state: "ok" | "none" };

type Row = { customer_id: string; subscription_id: string | null; over_id: string | null; state: string };
const OPEN = "EXISTS (SELECT 1 FROM accounts a WHERE a.account_id = ?1 AND a.disabled IS NULL AND a.deleting IS NULL)";
const row = (db: D1, account: string) => db.prepare("SELECT customer_id, subscription_id, over_id, state FROM billing_accounts WHERE account_id = ?1").bind(account).first<Row>();
const live = (r: Row | null) => !!r?.subscription_id && r.over_id !== r.subscription_id;
export const mayBuy = async (db: D1, account: string) => (await db.prepare(`SELECT ${OPEN} AS x`).bind(account).first<{ x: number }>())?.x === 1;
/** (a page that isn't there any more: closing the account takes its pages away too, and that is what is said then) */
const noPage = async (db: D1, account: string) => ({ refused: (await mayBuy(db, account)) ? "no_page" : "blocked" }) as const;
const changed = (r: unknown) => Number((r as { meta?: { changes?: number } } | undefined)?.meta?.changes ?? 0);
export const sold = (sale: Sale, country: string | null) => country === null || !sale.notTo.includes(country);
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

/** The page an account opened last: a tab with an earlier one doesn't pay beside it, with another card.  Nor can one be paid with
 * that was dropped, or that has brought a subscription which is over by now: one page, one plan. */
const LAST = "(SELECT session_id FROM billing_checkouts WHERE account_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT 1)";
const isLast = async (db: D1, account: string, session: string) => (await db.prepare(`SELECT ${LAST} IS ?2 AND NOT EXISTS (SELECT 1 FROM billing_checkouts WHERE session_id = ?2 AND (dropped_at IS NOT NULL OR used_at IS NOT NULL AND EXISTS (SELECT 1 FROM billing_accounts WHERE account_id = ?1 AND subscription_id IS over_id))) AS x`).bind(account, session).first<{ x: number }>())?.x === 1;
/** The page that is open by our clock. */
const openPage = async (db: D1, account: string, now: number) => (await db.prepare("SELECT session_id FROM billing_checkouts WHERE account_id = ?1 AND expires_at > ?2 ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(account, now).first<{ session_id: string }>())?.session_id ?? null;
/** Where the page that is open already sends the person; null: there is none that goes on, and a new one may be opened. */
async function goesOn({ db, stripe, origin }: Shop, account: string, customer: string, now: number): Promise<string | null> {
  const p = await openPage(db, account, now);
  if (p === null) return null;
  const o = await stripe.opened(p, customer);
  if (o.status === "open") return o.url;
  // (a card is saved there already, and not paid with yet: back to our own page, which asks)
  if (o.status === "complete") return `${origin}/plan?session=${p}`;
  // (Stripe has ended it before our clock did)
  await db.prepare("UPDATE billing_checkouts SET expires_at = ?3 WHERE account_id = ?1 AND session_id = ?2").bind(account, p, now).run();
  return null;
}

/** The page at Stripe where the person gives a card.  Asked twice, by two tabs, it is the same page. */
export async function checkout(s: Shop, account: string): Promise<Bought> {
  const { db, stripe } = s, now = s.nowS();
  if (!(await mayBuy(db, account))) return { refused: "blocked" };
  await takeOver(s, account);
  if (live(await row(db, account))) return { refused: "has_plan" };
  const customer = await customerOf(s, account);
  if (customer === null) return { refused: "blocked" };
  const open = await goesOn(s, account, customer, now);
  if (open !== null) return { url: open };
  const n = await db.prepare("SELECT COUNT(*) AS all_, COALESCE(SUM(account_id = ?1), 0) AS own FROM billing_checkouts WHERE created_at > ?2").bind(account, now - DAY).first<{ all_: number; own: number }>();
  if (n!.own >= PAGES_A_DAY) return { refused: "too_many" };
  if (n!.all_ >= s.sale.pages) {
    console.log(JSON.stringify({ code: "billing_pages_all_used", most: s.sale.pages }));
    return { refused: "stopped_today" };
  }
  await asSaid(s);
  const p = await stripe.open(customer, s.origin + "/plan", now + PAGE_S);
  // (counted once more as it is written: two tabs at once open one page between them, and never one too many)
  const r = await db.prepare(`INSERT INTO billing_checkouts (session_id, account_id, created_at, expires_at) SELECT ?2, ?1, ?3, ?4
    WHERE ${OPEN} AND NOT EXISTS (SELECT 1 FROM billing_checkouts WHERE account_id = ?1 AND expires_at > ?3) AND (SELECT COUNT(*) FROM billing_checkouts WHERE created_at > ?5) < ?6`).bind(account, p.session, now, now + PAGE_S, now - DAY, s.sale.pages).run();
  if (changed(r) === 1) {
    // (half of them are used: a person looks whether these are buyers.  Said once in a day, UTC)
    const half = await db.prepare(`INSERT INTO billing_said (what, at) SELECT 'pages_half', ?1 WHERE (SELECT COUNT(*) FROM billing_checkouts WHERE created_at > ?2) >= ?3
      ON CONFLICT (what) DO UPDATE SET at = excluded.at WHERE at < ?4`).bind(now, now - DAY, Math.ceil(s.sale.pages / 2), now - (now % DAY)).run();
    if (changed(half) === 1) console.log(JSON.stringify({ code: "billing_pages_half_used", most: s.sale.pages }));
    return { url: p.url };
  }
  await stripe.close(p.session);
  // (another tab's page, a moment before ours; or the last one of the day went to somebody else)
  const theirs = await goesOn(s, account, customer, now);
  if (theirs !== null) return { url: theirs };
  if (!(await mayBuy(db, account))) return { refused: "blocked" };
  if ((await db.prepare("SELECT COUNT(*) AS n FROM billing_checkouts WHERE created_at > ?1").bind(now - DAY).first<{ n: number }>())!.n >= s.sale.pages) return { refused: "stopped_today" };
  throw new Error("another tab's page has just ended");
}

/** What this card would be charged, today and later. */
async function quoteOf(s: Shop, account: string, customer: string, session: string, saved: Saved, vat: string | null): Promise<Quote> {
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
  const at = kind === "first" ? end : later.at;
  // (the day is part of what the person says yes to: a page left open until tomorrow shows it anew)
  return { id: (await hash(JSON.stringify([session, saved.way, what, after, Math.floor(at / DAY), vat]))).slice(0, 32), ...what, next: { at, ...after }, card: saved.card, words: WORDS };
}

/**
 * The VAT number that an address in the EU needs, at Stripe before anything is reckoned, as the tax goes by it; and none for an
 * address elsewhere.  `vat`: the number that is there now, by Stripe's own list; null: none, and none is needed.  The first one
 * with the right form is this page's for good.  Another number needs another page.
 */
async function vatOf({ db, stripe, nowS }: Shop, account: string, customer: string, session: string, country: string, typed: string | undefined): Promise<{ refused: Refusal; country?: string } | { vat: string | null }> {
  let own: string | null = null, there = await stripe.vats(customer);
  if (EU.has(country)) {
    const was = (await db.prepare("SELECT vat FROM billing_checkouts WHERE account_id = ?1 AND session_id = ?2").bind(account, session).first<{ vat: string | null }>())?.vat ?? null;
    if (typed === undefined) {
      for (const x of there) if (was !== null && (await markOf(account, x.value)) === was) own = x.value;
      // (also where it was given, and is no longer at Stripe: we don't have it)
      if (own === null) return { refused: "vat_needed", country };
    } else {
      own = vatNumber(country, typed);
      if (own === null) return { refused: "vat_form", country };
      const mark = await markOf(account, own);
      if (was !== null && was !== mark) return { refused: "vat_set", country };
      if (!there.some((x) => x.value === own) && !(await stripe.addVat(customer, own))) return { refused: "vat_form", country };
      if (!changed(await db.prepare(`UPDATE billing_checkouts SET vat = ?3 WHERE account_id = ?1 AND session_id = ?2 AND session_id = ${LAST}`).bind(account, session, mark).run())) return noPage(db, account);
      there = await stripe.vats(customer);
    }
  }
  const mine = there.find((x) => x.value === own) ?? null, others = there.filter((x) => x !== mine);
  for (const x of others) await stripe.dropVat(customer, x.id);
  if (own !== null && mine === null) throw new Error("the number isn't there");
  await noteVat(db, account, mine, nowS());
  if (mine === null) return { vat: null };
  const good = await vatGood(db, account, mine, nowS());
  return good === "yes" ? { vat: mine.value } : { refused: good === "wait" ? "vat_pending" : "vat_review", country };
}

/** What a payment page of this account's has brought: `state` "confirm" with what is to be paid, or how it stands.  `vat`: the
 * number that was asked for, as it was typed. */
export async function comeBack(s: Shop, account: string, session: string, vat?: string): Promise<Bought & { saved?: Saved; before?: string | null; vat?: string | null }> {
  const { db, stripe } = s;
  const ours = SESSION.test(session) && (await isLast(db, account, session));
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
  // (Stripe took its time to answer: another page may have been opened since)
  if (!(await isLast(db, account, session))) return noPage(db, account);
  const v = await vatOf(s, account, r.customer_id, session, o.saved.address.country, vat);
  if ("refused" in v) return v;
  try {
    await stripe.use(r.customer_id, o.saved);
  } catch (e) {
    if (e instanceof StripeError && e.kind === "invalid") return { refused: "address" };
    throw e;
  }
  return { state: "confirm", quote: await quoteOf(s, account, r.customer_id, session, o.saved, v.vat), saved: o.saved, before: now!.subscription_id, vat: v.vat };
}

/** Takes what the person said yes to, once, however often it is asked.  `agreed`: the words that they said yes to; which ones,
 * when, and to what amounts is written down before anything is taken.  `url`: the bank has a question, or said no. */
export async function pay(s: Shop, account: string, session: string, quote: string, agreed: string | null): Promise<Bought> {
  const { db, stripe, sale, terms } = s;
  const b = await comeBack(s, account, session);
  if ("state" in b && b.state === "ok") return payMore(s, account);
  if (!("state" in b) || b.state !== "confirm" || !b.saved) return b;
  if (b.quote.id !== quote) return { refused: "changed", quote: b.quote };
  if (agreed !== WORDS) return { refused: "not_agreed", quote: b.quote };
  await asSaid(s);
  // (asked again, as time has passed: another tab may have paid or opened another page, or the account may be shut out)
  if (!(await mayBuy(db, account))) return { refused: "blocked" };
  const r = (await row(db, account))!, before = b.before ?? null;
  if (live(r)) return payMore(s, account);
  if (!(await isLast(db, account, session))) return noPage(db, account);
  if (r.subscription_id !== before) return { refused: "changed", quote: b.quote };
  // (what Stripe will charge, and whether with tax, stands with the customer: it must be this card and this number, now)
  const vat = b.vat ?? null, [way, there] = await Promise.all([stripe.charged(r.customer_id), stripe.vats(r.customer_id)]);
  if (way !== b.saved.way || there.map((x) => x.value).join() !== (vat ?? "")) return { refused: "changed", quote: b.quote };
  // (and the number is still one that may be charged with)
  if (vat !== null) {
    await noteVat(db, account, there[0], s.nowS());
    const good = await vatGood(db, account, there[0], s.nowS());
    if (good !== "yes") return { refused: good === "wait" ? "vat_pending" : "vat_review", country: b.saved.address.country };
  }
  // (the same name for whoever asks now: Stripe begins one.  It goes by the subscription that was there when we saw that nothing
  // runs, and by how many are over: one that we ended isn't answered with again)
  const over = (await db.prepare("SELECT COUNT(*) AS n FROM billing_over WHERE customer_id = ?1").bind(r.customer_id).first<{ n: number }>())!.n;
  const name = `begin-${await hash([r.customer_id, before, over, b.saved.way, b.quote.kind].join())}`;
  // (the last thing before the payment, in one step with the account, its page and its turn being as they were.  Pressed again
  // it is the same yes; to other words it is another)
  const { kind, today, next, later } = b.quote;
  const shown = { currency: "usd", kind, today, next, later, card: b.saved.fingerprint === null ? null : await hash(b.saved.fingerprint), vat: vat === null ? null : await markOf(account, vat) };
  const yes = await db.prepare(`INSERT INTO billing_agreed (account_id, quote, words, shown, at, last_at, name) SELECT ?1, ?2, ?3, ?4, ?5, ?5, ?10
    WHERE ${OPEN} AND ${LAST} IS ?6 AND EXISTS (SELECT 1 FROM billing_checkouts WHERE session_id = ?6 AND dropped_at IS NULL AND used_at IS NULL) AND EXISTS (SELECT 1 FROM billing_turns WHERE account_id = ?1 AND holder = ?7 AND until > ?5)
    AND EXISTS (SELECT 1 FROM billing_accounts WHERE account_id = ?1 AND customer_id = ?8 AND subscription_id IS ?9) ON CONFLICT (account_id, quote, words) DO UPDATE SET last_at = excluded.last_at, name = excluded.name`)
    .bind(account, quote, WORDS, JSON.stringify(shown), s.nowS(), session, s.turn, r.customer_id, before, name).run();
  if (!changed(yes)) return noPage(db, account);
  const sub = await stripe.begin(r.customer_id, sale.priceMonth, b.quote.kind === "first" ? { first: sale.priceFirst, days: terms.trialDays } : null, name);
  // (its answer came: no request of that name is on its way any more)
  await db.prepare("UPDATE billing_agreed SET name = NULL WHERE account_id = ?1 AND name = ?2").bind(account, name).run();
  if (!(await attach(s, account, r.customer_id, sub))) return (await mayBuy(db, account)) ? { refused: "changed", quote: b.quote } : { refused: "blocked" };
  return payMore(s, account);
}
/** Whether what was taken for this subscription, or is asked for it, is what the person said yes to last: the amount, and the
 * card.  True where nobody was asked, or nothing is known yet. */
async function asAgreed({ db, stripe }: Site, account: string, customer: string, sub: string): Promise<boolean> {
  const a = await db.prepare("SELECT shown FROM billing_agreed WHERE account_id = ?1 ORDER BY last_at DESC, rowid DESC LIMIT 1").bind(account).first<{ shown: string }>();
  if (!a) return true;
  const { today, card } = JSON.parse(a.shown) as { today: { cents: number }; card: string | null }, [c] = await stripe.charges(sub, customer);
  if (c) return c.captured === today.cents && (card === null || (!!c.card?.fingerprint && (await hash(c.card.fingerprint)) === card));
  const open = await stripe.unpaid(sub);
  return open.length === 0 || open.reduce((n, i) => n + i.cents, 0) === today.cents;
}
/** After the subscription is there: what it gives; or where the rest is paid. */
async function payMore(s: Shop, account: string): Promise<Bought> {
  const state = await look(s.db, s.stripe, account, s.nowS, s.terms), r = await row(s.db, account);
  const url = state === "unpaid" && live(r) ? await s.stripe.payAt(r!.subscription_id!) : null;
  return url ? { url } : { state: "ok" };
}

/** Writes down whose subscription it is.  false: it can't be this account's, as that was closed or shut out, or has another by
 * now, or the person took their yes back, or something else was taken than was agreed to; then it ends at Stripe, and what was paid for it is owed back. */
async function attach(s: Site, account: string, customer: string, sub: string): Promise<boolean> {
  const { db } = s, now = s.nowS();
  if ((await row(db, account))?.subscription_id === sub) return true;
  const agreed = await asAgreed(s, account, customer, sub);
  if (!agreed) console.log(JSON.stringify({ code: "billing_not_as_agreed", id: sub }));
  const mine = db.prepare(`UPDATE billing_accounts SET subscription_id = ?3, state = 'none', checked_at = NULL, charge_id = NULL, paid_n = NULL, fence = ?4
    WHERE account_id = ?1 AND customer_id = ?2 AND (subscription_id IS NULL OR subscription_id IS over_id) AND subscription_id IS NOT ?3 AND ?5 = 1 AND ${OPEN} AND (SELECT dropped_at FROM billing_agreed WHERE account_id = ?1 ORDER BY last_at DESC, rowid DESC LIMIT 1) IS NULL AND NOT EXISTS (SELECT 1 FROM billing_over WHERE subscription_id = ?3)`).bind(account, customer, sub, newGrantId(), agreed ? 1 : 0);
  // (another trial that was allowed is used by this one: written with it, so that no look sees one without the other)
  await db.batch([mine, db.prepare(`UPDATE billing_trials_allowed SET used_by = ?3 WHERE account_id = ?1 AND used_by IS NULL AND until > ?2 AND EXISTS (SELECT 1 FROM billing_accounts WHERE account_id = ?1 AND subscription_id = ?3)`).bind(account, now, sub),
    db.prepare(`UPDATE billing_checkouts SET used_at = ?2 WHERE session_id = ${LAST} AND EXISTS (SELECT 1 FROM billing_accounts WHERE account_id = ?1 AND subscription_id = ?3)`).bind(account, now, sub)]);
  if ((await row(db, account))?.subscription_id === sub) return true;
  // (a closed account is named by its hash, as the end of its customer has it)
  const WHO = "COALESCE((SELECT account_id FROM billing_accounts WHERE customer_id = ?2), (SELECT account_id FROM billing_ends WHERE id = ?2), 'closed')";
  await db.batch([
    db.prepare(`INSERT INTO billing_ends (id, how, created_at, customer_id, account_id, why) SELECT ?1, 'now', ?3, ?2, ${WHO}, 'not begun' WHERE 1 ${NOW_WINS}`).bind(sub, customer, now),
    db.prepare(`INSERT INTO billing_over (subscription_id, customer_id, account_id, paid_n, at, never) SELECT ?1, ?2, ${WHO}, 0, ?3, 1 WHERE 1 ON CONFLICT DO NOTHING`).bind(sub, customer, now),
  ]);
  return false;
}

/** A subscription that Stripe has for this account and we don't know of, as its answer never came: it becomes the account's.
 * Whether there was one.  Where it has one already, a second one that turns up (a request to begin it that Stripe did long after
 * we had given it up) ends at once, and what was paid for it is owed back (attach). */
export async function takeOver(s: Site, account: string): Promise<boolean> {
  const r = await row(s.db, account);
  if (!r) return false;
  const known = new Set((await s.db.prepare("SELECT id FROM billing_ends WHERE id = ?1 OR customer_id = ?1 UNION SELECT subscription_id FROM billing_over WHERE customer_id = ?1").bind(r.customer_id).all<{ id: string }>()).results.map((x) => x.id));
  let any = false;
  for (const sub of await s.stripe.subscriptionsOf(r.customer_id)) if (!known.has(sub) && sub !== (live(r) ? r.subscription_id : null)) any = (await attach(s, account, r.customer_id, sub)) || any;
  return any;
}

/** The person has thought better of it: no page stays open or can be paid with, their yes is taken back, and a subscription that was
 * begun and never paid ends.  "ok": it was paid already, also where we hadn't heard of it yet, and goes on as a plan does. */
export async function drop(s: Shop, account: string): Promise<Bought> {
  const { db, stripe } = s, now = s.nowS(), p = await openPage(db, account, now);
  const waits = (r: Row | null) => live(r) && (r!.state === "none" || r!.state === "unpaid"), runs = (r: Row | null) => live(r) && !waits(r);
  // (first of all, as anything after it may fail: asked again it goes on from here)
  if (!runs(await row(db, account))) await db.prepare("UPDATE billing_checkouts SET dropped_at = ?2 WHERE account_id = ?1 AND dropped_at IS NULL").bind(account, now).run();
  if (p !== null) await stripe.close(p);
  await db.prepare("UPDATE billing_checkouts SET expires_at = MIN(expires_at, ?2) WHERE account_id = ?1").bind(account, now).run();
  // (one that was begun and whose id we never heard is found now, not at the next page)
  await takeOver(s, account);
  if (waits(await row(db, account))) await look(db, stripe, account, s.nowS, s.terms);
  if (runs(await row(db, account))) return { state: "ok" };
  // (from now on nothing that turns up at Stripe becomes a plan by it (attach); read once more, as a message may have brought one)
  await db.prepare("UPDATE billing_agreed SET dropped_at = ?2 WHERE account_id = ?1 AND dropped_at IS NULL").bind(account, now).run();
  // (a request to begin one whose answer never came may still be carried out: not after this)
  const lost = (await db.prepare("SELECT a.name, b.customer_id AS customer FROM billing_agreed a JOIN billing_accounts b ON b.account_id = a.account_id WHERE a.account_id = ?1 AND a.name IS NOT NULL").bind(account).all<{ name: string; customer: string }>()).results;
  for (const { name, customer } of lost) {
    // (it was carried out just now: found, and ended, as the yes is taken back)
    if (!(await stripe.useUp(customer, name))) await takeOver(s, account);
    await db.prepare("UPDATE billing_agreed SET name = NULL WHERE account_id = ?1 AND name = ?2").bind(account, name).run();
  }
  const r = await row(db, account);
  if (waits(r)) {
    // (a payment that comes in at this very moment is found by the look, and owed back)
    if ((await stripe.charges(r!.subscription_id!, r!.customer_id)).length === 0) await stripe.end(r!.subscription_id!);
    await look(db, stripe, account, s.nowS, s.terms);
  }
  const over = await row(db, account);
  if (runs(over)) return { state: "ok" };
  // (and no card stays there to be charged: the next page asks for one anyway)
  if (over && (await stripe.charged(over.customer_id)) !== null) await stripe.noCard(over.customer_id);
  return { state: "none" };
}
