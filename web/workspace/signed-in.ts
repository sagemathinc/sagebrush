// Who is signed in here, as this browser's pages last read it: the account control (account.ts) writes it as each page
// reads the account (the account's hash, accountHash; "" signed out), and clears it before a sign-in or a sign-out leaves
// the page, so every tab of this browser reads the same answer (localStorage; another tab hears it change). My files
// (my-files.ts) gives a file made here to the account signed in when it was made, never to one a tab only remembers.
//
// A sign-in can also come without that (the sign-in's own address opened): until a page has read the account, nobody
// here knows who is signed in. So a page says it has asked (accountAsked) as it loads, and from then until an answer
// what is made here is undecided (unreadSince): the account read next has it, never the one read before. Whose turn it
// was when is kept too (TURNS_KEY), so a change made to one account's file in another's turn is known for that (awayFrom).
//
// Once this browser's files are an account's copy of its My files (my-files-bind.ts), they are that account's only while
// it is signed in here: signed out, or another account in, the workspace doesn't open (filesLocked; Workspace.open), and a
// page that had it open lets it go (account.ts). The account that is known here without the network counts as signed in,
// so all of it works offline.
import { accountHash } from "../sync-protocol/protocol";
import { forgetAsks } from "./e2e/code-asked";
import { COUNT_KEY } from "./seen-at-load";

export const SIGNED_IN_KEY = "sagebrush-signed-in";
/** said in the tab that wrote it (the others have the storage's event) */
export const SIGNED_IN_EVENT = "sagebrush:signed-in";
/** "<first> <last>": when the pages that asked for the account and haven't had an answer did */
export const UNREAD_KEY = "sagebrush-signed-in-unread";
/** the account whose My files copy this browser's workspace is (its hash), as the workspace says (the binding there is
 *  what counts; this is for what must know before it's open) */
const BOUND_KEY = "sagebrush-myfiles-bound", RECENT_KEY = "sagebrush-myfiles-recent";
const TURNS_KEY = "sagebrush-signed-in-turns", MAX_TURNS = 50;
/** when the newest answer that counted was asked for, the same account's again included (olderThanKnown) */
const ASKED_KEY = "sagebrush-signed-in-asked";
/** when the newest answer that the site has no accounts was asked for */
const NONE_KEY = "sagebrush-signed-in-no-accounts";
/** Another account than the one this browser's computers are of was read here once, and no second answer has said so yet
 *  (askedTwice in account.ts): "{id, asked}", that account and when it was asked. Till there is an answer, what is that
 *  one's is out of sight in every tab, and none of it is deleted (doubted; hostlink/sign-out.ts). */
export const DOUBT_KEY = "sagebrush-signed-in-doubt";
/** said in the tab in which that begins or ends (the others have the storage's event) */
export const DOUBT_EVENT = "sagebrush:signed-in-doubt";
/** said in the tab that had an answer, also one that changes nothing */
const ANSWERED_EVENT = "sagebrush:signed-in-answered";
/** COUNT_KEY, "<n> <account> <m>": the account signed in here last, and a number that grows whenever another one than the last comes in (the
 *  same one, signed out and in again, changes nothing). 1: the first ever; from then on the time, or one more than it was: a
 *  tab whose view of this is behind never puts back a number that has been. `m`: the number before. */
/** One account's (or nobody's, "") time here: `read`, when a page read it; `from`, since when it may have been signed in
 *  (the first page that asked and had no answer yet, before `read`); `to`, when another took over (null: still). `out`, of one
 *  that covers what was after it too (shortened): since when nobody was in at its end, and till when it may still have been them. */
type Turn = { who: string; read: number; from: number; to: number | null; out?: [number, number] };

/** The account this page itself read last ("" none; null: it has read none): what is made on a page that never asks is
 *  nobody's by this. */
let readHere: string | null = null;
/** Since when this page has known that nobody is signed in, if it never read an account; else 0. */
let nobodySince = 0;
/** …the first account this page read, and what the number was before that one came in, and with it: a page opens the files
 *  before it has read whose session it was loaded in, and what it has had open since is that one's, and no other's. */
let firstHere: { who: string; before: number; with: number } | null = null;
/** (once: the account of a page that has read another before is another one's, also with nobody in between.) `known`: it is
 *  the one known here now; if it isn't, no number is its. */
