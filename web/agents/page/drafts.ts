// The Agents page (web/agents/page.ts): the composer's drafts.
import type { Thread } from "../../workspace/agent-chat/events";
import { hooks } from "./hooks";
import { chatStore, current, state, storeFailed, storeWaiting } from "./session";
import { over } from "./left";
import { follow, mend, readKept, writeKept } from "./kept-together";
import { STORE, dictation, draftOf, editor, hostAgents, setDraftOf } from "./state";
import { fitComposer } from "./composer-size";
import { INDEX_KEY } from "../../workspace/agent-chat/thread-store";
import { DRAFTS_KEY, HOST_CHAT_LISTS, HOST_EARLY, HOST_NEW, HOSTS_FORGOTTEN, HOSTS_KEY, isHostChat, isNewHostChat, ownerNow } from "../../workspace/hostlink/sign-out";

// The composer's draft, by chat, in this browser (as CoCalc keeps one, #1615): kept as it is typed, back when its chat is
// shown again (after another chat, Files or a reload), gone once sent. One localStorage record; each chat's draft is
// written alone into the record as read then, so another tab's drafts of other chats stay; and one of the same chat that
// another tab wrote and this one never had is neither written over nor taken away (apart, below). Bounded, so the chats'
// own record has room, both bounds measured as stored (JSON, its escapes counted): a draft over draftMax, or one there's
// no room for within draftsMax beside all that's stored, isn't kept; so too where the storage is full or unavailable.
// Said at the box, and it stays in this tab, over a switch to other chats, while the page is open. It's written again as
// the person types in that box, never by itself. A stored draft goes only when it's sent or cleared, or with its chat:
// none makes way for another.
const DRAFTS = DRAFTS_KEY;
// (the next UI keeps its chats in a store of their own, so the drafts have more room here; the classic page's are beside them)
// Two tabs that write in the same moment: page/kept-together.ts.
// (a text said not to be kept may be since; and this page's words put back are an open page's)
follow([DRAFTS, HOST_EARLY], () => { if (readEarly().some((e) => e.page === page)) hold(); if (unkept.size || draftsPending.size) sayWhich(); });
const draftMax = () => (chatStore ? 512 : 64) * 1024;
const draftsMax = () => (chatStore ? 1024 : 512) * 1024;
export function readDrafts(text?: string | null): Record<string, string> {
  const d: Record<string, string> = Object.create(null);
  try {
    const v = JSON.parse((text === undefined ? readKept(DRAFTS) : text) ?? "{}");
    if (v && typeof v === "object" && !Array.isArray(v)) for (const [k, t] of Object.entries(v)) if (typeof t === "string") d[k] = t;
  } catch {}
  return d;
}
// (drafts not written yet, and those that can't be: here, so a chat shows its own again)
export const draftsPending = new Map<string, string>();
/** the ones too long to be written, waiting there though their chat's other changes have been */
const tooLong = new Set<string>();
/** Each chat's draft as this tab last read or wrote it: one stored there that is another was written in another tab. */
const had = new Map<string, string>();
/** The browser lets this site store nothing: what stands in for it goes with the page (first-paint.js). */
const off = () => localStorage.onlyHere === true;
// (what another tab's write has just taken out of what this one wrote is put back first)
const kept = (id: string) => { mend(DRAFTS); const t = readDrafts()[id] ?? ""; had.set(id, t); return t; };
// (Where the stored draft is another tab's, what's typed here stays in draftsPending, and is kept beside it as this page's
//  words (HOST_EARLY), which follow that draft once this page is closed; the draft itself once that one is gone.)
// What has left a box, or came to one: gone from where it was only once it's where it's kept now, as read back from there. A
// browser may die between the two, or its storage be full; then both have it, or the first alone.
/** messages that left a chat's box and aren't known to be kept elsewhere yet: its stored draft has them still, above what's
 *  typed there since */
