// ci: web-sync.2 order=30 chrome
// A first visit, offline afterwards (web/sw.js): the library's chunks the
// page fetched before the service worker controlled it are kept, once it
// does (the page tells it which: web/notebook/worker-kernel.js), so the
// next visit imports them offline.  Before, a visitor who imported json and
// went offline could not import it again once the browser's HTTP cache no
// longer had its chunk (cleared here).  The page's registration is held
// back until Python has imported, so those chunks are fetched past the
// service worker every time.  Also: what the service worker does with what
// it is told, which is only a name of one of this build's chunks; anything
// else is ignored, fetching nothing, and a chunk it can't fetch or whose
// bytes are not the build's is not kept, quietly.  With the runner (the
// site's) and without it (?runner=0).  And a chunk that isn't kept with the
// rest (networkx, kept once used) or not at all (Sprig's, online only) takes
// nothing from the others: the page leaves the online-only one out of what it
// tells, and from an older page, which didn't, the service worker keeps the rest.
//
//   bun web/build.ts && node web/test-pwa-first-visit.mjs      (CHROME=... for the browser)
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort, startServe } from "./test-port.mjs";
import { allowFiles } from "./test-allow.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (cond, name) => { console.log((cond ? "ok   " : "FAIL ") + name); if (!cond) failures++; };
const here = new URL(".", import.meta.url).pathname;
const chunks = readdirSync(join(here, "dist", "lib"));
const chunk = (prefix) => "lib/" + chunks.find((f) => f.startsWith(prefix));
setTimeout(() => { console.log("FAIL the test did not end within 400 s"); process.exit(1); }, 400_000).unref();

