// The agents chat's headless core: typed turn events (the stream cocalc-ai's
// turn-event projector produces) folded into a thread model the page renders.
// Nothing here touches the DOM, so other clients (CoCalc's own agent chat,
// mobile) can reuse it.
//
// Two kinds here are not (yet) in the projector's stream, and exist for the
// preview's UI questions: `tool_output` (a call's output while it runs) and
// `artifact` (a document, file or diff the turn produced, shown beside the
// chat).

import { webSummary } from "../agent-egress";

export type TurnOutcome = "completed" | "interrupted" | "error";

// One event of the stream. `seq` is per thread, strictly increasing by one.
export type TurnEvent = { seq: number; turn_id: string } & (
  | { type: "turn_started" }
  | { type: "turn_state"; state: string }
  | { type: "message_revised"; message: string; revision: number }
  | { type: "text_delta"; message: string; revision: number; text: string }
  | { type: "message_truncated"; message: string; revision: number }
  | { type: "thinking_delta"; text: string }
  | { type: "tool_call_started"; call: string; tool: string; name?: string; summary?: string }
  | { type: "tool_output"; call: string; text: string }
  | {
      type: "tool_call_finished";
      call: string;
      status: string;
      summary?: string;
      duration_ms: number;
      body?: string;
      body_cut?: true;
      diff?: { path: string; before: string; after: string };
    }
  | { type: "attention"; id: string; kind: string; state: "open" | "approved" | "denied"; title: string; summary?: string; detail?: string; instance?: string }
  | { type: "artifact"; id: string; kind: "markdown" | "code" | "diff" | "notebook" | "board"; title: string; lang?: string; body: string; path?: string }
  | { type: "turn_usage"; usage: { input_tokens: number; output_tokens: number; cache_read_tokens?: number; cache_write_tokens?: number } }
  // (W3: the model and thinking level the turn runs with, as the agent's backend reported them; either may be absent)
  | { type: "turn_info"; model?: string; effort?: string }
  | { type: "turn_error"; code: string; message: string }
  | { type: "turn_finished"; outcome: TurnOutcome; code?: string }
);
// An event without the stream's own fields, which the page (or the session) assigns.
export type Draft = TurnEvent extends infer E ? (E extends unknown ? Omit<E, "seq" | "turn_id"> : never) : never;

// What the person wrote, kept beside the agent's events.
export interface UserEntry {
  kind: "user";
  id: string;
  text: string;
  // "sent": to the agent now; "queued": after the running turn; "note": never sent; "steer": into the running turn
  mode: "sent" | "queued" | "note" | "steer";
  time: number;
  // (a steer's receipt, as the agent says it: "steering" (it went in), "delivered" (Claude took it), "queued" (it runs
  //  next instead, with why: "ended", the turn ended first; "codex", that agent takes it after the turn; "idle")
  //  and, on the page: "rejected", the agent refused it (chat.rejected: its turn ended at a grant's end); "delivered" and
  //  "rejected" are final)
  receipt?: "steering" | "delivered" | "queued" | "rejected";
  receipt_reason?: string;
  // (an in-browser agent's message: its own chat's agent, bound when sent or queued and again as it goes out (the chat
  //  switched agents meanwhile: the new one runs it); never the agent of the chat the person is looking at)
  agent?: string;
  // (a steer still without a receipt when a turn ended: no longer said to be on its way)
  settled?: boolean;
  // (it didn't go, or it was waiting as the page closed and the agent's log no longer says whether it went: only the
  //  person sends it. `unsent_why`: why it couldn't go; absent, it isn't known whether it went)
  unsent?: true;
  unsent_why?: "full" | "over" | "disconnected";
  // (a line across the chat, never sent: the agent's context was cleared here (C8), or the chat switched agents (C7)
  //  with or without the conversation so far; a note entry, so nothing that sends or exports messages takes it)
  marker?: "context-cleared" | "agent-switched";
}