const onWay = new Map<string, { text: string; kept: () => boolean }[]>();
/** a chat's draft that is under its new id, once it's stored there: from the one to the other */
const moving = new Map<string, string>();
/** words given to a chat's box, by what they were: what is done once they're stored there (or gone from it) */
const given = new Map<string, { id: string; text: string; then: () => void }>();
/** the page goes: what waits a moment to be written is written now */
let going = false;
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => { going = true; }, true);
  window.addEventListener("pageshow", () => { going = false; });
  // (nothing of a host's is written again after a sign-out)
  window.addEventListener(HOSTS_FORGOTTEN, () => { for (const id of new Set([...onWay.keys(), ...moving.keys(), ...[...given.values()].map((x) => x.id)])) if (ofHost(id)) forgetWay(id); });
}
/** A chat that's gone: no word of it is waited for. */
export function forgetWay(id: string) { onWay.delete(id); moving.delete(id); for (const [from, to] of moving) if (to === id) moving.delete(from); for (const [k, x] of given) if (x.id === id) given.delete(k); }
/** A message leaves this chat's box: its stored draft has it till `kept` says that it's kept elsewhere, or that it's settled. */
export function staysTill(id: string, text: string, kept: () => boolean) {
  if (!draftsPending.has(id)) draftsPending.set(id, unsentIn(id));
  onWay.set(id, [...(onWay.get(id) ?? []), { text, kept }]);
  lookSoon();
}
/** …it's in the box again. */
export function cameBack(id: string, text: string) {
  const l = onWay.get(id), i = l?.findIndex((x) => x.text === text) ?? -1;
  if (i < 0) return;
  l!.splice(i, 1);
  if (!l!.length) onWay.delete(id);
  fresh.add(id);
}
/** Words that were just put in a chat's box: `then` once they're stored there, now if they are. `key`: what they were. */
export function onceStored(key: string, id: string, text: string, then: () => void) { given.set(key, { id, text, then }); lookGiven(); lookSoon(); }
/** …not after all: it was sent again, say. */
export const notStored = (key: string) => void given.delete(key);
/** Whether a chat's box would have these words after a reload. */
export const storedIn = (id: string, text: string) => off() || afterReload(id).includes(text.trim());
function lookGiven() {
  for (const [k, x] of [...given]) if (given.get(k) === x && (storedIn(x.id, x.text) || (!onWay.has(x.id) && !unsentIn(x.id).includes(x.text.trim())))) { given.delete(k); x.then(); }
}
let looking = 0;
/** (looked at again while there are any: room may have come, or a chat's record been written) */
function lookSoon(ms = 400) { if (!looking && (onWay.size || moving.size || given.size)) looking = window.setTimeout(() => { looking = 0; if (!over) flushDrafts(); lookSoon(2000); }, ms); }
/** A chat's box as it's stored: what is on its way out of it, then what's in it. */
const withWay = (id: string, t: string) => (onWay.get(id) ?? []).reduceRight((s, x) => (s.trim() === x.text.trim() || s.startsWith(`${x.text}\n\n`) ? s : s.trim() ? `${x.text}\n\n${s}` : x.text), t);
/** the chats typed in since the last write: what a write is for */
const fresh = new Set<string>();
/** when each was typed last */
const when = new Map<string, number>();
/** Closed pages' words that are in a chat's box here, and not yet stored as its draft: let go of once they are, or once
 *  the box was emptied (sent, taken out); never put in it a second time. */
const taken = new Map<string, Early[]>();
const same = (a: Early, b: Early) => a.chat === b.chat && a.page === b.page && a.text === b.text;
/** the chats that couldn't be stored (the classic UI's), to which no draft would come back */
const homeless = new Set<string>();
/** What this chat's box would have after a reload. */
export const afterReload = (id: string, d = readDrafts(), l = readEarly()): string =>
  off() || homeless.has(id) ? "" : below(d[id] ?? "", l.filter((e) => e.chat === id && ours(e)).sort((a, b) => a.at - b.at).map((e) => e.text));
/** Whether a text is in it, as it is here. */
const comesBack = (id: string, t: string, d = readDrafts(), l = readEarly()): boolean => `\n\n${afterReload(id, d, l)}\n\n`.includes(`\n\n${t}\n\n`);
/** Whether a draft is in this document alone: not written, or longer than one kept, or no room for it, or (in the classic
 *  UI) of a chat that couldn't be stored, to which nothing would bring it back; or typed before it's known whose the hosts
 *  are, and refused by a full storage. */
export const draftsUnkept = () => { const d = readDrafts(), l = readEarly(); return [...draftsPending].some(([id, t]) => !!t.trim() && !deleted(id) && !comesBack(id, t, d, l)) || (!!early.trim() && (off() || !l.some((e) => e.page === page && e.text === early))) || [...onWay].some(([id, w]) => w.some((x) => !x.kept() && !comesBack(id, x.text, d, l))) || [...unlisted].some(unlistedWords) || !!shownOnly?.(); };
/** Whether the words of a chat that isn't here are on the screen to be copied, and nowhere else. */
let shownOnly: (() => boolean) | null = null;
/** Whether a chat was deleted, here or in another tab: its words went with it. */
const deleted = (id: string) => !ofHost(id) && !state.threads.some((t) => t.id === id);
/** New chats for a host that the storage all tabs share had no room for: their words may be stored, but once this tab is
 *  closed no list has the chat they're for. Tried again (`relist`) as the person types, and as the page is left. */
let unlisted = new Set<string>(), relist = () => {}, relisting = false;
const unlistedWords = (id: string) => unlisted.has(id) && !!unsentIn(id).trim();
export function setUnlisted(ids: string[], again: () => void) { unlisted = new Set(ids); relist = again; sayUnkept(); }
function listAgain() { if (!unlisted.size || relisting || over) return; relisting = true; try { relist(); } finally { relisting = false; } }
let draftTimer = 0;
/** Why a chat's text isn't kept, as its last write found: said under the box while it's so. */
const unkept = new Map<string, string>();
type Why = "long" | "room" | "full" | "off";
const refused = new Map<string, Why>();
/** `older`: an earlier version of it is stored. */
const whyNot = (why: Why, older: boolean) => (why === "off" ? "This browser lets this site store nothing, so this text isn't kept." : why === "long" ? "This text is too long to be kept. Send it or make it shorter."
  : `${why === "room" ? "Your unsent texts have no more room in this browser, so this one isn't kept." : "This browser's storage is full, so this text isn't kept."} Send it, make it shorter, or clear an old draft and type here again.`)
  + (older && why !== "off" ? " Reloading the page brings back only an older version of it." : " Closing or reloading the page loses it.");
