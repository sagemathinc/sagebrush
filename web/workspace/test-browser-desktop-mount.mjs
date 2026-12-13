// ci: web-runner order=481 runner=bun chrome
// The file sidebar (web/workspace/browser.ts) mounted in the desktop app (#3620): with the app's markers set
// (__SB_DESKTOP_APP__, __TAURI_INTERNALS__), it opens and lists the files. A local named like the imported inApp and
// read in its own initializer threw a ReferenceError there, before the first list. The sidebar's refresh order (an
// older list never drawn over a newer one) is a unit test now, without a browser: test-refresh-serial.mjs.
//   CHROME=google-chrome bun web/workspace/test-browser-desktop-mount.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the page: the sidebar, on a workspace whose list() reads the files at once and answers when told
const out = mkdtempSync(join(tmpdir(), "sb-desktop-mount-"));
const built = await Bun.build({ entrypoints: [join(here, "browser.ts")], outdir: out, naming: "browser.js", target: "browser", format: "esm" });
if (!built.success) {
  console.error(built.logs.join("\n"));
  process.exit(1);
}
writeFileSync(join(out, "index.html"), `<!doctype html><meta charset="utf-8"><title>sidebar desktop mount test</title><div id="box" style="width:272px;height:600px"></div>
<script type="module">
import { mountBrowser } from "/browser.js";
const now = Date.now();
const entry = (p) => ({ path: p, kind: "notebook", ref: "id" + p, mode: "python", created: now, updated: now, made: "person" });
const files = ["/w.ipynb", "/x.ipynb", "/y.ipynb", "/z.ipynb"];
const ws = new Proxy({
  list: () => Promise.resolve(files.map(entry)),
  watch: () => () => {},
  contentIds: async () => ({ notebook: new Set(), board: new Set() }),
  pathOf: () => null,
}, { get: (t, k) => (k in t ? t[k] : async () => null) });
window.mountBrowser = mountBrowser;
window.ws = ws;
window.ready = true;
</script>`);
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
  const p = new URL(req.url).pathname;
  if (p === "/") return new Response(readFileSync(join(out, "index.html")), { headers: { "content-type": "text/html" } });
  if (p === "/browser.js") return new Response(readFileSync(join(out, "browser.js")), { headers: { "content-type": "text/javascript" } });
  return new Response("not found", { status: 404 });
} });

let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-desktop-mount-chrome-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
// (the whole suite bounded too: past 120 s it fails, Chrome killed)
setTimeout(() => { console.error("FAIL: the suite didn't end in 120 s"); try { chrome.kill("SIGKILL"); } catch {} process.exit(1); }, 120_000).unref();
const fails = [];
let checks = 0;
const check = (ok, what) => { checks++; if (!ok) fails.push(what); };
try {
  if (!port) port = await devtoolsPort(profile);
  let targets;
  for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.some((x) => x.type === "page")) break; } catch {} await sleep(100); }
  const page = targets?.find((x) => x.type === "page");
  if (!page) throw new Error("Chrome showed no page in 30 s");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  // (every wait bounded: the socket's open, each call (CALL_MS), and a closed or failed socket ends every call waiting)
  const CALL_MS = 15000;
  await new Promise((ok, no) => { const t = setTimeout(() => no(new Error("the DevTools socket didn't open in 10 s")), 10000); ws.onopen = () => { clearTimeout(t); ok(); }; ws.onerror = () => { clearTimeout(t); no(new Error("the DevTools socket failed to open")); }; });
  let n = 0;
  const waiting = new Map(), errors = [];
  const endAll = (why) => { for (const [, w] of waiting) w.no(new Error(why)); waiting.clear(); };
  ws.onclose = () => endAll("the DevTools socket closed");
  ws.onerror = () => endAll("the DevTools socket failed");
  const send = (method, params = {}) => new Promise((ok, no) => {
    const id = ++n, t = setTimeout(() => { waiting.delete(id); no(new Error(`${method} got no answer in ${CALL_MS} ms`)); }, CALL_MS);
    waiting.set(id, { ok: (v) => { clearTimeout(t); ok(v); }, no: (e) => { clearTimeout(t); no(e); } });
    ws.send(JSON.stringify({ id, method, params }));
  });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id).ok(m.result ?? m.error); waiting.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text);
  };
  await send("Runtime.enable");
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r?.result?.value; };
  const until = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await sleep(100); } return false; };
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  check(await until(() => ev("window.ready === true").catch(() => false), 30000), "the page loaded");
  // the desktop app's markers (#3620): the sidebar mounted with them set opens and lists the files (a local named
  // like the imported inApp and read in its own initializer threw a ReferenceError there, before the first list)
  const inApp = await ev(`(async () => {
    window.__SB_DESKTOP_APP__ = true;
    window.__TAURI_INTERNALS__ = { invoke: () => Promise.resolve(null), transformCallback: () => 0 };
    const box = document.createElement("div");
    box.style.cssText = "width:272px;height:400px";
    document.body.append(box);
    try {
      const b2 = mountBrowser(box, { ws, current: () => undefined, open: () => {} });
      await b2.refresh();
      return [...box.querySelectorAll(".frow[data-sel]")].map((r) => r.dataset.path);
    } catch (e) { return "threw: " + e; }
  })()`);
  check(Array.isArray(inApp) && JSON.stringify(inApp) === JSON.stringify(["/w.ipynb", "/x.ipynb", "/y.ipynb", "/z.ipynb"]), "in the desktop app (its markers set), the sidebar mounts and lists the files: " + JSON.stringify(inApp));
  for (const e of errors) fails.push("page error: " + e);
  ws.close();
} catch (e) {
  fails.push("threw: " + (e?.stack ?? e));
} finally {
  chrome.kill();
  server.stop(true);
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  rmSync(out, { recursive: true, force: true });
}
if (fails.length) {
  console.error(`FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  "));
  process.exit(1);
}
console.log(`ok: the sidebar mounts and lists in the desktop app, ${checks} checks`);
process.exit(0);
