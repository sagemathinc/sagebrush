// ci: web-runner order=482 runner=bun chrome
// The file browser on a CoCalc project's files (web/workspace/project-files.ts, plan S7, milestone M1: read-only): the
// sidebar itself, mounted on ProjectFiles over a stand-in for the project's file-sync service. The top folder is read,
// and a folder only once it's opened; dot-names aren't shown; a notebook opens by its path (host.open); a data file
// offers Download, which reads it; no write is offered (New, Upload, Rename, Move, Duplicate, Trash, drag, F2, Delete)
// and each is refused if called; a change elsewhere shows after the change check, which reads only the folders shown,
// recovers after an outage, keeps no folder a check in flight saw closed, and slows down while hidden; opening a folder
// reads it alone; Trash is the project's .local/share/sagebrush/trash/, and a folder of the project's named Trash is an
// ordinary one; a text file never reaches the page's own editors; readUpTo refuses a larger file unread; a listing stays
// within its bounds; this browser's own workspace keeps its times (a 0 included) and Recent. With writes on (S7, M2's
// first set, over the S2 contract's fake): only New folder, Rename and Move, and Move to Trash are offered, and each
// works from the panel; Trash offers no Restore or Delete for good yet, and Undo isn't offered for a Trash it can't
// restore. (The write verbs themselves, their versions and refusals: test-project-files-writes.mjs, no browser.)
//   CHROME=google-chrome bun web/workspace/test-project-files.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the page: the sidebar on ProjectFiles, over a project held in memory whose calls are counted
const out = mkdtempSync(join(tmpdir(), "sb-project-files-"));
const built = await Bun.build({ entrypoints: [join(here, "browser.ts"), join(here, "project-files.ts"), join(here, "../cocalc/fake-session.js")], outdir: out, naming: "[name].js", target: "browser", format: "esm" });
if (!built.success) {
  console.error(built.logs.join("\n"));
  process.exit(1);
}
writeFileSync(join(out, "index.html"), `<!doctype html><meta charset="utf-8"><title>project files test</title><div id="box" style="width:400px;height:700px"></div>
<script type="module">
import { mountBrowser, registerLocation, locations } from "/browser.js";
window.registerLocation = registerLocation;
window.locationIds = () => locations().map((l) => l.id);
import { ProjectFiles } from "/project-files.js";
import { fakeSession } from "/fake-session.js";
window.fakeSession = fakeSession;
// (the project: path -> bytes for a file, null for a folder; paths as the service has them, "" the top)
const now = Date.now();
const tree = new Map([
  ["a.ipynb", "{}"], ["b.ipynb", "{}"], ["data", null], ["data/x.csv", "1,2\\n"], ["deep", null], ["deep/inner", null], ["deep/inner/z.txt", "z"],
  [".hidden", "secret"], [".local", null], [".local/share", null], [".local/share/sagebrush", null], [".local/share/sagebrush/trash", null], [".local/share/sagebrush/trash/old.ipynb", "{}"],
]);
window.calls = { list: [], read: [] };
// (controls: the service offline; one folder's list() held until released; the page's code editor hook, recorded)
window.offline = false;
window.holdDir = null;
window.codeCalls = [];
window.__sbCode = (e) => { codeCalls.push(e.path); return true; };
const fs = {
  list: async (dir) => {
    calls.list.push(dir);
    // (the answer as the project is at the call: a held call answers with what was there then)
    const held = window.holdDir === dir ? window.hold : null;
    if (window.offline) throw Object.assign(new Error("offline"), { code: "OFFLINE" });
    if (window.forbid === dir) throw Object.assign(new Error("forbidden"), { code: "FORBIDDEN" });
    if (dir !== "" && tree.get(dir) !== null) throw Object.assign(new Error("no such folder"), { code: "NOT_FOUND" });
    const pre = dir === "" ? "" : dir + "/";
    const out = [...tree].filter(([p]) => p.startsWith(pre) && p.length > pre.length && !p.slice(pre.length).includes("/"))
      .map(([p, v]) => ({ name: p.slice(pre.length), isDir: v === null, size: v?.length ?? 0, version: String(v?.length ?? 0) + ":" + p.length + ":" + (v ?? "").slice(0, 8) }));
    if (held) await held;
    if (held && window.failHeld) throw Object.assign(new Error("offline"), { code: "OFFLINE" });
    return out;
  },
  read: async (p) => { calls.read.push(p); const v = tree.get(p); if (typeof v !== "string") throw new Error("not a file"); return { bytes: new TextEncoder().encode(v), version: "1", sha256: "00" }; },
};
window.tree = tree;
window.files = new ProjectFiles(fs, { poll: { visible: 3600e3, hidden: 3600e3 } });
window.opened = [];
window.b = mountBrowser(document.getElementById("box"), { ws: files, heading: "This project", open: (e, how) => opened.push({ path: e.path, kind: e.kind, ref: e.ref, how }) });
window.rows = () => [...document.querySelectorAll(".frow[data-sel]")].map((r) => r.dataset.path);
window.row = (p) => document.querySelector('.frow[data-path="' + CSS.escape(p) + '"]');
window.menu = () => [...document.querySelectorAll(".sbfmenu button")].map((x) => x.textContent);
window.ProjectFiles = ProjectFiles;
window.mountBrowser = mountBrowser;
window.fs = fs;
window.ready = true;
</script>`);
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
  const p = new URL(req.url).pathname;
  if (p === "/") return new Response(readFileSync(join(out, "index.html")), { headers: { "content-type": "text/html" } });
  if (p === "/browser.js" || p === "/project-files.js" || p === "/fake-session.js") return new Response(readFileSync(join(out, p.slice(1))), { headers: { "content-type": "text/javascript" } });
  return new Response("not found", { status: 404 });
} });

