// ci: web-runner order=597 chrome
// The sandboxed runner's library chunks tried again for a passing failure (web/stall-fetch.js fetchMovingRetried, by
// the page for the runner: web/notebook/runner-worker.js fetchFor; plan v3.24 §8.1 item 3, #5398). On the notebook
// page in the runner (Chromium's default), the first two requests for Sage's sources (lib/sage.src.*.json) are
// answered 503 by CDP Fetch, as a hub restart window would, with Cache-Control: public, max-age=60 and the browser's
// cache on (this Chromium doesn't keep them, so the cache bypass itself, cache: "reload" on each try again, is pinned
// by web/test-stall-fetch-retry.mjs), and the rest let through: a Sage cell still runs
// (factor(2^32 + 1) is 641 * 6700417), the page having asked again within its one fetch, 250 ms and then 1 s later.
// Without the retry (checked by building with RETRY_DELAYS_MS empty), the page's fetch answers the worker's first
// request with a failure at once, and the later requests are the library's own later attempts, not that schedule: the
// last check fails.
// Serve web/dist first (python3 web/serve.py PORT), then
//   SB_URL=http://127.0.0.1:PORT/ node web/test-runner-chunk-retry.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "./test-port.mjs";

const site = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "sb-chunk-retry-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
let failures = 0, count = 0;
const ok = (c, what) => { count++; console.log((c ? "ok   " : "FAIL ") + what); if (!c) failures++; };
let at = "starting Chrome";
setTimeout(() => { console.log(`FAIL the test did not end within 240 s; it was at: ${at}`); chrome.kill("SIGKILL"); process.exit(1); }, 240_000).unref();

const SRC = /\/lib\/sage\.src\.[0-9a-f]{16}\.json$/;
const FAIL_FIRST = 2;
const seen = []; // each Sage-source request: {at, answered}

try {
  const port = await devtoolsPort(profile);
  let targets;
  for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(100); } }
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map();
  const post = (method, params = {}, sessionId) => ws.send(JSON.stringify({ id: ++n, method, params, ...(sessionId ? { sessionId } : {}) }));
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
    if (m.method === "Fetch.requestPaused") {
      if (SRC.test(new URL(m.params.request.url).pathname)) {
        const fail = seen.length < FAIL_FIRST;
        seen.push({ at: Date.now(), answered: fail ? 503 : "through" });
        // (a 503 a cache may keep, as a hub's might be sent: a try again must go past the browser's cache)
        if (fail) return post("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 503, responseHeaders: [{ name: "Cache-Control", value: "public, max-age=60" }], body: "" }, m.sessionId);
      }
      post("Fetch.continueRequest", { requestId: m.params.requestId }, m.sessionId);
    }
  };
  const ev = async (expression, ms = 30000) => {
    const r = await Promise.race([send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }), sleep(ms).then(() => ({ timedOut: true }))]);
    if (r?.timedOut || r?.exceptionDetails) return undefined;
    return r?.result?.value;
  };
  const until = async (expr, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr, Math.max(1000, ms - (Date.now() - t0)))) return true; await sleep(200); } return false; };
  const last = `[...document.querySelectorAll('.cell')].filter((c) => c.querySelector('textarea').value.trim()).at(-1)`;

  await send("Network.enable");
  // (the browser's cache on, as it is for users: the 503s say they may be kept for a minute)
  await send("Network.setBypassServiceWorker", { bypass: true });
  await send("Page.enable");
  // (background loading off, web/preload.ts: the only Sage requests are the run's)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__sbPreloadOff = true;" });
  // (the page fetches the runner's chunks itself: its own requests are the ones to answer)
  await send("Fetch.enable", { patterns: [{ urlPattern: "*/lib/sage.src.*", requestStage: "Request" }] });
  at = "the page";
  await send("Page.navigate", { url: new URL("./", site).href });
  ok(await until("document.querySelector('#status')?.textContent.startsWith('ready')", 60000), "the page's interpreter is ready (the runner)");
  at = "Sage, its first two source requests answered 503";
  await ev("(() => { window.confirm = () => true; const m = document.querySelector('#mode'); m.value = 'sage'; m.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()");
  await ev(`(() => { const c = [...document.querySelectorAll('.cell')].at(-1); const ta = c.querySelector('textarea'); ta.value = 'factor(2^32 + 1)'; ta.dispatchEvent(new Event('input', { bubbles: true })); ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true })); return 1; })()`);
  const settled = `(() => { const c = ${last}; return !!c && !c.classList.contains('running') && !c.classList.contains('queued') && !!c.querySelector('.out').textContent; })()`;
  ok(await until(settled, 90000), "the run ends");
  const out = ((await ev(`${last}.querySelector('.out').textContent`, 5000)) ?? "").trim();
  ok(out === "641 * 6700417", `the Sage cell runs despite two 503s: ${JSON.stringify(out.slice(0, 300))}`);
  const gaps = seen.slice(1, 3).map((s, i) => s.at - seen[i].at);
  ok(seen.length >= 3 && seen[0].answered === 503 && seen[1].answered === 503 && seen[2].answered === "through", `…the page asked three times: ${JSON.stringify(seen.map((s) => s.answered))}`);
  ok(gaps.length === 2 && gaps[0] >= 200 && gaps[1] >= 900 && gaps[1] < 15000, `…after about 250 ms and 1 s (${gaps.join(", ")} ms)`);
  ws.close();
} catch (e) {
  failures++;
  console.log(`FAIL at ${at}: ${e?.stack ?? e}`);
} finally {
  chrome.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
console.log(failures ? `${failures} of ${count} failed` : `ok: the runner's chunks tried again, ${count} checks`);
process.exit(failures ? 1 : 0);
