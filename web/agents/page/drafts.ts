// The Agents page (web/agents/page.ts): the composer's drafts.
import type { Thread } from "../../workspace/agent-chat/events";
import { chatStore, current, state } from "./session";
import { STORE, dictation, draftOf, editor, hostAgents, setDraftOf } from "./state";
import { INDEX_KEY } from "../../workspace/agent-chat/thread-store";
import { DRAFTS_KEY, HOST_CHAT_LISTS, isNewHostChat } from "../../workspace/hostlink/sign-out";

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
/** Whether a chat's draft is short enough to be kept. */
export const draftFits = (text: string) => JSON.stringify(text).length <= DRAFT_MAX;
// (drafts not written yet: a refused write keeps them here, so a chat shows its own again and the next write retries)
export const draftsPending = new Map<string, string>();
/** the ones too long to be written, waiting there though their chat's other changes have been */
const tooLong = new Set<string>();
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
  if (!draftsPending.size) return;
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
    for (const [id, t] of draftsPending) if (!t.trim() || JSON.stringify(t).length <= DRAFT_MAX) draftsPending.delete(id); else tooLong.add(id);
  } catch {} // (refused: still waiting, in draftsPending, written with the next draft's write)
}
/** What's typed in a host's chat the page opened at, before it's known whose the hosts are: the draft kept for it is
 *  neither shown nor written over meanwhile. */
let early = "";
const waits = (id: string) => !!hostAgents?.opening(id);
/** Now it is known: the words follow the ones kept. */
export function openedDraft(id: string, words: string) {
  early = "";
  const kept = draftsPending.get(id) ?? readDrafts()[id] ?? "", all = !words.trim() ? kept : kept.trim() ? `${kept}\n\n${words}` : words;
  if (draftOf === id && editor.value !== all) editor.value = all;
  if (words.trim()) putDraft(id, all, true);
}
export function putDraft(id: string, text: string, now = false) {
  if (waits(id)) { early = text; return; }
  draftsPending.set(id, text);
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
  editor.value = waits(id) ? early : draftsPending.get(id) ?? readDrafts()[id] ?? "";
}
