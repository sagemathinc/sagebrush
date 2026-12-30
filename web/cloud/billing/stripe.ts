// What a customer has at Stripe, read from Stripe: the subscription, what was paid for it, and warnings of fraud about
// that; what is ended there, a subscription or a closed account's customer; and what a customer hasn't used of what it paid.
//
// - The key is a restricted one (rk_...), never the Stripe account's secret key, and of this site's mode; every answer's
//   mode must be the same.
// - Ids are checked before they go into an address.  Every request names the version of the API whose answers are read
//   here, follows no redirect, has a deadline, and reads at most 1 MiB.
// - Amounts are whole cents, and US dollars; anything else is refused.
// - "unavailable" (not reached, 5xx, 409, 429, or our key refused) is never "invalid" (an answer that isn't what was asked
//   for), nor the reverse: after the first one asks again later, and nothing is concluded about the customer from either.
import { CHARGE, CUSTOMER } from "./events.ts";
import { keyOf } from "./terms.ts";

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
  /** `used`: the request's name (its idempotency key) belongs to another request, by Stripe's own word */
  constructor(readonly kind: "invalid" | "unavailable", why: string, readonly used = false) {
    super(why);
  }
}
const invalid = (why: string) => new StripeError("invalid", why);
const unavailable = (why: string) => new StripeError("unavailable", why);
/** Whether a refusal is about the request's name: Stripe has a type of its own for that, and other reasons have the same status. */
async function saysUsed(r: Response): Promise<boolean> {
  try {
    let text = "";
    const dec = new TextDecoder();
    if (r.body) for await (const b of r.body as unknown as AsyncIterable<Uint8Array>) if ((text += dec.decode(b, { stream: true })).length > 65536) return false;
    return (JSON.parse(text) as { error?: { type?: unknown } } | null)?.error?.type === "idempotency_error";
  } catch {
    return false;
  }
}
export const SUBSCRIPTION = /^sub_[A-Za-z0-9]{1,150}$/;

const STATUSES = ["active", "trialing", "past_due", "incomplete", "incomplete_expired", "unpaid", "canceled", "paused"] as const;
export interface Subscription {
  id: string;
  customer: string;
  status: (typeof STATUSES)[number];
  /** seconds; each null where it never had a trial */
  trialStart: number | null;
  trialEnd: number | null;
  periodStart: number;
  periodEnd: number;
  /** its trial was moved already, once its first payment had been checked (trialTo) */
  moved: boolean;
  /** the first payment was set as a discount on its first month (firstOff) */
  off: boolean;
  /** no money is taken for it for now, and its months give nothing */
  paused: boolean;
  /** when it ends, where that is set already (cancelled, but still running); null: it goes on */
  endsAt: number | null;
  /** the country of the card that the next month would be taken from, where Stripe says it (nextCard) */
  country: string | null;
  /** that card, for the person to know it by; null where Stripe doesn't say */
  card: { brand: string; last4: string } | null;
}
/** An invoice that is to come, or one that isn't paid (cents). */
export interface Bill { at: number; cents: number; tax: number; discounted: boolean }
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
  /** its card's last four digits, where Stripe says them */
  last4: string | null;
  /** Radar, or a person, still checks it */
  review: boolean;
  /** it is checked now, or was: this stays, also once that is done */
  reviewed: boolean;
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
const MOVED = "trial_moved", OFF = "first_off";
/** Our mark on what we make at Stripe: its account has other customers than ours, and their programs leave alone what has it. */
const MARK = { "metadata[cocalc_site]": "sagebrush" };
export const SESSION = /^cs_(test|live)_[A-Za-z0-9]{1,230}$/;
const WAY = /^pm_[A-Za-z0-9]{1,250}$/;
/** An address of Stripe's own pages, to send the person to. */
const page = (v: unknown): string => {
  const u = typeof v === "string" && URL.canParse(v) ? new URL(v) : null;
  if (!u || u.protocol !== "https:" || !u.hostname.endsWith(".stripe.com")) throw invalid("no page of Stripe's");
  return u.href;
};
export interface Address { country: string; line1: string; line2: string; city: string; state: string; postal_code: string }
export interface Saved { way: string; fingerprint: string | null; country: string | null; card: { brand: string; last4: string }; address: Address }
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
function nextCard(s: Obj, of: Obj): Pick<Subscription, "country" | "card"> {
  const theirs = of.deleted === true ? [] : [obj(of.invoice_settings, "the customer's settings").default_payment_method, of.default_source];
  const ways = [s.default_payment_method, s.default_source, ...theirs];
  if (ways.includes(undefined)) throw invalid("no word on the card");
  const way = ways.find((w) => w !== null);
  if (way === undefined) return { country: null, card: null };
  const w = obj(way, "the way to pay");
  // (a source may be the card itself, or hold one)
  const c = w.object === "card" ? w : w.type === "card" ? obj(w.card, "the card") : null;
  if (!c) return { country: null, card: null };
  return { country: country(c.country), card: typeof c.brand === "string" && c.brand.length <= 40 && typeof c.last4 === "string" && /^[0-9]{4}$/.test(c.last4) ? { brand: c.brand, last4: c.last4 } : null };
}
/** The end of the period that an invoice is for: its line of the subscription, not what was added to it. */
function paidTo(invoice: Obj): number {
  const l = obj(invoice.lines, "an invoice's lines");
  if (!Array.isArray(l.data)) throw invalid("no lines");
  const ends = l.data.map((x) => obj(x, "a line")).filter((x) => x.type === "subscription").map((x) => whole(obj(x.period, "a line's period").end, "a line's end"));
  if (ends.length === 0 && l.has_more !== false) throw invalid("an invoice of too many lines");
  return Math.max(0, ...ends);
}

