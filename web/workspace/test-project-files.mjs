// ci: web-runner order=482 runner=bun chrome
// The file browser on a CoCalc project's files (web/workspace/project-files.ts, plan S7, milestone M1: read-only): the
// sidebar itself, mounted on ProjectFiles over a stand-in for the project's file-sync service. The top folder is read,
// and a folder only once it's opened; dot-names aren't shown; a notebook opens by its path (host.open); a data file
// offers Download, which reads it; no write is offered (New, Upload, Rename, Move, Duplicate, Trash, drag, F2, Delete)
// and each is refused if called; a change elsewhere shows after the change check, which reads only the folders shown;
// Trash is the project's .local/share/sagebrush/trash/; a listing stays within its bounds.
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
const built = await Bun.build({ entrypoints: [join(here, "browser.ts"), join(here, "project-files.ts")], outdir: out, naming: "[name].js", target: "browser", format: "esm" });
if (!built.success) {
  console.error(built.logs.join("\n"));
  process.exit(1);
}
writeFileSync(join(out, "index.html"), `<!doctype html><meta charset="utf-8"><title>project files test</title><div id="box" style="width:400px;height:700px"></div>
<script type="module">
import { mountBrowser } from "/browser.js";
import { ProjectFiles } from "/project-files.js";
// (the project: path -> bytes for a file, null for a folder; paths as the service has them, "" the top)
const now = Date.now();
const tree = new Map([
  ["a.ipynb", "{}"], ["b.ipynb", "{}"], ["data", null], ["data/x.csv", "1,2\\n"], ["deep", null], ["deep/inner", null], ["deep/inner/z.txt", "z"],
  [".hidden", "secret"], [".local", null], [".local/share", null], [".local/share/sagebrush", null], [".local/share/sagebrush/trash", null], [".local/share/sagebrush/trash/old.ipynb", "{}"],
]);
window.calls = { list: [], read: [] };
const fs = {
  list: async (dir) => {
    calls.list.push(dir);
    if (dir !== "" && tree.get(dir) !== null) throw Object.assign(new Error("no such folder"), { code: "NOT_FOUND" });
    const pre = dir === "" ? "" : dir + "/";
    return [...tree].filter(([p]) => p.startsWith(pre) && p.length > pre.length && !p.slice(pre.length).includes("/"))
      .map(([p, v]) => ({ name: p.slice(pre.length), isDir: v === null, size: v?.length ?? 0, version: String(v?.length ?? 0) }));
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
window.fs = fs;
window.ready = true;
</script>`);
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
  const p = new URL(req.url).pathname;
  if (p === "/") return new Response(readFileSync(join(out, "index.html")), { headers: { "content-type": "text/html" } });
  if (p === "/browser.js" || p === "/project-files.js") return new Response(readFileSync(join(out, p.slice(1))), { headers: { "content-type": "text/javascript" } });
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
  await ev("(document.querySelector('.fh button[aria-label=More]').click(), 1)");
  const moreMenu = await ev("menu()");
  check(!moreMenu.some((x) => /Trash|Storage|3D/.test(x)), "the ⋯ menu offers no Trash, Storage or 3D: " + JSON.stringify(moreMenu));
  await ev("(document.querySelectorAll('.sbfmenu').forEach((m) => m.sbClose?.()), 1)");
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
  check((await ev("files.readUpTo('/a.ipynb', 1).then((r) => r.content.length)")) === 1, "readUpTo stops at its bound");
  // a listing within its bounds
  const bounded = await ev("new ProjectFiles(fs, { limits: { maxEntries: 5, maxFolders: 2 } }).list('/', { recursive: true }).then((l) => l.length)");
  check(bounded <= 5, "a listing stays within maxEntries: " + bounded);
  const folders = await ev("(calls.list.length = 0, new ProjectFiles(fs, { limits: { maxEntries: 1000, maxFolders: 2 } }).list('/', { recursive: true }).then(() => calls.list.length))");
  check(folders === 2, "a listing reads at most maxFolders folders: " + folders);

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
console.log(`ok: the file browser on a project's files, read-only, ${checks} checks`);
process.exit(0);
