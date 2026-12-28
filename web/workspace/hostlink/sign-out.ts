// Signing out forgets this browser's hosts: every host record (the hosts' pinned keys, hosts.ts), this browser's
// device key (device-key.ts), this browser's copies of the hosts' chats, and every open host connection, in this tab and in this site's other tabs. The next
// person to sign in on this browser then can't reach those hosts: there's nothing to find them by, and no key they
// know. (A host still lists the old key, as signed out if it was connected and so heard of it, until it's removed there; nothing can use it.)
// - Light: no Noise code, so a page's account menu can import it without loading the host client.
// - Every connection host-client.ts opens is tracked here while it's open, so forgetHosts closes it.
// - The other tabs hear it on a BroadcastChannel (and from a mark of its own in the storage, FORGET_MARK, set and
//   taken away again: never from the records' absence, which isn't a sign-out): each drops its
//   links, and a connection still getting ready when it heard opens no socket. What it wrote in the moment between the
//   forgetting and hearing of it (a record, a new key) it takes back then (undoOnForget).
// - The site is asked to sign out after that, and till it has, it still says who is signed in, to any tab that asks, and
//   hosts can be paired. An account's id doesn't tell that sign-in from the same person's next one; what the site says
//   once it has answered does. So a sign-out begun is kept (LEAVING_KEY: since when, and whose the hosts were), and ends
//   with the first of these (settled, ownerSeen), in whichever tab, also one loaded after the first has closed:
//     the site says          what is here now (kept or paired since the sign-out began)
//     nobody is signed in    goes, all of it, whoever's: records, keys, copies, owner. (But not what was written for all
//                            their agents since, signed out: as whenever nobody is signed in, the next one is asked)
//     the same person        stays: the sign-out failed, or they are signed in again. (Asked before the sign-out's own
//                            answer it may still be under way: it stays begun, a minute at most)
//     somebody else          goes, as at any change of account; what they pair after that is theirs
//     no answer              stays, and so does the sign-out begun: the next answer says
//   When in doubt it goes: an account's id doesn't prove a new sign-in. So after a sign-out whose tab closed before its
//   answer, what the same person pairs in a new sign-in goes too, if that one ends before a page has asked who is signed
//   in a minute or more after the sign-out.
//   What an account wrote for all its agents and no host has isn't deleted by any of these: it's put away, shut, for that
//   account alone (put-away.ts, clear), unless the person says at the sign-out that it goes too.
//   It is over only once the keys are known to be gone: till then the next page starts again. What is paired after that,
//   signed out, is nobody's yet, and stays. An answer still on its way as it ends counts for nothing.
// - A sign-in that ended by itself (expired, or ended on the server) isn't a sign-out: the same person usually comes
//   back, and their hosts stay. So this browser keeps whose they are (OWNER_KEY, the account's id), and forgets them as
//   soon as the site says that somebody else is signed in (askOwner, from ../account.ts):
//   - an answer counts only if nothing has changed here since it was asked for (a sign-out, another tab's answer):
//     else the site is asked again, so a late one never undoes a newer one;
//   - one tab at a time (a lock) goes from one owner to the next, and the new one is written only when the old key is
//     really gone; a page closed before that, or a deletion that isn't confirmed, starts over;
//   - a tab hears whose turn it is now: that person's own pairing there goes on, anybody else's is dropped.
// - A tab's own storage says whose it is as well (TAB_KEY), for a tab that was elsewhere when the account changed.
// - Nothing paired: the same steps, each doing nothing. Twice: the same.

import { within } from "../../board/idb-open";
import { notAway, putAway } from "./put-away";
import { accountsSeen, doubted, signedInHere } from "../signed-in";

/** The host records' localStorage key (hosts.ts). */
export const HOSTS_KEY = "sb-hosts-v1";
/** The device key's IndexedDB database (device-key.ts). */
export const DEVICE_DB = "sagebrush-host-device-v1";
/** What this browser kept of the hosts' chats to show them at once (chat-cache.ts): copies of them, in IndexedDB, and
 *  the Agents page's lists, pins and last choices (agents/page/host-agents.ts), and the new chats not made on their hosts
 *  yet: the tab's own in sessionStorage (HOST_DRAFT), and every tab's here (HOST_NEW), each with the page that has it, so
 *  one with words in it is still there once its tab is closed. The chats themselves are on the hosts. */
export const HOST_CHATS_DB = "sagebrush-host-chats-v1";
/** The hosts' files this browser read lately, kept in it to show them at once (../file-cache.ts). */
export const HOST_FILES_DB = "sagebrush-place-files-v1";
/** This browser's copy of what all the person's agents share (agents/global/db.ts), and the chats in which the person
 *  turned that off (agents/page/global.ts). */
export const GLOBAL_DB = "sagebrush-global-v1", CHAT_MEMORY_OFF = "sb-chat-memory-off-v1";
export const HOST_CHAT_LISTS = "sb-host-chat-lists-v1", HOST_CHAT_PINS = "sb-host-chat-pins-v1", HOST_CHAT_CHOICE = "sb-host-chat-choice-v1", HOST_DRAFT = "sb-host-draft-v1", HOST_NEW = "sb-host-new-v1";
/** What each host's agents run on, as it last said (its models, and what runs when none is chosen). */
export const HOST_MODELS = "sb-host-models-v1";
/** What opens the copies of the hosts' folders saved in Cloud (copy-access.ts), sealed. */
export const HOST_COPIES_DB = "sagebrush-host-copies-v1";
/** The messages to the hosts' chats that got no answer before their page went, with their ids (host-agents.ts). */
export const HOST_SENT = "sb-host-sent-v1";
/** What was marked in the hosts' chats just before a page went: stars, unread marks, the view (agents/page/host-reader.ts). */
export const HOST_READER = "sb-host-reader-v1";
/** What's written for the agents' questions there and not sent, by chat and question ("<chat>/<question>";
 *  agents/page/questions.ts). */
export const HOST_ANSWERS = "sb-host-answers-v1";
/** What's written for the computers' message boards and not posted, in the tab's storage, by computer and thread
 *  ("<host>/<thread>"; agents/board/view.ts). */
export const BOARD_DRAFTS = "sb-host-board-drafts-v1";
/** Where the person was reading in each chat, in the tab's storage: a list of [chat, place] (agents/page/read-place.ts). */
export const READ_PLACES = "sb-read-places-v1";
/** File in front by chat, in this tab (agents/page/pane-tab.ts). */
export const PANE_TAB = "sb-pane-tab-v1";
/** The terminals of this tab's own on the computers, in the tab's storage: a list of {host, id, name, what}
 *  (agents/page/host-term.ts). */
export const HOST_TERMS = "sb-host-terms-v1";
/** (this tab's) the host's chat and its file that were shown as nobody was signed in any more: page/host-agents.ts */
export const HOST_AT = "sb-host-at-v1";
/** (the same of this browser's own chats, each store's: page/chats-at.ts) */
export const CHATS_AT = "sagebrush-agents-chats-at";
/** What's typed for the computers' notes and not saved, in the tab's storage: "<host>/<note>", or "new <host>" for a new
 *  one (agents/memory/view.ts). */