const REFUNDS = ["succeeded", "pending", "requires_action", "failed", "canceled"] as const;
/** `ours`: the id of our row for it (refund.ts); null for one that was made at Stripe. */
export interface Refund { id: string; status: (typeof REFUNDS)[number]; ours: string | null }

/** Whether a VAT number is in the EU's register: not known yet, yes, no, or Stripe couldn't ask. */
export type VatState = "pending" | "verified" | "unverified" | "unavailable";
export interface Vat { id: string; value: string; state: VatState }
const TAX_ID = /^txi_[A-Za-z0-9]{1,250}$/;
function vat(o: Obj, customer: string): Vat {
  const state = o.verification === null || o.verification === undefined ? "pending" : obj(o.verification, "its verification").status;
  if (o.type !== "eu_vat" || id(o.customer, CUSTOMER, "whose number it is") !== customer || typeof o.value !== "string" || !/^[A-Z]{2}[A-Z0-9+*]{2,18}$/.test(o.value) || !["pending", "verified", "unverified", "unavailable"].includes(state as string)) throw invalid("no VAT number");
  return { id: id(o.id, TAX_ID, "a VAT number"), value: o.value, state: state as VatState };
}

export class Stripe {
  readonly #c: StripeConfig;
  readonly #fetch: Fetch;
  constructor(c: StripeConfig, f: Fetch = (u, i) => fetch(u, i)) {
    if (!keyOf(c.live).test(c.key ?? "")) throw new Error(`Stripe's key must be a restricted ${c.live ? "live" : "test"} key`);
    this.#c = c;
    this.#fetch = f;
  }

