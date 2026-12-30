// The VAT number that a business in the EU gives before it pays.  We look at its form only, as Stripe does for the tax;
// whether it is somebody's, Stripe asks the EU's register (VIES) after that.  A number that isn't found there is for a person to
// decide about before anything is paid (/admin).  The number may be a person's own: it is kept at Stripe alone, and here is only a
// hash of it with the account.  It is never in the log.
import type { D1 } from "../share/server.ts";
import type { Stripe, Vat, VatState } from "./stripe.ts";

/** The EU's countries (ISO 3166-1), and what follows the two letters in a number of each. */
const FORMS: Record<string, RegExp> = {
  AT: /^U\d{8}$/, BE: /^[01]\d{9}$/, BG: /^\d{9,10}$/, HR: /^\d{11}$/, CY: /^\d{8}[A-Z]$/, CZ: /^\d{8,10}$/, DK: /^\d{8}$/, EE: /^\d{9}$/, FI: /^\d{8}$/,
  FR: /^[A-HJ-NP-Z0-9]{2}\d{9}$/, DE: /^\d{9}$/, GR: /^\d{9}$/, HU: /^\d{8}$/, IE: /^(\d{7}[A-W][A-I]?|\d[A-Z+*]\d{5}[A-W])$/, IT: /^\d{11}$/, LV: /^\d{11}$/, LT: /^(\d{9}|\d{12})$/,
  LU: /^\d{8}$/, MT: /^\d{8}$/, NL: /^\d{9}B\d{2}$/, PL: /^\d{10}$/, PT: /^\d{9}$/, RO: /^[1-9]\d{1,9}$/, SK: /^\d{10}$/, SI: /^\d{8}$/, ES: /^([A-Z]\d{7}[A-Z0-9]|\d{8}[A-Z])$/, SE: /^\d{10}01$/,
};
export const EU: ReadonlySet<string> = new Set(Object.keys(FORMS));

/** The number as Stripe takes it, from what a person typed for an address in `country`; null: it can't be one of that
 * country's.  Spaces, dots and dashes don't matter, nor whether the country's letters are there (Greece's are EL). */
export function vatNumber(country: string, typed: string): string | null {
  const form = FORMS[country], pre = country === "GR" ? "EL" : country, s = typed.toUpperCase().replace(/[\s.\-\/]/g, "");
  if (!form || s.length > 20) return null;
  for (const p of [pre, country]) if (s.startsWith(p) && form.test(s.slice(2))) return pre + s.slice(2);
  // (two letters at the start are a country's: another one's whole number can look like one of France's without its letters)
  return !/^[A-Z]{2}/.test(s) && form.test(s) ? pre + s : null;
}

const enc = new TextEncoder();
/** What we keep of a number: enough to know it again for this account. */
export const markOf = async (account: string, value: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(JSON.stringify(["vat", account, value]))))].map((b) => b.toString(16).padStart(2, "0")).join("");

/** For how long the page waits for Stripe's answer before a person has to look (seconds): it takes a few seconds as a rule. */
export const ANSWER_S = 600;
/** Writes down what Stripe says of the number of this account; null: it has none. */
export async function noteVat(db: D1, account: string, v: Vat | null, now: number): Promise<void> {
  // (never for an account that was closed in between.  A person's yes is about one number: another one begins anew)
  await (v === null ? db.prepare("DELETE FROM billing_vat WHERE account_id = ?1").bind(account)
    : db.prepare(`INSERT INTO billing_vat (account_id, mark, state, at) SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM billing_accounts WHERE account_id = ?1)
      ON CONFLICT (account_id) DO UPDATE SET state = excluded.state, mark = excluded.mark, at = CASE WHEN mark = excluded.mark AND state = excluded.state THEN at ELSE excluded.at END,
      ok_at = CASE WHEN mark = excluded.mark THEN ok_at END, ok_by = CASE WHEN mark = excluded.mark THEN ok_by END`)
      .bind(account, await markOf(account, v.value), v.state, now)).run();
}
/** Whether something may be charged with this number: "yes" where Stripe found it in the register or a person said so; "wait":
 * its answer should come any moment; "person": somebody has to look first. */
export async function vatGood(db: D1, account: string, v: Vat, now: number): Promise<"yes" | "wait" | "person"> {
  if (v.state === "verified") return "yes";
  const r = await db.prepare("SELECT at, ok_at FROM billing_vat WHERE account_id = ?1 AND mark = ?2").bind(account, await markOf(account, v.value)).first<{ at: number; ok_at: number | null }>();
  return r?.ok_at ? "yes" : v.state === "pending" && now - (r?.at ?? now) < ANSWER_S ? "wait" : "person";
}
/** Asks Stripe again: its answer has come, or should have. */
export async function lookAtVat(db: D1, stripe: Stripe, account: string, customer: string, now: number): Promise<VatState | null> {
  const v = (await stripe.vats(customer)).at(-1) ?? null;
  await noteVat(db, account, v, now);
  return v?.state ?? null;
}
/** An admin's yes to the number that this account gave (`by`: the admin's hash; `mark`: markOf the number that they looked at, so
 * that no other one gets the yes, given in the meantime).  false: that one doesn't wait for a yes. */
export const allowVat = async (db: D1, account: string, mark: string, by: string, now: number): Promise<boolean> =>
  Number(((await db.prepare("UPDATE billing_vat SET ok_at = ?3, ok_by = ?2 WHERE account_id = ?1 AND mark = ?4 AND ok_at IS NULL AND state != 'verified'").bind(account, by, now, mark).run()) as { meta?: { changes?: number } }).meta?.changes ?? 0) === 1;
/** Those whose number a person should look at: not in the register, or Stripe couldn't ask it, or had no answer in time.  `buys`:
 * nothing is paid yet, and the buyer waits.  These first, then the oldest.  The number itself, and with it its country, is at Stripe. */
export const vatsToCheck = async (db: D1, now: number, most = 200) => (await db.prepare(`SELECT v.account_id AS account, v.state, v.at, (b.subscription_id IS NULL OR b.over_id IS b.subscription_id) AS buys FROM billing_vat v JOIN billing_accounts b ON b.account_id = v.account_id
  WHERE v.ok_at IS NULL AND (v.state IN ('unverified', 'unavailable') OR (v.state = 'pending' AND v.at <= ?1)) ORDER BY buys DESC, v.at, v.account_id LIMIT ?2`).bind(now - ANSWER_S, most).all<{ account: string; state: VatState; at: number; buys: number }>()).results;
