// ci: web-sync.13 order=45 chrome
// A notebook of an account with end-to-end encrypted sync, in the built page (web/dist) against the sync server in
// Miniflare, two browsers. The page has two bundles, its own and sagebrush-e2e.js, which makes the account's keys: a
// notebook's own key must be made and opened by the code of the bundle that made those, or the notebook stops and none
// of it goes up (as it did until this test). A test that bundles the client itself has one copy, and can't see that.
// Two notebooks, as both ask for the account's keys at the same moment when a page with edits waiting connects.
//   1. what such a page leaves (its e2e bundle here has no functions for a notebook's key; or OLD_SITE, the web/dist of
//      a build from before the fix): the notebooks stopped, their edits waiting, nothing of them sent;
//   2. the page loaded again, now this build's: the edits go up by themselves, with nothing typed;
//   3. another browser of the account opens them with those edits, and then sees the next one;
//   4. the first one has only the Agents page open: what is changed in its pane goes up, and what comes shows there.
// And the browser that synced encrypted with a page from before goes on with this build's: the same sync state, never
// started over, nothing asked; its files' next edits reach the other browser too. (That page's marker is put there; with
// OLD_SITE it is what that build leaves.)
//   CHROME=google-chrome node web/cloud/sync/test-notebook-keys-page.mjs     (after bun web/build.ts)
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, request } from "node:http";
import { connect } from "node:net";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { browser } from "../../agents/a14-cases.mjs";
import { offerSync } from "../../workspace/offer-sync.mjs";
import { startCloud } from "./test-harness.mjs";
import { PLACE } from "./my-files-rig.mjs";

const DIST = join(dirname(fileURLToPath(import.meta.url)), "../../dist"), OLD = process.env.OLD_SITE, J = JSON.stringify;
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : "")); if (!c) failures++; return c; };
if (!existsSync(join(DIST, "sagebrush-e2e.js"))) { console.log("FAIL no built site (bun web/build.ts first)"); process.exit(1); }

const ID = "c4c4c4c4-0021-4c4c-8c4c-c4c4c4c4c421", hash = createHash("sha256").update("sagebrush-account\n" + ID).digest("hex");
// (the server sends a download to its user-content domain: an origin of this test's, passed on to it under that name)
const files = createServer((req, res) => {
  const up = request({ host: at.hostname, port: at.port, method: req.method, path: req.url, headers: { ...req.headers, host: "files.test" } }, (r) => { res.writeHead(r.statusCode, { ...r.headers, "access-control-allow-origin": "*" }); r.pipe(res); });
  up.on("error", (e) => { if (!res.headersSent) res.writeHead(502); res.end(String(e)); });
  req.pipe(up);
});
await new Promise((r) => files.listen(0, "127.0.0.1", r));
const C = await startCloud({ accounts: [ID], cloud: true, limits: { SYNC_FILES_LIMIT: { namespace_id: "92002", simple: { limit: 100000, period: 60 } } }, bindings: { SYNC_E2E: "1", FILES_ORIGIN: `http://127.0.0.1:${files.address().port}` } }), cookie = await C.signIn(ID), at = new URL(C.url);
ok((await C.enable(cookie)).status === 200, "(sync on for the account)");

