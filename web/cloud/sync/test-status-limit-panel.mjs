// ci: web-sync.12 order=70 chrome
// The status-limit plan r2's client check: core's own Sync panel, at core.lock (web/workspace/sync-panel.ts, the
// overlaid file, bundled as it is, never a copy), drawn in headless Chrome from the status answers this cloud's
// Worker gives in Miniflare.  A storage line is shown only when both limit_bytes and used_bytes are known; paired
// nulls (no plan, or the sharing read failing) omit it, in the panel and in the enable confirmation, and leave
// "Delete my synced data…" offered (the server's precondition is signalled by the key's presence).  The control,
// a known limit beside a null use, draws "0 B of 1000 B": the very display the pairing rule prevents.
// And an account whose plan doesn't include sync any more, where DEV's fixed plan isn't: in a browser that never
// synced it is told that what it synced is still there, and can delete it, after a question that says what goes.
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
// (their plan: DEV's fixed one, SHARE_DEV "1" with no other plan source: 1 GiB of storage)

// ---- the Worker's own answers
const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
const options = (more = {}) => convertV4MiniflareOptions({
  workers: [{
    modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"], name: "sync",
    bindings: { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", SYNC_URL_KEY: "url-key", FILES_ORIGIN: "https://files.test", SYNC_SITE_ORIGIN: SITE, SYNC_TEST_PIN_MS: "1000", SYNC_ACCOUNTS: [P1, P2, P3, P4].join(","), SYNC_TEST_FAIL_SHARING_READ: `${P2},${P4}`, ...more },
    durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
    routes: ["sagebrush.test/*"],
    ratelimits: { SYNC_PREAUTH: { namespace_id: "1101", simple: { limit: 100000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "81101", simple: { limit: 1000000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "91101", simple: { limit: 1000000, period: 60 } } },
  }],
});
const mf = new Miniflare(options());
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
  // (the same accounts, by a Worker that lets everybody in and has no plan for them. It knows no sign-in of DEV's, so the
  // account's object is asked as the Worker asks it, and what the Worker adds is taken from its answer before)
  await mf.setOptions(options({ SHARE_DEV: "0", SYNC_ADMIT: "all" }));
  const plain = (x) => JSON.parse(JSON.stringify(x));
  const ns = await mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync"), its = ns.get(ns.idFromName("acct:" + answers[P1].account));
  const status = async () => { const { sync_settled, ...st } = plain(await its.status({ account: P1 })); return { ...answers[P1], reason: undefined, generation: undefined, ...st, used_bytes: null }; };
  answers.ended = await status();
  answers.del = plain(await its.purge({ request_id: "00000000-0000-4000-8000-000000000001", kind: "self", generation: answers.ended.generation }));
  for (let i = 0; i < 100; i++) { answers.gone = await status(); if (answers.gone.state === "off") break; await new Promise((r) => setTimeout(r, 100)); }
} finally {
  await mf.dispose();
}
console.log("the Worker's answers: " + JSON.stringify(answers));

// ---- the page: core's workspace bundle (index.ts exports syncSection), and the cases below
const site = mkdtempSync(join(tmpdir(), "sb-sl-panel-"));
execFileSync("bun", ["build", join(here, "../../workspace/index.ts"), "--outdir", site, "--entry-naming", "ws.js", "--target", "browser", "--format", "esm"], { stdio: "inherit" });
const cases = `
import * as W from "./ws.js";
// (the account taken as set up for encryption in this browser: what is tested here is the plan's storage)
W.SYNC_E2E_HOOK.client = (w, opts) => new W.SyncClient(w, opts);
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
    if (path === "/api/sync/v1/delete" && s.del) { s.posts.push([path, JSON.parse(init.body)]); status = s.gone; return Response.json(s.del, { status: 202 }); }
    if (init.method === "POST") { s.posts.push(path); return Response.json({}, { status: 500 }); }
    return new Response("{}", { status: 404 });
  };
  return s;
}
async function draw(id, status, more = {}) {
  const w = await fresh(), el = document.createElement("div"), confirms = [], asked = [], d = { type: null };
  const host = { say: () => {}, fail: () => {}, usage: () => w.usage(), confirm: (t) => { confirms.push(t); return false; }, prompt: (t) => { asked.push(t); return d.type; } };
  const srv = Object.assign(server(id, status), { del: more.del, gone: more.gone });
  const s = W.syncSection(w, el, host, { fetch: srv.fetch });
  await until(() => buttons(el).length > 0, 5000);
  await sleep(100);
  return Object.assign(d, { w, el, s, srv, confirms, asked });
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
  // no plan with sync any more, in a browser that never synced (and where the client without keys isn't there to offer it)
  const client = W.SYNC_E2E_HOOK.client;
  W.SYNC_E2E_HOOK.client = null;
  d = await draw(P1, A.status.ended, A.status);
  const del = [...d.el.querySelectorAll("button")];
  check(del.length === 1 && del[0].textContent === "Delete my synced data…" && !del[0].disabled && /still on the server/.test(text(d.el)) && /Your browsers' own copies stay/.test(text(d.el)), "the plan has no sync any more: what is there is said, and Delete is there: " + J(buttons(d.el)) + " " + text(d.el));
  del[0]?.click();
  await until(() => d.asked.length > 0, 5000);
  await sleep(100);
  check(/your synced files and notebooks, with their history/.test(d.asked[0] ?? "") && d.srv.posts.length === 0, "…it asks first, and says what goes; without the word nothing is sent: " + J(d.asked[0]));
  d.type = "delete";
  del[0]?.click();
  check(await until(() => /Your synced data was deleted/.test(text(d.el)), 15000) && d.srv.posts.length === 1 && d.srv.posts[0][1].generation === A.status.ended.generation && !/Delete my synced/.test(text(d.el)), "…with it the deletion is asked for once, and its end is said: " + J(d.srv.posts) + " " + text(d.el));
  d.s.dispose();
  // …and one that has nothing there: nothing at all
  const w0 = await fresh(), el0 = document.createElement("div");
  const s0 = W.syncSection(w0, el0, { say: () => {}, fail: () => {}, usage: () => w0.usage(), confirm: () => false, prompt: () => null }, { fetch: server(P1, A.status.gone).fetch });
  check(await until(() => !/Checking sync/.test(text(el0)), 5000) && text(el0).trim() === "", "the same with nothing on the server: nothing is said: " + text(el0));
  s0.dispose();
  W.SYNC_E2E_HOOK.client = client;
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
    [st.ended.available === false && st.ended.reason === "plan_has_no_sync" && st.ended.state === "active" && st.ended.generation === 1 && "limit_bytes" in st.ended, "the account's object: P1, its plan without sync now: not available, and still there: " + JSON.stringify(st.ended)],
    [st.del.state === "deleting" && st.gone.available === false && st.gone.state === "off", "the account's object: its deletion is taken all the same, and ends: " + JSON.stringify([st.del, st.gone])],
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
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
}
process.exit(code);
