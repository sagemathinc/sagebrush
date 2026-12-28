// ci: web-sync.13 order=44 runner=bun chrome
// Turning on sync in the Storage panel, against the sync server in Miniflare with end-to-end encryption on (SYNC_E2E),
// in headless Chromium: the workspace, its sync client and the panel as the page has them, and the built encryption
// module (web/dist). Each browser is an origin of its own. What an earlier sync, not end-to-end encrypted, left behind:
//   1. sync turned on for the account, and the browser closed before there are keys: opened again it offers the setup,
//      sends nothing in the clear, and isn't left paused
//      (and a browser that has keys isn't offered a new setup when the server says the account has none);
//   2. an account that synced before, with files changed since: the setup is offered, nothing is sent before it, and
//      after it every file goes up and arrives, once, in another browser;
//   3. two tabs, one of them connected without keys: the other sets the keys up, and the first goes on with them, its
//      edits too, without a click;
//   4. the same, with a file's upload in the clear under way as the keys are set up: the file goes again, encrypted.
//   CHROME=google-chrome bun web/cloud/sync/test-sync-encrypted-page.mjs     (after bun web/build.ts)
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createServer, request } from "node:http";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { browser } from "../../agents/a14-cases.mjs";
import { deviceOrigin } from "../../workspace/cloud-devices.mjs";
import { turnOn } from "../../workspace/ref-chain.mjs";

const here = dirname(fileURLToPath(import.meta.url)), ws = join(here, "../../workspace"), dist = join(here, "../../dist"), J = JSON.stringify;
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : "")); if (!c) failures++; };
const acct = (n) => `9b7f0000-01${String(n).padStart(2, "0")}-4e2e-8e2e-e2e2e2e2e2${String(n).padStart(2, "0")}`;

