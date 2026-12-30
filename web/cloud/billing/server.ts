// Payments' part of the site: Stripe's messages, the daily look, and a person's own plan.  Off, a 404 and no work, until its
// settings are there; what is sold, and whether it is, are settings too (terms.ts):
//   STRIPE_MODE     "test" or "live"
//   STRIPE_KEY      a restricted key of that mode (stripe.ts says what it's for)
//   STRIPE_SECRETS  the signing secrets of the address below at Stripe (whsec_...), comma-separated: two while one is changed
//
//   POST /api/billing/stripe   a message from Stripe.  It says whom to look at, no more (events.ts); look() (plan.ts) then
//                              asks Stripe.  Stripe's account has other customers than ours: a message about one of them is
//                              answered 200 and nothing is done.  When Stripe or the database can't be read the answer is
//                              503, and Stripe sends the message again, for up to three days.
//   GET /api/billing/plan      the signed-in person's own plan (mine.ts)
//   POST /api/billing/checkout, /return {session, vat?}, /pay {session, quote, agreed}, /drop: buying one (buy.ts).  Ten requests
//   a minute for all of these together (ASKS).  Where an answer has `retry_after_s`, as that of a VAT number that Stripe still
//   looks up has (vat_pending), a page asks again after so many seconds, not sooner, and never two at once
//   POST /api/billing/manage {what: "pay" | "card" | "receipts" | "cancel" | "keep"}: Stripe's page for that; "pay": for what
//                              the bank didn't let through; "keep": it goes on after all
//                              This one works for who has a plan, also when nothing is on sale any more.
//
//     More than ten a minute of an account's requests: 429 with `retry_after_s`, before Stripe is asked (counted).
//
//     The kinds of messages to send to the first: customer.subscription.created, .updated and .deleted, invoice.paid,
//     invoice.payment_failed, customer.updated (a new card), charge.refunded, charge.dispute.created and .closed, review.closed, radar.early_fraud_warning.created,
//     customer.tax_id.updated (whether a VAT number is in the EU's register).
//     NEVER invoice.created: Stripe holds back every invoice of its account for up to three days while one
//     address doesn't answer that kind with a 200 (docs.stripe.com/billing/subscriptions/webhooks).
//
// All keep on when nothing can be bought any more: who has paid keeps the plan, and who has cancelled isn't charged.
import type { D1 } from "../share/server.ts";
import { MAX_BODY_BYTES, verifyEvent } from "./events.ts";
import { endAtStripe, forgetCards, look, paidLate } from "./plan.ts";
import { Stripe, type Fetch } from "./stripe.ts";
import { payments, plansSold, PORTAL, saleOf, text, type TermsEnv } from "./terms.ts";
import { checkout, comeBack, drop, mayBuy, pay, takeOver, type Bought, type Refusal, type Shop } from "./buy.ts";
import { Busy, inTurn } from "./lease.ts";
import { warnUs } from "./late.ts";
import { settleOwed } from "./refund.ts";
import { lookAtVat } from "./vat.ts";
import { myPlan, type Mine } from "./mine.ts";
import { sessionResult, type ShareEnv } from "../share/server.ts";
import { sitesOf } from "../share/paid.ts";

export interface BillingEnv extends TermsEnv {
  STRIPE_SECRETS?: string;
}
/** (for tests; `overs`: how many of what is over one daily run looks at) */
type Deps = { fetch?: Fetch; nowS?: () => number; overs?: number; session?: typeof sessionResult; held?: Held; waitMs?: number };
type Held = Map<string, { at: number; plan: Promise<Mine> }>;
type Ctx = { waitUntil(p: Promise<unknown>): void };

const HOUR = 3600, DAY = 24 * HOUR;
const PATH = "/api/billing/stripe", MINE = "/api/billing/plan", ACTS = /^\/api\/billing\/(checkout|return|pay|drop|manage)$/;
/** The accounts one daily run looks at, and how many at a time: Stripe answers 100 requests a second, whoever of its account asks. */
export const LOOKS_MAX = 1000, AT_ONCE = 4;
/** After how long a closed account's customer that is still at Stripe is named in the log, every day (seconds). */
const HELD_LATE_S = 14 * DAY;
/** For how long after its end a subscription's payments are still read every day (seconds): an old invoice may be paid by the
 * link in Stripe's mail, and the message that says so may never come. */
