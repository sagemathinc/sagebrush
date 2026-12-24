// Signing out forgets this browser's hosts: every host record (the hosts' pinned keys, hosts.ts), this browser's
// device key (device-key.ts), this browser's copies of the hosts' chats, and every open host connection, in this tab and in this site's other tabs. The next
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
/** What this browser kept of the hosts' chats to show them at once (chat-cache.ts): copies of them, in IndexedDB, and
 *  the Agents page's lists, pins and last choices (agents/page/host-agents.ts), the new chat not written in yet in
 *  sessionStorage. The chats themselves are on the hosts. */
export const HOST_CHATS_DB = "sagebrush-host-chats-v1";
export const HOST_CHAT_LISTS = "sb-host-chat-lists-v1", HOST_CHAT_PINS = "sb-host-chat-pins-v1", HOST_CHAT_CHOICE = "sb-host-chat-choice-v1", HOST_DRAFT = "sb-host-draft-v1";
/** The messages to the hosts' chats that got no answer before their page went, with their ids (host-agents.ts). */
export const HOST_SENT = "sb-host-sent-v1";
/** What's written for the agents' questions there and not sent, by chat and question ("<chat>/<question>";
 *  agents/page/questions.ts). */
export const HOST_ANSWERS = "sb-host-answers-v1";
/** What's written for the computers' message boards and not posted, in the tab's storage, by computer and thread
 *  ("<host>/<thread>"; agents/board/view.ts). */
export const BOARD_DRAFTS = "sb-host-board-drafts-v1";
/** What's typed in a host's chat before the site has said who is signed in (agents/page/drafts.ts): a list of {chat, page,
 *  of, at, text}, `of` the account this browser's hosts were of then ("" for none). Only that account gets them back;
 *  they outlast another one's signing in, and go at a sign-out. Also what's typed in a chat, of a host or of this
 *  browser (`of` ""), whose draft another tab wrote meanwhile: beside it, until that page is closed. */
export const HOST_EARLY = "sb-host-early-v1";
/** The Agents page's own records, in which some of it is of the hosts: the drafts by chat (agents/page/drafts.ts), Home's
 *  tabs (home.ts), the chat list's sections (sidebar.ts), and in sessionStorage the unsaved text of files elsewhere
 *  (location-file.ts, a key each: the prefix, then the place's id and the path as JSON). */
export const DRAFTS_KEY = "sagebrush-agents-drafts-v1", HOME_TABS_KEY = "sb-home-tabs-v1", SIDE_ORDER_KEY = "sb-side-order", SIDE_FOLDED_KEY = "sb-side-folded", UNSAVED_PREFIX = "sb-location-unsaved:";
/** The Files tree's own (files-tree.ts): the listings last seen, the folders open, the places seen, the large folders,
 *  and the addresses of the files opened last. */
