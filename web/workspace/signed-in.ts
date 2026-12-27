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
//
// Several tabs may have their answers within a few milliseconds of each other, and the newer one (the one asked for later)
// counts. localStorage can't settle that: what one tab writes reaches another's view of it a moment later, also inside a
// Web Lock, and nothing says when. IndexedDB can: a transaction sees all that those before it wrote. So the newest answer
// is kept there too (Newest), and each answer is compared with it, and written, in one transaction (inOrder).
import { accountHash } from "../sync-protocol/protocol";

export const SIGNED_IN_KEY = "sagebrush-signed-in";
/** said in the tab that wrote it (the others have the storage's event) */
export const SIGNED_IN_EVENT = "sagebrush:signed-in";
/** "<first> <last>": when the pages that asked for the account and haven't had an answer did */
export const UNREAD_KEY = "sagebrush-signed-in-unread";
/** the account whose My files copy this browser's workspace is (its hash), as the workspace says (the binding there is
 *  what counts; this is for what must know before it's open) */
const BOUND_KEY = "sagebrush-myfiles-bound";
const TURNS_KEY = "sagebrush-signed-in-turns", MAX_TURNS = 50;
/** when the newest answer that counted was asked for, the same account's again included (olderThanKnown) */
const ASKED_KEY = "sagebrush-signed-in-asked";
/** Another account than the one this browser's computers are of was read here once, and no second answer has said so yet
 *  (askedTwice in account.ts): "{id, asked}", that account and when it was asked. Till there is an answer, what is that
 *  one's is out of sight in every tab, and none of it is deleted (doubted; hostlink/sign-out.ts). */
export const DOUBT_KEY = "sagebrush-signed-in-doubt";
/** said in the tab in which that begins or ends (the others have the storage's event) */
export const DOUBT_EVENT = "sagebrush:signed-in-doubt";
/** One account's (or nobody's, "") time here: `read`, when a page read it; `from`, since when it may have been signed in
 *  (the first page that asked and had no answer yet, before `read`); `to`, when another took over (null: still). */
type Turn = { who: string; read: number; from: number; to: number | null };

/** What localStorage has of the newest answer that counted, as the tab that wrote it knew it: another's view may be older. */
type Newest = { asked: number; who: string; turns: Turn[] };
const NEWEST_DB = "sagebrush-signed-in", NEWEST = "newest";
/** …and how long an answer waits for its turn there: then it goes by this tab's view of localStorage alone. After a wait
 *  that was for nothing the next ones are short, till one has its turn. */
const TURN_MS = 1000, SHORT_MS = 100;
let turnMs = TURN_MS;
/** `f`, given the newest answer kept in this browser (null: none, or it can't be read), after every tab's that came before
 *  it and before any that comes after. What `f` returns is kept as the newest (null: as it was). `f` runs once. */
function inOrder(f: (kept: Newest | null) => Newest | null): Promise<void> {
  return new Promise((done) => {
    let over = false, t: IDBTransaction | undefined;
    const run = (kept: Newest | null) => { over = true; clearTimeout(timer); return f(kept); };
    // (no database here, none that opens or can be written, or no turn in time: as with localStorage alone)
    const without = () => { if (over) return; run(null); try { t?.abort(); } catch {} done(); };
    const timer = setTimeout(() => { turnMs = SHORT_MS; without(); }, turnMs);
    try {
      const r = indexedDB.open(NEWEST_DB, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore("answers"); };
      r.onerror = (e) => { e.preventDefault(); without(); };
      r.onsuccess = () => {
        const db = r.result;
        try {
          if (over) { db.close(); return; }
          t = db.transaction("answers", "readwrite");
          const s = t.objectStore("answers"), q = s.get(NEWEST);
          t.oncomplete = t.onabort = () => { db.close(); if (over) done(); else without(); };
          q.onsuccess = () => {
            if (over) return;
            turnMs = TURN_MS;
            const v = q.result, now = run(v && typeof v.asked === "number" && typeof v.who === "string" && Array.isArray(v.turns) ? v : null);
            if (now) s.put(now, NEWEST);
          };
        } catch { db.close(); without(); }
      };
    } catch { without(); }
  });
}

/** The account this page itself read last ("" none; null: it has read none): what is made on a page that never asks is
 *  nobody's by this. */
let readHere: string | null = null;

