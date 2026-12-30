// ci: web-sync.13 order=47 runner=bun chrome
// The account's sync on the Agents page with no notebook page open (web/workspace/page-sync.ts): the built pages (web/dist) in
// headless Chromium, against the sync server in Miniflare (test-harness.mjs startCloud, SYNC_E2E on):
//   1. sync never turned on here: the Agents page connects to nothing;
//   2. on, in two browsers: a file made on the Agents page is on the other browser, whose own comes here, in both forms of
//      the page (a notebook: test-notebook-keys-page.mjs);
//   3. what an earlier version synced as it is: nothing is sent, and nothing of it is touched.
//   CHROME=chromium bun web/cloud/sync/test-agents-page-sync.mjs     (after SAGEBRUSH_AGENTS=1 bun web/build.ts)
import { existsSync } from "node:fs";
import { createServer, request } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { device, deviceOrigin } from "../../workspace/cloud-devices.mjs";
import { turnOn } from "../../workspace/ref-chain.mjs";

const DIST = join(dirname(fileURLToPath(import.meta.url)), "../..", "dist"), J = JSON.stringify;
const A = "a9e5a9e5-0001-4a9e-8a9e-a9e5a9e5a901", B = "a9e5a9e5-0002-4a9e-8a9e-a9e5a9e5a902";
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : "")); if (!c) failures++; };
if (!existsSync(join(DIST, "agents", "agents.js"))) {
  console.log("FAIL web/dist has no built Agents page: SAGEBRUSH_AGENTS=1 bun web/build.ts first");
  process.exit(1);
}

