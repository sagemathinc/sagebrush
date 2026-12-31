// The Worker that runs a session's Python (`sagebrush notebook`'s, a local gateway's, the Jupyter kernel's, a board's or
// a paper's run) behind a port: in this process, or in one of its own.
import { Worker } from "worker_threads";
import { fork, type ChildProcess } from "child_process";
import { INTR_CTRL_C, requestCtrlC } from "./runtime/interrupt";
import { ENGINE_TAKEN } from "./runtime/engine";
import { sessionLimits, setSessionLimits } from "./limits";

// ---- the session Worker, behind a port (tests inject a scripted one that speaks the same messages)

/** One Worker: post the session protocol's messages, interrupt runs up to an id, terminate. */
export interface WorkerHandle {
  post(m: any): void;
  /** Ctrl-C; with `upTo`, the runs up to that id skipped too. */
  interrupt(upTo?: number): void;
  /** A Ctrl-C that nothing took is taken back, before what is posted next. */
  clearInterrupt(): void;
  /** Ended by its owner: its exit isn't reported. */
  terminate(): void;
}
/** What a Worker starts with (its workerData, the limits aside). */
export type WorkerStart = Record<string, unknown>;
export interface PortOptions {
  /** the file it runs: the CLI's own (tests pass dist/src/cli.js) */
  entry?: string;
  /** its stdout dropped and its stderr given here, instead of this process's own */
  stderr?: (text: string) => void;
}
/** Starts Workers: each reports its messages and its exit (code, or the error) through the callbacks. */
export interface SessionPort {
  start(onMessage: (m: any) => void, onExit: (why: string) => void): WorkerHandle;
}

/** The production port: the Worker `sagebrush notebook` runs (src/notebook.ts notebookWorker), in `dir`.  (`entry` is
 * the CLI's own, as notebook.ts resolves it; tests pass dist/src/cli.js, and `observe` to see each Worker's events.
 * The CLI passes neither: cases v3 L41w.) */
export function workerPort(dir: string, entry?: string, observe?: (w: Worker) => void): SessionPort {
  return threadPort({ sagebrushNotebook: { dir } }, { entry }, observe);
}

// Bun ends a Worker only between two steps of its program: one inside a match that has no end stays, and this process
// would never end by itself. How many are still on their way out (one count for every bundle in this process).
const LEAVING = "__SAGEBRUSH_WORKERS_LEAVING__", g = globalThis as any;
function leaves(over: Promise<unknown>): void {
  if (!process.versions.bun) return void over;
  g[LEAVING] = (g[LEAVING] ?? 0) + 1;
  void over.finally(() => g[LEAVING]--);
}
/** A command is done: this process ends, whatever a Worker it has given up does. */
export function commandDone(): void {
  if (g[LEAVING] > 0) process.stdout.write("", () => process.stderr.write("", () => process.exit()));
}

/** A Worker of this process, started with `data`. */
export function threadPort(data: WorkerStart, o: PortOptions = {}, observe?: (w: Worker) => void): SessionPort {
  const { entry = require.main?.filename ?? process.argv[1] } = o;
  return {
    start(onMessage, onExit) {
      const quiet = o.stderr !== undefined;
      const worker = new Worker(entry, { workerData: { ...data, sagebrushLimits: sessionLimits() }, stdout: quiet, stderr: quiet });
      // (its stdout and stderr: none under Bun, whose Worker has no `stdout: true`)
      if (quiet) {
        worker.stdout?.resume();
        worker.stderr?.on("data", (b) => o.stderr!(String(b)));
      }
      observe?.(worker);
      let intr: Int32Array | null = null;
      let gone = false;
      worker.on("message", (m: any) => {
        // (its interrupt words, which stay on this side: the Jupyter kernel's Worker calls them `interrupt`)
        if (m?.$intr) { intr = new Int32Array(m.$intr); delete m.$intr; }
        else if (m?.ready && m.interrupt instanceof SharedArrayBuffer) { intr = new Int32Array(m.interrupt); delete m.interrupt; }
        onMessage(m);
      });
      const exit = (why: string) => { if (!gone) { gone = true; onExit(why); } };
      worker.on("error", (e: any) => exit(`error: ${String(e?.message ?? e).slice(0, 200)}`));
      worker.on("exit", (code) => exit(`exit ${code}`));
      return {
        post: (m) => worker.postMessage(m),
        // (bit 0 set, and a time.sleep waiting on the word woken: requestCtrlC)
        interrupt: (upTo) => { if (intr) { if (upTo !== undefined) Atomics.store(intr, 1, upTo); requestCtrlC(intr); } },
        clearInterrupt: () => { if (intr) Atomics.and(intr, 0, ~INTR_CTRL_C); },
        // (and a Stop: a thread inside a native call ends only when that returns, and this process with it. After the
        //  end was asked for, so that nothing of the program runs when the Stop wakes it: an `except` that writes a
        //  file would be cut off in it)
        terminate: () => { gone = true; const over = worker.terminate(); if (intr) requestCtrlC(intr); leaves(over); },
      };
    },
  };
}

/** The port for a native session (design N1 r3: one native engine session per OS process, its claim never reset):
 * each Worker in a process of its own, this CLI as a session host (sessionHost below), so the Worker a Stop's
 * fallback, a restart or a takeover starts claims a new process instead of finding this one's claim taken.  The same
 * messages both ways (structured clones, the Worker's interrupt words kept in the child); terminate ends the child.
 * (`observe` sees each child, as workerPort's sees each Worker.) */
