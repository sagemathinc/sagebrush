// The Agents page (web/agents/page.ts): sending.
import type { Thread, UserEntry } from "../../workspace/agent-chat/events";
import { putDraft } from "./drafts";
import { hooks } from "./hooks";
import { chooseLinuxAgent } from "./linux";
import { renderAll, renderThread, scrollToEnd } from "./render";
import { current, live, session } from "./session";
import { LINUX_PROTO, dictation, draftOf, editor, linuxOf, pageAgent, setPendingFirst } from "./state";
import { clearContext } from "./chat-polish";
import { uiNext } from "./ui-flag";

// ---------------------------------------------------------------------------
// Sending


export function submit(mode: UserEntry["mode"]) {
  // (the next UI: "/clear", the agent starts fresh after the confirm (page/chat-polish.ts); the command isn't sent)
  if (uiNext() && mode !== "note" && editor.value.trim() === "/clear") { editor.value = ""; putDraft(draftOf || current().id, "", true); void clearContext(current()); return; }
  // (a chat with no agent yet: choose one first; an open model's chat (the next UI) has its agent)
  if (LINUX_PROTO && !live() && mode !== "note" && !linuxOf(current().id) && !pageAgent?.has(current().id)) {
    setPendingFirst(editor.value.trim() || null);
    void chooseLinuxAgent(true);
    return;
  }
  // (not connected, in a chat the demo may not answer: Send is inert and the draft stays, A14 C1; a note still posts)
  // (dictating stops as the message or note goes, its words heard so far in it: none is added after it)
  dictation.finish();
  if (!session.submit(editor.value, mode)) return;
  for (const f of hooks.sent) f(current());
  editor.value = "";
  putDraft(draftOf || current().id, "", true);
  renderAll();
  scrollToEnd(true);
}

export function answer(thread: Thread, attention: string, approve: boolean | "turn", turnId: string, instance: string) {
  if (session.answer(thread, attention, approve, turnId, instance)) renderThread();
}

export function speed() {
  return Number(new URLSearchParams(location.search).get("speed") ?? 1) || 1;
}

