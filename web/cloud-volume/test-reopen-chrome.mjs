// ci: web-runner order=496 runner=bun chrome
// A cloud drive reopened while the server doesn't answer whether it's gone, in Chrome over real HTTP
// (web/workspace/cloud-boot.ts): after 5 s the drive is opened as usual, and what the next request is told is said at
// once. Chrome keeps a second request for the same address waiting behind the first for up to 20 s, which a fetch made
// up in a test (test-recreate.mjs) doesn't show. Access (token) unanswered, then the drive's own config.
//   CHROME=google-chrome bun web/cloud-volume/test-reopen-chrome.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VID = "a".repeat(26);
const out = mkdtempSync(join(tmpdir(), "sb-cloud-reopen-"));
const built = await Bun.build({ entrypoints: [join(here, "../workspace/cloud-boot.ts")], outdir: out, naming: "boot.js", target: "browser", format: "esm" });
if (!built.success) {
  console.error(built.logs.join("\n"));
  process.exit(1);
}
// (the workspace: this drive's folder, and nothing written)
const page = `<!doctype html><meta charset="utf-8"><title>reopen test</title><div id="line"></div><script type="module">
import { bootCloud } from "/boot.js";
const entry = (path) => ({ path, kind: "folder", fid: "f" + path, created: 1, ref: null });
const ws = { identity: { workspace: "w", generation: 1 }, mkdir: async (p) => entry(p), stat: async (p) => entry(p), list: async () => [], watch: () => () => {} };
window.asked = 0;
window.t0 = performance.now();
bootCloud(ws, { search: location.search, device: "here", mount: document.getElementById("line"), ask: () => { asked++; return false; } }).then(() => { window.ended = "opened"; }, (e) => { window.ended = String(e?.status ?? e); });
</script>`;
// (the first request for what hangs is never answered; every later one is refused)
let hang = "token", got = [];
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 120, fetch: (req) => {
  const p = new URL(req.url).pathname;
  if (p === "/") return new Response(page, { headers: { "content-type": "text/html" } });
  if (p === "/boot.js") return new Response(readFileSync(join(out, "boot.js")), { headers: { "content-type": "text/javascript" } });
  const what = p.endsWith("/token") ? "token" : p.endsWith("/config") ? "config" : p.split("/").pop();
  got.push([what, Date.now()]);
  if (what === hang && got.filter((g) => g[0] === what).length === 1) return new Promise(() => {});
  if (what === "token" && hang !== "token") return Response.json({ token: "t", expires_ms: Date.now() + 3600_000 });
  if (what === "keys") return Response.json({ keys: ["0".repeat(64)] });
  return Response.json({ error: { code: "forbidden", message: "no access" } }, { status: 403 });
} });

let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-cloud-reopen-chrome-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
// (the whole suite bounded: past 120 s it fails, Chrome killed)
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
  for (hang of ["token", "config"]) {
    got = [];
    await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/?cloud=${VID}&hang=${hang}` });
    const dialog = await until(() => ev("!!document.querySelector('dialog[open] input')").catch(() => false), 20000);
    const waited = await ev("performance.now() - t0");
    check(dialog && waited >= 4900 && waited < 9000, `${hang} unanswered: the passphrase asked for after 5 s: ` + JSON.stringify({ dialog, waited }));
    const at = Date.now();
    await ev(`(() => { const d = document.querySelector("dialog"); d.querySelector("input").value = "p"; d.querySelector("button").click(); return 1; })()`);
    const ended = await until(() => ev("window.ended !== undefined"), 10000);
    const r = await ev("({ ended: window.ended ?? null, line: document.getElementById('line').textContent, asked })");
    const later = got.filter((g) => g[0] === hang).slice(1).map((g) => g[1] - at);
    check(ended && r.ended === "403" && /couldn't sync/.test(r.line) && r.asked === 0, `${hang} refused once it's asked for again: said, nothing else asked: ` + JSON.stringify(r));
    check(later.length >= 1 && later[0] < 3000, `${hang} asked for again at once, not kept behind the unanswered request: ` + JSON.stringify({ later, got: got.map((g) => g[0]) }));
  }
  check(errors.length === 0, "no error on the page: " + JSON.stringify(errors));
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
console.log(`ok: a cloud drive reopened while the server doesn't answer, ${checks} checks`);
process.exit(0);
