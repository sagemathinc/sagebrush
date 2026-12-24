// Signing out forgets this browser's hosts: every host record (the hosts' pinned keys, hosts.ts), this browser's
// device key (device-key.ts), and every open host connection, in this tab and in this site's other tabs. The next
// person to sign in on this browser then can't reach those hosts: there's nothing to find them by, and no key they
// know. (A host still lists the old key until it's removed there, or let go after 90 days unused; nothing can use it.)
// - Light: no Noise code, so a page's account menu can import it without loading the host client.
// - Every connection host-client.ts opens is tracked here while it's open, so forgetHosts closes it.
// - The other tabs hear it on a BroadcastChannel (and from a mark of its own in the storage, FORGET_MARK, set and
//   taken away again: never from the records' absence, which isn't a sign-out): each drops its
//   links, and a connection still getting ready when it heard opens no socket. What it wrote in the moment between the
//   forgetting and hearing of it (a record, a new key) it takes back then (undoOnForget).
// - A sign-in that ended by itself (expired, or ended on the server) isn't a sign-out: the same person usually comes
//   back, and their hosts stay. So this browser keeps whose they are (OWNER_KEY, the account's id), and forgets them as
//   soon as the site says that somebody else is signed in (askOwner, from ../account.ts):
//   - an answer counts only if nothing has changed here since it was asked for (a sign-out, another tab's answer):
//     else the site is asked again, so a late one never undoes a newer one;
//   - one tab at a time (a lock) goes from one owner to the next, and the new one is written only when the old key is
//     really gone; a page closed before that, or a deletion that isn't confirmed, starts over;
//   - a tab hears whose turn it is now: that person's own pairing there goes on, anybody else's is dropped.
// - Nothing paired: the same steps, each doing nothing. Twice: the same.

import { within } from "../../board/idb-open";

/** The host records' localStorage key (hosts.ts). */
export const HOSTS_KEY = "sb-hosts-v1";
/** The device key's IndexedDB database (device-key.ts). */
export const DEVICE_DB = "sagebrush-host-device-v1";
/** Where a sign-out tells this site's other tabs. */
export const FORGET_CHANNEL = "sagebrush-hosts-forget";
/** The localStorage key a sign-out sets for a moment, for a tab that doesn't hear the channel. */
export const FORGET_MARK = "sb-hosts-forget";
/** The localStorage key with the id of the account these hosts are of: the last one seen signed in here. */
export const OWNER_KEY = "sb-hosts-owner";
/** Dispatched on window once this tab has dropped its host links, for whatever shows the hosts. Its detail is "other"
 *  when that was because another account is signed in here now (ownerSeen), else "signed out". */
export const HOSTS_FORGOTTEN = "sb-hosts-forgotten";

/** Whose this browser's hosts are, once asked: the signed-in account's ("in"); nobody is signed in ("out") or the site
 *  gave no answer ("none"), so they stay; "unsure": they couldn't be settled, so nothing is shown or paired. */
export type Whose = "in" | "out" | "none" | "unsure";
/** The site's answer about who is signed in (../account.ts). */
export type Answer = { state: "none" | "out" } | { state: "in"; id: string };
type Links = { open: Set<() => void>; undo: (() => unknown)[]; epoch: number; listening: boolean; chan?: BroadcastChannel;
  /** whose hosts these are, asked or known; still being asked; the account this tab knows itself to be; the storage's owner as the page loaded */
  owner?: Promise<Whose>; asking?: boolean; me?: string; loaded?: string;
  /** who the site last said is signed in, also while the hosts here can't be made theirs yet (the old key's deletion) */
  said?: string;
  /** the account another tab said is signed in, while this one was asking the site */
  named?: string;
  /** the last word of another tab's that was heard (it comes twice, by the channel and by the storage) */
  word?: string };
// (one set per page: a chunk with its own copy of this module shares it, by this key)
const KEY = Symbol.for("sagebrush.hostLinks");
const g = globalThis as any;
const links: Links = (g[KEY] ??= { open: new Set(), undo: [], epoch: 0, listening: false });

/** Track an open (or opening) host connection: `close` ends it. Returns the untrack, for when it ends by itself. */
export function trackLink(close: () => void): () => void {
  links.open.add(close);
  return () => { links.open.delete(close); };
}

/** This tab wrote a host record, or made a device key: `undo` takes back that write, and no other, when another tab's
 *  sign-out is heard, for the write may have come after that tab forgot everything. (A tab that was asleep hears it
 *  late, when this browser may have paired anew: what's been kept since stays.) */
export function undoOnForget(undo: () => unknown): void { links.undo.push(undo); }

