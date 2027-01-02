// The agents chat's headless core: typed turn events (the stream cocalc-ai's
// turn-event projector produces) folded into a thread model the page renders.
// Nothing here touches the DOM, so other clients (CoCalc's own agent chat,
// mobile) can reuse it.
//
// Two kinds here are not (yet) in the projector's stream, and exist for the
// preview's UI questions: `tool_output` (a call's output while it runs) and
// `artifact` (a document, file or diff the turn produced, shown beside the
// chat).

import { isWebTool, webSummary } from "../agent-egress";
import { messageKey } from "./preface";
import { modelsOf, type ModelUse, type Paid, paidOf } from "./usage";

export type TurnOutcome = "completed" | "interrupted" | "error";

// One event of the stream. `seq` is per thread, strictly increasing by one.
export type TurnEvent = { seq: number; turn_id: string } & (
  | { type: "turn_started" }
  | { type: "turn_state"; state: string }
  | { type: "message_revised"; message: string; revision: number }
  | { type: "text_delta"; message: string; revision: number; text: string; attached?: string[] }
  | { type: "message_truncated"; message: string; revision: number }
  | { type: "thinking_delta"; text: string }
  // (`input_left`, and `body_left` and `diff_left` of its end: so long is what a host left out of it, chat.events in short)
  | { type: "tool_call_started"; call: string; tool: string; name?: string; summary?: string; input?: string; input_left?: number }
  | { type: "tool_output"; call: string; text: string }
  | {
      type: "tool_call_finished"; body_left?: number; diff_left?: number;
      call: string;
      status: string;
      summary?: string;
      duration_ms: number;
      body?: string;
      body_cut?: true;
      diff?: { path: string; before: string; after: string };
      saved?: string[];
      picture?: Picture;
    }
  | { type: "attention"; id: string; kind: string; state: "open" | "approved" | "denied"; title: string; summary?: string; detail?: string; instance?: string }
  | { type: "artifact"; id: string; kind: "markdown" | "code" | "diff" | "notebook" | "board"; title: string; lang?: string; body: string; body_left?: number; path?: string; /** on a host, in a folder of the chat's own: its whole path there */ file?: string; /** the agent opened it for the person: shown, though it was there before */ open?: boolean }
  | { type: "turn_usage"; subscription?: Turn["subscription"]; usage: { input_tokens: number; output_tokens: number; cache_read_tokens?: number; cache_write_tokens?: number; cost_usd?: number; prefill_tps?: number; decode_tps?: number }; models?: ModelUse[]; paid?: Paid; duration_ms?: number; /** the companies whose computers answered, where OpenRouter says (an open model's turn) */ served?: string[] }
  // (a model getting ready on this browser's GPU (WebLLM): its download, its load onto the GPU, its shaders; then ready
  //  (how long it took, and whether it was downloaded or loaded from this browser) or failed (why). One card in the turn,
  //  its line and bar replaced by each event, never appended; nothing of it in Thinking)
  //  (`program`: not a model but the agent's own program, being installed on its host; step: "unpack", once it's downloaded; "back", its message was taken back)
  | { type: "model_prep"; state: PrepState; text: string; done?: number; total?: number; frac?: number; ms?: number; program?: string; step?: string; first?: boolean; waits?: boolean; slow?: boolean; turns?: boolean; code?: string; size?: number }
  //  (step "linux": Linux and the agent's program getting ready in this tab (page/linux-progress.ts); `first`: only the first
  //  time is as long; `waits`: for the person, at its terminal; `slow`: a step that says nothing for a while, and is well; `turns`: for another chat's turn to end)
  // (how the turn's model is doing right now, for the Working line: waiting for its first token (or, a model that
  //  answers all at once, generating), streaming at a speed, running a tool, or waiting for the
  //  credit that other requests hold; ms: since that phase began)
  | { type: "turn_speed"; phase: "waiting" | "generating" | "streaming" | "tool" | "credit"; ms?: number; tokens?: number; tps?: number }
  // (W3: the model and thinking level the turn runs with, as the agent's backend reported them; either may be absent)
  | { type: "turn_info"; model?: string; effort?: string; of?: string }
  // (the agent's own words about the turn it is running (its turn_meta tool): a subject line for the Turns view and a
  //  priority, high (it needs the person), normal or low (for the record); the last call wins, "" clears the subject)
  | { type: "turn_meta"; subject?: string; priority?: string }
  // (`agent`, `account`, `waits`: a host's program that isn't signed in there, which sign-in, and that it had nothing of its
  //  message yet)
  | { type: "turn_error"; code: string; message: string; agent?: string; account?: string; waits?: boolean }
  | { type: "turn_finished"; outcome: TurnOutcome; code?: string }
);
export type PrepState = "download" | "load" | "shaders" | "ready" | "failed";
export const PREP_STATES: readonly PrepState[] = ["download", "load", "shaders", "ready", "failed"];
// An event without the stream's own fields, which the page (or the session) assigns.
export type Draft = TurnEvent extends infer E ? (E extends unknown ? Omit<E, "seq" | "turn_id"> : never) : never;

