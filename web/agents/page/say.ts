// The Agents page: what a screen reader is told of the chat shown, in few words, as it happens: its agent answered,
// failed or stopped, asks something, or its host is gone or back. (The answer itself is in the page, to be read there.)
// What a chat has as it's opened, or while it's still being read, is there to be read: nothing of it is said; nor is
// what happens in it while Home or the board is shown.
// (first, as the modules that add to these may start before this one is through: told.ts)
export { sayWhileReading } from "./told";
import { given } from "./told";
import { errorLine } from "../../workspace/agent-chat/events";
import { creditWords } from "../../workspace/agent-chat/credit-help";
import type { Thread, Turn } from "../../workspace/agent-chat/events";
import { fileMode, overPlace } from "./home";
import { hooks } from "./hooks";
import { agentName, current } from "./session";

let log: HTMLElement | null = null;
let first: string[] | null = null; // (what waits for it to be there, in the order it was said)
/** Said politely, after what is being read: a line of its own for each, so the same words again are said again. */
function say(text: string) {
  if (fileMode || overPlace()) return;
  if (!log) {
    log = document.createElement("div");
    log.id = "said"; log.className = "vh";
    log.setAttribute("role", "log");
    log.setAttribute("aria-label", "What happened");
    document.body.append(log);
    // (lines are read as they come, so it's there before its first)
    first = [text];
    setTimeout(() => { const l = first ?? []; first = null; for (const x of l) say(x); }, 100);
    return;
  }
  if (first) { first.push(text); return; }
  const line = document.createElement("div");
  line.textContent = text;
  log.append(line);
  while (log.children.length > 8) log.firstChild!.remove();
}

const stop = (s: string) => (/[.!?…]$/.test(s) ? s : `${s}.`);
/** Whether a chat is still being read (its kept copy, then its host's): host-agents.ts. */
const reading = (chat: string) => given.reading(chat);

/** What was known of the chat shown when it was last drawn: its messages and turns (a turn's: whether it ran), and the
 *  permission prompts of its turns. */
let chat = "", entries = new Map<string, boolean>(), prompts = new Set<string>(), shownAt = 0;
function drawn(thread: Thread) {
  const was = entries, asked = prompts;
  // (a new chat's own id, once its host has made it: the same chat)
  const same = chat === thread.id, moved = !same && thread.entries.some((e) => e.kind === "user" && was.has(e.id));
  if (!same && !moved) { log?.replaceChildren(); if (first) first = []; shownAt = Date.now(); }
  chat = thread.id; entries = new Map(); prompts = new Set();
  const quiet = !moved && (!same || reading(thread.id));
  // (after the last one known; a chat that had none, one just begun here: what was since it's shown)
  const last = thread.entries.findLastIndex((e) => was.has(e.kind === "turn" ? e.turn_id : e.id));
  thread.entries.forEach((e, i) => {
    if (e.kind !== "turn") { entries.set(e.id, false); return; }
    const agent = e.agent || agentName(), runs = !e.outcome, before = was.get(e.turn_id);
    entries.set(e.turn_id, runs);
    const now = before ?? (last < 0 ? !was.size && e.started >= shownAt : i > last);
    if (runs) for (const a of Object.values(e.attention)) if (a.state === "open") {
      const k = `${e.turn_id}/${a.id}`;
      prompts.add(k);
      if (!quiet && !asked.has(k)) say(stop(`${agent} asks: ${a.title}`));
    }
    if (quiet || runs || e.left || !now) return;
    say(e.error ? stop(creditWords(e.error) || errorLine(e.error.code, e.error.message, true)) : e.outcome === "error" ? `${agent}: this turn ended with an error.` : e.outcome === "interrupted" ? `${agent} stopped.` : `${agent} answered.`);
  });
}
// (all of the chat, not what is drawn: a part far back is given to this one turn by turn, as it is read)
hooks.threadRender.push(() => drawn(current()));

let asking = { chat: "", ids: new Set<string>() };
/** What the shown chat's host's agent asks, each with its id, and what is said of it: the new ones. */
export function sayAsks(id: string, all: { id: string; text: string }[]) {
  const was = asking, quiet = was.chat !== id || reading(id);
  asking = { chat: id, ids: new Set(all.map((q) => q.id)) };
  if (!quiet) for (const q of all) if (!was.ids.has(q.id)) say(stop(q.text));
}

/** How the shown chat's host is reached, as the header says it: a loss is said, and that it's back. "": it has none. */
let place: { chat: string; gone?: boolean } = { chat: "" };
export function sayPlace(id: string, state: string, host: string) {
  const was = place.chat === id ? place.gone : undefined, gone = state === "on" ? false : state === "wait" ? was : true;
  if (was !== undefined && gone !== was) say(`${host}: ${gone ? "not connected" : "connected again"}.`);
  place = { chat: id, gone };
}
