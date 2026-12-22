// ci: none (imported by the two scenarios beside it, not a suite itself; test-real-smoke.mjs runs them)
// What the real-model scenarios share: their checks, one deadline for the whole run, a Chrome of their own (launchChrome,
// web/test-port.mjs: ended on every way out), and the agent's process, whose whole tree is ended on the same ways out.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { join } from "node:path";
import { cdpClient } from "../harness.mjs";
import { devtoolsPort, devtoolsTargets, launchChrome } from "../../test-port.mjs";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rest = (end) => Math.max(1, end - Date.now());

// ---- the agent's process and everything it starts.  Its processes are found by a mark in their environment, which
// npx, a shell or an MCP server hands on, so one whose parent has gone (npx's package, a server of a Claude Code that
// has ended) is still found; by parentage, for one started with another environment; and by having been seen before,
// once a second while the agent runs and at each step of ending it.  The agent runs under a keeper (KEEPER), which
// whatever loses its parent becomes a child of, so one whose launcher is gone before it was ever seen is found too.  A
// process is known by its pid and its start time, so another that has been given its pid since is never signalled.
// They stay in this process group, as Chrome does, so a supervisor's SIGKILL to the group reaches them.  (Linux's /proc;
// elsewhere, only the process started here is ended.)
export const MARK = "SAGEBRUSH_SMOKE_RUN";
const LOOK_MS = 1000, INT_MS = 3000, KILL_MS = 5000;
const live = new Set();

/** The agent's parent on Linux, a Python program: the command after it, run, its exit code or minus its signal written to
 *  file 3. It is a subreaper (prctl(2)): a process below it whose parent ends becomes its child, not init's. It stays
 *  until it is killed, or this process is gone (which ends the keeper alone). What tells the whole group to stop (Ctrl-C,
 *  timeout(1), a terminal closed) doesn't end it, so this process can still end the rest. It keeps none of the agent's
 *  output open. */
const KEEPER = `
import ctypes, os, signal, sys
prctl = ctypes.CDLL(None, use_errno=True).prctl
parent = os.getppid()
if prctl(36, 1, 0, 0, 0) or prctl(1, signal.SIGKILL, 0, 0, 0): sys.exit("prctl: " + os.strerror(ctypes.get_errno()))
if os.getppid() != parent: sys.exit(1)
agent = os.fork()
if agent == 0:
    os.close(3)
    for s in (signal.SIGPIPE, signal.SIGXFSZ): signal.signal(s, signal.SIG_DFL) # (Python ignores them)
    try: os.execvp(sys.argv[1], sys.argv[1:])
    except OSError as e:
        sys.stderr.write(f"{sys.argv[1]}: {e.strerror}\\n"); sys.stderr.flush(); os._exit(127)
for s in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP): signal.signal(s, signal.SIG_IGN)
null = os.open(os.devnull, os.O_RDWR)
os.dup2(null, 1); os.dup2(null, 2)
while True:
    try: pid, status = os.wait()
    except ChildProcessError: signal.pause()
    if pid == agent:
        agent = None
        os.write(3, str(os.waitstatus_to_exitcode(status)).encode()); os.close(3)
`;

/** A process's state, parent and start time (proc(5): fields 3, 4 and 22), or null when there is none. */
function statOf(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8"), f = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    return { state: f[0], ppid: Number(f[1]), start: f[19] };
  } catch { return null; }
}
/** The agent's processes running now (not zombies), each added to `known` (pid -> start time). */
function look({ mark, known }) {
  const all = new Map(), children = new Map(), found = new Set();
  for (const d of readdirSync("/proc")) {
    const pid = Number(d), p = /^\d+$/.test(d) && pid !== process.pid ? statOf(pid) : null;
    if (!p) continue;
    all.set(pid, p);
    children.set(p.ppid, [...(children.get(p.ppid) ?? []), pid]);
    if (known.get(pid) === p.start) found.add(pid);
    else try { if (readFileSync(`/proc/${d}/environ`, "utf8").split("\0").includes(`${MARK}=${mark}`)) found.add(pid); } catch {} // (gone meanwhile, or another user's)
  }
  for (const pid of found) for (const c of children.get(pid) ?? []) found.add(c);
  for (const pid of found) known.set(pid, all.get(pid).start);
  return [...found].filter((pid) => !/[ZX]/.test(all.get(pid).state));
}
const linux = existsSync("/proc/self/stat");

/** Ends an agent: SIGINT to its whole tree, as Ctrl-C in its terminal (sagebrush-agent then deletes its transcripts),
 *  then SIGKILL to what is left, looked for again until there is none.  Synchronous, so an exit handler can do it.
 *  Returns the processes that would not end (none, but for a process stuck in the kernel). */