// What the person wrote, kept beside the agent's events.
export interface UserEntry {
  kind: "user";
  /** Written by someone else in a chat imported from an agent's file. */
  theirs?: true;
  id: string;
  text: string;
  // "sent": to the agent now; "queued": after the running turn; "note": never sent; "steer": into the running turn
  mode: "sent" | "queued" | "note" | "steer";
  time: number;
  // (a steer's receipt, as the agent says it: "steering" (it went in), "delivered" (Claude took it), "queued" (it runs
  //  next instead, with why: "ended", the turn ended first; "codex", that agent takes it after the turn; "idle")
  //  and, on the page: "rejected", the agent refused it (chat.rejected: its turn ended at a grant's end); "delivered" and
  //  "rejected" are final. A message sent to begin a turn has one only when it's refused: "rejected")
  receipt?: "steering" | "delivered" | "queued" | "rejected";
  receipt_reason?: string;
  // (what the page told the agent with it, in front of its text: what happened to the workspace's tasks since the
  //  agent's last message (agents/delegate.ts taskNewsText); shown, folded, under the bubble)
  context?: string;
  // (an in-browser agent's message: its own chat's agent, bound when sent or queued and again as it goes out (the chat
  //  switched agents meanwhile: the new one runs it); never the agent of the chat the person is looking at)
  agent?: string;
  // (a steer still without a receipt when a turn ended: no longer said to be on its way)
  settled?: boolean;
  // (it didn't go, or it was waiting as the page closed and the agent's log no longer says whether it went: only the
  //  person sends it. `unsent_why`: why it couldn't go, "run": its agent has started again since; "page": the page it waited in, for an agent of its own, is gone; "turn": the running turn it was for ended before its agent was given it; absent, it isn't known whether it went)
  unsent?: true;
  unsent_why?: "full" | "over" | "disconnected" | "run" | "page" | "turn";
  // (a queued one: on its way into the turn that runs in the page itself, whose agent hasn't been given it yet)
  steers?: true;
  /** (a chat on a host) it went, and no answer came: whether the host has it isn't known. The person may take it back */
  doubt?: true;
  /** (a chat on a host) the turn that has it, as its host said */
  in_turn?: string;
  /** one that hasn't gone: whom it was written for. The paired agent, by its name, and its run (undefined: one without a
   *  log); or `here`: whoever answers this chat in the page. It goes to no other by itself; absent (a message kept from
   *  before), it isn't known, and it goes to none */
  to?: { agent?: string; run?: string; here?: true };
  /** sent while a turn ran (when): it goes before those waiting since before, the last such first */
  ahead?: number;
  /** how often the page changed what it says of one that hasn't gone (waiting, not sent): the last word counts */
  v?: number;
  /** its place among the chat's entries, once two copies of the chat were merged (thread-merge.ts) */
  pos?: number;
  // (a line across the chat, never sent: the agent's context was cleared here (C8), or the chat switched agents (C7)
  //  with or without the conversation so far; a note entry, so nothing that sends or exports messages takes it)
  //  ("woken": a message of its host's own, which a watch, a sensor or a schedule there made: what started the turn after it;
  //  "notice": what its host tells the person, and its agent doesn't have)
  //  ("context-back": its agent's context is that of an earlier turn's end from here on)
  marker?: "context-cleared" | "context-back" | "agent-switched" | "woken" | "notice";
  /** (notice) it names the person's own sign-ins there: for them alone, so no copy of the chat has it */
  signIns?: true;
  /** (woken) a new session answers it, not the chat's agent */
  fresh?: true;
  /** the question of the agent's this answers, in short (a chat on one of the person's hosts) */
  answers?: string;
  /** …that question's id there */
  question?: string;
  /** …which was closed after this answer to it failed: the answer is given to nobody any more */
  closed?: true;
  /** (a chat on one of the person's hosts) the turn it ran in, as its host says: several that waited run in one */
  ran?: string;
  /** …and those it was tried in before (the agent's program couldn't be installed, say), oldest first */
  tried?: string[];
}

