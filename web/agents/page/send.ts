// The Agents page (web/agents/page.ts): sending.
import type { Thread, UserEntry } from "../../workspace/agent-chat/events";
import { toast } from "./dom";
import { putDraft, sentFrom } from "./drafts";
import { hooks } from "./hooks";
import { chooseLinuxAgent } from "./linux";
import { noAgent, showWays } from "./no-agent";
import { renderAll, renderThread, scrollToEnd } from "./render";
import { current, live, session } from "./session";
import { hostAgents, dictation, draftOf, editor, linuxFor, linuxOf, pageAgent, setPendingFirst } from "./state";
import { clearContext } from "./chat-polish";
import { filesOnWay } from "./md-composer";
import { fitComposer } from "./composer-size";
import { sendWaits } from "./first-paint";
import { uiNext } from "./ui-flag";

// ---------------------------------------------------------------------------
// Sending


export function submit(mode: UserEntry["mode"]) {
  // (the words in the box are for the chat they were typed in: one gone from under them (its host forgotten in another
  //  tab, say) never has them sent to the chat shown after it)
  if (uiNext() && draftOf && draftOf !== current().id) { renderAll(); return; }
  if (hostAgents?.opening(current().id)) return;
  // (a file on its way into the message: it goes with it, so the message waits)
  if (filesOnWay(draftOf || current().id, (c) => hostAgents?.nowId(c) ?? c)) { toast("A file is still being added: send again in a moment.", 3000); return; }
  // (the next UI: "/clear", the agent starts fresh after the confirm (page/chat-polish.ts); the command isn't sent)
  if (uiNext() && mode !== "note" && editor.value.trim() === "/clear") { editor.value = ""; putDraft(draftOf || current().id, "", true); void clearContext(current()); return; }
  // (a chat with no agent yet: choose one first; an open model's chat (the next UI) has its agent)
  if (linuxFor(current().id) && !hostAgents?.remote(current()) && !live() && mode !== "note" && !linuxOf(current().id) && !pageAgent?.has(current().id)) {
    setPendingFirst(editor.value.trim() || null);
    void chooseLinuxAgent(true);
    return;
  }
  // (as the page starts: which agent it has isn't known yet)
  if (mode !== "note" && sendWaits(editor.value)) return;
  // (nobody answers here yet: the words stay in the box, and the ways to an agent are shown)
  if (mode !== "note" && editor.value.trim() && noAgent(current())) return showWays();
  // (not connected, in a chat the demo may not answer: Send is inert and the draft stays, A14 C1; a note still posts)
  // (dictating stops as the message or note goes, its words heard so far in it: none is added after it)
  dictation.finish();
  // (the composer is drawn anew as it's emptied: the caret stays in it, for the next message; by touch, only if it was)
  const at = document.activeElement, stay = !!at?.closest("#editor") || (!!at?.closest(".composer") && matchMedia("(pointer: fine)").matches);
  for (const f of hooks.sending) f(editor.value.trim());
  if (!session.submit(editor.value, mode)) { for (const f of hooks.sending) f(null); return; }
  let stays = false;
  for (const f of hooks.sent) if (f(current()) === true) stays = true;
  const id = draftOf || current().id;
  // (a host's chat has seen to that already: host-agents.ts)
  if (!hostAgents?.has(id)) sentFrom(id, editor.value.trim());
  editor.value = "";
  fitComposer();
  putDraft(id, "", true);
  renderAll();
  if (!stays) scrollToEnd(true);
  if (stay) editor.focus();
}

export function answer(thread: Thread, attention: string, approve: boolean | "turn", turnId: string, instance: string) {
  if (session.answer(thread, attention, approve, turnId, instance)) renderThread();
}

export function speed() {
  return Number(new URLSearchParams(location.search).get("speed") ?? 1) || 1;
}