function endTree(entry) {
  clearInterval(entry.looking);
  const cell = new Int32Array(new SharedArrayBuffer(4));
  let left = [];
  if (!linux) { if (entry.child.exitCode === null && entry.child.signalCode === null) entry.child.kill("SIGKILL"); }
  else for (const [signal, ms] of [["SIGINT", INT_MS], ["SIGKILL", KILL_MS]]) {
    const told = new Set();
    for (const end = Date.now() + ms; ; Atomics.wait(cell, 0, 0, 25)) {
      left = look(entry).filter((pid) => pid !== entry.keeper);
      if (!left.length || Date.now() > end) break;
      for (const pid of left) if (!told.has(pid) && statOf(pid)?.start === entry.known.get(pid)) { told.add(pid); try { process.kill(pid, signal); } catch {} }
    }
  }
  // (its keeper last: until then whatever lost its parent is below it)
  if (entry.keeper && statOf(entry.keeper)?.start === entry.known.get(entry.keeper)) try { process.kill(entry.keeper, "SIGKILL"); } catch {}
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

/** The variables the agent isn't given: those that send it to another endpoint or provider (ENDPOINT_VARS in
 *  engine/py/python/sagebrush/remote/agent_runtime.py; test-real-smoke.mjs checks that each is here), and an API key or
 *  token used in place of the account Claude Code is signed in to. */
const NOT_GIVEN = ["ANTHROPIC_BASE_URL", "ANTHROPIC_BEDROCK_BASE_URL", "ANTHROPIC_VERTEX_BASE_URL", "ANTHROPIC_FOUNDRY_BASE_URL",
  "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY", "OPENAI_BASE_URL", "OPENAI_API_BASE",
  "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"];

/** Starts the agent, in an empty folder of its own (`args(dir)`: its arguments, given that folder).  Its environment is
 *  this one's, less NOT_GIVEN.  All the rest is handed on as it is, a sign-in given in the
 *  environment too (CLAUDE_CODE_OAUTH_TOKEN, or the folder CLAUDE_CONFIG_DIR names); no value is looked at or printed.
 *  `exited`: its exit code, its signal, or why it couldn't start; `known`: its processes seen so far, its keeper too. */
export function launchAgent(command, args) {
  endOnExit();
  const env = { ...process.env };
  for (const name of NOT_GIVEN) delete env[name];
  const mark = randomUUID(), dir = mkdtempSync(join(tmpdir(), "sb-real-smoke-"));
  let child;
  try {
    const argv = [command, ...args(dir, { [MARK]: mark })], options = { env: { ...env, [MARK]: mark }, cwd: dir };
    child = linux ? spawn("python3", ["-c", KEEPER, ...argv], { ...options, stdio: ["ignore", "pipe", "pipe", "pipe"] }) : spawn(argv[0], argv.slice(1), { ...options, stdio: ["ignore", "pipe", "pipe"] });
  } catch (e) { rmSync(dir, { recursive: true, force: true }); throw e; }
  const entry = { child, mark, dir, known: new Map() };
  live.add(entry);
  if (linux) {
    const p = child.pid && statOf(child.pid);
    if (p) { entry.known.set(child.pid, p.start); entry.keeper = child.pid; }
    entry.looking = setInterval(() => look(entry), LOOK_MS).unref();
  }
  let err = "";
  child.stderr.on("data", (d) => { err = (err + d).slice(-2000); });
  // (on Linux the agent's own end is what its keeper writes; the keeper's, without it, is a failure to start or a kill)
  const exited = new Promise((r) => {
    let told = "";
    if (linux) child.stdio[3]?.setEncoding("utf8").on("data", (d) => { told += d; }).on("end", () => { if (told) r(Number(told) < 0 ? Object.keys(constants.signals).find((s) => constants.signals[s] === -told) ?? told : Number(told)); });
    child.on("exit", (code, signal) => setTimeout(() => r(code ?? signal), linux ? 1000 : 0));
    child.on("error", (e) => r(String(e.code ?? e)));
  });
  return { child, exited, known: entry.known, stderr: () => err, close: () => (live.has(entry) ? endTree(entry) : []) };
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

/** The workspace's copy of a notebook, its cells ({ type, code, outputs }: outputs as JSON, "" for none), read on the
 *  notebook page (/). */
export async function savedCells(page, origin, path) {
  await page.navigate(origin + "/");
  if (!(await page.until(`!!window.sagebrush?.workspace`, 60_000))) throw new Error("the notebook page has no workspace");
  return page.ev(`window.sagebrush.workspace.read(${JSON.stringify(path)}).then((r) => (r.content.json ?? r.content).cells.map((c) => ({ type: c.type ?? "code", code: [c.code ?? c.source ?? ""].flat().join(""), outputs: c.outputs?.length ? JSON.stringify(c.outputs) : "" })))`);
}

/** The pairing link to `path` of this very site in `text`, or null. */
export const linkIn = (text, origin, path) => text.match(new RegExp(origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + path + "\\?pair=[A-Z0-9-]+&port=\\d+"))?.[0] ?? null;

// ---- the run: `body` within `ms`, then its cleanup, one JSON line, and the exit code.  DEADLINE_AFTER=<mark>:<ms>
// (test-real-smoke.mjs) brings the deadline to that long after a mark, so a test of it needn't guess how long the way
// there takes.
export async function scenario({ ms, body, summary }) {
  const t0 = Date.now(), at = {}, results = [], ends = [];
  const [early, earlyMs] = (process.env.DEADLINE_AFTER ?? "").split(":");
  let over = false, timer, expire;
  const expired = new Promise((_, no) => { expire = (n) => { clearTimeout(timer); timer = setTimeout(() => no(new Error(`over its ${n / 1000} s`)), n); }; });
  expired.catch(() => {});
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
    mark: (k) => {
      if (over || at[k] !== undefined) return;
      at[k] = Date.now() - t0;
      if (k === early) expire(Number(earlyMs));
    },
    /** What to end when the run does, last first; what it returns, unless empty, is a failure. */
    ending: (f) => ends.unshift(f),
  };
  expire(ms);
  try {
    await Promise.race([body(run), expired]);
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
