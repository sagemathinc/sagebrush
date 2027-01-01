// A closed account that can still be kept, for some days (the site's answer {closing} to who is signed in, web/cloud/share/server.ts):
// all that a sign-in to it gives is this one card, with the day it's deleted, "Keep my account" and "Sign out". To everything else on
// the page it is as if the site had said nothing (account.ts): nobody is named, and nothing of this browser's goes by it.

import { WHAT_GOES } from "./what-goes";

export const KEEP_URL = "/api/share/account/keep";
const KEEP_MS = 30_000;
/** `asked`, `goes`: when it was closed, and from when on it's deleted; `gone`: by when that is done at the latest (seconds). `links`, `computers`: how many of each it had then, which
 *  don't come back by themselves; absent: not said; `plan`: whether there was one. `account`: whose it is, by the site's own id. */
export interface Closing { account?: string; asked?: number; goes: number; gone?: number; links?: number; computers?: number; plan?: boolean }

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0;
/** The site's words, or null: it said nothing of the kind. */
export function closingFrom(x: unknown, account?: unknown): Closing | null {
  const c = x as { asked?: unknown; goes?: unknown; gone?: unknown; links?: unknown; computers?: unknown; plan?: unknown } | null | undefined;
  if (!c || typeof c !== "object" || !num(c.goes)) return null;
  return { ...(typeof account === "string" && account ? { account } : {}), goes: c.goes, ...(num(c.gone) && c.gone > c.goes ? { gone: c.gone } : {}), ...(num(c.asked) ? { asked: c.asked } : {}), ...(num(c.links) ? { links: c.links } : {}), ...(num(c.computers) ? { computers: c.computers } : {}), ...(typeof c.plan === "boolean" ? { plan: c.plan } : {}) };
}

/** "January 7 at 3:20 PM", by the reader's own clock. */
export const momentOf = (s: number, zone?: string): string => new Date(s * 1000).toLocaleString("en-US", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: zone });

/** From when on what is deleted, and by when that is done, where it is said. */
export const goesWords = (c: Pick<Closing, "goes" | "gone">, zone?: string): string => c.gone === undefined ? `On ${momentOf(c.goes, zone)} we delete ${WHAT_GOES}` : `From ${momentOf(c.goes, zone)} on we delete ${WHAT_GOES}, by ${momentOf(c.gone, zone)} at the latest`;
export const TITLE = "Your account is closed";
export const KEEP = "Keep my account", OUT = "Sign out";
export function closingWords(c: Closing, now = Date.now(), zone?: string): string[] {
  const n = c.links, k = c.computers, back = [
    ...(n === undefined ? ["links you shared stay off"] : n ? [n === 1 ? "the link you shared stays off" : `the ${n.toLocaleString("en")} links you shared stay off`] : []),
    ...(k === undefined ? ["you turn saving on again at each computer"] : k ? [k === 1 ? "you turn saving on again at your computer" : `you turn saving on again at each of your ${k.toLocaleString("en")} computers`] : []),
    ...(c.plan === undefined ? ["a plan you had stays cancelled"] : c.plan ? ["your plan stays cancelled"] : []),
  ], and = back.length < 3 ? back.join(", and ") : `${back.slice(0, -1).join(", ")}, and ${back.at(-1)}`;
  return [
    `${c.asked === undefined ? "" : `It was closed on ${momentOf(c.asked, zone)}. `}${c.goes * 1000 > now ? `${goesWords(c, zone)}. Until ${c.gone === undefined ? "then" : momentOf(c.goes, zone)} you can keep it.` : "Its time is over, so it can be deleted at any moment."}`,
    ...(back.length ? [`If you keep it, ${and}.`] : []),
  ];
}
/** Asked at "Sign out" there. */
export const staysClosed = (c: Closing, now = Date.now(), zone?: string): string => `Your account stays closed. ${c.goes * 1000 > now ? `Until ${momentOf(c.goes, zone)} you can sign in again to keep it.` : "It can be deleted at any moment."}`;
export const KEEPING = "Keeping your account…";
export const KEPT = "Your account is kept.";
export const NOT_KEPT = "That didn't work, so your account is still closed. Try again.";
export const NOT_KNOWN = "The site gave no clear answer, so it isn't known whether your account is kept. Try again.";
export const OTHER_IN = "Another account is signed in to this browser now. The account this card is about is still closed, unless you kept it elsewhere. To keep it, sign in to that account.";
export const NOBODY_IN = "You aren't signed in any more. Sign in again to see whether your account can still be kept.";

/** How it stands, as the site says it, and of which account. */
export type Stands = { is: "closing" | "in" | "out" | "none"; account?: string };
/** Asks the site to keep `account`, which refuses it where another one is signed in. What came of that is only what the site says of the account afterwards: an answer that got lost, or
 *  that something else gave, is none; and what it says of another account is nothing of this one. */
export async function keepAccount(account: string | undefined, stands: () => Promise<Stands>): Promise<"kept" | "not" | "out" | "other" | "unknown"> {
  if (!account) return "unknown";
  await fetch(KEEP_URL, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ account }), signal: AbortSignal.timeout(KEEP_MS) }).catch(() => null);
  const s = await stands().catch((): Stands => ({ is: "none" }));
  if (s.is === "out") return "out";
  if (s.is === "none" || !s.account) return "unknown";
  return s.account !== account ? "other" : s.is === "in" ? "kept" : "not";
}