function readFirst(who: string, known = true) {
  if (!who || firstHere) return;
  // (`who`'s own number only: another tab writes the number before the name)
  const c = known ? /^(\d+) (\S+) (\d+)$/.exec(get(COUNT_KEY) ?? "") : null, its = c?.[2] === who;
  firstHere = { who, before: its ? Number(c![3]) : -1, with: its ? Number(c![1]) : -1 };
}

const get = (k: string): string | null => { try { return typeof localStorage === "undefined" ? null : localStorage.getItem(k); } catch { return null; } };
const tried = (k: string, v: string): boolean => { try { localStorage.setItem(k, v); return true; } catch { return false; } };
/** Room kept for what is written here, for when this browser's storage is full: let go for the write that finds it so. */
const ROOM_KEY = "sagebrush-signed-in-room";
/** Whether it is written (a removal always is). */
function put(k: string, v: string | null): boolean {
  if (v !== null) return tried(k, v) || (put(ROOM_KEY, null), tried(k, v));
  try { localStorage.removeItem(k); } catch {}
  return true;
}
/** A tab that was asleep when an account was deleted must still drop what it kept for
 *  that account, even if the same id is in use again. Use the reserved space above. */
export const DELETED_PREFIX = "sagebrush-account-deleted-";
export const deletionMark = (hash: string) => hash ? get(DELETED_PREFIX + hash) : null;
export function accountDeleted(hash: string): void {
  if (hash) put(DELETED_PREFIX + hash, crypto.randomUUID());
}

function turns(): Turn[] {
  try { const v = JSON.parse(get(TURNS_KEY) ?? "[]"); return Array.isArray(v) ? v.filter((t) => t && typeof t.who === "string" && typeof t.read === "number" && typeof t.from === "number") : []; } catch { return []; }
}
function unread(): { first: number; last: number } | null {
  const m = /^(\d+) (\d+)$/.exec(get(UNREAD_KEY) ?? "");
  return m ? { first: Number(m[1]), last: Number(m[2]) } : null;
}

/** The account signed in here (its hash), "" none, null not known. */
export const signedInHere = (): string | null => get(SIGNED_IN_KEY);
/** When that was read (what was made here before isn't that account's by it), or 0. */
export const signedInSince = (): number => turns().at(-1)?.read ?? 0;
/** Whether another account than the one that is in now was ever signed in here. */
export const othersEver = (): boolean => { const who = signedInHere(); return turns().some((t) => t.who !== "" && t.who !== who); };
const HIDDEN_KEY = "sagebrush-hidden-since", HIDDEN_DAYS = 30;
/** Since when what `who` typed here and nothing else has is out of sight, or 0 while it isn't. `here`: whether that account is in
 *  now. `left`: when it was last in, where that's known; else the first look that finds it so is the day it began. */
function hiddenSince(who: string, here: boolean, left = 0): number {
  const now = Date.now();
  let days: Record<string, number> = {};
  try { const v = JSON.parse(get(HIDDEN_KEY) ?? "{}"); if (v && typeof v === "object" && !Array.isArray(v)) days = v; } catch {}
  const was = typeof days[who] === "number" && days[who] <= now ? days[who] : 0;
  if (here ? days[who] !== undefined : !was) {
    if (here) delete days[who]; else days[who] = now;
    // (of those gone long ago, nothing is left here)
    put(HIDDEN_KEY, JSON.stringify(Object.fromEntries(Object.entries(days).filter(([, t]) => typeof t === "number" && t > now - 3 * HIDDEN_DAYS * 86_400_000))));
  }
  return here ? 0 : Math.max(was || (left && left <= now ? left : now), left <= now ? left : 0);
}
/** Whether a text typed at `at` has been out of sight for its 30 days: they count from when it was hidden, or typed if that's
 *  later, and none of them runs while its account is in. `who`, `here`, `left` as above. */
export function hiddenLong(at: number, who: string, here: boolean, left?: number): boolean {
  const since = hiddenSince(who, here, left);
  return since > 0 && Math.max(at, since) <= Date.now() - HIDDEN_DAYS * 86_400_000;
}
/** The same of an account by its hash, as the files of this browser have it. */
export function hiddenLongOf(at: number, hash: string): boolean {
  const now = signedInHere(), l = turns();
  return hiddenLong(at, hash, now === hash || now === null, l.findLast((t) => t.who === hash)?.to ?? 0);
}
/** What is made here from this time on is undecided: a page asked for the account and has no answer yet (Infinity: none). */
export const unreadSince = (): number => unread()?.first ?? Infinity;

