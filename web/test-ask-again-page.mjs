// ci: web-runner order=597 chrome
// A wrong copy of a library file that the browser's own cache keeps (files under lib/ may be cached for a year) must not
// stay a failure for good.  A file whose bytes fail their check is asked of the server once more, past that cache, by
// the library's loader (web/lib-lazy.ts; in the sandbox by the page, web/notebook/runner-worker.js) and by an offline
// download (web/sw.js offlineKeep).  The server here gives a file wrong the first time, or always, and counts what
// reaches it: a second request in the count is one the browser's cache didn't answer.  Always wrong: exactly two
// requests, the file refused, the error saying so; once the server is right, the next use has the file.
//   bun web/build.ts && node web/test-ask-again-page.mjs      (CHROME=... for the browser)
import { spawn } from "node:child_process";
import { createServer, request } from "node:http";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, freePort } from "./test-port.mjs";
import { allowFiles } from "./test-allow.mjs";

const here = dirname(fileURLToPath(import.meta.url)), dist = join(here, "dist");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let failures = 0;
const ok = (c, what) => { console.log((c ? "ok   " : "FAIL ") + what); if (!c) failures++; };
const chunk = (name) => "/lib/" + readdirSync(join(dist, "lib")).find((f) => f.startsWith(`mod-${name}.src.`));
const packs = readdirSync(join(dist, "lib", "tzdata")).filter((f) => f.endsWith(".tzif")).map((f) => "/lib/tzdata/" + f);

// web/serve.py behind a server that counts a path's requests and gives the first `left` of them other bytes, with the
// site's own headers: one bit changed ("digest"), or one byte more ("size"); `sw`: false leaves out the service worker
const backPort = await freePort();
const back = spawn("python3", [join(here, "serve.py"), String(backPort)], { stdio: "ignore" });
const bad = new Map(), counts = new Map();
const count = (p) => counts.get(p) ?? 0;
const front = (sw) => new Promise((done) => {
  const s = createServer((q, a) => {
    const p = q.url.split("?")[0];
    counts.set(p, count(p) + 1);
    if (!sw && p === "/sw.js") return void a.writeHead(404).end();
    const b = bad.get(p), wrong = b && b.left-- > 0 ? b.how : null;
    const r = request({ port: backPort, path: q.url, method: q.method, headers: q.headers }, (res) => {
      const parts = [];
      res.on("data", (d) => parts.push(d));
      res.on("end", () => {
        let body = Buffer.concat(parts);
        if (wrong === "digest") body[body.length >> 1] ^= 1;
        if (wrong === "size") body = Buffer.concat([body, Buffer.from(" ")]);
        const headers = { ...res.headers };
        if (body.length) headers["content-length"] = String(body.length);
        a.writeHead(res.statusCode, headers).end(body);
      });
    });
    r.on("error", () => a.destroy());
    q.pipe(r);
  });
  s.listen(0, "127.0.0.1", () => done({ url: `http://127.0.0.1:${s.address().port}/`, close: () => (s.closeAllConnections(), s.close()) }));
});
const withSw = await front(true), noSw = await front(false);

