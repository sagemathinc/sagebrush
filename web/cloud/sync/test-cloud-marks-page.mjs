// ci: web-sync.10 order=48 runner=bun chrome
// Files of My files listed in this browser without their contents, in the real workspace (web/workspace/contents.ts, api.ts)
// in headless Chromium: what such a file refuses, and what a rename, Trash, a fetch and letting go leave of it (rules, in
// marks-page.js); then marks-model.mjs's random runs, each of its two browsers a workspace of its own here.
//   [SEED=<n> ROUNDS=1 LOG=1] CHROME=chromium bun web/cloud/sync/test-cloud-marks-page.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, copyFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const site = mkdtempSync(join(tmpdir(), "sb-marks-site-"));
const built = await Bun.build({ entrypoints: [join(here, "marks-page-entry.ts")], outdir: site, naming: "ws.js", target: "browser", format: "esm" });
if (!built.success) {
  console.error(built.logs.join("\n"));
  process.exit(1);
}
for (const f of ["marks-page.js", "marks-model.mjs"]) copyFileSync(join(here, f), join(site, f));
writeFileSync(join(site, "index.html"), `<!doctype html><meta charset="utf-8"><title>marks test</title><script type="module">import { runs, rules } from "./marks-page.js"; Object.assign(window, { runs, rules, ready: true });</script>`);
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
  const p = new URL(req.url).pathname;
  if (!["/", "/ws.js", "/marks-page.js", "/marks-model.mjs"].includes(p)) return new Response("not found", { status: 404 });
  return new Response(Bun.file(join(site, p === "/" ? "index.html" : p.slice(1))), { headers: { "content-type": /js$/.test(p) ? "text/javascript" : "text/html" } });
} });

let port = Number(process.env.CDP_PORT) || 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "sb-marks-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
let code = 1;
try {
  if (!port) port = await devtoolsPort(profile);
  let targets;
  for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.some((t) => t.type === "page")) break; } catch {} await sleep(100); }
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map(), errors = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? JSON.stringify(m.params.exceptionDetails));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 2000)); return r.result?.value; };
  await send("Runtime.enable");
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  for (let i = 0; i < 200 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(50);
  const results = await ev("window.rules()"), first = Number(process.env.SEED ?? Date.now() % 1e9), rounds = Number(process.env.ROUNDS ?? 12);
  const fails = results.filter(([ok]) => !ok).map(([, what]) => what);
  const { count, bad } = await ev(`window.runs(${first}, ${rounds})`);
  console.log(`seeds from ${first}: ${JSON.stringify(count)}`);
  if (bad) fails.push(`seed ${bad.seed}: ${bad.what}${process.env.LOG ? "\n" + bad.log.join("\n") : ""}`);
  for (const e of errors) fails.push("page error: " + e);
  if (fails.length) console.log(`FAIL: ${fails.length}\n  ` + fails.join("\n  "));
  else {
    console.log(`ok: ${results.length} checks, ${rounds} rounds`);
    if (process.env.SHOW) for (const [, what] of results) console.log("  " + what);
    code = 0;
  }
  ws.close();
} finally {
  chrome.kill();
  server.stop(true);
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  rmSync(site, { recursive: true, force: true });
}
process.exit(code);
