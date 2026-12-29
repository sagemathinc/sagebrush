// The Agents page: what goes on while a chat's first turn waits for Linux in this tab: its start, the agent's program being
// installed, its start, the person's sign-in. The frame says it (web/cloud/linux/src/frame-client.js status()) to the whole
// page; here it becomes a card in each turn that waits (agent-chat/view.ts), in the place of the answer, never a bare spinner.
// Once the agent says something of its own the card is one quiet line, and the next turns of that chat have none.
import type { Draft } from "../../workspace/agent-chat/events";
import { tickPrep } from "../../workspace/agent-chat/view";

export type LinuxStatus = { text: string; frac: number | null; short: string };
type AgentId = "claude" | "codex";
const PRODUCT: Record<AgentId, string> = { claude: "Claude Code", codex: "Codex" };
type Words = { text: string; frac?: number; first?: true; waits?: true; slow?: true; turns?: true };

/** What a status of the frame's says to somebody who waits for `agent`; null: nothing (it's about the other one, or it's how
 *  the turn ends, which that says itself). */
export function progressWords(s: LinuxStatus, agent: AgentId): Words | null {
  const name = PRODUCT[agent], other = PRODUCT[agent === "claude" ? "codex" : "claude"], short = s.short;
  const frac = s.frac === null ? {} : { frac: s.frac };
  // (one sign-in at a time: the other one's holds this one up too)
  const signs = /^(Claude Code|Codex): sign in$/.exec(short)?.[1];
  if (signs) return { text: `Waiting for you to sign in to ${signs}, in the terminal`, waits: true };
  if (short === "couldn't start" || short === "turned off" || short === "not started" || short === "close this tab" || / not signed in$/.test(short) || short.toLowerCase().includes(other.toLowerCase())) return null;
  if (short === "starting") return { text: "Getting Linux ready", ...frac };
  if (short === "starting Linux") return { text: "Starting Linux", ...frac, slow: true };
  if (short === "Linux running") return { text: "Linux is running", ...frac };
  if (/ · signed in$/.test(short)) return starting(agent);
  if (/^installing /.test(short)) {
    const how = /^Installing [^…]*…\s*(.*)$/s.exec(s.text)?.[1] ?? "";
    // (said also where it's installed already, for a moment)
    if (!how) return { text: `Getting ${name} ready`, ...frac };
    return { text: how === "unpacking" ? `Unpacking ${name}` : how === "installing" ? `Installing ${name}: checking and copying it` : `Installing ${name}: ${how}`, ...frac, first: true, ...(how === "installing" ? { slow: true as const } : {}) };
  }
  if (/^starting /i.test(short)) return { text: `Starting ${name}`, ...frac };
  return { text: s.text.replace(/…$/, "").slice(0, 200), ...frac };
}
const starting = (agent: AgentId): Words => ({ text: `Starting ${PRODUCT[agent]}`, slow: true });

const took = (ms: number) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };

/** A turn that is answered at once shows no card. */
const SOON_MS = 600;
/** A card says the next thing this much later at the soonest: a download says how far it is with every piece. */
const EVERY_MS = 500;
/** What the frame says before the agent does: nothing of the agent's own. */
const ABOUT = new Set(["turn_started", "turn_state", "turn_info", "turn_meta"]);