export const OVER_S = 60 * DAY;

const say = (code: string, more: object = {}) => console.log(JSON.stringify({ code, ...more }));
/** What a failure was, without what it was about. */
const why = (e: unknown) => String((e as { kind?: unknown } | null)?.kind ?? "error");

/** Payments' settings, or null: they aren't there, or not as they should be (then the log says so). */
function settings(env: BillingEnv, deps: Deps) {
  const p = payments(env);
  if (p === "wrong") say("billing_settings_wrong");
  if (typeof p === "string") return null;
  const at = (f?: Fetch) => new Stripe({ key: p.key, live: p.live }, f);
  return { db: p.db, live: p.live, terms: p.terms, at, stripe: at(deps.fetch), nowS: () => deps.nowS?.() ?? Math.floor(Date.now() / 1000) };
}

/** The request's bytes, or null: more than a message may have. */
async function bytes(req: Request): Promise<Uint8Array | null> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return null;
  const parts: Uint8Array[] = [];
  let n = 0;
  if (req.body) for await (const b of req.body as unknown as AsyncIterable<Uint8Array>) {
    if ((n += b.length) > MAX_BODY_BYTES) return null;
    parts.push(b);
  }
  const all = new Uint8Array(n);
  let at = 0;
  for (const b of parts) { all.set(b, at); at += b.length; }
  return all;
}

const no = (status: number, headers: Record<string, string> = {}) => new Response(null, { status, headers: { "cache-control": "no-store", ...headers } });

/** For how long a person's own plan is good enough for their page (seconds), and for how many it is kept here: a page asks
 * again whenever it is looked at, and each answer costs a few requests at Stripe. */
const HELD_S = 10, HELD_MAX = 1000;
const HELD: Held = new Map();
function held(h: Held, account: string, now: number, read: () => Promise<Mine>): Promise<Mine> {
  const was = h.get(account);
  if (was && now - was.at < HELD_S && now >= was.at) return was.plan;
  const plan = read(), one = { at: now, plan };
  h.delete(account); h.set(account, one);
  // (one that failed is asked again at once)
  // (nor one that waits for a payment: the page asks for it every few seconds)
  plan.then((m) => { if ((m.state === "checking" || m.state === "unpaid") && h.get(account) === one) h.delete(account); }, () => { if (h.get(account) === one) h.delete(account); });
  if (h.size > HELD_MAX) h.delete(h.keys().next().value!);
  return plan;
}
const answer = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });

/** How often in a minute an account may act, and, counted apart, have its plan read at Stripe: Stripe answers 100 requests a
 * second for all of its account together, and one person's page mustn't use up the others' share. */
export const ASKS = 10, ASKS_S = 60;
/** When a page asks again for a VAT number that Stripe still looks up (seconds): it leaves room for what the person does then. */
export const PENDING_S = 10;
class TooFast extends Error { constructor(readonly wait: number) { super("too many requests"); } }
/** Counts one more, before Stripe is asked; throws TooFast when the minute's are used.  One statement, so that no two at once
 * pass as one; what is refused isn't counted. */
async function counted(db: D1, account: string, what: "act" | "plan", now: number): Promise<void> {
  const SAME = "abs(since - ?3) < ?4";
  const r = await db.prepare(`INSERT INTO billing_asks (account_id, what, since, n) VALUES (?1, ?2, ?3, 1)
    ON CONFLICT (account_id, what) DO UPDATE SET n = CASE WHEN ${SAME} THEN n + 1 ELSE 1 END, since = CASE WHEN ${SAME} THEN since ELSE ?3 END WHERE n < ?5 OR NOT ${SAME}`)
    .bind(account, what, now, ASKS_S, ASKS).run();
  if (Number((r as { meta?: { changes?: number } })?.meta?.changes ?? 0) > 0) return;
  const since = (await db.prepare("SELECT since FROM billing_asks WHERE account_id = ?1 AND what = ?2").bind(account, what).first<{ since: number }>())?.since ?? now;
  throw new TooFast(Math.min(ASKS_S, Math.max(1, since + ASKS_S - now)));
}
const tooFast = (e: TooFast) => answer({ error: "too many requests; wait a moment", code: "slow_down", retry_after_s: e.wait }, 429, { "retry-after": String(e.wait) });

