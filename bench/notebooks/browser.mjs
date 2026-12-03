// Run one notebook on Sagebrush's notebook page, in headless Chromium, cell by cell: score.py's browser level.
//
//   node bench/notebooks/browser.mjs NOTEBOOK.ipynb [--classic] [--cell-timeout S] [--timeout S]   (CHROME=... for the browser)
//
// The page is web/dist as built (bun web/build.ts), served by web/serve.py behind a small front server that also
// serves the notebook and the regular files beside it (sidecar.mjs: no symlink is followed), read-only, under
// /t/.  The page opens it as a reader's link does,
// ?open=<notebook>&file=<each file beside it> (the files land at the top of the browser's files: a file in a
// subfolder is not given), then each code cell is run in order, as Run does, with automatic reruns off.  One JSON
// line per code cell on stdout: {cell (its index in the notebook), timeout, ms, outputs (nbformat outputs, as the
// page saves them)}; the first line is {page: "ready"} or {page: "error", detail}.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { startChrome, startServe } from "../../web/test-port.mjs";
import { readSidecar, selectSidecars } from "./sidecar.mjs";

const here = dirname(new URL(import.meta.url).pathname);
const web = join(here, "..", "..", "web");
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? Number(args[i + 1]) : dflt; };
const nbPath = resolve(args.find((a) => a.endsWith(".ipynb")) ?? "");
const CELL_S = opt("--cell-timeout", 120), TOTAL_S = opt("--timeout", 1800);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const children = [];
// (stdout to a pipe is written asynchronously: exit once it is flushed, or the last lines are lost; what awaits end()
// goes no further)
const end = (code) => { for (const k of children) try { k(); } catch {} process.stdout.write("", () => process.exit(code)); return new Promise(() => {}); };
setTimeout(() => { say({ page: "error", detail: `no end within ${TOTAL_S + 120} s` }); end(1); }, (TOTAL_S + 120) * 1000).unref();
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
const startup = async (what, f) => { try { return await f(); } catch (e) { say({ page: "error", detail: `${what}: ${String(e?.message ?? e).slice(0, STARTUP_DETAIL_MAX)}` }); return end(1); } };

// Chromium first (it needs nothing of the site), started as the web tests start it (web/test-port.mjs startChrome: their
// per-attempt deadline, CHROME_START_MS, and one retry), each attempt in a fresh profile of its own (short TMPDIR paths:
// its socket's path has a length limit), never one a hung first attempt may still hold.  Each attempt is spawned in a
// process group of its own (detached), its PID recorded: a failed attempt's group is killed at once, by that PID, and
// every attempt's at the end; no other Chrome on the machine is touched.
const profiles = [];
children.push(() => { for (const p of profiles) rmSync(p, { recursive: true, force: true }); });
const freshProfile = () => { const p = mkdtempSync(join(tmpdir(), "sbnb-")); profiles.push(p); return p; };
const killGroup = (c) => { try { process.kill(-c.pid, "SIGKILL"); } catch {} };
const launchChrome = (profile) => {
  const c = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--password-store=basic", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"], detached: true });
  // (each attempt's process group, ours alone, is killed at the end, before the profiles go)
  if (c.pid) children.unshift(() => killGroup(c));
  return c;
};
const { port } = await startup("Chrome", () => startChrome(freshProfile, launchChrome, undefined, { kill: killGroup }));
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
