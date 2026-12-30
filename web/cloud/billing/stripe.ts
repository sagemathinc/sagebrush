// What a customer has at Stripe, read from Stripe: the subscription, what was paid for it, and warnings of fraud about
// that; what is ended there, a subscription or a closed account's customer; and what a customer hasn't used of what it paid.
//
// - The key is a restricted one (rk_...), never the Stripe account's secret key, and of this site's mode; every answer's
//   mode must be the same.
// - Ids are checked before they go into an address.  Every request names the version of the API whose answers are read
//   here, follows no redirect, has a deadline, and reads at most 1 MiB.
// - Amounts are whole cents, and US dollars; anything else is refused.
// - "unavailable" (not reached, 5xx, 429, or our key refused) is never "invalid" (an answer that isn't what was asked
//   for), nor the reverse: after the first one asks again later, and nothing is concluded about the customer from either.
import { CHARGE, CUSTOMER } from "./events.ts";

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
export interface StripeConfig {
  /** rk_test_... or rk_live_... */
  key: string;
  live: boolean;
}
export const STRIPE_VERSION = "2024-06-20";
export const ANSWER_MAX_BYTES = 1024 * 1024;
const DEADLINE_MS = 10_000;

export class StripeError extends Error {
  constructor(readonly kind: "invalid" | "unavailable", why: string) {
    super(why);
  }
}
const invalid = (why: string) => new StripeError("invalid", why);
const unavailable = (why: string) => new StripeError("unavailable", why);
export const SUBSCRIPTION = /^sub_[A-Za-z0-9]{1,150}$/;

const STATUSES = ["active", "trialing", "past_due", "incomplete", "incomplete_expired", "unpaid", "canceled", "paused"] as const;
export interface Subscription {
  id: string;
  customer: string;
  status: (typeof STATUSES)[number];
  /** seconds */
  trialEnd: number | null;
  periodStart: number;
  periodEnd: number;
  /** its trial was moved already, once its first payment had been checked (trialTo) */
  moved: boolean;
  /** no money is taken for it for now, and its months give nothing */
  paused: boolean;
  /** when it ends, where that is set already (cancelled, but still running); null: it goes on */
  endsAt: number | null;
  /** the country of the card that the next month would be taken from, where Stripe says it (nextCard) */
  country: string | null;
}
export interface Charge {
  id: string;
  at: number;
  /** cents: what was really taken, and what of it was given back */
  captured: number;
  refunded: number;
  disputed: boolean;
  /** the end of the period it paid for, as its invoice says (seconds); 0: none.  Not when it was paid: a month's charge
   * may succeed only in the next one */
  paidTo: number;
  /** Stripe's fingerprint of the card and the country that issued it, each null where Stripe has none; null for another
   * way to pay */
  card: { fingerprint: string | null; country: string | null } | null;
  /** Radar, or a person, still checks it */
  review: boolean;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown, what: string): Obj => {
  if (v === null || typeof v !== "object" || Array.isArray(v)) throw invalid(`${what} is no object`);
  return v as Obj;
};
/** A whole number from 0, as JSON gives it (one past 2^53 isn't safe, and refused). */
const whole = (v: unknown, what: string): number => {
  if (!Number.isSafeInteger(v) || (v as number) < 0) throw invalid(`${what} is no whole number`);
  return v as number;
};
const yesNo = (v: unknown, what: string): boolean => {
  if (typeof v !== "boolean") throw invalid(`${what} is neither true nor false`);
  return v;
};
/** A country's two letters, or null where Stripe says null. */
const country = (v: unknown): string | null => {
  if (v === null) return null;
  if (typeof v !== "string" || !/^[A-Z]{2}$/.test(v)) throw invalid("no country");
  return v;
};
const MOVED = "trial_moved";
const DISPUTES: Record<string, "open" | "won" | "lost"> = {
  warning_needs_response: "open", warning_under_review: "open", needs_response: "open", under_review: "open", appeal_needs_response: "open", appeal_under_review: "open",
  won: "won", warning_closed: "won", lost: "lost", prevented: "lost",
};
const id = (v: unknown, re: RegExp, what: string): string => {
  const s = v !== null && typeof v === "object" ? (v as Obj).id : v;
  if (typeof s !== "string" || !re.test(s)) throw invalid(`${what} is no id of its kind`);
  return s;
};

/** The country of the card that the next invoice is taken from, in Stripe's own order: the subscription's payment method,
 * the subscription's source, the customer's payment method, the customer's source.  null: no card, or Stripe says none. */