export const FILES_KEEP_KEY = "sb-files-v1", FILES_OPEN_KEY = "sb-files-open-v1", FILES_SEEN_KEY = "sb-files-seen-v1", FILES_BIG_KEY = "sb-files-big-v1", FILES_RECENT_KEY = "sb-files-recent-v1";
/** A new chat for a host, not made there yet: its id. */
export const newHostChat = () => `host-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
export const isNewHostChat = (id: string) => id.startsWith("host-");
/** A chat a host has made: its id (this browser's own chats' are shorter). */
export const isHostChat = (id: string) => /^[a-z2-7]{16}$/.test(id);

/** Take out of this browser's records what's of a host's chats and files: `host`'s when it's forgotten (text typed in its
 *  files and not saved stays in its tab: only here is it still), every host's at a sign-out, that text too. `tab`: only what's this tab's own. `chat`: more chats that are the host's, by
 *  their ids, whose drafts go. */
export function forgetKept(host?: string, tab = false, chat: (id: string) => boolean = () => false): void {
  const local = () => localStorage;
  const edit = (k: string, f: (v: any) => any, s: () => Storage = local) => {
    if (tab && s === local) return;
    try {
      const was = s().getItem(k), v = was === null ? null : JSON.parse(was);
      if (!v || typeof v !== "object") return;
      const now = JSON.stringify(f(v));
      if (now !== was) s().setItem(k, now);
    } catch {}
  };
  const without = (v: any, gone: (k: string) => boolean) => Object.fromEntries(Object.entries(v).filter(([k]) => !gone(k)));
  const ids = new Set<string>();
  edit(HOST_CHAT_LISTS, (v) => {
    for (const [h, l] of Object.entries(v)) if ((host === undefined || h === host) && Array.isArray(l)) for (const c of l) if (typeof c?.id === "string") ids.add(c.id);
    return without(v, (h) => host === undefined || h === host);
  });
  edit(HOST_CHAT_CHOICE, (v) => without(v, (h) => host === undefined || h === host));
  edit(HOST_DRAFT, (v) => { const l = Array.isArray(v) ? v : []; for (const d of l) if (d?.host === host && typeof d?.id === "string") ids.add(d.id); return host === undefined ? [] : l.filter((d) => d?.host !== host); }, () => sessionStorage);
  edit(BOARD_DRAFTS, (v) => { const its = v["new/host"] === host; return without(v, (k) => host === undefined || k.split("/")[0] === host || (its && k.startsWith("new/")) || (k === "last/host" && v[k] === host)); }, () => sessionStorage);
  edit(HOST_CHAT_PINS, (v) => without(v, (id) => host === undefined || ids.has(id) || chat(id)));
  // (at a sign-out, by what the id is: one deleted on its host from elsewhere is in no list any more)
  edit(DRAFTS_KEY, (v) => without(v, (id) => ids.has(id) || chat(id) || (host === undefined && (isNewHostChat(id) || isHostChat(id)))));
  edit(HOST_ANSWERS, (v) => without(v, (k) => host === undefined || ids.has(k.split("/")[0]) || chat(k.split("/")[0])));
  if (host !== undefined) edit(HOST_EARLY, (v) => (Array.isArray(v) ? v.filter((x) => !ids.has(x?.chat) && !chat(x?.chat)) : []));
  edit(HOST_SENT, (v) => (Array.isArray(v) && host !== undefined ? v.filter((x) => x?.host !== host) : []));
  // (a file's tab with text typed and not saved stays, as the text does)
  const unsaved = (place: string, path: unknown) => { try { return sessionStorage.getItem(UNSAVED_PREFIX + JSON.stringify([place, path])) !== null; } catch { return false; } };
  const at = (p: unknown) => typeof p === "string" && (host === undefined ? p.startsWith("machine:") : p === `machine:${host}`);
  edit(HOME_TABS_KEY, (v) => {
    const tabs = Array.isArray(v.tabs) ? v.tabs.filter((t: any) => !at(t?.location) || (host !== undefined && unsaved(t.location, t.path))) : [];
    return { ...v, tabs, ...(tabs.some((t: any) => t?.id === v.open) ? {} : { open: null }) };
  });
  const its = (k: unknown) => typeof k === "string" && at(k.split("\u0000")[0]);
  edit(FILES_KEEP_KEY, (v) => (v.lists && typeof v.lists === "object" ? { ...v, lists: without(v.lists, its) } : v));
  edit(FILES_BIG_KEY, (v) => without(v, its));
  for (const k of [FILES_OPEN_KEY, FILES_SEEN_KEY]) edit(k, (v) => (Array.isArray(v) ? v.filter((x) => !its(x)) : v));
  const section = (k: unknown) => typeof k === "string" && (host === undefined ? k.startsWith("host:") : k === `host:${host}`);
  edit(SIDE_ORDER_KEY, (v) => (Array.isArray(v) ? v.filter((k) => !section(k)) : v));
  edit(SIDE_FOLDED_KEY, (v) => without(v, section));
  // (by the hosts' names there, not their ids: every place but this browser and Cloud is one)
  if (host === undefined) edit(FILES_RECENT_KEY, (v) => (Array.isArray(v) ? v.filter((x) => /^(browser|cloud):/.test(String(x))) : v));
  if (host === undefined) try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(UNSAVED_PREFIX)) { let p: unknown; try { p = JSON.parse(k.slice(UNSAVED_PREFIX.length))[0]; } catch {} if (at(p)) sessionStorage.removeItem(k); }
  } catch {}
}
/** What's typed in this page for the hosts' chats, which may be ahead of what's stored: the drafts by chat, and the
 *  answers by "<chat>/<question>" ("": none unsent there). */
export type Typed = { drafts: Record<string, string>; answers: Record<string, string> };
/** What a sign-out takes from here for good, to ask before it: how many hosts are forgotten, and the words written for
 *  them and not sent, each chat's draft, answer and board post one. None till it's known whose the hosts are, nor any of
 *  another account's: they aren't this person's to see. */
export function signOutTakes(typed?: Typed): { hosts: number; words: string[] } {
  if (!ownerSettled()) return { hosts: 0, words: [] };
  const read = (k: string, s: () => Storage = () => localStorage): any => { try { const v = JSON.parse(s().getItem(k) ?? "null"); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
  const list = (k: string): any[] => { const v = read(k); return Array.isArray(v) ? v : []; };
  const drafts: Record<string, unknown> = { ...read(DRAFTS_KEY), ...typed?.drafts }, chats = new Map<string, string>();
  // (each chat's words once: another page's may be in its draft already)
  const add = (id: unknown, t: unknown) => {
    if (typeof id !== "string" || typeof t !== "string" || !t.trim() || !(isNewHostChat(id) || isHostChat(id))) return;
    const had = chats.get(id);
    if (!had) chats.set(id, t); else if (!`\n\n${had}\n\n`.includes(`\n\n${t}\n\n`)) chats.set(id, `${had}\n\n${t}`);
  };
  for (const [id, t] of Object.entries(drafts)) add(id, t);
  for (const e of list(HOST_EARLY)) if (e?.of === "" || e?.of === ownerNow()) add(e?.chat, e?.text);
  // (a message with no answer yet is in its chat's draft too, but for one too long for it)
  for (const x of list(HOST_SENT)) if (x?.alone) add(x.chat, x.text);
  const answers: Record<string, unknown> = {};
  for (const [k, a] of Object.entries<any>(read(HOST_ANSWERS))) {
    const p = Array.isArray(a?.picks) ? a.picks : [], text = [p.length > 1 ? p.map((x: unknown) => `- ${x}`).join("\n") : p[0], typeof a?.text === "string" ? a.text.trim() : ""].filter(Boolean).join("\n\n");
    if (!(a?.sent?.went && a.sent.text === text)) answers[k] = text;
  }
  // (the board's: the texts, not the choices beside them)
  const board = read(BOARD_DRAFTS, () => sessionStorage), post = [board["new/title"], board["new/text"]].filter(Boolean).join("\n\n");
  const posts = Object.entries(board).filter(([k]) => !/^(new|last)\/|\/(to|until|was)$/.test(k)).map(([, t]) => t);
  return { hosts: list(HOSTS_KEY).length, words: [...chats.values(), ...Object.values({ ...answers, ...typed?.answers }), post, ...posts].filter((t): t is string => typeof t === "string" && !!t.trim()) };
}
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
  /** whose hosts these are, asked or known; still being asked; the last answer, till hosts are forgotten; the account this tab knows itself to be; the storage's owner as the page loaded */
  owner?: Promise<Whose>; asking?: boolean; whose?: Whose; me?: string; loaded?: string;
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
  links.whose = undefined;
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
  // (in each tab, after what it showed of them has gone: a file's tab going keeps its unsaved text first. Some paired
  //  since (heard late, or this tab was somebody else's till now): only this tab's own)
  let anew = false;
  try { anew = localStorage.getItem(HOSTS_KEY) !== null; } catch {}
  forgetKept(undefined, anew);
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

/** The key and the copies of the chats: true when both are known to be gone (`sure`, as for deleteDb). */
const deleteAll = async (sure = false) => (await Promise.all([deleteDb(DEVICE_DB, sure), deleteDb(HOST_CHATS_DB, sure)])).every(Boolean);

/** This tab's part at once, and the other tabs told: `id`, the account that is signed in now (none: a sign-out). */
function forgetNow(id?: string) {
  const other = id !== undefined;
  // (the records first, so whatever shows the hosts, told by dropLinks, finds none)
  try { localStorage.removeItem(HOSTS_KEY); } catch {}
  forgetKept();
  for (const k of [HOST_CHAT_LISTS, HOST_CHAT_PINS, HOST_CHAT_CHOICE, HOST_SENT, HOST_ANSWERS]) { try { localStorage.removeItem(k); } catch {} }
  try { sessionStorage.removeItem(HOST_DRAFT); sessionStorage.removeItem(BOARD_DRAFTS); } catch {}
  if (!other) {
    try { localStorage.removeItem(OWNER_KEY); } catch {}
    // (this browser's own chats' words in it stay, as their drafts do)
    let own: unknown[] = [];
    try { const v = JSON.parse(localStorage.getItem(HOST_EARLY) ?? "[]"); if (Array.isArray(v)) own = v.filter((x) => typeof x?.chat === "string" && !isNewHostChat(x.chat) && !isHostChat(x.chat)); } catch {}
    try { if (own.length) localStorage.setItem(HOST_EARLY, JSON.stringify(own)); else localStorage.removeItem(HOST_EARLY); } catch {}
  }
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
  await deleteAll();
}

/** The id of the account this browser's hosts are of, as last known. */
export const ownerNow = (): string | null => { try { return localStorage.getItem(OWNER_KEY); } catch { return null; } };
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
    if (!(await deleteAll(true))) return false;
    if (stamp() !== now) return "changed";
  }
  // (a full storage: the last one's id goes all the same, and the hosts are the first account's seen after)
  try { localStorage.removeItem(OWNER_KEY); localStorage.setItem(OWNER_KEY, id); } catch {}
  return true;
});

/** Nobody is signed in, and a host is about to be paired: with none kept, the last account's id goes first (and its key),
 *  so the new host is the next account's to sign in here. With some kept it joins them. False: not confirmed. */
export const ownerLeft = (): Promise<boolean> => inTurn(async () => {
  const was = ownerNow(), whose = links.whose;
  try { if (was === null || JSON.parse(localStorage.getItem(HOSTS_KEY) ?? "[]").length) return true; } catch {}
  forgetNow("");
  if (!(await deleteAll(true)) || ownerNow() !== was) return false;
  try { localStorage.removeItem(OWNER_KEY); } catch {}
  links.whose = whose;
  return true;
});

async function settle(read: () => Promise<Answer>, first?: Promise<Answer>): Promise<Whose> {
  // (`first` may have been asked for at any time since the page loaded)
  // (asked again in a page that knew: whose it was; also one the hosts here couldn't be made theirs yet, for a link they're asked about stays open)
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
    if (links.owner === p) { links.asking = false; links.whose = w; if (w === "unsure") links.owner = undefined; }
    return w;
  });
  return (links.owner = p);
}
/** Whose hosts these are, asked or known in this page; nothing when nobody has asked (knowOwner in ../account.ts asks). */
export const ownerKnown = (): Promise<Whose> | undefined => links.owner;
/** Whether whose they are is known, and none has been forgotten since: only then are they shown, or dialed (a new
 *  question on its way changes nothing till its answer has). */
export const ownerSettled = (): boolean => links.whose !== undefined && links.whose !== "unsure";
/** Whether the answer is still on its way. */
export const ownerAsked = (): boolean => !!links.asking;
