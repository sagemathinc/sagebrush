// ci: web-sync.2 order=52 chrome
// A package file's tries again (web/sw.js pkgFetchRetried, #5847) end when the page gives its fetch up (PR #10324
// review): the runner closed at 100 ms, the origin's first answer a 503 at 180 ms, then a 503 and the right bytes if
// asked again.  Chromium doesn't abort the fetch event's request.signal when the page aborts its fetch, so the page
// says so ({pkgGiveUp: url}, web/notebook/runner-worker.js fetchFor): then the origin is asked once and nothing is
// kept.  The control, the same without the message: asked three times and kept.  Also: with nothing given up, a 503
// and then the bytes are served after one try again; and (round 2) the same give-up at a URL over 300 characters, the
// page and its service worker under a deep scope.
// The service worker is web/sw.js with an empty build (no shell, no lazy files), served here with the page.
//   node web/test-sw-pkg-giveup.mjs      (CHROME=... for the browser)
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort, freePort } from "./test-port.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, count = 0;
const ok = (cond, name) => { count++; console.log((cond ? "ok   " : "FAIL ") + name); if (!cond) failures++; return cond; };
const SW = readFileSync(new URL("./sw.js", import.meta.url), "utf8").replace('"__VERSION__"', '"0000000000000000"').replace("__SHELL__", "[]")
  .replace("__LAZY__", "[]").replace("__PAGES__", "{}").replace("__MOVED__", "[]").replace("__EXTRAS__", "{}").replace("__KEPT_ONCE__", "[]").replace("__DIGESTS__", "{}").replace("__STALL_LIMIT_MS__", "30000");
// (relative: at / the scope is /, at DEEP it is DEEP)
const PAGE = "<!doctype html><title>t</title><script>navigator.serviceWorker.register('sw.js')</script>";
const DEEP = "/" + "d".repeat(300) + "/";

// (each package file's answers in turn: [delay ms, status]; then the bytes, at once)
const BODY = (k) => JSON.stringify({ file: k, pad: "x".repeat(1000) });
const files = {}, asked = {};
for (const k of ["given-up", "control", "served", "given-up-long"]) {
  const d = createHash("sha256").update(BODY(k)).digest("hex");
  files[d] = { k, answers: [[180, 503], [0, 503]] };
  asked[k] = 0;
}
const server = http.createServer((q, r) => {
  let p = new URL(q.url, "http://x").pathname;
  if (p.startsWith(DEEP)) p = p.slice(DEEP.length - 1);
  if (p === "/sw.js") return r.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-store" }).end(SW);
  const m = /^\/pkg\/([0-9a-f]{64})\.json$/.exec(p);
  if (m && files[m[1]]) {
    const f = files[m[1]], a = f.answers[asked[f.k]++];
    if (!a) return r.writeHead(200, { "content-type": "application/json" }).end(BODY(f.k));
    return void setTimeout(() => r.writeHead(a[1]).end(), a[0]);
  }
  r.writeHead(200, { "content-type": "text/html" }).end(PAGE);
});
const port = await freePort();
await new Promise((res) => server.listen(port, "127.0.0.1", res));
const profile = mkdtempSync(join(tmpdir(), "sb-sw-giveup-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
// (the profile removed once Chrome has exited: before, it may still be writing there)
const cleanup = async () => {
  server.close();
  if (chrome.exitCode === null && chrome.signalCode === null) await new Promise((r) => { chrome.once("exit", r); setTimeout(r, 5000).unref(); chrome.kill(); });
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
};
setTimeout(() => { console.log("FAIL the run did not finish in 120 s"); cleanup().finally(() => process.exit(1)); }, 120_000).unref();

try {
  const cdpPort = await devtoolsPort(profile);
  let targets;
  for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json(); break; } catch { await sleep(100); } }
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
  const until = async (f, ms) => { for (let i = 0; i < ms / 100; i++) { if (await f()) return true; await sleep(100); } return false; };
  const url = (k) => `http://127.0.0.1:${port}${k.endsWith("-long") ? DEEP : "/"}pkg/${Object.keys(files).find((d) => files[d].k === k)}.json`;
  const kept = (k) => ev(`caches.open("sb-pkg-v1").then((c) => c.match(${JSON.stringify(url(k))})).then((r) => !!r)`);
  // (the page's fetch, given up at `abortMs` as the runner's are when it closes, telling the service worker if `tell`)
  const get = (k, abortMs, tell) => ev(`new Promise((resolve) => {
    const u = ${JSON.stringify(url(k))}, ac = new AbortController();
    if (${abortMs}) setTimeout(() => { ac.abort(); if (${tell}) navigator.serviceWorker.controller.postMessage({ pkgGiveUp: u }); }, ${abortMs});
    fetch(u, { signal: ac.signal, redirect: "error", credentials: "omit" }).then((r) => r.status === 200 ? r.text() : "HTTP " + r.status).then(resolve, (e) => resolve(String(e.name)));
  })`);

  await send("Page.navigate", { url: `http://127.0.0.1:${port}/` });
  let controlled = await until(async () => (await ev("!!navigator.serviceWorker?.controller")) === true, 15000);
  if (!controlled) { await send("Page.reload"); controlled = await until(async () => (await ev("!!navigator.serviceWorker?.controller")) === true, 30000); }
  ok(controlled, "the page is controlled by web/sw.js");

  const given = await get("given-up", 100, true);
  await sleep(2500);
  ok(given === "AbortError" && asked["given-up"] === 1 && !(await kept("given-up")), `given up at 100 ms and said so: the origin asked once (${asked["given-up"]}), nothing kept; the page saw ${given}`);

  const control = await get("control", 100, false);
  const keptControl = await until(() => kept("control"), 5000);
  ok(control === "AbortError" && asked.control === 3 && keptControl, `control, given up without saying so: the origin asked ${asked.control} times (3), the bytes kept (${keptControl})`);

  const served = await get("served", 0, false);
  ok(served === BODY("served") && asked.served === 3, `not given up: two 503s, then the bytes served (${asked.served} requests)`);

  await send("Page.navigate", { url: `http://127.0.0.1:${port}${DEEP}` });
  let deep = await until(async () => (await ev("navigator.serviceWorker?.controller?.scriptURL ?? ''")).includes(DEEP), 15000);
  if (!deep) { await send("Page.reload"); deep = await until(async () => (await ev("navigator.serviceWorker?.controller?.scriptURL ?? ''")).includes(DEEP), 30000); }
  ok(deep, "a page under the deep scope is controlled by its own web/sw.js");
  const long = await get("given-up-long", 100, true);
  await sleep(2500);
  ok(url("given-up-long").length > 300 && long === "AbortError" && asked["given-up-long"] === 1 && !(await kept("given-up-long")), `a ${url("given-up-long").length}-character URL given up at 100 ms and said so: the origin asked once (${asked["given-up-long"]}), nothing kept; the page saw ${long}`);
} catch (e) {
  ok(false, "the run: " + (e?.stack ?? e));
} finally {
  await cleanup();
}
console.log(failures ? `${failures} of ${count} failed` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