/** `out`: nobody was signed in, as the page read it then, and whoever comes in next may have what was made there. */
export type Seen = { n: number; who: string; out?: number };
/** Which account was in here last, and the number of that change: read afresh each time, at once, so it can be asked in a
 *  transaction. A page keeps it from before it opens what is one account's, and asks othersSince before it writes there. */
export function accountsSeen(): Seen {
  const kept = seenThen(get(COUNT_KEY));
  return kept.n ? kept : { n: 0, who: turns().findLast((t) => t.who !== "")?.who ?? "" };
}
/** The same as a page kept it as it was loaded (seen-at-load.ts); none then: nobody had ever been in. */
export function seenThen(kept: string | null): Seen {
  const m = /^(\d+) (\S+)(?: \d+)?$/.exec(kept ?? "");
  return m ? { n: Number(m[1]), who: m[2] } : { n: 0, who: "" };
}
const BROWSER_KEY = "sagebrush-signed-in-record";
/** Which record of the accounts that were here this is: gone with it, so that a new one, which knows of none, isn't taken for the
 *  same (null: none, or it can't be written). `make`: one is begun where there is none. */
export function recordHere(make = false): string | null {
  const now = get(BROWSER_KEY);
  if (now || !make) return now;
  const id = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("");
  return put(BROWSER_KEY, id) ? id : null;
}
/** Whether `account` is the first that was ever read in this browser, and the only one: it is in, and no answer has said
 *  otherwise since. */
export function onlyEver(account: string): boolean {
  const { n, who } = accountsSeen();
  return n === 1 && who === account && signedInHere() === account && !doubted(account);
}
/** Whether another account than `owner` was in here since `before`, whoever is in now. (Nobody had ever been, and `owner` is
 *  the first: no.) */
export function othersSince(before: Seen, owner: string): boolean {
  // (that of a page whose first account is another, unless it was the owner's turn by then)
  if (firstHere && firstHere.who !== owner) { if (before.who !== owner) return true; }
  else if (firstHere && before.n === firstHere.before && accountsSeen().n === firstHere.with) return false;
  return changedSince(before, owner);
}
/** The same of what an earlier page of this browser kept (pageSeen): also not the owner's if another's page kept it. */
export const othersSinceKept = (before: Seen, owner: string): boolean => {
  const { out, who } = before;
  if (out) return turns().some((t) => t.who !== "" && t.who !== owner && (t.to === null || t.to > out));
  return (who !== "" && who !== owner) || changedSince(before, owner);
};
function changedSince(before: Seen, owner: string): boolean {
  const now = accountsSeen();
  return now.n !== before.n && !(before.n === 0 && before.who === "" && now.n === 1 && now.who === owner);
}

/** A page asks for the account now (before it does): when, for the answer (setSignedInHere, accountStill). */
export function accountAsked(): number {
  const now = Date.now();
  put(UNREAD_KEY, `${Math.min(unread()?.first ?? now, now)} ${now}`);
  return now;
}
/** An answer to what was asked at `asked`: the pages that asked later still have none. */
function answered(asked: number) {
  const u = unread();
  if (u && asked >= u.first) put(UNREAD_KEY, u.last <= asked ? null : `${asked + 1} ${u.last}`);
}

/** Written as a page reads the account: its hash, or "" (signed out, or leaving to sign in or out). `asked`: when it was
 *  asked for; an answer older than what is known here is left out. */
