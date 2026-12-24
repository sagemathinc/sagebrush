// The Agents page (web/agents/page.ts): the composer's drafts.
import type { Thread } from "../../workspace/agent-chat/events";
import { chatStore, current, state } from "./session";
import { over } from "./left";
import { STORE, dictation, draftOf, editor, hostAgents, setDraftOf } from "./state";
import { INDEX_KEY } from "../../workspace/agent-chat/thread-store";
import { DRAFTS_KEY, HOST_CHAT_LISTS, HOST_EARLY, isHostChat, isNewHostChat, ownerNow } from "../../workspace/hostlink/sign-out";

// The composer's draft, by chat, in this browser (as CoCalc keeps one, #1615): kept as it is typed, back when its chat is
// shown again (after another chat, Files or a reload), gone once sent. One localStorage record; each chat's draft is
// written alone into the record as read then, so another tab's drafts of other chats stay; and one of the same chat that
// another tab wrote and this one never had is neither written over nor taken away (apart, below). Bounded, so the chats' own
// record has room: a draft over draftMax is kept only while the page is open, which is said at the box, a chat no longer stored loses its draft, and over draftsMax in
// all, those kept beside included, the other chats' longest go first, whether written before or waiting now; one typed in
// a page stays in that page, as one too long does, also when it's another tab that has no room for it (parted). Both are measured as stored
// (JSON, its escapes counted). Best effort: storage that is full or unavailable keeps nothing new.
const DRAFTS = DRAFTS_KEY;
// (the next UI keeps its chats in a store of their own, so the drafts have more room here; the classic page's are beside them)
const draftMax = () => (chatStore ? 512 : 64) * 1024;
const draftsMax = () => (chatStore ? 1024 : 512) * 1024;
export function readDrafts(): Record<string, string> {
  const d: Record<string, string> = Object.create(null);
  try {
    const v = JSON.parse(localStorage.getItem(DRAFTS) ?? "{}");
    if (v && typeof v === "object" && !Array.isArray(v)) for (const [k, t] of Object.entries(v)) if (typeof t === "string") d[k] = t;
  } catch {}
  return d;
}
// (drafts not written yet: a refused write keeps them here, so a chat shows its own again and the next write retries)
export const draftsPending = new Map<string, string>();
/** the ones too long to be written, waiting there though their chat's other changes have been */
const tooLong = new Set<string>();
/** Each chat's draft as this tab last read or wrote it: one stored there that is another was written in another tab. */
const had = new Map<string, string>();
const kept = (id: string) => { const t = readDrafts()[id] ?? ""; had.set(id, t); return t; };
// (Where the stored draft is another tab's, what's typed here stays in draftsPending, and is kept beside it as this page's
//  words (HOST_EARLY), which follow that draft once this page is closed; the draft itself once that one is gone.)
/** The chats whose text this page typed last: one that goes from the storage for want of room stays here. */
const typed = new Set<string>();
/** what this page typed there, as it was stored: another tab that takes it out for want of room says so (parted) */
const mine = new Map<string, string>();
/** when each was typed last */
const when = new Map<string, number>();
/** Closed pages' words that are in a chat's box here, and not yet stored as its draft: let go of once they are, or once
 *  the box was emptied (sent, taken out); never put in it a second time. */
const taken = new Map<string, Early[]>();
const same = (a: Early, b: Early) => a.chat === b.chat && a.page === b.page && a.text === b.text;
/** the chats that couldn't be stored (the classic UI's), to which no draft would come back */
const homeless = new Set<string>();
/** Whether a text is in what this chat's box would have after a reload. */
function comesBack(id: string, t: string, d = readDrafts(), l = readEarly()): boolean {
  return !homeless.has(id) && `\n\n${below(d[id] ?? "", l.filter((e) => e.chat === id && ours(e)).sort((a, b) => a.at - b.at).map((e) => e.text))}\n\n`.includes(`\n\n${t}\n\n`);
}
/** Whether a draft is in this document alone: not written, or longer than one kept, or no room for it, or (in the classic
 *  UI) of a chat that couldn't be stored, to which nothing would bring it back; or typed before it's known whose the hosts
 *  are, and refused by a full storage. */