/** GET /api/billing/plan: the signed-in person's own plan (mine.ts).  Never "none" where it couldn't be read: that is 503. */
async function mine(req: Request, env: BillingEnv, ctx: Ctx, deps: Deps, s: NonNullable<ReturnType<typeof settings>>): Promise<Response> {
  if (req.method !== "GET") return no(405, { allow: "GET" });
  const who = await (deps.session ?? sessionResult)(req, env as ShareEnv, ctx);
  if (who.kind === "unavailable") return answer({ error: "sign-in can't be checked right now; try again soon" }, 503);
  if (who.kind !== "ok") return answer({ error: "sign in first" }, 401);
  try {
    return answer(await held(deps.held ?? HELD, who.id, s.nowS(), async () => {
      await counted(s.db, who.id, "plan", s.nowS());
      return myPlan({ ...s, sites: sitesOf(env as ShareEnv) }, who.id, plansSold(env), saleOf(env)?.notTo);
    }));
  } catch (e) {
    if (e instanceof TooFast) return tooFast(e);
    say("billing_plan_unread", { why: why(e) });
    return answer({ error: "your plan can't be read right now; try again soon" }, 503);
  }
}

/** Ends at Stripe what is on the list for it; and we are told where something was taken after a cancellation (late.ts). */
const endNow = (s: NonNullable<ReturnType<typeof settings>>): Promise<void> => endAtStripe(s.db, s.stripe, s.nowS(), s.terms).then(() => warnUs(s.db)).catch((e) => say("billing_ends_failed", { why: why(e) }));

