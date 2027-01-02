// "Sent with this message": what of the person's notes and shared pages went to the agent with a message, in a chat on one of
// their computers (the log's chat.given `added`, host/src/memory/added.ts). One closed line at the end of the message that
// began the turn, or of the line that stands for a wake; nothing where nothing was given, or its computer's Sagebrush is from
// before that was kept. Its words are agents' and people's: shown as plain text, never as HTML or Markdown.
import type { Thread, UserEntry } from "../../workspace/agent-chat/events";
import { hooks } from "./hooks";
import { uiNext } from "./ui-flag";

/** What one line says, and what it opens to; null: nothing was given. */
export function givenWords(x: unknown): { line: string; text: string } | null {
  const a = x as { notes?: unknown; pages?: unknown; text?: unknown } | null | undefined, keys = (o: unknown) => (o && typeof o === "object" && !Array.isArray(o) ? Object.keys(o) : []);
  if (!a || typeof a !== "object" || typeof a.text !== "string" || !a.text.trim()) return null;
  const n = keys(a.notes).length, pages = keys(a.pages), all = [...pages.slice(0, 4), ...(pages.length > 4 ? [`${pages.length - 4} more pages`] : []), ...(n ? [`${n} ${n === 1 ? "note" : "notes"}`] : [])];
  return { line: `Sent with this message: ${all.join(", ") || "a line about your notes"}`, text: a.text.replace(/^---\n/, "") };
}
/** The turn that a message began, if it began one: what went into a turn that ran had nothing with it. */
const turnOf = (e: UserEntry) => (e.mode === "steer" ? undefined : e.in_turn ?? e.ran);
/** What was given with a message: with several that began one turn, it's the last one's. */
function givenWith(t: Thread, e: UserEntry) {
  const turn = turnOf(e), x = turn === undefined ? undefined : t.given?.[turn];
  return x && t.entries.findLast((y) => y.kind === "user" && turnOf(y) === turn) === e ? givenWords(x) : null;
}
function put(node: HTMLElement, t: Thread, e: UserEntry) {
  const was = node.querySelector<HTMLDetailsElement>(":scope > .given-notes"), w = givenWith(t, e);
  if (!w) { was?.remove(); return; }
  if (was?.firstChild!.textContent === w.line && was.lastChild!.textContent === w.text) return;
  const d = was ?? document.createElement("details"), line = document.createElement("summary"), text = document.createElement("pre");
  // (data-k: it stays open as the message is drawn again)
  d.className = "given-notes"; d.dataset.k = `given:${e.id}`;
  line.textContent = w.line; text.textContent = w.text;
  d.replaceChildren(line, text);
  if (!was) node.append(d);
}

if (typeof window !== "undefined" && uiNext()) {
  /** the messages drawn, by their ids; and the chat and how much was given in it, as they were looked at last */
  let drawn = new Map<string, HTMLElement>(), chat = "", seen = "";
  hooks.entryNode.push((node, t, e) => {
    if (e.kind !== "user" || !(node.matches(".user") || e.marker === "woken")) return;
    if (chat !== t.id) { chat = t.id; drawn = new Map(); seen = ""; }
    drawn.set(e.id, node);
    put(node, t, e);
  });
  // (the computer notes what was given after the message was drawn, and the turn names its messages after that)
  hooks.threadRender.push((t) => {
    if (chat !== t.id || !t.given) return;
    const now = `${Object.keys(t.given).length}/${t.entries.length}/${t.entries.findLast((e): e is UserEntry => e.kind === "user" && turnOf(e) !== undefined)?.id ?? ""}`;
    if (now === seen) return;
    seen = now;
    for (const e of t.entries) { const node = e.kind === "user" && drawn.get(e.id); if (node && e.kind === "user") put(node, t, e); }
  });
}