export interface ToolCall {
  call: string;
  tool: string;
  name?: string;
  summary?: string;
  status: string; // "running" until finished
  output: string;
  body_cut?: boolean;
  duration_ms?: number;
  diff?: { path: string; before: string; after: string };
}

export interface Attention {
  id: string;
  kind: string;
  state: "open" | "approved" | "denied";
  title: string;
  summary?: string;
  detail?: string; // all of the request's arguments, for the person to review
  instance?: string; // (the page's own token for this card, which its click gives back: agent-cards.ts)
  // (a web card's, agent-egress.ts: its fixed sentences, the model's reason as shown, which buttons it offers and the
  //  words on its Allow buttons; a card without them is the two-button Allow / Deny)
  body?: string;
  reason?: string;
  buttons?: "deny" | "two" | "three";
  allow?: string;
  turn_label?: string;
}

export interface Artifact {
  id: string;
  kind: "markdown" | "code" | "diff" | "notebook" | "board";
  title: string;
  lang?: string;
  body: string;
  turn_id: string;
  // a workspace file: the pane shows (and edits) the file itself
  path?: string;
  // a file of another Files location (locations.ts: "cloud:<vid>", "machine:<id>"): `path` is within it
  location?: string;
}

// A turn's parts in arrival order: what the page lays out top to bottom.
export type Part =
  | { kind: "thinking"; text: string }
  | { kind: "message"; id: string; revision: number; text: string; truncated: boolean }
  | { kind: "tool"; call: string }
  | { kind: "attention"; id: string }
  | { kind: "artifact"; id: string }
  // (the person's message steered into this turn, where it went in: the turn shows it there (William, Dec 15: "The
  //  steer message needs to be shown inline in the right spot in the conversation"); the UserEntry of that id)
  | { kind: "steer"; id: string };

export interface Turn {
  kind: "turn";
  turn_id: string;
  state: string; // "running", then the outcome
  parts: Part[];
  tools: Record<string, ToolCall>;
  attention: Record<string, Attention>;
  outcome?: TurnOutcome;
  error?: { code: string; message: string };
  usage?: { input_tokens: number; output_tokens: number; cache_read_tokens?: number; cache_write_tokens?: number };
  // (W3: the model and thinking level of this turn, from its turn_info events: each field as the last one that carried
  //  it said; absent until one comes, and never carried from another turn)
  info?: { model?: string; effort?: string };
  started: number;
  finished?: number;
  // set for a turn of an agent on the person's computer (else the scripted demo's)
  agent?: string;
  // set for a turn the page runs itself (an agent in this page, or the scripted demo): never the paired agent's
  here?: true;
  // set for a turn of the paired agent's that the page ended by itself, its chat being answered by another agent now:
  // the paired one may still run it
  left?: true;
  // the connection to its agent was lost while it ran (a reload, a navigation, a dropped pairing); the agent's log
  // says how it went once the page is paired again (chat.resume), and its turn_finished clears this
  away?: true;
}

/** Live messages applied while the log before them was still to come (its ask was refused): the last number from before
 *  them, and their turns, each with its last number here and, if it began here, its first; and the artifacts and cards
 *  they changed and the steers they had receipts for, each with the number that did last (a card's key names its turn
 *  too). */
export interface Gap {
  after: number;
  turns: { id: string; from?: number; last: number }[];
  items?: { key: string; last: number }[];
}

export interface Thread {
  id: string;
  title: string;
  /** pinned by the person: listed under Pinned, above the recent chats */
  pinned?: boolean;
  entries: (UserEntry | Turn)[];
  artifacts: Artifact[];
  applied_seq: number;
  // the agent's own numbering (its log's, chat.resume): the last number applied here, and the run of the agent it
  // came from; the page's applied_seq above is its own, separate from these
  agent_seq?: number;
  agent_instance?: string;
  /** what the page still has to ask the log for, before agent_seq */
  agent_gap?: Gap;
  /** the messages waiting to go to the agent, first to go first (their ids): kept, so a reload sends each in its turn */
  queue?: string[];
  /** #1792: the artifacts whose tabs the person closed (their ids): kept with the chat; opening one again brings its tab
   *  back */
  closed?: string[];
}

