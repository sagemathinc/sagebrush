// ci: none (imported by the two scenarios beside it, not a suite itself; test-real-smoke.mjs runs them)
// What the real-model scenarios share: their checks, one deadline for the whole run, a Chrome of their own (launchChrome,
// web/test-port.mjs: ended on every way out), and the agent's process, whose whole tree is ended on the same ways out.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { join } from "node:path";
import { cdpClient } from "../harness.mjs";
import { devtoolsPort, devtoolsTargets, launchChrome } from "../../test-port.mjs";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rest = (end) => Math.max(1, end - Date.now());

// ---- the agent's process and everything it starts.  Its processes are found by a mark in their environment, which
// npx, a shell or an MCP server hands on, so one whose parent has gone (npx's package, a server of a Claude Code that
// has ended) is still found; and by parentage, for one started with another environment.  It stays in this process
// group, as Chrome does, so a supervisor's SIGKILL to the group reaches it.  (Linux's /proc; elsewhere, only the process
// started here is ended.)
export const MARK = "SAGEBRUSH_SMOKE_RUN";
const INT_MS = 3000, KILL_MS = 5000;
const live = new Set();

/** The running (not zombie) processes marked `mark`, and their descendants and `root`'s. */
export function treeOf(mark, root) {
  const children = new Map(), dead = new Set(), found = new Set(root ? [root] : []);
  let names = [];
  try { names = readdirSync("/proc").filter((d) => /^\d+$/.test(d)); } catch { return root && !gone(root) ? [root] : []; }
  for (const d of names) {
    const pid = Number(d);
    try {
      const stat = readFileSync(`/proc/${d}/stat`, "utf8"), [state, ppid] = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      if (state === "Z" || state === "X") dead.add(pid);
      children.set(Number(ppid), [...(children.get(Number(ppid)) ?? []), pid]);
      if (pid !== process.pid && readFileSync(`/proc/${d}/environ`, "utf8").split("\0").includes(`${MARK}=${mark}`)) found.add(pid);
    } catch {} // (gone meanwhile, or another user's)
  }
  for (const pid of found) for (const c of children.get(pid) ?? []) found.add(c);
  return [...found].filter((pid) => !dead.has(pid) && names.includes(String(pid)));
}
const gone = (pid) => { try { process.kill(pid, 0); return false; } catch { return true; } };

/** Ends an agent: SIGINT to its whole tree, as Ctrl-C in its terminal (sagebrush-agent then deletes its transcripts),
 *  then SIGKILL to what is left, looked for again until there is none.  Synchronous, so an exit handler can do it.
 *  Returns the processes that would not end (none, but for a process stuck in the kernel). */
