// ci: web-runner order=598 chrome
// The first Run over a slow connection says what it waits for (issue #28140; web/notebook/download.js): the notebook
// page, in the runner, through a small server here that passes web/dist's files on compressed (as a site's are, so a
// Content-Length is the packed length) and slowed down, all of them together at RATE bytes a second.
// - The interpreter's script takes longer than the 3 s a loaded frame has to answer in: the runner is kept all the same.
// - A Sage cell: "Downloading Sage (first time only): 9 of 17 MB, about 20 s left" with a bar that goes only forward and
//   never past its end, "Starting…", then the run's clock, which doesn't count the download; the status line has the step.
// - Loaded again, from the browser's cache: no download is said.
// - The connection stops: said, with "Try again", which then gets the files over a connection that is back.
// Serve web/dist first (python3 web/serve.py PORT), then
//   SB_URL=http://127.0.0.1:PORT/ node web/test-download-line.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { devtoolsPort } from "./test-port.mjs";

const site = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, count = 0;
const ok = (c, what, got) => { count++; console.log((c ? "ok   " : "FAIL ") + what + (c || got === undefined ? "" : ": " + JSON.stringify(got))); if (!c) failures++; };
let at = "starting Chrome";

// ---- the slow server
const SLOW = /^\/(lib\/|sagebrush-(engine|raster|nd|mp|skltree)\.wasm|sagebrush-worker\.js)/;
let rate = 0, stopped = false; // (bytes a second for all slow files together; 0: as fast as it goes)
const open = new Set(), asked = [];
const server = createServer(async (req, res) => {
  const path = new URL(req.url, site).pathname, slow = SLOW.test(path);
  if (slow) asked.push(path);
  const r = await fetch(new URL(req.url, site), { headers: { "accept-encoding": "identity" } }).catch(() => null);
  if (!r) return res.writeHead(502).end();
  let body = Buffer.from(await r.arrayBuffer());
  const headers = Object.fromEntries([...r.headers].filter(([k]) => !/^(content-length|content-encoding|connection|transfer-encoding|date|keep-alive)$/.test(k)));
  if (!slow || r.status !== 200) return res.writeHead(r.status, { ...headers, "content-length": body.length }).end(body);
  body = gzipSync(body, { level: 1 });
  res.writeHead(200, { ...headers, "content-encoding": "gzip", "content-length": body.length, "cache-control": "public, max-age=31536000, immutable" });
  const it = { path, res, body, sent: 0 };
  open.add(it);
  res.on("close", () => open.delete(it));
});
let last = Date.now();
const pump = setInterval(() => {
  const now = Date.now(), dt = now - last;
  last = now;
  if (stopped || !open.size) return;
  const each = rate ? Math.ceil((rate * dt) / 1000 / open.size) : Infinity;
  for (const it of [...open]) {
    const to = Math.min(it.body.length, it.sent + each);
    it.res.write(it.body.subarray(it.sent, to));
    it.sent = to;
    if (to === it.body.length) { open.delete(it); it.res.end(); }
  }
}, 40);
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const slowSite = `http://127.0.0.1:${server.address().port}/`;

