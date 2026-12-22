// The Terminal commands' bridge (design-term-3b2 r1, SEC/ENGINE/owner/SIZE CLEAR): python, python3, sage, matlab and
// magma, each run start to end in a fresh worker of the notebook's build, its files answered live through the
// command's own run (ShellRun.commandPort, web/shell/host.ts).  Built as its own chunk (dist/shell/term-bridge.js),
// loaded by terminal.js on the first command; one bridge per ShellHost.
//
// - Bound to the page: the run, the principal, the worker are the page's; the request's cwd is shape only, and every
//   path the program uses is checked at use by the run's own checks, in the run's one queue, charged to its one ledger.
// - One live command worker per host, at most 16 waiting, their stdin held under a refundable reservation.
// - The worker: a plain module worker for the person's own Terminal (the Console's policy); a shell with limited
//   access is refused, never given a plain worker.  Only the messages a command needs are accepted.
// - Reads: bounded slots of the files read last (#5377), filled atomically, re-admitted at every use.  Writes: a check
//   before the body moves that charges nothing, then the commit in its own turn of the queue, checked again and charged
//   once.  A write already past its locked admission when the command is cancelled finishes (D8); nothing later does.
// - A command's end is accepted only when its channel is idle and its file work has drained; it settles once, its
//   worker, channel, slot and payload gone first.
// - Stop (any cause the run latches on, the exec's signal included): the channel cancelled, the worker's interrupt
//   flag set, and the worker ended after the shell's 2 s grace.
import { readCommand, type RunPlan } from "../../src/term-command";
import { PageChannel, CAP, type Header, type Handled } from "../term-sync";
import type { CmdRequest, CmdAnswer } from "./loader";
import type { Bridge, CommandPort } from "./host";
import { outArgs, decodeSegments, lineArgs } from "../term-prompt-wire";
import { fileHandler, keys } from "./file-channel";

// (the file channel's handler and its exact request shapes, shared with a notebook's port onto a project: file-channel.ts)
export { fileHandler, headerOk, type FilePort } from "./file-channel";

/** The bounds of one command's request, as the module and the loader enforce them (loader.ts CMD_BOUNDS). */
export const BOUNDS = { argv: 1024, argvBytes: 65536, stdinBytes: 8 * 2 ** 20 } as const;
/** At most this many commands wait for the live one (plan r1.7 §3.2: the default pipeline_width). */
export const QUEUE = 16;
/** The shell's Stop grace (host.ts STOP_GRACE_MS). */
export const GRACE_MS = 2000;
/** The module's output backstop (limits.ts OUTPUT_BACKSTOP). */
export const BACKSTOP = 32 * 2 ** 20;

