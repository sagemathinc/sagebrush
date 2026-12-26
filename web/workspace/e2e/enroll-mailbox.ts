// Second-device enrollment: the mailbox client (notes e2e-enroll-protocol r8). The server's enrollment mailbox
// (/api/sync/v1/e2e/enroll/<session>/<1-5>, web/sync/e2e-chain.ts) keeps each phase's message once, in order, for 10
// minutes; it is untrusted, so every message read here goes through enroll-wire.ts's closed schemas before use.
import type { Transport } from "./device-keys.ts";
import { parsePhase, phaseText, type Phase, type Phase1, type Phase2, type Phase3, type Phase4, type Phase5 } from "./enroll-wire.ts";

const BASE = "/api/sync/v1/e2e/enroll";
/** How often a waiting side reads the mailbox, and for how long at most (the session lives 10 minutes). */
export const POLL_MS = 1500;
export const WAIT_MS = 10 * 60_000;

export class EnrollError extends Error {
  constructor(readonly code: "cancelled" | "expired" | "server" | "bad_message" | "mismatch" | "stale" | "exists" | "busy" | "limit" | "unconfirmed" | "sign_in", message: string) { super(message); }
}

/** What every message of an exchange travels in, when it isn't bare: a command-line device's (cli-join.mjs), where both
 * sides hold a key the server doesn't. `open` refuses what the other side didn't send, before anything of it is used. */
export type Envelope = { seal(text: string): Promise<string>; open(text: string): Promise<string> };

/** Post a phase's message (its canonical text); the mailbox takes each phase once. */
export async function post(t: Transport, session: string, phase: number, m: Phase, env?: Envelope): Promise<void> {
  const text = phaseText(m);
  const r = await t("POST", `${BASE}/${session}/${phase}`, { msg: env ? await env.seal(text) : text });
  if (r.status === 201) return;
  const code = r.json.error;
  if (code === "exists") throw new EnrollError("exists", "that step was already sent");
  if (code === "missing") throw new EnrollError("expired", "this setup expired; start again");
  // (the account's bound on live setups, 16 at once: each ends 10 minutes after it began)
  if (code === "limit") throw new EnrollError("limit", "too many device setups at once for this account; try again in a few minutes");
  throw new EnrollError("server", `the setup message couldn't be sent (${r.status})`);
}

/** A new browser's setup given up before anyone answered it: it takes the answer's place itself, so none of the account's
 * browsers is asked about it any more. As far as it gets there: a setup nobody answers ends by itself. */
export function giveUp(t: Transport, session: string): void {
  void Promise.resolve().then(() => t("POST", `${BASE}/${session}/2`, { msg: '{"ended":true,"v":1}' })).catch(() => {});
}

/** Read a phase's message text, or null while it isn't there yet. */
async function read(t: Transport, session: string, phase: number): Promise<string | null> {
  const r = await t("GET", `${BASE}/${session}/${phase}`);
  if (r.status === 200 && typeof r.json.msg === "string") return r.json.msg;
  if (r.status === 404 || r.status === 429) return null;
  throw new EnrollError("server", `the setup message couldn't be read (${r.status})`);
}

export type WaitOpts = { signal?: AbortSignal; pollMs?: number; waitMs?: number; now?: () => number;
  /** (approved, complete) called synchronously with the last Cancel check, right before the durable commit: after it a
   * Cancel changes nothing, so a page hides its Cancel here (no click can come in between) */
  onCommit?: () => void };

/** Wait for a phase's message and parse it (closed schema); refuses on cancel, expiry, or a malformed message. In an
 * envelope the new device is a command-line one, and without one a browser: neither is taken for the other. */
export function wait(t: Transport, session: string, phase: 1, o?: WaitOpts, env?: Envelope): Promise<Phase1>;
export function wait(t: Transport, session: string, phase: 2, o?: WaitOpts, env?: Envelope): Promise<Phase2>;
export function wait(t: Transport, session: string, phase: 3, o?: WaitOpts, env?: Envelope): Promise<Phase3>;
export function wait(t: Transport, session: string, phase: 4, o?: WaitOpts, env?: Envelope): Promise<Phase4>;
export function wait(t: Transport, session: string, phase: 5, o?: WaitOpts, env?: Envelope): Promise<Phase5>;
export async function wait(t: Transport, session: string, phase: number, o: WaitOpts = {}, env?: Envelope): Promise<Phase> {
  const now = o.now ?? Date.now;
  const until = now() + (o.waitMs ?? WAIT_MS);
  // (a cancel ends the wait at once, also while a read of the mailbox is unanswered)
  const gone = () => new EnrollError("cancelled", "setup was cancelled");
  const orGone = <T>(p: Promise<T>): Promise<T> => {
    const s = o.signal;
    if (!s) return p;
    return new Promise((ok, no) => {
      const end = () => no(gone());
      if (s.aborted) end(); else s.addEventListener("abort", end, { once: true });
      p.then(ok, no).finally(() => s.removeEventListener("abort", end));
    });
  };
  for (;;) {
    if (o.signal?.aborted) throw gone();
    const text = await orGone(read(t, session, phase));
    if (text !== null) {
      let msg = text;
      if (env) try { msg = await env.open(text); } catch { throw new EnrollError("mismatch", "a setup message isn't from the other device; start again"); }
      try {
        return parsePhase(phase as 1, msg, env ? "cli" : "browser");
      } catch {
        throw new EnrollError("bad_message", "the other device's setup message isn't valid; start again");
      }
    }
    if (now() >= until) throw new EnrollError("expired", "this setup expired; start again");
    await orGone(new Promise((ok) => setTimeout(ok, o.pollMs ?? POLL_MS)));
  }
}

/** Take the per-session Web Lock and hold it until the returned release is called, so a second tab can't drive the
 * same session; refuses at once if another tab holds it. (Without Web Locks, nothing to hold.) */
export async function acquire(session: string): Promise<() => void> {
  const locks = (globalThis.navigator as { locks?: LockManager } | undefined)?.locks;
  if (!locks) return () => {};
  let release!: () => void;
  const held = new Promise<void>((ok) => { release = ok; });
  const got = await new Promise<boolean>((answer) => {
    void locks.request(`sb-e2e-enroll:${session}`, { ifAvailable: true }, async (lock) => {
      answer(!!lock);
      if (lock) await held;
    });
  });
  if (!got) throw new EnrollError("busy", "this setup is already open in another tab");
  return release;
}

/** Whether the page that began the session is gone: no tab holds its Web Lock (false without Web Locks: it isn't known). */
export async function left(session: string): Promise<boolean> {
  return !!(globalThis.navigator as { locks?: LockManager } | undefined)?.locks && !(await held(session));
}

/** Whether another tab holds the session's Web Lock now (false without Web Locks). */
export async function held(session: string): Promise<boolean> {
  const locks = (globalThis.navigator as { locks?: LockManager } | undefined)?.locks;
  if (!locks) return false;
  return locks.request(`sb-e2e-enroll:${session}`, { ifAvailable: true }, async (lock) => lock === null);
}
