// Run one notebook on Sagebrush's notebook page, in headless Chromium, cell by cell: score.py's browser level.
//
//   node bench/notebooks/browser.mjs NOTEBOOK.ipynb [--classic] [--cell-timeout S] [--timeout S] [--deadline T]
//   (CHROME=... for the browser; --deadline: score.py's own, in epoch seconds, when it kills the worker)
//
// The page is web/dist as built (bun web/build.ts), served by web/serve.py behind a small front server that also
// serves the notebook and the regular files beside it (sidecar.mjs: no symlink is followed), read-only, under
// /t/.  The page opens it as a reader's link does,
// ?open=<notebook>&file=<each file beside it> (the files land at the top of the browser's files: a file in a
// subfolder is not given), then each code cell is run in order, as Run does, with automatic reruns off.  One JSON
// line per code cell on stdout: {cell (its index in the notebook), timeout, ms, outputs (nbformat outputs, as the
// page saves them)}; the first line is {page: "ready"} or {page: "error", detail}.
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { CHROME_START_MS, startChrome, startServe } from "../../web/test-port.mjs";
import { readSidecar, selectSidecars } from "./sidecar.mjs";

const here = dirname(new URL(import.meta.url).pathname);
const web = join(here, "..", "..", "web");
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? Number(args[i + 1]) : dflt; };
const nbPath = resolve(args.find((a) => a.endsWith(".ipynb")) ?? "");
const CELL_S = opt("--cell-timeout", 120), TOTAL_S = opt("--timeout", 1800), DEADLINE_S = opt("--deadline", NaN);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const children = [];
// (stdout to a pipe is written asynchronously: exit once it is flushed, or the last lines are lost; what awaits end()
// goes no further)
// (the cleanups run once, on every way out: done, a startup error, the watchdog below, a throw, or SIGTERM/SIGINT/SIGHUP)
let ending = false, saidError = false;
const end = (code) => {
  if (!ending) { ending = true; for (const k of children) try { k(); } catch {} process.stdout.write("", () => process.exit(code)); }
  return new Promise(() => {});
};
// The watchdog: this runner's own end, within --timeout and 120 s more, and always CLEANUP_MS before score.py's deadline
// (--deadline), so that its cleanups (every Chrome attempt's process group killed, every profile removed) run here and are
// never cut off by score.py's kill (which reaches this process, not Chrome's own process groups).
const CLEANUP_MS = 5000, STARTED = Date.now();
const HARD_AT = Math.min(STARTED + (TOTAL_S + 120) * 1000, Number.isFinite(DEADLINE_S) ? DEADLINE_S * 1000 - CLEANUP_MS : Infinity);
// (a startup error already said stands: score.py keeps the first {page: "error"}, and this one would only follow it)
setTimeout(() => { if (!saidError) say({ page: "error", detail: `no end within ${Math.max(0, Math.round((HARD_AT - STARTED) / 1000))} s` }); end(1); },
  Math.max(0, HARD_AT - Date.now())).unref();
for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(sig, () => { say({ page: "error", detail: `stopped by ${sig}` }); end(1); });
// (anything thrown and not caught below still says why, as {page: "error"}, and still stops the children: never only
// node's own last stderr line, "Node.js v...", with serve.py left running)
const crashed = (e) => { say({ page: "error", detail: `the page runner: ${String(e?.stack ?? e).slice(0, 500)}` }); end(1); };
process.on("uncaughtException", crashed);
process.on("unhandledRejection", crashed);

const dir = dirname(nbPath);
const nbBytes = readFileSync(nbPath);
const nb = JSON.parse(nbBytes.toString("utf8"));
const codeCells = nb.cells.map((c, i) => [c, i]).filter(([c]) => c.cell_type === "code").map(([, i]) => i);
// (the regular files beside it, within sidecar.mjs's caps; a symlink is never followed)
const chosen = selectSidecars(dir);
const files = [...chosen.keys()];

// (a failure before the page is ready says why, as {page: "error"}, which score.py records as the notebook's
// harness_error: an uncaught throw would leave only node's last stderr line)
// (Chrome's start failure carries both attempts' reasons, each with Chrome's stderr tail and its profile listing: kept
// whole, up to STARTUP_DETAIL_MAX, so the record says why; cut at 500 here and 160 in score.py, the Dec 3 flake's record
// lost both)
const STARTUP_DETAIL_MAX = 8000;
const startupError = (what, message) => {
  if (!saidError) { saidError = true; say({ page: "error", detail: `${what}: ${String(message).slice(0, STARTUP_DETAIL_MAX)}` }); }
};
const startup = async (what, f) => { try { return await f(); } catch (e) { startupError(what, e?.message ?? e); return end(1); } };