export async function setSignedInHere(account: string | null, asked = Date.now()): Promise<void> {
  const who = account ? await accountHash(account) : "";
  const all = turns(), cur = all.at(-1), now = Date.now();
  readHere = who;
  nobodySince = who || firstHere ? 0 : nobodySince || now;
  // (it says what is known: what was asked by then has its answer all the same)
  if (cur && olderThanKnown(asked)) {
    const known = cur.who === who && signedInHere() === who;
    readFirst(who, known);
    if (known) answered(asked);
    return;
  }
  // (what it told of the recovery code goes as the account leaves)
  if (!who) forgetAsks();
  if (!cur || cur.who !== who || signedInHere() !== who) {
    if (cur && cur.to === null) cur.to = Math.max(now, cur.read);
    all.push({ who, read: now, from: Math.min(now, unread()?.first ?? now), to: null });
    const seen = accountsSeen();
    // (storage full, and no room kept: a number no longer than the one it takes the place of, and a shorter list)
    if (who && who !== seen.who) put(COUNT_KEY, `${seen.who === "" && seen.n === 0 ? 1 : Math.max(seen.n + 1, now)} ${who} ${seen.n}`) || put(COUNT_KEY, `${seen.n + 1} ${who}`);
    for (let max = MAX_TURNS; !put(TURNS_KEY, JSON.stringify(shortened(all, max))) && max > 2; ) max = max >> 1;
    // (no room for it: not known, never whoever it was)
    put(SIGNED_IN_KEY, who) || put(SIGNED_IN_KEY, null);
    // (as much as there is room for)
    for (const n of [4096, 1024, 256]) if (get(ROOM_KEY)?.length === n || tried(ROOM_KEY, " ".repeat(n))) break;
    if (typeof dispatchEvent === "function") dispatchEvent(new Event(SIGNED_IN_EVENT));
  }
  // (the same one's, read before the clock was set back: read now)
  else if (cur.read > now) { cur.read = now; cur.from = Math.min(cur.from, now); put(TURNS_KEY, JSON.stringify(all)); }
  readFirst(who);
  if (asked <= now && asked > lastAsked(now)) put(ASKED_KEY, String(asked));
  // (one asked for before a doubt began, and slow to come, says nothing about it. A doubt from later than now: the clock was
  //  set back since)
  const d = doubt();
  if (get(DOUBT_KEY) !== null && (!d || asked >= d.asked || d.asked > now)) setDoubt(null);
  answered(asked);
  if (typeof dispatchEvent === "function") dispatchEvent(new Event(ANSWERED_EVENT));
}
type Doubt = { id: string; asked: number };
function doubt(): Doubt | null {
  const v = get(DOUBT_KEY);
  if (v === null) return null;
  try { const d = JSON.parse(v); return d && typeof d.id === "string" && typeof d.asked === "number" ? d : null; } catch { return null; }
}
const setDoubt = (d: Doubt | null) => { put(DOUBT_KEY, d && JSON.stringify(d)); if (typeof dispatchEvent === "function") dispatchEvent(new Event(DOUBT_EVENT)); };
/** `id` was the answer to what was asked at `asked`, and the site is asked once more. (One that is out of date by what is
 *  known here says nothing.) */
export async function doubtHere(id: string, asked: number): Promise<void> {
  if (!olderThanKnown(asked) || signedInHere() === (await accountHash(id))) setDoubt({ id, asked });
}
/** Whether what is `owner`'s here is out of sight for that: another account was read, and no answer has come to what was asked
 *  since. (When it was asked counts, never when it came: one asked for before may come late.) */
export const doubted = (owner: string): boolean => { const d = doubt(); return !!d && d.id !== owner && lastAsked() <= d.asked; };
/** A time kept here that is later than now is from before the clock was set back: it makes no answer out of date. */
const past = (t: number, now: number): number => (t <= now ? t : 0);
const lastRead = (now = Date.now()): number => past(turns().at(-1)?.read ?? 0, now);
const lastAsked = (now = Date.now()): number => past(Number(get(ASKED_KEY)), now);
/** Whether who is signed in here has been read anew since `asked`: an answer to what was asked then is out of date. (Asked
 *  later than it is now: the clock was set back since, and what has been read meanwhile can't be told. So it is one too.) */
export const olderThanKnown = (asked: number): boolean => asked > Date.now() || Math.max(lastRead(), lastAsked()) > asked;
/** Whether an answer to what was asked at `asked` is out of date and says something else than what is known now: nothing
 *  may go by it. (Asked before it's written, which makes it the newest.) */
export const outdated = async (account: string | null, asked: number): Promise<boolean> => {
  const who = account ? await accountHash(account) : "";
  return olderThanKnown(asked) && signedInHere() !== who;
};
/** Cloud answered as the account `who` to what was asked at `asked`: it is still the one signed in. Whether that decided
 *  anything. */
