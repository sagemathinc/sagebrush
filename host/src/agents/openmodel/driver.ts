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
// given it. Another model (a switch) gets a handover instead: the person's messages, the final answers and the files
// the tools made, never the tool calls (a model takes those for its own). It's written whole once a turn is over; while
// one runs, each message is appended to a file beside it (agent/openmodel-steps.jsonl), so a turn that its host's end cuts
// off is remembered too, by the next turn and by what the host asks after a restart (given.ts). A session that can't be read or written is
// said in the turn (turn_error persist), and the turn still ends.
import { appendFileSync, closeSync, copyFileSync, existsSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { PLACES } from "../../chats/log.ts";
import { GONE, toolBody, type Emit, type Spot, type Turn, type WentBack } from "../turn.ts";
import { type Line, linesAfter, type Mark, markOf, settled, short } from "../given.ts";
import type { ModelEntry, ModelStore } from "./models.ts";
import { withoutCutLine } from "../../chats/endings.ts";
import { stoppedAt } from "../../../../web/workspace/message-link.ts";
import { dollarsOf } from "../../../../web/workspace/agent-chat/long-turn.ts";
import { openEnd } from "../../../../web/workspace/agent-chat/turn-end.ts";
import { EMPTY_NUDGE, LAST_REPLY, ROOM, ROOM_OWN, STEPS_CUT, keptOf, piOpenAI, runAgentPi, STEER_PREFIX, TEXT_CALL_NUDGE, TOLD_PREFIX, textToolCall, type PiSpec, type Step, type Tools, type ToolSpec, type WebUse } from "./pi.ts";
import { identityOf, isSmall, systemFor } from "./prompt.ts";
import { UseSum, usageEvent } from "../../../../web/workspace/agent-chat/meters.mjs";
import { BATCH_ONLY, errText, isBatchId, scrub, WordsError } from "./words.ts";

export type OpenModelOptions = {
  models: ModelStore;
  /** the conversation's folder (its agent/ folder holds the session) */
  dir(chat: string): string;
  /** the conversation's tools for a model (strict or not; the reaches the person allowed it), and what it's told of them */
  tools(chat: string, strict: boolean, m: ModelEntry): { tools: Tools; specs: ToolSpec[] };
  /** the kept session was cut to its latest part: `left`, what the next turn starts from */
  onTrim?: (chat: string, left: string) => void;
  /** the host's standing instructions to its agents, or what makes them for a model with these tools */
  standing: string | ((tools: ReadonlySet<string>) => string);
  hostName: string;
  /** whether this model is strict now (its own choice, and the host's) */
  strict(m: ModelEntry): boolean;
  /** the step limit of a conversation that has none of its own (default MAX_STEPS; 0: none. The loop's repeat and failure
   *  guards end a run that spins, whatever the limit) */
  maxSteps?: number;
  /** every other secret to keep out of what is shown (the host's own) */
  secrets?: () => string[];
  /** the conversation's choices: `model` is its open model's id (models.ts); its temperature (default 0) and its step limit
   *  a turn (0: none) */
  opts(chat: string): { model?: string; temperature?: number; maxSteps?: number };
  /** a PiSpec for an entry (tests give a stand-in's); default piOpenAI */
  spec?: (m: ModelEntry, web: () => boolean) => PiSpec;
  log?: (s: string) => void;
};

/** The most model steps in a turn, where the person chose no other: none, as Claude and Codex have none. It ends when it
 *  answers, when it's stopped, when it goes in circles (pi.ts), and when its key's limit is reached. */
export const MAX_STEPS = 0;

const SESSION_FORMAT = 1;
const linkOrCopy = (from: string, to: string) => { try { linkSync(from, to); } catch { copyFileSync(from, to); } };
type Session = { v: number; model: string; messages: AgentMessage[] };
/** A turn's steps as they come, a line each. The first: whose they are, and which kept session they follow (its sum; "": none,
 *  or another model's); then what the turn was given (`said`, as it was given, and `m`, as the model has it), that the model
 *  answers (`heard`: only then it had what came before), and its own messages. A tool call it wrote as text is run for it
 *  (`runs`), and its result is a message to it (`result`), which nobody gives it again. */
type StepLine = { turn: string; model: string; on: string; follows: boolean } | { said: string[] } | { heard: true } | { runs: true } | { m: AgentMessage; result?: true };
const TEXT_CALL_RESULT = `${TEXT_CALL_NUDGE}\nIts result`;
const CUT_CALL = "Error: not known: the host stopped while this ran. It may have been done, in part or wholly: look before you do it again.";
/** What steps add to the session, as far as the model had it: what it was given and hadn't begun to answer isn't in it (that
 *  is given again), and a call that the host's end cut off says so. */
function stepsOf(l: StepLine[]): AgentMessage[] {
  const out: AgentMessage[] = [];
  let had = 0, runs = false, results: AgentMessage[] = [];
  for (const x of l) {
    if ("runs" in x) runs = true;
    if ("m" in x) { out.push(x.m); if (x.result) { runs = false; results.push(x.m); } }
    if ("heard" in x || "m" in x && x.m.role !== "user") { had = out.length; results = []; }
  }
  out.length = had;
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
const textOfMsg = (m: any): string => (typeof m?.content === "string" ? m.content : Array.isArray(m?.content) ? m.content.filter((c: any) => c?.type === "text").map((c: any) => c.text).join("") : "").trim();
const ROW: Record<string, string> = { ls: "Listed", read: "Read", write: "Wrote", edit: "Edited", run: "Ran", ask_person: "Asked you", withdraw_question: "Took back a question" };

const HANDOVER_HEAD = "[Earlier in this conversation (another model), for context only: answer only the new message below.\n";
const HANDOVER_SPLIT = "\n\nThe person's new message:\n";
const FILES_LINE = /\n\nFiles created or changed in this conversation: ([^\n]*)\]$/;

/** A transcript handed to another model: the person's messages (their steers too), the final answers, and the files its
 *  tools wrote, never the tool calls (a model takes those for its own: a tool call written as text included). The
 *  harness's own nudges are left out, matched exactly, never a person's words that happen to start the same way. A
 *  handover handed on again (a second switch) keeps what it carried. */
export function handoverOf(msgs: AgentMessage[], tools: Map<string, Set<string>> = new Map([["write", new Set(["path", "content", "expected_revision"])], ["edit", new Set(["path", "old_string", "new_string", "expected_revision"])]])): string {
  const lines: string[] = [], files = new Set<string>();
  const ok = new Set(msgs.filter((m: any) => m?.role === "toolResult" && !m.isError).map((m: any) => m.toolCallId));
  const list = msgs as any[];
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    if (m?.role === "user") {
      // (the host's line on the turn before it was for that moment)
      const t = withoutCutLine(textOfMsg(m));
      if (!t || t === EMPTY_NUDGE || t === LAST_REPLY || t === STEPS_CUT || t.startsWith(TEXT_CALL_NUDGE)) continue;
      if (t.startsWith(TOLD_PREFIX)) { const s = t.slice(TOLD_PREFIX.length); if (s) lines.push(`Not the person: ${s.slice(0, 4000)}`); continue; }
      if (t.startsWith(STEER_PREFIX)) { const s = withoutCutLine(t.slice(STEER_PREFIX.length)); if (s) lines.push(`Person: ${s.slice(0, 4000)}`); continue; }
      if (t.startsWith(HANDOVER_HEAD) && t.includes(HANDOVER_SPLIT)) {
        // (an earlier handover: its lines and files carried on, then the message it brought)
        const at = t.lastIndexOf(HANDOVER_SPLIT), inner = t.slice(HANDOVER_HEAD.length, at), fm = FILES_LINE.exec(inner);
        const body = (fm ? inner.slice(0, fm.index) : inner).replace(/^\(earlier parts left out\)\n/, "");
        if (body.trim()) lines.push(body);
        if (fm && fm[1] !== "none") for (const f of fm[1].split(", ")) if (f) files.add(f);
        const said = withoutCutLine(t.slice(at + HANDOVER_SPLIT.length));
        if (said.trim()) lines.push(`Person: ${said.slice(0, 4000)}`);
        continue;
      }
      lines.push(`Person: ${t.slice(0, 4000)}`);
    } else if (m?.role === "assistant") {
      for (const c of m.content ?? []) if (c?.type === "toolCall" && (c.name === "write" || c.name === "edit") && ok.has(c.id) && typeof c.arguments?.path === "string") files.add(c.arguments.path);
      if ((m.content ?? []).some((c: any) => c?.type === "toolCall")) continue;
      const t = textOfMsg(m);
      if (!t) continue;
      // (a tool call written as text, run for it: not an answer; its file counts if it went well)
      const tc = textToolCall(t, tools);
      if (tc) {
        const next = list[i + 1], nt = next?.role === "user" ? textOfMsg(next) : "";
        if ((tc.name === "write" || tc.name === "edit") && typeof tc.args.path === "string" && nt.startsWith(TEXT_CALL_NUDGE) && !nt.slice(TEXT_CALL_NUDGE.length).startsWith("\nIts result (an error)")) files.add(tc.args.path);
        continue;
      }
      lines.push(`Agent: ${t.slice(0, 4000)}`);
    }
  }
  if (!lines.length && !files.size) return "";
  const text = lines.join("\n\n");
  return `${HANDOVER_HEAD}${text.length > 16000 ? "(earlier parts left out)\n" + text.slice(-16000) : text}\n\nFiles created or changed in this conversation: ${files.size ? [...files].join(", ") : "none"}]${HANDOVER_SPLIT}`;
}