export function processPort(dir: string, entry?: string, observe?: (c: ChildProcess) => void): SessionPort {
  return childPort({ sagebrushNotebook: { dir } }, { entry }, observe);
}

/** A Worker started with `data` in a process of its own. */
export function childPort(data: WorkerStart, o: PortOptions = {}, observe?: (c: ChildProcess) => void): SessionPort {
  const { entry = require.main?.filename ?? process.argv[1] } = o;
  return {
    start(onMessage, onExit) {
      // (no SAGEBRUSH_LIMITS: the session limits are the first message, already read and selected here; the child
      //  reads no limits file of its own, which could differ from, or no longer be, the one this gateway read)
      const env: NodeJS.ProcessEnv = { ...process.env, SAGEBRUSH_SESSION_HOST: "1" };
      delete env.SAGEBRUSH_LIMITS;
      // (the program built with Bun starts itself again for this setting, which would lose the channel: given here)
      if ((globalThis as any).__SAGEBRUSH_PARTS__) env.BUN_JSC_useTailCalls = "0";
      const child = fork(entry, [], { env, serialization: "advanced", stdio: ["ignore", o.stderr ? "ignore" : "inherit", o.stderr ? "pipe" : "inherit", "ipc"] });
      if (o.stderr) child.stderr?.on("data", (b) => o.stderr!(String(b)));
      observe?.(child);
      // (first, what the Worker starts with, and the limits one of this process would have started with)
      child.send({ $limits: sessionLimits(), $data: data });
      let gone = false;
      const exit = (why: string) => { if (!gone) { gone = true; onExit(why); } };
      child.on("message", (m: any) => {
        if (m && typeof m === "object" && typeof m.$exit === "string") return exit(m.$exit.slice(0, 200));
        if (!gone) onMessage(m);
      });
      child.on("error", (e: any) => exit(`error: ${String(e?.message ?? e).slice(0, 200)}`));
      child.on("exit", (code, signal) => exit(`exit ${code ?? signal}`));
      const send = (m: any) => { if (!gone && child.connected) child.send(m); };
      return {
        post: (m) => send(m),
        interrupt: (upTo) => send({ $interrupt: upTo ?? null }),
        clearInterrupt: () => send({ $clear: true }),
        terminate: () => { gone = true; child.kill("SIGKILL"); },
      };
    },
  };
}

/** A session host (childPort's child: this CLI with SAGEBRUSH_SESSION_HOST set): one
 * Worker as threadPort starts it, its messages relayed to the parent and the parent's to it, a {$interrupt} applied to
 * the Worker's interrupt words here; the Worker's exit is the host's, and so is the parent going away. */
export function sessionHost(): void {
  // (a Ctrl-C at the terminal, or Jupyter's to the kernel's group, reaches this process too: the parent's to answer)
  process.on("SIGINT", () => {});
  const send = (m: any, done?: () => void) => { if (process.connected) process.send!(m, undefined, {}, done); else done?.(); };
  let h: WorkerHandle | null = null;
  process.on("message", (m: any) => {
    // (the parent's first message is its session limits (processPort): the Worker starts only then, with exactly
    //  those; anything else first is refused by ending this host)
    if (h === null) {
      if (!m || typeof m !== "object" || !("$limits" in m)) return void send({ $exit: "error: no session limits" }, () => process.exit(1));
      const lim = m.$limits;
      if (lim !== null && !(lim && typeof lim === "object" && typeof lim.text === "string" && (lim.name === null || typeof lim.name === "string"))) {
        return void send({ $exit: "error: malformed session limits" }, () => process.exit(1));
      }
      setSessionLimits(lim === null ? null : { text: lim.text, name: lim.name });
      if (!m.$data || typeof m.$data !== "object") return void send({ $exit: "error: nothing to start" }, () => process.exit(1));
      h = threadPort(m.$data).start(
        (w) => send(w),
        (why) => send({ $exit: why }, () => process.exit(0)),
      );
      return;
    }
    if (m && typeof m === "object" && "$interrupt" in m) h.interrupt(m.$interrupt ?? undefined);
    else if (m && typeof m === "object" && m.$clear === true) h.clearInterrupt();
    else h.post(m);
  });
  // (at once, whatever its Worker does: process.exit would wait for a native call to return, for hours perhaps, with
  //  nobody left to stop it)
  process.on("disconnect", () => process.kill(process.pid, "SIGKILL"));
}

/** Whether this process's sessions run on the native engine, and so each in a process of its own: always, unless
 * WebAssembly is asked for. */
export const nativeSessions = (env: NodeJS.ProcessEnv = process.env): boolean => env.SAGEBRUSH_ENGINE !== "wasm";

let given = false;
/** The port for the one session a command has (the Jupyter kernel's, a board's or a paper's run): in this process, but
 * on the native engine only once, since its engine is one session's for as long as it lives: one started after it
 * (a kernel's after a Stop that nothing answered), or beside this thread's own, has a process of its own. */
export function commandPort(data: WorkerStart, o: PortOptions = {}): SessionPort {
  if (!nativeSessions()) return threadPort(data, o);
  if (given || (globalThis as any)[ENGINE_TAKEN]) return childPort(data, o);
  given = true;
  return threadPort(data, o);
}
