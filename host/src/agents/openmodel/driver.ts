// The open models as a third agent beside Claude Code and Codex (William, Dec 19: "integrate as another agent option
// next to claude/codex"; Dec 20: open models run on Pi's agent loop). It runs in this process: no program to install.
// A turn is a run of Pi's loop (pi.ts) with the conversation's model, its tools (tools.ts), its transcript.
//
// The turn contract is the other drivers' (turn.ts): one turn at a time per conversation (a turn asked for while one
// runs waits for it); a turn's events, interrupt and outcome are its own (a late interrupt never touches a later turn);
// stopAll ends every turn, running or waiting, as interrupted, and nothing is delivered after it.
//
// A conversation's session is the model's own transcript (Pi's messages, tool calls and results too), kept in the
// conversation's folder (agent/openmodel-session.json, 0600) with the model it is of: the next turn of the same model is
// given it. Another model (a switch) takes over the person's messages and the final answers, and is told of the files
// the tools made, never of the tool calls (a model takes those for its own). It's written whole once a turn is over; while
// one runs, each message is appended to a file beside it (agent/openmodel-steps.jsonl), so a turn that its host's end cuts
// off is remembered too, by the next turn and by what the host asks after a restart (given.ts). A session that can't be read or written is
// said in the turn (turn_error persist), and the turn still ends.
import { appendFileSync, closeSync, copyFileSync, existsSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { withoutTime } from "../../../../web/workspace/person-time.ts";
import { type Line, linesAfter, type Mark, markOf, settled, short } from "../given.ts";
import { GONE, toolBody, type Emit, type Spot, type Turn, type WentBack } from "../turn.ts";
import type { ModelEntry, ModelStore } from "./models.ts";
import { withoutCutLine } from "../../chats/endings.ts";
import { CUT_NUDGE, EMPTY_NUDGE, LAST_REPLY, ROOM, ROOM_OWN, piOpenAI, runAgentPi, STEER_PREFIX, TEXT_CALL_NUDGE, textToolCall, TOLD_PREFIX, trimSession, type PiSpec, type Step, type Tools, type ToolSpec, type WebUse } from "./pi.ts";
import { freshFacts, replyRoom, thinkingOf } from "./facts.ts";
import { openEnd } from "../../../../web/workspace/agent-chat/turn-end.ts";
import { identityOf, isSmall, systemFor } from "./prompt.ts";
import { UseSum, usageEvent } from "../../../../web/workspace/agent-chat/meters.mjs";
import { estimatedOpen, type OpenPrice } from "../../../../web/workspace/agent-chat/prices.ts";
import type { ModelUse } from "../../../../web/workspace/agent-chat/usage.ts";
import { BATCH_ONLY, CREDIT_BUSY, CREDIT_LIMIT, CREDIT_SAID, errText, isBatchId, NO_CREDITS, NO_PROVIDER, scrub, WordsError } from "./words.ts";

export type OpenModelOptions = {
  models: ModelStore;
  /** the conversation's folder (its agent/ folder holds the session) */
  dir(chat: string): string;
  /** the conversation's tools for a model (strict or not; the reaches the person allowed it), and what it's told of them */
  tools(chat: string, strict: boolean, m: ModelEntry): { tools: Tools; specs: ToolSpec[] };
  /** An opening given again or withdrawn. Pass the receiving turn only for
   *  an unanswered opening, never to remove steps the model already took. */
  again?: (chat: string, turn: string, next?: string) => boolean;
  /** the kept session was cut to its latest part: `left`, what the next turn starts from */
  onTrim?: (chat: string, left: string) => void;
  /** the host's standing instructions to its agents, or what makes them for a model with these tools */
  standing: string | ((tools: ReadonlySet<string>) => string);
  hostName: string;
  /** whether this model is strict now (its own choice, and the host's) */
  strict(m: ModelEntry): boolean;
  /** the step cap of a conversation that has none of its own (default MAX_STEPS; 0: none; the loop's repeat and failure guards still end a run that spins) */
  maxSteps?: number;
  /** every other secret to keep out of what is shown (the host's own) */
  secrets?: () => string[];
  /** the conversation's choices: `model` is its open model's id (models.ts), `effort` its thinking level (facts.ts);
   *  `temperature` (none: the model's own while it thinks, else 0) and `maxSteps`, the most steps of a turn (0: no limit; none: the host's) */
  opts(chat: string): { model?: string; effort?: string; temperature?: number; maxSteps?: number };
  /** a PiSpec for an entry (tests give a stand-in's); default piOpenAI */
  spec?: (m: ModelEntry, web: () => boolean) => PiSpec;
  log?: (s: string) => void;
};

/** The most model steps of a turn where the person chose no other. */
export const MAX_STEPS = 50;
/** How long the turns of a model the catalogue hasn't told of wait for it, from when it's asked. */
const FACTS_WAIT = 5000;
const waitFor = (p: Promise<unknown>, ms: number, signal: AbortSignal) => new Promise<void>((done) => {
  if (signal.aborted) return done();
  const end = () => { clearTimeout(timer); signal.removeEventListener("abort", end); done(); }, timer = setTimeout(end, ms);
  signal.addEventListener("abort", end);
  void p.then(end, end);
});
const SESSION_FORMAT = 1;
const linkOrCopy = (from: string, to: string) => { try { linkSync(from, to); } catch { copyFileSync(from, to); } };
/** its: a turn that ended before the model did anything, and how many messages there were before it */
type Session = { v: number; turn?: string; history?: { chars?: number }; model: string; messages: AgentMessage[]; its?: { turn: string; at: number } };
/** A turn's steps as they come, a line each. The first: whose they are, of which turn, and which kept session they follow (its sum; "": none,
 *  or another model's), up to its message `at` if what came after is given again; then what the turn was given (`said`, as it was given, and `m`,
 *  as the model has it), that the model answers (`heard`: only then it had what came before), and its own messages, with the ids of what each
 *  answers (`read`). A tool call it wrote as text is run for it (`runs`), and its result is a message to it (`result`), which nobody gives
 *  it again. */
type StepLine = { model: string; /** (none: a host from before this) */ turn?: string; on: string; follows: boolean; at?: number } | { said: string[] } | { heard: true } | { runs: true } | { m: AgentMessage; result?: true; read?: string[] };
const worked = (steps: StepLine[]) => steps.some((x) => "heard" in x || "runs" in x || "m" in x && x.m.role !== "user");
const TEXT_CALL_RESULT = `${TEXT_CALL_NUDGE}\nIts result`;
const CUT_CALL = "Error: not known: Sagebrush stopped while this ran. It may have been done, in part or wholly: look before you do it again.";
/** What steps add to the session: what the turn began with, also if the model hadn't begun to answer it; of what came
 *  meanwhile, only what it had (the rest is given again); and a call that the host's end cut off says so. */
function stepsOf(l: StepLine[]): AgentMessage[] {
  const out: AgentMessage[] = [];
  let had = 0, runs = false, results: AgentMessage[] = [];
  for (const x of l) {
    if ("runs" in x) runs = true;
    if ("m" in x) { out.push(x.m); if (x.result) { runs = false; results.push(x.m); } }
    if ("heard" in x || "m" in x && x.m.role !== "user") { had = out.length; results = []; }
  }
  out.length = Math.max(had, Math.min(out.length, 1));
  out.push(...results);
  if (runs) out.push({ role: "user", content: `${TEXT_CALL_RESULT} (an error):\n${CUT_CALL}`, timestamp: Date.now() });
  let k = out.length - 1; while (k >= 0 && out[k].role === "toolResult") k--;
  const last = out[k] as any;
  if (last?.role === "assistant" && Array.isArray(last.content)) {
    const done = new Set(out.slice(k + 1).map((m: any) => m.toolCallId));
    for (const c of last.content) if (c?.type === "toolCall" && !done.has(c.id)) out.push({ role: "toolResult", toolCallId: c.id, toolName: c.name, content: [{ type: "text", text: CUT_CALL }], isError: true, timestamp: Date.now() } as AgentMessage);
  }
  return out;
}
/** A session's model: the entry's provider, base and model id (any other is a switch). */
const sessionModel = (m: Pick<ModelEntry, "provider" | "base" | "model">) => `${m.provider}|${m.base}|${m.model}`;
const rawTextOfMsg = (m: any): string => (typeof m?.content === "string" ? m.content : Array.isArray(m?.content) ? m.content.filter((c: any) => c?.type === "text").map((c: any) => c.text).join("") : "");
const textOfMsg = (m: any) => rawTextOfMsg(m).trim();
const ROW: Record<string, string> = { ls: "Listed", read: "Read", write: "Wrote", edit: "Edited", run: "Ran", ask_person: "Asked you", withdraw_question: "Took back a question" };

/** What a session keeps at most: room for a long reply and its prompt, including continuations. */
const SESSION_CHARS = 240_000;
/** How much of a conversation another model is given, in characters: half as many as its context has tokens (it has room
 *  for its instructions, the new message and a reply beside that in any language), clearly less than a session keeps; and
 *  so much where the context isn't known. */
const HANDOVER_MIN = 16_000, HANDOVER_MAX = 180_000;
export const handoverRoom = (context: number | undefined) => Math.min(HANDOVER_MAX, Math.max(HANDOVER_MIN, Math.floor((context ?? 0) / 2)));
const NO_USE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
/** One message of a conversation as another model is given it. told: another agent's words, or the host's. */
export type Said = { by: "person" | "agent" | "told"; text: string };
/** Its beginning and its end, so much of each. */
function ends(s: string, n: number): string {
  const a = s.slice(0, n).replace(/[\ud800-\udbff]$/, ""), z = s.slice(-n).replace(/^[\udc00-\udfff]/, "");
  return `${a} [… ${s.length - a.length - z.length} characters left out …] ${z}`;
}
/** A conversation in `room` characters: whole if it fits. If not: the answers are shortened, the oldest first, then what
 *  was asked, then the oldest are left out. The last of the person's messages is only shortened if it's longer than all
 *  the room: then the others have a quarter of that, if they need it. `cut`: something of it isn't there. */
export function fitSaid(all: Said[], room: number): { said: Said[]; cut: boolean } {
  const out = all.map((x) => ({ ...x })), last = out.findLastIndex((x) => x.by === "person");
  let size = out.reduce((n, x) => n + x.text.length, 0);
  if (size <= room) return { said: out, cut: false };
  const put = (x: Said, n: number) => { const t = ends(x.text, n); if (t.length < x.text.length) { size += t.length - x.text.length; x.text = t; } };
  for (const answers of [true, false]) for (let i = 0; i < out.length && size > room; i++) if ((out[i].by === "agent") === answers && i !== last && out[i].text.length > 800) put(out[i], 400);
  if (last >= 0 && out[last].text.length > room) put(out[last], Math.max(100, Math.floor((room - Math.min(size - out[last].text.length, room / 4)) / 2) - 40));
  const left = out.filter((x, i) => { if (i === last || size <= room) return true; size -= x.text.length; return false; });
  // (an answer whose question isn't there any more goes too: a conversation begins with a question)
  return { said: left.slice(Math.max(0, left.findIndex((x) => x.by !== "agent"))), cut: true };
}

/** What the host puts before the first message to a model that takes over a conversation: one line. */
const HANDED = "[Another model gave the answers above", CUT_TOO = "; some of what was said is shortened or left out";
const handedHead = (cut: boolean, files: string[]) => `${HANDED}${cut ? CUT_TOO : ""}. Files created or changed in this conversation: ${files.join(", ") || "none"}]\n\n`;
/** Such a line at a message's start (or what an older host put there, with the conversation itself in it). */
const HANDED_LINE = /^\[Another model gave the answers above(; some of what was said is shortened or left out)?\. Files created or changed in this conversation: ([^\n]*)\]\n\n/;
const HANDED_OLD = /^\[Earlier in this conversation \(another model\)[^]*\nFiles created or changed in this conversation: ([^\n]*)\]\n\nThe person's new message:\n/;
/** Another agent's message that came by itself (chats.ts), nothing of the person's with it. */
const FRAMED = /^\[A message from @[^\]\n]*\]\n(?:>(?: [^\n]*)?(?:\n|$))+$/;
/** A note of the person's time where the host puts one: a paragraph of its own at the end of a message (several that came
 *  together each have theirs). One quoted within a line is the person's own words. */