function endTree(entry) {
  const cell = new Int32Array(new SharedArrayBuffer(4));
  let left = [];
  for (const [signal, ms] of [["SIGINT", INT_MS], ["SIGKILL", KILL_MS]]) {
    const told = new Set();
    for (const end = Date.now() + ms; ; Atomics.wait(cell, 0, 0, 25)) {
      left = treeOf(entry.mark, entry.child.pid);
      if (!left.length || Date.now() > end) break;
      for (const pid of left) if (!told.has(pid)) { told.add(pid); try { process.kill(pid, signal); } catch {} }
    }
  }
  try { rmSync(entry.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
  live.delete(entry);
  return left;
}

let hooked = false;
function endOnExit() {
  if (hooked) return;
  hooked = true;
  process.once("exit", () => { for (const e of [...live]) endTree(e); });
  // (process.exit runs the exit handlers, this one and launchChrome's; a repeat of the signal waits, unheard, meanwhile)
  for (const s of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(s, () => process.exit(128 + constants.signals[s]));
}

/** Starts the agent, in an empty folder of its own (`args(dir)`: its arguments, given that folder).  The environment is
 *  this one's, less the variables that would send Claude Code somewhere other than its own sign-in; nothing here reads
 *  or passes credentials.  `exited`: its exit code, its signal, or why it couldn't start. */
export function launchAgent(command, args) {
  endOnExit();
  const { ANTHROPIC_BASE_URL, ANTHROPIC_API_KEY, ...env } = process.env;
  const mark = randomUUID(), dir = mkdtempSync(join(tmpdir(), "sb-real-smoke-"));
  let child;
  try {
    child = spawn(command, args(dir, { [MARK]: mark }), { env: { ...env, [MARK]: mark }, cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
  } catch (e) { rmSync(dir, { recursive: true, force: true }); throw e; }
  const entry = { child, mark, dir };
  live.add(entry);
  let err = "";
  child.stderr.on("data", (d) => { err = (err + d).slice(-2000); });
  const exited = new Promise((r) => { child.on("exit", (code, signal) => r(code ?? signal)); child.on("error", (e) => r(String(e.code ?? e))); });
  return { child, exited, stderr: () => err, close: () => (live.has(entry) ? endTree(entry) : []) };
}

// ---- Chrome, a fresh profile, one tab.  Every command to it has a deadline, and one to a browser that has gone fails at
// once.
export async function openBrowser() {
  // (a page of a deployed site reaches the agent on loopback: Chrome asks a person to allow that; headless, nobody can)
  const { chrome, profile, close } = launchChrome("sb-real-smoke-chrome-", ["--headless", "--no-sandbox", "--remote-debugging-port=0", "--window-size=1400,900", "--disable-features=LocalNetworkAccessChecks", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const target = (await devtoolsTargets(await devtoolsPort(profile, undefined, { child: chrome }))).find((t) => t.type === "page");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let lost = false;
  ws.addEventListener("close", () => { lost = true; });
  await new Promise((r, no) => { ws.addEventListener("open", r); ws.addEventListener("error", () => no(new Error("no DevTools socket"))); });
  const { send } = cdpClient(ws);
  const ev = async (expression, ms) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, ms);
    if (!r.result || r.result.exceptionDetails) throw new Error(JSON.stringify(r.result?.exceptionDetails ?? r.error ?? r).slice(0, 400));
    return r.result.result?.value;
  };
  /** Whether `js` became true within `ms`, or before `stop()`; an error once the browser has gone. */
  const until = async (js, ms, stop = () => false) => {
    for (const end = Date.now() + ms; Date.now() < end && !stop(); await sleep(Math.min(200, rest(end)))) {
      if (await ev(js, rest(end)).catch(() => false)) return true;
      if (lost) throw new Error("the browser has gone");
    }
    return false;
  };
  const navigate = async (url) => {
    await ev("window.__old = 1").catch(() => {});
    await send("Page.navigate", { url });
    if (!(await until("!window.__old && document.readyState !== 'loading'", 60_000))) throw new Error("the page didn't load: " + new URL(url).pathname);
  };
  return { send, ev, until, navigate, close };
}

/** The workspace's copy of a notebook, its cells ({ type, code, outputs }), read on the notebook page (/). */
export async function savedCells(page, origin, path) {
  await page.navigate(origin + "/");
  if (!(await page.until(`!!window.sagebrush?.workspace`, 60_000))) throw new Error("the notebook page has no workspace");
  return page.ev(`window.sagebrush.workspace.read(${JSON.stringify(path)}).then((r) => (r.content.json ?? r.content).cells.map((c) => ({ type: c.type ?? "code", code: String(c.code ?? "") })))`);
}

/** The pairing link to `path` of this very site in `text`, or null. */
export const linkIn = (text, origin, path) => text.match(new RegExp(origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + path + "\\?pair=[A-Z0-9-]+&port=\\d+"))?.[0] ?? null;

// ---- the run: `body` within `ms`, then its cleanup, one JSON line, and the exit code
export async function scenario({ ms, body, summary }) {
  const t0 = Date.now(), at = {}, results = [], ends = [];
  let over = false;
  const say = (c, msg, detail) => {
    results.push(!!c);
    console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? " " + JSON.stringify(detail).slice(0, 400) : ""));
    return !!c;
  };
  // (a body still going after its deadline adds nothing)
  const ok = (c, msg, detail) => !over && say(c, msg, detail);
  const run = {
    ok,
    /** A check the rest depends on. */
    must: (c, msg, detail) => { if (!ok(c, msg, detail)) throw new Stop(); },
    mark: (k) => { if (!over) at[k] ??= Date.now() - t0; },
    /** What to end when the run does, last first; what it returns, unless empty, is a failure. */
    ending: (f) => ends.unshift(f),
  };
  let timer;
  try {
    await Promise.race([body(run), new Promise((_, no) => { timer = setTimeout(() => no(new Error(`over its ${ms / 1000} s`)), ms); })]);
  } catch (e) {
    if (!(e instanceof Stop)) ok(false, "the run", String(e?.message ?? e));
  }
  over = true;
  clearTimeout(timer);
  for (const f of ends) {
    const left = await Promise.resolve().then(f).catch((e) => [String(e)]);
    if (left?.length) say(false, "the run's processes ended", left);
  }
  console.log(JSON.stringify({ ...summary(), ms: at }));
  const failed = results.filter((x) => !x).length;
  console.log(failed ? `${failed} failed` : "all passed");
  process.exit(failed ? 1 : 0);
}
class Stop extends Error {}