function nextCard(s: Obj, of: Obj): string | null {
  const theirs = of.deleted === true ? [] : [obj(of.invoice_settings, "the customer's settings").default_payment_method, of.default_source];
  const ways = [s.default_payment_method, s.default_source, ...theirs];
  if (ways.includes(undefined)) throw invalid("no word on the card");
  const way = ways.find((w) => w !== null);
  if (way === undefined) return null;
  const w = obj(way, "the way to pay");
  // (a source may be the card itself, or hold one)
  if (w.object === "card") return country(w.country);
  return w.type === "card" ? country(obj(w.card, "the card").country) : null;
}
/** The end of the period that an invoice is for: its line of the subscription, not what was added to it. */
function paidTo(invoice: Obj): number {
  const l = obj(invoice.lines, "an invoice's lines");
  if (!Array.isArray(l.data)) throw invalid("no lines");
  const ends = l.data.map((x) => obj(x, "a line")).filter((x) => x.type === "subscription").map((x) => whole(obj(x.period, "a line's period").end, "a line's end"));
  if (ends.length === 0 && l.has_more !== false) throw invalid("an invoice of too many lines");
  return Math.max(0, ...ends);
}

export class Stripe {
  readonly #c: StripeConfig;
  readonly #fetch: Fetch;
  constructor(c: StripeConfig, f: Fetch = (u, i) => fetch(u, i)) {
    if (!new RegExp(`^rk_${c.live ? "live" : "test"}_[A-Za-z0-9]{10,247}$`).test(c.key ?? "")) throw new Error(`Stripe's key must be a restricted ${c.live ? "live" : "test"} key`);
    this.#c = c;
    this.#fetch = f;
  }

