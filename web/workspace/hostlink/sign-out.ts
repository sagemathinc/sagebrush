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
/** The Agents page's own records, in which some of it is of the hosts: the drafts by chat (agents/page/drafts.ts), Home's
 *  tabs (home.ts), the chat list's sections (sidebar.ts), and in sessionStorage the unsaved text of files elsewhere
 *  (location-file.ts, a key each: the prefix, then the place's id and the path as JSON). */
export const DRAFTS_KEY = "sagebrush-agents-drafts-v1", HOME_TABS_KEY = "sb-home-tabs-v1", SIDE_ORDER_KEY = "sb-side-order", SIDE_FOLDED_KEY = "sb-side-folded", UNSAVED_PREFIX = "sb-location-unsaved:";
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
  edit(HOST_CHAT_PINS, (v) => without(v, (id) => host === undefined || ids.has(id) || chat(id)));
  // (at a sign-out, by what the id is: one deleted on its host from elsewhere is in no list any more)
  edit(DRAFTS_KEY, (v) => without(v, (id) => ids.has(id) || chat(id) || (host === undefined && (isNewHostChat(id) || isHostChat(id)))));
  edit(HOST_ANSWERS, (v) => without(v, (k) => host === undefined || ids.has(k.split("/")[0]) || chat(k.split("/")[0])));
  edit(HOST_SENT, (v) => (Array.isArray(v) && host !== undefined ? v.filter((x) => x?.host !== host) : []));
  // (a file's tab with text typed and not saved stays, as the text does)
  const unsaved = (place: string, path: unknown) => { try { return sessionStorage.getItem(UNSAVED_PREFIX + JSON.stringify([place, path])) !== null; } catch { return false; } };
  const at = (p: unknown) => typeof p === "string" && (host === undefined ? p.startsWith("machine:") : p === `machine:${host}`);
  edit(HOME_TABS_KEY, (v) => ({ ...v, tabs: Array.isArray(v.tabs) ? v.tabs.filter((t: any) => !at(t?.location) || (host !== undefined && unsaved(t.location, t.path))) : [] }));
  const section = (k: unknown) => typeof k === "string" && (host === undefined ? k.startsWith("host:") : k === `host:${host}`);
  edit(SIDE_ORDER_KEY, (v) => (Array.isArray(v) ? v.filter((k) => !section(k)) : v));
  edit(SIDE_FOLDED_KEY, (v) => without(v, section));
  if (host === undefined) try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(UNSAVED_PREFIX)) { let p: unknown; try { p = JSON.parse(k.slice(UNSAVED_PREFIX.length))[0]; } catch {} if (at(p)) sessionStorage.removeItem(k); }
  } catch {}
}
/** Where a sign-out tells this site's other tabs. */
export const FORGET_CHANNEL = "sagebrush-hosts-forget";
/** The localStorage key a sign-out sets for a moment, for a tab that doesn't hear the channel. */
export const FORGET_MARK = "sb-hosts-forget";
/** Dispatched on window once this tab has dropped its host links, for whatever shows the hosts. */
export const HOSTS_FORGOTTEN = "sb-hosts-forgotten";

type Links = { open: Set<() => void>; undo: (() => unknown)[]; epoch: number; listening: boolean; chan?: BroadcastChannel };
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
function dropLinks(heard = false) {
  links.epoch++;
  // (the latest write first: a key goes only once the record made with it has. A moment later, for this tab may hear of
  //  the sign-out before its own view of the storage has: a list written from the old view would bring records back)
  const undo = links.undo.splice(0).reverse();
  if (heard && undo.length) setTimeout(() => { for (const f of undo) { try { f(); } catch {} } }, 1000);
  const all = [...links.open];
  links.open.clear();
  for (const close of all) { try { close(); } catch {} }
  try { if (typeof window !== "undefined") window.dispatchEvent(new Event(HOSTS_FORGOTTEN)); } catch {}
  // (in each tab, after what it showed of them has gone: a file's tab going keeps its unsaved text first. A tab that hears
  //  it late, this browser paired anew since: only its own)
  let anew = false;
  try { anew = heard && localStorage.getItem(HOSTS_KEY) !== null; } catch {}
  forgetKept(undefined, anew);
}

function listen() {
  if (links.listening) return;
  links.listening = true;
  try {
    if (typeof BroadcastChannel !== "undefined") {
      links.chan = new BroadcastChannel(FORGET_CHANNEL);
      links.chan.onmessage = () => dropLinks(true);
      // (outside a page (Bun, Node: the tests) the channel doesn't hold the process open)
      (links.chan as any).unref?.();
    }
  } catch {}
  try {
    if (typeof window !== "undefined") {
      window.addEventListener("storage", (e) => {
        // (the mark set, or this site's whole storage cleared)
        if ((e.key === FORGET_MARK && e.newValue !== null) || e.key === null) dropLinks(true);
      });
    }
  } catch {}
}
listen();

/** Delete a database: done when it is, or in 3 s at most (a deletion queued behind another page's open can go without
 *  any event at all; only the waiting for it ends then). */
export const deleteDb = (name: string): Promise<void> => within(new Promise<void>((done) => {
  try {
    const r = indexedDB.deleteDatabase(name);
    // (blocked: another tab has it open for a moment (device-key.ts closes it after each use); the deletion goes on
    //  once it's closed, so sign-out doesn't wait for it)
    r.onsuccess = r.onerror = r.onblocked = () => done();
  } catch { done(); }
}), 3000, undefined);

/**
 * Forget every host this browser is paired with: this tab's host connections closed, the other tabs told to close
 * theirs, the host records (the pinned host keys) removed, and this browser's device key deleted. Called by sign-out
 * before the page reloads. All but the key's deletion is done as this returns its promise, which settles in a few
 * seconds at most. Never throws; safe with nothing paired, and when called again.
 */
export async function forgetHosts(): Promise<void> {
  // (the records first, so whatever shows the hosts, told by dropLinks, finds none)
  try { localStorage.removeItem(HOSTS_KEY); } catch {}
  forgetKept();
  for (const k of [HOST_CHAT_LISTS, HOST_CHAT_PINS, HOST_CHAT_CHOICE, HOST_SENT, HOST_ANSWERS]) { try { localStorage.removeItem(k); } catch {} }
  try { sessionStorage.removeItem(HOST_DRAFT); } catch {}
  dropLinks();
  // (on this tab's own channel, which doesn't hear its own message: this tab has dropped its links already)
  try { links.chan?.postMessage("forget"); } catch {}
  try { localStorage.setItem(FORGET_MARK, String(Date.now())); localStorage.removeItem(FORGET_MARK); } catch {}
  await Promise.all([deleteDb(DEVICE_DB), deleteDb(HOST_CHATS_DB)]);
}