export function accountStill(who: string, asked: number): boolean {
  const u = unread();
  if (!who || signedInHere() !== who || !u || asked < u.first) return false;
  answered(asked);
  return true;
}

/** The turns, MAX_TURNS at most: none is dropped, for a copy of the files may not have looked at it yet. Two that follow each
 *  other become one that covers both and what was between: the oldest of one account's, or of one's and nobody's, which stays
 *  that account's; where there are none, the two oldest, which are nobody's own then (MIXED), so another's for each. That nobody was in at the end of one is
 *  kept with it: what was made then is the next one's (whoMade). */
const MIXED = "*";
function shortened(all: Turn[], max = MAX_TURNS): Turn[] {
  const joined = (a: Turn, b: Turn): Turn => {
    const out = b.who ? b.out : (a.out ?? (a.who ? [b.from, a.to ?? b.read] : undefined));
    return { who: a.who === b.who || !b.who ? a.who : !a.who ? b.who : MIXED, read: b.read, from: Math.min(a.from, b.from), to: b.to === null ? null : Math.max(a.to ?? 0, b.to), ...(out && { out }) };
  };
  while (all.length > max) {
    // (never the last, the one that is now)
    const same = all.findIndex((a, i) => i < all.length - 2 && (a.who === all[i + 1].who || !a.who || !all[i + 1].who)), i = Math.max(same, 0);
    all = [...all.slice(0, i), joined(all[i], all[i + 1]), ...all.slice(i + 2)];
  }
  return all;
}
/** Since when it's noted who is signed in here (Infinity: it isn't). */
export const turnsSince = (): number => turns()[0]?.from ?? Infinity;
/** Whose what was made here at a time is, by the turns as they are now: the account that was signed in then, or the first that
 *  was after, if nobody was; "": nobody's yet. null: it can't be told (two accounts may have been, turns that were joined, or
 *  before there were any). `out`: it's known that nobody was signed in on the page that made it. */
export function whoMade(): (at: number, out?: boolean) => string | null {
  const all = turns(), one = (l: string[]) => (l.every((w) => w === l[0]) && l[0] !== MIXED ? l[0] : null);
  return (at, out = false) => {
    const then = all.filter((t) => at >= t.from && at <= (t.to ?? Infinity)), l = then.flatMap((t) => (t.who && !(t.out && at >= t.out[0] && at > t.out[1]) ? t.who : []));
    // (each turn in which nobody was in then: the account's that came after that one)
    const next = then.flatMap((t) => (!t.who || (t.out && at >= t.out[0]) ? (all.slice(all.indexOf(t) + 1).find((x) => x.who)?.who ?? "") : []));
    if (l.length && !(out && next.length)) return one(l);
    if (next.length) return one(next);
    return at > 0 && out ? one([all.find((t) => t.who && t.from > at)?.who ?? ""]) : null;
  };
}
const nameOf = (t: Turn): string => `${t.who} ${t.from} ${t.read} ${t.to}`;
/** Whether another account than `who` was signed in here at `at` (null: a time not known, so at any time kept here).
 *  `past`: the turns that no longer count (awayPast). */
export function awayFrom(who: string, at: number | null, past: readonly string[] = []): boolean {
  return turns().some((t) => t.who !== "" && t.who !== who && (at === null || (at >= t.from && at <= (t.to ?? Infinity))) && !past.includes(nameOf(t)));
}
/** One copy of `who`'s files has all its changes in Cloud, as of `before`: the other accounts' turns that ended by then no
 *  longer count for that copy (its own note, my-files-bind.ts), nor do those that didn't already (`past`). They stay in the
 *  list: this browser may have more than one copy, and another one's changes may still be unsent. */
export function awayPast(who: string, before: number, past: readonly string[] = []): string[] {
  return turns().filter((t) => t.who !== "" && t.who !== who && ((t.to !== null && t.to < before) || past.includes(nameOf(t)))).map(nameOf);
}

