// The Agents page (web/agents/page.ts): the composer's drafts.
import type { Thread } from "../../workspace/agent-chat/events";
import { hooks } from "./hooks";
import { chatStore, current, state } from "./session";
import { over } from "./left";
import { STORE, dictation, draftOf, editor, hostAgents, setDraftOf } from "./state";
import { fitComposer } from "./composer-size";
import { INDEX_KEY } from "../../workspace/agent-chat/thread-store";
import { DRAFTS_KEY, HOST_CHAT_LISTS, HOST_EARLY, isNewHostChat, ownerNow } from "../../workspace/hostlink/sign-out";

// The composer's draft, by chat, in this browser (as CoCalc keeps one, #1615): kept as it is typed, back when its chat is
// shown again (after another chat, Files or a reload), gone once sent. One localStorage record; each chat's draft is
// written alone into the record as read then, so another tab's drafts of other chats stay. Bounded, so the chats' own
// record has room: a draft over DRAFT_MAX is kept only while the page is open, a chat no longer stored loses its draft, and over DRAFTS_MAX in
// all the other chats' longest drafts go first, whether written before or waiting now. Both are measured as stored
// (JSON, its escapes counted). Best effort: storage that is full or unavailable keeps nothing new.
const DRAFTS = DRAFTS_KEY;
const DRAFT_MAX = 64 * 1024;
const DRAFTS_MAX = 512 * 1024;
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
/** Whether a draft is in this document alone: not written, or longer than one kept, or (in the classic UI) of a chat that
 *  couldn't be stored, to which nothing would bring it back; or typed before it's known whose the hosts are, and refused
 *  by a full storage. */
export const draftsUnkept = () => draftsPending.size > 0 || (!!early.trim() && !readEarly().some((e) => e.page === page && e.text === early));
let draftTimer = 0;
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
  // (a document that is over writes none: a draft's write also puts back its chat where the stored chats lack it, one
  //  deleted since included)
  if (over || !draftsPending.size) return;
  const d = readDrafts();
  for (const [id, t] of draftsPending) {
    if (!t.trim()) delete d[id];
    else if (JSON.stringify(t).length <= DRAFT_MAX) d[id] = t;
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
  // (the composer's chat keeps its draft (at most DRAFT_MAX, well under DRAFTS_MAX); the others longest first, then by
  //  id, so the same drafts always go)
  const others = Object.keys(d)
    .filter((id) => id !== draftOf)
    .sort((a, b) => d[b].length - d[a].length || (a < b ? -1 : a > b ? 1 : 0));
  while (others.length && JSON.stringify(d).length > DRAFTS_MAX) delete d[others.shift()!];
  try {
    localStorage.setItem(DRAFTS, JSON.stringify(d));
    // (one whose chat isn't stored, no room for it left: still waiting too)
    for (const [id, t] of draftsPending) {
      const long = !!t.trim() && JSON.stringify(t).length > DRAFT_MAX;
      if (long) tooLong.add(id);
      else if (!t.trim() || chatStore || stored?.has(id) || there(id)) draftsPending.delete(id);
    }
  } catch {} // (refused: still waiting, in draftsPending, written with the next draft's write)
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
type Early = { chat: string; /** the page they were typed in */ page: string; of: string; at: number; text: string; /** no locks here: when that page was last known to be open */ on?: number };
const EARLY_DAYS = 30, page = Math.random().toString(36).slice(2), of = typeof localStorage === "undefined" ? "" : ownerNow() ?? "";
const readEarly = (): Early[] => {
  try { const v = JSON.parse(localStorage.getItem(HOST_EARLY) ?? "[]"); return Array.isArray(v) ? v.filter((e) => e && [e.chat, e.page, e.of, e.text].every((x) => typeof x === "string") && e.at > Date.now() - EARLY_DAYS * 86_400_000) : []; } catch { return []; }
};
// (storage that is full keeps nothing new: they're in the box, as any draft then)
const writeEarly = (l: Early[]) => { try { if (l.length) localStorage.setItem(HOST_EARLY, JSON.stringify(l)); else localStorage.removeItem(HOST_EARLY); } catch {} };
// (an account that never comes back: its old words go from the storage too)
try { const n = JSON.parse(localStorage.getItem(HOST_EARLY) ?? "[]")?.length, l = readEarly(); if (n !== l.length) writeEarly(l); } catch {}
/** Whether an account's words are for the one the hosts are of now (none known then: whose the hosts have become). */
const ours = (e: Early) => e.of === "" || e.of === ownerNow();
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
  if (all !== was) putDraft(id, all, true);
  if (mine.length && (readDrafts()[id] ?? "") === all) writeEarly(readEarly().filter((e) => !mine.some((m) => m.chat === e.chat && m.page === e.page && m.text === e.text)));
}
/** Now it is known: the words typed in that chat, in this page (`words`) and in others closed since, follow the draft kept. */
export function openedDraft(id: string, words: string) {
  early = "";
  const kept = draftsPending.get(id) ?? readDrafts()[id] ?? "";
  drafted(id, below(kept, [words]), kept, readEarly().filter((e) => e.chat === id && e.page === page && ours(e)));
  letOwnGo();
  void take(id, words);
}
/** The words of closed pages, in the order they were typed: before this page's own (`words`), where those still end it. */
async function take(id: string, words = "") {
  if (!readEarly().some((e) => e.chat === id && ours(e))) return;
  const free = await left();
  if (waits(id)) return;
  // (no locks: those of a page that may still be open are looked at again once that is known)
  if (!locks() && !later.has(id) && readEarly().some((e) => e.chat === id && ours(e) && !free(e))) { later.add(id); setTimeout(() => { later.delete(id); void take(id); }, OPEN_MS / 3); }
  const mine = readEarly().filter((e) => e.chat === id && ours(e) && free(e)).sort((a, b) => a.at - b.at);
  if (!mine.length) return;
  const was = draftOf === id ? editor.value : draftsPending.get(id) ?? readDrafts()[id] ?? "", ends = !!words.trim() && `\n\n${was}`.endsWith(`\n\n${words}`);
  const texts = mine.map((e) => e.text);
  drafted(id, ends ? below(below(was.slice(0, was.length - words.length).replace(/\n\n$/, ""), texts), [words]) : below(was, texts), was, mine);
}
/** The same for every other chat that's known here (`known`) and isn't the one being written in. */
export function earlyDrafts(known: (id: string) => boolean) {
  for (const id of new Set(readEarly().filter(ours).map((e) => e.chat))) if (id !== draftOf && known(id)) void take(id);
}
/** The answer is that somebody else is signed in now: whoever is at this page, still open, more likely typed its words
 *  than the account the hosts were of, so they're kept for neither. */