// Chromium first (it needs nothing of the site), started as the web tests start it (web/test-port.mjs startChrome: one
// retry), each attempt in a fresh profile of its own (short TMPDIR paths: its socket's path has a length limit), never one
// a hung first attempt may still hold.  Each attempt waits CHROME_START_MS for the port, as the web tests do, when the
// watchdog's time allows: else the two attempts end by REPORT_BY, REPORT_MS before the watchdog (the first is given half
// of what is left, less KILL_WAIT_MS for its cleanup; the second, asked when it starts, whatever is left then, however
// long the first's cleanup took).  The second's failure, both attempts' reasons, is said the moment it fails, before its
// cleanup (startChrome's `failed`), so a Chrome that never starts is a startup error, said well before score.py's
// deadline, never the watchdog's timeout, however slow its kill.
// Each attempt is spawned in a process group of its own (detached), its PID recorded: a failed attempt's whole group is
// killed by that PID before the next attempt starts, even when the launcher itself has already exited (its helpers
// may not have), and every attempt's at the end; no other Chrome on the machine is touched.
const KILL_WAIT_MS = 2000;
const REPORT_MS = Math.min(10_000, Math.max(2000, Math.floor((HARD_AT - STARTED) / 10)));
const REPORT_BY = HARD_AT - REPORT_MS;
const attemptMs = (attempt) => {
  const left = REPORT_BY - Date.now();
  return Math.max(1000, Math.min(CHROME_START_MS, Math.floor(attempt === 1 ? (left - KILL_WAIT_MS) / 2 : left)));
};
const profiles = [];
children.push(() => { for (const p of profiles) rmSync(p, { recursive: true, force: true }); });
const freshProfile = () => { const p = mkdtempSync(join(tmpdir(), "sbnb-")); profiles.push(p); return p; };
// Whether any process of group `pgid` is still running.  A killed process its parent has not yet reaped (a zombie,
// state Z, or X) is dead: it holds nothing, and a supervisor may reap it only when the scoring ends (kill(-pgid, 0)
// alone counts it, and each wait ran out its whole allowance: Codex's #3662 HOLD).  Linux: the group's members from
// /proc/<pid>/stat (its fields after the command's closing parenthesis: state, ppid, pgrp); elsewhere, kill(-pgid, 0).
const groupAlive = (pgid) => {
  let pids;
  try { pids = readdirSync("/proc").filter((n) => /^\d+$/.test(n)); } catch { pids = null; }
  if (!pids?.length) { try { process.kill(-pgid, 0); return true; } catch { return false; } }
  for (const pid of pids) {
    let stat;
    try { stat = readFileSync(`/proc/${pid}/stat`, "utf8"); } catch { continue; }
    const [state, , pgrp] = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    if (Number(pgrp) === pgid && state !== "Z" && state !== "X") return true;
  }
  return false;
};
// (SIGKILL to the recorded group, then wait, KILL_WAIT_MS at most, until nothing of it runs: the next attempt never
// overlaps it.  A group still running then is said, in that attempt's reason, rather than waited on longer)
const killGroup = async (c) => {
  if (!c.pid) return;
  try { process.kill(-c.pid, "SIGKILL"); } catch { return; }
  for (const t = Date.now(); groupAlive(c.pid);) {
    if (Date.now() - t >= KILL_WAIT_MS) throw new Error(`its process group ${c.pid} still running ${KILL_WAIT_MS / 1000} s after SIGKILL`);
    await sleep(50);
  }
};
const launchChrome = (profile) => {
  const c = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--password-store=basic", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"], detached: true });
  // (each attempt's process group, ours alone, is killed at the end, before the profiles go)
  if (c.pid) children.unshift(() => { try { process.kill(-c.pid, "SIGKILL"); } catch {} });
  return c;
};
const { port } = await startup("Chrome", () => startChrome(freshProfile, launchChrome, attemptMs, { kill: killGroup, failed: (m) => startupError("Chrome", m) }));
// the page target, then its DevTools socket, open, each within its own deadline (the target's one deadline spans every
// request, headers and body alike: a reply that stalls halfway is cut off at TARGET_MS too)
const TARGET_MS = 30_000;
const target = await startup("the DevTools page target", async () => {
  const stop = AbortSignal.timeout(TARGET_MS);
  while (!stop.aborted) {
    try { const p = (await (await fetch(`http://127.0.0.1:${port}/json`, { signal: stop })).json()).find((t) => t.type === "page"); if (p) return p; } catch {}
    if (!stop.aborted) await sleep(100);
  }
  throw new Error(`Chrome (DevTools port ${port}) listed no page within ${TARGET_MS / 1000} s`);
});
const ws = new WebSocket(target.webSocketDebuggerUrl);
await startup("the DevTools socket", () => new Promise((r, no) => {
  const timer = setTimeout(() => no(new Error("not open within 30 s")), 30_000);
  ws.onopen = () => { clearTimeout(timer); r(); };
  ws.onerror = () => { clearTimeout(timer); no(new Error("it did not open")); };
}));