export function newThread(id: string, title: string): Thread {
  return { id, title, entries: [], artifacts: [], applied_seq: 0 };
}

function turnOf(thread: Thread, turn_id: string, time: number): Turn {
  for (let i = thread.entries.length - 1; i >= 0; i--) {
    const e = thread.entries[i];
    if (e.kind === "turn" && e.turn_id === turn_id) return e;
  }
  const turn: Turn = { kind: "turn", turn_id, state: "running", parts: [], tools: Object.create(null), attention: Object.create(null), started: time };
  thread.entries.push(turn);
  return turn;
}

function messagePart(turn: Turn, id: string) {
  for (const p of turn.parts) if (p.kind === "message" && p.id === id) return p;
  return undefined;
}

// (the message's text as it goes on: its last part; if the person's steer went in after that part, the rest of the
//  message continues in a new part after the steer, so the turn reads "before → steer → after", not "before after →
//  steer". A revision of the message starts it over: its continuations go, and its first part is emptied)
function messageTail(turn: Turn, id: string): Extract<Part, { kind: "message" }> | undefined {
  let tail = -1, steer = -1;
  turn.parts.forEach((p, i) => { if (p.kind === "message" && p.id === id) tail = i; else if (p.kind === "steer") steer = i; });
  if (tail < 0) return undefined;
  const last = turn.parts[tail] as Extract<Part, { kind: "message" }>;
  if (steer > tail) {
    const next: Extract<Part, { kind: "message" }> = { kind: "message", id, revision: last.revision, text: "", truncated: false };
    turn.parts.push(next);
    return next;
  }
  return last;
}

// What an event may carry into the thread, checked as it's applied (turn events come from the agent's side): the kinds
// and states the view knows, an artifact's language as a short name, counts as numbers. A field outside its set is
// replaced by its fallback value, or the event is left out. A tool's or a prompt's id is the agent's: its record is
// read and written as an own property only (own, put), so an id like "__proto__" or "constructor" is an ordinary key, in
// a turn made here (null prototype) and in one kept from before (JSON's, an ordinary object) alike.
export const TOOL_STATUSES = ["running", "ok", "error", "unknown"] as const;
export const ATTENTION_STATES = ["open", "approved", "denied"] as const;
export const ARTIFACT_KINDS = ["markdown", "code", "diff", "notebook", "board"] as const;
const OUTCOMES: readonly TurnOutcome[] = ["completed", "interrupted", "error"];
const oneOf = <T extends string>(v: unknown, xs: readonly T[]): v is T => typeof v === "string" && (xs as readonly string[]).includes(v);
/** An artifact's language as a name the view can show: letters, digits and "+#._-", at most 32; anything else, none. */
export const langOf = (v: unknown): string | undefined => (typeof v === "string" && /^[A-Za-z0-9+#._-]{1,32}$/.test(v) ? v : undefined);
/** A count or a duration as a number the view can show: finite and not negative; anything else, none. */
export const count = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);
/** A record's own entry for `k`, never one inherited (an id like "__proto__" or "toString"). */
export const own = <T,>(rec: Record<string, T> | undefined, k: string): T | undefined => (rec && Object.hasOwn(rec, k) ? rec[k] : undefined);

// A Claude sign-in failure: the agent's closed reasons for it, said in the page's own words whatever text came with
// them, so Claude Code's own text (with its advice about a long-lived token) is never what the page shows (#1804). The
// one next step is `claude auth login`, on the computer running the agent (where Claude Code runs; this page may be
// on another device).
const SIGN_IN_WORDS: Readonly<Record<string, string>> = Object.freeze({
  claude_login_expired: "Your Claude sign-in expired. On the computer running your agent, run `claude auth login` in a terminal, then send your message again.",
  claude_not_signed_in: "Claude Code isn't signed in on the computer running your agent. There, run `claude auth login` in a terminal, then send your message again.",
});
/** A turn's error as the page says it: a sign-in reason in the page's words alone, any other as "Error: " and its text. */
export const errorLine = (code: string, message: string): string => own(SIGN_IN_WORDS, code) ?? `Error: ${message}`;
const put = <T,>(rec: Record<string, T>, k: string, v: T) => { Object.defineProperty(rec, k, { value: v, writable: true, enumerable: true, configurable: true }); };
/** A web card's own fields, each kept only in a form the view knows and within its bound (a stored thread's too). */
function webCard(e: any): Partial<Attention> {
  const str = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : undefined);
  const buttons = oneOf(e.buttons, ["deny", "two", "three"] as const) ? e.buttons : undefined;
  if (!buttons) return {};
  return { buttons, body: str(e.body, 400), reason: str(e.reason, 2048), allow: str(e.allow, 80), turn_label: str(e.turn_label, 400) };
}

