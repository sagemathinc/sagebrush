// The Agents page (web/agents/page.ts): the conversation.
import { paneShut } from "./pane-tab";
import type { Thread } from "../../workspace/agent-chat/events";
import { ChatSession } from "../../workspace/agent-chat/session";
import { startFakeTurn } from "../fake-agent";
import { goneHere, mayDemo } from "./connection";
import { toast } from "./dom";
import { renderAll, renderComposer, schedule } from "./render";
import { speed } from "./send";
import { renderSidebar } from "./sidebar";
import { hooks } from "./hooks";
import { linuxOpen, STORE, agentCellsByPath, demoStill, hostAgents, linuxClaude, linuxFor, linuxOf, pageAgent, pairing, setOpenArtifact, workspace } from "./state";
import { uiNext } from "./ui-flag";
import { zoneHere } from "../../workspace/person-time";
import { over } from "./left";
import { fileMode } from "./home";
import { noticed } from "./notices";
import { closedElsewhere } from "./pane";
import { whoseNow } from "../../workspace/signed-in";
import { recordWriter } from "../om/kept-for";
import { chatStoreNow, keepsNothing, openChatStore, type ChatStore } from "../../workspace/agent-chat/thread-store";

// ---------------------------------------------------------------------------
// The conversation (agent-chat/session.ts): its threads, the queue, the paired agent's turns and cards; this page's
// scripted demo, drawing and words around it

let storeFullSaid = 0;
let saveTimer = 0;
export let storeWaiting = false;
/** The classic page's last save was refused (storage full): its chats are as they are in this page alone. */
export let storeFailed = false;
/** This document is over (page/left.ts), its chats written: a save waiting here, or one a late change asks for (store,
 * below), would undo a later page's newer ones. And the turns this page runs itself are stopped, no queued one begun: a
 * model's tools would go on changing files, spending from the person's key, in a page nobody sees. */
export function stopSession() {
  storeWaiting = false;
  clearTimeout(saveTimer);
  session.end();
}

// The next UI (?ui=next): the chats kept in this browser's IndexedDB, one record per chat (no 5 MB cap), each write
// merged with what another tab wrote, never over it, the other tabs told and merging it in (agent-chat/thread-store.ts).
// Read before the session starts, so it starts from them. keepLegacy: the classic page (?ui=classic) reads only the old
// single key, so it's merged in and left as it is, and going back to the classic page loses nothing (it doesn't see the
// next UI's newer chats until the next UI is on again; they're kept in the store).
export const chatStore: ChatStore | null = uiNext() ? chatStoreNow({ keepLegacy: true }) ?? (await openChatStore({ keepLegacy: true }).catch(() => null)) : null;
/** The turns this tab runs now (its agents', in it), and their chats: running here, not merely shown as running. */
function liveTurns(threads: Thread[]): string[] {
  const out: string[] = [];
  for (const t of threads) if (session.isRunning(t)) out.push(t.id, ...session.turnsHere(t));
  return out;
}
/** A chat another tab changed or deleted, merged into this tab's memory: the page draws what changed. */
function chatsChanged(ids: string[], removed: string[]) {
  // (a chat deleted in another tab: gone here too, and said, never silently, even if this tab had just written in it)
  if (removed.length) toast(removed.length === 1 ? "A chat was deleted in another tab." : `${removed.length} chats were deleted in another tab.`, 6000);
  // (Home shown keeps its own file open: only a chat's pane closes with its chat)
  if (!state.threads.length) {
    const was = state.current;
    session.newThread();
    // (a host's chat shown stays shown)
    if (session.chat(was)) { state.current = was; session.save(); } else if (!fileMode) setOpenArtifact(null);
    renderAll();
    return;
  }
  if (!session.chat(state.current)) { state.current = state.threads.at(-1)!.id; if (!fileMode) setOpenArtifact(null); session.save(); renderAll(); return; }
  // (a file closed there is closed here too, as its ✕ here would, never opened again by this tab's having it shown)
  if (ids.includes(state.current)) closedElsewhere(state.current);
  if (ids.includes(state.current) || removed.length) renderAll();
  else schedule();
}
// The paired agent's name, as it says (Claude, Codex, ...): the demo is Claude.
// (the /linux/ prototype's agent in browser names itself: "Message Codex…", "Stop Codex")
export const agentName = () => (hostAgents?.label(current().id)?.agent ?? null) || (pageAgent?.label(current().id) ?? null) || (pairing && pairing.state !== "closed" && pairing.hello?.agent.name?.trim().slice(0, 40)) || (linuxFor(current().id) ? (linuxOf(current().id) ? (linuxOf(current().id)!.short === "Codex" ? "Codex" : "Claude") : "Claude or Codex") : goneHere(current()) ?? "Claude");