/** What each refusal is as an answer. */
const REFUSED: Record<Refusal, number> = { has_plan: 409, changed: 409, not_sold_to: 403, blocked: 403, too_many: 429, stopped_today: 429, no_page: 404, address: 400, vat_needed: 409, vat_form: 400, vat_set: 409, vat_pending: 409, vat_review: 409, not_agreed: 409 };
/** What a person does about their own plan: POST from our own pages only, as JSON. */
async function act(req: Request, env: BillingEnv, ctx: Ctx, deps: Deps, s: NonNullable<ReturnType<typeof settings>>, what: string): Promise<Response> {
  if (req.method !== "POST") return no(405, { allow: "POST" });
  const origin = new URL(req.url).origin;
  if (req.headers.get("origin") !== origin) return answer({ error: "cross-site request" }, 403);
  const who = await (deps.session ?? sessionResult)(req, env as ShareEnv, ctx);
  if (who.kind === "unavailable") return answer({ error: "sign-in can't be checked right now; try again soon" }, 503);
  if (who.kind !== "ok") return answer({ error: "sign in first" }, 401);
  const raw = await bytes(req);
  let b: Record<string, unknown> = {};
  try { b = Object(JSON.parse(new TextDecoder().decode(raw ?? new Uint8Array()))); } catch { return answer({ error: "JSON, please" }, 400); }
  const word = (k: string, re: RegExp) => (typeof b[k] === "string" && re.test(b[k] as string) ? (b[k] as string) : null);
  try {
    await counted(s.db, who.id, "act", s.nowS());
    if (what === "manage") return await manage(env, s, who.id, String(b.what), origin + "/plan");
    const sale = saleOf(env);
    if (!plansSold(env) || !sale) return answer({ error: "nothing is on sale", code: "not_on_sale" }, 409);
    const session = word("session", /^cs_[A-Za-z0-9_]{1,250}$/), quote = word("quote", /^[0-9a-f]{32}$/), vat = b.vat, agreed = word("agreed", /^[a-z0-9.-]{1,40}$/);
    const does = what === "checkout" ? (shop: Shop) => checkout(shop, who.id)
      : what === "return" && session && (vat === undefined || (typeof vat === "string" && vat.length <= 100)) ? (shop: Shop) => comeBack(shop, who.id, session, vat)
      : what === "pay" && session && quote ? (shop: Shop) => pay(shop, who.id, session, quote, agreed)
      : what === "drop" ? (shop: Shop) => drop(shop, who.id) : null;
    if (!does) return answer({ error: "not a request of this kind" }, 400);
    const r: Bought = await inTurn(s.db, who.id, s.nowS, deps, (f, turn) => does({ ...s, stripe: s.at(f), sale, origin, turn }));
    // (a subscription that was found on the way and isn't theirs, or that they dropped, ends now)
    if (await s.db.prepare("SELECT 1 AS x FROM billing_ends WHERE account_id = ?1 AND tried_at IS NULL").bind(who.id).first()) ctx.waitUntil(endNow(s));
    const again = "refused" in r && r.refused === "vat_pending" ? { retry_after_s: PENDING_S } : null;
    if ("refused" in r) return answer({ error: r.refused, code: r.refused, ...(r.quote ? { quote: r.quote } : {}), ...(r.country ? { country: r.country } : {}), ...again }, REFUSED[r.refused], again ? { "retry-after": String(PENDING_S) } : {});
    // (word for word: what else is known of the card stays here)
    return answer("url" in r ? { ...("state" in r ? { state: r.state } : {}), url: r.url } : "quote" in r ? { state: r.state, quote: r.quote } : { state: r.state });
  } catch (e) {
    if (e instanceof TooFast) return tooFast(e);
    if (e instanceof Busy) return answer({ error: "another request of yours is at work; try again in a moment", code: "busy", retry_after_s: e.wait }, 409, { "retry-after": String(e.wait) });
    // (it was closed or shut out while this was at work: nothing more was done)
    if (!(await mayBuy(s.db, who.id).catch(() => true))) return answer({ error: "blocked", code: "blocked" }, 403);
    say("billing_act_failed", { what, why: why(e) });
    return answer({ error: "that didn't work just now; nothing is charged twice if you try again" }, 503);
  } finally {
    // (the page asks for the plan next, and must not be told the old one)
    (deps.held ?? HELD).delete(who.id);
  }
}
async function manage(env: BillingEnv, s: NonNullable<ReturnType<typeof settings>>, account: string, what: string, back: string): Promise<Response> {
  const r = await s.db.prepare("SELECT customer_id, subscription_id, over_id FROM billing_accounts WHERE account_id = ?1").bind(account).first<{ customer_id: string; subscription_id: string | null; over_id: string | null }>();
  const running = r?.subscription_id && r.over_id !== r.subscription_id ? r.subscription_id : null, how = text(env.STRIPE_PORTAL);
  if (!["pay", "card", "receipts", "cancel", "keep"].includes(what)) return answer({ error: "not a request of this kind" }, 400);
  if (!r?.subscription_id || (what !== "receipts" && !running)) return answer({ error: "you have no plan", code: "no_plan" }, 409);
  if (what === "pay") {
    const url = await s.stripe.payAt(running!);
    return url ? answer({ url }) : answer({ error: "nothing is unpaid", code: "nothing_to_pay" }, 409);
  }
  if (what === "keep") {
    await s.stripe.keep(running!);
    await look(s.db, s.stripe, account, s.nowS, s.terms);
    return answer({ state: "ok" });
  }
  if (!PORTAL.test(how)) throw new Error("no page for that is set");
  return answer({ url: await s.stripe.manage(r.customer_id, how, back, what === "cancel" ? { cancel: running! } : (what as "card" | "receipts")) });
}

