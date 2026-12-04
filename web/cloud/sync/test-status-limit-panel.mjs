// ci: web-sync.12 order=70 chrome
// The status-limit plan r2's client check: core's own Sync panel, at core.lock (web/workspace/sync-panel.ts, the
// overlaid file, bundled as it is, never a copy), drawn in headless Chrome from the status answers this cloud's
// Worker gives in Miniflare.  A storage line is shown only when both limit_bytes and used_bytes are known; paired
// nulls (no plan, or the sharing read failing) omit it, in the panel and in the enable confirmation, and leave
// "Delete my synced data…" offered (the server's precondition is signalled by the key's presence).  The control,
// a known limit beside a null use, draws "0 B of 1000 B": the very display the pairing rule prevents.
//   CHROME=google-chrome node web/cloud/sync/test-status-limit-panel.mjs     (in the core overlay: scripts/with-core.sh)
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort } from "../../test-port.mjs";
import { migrations as shareMigrations } from "../share/migrations.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
const SITE = "https://sagebrush.test";
// (synthetic accounts: P1 on, P2 on with the sharing read failing; P3 off, P4 off with it failing)
const P1 = "5c5c5c5c-0001-45c5-85c5-5c5c5c5c5c01", P2 = "5c5c5c5c-0002-45c5-85c5-5c5c5c5c5c02";
const P3 = "5c5c5c5c-0003-45c5-85c5-5c5c5c5c5c03", P4 = "5c5c5c5c-0004-45c5-85c5-5c5c5c5c5c04";
const plan = { storage_bytes: 1 << 30, max_file_bytes: 50_000, sync: { enabled: true, version_bytes: 1000, read_bytes_per_day: 1 << 20 } };

// ---- the Worker's own answers
const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{
    modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"], name: "sync",
    bindings: { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", COCALC_ORIGIN: "https://cocalc.test", COCALC_CLIENT_SECRET: "client-secret", PURGE_KEY: "purge-key", LIMITS_KEY: "limits-key", SYNC_URL_KEY: "url-key", FILES_ORIGIN: "https://files.test", SYNC_SITE_ORIGIN: SITE, SYNC_TEST_PIN_MS: "1000", SYNC_ACCOUNTS: [P1, P2, P3, P4].join(","), SYNC_TEST_FAIL_SHARING_READ: `${P2},${P4}` },
    durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
    routes: ["sagebrush.test/*"],
    outboundService: (req) => (new URL(req.url).pathname === "/api/v2/sagebrush/limits" ? Response.json(plan) : new Response("not found", { status: 404 })),
    ratelimits: { SYNC_PREAUTH: { namespace_id: "1101", simple: { limit: 100000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "81101", simple: { limit: 1000000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "91101", simple: { limit: 1000000, period: 60 } } },
  }],
}));
const answers = {};
try {
  const db = await mf.getD1Database("SHARE_DB", "sync");
  for (const { path: m } of shareMigrations())
    for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
  const at = (path, init = {}) => dispatch(mf, SITE + path, { redirect: "manual", ...init });
  for (const id of [P1, P2, P3, P4]) {
    const r = await at("/auth/dev", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id: id }) });
    const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
    if (id === P1 || id === P2) {
      const e = await at("/api/sync/v1/enable", { method: "POST", headers: { cookie, origin: SITE, "content-type": "application/json" }, body: "{}" });
      if (e.status !== 200) throw new Error(`enable ${id}: ${e.status}`);
    }
    answers[id] = await (await at("/api/sync/v1/status", { headers: { cookie, origin: SITE } })).json();
  }
} finally {
  await mf.dispose();
}
console.log("the Worker's answers: " + JSON.stringify(answers));