// web/dist behind a front server: /t/<name> is the notebook (the bytes read above) or a chosen file beside it
const serve = startServe(() => spawn("python3", [join(web, "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }));
children.push(() => serve.child.kill("SIGKILL"));
const upstream = await startup("web/serve.py", () => serve.port);
const front = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (path.startsWith("/t/")) {
    const f = resolve(dir, path.slice(3));
    const body = req.method !== "GET" || dirname(f) !== dir ? null : f === nbPath ? nbBytes : readSidecar(dir, chosen, basename(f));
    if (!body) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": "application/octet-stream", "cross-origin-resource-policy": "same-origin" });
    return res.end(body);
  }
  const up = request({ host: "127.0.0.1", port: upstream, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  up.on("error", () => res.destroy());
  req.pipe(up);
});
await new Promise((r) => front.listen(0, "127.0.0.1", r));
const site = `http://127.0.0.1:${front.address().port}/`;

let n = 0;
const waiting = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
const until = async (expr, ms) => { for (let t = 0; t < ms; t += 200) { if (await ev(expr)) return true; await sleep(200); } return false; };

const t0 = Date.now();
const q = new URLSearchParams();
// (--classic: the notebook runs top to bottom, as in Jupyter, not reactively: the page's ?reactive=0)
if (args.includes("--classic")) q.set("reactive", "0");
q.set("open", site + "t/" + encodeURIComponent(basename(nbPath)));
for (const f of files) q.append("file", site + "t/" + encodeURIComponent(f));
await send("Page.enable");
// (unattended: a write the notebook may not make is refused at once, the "permission" class, rather than waiting on a
// prompt no one answers: the page's loopback-only switch, web/index.html ASK_WAIT)
await send("Page.addScriptToEvaluateOnNewDocument", { source: "try { localStorage.setItem('sagebrush-ask', '0'); } catch {}" });
await send("Page.navigate", { url: site + "?" + q });
if (!(await until("document.querySelector('#status')?.textContent.startsWith('ready') && window.sagebrush?.notebook?.cells().length > 0", 120_000))) {
  say({ page: "error", detail: String(await ev("document.querySelector('#status')?.textContent")).slice(0, 300) });
  await end(0);
}
say({ page: "ready", files: files.length });
// (no automatic reruns: each cell runs once, in order, as the scorer asks)
await ev("(() => { try { sagebrush.notebook.setBudget(0, { save: false }); } catch {} return true; })()");
for (const [k, cell] of codeCells.entries()) {
  const left = TOTAL_S * 1000 - (Date.now() - t0);
  if (left <= 0) { say({ cell, notRun: true }); continue; }
  const ms = Math.min(CELL_S * 1000, left);
  const r = await ev(`(async () => {
    const c = sagebrush.notebook.cells().filter((c) => c.type === "code")[${k}];
    if (!c) return { missing: true };
    const t = performance.now();
    // (a reactive notebook's run returns once the cell is queued: its result is in when the cell is neither queued nor running)
    const settled = (async () => {
      await sagebrush.notebook.run(c);
      while (c.el.classList.contains("queued") || c.el.classList.contains("running")) await new Promise((ok) => setTimeout(ok, 50));
      return {};
    })();
    const r = await Promise.race([settled, new Promise((ok) => setTimeout(() => ok({ timeout: true }), ${ms}))]);
    if (r?.timeout) document.querySelector("#stop")?.click();
    return { timeout: !!r?.timeout, ms: Math.round(performance.now() - t), outputs: sagebrush.notebook.saveOutputs(c.out) };
  })()`);
  if (r?.timeout) await until("!document.querySelector('#stop') || document.querySelector('#stop').hidden", 10_000);
  say({ cell, ...(r ?? { missing: true }) });
}
end(0);
