// ci: web-sync.6 order=11 runner=bun chrome
// What keeps a first visit's notebook off sync, and what lets it go (web/workspace/sync-kept.ts, #22823), in headless
// Chromium with real Workspaces in IndexedDB: each thing that makes it the person's, alone; the race between the look
// and the list; the list looked at again; reads and writes that fail; and several tabs' watches at once; and what a tab of an older build does to one, during
// the first sync, a rebuild and at any other time, its ops and those logged after them given to the shared reducer as they go up.  Whole pages
// and the server are test-sync-first-visit.mjs's.  The cases are in sync-kept-cases.js.
//   CHROME=google-chrome bun web/workspace/test-sync-kept.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, copyFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";
import { welcomeNotebooks } from "../examples/welcome.ts";

const here = new URL(".", import.meta.url).pathname;
const site = mkdtempSync(join(tmpdir(), "sb-kept-site-"));
const entry = join(site, "entry.ts");
writeFileSync(entry, [["{ Workspace }", "api.ts"], ["* as K", "sync-kept.ts"], ["* as S", "index.ts"], ["{ ADOPT }", "sync-adopt.ts"], ["* as R", "../journal/rows.js"], ["{ capture }", "sync-adopt.ts"], ["{ readNotebooks }", "sync-panel.ts"], ["{ SyncOwner }", "sync-owner.ts"], ["{ wireOf }", "sync-outbox.ts"], ["{ SyncIndex, reduce }", "sync-reduce.ts"], ["{ applyView, VIEW_STORES }", "sync-view.ts"], ["{ capNow }", "sync-pins.ts"], ["{ DocSync }", "doc-sync.ts"], ["{ IdbStore, openHistoryDb }", "../notebook/stores.js"]].map(([what, from]) => `export ${what} from ${JSON.stringify(join(here, from))};`).join("\n"));
const built = await Bun.build({ entrypoints: [entry], outdir: site, naming: "m.js", target: "browser", format: "esm" });
if (!built.success) {
  console.error(built.logs.join("\n"));
  process.exit(1);
}
copyFileSync(join(here, "sync-kept-cases.js"), join(site, "cases.js"));
const cells = Object.fromEntries(Object.entries(welcomeNotebooks()).map(([name, cs]) => [name, cs.map((c, i) => ({ id: "c" + i, ...(typeof c === "string" ? { code: c } : { type: "markdown", code: c.md }) }))]));
writeFileSync(join(site, "index.html"), `<!doctype html><meta charset="utf-8"><title>kept off sync</title><script type="module">import { run } from "./cases.js"; window.CELLS = ${JSON.stringify(cells).replaceAll("<", "\\u003c")}; window.run = run; window.ready = true;</script>`);
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
  const p = new URL(req.url).pathname;
  if (!["/", "/m.js", "/cases.js"].includes(p)) return new Response("not found", { status: 404 });
  return new Response(Bun.file(join(site, p === "/" ? "index.html" : p.slice(1))), { headers: { "content-type": p.endsWith(".js") ? "text/javascript" : "text/html" } });
} });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "sb-kept-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
let code = 1;
try {
  const port = await devtoolsPort(profile);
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
  const results = await ev("window.run()");
  const fails = [...results.filter(([ok]) => !ok).map(([, what]) => what), ...errors.map((e) => "page error: " + e)];
  if (process.env.SHOW) for (const [ok, what] of results) console.log((ok ? "ok   " : "FAIL ") + what);
  if (fails.length || !results.length) console.error(`FAIL: ${fails.length} of ${results.length} checks\n  ` + fails.join("\n  "));
  else {
    console.log(`ok: a first visit's notebook kept off sync, ${results.length} checks`);
    code = 0;
  }
} finally {
  chrome.kill("SIGKILL");
  server.stop(true);
  await sleep(200);
  for (const d of [site, profile]) try { rmSync(d, { recursive: true, force: true }); } catch {}
}
process.exit(code);
