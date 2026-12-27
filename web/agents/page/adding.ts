// The Agents page (web/agents/page.ts): the files on their way into a message, by name, under the box of the chat they
// were given to. A message sent there meanwhile waits for them (page/send.ts).
import { $ } from "./dom";
import { hooks } from "./hooks";
import { fileOnWay } from "./md-composer";
import { current } from "./session";
import { hostAgents } from "./state";

const now = new Set<{ chat: string; names: string[] }>();
/** How long before it's said (ms): a small file is there sooner, and the box doesn't jump for it. */
const SAY_MS = 250;
let line: HTMLElement | null = null;

function show() {
  const shown = current().id;
  const names = [...now].filter((w) => (hostAgents?.nowId(w.chat) ?? w.chat) === shown).flatMap((w) => w.names);
  if (!names.length && !line) return;
  if (!line) {
    line = Object.assign(document.createElement("div"), { id: "adding" });
    line.setAttribute("role", "status");
    line.style.cssText = "font-size:12px;color:var(--muted);margin-top:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
    $("#editor").after(line);
  }
  line.hidden = !names.length;
  line.textContent = names.length ? `Adding ${names.length < 3 ? names.join(" and ") : `${names[0]} and ${names.length - 1} more`}…` : "";
}

/** These files are on their way into that chat's message, until the function given back is called: with a file's place in
 *  `names`, that one no more; with none, all. */
export function filesAdding(chat: string, names: string[]): (file?: number) => void {
  const left = new Map(names.entries()), w = { chat, get names() { return [...left.values()]; } };
  fileOnWay(chat, true);
  const t = setTimeout(() => { now.add(w); show(); }, SAY_MS);
  return (file) => {
    if (file !== undefined) { left.delete(file); if (now.has(w)) show(); return; }
    clearTimeout(t); fileOnWay(chat, false); now.delete(w); show();
  };
}
hooks.threadRender.push(show);