/** POST /api/billing/stripe (above) and GET /api/billing/plan, or null for another path, or where payments are off. */
export async function handleBilling(req: Request, env: BillingEnv, ctx: Ctx, deps: Deps = {}): Promise<Response | null> {
  const path = new URL(req.url).pathname;
  const act_ = ACTS.exec(path)?.[1];
  if (path !== PATH && path !== MINE && !act_) return null;
  const s = settings(env, deps);
  if (!s) return null;
  if (act_) return act(req, env, ctx, deps, s, act_);
  if (path === MINE) return mine(req, env, ctx, deps, s);
  if (req.method !== "POST") return no(405, { allow: "POST" });
  const body = await bytes(req);
  if (!body) return no(413);
  const m = await verifyEvent(body, req.headers.get("stripe-signature"), text(env.STRIPE_SECRETS).split(",").map((x) => x.trim()).filter(Boolean), { nowS: s.nowS(), live: s.live });
  if (!m.ok) {
    // (a wrong secret of ours looks like this too, and nobody would notice: the log says it)
    say("stripe_message_refused", { reason: m.reason });
    return no(400);
  }
  try {
    // (a dispute or a bank's warning names only the charge)
    const customer = m.event.customer ?? (m.event.charge ? await s.stripe.customerOf(m.event.charge) : null);
    if (customer === null) return no(200);
    const ours = await s.db.prepare("SELECT account_id FROM billing_accounts WHERE customer_id = ?1").bind(customer).first<{ account_id: string }>();
    if (ours && m.event.type.startsWith("customer.tax_id.")) {
      await lookAtVat(s.db, s.stripe, ours.account_id, customer, s.nowS());
      return no(200);
    }
    // (one that was begun, and whose id we never heard: this message may be the first word of it)
    if (ours && m.event.type === "customer.subscription.created") await takeOver(s, ours.account_id);
    if (ours) await look(s.db, s.stripe, ours.account_id, s.nowS, s.terms);
    // (a payment for what is over, or one of it whose dispute is won, of an account that may be closed by now: written down,
    // to be given back)
    if (m.event.type === "invoice.paid" || m.event.type === "charge.dispute.closed") await paidLate(s.db, s.stripe, customer, s.nowS(), s.terms);
    // (what must end there ends now, not at the next daily run: Stripe says that a month begins about an hour before it charges it)
    const due = await s.db.prepare("SELECT 1 AS x FROM billing_ends WHERE id = ?1 OR customer_id = ?1 OR id = (SELECT subscription_id FROM billing_accounts WHERE customer_id = ?1)").bind(customer).first();
    if (due) ctx.waitUntil(endNow(s));
    else await warnUs(s.db);
    return no(200);
  } catch (e) {
    say("stripe_message_failed", { id: m.event.id, type: m.event.type, why: why(e) });
    return no(503);
  }
}

/**
 * The daily look, for the messages that never came: closed accounts' cards whose time is over, what must end at Stripe, then
 * each account with a subscription, the one looked at longest ago first.  One that has ended is looked at once a week; of one that is over for good only its
 * payments are read, for OVER_S.
 */
