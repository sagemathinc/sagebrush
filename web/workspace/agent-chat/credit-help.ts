// What a person can do about credit on OpenRouter, wherever a chat's open model runs (this browser, a host): the two pages
// there, which of them helps with a turn's error, and what's known of a key in one line.

/** The account's balance, and its keys with their limits. Always these two, never an address out of a message. */
export const OPENROUTER_CREDITS = "https://openrouter.ai/settings/credits", OPENROUTER_KEYS = "https://openrouter.ai/settings/keys";

/** Which of the two helps with this error, if any: by its code, by our own words for it, and (a host from before those) by
 *  OpenRouter's. It can't be told which: both. */
export function creditHelp(e: { code?: string; message?: string } | undefined, agent = ""): ("credits" | "keys")[] {
  if (!e || /^(Claude|Codex)/.test(agent)) return [];
  const m = String(e.message ?? "");
  if (e.code === "no_credits" || e.code === "credit_busy") return ["credits"];
  const keys = /openrouter\.ai\/settings\/keys|key's (own )?credit limit is used up/i.test(m), credits = /openrouter\.ai\/settings\/credits|OpenRouter account is out of credits|exceed your available credits/i.test(m);
  if (keys !== credits) return [keys ? "keys" : "credits"];
  return keys || e.code === "credit_limit" || /but can only afford \d/i.test(m) ? ["credits", "keys"] : [];
}
/** Such an error in words that say which of the two it is, and that it isn't the other (William, Dec 28: OpenRouter's own
 *  were read as the key's limit). It can't be told, or it's another error: "". */
export function creditWords(e: { code?: string; message?: string } | undefined, agent = ""): string {
  const [one, other] = creditHelp(e, agent);
  if (!one || other) return "";
  if (one === "keys") return "This key's credit limit is used up on OpenRouter. This isn't your account's balance.";
  return e!.code === "credit_busy" || /in.?flight/i.test(e!.message ?? "") ? "Your OpenRouter account is low on credits: they don't cover this request together with those still running. This isn't the key's limit." : "Your OpenRouter account is low on credits. This isn't the key's limit.";
}
const link = (href: string, words: string) => `<a class="credit-link" href="${href}" target="_blank" rel="noopener noreferrer">${words}</a>`;
export const creditLinks = (which: ("credits" | "keys")[]): string => which.map((w) => (w === "credits" ? link(OPENROUTER_CREDITS, "Add credits") : link(OPENROUTER_KEYS, "Raise the key's limit"))).join(" ");

/** OpenRouter's word on a key, as far as it's shown. `at`: when it was asked, by the clock of whoever asked. */
export type KeyFacts = { limit: number | null; remaining: number | null; expires?: string | null; reset?: string | null; label?: string; at?: number };
/** The key as OpenRouter's own list of keys shows it ("sk-or-v1-0e6...1c9"), to be found there by eye; never one that's whole. */
export const keyLabel = (i: KeyFacts | null | undefined): string => (typeof i?.label === "string" && i.label.length <= 60 && /^[\w-]+\.\.\.\w{1,6}$/.test(i.label) ? i.label : "");
/** Whether that was asked for just now: still asking, answered (`t`, by this page's clock), or asked in vain. */
export type Asked = { is: "asking" | "failed" } | { is: "now"; t: number };
const usd = (x: number) => `$${Number.isInteger(x) ? x : x.toFixed(2)}`;
const time = (t: number) => new Date(t).toLocaleString("en-US", { ...(Date.now() - t > 72e6 ? { month: "short", day: "numeric" } : {}), hour: "numeric", minute: "2-digit" });
/** A key on a host in one line: "Key sk-or-v1-0e6...c96 is on lab box · $15.86 left of $20 on this key · asked just now". (`key`: a
 *  host's own word for it, its last four characters; OpenRouter's list shows three.) */
export function keyLine(key: string, host: string, i: KeyFacts | null | undefined, asked?: Asked): string {
  const ends = i?.expires ? new Date(i.expires) : null;
  return [`${keyLabel(i) ? `Key ${keyLabel(i)}` : key === "set" ? "A key" : `Key ending in ${key.slice(-3)}`} is on ${host}`,
    ...(i ? [i.limit === null ? "no credit limit" : i.remaining !== null ? `${usd(i.remaining)} left of ${usd(i.limit)} on this key${i.reset && /^[a-z]{1,12}$/.test(i.reset) ? ` (resets ${i.reset})` : ""}` : `limit ${usd(i.limit)}`] : []),
    ...(ends && Number.isFinite(ends.getTime()) ? [`expires ${ends.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`] : []),
    ...(asked?.is === "asking" ? ["asking OpenRouter…"]
      : asked?.is === "now" ? [Date.now() - asked.t < 120_000 ? "asked just now" : `asked at ${time(asked.t)}`]
      : i?.at ? [`${asked ? "OpenRouter didn't answer now: " : ""}as of ${time(i.at)}`]
      : asked ? ["OpenRouter didn't say what's left"] : [])].join(" · ");
}
/** Whether an answer is a new one: `was`, what was known before it was asked for. */
export const askedNow = (was: KeyFacts | null | undefined, now: KeyFacts | null | undefined): Asked => (now && now.at !== was?.at ? { is: "now", t: Date.now() } : { is: "failed" });