export interface WorkerLike {
  postMessage(m: unknown, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((e: { data: any }) => void) | null;
  onerror: ((e: any) => void) | null;
}
export interface BridgeOptions {
  /** (tests) the worker to run a command in; the default is the notebook's build beside this chunk */
  worker?: () => WorkerLike;
  /** (tests) the grace before an unresponsive worker is ended, in ms */
  graceMs?: number;
  /** (tests) whether the page is cross-origin isolated */
  isolated?: () => boolean;
  /** (tests) the first generation (generations run to 2^31-1 and never wrap) */
  firstGen?: number;
}

const utf8 = (s: string) => new TextEncoder().encode(s).length;
const ok = (code: number, stdout: string, stderr: string): CmdAnswer => ({ ok: { code, stdout, stderr } });
const words = (name: string, text: string, code: number) => ok(code, "", `${name}: ${text}\n`);

// ------------------------------------------------------------------ the host's commands (r1 §2.2, §3, §5, §6)

/** The bridge of one ShellHost: its queue, its generations, its one live worker. */
export function bridge(o: BridgeOptions = {}): Bridge & { stats(): { live: number; waiting: number; reserved: number; workers: number } } {
  const isolated = o.isolated ?? (() => (globalThis as any).crossOriginIsolated === true);
  const make = o.worker ?? (() => new Worker(new URL("../sagebrush-worker.js", import.meta.url), { type: "module", name: "sagebrush-term" }) as unknown as WorkerLike);
  const grace = o.graceMs ?? GRACE_MS;
  let gen = (o.firstGen ?? 1) - 1;
  let busy = false;
  let workers = 0;
  let reserved = 0;
  const waiting: { go: () => void; drop: () => void }[] = [];

  // the turn of the live worker: at once, or after those waiting; false if the command was stopped first.  Its stdin's
  // reservation is taken before it waits and released exactly once (started, stopped or failed)
  function acquire(port: CommandPort, bytes: number): Promise<boolean> | "full" {
    if (!busy && !waiting.length) {
      busy = true;
      return Promise.resolve(true);
    }
    if (waiting.length >= QUEUE) return "full";
    reserved += bytes;
    return new Promise((res) => {
      let done = false;
      const settle = (v: boolean) => {
        if (done) return;
        done = true;
        reserved -= bytes;
        off();
        const i = waiting.indexOf(e);
        if (i >= 0) waiting.splice(i, 1);
        res(v);
      };
      const e = { go: () => settle(true), drop: () => settle(false) };
      waiting.push(e);
      // (a Stop of this command's run cancels this entry only: another run's entries are untouched)
      const off = port.onStop(() => settle(false));
    });
  }
  function release() {
    busy = false;
    const next = waiting.shift();
    if (next) {
      busy = true;
      next.go();
    }
  }

  async function run(port: CommandPort, r: CmdRequest): Promise<CmdAnswer> {
    const name = r.name;
    if (!port.live()) return { err: { message: "this run has ended" } };
    // (the bounds again, as the page's own policy, before any copy)
    if (r.argv.length > BOUNDS.argv) return words(name, `more than ${BOUNDS.argv} arguments; the Terminal accepts up to ${BOUNDS.argv}`, 2);
    if (r.argv.reduce((n, a) => n + utf8(a), 0) > BOUNDS.argvBytes) return words(name, "the arguments are longer than the Terminal accepts (64 KiB)", 2);
    if (r.stdin.byteLength > BOUNDS.stdinBytes) return words(name, "the input is longer than the Terminal accepts (8 MiB)", 2);
    if (!isolated()) return words(name, "can't run here: it needs shared memory, which this app or page doesn't offer (it runs in the Terminal at sagebrush.space in a desktop web browser)", 126);
    if (port.principal !== "person") return words(name, "can't run yet in a shell with limited access (an agent's or a document's); it runs in a Terminal the person opens", 126);
    // (a prompt only for the person's own line at the panel: the host gives this command the panel's prompt surface
    // only then, and a bare name with the keyboard as its stdin is the one form that opens one)
    const plan = readCommand(name, r.argv, r.cwd, r.stdinRedirected, !!port.prompt && r.argv.length === 0 && !r.stdinRedirected);
    if (plan.run !== true) return ok(plan.code, plan.stdout, plan.stderr);
    const turn = acquire(port, r.stdin.byteLength);
    if (turn === "full") return words(name, `too many commands are waiting in the Terminal (${QUEUE})`, 2);
    if (!(await turn)) return { err: { message: "the command was stopped" } };
    try {
      if (!port.live()) return { err: { message: "the command was stopped" } };
      if (gen >= CAP) return words(name, "the Terminal has run too many commands; reopen it", 126);
      return await once(port, plan, r, ++gen);
    } finally {
      release();
    }
  }

  // One command in one worker, settled once.
  function once(port: CommandPort, plan: RunPlan, r: CmdRequest, g: number): Promise<CmdAnswer> {
    return new Promise((resolve) => {
      const files = fileHandler(port);
      // (a prompt: its two operations answered here, the rest are file operations as for any command)
      const surface = plan.source.kind === "prompt" ? port.prompt : null;
      const handler = surface ? promptHandler(surface) : files.handler;
      let w: WorkerLike | null = null, page: PageChannel | null = null, intr: SharedArrayBuffer | null = null;
      let timer: ReturnType<typeof setTimeout> | null = null, settled = false, ended = false;
      let allowance = 0;
      const offStop = port.onStop(() => stop());
      // (teardown before the answer: the Stop's registration and timer, the worker, its listeners, the channel, the slot)
      const settle = (a: CmdAnswer) => {
        if (settled) return;
        settled = true;
        offStop();
        surface?.bindInterrupt(null);
        surface?.end();
        if (timer) clearTimeout(timer);
        timer = null;
        end();
        files.drop();
        page = null;
        resolve(a);
      };
      function end() {
        if (ended || !w) return;
        ended = true;
        w.onmessage = w.onerror = null;
        w.terminate();
        workers--;
      }
      // (a fault: the command cancelled, the run latched (row 5); settled when what was admitted has finished, D8)
      const fault = (why: string) => {
        if (settled) return;
        stop();
        port.fault(`the Terminal's ${plan.mode} command ${why}`);
        drained().then(() => settle({ err: { message: why } }));
      };
      // (the run's queue drained: a turn after everything this command enqueued; it answers at once once latched)
      const drained = () => port.turn("", async () => true).then(() => undefined);
      function stop() {
        if (settled) return;
        page?.cancel();
        if (intr) Atomics.or(new Int32Array(intr), 0, 1);
        // (before its ready: no channel and nothing admitted, so the worker is ended at once)
        if (!w || !page) return settle({ err: { message: "the command was stopped" } });
        timer ??= setTimeout(() => {
          timer = null;
          drained().then(() => settle({ err: { message: "the command was stopped" } }));
        }, grace);
      }
      // A prompt's operations (web/term-prompt-wire.ts): `out` checked whole, charged to the run's ledger, drawn by the
      // panel and only then answered; `line` answered by what the person types.  Anything else is a file operation.
      // A malformed request is the command's fault: cancelled, latched, ended.
      function promptHandler(sf: NonNullable<typeof surface>) {
        return async (h: Header): Promise<Handled> => {
          if (h.op === "out") {
            // (its shape checked whole here, its text within one statement's bytes and the omitted line (what one
            //  flush can carry), so the body admitted is bounded; more than the run has left is the run's output_bytes
            //  limit, below, not a broken request)
            const a = outArgs(h.args, h.length, sf.bounds.inBytes + 128);
            if (!a) {
              fault("sent an output request that isn't the protocol's");
              return { error: { code: "EPROTO", message: "not the protocol's" } };
            }
            return {
              admit: async (body) => {
                const segs = decodeSegments(body, a.segs);
                if (!segs) {
                  fault("sent output that isn't the protocol's");
                  return { error: { code: "EPROTO", message: "not the protocol's" } };
                }
                const bytes = body.length - a.segs * 5;
                if (!port.live()) return { error: { code: "ECANCELED", message: "the command was stopped" } };
                // (charged as drawn; past output_bytes the run's limit is hit, latched, and the prompt stopped)
                if (!port.charge(bytes)) {
                  stop();
                  return { error: { code: "ECANCELED", message: "the output limit was reached" } };
                }
                await sf.out(segs);
                return { json: { ok: true } };
              },
            };
          }
          if (h.op === "line") {
            // (what an input may take is never more than the bounds the page gave the prompt: lineArgs)
            const a = lineArgs(h.args, h.length, sf.bounds);
            if (!a) {
              fault("sent an input request that isn't the protocol's");
              return { error: { code: "EPROTO", message: "not the protocol's" } };
            }
            return { json: await sf.line(a) };
          }
          return files.handler(h);
        };
      }
      try {
        w = make();
      } catch (err) {
        return settle({ err: { message: `its worker couldn't start: ${String((err as Error)?.message ?? err).slice(0, 200)}` } });
      }
      workers++;
      w.onerror = (e: any) => fault(`lost its worker (${String(e?.message ?? "an error").slice(0, 200)})`);
      w.onmessage = (e) => {
        const m = e.data;
        if (settled || !m || typeof m !== "object") return;
        if (m.fsSync || m.fsMore) {
          const mg = (m.fsSync ?? m.fsMore)?.gen;
          if (mg !== g || !page) return;
          page.onMessage(m).catch((err) => fault(`broke the file protocol (${String(err?.message ?? err).slice(0, 200)})`));
          return;
        }
        if (m.ready) {
          if (page) return fault("said it was ready twice");
          if (!port.live()) return stop();
          intr = m.interrupt instanceof SharedArrayBuffer ? m.interrupt : null;
          // (the prompt's Ctrl+C: the language's interrupt only (the flag), never the channel's Stop)
          if (surface) {
            const flag = intr;
            surface.bindInterrupt(flag ? () => void Atomics.or(new Int32Array(flag), 0, 1) : null);
            surface.begin(plan.mode);
          }
          page = new PageChannel(g, handler);
          allowance = Math.max(0, port.allowance());
          const stdin = new Uint8Array(r.stdin);
          const size = port.size();
          w!.postMessage(
            {
              term: {
                gen: g, plan, cwd: r.cwd, stdin,
                env: size ? { COLUMNS: size.cols, LINES: size.rows } : {},
                out: { allowance, backstop: BACKSTOP },
                sync: { control: page.control, data: page.data },
                ...(surface ? { prompt: surface.bounds } : {}),
              },
            },
            [stdin.buffer],
          );
          return;
        }
        if (m.termDone) return done(m.termDone);
        if (m.initFailed !== undefined || m.termRefused !== undefined) {
          // (before the command is sent there is no file work: the engine's refusal, 126.  After it, the end of a
          // command whose file work may be in flight: a fault, cancelled, latched and drained before it settles)
          if (page) return fault(`was refused after it started (${String(m.initFailed ?? m.termRefused).slice(0, 200)})`);
          return settle(ok(126, "", `${plan.argv0}: ${String(m.initFailed ?? m.termRefused).slice(0, 500)}\n`));
        }
        // (the runtime's own loading notices: nothing to do)
        if ("libLoading" in m || "libChunk" in m || "offlineMissing" in m || "pkgUsed" in m || "pkgsetUsed" in m) return;
        fault(`sent what a command doesn't (${Object.keys(m).slice(0, 3).join(", ").slice(0, 60)})`);
      };
      // (the engine's default limits, as the Console's interpreter starts with)
      w.postMessage({ init: { limits: null } });

      // the end (r1 §2.2 step 9): accepted only on a quiet channel and drained file work, its fields whole
      async function done(d: any) {
        if (!page || !files.quiet() || !page.idle()) return fault("ended while one of its file requests was still being answered");
        if (d?.gen !== g) return fault("ended with another generation");
        const ints = (x: unknown) => Number.isSafeInteger(x) && (x as number) >= 0;
        const c = d.output;
        const cap = Math.min(allowance, BACKSTOP);
        if (!ints(d.code) || d.code > 255 || typeof d.stdout !== "string" || typeof d.stderr !== "string" || !c || !ints(c.producedBytes) || !ints(c.deliveredBytes) || typeof c.exceeded !== "boolean" || typeof c.truncated !== "boolean") return fault("ended with a malformed result");
        // (N1: what comes back is within the run's allowance and the backstop, and its count holds)
        const bytes = utf8(d.stdout) + utf8(d.stderr);
        if (bytes > cap || c.deliveredBytes !== bytes || c.producedBytes < bytes || c.exceeded !== c.producedBytes > allowance || c.truncated !== (!c.exceeded && c.producedBytes > cap)) return fault("ended with an output count that doesn't hold");
        await drained();
        if (settled) return;
        if (!port.live()) return settle({ err: { message: "the command was stopped" } });
        if (c.exceeded) port.limitHit("output_bytes");
        settle(ok(c.truncated ? 126 : d.code, d.stdout, d.stderr));
      }
    });
  }

  return {
    run,
    stats: () => ({ live: busy ? 1 : 0, waiting: waiting.length, reserved, workers }),
  };
}