const profile = mkdtempSync(join(tmpdir(), "sb-download-line-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const over = (code) => { chrome.kill("SIGKILL"); clearInterval(pump); server.closeAllConnections(); server.close(); try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch {} process.exit(code); };
setTimeout(() => { console.log(`FAIL the test did not end within 240 s; it was at: ${at}`); over(1); }, 240_000).unref();

try {
  const port = await devtoolsPort(profile);
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map(), warned = [];
  const send = (method, params = {}, sessionId) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
    if (m.method === "Runtime.consoleAPICalled") warned.push(m.params.args.map((a) => a.value ?? "").join(" "));
  };
  // (what the cell and the status line say, every 50 ms, kept in the page: [ms, status, the cell's line, the bar's width in %, its classes])
  const WATCH = `window.__sbPreloadOff = true; window.__said = [];
    setInterval(() => {
      const c = [...document.querySelectorAll(".cell")].at(-1), t = c?.querySelector(".time"), b = t?.querySelector(".dl-bar:not([hidden]) .dl-fill"), a = t?.querySelector(".dl-again");
      const s = [document.querySelector("#status")?.textContent ?? "", (t?.querySelector(".dl-line") ?? t)?.textContent ?? "", b ? parseFloat(b.style.width) : null, c?.classList.contains("running") ? "running" : c?.classList.contains("queued") ? "queued" : "", !!a && !a.hidden];
      const l = window.__said.at(-1);
      if (!l || JSON.stringify(l.slice(1)) !== JSON.stringify(s)) window.__said.push([performance.now(), ...s]);
    }, 50);`;
  const page = async () => {
    const { browserContextId } = await send("Target.createBrowserContext");
    const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const p = (m, a) => send(m, a, sessionId);
    await p("Runtime.enable");
    await p("Page.enable");
    await p("Page.addScriptToEvaluateOnNewDocument", { source: WATCH });
    const ev = async (expression) => { const r = await Promise.race([p("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }), sleep(10000)]); return r?.exceptionDetails ? undefined : r?.result?.value; };
    const until = async (expr, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(100); } return false; };
    return {
      ev, until,
      go: async () => { await p("Page.navigate", { url: slowSite }); return until("document.querySelector('#status')?.textContent.startsWith('ready')", 60000); },
      run: (code) => ev(`(() => { window.confirm = () => true; const m = document.querySelector('#mode'); if (m.value !== 'sage') { m.value = 'sage'; m.dispatchEvent(new Event('change', { bubbles: true })); }
        window.__said.length = 0; window.__ran = performance.now();
        const ta = [...document.querySelectorAll('.cell')].at(-1).querySelector('textarea'); ta.value = ${JSON.stringify(code)}; ta.dispatchEvent(new Event('input', { bubbles: true })); ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true })); return 1; })()`),
      done: (ms) => until(`(() => { const c = [...document.querySelectorAll('.cell')].at(-1); return !c.classList.contains('running') && !c.classList.contains('queued') && !!c.querySelector('.out').textContent; })()`, ms),
      out: () => ev(`[...document.querySelectorAll('.cell')].at(-1).querySelector('.out').textContent.trim()`),
      said: () => ev("window.__said"),
      ran: () => ev("window.__ran"),
    };
  };
  const DOWN = /^Downloading (.+?) \(first time only\)(?:: ([\d.]+) of ([\d.]+) MB(?:, (.+ left))?)?…?$/;

  at = "the page over a slow connection";
  rate = 130_000; // (its script alone, 0.7 MB or so packed, takes more than 5 s)
  const one = await page(), t0 = Date.now();
  ok(await one.go(), "the page's interpreter starts over the slow connection");
  const took = Date.now() - t0;
  ok(took > 4000 && !warned.some((w) => /runner did not start/.test(w)) && (await one.ev(`!!document.querySelector('iframe[sandbox="allow-scripts"]')`)), "…in the runner, though its script took longer than the frame's 3 s", { took, warned: warned.slice(0, 5) });
  const first = await one.said();
  ok(first.some((s) => s[1] === "Downloading Sagebrush…"), "…and the status line says what it waits for", first.map((s) => s[1]));

  at = "a Sage cell over a slow connection";
  rate = 600_000;
  asked.length = 0;
  await one.run("factor(2^32 + 1)");
  ok(await one.done(120000), "the Sage cell ends");
  const out = await one.out(), said = await one.said(), ran = await one.ran();
  ok(out === "641 * 6700417", "its answer is right", out);
  const lines = said.map((s) => ({ ms: s[0] - ran, status: s[1], text: s[2], bar: s[3], state: s[4], m: DOWN.exec(s[2]) }));
  const down = lines.filter((l) => l.m);
  console.log(`     (${asked.length} files; ${down.length} lines, the first after ${Math.round(down[0]?.ms)} ms, the last at ${Math.round(down.at(-1)?.ms)} ms)`);
  for (const l of [...down.filter((_, i) => i % Math.ceil(down.length / 8) === 0), ...lines.slice(-6)]) console.log(`     ${(l.ms / 1000).toFixed(1)} s ${l.state}: ${l.text} [${l.bar ?? "no bar"}] | ${l.status}`);
  ok(down.length > 20 && down[0].ms < 2000 && down.every((l) => l.m[1] === "Sage" && l.m[2]), "at once (its files are on their way since the language was chosen) it says that Sage is downloaded, with its figures", down[0]);
  ok(new Set(down.map((l) => l.m[3])).size === 1, "of one total from the beginning", [...new Set(down.map((l) => l.m[3]))]);
  ok(down.every((l, i) => l.bar !== null && l.bar <= 100 && (!i || l.bar >= down[i - 1].bar)) && down.at(-1).bar > 90, "the bar goes only forward, to its end and never past it", down.map((l) => l.bar));
  let still = 0;
  // (between the library and the engine Sage itself starts, which is said instead)
  for (let i = 1; i < down.length; i++) if (down[i].state === down[i - 1].state) still = Math.max(still, down[i].ms - down[i - 1].ms);
  ok(still < 2000, "…and doesn't stand still", still);
  const left = down.filter((l) => l.m[4]), end = down.at(-1).ms;
  const secs = (s) => (s === "a few seconds left" ? 5 : s === "about a minute left" ? 60 : Number(/about (\d+) s/.exec(s)?.[1] ?? NaN));
  ok(left.length > 3 && left.every((l) => { const real = (end - l.ms) / 1000; return Math.abs(secs(l.m[4]) - real) <= Math.max(6, real * 0.5); }), "a time left, near the real one", left.map((l) => [l.m[4], Math.round((end - l.ms) / 1000)]));
  ok(down.every((l) => l.status === "Downloading Sage…" || !/Downloading/.test(l.status)) && down.some((l) => /^Downloading Sage/.test(l.status)), "the status line has the step, without figures");
  ok(lines.some((l) => l.ms > down[0].ms && /^Starting/.test(l.text)), "then that it starts", lines.slice(-6).map((l) => l.text));
  const clock = lines.filter((l) => /^running… /.test(l.text)).map((l) => Number(/[\d.]+/.exec(l.text)[0])), final = lines.at(-1).text;
  ok((!clock.length || clock[0] < 3) && /^[\d.]+ ms$/.test(final) && parseFloat(final) > 0 && parseFloat(final) < end / 4, "the clock begins with the code: the download isn't in it", { clock: clock.slice(0, 3), final, download: end });

  at = "the page again, from the browser's cache";
  rate = 0;
  ok(await one.go(), "the page loaded again");
  await one.run("factor(2^32 + 3)");
  ok(await one.done(60000), "its Sage cell ends");
  const again = await one.said();
  ok(!again.some((s) => /Downloading|has stopped/.test(s[1] + s[2])), "from the browser's cache: no download is said", again.map((s) => s[2]));

  at = "a connection that stops";
  const two = await page();
  ok(await two.go(), "a new visitor's page");
  rate = 600_000;
  await two.run("factor(2^32 + 1)");
  ok(await two.until(`window.__said.some((s) => s[3] > 20)`, 30000), "a fifth of it is there");
  stopped = true;
  const halted = await two.until(`!!document.querySelector('.cell .dl-again:not([hidden])')`, 15000);
  const line = await two.ev(`document.querySelector('.cell .dl-line')?.textContent`);
  ok(halted && /^The download of Sage has stopped at [\d.]+ of [\d.]+ MB: nothing has come for a while\.$/.test(line), "the connection stops: said, with Try again", line);
  // (the old connections stay as dead as they are; new ones work)
  open.clear();
  stopped = false;
  rate = 5_000_000;
  const before = asked.length;
  await two.ev(`document.querySelector('.cell .dl-again:not([hidden])').click()`);
  ok(await two.done(60000), "Try again: the cell ends");
  ok((await two.out()) === "641 * 6700417" && asked.length > before, "…with the right answer, its files asked for anew", { out: await two.out(), before, after: asked.slice(before), open: [...open].map((o) => [o.path, o.sent, o.body.length]), sw: await two.ev("!!navigator.serviceWorker.controller"), said: (await two.said()).slice(-3) });
} catch (e) {
  ok(false, `${at}: ${e?.stack ?? e}`);
}
console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} checks passed`);
over(failures ? 1 : 0);