export function dropOwnEarly() { early = ""; const l = readEarly(), rest = l.filter((e) => e.page !== page); if (rest.length < l.length) writeEarly(rest); letOwnGo(); }
/** A chat that's gone: nothing typed for it stays. */
export function forgetEarly(...ids: string[]) { const l = readEarly(), rest = l.filter((e) => !(ids.includes(e.chat) && ours(e))); if (rest.length < l.length) writeEarly(rest); }
export function putDraft(id: string, text: string, now = false) {
  if (waits(id)) {
    early = text;
    if (text.trim()) hold();
    writeEarly([...readEarly().filter((e) => e.chat !== id || e.page !== page), ...(text.trim() ? [{ chat: id, page, of, at: Date.now(), text }] : [])]);
    return;
  }
  draftsPending.set(id, text);
  tooLong.delete(id);
  if (now) return flushDrafts();
  clearTimeout(draftTimer);
  draftTimer = window.setTimeout(flushDrafts, 300);
}
/** What's typed in a chat and not sent: in the box, if it's the one shown there, else its draft. */
export const unsentIn = (id: string): string => (draftOf === id ? editor.value : waits(id) ? early : draftsPending.get(id) ?? readDrafts()[id] ?? "");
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
/** The chat shown's draft in the composer, when another chat's was there. */
export function showDraft() {
  const id = current().id;
  if (draftOf === null || draftOf === id) return;
  dictation.finish(); // (dictating belongs to the chat it started in: it stops, its words in that chat's draft)
  setDraftOf(id);
  editor.value = waits(id) ? early : draftsPending.get(id) ?? readDrafts()[id] ?? "";
  fitComposer();
}
