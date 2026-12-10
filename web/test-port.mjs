// ci: none (imported by other suites, not one itself: web/agents/a14-cases.mjs, web/agents/test-agents-artifacts.mjs)
// @ts-check
// Ports for the browser tests, so that any number of test runs can share a
// machine (the shared test VM runs several CI runs at once): a test's
// Chrome is started with --remote-debugging-port=0, or CDP_PORT when it is
// set, and devtoolsPort() reads the port Chrome chose from its profile's
// DevToolsActivePort file; a server a test starts listens where freePort()
// says (port 0: the system's choice), or on port 0 itself; web/serve.py, on
// port 0, says the port it took once it is listening, and startServe() waits
// for that (no port chosen here that something else can take first).
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { deadline } from "./test-deadline.mjs";

/** How much of a Chrome's stderr devtoolsPort keeps (its last bytes), and how many profile entries a timeout names. */
export const CHROME_STDERR_TAIL = 2048, PROFILE_LIST_MAX = 12;
export const CHROME_START_MS = 60_000;

/** Launch Chrome with one retry after a failed port announcement. Each attempt
 * has its own deadline; a failed child must exit before the next attempt.
 * `profile` is one directory, reused (its stale DevToolsActivePort removed), or
 * a function giving a fresh directory for each attempt (attempt => dir), so a
 * retry never starts in a profile a hung Chrome may still hold; launch(dir,
 * attempt) is given that attempt's directory. `kill(child)` is called for every
 * failed attempt, before the next one starts, whether its process is still
 * running or has already exited (a launcher that exits early can leave helpers
 * behind); it may return a promise, which is awaited. Default: SIGKILL to that
 * child alone, a no-op once it has exited; a caller that spawned it detached can
 * kill its own process group, by the recorded PID, leader alive or not. The
 * final error carries both attempts' reasons, each with its stderr tail; a
 * second attempt that can't be set up (its profile or launch throws) keeps the
 * first attempt's reason beside its own error. `ms` is each attempt's wait, or
 * a function giving it (attempt => ms, asked when that attempt starts, so a
 * caller with a deadline gives the retry what is left of it). `failed(message)`,
 * if given, is told the final error's message (both attempts' reasons) as soon
 * as the second attempt fails, BEFORE its kill and the wait for its exit: a
 * caller can report why at once, whatever the cleanup then takes.
 * With `page: true`, an attempt also waits (DEVTOOLS_PAGE_MS) for Chrome's first page target, given back as `page`:
 * a Chrome that says its port and then exits, or never shows a page, fails that attempt and is retried (#3576).
 * The caller owns the successful child, its profile and their eventual cleanup.
 * @param {string | ((attempt: number) => string)} profile
 * @param {(profile: string, attempt: number) => import("node:child_process").ChildProcess} launch
 * @param {number | ((attempt: number) => number)} [ms]
 * @param {{ kill?: (child: import("node:child_process").ChildProcess) => (void | Promise<unknown>), failed?: (message: string) => void, page?: boolean }} [options] */
export async function startChrome(profile, launch, ms = CHROME_START_MS, { kill = (c) => { c.kill("SIGKILL"); }, failed, page = false } = {}) {
  /** @type {string[]} */
  const reasons = [];
  /** @param {string} last */
  const both = (last) => `Chrome startup failed after 2 attempts: ${last} (attempt 1: ${reasons[0]})`;
  for (let attempt = 1; attempt <= 2; attempt++) {
    let dir, child;
    try {
      dir = typeof profile === "function" ? profile(attempt) : profile;
      // Never accept an announcement left by a previous process.
      rmSync(join(dir, "DevToolsActivePort"), { force: true });
      child = launch(dir, attempt);
    } catch (error) {
      // (a retry that can't be set up, e.g. its fresh profile can't be made: the first attempt's reason is kept with it)
      if (attempt === 1) throw error;
      throw new Error(both(`attempt 2 could not be set up: ${/** @type {Error} */ (error)?.message ?? error}`), { cause: error });
    }
    try {
      const port = await devtoolsPort(dir, typeof ms === "function" ? ms(attempt) : ms, { child });
      return { child, port, profile: dir, page: page ? await devtoolsPage(port, DEVTOOLS_PAGE_MS, { child }) : undefined };
    } catch (error) {
      let reason = /** @type {Error} */ (error).message;
      const running = Boolean(child.pid) && child.exitCode === null && child.signalCode === null;
      if (running) reason += `; pid ${child.pid} still running at the deadline, killed`;
      const exited = running ? new Promise((resolve) => child.once("exit", resolve)) : null;
      // (the last attempt's why, both attempts', goes out before its cleanup: a slow kill never delays or loses it)
      if (attempt === 2 && failed) try { failed(both(reason)); } catch {}
      // (always, before the next attempt: a launcher that exited early may have left helpers in its process group)
      try { await kill(child); } catch (e) { reason += `; its kill failed: ${/** @type {Error} */ (e)?.message ?? e}`; }
      if (exited) {
        let timer;
        try {
          await Promise.race([exited, new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`Chrome did not exit after failed startup: ${reason}${reasons.length ? ` (attempt 1: ${reasons[0]})` : ""}`)), 5000);
          })]);
        } finally { clearTimeout(timer); }
      }
      reasons.push(reason);
      // (the last attempt's reason first, then the first's: a reader that keeps only a prefix still sees why)
      if (attempt === 2) throw new Error(both(reasons[1]), { cause: error });
      console.error(`Chrome startup attempt 1 failed; retrying once: ${reason}`);
    }
  }
  throw new Error("Chrome startup attempts exhausted");
}