/** A picture the agent drew: its file, as a message names an attached one, and its size in pixels. */
export type Picture = { path: string; w: number; h: number };
export interface ToolCall {
  call: string;
  tool: string;
  name?: string;
  summary?: string;
  /** what it was given to run (a Python call's code, no other tool's: toolInput), shown above its output */
  input?: string;
  status: string; // "running" until finished
  output: string;
  body_cut?: boolean;
  duration_ms?: number;
  diff?: { path: string; before: string; after: string };
  /** what isn't here of what it was given and gave (a host's chat.events in short): the events that have it whole */
  left?: { in?: number; out?: number; diff?: true };
  /** the addresses of the files the call kept (an open model's Python run), as the page knows them */
  saved?: string[];
  picture?: Picture;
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
  // (a question that isn't a permission, e.g. an open model's "seems stuck" pause: its Deny button's words, and what the
  //  card says once answered either way)
  deny?: string;
  allowed?: string;
  denied?: string;
}

export interface Artifact {
  id: string;
  kind: "markdown" | "code" | "diff" | "notebook" | "board";
  title: string;
  lang?: string;
  body: string;
  turn_id: string;
  /** the number of the event that wrote it last, as its turn's `seq` */
  seq?: number;
  /** when that was (ms) */
  at?: number;
  // a workspace file: the pane shows (and edits) the file itself
  path?: string;
  /** its text isn't here: the number of the event that has it (HostChats.fill) */
  left?: number;
  /** the number of the event with which its agent last opened it for the person */
  opened?: number;
  /** a file of a host's, by its whole path there, till the page has put it in its place (page/host-agents.ts) */
  file?: string;
  // a file of another Files location (locations.ts: "cloud:<vid>", "machine:<id>"): `path` is within it
  location?: string;
}

// A turn's parts in arrival order: what the page lays out top to bottom.
export type Part =
  | { kind: "thinking"; text: string; at?: number }
  // (`time`: when it was begun, in a chat of a host's, whose log says so; else only its turn's start is known)
  | { kind: "message"; id: string; revision: number; text: string; truncated: boolean; time?: number; attached?: string[] }
  | { kind: "tool"; call: string }
  | { kind: "attention"; id: string }
  | { kind: "artifact"; id: string }
  // (the person's message steered into this turn, where it went in: the turn shows it there (William, Dec 15: "The
  //  steer message needs to be shown inline in the right spot in the conversation"); the UserEntry of that id)
  | { kind: "steer"; id: string }
  // (the model getting ready on this browser's GPU: one per turn, updated in place)
  | { kind: "prep"; state: PrepState; text: string; done?: number; total?: number; frac?: number; ms?: number; program?: string; unpack?: true; back?: true; /** not installed, and not to be before the person says so: what that downloads (0: not said) */ asks?: number;
      /** Linux in this tab: when it last said something new, and what the event said of it */
      linux?: { at: number; first?: true; waits?: true; slow?: true; turns?: true } };

export interface Turn {
  kind: "turn";
  turn_id: string;
  state: string; // "running", then the outcome
  parts: Part[];
  tools: Record<string, ToolCall>;
  attention: Record<string, Attention>;
  outcome?: TurnOutcome;
  /** `signIn`: the sign-in that isn't good on its host; `waits`: its agent had nothing of its message, which the host keeps
   *  for it */
  error?: { code: string; message: string; signIn?: { agent: "claude" | "codex"; id: string }; waits?: true };
  /** A usage limit ended this turn. Its reset in ms, or null if the program gave no time. */
  limitReset?: number | null;
  /** (a chat on one of the person's hosts) who ended a turn that was cut off, as the host's log says: the person (Stop), the
   *  host, the agent's program, or nobody (the host was killed); `why` for the middle two */
  cut?: { by: "person" | "host" | "program" | "nobody"; why?: string };
  /** A multi-sign-in host's choice for this turn. Only that host knows the identity's display text. */
  subscription?: { id: string; identity?: string };
  usage?: { input_tokens: number; output_tokens: number; cache_read_tokens?: number; cache_write_tokens?: number; cost_usd?: number; prefill_tps?: number; decode_tps?: number };
  /** what each model it used took of that (usage.ts), and how it was paid for: only of a turn whose agent says */
  models?: ModelUse[]; paid?: Paid;
  /** the time this turn spent getting its model ready (model_prep's ready events): not counted as the turn's own time */
  prep_ms?: number;
  /** the Working line's live figures (turn_speed), while it runs */
  live?: { phase: "waiting" | "generating" | "streaming" | "tool" | "credit"; ms?: number; tokens?: number; tps?: number };
  // (W3: the model and thinking level of this turn, from its turn_info events: each field as the last one that carried
  //  it said; absent until one comes, and never carried from another turn)
  info?: { model?: string; effort?: string; /** (an open model's) which one of all that have that id: a mark (om/label.ts modelMark), or its id on its host */ of?: string };
  // (what the agent said of this turn with turn_meta (the Turns view's subject and priority); only ever on a turn, the
  //  agent's own, never on a person's message; absent until it says so)
  meta?: TurnMeta;
  /** (a host's chat of which only the end is here) it began before what's here: some of it is missing */
  above?: true;
  started: number;
  finished?: number;
  // set for a turn of an agent on the person's computer (else the scripted demo's)
  agent?: string;
  // set for a turn the page runs itself (an agent in this page, or the scripted demo): never the paired agent's
  here?: true;
  // set for a turn of the paired agent's that the page ended by itself, its chat being answered by another agent now:
  // the paired one may still run it
  left?: true;
  // (of one the page ran itself: that page ended without a word, as one the browser ends for want of memory)
  cutOff?: true;
  /** the person's message it answers (its id): of a turn of the page's own, the one it was started for; of a paired
   *  agent's, the one the agent says (session.ts). "": none said (a turn the agent began on its own). Absent in a chat
   *  kept from before turns said it */
  answers?: string;
  // the connection to its agent was lost while it ran (a reload, a navigation, a dropped pairing); the agent's log
  // says how it went once the page is paired again (chat.resume), and its turn_finished clears this
  away?: true;
  /** the last event of it that is in: its agent's number, or for one of an agent without a log, or of the page's own, the
   *  page's */
  seq?: number;
  /** how often the page changed what it says of one running (away, back, left): the last word counts */
  v?: number;
  /** its place among the chat's entries, once two copies of the chat were merged (thread-merge.ts) */
  pos?: number;
  /** the person tried this failed or interrupted turn again (the next UI's Retry): a new turn below answers the same
   *  message */
  retried?: true;
  /** a new session's that one of its host's sensors started: the chat's agent knows nothing of it */
  fresh?: true;
}