const dir = mkdtempSync(join(tmpdir(), "sb-encpage-"));
writeFileSync(join(dir, "entry.ts"), `export * from ${J(join(ws, "index.ts"))};\nexport { PROTO_KEY, PROTO_UNSEALED } from ${J(join(ws, "sync-old.ts"))};`);
const js = execFileSync("bun", ["build", join(dir, "entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });
// (`plain`: this page's client is one without keys, as an earlier build's was)
const html = `<!doctype html><body><div id="panel"></div><script type="module">import * as W from "/s.js"; window.W = W;
const plain = new URLSearchParams(location.search).has("plain");
window.asked = 0; window.confirm = () => (asked++, true); window.prompt = () => "This browser";
// (every frame this page sends on the account socket, and what its line says, all through)
window.sent = []; window.states = []; window.puts = []; window.go = true;
const fetch0 = window.fetch.bind(window);
window.fetch = async (u, init) => {
  if (new URLSearchParams(location.search).has("nokeys") && /[/]e2e[/]chain/.test(String(u))) return Response.json({ ...(await (await fetch0(u, init)).json()), entries: [] });
  if (init?.method !== "PUT") return fetch0(u, init);
  const at = { path: String(u).replace(/^https?:[/][/][^/]+/, "").replace(/[0-9a-f]{64}/, "SHA"), status: 0 };
  puts.push(at);
  while (!window.go) await new Promise((r) => setTimeout(r, 20));
  const r = await fetch0(u, init);
  at.status = r.status;
  return r;
};
const send = WebSocket.prototype.send;
WebSocket.prototype.send = function (m) { try { const f = JSON.parse(m); sent.push({ t: f.t, clear: f.t === "ops" || f.t === "batch" }); } catch {} return send.call(this, m); };
const w = window.w = await W.Workspace.open({ name: "enc-page", mainName: "enc-page-main" });
// (offered sync as a browser that synced before is: sync-pins.ts OFFER_KEY)
await new Promise((ok, no) => { const tx = w.ws.transaction("meta", "readwrite"); tx.objectStore("meta").put(true, "offer-sync-in-tests"); tx.oncomplete = ok; tx.onabort = () => no(tx.error); });
if (plain) W.SYNC_E2E_HOOK.client = (w, opts) => new W.SyncClient(w, { onIndex: W.confirmedIndex(w), ...opts });
const o = window.o = W.SyncOwner.of(w);
const note = () => { const s = o.view().s, t = [s.state, s.reason ?? ""].join(" "); if (states.at(-1) !== t) states.push(t); };
o.onChange(note);
window.files = async () => { const out = {}, go = async (d) => { for (const e of await w.list(d)) { if (e.path.startsWith("/Trash")) continue; if (e.kind === "folder") await go(e.path); else { const x = await w.read(e.path).then((r) => r.content, () => "(not here yet)"); out[e.path] = typeof x === "string" ? x : await new Response(x).text(); } } }; await go("/"); return out; };
o.start(); note();
const panel = document.querySelector("#panel");
W.syncSection(w, panel, { say: () => {}, fail: () => {}, usage: () => w.usage(), confirm: (t) => window.confirm(t), prompt: (t) => window.prompt(t) });
window.ready = true;</script>`;
const pages = new Proxy({}, {
  get(_, p) {
    if (p === "/") return { type: "text/html", body: html };
    if (p === "/s.js") return { type: "text/javascript", body: js };
    const f = join(dist, String(p));
    if (/^\/[\w.-]+\.(js|wasm)$/.test(String(p)) && existsSync(f) && statSync(f).isFile()) return { type: String(p).endsWith(".js") ? "text/javascript" : "application/wasm", body: readFileSync(f) };
    return undefined;
  },
});
if (!existsSync(join(dist, "sagebrush-e2e.js"))) throw new Error("web/dist isn't built: bun web/build.ts");

// (the server sends a download to its user-content domain: an origin of this test's, passed on to it under that name)
const files = createServer((req, res) => {
  const t = new URL(C.url);
  const up = request({ host: t.hostname, port: t.port, method: req.method, path: req.url, headers: { ...req.headers, host: "files.test" } }, (r) => { res.writeHead(r.statusCode ?? 502, { ...r.headers, "access-control-allow-origin": "*" }); r.pipe(res); });
  up.on("error", (e) => { if (!res.headersSent) res.writeHead(502); res.end(String(e)); });
  req.pipe(up);
});
await new Promise((r) => files.listen(0, "127.0.0.1", r));
const C = await startCloud({ accounts: [1, 2, 3, 4].map(acct), cloud: true, limits: { SYNC_FILES_LIMIT: { namespace_id: "92001", simple: { limit: 100000, period: 60 } } }, bindings: { SYNC_E2E: "1", FILES_ORIGIN: `http://127.0.0.1:${files.address().port}` } });
const origins = [];
const objectOf = async (id) => { const ns = await C.mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync"); return ns.get(ns.idFromName("acct:" + createHash("sha256").update("sagebrush-account\n" + id).digest("hex"))); };
/** Whether the server takes changes in the clear from `id` as it did before sync was encrypted (a server that always
 * does has no such switch: nothing to set). */
const plainTaken = async (id, on) => { await (await objectOf(id)).testE2E({ plain: on }); };
const B = await browser();
/** A browser of the account `id`: an origin of its own; its tabs share its storage. */
async function device(id) {
  const o = await deviceOrigin({ target: C.url, cookie: await C.signIn(id), pages });
  origins.push(o);
  return {
    async tab(q = "") {
      const P = await B.tab(), go = async () => { await P.send("Page.navigate", { url: o.origin + "/" + q }); await until(P, "window.ready === true", 20_000); };
      await go();
      return { ev: (x) => P.ev(x), until: (x, ms) => until(P, x, ms), said: () => [...P.errors, ...P.console].slice(-6), close: () => B.send("Target.closeTarget", { targetId: P.targetId }) };
    },
  };
}
async function until(P, x, ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) { try { if (await P.ev(`(async () => !!(${x}))()`)) return true; } catch {} }
  return false;
}
const button = (t) => `[...document.querySelectorAll("#panel button")].some((b) => b.textContent === ${J(t)} && !b.disabled && b.offsetParent)`;
const synced = `o.view().s.state === "synced" && !(o.view().s.unsent > 0)`;
const seen = async (t) => ({ said: t.said(), ...(await t.ev(`({ asked, text: document.querySelector("#panel").innerText.slice(0, 200), hidden: document.querySelector(".sync-e2e").textContent.slice(0, 300), states, sent: sent.map((x) => x.t), client: !!o.client })`)) });
const same = (a, b) => J(Object.entries(a ?? {}).sort()) === J(Object.entries(b).sort());
const set = (t, last) => turnOn(t, null, last, 30_000);
const EARLIER = `new Promise((r) => { const tx = w.ws.transaction("meta", "readwrite"); tx.objectStore("meta").put(W.PROTO_UNSEALED, W.PROTO_KEY); tx.oncomplete = () => r(1); })`;
/** The files an earlier page left, synced in the clear, and changed since while it was closed. */
async function before(id, d, server = true) {
  await plainTaken(id, true);
  const t = await d.tab("?plain");
  await t.until(button("Turn on sync…"), 20_000);
  if (server) await t.ev(`(async () => { await w.mkdir("/d"); await w.create("/a.txt", { content: "one" }); await w.create("/d/b.txt", { content: "two" }); })()`);
  await t.ev(`(() => { [...document.querySelectorAll("#panel button")].find((b) => b.textContent === "Turn on sync…").click(); })()`);
  const on = await t.until(synced, 20_000), s = await seen(t);
  // (this build's marker taken back to the one the earlier build wrote)
  await t.ev(EARLIER);
  await t.close();
  await plainTaken(id, false);
  return { on, s };
}

try {
  // ---- 1. on for the account, no keys yet
  {
    const id = acct(1), d = await device(id), was = await before(id, d, false);
    ok(was.on, "1: (an earlier page turned sync on, with nothing to send, and was closed)", was);
    let t = await d.tab();
    await t.ev(`w.create("/new.txt", { content: "typed since" })`);
    const offered = await t.until(button("Turn on sync…"), 20_000);
    await new Promise((r) => setTimeout(r, 1500));
    let s = await seen(t);
    ok(offered && !s.sent.some((x) => x === "ops" || x === "batch") && !s.client, "1: opened again: the setup is offered, and nothing is sent", s);
    await t.close();
    t = await d.tab();
    const how = await set(t), on = await t.until(synced, 20_000);
    s = await seen(t);
    ok(how === "first" && on && !s.sent.includes("ops") && !s.states.some((x) => x.startsWith("paused")), "1: closed and opened once more, turned on: this browser's keys, its code, then synced, never paused, nothing in the clear", { how, s });
    const other = await d2(id, t, { "/new.txt": "typed since" });
    ok(same(other.files, { "/new.txt": "typed since" }), "1: the file is in another browser", other);
    // (sync turned off here, and the server then answers that the account has no keys: nothing to set up in a browser
    // that has some; one that has none can't tell, and is offered it: the server refuses a second key chain)
    await t.ev(`(() => { [...document.querySelectorAll("#panel button")].find((b) => b.textContent === "Turn off sync here").click(); })()`);
    const off = await t.until(`o.view().s.state === "off"`, 10_000);
    await t.close();
    const gone = await d.tab("?nokeys"), said = await gone.until(`document.querySelector("#panel").innerText.includes("The server has no encryption keys for this account, but this browser does")`, 15_000);
    await new Promise((r) => setTimeout(r, 500));
    ok(off && said && !(await gone.ev(button("Turn on sync…"))) && !(await gone.ev(button("Turn on encrypted sync…"))), "1: turned off, and the server says there are no keys: said, and no new setup is offered", await seen(gone));
    const none = await (await device(id)).tab("?nokeys");
    ok(await none.until(button("Turn on sync…"), 15_000), "1: (a browser without keys is offered the setup then)", await seen(none));
  }
  // ---- 2. synced before, changed since
  {
    const id = acct(2), d = await device(id), was = await before(id, d);
    ok(was.on && was.s.sent.includes("ops"), "2: (an earlier page's files, sent in the clear)", was);
    let t = await d.tab();
    await t.ev(`(async () => { await w.write("/a.txt", "one, changed"); await w.create("/c.txt", { content: "three" }); })()`);
    const offered = await t.until(button("Turn on sync…"), 20_000);
    await new Promise((r) => setTimeout(r, 1500));
    const want = { "/a.txt": "one, changed", "/d/b.txt": "two", "/c.txt": "three" }, s0 = await seen(t), f0 = await t.ev("files()");
    ok(offered && !s0.sent.length && same(f0, want), "2: the setup is offered, nothing is sent, and every file is here, with what was changed since", { s0, f0 });
    const how = await set(t), on = await t.until(synced, 20_000), s = await seen(t);
    ok(how === "first" && on && !s.sent.includes("ops") && !s.states.some((x) => x.startsWith("paused")) && same(await t.ev("files()"), want), "2: turned on: synced, never paused, nothing in the clear, the files as they were", { how, s });
    const other = await d2(id, t, want);
    ok(same(other.files, want), "2: another browser has every file once", other);
    ok(/^Synced|synced/i.test(other.state), "2: and says it is synced", other.state);
  }
  // ---- 3. two tabs, one connected without keys
  {
    const id = acct(3), d = await device(id), was = await before(id, d);
    ok(was.on, "3: (an earlier page's files, sent in the clear)", was);
    await plainTaken(id, true);
    const old = await d.tab("?plain");
    await old.until(button("Turn on sync…"), 20_000);
    await old.ev(`(() => { [...document.querySelectorAll("#panel button")].find((b) => b.textContent === "Turn on sync…").click(); })()`);
    const plain = await old.until(`${synced} && o.client && !o.client.opts.e2e`, 20_000);
    await plainTaken(id, false);
    // (its keys now taken for what they are, as this build's page does; the client it has stays the one without)
    await old.ev(`(() => { delete W.SYNC_E2E_HOOK.client; })()`);
    await old.ev(EARLIER);
    await old.ev(`w.create("/typed.txt", { content: "typed in the first tab" })`);
    const t = await d.tab();
    const s0 = await seen(old), how = await set(t);
    await old.ev(`w.write("/typed.txt", "typed in the first tab, twice")`);
    const both = [await t.until(synced, 20_000), await old.until(synced, 20_000)], state = (b) => b.ev(`JSON.stringify([o.view().s, !!o.client])`), s = { both, other: await state(t), first: await state(old), ...(await seen(old)) };
    ok(plain && how !== null && both.every(Boolean), "3: the other tab sets the keys up, and both say synced, with no click in the first", { plain, how, s, s0 });
    ok(!s.states.at(-1).startsWith("paused"), "3: the first isn't left paused", s.states);
    const want = { "/a.txt": "one", "/d/b.txt": "two", "/typed.txt": "typed in the first tab, twice" }, other = await d2(id, t, want);
    ok(same(other.files, want), "3: another browser has every file once, the first tab's edits too", other);
  }
  // ---- 4. an upload under way as the keys are set up
  {
    const id = acct(4), d = await device(id), was = await before(id, d);
    await plainTaken(id, true);
    const old = await d.tab("?plain");
    await old.until(button("Turn on sync…"), 20_000);
    await old.ev(`(() => { [...document.querySelectorAll("#panel button")].find((b) => b.textContent === "Turn on sync…").click(); })()`);
    const plain = await old.until(`${synced} && o.client && !o.client.opts.e2e`, 20_000);
    await old.ev(`(() => { delete W.SYNC_E2E_HOOK.client; window.go = false; })()`);
    await old.ev(EARLIER);
    await old.ev(`w.create("/big.txt", { content: "x".repeat(30_000) })`);
    const under = await old.until(`puts.length === 1 && puts[0].status === 0`, 15_000);
    await plainTaken(id, false);
    // (the keys are set up in another browser of the account meanwhile, so the first tab is connected until they are there)
    const t = await (await device(id)).tab(), how = await set(t);
    await old.ev(`(() => { window.go = true; })()`);
    const refused = await old.until(`puts[0].status !== 0`, 15_000), first = await old.ev("puts[0]");
    await old.close();
    const again = await d.tab(), added = await turnOn(again, t, null, 30_000), on = await again.until(synced, 20_000), puts = await again.ev("puts"), s = await seen(again);
    ok(was.on && plain && under && how === "first" && refused && first.path.endsWith("/SHA") && !first.path.includes("a1:") && first.status === 409, "4: an upload in the clear under way when another browser sets the keys up: refused by the server", { plain, under, how, first });
    ok(added === "added" && on && puts.length >= 3 && puts.every((x) => /a1(:|%3A)SHA$/i.test(x.path) && x.status < 300) && !s.sent.includes("ops"), "4: set up from there, this browser sends its files again, each encrypted", { added, on, puts, s });
    const want = { "/a.txt": "one", "/d/b.txt": "two", "/big.txt": "x".repeat(30_000) }, there = await d2(id, t, want);
    ok(same(there.files, want), "4: another browser has every file once", { ...there, files: Object.keys(there.files) });
  }
} catch (e) {
  ok(false, "no exception", String(e?.stack ?? e));
} finally {
  await B.close().catch(() => {});
  files.close();
  // (an origin that carried a socket may never say it closed)
  await Promise.race([Promise.all(origins.map((o) => o.close().catch(() => {}))), new Promise((r) => setTimeout(r, 2000))]);
  await Promise.race([C.stop(), new Promise((r) => setTimeout(r, 5000))]);
}
/** Another browser of the account, set up from `by`: its files once it is synced. */
async function d2(id, by, want) {
  const t = await (await device(id)).tab(), how = await turnOn(t, by, null, 30_000);
  await t.until(synced, 20_000);
  for (const end = Date.now() + 15_000; Date.now() < end && !same(await t.ev("files()"), want); ) await new Promise((r) => setTimeout(r, 100));
  const out = { how, files: await t.ev("files()"), state: await t.ev("o.view().s.state"), ...(await seen(t)) };
  await t.close();
  return out;
}
console.log(failures ? `${failures} FAILED of ${count}` : `ok: turning on encrypted sync against the server, ${count} checks`);
process.exit(failures ? 1 : 0);