/** The DevTools port of a Chrome started with --remote-debugging-port=0 and
 * --user-data-dir=profile, once it is listening (within `ms`).  A timeout lists
 * the profile: none or an empty one is a Chrome that never started, a populated
 * one a Chrome slow to say its port (the Chrome-start reds of Nov 3).  Given its
 * process, { child } (spawned with stderr piped), a Chrome that exits or can't
 * start fails at once instead of after `ms`, and either failure carries the last
 * CHROME_STDERR_TAIL bytes of its stderr.
 * @param {string} profile
 * @param {number} [ms]
 * @param {{ child?: import("node:child_process").ChildProcess }} [options] */
export async function devtoolsPort(profile, ms = CHROME_START_MS, { child } = {}) {
  const watch = child ? watchChrome(child) : null;
  const t = Date.now();
  for (;;) {
    try {
      // (only a complete first line: Chrome writes "<port>\n<path>\n", and a partial write can show "4" of "43210")
      const text = readFileSync(join(profile, "DevToolsActivePort"), "utf8"), nl = text.indexOf("\n");
      const port = nl > 0 ? Number(text.slice(0, nl)) : NaN;
      if (port > 0) return port;
    } catch {}
    if (watch?.error) throw new Error(`Chrome couldn't start (${watch.error.code ?? watch.error.message}) (${profile}: ${listProfile(profile)})${stderrText(watch)}`);
    if (child && (child.exitCode !== null || child.signalCode !== null)) {
      // (its last stderr can arrive after the exit: wait for the pipe to close, a second at most)
      await Promise.race([watch.closed, new Promise((r) => setTimeout(r, 1000))]);
      throw new Error(`Chrome exited (${child.exitCode ?? child.signalCode}) before saying its DevTools port (${profile}: ${listProfile(profile)})${stderrText(watch)}`);
    }
    if (Date.now() - t > ms) throw new Error(`devtoolsPort(Chrome DevTools port) timed out after ${(Date.now() - t) / 1000} s; Chrome did not say its DevTools port within ${ms / 1000} s (${profile}: ${listProfile(profile)})${stderrText(watch)}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** How long devtoolsPage waits for a page target by default. */
export const DEVTOOLS_PAGE_MS = 10_000;
/** Chrome's first page target (from http://127.0.0.1:port/json), asked again every 100 ms until one is there,
 * within `ms`.  Chrome writes DevToolsActivePort before its DevTools listener takes connections, so the first
 * ask can be refused (ECONNREFUSED) or answered before the page exists (#3576).  Each ask may take what is left
 * of `ms` (a slow but valid answer is waited for), and none outlives it.  Given its process, { child }, a Chrome
 * that exits fails at once, with the tail of its stderr; a timeout says the last reason.
 * @param {number} port
 * @param {number} [ms]
 * @param {{ child?: import("node:child_process").ChildProcess }} [options] */
export async function devtoolsPage(port, ms = DEVTOOLS_PAGE_MS, { child } = {}) {
  const watch = child ? watchChrome(child) : null;
  const end = Date.now() + ms;
  let last = "no answer";
  for (;;) {
    if (watch?.error) throw new Error(`devtoolsPage: Chrome couldn't start (${watch.error.code ?? watch.error.message})${stderrText(watch)}`);
    if (child && (child.exitCode !== null || child.signalCode !== null)) {
      await Promise.race([watch?.closed, new Promise((r) => setTimeout(r, 1000))]);
      throw new Error(`devtoolsPage: Chrome exited (${child.exitCode ?? child.signalCode}) after saying its DevTools port ${port}, before showing a page${stderrText(watch)}`);
    }
    const left = end - Date.now();
    if (left <= 0) throw new Error(`devtoolsPage: Chrome's DevTools on port ${port} showed no page within ${ms / 1000} s (last: ${last})`);
    try {
      const page = (await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(left) })).json()).find((/** @type {{ type: string }} */ t) => t.type === "page");
      if (page) return page;
      last = "no page target yet";
    } catch (e) {
      // (Node's fetch says only "fetch failed": the code, e.g. ECONNREFUSED, is on its cause)
      const err = /** @type {Error & { cause?: { code?: string } }} */ (e), code = err?.cause?.code;
      last = String(err?.message ?? e) + (code && !String(err?.message).includes(code) ? ` (${code})` : "");
    }
    await new Promise((r) => setTimeout(r, Math.max(0, Math.min(100, end - Date.now()))));
  }
}