  /** `once`: Stripe does what it was asked under this name once, and answers the same again for a day at least. */
  async #get(path: string, object: string, method = "GET", form?: string, once?: string): Promise<Obj> {
    let r: Response, text = "";
    try {
      r = await this.#fetch("https://api.stripe.com/v1/" + path, { method, headers: { authorization: `Bearer ${this.#c.key}`, "stripe-version": STRIPE_VERSION, ...(form === undefined ? {} : { "content-type": "application/x-www-form-urlencoded" }), ...(once === undefined ? {} : { "idempotency-key": once }) }, body: form, redirect: "manual", signal: AbortSignal.timeout(DEADLINE_MS) });
    } catch {
      throw unavailable("Stripe wasn't reached");
    }
    if (r.status !== 200) {
      const used = once !== undefined && (await saysUsed(r));
      await r.body?.cancel().catch(() => {});
      // (our key refused is our fault, not an answer about the customer: said in the log, since asking again won't repair it)
      if (r.status === 401 || r.status === 403) console.log(JSON.stringify({ code: "stripe_key_refused", status: r.status }));
      // (409: the same request is still at work there, sent a moment before; what comes of it isn't known yet)
      throw [401, 403, 409, 429].includes(r.status) || r.status >= 500 ? unavailable(`Stripe answered ${r.status}`) : new StripeError("invalid", `Stripe answered ${r.status}`, used);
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
    // (a list has no mode of its own: its entries have.  Nor has a customer or a VAT number that is deleted)
    if (object !== "list" && object !== "refund" && !((object === "customer" || object === "tax_id") && o.deleted === true)) this.#mode(o);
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
        const o = object === "refund" ? obj(x, "an entry") : this.#mode(obj(x, "an entry"));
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
      trialStart: s.trial_start === null ? null : whole(s.trial_start, "the trial's start"),
      trialEnd: s.trial_end === null ? null : whole(s.trial_end, "the trial's end"),
      periodStart: whole(s.current_period_start, "the period's start"), periodEnd,
      endsAt: s.cancel_at !== null ? whole(s.cancel_at, "its end") : stops ? periodEnd : null,
      moved: MOVED in obj(s.metadata, "its metadata"), off: OFF in obj(s.metadata, "its metadata"),
      paused: s.pause_collection !== null && !!obj(s.pause_collection, "its pause"),
      ...nextCard(s, of),
    };
  }

  /** (`sub`: null for one that nobody has yet) */
  #bill(i: Obj, sub: string | null, at: unknown): Bill {
    if (sub !== null && id(i.subscription, SUBSCRIPTION, "an invoice's subscription") !== sub) throw invalid("another subscription's invoice");
    if (i.currency !== "usd") throw invalid("an invoice that isn't in US dollars");
    const off = i.total_discount_amounts;
    if (off !== null && !Array.isArray(off)) throw invalid("no word on its discounts");
    return { at: whole(at, "its day"), cents: whole(i.amount_remaining, "its amount"), tax: i.tax === null ? 0 : whole(i.tax, "its tax"), discounted: (off ?? []).some((d) => whole(obj(d, "a discount").amount, "a discount's amount") > 0) };
  }
  /** What Stripe will take next for a subscription that goes on, its tax in it; `full`: as if it had no discount. */
  async next(sub: string, full = false): Promise<Bill> {
    const i = await this.#get(`invoices/upcoming?subscription=${id(sub, SUBSCRIPTION, "the subscription")}${full ? "&discounts=" : ""}`, "invoice");
    return this.#bill(i, sub, i.next_payment_attempt ?? i.period_end);
  }
  /** Its invoices that nobody has paid, and that Stripe still asks for. */
  async unpaid(sub: string): Promise<Bill[]> {
    return (await this.#list(`invoices?subscription=${id(sub, SUBSCRIPTION, "the subscription")}&status=open`, "invoice")).map((i) => {
      if (i.status !== "open") throw invalid("an invoice of another status");
      return this.#bill(i, sub, i.created);
    });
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
      last4: card && typeof card.last4 === "string" && /^[0-9]{4}$/.test(card.last4) ? card.last4 : null,
      review: c.review !== null && yesNo(obj(c.review, "its review").open, "whether it is still checked"), reviewed: c.review !== null,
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
  /** Takes nothing more for a subscription for now, or goes on.  Invoices of the time between are void: they are never
   * charged later. */
  pause(sub: string, on: boolean): Promise<void> {
    return this.#set(sub, on ? "pause_collection[behavior]=void" : "pause_collection=", (o) => (o.pause_collection !== null) === on, on ? "the subscription isn't paused" : "the subscription is still paused");
  }
  /** Lets a trial run to this moment (seconds), also one that is over already; its first month is charged then, so a pause
   * ends with the same change.  That marks it as moved too: whoever doesn't hear of its success finds that, and doesn't
   * move it a second time. */
  trialTo(sub: string, end: number): Promise<void> {
    return this.#set(sub, `trial_end=${whole(end, "the trial's end")}&proration_behavior=none&pause_collection=&metadata[${MOVED}]=yes`, (o) => o.trial_end === end && o.pause_collection === null && MOVED in obj(o.metadata, "its metadata"), "the trial's end hasn't changed");
  }

  // ---- buying (buy.ts)

  /** What a price or the discount takes, as Stripe has it (cents); `each`: "month", or null for one that is paid once. */
  async price(what: string): Promise<{ cents: number; each: string | null }> {
    const p = await this.#get("prices/" + what, "price");
    if (p.id !== what || p.active !== true || p.currency !== "usd") throw invalid("not a price that is on sale in US dollars");
    const r = p.recurring === null ? null : obj(p.recurring, "how often it is paid");
    if (r && r.interval_count !== 1) throw invalid("a price for more than one period");
    return { cents: whole(p.unit_amount, "its amount"), each: r ? String(r.interval) : null };
  }
  async off(coupon: string): Promise<number> {
    const c = await this.#get("coupons/" + coupon, "coupon");
    if (c.id !== coupon || c.valid !== true || c.duration !== "once" || c.currency !== "usd") throw invalid("not a discount for one month in US dollars");
    return whole(c.amount_off, "its amount");
  }
  /** A new customer; `once`: the same name gives the same one. */
  async customer(once: string): Promise<string> {
    return id((await this.#get("customers", "customer", "POST", String(new URLSearchParams(MARK)), once)).id, CUSTOMER, "a new customer");
  }
  /** Opens a page at Stripe that saves a card for this customer, with its address.  It takes no money. */
  async open(customer: string, back: string, expires: number): Promise<{ session: string; url: string }> {
    const s = await this.#get("checkout/sessions", "checkout.session", "POST", String(new URLSearchParams({
      ...MARK, mode: "setup", currency: "usd", customer: id(customer, CUSTOMER, "the customer"), "payment_method_types[0]": "card", billing_address_collection: "required",
      success_url: back + "?session={CHECKOUT_SESSION_ID}", cancel_url: back, expires_at: String(whole(expires, "its end")),
    })));
    return { session: id(s.id, SESSION, "a payment page"), url: page(s.url) };
  }
  /** How such a page stands, and the card once there is one. */
  async opened(session: string, customer: string): Promise<{ status: "open"; url: string } | { status: "expired" } | { status: "complete"; saved: Saved }> {
    const s = await this.#get(`checkout/sessions/${id(session, SESSION, "the payment page")}?expand[]=setup_intent.payment_method`, "checkout.session");
    if (s.id !== session || s.mode !== "setup" || id(s.customer, CUSTOMER, "its customer") !== customer) throw invalid("another payment page");
    if (s.status === "expired") return { status: "expired" };
    if (s.status === "open") return { status: "open", url: page(s.url) };
    if (s.status !== "complete") throw invalid("a payment page's status we don't know");
    const i = obj(s.setup_intent, "what was saved"), w = obj(i.payment_method, "the way to pay");
    if (i.status !== "succeeded" || w.type !== "card" || id(w.customer, CUSTOMER, "whose card it is") !== customer) throw invalid("no card was saved");
    const c = obj(w.card, "the card"), a = obj(obj(w.billing_details, "its details").address, "its address");
    const text = (v: unknown): string => {
      if (v === null) return "";
      if (typeof v !== "string" || v.length > 500) throw invalid("no address");
      return v;
    };
    const land = country(a.country);
    if (land === null || typeof c.brand !== "string" || typeof c.last4 !== "string" || (c.fingerprint !== null && typeof c.fingerprint !== "string")) throw invalid("no word on the card");
    return { status: "complete", saved: {
      way: id(w.id, WAY, "the way to pay"), fingerprint: c.fingerprint as string | null, country: country(c.country), card: { brand: c.brand, last4: c.last4 },
      address: { country: land, line1: text(a.line1), line2: text(a.line2), city: text(a.city), state: text(a.state), postal_code: text(a.postal_code) },
    } };
  }
  /** Ends such a page, so that nothing can be saved there any more.  One that isn't open stays as it is. */
  async close(session: string): Promise<void> {
    try {
      await this.#get(`checkout/sessions/${id(session, SESSION, "the payment page")}/expire`, "checkout.session", "POST", "");
    } catch (e) {
      if (!(e instanceof StripeError) || e.kind !== "invalid") throw e;
    }
  }
  /** Makes this card the one that is charged, and its address the one that the tax goes by.  "invalid": Stripe can't tell the
   * tax for that address. */
  async use(customer: string, { way, address }: Saved): Promise<void> {
    const q = new URLSearchParams({ "invoice_settings[default_payment_method]": way, "tax[validate_location]": "immediately" });
    for (const [k, v] of Object.entries(address)) q.set(`address[${k}]`, v);
    await this.#get("customers/" + id(customer, CUSTOMER, "the customer"), "customer", "POST", String(q));
  }
  /** Takes the card off as the one that is charged.  It returns once Stripe says that none is. */
  async noCard(customer: string): Promise<void> {
    const c = await this.#get("customers/" + id(customer, CUSTOMER, "the customer"), "customer", "POST", "invoice_settings%5Bdefault_payment_method%5D=");
    const left = obj(c.invoice_settings, "how it pays").default_payment_method;
    // (an answer that doesn't say is no answer: it's asked again)
    if (left !== null && (left !== undefined || (await this.charged(customer)) !== null)) throw invalid("the card is still there");
  }
  /** The way to pay that is charged for this customer; null: none. */
  async charged(customer: string): Promise<string | null> {
    const c = await this.#get("customers/" + id(customer, CUSTOMER, "the customer"), "customer");
    if (c.id !== customer || c.deleted === true) return null;
    const w = obj(c.invoice_settings, "how it pays").default_payment_method;
    return w === null ? null : id(w, WAY, "the way to pay");
  }
  /** The customer's VAT numbers of the EU: the one added last is the last here. */
  async vats(customer: string): Promise<Vat[]> {
    const l = (await this.#list(`customers/${id(customer, CUSTOMER, "the customer")}/tax_ids?`, "tax_id")).filter((x) => x.type === "eu_vat");
    return l.map((x) => ({ at: whole(x.created, "when it was added"), v: vat(x, customer) })).sort((a, b) => a.at - b.at).map((x) => x.v);
  }
  /** Adds one.  false: Stripe says that no number looks like that.  Whether it is there now, vats says: never this answer. */
  async addVat(customer: string, value: string): Promise<boolean> {
    try {
      await this.#get(`customers/${id(customer, CUSTOMER, "the customer")}/tax_ids`, "tax_id", "POST", String(new URLSearchParams({ type: "eu_vat", value })));
      return true;
    } catch (e) {
      if (e instanceof StripeError && e.kind === "invalid") return false;
      throw e;
    }
  }
  /** Takes one away; one that is gone already is fine. */
  async dropVat(customer: string, what: string): Promise<void> {
    const path = `customers/${id(customer, CUSTOMER, "the customer")}/tax_ids`;
    try {
      await this.#get(path + "/" + id(what, TAX_ID, "a VAT number"), "tax_id", "DELETE");
    } catch (e) {
      if (!(e instanceof StripeError) || e.kind !== "invalid" || (await this.vats(customer)).some((x) => x.id === what)) throw e;
    }
  }
  /** What Stripe would take for a subscription that nobody has yet: `first`: today, for that price, with a trial until
   * `trialTo`; else a month, less the discount `coupon`. */
  async preview(customer: string, month: string, o: { first?: string; trialTo?: number; coupon?: string }): Promise<Bill> {
    const q = new URLSearchParams({ customer: id(customer, CUSTOMER, "the customer"), "subscription_items[0][price]": month, "automatic_tax[enabled]": "true" });
    if (o.first) q.set("invoice_items[0][price]", o.first), q.set("subscription_trial_end", String(o.trialTo));
    if (o.coupon) q.set("discounts[0][coupon]", o.coupon);
    const i = await this.#get("invoices/upcoming?" + q, "invoice"), tax = obj(i.automatic_tax, "its tax");
    // (a total without its tax isn't the total)
    if (tax.enabled !== true || tax.status !== "complete") throw invalid("the tax isn't known");
    // (its month is its line's: the invoice's own period_end is only until when something can be added to it)
    const to = paidTo(i);
    if (to === 0) throw invalid("an invoice without its month");
    return this.#bill(i, null, to);
  }
  /** Begins a subscription and takes its first payment, from the customer's own card (use), as each month after it: Stripe's
   * page for another card changes that one, and one set here would go before it.  Where the bank wants more, or says no, it is there all the same,
   * and nothing is paid (payAt). */
  async begin(customer: string, month: string, trial: { first: string; days: number } | null, once: string): Promise<string> {
    const q = new URLSearchParams({ ...MARK, customer: id(customer, CUSTOMER, "the customer"), "items[0][price]": month, "automatic_tax[enabled]": "true", payment_behavior: "allow_incomplete" });
    if (trial) q.set("trial_period_days", String(trial.days)), q.set("add_invoice_items[0][price]", trial.first);
    const s = await this.#get("subscriptions", "subscription", "POST", String(q), once);
    if (id(s.customer, CUSTOMER, "its customer") !== customer) throw invalid("another customer's subscription");
    return id(s.id, SUBSCRIPTION, "a new subscription");
  }
  /** Uses up the name of a request to begin a subscription (`once` of begin) whose answer never came: Stripe takes a name for one
   * request only, and refuses the first one if it is carried out after this, whatever card is there by then.  (The change itself
   * writes what the customer has already.)  false: Stripe says that the name is used, so that request has been carried out.
   * Any other refusal throws: then nothing is known of it. */
  async useUp(customer: string, once: string): Promise<boolean> {
    try {
      await this.#get("customers/" + id(customer, CUSTOMER, "the customer"), "customer", "POST", String(new URLSearchParams(MARK)), once);
      return true;
    } catch (e) {
      if (e instanceof StripeError && e.kind === "invalid" && e.used) return false;
      throw e;
    }
  }
  /** Stripe's own page for what isn't paid of a subscription: the bank's question, or another card.  null: nothing is open. */
  async payAt(sub: string): Promise<string | null> {
    const [i] = await this.#list(`invoices?subscription=${id(sub, SUBSCRIPTION, "the subscription")}&status=open`, "invoice");
    return i ? page(i.hosted_invoice_url) : null;
  }
  /** Takes the first payment off the first month.  Set after the trial's first invoice, as the first one after it uses it
   * up; and marked by the same change, so that it's never set twice. */
  firstOff(sub: string, coupon: string): Promise<void> {
    return this.#set(sub, String(new URLSearchParams({ "discounts[0][coupon]": coupon, [`metadata[${OFF}]`]: "yes" })), (o) => OFF in obj(o.metadata, "its metadata"), "the first month has no discount");
  }

  /** Stripe's own page for a customer's card, receipts, or the end of a subscription; it comes back to `back`. */
  async manage(customer: string, how: string, back: string, what: "card" | "receipts" | { cancel: string }): Promise<string> {
    const q = new URLSearchParams({ customer: id(customer, CUSTOMER, "the customer"), configuration: how, return_url: back });
    if (what === "card") q.set("flow_data[type]", "payment_method_update");
    else if (what !== "receipts") q.set("flow_data[type]", "subscription_cancel"), q.set("flow_data[subscription_cancel][subscription]", id(what.cancel, SUBSCRIPTION, "the subscription"));
    if (what !== "receipts") q.set("flow_data[after_completion][type]", "redirect"), q.set("flow_data[after_completion][redirect][return_url]", back);
    return page((await this.#get("billing_portal/sessions", "billing_portal.session", "POST", String(q))).url);
  }
  /** Lets one that was cancelled, and still runs, go on after all. */
  keep(sub: string): Promise<void> {
    return this.#set(sub, "cancel_at_period_end=false", (o) => o.cancel_at_period_end === false && o.cancel_at === null, "the subscription still ends");
  }

  /** What of a payment is still here (cents). */
  async leftOf(charge: string): Promise<number> {
    const c = await this.#get("charges/" + id(charge, CHARGE, "the charge"), "charge");
    if (c.id !== charge) throw invalid("another charge");
    return Math.max(0, whole(c.amount_captured, "a charge's amount") - whole(c.amount_refunded, "a refund's amount"));
  }

  // ---- giving back (refund.ts), with the key that is for that alone

  #refund(r: Obj, charge: string): Refund {
    if (id(r.charge, CHARGE, "what it is for") !== charge) throw invalid("a refund of another charge");
    if (!(REFUNDS as readonly unknown[]).includes(r.status)) throw invalid("a refund's status we don't know");
    const ours = obj(r.metadata, "its metadata").refund;
    return { id: id(r.id, /^(re|pyr)_[A-Za-z0-9]{1,250}$/, "a refund"), status: r.status as Refund["status"], ours: typeof ours === "string" ? ours : null };
  }
  /** Gives back all that is left of a charge, once for this name. */
  async refund(charge: string, ours: string): Promise<Refund> {
    return this.#refund(await this.#get("refunds", "refund", "POST", String(new URLSearchParams({ ...MARK, charge: id(charge, CHARGE, "the charge"), reason: "requested_by_customer", "metadata[refund]": ours })), "refund-" + ours), charge);
  }
  /** (a refund has no mode of its own) */
  async refundsOf(charge: string): Promise<Refund[]> {
    return (await this.#list(`refunds?charge=${id(charge, CHARGE, "the charge")}`, "refund")).map((r) => this.#refund(r, charge));
  }

  /** Whether the card's bank has warned that this charge is a fraud. */
  async warned(charge: string): Promise<boolean> {
    const l = await this.#list(`radar/early_fraud_warnings?charge=${id(charge, CHARGE, "the charge")}`, "radar.early_fraud_warning");
    for (const w of l) if (id(w.charge, CHARGE, "what it warns of") !== charge) throw invalid("a warning about another charge");
    return l.length > 0;
  }
}