const TIME_NOTE = /\n\n(\[Sagebrush: The person's local time: [^\]\n]{1,160}\])(?=\n\n|\s*$)/g;

/** A conversation as another model takes it over: what was asked and the final answers, as messages of their own, so they
 *  are kept, shortened and left out later like any others; never the tool calls (a model takes those for its own: a tool
 *  call written as text included), but the files they wrote, in `head`, which goes before the new message. The harness's
 *  own nudges are left out, matched exactly, never a person's words that happen to start the same way. null: nothing was
 *  said. `cut`: it isn't given all of it now. */
export function handoverOf(msgs: AgentMessage[], room = HANDOVER_MIN, tools: Map<string, Set<string>> = new Map([["write", new Set(["path", "content", "expected_revision"])], ["edit", new Set(["path", "old_string", "new_string", "expected_revision"])]])): { head: string; messages: AgentMessage[]; cut: boolean } | null {
  const said: Said[] = [], files = new Set<string>();
  const ok = new Set(msgs.filter((m: any) => m?.role === "toolResult" && !m.isError).map((m: any) => m.toolCallId));
  const list = msgs as any[];
  // (the person's time was for the turn it came with: not in their words, nor where the model repeated one it was given)
  const notes = new Set<string>();
  const ofPerson = (s: string) => s.replace(TIME_NOTE, (all, note) => (withoutTime(note) ? all : (notes.add(note), "")));
  const ofAgent = (s: string) => { for (const n of notes) s = s.replaceAll(n, ""); return s; };
  const wrote = (l: string) => { if (l !== "none") for (const f of l.split(", ")) if (f) files.add(f); };
  let joining = false, before = false;
  for (let i = 0; i < list.length; i++) {
    const m = list[i], was = said.at(-1);
    if (m?.role === "user") {
      // (the host's line on the turn before it was for that moment, and so was the person's time)
      const its = ofPerson(rawTextOfMsg(m)).replace(/^(?:[^\S\n]*\n)+/, "").trimEnd(), line = HANDED_LINE.exec(its), old = HANDED_OLD.exec(its);
      if (line) { before ||= !!line[1]; wrote(line[2]); } else if (old) wrote(old[1]);
      const asked = line ? its.slice(line[0].length) : its, steer = asked.startsWith(STEER_PREFIX), t = withoutCutLine(steer ? asked.slice(STEER_PREFIX.length) : asked);
      if (t === CUT_NUDGE) { joining = was?.by === "agent"; continue; }
      if (t && t !== EMPTY_NUDGE) joining = false;
      if (!t || t === EMPTY_NUDGE || t === LAST_REPLY || t.startsWith(TEXT_CALL_NUDGE)) continue;
      if (t.startsWith(TOLD_PREFIX)) { if (t.length > TOLD_PREFIX.length) said.push({ by: "told", text: t }); continue; }
      said.push({ by: FRAMED.test(t) ? "told" : "person", text: t });
    } else if (m?.role === "assistant") {
      for (const c of m.content ?? []) if (c?.type === "toolCall" && (c.name === "write" || c.name === "edit") && ok.has(c.id) && typeof c.arguments?.path === "string") files.add(c.arguments.path);
      if ((m.content ?? []).some((c: any) => c?.type === "toolCall")) { joining = false; continue; }
      const t = textOfMsg(m);
      if (!t) {
        // A space or newline can be a whole continuation, with an empty retry after it.
        if (joining) was!.text += rawTextOfMsg(m);
        continue;
      }
      // (a tool call written as text, run for it: not an answer; its file counts if it went well)
      const tc = textToolCall(t, tools);
      if (tc) {
        joining = false;
        const next = list[i + 1], nt = next?.role === "user" ? textOfMsg(next) : "";
        if ((tc.name === "write" || tc.name === "edit") && typeof tc.args.path === "string" && nt.startsWith(TEXT_CALL_NUDGE) && !nt.slice(TEXT_CALL_NUDGE.length).startsWith("\nIts result (an error)")) files.add(tc.args.path);
        continue;
      }
      // The split can be inside a word or on either side of a space.
      if (joining) was!.text = ofAgent(was!.text + rawTextOfMsg(m));
      else { const a = ofAgent(rawTextOfMsg(m)).trimStart(); if (a) said.push({ by: "agent", text: a }); }
      joining = false;
    }
  }
  if (!said.length && !files.size) return null;
  const fit = fitSaid(said, room);
  return { head: handedHead(before || fit.cut, [...files]), cut: fit.cut, messages: fit.said.map((x) => (x.by === "agent" ? { role: "assistant", content: [{ type: "text", text: x.text }], usage: NO_USE, stopReason: "stop", timestamp: 0 } : { role: "user", content: x.text, timestamp: 0 }) as AgentMessage) };
}

/** A turn's state. `dropped`: its conversation was dropped or the host is stopping: nothing of it is kept after. */
/** a message sent into a running turn; read: told once the model has it (turn.ts) */
type Steer = { text: string; ids?: string[]; read?: () => void; /** the person's words */ person: boolean };
type TurnState = { retryAt?: () => number | undefined; ended: boolean; dropped: boolean; /** its session, as it ended, can be gone back to */ kept?: boolean; /** what it used, said once, as it ends however it does */ used?: () => void; /** the person stops it: what its requests had is the session's, answered or not */ stopped?: () => void; /** a passing notice, taken back when it's over or the turn ends */ unsay?: () => void; end(outcome: "completed" | "interrupted" | "error", code?: string, message?: string): void; ac: AbortController };
/** How much of a message's text is held back while it streams: a key split across two pieces is still scrubbed whole. */
const HOLD = 256;
/** What a long turn used so far is logged this often, so a host killed outright loses no more than that of it. */
const USED_MS = 60_000;

export class OpenModelDriver {
  /** each conversation's last turn (the next waits for it) */
  private last = new Map<string, Promise<void>>();
  private live = new Set<TurnState & { chat: string }>();
  /** turns whose run hasn't wholly unwound yet (an ended turn may still be unwinding: drop must reach it too) */
  private unwinding = new Set<TurnState & { chat: string }>();
  private stopped = false;
  constructor(private o: OpenModelOptions) {}

  private file(chat: string) { return join(this.o.dir(chat), "agent", "openmodel-session.json"); }
  private readSession(chat: string): Session | null {
    const f = this.file(chat);
    if (!existsSync(f)) return null;
    const v = JSON.parse(readFileSync(f, "utf8"));
    if (!v || typeof v !== "object" || v.v !== SESSION_FORMAT || typeof v.model !== "string" || !Array.isArray(v.messages)) throw new Error("the kept session isn't one Sagebrush reads");
    return v;
  }
  private stepsFile(chat: string) { return join(this.o.dir(chat), "agent", "openmodel-steps.jsonl"); }
  private sessionSum(chat: string) { try { return short(readFileSync(this.file(chat), "utf8")); } catch { return ""; } }
  /** Whose the steps there are, by their first line alone (a long turn's are many); null: none, or it can't be read. */
  private stepsHead(chat: string): string | null {
    let fd: number | undefined;
    try { fd = openSync(this.stepsFile(chat), "r"); const b = Buffer.alloc(4096), h = JSON.parse(b.toString("utf8", 0, readSync(fd, b, 0, b.length, 0)).split("\n")[0]); return typeof h?.turn === "string" ? h.turn : null; } catch { return null; } finally { if (fd !== undefined) closeSync(fd); }
  }
  /** The last turn's steps, as far as they can be read; null: none. */
  private readSteps(chat: string): StepLine[] | null {
    let all: string[];
    try { all = readFileSync(this.stepsFile(chat), "utf8").split("\n"); } catch { return null; }
    const out: StepLine[] = [];
    for (const l of all) if (l) try { out.push(JSON.parse(l)); } catch { break; }
    return out.length && "on" in out[0] ? out : null;
  }
  /** The answer and the ids it acknowledges occupy one line. The host may
   *  have stopped before it copied all their read receipts into the chat. */
  answered(chat: string, turn: string): string[] {
    const steps = this.readSteps(chat), head = steps?.[0];
    return steps && head && "turn" in head && head.turn === turn ? steps.flatMap((x) => "m" in x ? x.read ?? [] : []) : [];
  }
  /** An answer may have reached the model's record before the chat's first event about it.
   *  A prompt alone in the steps isn't an answer. A finished session already includes it. */
  answeredOpening(chat: string, turn: string): boolean {
    const steps = this.readSteps(chat), head = steps?.[0];
    if (steps && head && "turn" in head && head.turn === turn && worked(steps)) return true;
    try { return this.readSession(chat)?.turn === turn; } catch { return false; }
  }
  /** The steps of a turn that ended before its session was written (its host's end cut it off) are put into that. */
  private takeSteps(chat: string, next: string) {
    const l = this.readSteps(chat), head = l?.[0];
    // (written since: they're in it. Or the whole turn is given again)
    if (!head || !("on" in head) || head.on !== this.sessionSum(chat) || head.turn && this.o.again?.(chat, head.turn, worked(l!) ? undefined : next)) return;
    const its = stepsOf(l!);
    if (its.length) this.keepSession(chat, head.model, [...(head.follows ? this.readSession(chat)?.messages.slice(0, head.at) ?? [] : []), ...its]);
  }
  /** Notes a turn's steps from its beginning on. One that can't be written: the file is broken from there on, never short of
   *  a line that nobody misses. */
  private stepsOfTurn(chat: string, turn: string, model: string, follows: boolean, t: TurnState, prompt: string, given: string, at?: number): (x: StepLine) => void {
    const f = this.stepsFile(chat), line = (x: StepLine) => `${this.scrub(JSON.stringify(x))}\n`;
    let torn = false;
    try {
      mkdirSync(join(this.o.dir(chat), "agent"), { recursive: true, mode: 0o700 });
      const tmp = `${f}.${process.pid}.part`;
      // The host can stop as soon as send returns, before Pi reports even
      // the opening message. Keep it with the header in the same rename.
      const first = line({ m: { role: "user", content: prompt, timestamp: Date.now() } });
      writeFileSync(tmp, line({ model, turn, on: this.sessionSum(chat), follows, at }) + line({ said: [given] }) + first, { mode: 0o600 });
      renameSync(tmp, f);
    } catch { return () => {}; }
    return (x) => {
      if (t.dropped) return;
      try { appendFileSync(f, (torn ? "\n{torn\n" : "") + line(x)); torn = false; } catch { torn = true; }
    };
  }
  private keepSession(chat: string, model: string, messages: AgentMessage[], its?: Session["its"], history?: Session["history"], turn?: string) {
    const f = this.file(chat), tmp = `${f}.${process.pid}.part`;
    mkdirSync(join(this.o.dir(chat), "agent"), { recursive: true, mode: 0o700 });
    // Scrub whole strings before shortening them: a cut through a key could leave part of it behind.
    const keys = [...this.o.models.keys(), ...(this.o.secrets?.() ?? [])];
    messages = JSON.parse(JSON.stringify(messages, (_, v) => typeof v === "string" ? scrub(v, keys) : v));
    const kept = trimSession(messages, SESSION_CHARS);
    // Whole exchanges removed from the start move the boundary left.
    if (its && kept !== messages) its = { ...its, at: Math.max(0, its.at - (messages.length - kept.length)) };
    writeFileSync(tmp, this.scrub(JSON.stringify({ v: SESSION_FORMAT, model, turn, history, messages: kept, ...(its ? { its } : {}) })), { mode: 0o600 });
    renameSync(tmp, f);
    // (its steps are in it now, and stay: what's asked of them after a restart (after) may come before its end is in the log)
    if (kept !== messages) try { this.o.onTrim?.(chat, JSON.stringify(kept)); } catch {}
  }
  private scrub(s: string) { return scrub(s, [...this.o.models.keys(), ...(this.o.secrets?.() ?? [])]); }

  /** (given.ts) What a turn was given is in its steps; the mark names the turn whose they were then. */
  mark(chat: string): Mark { const id = this.stepsHead(chat); return id ? { ...markOf({ id, file: this.stepsFile(chat) }), in: chat } : { ...markOf(), in: chat }; }
  after(m: Mark, live = false): Line[] | "none" | null {
    // (one of a host from before this kept no steps)
    if (m.in === undefined) return this.unwinding.size ? null : "none";
    if (!live && this.running(m.in)) return null;
    const f = this.stepsFile(m.in), turn = this.stepsHead(m.in);
    if (!existsSync(f)) return m.id === undefined ? "none" : null;
    if (!turn) return null;
    const l = linesAfter(f, turn === m.id ? m.size : 0, (x: StepLine) => ("said" in x ? x.said.map((said) => ({ said })) : "heard" in x || "m" in x && x.m.role !== "user" ? { did: true } : null));
    // (what it hadn't begun to answer it never had: stepsOf)
    return l && l.slice(0, l.findLastIndex((x) => "did" in x) + 1).filter((x) => "said" in x);
  }
  private running(chat: string) { return [...this.unwinding].some((t) => t.chat === chat); }
  /** What went into its requests of what the conversation's last turn was given as it ran: the session it goes on with has that. */
  seen(_m: Mark, chat: string): Line[] | null { return this.taken.get(chat) ?? null; }
  private taken = new Map<string, { said: string }[]>();
  settled(m: Mark, until: number) { const f = m.in === undefined ? null : this.stepsFile(m.in); return settled([], f && existsSync(f) ? f : null, until); }

  /** The conversation is gone or starts afresh: its turns end, its session is forgotten. */
  drop(chat: string) {
    for (const t of [...this.unwinding]) if (t.chat === chat) { t.dropped = true; t.ac.abort(); }
    for (const t of [...this.live]) if (t.chat === chat) { t.dropped = true; t.ac.abort(); t.end("interrupted"); }
    this.taken.delete(chat);
    for (const f of [this.file(chat), this.stepsFile(chat), ...this.placesOf(chat)]) try { rmSync(f, { force: true }); } catch {}
  }
  /** The session as it was at the end of its last turns that ended well, each a name of the same file (that's never written
   *  in: a later one is put in its place). */
  private place(chat: string, turn: string) { return join(this.o.dir(chat), "agent", `openmodel-after-${turn}.json`); }
  private placesOf(chat: string): string[] {
    const d = join(this.o.dir(chat), "agent");
    try { return readdirSync(d).filter((n) => /^openmodel-after-[\w-]+\.json$/.test(n)).map((n) => join(d, n)); } catch { return []; }
  }
  private keepPlace(chat: string, turn: string): boolean {
    try { const f = this.place(chat, turn); rmSync(f, { force: true }); linkOrCopy(this.file(chat), f); return true; } catch { return false; }
  }
  /** …only those that the host still counts as places to go back to. */
  keepOnly(chat: string, turns: readonly string[]) {
    const keep = new Set(turns.map((t) => this.place(chat, t)));
    for (const f of this.placesOf(chat)) if (!keep.has(f)) try { rmSync(f, { force: true }); } catch {}
  }
  /** Whether the conversation can go on with its session as it was at the end of that turn. Its session stays as it is till
   *  the host has written down that it goes back: then comes put(). */
  async back(chat: string, from: Spot): Promise<WentBack> {
    // (its last turn may still be unwinding)
    await this.last.get(chat);
    if (this.running(chat)) return { no: "a turn is running" };
    if (!/^[\w-]+$/.test(from.id) || !existsSync(this.place(chat, from.id))) return { no: GONE, cant: true };
    return { in: "open" };
  }
  /** …it does. No turn has run since: done again after a kill or a full disk, it's the same. */
  put(chat: string, turn: string) {
    if (!/^[\w-]+$/.test(turn)) throw new Error(GONE);
    const f = this.place(chat, turn), tmp = `${this.file(chat)}.${process.pid}.part`;
    rmSync(tmp, { force: true }); linkOrCopy(f, tmp); renameSync(tmp, this.file(chat));
    // (rename leaves two names of one file as they are)
    rmSync(tmp, { force: true }); rmSync(this.stepsFile(chat), { force: true });
    this.taken.delete(chat);
  }
  /** Every turn, running or waiting, ends interrupted, and nothing is delivered after (the host is stopping). */
  stopAll() {
    this.stopped = true;
    for (const t of [...this.unwinding]) { t.dropped = true; t.ac.abort(); }
    for (const t of [...this.live]) { t.dropped = true; t.ac.abort(); t.end("interrupted"); }
  }

  turn(chat: string, turnId: string, prompt: string, emit0: Emit, _account?: unknown, _anew?: () => string, handing?: (text: string) => string): Turn {
    const ac = new AbortController();
    const steers: Steer[] = [];
    let finish!: (o: string) => void, began = false;
    const done = new Promise<string>((r) => (finish = r));
    let freeSlot!: () => void;
    const slot = new Promise<void>((r) => (freeSlot = r));
    const before = this.last.get(chat);
    // (nothing is delivered after the turn ended, or after stopAll: end() says its own last words, by emit0)
    const emit: Emit = (e) => { if (!t.ended) emit0(e); };
    const t: TurnState & { chat: string } = {
      chat, ended: false, dropped: false, ac,
      end: (outcome, code, message) => {
        if (t.ended) return;
        t.used?.(); t.unsay?.();
        t.ended = true;
        this.live.delete(t);
        // (a turn that never began frees its place when the one before it does; one that began frees it when its run
        //  has wholly unwound (below), so the next turn never overlaps it, nor its session's last write)
        if (!began) { if (before) void before.then(freeSlot, freeSlot); else freeSlot(); }
        if (outcome === "error") {
          const retryAt = t.retryAt?.();
          emit0({ type: "turn_error", code: code ?? "open_model", message: this.scrub(String(message ?? "The model's turn failed.")).slice(0, 2000), kind: openEnd(code ?? "open_model", message), ...(retryAt ? { retryAt } : {}) });
        }
        emit0({ type: "turn_finished", outcome, ...(outcome === "completed" && t.kept ? { place: { in: "open", id: turnId } satisfies Spot } : {}) });
        finish(outcome);
      },
    };
    this.live.add(t);
    this.last.set(chat, slot);
    void slot.then(() => { if (this.last.get(chat) === slot) this.last.delete(chat); });
    const begin = () => {
      if (t.ended) return;
      if (this.stopped) return t.end("interrupted");
      began = true;
      this.taken.set(chat, []);
      emit({ type: "turn_started" });
      this.unwinding.add(t);
      void this.run(chat, turnId, prompt, emit, t, steers, this.o.opts(chat), handing).catch((e) => t.end("error", "open_model", errText(e))).finally(() => { this.unwinding.delete(t); freeSlot(); });
    };
    if (before) void before.then(begin, begin); else begin();
    return {
      id: turnId,
      get ended() { return t.ended; },
      limited: false,
      canSteer: () => !(t.ended || !began),
      steer: (text: string, read?: () => void, person = true, ids?: string[]) => { if (t.ended || !began) return false; steers.push({ text, read, person, ids }); return true; },
      interrupt: () => { if (t.ended) return; t.stopped?.(); ac.abort(); t.end("interrupted"); },
      done,
    };
  }

  private async run(chat: string, turnId: string, prompt: string, emit: Emit, t: TurnState, steers: Steer[], { model: modelId, effort, temperature, maxSteps = this.o.maxSteps ?? MAX_STEPS }: { model?: string; effort?: string; temperature?: number; maxSteps?: number } = {}, handing?: (text: string) => string): Promise<void> {
    // (steers taken into the next request: the model has them once it answers that one. The person's words that begin it are as
    //  any message of theirs, but beside another agent's they say whose they are)
    let went: Steer[] = [];
    // The requests can be retried inside Pi. Only a completed assistant message
    // acknowledges these words. An error leaves them for the chat to give again.
    let first: AgentMessage | undefined, next: string | undefined;
    t.stopped = () => { if (asked && !went.length) step({ heard: true }); };
    const take = (between = true) => {
      const l = steers.splice(0);
      if (!l.length) return [];
      step({ said: l.map((x) => x.text) });
      const marked = between || l.some((x) => !x.person);
      const words = l.map((x) => (!x.person ? TOLD_PREFIX : marked ? STEER_PREFIX : "") + x.text);
      if (!went.length) next = (between ? words[0] : words.join("\n\n")).trim();
      went.push(...l);
      return words;
    };
    // (its steps, kept as they come. asked: the model was given something since it last answered)
    let write: (x: StepLine) => void = () => {}, asked = false;
    const step = (x: StepLine) => { asked = "said" in x || "m" in x && x.m.role === "user" || asked && "m" in x && x.m.role !== "assistant"; write(x); };
    /** A message as it's in the transcript now: the session kept at the turn's end has it. */
    const kept = (m: AgentMessage) => {
      const x = m as { role?: string; stopReason?: string; content?: unknown };
      if (x.role === "system" || x.stopReason === "error" || x.stopReason === "aborted") return;
      // An empty answer (including thinking alone) can lead to another request.
      // Neither it nor a partial response makes the correction part of history.
      const answer = x.role === "assistant";
      if (answer && went.length && (t.ended || !textOfMsg(x) && !(Array.isArray(x.content) && x.content.some((c) => c.type === "toolCall")))) return;
      // Pi puts its own nudges and text call results before the corrections.
      const text = x.role === "user" ? textOfMsg(x) : undefined;
      if (next !== undefined && text === next) { first = m; next = undefined; }
      const read = answer ? went.flatMap((w) => w.ids ?? []) : [];
      step({ m, ...(m !== first && text?.startsWith(TEXT_CALL_RESULT) ? { result: true as const } : {}), ...(read.length ? { read } : {}) });
      if (answer && !t.ended) {
        first = next = undefined;
        for (const w of went) this.taken.get(chat)?.push({ said: w.text });
        const answered = went;
        went = [];
        for (const w of answered) w.read?.();
      }
    };
    // (before anything of its answer is shown: whoever sees that it worked can count on what it had being kept)
    let did = false;
    const heard = () => { did = true; if (asked && !went.length) step({ heard: true }); };
    let m = modelId ? this.o.models.get(modelId) : null;
    // (these words stay until no page older than host 0.1.38 is open any more: such a page knows by them that the model was
    //  removed, and offers another)
    if (!m) return t.end("error", "open_model", "This conversation's open model isn't on this host any more: choose another.");
    if (isBatchId(m.model)) return t.end("error", "batch_only", BATCH_ONLY);
    const model = sessionModel(m);
    let stored: Session | null = null;
    try { this.takeSteps(chat, turnId); stored = this.readSession(chat); }
    catch (e) { emit({ type: "turn_error", code: "persist", message: `The model's earlier session couldn't be read (${errText(e)}): this turn starts afresh.` }); }
    // (what never came to anything there, and is given again)
    const had = stored?.its && this.o.again?.(chat, stored.its.turn, turnId) ? stored.its.at : undefined;
    if (stored && had !== undefined) stored = { ...stored, messages: stored.messages.slice(0, had) };
    let session: AgentMessage[] | undefined = stored && stored.model === model ? stored.messages : undefined;
    const other = !!stored && !session;
    // (written down before anything is waited for: a Stop, or the host's end, may come at any moment from here on. After a
    //  switch, as a step of the other model's session: that stays whole until this one's context is known, which says how
    //  much of it this one takes over)
    const mine = handing?.(prompt) ?? prompt;
    let text = mine;
    write = this.stepsOfTurn(chat, turnId, stored?.model ?? model, !!stored, t, text, mine, had);
    // (what the catalogue says of it: waited for a little the first time, else asked beside the turn, for the next one)
    //  An endpoint of the person's own isn't in it
    const said = m.provider === "openrouter" ? this.o.models.refreshFacts(m.model) : null, wait = said && !m.facts ? this.o.models.factsWait(FACTS_WAIT, m.model) : 0;
    if (said && wait) {
      await waitFor(said, wait, t.ac.signal);
      if (t.ended) return;
      m = this.o.models.get(m.id) ?? m;
    }
    const thinking = m.provider === "openrouter" ? thinkingOf(m.facts, effort) : null;
    // (`of`: which of this host's models: two endpoints may serve one of the same name)
    emit({ type: "turn_info", model: m.model.slice(0, 128), of: m.id, ...(thinking ? { effort: thinking.level } : {}) });
    const web = () => m.web !== false;
    let creditWaits = 0;
    const history: Session["history"] & { shortened?: () => void; waits?: (on: boolean) => void } = { waits: (on) => {
      // (said while it lasts; Stop ends it like any other wait)
      if (!on) return t.unsay?.();
      const message = `credit-${turnId}-${++creditWaits}`;
      t.unsay = () => { t.unsay = undefined; emit({ type: "message_revised", message, revision: 2, notice: true }); };
      emit({ type: "message_revised", message, revision: 1, notice: true });
      emit({ type: "text_delta", message, revision: 1, text: "_Waiting for the OpenRouter account's credit: other requests hold it…_", notice: true });
    }, shortened: () => {
      emit({ type: "message_revised", message: "history-" + turnId, revision: 1, notice: true });
      emit({ type: "text_delta", message: "history-" + turnId, revision: 1, text: "_Earlier messages were left out to fit this model’s context._", notice: true });
      delete history.shortened;
    } };
    const spec = this.o.spec?.(m, web) ?? piOpenAI({
      history,
      // (its provider doesn't take the level: the model's own default runs, and the turn doesn't say another)
      ...(thinking ? { plain: () => emit({ type: "turn_info", model: m!.model.slice(0, 128), effort: "default" }) } : {}),
      base: m.base, key: () => this.o.models.get(m.id)?.key ?? "", model: m.model, name: m.name, openrouter: m.provider === "openrouter", caps: { reasoning: m.reasoning ?? thinking?.reasoning, maxTokens: m.maxTokens }, context: m.facts?.context,
      // (its own name for the conversation, that says nothing of it)
      session: createHash("sha256").update(`${this.o.hostName}\n${chat}`).digest("hex").slice(0, 32),
      ...(m.provider === "openrouter" ? { privacy: () => ({ allowCollection: !!m.allowCollection, zdr: !!m.zdr }) } : {}), web,
    });
    // A reply that fit beside one prompt says nothing about the next prompt.
    const chars = stored?.model === model && stored.history?.chars;
    if (chars && Number.isSafeInteger(chars) && chars > 0) history.chars = chars;
    const handover = other ? handoverOf(stored!.messages, handoverRoom(m.facts?.context)) : null;
    if (handover) text = handover.head + text;
    if (handover?.messages.length) {
      session = handover.messages;
      if (handover.cut) { history.shortened = undefined; emit({ type: "message_revised", message: "history-" + turnId, revision: 1, notice: true }); emit({ type: "text_delta", message: "history-" + turnId, revision: 1, text: "_Earlier messages were shortened or left out to fit this model’s context._", notice: true }); }
    }
    const before = session?.length ?? 0;
    if (other && !t.dropped) {
      // (the session is this model's from here on, and the message a step of that: a turn that's cut off adds to what it was
      //  given. Where it can't be kept, the message stays with the other model's)
      try { if (session) this.keepSession(chat, model, session); write = this.stepsOfTurn(chat, turnId, model, !!session, t, text, mine); }
      catch (e) { emit({ type: "turn_error", code: "persist", message: `The model's session couldn't be kept (${errText(e)}): its next turn won't remember this one.` }); }
    }
    const strict = this.o.strict(m);
    const given = this.o.tools(chat, strict, m), specs = given.specs;
    // (what a tool gives back is scrubbed before the model sees it: a key read by mistake never reaches its provider)
    const tools: Tools = { call: async (name, args, signal) => { const r = await given.tools.call(name, args, signal); return { ...r, text: this.scrub(r.text) }; } };
    const system = systemFor({ identity: identityOf(m, this.o.hostName), standing: typeof this.o.standing === "function" ? this.o.standing(new Set(specs.map((s) => s.name))) : this.o.standing, small: isSmall(m, m.facts?.context), strict });
    // (the model's text, a message per model turn; a turn's text taken back if it was a tool call written as text)
    const sum = new UseSum(), served = new Set<string>(), at = Date.now();
    let told = at, price: OpenPrice | null | undefined;
    const used = () => {
      told = Date.now();
      // (what OpenRouter didn't say the cost of: an estimate by its list, kept with the turn and the list's day, so that a
      //  later list never changes it. One list for the whole turn: today's, which may come while it runs, else the last)
      price ??= [m!.facts, this.o.models.get(m!.id)?.facts].find((f) => f?.price && freshFacts(f))?.price;
      const by = price ?? m!.facts?.price;
      const e = usageEvent(sum.list().map((x: ModelUse) => (by && x.from === "openrouter" && x.cost_usd === undefined ? estimatedOpen(x, by) : x)), { duration_ms: told - at });
      if (!e) return;
      const cost = sum.list().reduce((n: number, x: any) => n + (x.cost_usd ?? 0), 0);
      if (cost) (e.usage as any).cost_usd = cost;
      emit({ ...e, ...(served.size ? { served: [...served].slice(0, 20) } : {}), ...(decodeMs > 0 || prefillMs > 0 ? { speed: { input_tps: prefillMs > 0 ? inSp / (prefillMs / 1000) : null, output_tps: decodeMs > 0 ? outSp / (decodeMs / 1000) : null } } : {}) });
    };
    t.used = used;
    let runs = 0, prefillMs = 0, decodeMs = 0, inSp = 0, outSp = 0;
    // (a reply that goes on with one cut off at its length: the same message, `from` its characters so far)
    const joined = new Map<string, { id: string; from: number }>(), ownId = (turn: number) => `om${runs}-${turn}-${turnId.slice(-6)}`;
    const msgId = (turn: number) => joined.get(ownId(turn))?.id ?? ownId(turn);
    // (a message's text is scrubbed whole as it grows, its last HOLD characters held back until it ends: a key split
    //  across two streamed pieces is still replaced)
    const streamed = new Set<string>(), heardOf = new Set<string>();
    const raw = new Map<string, string>(), sent = new Map<string, number>();
    const flushTo = (id: string, final: boolean) => {
      const full = this.scrub(raw.get(id) ?? ""), n = sent.get(id) ?? 0, upto = final ? full.length : Math.max(n, full.length - HOLD);
      if (upto > n) { emit({ type: "text_delta", message: id, revision: 1, text: full.slice(n, upto) }); sent.set(id, upto); }
    };
    let open: string | null = null;
    const say = (id: string, text: string) => {
      if (open && open !== id) flushTo(open, true);
      open = id;
      if (!streamed.has(id)) { streamed.add(id); emit({ type: "message_revised", message: id, revision: 1 }); }
      raw.set(id, (raw.get(id) ?? "") + text);
      flushTo(id, false);
    };
    const flush = () => { if (open) flushTo(open, true); open = null; };
    const calls = new Map<Step, { id: string; at: number }>();
    t.retryAt = () => spec.retryAt;
    spec.onWeb = (w: WebUse) => {
      heard();
      const id = `ow${randomBytes(4).toString("hex")}`;
      emit({ type: "tool_call_started", call: id, tool: "web_search", name: "Searched the web", summary: `${w.searches} search${w.searches === 1 ? "" : "es"}` });
      emit({ type: "tool_call_finished", call: id, status: "ok", summary: `${w.sources.length} page${w.sources.length === 1 ? "" : "s"}`, ...toolBody("", w.sources.map((s) => `${s.title || s.url}\n${s.url}`).join("\n\n")), duration_ms: 0, ...(w.cost !== null ? { cost_usd: w.cost } : {}) });
    };
    // (the web search allowance is the turn's, whatever runs it takes)
    spec.webTurn();
    let opening = true;
    asked = true;
    try {
      for (;;) {
        runs++;
        const r = await runAgentPi(spec, tools, text, {
          maxSteps, maxTokens: m.provider === "openrouter" ? replyRoom(m.facts, ROOM) : ROOM_OWN,
          // (a model that thinks has its own: with none, the makers of several warn, it goes in circles)
          ...(temperature !== undefined ? { temperature } : thinking && thinking.level !== "none" ? {} : { temperature: 0 }), signal: t.ac.signal, system, specs,
          ...(session ? { session } : {}),
          steer: () => take(),
          onMessage: (m) => {
            if (opening && m.role === "user") { opening = false; return; }
            kept(m);
          },
          onText: (turn, delta) => { heard(); heardOf.add(ownId(turn)); say(msgId(turn), delta); },
          onCut: (turn) => { const id = msgId(turn); joined.set(ownId(turn + 1), { id, from: (raw.get(id) ?? "").length }); },
          onRetract: (turn) => { step({ runs: true }); const id = msgId(turn); if (!streamed.has(id) || !heardOf.has(ownId(turn))) return;
            const was = this.scrub((raw.get(id) ?? "").slice(0, joined.get(ownId(turn))?.from ?? 0));
            raw.delete(id); if (open === id) open = null;
            emit({ type: "message_revised", message: id, revision: 2 });
            if (was) emit({ type: "text_delta", message: id, revision: 2, text: was });
          },
          onUse: (u, by) => { if (by) served.add(by); sum.add({ model: m.model, from: m.provider === "openrouter" ? "openrouter" : "own", ...u }, u.input_tokens + (u.cache_read_tokens ?? 0) + (u.cache_write_tokens ?? 0)); if (Date.now() - told > USED_MS) used(); },
          onSpeed: (s) => { inSp += s.input; outSp += s.output; prefillMs += s.prefillMs; decodeMs += s.decodeMs; },
          onCall: (s) => {
            if (!s.tool) return;
            heard();
            flush();
            const id = `oc${randomBytes(4).toString("hex")}`;
            calls.set(s, { id, at: Date.now() });
            const a = s.args ?? {};
            emit({ type: "tool_call_started", call: id, tool: s.tool, name: ROW[s.tool] ?? s.tool, summary: this.scrub(String(a.path ?? a.command ?? a.question ?? (a.questions as any)?.[0]?.question ?? "")).split("\n")[0].slice(0, 200), input: this.scrub(JSON.stringify(a)).slice(0, 16384) });
          },
          onStep: (s) => {
            const c = calls.get(s);
            if (c && s.result) emit({ type: "tool_call_finished", call: c.id, status: s.result.isError ? "error" : "ok", summary: s.result.why ?? this.scrub(s.result.text.split("\n")[0]).slice(0, 200), ...toolBody(this.scrub(JSON.stringify(s.args ?? {})), this.scrub(s.result.text)), duration_ms: Date.now() - c.at });
            else if (s.tool === "final" && s.args?.answer && !heardOf.has(ownId(s.turn))) say(msgId(s.turn), String(s.args.answer));
          },
        });
        flush();
        session = r.session;
        if (r.stop === "final" && r.truncated) { say(`om${runs}-cut-${turnId.slice(-6)}`, "\n\n_(The answer was cut off: the model reached its output limit.)_"); flush(); }
        const why = r.errors.at(-1) ?? "the model didn't answer";
        const or = m.provider === "openrouter", code = or && why.startsWith(CREDIT_BUSY) ? "credit_busy" : or && why.startsWith(NO_CREDITS) ? "no_credits" : or && why.startsWith(CREDIT_LIMIT) ? "credit_limit" : or && why.startsWith(CREDIT_SAID) ? "credit" : why.startsWith(NO_PROVIDER) ? "no_provider" : /^The free version of .* is rate-limited right now/.test(why) ? "free_rate_limited" : /^(?:OpenRouter|the endpoint): the key was refused \(401\)$/.test(why) ? "key_refused" : "open_model";
        // Only the chat can tell which unanswered requests still stand at the next turn.
        // Keep the opening until the chat has recorded that it owns it. If the
        // end cannot be written, the session still has the original request.
        if (first) {
          // The chat still owns these words. Remove the whole unanswered tail,
          // including any empty reply and the nudge it led to.
          const at = session.indexOf(first);
          if (at >= 0) session = session.slice(0, at);
        }
        // (the person's words after the model's last step: answered in this turn too, the session going on; also after
        //  a step cap, or the guard that stops a model going in circles, so a message said "delivered" is never dropped)
        if (!went.length && (r.stop === "final" || r.stop === "cap" || r.stop === "stuck") && steers.length && !t.ac.signal.aborted) { text = take(false).join("\n\n"); continue; }
        // (the session is kept whatever the outcome (what the model did is the next turn's to know), but never for a
        //  conversation dropped or removed meanwhile, nor once the host is stopping)
        if (!t.dropped) {
          // Even without a planned retry, Go on can quote this opening.
          const its = !did && (r.stop === "error" || r.stop === "aborted" && !handover) ? { turn: turnId, at: before } : undefined;
          try { this.keepSession(chat, model, session, its, history.chars ? history : undefined, turnId); if (r.stop !== "aborted" && r.stop !== "error") t.kept = this.keepPlace(chat, turnId); }
          catch (e) { emit({ type: "turn_error", code: "persist", message: `The model's session couldn't be kept (${errText(e)}): its next turn won't remember this one.` }); }
        }
        if (r.stop === "aborted" || t.ac.signal.aborted) return t.end("interrupted");
        if (r.stop === "error" || went.length) {
          // (what's left on its key is asked again: a client that looks next has the figure of now)
          if (/^(?:credit|credit_limit|credit_busy|no_credits)$/.test(code)) void this.o.models.refreshKey(m.id);
          return t.end("error", code, why);
        }
        if (r.answer === null) {
          const note = r.stop === "stuck" ? `_I stopped: ${(r.errors.at(-1) ?? "").replace(/^stopped: /, "")}._` : r.stop === "cap" && maxSteps > 0 && r.turns >= maxSteps ? `_I stopped after ${maxSteps} steps without an answer._` : "_The model gave no answer._";
          say(`om${runs}-end-${turnId.slice(-6)}`, note);
          flush();
        }
        return t.end("completed");
      }
    } catch (e) {
      if (e instanceof WordsError) return t.end("error", e.code, e.message);
      return t.end(t.ac.signal.aborted ? "interrupted" : "error", "open_model", errText(e));
    }
  }
}