  async #get(path: string, object: string, method = "GET", form?: string): Promise<Obj> {
    let r: Response, text = "";
    try {
      r = await this.#fetch("https://api.stripe.com/v1/" + path, { method, headers: { authorization: `Bearer ${this.#c.key}`, "stripe-version": STRIPE_VERSION, ...(form === undefined ? {} : { "content-type": "application/x-www-form-urlencoded" }) }, body: form, redirect: "manual", signal: AbortSignal.timeout(DEADLINE_MS) });
    } catch {
      throw unavailable("Stripe wasn't reached");
    }
    if (r.status !== 200) {
      await r.body?.cancel().catch(() => {});
      // (our key refused is our fault, not an answer about the customer: said in the log, since asking again won't repair it)
      if (r.status === 401 || r.status === 403) console.log(JSON.stringify({ code: "stripe_key_refused", status: r.status }));
      throw [401, 403, 429].includes(r.status) || r.status >= 500 ? unavailable(`Stripe answered ${r.status}`) : invalid(`Stripe answered ${r.status}`);
    }
    try {
      const dec = new TextDecoder("utf-8", { fatal: true });
      let n = 0;
      if (r.body) for await (const b of r.body as unknown as AsyncIterable<Uint8Array>) {
        if ((n += b.length) > ANSWER_MAX_BYTES) throw invalid("a long answer");
        text += dec.decode(b, { stream: true });
      }
      text += dec.decode();
    } catch (e) {
      throw e instanceof StripeError ? e : unavailable("the answer was cut off");
    }
    let v: unknown;
    try { v = JSON.parse(text); } catch { throw invalid("the answer isn't JSON"); }
    const o = obj(v, "the answer");
    if (o.object !== object) throw invalid(`the answer is no ${object}`);
    // (a list has no mode of its own: its entries have.  Nor has a customer that is deleted)
    if (object !== "list" && !(object === "customer" && o.deleted === true)) this.#mode(o);
    return o;
  }
  #mode(o: Obj): Obj {
    if (o.livemode !== this.#c.live) throw invalid("the answer is of the other mode");
    return o;
  }
  /** Every entry of a list of `object`, page after page: a part of it is no answer.  Pages of ten, as an invoice with its
   * charge can be 10 KiB and more; a hundred of them is eighty years of months. */
  async #list(path: string, object: string): Promise<Obj[]> {
    const all: Obj[] = [];
    for (let page = 0, after = ""; page < 100; page++) {
      const l = await this.#get(`${path}&limit=10${after}`, "list");
      if (!Array.isArray(l.data)) throw invalid("no list");
      for (const x of l.data) {
        const o = this.#mode(obj(x, "an entry"));
        if (o.object !== object) throw invalid(`an entry is no ${object}`);
        all.push(o);
      }
      if (l.has_more === false) return all;
      after = `&starting_after=${id(all.at(-1), /^[a-z]{2,10}_[A-Za-z0-9]{1,250}$/, "the last entry")}`;
    }
    throw invalid("a list without an end");
  }

  async subscription(sub: string): Promise<Subscription> {
    // (with every way to pay that the next month may be taken from)
    const s = await this.#get("subscriptions/" + id(sub, SUBSCRIPTION, "the subscription") + "?expand[]=default_payment_method&expand[]=default_source&expand[]=customer.invoice_settings.default_payment_method&expand[]=customer.default_source", "subscription");
    if (id(s.id, SUBSCRIPTION, "the answer") !== sub) throw invalid("another subscription");
    if (!(STATUSES as readonly unknown[]).includes(s.status)) throw invalid("a status we don't know");
    const periodEnd = whole(s.current_period_end, "the period's end"), stops = yesNo(s.cancel_at_period_end, "cancel_at_period_end");
    const of = obj(s.customer, "its customer");
    return {
      id: sub, customer: id(of, CUSTOMER, "its customer"), status: s.status as Subscription["status"],
      trialEnd: s.trial_end === null ? null : whole(s.trial_end, "the trial's end"),
      periodStart: whole(s.current_period_start, "the period's start"), periodEnd,
      endsAt: s.cancel_at !== null ? whole(s.cancel_at, "its end") : stops ? periodEnd : null,
      moved: MOVED in obj(s.metadata, "its metadata"),
      paused: s.pause_collection !== null && !!obj(s.pause_collection, "its pause"),
      country: nextCard(s, of),
    };
  }

  /** What was really taken for this subscription, the oldest first: the charges of its paid invoices.  An invoice of
   * nothing (a trial's first day) has none, and an attempt that failed is on no paid one. */
  async charges(sub: string, customer: string): Promise<Charge[]> {
    const l = await this.#list(`invoices?subscription=${id(sub, SUBSCRIPTION, "the subscription")}&status=paid&expand[]=data.charge.review`, "invoice");
    return l.flatMap((i) => {
      if (id(i.subscription, SUBSCRIPTION, "an invoice's subscription") !== sub) throw invalid("another subscription's invoice");
      if (i.status !== "paid") throw invalid("an invoice that isn't paid");
      if (i.charge === null) return [];
      const c = this.#mode(obj(i.charge, "an invoice's charge"));
      if (!["succeeded", "pending", "failed"].includes(c.status as string)) throw invalid("a charge's status we don't know");
      return yesNo(c.captured, "captured") && c.status === "succeeded" ? [this.#charge(c, customer, paidTo(i))] : [];
    }).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  }
  #charge(c: Obj, customer: string, paidTo: number): Charge {
    if (id(c.customer, CUSTOMER, "a charge's customer") !== customer) throw invalid("another customer's charge");
    if (c.currency !== "usd") throw invalid("a charge that isn't in US dollars");
    // (paid by card, and no word on the card: no answer, never "no card")
    const by = obj(c.payment_method_details, "how it was paid");
    if (typeof by.type !== "string") throw invalid("no word on how it was paid");
    const card = by.type === "card" ? obj(by.card, "its card") : null;
    if (card && card.fingerprint !== null && !(typeof card.fingerprint === "string" && /^[A-Za-z0-9]{1,100}$/.test(card.fingerprint))) throw invalid("no fingerprint");
    return {
      id: id(c.id, CHARGE, "a charge"), at: whole(c.created, "a charge's time"), captured: whole(c.amount_captured, "a charge's amount"), refunded: whole(c.amount_refunded, "a refund's amount"),
      disputed: yesNo(c.disputed, "disputed"), paidTo,
      card: card && { fingerprint: card.fingerprint as string | null, country: country(card.country) },
      review: c.review !== null && yesNo(obj(c.review, "its review").open, "whether it is still checked"),
    };
  }

  /** Whether a customer is deleted at Stripe already. */
  async gone(customer: string): Promise<boolean> {
    const c = await this.#get("customers/" + id(customer, CUSTOMER, "the customer"), "customer");
    if (id(c.id, CUSTOMER, "the answer") !== customer) throw invalid("another customer");
    return c.deleted === true;
  }

  /** How the disputes about a charge stand.  (Its own "disputed" stays true for good, also once we have won.) */
  async dispute(charge: string): Promise<"open" | "won" | "lost"> {
    const l = await this.#list(`disputes?charge=${id(charge, CHARGE, "the charge")}`, "dispute");
    if (l.length === 0) throw invalid("a disputed charge without a dispute");
    const all = l.map((d) => {
      if (id(d.charge, CHARGE, "what it is about") !== charge) throw invalid("a dispute about another charge");
      const how = DISPUTES[d.status as string];
      if (!how) throw invalid("a dispute's status we don't know");
      return how;
    });
    return all.includes("lost") ? "lost" : all.includes("open") ? "open" : "won";
  }

  /** A customer's invoices that nobody has paid, and that can still be: by the link in Stripe's mail, for one. */
  async #payable(customer: string): Promise<Obj[]> {
    const all: Obj[] = [];
    for (const status of ["open", "uncollectible"]) for (const i of await this.#list(`invoices?customer=${id(customer, CUSTOMER, "the customer")}&status=${status}`, "invoice")) {
      if (id(i.customer, CUSTOMER, "an invoice's customer") !== customer) throw invalid("another customer's invoice");
      if (i.status !== status) throw invalid("an invoice of another status");
      all.push(i);
    }
    return all;
  }
  async payable(customer: string): Promise<boolean> {
    return (await this.#payable(customer)).length > 0;
  }

  /** A customer's subscriptions that haven't ended. */
  async subscriptionsOf(customer: string): Promise<string[]> {
    return (await this.#list(`subscriptions?customer=${id(customer, CUSTOMER, "the customer")}`, "subscription")).map((s) => {
      if (id(s.customer, CUSTOMER, "its customer") !== customer) throw invalid("another customer's subscription");
      return id(s.id, SUBSCRIPTION, "a subscription");
    });
  }

  /** Whose charge it is; null: no customer's. */
  async customerOf(charge: string): Promise<string | null> {
    const c = await this.#get("charges/" + id(charge, CHARGE, "the charge"), "charge");
    return this.#mode(c).customer === null ? null : id(c.customer, CUSTOMER, "the charge's customer");
  }

  /** Ends a subscription now (sub_...), or deletes a customer (cus_...), which ends its subscriptions and lets nothing new
   * be paid.  It returns once that is so, and may be asked again: Stripe still answers for one that has ended. */
  async end(what: string): Promise<void> {
    const customer = CUSTOMER.test(what), path = customer ? "customers/" + what : "subscriptions/" + id(what, SUBSCRIPTION, "what is to end");
    const object = customer ? "customer" : "subscription";
    const ended = (o: Obj) => o.id === what && (customer ? o.deleted === true : o.status === "canceled" || o.status === "incomplete_expired");
    try {
      if (ended(await this.#get(path, object, "DELETE"))) return;
    } catch (e) {
      if (!(e instanceof StripeError) || e.kind !== "invalid") throw e;
      if (ended(await this.#get(path, object))) return;
    }
    throw invalid(`the ${object} hasn't ended`);
  }

  /** Changes a subscription, and returns once Stripe says it is so.  One that has ended is left alone. */
  async #set(sub: string, body: string, so: (o: Obj) => boolean, not: string): Promise<void> {
    const path = "subscriptions/" + id(sub, SUBSCRIPTION, "what is to change");
    const is = (o: Obj) => o.id === sub && (so(o) || o.status === "canceled" || o.status === "incomplete_expired");
    try {
      if (is(await this.#get(path, "subscription", "POST", body))) return;
    } catch (e) {
      if (!(e instanceof StripeError) || e.kind !== "invalid") throw e;
      if (is(await this.#get(path, "subscription"))) return;
    }
    throw invalid(not);
  }
  /** Lets a subscription run to the end of the period it is in, and no further: nothing more is taken for a next one. */
  endWithPeriod(sub: string): Promise<void> {
    return this.#set(sub, "cancel_at_period_end=true", (o) => o.cancel_at_period_end === true, "the subscription goes on");
  }
  /** Takes nothing more for a subscription for now, or goes on.  Invoices of the time between are void: they are never
   * charged later. */
  pause(sub: string, on: boolean): Promise<void> {
    return this.#set(sub, on ? "pause_collection[behavior]=void" : "pause_collection=", (o) => (o.pause_collection !== null) === on, on ? "the subscription isn't paused" : "the subscription is still paused");
  }
  /** Lets a trial run to this moment (seconds); its first month is charged then.  The same change marks it as moved: whoever
   * doesn't hear of its success finds that, and doesn't move it a second time. */
  trialTo(sub: string, end: number): Promise<void> {
    return this.#set(sub, `trial_end=${whole(end, "the trial's end")}&proration_behavior=none&metadata[${MOVED}]=yes`, (o) => o.trial_end === end && MOVED in obj(o.metadata, "its metadata"), "the trial's end hasn't changed");
  }

  /** Whether the card's bank has warned that this charge is a fraud. */
  async warned(charge: string): Promise<boolean> {
    const l = await this.#list(`radar/early_fraud_warnings?charge=${id(charge, CHARGE, "the charge")}`, "radar.early_fraud_warning");
    for (const w of l) if (id(w.charge, CHARGE, "what it warns of") !== charge) throw invalid("a warning about another charge");
    return l.length > 0;
  }
}