// Applies one event. A duplicate (seq <= applied_seq) is dropped; a gap
// means the caller must ask for a reset (returns false).
export function apply(thread: Thread, e: TurnEvent, time = Date.now()): boolean {
  if (e.seq <= thread.applied_seq) return true;
  if (e.seq !== thread.applied_seq + 1) return false;
  thread.applied_seq = e.seq;
  const turn = turnOf(thread, e.turn_id, time);
  const last = turn.parts[turn.parts.length - 1];
  switch (e.type) {
    case "turn_started":
      turn.state = "running";
      break;
    case "turn_state":
      turn.state = e.state;
      break;
    case "message_revised": {
      const part = messagePart(turn, e.message);
      if (part) {
        part.revision = e.revision;
        part.text = "";
        part.truncated = false;
        turn.parts = turn.parts.filter((p) => !(p.kind === "message" && p.id === e.message && p !== part));
      } else {
        turn.parts.push({ kind: "message", id: e.message, revision: e.revision, text: "", truncated: false });
      }
      break;
    }
    case "text_delta": {
      const first = messagePart(turn, e.message);
      if (first && first.revision === e.revision) messageTail(turn, e.message)!.text += e.text;
      break;
    }
    case "message_truncated": {
      const part = [...turn.parts].reverse().find((p): p is Extract<Part, { kind: "message" }> => p.kind === "message" && p.id === e.message);
      if (part) part.truncated = true;
      break;
    }
    case "thinking_delta":
      if (last?.kind === "thinking") last.text += e.text;
      // (a thinking block whose text isn't shown streams deltas with none: no part until some text comes, #1789)
      else if (e.text.trim()) turn.parts.push({ kind: "thinking", text: e.text });
      break;
    case "tool_call_started":
      put(turn.tools, e.call, { call: e.call, tool: e.tool, name: e.name, summary: webSummary(e.name, e.summary), status: "running", output: "" });
      turn.parts.push({ kind: "tool", call: e.call });
      break;
    case "tool_output": {
      const tool = own(turn.tools, e.call);
      if (tool) tool.output += e.text;
      break;
    }
    case "tool_call_finished": {
      const tool = own(turn.tools, e.call);
      if (!tool) break;
      tool.status = oneOf(e.status, TOOL_STATUSES) && e.status !== "running" ? e.status : "unknown";
      if (e.summary != null) tool.summary = webSummary(tool.name, e.summary);
      if (e.body != null) tool.output = e.body;
      tool.body_cut = e.body_cut;
      tool.duration_ms = count(e.duration_ms);
      tool.diff = e.diff;
      break;
    }
    case "attention":
      if (!oneOf(e.state, ATTENTION_STATES)) break;
      if (!own(turn.attention, e.id)) turn.parts.push({ kind: "attention", id: e.id });
      put(turn.attention, e.id, { id: e.id, kind: e.kind, state: e.state, title: e.title, summary: e.summary, detail: e.detail, ...(typeof e.instance === "string" ? { instance: e.instance } : {}), ...webCard(e) });
      break;
    case "artifact": {
      if (!oneOf(e.kind, ARTIFACT_KINDS)) break;
      const existing = thread.artifacts.find((a) => a.id === e.id);
      // (an agent's artifact is always its turn's: one the event doesn't name a turn for is this turn's, so it is never
      //  taken for one the person opened from the sidebar (turn_id "": a board's live frame rather than its card))
      const value: Artifact = { id: e.id, kind: e.kind, title: e.title, lang: langOf(e.lang), body: e.body, turn_id: e.turn_id || turn.turn_id, ...(e.path ? { path: e.path } : {}) };
      // (one the person had opened from the sidebar, now written by the agent: it becomes the agent's, with its card here)
      const personOpened = !!existing && !existing.turn_id;
      if (existing) Object.assign(existing, value);
      if (personOpened && !turn.parts.some((p) => p.kind === "artifact" && p.id === e.id)) turn.parts.push({ kind: "artifact", id: e.id });
      if (!existing) {
        thread.artifacts.push(value);
        turn.parts.push({ kind: "artifact", id: e.id });
      }
      break;
    }
    case "turn_usage":
      // (a fresh object of the two counts, each finite and not negative; without an output count, none)
      if (count(e.usage?.output_tokens) !== undefined) {
        // (the cache counts only when the agent reports them (C12: the breakdown behind the token count))
        const cr = count(e.usage.cache_read_tokens), cw = count(e.usage.cache_write_tokens);
        turn.usage = { input_tokens: count(e.usage.input_tokens) ?? 0, output_tokens: count(e.usage.output_tokens)!, ...(cr !== undefined ? { cache_read_tokens: cr } : {}), ...(cw !== undefined ? { cache_write_tokens: cw } : {}) };
      }
      break;
    case "turn_info": {
      if (turn.outcome) break; // (a finished turn's info is what it ran with: nothing said after its end)
      // (only well-formed fields, as the agent bounds them: a model id as given, never mapped to a name)
      const model = typeof e.model === "string" && /^[A-Za-z0-9._:\/@[\]-]{1,128}$/.test(e.model) ? e.model : undefined;
      const effort = typeof e.effort === "string" && /^[a-z0-9]{1,16}$/.test(e.effort) ? e.effort : undefined;
      if (model !== undefined || effort !== undefined) turn.info = { ...turn.info, ...(model !== undefined ? { model } : {}), ...(effort !== undefined ? { effort } : {}) };
      break;
    }
    case "turn_error":
      turn.error = { code: e.code, message: e.message };
      break;
    case "turn_finished":
      turn.outcome = OUTCOMES.includes(e.outcome) ? e.outcome : "error";
      turn.state = turn.outcome;
      turn.finished = time;
      delete turn.away;
      for (const tool of Object.values(turn.tools)) if (tool.status === "running") tool.status = "unknown";
      break;
  }
  return true;
}

const lastTurn = (thread: Thread, whose: "agent" | "page") => thread.entries.findLast((e): e is Turn => e.kind === "turn" && !!e.here === (whose === "page"));

/** The last turn of the paired agent's in the thread ("agent"), or of the page's own ("page"), if it is running: never
 *  one that is away (its agent isn't connected, so nothing on the page may bind to it). The two may run at once, when a
 *  chat has just changed from one to the other, so whoever asks says whose. */
export function runningTurn(thread: Thread, whose: "agent" | "page"): Turn | undefined {
  const e = lastTurn(thread, whose);
  return e && !e.outcome && !e.away ? e : undefined;
}

/** The paired agent's last turn in the thread, if it is away (the page's own never is). */
export function awayTurn(thread: Thread): Turn | undefined {
  const e = lastTurn(thread, "agent");
  return e && !e.outcome && e.away ? e : undefined;
}

/** Whether this very turn, whosever it is, is the last of its kind and running. */
export function turnRuns(thread: Thread, turn_id: string): boolean {
  return runningTurn(thread, "agent")?.turn_id === turn_id || runningTurn(thread, "page")?.turn_id === turn_id;
}