type Waiting = { agent: AgentId; emit(d: Draft): void; since: number; said: string; at: number; next: Words; own: Words; slot?: true; /** it waits no more */ ready?(): void; timer?: ReturnType<typeof setTimeout> };
export type LinuxProgress = {
  /** what the frame says now */
  status(s: LinuxStatus): void;
  /** a turn begins; every event of its goes through what this returns: false, it isn't to be shown */
  turn(chat: string, agent: AgentId, emit: (d: Draft) => void): (e: { type: string } & Record<string, unknown>) => boolean;
  /** the chat's program has its message: one that waited for a place waits no more, though it hasn't answered yet */
  had(chat: string): void;
  /** the chat's agent starts anew at its next turn */
  forget(chat: string): void;
  /** the frame is gone */
  gone(): void;
};
export function linuxProgress(): LinuxProgress {
  let last: LinuxStatus | null = null, clock: ReturnType<typeof setInterval> | undefined;
  const waiting = new Map<string, Waiting>(), warm = new Set<string>();
  const time = () => {
    const on = [...waiting.values()].some((w) => w.said);
    if (on) clock ??= setInterval(() => { if (typeof document !== "undefined") tickPrep(document); }, 1000);
    else { clearInterval(clock); clock = undefined; }
  };
  const say = (w: Waiting) => {
    if (w.timer) return;
    const now = Date.now(), wait = (w.said ? w.at + EVERY_MS : w.since + SOON_MS) - now;
    if (wait > 0) { w.timer = setTimeout(() => { w.timer = undefined; say(w); }, wait); return; }
    // (all of it, not the words alone: a download moves on within one MB)
    const what = JSON.stringify(w.next);
    if (w.said === what) return;
    w.said = what; w.at = now;
    w.emit({ type: "model_prep", state: "load", step: "linux", ...w.next });
    time();
  };
  const over = (chat: string, w: Waiting) => { clearTimeout(w.timer); w.timer = undefined; if (waiting.get(chat) === w) waiting.delete(chat); time(); };
  return {
    status(s) {
      last = s;
      const signs = /^(Claude Code|Codex): sign in$/.exec(s.short)?.[1];
      for (const w of waiting.values()) {
        if (w.slot) continue;
        const next = progressWords(s, w.agent), other = PRODUCT[w.agent === "claude" ? "codex" : "claude"];
        if (next && signs !== other) w.own = next;
        if (next) w.next = next;
        // (the other one's sign-in is over, one way or the other: what this one was at)
        else if (s.short.startsWith(other) && w.next !== w.own) w.next = w.own;
        else continue;
        say(w);
      }
    },
    turn(chat, agent, emit) {
      const key = `${agent}|${chat}`;
      if (warm.has(key)) return () => true;
      const was = waiting.get(chat);
      if (was) over(chat, was);
      const own: Words = last ? { text: `Getting ${PRODUCT[agent]} ready` } : { text: "Loading Linux" }, next = (last && progressWords(last, agent)) ?? own;
      const w: Waiting = { agent, emit, since: Date.now(), said: "", at: 0, next, own: next.waits ? own : next };
      w.ready = () => {
        over(chat, w);
        warm.add(key);
        const ms = Date.now() - w.since;
        if (w.said) emit({ type: "model_prep", state: "ready", step: "linux", text: w.slot ? `${PRODUCT[agent]} began after ${took(ms)}, once another chat's turn had ended.` : `${PRODUCT[agent]} was ready after ${took(ms)}.`, ms });
      };
      waiting.set(chat, w);
      say(w);
      return (e) => {
        if (ABOUT.has(e.type)) return true;
        // (the frame's own line for the same, in Thinking)
        if (e.type === "thinking_delta" && /^Starting (Claude Code|Codex) in this tab…$/.test(String(e.text))) return false;
        if (waiting.get(chat) !== w) return true;
        // (so many of them run at once in a tab, and no more: it isn't ready yet)
        if (e.type === "thinking_delta" && /^Waiting for another chat's turn to end \(/.test(String(e.text))) {
          w.slot = true; w.next = { text: "Waiting for another chat's turn to end", turns: true };
          say(w);
          return false;
        }
        if (e.type === "turn_error" || (e.type === "turn_finished" && e.outcome !== "completed")) over(chat, w);
        else w.ready!();
        return true;
      };
    },
    had(chat) { const w = waiting.get(chat); if (w?.slot) w.ready!(); },
    forget(chat) { for (const a of Object.keys(PRODUCT)) warm.delete(`${a}|${chat}`); },
    gone() { last = null; warm.clear(); },
  };
}