/** Live messages applied while the log before them was still to come (its ask was refused): the last number from before
 *  them, and their turns, each with its last number here and, if it began here, its first; and the artifacts and cards
 *  they changed and the steers they had receipts for, each with the number that did last (a card's key names its turn
 *  too). */
export interface Gap {
  after: number;
  turns: { id: string; from?: number; last: number }[];
  items?: { key: string; last: number }[];
  /** the last number in as this was written: a chat that has a later one went on in a page that knows no gaps */
  top?: number;
}

/** A chat's place in the log of one run of an agent. */
export interface RunPlace {
  /** the last number of it that is in */
  agent_seq?: number;
  /** when the page first followed it (ms): the last such run is the one the chat's own fields are of */
  agent_since?: number;
  /** its agent's name */
  agent_name?: string;
  /** what the page still has to ask the log for, before agent_seq */
  agent_gap?: Gap;
}

export interface Thread extends RunPlace {
  id: string;
  title: string;
  /** the title is the person's (title.ts: the page never gives the chat another) */
  named?: true;
  /** the title the page gave it (title.ts): with another one, the person named it */
  made?: string;
  /** pinned by the person: listed under Pinned, above the recent chats */
  pinned?: boolean;
  /** Writers in a chat sent to open models. Each must agree before their messages can go to providers that train.
   *  Account hashes, "" signed out, "?" for earlier writers whose account is unknown or gone. */
  omWriters?: string[];
  /** the project it's listed in (agents/page/projects.ts), by its id */
  project?: string;
  entries: (UserEntry | Turn)[];
  artifacts: Artifact[];
  applied_seq: number;
  // the agent's own numbering (its log's, chat.resume): the run of the agent the chat followed last, and its place in that
  // run's log (RunPlace); the page's applied_seq above is its own, separate from these
  agent_instance?: string;
  /** the runs it followed before that one, or beside it (another tab of this browser may be connected to another agent),
   *  each with its own place */
  agent_runs?: Record<string, RunPlace>;
  /** the messages waiting to go to the agent, first to go first (their ids): kept, so a reload sends each in its turn */
  queue?: string[];
  /** the messages the person removed before they went (their ids): another tab's copy doesn't bring them back */
  removed?: string[];
  /** #1792: the artifacts whose tabs the person closed (their ids): kept with the chat; opening one again brings its tab
   *  back */
  closed?: string[];
  /** what the agent asked the person (a chat on one of the person's hosts), by the question's id: in short, and in
   *  which turn */
  asked?: Record<string, { text: string; turn?: string }>;
  /** what went to the agent with a turn's first message of the person's notes and shared pages, as the computer's log has it,
   *  by the turn (agents/page/given-notes.ts) */
  given?: Record<string, unknown>;
  /** the Turns view's state for this chat (reader-model.ts): its view, what's read, starred; merged across tabs by its
   *  own rules (thread-merge.ts) */
  reader?: import("./reader-model").ReaderState;
}

/** What the line of a chat given to another agent says when that agent got what was said before; without it, it didn't. */
export const GIVEN_SO_FAR = "which was given the conversation so far";
/** A line put in a chat's log ("Context cleared"): above the messages still `waiting` in the queue, which are answered
 *  after it; never above a turn. */
