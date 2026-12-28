// ci: web-runner order=481 runner=bun chrome
// The file sidebar (web/workspace/browser.ts) never draws an older list over a newer one, as mounted: its refresh reads
// the workspace's list and draws it, and two refreshes at once (a change while one reads) could answer out of order;
// the older list, answered last, was drawn (CI's test-workspace-browser "the default sidebar (272 px)…: null"). The
// one-at-a-time rule itself is a unit test (serial-refresh.ts, test-refresh-serial.mjs); these rows check the
// sidebar's own wiring of it, through its two ways in: the workspace's watch callback and the public refresh(). Both
// are deterministic: list() answers only when released, the watch's 150 ms timer is held and fired by the test, and
// every wait is on a condition, none on time. And the desktop app (#3620): with its markers set the sidebar mounts and
// lists the files (a local named like the imported inApp, read in its own initializer, threw before the first list).
// And the list drawn again under an open menu, or while the mouse is held on a row: Rename and the click act on the row
// shown, and later changes are listed.
//   CHROME=google-chrome bun web/workspace/test-browser-refresh-order.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the page: the sidebar, on a workspace whose list() reads the files at once and answers when told
const out = mkdtempSync(join(tmpdir(), "sb-refresh-order-"));
const built = await Bun.build({ entrypoints: [join(here, "browser.ts")], outdir: out, naming: "browser.js", target: "browser", format: "esm" });
if (!built.success) {
  console.error(built.logs.join("\n"));
  process.exit(1);
}
writeFileSync(join(out, "index.html"), `<!doctype html><meta charset="utf-8"><title>sidebar refresh order test</title><div id="box" style="width:272px;height:600px"></div>
<script type="module">
import { mountBrowser } from "/browser.js";
// (the watch's 150 ms timer held until the test fires it; every other timer as usual)
const realSetTimeout = window.setTimeout.bind(window), held = [];
window.setTimeout = (f, ms, ...a) => (ms === 150 ? (held.push(() => f(...a)), -held.length) : realSetTimeout(f, ms, ...a));
window.fire150 = () => { const t = held.splice(0); for (const f of t) f(); return t.length; };
const files = [], now = Date.now(), calls = [];
let watcher = null;
const entry = (p) => ({ path: p, kind: "notebook", ref: "id" + p, mode: "python", created: now, updated: now, made: "person" });
window.hold = false;
const ws = new Proxy({
  list: () => { const read = files.map(entry), c = { read: read.map((e) => e.path) }; calls.push(c);
    return window.hold ? new Promise((r) => { c.answer = () => { c.answered = true; r(read); }; }) : Promise.resolve(read); },
  watch: (f) => { watcher = f; return () => {}; },
  contentIds: async () => ({ notebook: new Set(), board: new Set() }),
  pathOf: () => null,
}, { get: (t, k) => (k in t ? t[k] : async () => null) });
window.calls = calls;
window.waitingCalls = () => calls.filter((c) => c.answer && !c.answered).length;
window.add = (p, told = true) => { files.push(p); if (told) watcher?.({ path: p }); };
window.rows = () => [...document.querySelectorAll("#box .frow[data-sel]")].map((r) => r.dataset.path);
// (every waiting list call answered, the newest first, until none has waited for 20 quiet turns of the event loop
// and every given promise has settled: an older one answered after a newer one, whenever two wait at once)
window.drain = async (...ps) => {
  let done = ps.length === 0;
  Promise.allSettled(ps).then(() => { done = true; });
  for (let quiet = 0, i = 0; quiet < 20 || !done; i++) {
    if (i > 100000) return false;
    const open = calls.filter((c) => c.answer && !c.answered);
    if (open.length) { quiet = 0; for (const c of open.reverse()) c.answer(); }
    else quiet++;
    await new Promise((r) => realSetTimeout(r, 0));
  }
  return true;
};
window.b = mountBrowser(document.getElementById("box"), { ws, current: () => undefined, open: () => {} });
window.mountBrowser = mountBrowser;
// (a list of its own, with another device's notebook; whether notebooks stay there is answered when the test says so)
window.mountAsked = () => {
  document.getElementById("box").style.display = "none";
  const box = document.createElement("div"), l = ["/a.ipynb", "/b.ipynb"].map(entry), m = { box, opened: [], renamed: [] };
  l.push({ ...entry("/there.ipynb"), remote: true });
  box.style.cssText = "position:fixed;left:0;top:0;width:272px;height:600px;background:#fff;z-index:5";
  document.body.append(box);
  const w = new Proxy({ list: async () => l.map((x) => ({ ...x })), watch: () => () => {}, contentIds: async () => ({ notebook: new Set(), board: new Set() }), pathOf: async (k, ref) => l.find((x) => x.ref === ref)?.path,
    rename: async (from, to) => { m.renamed.push(from + " " + to); const e = l.find((x) => x.path === from); e.path = to; return { ...e }; } }, { get: (t, k) => (k in t ? t[k] : async () => null) });
  m.add = (p) => l.push(entry(p));
  // (moved elsewhere, and another put at its path)
  m.away = (p, to) => { l.find((x) => x.path === p).path = to; };
  m.other = (p) => l.push({ ...entry(p), ref: "another" + p, created: now + 1 });
  m.touch = (p) => { l.find((x) => x.path === p).updated = now + 1000; };
  m.folder = (p) => l.push({ ...entry(p), kind: "folder", ref: null });
  m.b = mountBrowser(box, { ws: w, current: () => undefined, open: (e) => void m.opened.push(e.path), notebooksStay: () => new Promise((r) => { m.stay = () => r(true); }) });
  m.row = (p) => box.querySelector('.frow[data-sel][data-path="' + p + '"]');
  m.at = (p) => { const r = m.row(p).querySelector(".n").getBoundingClientRect(); return { x: r.left + 5, y: r.top + r.height / 2 }; };
  m.told = () => /only on another device/.test(m.row("/there.ipynb").querySelector(".n").title);
  m.end = () => { m.b.destroy(); box.remove(); };
  return (window.m = m);
};
window.fixedWs = new Proxy({ list: () => Promise.resolve(["/w.ipynb", "/x.ipynb", "/y.ipynb", "/z.ipynb"].map(entry)), watch: () => () => {},
  contentIds: async () => ({ notebook: new Set(), board: new Set() }), pathOf: () => null }, { get: (t, k) => (k in t ? t[k] : async () => null) });
window.ready = true;
</script>`);
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
  const p = new URL(req.url).pathname;
  if (p === "/") return new Response(readFileSync(join(out, "index.html")), { headers: { "content-type": "text/html" } });
  if (p === "/browser.js") return new Response(readFileSync(join(out, "browser.js")), { headers: { "content-type": "text/javascript" } });
  return new Response("not found", { status: 404 });
} });

