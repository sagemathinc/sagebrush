// What every agent driver (claude.ts, codex.ts) shares: a turn's events go to an Emit, as the page's turn events
// (turn_started, message_revised, text_delta, thinking_delta, tool_call_started/finished, turn_usage, turn_info,
// artifact, turn_error, turn_finished); a running turn can be steered (one more user message into it) or interrupted;
// and the subscription it runs on is an Account (its own config folder, its own sign-in).

import { chmodSync, copyFileSync, renameSync, statSync, utimesSync } from "node:fs";

import { agentName } from "./programs.ts";

export type Emit = (event: Record<string, unknown>) => void;

/** A program's thoughts come whole, one event each, and the page joins those with nothing between them: a blank line goes
 *  before each that follows another. (Not taken off after a file: one the chat has already is put in its place there, with
 *  nothing between the two; after a new one the page draws the thought without the empty lines above it.) */
export function thoughtsApart(emit: Emit): Emit {
  let thought = false;
  return (e) => {
    if (e.type === "thinking_delta") { emit(thought ? { ...e, text: `\n\n${e.text}` } : e); thought = true; return; }
    if ((e.type === "message_revised" && e.revision === 1) || e.type === "tool_call_started") thought = false;
    emit(e);
  };
}

/** An agent's own record of a conversation, copied whole (never half of it under its name) and as old as it is: of two,
 *  the one written in last is the newer, not the one copied last. */
export function copyRecord(from: string, to: string, mode?: number) {
  const s = statSync(from), tmp = `${to}.${process.pid}.part`; // (its time first: what's written in it meanwhile makes it newer)
  copyFileSync(from, tmp);
  if (mode !== undefined) chmodSync(tmp, mode);
  try { utimesSync(tmp, s.atimeMs / 1000, s.mtimeMs / 1000); } catch {}
  renameSync(tmp, to);
}

/** A running turn. `done` resolves with its outcome: "completed", "interrupted" or "error". `limited`: the
 *  subscription said it's out (a rate limit), so the pool can move the conversation to another account. `canSteer`:
 *  whether steer() would be taken now (the host asks before it records a steer, so one the turn can't take is queued,
 *  never left recorded as on its way). `read`, of a steer: called once the agent is known to have it (the model has
 *  answered a request made with it in); until then the agent may be going on with what it was doing, and a turn ended
 *  before that never had it. */
export type Turn = { id: string; readonly ended: boolean; readonly limited: boolean; canSteer(): boolean; steer(text: string, read?: () => void, /** false: they aren't the person's words (another agent's) */ person?: boolean, ids?: string[]): boolean; interrupt(): void; done: Promise<string> };

/** Who ended a turn that didn't complete, and why, as its last event says (chats/endings.ts). */
export type Ended = { by: "person" | "host" | "program"; why?: "stopped" | "upgrade" | "disk" | "memory" | "signal" | "exit" };
/** What a program's end was, by how it exited: a signal's number over 128 is one it caught (143: SIGTERM). */
export const endOf = (p: { exitCode: number | null; signalCode?: string | null }): Ended => ({ by: "program", why: p.signalCode || [129, 130, 137, 143].includes(p.exitCode ?? 0) ? "signal" : "exit" });

/** A subscription: its id, and its own config folder (CLAUDE_CONFIG_DIR, CODEX_HOME), or none for the program's
 *  default. */
export type Account = { id: string; configDir?: string };

/** A turn that ended because its program isn't signed in on this host (or its sign-in is no longer good): the error's code,
 *  with the sign-in it was (`agent`, `account`), in the host's words. The program's own ("Please run /login") name a way
 *  that isn't here. */
export const NOT_SIGNED_IN = "host_not_signed_in";
export const notSignedIn = (agent: "claude" | "codex", account: string) => ({ type: "turn_error", code: NOT_SIGNED_IN, message: `${agentName(agent)} isn't signed in on this host.`, agent, account });

/** A tool call's body as the page shows it opened: its input, then its output, each capped. */
export const TOOL_INPUT_CAP = 4096, TOOL_OUTPUT_CAP = 16384;
export function toolBody(input: string, output: string): { body: string; body_cut: boolean } {
  const inCut = input.length > TOOL_INPUT_CAP;
  return {
    body: `${input.slice(0, TOOL_INPUT_CAP)}${inCut ? "\n… (cut)" : ""}${output.trim() ? `\n\n── output ──\n${output.slice(0, TOOL_OUTPUT_CAP)}` : ""}`,
    body_cut: output.length > TOOL_OUTPUT_CAP,
  };
}

/** The last few lines of a program's stderr, for a turn's error when the program stops. */
export const tailOf = (stderr: string, fallback: string) => stderr.trim().split("\n").slice(-3).join("\n") || fallback;

/** The environment an agent's program runs with: the host's, minus the host's own secrets (its relay sign-in token,
 *  and any SB_ / SAGEBRUSH_ variable whose name says token, key, secret or password). An agent gets only what its
 *  conversation is given on purpose (the drivers' env option). */
