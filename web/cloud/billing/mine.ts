// A person's own plan, as their page shows it (GET /api/billing/plan): what they have, until when, what is taken next and
// from which card.  What they may use is never decided here: that is look()'s grant and share/paid.ts.  Nothing in the
// answer is an id of Stripe's.
import type { D1 } from "../share/server.ts";
import { NO_SITES, paidNow } from "../share/paid.ts";
import { ALLOWED, EU, FAILED_CARD_S, look, type State } from "./plan.ts";
import type { Stripe } from "./stripe.ts";
import type { Terms } from "./terms.ts";

export interface Mine {
  /** none: never had one.  checking: a payment is on its way, and nothing is known of it yet; review: it was paid, and is still
   * checked.  unpaid: one was begun, and the bank waits for the person, or said no.  late: a charge failed, and Stripe tries again.  cancelled: it runs to its end, and nothing more is taken.
   * disputed, paused: no plan for now, and nothing is taken.  site, grant: paid by something else than a plan of one's own */
  state: "none" | "checking" | "unpaid" | "review" | "trial" | "plan" | "late" | "cancelled" | "disputed" | "paused" | "ended" | "site" | "grant";
  /** its last day as things stand (seconds): the trial's end, the end of what is paid, or the last day of one that is late */
  until: number | null;
  /** cancelled: whether it is a trial that ends */
  trial?: true;
  /** what is taken next, its tax in it (cents); then each month after that, where it isn't the same */
  next: { at: number; cents: number; tax_cents: number } | null;
  later: { cents: number; tax_cents: number } | null;
  /** (unpaid, late) what isn't paid, and since when */
  late: { cents: number; since: number } | null;
  card: { brand: string; last4: string } | null;
  ended_at: number | null;
  /** ended: why, where it wasn't the person who ended it */
  why: "refunded" | "country" | "card" | "payment" | null;
  /** what one can buy, before tax; null where nothing is on sale */
  offer: { first_cents: number; days: number; month_cents: number; currency: "usd" } | null;
  may_buy: boolean;
  /** this account had its trial: what it buys now begins with a month */
  had_trial: boolean;
  /** the countries we don't sell to yet (two letters) */
  not_sold_to: string[];
}

/** For how long an answer of Stripe's to look() is good enough for the page (seconds); and while a payment is waited for. */
const LOOKED_S = 60, WAITS_S = 5;
type Row = { trial: number; subscription_id: string | null; over_id: string | null; state: State | "none"; checked_at: number | null; over_at: number | null };
const read = (db: D1, account: string, now: number) => db.prepare(`SELECT b.subscription_id, b.over_id, b.state, b.checked_at, (b.trial_at IS NOT NULL OR EXISTS (SELECT 1 FROM billing_trial_cards c WHERE c.account_id = ?1)) AND NOT ${ALLOWED} AS trial, (SELECT o.at FROM billing_over o WHERE o.subscription_id = b.subscription_id) AS over_at
  FROM billing_accounts b WHERE b.account_id = ?1`).bind(account, now).first<Row>();
const WHY: Partial<Record<State, Mine["why"]>> = { refunded: "refunded", country: "country", card: "card", short: "payment", unpaid: "payment" };

/** Throws where Stripe or the database can't be read: the page says so, and never "you have no plan". */
export async function myPlan(s: { db: D1; stripe: Stripe; nowS: () => number; terms: Terms }, account: string, sold: boolean, notTo: string[] = []): Promise<Mine> {
  const { db, stripe, terms } = s, now = s.nowS();
  let row = await read(db, account, now);
  if (row?.subscription_id && row.over_id !== row.subscription_id && (row.checked_at ?? 0) <= now - (row.state === "none" || row.state === "unpaid" ? WAITS_S : LOOKED_S)) {
    await look(db, stripe, account, s.nowS, terms);
    row = await read(db, account, now);
  }
  const m: Mine = {
    state: "none", until: null, next: null, later: null, late: null, card: null, ended_at: null, why: null, may_buy: false, had_trial: row?.trial === 1, not_sold_to: [...EU, ...notTo],
    offer: sold ? { first_cents: terms.firstCents, days: terms.trialDays, month_cents: terms.monthCents, currency: "usd" } : null,
  };
  const over = !!row?.subscription_id && row.over_id === row.subscription_id;
  if (!row?.subscription_id || over || row.state === "ended") {
    if (row?.subscription_id) Object.assign(m, { state: "ended", ended_at: row.over_at, why: WHY[row.state as State] ?? null });
    // (paid by something else: that is what the page is about)
    const p = await paidNow(db, account, now, NO_SITES);
    if (p.by === "site" || p.by === "grant") Object.assign(m, { state: p.by, until: p.until });
    m.may_buy = sold;
    return m;
  }
  const state = row.state;
  if (state === "none" || state === "unpaid") {
    const l = await stripe.unpaid(row.subscription_id);
    return l.length === 0 ? { ...m, state: "checking" } : { ...m, state: "unpaid", late: { cents: l.reduce((n, i) => n + i.cents, 0), since: Math.min(...l.map((i) => i.at)) } };
  }
  const sub = await stripe.subscription(row.subscription_id);
  m.card = sub.card;
  if (state === "review" || state === "disputed" || state === "paused") return { ...m, state };
  if (state === "late") {
    const l = await stripe.unpaid(sub.id);
    return { ...m, state, until: sub.periodStart + FAILED_CARD_S, late: { cents: l.reduce((n, i) => n + i.cents, 0), since: sub.periodStart } };
  }
  const trial = state === "trial";
  // (a card that we can't take a next month from ends it with its period, whether or not Stripe was told already)
  if (sub.endsAt !== null || (sub.country !== null && EU.has(sub.country)))
    return { ...m, state: "cancelled", until: Math.min(sub.endsAt ?? Infinity, sub.periodEnd), ...(trial ? { trial } : {}), why: sub.country !== null && EU.has(sub.country) ? "country" : null };
  Object.assign(m, { state: trial ? "trial" : "plan", until: trial ? sub.trialEnd : sub.periodEnd });
  if (sub.paused) return m;
  const next = await stripe.next(sub.id);
  m.next = { at: next.at, cents: next.cents, tax_cents: next.tax };
  if (next.discounted) {
    const full = await stripe.next(sub.id, true);
    m.later = { cents: full.cents, tax_cents: full.tax };
  }
  return m;
}