// (the server sends a download to its user-content domain: an origin of this test's, passed on to it under that name)
const files = createServer((req, res) => {
  const t = new URL(h.url), up = request({ host: t.hostname, port: t.port, method: req.method, path: req.url, headers: { ...req.headers, host: "files.test" } }, (r) => { res.writeHead(r.statusCode ?? 502, { ...r.headers, "access-control-allow-origin": "*" }); r.pipe(res); });
  up.on("error", (e) => { if (!res.headersSent) res.writeHead(502); res.end(String(e)); });
  req.pipe(up);
});
await new Promise((r) => files.listen(0, "127.0.0.1", r));
const h = await startCloud({ accounts: [A, B], cloud: true, limits: { SYNC_FILES_LIMIT: { namespace_id: "92001", simple: { limit: 100000, period: 60 } } }, bindings: { SYNC_E2E: "1", FILES_ORIGIN: `http://127.0.0.1:${files.address().port}` } }), open = [];
/** A browser of `id`. */
async function browserOf(id) {
  const D = await device(), o = await deviceOrigin({ target: h.url, cookie: await h.signIn(id), files: DIST });
  open.push(D, o);
  const tab = async (path, ready) => {
    const P = await D.tab();
    D.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true }); });
    await P.send("Page.navigate", { url: o.origin + path });
    await P.until(ready, 30000);
    return Object.assign(Object.create(P), { ev: (x) => P.ev(x), until: (x, ms) => P.until(x, ms).then(() => true, (e) => { console.log("     (" + String(e?.message ?? e).slice(0, 200) + ")"); return false; }), close: () => P.send("Page.close").catch(() => {}) });
  };
  return {
    o,
    agents: (ui = "next") => tab(`/agents/?ui=${ui}&chat&speed=20`, `document.readyState === "complete" && !!window.__pageFiles?.w`),
    /** a page of the site that runs nothing of ours */
    bare: () => tab("/robots.txt", `document.readyState === "complete"`),
    notebook: async () => {
      const p = await tab("/", `!!window.sagebrush?.workspace && /^Welcome/.test(document.title)`);
      await p.ev(`(localStorage.setItem("sagebrush-files-sidebar", "1"), window.was = true)`);
      await p.send("Page.reload");
      await p.until(`!window.was && !!window.__sbTestWs && !!document.querySelector("#wssidebar .fh button[aria-label=More]")`, 30000);
      return p;
    },
  };
}
const NB = "window.__sbTestWs", AG = "window.__pageFiles.w";
const text = (w, p) => `${w}.read(${J(p)}).then((r) => new TextDecoder().decode(r.content), () => null)`;
const meta = (P, w, k) => P.ev(`new Promise((r) => { const q = ${w}.ws.transaction("meta").objectStore("meta").get(${J(k)}); q.onsuccess = () => r(q.result ?? null); })`);
const CARRIER = `performance.getEntriesByType("resource").some((e) => /\\/agents\\/notebook-sync-[0-9a-f]{16}\\.js$/.test(e.name))`;
const settle = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  const one = await browserOf(A), two = await browserOf(A);
  // ---- 1
  {
    const no = await browserOf(A), g = await no.agents("classic");
    await settle(2500);
    ok(!(await g.ev(CARRIER)), "1: …nor fetches what carries notebooks");
    ok(no.o.upgrades() === 0 && (await meta(g, AG, "sync:current")) === null, "1: sync not turned on in this browser: the Agents page connects to nothing", no.o.upgrades());
    await g.close();
  }
  // ---- 2
  const p = await one.notebook(), q = await two.notebook();
  const how = [await turnOn(p, null, null, 30000), await turnOn(q, p, null, 30000)];
  ok(J(how) === J(["first", "added"]), "2: (sync on in two browsers, by the notebook page)", how);
  await p.close();
  for (const ui of ["next", "classic"]) {
    const g = await one.agents(ui), up = `/from-agents-${ui}.txt`, down = `/from-notebook-${ui}.txt`;
    await g.ev(`${AG}.create(${J(up)}, { content: "made on the Agents page" }).then(() => true)`);
    ok((await q.until(`${text(NB, up)}.then((t) => t === "made on the Agents page")`, 30000)), `2: ${ui}: a file made on the Agents page, the only one open, is on the other browser`);
    await q.ev(`${NB}.create(${J(down)}, { content: "made elsewhere" }).then(() => true)`);
    ok(await g.until(`${text(AG, down)}.then((t) => t === "made elsewhere")`, 30000), `2: ${ui}: …and the other one's comes here`);
    await g.close();
    await settle(500);
  }
  // ---- 3
  {
    const b = await browserOf(B), n = await b.notebook(), first = await turnOn(n, null, null, 30000);
    // (from a page of no sync's: the notebook page, still open, may give it this build's marker again, as it does for what was
    //  synced encrypted)
    const db = await n.ev(`${NB}.ws.name`);
    await n.close();
    await settle(1000);
    const x = await b.bare();
    await x.ev(`new Promise((r, no) => { const q = indexedDB.open(${J(db)}); q.onerror = () => no(q.error); q.onsuccess = () => { const tx = q.result.transaction("meta", "readwrite"); tx.objectStore("meta").put(2, "sync:proto"); tx.oncomplete = () => { q.result.close(); r(true); }; tx.onerror = () => no(tx.error); }; })`);
    await x.close();
    await settle(500);
    const was = b.o.upgrades(), g = await b.agents(), lease = J(await meta(g, AG, "sync:current"));
    await g.ev(`${AG}.create("/stays.txt", { content: "here" }).then(() => true)`);
    await settle(3000);
    const now = [await meta(g, AG, "sync:proto"), J(await meta(g, AG, "sync:current"))];
    ok(first === "first" && b.o.upgrades() === was && now[0] === 2 && now[1] === lease && !JSON.parse(lease).off, "3: an earlier version's sync here: the Agents page connects to nothing, and leaves it as it is", { first, was, up: b.o.upgrades(), now, lease });
  }
} catch (e) {
  console.error(e);
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 300));
} finally {
  for (const x of open) await x.close().catch(() => {});
  files.closeAllConnections();
  files.close();
  await h.stop();
}
console.log(failures ? `${failures} FAILED` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