export const HOST_SECRET_RE = /^(SB|SAGEBRUSH)_[A-Z0-9_]*(TOKEN|KEY|SECRET|PASSWORD|PASSPHRASE|CREDENTIALS?)[A-Z0-9_]*$/i;
export function agentEnv(env: Record<string, string | undefined> = process.env): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(env)) if (!HOST_SECRET_RE.test(k)) out[k] = v;
  return out;
}

const plain = (s: string) => s.replace(/\s+/g, " ").trim();

/** The steers a program was given that it takes in at its next step (Claude Code, Codex): when each is read. One is, once
 *  the agent says or does something in answer to a request that has it.
 *  `step`: a tool's result, so the request after it has every steer given before; `next`: the reply's end, after which the
 *  first one waiting has a request of its own, and the others wait behind it; `request`: a new request's answer began;
 *  `work`: the agent said or did something.
 *  A program that says which it took (Codex): `sending`, before one is sent; `took`: it put this one in the conversation
 *  (false: none waits with that text), so whatever it answers after has it; `inPrompt`, `prompt`: one that's part of what a
 *  turn begins with, and that this has begun.
 *  One that doesn't (Claude Code): what is read here may be older than a message, however late the host reads. `put`: it was
 *  written; it's the next step's only once the program has answered a question written after it (`asked`; what it returns is
 *  called at the answer). `found`: what the program's record of the conversation has, which says it for certain. */
export function steerReads() {
  // (known: read already, as the record says, which may be ahead of what is read here: it keeps its place in the order till that
  //  has passed it, or the one behind it would be taken for it)
  type Steer = { read: () => void; text?: string; onConfirmation?: boolean; known?: true };
  const pending: Steer[] = [];
  let sent: Steer[] = [], given: Steer[] = [], next: Steer[] = [], now: Steer[] = [];
  // (idle: its reply is over, and no request began since: what it takes in then has one of its own. had: the words of those read)
  let idle = false, had: string[] = [];
  const reads = (x: Steer) => { if (x.known) return; x.known = true; if (x.text !== undefined) had.push(x.text); x.read(); };
  return {
    // Codex can confirm the message and even act on it before turn/steer replies.
    // Listen from the start, but only include accepted messages in step().
    sending(text: string, read: () => void, onConfirmation: boolean) {
      const x = { text, read, onConfirmation };
      pending.push(x);
      return (accepted: boolean) => {
        const i = pending.indexOf(x);
        if (i < 0) return true; // already confirmed, even if the program exited before replying
        pending.splice(i, 1);
        if (accepted) given.push(x);
        return accepted;
      };
    },
    /** one the program has for its next step, for certain */
    add(read?: () => void, text?: string) { if (read) given.push({ read, text }); },
    /** (what it returns: it couldn't be written after all) */
    put(read: (() => void) | undefined, text: string) { const x = { read: read ?? (() => {}), text }; if (read) sent.push(x); return () => { sent = sent.filter((y) => y !== x); }; },
    asked() { const its = [...sent]; return () => { for (const x of its) if (sent.includes(x)) { sent = sent.filter((y) => y !== x); (idle && !next.length ? next : given).push(x); } }; },
    /** `began`: what the turn itself began with, which the record has too. */
    found(record: readonly string[], began: readonly string[]) {
      const left = record.map(plain), take = (text = "") => { const i = left.indexOf(plain(text)); if (i >= 0) left.splice(i, 1); return i >= 0; };
      for (const x of [...began, ...had]) take(x);
      for (const x of [...now, ...next, ...given, ...sent].filter((x) => !x.known && take(x.text))) reads(x);
    },
    inPrompt(read: (() => void) | undefined, onConfirmation: boolean) {
      if (read) now.push({ read, onConfirmation });
    },
    took(text: string): boolean {
      for (const l of [next, given, pending]) {
        const i = l.findIndex((x) => x.text === text);
        if (i < 0) continue;
        const [x] = l.splice(i, 1);
        if (x.onConfirmation) reads(x); else now.push(x);
        return true;
      }
      return false;
    },
    // A single new prompt can contain both the person's words and other agents' messages.
    prompt() {
      const confirmed = now.filter((x) => x.onConfirmation);
      now = now.filter((x) => !x.onConfirmation);
      for (const x of confirmed) reads(x);
    },
    step() { next.push(...given); given = []; },
    next() { if (!next.length) next.push(...given.splice(0, 1)); idle = !next.length; },
    request() { now.push(...next); next = []; idle = false; },
    /** some that the agent isn't known to have yet */
    waits: () => [...sent, ...pending, ...given, ...next, ...now].some((x) => !x.known),
    /** …or that it has, by its record, and nothing said or done after it was heard here yet */
    unanswered: () => [sent, pending, given, next, now].some((l) => l.length > 0),
    work() { const r = now; now = []; for (const x of r) reads(x); },
  };
}