export const NOTE_DRAFTS = "sb-host-note-drafts-v1";
/** What's typed in a host's chat before the site has said who is signed in (agents/page/drafts.ts): a list of {chat, page,
 *  of, at, text}, `of` the account this browser's hosts were of then ("" for none). Only that account gets them back;
 *  they outlast another one's signing in, and go at a sign-out. Also what's typed in a chat, of a host or of this
 *  browser (`of` ""), whose draft another tab wrote meanwhile: beside it, until that page is closed. */
export const HOST_EARLY = "sb-host-early-v1";
/** What each host's own window last showed (agents/page/host-facts.ts), by host: who its sign-ins are of (an email, a
 *  plan), the browsers it's paired with, its version. */
export const HOST_FACTS = "sb-host-facts-v1";
/** Which kernel on a host each of its notebooks had here (agents/page/host-kernel.ts), by the place and the path. */
export const HOST_KERNELS = "sb-host-kernels-v1";
/** The files moved whose other traces here haven't all followed yet (agents/moves.ts): a list, each with where it was and is. */
export const FILES_MOVED = "sb-files-moved-v1";
/** Dispatched on window when the person moves a section of the chat list. */
export const HOSTS_ARRANGED = "sb-hosts-arranged";
/** The Agents page's own records, in which some of it is of the hosts: the drafts by chat (agents/page/drafts.ts), Home's
 *  tabs (home.ts), the chat list's sections (sidebar.ts), and in sessionStorage the unsaved text of files elsewhere
 *  (location-file.ts, a key each: the prefix, then the place's id and the path as JSON). FILE_KEPT_PREFIX: the same of the
 *  hosts' files in localStorage, for after the tab is closed (kept-files.ts; the draft's id third in the JSON). */
export const DRAFTS_KEY = "sagebrush-agents-drafts-v1", HOME_TABS_KEY = "sb-home-tabs-v1", SIDE_ORDER_KEY = "sb-side-order", SIDE_FOLDED_KEY = "sb-side-folded", UNSAVED_PREFIX = "sb-location-unsaved:", FILE_KEPT_PREFIX = "sb-host-file-kept:";
/** The Files tree's own (files-tree.ts): the listings last seen, the folders open, the places seen, the large folders,
 *  and the addresses of the files opened last. */