const get = (k: string): string | null => { try { return typeof localStorage === "undefined" ? null : localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch {} };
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
/** What is made here from this time on is undecided: a page asked for the account and has no answer yet (Infinity: none). */
export const unreadSince = (): number => unread()?.first ?? Infinity;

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

/** Written as a page reads the account: its hash, or "" (signed out). `asked`: when it was asked for; an answer older than
 *  what is known in this browser is left out. False when it was, and says something else than what is known: nothing may
 *  be shown, or done, by it. With no `asked`: this page itself says so (it leaves, to sign in or out), at once. */
export async function setSignedInHere(account: string | null, asked?: number): Promise<boolean> {
  const who = account ? await accountHash(account) : "";
  if (asked === undefined) {
    // (written before this returns, as the page may be gone a moment later)
    const n = settle(who, Date.now(), null).kept;
    await inOrder((kept) => (n && (!kept || kept.asked <= n.asked || kept.asked > Date.now()) ? n : null));
    return true;
  }
  let r = { counts: false } as ReturnType<typeof settle>;
  await inOrder((kept) => (r = settle(who, asked, kept)).kept ?? null);
  return r.counts;
}
/** What is known here, by the newest answer kept and by this tab's view of localStorage: `ahead`, the kept one where that
 *  view hasn't it yet; `at`, what an answer has to be asked for after; `known`, whose it says this is. (One from later than
 *  now is from before the clock was set back.) */
function newest(kept: Newest | null, now: number) {
  const ahead = kept && kept.asked <= now && kept.asked > lastAsked(now) ? kept : null;
  return { ahead, at: Math.max(ahead?.asked ?? 0, lastRead(now), lastAsked(now)), known: ahead ? ahead.who : signedInHere() };
}
/** The answer `who` to what was asked at `asked`, given the newest one kept (inOrder): written if it is the newer one.
 *  `kept`: what is the newest then. `counts`: it is, or says the same. */
function settle(who: string, asked: number, kept: Newest | null): { counts: boolean; kept?: Newest } {
  const now = Date.now();
  const { ahead, at, known } = newest(kept, now), all = ahead ? ahead.turns : turns(), cur = all.at(-1);
  readHere = who;
  // (it says what is known: what was asked by then has its answer all the same)
  if (cur && (asked > now || at > asked)) {
    const same = cur.who === who && known === who;
    if (same) answered(asked);
    return { counts: same };
  }
  // (`ahead`: what this tab's view hasn't yet is written again, for the view may also have been emptied)
  const anew = !cur || cur.who !== who || known !== who;
  if (anew || ahead) {
    if (anew && cur && cur.to === null) cur.to = Math.max(now, cur.read);
    if (anew) all.push({ who, read: now, from: Math.min(now, unread()?.first ?? now), to: null });
    const was = signedInHere();
    put(TURNS_KEY, JSON.stringify(all.slice(-MAX_TURNS)));
    put(SIGNED_IN_KEY, who);
    if ((anew || was !== who) && typeof dispatchEvent === "function") dispatchEvent(new Event(SIGNED_IN_EVENT));
  }
  // (the same one's, read before the clock was set back: read now)
  else if (cur.read > now) { cur.read = now; cur.from = Math.min(cur.from, now); put(TURNS_KEY, JSON.stringify(all)); }
  if (asked <= now && asked > lastAsked(now)) put(ASKED_KEY, String(asked));
  // (one asked for before a doubt began, and slow to come, says nothing about it. A doubt from later than now: the clock was
  //  set back since)
  const d = doubt();
  if (get(DOUBT_KEY) !== null && (!d || asked >= d.asked || d.asked > now)) setDoubt(null);
  answered(asked);
  return { counts: true, ...(asked <= now ? { kept: { asked, who, turns: all.slice(-MAX_TURNS) } } : {}) };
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
  const who = await accountHash(id);
  await inOrder((kept) => { const now = Date.now(), n = newest(kept, now); if (!(asked > now || n.at > asked) || n.known === who) setDoubt({ id, asked }); return null; });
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
  let out = false;
  await inOrder((kept) => { const now = Date.now(), n = newest(kept, now); out = (asked > now || n.at > asked) && n.known !== who; return null; });
  return out;
};
/** Cloud answered as the account `who` to what was asked at `asked`: it is still the one signed in. Whether that decided
 *  anything. */
export function accountStill(who: string, asked: number): boolean {
  const u = unread();
  if (!who || signedInHere() !== who || !u || asked < u.first) return false;
  answered(asked);
  return true;
}

/** Whether another account than `who` was signed in here at `at` (null: a time not known, so at any time kept here). */
export function awayFrom(who: string, at: number | null): boolean {
  return turns().some((t) => t.who !== "" && t.who !== who && (at === null || (at >= t.from && at <= (t.to ?? Infinity))));
}
/** `who`'s changes are all in Cloud, as of `before`: the other accounts' turns that ended by then are forgotten. */
export function forgetAway(who: string, before: number) {
  const all = turns(), kept = all.filter((t) => t.who === "" || t.who === who || t.to === null || t.to >= before);
  if (kept.length !== all.length) put(TURNS_KEY, JSON.stringify(kept));
}

/** This browser's workspace is `account`'s copy of its My files (null: nobody's). */
export function setFilesBound(account: string | null) {
  if (get(BOUND_KEY) !== account) put(BOUND_KEY, account);
}
/** The account this browser's workspace is a copy of My files for (its hash), or null. */
export const filesBound = (): string | null => get(BOUND_KEY) || null;
/** Whose a file made on this page at this moment is, if this browser's files are `bound`'s: that account's, when it is the
 *  one signed in here, as this page has read it and no page waits for an answer; else null (not known by this). */
export const makerHere = (bound: string | null): string | null => (bound && readHere === bound && signedInHere() === bound && unreadSince() === Infinity ? bound : null);
/** Whether files bound to `account` are closed here now: another account is signed in, or nobody (not known: no). */
export const lockedFor = (account: string): boolean => { const who = signedInHere(); return who !== null && who !== account; };
/** Whether this browser's workspace is closed here now. */
export const filesLocked = (): boolean => { const b = get(BOUND_KEY); return !!b && lockedFor(b); };
/** What a page says then. */
export const LOCKED_WHY = "the files in this browser are an account's My files: sign in as that account to use them here. Nothing of them is lost";
