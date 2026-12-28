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
  /** when it ends, where that is set already (cancelled, but still running); null: it goes on */
  endsAt: number | null;
  /** the country of the card that the next month would be taken from, where Stripe says it */
  country: string | null;
}
export interface Charge {
  id: string;
  at: number;
  /** cents: what was really taken, and what of it was given back */
  captured: number;
  refunded: number;
  disputed: boolean;
  /** Stripe's fingerprint of the card and the country that issued it, each null where Stripe has none; null for another
   * way to pay */
  card: { fingerprint: string | null; country: string | null } | null;
  /** cents of the customer's credit that went into the same invoice */
  credit: number;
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
/** A whole number of either sign: a customer's balance is below 0 where we owe. */
const signed = (v: unknown, what: string): number => {
  if (!Number.isSafeInteger(v)) throw invalid(`${what} is no whole number`);
  return v as number;
};
/** How much of the customer's credit went into an invoice (cents): the balance is below 0 where we owe. */
const creditIn = (i: Obj): number => {
  const before = signed(i.starting_balance, "the balance before"), after = i.ending_balance === null ? before : signed(i.ending_balance, "the balance after");
  if (after <= before || before >= 0) return 0;
  if (i.currency !== "usd") throw invalid("an invoice that isn't in US dollars");
  return Math.min(after, 0) - before;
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
const id = (v: unknown, re: RegExp, what: string): string => {
  const s = v !== null && typeof v === "object" ? (v as Obj).id : v;
  if (typeof s !== "string" || !re.test(s)) throw invalid(`${what} is no id of its kind`);
  return s;
};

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
    // (with the card that the next month is taken from: the subscription's own, or else the customer's)
    const s = await this.#get("subscriptions/" + id(sub, SUBSCRIPTION, "the subscription") + "?expand[]=default_payment_method&expand[]=customer.invoice_settings.default_payment_method", "subscription");
    if (id(s.id, SUBSCRIPTION, "the answer") !== sub) throw invalid("another subscription");
    if (!(STATUSES as readonly unknown[]).includes(s.status)) throw invalid("a status we don't know");
    const periodEnd = whole(s.current_period_end, "the period's end"), stops = yesNo(s.cancel_at_period_end, "cancel_at_period_end");
    const of = obj(s.customer, "its customer"), pays = s.default_payment_method ?? (of.deleted === true ? null : obj(of.invoice_settings, "the customer's settings").default_payment_method);
    if (s.default_payment_method === undefined || pays === undefined) throw invalid("no word on the card");
    const card = pays === null ? null : obj(pays, "the card").card;
    return {
      id: sub, customer: id(of, CUSTOMER, "its customer"), status: s.status as Subscription["status"],
      trialEnd: s.trial_end === null ? null : whole(s.trial_end, "the trial's end"),
      periodStart: whole(s.current_period_start, "the period's start"), periodEnd,
      endsAt: s.cancel_at !== null ? whole(s.cancel_at, "its end") : stops ? periodEnd : null,
      country: card ? country(obj(card, "the card").country) : null,
    };
  }

  /** What was really taken for this subscription, the oldest first: the charges of its paid invoices.  An invoice of
   * nothing (a trial's first day) has none, and an attempt that failed is on no paid one. */
  async charges(sub: string, customer: string): Promise<Charge[]> {
    const l = await this.#list(`invoices?subscription=${id(sub, SUBSCRIPTION, "the subscription")}&status=paid&expand[]=data.charge`, "invoice");
    return l.flatMap((i) => {
      if (id(i.subscription, SUBSCRIPTION, "an invoice's subscription") !== sub) throw invalid("another subscription's invoice");
      if (i.status !== "paid") throw invalid("an invoice that isn't paid");
      if (i.charge === null) return [];
      const c = this.#mode(obj(i.charge, "an invoice's charge"));
      if (!["succeeded", "pending", "failed"].includes(c.status as string)) throw invalid("a charge's status we don't know");
      return yesNo(c.captured, "captured") && c.status === "succeeded" ? [this.#charge(c, customer, creditIn(i))] : [];
    }).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  }
  #charge(c: Obj, customer: string, credit = 0): Charge {
    if (id(c.customer, CUSTOMER, "a charge's customer") !== customer) throw invalid("another customer's charge");
    if (c.currency !== "usd") throw invalid("a charge that isn't in US dollars");
    const by = c.payment_method_details === null ? {} : obj(c.payment_method_details, "how it was paid"), card = by.card ? obj(by.card, "its card") : null;
    if (card && card.fingerprint !== null && !(typeof card.fingerprint === "string" && /^[A-Za-z0-9]{1,100}$/.test(card.fingerprint))) throw invalid("no fingerprint");
    return {
      id: id(c.id, CHARGE, "a charge"), at: whole(c.created, "a charge's time"), captured: whole(c.amount_captured, "a charge's amount"), refunded: whole(c.amount_refunded, "a refund's amount"),
      disputed: yesNo(c.disputed, "disputed"),
      card: card && { fingerprint: card.fingerprint as string | null, country: country(card.country) },
      credit,
    };
  }

  /** What a customer has paid and had nothing for (cents); null: the customer is deleted, and Stripe says it no more.
   * That is the credit Stripe holds for its next invoice, and the credit that went into an invoice nobody paid; but never
   * more than what is left of `charge`, the payment it came from: a refund, or a dispute, which takes the money back,
   * leaves the credit as it was. */
  async unused(customer: string, charge: string | null): Promise<number | null> {
    const c = await this.#get("customers/" + id(customer, CUSTOMER, "the customer"), "customer");
    if (id(c.id, CUSTOMER, "the answer") !== customer) throw invalid("another customer");
    if (c.deleted === true) return null;
    let n = Math.max(0, -signed(c.balance, "the balance"));
    if (n > 0 && c.currency !== "usd") throw invalid("a credit that isn't in US dollars");
    for (const i of await this.#payable(customer)) n += creditIn(i);
    if (n === 0 || charge === null) return n;
    const o = await this.#get("charges/" + id(charge, CHARGE, "the charge"), "charge");
    if (id(o.id, CHARGE, "the answer") !== charge) throw invalid("another charge");
    const paid = this.#charge(o, customer);
    return paid.disputed ? 0 : Math.min(n, Math.max(0, paid.captured - paid.refunded));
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

  /** Lets a subscription run to the end of the period it is in, and no further: nothing more is taken for a next one. */
  async endWithPeriod(sub: string): Promise<void> {
    const path = "subscriptions/" + id(sub, SUBSCRIPTION, "what is to stop");
    const stops = (o: Obj) => o.id === sub && (o.cancel_at_period_end === true || o.status === "canceled" || o.status === "incomplete_expired");
    try {
      if (stops(await this.#get(path, "subscription", "POST", "cancel_at_period_end=true"))) return;
    } catch (e) {
      if (!(e instanceof StripeError) || e.kind !== "invalid") throw e;
      if (stops(await this.#get(path, "subscription"))) return;
    }
    throw invalid("the subscription goes on");
  }

  /** Whether the card's bank has warned that this charge is a fraud. */
  async warned(charge: string): Promise<boolean> {
    const l = await this.#list(`radar/early_fraud_warnings?charge=${id(charge, CHARGE, "the charge")}`, "radar.early_fraud_warning");
    for (const w of l) if (id(w.charge, CHARGE, "what it warns of") !== charge) throw invalid("a warning about another charge");
    return l.length > 0;
  }
}