let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-project-files-chrome-"));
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
  await until(() => ev("window.ready === true").catch(() => false), 30000);
  await until(() => ev("rows().length > 0"));

  // the top folder: folders first, then files by name; no dot-name; only the top read (no folder is open yet)
  check(JSON.stringify(await ev("rows()")) === JSON.stringify(["/data", "/deep", "/a.ipynb", "/b.ipynb"]), "the top folder's rows, folders first, no dot-name: " + JSON.stringify(await ev("rows()")));
  check(JSON.stringify(await ev("calls.list")) === JSON.stringify([""]), "only the top folder read before any is opened: " + JSON.stringify(await ev("calls.list")));
  check((await ev("[...document.querySelectorAll('.fgrp')].map((x) => x.textContent)")).includes("This project"), "the heading the page gave");
  // (list() gives no times: no Recent, and no time drawn or said as one (never 1970))
  check((await ev("document.querySelectorAll('.frow:not([data-sel])').length")) === 0, "no Recent: the project's files have no times here");
  check((await ev("row('/a.ipynb').querySelector('.n').title")).includes("Last modified not known"), "a file's time said as not known: " + await ev("row('/a.ipynb').querySelector('.n').title"));
  check((await ev("row('/a.ipynb').querySelector('.t').textContent")) === "", "…and none drawn beside it");
  // (a file added elsewhere: shown after the change check)
  await ev("(tree.set('c.txt', 'c'), 1)");
  await ev("files.poll()");
  check(await until(() => ev("rows().includes('/c.txt')")), "a file added at the top shows after the change check");

  // a folder read as it opens, and only then
  await ev("(calls.list.length = 0, row('/data').click(), 1)");
  check(await until(() => ev("rows().includes('/data/x.csv')")), "an opened folder's entries shown: " + JSON.stringify(await ev("rows()")));
  check(JSON.stringify(await ev("calls.list")).includes('"data"') && !JSON.stringify(await ev("calls.list")).includes('"deep'), "opening a folder reads it, and no other folder: " + JSON.stringify(await ev("calls.list")));

  // a notebook opens by its path, through the page
  await ev("row('/a.ipynb').click()");
  check(JSON.stringify(await ev("opened")) === JSON.stringify([{ path: "/a.ipynb", kind: "notebook", ref: "/a.ipynb", how: "here" }]), "a notebook opened by its path: " + JSON.stringify(await ev("opened")));
  // a data file: no preview here, its Download offered, which reads it from the project
  await ev("row('/data/x.csv').click()");
  check((await ev("document.querySelector('.ftoast span')?.textContent ?? ''")).includes("can't be shown here yet"), "a data file says it can't be shown here");
  await ev("(calls.read.length = 0, [...document.querySelectorAll('.ftoast button')].find((x) => x.textContent === 'Download').click(), 1)");
  check(await until(() => ev("calls.read.includes('data/x.csv')")), "its Download reads the file from the project: " + JSON.stringify(await ev("calls.read")));

  // read-only: no write offered anywhere
  check(await ev("document.querySelector('.fh button[aria-label=New]').hidden && document.querySelector('.fh button[aria-label=Upload]').hidden"), "New and Upload aren't offered");
  await ev("(row('/data/x.csv').querySelector('.more').click(), 1)");
  const fileMenu = await ev("menu()");
  check(JSON.stringify(fileMenu) === JSON.stringify(["Download", "Copy path name"]), "a file's menu offers only what reads: " + JSON.stringify(fileMenu));
  await ev("(document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })), document.querySelectorAll('.sbfmenu').forEach((m) => m.sbClose?.()), row('/data').querySelector('.more').click(), 1)");
  const folderMenu = await ev("menu()");
  check(!folderMenu.some((x) => /New|Upload|Rename|Move|Trash|older versions|3D/.test(x)), "a folder's menu offers no write: " + JSON.stringify(folderMenu));
  await ev("(document.querySelectorAll('.sbfmenu').forEach((m) => m.sbClose?.()), 1)");
  await ev("(row('/b.ipynb').querySelector('.more').click(), 1)");
  const nbMenu = await ev("menu()");
  check(JSON.stringify(nbMenu) === JSON.stringify(["Open", "Open in a new tab", "Copy path name"]), "a notebook's menu: open, and copy its path: " + JSON.stringify(nbMenu));
  await ev("(document.querySelectorAll('.sbfmenu').forEach((m) => m.sbClose?.()), 1)");
  await ev("(row('/b.ipynb').focus(), row('/b.ipynb').dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true })), row('/b.ipynb').dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })), 1)");
  check(await ev("!document.querySelector('.frow input') && rows().includes('/b.ipynb')"), "F2 starts no rename, Delete moves nothing");
  check(await ev("rows().every((p) => !row(p).draggable)"), "no row can be dragged");
  check(!(await ev("[...document.querySelectorAll('.ffoot button')].some((x) => x.textContent === 'Trash')")), "no Trash link in the foot");
  // (⋯ would offer nothing here (no Trash, Storage, 3D or sort by time; the page adds nothing): not shown)
  check(await ev("document.querySelector('.fh button[aria-label=More]').hidden"), "no ⋯ button when it would offer nothing");
  const refused = await ev(`(async () => { const out = []; for (const v of ["rename", "mkdir", "createByPerson", "putFile", "duplicate", "remove", "restore", "discard", "emptyTrash"]) { try { await files[v]("/a.ipynb", "/z.ipynb"); out.push(v + ": done"); } catch (e) { out.push(e.code === "invalid" && /can't be changed here/.test(e.message) ? "" : v + ": " + e); } } return out.filter(Boolean); })()`);
  check(refused.length === 0, "every write verb refused, saying why: " + JSON.stringify(refused));

  // a change elsewhere: shown once the change check runs, which reads only the folders shown
  await ev("(tree.set('data/y.csv', '3'), tree.set('deep/inner/w.txt', 'w'), calls.list.length = 0, 1)");
  check(await ev("files.poll()"), "the change check sees a file added to a folder shown");
  check(await until(() => ev("rows().includes('/data/y.csv')")), "…and the browser shows it: " + JSON.stringify(await ev("rows()")));
  const polled = await ev("calls.list.slice()");
  check(!polled.some((d) => d.startsWith("deep")), "the change check reads no folder that isn't shown: " + JSON.stringify(polled));
  await ev("(calls.list.length = 0, 1)");
  check(!(await ev("files.poll()")), "nothing changed: the change check says so");
  check(JSON.stringify((await ev("calls.list")).slice().sort()) === JSON.stringify(["", "data"]), "it reads the top folder and the open one: " + JSON.stringify(await ev("calls.list")));
  // (a folder closed: the next listing forgets it, so the change check stops reading it)
  await ev("row('/data').click()");
  await until(() => ev("!rows().includes('/data/x.csv')"));
  await ev("b.refresh()");
  await ev("(calls.list.length = 0, files.poll())");
  check(JSON.stringify(await ev("calls.list")) === JSON.stringify([""]), "a closed folder isn't read by the change check: " + JSON.stringify(await ev("calls.list")));
  // (Move to…'s walk, a listing without `open`, adds nothing to what the change check reads)
  await ev("files.list('/', { recursive: true })");
  await ev("(calls.list.length = 0, files.poll())");
  check(JSON.stringify(await ev("calls.list")) === JSON.stringify([""]), "a one-off walk adds no folder to the change check: " + JSON.stringify(await ev("calls.list")));

  // Trash is the project's .local/share/sagebrush/trash, shown as /Trash; missing: empty
  const trash = await ev("files.list('/Trash').then((l) => l.map((e) => e.path))");
  check(JSON.stringify(trash) === JSON.stringify(["/Trash/old.ipynb"]), "Trash lists the project's .local/share/sagebrush/trash: " + JSON.stringify(trash));
  const noTrash = await ev("(tree.delete('.local/share/sagebrush/trash/old.ipynb'), tree.delete('.local/share/sagebrush/trash'), files.list('/Trash'))");
  check(Array.isArray(noTrash) && noTrash.length === 0, "a project with no Trash yet: Trash is empty, not an error");
  // stat and read by path
  check((await ev("files.stat('/deep/inner/z.txt').then((e) => e && e.kind + ' ' + e.size)")) === "file 1", "stat of a nested file");
  check((await ev("files.stat('/nope').then((e) => e === undefined)")), "stat of a missing path: undefined");
  // a listing within its bounds
  const bounded = await ev("new ProjectFiles(fs, { limits: { maxEntries: 5, maxFolders: 2 } }).list('/', { recursive: true }).then((l) => l.length)");
  check(bounded <= 5, "a listing stays within maxEntries: " + bounded);
  const folders = await ev("(calls.list.length = 0, new ProjectFiles(fs, { limits: { maxEntries: 1000, maxFolders: 2 } }).list('/', { recursive: true }).then(() => calls.list.length))");
  check(folders === 2, "a listing reads at most maxFolders folders: " + folders);

  // a text file never reaches the page's own code editor (it opens this browser's files, not the project's)
  check((await ev("codeCalls.length")) === 0, "a project's file never goes to the page's code editor hook: " + JSON.stringify(await ev("codeCalls")));
  // readUpTo: a file over the bound refused (limit) before it's read, never cut short
  const big = await ev("(calls.read.length = 0, files.readUpTo('/data/x.csv', 1).then(() => 'read', (e) => e.code + ' reads=' + calls.read.length))");
  check(big === "limit reads=0", "readUpTo refuses a file over its bound before reading it: " + big);
  check((await ev("files.readUpTo('/data/x.csv', 100).then((r) => r.content.length)")) === 4, "…and reads one within it");
  check((await ev("files.readUpTo('/a.ipynb', 100).then(() => 'read', (e) => e.code)")) === "invalid", "readUpTo refuses a notebook, as the workspace does (data files only)");

  // opening a folder reads that folder alone, even with another open
  await ev("(calls.list.length = 0, row('/data').click(), 1)");
  await until(() => ev("rows().includes('/data/x.csv')"));
  check(JSON.stringify(await ev("calls.list")) === '["data"]', "opening a folder reads it alone: " + JSON.stringify(await ev("calls.list")));
  await ev("(calls.list.length = 0, row('/deep').click(), 1)");
  await until(() => ev("rows().includes('/deep/inner')"));
  check(JSON.stringify(await ev("calls.list")) === '["deep"]', "opening a second folder reads only it, not the top or the one open: " + JSON.stringify(await ev("calls.list")));
  // closing one: forgotten by the change check, and by a search (no file deleted meanwhile shown from before)
  await ev("(row('/data').click(), tree.delete('data/x.csv'), calls.list.length = 0, 1)");
  await ev("files.poll()");
  check(!(await ev("calls.list")).includes("data"), "a folder just closed isn't read by the change check: " + JSON.stringify(await ev("calls.list")));
  await ev("(document.querySelector('.fsearch').value = 'x.csv', document.querySelector('.fsearch').dispatchEvent(new Event('input')), 1)");
  await sleep(400);
  check(!(await ev("rows()")).includes("/data/x.csv"), "a search shows nothing of a closed folder's from before: " + JSON.stringify(await ev("rows()")));
  await ev("(document.querySelector('.fsearch').value = '', document.querySelector('.fsearch').dispatchEvent(new Event('input')), 1)");
  await sleep(400);
  // a check in flight while a folder closes: the folder doesn't come back into the check
  await ev("(window.hold = new Promise((r) => (window.release = r)), window.holdDir = 'deep', window.pp = files.poll(), 1)");
  await until(() => ev("calls.list.includes('deep')"));
  await ev("(row('/deep').click(), release(), window.holdDir = null, 1)");
  await ev("pp");
  await ev("(calls.list.length = 0, files.poll())");
  check(!(await ev("calls.list")).includes("deep"), "a folder closed while a check read it isn't read by the next: " + JSON.stringify(await ev("calls.list")));

  // a folder of the project's own named Trash: an ordinary folder, never the project's Trash
  await ev("(tree.set('Trash', null), tree.set('Trash/notes.txt', 'n'), tree.set('.local/share/sagebrush/trash', null), tree.set('.local/share/sagebrush/trash/removed.txt', 'r'), 1)");
  await ev("files.poll()");
  await until(() => ev("rows().includes('/Trash')"));
  await ev("(calls.list.length = 0, row('/Trash').click(), 1)");
  await until(() => ev("rows().includes('/Trash/notes.txt')"));
  check(!(await ev("rows()")).includes("/Trash/removed.txt") && JSON.stringify(await ev("calls.list")) === '["Trash"]', "a folder named Trash lists its own files, not the project's Trash: " + JSON.stringify({ rows: await ev("rows()"), list: await ev("calls.list") }));
  await ev("(calls.read.length = 0, row('/Trash/notes.txt').querySelector('.more').click(), [...document.querySelectorAll('.sbfmenu button')].find((x) => x.textContent === 'Download').click(), 1)");
  check(await until(() => ev("calls.read.includes('Trash/notes.txt')")), "…and its file downloads from it: " + JSON.stringify(await ev("calls.read")));
  check(JSON.stringify(await ev("files.list('/Trash').then((l) => l.map((e) => e.path))")) === '["/Trash/removed.txt"]', "/Trash itself is still the project's Trash");

  // an outage: the change check tells nothing while offline, then sees what changed
  await ev("(offline = true, 1)");
  check(!(await ev("files.poll()")), "offline: the change check tells nothing");
  await ev("(offline = false, tree.set('after.txt', 'a'), 1)");
  check(await ev("files.poll()"), "the first check after an outage sees the new file");
  check(await until(() => ev("rows().includes('/after.txt')")), "…and the browser shows it");
  // (the browser's own listing failing offline: the next check reads again once it's back)
  await ev("(offline = true, 1)");
  await ev("b.refresh()");
  await ev("(offline = false, tree.set('after2.txt', 'a'), 1)");
  check(await ev("files.poll()"), "after the browser's listing failed offline, the next check reads again and tells");
  check(await until(() => ev("rows().includes('/after2.txt')")), "…and the file shows");
  const fresh = await ev(`(async () => { offline = true; const f = new ProjectFiles(fs, { poll: { visible: 3600e3, hidden: 3600e3 } }); let told = 0; const stop = f.watch(() => told++); try { await f.list("/", { recursive: true, open: new Set() }); } catch {} offline = false; const r = await f.poll(); stop(); return r && told === 1; })()`);
  check(fresh, "a first listing that failed offline: the first check after it tells the watchers");

  // hidden: the visible pace's check, already waiting, gives way to the hidden pace; shown again: a check at once
  const hid = await ev(`(async () => {
    let hidden = false;
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    const f = new ProjectFiles(fs, { poll: { visible: 300, hidden: 3600e3 } });
    await f.list("/", { recursive: true, open: new Set() });
    const stop = f.watch(() => {});
    hidden = true; document.dispatchEvent(new Event("visibilitychange"));
    const n0 = calls.list.length;
    await new Promise((r) => setTimeout(r, 900));
    const whileHidden = calls.list.length - n0;
    hidden = false; document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((r) => setTimeout(r, 150));
    const onShow = calls.list.length - n0 - whileHidden;
    stop(); delete document.hidden;
    return { whileHidden, onShow };
  })()`);
  check(hid.whileHidden === 0 && hid.onShow >= 1, "hidden, no check at the visible pace; shown again, one at once: " + JSON.stringify(hid));

  // (final round) a folder closed and opened again while a read inside it was still out: that older read, answering last,
  // changes nothing; the tree and the change check keep what the newer read saw
  await ev("(tree.set('docs', null), tree.set('docs/sub', null), tree.set('docs/sub/old.txt', 'o'), 1)");
  await ev("files.poll()");
  await until(() => ev("rows().includes('/docs')"));
  // (docs and sub open, both shown; then docs closed)
  await ev("(row('/docs').click(), 1)");
  await until(() => ev("rows().includes('/docs/sub')"));
  await ev("(row('/docs/sub').click(), 1)");
  await until(() => ev("rows().includes('/docs/sub/old.txt')"));
  await ev("(row('/docs').click(), 1)");
  // (docs reopened with sub's read held: it answers old.txt, later)
  await ev("(calls.list.length = 0, window.hold = new Promise((r) => (window.release = r)), window.holdDir = 'docs/sub', row('/docs').click(), 1)");
  await until(() => ev("calls.list.includes('docs/sub')"));
  // (closed, old.txt replaced by new.txt, reopened: this read answers at once)
  await ev("(row('/docs').click(), tree.delete('docs/sub/old.txt'), tree.set('docs/sub/new.txt', 'n'), window.holdDir = null, row('/docs').click(), 1)");
  check(await until(() => ev("rows().includes('/docs/sub/new.txt')")), "the newer read shows new.txt: " + JSON.stringify(await ev("rows()")));
  // (the older read answers now)
  await ev("(release(), 1)");
  await sleep(300);
  check(!(await ev("rows()")).includes("/docs/sub/old.txt") && (await ev("rows()")).includes("/docs/sub/new.txt"), "a read answering after its folder was closed and reopened changes nothing: " + JSON.stringify(await ev("rows()")));
  await ev("files.poll()");
  await sleep(200);
  check((await ev("rows()")).includes("/docs/sub/new.txt") && !(await ev("rows()")).includes("/docs/sub/old.txt"), "…and the change check keeps the newer: " + JSON.stringify(await ev("rows()")));
  // (a refresh still reading a folder when it closes: what it read isn't drawn, and the folder isn't checked)
  await ev("(tree.set('docs/gone.txt', 'g'), 1)");
  await ev("files.poll()");
  await until(() => ev("rows().includes('/docs/gone.txt')"));
  await ev("(window.hold = new Promise((r) => (window.release = r)), window.holdDir = 'docs', window.rp = b.refresh(), 1)");
  await until(() => ev("calls.list.filter((d) => d === 'docs').length > 0"));
  await ev("(row('/docs').click(), tree.delete('docs/gone.txt'), window.holdDir = null, release(), 1)");
  await ev("rp");
  await ev("(document.querySelector('.fsearch').value = 'gone', document.querySelector('.fsearch').dispatchEvent(new Event('input')), 1)");
  await sleep(400);
  check(!(await ev("rows()")).includes("/docs/gone.txt"), "a folder closed while a refresh read it: its file from that read isn't shown (search included): " + JSON.stringify(await ev("rows()")));
  await ev("(document.querySelector('.fsearch').value = '', document.querySelector('.fsearch').dispatchEvent(new Event('input')), 1)");
  await sleep(400);
  await ev("(calls.list.length = 0, files.poll())");
  check(!(await ev("calls.list")).some((d) => d.startsWith("docs")), "…and the change check doesn't read it: " + JSON.stringify(await ev("calls.list")));
  // (a folder closed while its opening read was still out: that read, answering after, doesn't put it in the change check)
  await ev("(window.hold = new Promise((r) => (window.release = r)), window.holdDir = 'deep', row('/deep').click(), 1)");
  await until(() => ev("calls.list.includes('deep')"));
  await ev("(row('/deep').click(), window.holdDir = null, release(), 1)");
  await sleep(300);
  await ev("(calls.list.length = 0, files.poll())");
  check(!(await ev("calls.list")).includes("deep"), "a folder closed while its opening read was out isn't read by the change check: " + JSON.stringify(await ev("calls.list")));
  // (round 3) r3 closed and reopened with two children open; a refresh's read of the first child held, the second child
  // changed, the first closed, then the held read released: the second child shows what it holds now, and keeps it
  await ev("(tree.set('r3', null), tree.set('r3/c1', null), tree.set('r3/c2', null), tree.set('r3/c2/old.txt', 'o'), 1)");
  await ev("files.poll()");
  await until(() => ev("rows().includes('/r3')"));
  await ev("(row('/r3').click(), 1)");
  await until(() => ev("rows().includes('/r3/c2')"));
  await ev("(row('/r3/c1').click(), row('/r3/c2').click(), 1)");
  await until(() => ev("rows().includes('/r3/c2/old.txt')"));
  await ev("(row('/r3').click(), 1)");
  await ev("(row('/r3').click(), 1)");
  await until(() => ev("rows().includes('/r3/c2/old.txt')"));
  await ev("(calls.list.length = 0, window.hold = new Promise((r) => (window.release = r)), window.holdDir = 'r3/c1', window.rp3 = b.refresh(), 1)");
  await until(() => ev("calls.list.includes('r3/c1')"));
  await ev("(tree.delete('r3/c2/old.txt'), tree.set('r3/c2/new.txt', 'n'), row('/r3/c1').click(), window.holdDir = null, release(), 1)");
  await ev("rp3");
  check(await until(() => ev("rows().includes('/r3/c2/new.txt') && !rows().includes('/r3/c2/old.txt')")), "an open folder changed while a sibling's held read was out shows what it holds now: " + JSON.stringify(await ev("rows()")));
  await ev("files.poll()");
  await ev("files.poll()");
  check((await ev("rows()")).includes("/r3/c2/new.txt") && !(await ev("rows()")).includes("/r3/c2/old.txt"), "…and keeps it through two checks: " + JSON.stringify(await ev("rows()")));
  // (round 3) r4/sub's opening read held; r4 closed, old.txt replaced by new.txt, r4 reopened (new.txt shown), then the
  // held read released: new.txt stays, through two checks
  await ev("(tree.set('r4', null), tree.set('r4/sub', null), tree.set('r4/sub/old.txt', 'o'), 1)");
  await ev("files.poll()");
  await until(() => ev("rows().includes('/r4')"));
  await ev("(row('/r4').click(), 1)");
  await until(() => ev("rows().includes('/r4/sub')"));
  await ev("(window.hold = new Promise((r) => (window.release = r)), window.holdDir = 'r4/sub', row('/r4/sub').click(), 1)");
  await until(() => ev("calls.list.includes('r4/sub')"));
  await ev("(row('/r4').click(), tree.delete('r4/sub/old.txt'), tree.set('r4/sub/new.txt', 'n'), window.holdDir = null, row('/r4').click(), 1)");
  check(await until(() => ev("rows().includes('/r4/sub/new.txt')")), "the reopened folder shows new.txt: " + JSON.stringify(await ev("rows()")));
  await ev("(release(), 1)");
  await sleep(300);
  await ev("files.poll()");
  await ev("files.poll()");
  check((await ev("rows()")).includes("/r4/sub/new.txt") && !(await ev("rows()")).includes("/r4/sub/old.txt"), "a read held from before the close, released after, changes nothing, through two checks: " + JSON.stringify(await ev("rows()")));
  // (a folder that can't be read inside the tree: its siblings still list and update)
  await ev("(tree.set('healthy', null), tree.set('healthy/old.txt', 'o'), tree.set('locked', null), 1)");
  await ev("files.poll()");
  await until(() => ev("rows().includes('/healthy') && rows().includes('/locked')"));
  await ev("(row('/healthy').click(), 1)");
  await until(() => ev("rows().includes('/healthy/old.txt')"));
  await ev("(window.forbid = 'locked', row('/locked').click(), 1)");
  await sleep(300);
  await ev("(tree.delete('healthy/old.txt'), tree.set('healthy/new.txt', 'n'), 1)");
  await ev("files.poll()");
  check(await until(() => ev("rows().includes('/healthy/new.txt') && !rows().includes('/healthy/old.txt')")), "a folder that can't be read doesn't stop its sibling updating: " + JSON.stringify(await ev("rows()")));
  await ev("(window.forbid = null, 1)");
  // (a check's read of a folder held while a newer read (a refresh) of it answers: the older reply, answering last, is
  // no change, and the folder keeps the newer listing)
  await ev("(window.hold = new Promise((r) => (window.release = r)), window.holdDir = 'healthy', window.pp = files.poll(), 1)");
  await until(() => ev("calls.list.includes('healthy')"));
  await ev("(tree.set('healthy/x2.txt', 'x'), window.holdDir = null, 1)");
  await ev("b.refresh()");
  check(await until(() => ev("rows().includes('/healthy/x2.txt')")), "the refresh shows the new file");
  await ev("(release(), 1)");
  const older = await ev("pp");
  check(older === false && (await ev("files.tree('/', new Set(['/healthy'])).some((e) => e.path === '/healthy/x2.txt')")), "an older reply answering after a newer one is no change, and the newer listing stays: " + JSON.stringify({ older }));
  // (a folder that can't be read when the tree is listed: shows nothing of what it held, its sibling updates)
  await ev("(tree.set('fa', null), tree.set('fa/old.txt', 'o'), tree.set('fb', null), 1)");
  await ev("files.poll()");
  await until(() => ev("rows().includes('/fa') && rows().includes('/fb')"));
  await ev("(row('/fa').click(), row('/fb').click(), 1)");
  await until(() => ev("rows().includes('/fa/old.txt')"));
  await ev("(tree.delete('fa/old.txt'), window.forbid = 'fa', tree.set('fb/after.txt', 'a'), 1)");
  await ev("files.poll()");
  await until(() => ev("rows().includes('/fb/after.txt')"));
  await ev("files.poll()");
  await ev("files.poll()");
  check(!(await ev("rows()")).includes("/fa/old.txt") && (await ev("rows()")).includes("/fb/after.txt"), "a folder that can't be read shows nothing of what it held; its sibling updates: " + JSON.stringify(await ev("rows()")));
  await ev("(window.forbid = null, row('/fa').click(), row('/fb').click(), 1)");
  // (a refresh's read held while another open folder closes: the closed one doesn't join the change check)
  await ev("(tree.set('ga', null), tree.set('gb', null), 1)");
  await ev("files.poll()");
  await until(() => ev("rows().includes('/ga') && rows().includes('/gb')"));
  await ev("(row('/ga').click(), row('/gb').click(), 1)");
  await sleep(300);
  await ev("(window.hold = new Promise((r) => (window.release = r)), window.holdDir = 'ga', window.rpg = b.refresh(), 1)");
  await until(() => ev("calls.list.filter((d) => d === 'ga').length > 1"));
  await ev("(row('/gb').click(), window.holdDir = null, release(), 1)");
  await ev("rpg");
  await ev("(calls.list.length = 0, files.poll())");
  check(!(await ev("calls.list")).includes("gb"), "a folder closed while a refresh was held isn't read by the next check: " + JSON.stringify(await ev("calls.list")));
  await ev("(row('/ga').click(), 1)");
  // (a walk read once (Move to…'s) leaves the change check's view alone: the next check still sees the change)
  await ev("(tree.set('gc', null), tree.set('gc/old.txt', 'o'), 1)");
  await ev("files.poll()");
  await until(() => ev("rows().includes('/gc')"));
  await ev("(row('/gc').click(), 1)");
  await until(() => ev("rows().includes('/gc/old.txt')"));
  await ev("(tree.delete('gc/old.txt'), tree.set('gc/new.txt', 'n'), 1)");
  await ev("files.list('/', { recursive: true })");
  check(await ev("files.poll()"), "after a one-off walk, the next check still reports the change");
  check(await until(() => ev("rows().includes('/gc/new.txt') && !rows().includes('/gc/old.txt')")), "…and the browser shows it: " + JSON.stringify(await ev("rows()")));
  // (a refresh's read of a folder held while a newer check reads it, then failing offline: the folder's newer listing
  // stands and the folders open inside it still show, through two checks)
  await ev("(row('/deep').click(), 1)");
  await until(() => ev("rows().includes('/deep/inner')"));
  if (!(await ev("rows().includes('/deep/inner/z.txt')"))) await ev("(row('/deep/inner').click(), 1)");
  await until(() => ev("rows().includes('/deep/inner/z.txt')"));
  await ev("(window.hold = new Promise((r) => (window.release = r)), window.holdDir = 'deep', window.failHeld = true, window.rpd = b.refresh(), 1)");
  await until(() => ev("calls.list.filter((d) => d === 'deep').length > 0 && window.holdDir === 'deep'"));
  await sleep(200);
  await ev("(window.holdDir = null, 1)");
  await ev("files.poll()");
  await ev("(release(), 1)");
  await ev("rpd.catch(() => {})");
  await ev("(window.failHeld = false, 1)");
  await ev("files.poll()");
  await ev("files.poll()");
  check((await ev("rows()")).includes("/deep/inner/z.txt"), "a held read failing after a newer one was kept: the folder and those open inside it still show, through two checks: " + JSON.stringify(await ev("rows()")));
  // (past the folder cap: a folder the listing doesn't reach shows nothing of what it held)
  const capped = await ev(`(async () => {
    const t2 = new Map([["f1", null], ["f2", null], ["target", null], ["target/old.txt", "o"]]);
    const fs2 = { list: async (dir) => { if (dir !== "" && t2.get(dir) !== null) throw Object.assign(new Error("nf"), { code: "NOT_FOUND" }); const pre = dir === "" ? "" : dir + "/"; return [...t2].filter(([p]) => p.startsWith(pre) && p.length > pre.length && !p.slice(pre.length).includes("/")).map(([p, v]) => ({ name: p.slice(pre.length), isDir: v === null, size: v?.length ?? 0, version: p + ":" + (v ?? "") })); }, read: async () => ({ bytes: new Uint8Array(), version: "1", sha256: "00" }) };
    const f2 = new ProjectFiles(fs2, { poll: { visible: 3600e3, hidden: 3600e3 }, limits: { maxEntries: 1000, maxFolders: 3 } });
    localStorage.removeItem("sagebrush-files-open");
    const box = document.createElement("div"); box.style.cssText = "width:400px;height:400px"; document.body.append(box);
    const b2 = mountBrowser(box, { ws: f2, open: () => {} });
    await b2.refresh();
    const r2 = (p) => box.querySelector('.frow[data-path="' + CSS.escape(p) + '"]');
    const rows2 = () => [...box.querySelectorAll(".frow[data-sel]")].map((r) => r.dataset.path);
    const wait = async (f) => { for (let i = 0; i < 50 && !f(); i++) await new Promise((r) => setTimeout(r, 50)); };
    r2("/f1").click(); r2("/f2").click(); await new Promise((r) => setTimeout(r, 200)); r2("/target").click();
    await wait(() => rows2().includes("/target/old.txt"));
    const before = rows2().includes("/target/old.txt");
    t2.delete("target/old.txt"); t2.set("target/new.txt", "n");
    await b2.refresh(); await f2.poll(); await f2.poll(); await b2.refresh();
    const after = rows2();
    b2.destroy(); localStorage.removeItem("sagebrush-files-open");
    return { before, stale: after.includes("/target/old.txt") };
  })()`);
  check(capped.before && !capped.stale, "a folder past the cap shows nothing of what it held after a listing that didn't reach it: " + JSON.stringify(capped));

  // the Files section's locations (locations.ts): this browser's workspace registered by its browser; a second
  // location drawn as its own node with its entries, drawn again when it says it changed, its status said, and gone
  // when it unregisters; with none but this browser's, nothing more drawn
  const lr = await ev(`(async () => {
    const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
    const until2 = async (c) => { for (let i = 0; i < 100 && !c(); i++) await tick(20); return c(); };
    const box = document.createElement("div"); box.style.cssText = "width:400px;height:400px"; document.body.append(box);
    const es = [{ path: "/p.ipynb", kind: "notebook", ref: "r1", created: 1, updated: 1 }];
    const ws = new Proxy({ list: async () => es, watch: () => () => {}, contentIds: async () => ({ notebook: new Set(), board: new Set() }), pathOf: async () => null }, { get: (t, k) => (k in t ? t[k] : async () => null) });
    const r = { before: locationIds() };
    const b2 = mountBrowser(box, { ws, open: () => {} });
    await b2.refresh();
    r.own = locationIds();
    r.noNode = !box.querySelector(".floc") && !box.querySelector(".lrow");
    r.rowsBefore = [...box.querySelectorAll(".frow[data-sel]")].map((x) => x.dataset.path);
    let entries = [{ path: "/results", kind: "folder", size: 3, mtime_ms: 1, version: "1" }, { path: "/a.csv", kind: "file", size: 3, mtime_ms: 1, version: "1" }], status = "online";
    // (every browser on the page listens to it: the project's browser too)
    const listening = new Set();
    const tellIt = () => { for (const f of [...listening]) f(); };
    const loc = { id: "cloud:t", label: "Cloud test", kind: "machine", caps: {}, writable: () => false, status: () => status, onChange: (cb) => { listening.add(cb); return () => void listening.delete(cb); }, list: async () => entries.slice() };
    const unregister = registerLocation(loc);
    const rows = () => [...box.querySelectorAll('.lrow[data-location="cloud:t"]')].map((x) => x.textContent);
    r.drawn = await until2(() => box.querySelector('.floc[data-location="cloud:t"]')?.textContent === "Cloud test" && rows().length === 2);
    r.rows = rows();
    entries = [...entries, { path: "/b.txt", kind: "file", size: 1, mtime_ms: 2, version: "1" }];
    tellIt();
    r.redrawn = await until2(() => rows().length === 3);
    status = "offline"; tellIt();
    r.offline = await until2(() => [...box.querySelectorAll(".fempty")].some((x) => x.textContent.includes("Cloud test can't be reached (offline)")));
    unregister();
    r.gone = await until2(() => !box.querySelector('.floc[data-location="cloud:t"]') && rows().length === 0);
    r.unsubscribed = listening.size === 0;
    r.rowsAfter = [...box.querySelectorAll(".frow[data-sel]")].map((x) => x.dataset.path);
    // (an older listing answering late never replaces a newer one; a change to locked drawn at once,
    //  its entries hidden before the next listing answers; past the row limit, the rest counted, not drawn)
    {
      const held = [], tells = new Set();
      // (every browser on the page reads it: the project's and this one)
      const loc2 = { id: "cloud:h", label: "Held", kind: "machine", caps: {}, writable: () => false, status: () => st2, onChange: (cb) => { tells.add(cb); return () => void tells.delete(cb); }, list: () => new Promise((res) => held.push(res)) };
      let st2 = "online";
      const tell2 = () => { for (const f of [...tells]) f(); };
      const un2 = registerLocation(loc2);
      const rows2 = () => [...box.querySelectorAll('.lrow[data-location="cloud:h"]')].map((x) => x.textContent);
      await until2(() => held.length === tells.size && tells.size >= 1);
      const first = held.length;
      tell2();
      await until2(() => held.length === 2 * first);
      for (const res of held.slice(first)) res([{ path: "/fresh.txt", kind: "file", size: 1, mtime_ms: 1, version: "2" }]);
      await until2(() => rows2().join() === "fresh.txt");
      for (const res of held.slice(0, first)) res([{ path: "/old.txt", kind: "file", size: 1, mtime_ms: 1, version: "1" }]);
      await tick(100);
      await b2.refresh(); // (any later drawing: still the newest)
      r.newestKept = rows2().join();
      st2 = "locked"; tell2();
      await tick(30);
      r.lockedAtOnce = { rows: rows2(), said: [...box.querySelectorAll(".fempty")].some((x) => x.textContent.includes("Held: this device can't open it yet")) };
      for (const res of held.slice(2 * first)) res([]);
      un2();
      const many = Array.from({ length: 1001 }, (_, i) => ({ path: "/f" + String(i).padStart(4, "0"), kind: "file", size: 1, mtime_ms: 1, version: "1" }));
      const un3 = registerLocation({ id: "cloud:m", label: "Many", kind: "machine", caps: {}, writable: () => false, status: () => "online", onChange: () => () => {}, list: async () => many });
      await until2(() => box.querySelectorAll('.lrow[data-location="cloud:m"]').length > 0);
      r.capped = { drawn: box.querySelectorAll('.lrow[data-location="cloud:m"]').length, more: [...box.querySelectorAll(".fempty")].some((x) => x.textContent === "1 more not shown") };
      un3();
    }
    // (another location's Trash, from its trashDir: a row that opens in place, read again on a change while open; none
    //  without trashDir; a trashDir among its own paths not drawn as a folder too. A row's error in words, in its
    //  accessible name too)
    {
      const words = "This file is damaged in Cloud: nothing of it is shown";
      let trashed = [{ path: "trash:/x.csv", kind: "file", size: 1, mtime_ms: 1, version: "1" }];
      const tells = new Set(), tell = () => { for (const f of [...tells]) f(); };
      const sub = (cb) => { tells.add(cb); return () => void tells.delete(cb); };
      const base = { kind: "machine", caps: {}, writable: () => false, status: () => "online", onChange: sub };
      const unT = registerLocation({ ...base, id: "cloud:tr", label: "Trashy", trashDir: "trash:", list: async (d) => (d === "trash:" ? trashed.slice() : [{ path: "/bad.bin", kind: "file", size: 9, mtime_ms: 1, version: "1", error: words }, { path: "/ok.txt", kind: "file", size: 1, mtime_ms: 1, version: "1" }]) });
      const unN = registerLocation({ ...base, id: "cloud:nt", label: "NoTrash", list: async () => [{ path: "/Trash", kind: "folder", size: 0, mtime_ms: 1, version: "1" }] });
      const unI = registerLocation({ ...base, id: "m:in", label: "Inside", trashDir: "/Trash", list: async (d) => (d === "/Trash" ? [] : [{ path: "/Trash", kind: "folder", size: 0, mtime_ms: 1, version: "1" }, { path: "/f.txt", kind: "file", size: 1, mtime_ms: 1, version: "1" }]) });
      const trow = () => box.querySelector('.ltrash[data-location="cloud:tr"]');
      const trows = () => [...box.querySelectorAll('.lrow[data-location="cloud:tr"][data-trash]')].map((x) => x.textContent);
      await until2(() => trow() && box.querySelector('.lrow[data-location="m:in"]') && box.querySelector('.lrow[data-location="cloud:nt"]'));
      r.tClosed = { expanded: trow()?.getAttribute("aria-expanded"), rows: trows().length };
      r.noTrashDir = !box.querySelector('.ltrash[data-location="cloud:nt"]') && [...box.querySelectorAll('.lrow[data-location="cloud:nt"]')].map((x) => x.textContent).join() === "Trash/";
      r.inside = { trashRow: !!box.querySelector('.ltrash[data-location="m:in"]'), rows: [...box.querySelectorAll('.lrow[data-location="m:in"]')].map((x) => x.textContent) };
      const bad = box.querySelector('.lrow[data-location="cloud:tr"][data-lpath="/bad.bin"]');
      r.err = { text: bad?.querySelector(".lerr")?.textContent, label: bad?.getAttribute("aria-label"), ok: box.querySelector('.lrow[data-location="cloud:tr"][data-lpath="/ok.txt"]')?.getAttribute("aria-label") ?? null };
      trow().focus(); trow().click();
      r.tOpen = await until2(() => trows().join() === "x.csv" && trow()?.getAttribute("aria-expanded") === "true");
      r.tFocus = document.activeElement === trow();
      trashed = [...trashed, { path: "trash:/y.txt", kind: "file", size: 1, mtime_ms: 1, version: "1" }];
      tell();
      r.tAgain = await until2(() => trows().join() === "x.csv,y.txt");
      trow().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      r.tShut = await until2(() => trows().length === 0 && trow()?.getAttribute("aria-expanded") === "false");
      trashed = [];
      trow().click();
      r.tEmpty = await until2(() => [...box.querySelectorAll(".fempty")].some((x) => x.textContent === "Trash is empty."));
      // (an older Trash read answering late never replaces a newer one)
      const heldT = [], tellsH = new Set();
      const unH = registerLocation({ ...base, id: "cloud:th", label: "HeldTrash", trashDir: "trash:", onChange: (cb) => { tellsH.add(cb); return () => void tellsH.delete(cb); }, list: (d) => (d === "trash:" ? new Promise((res) => heldT.push(res)) : Promise.resolve([{ path: "/k", kind: "file", size: 1, mtime_ms: 1, version: "1" }])) });
      const hrow = () => box.querySelector('.ltrash[data-location="cloud:th"]');
      const hrows = () => [...box.querySelectorAll('.lrow[data-location="cloud:th"][data-trash]')].map((x) => x.textContent);
      await until2(() => hrow());
      hrow().click();
      await until2(() => heldT.length === 1);
      for (const f of [...tellsH]) f();
      await until2(() => heldT.length === 2);
      heldT[1]([{ path: "trash:/fresh", kind: "file", size: 1, mtime_ms: 1, version: "2" }]);
      await until2(() => hrows().join() === "fresh");
      heldT[0]([{ path: "trash:/old", kind: "file", size: 1, mtime_ms: 1, version: "1" }]);
      await tick(100);
      await b2.refresh();
      r.tNewest = hrows().join();
      unH();
      unT(); unN(); unI();
      r.tGone = await until2(() => !box.querySelector(".ltrash") && tells.size === 0);
    }
    // (a row's state in words (kept, here, partly here, a write on its way), on the row and in its accessible name; Keep
    //  on this device where the location can (caps.pin), never on Trash's rows: the location asked, the row drawn from
    //  its answer; a refusal said)
    {
      let pinned = new Set(["/kept.txt", "/coming.txt"]), refuse = null, holdPin = null;
      const asked = [], tells = new Set(), tell = () => { for (const f of [...tells]) f(); };
      const ents = () => [
        { path: "/kept.txt", kind: "file", size: 1, mtime_ms: 1, version: "1", pinned: pinned.has("/kept.txt"), cached: "all" },
        { path: "/coming.txt", kind: "file", size: 1, mtime_ms: 1, version: "1", pinned: pinned.has("/coming.txt"), cached: "partial" },
        { path: "/here.txt", kind: "file", size: 1, mtime_ms: 1, version: "1", pinned: pinned.has("/here.txt"), cached: "all" },
        { path: "/part.txt", kind: "file", size: 1, mtime_ms: 1, version: "1", pinned: false, cached: "partial" },
        { path: "/up.txt", kind: "file", size: 1, mtime_ms: 1, version: "1", pinned: pinned.has("/up.txt"), cached: "none", pending: "uploading" },
        { path: "/plain.txt", kind: "file", size: 1, mtime_ms: 1, version: "1", pinned: pinned.has("/plain.txt"), cached: "none" },
      ];
      const unP = registerLocation({ id: "cloud:pin", label: "Pins", kind: "machine", caps: { pin: true }, trashDir: "trash:", writable: () => false, status: () => "online", onChange: (cb) => { tells.add(cb); return () => void tells.delete(cb); },
        list: async (d) => (d === "trash:" ? [{ path: "trash:/old.txt", kind: "file", size: 1, mtime_ms: 1, version: "1" }] : ents()),
        pin: async (p, on) => { asked.push([p, on]); if (holdPin) await new Promise((ok) => holdPin.push(ok)); if (refuse) throw new Error(refuse); if (on) pinned.add(p); else pinned.delete(p); } });
      // (a pin function but no caps.pin: never offered)
      const unQ = registerLocation({ id: "cloud:nopin", label: "NoPins", kind: "machine", caps: {}, writable: () => false, status: () => "online", onChange: () => () => {}, pin: async () => {}, list: async () => [{ path: "/k.txt", kind: "file", size: 1, mtime_ms: 1, version: "1", pinned: true, cached: "all" }] });
      const prow = (p) => box.querySelector('.lrow[data-location="cloud:pin"][data-lpath="' + p + '"]');
      await until2(() => prow("/plain.txt") && box.querySelector('.lrow[data-location="cloud:nopin"]'));
      const say = (p) => ({ badge: prow(p).querySelector(".lbadge")?.textContent ?? null, label: prow(p).getAttribute("aria-label"), keep: prow(p).querySelector(".lkeep")?.textContent ?? null, pressed: prow(p).querySelector(".lkeep")?.getAttribute("aria-pressed") ?? null });
      r.pinRows = Object.fromEntries(["/kept.txt", "/coming.txt", "/here.txt", "/part.txt", "/up.txt", "/plain.txt"].map((p) => [p, say(p)]));
      const nq = box.querySelector('.lrow[data-location="cloud:nopin"]');
      r.noPinCap = { keep: !!nq.querySelector(".lkeep"), badge: nq.querySelector(".lbadge")?.textContent };
      const nameBefore = prow("/plain.txt").querySelector(".lkeep").getAttribute("aria-label");
      prow("/plain.txt").querySelector(".lkeep").focus();
      prow("/plain.txt").querySelector(".lkeep").click();
      r.pinOn = await until2(() => say("/plain.txt").keep === "Kept" && say("/plain.txt").pressed === "true");
      r.keepFocus = document.activeElement === prow("/plain.txt").querySelector(".lkeep");
      r.keepName = { before: nameBefore, after: prow("/plain.txt").querySelector(".lkeep").getAttribute("aria-label") };
      r.pinAsked = JSON.stringify(asked);
      prow("/kept.txt").querySelector(".lkeep").click();
      r.pinOff = await until2(() => say("/kept.txt").keep === "Keep" && say("/kept.txt").badge === "on this device");
      refuse = "This device's space for Cloud is full: keep fewer files here";
      prow("/here.txt").querySelector(".lkeep").click();
      r.pinRefused = await until2(() => [...box.querySelectorAll('.ftoast.err[role="alert"]')].some((t) => t.textContent.includes("here.txt: This device's space for Cloud is full")));
      r.pinRefusedRow = say("/here.txt");
      // (a redraw while the location still answers a Keep: the toggle drawn again is busy too (aria-disabled, never
      //  disabled: the focus stays), a second click asks nothing; free again once answered, or refused)
      {
        const keep = (p) => prow(p).querySelector(".lkeep"), busy = (p) => keep(p).getAttribute("aria-disabled");
        const redraw = async (p) => { const was = keep(p); tell(); await until2(() => keep(p) !== was); await tick(50); };
        const held = async (p) => {
          const n = asked.length;
          holdPin = [];
          keep(p).focus(); keep(p).click();
          await redraw(p);
          const got = { busy: busy(p), disabled: keep(p).disabled, focus: document.activeElement === keep(p), other: busy("/part.txt") };
          keep(p).click();
          await tick(50);
          got.asked = asked.length - n;
          for (const go of holdPin) go();
          holdPin = null;
          got.freed = await until2(() => busy(p) === null);
          await tick(100);
          got.keep = keep(p).textContent;
          return got;
        };
        refuse = null;
        r.busyOk = await held("/up.txt");
        refuse = "full";
        r.busyRefused = await held("/here.txt");
        refuse = null;
        keep("/here.txt").click();
        r.busyAgain = await until2(() => keep("/here.txt").textContent === "Kept");
        // (the location gone while it answers, and one registered again under its id: not busy with the old request, and
        //  the old answer doesn't free a request of its own)
        const holds = [], loc = () => ({ id: "cloud:again", label: "Again", kind: "machine", caps: { pin: true }, writable: () => false, status: () => "online", onChange: () => () => {},
          list: async () => [{ path: "/g.txt", kind: "file", size: 1, mtime_ms: 1, version: "1" }], pin: () => new Promise((ok) => holds.push(ok)) });
        const gk = () => box.querySelector('.lrow[data-location="cloud:again"] .lkeep');
        const un1 = registerLocation(loc());
        await until2(gk);
        gk().click();
        un1();
        await until2(() => !gk());
        const un2 = registerLocation(loc());
        await until2(gk);
        r.busyGone = { fresh: gk().getAttribute("aria-disabled") };
        gk().click();
        // (watched, not only read after: the listing that follows an answer draws it busy again)
        let touched = false;
        new MutationObserver(() => (touched = true)).observe(gk(), { attributes: true });
        await tick(20);
        holds[0]();
        await tick(100);
        r.busyGone.own = gk().getAttribute("aria-disabled");
        r.busyGone.asked = holds.length;
        r.busyGone.touched = touched;
        holds[1]?.();
        await tick(50);
        un2();
      }
      box.querySelector('.ltrash[data-location="cloud:pin"]').click();
      await until2(() => box.querySelector('.lrow[data-location="cloud:pin"][data-trash]'));
      r.trashNoKeep = !box.querySelector('.lrow[data-location="cloud:pin"][data-trash] .lkeep');
      // (a file dropped from outside, and a row of this browser's dragged, onto another location's row: refused there
      //  (no drop shown, nothing uploaded or moved into this browser's folders), and said)
      box.querySelectorAll(".ftoast button").forEach((b) => b.textContent === "✕" && b.click());
      const target = prow("/plain.txt");
      const dt = new DataTransfer(); dt.items.add(new File(["x"], "dropped.txt"));
      const over = new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true });
      target.dispatchEvent(over);
      r.dropOver = { prevented: over.defaultPrevented, marked: !!box.querySelector(".drop"), effect: dt.dropEffect };
      target.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
      r.dropSaid = await until2(() => [...box.querySelectorAll(".ftoast")].some((t) => t.textContent.includes("Pins doesn't take files from here yet")));
      r.dropUploaded = [...box.querySelectorAll(".ftoast")].some((t) => /Uploaded|Moved|upload/i.test(t.textContent) && !t.textContent.includes("doesn't take"));
      box.querySelectorAll(".ftoast button").forEach((b) => b.textContent === "✕" && b.click());
      const dt2 = new DataTransfer(); dt2.setData("application/x-sagebrush-paths", JSON.stringify(["/p.ipynb"]));
      target.dispatchEvent(new DragEvent("drop", { dataTransfer: dt2, bubbles: true, cancelable: true }));
      r.rowDropSaid = await until2(() => [...box.querySelectorAll(".ftoast")].some((t) => t.textContent.includes("nothing was moved or uploaded")));
      box.querySelectorAll(".ftoast button").forEach((b) => b.textContent === "✕" && b.click());
      // (a line said in another location's place ("Nothing here yet."): a drop there refused too, never into this browser)
      const unE = registerLocation({ id: "cloud:empty", label: "Empty", kind: "machine", caps: {}, writable: () => false, status: () => "online", onChange: () => () => {}, list: async () => [] });
      await until2(() => [...box.querySelectorAll('.fempty[data-location="cloud:empty"]')].some((x) => x.textContent === "Nothing here yet."));
      const emptyLine = [...box.querySelectorAll('.fempty[data-location="cloud:empty"]')].find((x) => x.textContent === "Nothing here yet.");
      const dt3 = new DataTransfer(); dt3.items.add(new File(["x"], "dropped2.txt"));
      const over3 = new DragEvent("dragover", { dataTransfer: dt3, bubbles: true, cancelable: true });
      emptyLine.dispatchEvent(over3);
      emptyLine.dispatchEvent(new DragEvent("drop", { dataTransfer: dt3, bubbles: true, cancelable: true }));
      r.noteDrop = { marked: !!box.querySelector(".drop"), said: await until2(() => [...box.querySelectorAll(".ftoast")].some((t) => t.textContent.includes("Empty doesn't take files from here yet"))) };
      box.querySelectorAll(".ftoast button").forEach((b) => b.textContent === "✕" && b.click());
      unE();
      box.querySelectorAll(".ftoast button").forEach((b) => b.textContent === "✕" && b.click());
      unP(); unQ();
    }
    // (another location's folder from the keyboard: the focus stays on its row when its listing arrives late and when
    //  the location says it changed, so ArrowLeft closes what ArrowRight opened; and the notes in its tree refuse drops)
    {
      let give = null; const tells = new Set();
      const many = Array.from({ length: 1001 }, (_, i) => ({ path: "/m" + i, kind: "file", size: 1, mtime_ms: 1, version: "1" }));
      const unK = registerLocation({ id: "cloud:kb", label: "Keys", kind: "machine", caps: {}, writable: () => false, status: () => "online", onChange: (cb) => { tells.add(cb); return () => void tells.delete(cb); },
        list: (d) => (d === "/" ? Promise.resolve([{ path: "/data", kind: "folder", size: 0, mtime_ms: 1, version: "1" }, { path: "/f.txt", kind: "file", size: 1, mtime_ms: 1, version: "1" }]) : new Promise((res) => { give = res; })) });
      const frow = (p) => box.querySelector('.lrow[data-location="cloud:kb"][data-lpath="' + p + '"]');
      const key = (k) => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
      await until2(() => frow("/data"));
      frow("/data").focus(); key("ArrowRight");
      const loading = [...box.querySelectorAll('.fempty[data-location="cloud:kb"]')].map((x) => x.textContent);
      await until2(() => give); give([{ path: "/data/a.txt", kind: "file", size: 1, mtime_ms: 1, version: "1" }]);
      const opened = await until2(() => frow("/data/a.txt"));
      const kept = document.activeElement === frow("/data");
      for (const f of [...tells]) f(); await tick(60);
      const keptOnChange = document.activeElement === frow("/data");
      key("ArrowLeft"); await tick(20);
      r.kbFolder = { loading, opened: !!opened, kept, keptOnChange, closed: frow("/data").getAttribute("aria-expanded") === "false" && !frow("/data/a.txt"), still: document.activeElement === frow("/data") };
      unK();
      const unM = registerLocation({ id: "cloud:cap", label: "Cap", kind: "machine", caps: {}, writable: () => false, status: () => "online", onChange: () => () => {}, list: async () => many });
      r.capNote = await until2(() => [...box.querySelectorAll('.fempty[data-location="cloud:cap"]')].some((x) => x.textContent === "1 more not shown"));
      unM();
    }
    // (two browsers on separate handles of one workspace: "browser" stays registered until the last of them goes)
    const ws3 = new Proxy({ list: async () => es, watch: () => () => {}, contentIds: async () => ({ notebook: new Set(), board: new Set() }), pathOf: async () => null }, { get: (t, k) => (k in t ? t[k] : async () => null) });
    const box3 = document.createElement("div"); document.body.append(box3);
    const b3 = mountBrowser(box3, { ws: ws3, open: () => {} });
    b2.destroy(); box.remove();
    r.afterFirst = locationIds();
    b3.destroy(); box3.remove();
    r.after = locationIds();
    return r;
  })()`);
  check(JSON.stringify(lr.before) === "[]" && JSON.stringify(lr.own) === '["browser"]' && lr.noNode, "this browser's workspace registers itself as the location 'browser', and alone draws nothing more: " + JSON.stringify({ before: lr.before, own: lr.own, noNode: lr.noNode }));
  check(lr.drawn && JSON.stringify(lr.rows) === JSON.stringify(["results/", "a.csv"]), "a second location: its own node, its top folder's entries: " + JSON.stringify(lr.rows));
  check(lr.redrawn, "its onChange draws it again");
  check(lr.offline, "its status said (offline), not an empty list");
  check(lr.gone && lr.unsubscribed, "unregister: its node gone, its onChange unsubscribed: " + JSON.stringify({ gone: lr.gone, unsubscribed: lr.unsubscribed }));
  check(JSON.stringify(lr.rowsBefore) === JSON.stringify(lr.rowsAfter), "this browser's rows the same throughout: " + JSON.stringify({ before: lr.rowsBefore, after: lr.rowsAfter }));
  check(lr.newestKept === "fresh.txt", "an older listing answering late never replaces the newer: " + lr.newestKept);
  check(lr.lockedAtOnce.rows.length === 0 && lr.lockedAtOnce.said, "a change to locked drawn at once: entries hidden, said, before the next listing: " + JSON.stringify(lr.lockedAtOnce));
  check(lr.capped.drawn === 1000 && lr.capped.more, "past the row limit: 1,000 drawn, the rest counted: " + JSON.stringify(lr.capped));
  check(lr.tClosed.expanded === "false" && lr.tClosed.rows === 0, "another location's Trash (trashDir): a closed row, nothing of it read into view: " + JSON.stringify(lr.tClosed));
  check(lr.noTrashDir, "a location without trashDir: no Trash row (a folder it names Trash is just its folder)");
  check(lr.inside.trashRow && JSON.stringify(lr.inside.rows) === JSON.stringify(["f.txt"]), "a trashDir among its own paths: its Trash row, not drawn as a folder too: " + JSON.stringify(lr.inside));
  check(lr.err.text === "This file is damaged in Cloud: nothing of it is shown" && lr.err.label === "bad.bin: This file is damaged in Cloud: nothing of it is shown" && lr.err.ok === null, "a row's error: in words on the row and in its accessible name; a row without one has neither: " + JSON.stringify(lr.err));
  check(lr.tOpen && lr.tFocus, "the Trash row opens in place (its entries, expanded), the focus kept on it: " + JSON.stringify({ open: lr.tOpen, focus: lr.tFocus }));
  check(lr.tAgain, "a change while open: the Trash read again");
  check(lr.tShut && lr.tEmpty, "Enter closes it; opened again on an empty Trash: said so: " + JSON.stringify({ shut: lr.tShut, empty: lr.tEmpty }));
  check(lr.tNewest === "fresh", "an older Trash read answering late never replaces the newer: " + lr.tNewest);
  check(lr.tGone, "unregistered: their Trash rows gone, unsubscribed");
  const pr = lr.pinRows;
  check(pr["/kept.txt"].badge === "kept on this device" && pr["/kept.txt"].keep === "Kept" && pr["/kept.txt"].pressed === "true" && pr["/kept.txt"].label === "kept.txt: kept on this device", "kept and all here: said, its Keep pressed: " + JSON.stringify(pr["/kept.txt"]));
  check(pr["/coming.txt"].badge === "kept on this device, not all here yet" && pr["/part.txt"].badge === "partly on this device" && pr["/here.txt"].badge === "on this device" && pr["/here.txt"].keep === "Keep" && pr["/here.txt"].pressed === "false", "kept but not all here yet; partly here; all here but not kept (Keep not pressed): " + JSON.stringify({ coming: pr["/coming.txt"], part: pr["/part.txt"], here: pr["/here.txt"] }));
  check(pr["/up.txt"].badge === "uploading" && pr["/up.txt"].label === "up.txt: uploading", "a write on its way: uploading, in its name too: " + JSON.stringify(pr["/up.txt"]));
  check(pr["/plain.txt"].badge === null && pr["/plain.txt"].label === null, "nothing to say: no badge, no extra name: " + JSON.stringify(pr["/plain.txt"]));
  check(!lr.noPinCap.keep && lr.noPinCap.badge === "kept on this device", "a location without caps.pin: its state said, no Keep: " + JSON.stringify(lr.noPinCap));
  check(lr.pinOn && lr.pinAsked === '[["/plain.txt",true]]', "Keep: the location asked, the row drawn from its answer (Kept): " + lr.pinAsked);
  check(lr.keepName.before === "Keep plain.txt on this device" && lr.keepName.after === lr.keepName.before, "the Keep toggle's name stays the same when pressed (aria-pressed says it): " + JSON.stringify(lr.keepName));
  check(lr.pinOff, "Kept pressed again: no longer kept (still on this device)");
  check(lr.pinRefused && lr.pinRefusedRow.keep === "Keep" && lr.pinRefusedRow.pressed === "false", "a refusal (this device full): said as an error, the row unchanged: " + JSON.stringify(lr.pinRefusedRow));
  const bo = lr.busyOk, bf = lr.busyRefused;
  check(bo.busy === "true" && !bo.disabled && bo.focus && bo.other === null && bo.asked === 1, "drawn again while a Keep is answered: that row's toggle still busy, the focus on it, a second click asks nothing: " + JSON.stringify(bo));
  check(bo.freed && bo.keep !== "Keep", "answered: the toggle drawn meanwhile is free again: " + JSON.stringify(bo));
  check(bf.busy === "true" && bf.asked === 1 && bf.freed && bf.keep === "Keep" && lr.busyAgain, "refused: busy until then over a redraw too, then free, and a click asks again: " + JSON.stringify({ ...bf, again: lr.busyAgain }));
  check(lr.busyGone.fresh === null && lr.busyGone.own === "true" && lr.busyGone.asked === 2 && !lr.busyGone.touched, "the location gone meanwhile: one registered again isn't busy with the old request, nor freed by its answer: " + JSON.stringify(lr.busyGone));
  check(lr.trashNoKeep, "Trash's rows: no Keep");
  check(lr.keepFocus, "Keep pressed from the keyboard: the focus stays on its toggle once the row is drawn again");
  check(lr.dropOver.prevented && !lr.dropOver.marked && lr.dropSaid && !lr.dropUploaded, "a file dropped on another location's row: refused there (no drop shown, nothing uploaded), and said: " + JSON.stringify({ over: lr.dropOver, said: lr.dropSaid, uploaded: lr.dropUploaded }));
  check(!lr.noteDrop.marked && lr.noteDrop.said, "a file dropped on another location's \"Nothing here yet.\" line: refused and said, as on its rows: " + JSON.stringify(lr.noteDrop));
  check(lr.rowDropSaid, "a row of this browser dropped on another location's row: refused and said, nothing moved");
  check(lr.kbFolder.loading.includes("Loading…") && lr.kbFolder.opened && lr.kbFolder.kept && lr.kbFolder.keptOnChange && lr.kbFolder.closed && lr.kbFolder.still, "another location's folder from the keyboard: the focus stays on its row as its listing arrives and on a change; ArrowLeft closes it: " + JSON.stringify(lr.kbFolder));
  check(lr.capNote, "past the row limit in another location: how many more, said in its own place (a drop there is refused)");
  check(JSON.stringify(lr.afterFirst) === '["browser"]' && JSON.stringify(lr.after) === "[]", "two browsers on separate handles of one workspace: 'browser' kept while one is mounted, gone with the last: " + JSON.stringify({ afterFirst: lr.afterFirst, after: lr.after }));

  // a REAL drag over another location's rows (the browser's own drag events, through DevTools: refused, it never sends
  // the page a drop, which a DragEvent made in the page hides): told while over them, once per drag, nothing moved or
  // uploaded, the page not left for the file
  {
    const dropped = join(out, "dropped.txt");
    writeFileSync(dropped, "x");
    const file = { items: [], files: [dropped], dragOperationsMask: 1 };
    const mount = (readOnly, near = false) => ev(`(async () => {
      const box = document.createElement("div"); box.style.cssText = "position:fixed;left:0;top:0;width:400px;height:400px;z-index:99;background:#fff"; document.body.append(box);
      const wrote = [], es = ["/one.ipynb", "/two.ipynb"].map((path, i) => ({ path, kind: "notebook", ref: "d" + i, created: 0, updated: 0 }));
      const read = { list: async () => es, watch: () => () => {}, contentIds: async () => ({ notebook: new Set(), board: new Set() }), pathOf: async () => null, stat: async () => null };
      const ws = ${readOnly} ? files : new Proxy(read, { get: (t, k) => (k in t ? t[k] : async (...a) => { if (["rename", "putFile", "mkdir"].includes(k)) wrote.push([k, a[0]]); return null; }) });
      const unNear = ${near} ? registerLocation({ id: "cloud:near", label: "Near", kind: "machine", caps: {}, writable: () => false, status: () => "online", onChange: () => () => {}, list: async () => [{ path: "/n.txt", kind: "file", size: 1, mtime_ms: 1, version: "1" }] }) : () => {};
      const un = registerLocation({ id: "cloud:drag", label: "Far", kind: "machine", caps: {}, writable: () => false, status: () => "online", onChange: () => () => {}, list: async () => Array.from({ length: 30 }, (_, i) => ({ path: "/f" + i + ".txt", kind: "file", size: 1, mtime_ms: 1, version: "1" })) });
      const ups = [];
      // (an upload that succeeds and says nothing, as the notebook page's)
      const b2 = mountBrowser(box, { ws, open: () => {}, ...(${near} ? { upload: async (fs, folder) => void ups.push([fs.length, folder]) } : {}) });
      await b2.refresh();
      for (let i = 0; i < 100 && !box.querySelector(".lrow"); i++) await new Promise((r) => setTimeout(r, 50));
      const said = [], drops = [], page = [];
      new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) said.push(n.textContent); }).observe(box.querySelector(".ftoastslot"), { childList: true });
      const seen = (e) => drops.push(e.target.className);
      addEventListener("drop", seen, true);
      // (the page's own drop anywhere, as index.html's: takes the file, uploads it)
      const pageOver = (e) => e.preventDefault(), pageDrop = (e) => { e.preventDefault(); page.push(e.target.className); };
      const at = (el) => { const q = el.getBoundingClientRect(); return { x: Math.round(q.left + 60), y: Math.round(q.top + q.height / 2) }; };
      window.dg = { box, said, drops, page, wrote, ups, say: b2.say, shown: () => box.querySelector(".ftoastslot").textContent,
        // (each measured when it's needed: a message under the list changes its height)
        own: () => { box.querySelector(".ftree").scrollTop = 0; return at(box.querySelector('.frow[data-sel][data-path="/one.ipynb"]')); },
        two: () => { const n = box.querySelector('.lrow[data-location="cloud:near"]'); n.scrollIntoView({ block: "center" }); return { near: at(n), far: at(box.querySelector('.lrow[data-location="cloud:drag"]')) }; },
        // (its rows scrolled to the middle, clear of the edges where a drag scrolls the list: measured anew for each drag)
        spots: () => { const rs = box.querySelectorAll(".lrow"), own = box.querySelector('.frow[data-sel][data-path="/one.ipynb"]'); rs[0].scrollIntoView({ block: "center" }); return { f0: at(rs[0]), f1: at(rs[1]), own: own && at(own) }; },
        // (the lowest place in the list that is one of its rows: where the toast comes up)
        low: () => { const q = box.querySelector(".ftree").getBoundingClientRect(); return { x: 60, y: Math.round(q.bottom - 6) }; },
        on: (p) => document.elementFromPoint(p.x, p.y)?.closest(".ftoastslot, .lrow")?.className ?? null,
        takes: () => { addEventListener("dragover", pageOver); addEventListener("drop", pageDrop); },
        end: () => { removeEventListener("drop", seen, true); removeEventListener("dragover", pageOver); removeEventListener("drop", pageDrop); b2.destroy(); un(); unNear(); box.remove(); } };
      return true;
    })()`);
    const drag = (type, p, data) => send("Input.dispatchDragEvent", { type, x: p.x, y: p.y, data });
    // (sent together, in order: a slow host puts no pause between them, which would make them two drags)
    const over = async (data, ...ps) => { const got = await Promise.all([drag("dragEnter", ps[0], data), ...ps.map((p) => drag("dragOver", p, data))]); const bad = got.find((x) => x?.code); if (bad) throw new Error("the drag wasn't sent: " + JSON.stringify(bad)); await sleep(100); };
    const state = () => ev("({ said: dg.said.slice(), drops: dg.drops.slice(), page: dg.page.slice(), wrote: dg.wrote.slice(), url: location.pathname, marked: !!dg.box.querySelector('.drop') })");
    const told = "Far doesn't take files from here yet: nothing was moved or uploaded";
    const once = (s, n = 1) => s.said.length === n && s.said.every((t) => t === told) && !s.drops.length && !s.page.length && !s.wrote.length && s.url === "/" && !s.marked;

    await mount(false);
    let { f0, f1, own } = await ev("dg.spots()");
    await over(file, f0, f1, own, f1, f0);
    await drag("drop", f0, file);
    await sleep(200);
    const s1 = await state();
    check(once(s1), "a real drag of a file over another location's rows, away and back, let go there: told, once, nothing uploaded, the page not left: " + JSON.stringify(s1));
    await sleep(1200);
    ({ f0, f1, own } = await ev("dg.spots()"));
    await over(file, f1, f0);
    await over(file, f0);
    await drag("dragCancel", f0, file);
    const s2 = await state();
    check(once(s2, 2), "the next drag is told again, once: " + JSON.stringify(s2));

    // (a row of this list, by the mouse: the drag Chrome itself starts, taken over by DevTools to be driven)
    let rowData = null;
    ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.method === "Input.dragIntercepted") rowData = m.params.data; });
    await send("Input.setInterceptDrags", { enabled: true });
    const mouse = (type, p) => send("Input.dispatchMouseEvent", { type, x: p.x, y: p.y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
    ({ f0, f1, own } = await ev("dg.spots()"));
    await mouse("mousePressed", own);
    for (const d of [4, 10, 20]) await mouse("mouseMoved", { x: own.x + d, y: own.y + d / 4 });
    const began = await until(() => rowData !== null, 5000);
    if (began) { await over(rowData, f0, f1, own, f0); await drag("drop", f0, rowData); }
    await mouse("mouseReleased", f0);
    await sleep(200);
    const s3 = await state();
    check(began && once(s3, 3), "a real drag of a row of this list over another location's rows: told, once, nothing moved: " + JSON.stringify({ began, ...s3 }));
    await send("Input.setInterceptDrags", { enabled: false });
    await ev("(dg.end(), 1)");

    // (the toast come up under the pointer, on a page that takes files dropped anywhere)
    await mount(false);
    await ev("(dg.takes(), 1)");
    const low = await ev("dg.low()"), wasOn = await ev(`dg.on(${JSON.stringify(low)})`);
    await over(file, low);
    const nowOn = await ev(`dg.on(${JSON.stringify(low)})`);
    await over(file, low);
    await drag("drop", low, file);
    await sleep(200);
    const s4 = await state();
    check(/lrow/.test(wasOn) && /ftoastslot/.test(nowOn) && once(s4), "the toast come up under the pointer, the file let go on it: refused too, not taken by the page: " + JSON.stringify({ wasOn, nowOn, ...s4 }));
    await ev("(dg.end(), 1)");

    // (two locations: each names itself while the drag is over it; let go where files are taken, or past a warning)
    await mount(false, true);
    await ev("(dg.takes(), 1)");
    const nearTold = told.replace("Far", "Near"), outside = { x: 700, y: 300 };
    let { near, far } = await ev("dg.two()");
    await over(file, near, far);
    await drag("drop", far, file);
    await sleep(200);
    const s6 = await state();
    check(JSON.stringify(s6.said) === JSON.stringify([nearTold, told]) && !s6.page.length, "a file taken across one location and let go on another: the one it's let go on is named last: " + JSON.stringify(s6.said));
    await sleep(1200);
    ({ near, far } = await ev("dg.two()"));
    await over(file, near);
    await drag("dragCancel", near, file);
    await over(file, far);
    await drag("dragCancel", far, file);
    const s7 = await state();
    check(JSON.stringify(s7.said.slice(2)) === JSON.stringify([nearTold, told]), "cancelled over one location, another drag at once over the other: told by each: " + JSON.stringify(s7.said));
    const letGo = async (p) => {
      await sleep(1200);
      await over(file, (await ev("dg.two()")).far);
      const during = await ev("dg.shown()"), to = p ?? (await ev("dg.own()"));
      await over(file, to);
      await drag("drop", to, file);
      await sleep(300);
      return { during, after: await ev("dg.shown()"), ups: await ev("dg.ups.length"), page: await ev("dg.page.length") };
    };
    const u1 = await letGo();
    check(u1.during === told && u1.after === "" && u1.ups === 1 && u1.page === 0, "over another location, then let go on a row that takes it: uploaded, and no message left that says it wasn't: " + JSON.stringify(u1));
    const u2 = await letGo(outside);
    check(u2.during === told && u2.after === "" && u2.ups === 1 && u2.page === 1, "…or let go on the page itself: the same: " + JSON.stringify(u2));
    // (a message's 10 seconds made short)
    await ev(`(() => { const st = window.setTimeout; dg.st = st; window.setTimeout = (f, ms, ...a) => st(f, ms === 10000 ? 700 : ms, ...a); dg.say("Not added: big.bin is too big", true); return 1; })()`);
    await sleep(1200);
    await over(file, (await ev("dg.two()")).near);
    ({ near, far } = await ev("dg.two()"));
    await over(file, far);
    const w1 = await ev("dg.shown()");
    await drag("dragCancel", far, file);
    const back = await until(async () => /big\.bin/.test(await ev("dg.shown()")), 8000);
    const w2 = await ev(`({ text: dg.shown(), dismiss: !!dg.box.querySelector('.ftoastslot [aria-label="Dismiss"]') })`);
    await ev("(window.setTimeout = dg.st, 1)");
    check(w1 === told && back && w2.dismiss, "a warning kept until dismissed: covered while a drag passes over other locations, back after: " + JSON.stringify({ w1, ...w2 }));
    await ev("(dg.end(), 1)");

    // (that message replaced by another, an earlier upload's, while the pointer rests on it)
    await mount(false);
    await ev("(dg.takes(), 1)");
    const low2 = await ev("dg.low()");
    await over(file, low2);
    await ev(`(dg.say("Not added: big.bin is too big", true), 1)`);
    const on2 = await ev(`dg.on(${JSON.stringify(low2)})`);
    await over(file, low2);
    await drag("drop", low2, file);
    await sleep(200);
    const s8 = await state();
    check(/ftoastslot/.test(on2) && !s8.page.length && s8.url === "/", "another message come up in its place: a file let go on it is still refused, not taken by the page: " + JSON.stringify({ on2, ...s8 }));
    await ev("(dg.end(), 1)");

    // (a read-only project's panel, which takes no drop of its own)
    await mount(true);
    await ev("(dg.takes(), 1)");
    const { f0: r0 } = await ev("dg.spots()");
    await over(file, r0);
    await drag("drop", r0, file);
    await sleep(200);
    const s5 = await state();
    check(once(s5), "a read-only panel: a file over another location's row told and refused as well, not taken by the page: " + JSON.stringify(s5));
    await ev("(dg.end(), 1)");
  }

  // writes on (S7): only New folder, Rename and Move, and Move to Trash offered, each working from the panel
  const wr = await ev(`(async () => {
    document.querySelectorAll(".sbfmenu").forEach((m) => m.sbClose?.());
    localStorage.removeItem("sagebrush-files-open");
    const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
    const box = document.createElement("div"); box.style.cssText = "width:400px;height:600px"; document.body.append(box);
    const fake = fakeSession({ files: { "a.txt": "a", "b.txt": "b", "data/x.csv": "1" } });
    const f = new ProjectFiles(fake.files, { poll: { visible: 3600e3, hidden: 3600e3 }, write: true });
    const b2 = mountBrowser(box, { ws: f, heading: "This project", open: () => {} });
    await b2.refresh();
    const q = (p) => box.querySelector('.frow[data-path="' + CSS.escape(p) + '"]');
    const until2 = async (c) => { for (let i = 0; i < 100 && !c(); i++) await tick(50); return c(); };
    const shown = () => [...document.querySelectorAll(".sbfmenu button")].map((x) => x.textContent);
    const close = () => document.querySelectorAll(".sbfmenu").forEach((m) => m.sbClose?.());
    const menuOf = async (p) => { close(); if (!q(p)) return ["(no row " + p + ")"]; q(p).querySelector(".more").click(); await tick(); return shown(); };
    const r = {};
    r.newShown = !box.querySelector(".fh button[aria-label=New]").hidden;
    r.uploadHidden = box.querySelector(".fh button[aria-label=Upload]").hidden;
    close(); box.querySelector(".fh button[aria-label=New]").click(); await tick();
    r.newMenu = shown();
    r.fileMenu = await menuOf("/a.txt");
    r.folderMenu = await menuOf("/data");
    close();
    r.draggable = q("/a.txt").draggable;
    // (New folder from New: its name asked first, then made under it (never made, then renamed))
    const asked = []; window.prompt = (msg, def) => (asked.push(def), "Results");
    box.querySelector(".fh button[aria-label=New]").click(); await tick();
    [...document.querySelectorAll(".sbfmenu button")].find((x) => x.textContent === r.newMenu[0]).click();
    r.made = await until2(() => q("/Results") && !box.querySelector(".frow input"));
    r.madeInProject = (await fake.files.list("")).some((e) => e.name === "Results" && e.isDir) && !(await fake.files.list("")).some((e) => e.name === "New folder");
    r.askedDefault = asked[0];
    // (Move to…: the rows as they were when it was chosen; b.txt replaced elsewhere while its folders load, and the
    //  list refreshed meanwhile: refused, the replacement not moved (Codex final round, #1))
    let hold = null, release;
    const list0 = fake.files.list;
    fake.files.list = async (d) => { if (hold === "arm" && d === "") { hold = new Promise((res) => (release = res)); await hold; } return list0(d); };
    hold = "arm";
    await menuOf("/b.txt");
    [...document.querySelectorAll(".sbfmenu button")].find((x) => x.textContent === "Move to…").click();
    await until2(() => typeof release === "function");
    fake.touch("b.txt", "replaced elsewhere"); await b2.refresh();
    release(); await until2(() => [...document.querySelectorAll(".sbfmenu button")].some((x) => x.textContent === "data"));
    [...document.querySelectorAll(".sbfmenu button")].find((x) => x.textContent === "data").click();
    await tick(300);
    fake.files.list = list0;
    r.moveToReplaced = { top: (await fake.files.list("")).some((e) => e.name === "b.txt"), inData: (await fake.files.list("data")).some((e) => e.name === "b.txt") };
    // (F2: rename in place; a file keeps its extension)
    await until2(() => !box.querySelector(".frow input"));
    q("/a.txt").focus(); q("/a.txt").dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true }));
    const input = box.querySelector(".frow input");
    r.f2 = !!input;
    if (input) { input.value = "alpha"; input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); }
    r.renamed = await until2(() => q("/alpha.txt") && !q("/a.txt"));
    r.renamedInProject = (await fake.files.list("")).some((e) => e.name === "alpha.txt");
    // (Move to Trash from the menu: gone from the list, in the project's Trash, no Undo (no Restore yet))
    await menuOf("/b.txt");
    [...document.querySelectorAll(".sbfmenu button")].find((x) => x.textContent === "Move to Trash")?.click();
    r.trashed = await until2(() => !q("/b.txt"));
    r.trashedInProject = (await fake.files.list(".local/share/sagebrush/trash").catch(() => [])).some((e) => e.name === "b.txt");
    r.toast = box.querySelector(".ftoast span")?.textContent ?? "";
    r.undo = [...box.querySelectorAll(".ftoast button")].some((x) => x.textContent === "Undo");
    // (Trash: listed, nothing offered on its rows, no Empty Trash)
    [...box.querySelectorAll(".ffoot button")].find((x) => x.textContent === "Trash")?.click();
    r.inTrash = await until2(() => q("/Trash/b.txt"));
    r.trashMenu = q("/Trash/b.txt") ? await menuOf("/Trash/b.txt") : ["(no row)"];
    r.emptyTrash = [...box.querySelectorAll(".ffoot button")].some((x) => /Empty Trash/.test(x.textContent));
    close(); b2.destroy(); box.remove(); localStorage.removeItem("sagebrush-files-open");
    return r;
  })()`);
  check(wr.newShown && wr.uploadHidden, "writes on: New offered, Upload not: " + JSON.stringify(wr));
  check(JSON.stringify(wr.newMenu) === JSON.stringify(["Folder"]), "New offers only Folder (no File…, Notebook or Board): " + JSON.stringify(wr.newMenu));
  check(JSON.stringify(wr.fileMenu) === JSON.stringify(["Rename", "Move to…", "Download", "Copy path name", "Move to Trash"]), "a file's menu: Rename, Move to…, Download, Copy path name, Move to Trash (no Duplicate): " + JSON.stringify(wr.fileMenu));
  check(wr.folderMenu.includes("New folder here") && !wr.folderMenu.some((x) => /New notebook|New board|New file|Upload|Duplicate/.test(x)) && wr.folderMenu.includes("Move to Trash"), "a folder's menu: New folder here, Rename, Move, Trash; nothing it can't do: " + JSON.stringify(wr.folderMenu));
  check(wr.draggable, "rows can be dragged (a move)");
  check(wr.made && wr.madeInProject && wr.askedDefault === "New folder", "New folder: its name asked first (default New folder), made under it, never renamed: " + JSON.stringify({ made: wr.made, inProject: wr.madeInProject, asked: wr.askedDefault }));
  check(wr.moveToReplaced.top && !wr.moveToReplaced.inData, "Move to…: b.txt replaced while its folders loaded: not moved (the row as chosen): " + JSON.stringify(wr.moveToReplaced));
  check(wr.f2 && wr.renamed && wr.renamedInProject, "F2 renames in place, keeping the extension: " + JSON.stringify({ f2: wr.f2, renamed: wr.renamed, inProject: wr.renamedInProject }));
  check(wr.trashed && wr.trashedInProject && /moved to Trash/.test(wr.toast) && !wr.undo, "Move to Trash: gone from the list, in the project's Trash, said, no Undo it couldn't honour: " + JSON.stringify({ trashed: wr.trashed, inProject: wr.trashedInProject, toast: wr.toast, undo: wr.undo }));
  check(wr.inTrash && wr.trashMenu.length === 0 && !wr.emptyTrash, "Trash: listed, no Restore or Delete for good offered, no Empty Trash: " + JSON.stringify({ inTrash: wr.inTrash, menu: wr.trashMenu, empty: wr.emptyTrash }));

  // Codex round 1 on #19484, the browser's part: New from Trash shows what it makes (#15); a middle-click in Trash opens
  // nothing (#14); a session with New folder only: no rename editor (#9), and dropped files answered in words (#10)
  const cr = await ev(`(async () => {
    localStorage.removeItem("sagebrush-files-open");
    const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
    const close = () => document.querySelectorAll(".sbfmenu").forEach((m) => m.sbClose?.());
    const until2 = async (c) => { for (let i = 0; i < 100 && !c(); i++) await tick(50); return c(); };
    const mount = (files, opened) => { const box = document.createElement("div"); box.style.cssText = "width:400px;height:600px"; document.body.append(box); return { box, b: mountBrowser(box, { ws: files, heading: "This project", open: (e, how) => opened.push(e.path + " " + how) }) }; };
    const r = {};
    // (#15, #14: all writes on; a notebook in Trash)
    {
      const fake = fakeSession({ files: { "a.txt": "a", "n.ipynb": "{}" } });
      const f = new ProjectFiles(fake.files, { poll: { visible: 3600e3, hidden: 3600e3 }, write: true });
      const opened = [];
      const { box, b } = mount(f, opened);
      await b.refresh();
      const q = (p) => box.querySelector('.frow[data-path="' + CSS.escape(p) + '"]');
      await f.remove("/n.ipynb", (await f.list("/", { recursive: true, open: new Set() })).find((e) => e.path === "/n.ipynb"));
      [...box.querySelectorAll(".ffoot button")].find((x) => x.textContent === "Trash").click();
      await until2(() => q("/Trash/n.ipynb"));
      q("/Trash/n.ipynb").dispatchEvent(new MouseEvent("auxclick", { button: 1, bubbles: true }));
      await tick(50);
      r.trashOpened = opened.slice();
      close(); box.querySelector(".fh button[aria-label=New]").click(); await tick();
      window.prompt = () => "From trash";
      [...document.querySelectorAll(".sbfmenu button")].find((x) => x.textContent === "Folder").click();
      r.fromTrashShown = await until2(() => q("/From trash"));
      r.backToAll = !q("/Trash/n.ipynb");
      close(); b.destroy(); box.remove();
    }
    // (#9, #10: a session giving mkdir only)
    {
      const fake = fakeSession({ files: { "a.txt": "a", "data/x.csv": "1" } });
      const only = { list: fake.files.list, read: fake.files.read, mkdir: fake.files.mkdir };
      const f = new ProjectFiles(only, { poll: { visible: 3600e3, hidden: 3600e3 }, write: true });
      const { box, b } = mount(f, []);
      await b.refresh();
      const q = (p) => box.querySelector('.frow[data-path="' + CSS.escape(p) + '"]');
      close(); box.querySelector(".fh button[aria-label=New]").click(); await tick();
      window.prompt = () => "New folder";
      [...document.querySelectorAll(".sbfmenu button")].find((x) => x.textContent === "Folder").click();
      r.mkdirOnlyMade = await until2(() => q("/New folder"));
      await tick(100);
      r.mkdirOnlyEditor = !!box.querySelector(".frow input");
      const dt = new DataTransfer(); dt.items.add(new File(["x"], "up.txt"));
      const tree = box.querySelector(".frow").parentElement;
      tree.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true }));
      const drop = new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true });
      q("/data").dispatchEvent(drop);
      await tick(50);
      r.dropAnswered = drop.defaultPrevented;
      r.dropSaid = box.querySelector(".ftoast span")?.textContent ?? "";
      close(); b.destroy(); box.remove();
    }
    localStorage.removeItem("sagebrush-files-open");
    return r;
  })()`);
  check(cr.trashOpened.length === 0, "#14: a middle-click on a notebook in Trash opens nothing: " + JSON.stringify(cr.trashOpened));
  check(cr.fromTrashShown && cr.backToAll, "#15: New folder from Trash: back to all files, the new folder shown: " + JSON.stringify({ shown: cr.fromTrashShown, back: cr.backToAll }));
  check(cr.mkdirOnlyMade && !cr.mkdirOnlyEditor, "#9: a session with New folder only: made, and no rename editor it couldn't honour: " + JSON.stringify({ made: cr.mkdirOnlyMade, editor: cr.mkdirOnlyEditor }));
  check(cr.dropAnswered && /can't be uploaded into this project/.test(cr.dropSaid), "#10: files dropped where no upload is offered: taken (not left to the browser) and said: " + JSON.stringify({ answered: cr.dropAnswered, said: cr.dropSaid }));

  // this browser's own workspace: a time of 0 is a time (Jan 1 1970), shown, and Recent as before
  const reg = await ev(`(async () => {
    const box = document.createElement("div"); box.style.cssText = "width:400px;height:400px"; document.body.append(box);
    const es = [{ path: "/p.ipynb", kind: "notebook", ref: "r1", created: 0, updated: 0 }, { path: "/q.ipynb", kind: "notebook", ref: "r2", created: 0, updated: 0 }];
    const ws = new Proxy({ list: async () => es, watch: () => () => {}, contentIds: async () => ({ notebook: new Set(), board: new Set() }), pathOf: async () => null }, { get: (t, k) => (k in t ? t[k] : async () => null) });
    const b2 = mountBrowser(box, { ws, open: () => {} });
    await b2.refresh();
    const r = { recent: box.querySelectorAll(".frow:not([data-sel])").length, time: box.querySelector(".frow[data-sel] .t")?.textContent ?? null, title: box.querySelector(".frow[data-sel] .n")?.title ?? "" };
    b2.destroy();
    return r;
  })()`);
  check(reg.recent === 2 && reg.time && !/not known/.test(reg.title), "this browser's workspace: a 0 time still drawn, said, and in Recent: " + JSON.stringify(reg));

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
console.log(`ok: the file browser on a project's files, read-only and with writes on, ${checks} checks`);
process.exit(0);