// ---- the site: the built page, and the server's API with the account's session (a page on plain http has no __Host- cookie),
// its status naming this origin, as a self-hosted site's does, so that notebooks' contents sync here
let old = true, refused = null; // (`refused`: how often the code that carries notebooks was asked for, and not given)
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const headers = (req) => ({ ...req.headers, host: at.host, origin: at.origin, cookie });
const site = createServer(async (req, res) => {
  const p = new URL(req.url, "http://x").pathname;
  if (p === "/api/sync/v1/status") {
    const r = await C.fetchAt(C.url, p, { headers: { cookie, origin: C.url } });
    return res.writeHead(r.status, { "content-type": "application/json", "cache-control": "no-store" }).end(J({ ...(await r.json()), public_url: origin }));
  }
  if (/^\/(api|auth)\//.test(p)) {
    const up = request({ host: at.hostname, port: at.port, method: req.method, path: req.url, headers: headers(req) }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on("error", (e) => res.writeHead(502).end(String(e)));
    return void req.pipe(up);
  }
  const dir = old && OLD ? OLD : DIST, f = join(dir, normalize(p === "/" ? "/index.html" : decodeURIComponent(p)));
  if (p === "/sw.js" || !existsSync(f) || !statSync(f).isFile()) return res.writeHead(404).end("not found");
  if (refused !== null && /^\/agents\/notebook-sync-[0-9a-f]{16}\.js$/.test(p)) { refused++; return res.writeHead(503, { "cache-control": "no-store" }).end("busy"); }
  let body = readFileSync(f);
  if (old && !OLD && p === "/sagebrush-e2e.js") body = String(body).replace(/\bas (mintDocCek|unwrapDocCek)\b/g, "as no_$1");
  res.writeHead(200, { "content-type": TYPES[extname(f)] ?? "application/octet-stream", "cache-control": "no-store" }).end(body);
});
site.on("upgrade", (req, socket, head) => {
  const up = connect(Number(at.port), at.hostname, () => {
    up.write([`${req.method} ${req.url} HTTP/1.1`, ...Object.entries(headers(req)).map(([k, v]) => `${k}: ${v}`), "", ""].join("\r\n"));
    if (head?.length) up.write(head);
    up.pipe(socket).pipe(up);
  });
  const end = () => { socket.destroy(); up.destroy(); };
  up.on("error", end);
  socket.on("error", end);
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${site.address().port}`;

// ---- a browser: its own Chrome and profile
const all = [];
async function open() {
  const B = await browser();
  all.push(B);
  const P = await B.tab();
  // (every question answered yes; the Files sidebar shown; which notebooks' changes were sent)
  await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.confirm = () => true; localStorage.setItem("sagebrush-files-sidebar", "1");
    { const send = WebSocket.prototype.send; window.sent = new Set(); WebSocket.prototype.send = function (m) { try { const { t, kind, doc } = JSON.parse(m); if (t === "batch" && kind === "notebook") sent.add(doc); } catch {} return send.apply(this, arguments); }; }` });
  P.ready = async (x, ms = 20_000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (await P.ev(`(async () => !!(${x}))()`).catch(() => false)) return true; return false; };
  P.load = async () => { await P.send("Page.navigate", { url: origin + "/?" + all.length + "-" + ++loads }); return P.ready(`location.search.endsWith("-${loads}") && window.sagebrush?.workspace && document.querySelector("#cells .cell")`, 45_000); };
  P.press = (sel, text) => P.ready(`(() => { const b = [...document.querySelectorAll(${J(sel)})].find((x) => x.textContent.trim() === ${J(text)} && !x.disabled); b?.click(); return b; })()`);
  P.line = () => P.ev(`document.querySelector("#wssidebar .fsync")?.textContent ?? null`);
  P.seen = async () => ({ line: await P.line(), cells: await P.ev(`[...document.querySelectorAll("#cells .cell textarea")].map((t) => t.value.slice(0, 40))`), sent: await P.ev(`sent.size`), errors: P.errors });
  /** sync turned on here, once this browser has keys */
  P.on = async () => { await offerSync(P); await P.press("#wssidebar .fh button", "⋯"); await P.press(".sbfmenu button", "Storage…"); return (await P.press("button", "Turn on sync…")) && P.ready(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Turn off sync here")`); };
  P.nb = async (name, text) => (await P.press("#wssidebar .frow .n", name)) && P.ready(has(text), 30_000);
  /** the open notebook's cell changed, once it takes input (read-only for a moment after a load), and saved */
  P.type = async (name, text) => (await P.ready(`(() => { const t = document.querySelector("#cells .cell:not(.markdown) textarea"); if (!t || t.readOnly || t.disabled) return false; t.focus(); t.value = ${J(text)}; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`))
    && P.ready(`(await sagebrush.workspace.read("/${name}")).content.cells[0].code === ${J(text)}`);
  return P;
}
let loads = 0;
/** What sync keeps here of itself: its marker, its state's name, whether it is off and why, and how far it sent. */
const META = `const db = await new Promise((ok, no) => { const r = indexedDB.open("sagebrush-workspace"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });`;
const kept = (P) => P.ev(`(async () => { ${META} return await new Promise((ok, no) => { const r = {}, tx = db.transaction("meta"), st = tx.objectStore("meta"), c = st.openCursor(IDBKeyRange.bound("sync:", "sync;")); c.onsuccess = () => { const x = c.result; if (!x) return; r[x.key] = x.value; x.continue(); }; tx.oncomplete = () => ok({ marker: r["sync:proto"], at: r["sync:current"]?.ns, off: !!r["sync:current"]?.off, why: r["sync:current"]?.why ?? null, dseq: Math.max(0, ...Object.entries(r).filter(([k]) => /:dseq$/.test(k)).map(([, v]) => Number(v?.next ?? v) || 0)) }); tx.onerror = () => no(tx.error); }).finally(() => db.close()); })()`);
const reads = (name, text) => `new TextDecoder().decode((await sagebrush.workspace.read("/${name}")).content) === ${J(text)}`;
const SYNCED = `/^Synced/.test(document.querySelector("#wssidebar .fsync")?.textContent)`;
const has = (text) => `[...document.querySelectorAll("#cells .cell textarea")].some((t) => t.value === ${J(text)})`;
const K = `const K = await import("/sagebrush-e2e.js"), acct = (await (await fetch("/api/sync/v1/e2e/chain?from=0")).json()).account, fast = { pollMs: 50 };`;

try {
  const A = await open();
  ok(await A.load(), "A: the notebook page opens", await A.seen().catch(String));
  await A.ev(`(async () => { ${K} const r = await K.DeviceKeys.create("A", acct); await r.confirm(); window.keys = r.keys; return true; })()`);
  for (const n of ["m", "n"]) await A.ev(`sagebrush.workspace.create("/${n}.ipynb", { content: { mode: "python", cells: [{ id: "c1", code: "${n} = 1" }] } }).then(() => true)`);
  await A.ev(`sagebrush.workspace.create("/t.txt", { content: "t 1" }).then(() => true)`);
  ok(await A.on(), "A: this browser's keys made, and sync turned on", await A.seen());
  // ---- 1. the page from before
  ok(await A.load(), "A: the page loaded again");
  for (const n of ["m", "n"]) ok((await A.nb(`${n}.ipynb`, `${n} = 1`)) && (await A.type(`${n}.ipynb`, `${n} = 2`)), `A: notebook ${n} opened and changed`, await A.seen());
  // (it counts both, or only the second if the first was left before it tried to send: waited for, not asked)
  await A.ready(`/2 notebooks can't sync/.test(document.querySelector("#wssidebar .fsync")?.textContent)`, 5_000);
  ok((await A.ready(`/notebooks? can't sync/.test(document.querySelector("#wssidebar .fsync")?.textContent)`, 30_000)) && (await A.ev(`sent.size`)) === 0, "1. the page as it was: notebooks stop, and nothing of either is sent", await A.seen());
  // ---- 2. this build's, over what that one left
  await A.ready(SYNCED);
  if (!OLD) await A.ev(`(async () => { ${META} return await new Promise((ok) => { const tx = db.transaction("meta", "readwrite"); tx.objectStore("meta").put(2, "sync:proto"); tx.oncomplete = () => ok(true); }).finally(() => db.close()); })()`);
  const was = await kept(A);
  ok(was.marker === 2 && !was.off, "(A synced encrypted, and its marker is that page's)", was);
  old = false;
  ok(await A.load(), "A: the page loaded again, this build's", await A.seen());
  ok(await A.ready(`sent.size === 2 && /^Synced/.test(document.querySelector("#wssidebar .fsync")?.textContent) && !/can't sync/.test(document.querySelector("#wssidebar .fsync").textContent)`, 20_000), "2. both notebooks go up by themselves, with nothing typed", await A.seen());
  const now = await kept(A);
  ok(now.marker === 3 && now.at === was.at && !now.off && now.why === null && now.dseq > was.dseq && !(await A.ev(`/Turn it on again|may be back/.test(document.body.innerText)`)), "2. sync goes on with the state it had: not started over, nothing said or asked", { was, now });
  await A.ev(`sagebrush.workspace.write("/t.txt", "t 2").then(() => true)`);
  // ---- 3. another browser, set up from the first
  const B = await open();
  await B.load();
  const session = await B.ev(`(async () => { ${K} window.asked = await K.DeviceKeys.enroll("B", acct); return asked.session; })()`);
  const theirs = A.ev(`(async () => { ${K} window.adds = await (await K.DeviceKeys.load(acct)).approveEnrollment(${J(session)}, fast); return adds.code(fast); })()`);
  const code = await B.ev(`asked.code({ pollMs: 50 })`);
  ok(code === (await theirs), "(both show the same digits)");
  await A.ev(`adds.approve().then(() => true)`);
  const done = A.ev(`adds.complete({ pollMs: 50 }).then(() => true)`);
  await B.ev(`(async () => { asked.confirmCode(${J(code)}); await asked.approved({ pollMs: 50 }); await asked.finish({ pollMs: 50 }); return true; })()`);
  await done;
  ok(await B.on(), "B: set up from A, and sync turned on", await B.seen());
  await B.load();
  for (const n of ["m", "n"]) ok(await B.nb(`${n}.ipynb`, `${n} = 2`), `3. another browser opens notebook ${n} with the edit that waited`, await B.seen());
  ok(await B.ready(reads("t.txt", "t 2"), 30_000), "3. and a file with the edit made since", await B.seen());
  ok((await A.type("n.ipynb", "n = 3")) && (await B.ready(has("n = 3"), 30_000)), "3. and the next edit reaches it", { A: await A.seen(), B: await B.seen() });
  // ---- 4. the first browser with the Agents page alone (web/workspace/page-sync.ts), and what carries notebooks, a file of
  // its own, not to be had at first
  refused = 0;
  await A.send("Page.navigate", { url: origin + "/agents/index.html?ui=next&chat" });
  await A.ready(`(() => { const r = [...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.querySelector(".ft-name")?.textContent === "n.ipynb"); r?.click(); return r; })()`, 30_000);
  const pane = `[...document.querySelectorAll("#artifacts .cell textarea")]`, shows = (t) => A.ready(`${pane}.some((x) => x.value === ${J(t)} && !x.readOnly && !x.disabled)`, 30_000), panes = () => A.ev(`${pane}.map((x) => x.value)`);
  const put = (t) => A.ev(`(() => { const x = ${pane}[0]; x.focus(); x.value = ${J(t)}; x.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  ok((await shows("n = 3")) && (await put("n = 4")), "4. the Agents page alone: a notebook changed in its pane", await panes());
  for (const end = Date.now() + 30_000; refused < 2 && Date.now() < end; ) await new Promise((r) => setTimeout(r, 50));
  const tried = refused, before = await B.ev(has("n = 4")), line = await A.ev(`(${PLACE})?.line ?? null`);
  refused = null;
  await A.ev(`dispatchEvent(new Event("online"))`);
  ok(tried >= 2 && !before && (await B.ready(has("n = 4"), 30_000)), "4. …the code that carries it refused, and asked for again: what was typed before it came reaches the other browser", { tried, before, A: await panes(), B: await B.seen() });
  ok(line === null || /notebooks aren't syncing yet: trying again$/.test(line), "4. …said in My files' line meanwhile", line);
  ok((await put("n = 5")) && (await B.ready(has("n = 5"), 30_000)), "4. …the next change too, as it's saved", { A: await panes(), B: await B.seen() });
  ok((await B.type("n.ipynb", "n = 6")) && (await shows("n = 6")), "4. …and the other's change shows in the pane", { A: await panes(), B: await B.seen() });
} catch (e) {
  ok(false, "no exception", String(e?.stack ?? e));
} finally {
  for (const B of all) await B.close().catch(() => {});
  site.closeAllConnections();
  site.close();
  files.closeAllConnections();
  files.close();
  await C.stop();
}
console.log(failures ? `${failures} FAILED` : "ok: a notebook's contents with end-to-end encryption, in the built page");
process.exit(failures ? 1 : 0);
