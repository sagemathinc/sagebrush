// Whose chats this page has (thread-store.ts): each account's own are in a store of its own, and so are those made while
// nobody is signed in. A store's name is the first one's, or that with the account after it ("@" and its hash; "@out"). The
// page takes its own before anything is read (page-space.ts; agents/chats-early.js by the same rule, `spaceNow`), and never reads
// another: signed out, an account's chats are shut, and deleted by nothing.
//
// The first store is from before there were several. OF_KEY says whose it is: "<whose> <when>", an account's (its hash), as
// the person said; "-" nobody's; "?" not known: whoever is signed in is asked (agents/page/chats-shut.ts), also where one
// account alone is known here, as what is known of accounts may be younger than the chats; "*" there were more of them: shown
// as before, whoever is in.
import { accountsEver, signedInHere } from "../signed-in";

export const OF_KEY = "sagebrush-agents-chats-of";
const get = (k: string): string | null => { try { return typeof localStorage === "undefined" ? null : localStorage.getItem(k); } catch { return null; } };
const some = (k: string): boolean => { try { return JSON.parse(get(k) ?? "null")?.threads?.length > 0; } catch { return false; } };
/** …more than the empty chat a page always has, which nobody misses */
const real = (k: string): boolean => { try { return !!JSON.parse(get(k) ?? "null")?.threads?.some((t: { title?: unknown }) => t.title !== "New chat"); } catch { return false; } };
const INDEX = "sagebrush-agents-index-v1", CLASSIC = "sagebrush-agents-preview-v1";
const whose = (): string => { const n = accountsEver().length; return n > 1 ? "*" : n || some(INDEX) || some(CLASSIC) ? "?" : ""; };
/** (not said yet, or a full storage refused it: as it would be said now) */
const first = (): { of: string; at: number } => { const m = /^(\S+) (\d+)$/.exec(get(OF_KEY) ?? ""); return m ? { of: m[1] === "-" ? "" : m[1], at: Number(m[2]) } : { of: whose(), at: Infinity }; };

/** The store of whoever is signed in here now. */
export function spaceNow(): string {
  const { of } = first(), who = signedInHere();
  // (somebody was in here once, and who is now isn't said: nobody's, but never the first store)
  if (who === null && accountsEver().length) return "@out";
  if (of === "?" && !who && !accountsEver().length) return "";
  return of === "*" || of === (who ?? "") ? "" : `@${who || "out"}`;
}
/** A key's (or a database's) name in a store: a prefix, which ends in ":", stays one that no other store's begins with. */
export const named = (name: string, s: string): string => (!s ? name : name.endsWith(":") ? `${name.slice(0, -1)}${s}:` : name + s);

/** Says whose the first store is, if nothing does yet. */
export function settleSpace(): void {
  if (get(OF_KEY) !== null) return;
  try { localStorage.setItem(OF_KEY, `${whose() || "-"} ${Date.now()}`); } catch {}
}
/** Whether a chat of the first store, written at `at` by a page from before there were several (still open in another tab),
 *  may be somebody else's: that page writes there whoever is in, so it is wherever another account was ever here. */
export function inDoubt(at: number, space: string): boolean {
  const f = first();
  return !space && f.of !== "*" && at > f.at && accountsEver().some((x) => x !== f.of);
}
/** Whether an account's chats are in this browser, shut; or, signed in, some that were made signed out; or, signed out, all
 *  that were ever made here are shown, for it can't be told whose they are. */
export function shutHere(): "" | "account" | "out" | "all" {
  const f = first(), who = signedInHere() ?? "", index = INDEX;
  if (who) return real(`${index}@out`) || (f.of === "" && real(index)) ? "out" : "";
  if (f.of === "*") return some(index) ? "all" : "";
  if (f.of && real(index) && spaceNow()) return "account";
  try { return Object.keys(localStorage).some((k) => k.startsWith(`${index}@`) && k !== `${index}@out` && real(k)) ? "account" : ""; } catch { return ""; }
}
/** Whether whoever is signed in is to be asked if the first store's chats are theirs. */
export const askWhose = (): boolean => first().of === "?" && !!signedInHere();
/** They are, as the person says: their store is the first one from now on. False: a full storage refused it. */
export function sayTheirs(): boolean {
  const who = signedInHere();
  if (!who || !askWhose()) return false;
  try { localStorage.setItem(OF_KEY, `${who} ${Date.now()}`); return true; } catch { return false; }
}
/** The store the account of this page had till it said so (sayTheirs), for a while: what is in it is brought along. */
export function hadBefore(space: string): string | null {
  const f = first(), who = signedInHere();
  return !space && who && f.of === who && Date.now() - f.at < 30 * 86_400_000 ? `@${who}` : null;
}
/** What was made here while nobody was signed in, and is the first account's from now on: which chats, and since when. */
export const FIRST_KEY = "sagebrush-agents-chats-first";
export const nobodys = (): boolean => first().of === "" && some(INDEX);
/** …it is: said first, so that where this is cut short they're nobody's still. */
export function giveFirst(): void {
  const who = signedInHere(), at = Date.now();
  if (!who || !nobodys()) return;
  try {
    localStorage.setItem(FIRST_KEY, JSON.stringify({ at, ids: (JSON.parse(get(INDEX)!) as { threads: { id: string }[] }).threads.map((t) => t.id) }));
    localStorage.setItem(OF_KEY, `${who} ${at}`);
  } catch {}
}
/** The store that is shown when nobody is signed in, somebody having been in here. */
export const outSpace = (): string => (first().of === "" ? "" : "@out");
/** Whether a sign-out shuts the chats here (not where it can't be told whose they are: "*"). */
export const shutsHere = (): boolean => first().of !== "*";
const BACK = "sagebrush-agents-chats-back";
/** Some were just taken back out of an account, in this tab or another: they weren't deleted. */
export const goBack = (): void => { try { localStorage.setItem(BACK, String(Date.now())); } catch {} };
export const wentBack = (): boolean => { try { return Date.now() - Number(localStorage.getItem(BACK)) < 60_000; } catch { return false; } };