/** Bumped by every forget: a connection still getting ready (no socket yet, so not tracked) opens none, and a pairing
 *  under way keeps nothing. */
export const linkEpoch = (): number => links.epoch;

/** Close every host connection in this tab: its own sign-out, or (`heard`) another tab's, when this tab's own late
 *  writes are taken back too. */
function dropLinks(heard = false, why: "signed out" | "other" = "signed out") {
  links.epoch++;
  // (what this tab knew of who is signed in may be over: asked again at the next use)
  if (why === "signed out") { links.me = links.said = undefined; if (!links.asking) links.owner = undefined; }
  // (the latest write first: a key goes only once the record made with it has. A moment later, for this tab may hear of
  //  the sign-out before its own view of the storage has: a list written from the old view would bring records back)
  const undo = links.undo.splice(0).reverse();
  if (heard && undo.length) setTimeout(() => { for (const f of undo) { try { f(); } catch {} } }, 1000);
  const all = [...links.open];
  links.open.clear();
  for (const close of all) { try { close(); } catch {} }
  try { if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(HOSTS_FORGOTTEN, { detail: why })); } catch {}
}

/** Another tab forgot the hosts, and says why in `word` (forgetNow): a sign-out, or an account that is signed in now. */
function heard(word: unknown) {
  if (/^(other|forget) /.test(String(word))) { if (word === links.word) return; links.word = String(word); }
  const id = /^other \S+ (.*)$/s.exec(String(word))?.[1];
  // (this tab's own account, and this tab already knows it: what's here is that person's)
  if (id && id === links.me) return;
  if (id && links.asking) links.named = id;
  // (nobody's in particular (ownerLeft), or still being asked: the answer says whose this tab is; or it's who the site
  //  told this tab too, so a link they're asked about here is their own. Else it's somebody else's, left open)
  dropLinks(true, id === "" || (id !== undefined && (links.asking || id === links.said)) ? "other" : "signed out");
}

function listen() {
  if (links.listening) return;
  links.listening = true;
  try {
    if (typeof BroadcastChannel !== "undefined") {
      links.chan = new BroadcastChannel(FORGET_CHANNEL);
      links.chan.onmessage = (e) => heard(e.data);
      // (outside a page (Bun, Node: the tests) the channel doesn't hold the process open)
      (links.chan as any).unref?.();
    }
  } catch {}
  try {
    if (typeof window !== "undefined") {
      window.addEventListener("storage", (e) => {
        // (the mark set, or this site's whole storage cleared)
        if ((e.key === FORGET_MARK && e.newValue !== null) || e.key === null) heard(e.newValue);
      });
    }
  } catch {}
}
listen();

/** Delete a database: done when it is, or in 3 s at most (a deletion queued behind another page's open can go without
 *  any event at all; only the waiting for it ends then). True only when it's known to be gone; `sure`: waits for that
 *  while another tab has it open for a moment (blocked), else only until the deletion is on its way. */
export const deleteDb = (name: string, sure = false): Promise<boolean> => within(new Promise<boolean>((done) => {
  try {
    const r = indexedDB.deleteDatabase(name);
    r.onsuccess = () => done(true);
    r.onerror = () => done(false);
    // (blocked: another tab has it open for a moment (device-key.ts closes it after each use); the deletion goes on
    //  once it's closed, so sign-out doesn't wait for it)
    if (!sure) r.onblocked = () => done(false);
  } catch { done(false); }
}), 3000, false);

/** This tab's part at once, and the other tabs told: `id`, the account that is signed in now (none: a sign-out). */
function forgetNow(id?: string) {
  const other = id !== undefined;
  // (the records first, so whatever shows the hosts, told by dropLinks, finds none)
  try { localStorage.removeItem(HOSTS_KEY); } catch {}
  if (!other) try { localStorage.removeItem(OWNER_KEY); } catch {}
  dropLinks(false, other ? "other" : "signed out");
  const when = `${Date.now()}-${Math.random()}`, word = other ? `other ${when} ${id}` : `forget ${when}`;
  // (on this tab's own channel, which doesn't hear its own message: this tab has dropped its links already)
  try { links.chan?.postMessage(word); } catch {}
  try { localStorage.setItem(FORGET_MARK, word); localStorage.removeItem(FORGET_MARK); } catch {}
}

/**
 * Forget every host this browser is paired with: this tab's host connections closed, the other tabs told to close
 * theirs, the host records (the pinned host keys) removed, and this browser's device key deleted. Called by sign-out
 * before the page reloads. All but the key's deletion is done as this returns its promise, which settles in a few
 * seconds at most. Never throws; safe with nothing paired, and when called again.
 */