export async function billingScheduled(env: BillingEnv, deps: Deps = {}): Promise<void> {
  // (first and by itself: a closed account's card isn't kept longer because something else fails, or because payments were
  // turned off since.  A site that never had them may not have the table)
  if (env.SHARE_DB) await forgetCards(env.SHARE_DB, deps.nowS?.() ?? Math.floor(Date.now() / 1000)).catch((e) => { if (!/no such table/.test(String((e as Error)?.message))) say("billing_cards_kept", { why: why(e) }); });
  const s = settings(env, deps);
  if (!s) return;
  const t = s.nowS();
  let failed = 0;
  // (who had a payment page lately: a subscription that was begun, and whose id we never heard, is found.  Those without a plan
  // first; beside a plan it is a second one, and ends)
  for (const { account_id } of (await s.db.prepare(`SELECT c.account_id FROM billing_checkouts c JOIN billing_accounts b ON b.account_id = c.account_id
    WHERE c.created_at > ?1 GROUP BY c.account_id ORDER BY MAX(b.subscription_id IS NOT NULL AND b.subscription_id IS NOT b.over_id), c.account_id LIMIT ?2`).bind(t - 3 * DAY, LOOKS_MAX).all<{ account_id: string }>()).results)
    await takeOver(s, account_id).catch((e) => { failed++; say("billing_look_failed", { why: why(e) }); });
  await s.db.prepare("DELETE FROM billing_checkouts WHERE created_at < ?1").bind(t - 7 * DAY).run();
  await s.db.prepare("DELETE FROM billing_asks WHERE since < ?1").bind(t - DAY).run();
  await s.db.prepare("DELETE FROM billing_turns WHERE until < ?1").bind(t - DAY).run();
  const all = (await s.db.prepare(`SELECT account_id FROM billing_accounts WHERE subscription_id IS NOT NULL AND over_id IS NOT subscription_id
    AND COALESCE(checked_at, 0) < CASE WHEN state IN ('none', 'unpaid', 'trial', 'plan', 'late', 'review', 'disputed', 'paused') THEN ?1 ELSE ?2 END
    ORDER BY COALESCE(checked_at, 0), account_id LIMIT ?3`).bind(t - 20 * HOUR, t - 7 * DAY, LOOKS_MAX + 1).all<{ account_id: string }>()).results.map((r) => r.account_id);
  if (all.length > LOOKS_MAX) say("billing_looks_left"), all.pop();
  const next = all.values();
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (const account of next) await look(s.db, s.stripe, account, s.nowS, s.terms).catch((e) => { failed++; say("billing_look_failed", { why: why(e) }); });
  }));
  // (what is over: only whether something was paid for it since; the one looked at longest ago first, whether it could be read
  // or not, so that each has its turn)
  const most = deps.overs ?? LOOKS_MAX;
  const over = (await s.db.prepare("SELECT subscription_id AS id, customer_id AS customer FROM billing_over WHERE at > ?1 ORDER BY COALESCE(looked_at, 0), at, subscription_id LIMIT ?2").bind(t - OVER_S, most + 1).all<{ id: string; customer: string }>()).results;
  if (over.length > most) say("billing_over_left"), over.pop();
  const late = over.values();
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (const o of late) {
      await paidLate(s.db, s.stripe, o.customer, t, s.terms, o.id).catch((e) => { failed++; say("billing_over_failed", { why: why(e) }); });
      await s.db.prepare("UPDATE billing_over SET looked_at = ?2 WHERE subscription_id = ?1").bind(o.id, t).run();
    }
  }));
  // (VAT numbers that Stripe had no answer on yet, for the messages that never came; the one asked longest ago first)
  for (const v of (await s.db.prepare("SELECT v.account_id, b.customer_id FROM billing_vat v JOIN billing_accounts b ON b.account_id = v.account_id WHERE v.state = 'pending' ORDER BY COALESCE(v.asked_at, 0), v.account_id LIMIT 50").all<{ account_id: string; customer_id: string }>()).results) {
    await s.db.prepare("UPDATE billing_vat SET asked_at = ?2 WHERE account_id = ?1").bind(v.account_id, t).run();
    await lookAtVat(s.db, s.stripe, v.account_id, v.customer_id, t).catch((e) => { failed++; say("billing_vat_unread", { why: why(e) }); });
  }
  // (what a person has given back since: settled, so that its customer can go)
  await settleOwed(s.db, s.stripe, t).catch((e) => { failed++; say("billing_owed_unread", { why: why(e) }); });
  // (after the looks, which may have added to it)
  const left = await endAtStripe(s.db, s.stripe, s.nowS(), s.terms);
  await warnUs(s.db, true);
  for (const h of (await s.db.prepare("SELECT id, held_at, held_why FROM billing_ends WHERE held_at < ?1 ORDER BY held_at, id LIMIT 50").bind(t - HELD_LATE_S).all<{ id: string; held_at: number; held_why: string }>()).results)
    say("billing_customer_held", { id: h.id, since: h.held_at, why: h.held_why });
  say("billing_daily", { looked: all.length, over: over.length, failed, left });
  if (failed) throw new Error(`${failed} of ${all.length + over.length} accounts weren't looked at`);
}