/** A turn's state. `dropped`: its conversation was dropped or the host is stopping: nothing of it is kept after. */
/** a message sent into a running turn; read: told once the model has it (turn.ts) */
type Steer = { text: string; read?: () => void; /** the person's words; null: they say themselves whose they are */ person: boolean | null };
type TurnState = { ended: boolean; dropped: boolean; /** its session, as it ended, can be gone back to */ kept?: boolean; /** what it used, said once, as it ends however it does */ used?: () => void; /** the person stops it: what its requests had is the session's, answered or not */ stopped?: () => void; end(outcome: "completed" | "interrupted" | "error", code?: string, message?: string): void; ac: AbortController };
/** How much of a message's text is held back while it streams: a key split across two pieces is still scrubbed whole. */
const HOLD = 256;
/** What a long turn used so far is logged this often: the page says it, and a host killed outright loses no more than that of it. */
const USED_MS = 5_000;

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
    if (!v || typeof v !== "object" || v.v !== SESSION_FORMAT || typeof v.model !== "string" || !Array.isArray(v.messages)) throw new Error("the kept session isn't one this host reads");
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
    return out.length && "turn" in out[0] ? out : null;
  }
  /** The steps of a turn that ended before its session was written (its host's end cut it off) are put into that. */
  private takeSteps(chat: string) {
    const l = this.readSteps(chat), head = l?.[0];
    // (written since: they're in it)
    if (!head || !("turn" in head) || head.on !== this.sessionSum(chat)) return;
    const its = stepsOf(l!);
    if (!its.length) return;
    this.keepSession(chat, head.model, [...(head.follows ? this.readSession(chat)?.messages ?? [] : []), ...its]);
  }
  /** Notes a turn's steps from its beginning on. One that can't be written: the file is broken from there on, never short of
   *  a line that nobody misses. */
  private stepsOfTurn(chat: string, turn: string, model: string, follows: boolean, t: TurnState): (x: StepLine) => void {
    const f = this.stepsFile(chat), line = (x: StepLine) => `${this.scrub(JSON.stringify(x))}\n`;
    let torn = false;
    try {
      mkdirSync(join(this.o.dir(chat), "agent"), { recursive: true, mode: 0o700 });
      const tmp = `${f}.${process.pid}.part`;
      writeFileSync(tmp, line({ turn, model, on: this.sessionSum(chat), follows }), { mode: 0o600 });
      renameSync(tmp, f);
    } catch { return () => {}; }
    return (x) => {
      if (t.dropped) return;
      try { appendFileSync(f, (torn ? "\n{torn\n" : "") + line(x)); torn = false; } catch { torn = true; }
    };
  }
  private keepSession(chat: string, model: string, messages: AgentMessage[]) {
    const f = this.file(chat), tmp = `${f}.${process.pid}.part`;
    mkdirSync(join(this.o.dir(chat), "agent"), { recursive: true, mode: 0o700 });
    // (scrubbed of keys as everything shown is: what it keeps is what a later model is given)
    // (that one reply was left is over with its turn: told to go on, it may take as many as before)
    const all = messages.filter((m) => !((m as { role?: string }).role === "user" && textOfMsg(m) === LAST_REPLY)), kept = keptOf(all);
    writeFileSync(tmp, this.scrub(JSON.stringify({ v: SESSION_FORMAT, model, messages: kept })), { mode: 0o600 });
    renameSync(tmp, f);
    if (kept !== all) try { this.o.onTrim?.(chat, JSON.stringify(kept)); } catch {}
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
   *  in: a later one is put in its place). The latest first. */
  private place(chat: string, turn: string) { return join(this.o.dir(chat), "agent", `openmodel-after-${turn}.json`); }
  private placesOf(chat: string): string[] {
    const d = join(this.o.dir(chat), "agent");
    try { return readdirSync(d).filter((n) => /^openmodel-after-[\w-]+\.json$/.test(n)).map((n) => ({ f: join(d, n), at: statSync(join(d, n)).mtimeMs })).sort((a, b) => b.at - a.at).map((x) => x.f); } catch { return []; }
  }
  private keepPlace(chat: string, turn: string): boolean {
    try { const f = this.place(chat, turn); rmSync(f, { force: true }); linkOrCopy(this.file(chat), f); for (const x of this.placesOf(chat).slice(PLACES)) rmSync(x, { force: true }); return true; } catch { return false; }
  }
  /** The conversation goes on with its session as it was at the end of that turn. */
  async back(chat: string, from: Spot): Promise<WentBack> {
    // (its last turn may still be unwinding)
    await this.last.get(chat);
    if (this.running(chat)) return { no: "a turn is running" };
    const f = this.place(chat, from.id), tmp = `${this.file(chat)}.${process.pid}.part`;
    if (!/^[\w-]+$/.test(from.id) || !existsSync(f)) return { no: GONE, cant: true };
    rmSync(tmp, { force: true }); linkOrCopy(f, tmp); renameSync(tmp, this.file(chat));
    // (rename leaves two names of one file as they are)
    rmSync(tmp, { force: true }); rmSync(this.stepsFile(chat), { force: true });
    this.taken.delete(chat);
    return { in: "open" };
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
        t.used?.();
        t.ended = true;
        this.live.delete(t);
        // (a turn that never began frees its place when the one before it does; one that began frees it when its run
        //  has wholly unwound (below), so the next turn never overlaps it, nor its session's last write)
        if (!began) { if (before) void before.then(freeSlot, freeSlot); else freeSlot(); }
        if (outcome === "error") emit0({ type: "turn_error", code: code ?? "open_model", message: this.scrub(String(message ?? "The model's turn failed.")).slice(0, 2000), kind: openEnd(code ?? "open_model", message) });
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
      steer: (text: string, read?: () => void, person: boolean | null = true) => { if (t.ended || !began) return false; steers.push({ text, read, person }); return true; },
      interrupt: () => { if (t.ended) return; t.stopped?.(); ac.abort(); t.end("interrupted"); },
      done,
    };
  }

  private async run(chat: string, turnId: string, prompt: string, emit: Emit, t: TurnState, steers: Steer[], { model: modelId, temperature = 0, maxSteps = this.o.maxSteps ?? MAX_STEPS }: { model?: string; temperature?: number; maxSteps?: number }, handing?: (text: string) => string): Promise<void> {
    // (steers taken into the next request: the model has them once it answers that one. The person's words that begin it are as
    //  any message of theirs, but beside another agent's they say whose they are)
    let went: Steer[] = [];
    // (what was taken and isn't in the transcript yet, as it will be there)
    const coming: { said: string; as: string }[] = [];
    t.stopped = () => { if (asked && !coming.length) step({ heard: true }); };
    // (its steps, kept as they come. asked: the model was given something since it last answered)
    let write: (x: StepLine) => void = () => {}, asked = false;
    const step = (x: StepLine) => { asked = "said" in x || "m" in x && x.m.role === "user" || asked && "m" in x && x.m.role !== "assistant"; write(x); };
    const take = (between = true) => { const l = steers.splice(0); went.push(...l); if (l.length) step({ said: l.map((x) => x.text) }); const marked = between || l.some((x) => !x.person), as = l.map((x) => (x.person === null ? "" : !x.person ? TOLD_PREFIX : marked ? STEER_PREFIX : "") + x.text); coming.push(...l.map((x, i) => ({ said: x.text, as: as[i] }))); return as; };
    /** A message as it's in the transcript now: the session kept at the turn's end has it. */
    const kept = (m: AgentMessage) => {
      const x = m as { role?: string; stopReason?: string; content?: unknown };
      if (x.role === "system" || x.stopReason === "error" || x.stopReason === "aborted") return;
      const text = x.role === "user" ? textOfMsg(x) : "", its = coming.length;
      while (text && coming.length && text.includes(coming[0].as.trim())) this.taken.get(chat)?.push({ said: coming.shift()!.said });
      step({ m, ...(its === coming.length && text.startsWith(TEXT_CALL_RESULT) ? { result: true as const } : {}) });
    };
    const heard = () => { if (asked) step({ heard: true }); if (went.length && !t.ended) { const l = went; went = []; for (const x of l) x.read?.(); } };
    const m = modelId ? this.o.models.get(modelId) : null;
    if (!m) return t.end("error", "open_model", "This conversation's open model isn't on this host any more: choose another.");
    if (isBatchId(m.model)) return t.end("error", "batch_only", BATCH_ONLY);
    emit({ type: "turn_info", model: m.model.slice(0, 128) });
    const web = () => m.web !== false;
    const spec = this.o.spec?.(m, web) ?? piOpenAI({
      base: m.base, key: () => this.o.models.get(m.id)?.key ?? "", model: m.model, name: m.name, openrouter: m.provider === "openrouter", caps: { reasoning: m.reasoning, maxTokens: m.maxTokens },
      ...(m.provider === "openrouter" ? { privacy: () => ({ allowCollection: !!m.allowCollection, zdr: !!m.zdr }) } : {}), web,
    });
    const model = sessionModel(m);
    let stored: Session | null = null;
    try { this.takeSteps(chat); stored = this.readSession(chat); }
    catch (e) { emit({ type: "turn_error", code: "persist", message: `The model's earlier session couldn't be read (${errText(e)}): this turn starts afresh.` }); }
    let session: AgentMessage[] | undefined = stored && stored.model === model ? stored.messages : undefined;
    const handover = stored && stored.model !== model ? handoverOf(stored.messages) : "";
    const strict = this.o.strict(m);
    const given = this.o.tools(chat, strict, m), specs = given.specs;
    // (what a tool gives back is scrubbed before the model sees it: a key read by mistake never reaches its provider)
    const tools: Tools = { call: async (name, args, signal) => { const r = await given.tools.call(name, args, signal); return { ...r, text: this.scrub(r.text) }; } };
    const system = systemFor({ identity: identityOf(m, this.o.hostName), standing: typeof this.o.standing === "function" ? this.o.standing(new Set(specs.map((s) => s.name))) : this.o.standing, small: isSmall(m), strict });
    // (the model's text, a message per model turn; a turn's text taken back if it was a tool call written as text)
    const sum = new UseSum(), at = Date.now(), dollars = dollarsOf(turnId.slice(-6)), costNow = () => sum.list().reduce((n: number, x: any) => n + (x.cost_usd ?? 0), 0);
    let told = at;
    const used = () => {
      told = Date.now();
      const e = usageEvent(sum.list(), { duration_ms: told - at });
      if (!e) return;
      const cost = costNow();
      if (cost) (e.usage as any).cost_usd = cost;
      emit({ ...e, ...(decodeMs > 0 || prefillMs > 0 ? { speed: { input_tps: prefillMs > 0 ? inSp / (prefillMs / 1000) : null, output_tps: decodeMs > 0 ? outSp / (decodeMs / 1000) : null } } : {}) });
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
    spec.onWeb = (w: WebUse) => {
      heard();
      const id = `ow${randomBytes(4).toString("hex")}`;
      emit({ type: "tool_call_started", call: id, tool: "web_search", name: "Searched the web", summary: `${w.searches} search${w.searches === 1 ? "" : "es"}` });
      emit({ type: "tool_call_finished", call: id, status: "ok", summary: `${w.sources.length} page${w.sources.length === 1 ? "" : "s"}`, ...toolBody("", w.sources.map((s) => `${s.title || s.url}\n${s.url}`).join("\n\n")), duration_ms: 0, ...(w.cost !== null ? { cost_usd: w.cost } : {}) });
    };
    // (the web search allowance is the turn's, whatever runs it takes)
    spec.webTurn();
    const mine = handing?.(prompt) ?? prompt;
    let text = handover + mine;
    write = this.stepsOfTurn(chat, turnId, model, !!session, t);
    step({ said: [mine] });
    try {
      for (;;) {
        runs++;
        const r = await runAgentPi(spec, tools, text, {
          maxSteps, maxTokens: m.provider === "openrouter" ? ROOM : ROOM_OWN, temperature, signal: t.ac.signal, system, specs,
          ...(session ? { session } : {}),
          steer: () => take(),
          onMessage: kept,
          onText: (turn, delta) => { heard(); heardOf.add(ownId(turn)); say(msgId(turn), delta); },
          onCut: (turn) => { const id = msgId(turn); joined.set(ownId(turn + 1), { id, from: (raw.get(id) ?? "").length }); },
          onRetract: (turn) => { step({ runs: true }); const id = msgId(turn); if (!streamed.has(id) || !heardOf.has(ownId(turn))) return;
            const was = this.scrub((raw.get(id) ?? "").slice(0, joined.get(ownId(turn))?.from ?? 0));
            raw.delete(id); if (open === id) open = null;
            emit({ type: "message_revised", message: id, revision: 2 });
            if (was) emit({ type: "text_delta", message: id, revision: 2, text: was });
          },
          onUse: (u) => { sum.add({ model: m.model, from: m.provider === "openrouter" ? "openrouter" : "own", ...u }, u.input_tokens + (u.cache_read_tokens ?? 0) + (u.cache_write_tokens ?? 0)); if (Date.now() - told > USED_MS) used(); },
          onSpeed: (s) => { inSp += s.input; outSp += s.output; prefillMs += s.prefillMs; decodeMs += s.decodeMs; },
          onCall: (s) => {
            if (!s.tool) return;
            heard();
            flush();
            const usd = dollars(costNow());
            if (usd) { used(); emit({ type: "message_revised", message: usd.id, revision: 1 }); emit({ type: "text_delta", message: usd.id, revision: 1, text: usd.text }); }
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
        // (the person's words after the model's last step: answered in this turn too, the session going on; also after
        //  a step cap, or the guard that stops a model going in circles, so a message said "delivered" is never dropped)
        if ((r.stop === "final" || r.stop === "cap" || r.stop === "stuck") && steers.length && !t.ac.signal.aborted) { text = take(false).join("\n\n"); continue; }
        // (the session is kept whatever the outcome (what the model did is the next turn's to know), but never for a
        //  conversation dropped or removed meanwhile, nor once the host is stopping)
        if (!t.dropped) {
          try { this.keepSession(chat, model, r.session); if (r.stop !== "aborted" && r.stop !== "error") t.kept = this.keepPlace(chat, turnId); }
          catch (e) { emit({ type: "turn_error", code: "persist", message: `The model's session couldn't be kept (${errText(e)}): its next turn won't remember this one.` }); }
        }
        if (r.stop === "aborted" || t.ac.signal.aborted) return t.end("interrupted");
        if (r.stop === "error") {
          const why = r.errors.at(-1) ?? "the model didn't answer";
          const code = /credit limit|out of credits/.test(why) ? "credit_limit" : /promises not to store/.test(why) ? "no_provider" : /free version .* rate-limited/.test(why) ? "free_rate_limited" : /the key was refused/.test(why) ? "key_refused" : "open_model";
          return t.end("error", code, why);
        }
        if (r.answer !== null && r.truncated) { say(`om${runs}-cut-${turnId.slice(-6)}`, "\n\n_(The answer was cut off: the model reached its output limit.)_"); flush(); }
        // (an answer with its last step, which it was told was the last: it may have had more to do)
        if (r.stop === "final" && maxSteps > 1 && r.turns >= maxSteps) { say(`om${runs}-end-${turnId.slice(-6)}`, stoppedAt(maxSteps)); flush(); }
        if (r.answer === null) {
          const note = r.stop === "stuck" ? `_I stopped: ${(r.errors.at(-1) ?? "").replace(/^stopped: /, "")}._` : r.stop === "cap" && maxSteps > 0 && r.turns >= maxSteps ? stoppedAt(maxSteps) : "_The model gave no answer._";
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
