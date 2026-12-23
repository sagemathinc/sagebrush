// What every agent driver (claude.ts, codex.ts) shares: a turn's events go to an Emit, as the page's turn events
// (turn_started, message_revised, text_delta, thinking_delta, tool_call_started/finished, turn_usage, turn_info,
// artifact, turn_error, turn_finished); a running turn can be steered (one more user message into it) or interrupted;
// and the subscription it runs on is an Account (its own config folder, its own sign-in).

export type Emit = (event: Record<string, unknown>) => void;

/** A running turn. `done` resolves with its outcome: "completed", "interrupted" or "error". `limited`: the
 *  subscription said it's out (a rate limit), so the pool can move the conversation to another account. `canSteer`:
 *  whether steer() would be taken now (the host asks before it records a steer, so one the turn can't take is queued,
 *  never left recorded as on its way). `read`, of a steer: called once the agent is known to have it (the model has
 *  answered a request made with it in); until then the agent may be going on with what it was doing, and a turn ended
 *  before that never had it. */
export type Turn = { id: string; readonly ended: boolean; readonly limited: boolean; canSteer(): boolean; steer(text: string, read?: () => void): boolean; interrupt(): void; done: Promise<string> };

/** A subscription: its id, and its own config folder (CLAUDE_CONFIG_DIR, CODEX_HOME), or none for the program's
 *  default. */
export type Account = { id: string; configDir?: string };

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

/** The steers a program was given that it takes in at its next step (Claude Code, Codex): when each is read.
 *  `step`: a step ended (a tool's result, or the reply's end), so the request after it has every steer given before;
 *  `request`: a new request's answer began; `work`: the agent said or did something. */
export function steerReads() {
  let given: (() => void)[] = [], next: (() => void)[] = [], now: (() => void)[] = [];
  return {
    add(read?: () => void) { if (read) given.push(read); },
    step() { next.push(...given); given = []; },
    request() { now.push(...next); next = []; },
    work() { const r = now; now = []; for (const f of r) f(); },
  };
}
