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
import { asideHere, asideHost, copyAside, notesIn, postsIn, putBack, setAside } from "./aside";
import { accountsSeen, doubted, hiddenLong, signedInHere } from "../signed-in";
import { texTypedGone } from "./tex-typed";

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
/** The chats whose agent works, or has answered since they were last open here (agents/page/answered.ts). */
export const HOST_ANSWERED = "sb-host-answered-v1";
/** Desktop notifications (agents/page/notices.ts): whether the person turned them on here, what they were told of, and the
 *  question beside which they were offered. */
export const NOTICES_KEY = "sb-notices-v1", NOTICES_TOLD = "sb-notices-told-v1", NOTICES_OFFERED = "sb-notices-offered-v1";
/** What each host's agents run on, as it last said (its models, and what runs when none is chosen). */
export const HOST_MODELS = "sb-host-models-v1";
/** What opens the copies of the hosts' folders saved in Cloud (copy-access.ts), sealed. */
export const HOST_COPIES_DB = "sagebrush-host-copies-v1";
/** The keys of the private links made in this browser (../../share-client/link-keys.ts). */
export const LINK_KEYS_DB = "sagebrush-link-keys";
/** The messages to the hosts' chats that got no answer before their page went, with their ids (host-agents.ts). */
export const HOST_SENT = "sb-host-sent-v1";
/** What was marked in the hosts' chats just before a page went: stars, unread marks, the view; and the files opened or closed beside them (agents/page/host-reader.ts). */
export const HOST_READER = "sb-host-reader-v1";
/** What's written for the agents' questions there and not sent, by chat and question ("<chat>/<question>";
 *  agents/page/questions.ts). */
export const HOST_ANSWERS = "sb-host-answers-v1";
/** What's written for the computers' message boards and not posted, in the tab's storage, by computer and thread
 *  ("<host>/<thread>"; agents/board/view.ts). */
export const BOARD_DRAFTS = "sb-host-board-drafts-v1";
/** The last page of each host whiteboard in this tab, by place and path. */
export const BOARD_PAGES = "sb-board-pages-v1";
/** Where the person was reading in each chat, in the tab's storage: a list of [chat, place] (agents/page/read-place.ts). */
export const READ_PLACES = "sb-read-places-v1";
/** File in front by chat, in this tab (agents/page/pane-tab.ts). */
export const PANE_TAB = "sb-pane-tab-v1";
/** When the person last opened each file beside a chat: a record a chat, "<this><chat>" (agents/page/art-times.ts). */
export const ART_OPENED = "sb-art-opened-v1:";
/** The chats, this browser's too, whose panel the person closed (agents/page/pane-tab.ts). */
export const PANE_SHUT = "sb-pane-shut-v1";
/** The terminals of this tab's own on the computers, in the tab's storage: a list of {host, id, name, what}
 *  (agents/page/host-term.ts). */
export const HOST_TERMS = "sb-host-terms-v1";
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
/** What this browser knows of its hosts in the account's own list (account-local.ts): with it, the list this browser took
 *  last tells what changed here since. Gone at a sign-out, so that hosts gone from here then are never taken for hosts the
 *  person removed. */
export const HOSTS_ACCOUNT = "sb-hosts-account-v1";
/** The hosts paired here while nobody was signed in, by id, with when: this browser's own till the person says otherwise. */
export const HOSTS_ALONE = "sb-hosts-alone-v1";
/** Not read or written: a sign-out deletes what may be there. */
export const HOSTS_LET_IN = "sb-hosts-let-in-v1";
/** The browsers in by the recovery code that the person was told of here, by id, and the hosts those added: not told again. */
export const HOSTS_TOLD = "sb-hosts-told-v1";
/** Dispatched on window when the person moves a section of the chat list or pins a host's chat. */
export const HOSTS_ARRANGED = "sb-hosts-arranged";
/** The Agents page's own records, in which some of it is of the hosts: the drafts by chat, and when each was
 *  typed (agents/page/drafts.ts), Home's
 *  tabs (home.ts), the chat list's sections (sidebar.ts), and in sessionStorage the unsaved text of files elsewhere
 *  (location-file.ts, a key each: the prefix, then the place's id and the path as JSON). FILE_KEPT_PREFIX: the same of the
 *  hosts' files in localStorage, for after the tab is closed (kept-files.ts; the draft's id third in the JSON). */
export const DRAFTS_KEY = "sagebrush-agents-drafts-v1", DRAFTS_AT_KEY = "sb-drafts-at-v1", HOME_TABS_KEY = "sb-home-tabs-v1", SIDE_ORDER_KEY = "sb-side-order", SIDE_FOLDED_KEY = "sb-side-folded", UNSAVED_PREFIX = "sb-location-unsaved:", FILE_KEPT_PREFIX = "sb-host-file-kept:";
/** The Files tree's own (files-tree.ts): the listings last seen, the folders open, the places seen, the large folders,
 *  and the addresses of the files opened last. */
export const FILES_KEEP_KEY = "sb-files-v1", FILES_OPEN_KEY = "sb-files-open-v1", FILES_SEEN_KEY = "sb-files-seen-v1", FILES_BIG_KEY = "sb-files-big-v1", FILES_RECENT_KEY = "sb-files-recent-v1";
/** …and in the tab's storage, where its list was scrolled to: {key, dy}, the row at its top. */
export const FILES_AT_KEY = "sb-files-at-v1";
/** The Agents page as it was last shown, for its first paint (agents/first-paint.js, page/first-paint.ts): goes whole. */
export const FIRST_PAINT_KEY = "sb-first-paint-v1";
/** What the person's projects are called (agents/project-names.ts), as the page's copy of the global records last said:
 *  goes at a sign-out, with that copy. */
export const PROJECTS_KEY = "sb-projects-v1";
/** The order the person gave the agents in each part of the chat list (agents/page/agent-order.ts): of projects and hosts as
 *  that copy last said, which goes at a sign-out as it does; of this browser's own chats only here. */
export const AGENT_ORDER_KEY = "sb-agent-order-v1";
/** New browsers the person locked out, till each host has confirmed it (agents/page/new-browser.ts): goes at a sign-out. */
export const NEW_BROWSER_DUE = "sb-new-browser-due-v1";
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
    // (written only where something goes, by what it says: its text may end in marks, page/kept-together.ts)
    const had = JSON.stringify(v), now = JSON.stringify(f(v));
    if (now !== had) s().setItem(k, now);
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
  edit(BOARD_PAGES, (v) => without(v, its), () => sessionStorage);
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
  // (what a page that went had marked in its chats stays, not the files it had open beside them)
  edit(HOST_READER, (v) => (Array.isArray(v) ? v.flatMap((x) => { if (x?.host !== host || !x.files) return [x]; const { files: _, ...rest } = x; return JSON.stringify(rest.base) === JSON.stringify(rest.mine) ? [] : [rest]; }) : []));
  forgetFiles(host, edit);
}

/** Whose the draft of a host's chat is, beside it in the drafts' record: "of:<chat>", the account that typed it ("": none was
 *  known) and what its text adds up to. A page from before this leaves such a mark as its text changes, or takes it away:
 *  one that isn't its text's counts as none, and a draft without one is the hosts' account's. */