const UNLISTED = "This browser's storage is full, so this new chat is in this tab alone. Send your message, or clear an old draft and type here again. Closing the tab loses it.";
let said: HTMLElement | null = null;
// (leaving the page, or loading it again, with such a text in it: the browser asks first. A listener only while something
//  typed isn't stored: a page that has one is reloaded differently by the browser)
const leaving = (e: BeforeUnloadEvent) => { going = true; try { flushDrafts(); if (draftsUnkept()) { e.preventDefault(); e.returnValue = ""; } } finally { going = false; } };
const asks = () => { if (draftsPending.size || unlisted.size || early.trim() || shownOnly?.()) addEventListener("beforeunload", leaving); else removeEventListener("beforeunload", leaving); };
function sayUnkept() {
  asks();
  const why = (draftOf && (unkept.get(draftOf) || (unlistedWords(draftOf) ? UNLISTED : ""))) || "";
  // (first-paint.js may have said so already)
  said ??= document.querySelector("#draft-unkept");
  if (!said && !why) return;
  if (!said) {
    said = Object.assign(document.createElement("div"), { id: "draft-unkept" });
    said.setAttribute("role", "status");
    said.style.cssText = "font-size:12px;color:var(--muted);margin-top:4px";
    document.querySelector("#editor")?.after(said);
  }
  if (said.textContent !== why) said.textContent = why;
  said.hidden = !why;
}
const size = (d: Record<string, string>, l: Early[]) => JSON.stringify(d).length + (l.length ? JSON.stringify(l).length : 0);
/** Whether a chat that isn't this browser's is on a host: this tab's hosts have it, or the lists kept of them say so (a
 *  page that shows no hosts, or hasn't heard from them yet), or it's a new chat for one, in this tab or another, begun
 *  in the last week or still kept (HOST_NEW). */
