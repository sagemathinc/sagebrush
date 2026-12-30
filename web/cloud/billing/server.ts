// Payments' part of the site: Stripe's messages, and the daily look.  Off, a 404 and no work, until its settings are there:
//   STRIPE_MODE     "test" or "live"
//   STRIPE_KEY      a restricted key of that mode (stripe.ts says what it's for)
//   STRIPE_SECRETS  the signing secrets of the address below at Stripe (whsec_...), comma-separated: two while one is changed
//
//   POST /api/billing/stripe   a message from Stripe.  It says whom to look at, no more (events.ts); look() (plan.ts) then
//                              asks Stripe.  Stripe's account has other customers than ours: a message about one of them is
//                              answered 200 and nothing is done.  When Stripe or the database can't be read the answer is
//                              503, and Stripe sends the message again, for up to three days.
//     The kinds to send there: customer.subscription.created, .updated and .deleted, invoice.paid,
//     invoice.payment_failed, customer.updated (a new card), charge.refunded, charge.dispute.created and .closed, review.closed, radar.early_fraud_warning.created.
//     NEVER invoice.created: Stripe holds back every invoice of its account for up to three days while one
//     address doesn't answer that kind with a 200 (docs.stripe.com/billing/subscriptions/webhooks).
//
// Both keep on when nothing can be bought any more: who has paid keeps the plan, and who has cancelled isn't charged.
import type { D1 } from "../share/server.ts";
import { MAX_BODY_BYTES, verifyEvent } from "./events.ts";
import { endAtStripe, forgetCards, look, paidLate } from "./plan.ts";
import { Stripe, type Fetch } from "./stripe.ts";

export interface BillingEnv {
  SHARE_DB?: D1;
  /** the site: "prod" takes only Stripe's live mode, "dev" only its test mode; on any other, payments are off */
  AUTH_ENV?: string;
  STRIPE_MODE?: string;
  STRIPE_KEY?: string;
  STRIPE_SECRETS?: string;
}
/** (for tests; `overs`: how many of what is over one daily run looks at) */
type Deps = { fetch?: Fetch; nowS?: () => number; overs?: number };
type Ctx = { waitUntil(p: Promise<unknown>): void };

const HOUR = 3600, DAY = 24 * HOUR;
const PATH = "/api/billing/stripe";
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
  if (!env.SHARE_DB || !env.STRIPE_MODE || !env.STRIPE_KEY) return null;
  const live = env.STRIPE_MODE === "live";
  try {
    if (!live && env.STRIPE_MODE !== "test") throw 0;
    if (env.AUTH_ENV !== (live ? "prod" : "dev")) throw 0;
    return { db: env.SHARE_DB, live, stripe: new Stripe({ key: env.STRIPE_KEY.trim(), live }, deps.fetch), nowS: () => deps.nowS?.() ?? Math.floor(Date.now() / 1000) };
  } catch {
    say("billing_settings_wrong");
    return null;
  }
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

/** POST /api/billing/stripe (above), or null for another path, or where payments are off. */
export async function handleBilling(req: Request, env: BillingEnv, ctx: Ctx, deps: Deps = {}): Promise<Response | null> {
  if (new URL(req.url).pathname !== PATH) return null;
  const s = settings(env, deps);
  if (!s) return null;
  if (req.method !== "POST") return no(405, { allow: "POST" });
  const body = await bytes(req);
  if (!body) return no(413);
  const m = await verifyEvent(body, req.headers.get("stripe-signature"), (env.STRIPE_SECRETS ?? "").split(",").map((x) => x.trim()).filter(Boolean), { nowS: s.nowS(), live: s.live });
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
    if (ours) await look(s.db, s.stripe, ours.account_id, s.nowS);
    // (a payment for what is over, or one of it whose dispute is won, of an account that may be closed by now: written down,
    // to be given back)
    if (m.event.type === "invoice.paid" || m.event.type === "charge.dispute.closed") await paidLate(s.db, s.stripe, customer, s.nowS());
    // (what must end there ends now, not at the next daily run: Stripe says that a month begins about an hour before it charges it)
    const due = await s.db.prepare("SELECT 1 AS x FROM billing_ends WHERE id = ?1 OR id = (SELECT subscription_id FROM billing_accounts WHERE customer_id = ?1)").bind(customer).first();
    if (due) ctx.waitUntil(endAtStripe(s.db, s.stripe, s.nowS()).catch((e) => say("billing_ends_failed", { why: why(e) })));
    return no(200);
  } catch (e) {
    say("stripe_message_failed", { id: m.event.id, type: m.event.type, why: why(e) });
    return no(503);
  }
}

/**
 * The daily look, for the messages that never came: what must end at Stripe, then each account with a subscription, the
 * one looked at longest ago first.  One that has ended is looked at once a week; of one that is over for good only its
 * payments are read, for OVER_S.
 */
export async function billingScheduled(env: BillingEnv, deps: Deps = {}): Promise<void> {
  const s = settings(env, deps);
  if (!s) return;
  const t = s.nowS();
  let failed = 0;
  const all = (await s.db.prepare(`SELECT account_id FROM billing_accounts WHERE subscription_id IS NOT NULL AND over_id IS NOT subscription_id
    AND COALESCE(checked_at, 0) < CASE WHEN state IN ('none', 'unpaid', 'trial', 'plan', 'late', 'review', 'disputed', 'paused') THEN ?1 ELSE ?2 END
    ORDER BY COALESCE(checked_at, 0), account_id LIMIT ?3`).bind(t - 20 * HOUR, t - 7 * DAY, LOOKS_MAX + 1).all<{ account_id: string }>()).results.map((r) => r.account_id);
  if (all.length > LOOKS_MAX) say("billing_looks_left"), all.pop();
  const next = all.values();
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (const account of next) await look(s.db, s.stripe, account, s.nowS).catch((e) => { failed++; say("billing_look_failed", { why: why(e) }); });
  }));
  // (what is over: only whether something was paid for it since; the one looked at longest ago first, whether it could be read
  // or not, so that each has its turn)
  const most = deps.overs ?? LOOKS_MAX;
  const over = (await s.db.prepare("SELECT subscription_id AS id, customer_id AS customer FROM billing_over WHERE at > ?1 ORDER BY COALESCE(looked_at, 0), at, subscription_id LIMIT ?2").bind(t - OVER_S, most + 1).all<{ id: string; customer: string }>()).results;
  if (over.length > most) say("billing_over_left"), over.pop();
  const late = over.values();
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (const o of late) {
      await paidLate(s.db, s.stripe, o.customer, t, o.id).catch((e) => { failed++; say("billing_over_failed", { why: why(e) }); });
      await s.db.prepare("UPDATE billing_over SET looked_at = ?2 WHERE subscription_id = ?1").bind(o.id, t).run();
    }
  }));
  // (after the looks, which may have added to it)
  const left = await endAtStripe(s.db, s.stripe, s.nowS());
  for (const h of (await s.db.prepare("SELECT id, held_at, held_why FROM billing_ends WHERE held_at < ?1 ORDER BY held_at, id LIMIT 50").bind(t - HELD_LATE_S).all<{ id: string; held_at: number; held_why: string }>()).results)
    say("billing_customer_held", { id: h.id, since: h.held_at, why: h.held_why });
  await forgetCards(s.db, t);
  say("billing_daily", { looked: all.length, over: over.length, failed, left });
  if (failed) throw new Error(`${failed} of ${all.length + over.length} accounts weren't looked at`);
}
