// ci: none (imported by other suites, not one itself: web/agents/a14-cases.mjs, web/agents/test-artifacts-kit.mjs)
// @ts-check
// Ports for the browser tests, so that any number of test runs can share a
// machine (the shared test VM runs several CI runs at once): a test's
// Chrome is started with --remote-debugging-port=0, or CDP_PORT when it is
// set, and devtoolsPort() reads the port Chrome chose from its profile's
// DevToolsActivePort file; a server a test starts listens where freePort()
// says (port 0: the system's choice), or on port 0 itself; web/serve.py, on
// port 0, says the port it took once it is listening, and startServe() waits
// for that (no port chosen here that something else can take first).
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { constants, tmpdir } from "node:os";
import { join } from "node:path";
import { deadline } from "./test-deadline.mjs";

/** How much of a Chrome's stderr devtoolsPort keeps (its last bytes), and how many profile entries a timeout names. */
export const CHROME_STDERR_TAIL = 2048, PROFILE_LIST_MAX = 12;
export const CHROME_START_MS = 60_000;

// ---- a Chrome that ends with its test.  A test killed by a signal (a harness timeout's SIGTERM, Ctrl-C) runs no
// `finally`, and its Chrome, re-parented to init, keeps its memory and its profile for good.  launchChrome() ends every
// Chrome it started on each way out: close(), a normal exit, and SIGTERM, SIGINT or SIGHUP (then exit 128 + the
// signal's number).  Chrome stays in the test's process group (not detached), so a supervisor's SIGKILL to that group,
// which no handler sees, still reaches it.  Ending one kills its whole process tree (its renderers and helpers, read
// from /proc where there is one) and waits, 5 s at most, until those processes are gone before the profile is removed:
// a renderer outliving the main process for a moment writes there still.
/** @type {Set<{ chrome: import("node:child_process").ChildProcess, profile: string }>} */
const liveChromes = new Set();
/** @param {{ chrome: import("node:child_process").ChildProcess, profile: string }} entry */
function endChrome(entry) {
  const { pid } = entry.chrome;
  const tree = pid ? [pid, ...descendants(pid)] : [];
  for (const p of tree) try { process.kill(p, "SIGKILL"); } catch {}
  try { entry.chrome.kill("SIGKILL"); } catch {}
  return tree;
}
/** Every descendant of `pid` (Linux /proc; none where it can't be read).
 * @param {number} pid */
export function descendants(pid) {
  /** @type {Map<number, number[]>} */
  const children = new Map();
  try {
    for (const d of readdirSync("/proc")) {
      if (!/^\d+$/.test(d)) continue;
      try {
        const stat = readFileSync(`/proc/${d}/stat`, "utf8");
        const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
        const list = children.get(ppid) ?? [];
        list.push(Number(d));
        children.set(ppid, list);
      } catch {}
    }
  } catch { return []; }
  const out = [], queue = [pid];
  while (queue.length) for (const c of children.get(/** @type {number} */ (queue.pop())) ?? []) { out.push(c); queue.push(c); }
  return out;
}
/** Whether `pid` still runs (a zombie, dead but not yet reaped, doesn't).
 * @param {number} pid */