const profile = mkdtempSync(join(tmpdir(), "sb-ask-again-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
let at = "starting Chrome";
const cleanup = () => { chrome.kill("SIGKILL"); back.kill(); withSw.close(); noSw.close(); try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} };
setTimeout(() => { console.log(`FAIL the test did not end within 240 s; it was at: ${at}`); cleanup(); process.exit(1); }, 240_000).unref();

try {
  const port = await devtoolsPort(profile);
  let targets;
  for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(100); } }
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(J({ id, method, params })); });
  const ev = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
  const until = async (f, ms) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(100)) if (await f()) return true; return false; };
  await send("Page.enable");
  // (background loading off, web/preload.ts: the requests counted are the import's own)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__sbPreloadOff = true; window.confirm = () => true;" });

  // a line of Python run in the page's kernel: its output
  const run = (code) => ev(`new Promise((done) => { let out = ""; sagebrush.kernel.execute(${J(code)}, { mode: "python" }, { start() {}, out(t) { out += t; }, display(b) { out += b["text/plain"] ?? ""; }, interact() {}, clear() {}, done() { done(out); }, stopped(m) { done("STOPPED " + m); } }); })`);
  async function open(where, url, controlled) {
    at = where;
    await send("Page.navigate", { url });
    await until(() => ev("document.querySelector('#status')?.textContent.startsWith('ready')"), 60000);
    if (controlled) { await until(() => ev("navigator.serviceWorker.ready.then(() => !!navigator.serviceWorker.controller)"), 30000); await send("Page.reload"); await sleep(500); await until(() => ev("document.querySelector('#status')?.textContent.startsWith('ready')"), 60000); }
    if (url.includes("runner=0")) { await allowFiles(send, ev); await until(() => ev("sagebrush.kernel.ready"), 60000); }
    const got = await ev("!!navigator.serviceWorker?.controller");
    ok(got === controlled, `${where}: the page is ready, ${controlled ? "with" : "without"} the service worker`);
  }
  async function healed(where, mod, print, want, how) {
    const p = chunk(mod.replace("_", "-"));
    bad.set(p, { left: 1, how });
    const before = count(p), out = String(await run(`import ${mod}\nprint(${print})`)).trim();
    ok(before === 0 && out === want && count(p) === 2, `${where}: ${mod} wrong once (${how}): asked of the server once more, and it works (${count(p)} requests): ${J(out.slice(0, 300))}`);
  }
  async function refused(where, mod, print, want) {
    const p = chunk(mod);
    bad.set(p, { left: Infinity, how: "digest" });
    const out = String(await run(`import ${mod}\nprint(${print})`));
    ok(/not the chunk this worker was built with \(tried twice\)/.test(out) && count(p) === 2, `${where}: ${mod} always wrong: refused, saying it was tried twice, after ${count(p)} requests: ${J(out.trim().slice(-260))}`);
    bad.delete(p);
    // (the page asks past the cache for one file at most every 10 s: web/notebook/runner-worker.js ASK_AGAIN_MS)
    await sleep(10500);
    const later = String(await run(`import ${mod}\nprint(${print})`)).trim();
    ok(later === want && count(p) === 3, `${where}: the server put right: the next use has ${mod}, after one more request (${count(p)}): ${J(later.slice(0, 300))}`);
  }

  await open("sandbox", noSw.url, false);
  await healed("sandbox", "colorsys", "colorsys.rgb_to_hsv(1, 0, 0)", "(0.0, 1.0, 1)", "digest");
  await open("sandbox, service worker", withSw.url, true);
  await healed("sandbox, service worker", "calendar", "calendar.isleap(2028)", "True", "digest");
  await refused("sandbox, service worker", "statistics", "statistics.mean([1, 3])", "2");
  // (the zone data's index, which the page itself checks)
  const index = "/" + JSON.parse(readFileSync(join(dist, "runner-fetch.json"), "utf8")).tzIndex.file;
  bad.set(index, { left: 1, how: "digest" });
  const zone = String(await run("import zoneinfo, datetime\nprint(zoneinfo.ZoneInfo('Asia/Tokyo').utcoffset(datetime.datetime(2026, 7, 1)))")).trim();
  ok(zone === "9:00:00" && count(index) === 2, `sandbox, service worker: the zone data's index wrong once: asked once more (${count(index)} requests): ${J(zone.slice(0, 300))}`);

  await open("plain worker", noSw.url + "?runner=0", false);
  await healed("plain worker", "difflib", "difflib.SequenceMatcher(None, 'ab', 'ab').ratio()", "1.0", "digest");
  await open("plain worker, service worker", withSw.url + "?runner=0", true);
  await healed("plain worker, service worker", "uuid", "uuid.UUID(int=5).int", "5", "size");

  // an offline download, by the service worker
  at = "offline download";
  const api = (msg) => ev(`new Promise((done) => { const c = new MessageChannel(); c.port1.onmessage = (e) => { const m = e.data; if (${msg.offline !== "fetch"} || m.error || m.done || m.failed) done(m); }; navigator.serviceWorker.controller.postMessage(${J(msg)}, [c.port2]); setTimeout(() => done({ timeout: true }), 60000); })`);
  const build = /^const VERSION = "([0-9a-f]{16})";$/m.exec(readFileSync(join(dist, "sw.js"), "utf8"))[1];
  const isKept = (p) => ev(`caches.match(${J(p)}).then((r) => !!r)`);
  const fresh = packs.filter((p) => count(p) === 0), [once, longer, always] = fresh;
  bad.set(once, { left: 1, how: "digest" });
  bad.set(longer, { left: 1, how: "size" });
  bad.set(always, { left: Infinity, how: "digest" });
  const r = await api({ offline: "fetch", build, items: ["tzdata"] });
  ok(J(r?.failed) === J([{ path: always.slice(1), reason: "digest", tries: 2 }]), `offline download: only the file that is always wrong fails, tried twice: ${J(r)}`);
  ok(count(once) === 2 && count(longer) === 2 && count(always) === 2, `offline download: two requests for each wrong file (${[once, longer, always].map(count)})`);
  ok((await isKept(once)) && (await isKept(longer)) && !(await isKept(always)), "offline download: the two put right are kept, the wrong one isn't");
  bad.clear();
  const r2 = await api({ offline: "fetch", build, items: ["tzdata"] });
  ok(r2?.done === true && (await isKept(always)) && count(always) === 3, `offline download: the server put right, the next download completes: ${J(r2)}`);
} catch (e) {
  ok(false, `${at}: ${e?.stack ?? e}`);
} finally {
  cleanup();
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
