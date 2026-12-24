// The Agents page (web/agents/page.ts), the next UI: a long code block in a chat's message, the person's or the agent's,
// shows its first lines and "Show all N lines". A tool's output has its own scrolling box already. What was opened stays
// open while the page is: a message is drawn again as its turn goes on.
import type { Thread, Turn, UserEntry } from "../../workspace/agent-chat/events";
import { hooks } from "./hooks";
import { uiNext } from "./ui-flag";

/** More lines than this are folded. */
export const FOLD_LINES = 20;
const opened = new Set<string>();

export function mountFoldCode() {
  if (!uiNext()) return;
  hooks.entryNode.push((node: HTMLElement, t: Thread, e: UserEntry | Turn) => {
    const id = `${t.id}\n${e.kind === "user" ? e.id : e.turn_id}`;
    [...node.querySelectorAll<HTMLElement>(".bubble pre, .msg pre")].forEach((pre, i) => fold(pre, `${id}\n${i}`));
  });
}

function fold(pre: HTMLElement, key: string) {
  const lines = (pre.textContent ?? "").replace(/\n$/, "").split("\n").length;
  if (lines <= FOLD_LINES) return;
  const b = document.createElement("button");
  b.type = "button"; b.className = "code-more";
  const draw = () => {
    const all = opened.has(key);
    pre.classList.toggle("code-fold", !all);
    b.textContent = all ? "Show less" : `Show all ${lines.toLocaleString("en")} lines`;
    b.setAttribute("aria-expanded", String(all));
  };
  const set = (all: boolean) => { if (all) opened.add(key); else opened.delete(key); draw(); };
  b.onclick = () => {
    // (folded from its end: the block stays in sight, the button where it was pressed as far as it can)
    const log = b.closest<HTMLElement>("#log"), was = b.getBoundingClientRect().top, less = opened.has(key);
    set(!less);
    if (less && log) log.scrollTop += b.getBoundingClientRect().top - was;
  };
  // (find in the chat: a match in the lines not shown opens it)
  pre.addEventListener("sb-unfold", () => set(true));
  pre.after(b);
  draw();
}