function running(pid) {
  try { process.kill(pid, 0); } catch { return false; }
  try { return !/^\S+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { return true; }
}
/** Wait, synchronously (an exit handler can't await), until none of `pids` runs, `ms` at most.
 * @param {number[]} pids @param {number} ms */
function waitGone(pids, ms) {
  const cell = new Int32Array(new SharedArrayBuffer(4));
  for (const end = Date.now() + ms; pids.some(running) && Date.now() < end; ) Atomics.wait(cell, 0, 0, 20);
}
/** @param {{ profile: string }} entry */
const removeProfile = (entry) => { try { rmSync(entry.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {} };
let reaping = false;
function reapOnExit() {
  if (reaping) return;
  reaping = true;
  const endAll = () => {
    const entries = [...liveChromes];
    waitGone(entries.flatMap(endChrome), 5000);
    for (const entry of entries) { removeProfile(entry); liveChromes.delete(entry); }
  };
  process.once("exit", endAll);
  // (kept installed, and a repeat ignored, while the first one cleans up: a listener removed by once() would hand a
  //  second signal (timeout(1) sends TERM to the test and then to its group) back to the default action, killing the
  //  test mid-cleanup with Chrome and its profile left behind)
  let ending = false;
  for (const sig of /** @type {const} */ (["SIGTERM", "SIGINT", "SIGHUP"])) process.on(sig, () => {
    if (ending) return;
    ending = true;
    endAll();
    process.exit(128 + constants.signals[sig]);
  });
}

/** Start Chrome ($CHROME, else chromium) with `args` in a fresh profile, a directory named `prefix`... under
 * os.tmpdir(), ended on every way out (above), a test that simply ends included.  close() kills its process tree, waits for it to be gone (5 s at most:
 * it writes to its profile until then), and removes the profile, rejecting if that fails; calling it again gives the
 * same promise.
 * A Chrome stays on the exit list until its profile is gone, so a test that exits (or is signalled) before close() has
 * finished, or whose close() failed, still has it ended and removed at exit.
 * @param {string} prefix
 * @param {string[]} args (Chrome's switches and its first URL, without --user-data-dir)
 * @param {{ stdio?: import("node:child_process").StdioOptions }} [options]
 * @returns {{ chrome: import("node:child_process").ChildProcess, profile: string, close: () => Promise<void> }} */
export function launchChrome(prefix, args, { stdio = "ignore" } = {}) {
  reapOnExit();
  const profile = mkdtempSync(join(tmpdir(), prefix));
  /** @type {import("node:child_process").ChildProcess} */
  let chrome;
  try {
    chrome = spawn(process.env.CHROME ?? "chromium", [`--user-data-dir=${profile}`, ...args], { stdio });
  } catch (error) {
    removeProfile({ profile });
    throw error;
  }
  // (unreferenced, it and its pipes: a test that simply ends, with no close() or process.exit(), isn't kept running by
  //  its Chrome, so it reaches the exit hook, which ends Chrome; the test's own waits keep it running until then)
  chrome.unref();
  for (const s of [chrome.stdin, chrome.stdout, chrome.stderr]) /** @type {{ unref?: () => void } | null} */ (s)?.unref?.();
  const entry = { chrome, profile };
  liveChromes.add(entry);
  /** @type {Promise<void> | null} */
  let closed = null;
  const close = () => (closed ??= (async () => {
    const tree = endChrome(entry);
    for (const end = Date.now() + 5000; tree.some(running) && Date.now() < end; ) await new Promise((r) => setTimeout(r, 20));
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    liveChromes.delete(entry);
  })());
  return { chrome, profile, close };
}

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
 * The caller owns the successful child, its profile and their eventual cleanup.
 * @param {string | ((attempt: number) => string)} profile
 * @param {(profile: string, attempt: number) => import("node:child_process").ChildProcess} launch
 * @param {number | ((attempt: number) => number)} [ms]
 * @param {{ kill?: (child: import("node:child_process").ChildProcess) => (void | Promise<unknown>), failed?: (message: string) => void }} [options] */
export async function startChrome(profile, launch, ms = CHROME_START_MS, { kill = (c) => { c.kill("SIGKILL"); }, failed } = {}) {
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
      return { child, port, profile: dir };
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
      // (only a complete first line: Chrome may be writing the file, and "12" of "12345" is a port too)
      const line = /^(\d{1,5})\r?\n/.exec(readFileSync(join(profile, "DevToolsActivePort"), "utf8"));
      const port = line ? Number(line[1]) : 0;
      if (port > 0 && port < 65536) return port;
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

/** Chrome's DevTools targets (/json) on `port`, asked again until it answers with a page target or `ms` passes: the
 * port file can be there before the listener takes connections, so a first refusal isn't Chrome's answer.
 * @param {number} port
 * @param {number} [ms]
 * @returns {Promise<Array<{ type?: string, url?: string, webSocketDebuggerUrl?: string }>>} */
export async function devtoolsTargets(port, ms = 30_000) {
  // (every request and every pause bounded by what is left of `ms`, and an answer that comes after it refused: the
  //  bound is the caller's, never overrun by a slow last request)
  const end = Date.now() + ms;
  const late = (why) => new Error(`devtoolsTargets: Chrome's DevTools on port ${port} didn't list a page within ${ms / 1000} s: ${why?.message ?? why}`);
  let last = new Error("not asked yet"), answered = false;
  for (;;) {
    const left = end - Date.now();
    if (left <= 0) throw late(last);
    // (a request the bound itself cuts short says nothing new: once the listener has answered, the reason stays that
    //  answer's ("no page target yet"), not the cut request's abort; a Codex review of #15757)
    const cutByBound = left <= 5000;
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(Math.min(5000, left)) });
      if (r.ok) {
        const targets = await r.json();
        if (Date.now() > end) throw late(new Error("its answer came after the bound"));
        if (Array.isArray(targets) && targets.some((x) => x?.type === "page" && x.webSocketDebuggerUrl)) return targets;
        last = new Error(`no page target yet (${Array.isArray(targets) ? targets.length : "?"} targets)`);
      } else last = new Error(`HTTP ${r.status}`);
      answered = true;
    } catch (e) {
      if (/didn't list a page within/.test(e?.message ?? "")) throw e;
      if (!(answered && cutByBound && e?.name === "TimeoutError")) last = e;
    }
    const rest = end - Date.now();
    if (rest <= 0) throw late(last);
    await new Promise((r) => setTimeout(r, Math.min(100, rest)));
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

/** The error of an expression that threw in a page (Runtime.evaluate's exceptionDetails), as a test should print it: the
 * page's own message and stack, and the line of the expression it threw at. The details as JSON, cut short, end before
 * the message.
 * @param {{ text?: string, lineNumber?: number, columnNumber?: number, exception?: { description?: string, value?: unknown } }} details
 * @param {string} expression */
export function pageError(details, expression) {
  const e = details.exception, line = details.lineNumber ?? 0, col = details.columnNumber ?? 0;
  const said = e?.description ?? (e && "value" in e ? JSON.stringify(e.value) : details.text);
  const src = expression.split("\n")[line] ?? "", from = Math.max(0, col - 200);
  return new Error(`the page threw ${String(said).slice(0, 2000)}\n  at line ${line + 1}, column ${col + 1} of the expression: ${src.slice(from, col)} >>> ${src.slice(col, col + 200)}`);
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