export const DRAFT_OF = "of:";
export const draftMark = (account: string, text: string): string => {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 13); }
  return `${account} ${text.length}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
};
/** Whether a draft in that record is for this account (null: none known now), and not one that another account typed. */
export function draftFor(d: Record<string, unknown>, id: string, account: string | null): boolean {
  const of = draftOwner(d, id);
  return !of || of === account;
}
/** The account that typed it, if it says so ("": it doesn't). */
export function draftOwner(d: Record<string, unknown>, id: string): string {
  const mark = d[DRAFT_OF + id], text = d[id];
  if (typeof mark !== "string" || typeof text !== "string") return "";
  const of = mark.slice(0, mark.lastIndexOf(" "));
  return mark === draftMark(of, text) ? of : "";
}
/** Whose what a page keeps of the hosts in the storage all tabs share is (`of`): marked at each write with the account its
 *  page is of, and read by a page of that account's. */
export const withWhose = <T extends object>(x: T): T => { const of = (x as { of?: string }).of || tabOwner(); return of ? { ...x, of } : x; };
export const notOthers = (x: unknown): boolean => { const of = (x as { of?: unknown } | null)?.of, who = ownerNow(); return typeof of !== "string" || !of || of === (who ?? tabOwner()); };
/** When this browser paired a host (none named: the first of them). */
export const pairedAt = (host?: string): number => { try { const l = JSON.parse(localStorage.getItem(HOSTS_KEY) ?? "[]").filter((r: any) => (host === undefined || r?.id === host) && typeof r?.paired === "number").map((r: any) => r.paired); return l.length ? Math.min(...l) : 0; } catch { return 0; } };
/** The sent messages as another account comes: those that say whose they are stay, for that account (sent-record.ts). Once
 *  the person signs out, all go. `host`: the person forgets that one, and theirs to it go. */
export function forgetSent(host?: string) {
  try {
    const v = JSON.parse(localStorage.getItem(HOST_SENT) ?? "[]"), who = ownerNow(), all = !Array.isArray(v) || (who === null && !!leaving());
    const its = all ? [] : v.filter((x: any) => (host !== undefined ? x?.host !== host || (typeof x.of === "string" && !!x.of && x.of !== who) : typeof x?.of === "string" && !!x.of && !x.done));
    if (its.length) localStorage.setItem(HOST_SENT, JSON.stringify(its)); else localStorage.removeItem(HOST_SENT);
  } catch {}
}
/** The drafts of hosts' chats that say whose they are, those of them that `which` names, wait apart from now on, for that
 *  account alone (HOST_EARLY: its words are put in their chat's box, and those for a chat that wasn't made in a new one's).
 *  False: the storage has no room for that, and they're where they were. */
function setApart(which: (id: string, of: string) => boolean): boolean {
  let was: string | null = null;
  try {
    was = localStorage.getItem(DRAFTS_KEY);
    const v = JSON.parse(was ?? "{}"), its = Object.keys(v).flatMap((id) => { const of = id.startsWith(DRAFT_OF) ? "" : draftOwner(v, id); return of && which(id, of) ? [{ id, of }] : []; });
    if (!its.length) return true;
    const had = JSON.parse(localStorage.getItem(HOST_EARLY) ?? "[]");
    let l: any[] = Array.isArray(had) ? had : [];
    for (const { id, of } of its) {
      const text: string = v[id], chat = isNewHostChat(id) ? "" : id, same = (e: any) => e?.chat === chat && e.of === of && typeof e.text === "string";
      if (!text.trim() || l.some((e) => same(e) && e.text.startsWith(text))) continue;
      // (it was typed on since it was set apart)
      l = [...l.filter((e) => !(same(e) && e.page === APART && text.startsWith(e.text))), { chat, page: APART, of, at: Date.now(), text }];
    }
    const ids = new Set(its.map((x) => x.id));
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(without(v, (k) => ids.has(k.startsWith(DRAFT_OF) ? k.slice(DRAFT_OF.length) : k))));
    localStorage.setItem(HOST_EARLY, JSON.stringify(l));
    return true;
  } catch { try { if (was !== null) localStorage.setItem(DRAFTS_KEY, was); } catch {} return false; }
}
/** (no page has this name: what's set apart is as a closed page's) */
const APART = "apart";
/** Words for a chat that wasn't made, the same: false where there's no room for them. */
export function waitApart(of: string, text: string, /** the computer it was for, where that is known */ host?: string): boolean {
  try {
    const v = JSON.parse(localStorage.getItem(HOST_EARLY) ?? "[]"), l: any[] = Array.isArray(v) ? v : [];
    if (!l.some((e) => e?.of === of && e.chat === "" && e.text === text)) localStorage.setItem(HOST_EARLY, JSON.stringify([...l, { chat: "", page: APART, of, at: Date.now(), text, ...(host ? { host } : {}) }]));
    return true;
  } catch { return false; }
}
/** Does `f` once this page sees all that the tab wrote that said HOSTS_FORGOTTEN: the word may come by the channel before the
 *  storage shows it, and what's written from an older view would undo it. The mark in the storage comes after all of it. */
export function onceSeen(f: () => void): void {
  if (!links.ahead) return f();
  const go = () => { clearTimeout(t); window.removeEventListener("storage", mark); window.removeEventListener("pagehide", go); f(); };
  const mark = (e: StorageEvent) => { if (e.key === FORGET_MARK) go(); }, t = setTimeout(go, 2000);
  window.addEventListener("storage", mark); window.addEventListener("pagehide", go);
}
/** What was typed for the computers and nothing else has is set aside, before the records here go: of `host`, or of all. In the
 *  storage all tabs share it's account `of`'s (null: nothing there); in this tab's own it's `mine`'s, who may be another one still.
 *  `written`: of the tab's only what no question in another tab can have named: posts and notes, and with `heard` a file's text that
 *  says it's the only copy. */
function wordsAside(of: string | null, mine: string | null, host: string | undefined, written: boolean, heard = false): void {
  const at = (p: unknown) => typeof p === "string" && (host === undefined ? p.startsWith("machine:") : p === `machine:${host}`), its = (h: unknown) => host === undefined || h === host;
  const list = (s: Storage, k: string): any[] => { try { const v = JSON.parse(s.getItem(k) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
  const record = (k: string): Record<string, unknown> => { try { const v = JSON.parse(sessionStorage.getItem(k) ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };
  try {
    if (mine) for (const p of postsIn(record(BOARD_DRAFTS))) { const k = Object.keys(p)[0].split("/")[0]; if (k === "new" ? its(p["new/host"]) : its(k)) copyAside(mine, "post", { at: Date.now(), v: p }); }
    if (mine) for (const n of notesIn(record(NOTE_DRAFTS))) { const k = Object.keys(n)[0]; if (its(k.startsWith("new ") ? k.slice(4) : k.split("/")[0])) copyAside(mine, "note", { at: Date.now(), v: n }); }
    const tabs = written ? null : mine, sent = new Set(list(localStorage, HOST_SENT).map((x) => x?.id));
    for (const [who, l] of [[of, localStorage, HOST_NEW], [tabs, sessionStorage, HOST_DRAFT]].map(([w, s, k]) => [w, w ? list(s as Storage, k as string) : []] as [string, any[]])) for (const x of l) if (its(x?.host) && typeof x?.sent?.text === "string" && x.sent.text.trim() && !sent.has(x.sent.id)) { sent.add(x.sent.id); waitApart(who, x.sent.text, typeof x.host === "string" ? x.host : undefined); }
    for (const [who, s, prefix] of [...(of ? [[of, localStorage, FILE_KEPT_PREFIX]] : []), ...((tabs || (heard && mine)) && host === undefined ? [[mine, sessionStorage, UNSAVED_PREFIX]] : [])] as [string, Storage, string][]) for (const k of Object.keys(s)) {
      if (!k.startsWith(prefix)) continue;
      const t = typedIn(k, prefix, s);
      if (!t.read || t.of || !(at(t.place) || at(t.from)) || (!tabs && s === sessionStorage && !t.only)) continue;
      fileAside(s, k, who, t);
    }
  } catch {}
}
/** The text `k` of a computer's file is set aside for `who`. */
function fileAside(s: Storage, k: string, who: string, t: ReturnType<typeof typedIn>): void {
  const id = typeof t.id === "string" ? t.id : "apart", name = FILE_KEPT_PREFIX + JSON.stringify([t.place, t.path, id]), when = typeof t.at === "number" ? t.at : Date.now();
  // (in its file since, or let go of)
  if (Number(localStorage.getItem(DRAFT_SETTLED + draftTag(id, name)) ?? 0) >= when) return;
  const { page: _, only: _o, ...v } = JSON.parse(s.getItem(k)!);
  setAside(s, k, who, "file", name, { at: when, v: { ...v, at: when, on: 1, ...(t.only ? { shared: Date.now() } : {}) } });
}
/** Of what was set aside, what has been out of sight for its 30 days goes: asked before whoever is back counts as signed in. */
function wordsOver(): void { try { for (const x of asideHere()) if (wordsHiddenLong(x.at, x.of)) x.s.removeItem(x.k); } catch {} }
/** What was set aside for `id` is put back, as it's signed in here. */
function wordsBack(id: string): void {
  try {
    for (const x of asideHere()) {
      if (x.of !== id) continue;
      if (x.what === "post") putBack(x, BOARD_DRAFTS);
      else if (x.what === "note") putBack(x, NOTE_DRAFTS);
      else {
        const was = localStorage.getItem(x.name);
        let there = -1;
        try { there = JSON.parse(was ?? "null")?.at ?? -1; } catch {}
        x.s.removeItem(x.k);
        if (there < x.at) try { localStorage.setItem(x.name, JSON.stringify(x.v)); } catch { try { x.s.setItem(x.k, JSON.stringify({ at: x.at, v: x.v })); } catch {} }
      }
    }
  } catch {}
}
/** …those another account typed, once it's known whose the hosts are. */
export function othersApart() { const who = ownerNow(); if (who !== null) setApart((_, of) => of !== who); }
/** Words typed for a host's chat, or a new one, and messages sent, while nobody was known to be signed in are the first account's that is, as
 *  the hosts paired then are. */
function giveEarly(id: string) {
  try {
    const v = JSON.parse(localStorage.getItem(HOST_EARLY) ?? "[]"), its = (x: any) => x?.of === "" && typeof x.chat === "string" && (!x.chat || isNewHostChat(x.chat) || isHostChat(x.chat));
    if (v.some(its)) localStorage.setItem(HOST_EARLY, JSON.stringify(v.map((x: any) => (its(x) ? { ...x, of: id } : x))));
    const sent = JSON.parse(localStorage.getItem(HOST_SENT) ?? "[]");
    if (sent.some((x: any) => x?.of === "")) localStorage.setItem(HOST_SENT, JSON.stringify(sent.map((x: any) => (x?.of === "" ? { ...x, of: id } : x))));
  } catch {}
}

/** The hosts the person is forgetting now, in this tab. */
export const byHand = new Set<string>();
/** The chats of a host that this browser's list of them has. */
export const chatsKept = (host: string): string[] => { try { return (JSON.parse(localStorage.getItem(HOST_CHAT_LISTS) ?? "{}")[host] ?? []).flatMap((c: any) => (typeof c?.id === "string" ? [c.id] : [])); } catch { return []; } };
/** The account that has removed this browser, and the computers whose words stay all the same: those that were here for this browser
 *  alone, and those paired here since. Written only where this browser has read that removal in the account's own signed key chain
 *  (account-local.ts leaveAccount); gone once it follows that account's list again, and as that account signs out. */
const REMOVED_KEY = "sb-hosts-removed-v1";
/** Dispatched on window as what was typed for computers goes since its account has removed this browser: what is open lets go of it too
 *  (agents/page/location-file.ts). Its detail says of a file's place whether it's one of theirs. */
export const TYPED_GONE = "sb-typed-gone";
/** Where a post or a note says it's for every computer (agents/board/data.ts). */
const EVERY_HOST = "global";
type Removed = { of: string; stay: string[]; /** the account's computers as they were here, and its hash: its .tex drafts are found by them */ went?: string[]; hash?: string };
function removedHere(): Removed | null {
  try { const v = JSON.parse(localStorage.getItem(REMOVED_KEY) ?? "null"); return typeof v?.of === "string" && Array.isArray(v.stay) ? v : null; } catch { return null; }
}
export const notRemoved = (): void => { try { localStorage.removeItem(REMOVED_KEY); } catch {} };
/** A computer is paired here: what is typed for it from now on waits as anywhere else. */
export function pairedSince(host: string): void {
  const r = removedHere();
  if (r && !r.stay.includes(host)) try { localStorage.setItem(REMOVED_KEY, JSON.stringify({ ...r, stay: [...r.stay, host] })); } catch {}
}
/** `of` has removed this browser: what it typed here for its computers goes. `its`: those its list had here, if it's here still. Only
 *  while it's the account here; where the computers here can't be read nothing goes, and it waits as at any other going. */
export function forgetRemoved(of: string, its: string[]): void {
  if (ownerNow() !== of) return;
  try {
    const here = JSON.parse(localStorage.getItem(HOSTS_KEY) ?? "[]"), was = removedHere();
    if (!Array.isArray(here)) return;
    const stay = [...new Set([...(was?.of === of ? was.stay : []), ...here.flatMap((r) => (typeof r?.id === "string" ? [r.id] : []))])].filter((id) => !its.includes(id));
    const before = was?.of === of ? was : null, r: Removed = { of, stay, went: [...new Set([...(Array.isArray(before?.went) ? before.went : []), ...its])], hash: accountsSeen().who || before?.hash || "" };
    // (no room for the mark: here it goes all the same)
    try { localStorage.setItem(REMOVED_KEY, JSON.stringify(r)); } catch {}
    typedGone(r);
  } catch {}
}
/** All that `of` typed for computers, but for those of `stay`, out of this browser's records and of what is set aside. What doesn't say
 *  whose it is, is the account's that is here; what may be for one that stays, stays. */
function typedGone({ of, stay, went, hash }: Removed): void {
  const its = (h: unknown) => typeof h === "string" && !!h && (h === EVERY_HOST ? !stay.length : !stay.includes(h)), at = (p: unknown) => typeof p === "string" && p.startsWith("machine:") && its(p.slice(8));
  const owner = ownerNow() === of, mine = (tabOf() || ownerNow()) === of, its1 = (x: any) => x?.of === of || (!x?.of && owner), edit = editor(false), tab = () => sessionStorage;
  const ids = new Set<string>(), chat = (id: unknown) => typeof id === "string" && (ids.has(id) || (!stay.length && (isHostChat(id) || isNewHostChat(id))));
  const fresh = (v: any) => (Array.isArray(v) ? v.filter((x) => { if (its(x?.host) && typeof x.id === "string") ids.add(x.id); return !its(x?.host); }) : v);
  try { for (const [h, l] of Object.entries(JSON.parse(localStorage.getItem(HOST_CHAT_LISTS) ?? "{}"))) if (its(h) && Array.isArray(l)) for (const c of l) if (typeof c?.id === "string") ids.add(c.id); } catch {}
  if (mine) {
    edit(HOST_DRAFT, fresh, tab);
    edit(BOARD_DRAFTS, (v) => without(v, (k) => { const h = k.split("/")[0]; return h === "new" ? its(v["new/host"]) : h === "last" ? its(v[k]) : its(h); }), tab);
    edit(NOTE_DRAFTS, (v) => without(v, (k) => its(k.startsWith("new ") ? k.slice(4) : k.split("/")[0])), tab);
  }
  if (owner) edit(HOST_NEW, fresh);
  edit(DRAFTS_KEY, (v) => without(v, (k) => { const id = k.startsWith(DRAFT_OF) ? k.slice(DRAFT_OF.length) : k; return chat(id) && its1({ of: draftOwner(v, id) }); }));
  edit(HOST_ANSWERS, (v) => without(v, (k) => chat(k.split("/")[0]) && its1(v[k])));
  // (of a chat that wasn't made only those are known to be for a computer that were set apart)
  edit(HOST_EARLY, (v) => (Array.isArray(v) ? v.filter((x) => !(x?.of === of && chat(x.chat))) : v));
  edit(HOST_SENT, (v) => (Array.isArray(v) ? v.filter((x) => !(its(x?.host) && its1(x))) : v));
  try {
    for (const [s, prefix, is] of [[localStorage, FILE_KEPT_PREFIX, owner], [sessionStorage, UNSAVED_PREFIX, mine]] as const) if (is) for (const k of Object.keys(s)) if (k.startsWith(prefix)) { const t = typedIn(k, prefix, s); if (t.read && !t.of && (at(t.place) || at(t.from))) s.removeItem(k); }
  } catch {}
  apartGone({ of, stay });
  if (mine) try { window.dispatchEvent(new CustomEvent(TYPED_GONE, { detail: at })); } catch {}
  // (after what is open has let go of it: an editor may write what it has as it goes)
  if (Array.isArray(went)) void texTypedGone(went.filter((h) => its(h)), [...(hash ? [hash] : []), ...(owner ? [""] : [])]);
}
/** Of that what is set aside for the account, and words for a chat that wasn't made. Also as a page begins: a tab that hadn't heard of
 *  the removal yet may have set it aside, and been closed before it did. */
function apartGone({ of, stay }: Removed): void {
  const its = (h: unknown) => typeof h === "string" && !!h && (h === EVERY_HOST ? !stay.length : !stay.includes(h));
  editor(false)(HOST_EARLY, (v) => (Array.isArray(v) ? v.filter((x) => !(x?.of === of && x.chat === "" && x.page === APART && (!stay.length || its(x.host)))) : v));
  try { for (const x of asideHere()) if (x.of === of && its(asideHost(x))) x.s.removeItem(x.k); } catch {}
}
/** Whose sign-out it is: the account's id, and its hash, by which the files say whose they are ("": not known). `until`: when it
 *  began, for a tab that hears of it later: what was typed since stays. */
type By = { of: string | null; hash: string; until?: number };
/** Take out of this browser's records what's of a host's chats and files: `host`'s when it's forgotten (text typed in its
 *  files and not saved stays in its tab: only here is it still), every host's at a sign-out, that text too. `tab`: only what's this tab's own. `chat`: more chats that are the host's, by
 *  their ids, whose drafts go. `out`: the person signs out, or forgets that host: their own go. Else drafts, answers and
 *  words typed that say whose they are stay, for that account. */
export function forgetKept(host?: string, tab = false, chat: (id: string) => boolean = () => false, out = false, by: By = { of: ownerNow() ?? (out ? leaving()?.of || null : null), hash: accountsSeen().who }, how?: /** another tab says so */ "heard"): void {
  // (its account has removed this browser: what it typed for that computer goes, in each tab)
  const took = out ? null : removedHere();
  if (took && took.of === (tabOf() || by.of) && (host === undefined || !took.stay.includes(host))) typedGone(took);
  // (this tab is somebody else's than the computers are now: what all tabs share isn't its to take)
  const owner = ownerNow(), mine = tabOf() || by.of;
  if (host !== undefined && !out && mine && owner !== null && mine !== owner) tab = true;
  // (the person's own sign-out takes what its question named. What another tab had written it can't have named, nor what is another
  //  account's than the one that signs out)
  const theirs = out && !!by.of && mine !== by.of;
  const named = new Set<unknown>();
  if (out && how !== "heard" && !theirs) try { for (const k of Object.keys(sessionStorage)) if (k.startsWith(UNSAVED_PREFIX)) named.add(typedIn(k, UNSAVED_PREFIX, sessionStorage).id); } catch {}
  if (!out || how === "heard" || theirs) wordsAside(out || tab ? null : by.of, mine, host, !theirs && (out || (owner === null && how !== "heard")), how === "heard");
  try { localStorage.removeItem(FIRST_PAINT_KEY); } catch {}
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
  // (what has answered says whose it is: also of a chat that's in no list any more)
  for (const k of [HOST_CHAT_PINS, HOST_ANSWERED]) edit(k, (v) => without(v, (id) => host === undefined || ids.has(id) || chat(id) || v[id]?.[1] === host));
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(ART_OPENED)) { const id = k.slice(ART_OPENED.length); if (host === undefined || ids.has(id) || chat(id)) localStorage.removeItem(k); } } catch {}
  edit(PANE_TAB, (v) => without(v, (id) => ids.has(id) || chat(id) || (host === undefined && (isNewHostChat(id) || isHostChat(id)))), () => sessionStorage);
  edit(READ_PLACES, (v) => (Array.isArray(v) ? v.filter((x) => typeof x?.[0] === "string" && !(ids.has(x[0]) || chat(x[0]) || (host === undefined && (isNewHostChat(x[0]) || isHostChat(x[0]))))) : []), () => sessionStorage);
  // (at a sign-out, by what the id is: one deleted on its host from elsewhere is in no list any more)
  const who = by.of, old = (at: unknown) => !(typeof at === "number" && by.until !== undefined && at > by.until), whose = (x: any): string => (typeof x?.of === "string" ? x.of : ""), goes = (of: string) => !of || (out && of === who);
  // (no room to set them apart: those that say whose they are stay where they are)
  // (signed out by the person: only another account's are set apart)
  const all = host === undefined && (tab || setApart((id, of) => (!out || of !== who) && (ids.has(id) || chat(id) || isNewHostChat(id) || isHostChat(id))));
  let typed: Record<string, unknown> = {};
  try { typed = JSON.parse(localStorage.getItem(DRAFTS_AT_KEY) ?? "{}") ?? {}; } catch {}
  edit(DRAFTS_KEY, (v) => without(v, (k) => { const id = k.startsWith(DRAFT_OF) ? k.slice(DRAFT_OF.length) : k; return (ids.has(id) || chat(id) || (host === undefined && (isNewHostChat(id) || isHostChat(id)))) && (!out || old(typed[id])) && (all || goes(draftOwner(v, id))); }));
  edit(DRAFTS_AT_KEY, (v) => without(v, (id) => (!out || old(v[id])) && (ids.has(id) || chat(id) || (host === undefined && (isNewHostChat(id) || isHostChat(id))))));
  // (at a sign-out this browser's own chats' too: which panels were closed is the person's who closed them)
  edit(PANE_SHUT, (v) => without(v, (id) => host === undefined || ids.has(id) || chat(id)));
  edit(HOST_ANSWERS, (v) => without(v, (k) => goes(whose(v[k])) && (!out || old(v[k]?.at)) && (host === undefined || ids.has(k.split("/")[0]) || chat(k.split("/")[0]))));
  // (with none left, no record either)
  if (!tab) try { if (localStorage.getItem(HOST_ANSWERS) === "{}") localStorage.removeItem(HOST_ANSWERS); } catch {}
  if (host !== undefined) edit(HOST_EARLY, (v) => (Array.isArray(v) ? v.filter((x) => !goes(whose(x)) || (!ids.has(x?.chat) && !chat(x?.chat))) : []));
  // (a sent one that says whose it is stays, for that account. Forgotten by the person: forgetSent)
  if (host !== undefined) for (const k of [HOST_SENT, HOST_READER]) edit(k, (v) => (Array.isArray(v) ? v.filter((x) => x?.host !== host || (k === HOST_SENT && !!x.of && !x.done)) : []));
  edit(NEW_BROWSER_DUE, (v) => (Array.isArray(v) && host !== undefined ? v.filter((x) => x?.host !== host) : []));
  // (a file's tab with text typed and not saved stays, as the text does)
  const unsaved = (place: string, path: unknown) => { try { const k = UNSAVED_PREFIX + JSON.stringify([place, path]); return Object.keys(sessionStorage).some((x) => x === k || x.startsWith(`${k.slice(0, -1)},`)); } catch { return false; } };
  const at = (p: unknown) => typeof p === "string" && (host === undefined ? p.startsWith("machine:") : p === `machine:${host}`);
  edit(HOME_TABS_KEY, (v) => {
    const tabs = Array.isArray(v.tabs) ? v.tabs.filter((t: any) => !at(t?.location) || (host !== undefined && unsaved(t.location, t.path))) : [];
    return { ...v, tabs, ...(tabs.some((t: any) => t?.id === v.open) ? {} : { open: null }) };
  });
  forgetFiles(host, edit);
  if (host === undefined && !tab) try { localStorage.removeItem(PROJECTS_KEY); } catch {}
  const section = (k: unknown) => typeof k === "string" && (host === undefined ? /^(host|project):/.test(k) : k === `host:${host}`);
  edit(SIDE_ORDER_KEY, (v) => (Array.isArray(v) ? v.filter((k) => !section(k)) : v));
  edit(SIDE_FOLDED_KEY, (v) => without(v, section));
  // ("was:<part>": the order a part had before)
  edit(AGENT_ORDER_KEY, (v) => without(v, (k) => { const part = k.replace(/^was:/, ""); return host === undefined ? part !== "browser" : section(part); }));
  // (by the hosts' names there, not their ids: every place but this browser and Cloud is one)
  if (host === undefined) edit(FILES_RECENT_KEY, (v) => (Array.isArray(v) ? v.filter((x) => /^(browser|cloud):/.test(String(x))) : v));
  // (…but what's kept of such text for after its tab is closed goes with a host forgotten too; `of`: an account's, of its
  //  own files in this browser: it stays, for that account alone (agents/page/kept-files.ts theirs), unless the person signs out)
  if (!tab) try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(FILE_KEPT_PREFIX)) if (typedGoes(typedIn(k, FILE_KEPT_PREFIX, localStorage), at, host === undefined && out, by, named)) localStorage.removeItem(k);
  } catch {}
  if (host === undefined) try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(UNSAVED_PREFIX)) {
      // (another tab's sign-out: an account's own text that only this tab has wasn't named there, and stays, for that account)
      const t = typedIn(k, UNSAVED_PREFIX, sessionStorage);
      if (typedGoes(t, at, out, by, named) && !(how === "heard" && t.of && t.only)) sessionStorage.removeItem(k);
    }
  } catch {}
  // (a sign-out: what was typed in a computer's file after it was last asked about stays, and waits for who typed it. Heard late,
  //  with somebody signed in since, what all tabs share is theirs: `tab`)
  if (out && host === undefined && by.until !== undefined) try {
    for (const [s, prefix, who] of [[localStorage, FILE_KEPT_PREFIX, tab || (owner && owner !== by.of) ? null : by.of], [sessionStorage, UNSAVED_PREFIX, mine]] as const) if (who) for (const k of Object.keys(s)) if (k.startsWith(prefix)) {
      const t = typedIn(k, prefix, s);
      if (t.read && !t.of && (at(t.place) || at(t.from))) fileAside(s, k, who, t);
    }
  } catch {}
}
/** The tab's texts that are the only copy, where its storage had no room to say so with them (agents/page/kept-files.ts): one for all
 *  the page's programs. */
export const onlyInTab: Set<string> = ((globalThis as any)[Symbol.for("sagebrush.only-in-tab.v1")] ??= new Set());
/** What one of those texts is of, as far as it can be read: the place and path of its file, its draft's id, the computer it was typed on,
 *  the account whose file it is, what the file is called, when it was typed. */
export function typedIn(k: string, prefix: string, s: Storage): { place?: unknown; path?: unknown; id?: unknown; from?: unknown; of?: unknown; name?: unknown; at?: unknown; /** a tab's: there's no other copy */ only?: unknown; /** it was the only copy till then: when all tabs could first read it */ shared?: unknown; /** it can be */ read: boolean } {
  // (a storage that gives no answer throws: then nothing is deleted, and it isn't known)
  const text = s.getItem(k);
  let place: unknown, path: unknown, id: unknown, v: any;
  try { [place, path, id] = JSON.parse(k.slice(prefix.length)); } catch {}
  try { v = JSON.parse(text!); } catch {}
  return { place, path, id: id ?? v?.page, from: v?.from, of: v?.of, name: v?.name, at: v?.at, shared: v?.shared, only: v?.only ?? (s === sessionStorage && onlyInTab.has(k) ? 1 : undefined), read: !!v && typeof v === "object" };
}
/** Whether it goes: that of a file of a computer's as `at` says; that of an account's own file only as that account signs out
 *  (`out`, `by`), and not what was typed after that, nor what only another tab had as the question looked (`named`: the drafts of the tab
 *  that asked, which it read there too). One that can't be read stays. */
const typedGoes = (t: ReturnType<typeof typedIn>, at: (p: unknown) => boolean, out: boolean, by: By, named?: Set<unknown>): boolean =>
  t.read && !(out && by.until !== undefined && typeof t.shared === "number" && t.shared >= by.until && !named?.has(t.id)) && !(out && by.until !== undefined && typeof t.at === "number" && t.at > by.until) && (t.of ? out && t.of === by.hash : at(t.place) || at(t.from));
/** The drafts of such text (agents/page/kept-files.ts): the note that one is in its file, or let go of, and the lock its page holds
 *  while it's open, each with the draft's own name after it, which is its id, or for an id of the earlier kind, one for all files of
 *  a page, that and its record's. */
export const DRAFT_SETTLED = "sb-draft-settled:", DRAFT_LOCK = "sb-file-kept-";
export function draftTag(id: string, key: string): string {
  if (id.includes("-")) return id;
  let n = 0;
  for (let i = 0; i < key.length; i++) n = (Math.imul(n, 31) + key.charCodeAt(i)) >>> 0;
  return `${id}-${n.toString(36)}`;
}
/** Where a sign-out tells this site's other tabs. */
export const FORGET_CHANNEL = "sagebrush-hosts-forget";
/** The localStorage key a sign-out sets for a moment, for a tab that doesn't hear the channel. */
export const FORGET_MARK = "sb-hosts-forget";
/** The localStorage key with the id of the account these hosts are of: the last one seen signed in here. */
export const OWNER_KEY = "sb-hosts-owner";
/** The localStorage key of a sign-out that has begun and isn't known to be over: {at, of, gone}, when, the account these
 *  hosts were of ("" if not known), and that what it deletes is known to be gone. */
export const LEAVING_KEY = "sb-hosts-leaving", LEAVING_MS = 60_000;
type Leaving = { at: number; of: string; /** when what it takes was last looked at, for its question: what is typed after that stays */ saw?: number; /** …and as the files say it */ hash?: string; gone?: true; keep?: true };
/** Whether a sign-out that has begun takes the private links' keys: only one that asked the person about them (`keep`: it didn't). */
const takesKeys = (p: Leaving | null): boolean => !!p && !p.keep;
/** Set as an account is first seen signed in here with none known before: what the global copy (GLOBAL_DB) has from this
 *  browser was written while nobody was signed in. Whose it is the person says first (agents/page/global-whose.ts); until
 *  then it's given to no host and no agent, and only their answer, or a sign-out they chose, deletes it. Or OF and an
 *  account's id: what that account wrote and no host had, as a host was paired once its sign-in had run out (ownerLeft).
 *  It's shut for everybody but that account, and goes when another one signs in. */
export const COPY_WHOSE = "sb-global-whose", COPY_ASK = "sb-global-ask";
/** that an agent in this page is given the person's decisions: said once (agents/page/global.ts) */
export const COPY_TOLD = "sb-global-told";
export const copyWaits = (): boolean => { if (links.unmarked?.waits) return true; try { return localStorage.getItem(COPY_WHOSE) !== null; } catch { return false; } };
const OF = "of:";
/** The account that what waits is known to be of; null: nobody's yet (or nothing waits). */
export const copyOf = (): string | null => { try { const m = localStorage.getItem(COPY_WHOSE); return m?.startsWith(OF) ? m.slice(OF.length) : null; } catch { return null; } };
/** They have answered (or there was nothing to ask about). */
export const copySettled = () => { if (links.unmarked) links.unmarked.waits = false; try { localStorage.removeItem(COPY_WHOSE); } catch {} };
/** They said to delete it. True when it's known to be gone. */
export const dropCopy = () => deleteDb(GLOBAL_DB, true);

/** Dispatched on window once this tab has dropped its host links, for whatever shows the hosts. Its detail is "other"
 *  when that was because another account is signed in here now (ownerSeen); "taken over" when that is so too, and this tab
 *  was somebody else's till now, so what they had open goes as at a sign-out; else "signed out". */
export const HOSTS_FORGOTTEN = "sb-hosts-forgotten";

/** Whose this browser's hosts are, once asked: the signed-in account's ("in"); nobody is signed in ("out") or the site
 *  gave no answer ("none"), so they stay; "unsure": they couldn't be settled, so nothing is shown or paired. */
export type Whose = "in" | "out" | "none" | "unsure";
/** The site's answer about who is signed in (../account.ts). */
export type Answer = { state: "none" | "out" } | { state: "in"; id: string };
type Links = { /** this module has begun in this page */ begun?: boolean; /** what is done once the storage's own word of a sign-out is here too (heard) */ again?: () => void; open: Set<() => void>; undo: ((over: boolean) => unknown)[]; undoNow: (() => unknown)[]; epoch: number; listening: boolean; chan?: BroadcastChannel;
  /** whose hosts these are, asked or known; still being asked; the last answer, till hosts are forgotten; the account this tab knows itself to be; the storage's owner as the page loaded */
  owner?: Promise<Whose>; asking?: boolean; whose?: Whose; me?: string; loaded?: string;
  /** who the site last said is signed in, also while the hosts here can't be made theirs yet (the old key's deletion) */
  said?: string;
  /** the account another tab said is signed in, while this one was asking the site */
  named?: string;
  /** the last words of other tabs' that were heard (each comes twice, by the channel and by the storage) */
  words: string[];
  /** a word of another tab's is being heard by the channel, which may be ahead of the storage */
  ahead?: boolean;
  /** how many sign-outs are known to be over (settled, signedOut) */
  outs: number;
  /** how many of the epochs were sign-outs */
  ended?: number;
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
 *  tab's view of the storage; `now`: it doesn't, so at once.
 *  `undo` is told whether it's a sign-out (`over`), or that another account is signed in now. */
export function undoOnForget(undo: (over: boolean) => unknown, now = false): void { (now ? links.undoNow : links.undo).push(undo as () => unknown); }

/** Bumped by every forget: a connection still getting ready (no socket yet, so not tracked) opens none, and a pairing
 *  under way keeps nothing. */
export const linkEpoch = (): number => links.epoch;
/** How many of them were sign-outs, not another account signed in. */
export const signOutsHere = (): number => links.ended ?? 0;

/** Close every host connection in this tab: its own sign-out, or (`heard`) another tab's, when this tab's own late
 *  writes are taken back too. */
function dropLinks(heard = false, why: "signed out" | "taken over" | "other" = "signed out", by?: By) {
  links.epoch++;
  if (why === "signed out") links.ended = (links.ended ?? 0) + 1;
  links.whose = undefined;
  // (what this tab knew of who is signed in may be over: asked again at the next use)
  if (why !== "other") { links.me = links.said = undefined; if (!links.asking) links.owner = undefined; }
  // (the latest write first: a key goes only once the record made with it has. A moment later, for this tab may hear of
  //  the sign-out before its own view of the storage has: a list written from the old view would bring records back)
  const undo = links.undo.splice(0).reverse(), now = links.undoNow.splice(0);
  if (heard) for (const f of now) { try { f(); } catch {} }
  if (heard && undo.length) setTimeout(() => { for (const f of undo) { try { f(why === "signed out"); } catch {} } }, 1000);
  const all = [...links.open];
  links.open.clear();
  for (const close of all) { try { close(); } catch {} }
  try { if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(HOSTS_FORGOTTEN, { detail: why })); } catch {}
  // (in each tab, after what it showed of them has gone: a file's tab going keeps its unsaved text first. Some paired
  //  since (heard late, or this tab was somebody else's till now): only this tab's own)
  let anew = false;
  try { anew = localStorage.getItem(HOSTS_KEY) !== null; } catch {}
  // (what this tab has is of the account its page was of)
  // (another account is in, as another tab says or the site: what all tabs share is done as its owner changes, and may be that
  //  account's by now)
  forgetKept(undefined, anew || why === "taken over" || (heard && why !== "signed out"), undefined, why === "signed out", why === "signed out" ? by : { of: tabOf() || by?.of || null, hash: accountsSeen().who }, heard ? "heard" : undefined);
  // (the channel's word, and the storage is still seen as it was: once its own word of it has come, all that came before that is seen)
  links.again = anew && links.ahead && why === "signed out" ? () => { try { if (localStorage.getItem(HOSTS_KEY) === null) forgetKept(undefined, false, undefined, true, by, "heard"); } catch {} } : undefined;
  setTabOf("");
}

/** Another tab forgot the hosts, and says why in `word` (forgetNow): a sign-out, or an account that is signed in now. */
function heard(word: unknown) {
  if (/^(other|forget|out) /.test(String(word))) { if (links.words.includes(String(word))) { const f = links.again; links.again = undefined; return f?.(); } links.words = [...links.words.slice(-7), String(word)]; }
  const done = /^out (\d+) (\S+) (.*)$/s.exec(String(word));
  if (done) return signedOut(done[3], Number(done[1]), parseInt(done[2]));
  const nth = /^forget \S*-(\d+) /.exec(String(word))?.[1];
  // (one that came by while no page was here to hear it is done first)
  if (nth) { missedOuts(Number(nth)); setTabOuts(Math.max(tabOuts() ?? 0, Number(nth))); }
  const id = /^other \S+ (.*)$/s.exec(String(word))?.[1], said = /^forget (\d+)\S*(?: (\S*) (\S*))?$/.exec(String(word));
  // (this tab's own account, and this tab already knows it: what's here is that person's)
  if (id && id === links.me) return;
  if (id && links.asking) links.named = id;
  // (nobody's in particular (ownerLeft), or still being asked: the answer says whose this tab is; or it's who the site
  //  told this tab too, so a link they're asked about here is their own. Else it's somebody else's, left open)
  dropLinks(true, id === undefined ? "signed out" : id === "" || links.asking || id === links.said ? "other" : "taken over", id === undefined ? { of: said?.[2] || null, hash: said?.[3] ?? "", until: said ? Number(said[1]) : undefined } : undefined);
}

/** Another tab says that the sign-out begun at `from` is over: nobody is signed in. An answer on its way here is asked for
 *  again (stamp), and what this tab kept of `id` since, just after that tab forgot everything, is taken back. (Not when
 *  that was said a while ago, to a tab that was asleep: the owner here may be a newer sign-in's.) */
function signedOut(id: string, from: number, when: number) {
  links.outs++;
  if (links.kept?.id !== id || links.kept.at < from) return;
  links.kept = undefined;
  const by = { of: id, hash: "", until: from };
  if (Date.now() - when > 5000) return dropLinks(true, "signed out", by);
  if (ownerNow() !== id) return;
  try { localStorage.removeItem(OWNER_KEY); } catch {}
  dropLinks(true, "signed out", by);
}

function listen() {
  if (links.listening) return;
  links.listening = true;
  try {
    if (typeof BroadcastChannel !== "undefined") {
      links.chan = new BroadcastChannel(FORGET_CHANNEL);
      links.chan.onmessage = (e) => { links.ahead = true; try { heard(e.data); } finally { links.ahead = false; } };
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

/** The kinds of records that nobody wrote: what was opened, and in which order things are listed. Nobody is asked whose those are. */
export const BY_ITSELF: ReadonlySet<string> = new Set(["seen", "order"]);
const localOnly = (x: Copied) => !x.from && !x.there && !x.rec?.data?.linked;
/** What was opened here, noted by itself: nobody is asked about that. (That they removed something of it is a change.) */
const onlySeen = (x: Copied) => x.rec?.kind === "seen" && Array.isArray(x.rec.data?.items) && !x.rec.data.items.some((y) => y?.kind === "gone");

/** Whether something the person or this page's agents wrote for all their agents (agents/global/db.ts) is in this browser
 *  only, as no host has it: a sign-out deletes it for good. Null: that can't be told, as the browser doesn't answer in 3 s
 *  or can't read what it has; then the person is asked too. (Not that a host works with the others: this page said that by
 *  itself, and says it again.) */
export const onlyHere = (): Promise<boolean | null> => anyKept((x) => localOnly(x) && !onlySeen(x));

/** What an explicit sign-out would lose. Count across all batches in one read, without keeping any titles or text.
 *  The copy replaces old marks (global/copy.ts, tidy). Count a bookmark once per address, and an unsent removal
 *  as a change, not a bookmark. If the read stops, don't show a partial count. */
export async function lossAtSignOut(): Promise<{ bookmarks: number; other: boolean } | null> {
  const marks = new Set<string>();
  let other = false;
  const how = await through("readonly", (rows) => {
    for (const x of rows) {
      if (!localOnly(x)) continue;
      if (x.rec?.kind === "mark" && !x.rec.data?.gone) marks.add(x.rec.of ?? x.id);
      else if (onlySeen(x)) continue;
      else other = true;
    }
    return true;
  });
  return how === "stopped" ? null : { bookmarks: marks.size, other };
}

/** Whether this browser has any of what all the person's agents share (which hosts work together isn't that). Null: as above. */
export const copyKept = (): Promise<boolean | null> => anyKept((x) => x.rec?.kind !== "host");
/** Made without its tables, as a page before this one could leave it: it holds nothing, and nothing can be kept in it. */
const hollow = (db: IDBDatabase): boolean => !db.objectStoreNames.contains("records");
type Copied = { id: string; from?: unknown; there?: unknown; rec?: { kind?: unknown; of?: string; data?: { linked?: unknown; gone?: unknown; items?: { kind?: unknown }[] } } };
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
const keepOnlyHere = async (turn: AbortSignal): Promise<boolean> => (await through("readwrite", (l, t, first) => {
  if (first) t.objectStore("meta").delete("told");
  for (const x of l) if (!localOnly(x)) t.objectStore("records").delete(x.id);
  return true;
}, turn)) !== "stopped";

/** The keys, the copies of the chats, of the hosts' files and of the global records, what opens the folders saved in Cloud, and the private links' keys: true
 *  when all are known to be gone (`sure`, as for deleteDb). Records whose they are the person hasn't said yet stay, but at a sign-out,
 *  which has asked about them.
 *  `keys`: the private links' too. Only a sign-out that has said so takes them: not another account's sign-in, nor an account's
 *  deletion (they may be somebody else's), for nobody can bring a key back (account.ts: othersKeys, forgetDeleted). */
const deleteAll = async (sure = false, stays = copyWaits() && copyOf() === null, keys = true) => (await Promise.all([deleteDb(DEVICE_DB, sure), deleteDb(HOST_CHATS_DB, sure), deleteDb(HOST_FILES_DB, sure), deleteDb(HOST_COPIES_DB, sure), !keys || deleteDb(LINK_KEYS_DB, sure), stays || deleteDb(GLOBAL_DB, sure)])).every(Boolean);

/** The drafts of the computers' .tex files going, at a sign-out (forgetNow). */
let texGoes: Promise<unknown> = Promise.resolve();
/** This tab's part at once, and the other tabs told (at a sign-out whose it was too: another tab's
 *  view of the storage may be a moment old): `id`, the account that is signed in now (none: a sign-out; "":
 *  nobody, for what is about to be paired here, which goes on). `how`: the sign-out was begun in another tab, whose question can't
 *  have named what only this one has, or by a page before this one. */
function forgetNow(id?: string, how?: "heard") {
  // (a sign-out takes what is of the account that was here as it began)
  const other = id !== undefined, p = leaving(), out = !id && (!other || !!p), who = out && p ? p.of || null : ownerNow(), by: By = out && p ? { of: who, hash: p.hash ?? "", until: p.saw ?? p.at } : { of: who, hash: accountsSeen().who }, others = (x: any) => typeof x?.of === "string" && !!x.of && x.of !== who;
  // (the account's own, typed since it was last asked about)
  const since = (x: any) => by.until !== undefined && !!x?.of && x.of === who && typeof x.at === "number" && x.at > by.until;
  let computers: string[] = [];
  if (out) try { computers = (JSON.parse(localStorage.getItem(HOSTS_KEY) ?? "[]") as { id?: unknown }[]).flatMap((r) => (typeof r?.id === "string" ? [r.id] : [])); } catch {}
  // (its number before all else: a tab that loads in the midst of it finds that, or the account still)
  const until = out ? by.until ?? Date.now() : Date.now(), salt = Math.random().toString(36).slice(2), said = () => outSaid(salt, { of: who ?? "", hash: by.hash, until });
  if (!other) said();
  // (the records first, so whatever shows the hosts, told by dropLinks, finds none)
  try { localStorage.removeItem(HOSTS_KEY); } catch {}
  forgetKept(undefined, false, undefined, out, by, how);
  for (const k of [HOSTS_ACCOUNT, HOSTS_ALONE, HOSTS_LET_IN, HOSTS_TOLD, HOST_CHAT_LISTS, HOST_CHAT_PINS, HOST_ANSWERED, HOST_CHAT_CHOICE, HOST_NEW, HOST_READER, HOST_MODELS, NOTICES_KEY, NOTICES_TOLD, NOTICES_OFFERED]) { try { localStorage.removeItem(k); } catch {} }
  try { sessionStorage.removeItem(HOST_DRAFT); sessionStorage.removeItem(BOARD_DRAFTS); sessionStorage.removeItem(HOST_TERMS); sessionStorage.removeItem(NOTE_DRAFTS); } catch {}
  if (out) {
    if (removedHere()?.of === who) notRemoved();
    try { localStorage.removeItem(OWNER_KEY); } catch {}
    try { for (const x of asideHere()) if (x.of === who && !(by.until !== undefined && (x.at > by.until || x.v.shared >= by.until))) x.s.removeItem(x.k); } catch {}
    // (another account's stay, for it alone; a record that can't be read, too)
    editor(false)(HOST_SENT, (v) => (Array.isArray(v) ? v.filter((x) => (others(x) || since(x)) && !x.done) : v));
    copySettled(); links.unmarked = undefined;
    try { localStorage.removeItem(COPY_TOLD); } catch {}
    // (this browser's own chats' words in it stay, as their drafts do; those for a chat that wasn't made yet, a host's
    //  maybe, go)
    let own: unknown[] = [];
    try { const v = JSON.parse(localStorage.getItem(HOST_EARLY) ?? "[]"); if (Array.isArray(v)) own = v.filter((x) => others(x) || since(x) || (typeof x?.chat === "string" && !!x.chat && !isNewHostChat(x.chat) && !isHostChat(x.chat))); else throw 0; } catch { own = [null]; }
    try { if (own[0] === null) {} else if (own.length) localStorage.setItem(HOST_EARLY, JSON.stringify(own)); else localStorage.removeItem(HOST_EARLY); } catch {}
  }
  if (!out) forgetSent();
  dropLinks(false, other ? "other" : "signed out", by);
  // (after the editors open here have let go of theirs)
  if (out) texGoes = Promise.all([texGoes, texTypedGone(computers, [...(by.hash ? [by.hash] : []), ""], by.until)]);
  // (the word of a sign-out that another tab began, and this one ends, has no number: a tab that misses it does nothing, and its text stays)
  const when = `${until}-${Math.random()}`, nth = other ? 0 : said();
  if (nth) setTabOuts(nth);
  tell(other ? `other ${when} ${id}` : `forget ${when}-${nth} ${who ?? ""} ${by.hash}`);
}
/** The last sign-outs, numbered: a page that loads while another tab signs out may hear no word of it, and does its tab's part of it
 *  as it starts. By their number and the tab's, whatever the clock says: each reaches what the tab had before it, once.
 *  Nothing in it says whose it was: a tab that has the account's id, and texts with its hash, knows them again by `id` and `hash`. */
const OUTS_KEY = "sb-hosts-outs", TAB_OUTS = "sb-tab-outs", OUTS = 8;
type Out = { n: number; until: number; salt: string; id: number; hash: number };
const again = (salt: string, s: string): number => { let n = 0x811c9dc5; for (const c of salt + s) n = Math.imul(n ^ c.codePointAt(0)!, 0x01000193); return n >>> 0; };
const outsSaid = (): Out[] => { try { const v = JSON.parse(localStorage.getItem(OUTS_KEY) ?? "[]"); return Array.isArray(v) ? v.filter((x) => ["n", "until", "id", "hash"].every((k) => typeof x?.[k] === "number") && typeof x.salt === "string") : []; } catch { return []; } };
const lastOut = (): number => outsSaid().reduce((n, x) => Math.max(n, x.n), 0);
/** The last one this tab has done its part of; null: that isn't known. */
const tabOuts = (): number | null => { try { const v = sessionStorage.getItem(TAB_OUTS); return v !== null && /^\d+$/.test(v) ? Number(v) : null; } catch { return null; } };
const setTabOuts = (n: number): boolean => { try { sessionStorage.setItem(TAB_OUTS, String(n)); return true; } catch { return false; } };
/** This tab's own sign-out, kept for the others: its number. Once, by its `salt`: asked again, it's kept if there was no room before. */
function outSaid(salt: string, x: { of: string; hash: string; until: number }): number {
  const had = outsSaid().find((o) => o.salt === salt);
  if (had) return had.n;
  const n = Math.max(lastOut(), tabOuts() ?? 0) + 1;
  try { localStorage.setItem(OUTS_KEY, JSON.stringify([...outsSaid(), { n, until: x.until, salt, id: again(salt, x.of), hash: again(salt, x.hash) }].slice(-OUTS))); } catch {}
  return n;
}
/** Those this tab has missed, before number `till`: what of its own they take goes, as if it had heard them. What can't be told stays:
 *  a tab that doesn't say which it knows, one that can't note it, an account's that isn't the tab's. */
function missedOuts(till = Infinity): void {
  const had = tabOuts(), its = outsSaid().filter((x) => had !== null && x.n > had && x.n < till), id = tabOf();
  if (had !== null && !its.length) return;
  if (!setTabOuts(its.length ? Math.max(...its.map((x) => x.n)) : lastOut())) return;
  const whose = new Set<string>();
  try { for (const k of Object.keys(sessionStorage)) if (k.startsWith(UNSAVED_PREFIX)) { const { of } = typedIn(k, UNSAVED_PREFIX, sessionStorage); if (typeof of === "string") whose.add(of); } } catch {}
  for (const x of its) if (id && x.id === again(x.salt, id)) { forgetKept(undefined, true, undefined, true, { of: id, hash: [...whose].find((h) => x.hash === again(x.salt, h)) ?? "", until: x.until }, "heard"); if (till === Infinity) setTabOf(""); }
}
/** Tell the other tabs (on this tab's own channel, which doesn't hear its own message: this tab has done its part). */
function tell(word: string) {
  try { links.chan?.postMessage(word); } catch {}
  try { localStorage.setItem(FORGET_MARK, word); localStorage.removeItem(FORGET_MARK); } catch {}
}

let looked: number | null = null;
/** What a sign-out would take is looked at now, for its question (going.ts); null: there is none. */
export const lookedAt = (at: number | null): void => { looked = at; };
/**
 * Forget every host this browser is paired with: this tab's host connections closed, the other tabs told to close
 * theirs, the host records (the pinned host keys) removed, and this browser's device key deleted. Called by sign-out
 * before the page reloads. All but the key's deletion is done as this returns its promise, which settles in a few
 * seconds at most. Never throws; safe with nothing paired, and when called again.
 * `ask` asks the site to sign out: at once, not after the key's deletion, which a browser's storage can leave unanswered.
 * Once that has ended, well or not, `read` asks it who is signed in now: that says what becomes of what was kept and
 * paired here meanwhile (at the top).
 * `theirs`: what is here is still another account's than who signs out (forgetNow).
 * `keysToo`: false where the person wasn't asked about the private links' keys: they all stay, also as it's gone on with later.
 */
export async function forgetHosts(ask?: () => Promise<unknown>, read?: () => Promise<Answer>, keysToo = true, theirs = false): Promise<void> {
  // (one that did ask, and isn't over, goes on as it was answered)
  const from = Date.now(), before = leaving(), keep = !keysToo && !takesKeys(before);
  if (ask) try { localStorage.setItem(LEAVING_KEY, JSON.stringify({ at: from, of: theirs ? "" : ownerNow() ?? links.said ?? before?.of ?? "", hash: accountsSeen().who, ...(looked !== null ? { saw: Math.min(looked, from) } : {}), ...(keep ? { keep } : {}) })); } catch {}
  looked = null;
  forgetNow();
  const gone = deleteAll(undefined, undefined, !keep);
  void gone.then((sure) => { const p = leaving(); if (sure && p?.at === from) try { localStorage.setItem(LEAVING_KEY, JSON.stringify({ ...p, gone: true })); } catch {} });
  if (ask) {
    try { await ask(); } catch {}
    for (let i = 0; read && i < 4; i++) {
      const at = stamp(), a = await read().catch((): Answer => ({ state: "none" })), p = leaving();
      if (a.state === "out" && (await settled(at, from, keep)) === "changed") continue;
      // (the same person: this sign-out is over, not one begun since in another tab. Somebody else: ownerSeen's)
      if (a.state === "in" && p?.at === from && p.of === a.id) stay();
      break;
    }
  }
  await gone; await texGoes;
}

function leaving(): Leaving | null {
  try { const v = JSON.parse(localStorage.getItem(LEAVING_KEY) ?? "null"); return v && typeof v.at === "number" && typeof v.of === "string" ? v : null; } catch { return null; }
}
/** Whether a sign-out has begun in this browser, in any tab, and isn't known to be over: what the site says of who is
 *  signed in is no answer to act on till it is (page/linux-may.ts). */
export const signingOut = (): boolean => leaving() !== null;
const stay = () => { try { localStorage.removeItem(LEAVING_KEY); } catch {} };

/** The site says, asked at `at`, that nobody is signed in, and a sign-out had begun (here, at `from`; else in another tab
 *  or a page before): all that is here goes, and the sign-out is over once the keys are known to be gone. As ownerSeen:
 *  false when they aren't, "changed" when the answer is out of date. */
const settled = (at: string, from?: number, keep = false) => inTurn<boolean | "changed">(async (mine, turn) => {
  if (stamp() !== at) return "changed";
  const p = leaving(), was = ownerNow();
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
    if (!p) try { localStorage.setItem(LEAVING_KEY, JSON.stringify({ at: from, of: was, ...(keep ? { keep } : {}) })); } catch {}
    if (was !== null || hostsHere()) forgetNow(from === undefined ? "" : undefined, from === undefined ? "heard" : undefined);
    const now = stamp();
    if (!(await deleteAll(true, lost || undefined, p ? takesKeys(p) : !keep))) return false;
    if (!mine() || stamp() !== now) return "changed";
    stay();
  }
  links.outs++;
  // (what was typed since the last look at it stays in a tab that hears this, too)
  tell(`out ${p?.saw ?? from ?? p?.at ?? Date.now()} ${Date.now()}-${Math.random()} ${was ?? p?.of ?? ""}`);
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
/** Whether words typed at `at` that are account `of`'s (its id) have been out of sight for their 30 days (../signed-in.ts). */
export const wordsHiddenLong = (at: number, of: string): boolean => hiddenLong(at, `id:${of}`, of === ownerNow() && !copyHidden());
/** The same of text in a computer's file here, which doesn't say whose it is: the account's that the computers are of. */
export const typedHiddenLong = (at: number): boolean => { const o = ownerNow(); return o ? wordsHiddenLong(at, o) : at <= Date.now() - 30 * 86_400_000; };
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
/** Whether that account is the one here now, for certain: in this browser and in this tab. */
export const isHere = (of: string): boolean => !!of && of === ownerNow() && of === tabOwner() && !inDoubt();
/** What was nobody's is the account's that the hosts are of now. */
const tabNow = () => { if (!tabOf()) setTabOf(ownerNow() ?? ""); };
// (a browser that keeps no storage for this page: even asking for sessionStorage throws, so only inside a try)
if (typeof window !== "undefined") {
  // (once in a page: each of its files that has this module in it begins it again)
  if (!links.begun) {
    links.begun = true;
    missedOuts();
    const gone = removedHere();
    if (gone) apartGone(gone);
    if (tabOf() && tabOf() !== ownerNow()) { forgetKept(undefined, true); setTabOf(""); }
    tabNow();
    othersApart();
  }
  window.addEventListener("storage", (e) => { if (e.key === OWNER_KEY) tabNow(); });
  // (another tab has read that this browser was removed: what this one has goes as well)
  window.addEventListener("storage", (e) => { const r = e.key === REMOVED_KEY && e.newValue !== null ? removedHere() : null; if (r && r.of === (tabOf() || ownerNow())) typedGone(r); });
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
  const p = leaving(), kept = ownerNow(), was = kept ?? (p?.of || null), other = was !== null && was !== id;
  // (its deletion was done, so what's written for all agents, and on no host, was written signed out: as in `settled`)
  const lost = kept === null && !!p?.gone && !copyWaits();
  if (lost && ((await onlyHere()) === null || !(await keepOnlyHere(turn)))) return false;
  if (!mine() || stamp() !== at) return "changed";
  if (other) {
    forgetNow(id);
    const now = stamp();
    if (!(await deleteAll(true, lost || undefined, takesKeys(p)))) return false;
    if (!mine() || stamp() !== now) return "changed";
  // (another tab has taken it already, and its word may still be on its way: this one takes it over as if it had come)
  } else if (tabOf() && tabOf() !== id) dropLinks(true, "other");
  // (what waits for one account goes as another one is here)
  const of = copyOf();
  if (of !== null && of !== id) {
    const now = stamp();
    if (!(await dropCopy())) return false;
    if (!mine() || stamp() !== now) return "changed";
    copySettled();
  }
  // (none known before: what was written here till now, nobody was signed in for. Also with nothing there a moment ago: it may
  //  have come since, and a copy that has nothing isn't asked about)
  const nobodys = was === null || lost;
  if (nobodys && links.unmarked?.waits) links.unmarked.id = id;
  else if (nobodys && !copyWaits() && links.unmarked?.id !== id) {
    // (a full storage: it waits in this page all the same, and no owner is kept either, so the next page asks again)
    try { localStorage.setItem(COPY_WHOSE, "1"); } catch { links.unmarked = { id, waits: true }; }
    try { if (typeof window !== "undefined") window.dispatchEvent(new Event(COPY_ASK)); } catch {}
  }
  wordsOver();
  // (a full storage: the last one's id goes all the same, and the hosts are the first account's seen after)
  if (kept !== id && !(nobodys && links.unmarked?.waits)) try { localStorage.removeItem(OWNER_KEY); localStorage.setItem(OWNER_KEY, id); } catch {}
  if (was === null) giveEarly(id);
  othersApart();
  wordsBack(id);
  wordsOver(); // (the day what was set aside just now was hidden)
  if (of === id) try { if (typeof window !== "undefined") window.dispatchEvent(new Event(COPY_ASK)); } catch {}
  // (whatever the tab was marked with as it waited: what it has from here on is this account's. Nobody's where the storage
  //  is full and the account couldn't be written: the next page here asks anew, and what was typed stays)
  setTabOf(ownerNow() === id ? id : "");
  hiddenLong(0, `id:${id}`, true); // (from here on no day of it runs)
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
  if (!(await deleteAll(true, copyWaits(), takesKeys(leaving()))) || !mine() || ownerNow() !== was) return false;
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