export const draftsUnkept = () => { const d = readDrafts(), l = readEarly(); return [...draftsPending].some(([id, t]) => !!t.trim() && !comesBack(id, t, d, l)) || (!!early.trim() && !l.some((e) => e.page === page && e.text === early)); };
let draftTimer = 0;
/** Why a chat's text isn't kept, as the last write found: said under the box while it's so. */
const unkept = new Map<string, string>();
const GONE = "it's gone if the page is closed or reloaded before you send it.";
const whyNot = (t: string, room: number) => (JSON.stringify(t).length > draftMax() ? `This text is too long to be kept: ${GONE}` : room > draftsMax() ? `Your unsent texts have no more room in this browser. This one isn't kept: ${GONE}` : `This browser's storage is full. This text isn't kept: ${GONE}`);
let said: HTMLElement | null = null;
function sayUnkept() {
  const why = (draftOf && unkept.get(draftOf)) || "";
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
 *  in the last week. */
function onHosts(): (id: string) => boolean {
  let ids: Set<string> | null = null;
  const kept = () => { const s = new Set<string>(); try { for (const l of Object.values(JSON.parse(localStorage.getItem(HOST_CHAT_LISTS) ?? "{}"))) if (Array.isArray(l)) for (const c of l) s.add(c?.id); } catch {} return s; };
  return (id) => !!hostAgents?.has(id) || (isNewHostChat(id) && Date.now() - parseInt(id.split("-")[1], 36) < 7 * 86_400_000) || (ids ??= kept()).has(id);
}
export function flushDrafts() {
  clearTimeout(draftTimer);
  draftTimer = 0;
  writeDrafts();
  look();
}
/** Which texts here would be gone after a reload, by what is stored now: said under the box. */
function look() {
  for (const id of [...unkept.keys()]) if (!waits(id)) unkept.delete(id);
  const d = readDrafts(), l = readEarly();
  for (const [id, t] of draftsPending) if (t.trim() && !comesBack(id, t, d, l)) unkept.set(id, whyNot(t, size(d, l) + JSON.stringify(t).length));
  sayUnkept();
}
function writeDrafts() {
  // (a document that is over writes none: a draft's write also puts back its chat where the stored chats lack it, one
  //  deleted since included)
  if (over || !draftsPending.size) return;
  const d = readDrafts(), was = { ...d }, l0 = readEarly();
  let l = l0;
  /** stored until now, and out for want of room: the pages that have them keep them */
  const out = new Map<string, string>();
  const beside = new Set<string>();
  for (const [id, t] of draftsPending) {
    // (another tab's words, which these don't go on from: they stay. Nothing here, as after sending: nothing to keep)
    const theirs = d[id] ?? "";
    if (theirs.trim() && theirs !== had.get(id) && !t.startsWith(theirs)) {
      beside.add(id);
      l = keepApart(l, id, t);
      continue;
    }
    // (sent, or taken out: the closed pages' words that were in it too)
    if (!t.trim()) l = letGo(l, id);
    if (!t.trim()) delete d[id];
    else if (JSON.stringify(t).length <= draftMax()) d[id] = t;
    // (over the limit: the last copy within it stays there, and this text in draftsPending, while the page is open)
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
  const there = onHosts();
  if (stored) for (const id of Object.keys(d)) if (!stored.has(id) && !state.threads.some((t) => t.id === id) && !there(id)) delete d[id];
  if (stored) l = l.filter((e) => ofHost(e.chat) || stored!.has(e.chat) || state.threads.some((t) => t.id === e.chat) || there(e.chat));
  // (the composer's chat keeps its drafts; the others' longest go first, then by id, so the same ones always go)
  const others = [...Object.keys(d).map((id) => ({ id, n: d[id].length, go: () => { if (typed.has(id) && !draftsPending.has(id) && had.get(id) === d[id]) draftsPending.set(id, d[id]); if (d[id] === was[id]) out.set(id, d[id]); delete d[id]; } })),
    ...l.map((e) => ({ id: e.chat, n: e.text.length, go: () => { l = l.filter((x) => x !== e); } }))]
    .filter((x) => x.id !== draftOf).sort((a, b) => b.n - a.n || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // (no room for the shown chat's own beside what other tabs have for it: theirs stay, and of this page's the last copy
  //  that had room)
  const here = draftOf ?? "";
  // (words the draft has now go once it's stored: not counted twice)
  const twice = (e: Early) => { const t = draftsPending.get(e.chat); return !!t?.trim() && !beside.has(e.chat) && d[e.chat] === t && !letGo([e], e.chat).length; };
  const alone = () => size(d[here] === undefined ? {} : { [here]: d[here] }, l.filter((e) => e.chat === here && !twice(e))) > draftsMax();
  if (draftsPending.get(here)?.trim() && alone()) {
    if (beside.has(here)) l = [...l.filter((e) => !own(e, here)), ...l0.filter((e) => own(e, here))];
    else if (was[here] === undefined) delete d[here]; else d[here] = was[here];
  }
  // (still none: words from before it was known whose the hosts are, which have no bound. The others don't make way for those)
  const counted = !alone();
  while (others.length && size(d, counted ? l.filter((e) => !twice(e)) : []) > draftsMax()) others.shift()!.go();
  if (l.length !== l0.length || l.some((e, i) => e !== l0[i])) {
    if (l.some((e) => e.page === page)) hold();
    writeEarly(l);
  }
  try {
    localStorage.setItem(DRAFTS, JSON.stringify(d));
    if (out.size) tabs?.postMessage([...out]);
    // (this page's own beside it, and closed pages' in it, once the draft has them)
    let rest = readEarly();
    const n = rest.length;
    for (const [id, t] of draftsPending) if (!beside.has(id)) { had.set(id, d[id] ?? ""); if (!t.trim() || d[id] === t) rest = letGo(rest, id); }
    if (rest.length < n) writeEarly(rest);
    // (one whose chat isn't stored, no room for it left: still waiting too)
    for (const [id, t] of draftsPending) {
      if (!t.trim()) { draftsPending.delete(id); typed.delete(id); mine.delete(id); taken.delete(id); homeless.delete(id); continue; }
      if (beside.has(id)) continue;
      if (JSON.stringify(t).length > draftMax()) tooLong.add(id);
      if (d[id] !== t) continue;
      if (typed.has(id)) mine.set(id, t);
      if (chatStore || stored?.has(id) || there(id)) { draftsPending.delete(id); taken.delete(id); homeless.delete(id); } else homeless.add(id);
    }
    doneApart();
  } catch {} // (refused: still waiting, in draftsPending, written with the next draft's write)
}
/** The page's other tabs hear which drafts one of them took out of the storage for want of room. Only those: one sent,
 *  or its chat deleted, or gone with its host or a sign-out, is no tab's to keep. */
const tabs = typeof window === "undefined" || typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("sb-drafts-out");
if (tabs) tabs.onmessage = (e) => { if (Array.isArray(e.data)) parted(e.data); };
/** Drafts another tab took out: what this page typed, or has in its box, stays in it, waiting as one too long does. (Not
 *  written at once, which would only take the other tab's out.) */
function parted(l: [string, string][]) {
  if (over) return;
  // (the storage as this tab sees it may be a moment behind: the draft can be there still; its own word of the change,
  //  below, has it looked at again)
  const d = readDrafts();
  for (const [id, t] of l) {
    if (typeof id !== "string" || typeof t !== "string" || !t.trim() || (id in d && d[id] !== t) || draftsPending.has(id) || waits(id) || !(hostAgents?.has(id) || state.threads.some((x) => x.id === id))) continue;
    if (draftOf === id && editor.value !== t) {
      // (its chat shown just as it went: an empty box)
      if (editor.value.trim() || mine.get(id) !== t) continue;
      editor.value = t;
    } else if (draftOf !== id && mine.get(id) !== t) continue;
    draftsPending.set(id, t);
    typed.add(id);
  }
  if (!draftTimer) look();
}
// (and a second tab's words, kept beside, may go as well: said here too)
if (typeof window !== "undefined") window.addEventListener("storage", (e) => { if ((e.key === DRAFTS || e.key === HOST_EARLY) && !over && !draftTimer && draftsPending.size) look(); });
/** What's typed in a host's chat the page opened at, before it's known whose the hosts are: the draft kept for it is
 *  neither shown nor written over meanwhile. They're kept at once too, apart from the drafts and marked with the account
 *  the hosts were of as this page came up, for that account alone (HOST_EARLY). */
let early = "";
const waits = (id: string) => !!hostAgents?.opening(id);
type Early = { chat: string; /** the page they were typed in */ page: string; of: string; at: number; text: string; /** no locks here: when that page was last known to be open */ on?: number };
const ofHost = (id: string) => isNewHostChat(id) || isHostChat(id);
const EARLY_DAYS = 30, page = Math.random().toString(36).slice(2), of = typeof localStorage === "undefined" ? "" : ownerNow() ?? "";
const readEarly = (): Early[] => {
  // (this browser's own chats' words wait as long as their drafts do)
  try { const v = JSON.parse(localStorage.getItem(HOST_EARLY) ?? "[]"); return Array.isArray(v) ? v.filter((e) => e && [e.chat, e.page, e.of, e.text].every((x) => typeof x === "string") && (!ofHost(e.chat) || e.at > Date.now() - EARLY_DAYS * 86_400_000)) : []; } catch { return []; }
};
// (storage that is full keeps nothing new: they're in the box, as any draft then)
const writeEarly = (l: Early[]) => { try { if (l.length) localStorage.setItem(HOST_EARLY, JSON.stringify(l)); else localStorage.removeItem(HOST_EARLY); } catch {} };
// (an account that never comes back: its old words go from the storage too)
try { const n = JSON.parse(localStorage.getItem(HOST_EARLY) ?? "[]")?.length, l = readEarly(); if (n !== l.length) writeEarly(l); } catch {}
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
const doneApart = () => { if (!readEarly().some((e) => e.page === page)) letOwnGo(); };
/** This page says it's open, from its first such words until they're in the draft: they are its own to put there. */
let unlock: (() => void) | null = null;
const LOCK = "sb-early-";
function hold() {
  if (unlock || typeof navigator === "undefined" || !navigator.locks) return;
  unlock = () => {};
  navigator.locks.request(LOCK + page, () => new Promise<void>((r) => { unlock = r; })).catch(() => {});
}
function letOwnGo() { unlock?.(); unlock = null; }
/** The page this tab showed before (loaded again, say): closed for certain, so its words are ours at once. */
let before = "";
try { const k = "sb-early-page"; before = sessionStorage.getItem(k) ?? ""; sessionStorage.setItem(k, page); } catch {}
// (no locks, as at a plain http address of one's own server: a page with such words says it's open by the time beside
//  them, each 20 seconds (a hidden tab's timers run once a minute); three minutes without, and it's taken for closed)
const OPEN_MS = 180_000, locks = () => (typeof navigator === "undefined" ? undefined : navigator.locks);
if (typeof window !== "undefined" && !locks()) window.setInterval(() => { const l = readEarly(); if (l.some((e) => e.page === page)) writeEarly(l.map((e) => (e.page === page ? { ...e, on: Date.now() } : e))); }, 20_000);
const later = new Set<string>();
/** Which words are nobody's to put away but ours: this page's, and those of pages closed since. */
async function left(): Promise<(e: Early) => boolean> {
  let open: Set<string> | null = null;
  try { if (locks()) open = new Set((await navigator.locks.query()).held?.map((l) => l.name ?? "")); } catch {}
  return (e) => e.page === page || (open ? !open.has(LOCK + e.page) : e.page === before || (e.on ?? e.at) < Date.now() - OPEN_MS);
}
/** `all` with these below it, each once (another tab may have put them there already). */
function below(all: string, texts: string[]): string {
  for (const t of texts) if (t.trim() && !`\n\n${all}\n\n`.includes(`\n\n${t}\n\n`)) all = all.trim() ? `${all}\n\n${t}` : t;
  return all;
}
/** In the draft, and only once that is stored let go of here. */
function drafted(id: string, all: string, was: string, mine: Early[]) {
  if (draftOf === id && editor.value !== all) editor.value = all;
  if (mine.length) taken.set(id, [...(taken.get(id) ?? []), ...mine]);
  if (all !== was) putDraft(id, all, true);
  if (mine.length && (readDrafts()[id] ?? "") === all) { writeEarly(readEarly().filter((e) => !mine.some((m) => same(m, e)))); taken.delete(id); }
}
/** Now it is known: the words typed in that chat, in this page (`words`) and in others closed since, follow the draft kept. */
export function openedDraft(id: string, words: string) {
  early = "";
  const was = draftsPending.get(id) ?? kept(id);
  drafted(id, below(was, [words]), was, readEarly().filter((e) => e.chat === id && e.page === page && ours(e)));
  doneApart();
  void take(id, words);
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
  const was = draftOf === id ? editor.value : draftsPending.get(id) ?? kept(id), ends = !!words.trim() && `\n\n${was}`.endsWith(`\n\n${words}`);
  const texts = mine.map((e) => e.text);
  drafted(id, ends ? below(below(was.slice(0, was.length - words.length).replace(/\n\n$/, ""), texts), [words]) : below(was, texts), was, mine);
}
/** The same for every other chat that's known here (`known`) and isn't the one being written in. */
export function earlyDrafts(known: (id: string) => boolean) {
  for (const id of new Set(readEarly().filter(ours).map((e) => e.chat))) if (id !== draftOf && known(id)) void take(id);
}
/** The answer is that somebody else is signed in now: whoever is at this page, still open, more likely typed its words
 *  than the account the hosts were of, so they're kept for neither. */
export function dropOwnEarly() { early = ""; const l = readEarly(), rest = l.filter((e) => e.page !== page || !ofHost(e.chat)); if (rest.length < l.length) writeEarly(rest); doneApart(); }
/** A chat that's gone: nothing typed for it stays. */
export function forgetEarly(...ids: string[]) { const l = readEarly(), rest = l.filter((e) => !(ids.includes(e.chat) && ours(e))); if (rest.length < l.length) writeEarly(rest); }
export function putDraft(id: string, text: string, now = false) {
  if (waits(id)) {
    early = text;
    if (text.trim()) hold();
    // (with no room left for it beside the others, the last copy that had stays)
    const l = readEarly(), next = [...l.filter((e) => !own(e, id)), ...(text.trim() ? [{ chat: id, page, of, at: Date.now(), text }] : [])], room = size(readDrafts(), next);
    if (room <= draftsMax() || !text.trim()) writeEarly(next);
    if (!text.trim() || readEarly().some((e) => own(e, id) && e.text === text)) unkept.delete(id); else unkept.set(id, room > draftsMax() ? whyNot("", room) : whyNot("", 0));
    sayUnkept();
    return;
  }
  if (draftsPending.get(id) !== text) when.set(id, Date.now());
  draftsPending.set(id, text);
  typed.add(id);
  tooLong.delete(id);
  if (now) return flushDrafts();
  clearTimeout(draftTimer);
  draftTimer = window.setTimeout(flushDrafts, 300);
}
/** What's typed in a chat and not sent: in the box, if it's the one shown there, else its draft. */
export const unsentIn = (id: string): string => (draftOf === id ? editor.value : waits(id) ? early : draftsPending.get(id) ?? readDrafts()[id] ?? "");
/** Another text there, kept at once. */
export function setUnsent(id: string, text: string) { if (draftOf === id && editor.value !== text) editor.value = text; putDraft(id, text, true); }
/** The chat shown's draft in the composer, when another chat's was there. */
export function showDraft() {
  const id = current().id;
  if (draftOf === null || draftOf === id) return;
  dictation.finish(); // (dictating belongs to the chat it started in: it stops, its words in that chat's draft)
  setDraftOf(id);
  editor.value = waits(id) ? early : draftsPending.get(id) ?? kept(id);
  sayUnkept();
  // (and what was typed in this chat beside another tab's draft of it, in pages closed since; in a host's, once it's known whose
  //  the hosts are)
  if (!ofHost(id) || (hostAgents && !waits(id))) void take(id);
}
