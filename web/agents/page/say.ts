// The Agents page: what a screen reader is told of the chat shown, in few words, as it happens: its agent answered,
// failed or stopped, asks something, or its host is gone or back. (The answer itself is in the page, to be read there.)
import { errorLine } from "../../workspace/agent-chat/events";
import type { Thread, Turn } from "../../workspace/agent-chat/events";
import { hooks } from "./hooks";
import { agentName } from "./session";

let line: HTMLElement | null = null, saidAt = 0;
/** Said politely: after what is being read, in the order it comes ("" takes the last words away, so that the same words
 *  again are said again). */
export function say(text: string) {
  if (!line) {
    line = document.createElement("div");
    line.id = "said"; line.className = "vh";
    line.setAttribute("role", "status");
    document.body.append(line);
    // (a region is read as it changes, so it's there before its first words)
    if (text) { setTimeout(() => say(text), 100); return; }
  }
  // (two things at once: both)
  const more = text && line.textContent && Date.now() - saidAt < 1000 ? `${line.textContent} ` : "";
  if (text) saidAt = Date.now();
  if (line.textContent !== more + text) line.textContent = more + text;
}

const stop = (s: string) => (/[.!?…]$/.test(s) ? s : `${s}.`);
let at = { chat: "", waits: false, had: false, turn: "", ran: false, asked: new Set<string>() };
/** The chat shown was drawn: what is new in it since the last time. One just shown says nothing: it's there to be read. */
function drawn(thread: Thread) {
  const t = thread.entries.findLast((e): e is Turn => e.kind === "turn"), last = thread.entries.at(-1);
  const runs = !!t && !t.outcome, waits = runs || (last?.kind === "user" && !last.marker && last.mode !== "note");
  const open = runs ? Object.values(t.attention).filter((a) => a.state === "open") : [];
  const same = at.chat === thread.id, was = at, agent = t?.agent || agentName();
  at = { chat: thread.id, waits, had: thread.entries.length > 0, turn: t?.turn_id ?? "", ran: runs, asked: new Set(open.map((a) => a.id)) };
  if (!same) return say("");
  if (runs && was.turn !== t.turn_id) say("");
  for (const a of open) if (!was.asked.has(a.id)) say(stop(`${agent} asks: ${a.title}`));
  if (t?.outcome && !t.left && (was.turn === t.turn_id ? was.ran : was.waits || was.had)) {
    say(t.error ? stop(errorLine(t.error.code, t.error.message, true)) : t.outcome === "error" ? `${agent}: this turn ended with an error.` : t.outcome === "interrupted" ? `${agent} stopped.` : `${agent} answered.`);
  }
}
hooks.threadRender.push(drawn);

let place = { chat: "", gone: false };
/** How the shown chat's host is reached, as the header says it: a loss is said, and that it's back. */
export function sayPlace(chat: string, state: string, host: string) {
  const same = place.chat === chat, gone = state === "on" ? false : state === "wait" ? same && place.gone : true;
  if (same && gone !== place.gone) say(`${host}: ${gone ? "not connected" : "connected again"}.`);
  place = { chat, gone };
}