let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-refresh-order-chrome-"));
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
  await ev("drain(b.refresh())"); // (the mount's first refresh, settled)

  // the watch callback: a file made while a refresh reads (its list held) is read again after it, and both are shown
  {
    const from = await ev("calls.length");
    await ev("(hold = true, add('/x.ipynb'), 1)");
    const firstTimer = await ev("fire150()");
    check(firstTimer === 1 && (await until(() => ev(`calls.length === ${from + 1} && waitingCalls() === 1`))), "the watch: the first change's refresh reads, its list held: " + JSON.stringify({ firstTimer, calls: await ev("calls.length - " + from) }));
    await ev("(add('/y.ipynb'), 1)");
    const secondTimer = await ev("fire150()");
    await ev("drain()");
    const read = (await ev("calls.map((c) => c.read)")).slice(from);
    check(secondTimer === 1, "the watch: a second change while the first refresh reads asks for a refresh too: " + secondTimer);
    check(read.length === 2 && read[0].length === 1 && read[1].length === 2, "the watch: two list reads, one before y was made and one after: " + JSON.stringify(read));
    check(JSON.stringify(await ev("rows()")) === JSON.stringify(["/x.ipynb", "/y.ipynb"]), "the watch: …and the sidebar shows both files: " + JSON.stringify(await ev("rows()")));
  }

  // the public refresh(): one asked for while another reads, its answers released the newest first: the newer list stays
  {
    await ev("(window.p1 = b.refresh(), 1)");
    await ev("(add('/z.ipynb', false), window.p2 = b.refresh().then(() => rows()), 1)");
    check(await ev("drain(p1, p2)"), "refresh(): every list answered and both refreshes ended");
    const atP2 = await ev("p2");
    check(atP2.includes("/z.ipynb"), "refresh(): a refresh asked for while another reads: when it ends, the file made before it is shown: " + JSON.stringify(atP2));
    check(JSON.stringify(await ev("rows()")) === JSON.stringify(["/x.ipynb", "/y.ipynb", "/z.ipynb"]), "refresh(): …and stays shown, though the older list answered last: " + JSON.stringify(await ev("rows()")));
  }

  // the list drawn again under the pointer (the answer to whether notebooks sync here comes then)
  {
    const mouse = async (type, p, button = "left") => send("Input.dispatchMouseEvent", { type, ...p, button, buttons: type === "mousePressed" ? (button === "left" ? 1 : 2) : 0, clickCount: 1 });
    const key = async (k) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: k === "Enter" ? 13 : 27, ...(k === "Enter" && type === "keyDown" ? { text: "\r" } : {}) }); };
    const start = async () => { await ev("(mountAsked(), 1)"); return until(() => ev("!!m.stay && !!m.row('/a.ipynb')")); };
    const settle = () => ev("new Promise((r) => setTimeout(r, 100))");
    const renameOf = async (name) => {
      const p = await ev("m.at('/a.ipynb')");
      await mouse("mousePressed", p, "right"); await mouse("mouseReleased", p, "right");
      await until(() => ev("!!document.querySelector('.sbfmenu')"), 3000);
      await ev("(m.old = m.row('/a.ipynb'), m.stay(), 1)");
      const redrawn = await until(() => ev("m.told() && !m.old.isConnected"), 3000);
      await ev("([...document.querySelectorAll('.sbfmenu button')].find((x) => x.textContent === 'Rename').click(), 1)");
      const box = await ev("(() => { const i = m.box.querySelector('.frow input'); return !!i && document.activeElement === i && i.closest('.frow').dataset.path === '/a.ipynb' && i.closest('.frow').dataset.recent === undefined && i.value; })()");
      if (name) await send("Input.insertText", { text: name });
      return { redrawn, box };
    };
    check(await start(), "a list with another device's notebook is shown");
    const esc = await renameOf();
    await key("Escape");
    await ev("(m.add('/new.ipynb'), m.b.refresh())");
    await settle();
    check(esc.redrawn && esc.box === "a" && (await ev("!!m.row('/new.ipynb') && !m.box.querySelector('.frow input')")), "Rename in a row's menu, the list drawn again under it: the row shown takes the name, and after Escape a new file is listed: " + JSON.stringify({ ...esc, rows: await ev("[...m.box.querySelectorAll('.frow[data-sel]')].map((r) => r.dataset.path)") }));
    await ev("m.end()");
    await start();
    const ent = await renameOf("named");
    await key("Enter");
    await until(() => ev("m.renamed.length > 0 && !!m.row('/named.ipynb')"), 3000);
    check(ent.box === "a" && (await ev("m.renamed.join()")) === "/a.ipynb /named.ipynb" && (await ev("!!m.row('/named.ipynb')")), "…and Enter renames that file: " + JSON.stringify({ ...ent, renamed: await ev("m.renamed") }));
    await ev("m.end()");
    // (another file at its path when an item of its menu is chosen; and one come there after Move to… was)
    const menuOf = async (name) => {
      const p = await ev(`(m.row(${JSON.stringify(name)}).scrollIntoView({ block: "center" }), m.at(${JSON.stringify(name)}))`);
      await mouse("mousePressed", p, "right"); await mouse("mouseReleased", p, "right");
      return until(() => ev("!!document.querySelector('.sbfmenu')"), 3000);
    };
    const choose = (what) => ev(`(() => { const b = [...document.querySelectorAll('.sbfmenu button')].find((x) => x.textContent === ${JSON.stringify(what)}); b?.click(); return !!b; })()`);
    await start();
    await menuOf("/a.ipynb");
    await ev("(m.away('/a.ipynb', '/old.ipynb'), m.other('/a.ipynb'), m.b.refresh())");
    await settle();
    await choose("Rename");
    await settle();
    check(await ev("!m.box.querySelector('.frow input') && !m.renamed.length && /moved or replaced meanwhile: not renamed/.test(m.box.textContent)"), "Rename, chosen once another file has the name: refused, and said: " + JSON.stringify(await ev("[m.renamed, !!m.box.querySelector('.frow input'), m.box.textContent.slice(0, 300)]")));
    await ev("m.end()");
    await start();
    await ev("(m.folder('/d'), m.b.refresh())");
    await settle();
    await menuOf("/a.ipynb");
    await ev("(m.away('/a.ipynb', '/old.ipynb'), m.b.refresh())");
    await settle();
    await choose("Move to…");
    await until(() => ev("[...document.querySelectorAll('.sbfmenu button')].some((x) => x.textContent === 'd')"), 3000);
    await ev("(m.other('/a.ipynb'), m.b.refresh())");
    await settle();
    await choose("d");
    await settle();
    check((await ev("m.renamed.join()")) === "/old.ipynb /d/old.ipynb", "Move to…, another file at the name once a folder is chosen: that one stays: " + JSON.stringify(await ev("m.renamed")));
    await ev("m.end()");
    // (a long list, the file in Recent too, which is scrolled away: the folders to move it to beside the row it was opened on)
    await start();
    await ev("(m.box.style.height = '360px', m.folder('/d'), [...Array(40)].forEach((_, i) => m.add('/n' + String(i).padStart(2, '0') + '.ipynb')), m.touch('/n39.ipynb'), m.b.refresh())");
    await settle();
    const long = await menuOf("/n39.ipynb");
    await ev("(m.old = m.row('/n39.ipynb'), m.top = m.old.parentElement.scrollTop, m.stay(), 1)");
    const again = await until(() => ev("!m.old.isConnected"), 3000);
    await ev("(() => { const t = m.row('/n39.ipynb').parentElement; t.scrollTop = m.top; })()");
    await choose("Move to…");
    await until(() => ev("[...document.querySelectorAll('.sbfmenu button')].some((x) => x.textContent === 'd')"), 3000);
    const at = await ev("(() => { const b = [...document.querySelectorAll('.sbfmenu button')].find((x) => x.textContent === 'd').getBoundingClientRect(), r = m.row('/n39.ipynb').getBoundingClientRect(); return { recent: !!m.box.querySelector('.frow[data-recent][data-path=\"/n39.ipynb\"]'), top: b.top, bottom: b.bottom, high: innerHeight, row: r.top }; })()");
    check(long && again && at.recent && at.top >= 0 && at.bottom <= at.high && Math.abs(at.top - at.row) < 120, "Move to… in a long list drawn again: the folders are beside the row: " + JSON.stringify(at));
    await ev("(document.querySelector('.sbfmenu')?.sbClose(), m.end())");
    // (a press, the answer, the release)
    await start();
    const p = await ev("m.at('/b.ipynb')");
    await mouse("mousePressed", p);
    await ev("(m.stay(), 1)");
    await settle();
    await mouse("mouseReleased", p);
    const drawn = await until(() => ev("m.told()"), 3000);
    check((await ev("m.opened.join()")) === "/b.ipynb" && drawn, "a click on a notebook, the answer between its press and its release: it opens, and the list is drawn after: " + JSON.stringify({ opened: await ev("m.opened"), drawn }));
    // (a press let go elsewhere holds nothing back)
    await mouse("mousePressed", p);
    await mouse("mouseReleased", { x: 500, y: 400 });
    await ev("(m.add('/later.ipynb'), m.b.refresh())");
    await settle();
    check(await ev("!!m.row('/later.ipynb')"), "…and after a press let go outside the list, a new file is listed");
    await ev("(m.end(), document.getElementById('box').style.display = '', 1)");
  }

  // the desktop app's markers (#3620): the sidebar mounted with them set opens and lists the files (a local named
  // like the imported inApp and read in its own initializer threw a ReferenceError there, before the first list)
  const inApp = await ev(`(async () => {
    window.__SB_DESKTOP_APP__ = true;
    window.__TAURI_INTERNALS__ = { invoke: () => Promise.resolve(null), transformCallback: () => 0 };
    const box = document.createElement("div");
    box.style.cssText = "width:272px;height:400px";
    document.body.append(box);
    try {
      const b2 = mountBrowser(box, { ws: fixedWs, current: () => undefined, open: () => {} });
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
console.log(`ok: the sidebar never draws an older list over a newer one, and mounts in the desktop app, ${checks} checks`);
process.exit(0);