// ---- the page: core's workspace bundle (index.ts exports syncSection), and the cases below
const site = mkdtempSync(join(tmpdir(), "sb-sl-panel-"));
execFileSync("bun", ["build", join(here, "../../workspace/index.ts"), "--outdir", site, "--entry-naming", "ws.js", "--target", "browser", "--format", "esm"], { stdio: "inherit" });
const cases = `
import * as W from "./ws.js";
const results = [];
const check = (ok, what) => results.push([!!ok, what]);
const J = (x) => JSON.stringify(x);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 5000) { const t = Date.now(); for (;;) { try { if (await f()) return true; } catch {} if (Date.now() - t > ms) return false; await sleep(20); } }
const buttons = (el) => [...el.querySelectorAll("button")].map((b) => (b.disabled ? "[x] " : "") + b.textContent);
const text = (el) => el.textContent;
let n = 0;
const fresh = async () => { n++; localStorage.clear(); return W.Workspace.open({ name: "ws-sl-" + n + "-" + Math.random().toString(36).slice(2, 8), mainName: "main-sl-" + n }); };
// (the server, as the page sees it: /me names the account the answer was computed for; every POST recorded, none made)
function server(id, status) {
  const s = { posts: [] };
  s.fetch = async (url, init = {}) => {
    const path = String(url).replace(/^https?:\\/\\/[^/]+/, "");
    if (path === "/api/share/me") return Response.json({ account_id: id });
    if (path === "/api/sync/v1/status") return Response.json(status);
    if (init.method === "POST") { s.posts.push(path); return Response.json({}, { status: 500 }); }
    return new Response("{}", { status: 404 });
  };
  return s;
}
async function draw(id, status) {
  const w = await fresh(), el = document.createElement("div"), confirms = [];
  const host = { say: () => {}, fail: () => {}, usage: () => w.usage(), confirm: (t) => { confirms.push(t); return false; }, prompt: () => null };
  const srv = server(id, status);
  const s = W.syncSection(w, el, host, { fetch: srv.fetch });
  await until(() => buttons(el).length > 0, 5000);
  await sleep(100);
  return { w, el, s, srv, confirms };
}
window.run = async (A) => {
  const [P1, P2, P3, P4] = A.ids;
  // on, both known: the line, and Delete
  let d = await draw(P1, A.status[P1]);
  check(/Your plan's storage: .+ of .+ used/.test(text(d.el)) && /Delete my synced data/.test(buttons(d.el).join()), "on, both known: the storage line and Delete: " + J(buttons(d.el)) + " " + text(d.el).slice(0, 160));
  d.s.dispose();
  // on, paired nulls (the sharing read failed): no line, Delete still offered
  d = await draw(P2, A.status[P2]);
  check(!/storage:/.test(text(d.el)) && /Delete my synced data/.test(buttons(d.el).join()) && d.srv.posts.length === 0, "on, paired nulls: no storage line, Delete offered (the precondition's key present): " + J(buttons(d.el)) + " " + text(d.el).slice(0, 160));
  d.s.dispose();
  // off, both known: the enable confirmation says the plan's storage
  d = await draw(P3, A.status[P3]);
  const on3 = [...d.el.querySelectorAll("button")].find((b) => /Turn on sync/.test(b.textContent));
  on3?.click();
  await until(() => d.confirms.length > 0, 5000);
  check(on3 && /Your plan's storage: .+ of .+ used/.test(d.confirms[0] ?? ""), "off, both known: the enable confirmation says the storage: " + J(d.confirms[0]));
  d.s.dispose();
  // off, paired nulls: the confirmation without the sentence (never "0 of Y")
  d = await draw(P4, A.status[P4]);
  const on4 = [...d.el.querySelectorAll("button")].find((b) => /Turn on sync/.test(b.textContent));
  on4?.click();
  await until(() => d.confirms.length > 0, 5000);
  check(on4 && d.confirms.length === 1 && !/storage/.test(d.confirms[0]) && d.srv.posts.length === 0, "off, paired nulls: the enable confirmation omits the storage sentence: " + J(d.confirms[0]));
  d.s.dispose();
  // the control: a known limit beside a null use is drawn as zero used, which is why the server never sends it
  d = await draw(P1, { ...A.status[P1], limit_bytes: 1000, used_bytes: null });
  check(/0 B of 1000 B used/.test(text(d.el)), "control: {limit_bytes: 1000, used_bytes: null} draws '0 B of 1000 B used' (the display the pairing rule prevents): " + text(d.el).slice(0, 160));
  d.s.dispose();
  return results;
};
window.ready = true;
`;
writeFileSync(join(site, "cases.js"), cases);
writeFileSync(join(site, "index.html"), `<!doctype html><meta charset="utf-8"><title>status-limit panel</title><script type="module" src="/cases.js"></script>`);
const server = createServer((req, res) => {
  const p = new URL(req.url, "http://x").pathname;
  const f = p === "/" ? "index.html" : p.slice(1);
  if (!["index.html", "ws.js", "cases.js"].includes(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": f.endsWith(".js") ? "text/javascript" : "text/html" });
  res.end(readFileSync(join(site, f)));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}`;

// ---- Chrome, driven over the DevTools protocol, as the workspace tests are
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-sl-chrome-"));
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
  await send("Page.navigate", { url: `${origin}/` });
  for (let i = 0; i < 200 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(50);
  const results = await ev(`window.run(${JSON.stringify({ ids: [P1, P2, P3, P4], status: answers })})`);
  // (the server's side, beside the panel's: the answers the panel was given)
  const st = answers;
  const server_ok = [
    [Number.isSafeInteger(st[P1].limit_bytes) && Number.isSafeInteger(st[P1].used_bytes) && st[P1].state === "active", "the Worker: P1 (on) both numbers"],
    [st[P2].limit_bytes === null && st[P2].used_bytes === null && st[P2].state === "active" && "limit_bytes" in st[P2], "the Worker: P2 (on, the sharing read failing) paired nulls, active, both keys"],
    [Number.isSafeInteger(st[P3].limit_bytes) && st[P3].used_bytes === 0 && st[P3].state === "off", "the Worker: P3 (off) both numbers, 0 used"],
    [st[P4].limit_bytes === null && st[P4].used_bytes === null && st[P4].state === "off" && st[P4].available === true, "the Worker: P4 (off, the sharing read failing) paired nulls, available"],
  ];
  const all = [...server_ok, ...results];
  for (const [ok, what] of all) console.log((ok ? "ok   " : "FAIL ") + what);
  for (const e of errors) console.log("FAIL page error: " + e);
  const fails = all.filter(([ok]) => !ok).length + errors.length;
  console.log(`${all.length - fails}/${all.length} passed`);
  code = fails ? 1 : 0;
  ws.close();
} finally {
  chrome.kill();
  server.close();
  rmSync(site, { recursive: true, force: true });
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
process.exit(code);
