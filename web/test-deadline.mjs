// ci: none (shared browser/page test deadlines; not shipped)
import { spawn } from "node:child_process";

export const WAIT_MS = 30_000;

export class TestTimeout extends Error {
  constructor(helper, what, elapsed) {
    super(`${helper}(${String(what).replace(/[\r\n]/g, " ").slice(0, 240)}) timed out after ${(elapsed / 1000).toFixed(3)} s`);
    this.name = "TestTimeout";
  }
}

// Keep the timer referenced: a hung promise must fail, not silently exit.
// The operation receives a signal so polling/fetching can stop after expiry.
export async function deadline(helper, what, operation, ms = WAIT_MS) {
  if (!Number.isFinite(ms) || ms <= 0) throw new Error(`${helper}: timeout must be finite and positive`);
  const start = performance.now(), abort = new AbortController();
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(() => operation(abort.signal)),
      new Promise((_, reject) => { timer = setTimeout(() => {
        const error = new TestTimeout(helper, what, performance.now() - start);
        abort.abort(error);
        reject(error);
      }, ms); }),
    ]);
  } finally { clearTimeout(timer); }
}

// The deadline bounds each asynchronous probe too, not just the spaces between
// probes. Supply the remaining budget to CDP calls so their slots are released.
export function waitFor(helper, what, probe, ms = WAIT_MS) {
  const start = performance.now();
  return deadline(helper, what, async (signal) => {
    while (!signal.aborted) {
      let value;
      try { value = await probe(Math.max(1, Math.ceil(ms - (performance.now() - start))), signal); }
      catch (error) { if (signal.aborted) throw signal.reason; if (error instanceof TestTimeout) throw error; }
      if (signal.aborted) throw signal.reason;
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, Math.min(50, Math.max(1, ms - (performance.now() - start)))));
    }
    throw signal.reason;
  }, ms);
}

// A child run to its end without blocking the event loop (execFileSync blocks it): a suite's watchdog timer can then fire
// while a build hangs or runs long, not only once it has finished (#5715). Stdio is inherited unless options say
// otherwise. The promise resolves with the child's stdout (when piped; "" otherwise) once it exits 0, and rejects
// naming the command and its exit code or signal, or the launch error (one spawn throws at once too, as a rejection).
// The child leads a process group of its own (detached), so `kill()` (SIGKILL to that group, by the child's PID) stops
// what it started too, a compiler a package build runs, not just the child; this is done as well if the suite exits
// (process.exit) while the child runs, and on SIGINT, SIGTERM or SIGHUP to the suite: the group is outside the
// terminal's foreground group, so Ctrl-C reaches only the suite, which kills the group and then dies of the same signal
// as before (unless the suite has its own handler for it). Its `child` is the ChildProcess, undefined if it couldn't be
// launched.
export function runChild(command, args = [], options = {}) {
  const what = [command, ...args].join(" ").replace(/[\r\n]/g, " ").slice(0, 240);
  let child;
  try { child = spawn(command, args, { stdio: "inherit", detached: process.platform !== "win32", ...options }); }
  catch (e) { return Object.assign(Promise.reject(new Error(`${what}: ${e?.message ?? e}`)), { child, kill() {} }); }
  let stdout = "", running = true;
  const kill = () => {
    if (!running) return;
    try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
  };
  const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"];
  const onSignal = (sig) => {
    kill(); unhook();
    if (process.listenerCount(sig) === 0) process.kill(process.pid, sig);
  };
  const unhook = () => { process.off("exit", kill); for (const sig of SIGNALS) process.off(sig, onSignal); };
  process.once("exit", kill);
  for (const sig of SIGNALS) process.on(sig, onSignal);
  child.stdout?.setEncoding("utf8").on("data", (d) => { stdout += d; });
  const done = new Promise((resolve, reject) => {
    const end = () => { running = false; unhook(); };
    child.once("error", (e) => { end(); reject(new Error(`${what}: ${e?.message ?? e}`)); });
    child.once("close", (code, signal) => { end(); code === 0 ? resolve(stdout) : reject(new Error(`${what} exited with ${signal ? `signal ${signal}` : `code ${code}`}`)); });
  });
  return Object.assign(done, { child, kill });
}
