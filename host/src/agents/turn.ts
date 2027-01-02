// What every agent driver (claude.ts, codex.ts) shares: a turn's events go to an Emit, as the page's turn events
// (turn_started, message_revised, text_delta, thinking_delta, tool_call_started/finished, turn_usage, turn_info,
// artifact, turn_error, turn_finished); a running turn can be steered (one more user message into it) or interrupted;
// and the subscription it runs on is an Account (its own config folder, its own sign-in).

import { addTo } from "./record-add.ts";
import { chmodSync, closeSync, copyFileSync, existsSync, fsyncSync, openSync, renameSync, rmSync, statSync, utimesSync, writeSync } from "node:fs";

import type { EndKind } from "../../../web/workspace/agent-chat/turn-end.ts";
import type { Spot } from "../chats/log.ts";
import { mark } from "./marks.ts";
import { agentName } from "./programs.ts";
import { isPacked, unpacked } from "./record-packed.ts";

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
 *  the one written in last is the newer, not the one copied last. (From a packed copy of the host's: unpacked. One that isn't
 *  whole throws BadRecord, and nothing is put there.) */
export function copyRecord(from: string, to: string, mode?: number) {
  const s = statSync(from), tmp = `${to}.${process.pid}.part`; // (its time first: what's written in it meanwhile makes it newer)
  try { if (isPacked(from)) unpackTo(from, tmp); else copyFileSync(from, tmp); } catch (e) { rmSync(tmp, { force: true }); throw e; } // (a part of it would only take room)
  if (mode !== undefined) chmodSync(tmp, mode);
  try { utimesSync(tmp, s.atimeMs / 1000, s.mtimeMs / 1000); } catch {}
  renameSync(tmp, to);
}
/** …into the host's own folder, where nobody else writes: what is new is added to the copy there is (record-add.ts). Never into a
 *  sign-in's folder: a person may go on with that chat in a terminal, or another host may look there, in the middle of it. */
export function keepRecord(from: string, to: string, mode: number) {
  if (addTo(from, to)) return chmodSync(to, mode);
  // (an adding to the one before that can't be taken back: that one goes first, or its note would be taken for the next one's)
  if (existsSync(`${to}.adding`)) { rmSync(to, { force: true }); rmSync(`${to}.adding`); }
  copyRecord(from, to, mode);
}

function unpackTo(from: string, tmp: string) {
  const fd = openSync(tmp, "w", 0o600);
  let ok = false;
  try {
    for (const b of unpacked(from)) for (let n = 0; n < b.length;) n += writeSync(fd, b, n);
    fsyncSync(fd);
    ok = true;
  } finally { closeSync(fd); if (!ok) rmSync(tmp, { force: true }); }
}

/** A running turn. `done` resolves with its outcome: "completed", "interrupted" or "error". `limited`: the
 *  subscription said it's out (a rate limit), so the pool can move the conversation to another account. `canSteer`:
 *  whether steer() would be taken now (the host asks before it records a steer, so one the turn can't take is queued,
 *  never left recorded as on its way). `read`, of a steer: called once the agent is known to have it (the model has
 *  answered a request made with it in); until then the agent may be going on with what it was doing, and a turn ended
 *  before that never had it. */
export type Turn = { id: string; readonly ended: boolean; readonly limited: boolean; canSteer(): boolean; steer(text: string, read?: () => void, /** false: they aren't the person's words (another agent's) */ person?: boolean, ids?: string[]): boolean; interrupt(): void; done: Promise<string> };

/** Where an agent's own record of a conversation stands as a turn ends well (its "turn_finished" event says it to the host,
 *  `place`): in which session, and what is there. A driver can put the conversation back to it: back(). */
export type { Spot };
/** …done: the session it's in now. Or why not; can't: nor will it be (that place is gone, or its program knows no way). */
export type WentBack = { in: string } | { no: string; cant?: boolean };
/** how long a program has to say that it's back there */
export const BACK_MS = 60_000;
export const GONE = "that turn isn't in its own record any more";
export const noWayBack = (agent: "claude" | "codex") => `this version of ${agentName(agent)} can't go back to an earlier turn`;