/** This browser's workspace is `account`'s copy of its My files (null: nobody's). */
export function setFilesBound(account: string | null) {
  if (get(BOUND_KEY) !== account) put(BOUND_KEY, account);
}
/** The account this browser's workspace is a copy of My files for (its hash), or null. */
export const filesBound = (): string | null => get(BOUND_KEY) || null;
/** Whether this browser holds only the recent files of that copy (my-files-room.ts): when each was used counts then. */
export function setRecentOnly(on: boolean) {
  if (recentOnly() !== on) put(RECENT_KEY, on ? "1" : null);
}
export const recentOnly = (): boolean => get(RECENT_KEY) !== null;
/** Whose a file made on this page at this moment is, if this browser's files are `bound`'s: that account's, when it is the
 *  one signed in here, as this page has read it and no page waits for an answer; else null (not known by this). */
export const makerHere = (bound: string | null): string | null => (bound && readHere === bound && signedInHere() === bound && unreadSince() === Infinity ? bound : null);
/** When this page was loaded, once for all of its scripts. (Not performance.timeOrigin, which a computer's sleep leaves behind.) */
const loadedAt = (): number => ((globalThis as { __sbLoadedAt?: number }).__sbLoadedAt ??= Math.floor(Date.now() - performance.now()));
loadedAt();
/** Whose what is kept here now is: the account that is signed in (its hash), or "" where nobody is. null: that isn't known
 *  now, and nothing of any account is shown or used: the site has named another one and hasn't confirmed it, or no page here
 *  has had its answer since this one was loaded. */
export function whoseNow(): string | null {
  if (get(DOUBT_KEY) !== null) return null;
  if (lastAsked() >= loadedAt()) return signedInHere();
  return signedInHere() === null && past(Number(get(NONE_KEY)), Date.now()) >= loadedAt() ? "" : null;
}
/** The site said, asked at `asked`, that it has no accounts: where none was ever read here, nobody is signed in. */
export function noAccounts(asked: number) {
  if (signedInHere() !== null) return;
  put(NONE_KEY, String(asked));
  if (typeof dispatchEvent === "function") dispatchEvent(new Event(ANSWERED_EVENT));
}
// (signed out in another tab: this one's own part of it goes too)
if (typeof addEventListener === "function") addEventListener("storage", (e: StorageEvent) => { if (e.key === null || (e.key === SIGNED_IN_KEY && !e.newValue)) forgetAsks(true); });
/** `f` is called when that changes, in this tab or another, till the function given back is called. */
export function onWhose(f: () => void): () => void {
  if (typeof addEventListener !== "function") return () => {};
  let was = whoseNow();
  const look = () => { const now = whoseNow(); if (now !== was) { was = now; f(); } };
  const stored = (e: StorageEvent) => { if (e.key === null || e.key === SIGNED_IN_KEY || e.key === DOUBT_KEY || e.key === ASKED_KEY || e.key === NONE_KEY) look(); }, told = [SIGNED_IN_EVENT, DOUBT_EVENT, ANSWERED_EVENT];
  for (const e of told) addEventListener(e, look);
  addEventListener("storage", stored);
  return () => { for (const e of told) removeEventListener(e, look); removeEventListener("storage", stored); };
}
/** Whether files bound to `account` are closed here now: another account is signed in, or nobody (not known: no). */
export const lockedFor = (account: string): boolean => { const who = signedInHere(); return who !== null && who !== account; };
/** Whether this browser's workspace is closed here now. */
export const filesLocked = (): boolean => { const b = get(BOUND_KEY); return !!b && lockedFor(b); };
/** What a page says that has had the files open while another account was signed in: who typed what is in it can't be told,
 *  so nothing of it is saved as the files' own account's. */
export const OTHERS_WHY = "another account was signed in here since this page was opened, so it can't save to these files any more: copy what you need from it, then reload it";
/** What a page says then. */
export const LOCKED_WHY = "the files in this browser are an account's My files: sign in as that account to use them here. Nothing of them is lost";

const atLoad = accountsSeen();
/** Whether another account than the one whose copy of My files this browser's files are was in since this page began: for a page
 *  that couldn't open them, which has no Workspace to ask. */
export const othersHere = (): boolean => { const of = filesBound(); return of !== null && othersSince(atLoad, of); };
/** The account this page began with, for what it keeps for the next one: othersSinceKept says there whether another was in
 *  since. */
export const pageSeen = (): Seen => (nobodySince ? { ...accountsSeen(), out: nobodySince } : firstHere && atLoad.n === firstHere.before ? { n: firstHere.with, who: firstHere.who } : atLoad);