// (one watcher a process, kept for its life: its stderr is drained into the tail, so a chatty Chrome never blocks on
// a full pipe, and a spawn error is held rather than thrown unhandled)
/** @typedef {{ tail: Buffer, error: (NodeJS.ErrnoException | null), closed: Promise<unknown> }} ChromeWatch */
/** @type {WeakMap<import("node:child_process").ChildProcess, ChromeWatch>} */
const watched = new WeakMap();
/** @param {import("node:child_process").ChildProcess} child
 * @returns {ChromeWatch} */
function watchChrome(child) {
  const w = watched.get(child);
  if (w) return w;
  /** @type {ChromeWatch} */
  const keep = { tail: Buffer.alloc(0), error: null, closed: Promise.resolve() };
  const stderr = child.stderr;
  if (stderr) keep.closed = new Promise((r) => stderr.once("close", r));
  stderr?.on("data", (d) => {
    const all = Buffer.concat([keep.tail, Buffer.isBuffer(d) ? d : Buffer.from(String(d))]);
    keep.tail = all.subarray(Math.max(0, all.length - CHROME_STDERR_TAIL));
  });
  child.on("error", (e) => { keep.error = e; });
  watched.set(child, keep);
  return keep;
}

/** @param {ChromeWatch | null} watch */
function stderrText(watch) {
  if (!watch) return "";
  const text = watch.tail.toString("utf8").trim();
  return text ? `; its stderr ends: ${text}` : "; its stderr is empty";
}

/** @param {string} profile */
function listProfile(profile) {
  let names;
  try {
    names = readdirSync(profile).sort();
  } catch (e) {
    return `no profile directory (${/** @type {NodeJS.ErrnoException} */ (e).code ?? e})`;
  }
  if (names.length === 0) return "the profile is empty";
  const shown = names.slice(0, PROFILE_LIST_MAX).join(", ");
  return `${names.length} profile entries: ${shown}${names.length > PROFILE_LIST_MAX ? ", ..." : ""}`;
}

/** A port free now (the system's choice), for a server that must be told one. */
export function freePort() {
  const s = createServer();
  return deadline("freePort", "local TCP listener", () => new Promise((resolve, reject) => {
    s.on("error", reject);
    // (listening on a TCP host, address() is an AddressInfo, never the pipe name string)
    s.listen(0, "127.0.0.1", () => { const { port } = /** @type {import("node:net").AddressInfo} */ (s.address()); s.close(() => resolve(port)); });
  })).finally(() => { if (s.listening) s.close(); });
}

/** How long startServe waits for the port line, and the most it reads before it. */
export const SERVE_MS = 30_000, SERVE_OUT_MAX = 4096;
/** Start serve.py (spawnChild() spawns it with port 0) and learn its port: the one line it prints once it is
 * listening. Fails in words if it exits, can't start, says anything else, writes more than SERVE_OUT_MAX bytes
 * before that line (counted in bytes, before anything is kept), or is silent for `ms`; on every failure the child
 * is killed. Its listeners go once settled, and the rest
 * of its stdout is drained; stderr keeps only a 2,000-character tail (PR #103 review: LIMIT-PWA103-1/LIFE-PWA103-2). */
export function startServe(spawnChild, ms = SERVE_MS) {
  const started = Date.now();
  const child = spawnChild();
  let err = "";
  child.stderr?.on("data", (d) => { err = (err + d).slice(-2000); });
  const port = new Promise((resolve, reject) => {
    const kept = [];
    let bytes = 0;
    const settle = (f, v) => {
      clearTimeout(timer);
      child.stdout?.off("data", onData);
      child.off("exit", onExit);
      child.off("error", onError);
      child.stdout?.resume();
      f(v);
    };
    const fail = (why) => { try { child.kill("SIGKILL"); } catch {} settle(reject, new Error(why + (err ? " (stderr: " + err.slice(-500) + ")" : ""))); };
    // (the cap is in bytes and comes first: a chunk that would take what is kept past SERVE_OUT_MAX is refused before
    // it is kept or parsed, whether or not it holds a newline; PR #103 review, LIMIT-PWA103-1)
    const onData = (d) => {
      const chunk = Buffer.isBuffer(d) ? d : Buffer.from(String(d));
      if (bytes + chunk.length > SERVE_OUT_MAX) return fail(`serve.py wrote more than ${SERVE_OUT_MAX} bytes before its port line`);
      bytes += chunk.length;
      kept.push(chunk);
      const out = Buffer.concat(kept);
      const nl = out.indexOf(0x0a);
      if (nl < 0) return;
      const line = out.subarray(0, nl).toString("utf8").trim();
      if (/^\d{1,5}$/.test(line) && +line > 0 && +line < 65536) settle(resolve, Number(line));
      else fail("serve.py said something other than its port: " + JSON.stringify(line.slice(0, 80)));
    };
    const onExit = (code, signal) => fail(`serve.py exited before listening (${code ?? signal})`);
    const onError = (e) => fail(`serve.py couldn't start (${e?.code ?? e})`);
    const timer = setTimeout(() => fail(`startServe(serve.py port line) timed out after ${(Date.now() - started) / 1000} s; serve.py didn't say its port within ${ms / 1000} s`), ms);
    child.stdout.on("data", onData);
    child.on("exit", onExit);
    child.on("error", onError);
  });
  return { child, port };
}