export function putMarker(entries: (UserEntry | Turn)[], marker: NonNullable<UserEntry["marker"]>, text: string, waiting: readonly UserEntry[] = []) {
  const ids = new Set(waiting.map((e) => e.id));
  let at = entries.length;
  for (let i = at - 1; i >= 0; i--) { const e = entries[i]; if (e.kind === "turn" || !(ids.has(e.id) || e.mode === "note")) break; if (ids.has(e.id)) at = i; }
  entries.splice(at, 0, { kind: "user", id: crypto.randomUUID(), text, mode: "note", time: Date.now(), marker });
}

/** What came since the last "Context cleared" line, in order (everything, without one). A message queued before the line
 *  and answered after it (Stop and clear) stands above the line, its turn below: it came since too, and is put with the
 *  last turn that answered it, before the retried ones right above that. (A copy kept from before the message went out with
 *  a note has its first id: messageKey) */
export function sinceClear(entries: (UserEntry | Turn)[]): (UserEntry | Turn)[] {
  const cut = entries.findLastIndex((e) => e.kind === "user" && e.marker === "context-cleared");
  if (cut < 0) return entries;
  const before = entries.slice(0, cut), since = entries.slice(cut + 1), last = new Map<string, number>(), at = new Map<number, UserEntry>();
  const of = (e?: UserEntry | Turn) => (e?.kind === "turn" && e.answers ? messageKey(e.answers) : undefined);
  since.forEach((e, i) => { const k = of(e); if (k !== undefined) last.set(k, i); });
  for (const [k, i] of last) {
    const u = before.find((x): x is UserEntry => x.kind === "user" && messageKey(x.id) === k);
    if (!u) continue;
    let first = i;
    while (of(since[first - 1]) === k) first--;
    at.set(first, u);
  }
  return since.flatMap((e, i) => (at.has(i) ? [at.get(i)!, e] : [e]));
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
const side = (v: unknown) => Number.isInteger(v) && (v as number) > 0 && (v as number) <= 8192;
/** A drawn picture as the view can show it: a file's path and a size there can be; anything else, none. */
export const pictureOf = (v: any): Picture | undefined => (typeof v?.path === "string" && v.path.length <= 1000 && side(v.w) && side(v.h) ? { path: v.path, w: v.w, h: v.h } : undefined);
const oneOf = <T extends string>(v: unknown, xs: readonly T[]): v is T => typeof v === "string" && (xs as readonly string[]).includes(v);
/** An artifact's language as a name the view can show: letters, digits and "+#._-", at most 32; anything else, none. */
export const langOf = (v: unknown): string | undefined => (typeof v === "string" && /^[A-Za-z0-9+#._-]{1,32}$/.test(v) ? v : undefined);
/** A count or a duration as a number the view can show: finite and not negative; anything else, none. */
export const count = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);

/** The most of a tool's input (its code) a thread keeps. */
export const TOOL_INPUT_MAX = 16_000;
/** A tool's input as the thread keeps it and the view shows it: a Python call's code, capped. Any other tool's is dropped
 *  (what a search or a fetch was given is withheld from its row, webSummary: never kept, so never stored or shown). */
export function toolInput(tool: unknown, name: unknown, input: unknown): string | undefined {
  if (tool !== "run_python" || isWebTool(name) || typeof input !== "string" || !input) return undefined;
  return input.slice(0, TOOL_INPUT_MAX);
}
const keptAs = (t: ToolCall): ToolCall => {
  const input = t.input === undefined || toolInput(t.tool, t.name, t.input) !== undefined, summary = t.summary == null ? t.summary : webSummary(t.name, t.summary, t.tool);
  if (input && summary === t.summary) return t;
  const { input: was, ...rest } = t;
  return { ...rest, ...(input && was !== undefined ? { input: was } : {}), ...(summary !== undefined ? { summary } : {}) };
};
/** Drops from a thread kept from before what a tool was given and isn't kept (toolInput, webSummary). True if there was any. */
export function dropWithheldInputs(thread: Thread): boolean {
  let dropped = false;
  for (const e of Array.isArray(thread?.entries) ? thread.entries : []) {
    if (e?.kind !== "turn" || !e.tools || typeof e.tools !== "object") continue;
    for (const [k, t] of Object.entries(e.tools)) if (t && typeof t === "object") { const now = keptAs(t); if (now !== t) { put(e.tools, k, now); dropped = true; } }
  }
  return dropped;
}
/** The same thread without it: itself if there was none, else a copy (what it's made from stays as it is). */
export function withoutWithheld(thread: Thread): Thread {
  const holds = (e: Thread["entries"][number]) => e?.kind === "turn" && !!e.tools && typeof e.tools === "object" && Object.values(e.tools).some((t) => !!t && typeof t === "object" && keptAs(t) !== t);
  if (!Array.isArray(thread?.entries) || !thread.entries.some(holds)) return thread;
  const out = { ...thread, entries: thread.entries.map((e) => (holds(e) ? { ...e, tools: { ...(e as Turn).tools } } : e)) } as Thread;
  dropWithheldInputs(out);
  return out;
}
/** A Python call's row line: its first line of code that says something (not blank, not only a comment), else its
 *  first comment, else none. A model's code may start with a blank line ("\nimport re"), and the row then read "Ran
 *  Python" with an empty chip. */
export function codeLine(code: unknown): string {
  const lines = String(code ?? "").split(/\r\n|\n|\r/).map((l) => l.trim()).filter(Boolean);
  return (lines.find((l) => !l.startsWith("#")) ?? lines[0] ?? "").slice(0, 120);
}
/** What is shown and searched as text (a tool's output, say) as text: a program may give a list or a record there, which
 *  is its JSON. */
export const asText = (x: unknown): string => (typeof x === "string" ? x : x === undefined || x === null ? "" : JSON.stringify(x) ?? "");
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
/** A turn's error as the page says it: a sign-in reason in the page's words alone; with `next` (the next UI), a key's
 *  or its account's credit used up, or held by its other requests, or no provider allowed by the account's settings (an open model's: its own plain sentence, which says
 *  what to do), and a reply cut off by its host's stop, as they are; any other as "Error: " and its text. */
export const errorLine = (code: string, message: string, next = false): string => own(SIGN_IN_WORDS, code) ?? (next && (code === "credit_limit" || code === "no_credits" || code === "credit" || code === "credit_busy" || code === "no_provider" || code === "host_stopped" || code === "connection") ? message : `Error: ${message}`);
const put = <T,>(rec: Record<string, T>, k: string, v: T) => { Object.defineProperty(rec, k, { value: v, writable: true, enumerable: true, configurable: true }); };
/** A web card's own fields, each kept only in a form the view knows and within its bound (a stored thread's too). */
function webCard(e: any): Partial<Attention> {
  const str = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : undefined);
  const buttons = oneOf(e.buttons, ["deny", "two", "three"] as const) ? e.buttons : undefined;
  if (!buttons) return {};
  return { buttons, body: str(e.body, 400), reason: str(e.reason, 2048), allow: str(e.allow, 80), turn_label: str(e.turn_label, 400), deny: str(e.deny, 80), allowed: str(e.allowed, 80), denied: str(e.denied, 80) };
}

// Applies one event. A duplicate (seq <= applied_seq) is dropped; a gap
// means the caller must ask for a reset (returns false).
export function apply(thread: Thread, e: TurnEvent, time = Date.now()): boolean {
  if (e.seq <= thread.applied_seq) return true;
  if (e.seq !== thread.applied_seq + 1) return false;
  thread.applied_seq = e.seq;
  // (a turn's subject and priority label a turn the thread has, running: never one it makes, never a finished one)
  if (e.type === "turn_meta") {
    const t = thread.entries.find((x): x is Turn => x.kind === "turn" && x.turn_id === e.turn_id);
    if (t && !t.outcome) { const m = withTurnMeta(t.meta, e); if (m) t.meta = m; else delete t.meta; }
    return true;
  }
  const turn = turnOf(thread, e.turn_id, time);
  // (a model getting ready isn't part of what the agent says: Thinking goes on across its card, as if it weren't there)
  const last = turn.parts.findLast((p) => p.kind !== "prep");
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
        delete part.attached;
        turn.parts = turn.parts.filter((p) => !(p.kind === "message" && p.id === e.message && p !== part));
      } else {
        turn.parts.push({ kind: "message", id: e.message, revision: e.revision, text: "", truncated: false });
      }
      break;
    }
    case "text_delta": {
      const first = messagePart(turn, e.message);
      if (first && first.revision === e.revision) {
        const part = messageTail(turn, e.message)!;
        part.text += e.text;
        if (Array.isArray(e.attached)) part.attached = e.attached;
      }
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
      // (`at`: the event that began it, its stable key in the view, whatever parts come and go around it)
      else if (e.text.trim()) turn.parts.push({ kind: "thinking", text: e.text, at: e.seq });
      break;
    case "tool_call_started": {
      const input = toolInput(e.tool, e.name, e.input);
      put(turn.tools, e.call, { call: e.call, tool: e.tool, name: e.name, summary: webSummary(e.name, e.summary, e.tool), ...(input !== undefined ? { input } : {}), ...(input !== undefined && e.input_left !== undefined ? { left: { in: e.seq } } : {}), status: "running", output: "" });
      // (a call started again under the same id (an agent's retry) is a part again, as always; the next UI draws its one
      //  row, where it first came: view.ts)
      turn.parts.push({ kind: "tool", call: e.call });
      break;
    }
    case "tool_output": {
      const tool = own(turn.tools, e.call);
      if (tool) tool.output += e.text;
      break;
    }
    case "tool_call_finished": {
      const tool = own(turn.tools, e.call);
      if (!tool) break;
      tool.status = oneOf(e.status, TOOL_STATUSES) && e.status !== "running" ? e.status : "unknown";
      if (e.summary != null) tool.summary = webSummary(tool.name, e.summary, tool.tool);
      if (e.body != null) tool.output = e.body;
      tool.body_cut = e.body_cut;
      tool.duration_ms = count(e.duration_ms);
      tool.diff = e.diff;
      const pic = pictureOf(e.picture);
      if (pic) tool.picture = pic;
      if (e.body_left !== undefined || e.diff_left !== undefined) tool.left = { ...tool.left, out: e.seq, ...(e.diff_left !== undefined ? { diff: true as const } : {}) };
      if (Array.isArray(e.saved)) tool.saved = e.saved.filter((x) => typeof x === "string").slice(0, 200);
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
      const value: Artifact = { id: e.id, kind: e.kind, title: e.title, lang: langOf(e.lang), body: e.body, turn_id: e.turn_id || turn.turn_id, at: time, ...(e.path ? { path: e.path } : {}), ...(typeof e.file === "string" && !e.path ? { file: e.file } : {}), ...(e.open === true ? { opened: e.seq } : {}), ...(e.body_left ? { left: e.seq } : {}) };
      // (one the person had opened from the sidebar, now written by the agent: it becomes the agent's, with its card here)
      const personOpened = !!existing && !existing.turn_id;
      // (a host's, written again: said as its host names it, so put in its place anew (page/host-agents.ts))
      if (existing && e.id.startsWith("host:")) delete existing.location;
      if (existing) { delete existing.left; Object.assign(existing, value); }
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
        // (what the turn cost, where its agent says (an open model on OpenRouter: its reported cost, in dollars)), and how
        //  fast it read and wrote (a model on this browser's GPU most of all)
        const usd = typeof e.usage.cost_usd === "number" && Number.isFinite(e.usage.cost_usd) && e.usage.cost_usd >= 0 && e.usage.cost_usd < 1e4 ? e.usage.cost_usd : undefined;
        const pt = count(e.usage.prefill_tps), dt = count(e.usage.decode_tps);
        turn.usage = { input_tokens: count(e.usage.input_tokens) ?? 0, output_tokens: count(e.usage.output_tokens)!, ...(cr !== undefined ? { cache_read_tokens: cr } : {}), ...(cw !== undefined ? { cache_write_tokens: cw } : {}), ...(usd !== undefined ? { cost_usd: usd } : {}), ...(pt && pt < 1e6 ? { prefill_tps: pt } : {}), ...(dt && dt < 1e6 ? { decode_tps: dt } : {}) };
        const sub = e.subscription;
        if (typeof sub?.id === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(sub.id)) {
          turn.subscription = { id: sub.id, ...(typeof sub.identity === "string" && /^[a-f0-9]{32}$/.test(sub.identity) ? { identity: sub.identity } : {}) };
        }
        const models = modelsOf(e.models), paid = paidOf(e.paid);
        if (models.length) turn.models = models; else delete turn.models;
        if (paid) turn.paid = paid; else delete turn.paid;
      }
      break;
    case "model_prep": {
      if (!oneOf(e.state, PREP_STATES) || typeof e.text !== "string") break;
      const frac = typeof e.frac === "number" && e.frac >= 0 && e.frac <= 1 ? e.frac : undefined;
      const done = count(e.done), total = count(e.total), ms = count(e.ms);
      const value: Extract<Part, { kind: "prep" }> = { kind: "prep", state: e.state, text: e.text.slice(0, 300), ...(done !== undefined ? { done } : {}), ...(total !== undefined ? { total } : {}), ...(frac !== undefined ? { frac } : {}), ...(ms !== undefined ? { ms } : {}), ...(typeof e.program === "string" && e.program ? { program: e.program.slice(0, 40) } : {}), ...(e.state === "failed" && e.code === "not_installed" ? { asks: count(e.size) ?? 0 } : {}), ...(e.step === "unpack" ? { unpack: true as const } : {}), ...(e.step === "back" ? { back: true as const } : {}), ...(e.step === "linux" ? { linux: { at: Number.isFinite(time) ? time : Date.now(), ...(e.first === true ? { first: true as const } : {}), ...(e.waits === true ? { waits: true as const } : {}), ...(e.slow === true ? { slow: true as const } : {}), ...(e.turns === true ? { turns: true as const } : {}) } } : {}) };
      // (one card per turn, replaced in place; a second preparation (a reload after the GPU dropped the model) too)
      const i = turn.parts.findIndex((p) => p.kind === "prep");
      if (i >= 0) turn.parts[i] = value;
      else turn.parts.push(value);
      if (e.state === "ready" && ms !== undefined) turn.prep_ms = (turn.prep_ms ?? 0) + ms;
      break;
    }
    case "turn_speed": {
      if (turn.outcome || !oneOf(e.phase, ["waiting", "generating", "streaming", "tool", "credit"] as const)) break;
      const ms = count(e.ms), tokens = count(e.tokens), tps = count(e.tps);
      turn.live = { phase: e.phase, ...(ms !== undefined ? { ms } : {}), ...(tokens !== undefined ? { tokens } : {}), ...(tps !== undefined && tps < 1e6 ? { tps } : {}) };
      break;
    }
    case "turn_info": {
      if (turn.outcome) break; // (a finished turn's info is what it ran with: nothing said after its end)
      // (only well-formed fields, as the agent bounds them: a model id as given, never mapped to a name)
      const model = typeof e.model === "string" && /^[A-Za-z0-9._:\/@[\]-]{1,128}$/.test(e.model) ? e.model : undefined;
      const effort = typeof e.effort === "string" && /^[a-z0-9]{1,16}$/.test(e.effort) ? e.effort : undefined;
      const of = typeof e.of === "string" && /^[A-Za-z0-9]{1,32}$/.test(e.of) ? e.of : undefined;
      if (model !== undefined || effort !== undefined || of !== undefined) turn.info = { ...turn.info, ...(model !== undefined ? { model } : {}), ...(effort !== undefined ? { effort } : {}), ...(of !== undefined ? { of } : {}) };
      break;
    }
    case "turn_error":
      turn.error = { code: e.code, message: e.message };
      if (e.code === "host_not_signed_in" && (e.agent === "claude" || e.agent === "codex") && typeof e.account === "string" && e.account.length <= 128) Object.assign(turn.error, { signIn: { agent: e.agent, id: e.account } }, e.waits === true ? { waits: true } : {});
      break;
    case "turn_finished":
      turn.outcome = OUTCOMES.includes(e.outcome) ? e.outcome : "error";
      turn.state = turn.outcome;
      turn.finished = time;
      delete turn.away;
      delete turn.live;
      for (const tool of Object.values(turn.tools)) if (tool.status === "running") tool.status = "unknown";
      break;
  }
  return true;
}