export const FILES_KEEP_KEY = "sb-files-v1", FILES_OPEN_KEY = "sb-files-open-v1", FILES_SEEN_KEY = "sb-files-seen-v1", FILES_BIG_KEY = "sb-files-big-v1", FILES_RECENT_KEY = "sb-files-recent-v1";
/** …and in the tab's storage, where its list was scrolled to: {key, dy}, the row at its top. */
export const FILES_AT_KEY = "sb-files-at-v1";
/** The Agents page as it was last shown, for its first paint (agents/first-paint.js, page/first-paint.ts): goes whole. */
export const FIRST_PAINT_KEY = "sb-first-paint-v1";
/** A new chat for a host, not made there yet: its id. */
export const newHostChat = () => `host-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
export const isNewHostChat = (id: string) => id.startsWith("host-");
/** A chat a host has made: its id (this browser's own chats' are shorter). */
export const isHostChat = (id: string) => /^[a-z2-7]{16}$/.test(id);

const local = () => localStorage;
type Edit = (k: string, f: (v: any) => any, s?: () => Storage) => void;
/** One of this browser's records changed by `f`, if it's there. `tab`: only one of this tab's own. */
const editor = (tab: boolean): Edit => (k, f, s = local) => {
  if (tab && s === local) return;
  try {
    const was = s().getItem(k), v = was === null ? null : JSON.parse(was);
    if (!v || typeof v !== "object") return;
    const now = JSON.stringify(f(v));
    if (now !== was) s().setItem(k, now);
  } catch {}
};
const without = (v: any, gone: (k: string) => boolean) => Object.fromEntries(Object.entries(v).filter(([k]) => !gone(k)));
/** What the Files panel saw and has open of a host's (every host's), in those records. */
function forgetFiles(host: string | undefined, edit: Edit) {
  const at = (p: unknown) => typeof p === "string" && (host === undefined ? p.startsWith("machine:") : p === `machine:${host}`);
  const its = (k: unknown) => typeof k === "string" && at(k.split("\u0000")[0]);
  // A host file may also be open in a chat of this browser.
  edit(PANE_TAB, (v) => without(v, (id) => typeof v[id] === "string" && v[id].startsWith(host === undefined ? "loc:machine:" : `loc:machine:${host}:`)), () => sessionStorage);
  edit(FILES_KEEP_KEY, (v) => (v.lists && typeof v.lists === "object" ? { ...v, lists: without(v.lists, its) } : v));
  edit(FILES_BIG_KEY, (v) => without(v, its));
  edit(HOST_KERNELS, (v) => without(v, its));
  edit(FILES_AT_KEY, (v) => (its(v.key) ? {} : v), () => sessionStorage);
  // (at a sign-out the kept versions of what was moved are still to follow it: those stay, for the account that made them)
  edit(FILES_MOVED, (v) => (Array.isArray(v) ? v.flatMap((x) => (!at(x?.from?.place) && !at(x?.to?.place) ? [x] : host === undefined && Array.isArray(x.left) && x.left.includes("histories") ? [{ ...x, left: ["histories"] }] : [])) : v));
  for (const k of [FILES_OPEN_KEY, FILES_SEEN_KEY]) edit(k, (v) => (Array.isArray(v) ? v.filter((x) => !its(x)) : v));
}
/** What this browser saw of a host and only shows again: its sign-ins and models, the names of its files. For one that let
 *  this browser go (agents/page/host-live.ts); what the person typed isn't touched. */
export function forgetSeen(host: string) {
  const edit = editor(false);
  for (const k of [HOST_FACTS, HOST_MODELS]) edit(k, (v) => without(v, (h) => h === host));
  forgetFiles(host, edit);
}

/** Take out of this browser's records what's of a host's chats and files: `host`'s when it's forgotten (text typed in its
 *  files and not saved stays in its tab: only here is it still), every host's at a sign-out, that text too. `tab`: only what's this tab's own. `chat`: more chats that are the host's, by
 *  their ids, whose drafts go. */
export function forgetKept(host?: string, tab = false, chat: (id: string) => boolean = () => false): void {
  // (each account's own: agent-chat/chat-space.ts)
  const each = (key: string) => { try { return Object.keys(localStorage).filter((k) => k === key || k.startsWith(`${key}@`)); } catch { return []; } };
  for (const k of each(FIRST_PAINT_KEY)) try { localStorage.removeItem(k); } catch {}
  const edit = editor(tab);
  const ids = new Set<string>();
  edit(HOST_CHAT_LISTS, (v) => {
    for (const [h, l] of Object.entries(v)) if ((host === undefined || h === host) && Array.isArray(l)) for (const c of l) if (typeof c?.id === "string") ids.add(c.id);
    return without(v, (h) => host === undefined || h === host);
  });
  for (const k of [HOST_CHAT_CHOICE, HOST_FACTS, HOST_MODELS]) edit(k, (v) => without(v, (h) => host === undefined || h === host));
  const fresh = (v: any) => { const l = Array.isArray(v) ? v : []; for (const d of l) if (d?.host === host && typeof d?.id === "string") ids.add(d.id); return host === undefined ? [] : l.filter((d) => d?.host !== host); };
  edit(HOST_DRAFT, fresh, () => sessionStorage);
  edit(HOST_NEW, fresh);
  edit(BOARD_DRAFTS, (v) => { const its = v["new/host"] === host; return without(v, (k) => host === undefined || k.split("/")[0] === host || (its && k.startsWith("new/")) || (k === "last/host" && v[k] === host)); }, () => sessionStorage);
  edit(HOST_TERMS, (v) => (Array.isArray(v) && host !== undefined ? v.filter((x) => x?.host !== host) : []), () => sessionStorage);
  edit(NOTE_DRAFTS, (v) => without(v, (k) => host === undefined || k === `new ${host}` || k.startsWith(`${host}/`)), () => sessionStorage);
  edit(HOST_CHAT_PINS, (v) => without(v, (id) => host === undefined || ids.has(id) || chat(id)));
  edit(PANE_TAB, (v) => without(v, (id) => ids.has(id) || chat(id) || (host === undefined && (isNewHostChat(id) || isHostChat(id)))), () => sessionStorage);
  edit(READ_PLACES, (v) => (Array.isArray(v) ? v.filter((x) => typeof x?.[0] === "string" && !(ids.has(x[0]) || chat(x[0]) || (host === undefined && (isNewHostChat(x[0]) || isHostChat(x[0]))))) : []), () => sessionStorage);
  // (at a sign-out, by what the id is: one deleted on its host from elsewhere is in no list any more)
  edit(DRAFTS_KEY, (v) => without(v, (id) => ids.has(id) || chat(id) || (host === undefined && (isNewHostChat(id) || isHostChat(id)))));
  edit(HOST_ANSWERS, (v) => without(v, (k) => host === undefined || ids.has(k.split("/")[0]) || chat(k.split("/")[0])));
  if (host !== undefined) edit(HOST_EARLY, (v) => (Array.isArray(v) ? v.filter((x) => !ids.has(x?.chat) && !chat(x?.chat)) : []));
  for (const k of [HOST_SENT, HOST_READER]) edit(k, (v) => (Array.isArray(v) && host !== undefined ? v.filter((x) => x?.host !== host) : []));
  // (a file's tab with text typed and not saved stays, as the text does)
  const unsaved = (place: string, path: unknown) => { try { const k = UNSAVED_PREFIX + JSON.stringify([place, path]); return Object.keys(sessionStorage).some((x) => x === k || x.startsWith(`${k.slice(0, -1)},`)); } catch { return false; } };
  const at = (p: unknown) => typeof p === "string" && (host === undefined ? p.startsWith("machine:") : p === `machine:${host}`);
  edit(HOME_TABS_KEY, (v) => {
    const tabs = Array.isArray(v.tabs) ? v.tabs.filter((t: any) => !at(t?.location) || (host !== undefined && unsaved(t.location, t.path))) : [];
    return { ...v, tabs, ...(tabs.some((t: any) => t?.id === v.open) ? {} : { open: null }) };
  });
  forgetFiles(host, edit);
  const section = (k: unknown) => typeof k === "string" && (host === undefined ? k.startsWith("host:") : k === `host:${host}`);
  edit(SIDE_ORDER_KEY, (v) => (Array.isArray(v) ? v.filter((k) => !section(k)) : v));
  edit(SIDE_FOLDED_KEY, (v) => without(v, section));
  // (by the hosts' names there, not their ids: every place but this browser and Cloud is one)
  if (host === undefined) edit(FILES_RECENT_KEY, (v) => (Array.isArray(v) ? v.filter((x) => /^(browser|cloud):/.test(String(x))) : v));
  // (…but what's kept of such text for after its tab is closed goes with a host forgotten too)
  if (!tab) try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(FILE_KEPT_PREFIX)) { let p: unknown, from: unknown; try { p = JSON.parse(k.slice(FILE_KEPT_PREFIX.length))[0]; from = JSON.parse(localStorage.getItem(k)!).from; } catch {} if (at(p) || at(from)) localStorage.removeItem(k); }
  } catch {}
  if (host === undefined) try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(UNSAVED_PREFIX)) { let p: unknown, from: unknown; try { p = JSON.parse(k.slice(UNSAVED_PREFIX.length))[0]; from = JSON.parse(sessionStorage.getItem(k)!).from; } catch {} if (at(p) || at(from)) sessionStorage.removeItem(k); }
  } catch {}
}
/** Where a sign-out tells this site's other tabs. */
export const FORGET_CHANNEL = "sagebrush-hosts-forget";
/** The localStorage key a sign-out sets for a moment, for a tab that doesn't hear the channel. */
export const FORGET_MARK = "sb-hosts-forget";
/** The localStorage key with the id of the account these hosts are of: the last one seen signed in here. */
export const OWNER_KEY = "sb-hosts-owner";
/** The localStorage key of a sign-out that has begun and isn't known to be over: {at, of, copy, gone, erase}, when, the account
 *  these hosts were of ("" if not known), and the global copy is of (copyIs), that what it deletes is known to be gone, and that the person wants what only this
 *  browser has deleted too. */
export const LEAVING_KEY = "sb-hosts-leaving", LEAVING_MS = 60_000;
type Leaving = { at: number; of: string; copy?: string; gone?: true; erase?: true };
/** Set as an account is first seen signed in here with none known before: what the global copy (GLOBAL_DB) has from this
 *  browser was written while nobody was signed in. Whose it is the person says first (agents/page/global-whose.ts); until
 *  then it's given to no host and no agent, and only their answer deletes it (signed out before that, the next one is
 *  asked). Or OF and an account's id: what that account wrote and no host had, as a host was paired once its sign-in had run
 *  out (ownerLeft), or while it's being put away. It's shut for everybody but that account, and put away as another signs in. */
export const COPY_WHOSE = "sb-global-whose", COPY_ASK = "sb-global-ask";
/** that an agent in this page is given the person's decisions: said once (agents/page/global.ts) */
export const COPY_TOLD = "sb-global-told";
export const copyWaits = (): boolean => { if (links.unmarked?.waits) return true; try { return localStorage.getItem(COPY_WHOSE) !== null; } catch { return false; } };
const OF = "of:";
/** The account that what waits is known to be of; null: nobody's yet (or nothing waits). */
export const copyOf = (): string | null => { try { const m = localStorage.getItem(COPY_WHOSE); return m?.startsWith(OF) ? m.slice(OF.length) : null; } catch { return null; } };
/** They have answered (or there was nothing to ask about). */
export const copySettled = () => { if (links.unmarked) links.unmarked.waits = false; try { localStorage.removeItem(COPY_WHOSE); } catch {} };

/** Dispatched on window once this tab has dropped its host links, for whatever shows the hosts. Its detail is "other"
 *  when that was because another account is signed in here now (ownerSeen); "taken over" when that is so too, and this tab
 *  was somebody else's till now, so what they had open goes as at a sign-out; else "signed out". */
export const HOSTS_FORGOTTEN = "sb-hosts-forgotten";

/** Whose this browser's hosts are, once asked: the signed-in account's ("in"); nobody is signed in ("out") or the site
 *  gave no answer ("none"), so they stay; "unsure": they couldn't be settled, so nothing is shown or paired. */
export type Whose = "in" | "out" | "none" | "unsure";
/** The site's answer about who is signed in (../account.ts). */
export type Answer = { state: "none" | "out" } | { state: "in"; id: string };
type Links = { open: Set<() => void>; undo: (() => unknown)[]; undoNow: (() => unknown)[]; epoch: number; listening: boolean; chan?: BroadcastChannel;
  /** whose hosts these are, asked or known; still being asked; the last answer, till hosts are forgotten; the account this tab knows itself to be; the storage's owner as the page loaded */
  owner?: Promise<Whose>; asking?: boolean; whose?: Whose; me?: string; loaded?: string;
  /** who the site last said is signed in, also while the hosts here can't be made theirs yet (the old key's deletion) */
  said?: string;
  /** the account another tab said is signed in, while this one was asking the site */
  named?: string;
  /** the last words of other tabs' that were heard (each comes twice, by the channel and by the storage) */
  words: string[];
  /** how many sign-outs are known to be over (settled, signedOut) */
  outs: number;
  /** how many times this page was left */
  left?: number;
  /** who this tab last kept as the hosts' owner, or found kept, and when */
  kept?: { id: string; at: number };
  /** the mark COPY_WHOSE couldn't be written (a full storage), for the account `id`: it holds in this page till they answer */
  unmarked?: { id: string; waits: boolean } };
// (one set per page: a chunk with its own copy of this module shares it, by this key)
const KEY = Symbol.for("sagebrush.hostLinks");
const g = globalThis as any;
const links: Links = (g[KEY] ??= { open: new Set(), undo: [], undoNow: [], epoch: 0, listening: false, words: [], outs: 0 });

/** Track an open (or opening) host connection: `close` ends it. Returns the untrack, for when it ends by itself. */
export function trackLink(close: () => void): () => void {
  links.open.add(close);
  return () => { links.open.delete(close); };
}

/** This tab wrote a host record, or made a device key: `undo` takes back that write, and no other, when another tab's
 *  sign-out is heard, for the write may have come after that tab forgot everything. (A tab that was asleep hears it
 *  late, when this browser may have paired anew: what's been kept since stays.) A moment later, as it may look at this
 *  tab's view of the storage; `now`: it doesn't, so at once. */
export function undoOnForget(undo: () => unknown, now = false): void { (now ? links.undoNow : links.undo).push(undo); }

/** Bumped by every forget: a connection still getting ready (no socket yet, so not tracked) opens none, and a pairing
 *  under way keeps nothing. */
export const linkEpoch = (): number => links.epoch;

/** Close every host connection in this tab: its own sign-out, or (`heard`) another tab's, when this tab's own late
 *  writes are taken back too. */
function dropLinks(heard = false, why: "signed out" | "taken over" | "other" = "signed out") {
  links.epoch++;
  links.whose = undefined;
  // (what this tab knew of who is signed in may be over: asked again at the next use)
  if (why !== "other") { links.me = links.said = undefined; if (!links.asking) links.owner = undefined; }
  // (the latest write first: a key goes only once the record made with it has. A moment later, for this tab may hear of
  //  the sign-out before its own view of the storage has: a list written from the old view would bring records back)
  const undo = links.undo.splice(0).reverse(), now = links.undoNow.splice(0);
  if (heard) for (const f of now) { try { f(); } catch {} }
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
  setTabOf("");
}

/** Another tab forgot the hosts, and says why in `word` (forgetNow): a sign-out, or an account that is signed in now. */
function heard(word: unknown) {
  if (/^(other|forget|out) /.test(String(word))) { if (links.words.includes(String(word))) return; links.words = [...links.words.slice(-7), String(word)]; }
  const done = /^out (\d+) (\S+) (.*)$/s.exec(String(word));
  if (done) return signedOut(done[3], Number(done[1]), parseInt(done[2]));
  const id = /^other \S+ (.*)$/s.exec(String(word))?.[1];
  // (this tab's own account, and this tab already knows it: what's here is that person's)
  if (id && id === links.me) return;
  if (id && links.asking) links.named = id;
  // (nobody's in particular (ownerLeft), or still being asked: the answer says whose this tab is; or it's who the site
  //  told this tab too, so a link they're asked about here is their own. Else it's somebody else's, left open)
  dropLinks(true, id === undefined ? "signed out" : id === "" || links.asking || id === links.said ? "other" : "taken over");
}

/** Another tab says that the sign-out begun at `from` is over: nobody is signed in. An answer on its way here is asked for
 *  again (stamp), and what this tab kept of `id` since, just after that tab forgot everything, is taken back. (Not when
 *  that was said a while ago, to a tab that was asleep: the owner here may be a newer sign-in's.) */
function signedOut(id: string, from: number, when: number) {
  links.outs++;
  if (links.kept?.id !== id || links.kept.at < from) return;
  links.kept = undefined;
  if (Date.now() - when > 5000) return dropLinks(true);
  if (ownerNow() !== id) return;
  try { localStorage.removeItem(OWNER_KEY); } catch {}
  dropLinks(true);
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

/** Whether something the person or this page's agents wrote for all their agents (agents/global/db.ts) is in this browser
 *  only, as no host has it. Null: that can't be told, as the browser doesn't answer in 3 s
 *  or can't read what it has; then the person is asked too. (Not that a host works with the others: this page said that by
 *  itself, and says it again.) */
export const onlyHere = (): Promise<boolean | null> => anyKept(only);
const only = (x: Copied): boolean => !x.from && !x.there && !x.rec?.data?.linked;
/** Whether this browser has any of what all the person's agents share (which hosts work together isn't that). Null: as above. */
export const copyKept = (): Promise<boolean | null> => anyKept((x) => x.rec?.kind !== "host");
/** Made without its tables, as a page before this one could leave it: it holds nothing, and nothing can be kept in it. */
const hollow = (db: IDBDatabase): boolean => !db.objectStoreNames.contains("records");
type Copied = { id: string; from?: unknown; there?: unknown; rec?: { kind?: unknown; data?: { linked?: unknown } } };
/** The copy's records, gone through a lot at a time (a full one is 20,000): `lot` is given each, and whether it's the first, and
 *  says whether to go on. To change them, each lot is a transaction of its own, so nobody waits long for theirs, and what's
 *  done stays done where the rest isn't. "none": there is no copy. "stopped": the browser gave no answer for 3 s, or can't
 *  read it, or the page's `turn` (inTurn) is over: the lot begun is taken back, and nothing is changed later, when another
 *  page may have kept something new. */
const LOT = 500;
const through = (mode: "readonly" | "readwrite", lot: (l: Copied[], t: IDBTransaction, first: boolean) => boolean, turn?: AbortSignal) => new Promise<"done" | "none" | "stopped">((done) => {
  let db: IDBDatabase | null = null, t: IDBTransaction | null = null, over = false, timer: ReturnType<typeof setTimeout> | undefined;
  const end = (x: "done" | "none" | "stopped") => { over = true; clearTimeout(timer); turn?.removeEventListener("abort", stop); db?.close(); done(x); };
  // (a lot that the browser is already writing can't be taken back; whatever anybody keeps after it is written after it)
  const stop = () => { if (over) return; try { t?.abort(); } catch {} end("stopped"); };
  const moves = () => { clearTimeout(timer); timer = setTimeout(stop, 3000); };
  if (turn?.aborted) return end("stopped");
  turn?.addEventListener("abort", stop);
  moves();
  const next = (after?: string) => {
    if (over) return;
    moves();
    try {
      if (!t || mode === "readwrite") { t = db!.transaction(mode === "readonly" ? "records" : ["records", "meta"], mode); t.onabort = t.onerror = () => end("stopped"); }
      const its = t, q = its.objectStore("records").getAll(after === undefined ? null : IDBKeyRange.lowerBound(after, true), LOT);
      q.onerror = stop;
      q.onsuccess = () => {
        if (over) return;
        moves();
        const l = q.result as Copied[], more = lot(l, its, after === undefined) && l.length === LOT, go = () => (more ? next(l.at(-1)!.id) : end("done"));
        // (only looked at: all in one transaction, so nothing kept meanwhile is missed)
        if (mode === "readwrite") its.oncomplete = go; else go();
      };
    } catch { stop(); }
  };
  try {
    const r = indexedDB.open(GLOBAL_DB);
    let none = false;
    // (there is none, or another tab has deleted it: not made for this, which would leave one that can hold nothing)
    r.onupgradeneeded = () => { none = true; r.transaction!.abort(); };
    r.onerror = () => end(none ? "none" : "stopped");
    r.onsuccess = () => {
      db = r.result;
      if (over) return db.close();
      if (!hollow(db)) return next();
      if (mode === "readonly") return end("none");
      // (deleted, so that it's made whole at its next use; asked for before it's let go of, so ahead of whoever asks later)
      const gone = deleteDb(GLOBAL_DB, true); db.close(); void gone.then((x) => end(x ? "none" : "stopped"));
    };
    // (a browser with no storage at all: nothing was ever kept in it)
  } catch { end("none"); }
});
/** Whether the copy has one like that; null: that can't be told. */
const anyKept = async (is: (x: Copied) => unknown): Promise<boolean | null> => { let any = false; const how = await through("readonly", (l) => !(any = l.some(is))); return any || (how === "stopped" ? null : false); };
/** Of the global records only what no host has stays in this browser (as in onlyHere): true when that's done; what isn't, the next
 *  time goes on with. With them goes what this browser's chats were told of the board. */
const keepOnlyHere = async (turn?: AbortSignal, still = () => true): Promise<boolean> => (await through("readwrite", (l, t, first) => {
  if (!still()) return false;
  if (first) t.objectStore("meta").delete("told");
  for (const x of l) if (!only(x)) t.objectStore("records").delete(x.id);
  return true;
}, turn)) !== "stopped";

/** In the copy's meta: the account that had been here last (its hash; "" none ever) as it was made with nobody signed in. */
export const BEGUN = "begun";
export const begunNow = (): string | null => (ownerNow() === null && !signedInHere() ? accountsSeen().who : null);
/** Whether a sign-out here is still ending. */
export const leavingHere = (): boolean => leaving() !== null;
/** Whose what the copy of the global records has is, by what's kept here: an account's id, or "" nobody's yet (written signed
 *  out, and not asked about, or not answered). */
function copyIs(): string {
  const of = copyOf(), p = leaving();
  if (of !== null) return of;
  return copyWaits() ? "" : ownerNow() ?? (p && !p.gone ? p.copy ?? p.of : "");
}
/** What was put aside in the copy's own database (`emptied`), under this name, till it's put away in its own (put-away.ts). */
const ASIDE = "aside";
type Aside = { of: string; put: string; rows: Copied[] };
/** One transaction of the copy's database, given its two stores. As `through`: "none", "stopped"; else done, on the disk. A
 *  `drop` called in it deletes the database, asked for ahead of whoever opens it later. */
const inCopy = (run: (records: IDBObjectStore, meta: IDBObjectStore, drop: () => void) => void, turn?: AbortSignal) => new Promise<"done" | "none" | "stopped">((done) => {
  let db: IDBDatabase | null = null, t: IDBTransaction | null = null, over = false;
  const end = (x: "done" | "none" | "stopped") => { over = true; clearTimeout(timer); turn?.removeEventListener("abort", stop); db?.close(); done(x); };
  const stop = () => { if (over) return; try { t?.abort(); } catch {} end("stopped"); };
  const timer = setTimeout(stop, 6000);
  if (turn?.aborted) return end("stopped");
  turn?.addEventListener("abort", stop);
  try {
    const r = indexedDB.open(GLOBAL_DB);
    let none = false;
    r.onupgradeneeded = () => { none = true; r.transaction!.abort(); };
    r.onerror = () => end(none ? "none" : "stopped");
    r.onsuccess = () => {
      db = r.result;
      if (over) return db.close();
      const drop = () => void deleteDb(GLOBAL_DB, true);
      if (hollow(db)) { drop(); return end("none"); }
      try {
        t = db.transaction(["records", "meta"], "readwrite", { durability: "strict" });
        t.oncomplete = () => end("done"); t.onabort = t.onerror = () => end("stopped");
        run(t.objectStore("records"), t.objectStore("meta"), drop);
      } catch { stop(); }
    };
  } catch { end("none"); }
});
/** The copy is emptied, in one transaction, but for what only this browser has of it: that is put aside for the account
 *  `of`, out of everybody's sight, and then put away. (`erase`: it goes too; `went`: the times put aside before that went with it.) `still`: whether that's to be done yet, asked in
 *  the transaction: what somebody writes once another page has done it is theirs, and stays. True once it is so. */
async function emptied(of: string, still: () => boolean, turn?: AbortSignal, erase = false, went: string[] = []): Promise<boolean> {
  const how = await inCopy((records, meta, drop) => {
    const a = meta.get(ASIDE), l = records.getAll();
    l.onsuccess = () => {
      if (!still()) return;
      const rows = erase ? [] : (l.result as Copied[]).filter(only), was = ((a.result ?? []) as Aside[]).filter((x) => !erase || x.of !== of);
      const all = rows.length ? [...was, { of, put: crypto.randomUUID(), rows }] : was;
      if (erase) for (const x of (a.result ?? []) as Aside[]) if (x.of === of) went.push(x.put);
      records.clear(); meta.clear();
      if (all.length) meta.put(all, ASIDE); else drop();
    };
  }, turn);
  if (how === "stopped") return false;
  // (it's aside: where that can't be put away now, it is the next time anybody looks)
  if (how === "done") await asideAway(turn);
  return true;
}
/** What is aside is put away: there first, then it's not here. Again and again is the same. False: not now. */
export async function asideAway(turn?: AbortSignal): Promise<boolean> {
  let l: Aside[] = [];
  if ((await inCopy((_, meta) => { const a = meta.get(ASIDE); a.onsuccess = () => { l = (a.result ?? []) as Aside[]; }; }, turn)) === "stopped") return false;
  if (!l.length) return true;
  for (const x of l) if (!(await putAway(x.of, x.rows, x.put, turn))) return false;
  const there = new Set(l.map((x) => x.put));
  return (await inCopy((records, meta, drop) => {
    const a = meta.get(ASIDE), keys = meta.getAllKeys(), n = records.count();
    n.onsuccess = () => {
      const left = ((a.result ?? []) as Aside[]).filter((x) => !there.has(x.put));
      if (left.length) return void meta.put(left, ASIDE);
      meta.delete(ASIDE);
      // (nobody has used it since)
      if (!n.result && keys.result.every((k) => k === ASIDE)) drop();
    };
  }, turn)) !== "stopped";
}
/** These records are nobody's again: out of the copy, put away as nobody's, for the next time nobody is signed in here. A
 *  note or a thread stays as a whole where a host has some of it (`stay`), or where there is anything newer in it (`since`):
 *  that was written signed in, and is the account's. How many of each; null: it couldn't be done. */
export async function nobodysAgain(ids: string[], still: () => boolean): Promise<{ went: number; stay: number; since: number } | null> {
  const all = new Set(ids), n = { went: 0, stay: 0, since: 0 };
  let ok = false;
  const how = await inCopy((records, meta) => {
    const a = meta.get(ASIDE), l = records.getAll();
    l.onsuccess = () => {
      if (!still()) return;
      ok = true;
      const about = new Map<string, Copied[]>(), rows: Copied[] = [];
      for (const x of l.result as (Copied & { rec?: { of?: string; kind?: string } })[]) {
        // (what was opened is no thing that grows: each such record by itself)
        const k = x.rec?.kind === "seen" ? x.id : String(x.rec?.of);
        about.set(k, [...(about.get(k) ?? []), x]);
      }
      for (const its of about.values()) {
        const those = its.filter((x) => all.has(x.id));
        if (!those.length) continue;
        if (those.length < its.length) n.since++; else if (!its.every(only)) n.stay++; else { n.went++; rows.push(...its); }
      }
      for (const x of rows) records.delete(x.id);
      if (rows.length) meta.put([...((a.result ?? []) as Aside[]), { of: "", put: crypto.randomUUID(), rows }], ASIDE);
    };
  });
  if (how !== "done" || !ok) return null;
  await asideAway();
  return n;
}
/** They said to delete it. True when it's known to be gone. */
export const dropCopy = () => emptied(copyOf() ?? "", () => true, undefined, true);
/** The keys, the copies of the chats, of the hosts' files, and what opens the folders saved in Cloud: true when all are known
 *  to be gone (`sure`, as for deleteDb). */
const deleteKeys = async (sure = false) => (await Promise.all([DEVICE_DB, HOST_CHATS_DB, HOST_FILES_DB, HOST_COPIES_DB].map((n) => deleteDb(n, sure)))).every(Boolean);
/** …and the copy of the global records, but for what only this browser has of it: `whose` it is (copyIs, asked before anything
 *  goes), and it's put away for that account; nobody's stays where it is, and the next one to sign in is asked. `erase`: that
 *  goes too. `still`: as in `emptied`. True when all of that is so. */
async function clear(whose: string, still: () => boolean, sure = false, erase = false, turn?: AbortSignal): Promise<boolean> {
  const rest = deleteKeys(sure), went: string[] = [];
  const gone = whose || erase ? await emptied(whose, still, turn, erase, went) : await keepOnlyHere(turn, still);
  const was = !erase || !whose || await notAway(whose, undefined, still, went);
  if (gone && whose && copyOf() === whose) copySettled();
  return (await rest) && was && gone;
}

/** This tab's part at once, and the other tabs told: `id`, the account that is signed in now (none: a sign-out; "":
 *  nobody, for what is about to be paired here, which goes on). */
function forgetNow(id?: string) {
  const other = id !== undefined, out = !id && (!other || !!leaving());
  // (the records first, so whatever shows the hosts, told by dropLinks, finds none)
  try { localStorage.removeItem(HOSTS_KEY); } catch {}
  forgetKept();
  for (const k of [HOST_CHAT_LISTS, HOST_CHAT_PINS, HOST_CHAT_CHOICE, HOST_NEW, HOST_SENT, HOST_READER, HOST_ANSWERS, HOST_MODELS]) { try { localStorage.removeItem(k); } catch {} }
  try { sessionStorage.removeItem(HOST_DRAFT); sessionStorage.removeItem(BOARD_DRAFTS); sessionStorage.removeItem(HOST_TERMS); sessionStorage.removeItem(HOST_AT); sessionStorage.removeItem(NOTE_DRAFTS); for (const k of Object.keys(sessionStorage)) if (k.startsWith(CHATS_AT)) sessionStorage.removeItem(k); } catch {}
  if (out) {
    try { localStorage.removeItem(OWNER_KEY); } catch {}
    copySettled(); links.unmarked = undefined;
    try { localStorage.removeItem(COPY_TOLD); } catch {}
    // (this browser's own chats' words in it stay, as their drafts do; those for a chat that wasn't made yet, a host's
    //  maybe, go)
    let own: unknown[] = [];
    try { const v = JSON.parse(localStorage.getItem(HOST_EARLY) ?? "[]"); if (Array.isArray(v)) own = v.filter((x) => typeof x?.chat === "string" && !!x.chat && !isNewHostChat(x.chat) && !isHostChat(x.chat)); } catch {}
    try { if (own.length) localStorage.setItem(HOST_EARLY, JSON.stringify(own)); else localStorage.removeItem(HOST_EARLY); } catch {}
  }
  dropLinks(false, other ? "other" : "signed out");
  const when = `${Date.now()}-${Math.random()}`;
  tell(other ? `other ${when} ${id}` : `forget ${when}`);
}
/** Tell the other tabs (on this tab's own channel, which doesn't hear its own message: this tab has done its part). */
function tell(word: string) {
  try { links.chan?.postMessage(word); } catch {}
  try { localStorage.setItem(FORGET_MARK, word); localStorage.removeItem(FORGET_MARK); } catch {}
}

/**
 * Forget every host this browser is paired with: this tab's host connections closed, the other tabs told to close
 * theirs, the host records (the pinned host keys) removed, and this browser's device key deleted. Called by sign-out
 * before the page reloads. All but the key's deletion is done as this returns its promise, which settles in a few
 * seconds at most. Never throws; safe with nothing paired, and when called again.
 * `ask` asks the site to sign out: at once, not after the key's deletion, which a browser's storage can leave unanswered.
 * Once that has ended, well or not, `read` asks it who is signed in now: that says what becomes of what was kept and
 * paired here meanwhile (at the top). `erase`: what only this browser has of what the person wrote for all their agents is
 * deleted too, not put away.
 */
export async function forgetHosts(ask?: () => Promise<unknown>, read?: () => Promise<Answer>, erase = false): Promise<void> {
  const from = Date.now(), before = leaving(), whose = copyIs();
  if (ask) try { localStorage.setItem(LEAVING_KEY, JSON.stringify({ at: from, of: ownerNow() ?? links.said ?? before?.of ?? "", copy: whose, ...(erase ? { erase } : {}) })); } catch {}
  forgetNow();
  // (this sign-out isn't over: no other page has seen to it, and nobody is signed in since)
  const begun = !!ask && leaving()?.at === from, still = () => { const p = leaving(); return ownerNow() === null && (!begun || (p?.at === from && !p.gone)); };
  const gone = clear(whose, still, false, erase);
  void gone.then((sure) => { const p = leaving(); if (sure && p?.at === from) try { localStorage.setItem(LEAVING_KEY, JSON.stringify({ ...p, gone: true })); } catch {} });
  if (ask) {
    try { await ask(); } catch {}
    // (what is kept here is where it stays before the answer is acted on)
    await gone;
    for (let i = 0; read && i < 4; i++) {
      const at = stamp(), a = await read().catch((): Answer => ({ state: "none" })), p = leaving();
      if (a.state === "out" && (await settled(at, from)) === "changed") continue;
      // (the same person: this sign-out is over, not one begun since in another tab. Somebody else: ownerSeen's)
      if (a.state === "in" && p?.at === from && p.of === a.id) stay();
      break;
    }
  }
  await gone;
}

function leaving(): Leaving | null {
  try { const v = JSON.parse(localStorage.getItem(LEAVING_KEY) ?? "null"); return v && typeof v.at === "number" && typeof v.of === "string" ? v : null; } catch { return null; }
}
/** Whether a sign-out has begun in this browser, in any tab, and isn't known to be over: what the site says of who is
 *  signed in is no answer to act on till it is (page/linux-may.ts). */
export const signingOut = (): boolean => leaving() !== null;
/** …begun lately: one whose tab was closed meanwhile is waited for no longer than this. */
export const signOutWaits = (): boolean => { const p = leaving(); return !!p && Math.abs(Date.now() - p.at) < LEAVING_MS; };
const stay = () => { try { localStorage.removeItem(LEAVING_KEY); } catch {} };

/** The site says, asked at `at`, that nobody is signed in, and a sign-out had begun (here, at `from`; else in another tab
 *  or a page before): all that is here goes, and the sign-out is over once the keys are known to be gone. As ownerSeen:
 *  false when they aren't, "changed" when the answer is out of date. */
const settled = (at: string, from?: number) => inTurn<boolean | "changed">(async (mine, turn) => {
  if (stamp() !== at) return "changed";
  const p = leaving(), was = ownerNow(), whose = copyIs();
  // (its own deletion was done, and nobody has been seen signed in since, or somebody who hasn't said yet whose it is: what's
  //  written for all agents, and on no host, was written signed out. It stays, and the next one to sign in is asked)
  const lost = !!p?.gone && (was === null || (copyWaits() && copyOf() === null));
  // (not known, as the storage gives no answer: nothing goes, and it's asked again. What a host has goes from the copy, never
  //  the copy itself: something may be written to it at any moment)
  if (lost && ((await onlyHere()) === null || !(await keepOnlyHere(turn)))) return false;
  if (!mine() || stamp() !== at) return "changed";
  // (another tab has done it: what is here now was paired since)
  if (p || (from !== undefined && was !== null)) {
    // (from here on nobody's, till the keys are gone)
    if (!p) try { localStorage.setItem(LEAVING_KEY, JSON.stringify({ at: from, of: was, copy: whose })); } catch {}
    if (was !== null || hostsHere()) forgetNow(from === undefined ? "" : undefined);
    const now = stamp();
    if (!(await clear(lost ? "" : whose, () => mine() && stamp() === now, true, !!p?.erase && !lost, turn))) return false;
    if (!mine() || stamp() !== now) return "changed";
    stay();
  }
  links.outs++;
  tell(`out ${from ?? p?.at ?? Date.now()} ${Date.now()}-${Math.random()} ${was ?? p?.of ?? ""}`);
  return true;
}, "changed");

/** The id of the account this browser's hosts are of, as last known. */
export const ownerNow = (): string | null => { try { return localStorage.getItem(OWNER_KEY); } catch { return null; } };
/** Whether this browser's hosts, and what's kept of their chats, are out of sight: they're an account's, and nobody is
 *  signed in here, as this browser last heard, or it isn't certain that it's still them (../signed-in.ts; no answer isn't
 *  that). Read from the storage, so a page knows it as it starts, and every tab alike. */
export const hostsHidden = (): boolean => copyHidden() && !/^(\[\])?$/.test(hostsHere());
/** Whether this browser's copy of what all the person's agents share (GLOBAL_DB) is out of sight: it's an account's, and
 *  nobody is signed in here. Also with no host paired. */
export const copyHidden = (): boolean => { const o = ownerNow(); return o !== null && (signedInHere() === "" || doubted(o)); };
/** Whether it isn't certain who is signed in: the site has named another account once (../signed-in.ts), also where nobody
 *  was signed in till then. */
export const inDoubt = (): boolean => { const o = ownerNow(); return o !== null && doubted(o); };
const hostsHere = (): string => { try { return localStorage.getItem(HOSTS_KEY) ?? ""; } catch { return ""; } };
/** What an answer is good for: no sign-out heard, or known to be over, the page not left (another one may have been here till
 *  it's shown again), and the same owner and hosts here, since it was asked for. */
const stamp = () => `${links.epoch}.${links.outs}.${links.left ?? 0} ${ownerNow()} ${hostsHere()}`;
links.loaded ??= stamp();

/** Whose what this tab keeps for itself is (sessionStorage: new chats, notes, posts, terminals, files' text), "" nobody's
 *  yet. A tab that shows another site or page meanwhile hears of no sign-out: all of it goes as the next page of this site
 *  starts there, before anything reads it, unless the hosts are still that account's. */
const TAB_KEY = "sb-tab-of";
const tabOf = (): string | null => { try { return sessionStorage.getItem(TAB_KEY); } catch { return null; } };
const setTabOf = (id: string) => { try { sessionStorage.setItem(TAB_KEY, id); } catch {} };
/** The account this tab's page is of, also while it hasn't heard yet that another one is in, or nobody (ownerNow): whose doing
 *  is what is done there. */
export const tabOwner = (): string | null => tabOf() || ownerNow();
/** What was nobody's is the account's that the hosts are of now. */
const tabNow = () => { if (!tabOf()) setTabOf(ownerNow() ?? ""); };
// (a browser that keeps no storage for this page: even asking for sessionStorage throws, so only inside a try)
if (typeof window !== "undefined") {
  if (tabOf() && tabOf() !== ownerNow()) { forgetKept(undefined, true); setTabOf(""); }
  tabNow();
  window.addEventListener("storage", (e) => { if (e.key === OWNER_KEY) tabNow(); });
  window.addEventListener("pagehide", tabNow);
}

/** One tab at a time changes the owner, where the browser has locks. False when its turn doesn't come. A page that is left
 *  gives its turn back, or stops waiting for one: the browser may keep it for its Back button, stopped and with its lock,
 *  and the next page would wait in vain. It gets `left` then, and changes nothing more, also when it's shown again: `mine`
 *  says, after each wait, whether it's its turn still, and `turn` is aborted as it ends. (What it was at isn't done: whoever
 *  is next does it from the start, as after a page closed. A deletion of a whole database it has asked for goes on, ahead
 *  of anybody who opens that one later.) */
async function inTurn<T>(run: (mine: () => boolean, turn: AbortSignal) => Promise<T>, left: T): Promise<T | false> {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  // (a page put away stands still here till it's shown again; one the browser goes on with all the same waits a second)
  if (away) await new Promise((r) => { addEventListener("pageshow", r, { once: true }); setTimeout(r, 1000); });
  const wait = new AbortController(), late = locks && setTimeout(() => wait.abort(), 8000);
  let mine = true, leave = () => {};
  const gone = new Promise<T>((r) => (leave = () => { mine = false; wait.abort(); r(left); }));
  const go = () => { clearTimeout(late); return mine ? Promise.race([run(() => mine, wait.signal), gone]) : left; };
  globalThis.addEventListener?.("pagehide", leave);
  try { return await (locks ? locks.request(OWNER_KEY, { signal: wait.signal }, go) : go()); }
  catch { return mine ? false : left; }
  finally { clearTimeout(late); globalThis.removeEventListener?.("pagehide", leave); }
}
/** This page is left, and not shown again since. */
let away = false;
globalThis.addEventListener?.("pagehide", () => { away = true; links.left = (links.left ?? 0) + 1; });
globalThis.addEventListener?.("pageshow", () => { away = false; });

/** The site says that `id` is signed in, asked for at `at`. Another account than the one this browser's hosts are of:
 *  they're forgotten, as a sign-out does, for that person can't have meant them to be used by this one. None kept yet
 *  (hosts paired before this, or signed out): they're this account's from now on. True once that is so; false when the
 *  old key's deletion isn't confirmed; "changed" when the answer is out of date. */
const ownerSeen = (id: string, at: string) => inTurn<boolean | "changed">(async (mine, turn) => {
  if (stamp() !== at) return "changed";
  // (a sign-out begun: whose the hosts were, till it's over)
  const p = leaving(), kept = ownerNow(), was = kept ?? (p?.of || null), other = was !== null && was !== id, whose = copyIs();
  // (its deletion was done, so what's written for all agents, and on no host, was written signed out: as in `settled`)
  const lost = kept === null && !!p?.gone && !copyWaits();
  if (lost && ((await onlyHere()) === null || !(await keepOnlyHere(turn)))) return false;
  if (!mine() || stamp() !== at) return "changed";
  if (other) {
    forgetNow(id);
    const now = stamp();
    if (!(await clear(lost ? "" : whose, () => mine() && stamp() === now, true, !!p?.erase && !lost, turn))) return false;
    if (!mine() || stamp() !== now) return "changed";
  }
  // (what waits for one account is put away as another one is here)
  const of = copyOf() ?? (was === null && whose ? whose : null);
  if (of !== null && of !== id) {
    const now = stamp();
    if (!(await emptied(of, () => mine() && stamp() === now, turn))) return false;
    if (!mine() || stamp() !== now) return "changed";
    copySettled();
  }
  // (none known before: what was written here till now, nobody was signed in for. Also with nothing there a moment ago: it may
  //  have come since, and a copy that has nothing isn't asked about)
  const nobodys = was === null || lost || !whose;
  if (nobodys && links.unmarked?.waits) links.unmarked.id = id;
  else if (nobodys && !copyWaits() && links.unmarked?.id !== id) {
    // (a full storage: it waits in this page all the same, and no owner is kept either, so the next page asks again)
    try { localStorage.setItem(COPY_WHOSE, "1"); } catch { links.unmarked = { id, waits: true }; }
    try { if (typeof window !== "undefined") window.dispatchEvent(new Event(COPY_ASK)); } catch {}
  }
  // (a full storage: the last one's id goes all the same, and the hosts are the first account's seen after)
  if (kept !== id && !(nobodys && links.unmarked?.waits)) try { localStorage.removeItem(OWNER_KEY); localStorage.setItem(OWNER_KEY, id); } catch {}
  if (of === id) try { if (typeof window !== "undefined") window.dispatchEvent(new Event(COPY_ASK)); } catch {}
  tabNow();
  if (p && (other || Date.now() - p.at > LEAVING_MS)) stay();
  links.kept = { id, at: Date.now() };
  return true;
}, "changed");

/** Nobody is signed in, and a host is about to be paired: with none kept, the last account's id goes first (and its key),
 *  so the new host is the next account's to sign in here. With some kept it joins them. False: not confirmed. */
export const ownerLeft = (): Promise<boolean> => inTurn<boolean>(async (mine, turn) => {
  const was = ownerNow(), whose = links.whose;
  try { if (was === null || JSON.parse(localStorage.getItem(HOSTS_KEY) ?? "[]").length) return true; } catch {}
  // (what they wrote for all their agents and no host has stays, shut, for them alone; the rest of the copy goes)
  // (also where a page was left, or closed, between marking it so and that)
  if (!copyWaits() || copyOf() === was) {
    const here = await onlyHere();
    if (!mine() || here === null || ownerNow() !== was) return false;
    if (here) {
      try { localStorage.setItem(COPY_WHOSE, OF + was); } catch { return false; }
      const kept = await keepOnlyHere(turn);
      if (!mine()) return false;
      if (!kept) { copySettled(); return false; }
    } else if (copyOf() === was) copySettled();
  }
  forgetNow("");
  if (!(await deleteKeys(true)) || (!copyWaits() && !(await emptied(was, mine, turn))) || !mine() || ownerNow() !== was) return false;
  try { localStorage.removeItem(OWNER_KEY); } catch {}
  links.whose = whose;
  return true;
}, false);

async function settle(read: () => Promise<Answer>, first?: Promise<Answer>): Promise<Whose> {
  // (`first` may have been asked for at any time since the page loaded)
  // (asked again in a page that knew: whose it was; also one the hosts here couldn't be made theirs yet, for a link they're asked about stays open)
  let at = first ? links.loaded! : stamp(), me = links.me ?? links.said;
  links.named = undefined;
  for (let i = 0; i < 4; i++) {
    const left = links.left, a = await (i === 0 && first ? first : read());
    // (left meanwhile, and shown again: what is here, and in this tab's storage, may be the next page's: asked again)
    if (links.left !== left) { at = stamp(); continue; }
    const id = a.state === "in" ? a.id : "";
    // (no answer, but another tab has one: somebody else is signed in now)
    if (a.state === "none" && me && links.named && links.named !== me) { dropLinks(false, "taken over"); return "none"; }
    // (this tab was somebody else's a moment ago: what they had open goes)
    if (me && id && id !== me) { const was = stamp(); dropLinks(false, "taken over"); if (at === was) at = stamp(); }
    me = id || me;
    if (a.state !== "none") links.said = id || undefined;
    if (stamp() === at) {
      // (a sign-out that isn't known to be over: it is)
      if (a.state === "out" && leaving()) {
        const r = await settled(at);
        if (!r) return "unsure";
        if (r === "changed") { at = stamp(); continue; }
      }
      if (!id) { if (a.state === "out") links.me = undefined; return a.state === "out" ? "out" : "none"; }
      let r = await ownerSeen(id, at);
      // (a sign-out heard, or the page left, in the moment since: asked again)
      if (r === true && (links.kept?.id !== id || links.left !== left)) r = "changed";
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
