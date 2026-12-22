// The Agents page (web/agents/page.ts): the conversation.
import type { Thread } from "../../workspace/agent-chat/events";
import { ChatSession } from "../../workspace/agent-chat/session";
import { startFakeTurn } from "../fake-agent";
import { NOT_SENT, mayDemo } from "./connection";
import { toast } from "./dom";
import { renderAll, renderComposer, schedule } from "./render";
import { speed } from "./send";
import { LINUX_PROTO, STORE, agentCellsByPath, linuxClaude, linuxOf, pairing, setOpenArtifact, workspace } from "./state";

// ---------------------------------------------------------------------------
// The conversation (agent-chat/session.ts): its threads, the queue, the paired agent's turns and cards; this page's
// scripted demo, drawing and words around it

let storeFullSaid = 0;
let saveTimer = 0;
export let storeWaiting = false;
let over = false;
/** Nothing more is written from this document's chats (it went into the back/forward cache, its chats written first): a
 * later page's are the newer ones, and a save waiting here, or one a late change asks for, would undo them. */
export function stopSaving() {
  over = true;
  storeWaiting = false;
  clearTimeout(saveTimer);
}
// The paired agent's name, as it says (Claude, Codex, ...): the demo is Claude.
// (the /linux/ prototype's agent in browser names itself: "Message Codex…", "Stop Codex")
export const agentName = () => (pairing && pairing.state !== "closed" && pairing.hello?.agent.name?.trim().slice(0, 40)) || (LINUX_PROTO ? (linuxOf(current().id) ? (linuxOf(current().id)!.short === "Codex" ? "Codex" : "Claude") : "Claude or Codex") : "Claude");

export const session = new ChatSession({
  load() {
    try {
      return JSON.parse(localStorage.getItem(STORE) ?? "");
    } catch {
      return null; // (a first visit, or an old format: start fresh)
    }
  },
  store(s) {
    if (over) return;
    clearTimeout(saveTimer);
    storeWaiting = true;
    saveTimer = window.setTimeout(() => {
      storeWaiting = false;
      try {
        localStorage.setItem(STORE, JSON.stringify(s));
      } catch {
        // (storage full: the chats stay here, kept at the next save that fits; said, at most once a minute, not silent)
        if (Date.now() - storeFullSaid > 60_000) { storeFullSaid = Date.now(); toast("Your chats couldn't be saved: this browser's storage for them is full. Delete a chat you don't need.", 8000); }
      }
    }, 300);
  },
  pairing: () => pairing,
  // (the /linux/ prototype on localhost:41959: a chat goes to Claude Code running in this tab's own Linux, linux-proto)
  demo: (prompt, emit, chat) => (linuxClaude && chat ? linuxClaude.turn(prompt, emit, chat) : startFakeTurn(prompt, emit, speed())),
  // (the /linux/ prototype: no scripted reply ever; a chat goes to Claude in browser or waits for it)
  mayDemo: (t) => (LINUX_PROTO ? !!linuxOf(t.id) : mayDemo(t)),
  localAgent: (threadId) => linuxOf(threadId)?.name ?? null,
  emitted(thread, d, replayed) {
    if (d.type === "artifact") {
      // (one replayed from the agent's log after a reconnect is recorded, but never moves the pane)
      // (shown: its tab back if the person had closed it, #1792, as renderArtifacts does for any artifact shown)
      if (!replayed) setOpenArtifact((d as { id: string }).id);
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
    if (thread.id === state.current) schedule();
  },
  changed: (all) => (all ? renderAll() : renderComposer()),
  notSent(why) {
    // (over a runner, each cause in its own words: a queue that's full now, or a message over the connection's limit)
    if (why === "full") toast(NOT_SENT.full(agentName()), 6000);
    else if (why === "over") toast(NOT_SENT.over, 6000);
    else toast("The agent is disconnected");
  },
});
export const state = session.state;
export const save = () => session.save();
export const live = () => session.live();
export const isRunning = (thread: Thread) => session.isRunning(thread);
export const queues = session.queues;
export const cards = session.cards;
export const current = () => session.current();
export const interrupt = (thread: Thread) => session.interrupt(thread);

