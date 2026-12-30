// Whether this site has payments, on what terms, and whether anybody can buy: from its settings alone.  A file of its own,
// as share/server.ts and the pages ask it too, and nothing here speaks to Stripe.
//
//   paymentsOn   Stripe's messages, the daily look and a person's own plan are there
//   plansSold    a plan can be bought as well: PLANS_SOLD is "yes".  Turning that off stops new sales and nothing else: who has
//                a plan keeps it, and can change the card or cancel.
//
// No amount and no size stands in the code: without all of them, each as it should be, there are no payments.
import type { D1 } from "../share/server.ts";
import { GRANT_STORAGE_MAX } from "../share/grants.ts";

export interface TermsEnv {
  SHARE_DB?: D1;
  /** the site: "prod" takes only Stripe's live mode, "dev" only its test mode; on any other, payments are off */
  AUTH_ENV?: string;
  STRIPE_MODE?: string;
  STRIPE_KEY?: string;
  /** "yes": plans are on sale */
  PLANS_SOLD?: string;
  /** cents, before tax: the first payment, which the first month has as a discount; and a month */
  FIRST_CENTS?: string;
  MONTH_CENTS?: string;
  TRIAL_DAYS?: string;
  /** bytes for synced files, in the trial and after it */
  TRIAL_BYTES?: string;
  PLAN_BYTES?: string;
  /** what is sold, at Stripe: the prices of the first payment and of a month, and the discount that takes the first payment
   * off the first month.  Their amounts there must be the ones above: buy.ts looks before it sells */
  STRIPE_PRICE_FIRST?: string;
  STRIPE_PRICE_MONTH?: string;
  STRIPE_COUPON?: string;
  /** the settings at Stripe of its page for card, receipts and cancelling (bpc_...): one of our own */
  STRIPE_PORTAL?: string;
  /** countries that we don't sell to yet, besides the EU: two letters each, comma-separated */
  NOT_SOLD_TO?: string;
}
export interface Terms { firstCents: number; monthCents: number; trialDays: number; trialBytes: number; planBytes: number; coupon?: string }
/** What is for sale at Stripe, its page for who has bought, and where we don't sell (besides the EU). */
export interface Sale { priceFirst: string; priceMonth: string; coupon: string; portal: string; notTo: string[] }

/** The most that any of them may be: a slip of the finger is no price, and a plan has no more room than a grant can. */
const MOST = { firstCents: 100_000, monthCents: 100_000, trialDays: 90, trialBytes: GRANT_STORAGE_MAX, planBytes: GRANT_STORAGE_MAX };
const NAMES = { firstCents: "FIRST_CENTS", monthCents: "MONTH_CENTS", trialDays: "TRIAL_DAYS", trialBytes: "TRIAL_BYTES", planBytes: "PLAN_BYTES" } as const;
/** The terms, or null: one is missing, or isn't a whole number from 1 to its most, or the first payment is more than a month. */
export function termsOf(env: TermsEnv): Terms | null {
  const t = {} as Terms;
  for (const k of Object.keys(NAMES) as (keyof typeof NAMES)[]) {
    const raw = env[NAMES[k]];
    if (typeof raw !== "string" || !/^[1-9][0-9]{0,15}$/.test(raw) || Number(raw) > MOST[k]) return null;
    t[k] = Number(raw);
  }
  return t.firstCents <= t.monthCents ? t : null;
}

export const PORTAL = /^bpc_[A-Za-z0-9]{1,200}$/;
const COUPON = /^[A-Za-z0-9_-]{1,100}$/;
/** null: a part of it is missing, or isn't what it should be, and nothing is sold. */
export function saleOf(env: TermsEnv): Sale | null {
  const { STRIPE_PRICE_FIRST: priceFirst = "", STRIPE_PRICE_MONTH: priceMonth = "", STRIPE_COUPON: coupon = "", STRIPE_PORTAL: portal = "" } = env;
  const notTo = (env.NOT_SOLD_TO ?? "").split(",").map((x) => x.trim()).filter(Boolean), PRICE = /^price_[A-Za-z0-9]{1,200}$/;
  return PRICE.test(priceFirst) && PRICE.test(priceMonth) && priceFirst !== priceMonth && COUPON.test(coupon) && PORTAL.test(portal) && notTo.every((x) => /^[A-Z]{2}$/.test(x)) ? { priceFirst, priceMonth, coupon, portal, notTo } : null;
}

export const keyOf = (live: boolean) => new RegExp(`^rk_${live ? "live" : "test"}_[A-Za-z0-9]{10,247}$`);
export type Payments = { db: D1; live: boolean; key: string; terms: Terms };
/** Payments' settings; "off": there are none; "wrong": they aren't as they should be, and that is as good as none. */
export function payments(env: TermsEnv): Payments | "off" | "wrong" {
  if (!env.SHARE_DB || !env.STRIPE_MODE || !env.STRIPE_KEY) return "off";
  const live = env.STRIPE_MODE === "live", key = env.STRIPE_KEY.trim(), terms = termsOf(env);
  if ((!live && env.STRIPE_MODE !== "test") || env.AUTH_ENV !== (live ? "prod" : "dev") || !keyOf(live).test(key) || !terms) return "wrong";
  // (it is taken off the first month also when nothing is on sale any more)
  if (COUPON.test(env.STRIPE_COUPON ?? "")) terms.coupon = env.STRIPE_COUPON;
  return { db: env.SHARE_DB, live, key, terms };
}
export const paymentsOn = (env: TermsEnv): boolean => typeof payments(env) === "object";
export const plansSold = (env: TermsEnv): boolean => env.PLANS_SOLD === "yes" && saleOf(env) !== null && paymentsOn(env);

/** What the page is told of it (/api/share/me): `plans_sold`, one can buy; `billing`, there is a page about one's plan, as one
 * can buy or this account has bought.  Nothing where neither is so. */
export async function billingWords(env: TermsEnv, account: string): Promise<{ billing?: true; plans_sold?: true }> {
  if (!paymentsOn(env)) return {};
  if (plansSold(env)) return { billing: true, plans_sold: true };
  const has = await env.SHARE_DB!.prepare("SELECT 1 AS x FROM billing_accounts WHERE account_id = ?1 AND subscription_id IS NOT NULL").bind(account).first();
  return has ? { billing: true } : {};
}