export function onHosts(): (id: string) => boolean {
  let ids: Set<string> | null = null;
  const kept = () => { const s = new Set<string>(); try { for (const l of Object.values(JSON.parse(localStorage.getItem(HOST_CHAT_LISTS) ?? "{}"))) if (Array.isArray(l)) for (const c of l) s.add(c?.id); } catch {} try { for (const c of JSON.parse(localStorage.getItem(HOST_NEW) ?? "[]")) s.add(c?.id); } catch {} return s; };
  return (id) => !!hostAgents?.has(id) || (isNewHostChat(id) && Date.now() - parseInt(id.split("-")[1], 36) < 7 * 86_400_000) || (ids ??= kept()).has(id);
}
export function flushDrafts() {
  clearTimeout(draftTimer);
  draftTimer = 0;
  writeDrafts();
  lookGiven();
  listAgain();
  sayWhich();
}
/** Which texts aren't kept, as things are now. */
function sayWhich() {
  unkept.clear();
  const d = readDrafts(), l = readEarly();
  for (const [id, t] of draftsPending) if (t.trim() && !deleted(id) && !comesBack(id, t, d, l)) unkept.set(id, whyNot(off() ? "off" : refused.get(id) ?? "full", (!!d[id]?.trim() && d[id] === had.get(id)) || l.some((e) => own(e, id))));
  sayUnkept();
}
const hostsHere = () => { try { return !!JSON.parse(localStorage.getItem(HOSTS_KEY) ?? "[]").length; } catch { return false; } };
function writeDrafts() {
  // (a document that is over writes none: a draft's write also puts back its chat where the stored chats lack it, one
  //  deleted since included)
  if (over) return;
  for (const [id, l] of onWay) {
    const rest = l.filter((x) => !x.kept());
    if (rest.length === l.length) continue;
    if (rest.length) onWay.set(id, rest); else onWay.delete(id);
    fresh.add(id);
  }
  for (const to of moving.values()) if (draftsPending.has(to)) fresh.add(to);
  if (!draftsPending.size) return;
  mend(DRAFTS); mend(HOST_EARLY);
  // (what's written is made from these texts, whatever another tab writes meanwhile)
  const from = readKept(DRAFTS), from0 = readKept(HOST_EARLY), d = readDrafts(from), l0 = readEarly(from0);
  let l = l0;
  const beside = new Set<string>();
  // (what was typed since the last write, what's sent or cleared and still stored, and words beside another tab's draft.
  //  Not one that wasn't kept: it waits for the person to type in it)
  const now = [...draftsPending].filter(([id, t]) => fresh.has(id) || !t.trim() || homeless.has(id) || l0.some((e) => own(e, id) && e.text === t)).map(([id, t]): [string, string] => [id, withWay(id, t)]);
  fresh.clear();
  if (!now.length) return;
  const puts: [string, string][] = [];
  for (const [id, t] of now) {
    // (another tab's words, which these don't go on from (nor a closed page's this box has too): they stay. Nothing here, as after sending: nothing to keep)
    const theirs = d[id] ?? "";
    if (theirs.trim() && theirs !== had.get(id) && !t.startsWith(theirs) && !taken.get(id)?.some((e) => e.text === theirs)) {
      beside.add(id);
      if (!t.trim()) l = letGo(l, id); else puts.push([id, t]);
      continue;
    }
    // (sent, or taken out: the closed pages' words that were in it too)
    if (!t.trim()) l = letGo(l, id);
    if (!t.trim()) delete d[id];
    else puts.push([id, t]);
  }
  // (the chats as stored (another tab's newer ones too), and this tab's)
  let stored: Set<string> | null = null;
  let record: { threads: Thread[] } | null = null;
  // (the next UI: the store keeps every chat this tab has (a first visit's too, once anything happens in it), so a
  //  draft's chat is one it knows; the old key isn't written)
  if (chatStore) {
    stored = new Set([...chatStore.storedIds(), ...state.threads.map((t) => t.id)]);
    // (a chat with a draft that isn't stored yet (a first visit's chat, until something happens in it): written, so the
    //  draft comes back to its chat after a reload)
    const known = chatStore.storedIds();
    if (state.threads.some((t) => draftsPending.has(t.id) && !tooLong.has(t.id) && draftsPending.get(t.id)!.trim() && !known.has(t.id))) chatStore.save(state);
  } else try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? "null");
    if (v && Array.isArray(v.threads)) record = v;
    stored = new Set(record ? record.threads.map((t) => t?.id) : []);
    // (the classic page: the next UI's chats are kept in its own store, not in the old key; its index lists them, so
    //  their drafts stay for when the next UI is on again)
    try {
      const ix = JSON.parse(localStorage.getItem(INDEX_KEY) ?? "null");
      if (ix && Array.isArray(ix.threads)) for (const t of ix.threads) if (t && typeof t.id === "string") stored.add(t.id);
    } catch {}
  } catch {}
  // (a chat with a draft is stored too: a first visit's chat isn't until something happens in it, and its draft would
  //  come back to no chat. Added to the record as stored, not this tab's chats written over it, which would undo
  //  another tab's newer)
  const missing = stored && !chatStore ? state.threads.filter((t) => draftsPending.has(t.id) && !tooLong.has(t.id) && !stored!.has(t.id)) : [];
  if (missing.length) {
    try {
      // (and the chat shown here as the one shown: the person is in this tab; the record's own would undo a switch
      //  whose save comes before this write)
      localStorage.setItem(STORE, JSON.stringify(record ? { ...record, threads: [...record.threads, ...missing], current: state.current } : state));
      for (const t of missing) stored!.add(t.id);
    } catch {}
  }
  // (a host's chat that no list has yet, just made say, with no room for the list: it's gone only once every host here has
  //  said which it has)
  const listed = onHosts(), u = hostAgents?.unheard(), unheard = hostsHere() && (!u || !!(u.asked.length + u.away.length)), there = (id: string) => listed(id) || (unheard && isHostChat(id));
  if (stored) for (const id of Object.keys(d)) if (!stored.has(id) && !state.threads.some((t) => t.id === id) && !there(id)) delete d[id];
  // (a chat of this browser's that was deleted, here or in another tab: its words go with it, and don't keep the person
  //  from leaving the page)
  if (stored) for (const id of [...draftsPending.keys()]) if (!ofHost(id) && !stored.has(id) && !state.threads.some((t) => t.id === id) && !there(id)) {
    for (const m of [draftsPending, refused, taken, homeless]) m.delete(id);
    forgetWay(id);
    l = letGo(l, id);
  }
  if (stored) l = l.filter((e) => !e.chat || ofHost(e.chat) || stored!.has(e.chat) || state.threads.some((t) => t.id === e.chat) || there(e.chat));
  // (each if there's room for it beside all that's stored, the shown chat's first, then as they were typed, the last one
  //  first; no room, or too long: the last copy that had stays. Words the draft has now (typed for a new chat before there was one, too) go once
  //  it's stored: not counted.
  //  One shorter than what's stored of it always has)
  puts.sort(([a], [b]) => +(b === draftOf) - +(a === draftOf) || (when.get(b) ?? 0) - (when.get(a) ?? 0));
  const gone = (e: Early) => puts.some(([id, t]) => !beside.has(id) && d[id] === t && !letGo([e], id).length);
  for (const [id, t] of puts) {
    if (stored && !stored.has(id) && !state.threads.some((x) => x.id === id) && !there(id)) { fresh.add(id); continue; }
    refused.delete(id);
    if (JSON.stringify(t).length > draftMax()) { refused.set(id, "long"); continue; }
    const n = size(d, l.filter((e) => !gone(e))), old = d[id], l1 = l;
    if (beside.has(id)) l = keepApart(l, id, t); else d[id] = t;
    const n2 = size(d, l.filter((e) => !gone(e)));
    if (n2 <= draftsMax() || n2 <= n) continue;
    refused.set(id, "room");
    if (beside.has(id)) l = l1; else if (old === undefined) delete d[id]; else d[id] = old;
  }
  // (under its new id only if there was room for it: else it stays under the old one)
  const was = moving.size ? readDrafts(from) : {};
  const stay = [...moving].filter(([id, to]) => { const t = now.find(([x]) => x === to)?.[1]; return !!t?.trim() && d[to] !== t && !beside.has(to) && was[id] !== undefined; }).map(([id]) => id);
  for (const id of stay) d[id] = was[id];
  if (l.length !== l0.length || l.some((e, i) => e !== l0[i])) {
    if (l.some((e) => e.page === page)) hold();
    writeEarly(l, from0);
  }
  try {
    writeKept(DRAFTS, JSON.stringify(d), from);
    // (this page's own beside it, and closed pages' in it, once the draft has them)
    changeEarly((rest) => { for (const [id, t] of now) if (!beside.has(id)) { had.set(id, d[id] ?? ""); if (!t.trim() || d[id] === t) rest = letGo(rest, id); } return rest; });
    // (one whose chat isn't stored, no room for it left: still waiting too)
    for (const from of [...moving.keys()]) if (!stay.includes(from)) moving.delete(from);
    for (const [id, t] of now) {
      if (stay.includes(id) || onWay.has(id)) continue;
      if (!t.trim()) { draftsPending.delete(id); refused.delete(id); taken.delete(id); homeless.delete(id); continue; }
      if (beside.has(id)) continue;
      if (JSON.stringify(t).length > draftMax()) tooLong.add(id);
      if (d[id] !== t || off()) continue;
      if (chatStore || stored?.has(id) || there(id)) { draftsPending.delete(id); taken.delete(id); homeless.delete(id); } else homeless.add(id);
    }
    doneApart();
  } catch { for (const [id] of puts) if (!refused.has(id)) refused.set(id, "full"); }
}
export function draftChanged(value: string, byPage: boolean) {
  if (!byPage && draftOf) putDraft(draftOf, value);
  for (const f of hooks.draftChange) f();
}
/** What's typed in a host's chat the page opened at, before it's known whose the hosts are: the draft kept for it is
 *  neither shown nor written over meanwhile. They're kept at once too, apart from the drafts and marked with the account
 *  the hosts were of as this page came up, for that account alone (HOST_EARLY). */