/** Who ended a turn that didn't complete, and why, as its last event says (chats/endings.ts). */
export type Ended = { by: "person" | "host" | "program"; why?: "stopped" | "upgrade" | "halt" | "disk" | "memory" | "signal" | "exit" };
/** What a program's end was, by how it exited: a signal's number over 128 is one it caught (143: SIGTERM). */
export const endOf = (p: { exitCode: number | null; signalCode?: string | null }): Ended => ({ by: "program", why: p.signalCode || [129, 130, 137, 143].includes(p.exitCode ?? 0) ? "signal" : "exit" });

/** A subscription: its id, and its own config folder (CLAUDE_CONFIG_DIR, CODEX_HOME), or none for the program's
 *  default. */
export type Account = { id: string; /** its subscription's number, for the turn's record (paid-by.ts) */ sub?: string; configDir?: string; subscription?: { id: string; identity?: string }; limitedFrom?: string; /** …moved to from this one, which has room still: as much of this one's week is left, till then (ms) */ betterThan?: { id: string; left: number; resets?: number }; /** …moved to from this one, signed out */ signedOutFrom?: string; /** …moved to from this one, not at its limit but nearly (0..1 of that window) */ nearlyFrom?: { id: string; of: "five" | "week" | "other" | "model"; used: number } };

/** A turn that ended because its program isn't signed in on this host (or its sign-in is no longer good): the error's code,
 *  with the sign-in it was (`agent`, `account`), in the host's words. The program's own ("Please run /login") name a way
 *  that isn't here. */
export const NOT_SIGNED_IN = "host_not_signed_in";
export const notSignedIn = (agent: "claude" | "codex", account: string) => ({ type: "turn_error", code: NOT_SIGNED_IN, message: `${agentName(agent)} isn't signed in here.`, agent, account, kind: "signin" as EndKind });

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
  // (and what "Stop everything" finds it by)
  return Object.assign(out, mark());
}

/** The steers a program was given that it takes in at its next step (Claude Code, Codex): when each is read. One is, once
 *  the agent says or does something in answer to a request that has it.
 *  `step`: a tool's result, so the request after it has every steer given before; `next`: the reply's end, after which the
 *  first one waiting has a request of its own, and the others wait behind it; `took`: the program says it put this one in
 *  the conversation (false: none waits with that text), so whatever it answers after has it; `request`: a new request's
 *  answer began; `work`: the agent said or did something. */
export function steerReads() {
  type Steer = { read: () => void; text?: string; onConfirmation?: boolean };
  const pending: Steer[] = [];
  let given: Steer[] = [], next: Steer[] = [], now: Steer[] = [];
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
    add(read?: () => void, text?: string) { if (read) given.push({ read, text }); },
    inPrompt(read: (() => void) | undefined, onConfirmation: boolean) {
      if (read) now.push({ read, onConfirmation });
    },
    took(text: string): boolean {
      for (const l of [next, given, pending]) {
        const i = l.findIndex((x) => x.text === text);
        if (i < 0) continue;
        const [x] = l.splice(i, 1);
        if (x.onConfirmation) x.read(); else now.push(x);
        return true;
      }
      return false;
    },
    // A single new prompt can contain both the person's words and other agents' messages.
    prompt() {
      const confirmed = now.filter((x) => x.onConfirmation);
      now = now.filter((x) => !x.onConfirmation);
      for (const x of confirmed) x.read();
    },
    step() { next.push(...given); given = []; },
    next() { if (!next.length) next.push(...given.splice(0, 1)); },
    request() { now.push(...next); next = []; },
    /** some that the agent isn't known to have yet */
    waits: () => pending.length + given.length + next.length + now.length > 0,
    work() { const r = now; now = []; for (const x of r) x.read(); },
  };
}