export async function forgetHosts(): Promise<void> {
  forgetNow();
  await deleteDb(DEVICE_DB);
}

const ownerNow = (): string | null => { try { return localStorage.getItem(OWNER_KEY); } catch { return null; } };
/** What an answer is good for: no sign-out heard, and the same owner kept, since it was asked for. */
const stamp = () => `${links.epoch} ${ownerNow()}`;
links.loaded ??= stamp();

/** One tab at a time changes the owner, where the browser has locks. False when its turn doesn't come. */
async function inTurn<T>(run: () => Promise<T>): Promise<T | false> {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  if (!locks) return run();
  try { return await locks.request(OWNER_KEY, { signal: AbortSignal.timeout(8000) }, run); } catch { return false; }
}

/** The site says that `id` is signed in, asked for at `at`. Another account than the one this browser's hosts are of:
 *  they're forgotten, as a sign-out does, for that person can't have meant them to be used by this one. None kept yet
 *  (hosts paired before this, or signed out): they're this account's from now on. True once that is so; false when the
 *  old key's deletion isn't confirmed; "changed" when the answer is out of date. */
const ownerSeen = (id: string, at: string) => inTurn(async (): Promise<boolean | "changed"> => {
  if (stamp() !== at) return "changed";
  const was = ownerNow();
  if (was === id) return true;
  if (was !== null) {
    forgetNow(id);
    const now = stamp();
    if (!(await deleteDb(DEVICE_DB, true))) return false;
    if (stamp() !== now) return "changed";
  }
  // (a full storage: the last one's id goes all the same, and the hosts are the first account's seen after)
  try { localStorage.removeItem(OWNER_KEY); localStorage.setItem(OWNER_KEY, id); } catch {}
  return true;
});

/** Nobody is signed in, and a host is about to be paired: with none kept, the last account's id goes first (and its key),
 *  so the new host is the next account's to sign in here. With some kept it joins them. False: not confirmed. */
export const ownerLeft = (): Promise<boolean> => inTurn(async () => {
  const was = ownerNow();
  try { if (was === null || JSON.parse(localStorage.getItem(HOSTS_KEY) ?? "[]").length) return true; } catch {}
  forgetNow("");
  if (!(await deleteDb(DEVICE_DB, true)) || ownerNow() !== was) return false;
  try { localStorage.removeItem(OWNER_KEY); } catch {}
  return true;
});

async function settle(read: () => Promise<Answer>, first?: Promise<Answer>): Promise<Whose> {
  // (`first` may have been asked for at any time since the page loaded)
  // (asked again in a page that knew: whose it was)
  // (whose it was: also one the hosts here couldn't be made theirs yet, for a link they're asked about stays open)
  let at = first ? links.loaded! : stamp(), me = links.me ?? links.said;
  links.named = undefined;
  for (let i = 0; i < 4; i++) {
    const a = await (i === 0 && first ? first : read());
    const id = a.state === "in" ? a.id : "";
    // (no answer, but another tab has one: somebody else is signed in now)
    if (a.state === "none" && me && links.named && links.named !== me) { dropLinks(false); return "none"; }
    // (this tab was somebody else's a moment ago: what they had open goes)
    if (me && id && id !== me) { const was = stamp(); dropLinks(false); if (at === was) at = stamp(); }
    me = id || me;
    if (a.state !== "none") links.said = id || undefined;
    if (stamp() === at) {
      if (!id) { if (a.state === "out") links.me = undefined; return a.state === "out" ? "out" : "none"; }
      const r = await ownerSeen(id, at);
      if (r === true) links.me = id;
      if (r !== "changed") return r ? "in" : "unsure";
    }
    at = stamp();
  }
  return "unsure";
}

/** Ask whose hosts these are: who is signed in, by `read` (each time), or `first`, an answer asked for already. Until it
 *  settles nothing shows the hosts or pairs (ownerKnown). Not settled: asked again at the next use. */
export function askOwner(read: () => Promise<Answer>, first?: Promise<Answer>): Promise<Whose> {
  links.asking = true;
  const p: Promise<Whose> = settle(read, first).catch((): Whose => "unsure").then((w) => {
    if (links.owner === p) { links.asking = false; if (w === "unsure") links.owner = undefined; }
    return w;
  });
  return (links.owner = p);
}
/** Whose hosts these are, asked or known in this page; nothing when nobody has asked (knowOwner in ../account.ts asks). */
export const ownerKnown = (): Promise<Whose> | undefined => links.owner;
/** Whether the answer is still on its way. */
export const ownerAsked = (): boolean => !!links.asking;