let early = "";
const waits = (id: string) => !!hostAgents?.opening(id);
/** This page's name, beside what it keeps for itself in the storage all tabs share. */
export const page = Math.random().toString(36).slice(2);
type Early = { /** "": typed for a new chat, before there was one */ chat: string; /** the page they were typed in */ page: string; of: string; at: number; text: string; /** no locks here: when that page was last known to be open */ on?: number };
const ofHost = (id: string) => isNewHostChat(id) || isHostChat(id);
const EARLY_DAYS = 30, of = typeof localStorage === "undefined" ? "" : ownerNow() ?? "";
const readEarly = (text?: string | null): Early[] => {
  // (this browser's own chats' words wait as long as their drafts do)
  try { const v = JSON.parse((text === undefined ? readKept(HOST_EARLY) : text) ?? "[]"); return Array.isArray(v) ? v.filter((e) => e && [e.chat, e.page, e.of, e.text].every((x) => typeof x === "string") && ((!!e.chat && !ofHost(e.chat)) || e.at > Date.now() - EARLY_DAYS * 86_400_000)) : []; } catch { return []; }
};
// (storage that is full keeps nothing new: they're in the box, as any draft then)
const writeEarly = (l: Early[], from: string | null) => { try { writeKept(HOST_EARLY, JSON.stringify(l), from); } catch {} };
/** Those stored as `f` makes them, written if that's others. */
function changeEarly(f: (l: Early[]) => Early[]) { const from = readKept(HOST_EARLY), l = readEarly(from), next = f(l); if (next.length !== l.length || next.some((e, i) => e !== l[i])) writeEarly(next, from); }
// (an account that never comes back: its old words go from the storage too)
try { const from = readKept(HOST_EARLY), l = readEarly(from); if (JSON.parse(from ?? "[]")?.length !== l.length) writeEarly(l, from); } catch {}
/** Whether an account's words are for the one the hosts are of now (none known then: whose the hosts have become). */
const ours = (e: Early) => e.of === "" || e.of === ownerNow();
const own = (e: Early, id: string) => e.chat === id && e.page === page;
/** `l` with what's typed here in a chat whose draft is another tab's, as this page's words (nothing: without them). Too
 *  long: the last copy that wasn't stays. As it was typed: at the time it was. */
function keepApart(l: Early[], id: string, text: string): Early[] {
  if (!text.trim()) return letGo(l, id);
  if (JSON.stringify(text).length > draftMax() || l.some((e) => own(e, id) && e.text === text)) return l;
  return [...letGo(l, id), { chat: id, page, of: ofHost(id) ? ownerNow() ?? of : "", at: when.get(id) ?? Date.now(), text }];
}
/** `l` without this page's words for a chat, and without those of closed pages its box has taken in. */
function letGo(l: Early[], id: string): Early[] { const its = taken.get(id) ?? []; return l.filter((e) => !own(e, id) && !its.some((x) => same(x, e))); }
const doneApart = () => { if (!newHere && !readEarly().some((e) => e.page === page)) letOwnGo(); };
/** This page says it's open, from its first such words until they're in the draft: they are its own to put there; and while
 *  it has new chats for hosts (holdNew): no other page takes them. */
let unlock: (() => void) | null = null;
const LOCK = "sb-early-";
function hold() {
  if (unlock || typeof navigator === "undefined" || !navigator.locks) return;
  unlock = () => {};
  navigator.locks.request(LOCK + page, () => new Promise<void>((r) => { unlock = r; })).catch(() => {});
}
function letOwnGo() { unlock?.(); unlock = null; }
let newHere = false;
export function holdNew(on: boolean) { newHere = on; if (on) hold(); else doneApart(); }
/** The pages this tab showed before (loaded again, say): closed for certain, so what they kept is ours at once. Each says
 *  so itself as it goes: a copy of a tab has the tab's storage too, and the page in that is open still. */