// web/dist (web/serve.py) behind a proxy that records each path asked for,
// and answers some with other bytes.  serve.py picks its own port and says it
// once it is listening (startServe, web/test-port.mjs: bounded, and the child
// killed if it fails), as in test-pwa-update.mjs since #103; anything that
// fails after it started stops it again.
function site() {
  return (async () => {
    let server = null, front = null;
    try {
      const serve = startServe(() => (server = spawn("python3", [join(here, "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] })));
      const upstream = await serve.port;
      const asked = [], tamper = new Set();
      front = createServer((req, res) => {
        const path = new URL(req.url, "http://x").pathname;
        asked.push(path);
        const up = request({ host: "127.0.0.1", port: upstream, path: req.url, method: req.method, headers: req.headers }, (r) => {
          if (tamper.has(path) && r.statusCode === 200) {
            r.resume();
            const h = { ...r.headers };
            delete h["content-length"]; delete h["etag"]; delete h["last-modified"];
            res.writeHead(200, h);
            return res.end('{"build":"not this one","group":"x","kind":"src","files":{}}');
          }
          res.writeHead(r.statusCode, r.headers);
          r.pipe(res);
        });
        up.on("error", () => { res.destroy(); });
        req.pipe(up);
      });
      await new Promise((resolve, reject) => { front.once("error", reject); front.listen(0, "127.0.0.1", resolve); });
      const stop = () => new Promise((r) => { server.kill(); front.closeAllConnections?.(); front.close(() => r()); });
      return { url: `http://127.0.0.1:${front.address().port}/`, asked, tamper, stop };
    } catch (e) {
      server?.kill("SIGKILL");
      if (front) { front.closeAllConnections?.(); front.close(); }
      throw e;
    }
  })();
}

// `first`: a first visit that runs `first.code`, and then only what is kept of it: `first.online`, the chunk of it that is
// online only; `first.older`, that chunk told all the same, as an older page does
async function visit(variant, first = null) {
  const s = await site();
  const profile = mkdtempSync(join(tmpdir(), "sb-pwa1-"));
  let cdpPort = 0;
  const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
  cdpPort = await devtoolsPort(profile);
  let targets;
  for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json(); break; } catch { await sleep(100); } }
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0; const waiting = new Map(), errors = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text);
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
  const until = async (expr, ms = 30000) => { for (let i = 0; i < ms / 100; i++) { if (await ev(expr)) return true; await sleep(100); } return false; };
  const ready = () => until("document.querySelector('#status')?.textContent.startsWith('ready')", 60000);
  async function runCode(code) {
    const k = await ev(`(() => { const cs = [...document.querySelectorAll('.cell')]; if (cs.at(-1).querySelector('textarea').value.trim()) document.querySelector('#add').click(); return document.querySelectorAll('.cell').length - 1; })()`);
    const c = `document.querySelectorAll('.cell')[${k}]`;
    await ev(`(() => { const c = ${c}; const ta = c.querySelector('textarea'); ta.value = ${JSON.stringify(code)}; ta.dispatchEvent(new Event('input', {bubbles: true})); c.querySelector('[data-a=run]').click(); })()`);
    await until(`${c}.querySelector('.time').textContent.endsWith(' ms')`, 120000);
    return String(await ev(`${c}.querySelector('.out').textContent`));
  }
  const keptExpr = (path) => `(async () => { for (const name of await caches.keys()) { if (!name.startsWith("sagebrush-")) continue; const c = await caches.open(name); if ((await c.keys()).some((r) => new URL(r.url).pathname === ${JSON.stringify("/" + path)})) return true; } return false; })()`;
  const kept = (path) => ev(keptExpr(path));
  const tell = (data) => ev(`(() => { navigator.serviceWorker.controller.postMessage(${data}); return true; })()`);
  const name = first ? `${first.name}:` : `${variant || "runner"}:`;
  async function firstOnly() {
    let out = await runCode(first.code + "\nprint(json.dumps([1]))");
    ok(out.includes("[1]") && (await ev("navigator.serviceWorker.controller === null")) && s.asked.includes("/" + first.chunk), `${name} its imports run, its chunk fetched past the service worker: ` + JSON.stringify(out));
    await ev("window.__releaseSW()");
    ok(await until("navigator.serviceWorker.controller !== null && window.__told.length > 0", 60000), `${name} the service worker controls the page, and is told the chunks`);
    const batches = await ev("window.__told"), told = [...new Set(batches.flat())], rest = told.filter((f) => f !== first.online);
    ok(rest.length > 2 && batches[0].length === told.length && told.includes(first.chunk) === (first.chunk !== first.online || !!first.older), `${name} they are told together, ${batches[0].length} of them, ${told.includes(first.chunk) ? "with" : "without"} ${first.chunk}`);
    // (kept with the build's files, or, kept once used, by its digest in the store of those)
    const keptOf = `(async () => { const all = []; for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) all.push(new URL(r.url).pathname); return ${JSON.stringify(told)}.filter((f) => all.includes("/" + f) || all.some((p) => p.startsWith("/kept/" + /\\.([0-9a-f]{16})\\.json$/.exec(f)[1]))); })()`;
    await until(`${keptOf}.then((k) => k.length >= ${rest.length})`, 20000);
    const have = (await ev(keptOf)) ?? [];
    ok(rest.every((f) => have.includes(f)), `${name} each of those this build keeps is kept: ${have.length} of ${rest.length}`);
    if (first.online) ok(!(await kept(first.online)), `${name} the one that is online only isn't`);
    await s.stop();
    ok((await fetch(s.url).then(() => "up", () => "down")) === "down", `${name} the server is stopped`);
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: held });
    await send("Network.enable");
    await send("Network.clearBrowserCache");
    await send("Page.reload", { ignoreCache: false });
    await sleep(1500);
    ok(await ready(), `${name} offline, the notebook loads`);
    await allowFiles(send, ev);
    const code = "import json\nprint(json.dumps({'a': 1}))";
    out = await runCode(code);
    if (/Run it again/.test(out)) out = await runCode(code);
    ok(out.includes('{"a": 1}'), `${name} offline, import json works: ` + JSON.stringify(out));
    ok(!errors.length, `${name} no exceptions on the page: ` + JSON.stringify(errors));
  }
  let held;
  try {
    await send("Page.enable");
    await send("Runtime.enable");
    // (the page's registration held until released: its first chunks go past the service worker)
    const { identifier } = await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
      let release; const gate = new Promise((r) => (release = r)); window.__releaseSW = () => release();
      const reg = ServiceWorkerContainer.prototype.register;
      ServiceWorkerContainer.prototype.register = function (...a) { return gate.then(() => reg.apply(this, a)); };
      const post = ServiceWorker.prototype.postMessage, more = ${JSON.stringify(first?.older ? [first.online] : [])};
      window.__told = [];
      ServiceWorker.prototype.postMessage = function (m, ...a) {
        if (m?.keep && more.length) m = { keep: [...more, ...m.keep] };
        if (m?.keep) window.__told.push(m.keep);
        return post.call(this, m, ...a);
      };
    })()` });
    held = identifier;
    await send("Page.navigate", { url: s.url + variant });
    ok(await ready(), `${name} the notebook is ready`);
    // (every notebook starts with file changes off, confinement 1b: without the runner, Python runs in the page only
    // once they are allowed)
    if (variant) await allowFiles(send, ev);
    ok((await ev("typeof window.__releaseSW")) === "function" && (await ev("navigator.serviceWorker.getRegistrations().then((r) => r.length)")) === 0, `${name} (its service worker's registration is held back)`);
    if (first) return await firstOnly();
    let out = await runCode("import fractions, json\nprint(fractions.Fraction(1, 3), json.dumps([1]))");
    ok(out.includes("1/3 [1]") && (await ev("navigator.serviceWorker.controller === null")), `${name} Python imports on a first visit, no service worker yet: ` + JSON.stringify(out));
    const core = [chunk("core.src."), chunk("core.pre.")];
    ok(core.every((c) => s.asked.includes("/" + c)), `${name} (its core chunks were fetched)`);
    await ev("window.__releaseSW()");
    ok(await until("navigator.serviceWorker.controller !== null", 60000), `${name} the service worker installs and controls the page`);
    ok(await until(`Promise.all([${core.map(keptExpr).join(", ")}]).then((a) => a.every(Boolean))`, 30000), `${name} the chunks fetched before it controlled the page are kept`);

    // what the service worker is told: only names of this build's chunks
    await sleep(500);
    const before = s.asked.length;
    const magmaSrc = chunk("magma.src."), magmaPre = chunk("magma.pre."), matlabSrc = chunk("matlab.src.");
    const fake = magmaSrc.replace(/\.[0-9a-f]{16}\.json$/, ".0000000000000000.json");
    const bad = [
      ["a name no chunk of this build has", `{ keep: [${JSON.stringify(fake)}] }`],
      ["paths that are not chunks", `{ keep: ["sw.js", "index.html", "../lib/x.json", "/etc/passwd"] }`],
      ["a chunk at another origin", `{ keep: [${JSON.stringify("https://example.com/" + magmaSrc)}] }`],
      ["a chunk with a query", `{ keep: [${JSON.stringify(magmaSrc + "?x=1")}] }`],
      // (the files kept once used that are no chunks count too: fewer than 20)
      ["more names than there are files to keep", `{ keep: Array(${chunks.length + 20}).fill(${JSON.stringify(magmaSrc)}) }`],
      ["not a list", `{ keep: ${JSON.stringify(magmaSrc)} }`],
      ["a list with a non-string", `{ keep: [${JSON.stringify(magmaSrc)}, 42] }`],
      ["a good name beside a bad one", `{ keep: [${JSON.stringify(magmaSrc)}, "sw.js"] }`],
    ];
    for (const [, data] of bad) await tell(data);
    await sleep(2000);
    const asked = s.asked.slice(before);
    ok(asked.length === 0, `${name} told what is not a list of this build's chunks, it fetches nothing: ` + JSON.stringify(asked) + " (" + bad.map((b) => b[0]).join("; ") + ")");
    ok(!(await kept(magmaSrc)), `${name} ...and keeps nothing`);
    // (a good name alone: fetched and kept)
    await tell(`{ keep: [${JSON.stringify(matlabSrc)}] }`);
    ok(await until(keptExpr(matlabSrc), 15000), `${name} told a chunk of this build, it keeps it`);
    // (its bytes not the build's: not kept)
    s.tamper.add("/" + magmaSrc);
    await tell(`{ keep: [${JSON.stringify(magmaSrc)}] }`);
    for (let i = 0; i < 50 && !s.asked.includes("/" + magmaSrc); i++) await sleep(100);
    await sleep(1000);
    ok(s.asked.includes("/" + magmaSrc) && !(await kept(magmaSrc)), `${name} a chunk whose bytes are not the build's is fetched but not kept`);
    s.tamper.clear();

    // offline: the next visit imports them
    await s.stop();
    ok((await fetch(s.url).then(() => "up", () => "down")) === "down", `${name} the server is stopped`);
    // (a chunk it can't fetch now: not kept, nothing else changes)
    await tell(`{ keep: [${JSON.stringify(magmaPre)}] }`);
    await sleep(1000);
    ok(!(await kept(magmaPre)), `${name} offline, a chunk it can't fetch is not kept, quietly`);
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
    // (the browser's HTTP cache cleared, which would otherwise answer for an
    // immutable chunk as long as it keeps it: only the service worker's copy)
    await send("Network.enable");
    await send("Network.clearBrowserCache");
    await send("Page.reload", { ignoreCache: false });
    await sleep(1500);
    ok(await ready(), `${name} offline, the notebook loads`);
    // (offline the runner's sandbox doesn't start, so here too Python runs in the page, with file changes allowed)
    await allowFiles(send, ev);
    out = await runCode("import fractions, json\nprint(fractions.Fraction(2, 4), json.dumps({'a': 1}))");
    // (the runner's sandbox doesn't start offline: the first run says so, and running again runs in the page, as a
    // person does)
    if (/Run it again/.test(out)) out = await runCode("import fractions, json\nprint(fractions.Fraction(2, 4), json.dumps({'a': 1}))");
    ok(out.includes('1/2 {"a": 1}'), `${name} offline, the modules imported on the first visit import again: ` + JSON.stringify(out));
    ok(!errors.length, `${name} no exceptions on the page: ` + JSON.stringify(errors));
  } finally {
    ws.close();
    chrome.kill("SIGKILL");
    await s.stop().catch(() => {});
    await sleep(300);
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

await visit("");
await visit("?runner=0");
const NETWORKX = chunk("pkg-pypi-networkx.src."), SPRIG = chunk("sprig.src.");
await visit("", { name: "networkx", code: "import json, networkx", chunk: NETWORKX });
await visit("", { name: "an online-only chunk", code: "import json, _sprig", chunk: SPRIG, online: SPRIG });
await visit("", { name: "an online-only chunk, an older page", code: "import json, _sprig", chunk: SPRIG, online: SPRIG, older: true });
console.log(failures ? `${failures} failures` : "all passed");
process.exit(failures ? 1 : 0);