/** What an agent may say of its turn (CoCalc's `cocalc agent turn`, @cocalc/chat turn-meta.ts): a subject, one line of
 *  plain text, at most TURN_SUBJECT_MAX characters; a priority: high (it needs the person), normal, low (for the record). */
export type TurnPriority = "high" | "normal" | "low";
export type TurnMeta = { subject?: string; priority?: TurnPriority };
export const TURN_PRIORITIES: readonly TurnPriority[] = ["high", "normal", "low"];
export const TURN_SUBJECT_MAX = 120;
/** One line, at most TURN_SUBJECT_MAX characters (by code points: never half an emoji); "" when there's nothing. */
export function turnSubject(v: string): string {
  const line = v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
  const ch = Array.from(line);
  return ch.length > TURN_SUBJECT_MAX ? `${ch.slice(0, TURN_SUBJECT_MAX - 1).join("").trimEnd()}…` : line;
}
/** A turn's meta with one turn_meta event's fields: a subject given replaces it ("" clears it), a known priority replaces
 *  it, anything else is ignored. Undefined when nothing is left. */
export function withTurnMeta(was: TurnMeta | undefined, e: { subject?: unknown; priority?: unknown }): TurnMeta | undefined {
  const m: TurnMeta = { ...(was?.subject ? { subject: turnSubject(String(was.subject)) } : {}), ...(was?.priority && TURN_PRIORITIES.includes(was.priority) ? { priority: was.priority } : {}) };
  if (typeof e.subject === "string") { const s = turnSubject(e.subject); if (s) m.subject = s; else delete m.subject; }
  if (typeof e.priority === "string" && (TURN_PRIORITIES as readonly string[]).includes(e.priority)) m.priority = e.priority as TurnPriority;
  return m.subject || m.priority ? m : undefined;
}

/** Where a turn is that waits for its agent's program to be installed: still waiting ("load"), or not installed ("failed"). */
export function installOf(turn: Turn): "load" | "failed" | null {
  const p = turn.parts.find((x) => x.kind === "prep");
  return p?.kind === "prep" && p.program && p.state !== "ready" ? (p.state === "failed" ? "failed" : "load") : null;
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

/** The name of the paired agent the chat was last with, if it is known. */
export function chatAgent(thread: Thread): string | undefined {
  return thread.agent_name ?? lastTurn(thread, "agent")?.agent;
}