/** The classic page's chats, written. */
function write(s: typeof state) {
  storeWaiting = false;
  try {
    localStorage.setItem(STORE, JSON.stringify(s));
    storeFailed = keepsNothing(); // (stored in this page alone)
  } catch {
    storeFailed = true;
    // (storage full: the chats stay here, kept at the next save that fits; said, at most once a minute, not silent)
    if (Date.now() - storeFullSaid > 60_000) { storeFullSaid = Date.now(); toast("Your chats couldn't be saved: this browser's storage for them is full. Delete a chat you don't need.", 8000); }
  }
}
/** …now, where that waits still: a tab opened from here on has what was just sent in its chat, and not in its box. */
export function writeWaiting() { if (storeWaiting && !over) { clearTimeout(saveTimer); write(state); } }

export const session = new ChatSession({
  preface: (thread) => hooks.preface?.(thread) ?? null,
  prefaceEnd: (key, ok) => hooks.prefaceEnd?.(key, ok),
  load() {
    // (the next UI: the chats as the store has them, null for none)
    if (chatStore) return chatStore.loaded;
    try {
      return JSON.parse(localStorage.getItem(STORE) ?? "");
    } catch {
      return null; // (a first visit, or an old format: start fresh)
    }
  },
  store(s) {
    if (over) return;
    // (the next UI: written a moment after the change, merged with what another tab wrote; and the turns this tab runs
    //  said to the other tabs, so one opened meanwhile doesn't end them as interrupted)
    if (chatStore) { chatStore.setLive(liveTurns(s.threads)); return chatStore.save(s); }
    clearTimeout(saveTimer);
    storeWaiting = true;
    saveTimer = window.setTimeout(() => write(s), 300);
  },
  pairing: () => pairing,
  // (the next UI: a chat on one of the person's hosts is that host's)
  hosted: (id) => hostAgents?.thread(id) ?? null,
  remote: (t) => hostAgents?.remote(t) ?? null,
  // (the /linux/ prototype on localhost:41959: a chat goes to Claude Code running in this tab's own Linux, linux-proto)
  // (a chat whose agent runs in this page (an open model, the next UI): to it, whatever else is connected)
  zone: zoneHere,
  demo: (prompt, emit, chat, opened, by, zone) => (chat && pageAgent?.has(chat) ? pageAgent.turn(prompt, emit, chat, opened, by, zone) : linuxClaude && chat && linuxFor(chat) ? linuxClaude.turn(prompt, emit, chat, zone) : startFakeTurn(prompt, emit, speed())),
  inPage: (t) => !!pageAgent?.has(t.id),
  elsewhere: () => chatStore?.liveElsewhere() ?? new Set(),
  cutOff: (turn) => !!chatStore?.cutOff.has(turn),
  opened: (chat) => (pageAgent?.has(chat) ? pageAgent.opened(chat) : undefined),
  sender: (chat) => {
    // A later open model gets the earlier messages too. Count each writer at send time,
    // including queued messages, steers and messages answered by a different agent.
    const t = session.chat(chat), by = pageAgent?.has(chat) ? pageAgent.sender() : undefined;
    if (t) recordWriter(t, (by ? by() : whoseNow()) ?? "?");
    return by;
  },
  // (the /linux/ prototype: no scripted reply ever; a chat goes to Claude in browser or waits for it)
  mayDemo: (t) => !!pageAgent?.has(t.id) || (linuxFor(t.id) ? !!linuxOf(t.id) && linuxOpen() : mayDemo(t)),
  localAgent: (threadId) => pageAgent?.name(threadId) ?? linuxOf(threadId)?.name ?? null,
  emitted(thread, d, replayed) {
    if (d.type === "artifact") {
      // (one replayed from the agent's log after a reconnect is recorded, but never moves the pane)
      // (shown: its tab back if the person had closed it, #1792, as renderArtifacts does for any artifact shown)
      // (the next UI: never while Home is shown, whose tab it would take: the chat shows it when it is shown again)
      // (nor a panel the person closed: the header's count has it)
      if (!replayed && !fileMode && !paneShut(thread.id)) setOpenArtifact((d as { id: string }).id);
      // (a notebook the agent wrote: which cells, as it wrote them, for the written-by label)
      const art = d as { kind?: string; path?: string };
      if (art.kind === "notebook" && art.path && workspace) {
        const path = art.path;
        agentCellsByPath.set(
          path,
          workspace.read(path).then(
            (r) => {
              const cells = (r.content as { cells?: { id?: string; code?: string }[] } | null)?.cells ?? [];
              return new Map(cells.filter((c) => typeof c.id === "string" && typeof c.code === "string").map((c) => [c.id!, c.code!]));
            },
            () => null,
          ),
        );
      }
    }
    if (d.type === "attention" || d.type === "turn_finished") noticed();
    if (thread.id === state.current) schedule();
    // (another chat's agent asks, or was answered: its row in the list says so)
    else if (d.type === "attention") renderSidebar();
  },
  changed(all) {
    // (the demo is done where it was still at work: the chat is as any other)
    for (const id of demoStill) { const t = session.chat(id); if (!t || (!session.isRunning(t) && !t.queue?.length)) demoStill.delete(id); }
    if (all) renderAll(); else renderComposer();
  },
  notSent(why) {
    // (agent-pair.ts's bound on a frame)
    if (why === "over") toast("This message is over this connection's limit of about 12 MB, so it wasn't sent.", 6000);
    else toast("The agent is disconnected");
  },
});
export const state = session.state;
if (chatStore) {
  // (gone into the cache while the chats were being read: it keeps none)
  if (over) chatStore.cached();
  chatStore.handlers({
    hidden: () => document.hidden,
    // (the session hears of each: a message another tab sent, a chat it deleted, a turn of the agent's it saw)
    changed: (ids, removed) => { session.merged(ids, removed); chatsChanged(ids, removed); },
    failed: () => {
      if (Date.now() - storeFullSaid > 60_000) { storeFullSaid = Date.now(); toast("Your chats couldn't be saved: this browser's storage for them is full. Delete a chat you don't need.", 8000); }
    },
  });
  chatStore.attach(state);
  // (the turns this tab runs, said again while they run, even with nothing new to save (a long tool run))
  setInterval(() => { const l = liveTurns(state.threads); if (l.length) chatStore.setLive(l); }, 30_000);
  // (tests: the chats as stored, after the write under way, and the store's kind)
  (window as unknown as { __sbChatStore: unknown }).__sbChatStore = { read: () => chatStore.read(), flush: () => chatStore.flush(), kind: () => chatStore.kind };
  // (the page shown again: what another tab wrote while it was hidden, merged in now)
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void chatStore.takeRemote(); });
}
export const save = () => session.save();
export const live = () => session.live();
export const isRunning = (thread: Thread) => session.isRunning(thread);
export const queues = session.queues;
export const cards = session.cards;
export const current = () => session.current();
export const interrupt = (thread: Thread) => session.interrupt(thread);