export const before = new Set<string>();
const LEFT = "sb-early-page", leftHere = (): string[] => { try { const v = JSON.parse(sessionStorage.getItem(LEFT) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } };
for (const p of typeof sessionStorage === "undefined" ? [] : leftHere()) before.add(p);
try { sessionStorage.removeItem(LEFT); } catch {}
if (typeof window !== "undefined") window.addEventListener("pagehide", () => { try { sessionStorage.setItem(LEFT, JSON.stringify([...new Set([page, ...leftHere(), ...before])].slice(0, 20))); } catch {} });
// (no locks, as at a plain http address of one's own server: a page with such words says it's open by the time beside
//  them, each 20 seconds (a hidden tab's timers run once a minute); three minutes without, and it's taken for closed)
const OPEN_MS = 180_000, locks = () => (typeof navigator === "undefined" ? undefined : navigator.locks);
if (typeof window !== "undefined" && !locks()) window.setInterval(() => changeEarly((l) => l.map((e) => (e.page === page ? { ...e, on: Date.now() } : e))), 20_000);
const later = new Set<string>();
/** Which words (or new chats) are nobody's to put away but ours: this page's, and those of pages closed since. */
export async function left(): Promise<(e: { page: string; at: number; on?: number }) => boolean> {
  let open: Set<string> | null = null;
  try { if (locks()) open = new Set((await navigator.locks.query()).held?.map((l) => l.name ?? "")); } catch {}
  // (the page this tab showed before may still have its lock for a moment, as this one asks)
  return (e) => e.page === page || before.has(e.page) || (open ? !open.has(LOCK + e.page) : (e.on ?? e.at) < Date.now() - OPEN_MS);
}
/** `all` with these below it, each once (another tab may have put them there already). */
function below(all: string, texts: string[]): string {
  for (const t of texts) if (t.trim() && !`\n\n${all}\n\n`.includes(`\n\n${t}\n\n`)) all = all.trim() ? `${all}\n\n${t}` : t;
  return all;
}
/** The box, with `words` in it now, has all of `all` (which has them too): the rest is put around them, above and below. */
function around(words: string, all: string) {
  const k = words.trim() ? `\n\n${all}\n\n`.indexOf(`\n\n${words}\n\n`) : -1;
  if (editor.value !== words || (words.trim() && k < 0)) { if (editor.value !== all) editor.value = all; return; }
  if (k < 0) { if (all && all !== words) editor.putBeside(0, 0, words ? `${all}\n\n` : all); return; }
  if (k + words.length < all.length) editor.putBeside(words.length, 0, all.slice(k + words.length));
  if (k) editor.putBeside(0, 0, all.slice(0, k));
}
/** In the draft, and only once that is stored let go of here. */
function drafted(id: string, all: string, was: string, mine: Early[]) {
  if (mine.length) taken.set(id, [...(taken.get(id) ?? []), ...mine]);
  const typed = draftsPending.has(id);
  if (all !== was) putDraft(id, all, true);
  // (no room for them as one: they stay stored as they are, and a reload, or the next look at this chat, has them again.
  //  Nothing was typed here, so nothing is this tab's to keep)
  if (!typed && draftsPending.get(id) === all && comesBack(id, all)) { draftsPending.delete(id); refused.delete(id); unkept.delete(id); sayUnkept(); }
  if (mine.length && (readDrafts()[id] ?? "") === all) { changeEarly((l) => l.filter((e) => !mine.some((m) => same(m, e)))); taken.delete(id); }
}
/** Now it is known: the words typed in that chat, in this page (`words`) and in others closed since, follow the draft kept. */
export function openedDraft(id: string, words: string) {
  early = "";
  const was = draftsPending.get(id) ?? kept(id);
  let all = below(was, [words]);
  if (draftOf === id) { around(editor.value.trim() === words.trim() ? editor.value : words, all); all = editor.value; }
  drafted(id, all, was, readEarly().filter((e) => e.chat === id && e.page === page && ours(e)));
  doneApart();
  void take(id, words);
}
/** …and it isn't there: what was typed is shown to the person, to copy (`shown`), or waits in the storage for its chat. */
export function notOpened(shown: HTMLDialogElement | null) {
  if (shown && early.trim() && (off() || !readEarly().some((e) => e.page === page && e.text === early))) {
    shownOnly = () => shown.open;
    shown.addEventListener("close", () => { shownOnly = null; asks(); }, { once: true });
  }
  early = "";
  asks();
}
/** The words of closed pages, in the order they were typed: before this page's own (`words`), where those still end it. */
async function take(id: string, words = "") {
  if (!readEarly().some((e) => e.chat === id && ours(e))) return;
  const free = await left();
  if (waits(id)) return;
  // (no locks: those of a page that may still be open are looked at again once that is known)
  if (!locks() && !later.has(id) && readEarly().some((e) => e.chat === id && ours(e) && !free(e))) { later.add(id); setTimeout(() => { later.delete(id); void take(id); }, OPEN_MS / 3); }
  // (this page's own are in the box, or on their way out of it; so are those it has taken in already)
  const mine = readEarly().filter((e) => e.chat === id && ours(e) && free(e) && !(e.page === page && draftsPending.has(id)) && !taken.get(id)?.some((x) => same(x, e))).sort((a, b) => a.at - b.at);
  if (!mine.length) return;
  const was = unsentIn(id), texts = mine.map((e) => e.text), k = words.trim() && `\n\n${was}`.endsWith(`\n\n${words}`) ? was.length - words.length : was.length;
  // (each once, where it isn't there yet)
  const all = below(was, texts), more = all === was ? "" : was.trim() ? all.slice(was.length + 2) : all;
  drafted(id, !more ? was : k < was.length ? changed(id, k, 0, `${more}\n\n`) : added(id, more), was, mine);
}
/** Words typed in a chat's box before this page was there (first-paint.js), begun on the draft it had then (`from`): as if
 *  they had been typed in this page, so a newer draft another tab has saved since stays, with these beside it. */
export function typedBefore(id: string, words: string, from: string) {
  const own = !ofHost(id) && !waits(id), its = own ? taken.get(id) ?? [] : [];
  // (closed pages' words put in its box since)
  const all = below(words, its.map((e) => e.text));
  if (draftOf === id) around(words, all);
  if (own) had.set(id, from);
  putDraft(id, draftOf === id ? editor.value : all);
}
/** Words typed for a new chat before the page was there: kept under no chat till it's made (its place may be asked). */
export function forNew(words: string) {
  hold();
  changeEarly((l) => [...l.filter((e) => !own(e, "")), { chat: "", page, of: ownerNow() ?? of, at: Date.now(), text: words }]);
}
/** …and now it's the chat shown. */
export function newDraft(id: string, words: string) {
  const was = draftOf === id ? editor.value : draftsPending.get(id) ?? kept(id), all = below(was, [words]);
  drafted(id, draftOf === id && all !== was ? added(id, words) : all, was, readEarly().filter((e) => own(e, "")));
  doneApart();
}
/** Those of a page left before it was there: in the chat shown, if nothing was said or written in it yet. */
export async function takeNew(id: string) {
  const its = (e: Early) => !e.chat && ours(e);
  if (!readEarly().some(its)) return;
  const free = await left();
  if (draftOf !== id || waits(id) || editor.value.trim() || current().entries.length) return;
  const mine = readEarly().filter((e) => its(e) && e.page !== page && free(e)).sort((a, b) => a.at - b.at);
  if (mine.length) drafted(id, added(id, below("", mine.map((e) => e.text))), "", mine);
}
/** Which chats have words kept, as their draft or typed beside it (not those typed now in one still opening). */
export function wordsKept(): (id: string) => boolean {
  const d = readDrafts(), l = new Set(readEarly().filter((e) => ours(e) && !(e.page === page && waits(e.chat))).map((e) => e.chat));
  return (id) => !!(draftsPending.get(id) ?? d[id])?.trim() || l.has(id);
}
/** When this page's person last typed in a chat (0: not here). */
export const typedAt = (id: string) => when.get(id) ?? 0;
/** The same for every other chat that's known here (`known`) and isn't the one being written in. */
export function earlyDrafts(known: (id: string) => boolean) {
  for (const id of new Set(readEarly().filter(ours).map((e) => e.chat))) if (id !== draftOf && known(id)) void take(id);
}
/** The answer is that somebody else is signed in now: whoever is at this page, still open, more likely typed its words
 *  than the account the hosts were of, so they're kept for neither. */
export function dropOwnEarly() { early = ""; asks(); mend(HOST_EARLY); changeEarly((l) => l.filter((e) => e.page !== page || !ofHost(e.chat))); doneApart(); }
/** A chat that's gone: nothing typed for it stays. */
export function forgetEarly(...ids: string[]) { mend(HOST_EARLY); changeEarly((l) => l.filter((e) => !(ids.includes(e.chat) && ours(e)))); }
/** Whether much of `is` came at once (pasted): more than anybody types between two writes. */
function pasted(was: string, is: string): boolean {
  const n = Math.min(was.length, is.length);
  if (is.length < 500) return false;
  let i = 0, j = 0;
  while (i < n && was.charCodeAt(i) === is.charCodeAt(i)) i++;
  while (j < n - i && was.charCodeAt(was.length - 1 - j) === is.charCodeAt(is.length - 1 - j)) j++;
  return is.length - i - j >= 500;
}
export function putDraft(id: string, text: string, now = false) {
  if (waits(id)) {
    early = text;
    if (text.trim()) hold();
    // (with no room left for it beside the others, the last copy that had stays)
    const from = readKept(HOST_EARLY), l = readEarly(from), next = [...l.filter((e) => !own(e, id)), ...(text.trim() ? [{ chat: id, page, of, at: Date.now(), text }] : [])], room = size(readDrafts(), next) <= draftsMax();
    if (room || !text.trim()) writeEarly(next, from);
    if (!text.trim() || (!off() && readEarly().some((e) => own(e, id) && e.text === text))) unkept.delete(id); else unkept.set(id, whyNot(off() ? "off" : room ? "full" : "room", readEarly().some((e) => own(e, id))));
    sayUnkept();
    return;
  }
  if (draftsPending.get(id) !== text) when.set(id, Date.now());
  // (a pasted text is stored before the page lays it out: a long one takes a slow computer seconds, and a browser gives a tab
  //  that is closed meanwhile half a second to store anything, then ends it)
  now ||= pasted(draftsPending.get(id) ?? had.get(id) ?? "", text);
  draftsPending.set(id, text);
  fresh.add(id);
  tooLong.delete(id);
  if (now) return flushDrafts();
  asks();
  clearTimeout(draftTimer);
  draftTimer = window.setTimeout(flushDrafts, 300);
}
/** Sent in a chat of this browser's own, whose record takes a moment to be written, and may not be (the storage full): the
 *  box is empty at once, and what's stored of it goes when the message is there. */
export function sentFrom(id: string, text: string) {
  let done = false;
  const store = chatStore;
  staysTill(id, text, () => (store ? (done && !store.failing) || (going && !store.leaveAtRisk()) : (going || !storeWaiting) && !storeFailed));
  if (store) void store.flush().catch(() => {}).then(() => { done = true; flushDrafts(); });
}
/** A chat that is deleted: its words go, whichever tab wrote them (or this one before it was loaded again). */
export function dropDraft(id: string) {
  forgetWay(id); kept(id); putDraft(id, "", true); forgetEarly(id);
}
/** A chat has another id now: what's typed in it (kept by a page that died, too), and what's on its way out of it, is under
 *  that one, in one write; with no room for that, still under this too. */
export function moveDraft(from: string, to: string) {
  const text = unsentIn(from), l = onWay.get(from);
  onWay.delete(from);
  if (l) onWay.set(to, [...(onWay.get(to) ?? []), ...l]);
  kept(from);
  if (text.trim() || l) { moving.set(from, to); draftsPending.set(to, text); when.set(to, when.get(from) ?? Date.now()); tooLong.delete(to); }
  for (const x of given.values()) if (x.id === from) x.id = to;
  putDraft(from, "", true);
  lookSoon();
}
/** What's typed in a chat and not sent: in the box, if it's the one shown there, else its draft. */
export const unsentIn = (id: string): string => (draftOf === id ? editor.value : waits(id) ? early : draftsPending.get(id) ?? readDrafts()[id] ?? "");
/** What's typed in the hosts' chats and not sent, by chat, as this browser has it: every tab's, and closed pages'. */
export function unsentOnHosts(): Map<string, string> {
  const all = new Map(Object.entries(readDrafts()));
  for (const [id, t] of draftsPending) all.set(id, t);
  for (const e of readEarly().sort((a, b) => a.at - b.at)) if (e.chat && ours(e)) { const t = all.get(e.chat) ?? ""; all.set(e.chat, t.trim() ? below(t, [e.text]) : e.text); }
  return new Map([...all].filter(([id, t]) => ofHost(id) && !!t.trim()));
}
/** Whether there is any: asked as the list is drawn, on every piece of an answer, so the kept drafts are read again only
 *  once they've changed. */
export function hasDraft(id: string): boolean {
  if (draftOf === id || waits(id) || draftsPending.has(id)) return !!unsentIn(id).trim();
  let raw: string | null = null;
  try { raw = localStorage.getItem(DRAFTS); } catch {}
  if (raw !== written.raw) written = { raw, ids: new Set(Object.entries(readDrafts()).flatMap(([k, t]) => (t.trim() ? [k] : []))) };
  return written.ids.has(id);
}
let written: { raw: string | null; ids: Set<string> } = { raw: null, ids: new Set() };
/** Another text there, kept at once. */
export function setUnsent(id: string, text: string) { if (draftOf === id && editor.value !== text) editor.value = text; putDraft(id, text, true); }
/** What's there with `gone` characters taken out at `at`, or `words` put there: in the box what the person is writing goes on. */
function changed(id: string, at: number, gone: number, words: string): string {
  const was = unsentIn(id);
  if (draftOf !== id) return was.slice(0, at) + words + was.slice(at + gone);
  editor.putBeside(at, gone, words);
  return editor.value;
}
/** …with this below it, after a blank line. */
const added = (id: string, text: string): string => { const was = unsentIn(id); return was.trim() ? changed(id, was.length, 0, `\n\n${text}`) : changed(id, 0, 0, was ? `${text}\n\n` : text); };
/** The same, kept at once. */
export const changeUnsent = (id: string, at: number, gone: number, words = "") => putDraft(id, changed(id, at, gone, words), true);
export const addUnsent = (id: string, text: string) => putDraft(id, added(id, text), true);
/** The chat shown's draft in the composer, when another chat's was there. */
export function showDraft() {
  const id = current().id;
  if (draftOf === null || draftOf === id) return;
  dictation.finish(); // (dictating belongs to the chat it started in: it stops, its words in that chat's draft)
  setDraftOf(id);
  if (!draftsPending.has(id)) taken.delete(id);
  editor.value = waits(id) ? early : draftsPending.get(id) ?? kept(id);
  fitComposer();
  sayUnkept();
  // (and what was typed in this chat beside another tab's draft of it, in pages closed since; in a host's, once it's known whose
  //  the hosts are)
  if (!ofHost(id) || (hostAgents && !waits(id))) void take(id);
}
