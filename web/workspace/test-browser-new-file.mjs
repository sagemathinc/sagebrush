// ci: web-runner order=485 runner=bun chrome
// The file panel's New ▸ File… (web/workspace/browser.ts, William Dec 9: "no way to create an arbitrary file like
// test.py"): New offers File… before Folder; choosing it makes an empty "untitled.txt" with its whole name selected;
// the name typed is the file's whole name (test.py, a name with no extension kept as typed); the file then opens on
// the code page (__sbCode with anyText, so an extension the page doesn't know opens as plain text); a folder's ⋯ offers
// New file here…; and a line under the heading says whose files these are ("In this browser", or the page's heading).
// Here the panel itself, mounted on a small in-memory workspace.
//   CHROME=google-chrome bun web/workspace/test-browser-new-file.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const out = mkdtempSync(join(tmpdir(), "sb-new-file-"));
const built = await Bun.build({ entrypoints: [join(here, "browser.ts")], outdir: out, naming: "browser.js", target: "browser", format: "esm" });
if (!built.success) {
  console.error(built.logs.join("\n"));
  process.exit(1);
}
writeFileSync(join(out, "index.html"), `<!doctype html><meta charset="utf-8"><title>new file test</title><div id="box" style="width:300px;height:600px"></div><div id="box2" style="width:300px;height:300px"></div><div id="box3" style="width:300px;height:400px"></div><div id="box4" style="width:300px;height:200px"></div>
<script type="module">
import { mountBrowser } from "/browser.js";
const now = Date.now();
const files = new Map([["/data", { path: "/data", kind: "folder", created: now, updated: now }], ["/proj", { path: "/proj", kind: "folder", created: now, updated: now }], ["/proj/Untitled assets", { path: "/proj/Untitled assets", kind: "folder", created: now, updated: now }]]);
const watchers = new Set(); let fid = 0;
const told = (x) => watchers.forEach((f) => f(x));
const kindOf = (p) => (p.endsWith(".ipynb") ? "notebook" : p.endsWith(".board.json") ? "board" : "file");
window.made = []; window.renamed = []; window.opened = []; window.coded = [];
const ws = new Proxy({
  list: async () => [...files.values()],
  watch: (f) => { watchers.add(f); return () => watchers.delete(f); },
  contentIds: async () => ({ notebook: new Set(), board: new Set() }),
  pathOf: async () => null,
  stat: async (p) => files.get(p) ?? null,
  createByPerson: async (p, o) => {
    if (files.has(p)) throw new Error("exists");
    const e = { path: p, kind: kindOf(p), fid: "f" + ++fid, size: o?.content?.length ?? 0, created: now, updated: now, made: "person" };
    files.set(p, e); made.push({ path: p, bytes: o?.content instanceof Uint8Array ? o.content.length : -1 }); told({ path: p }); return e;
  },
  rename: async (from, to) => { const e = { ...files.get(from), path: to }; files.delete(from); files.set(to, e); renamed.push([from, to]); told({ path: to }); return e; },
}, { get: (t, k) => (k in t ? t[k] : async () => null) });
// (the code page's hook, as web/code/boot.ts installs it: records what it was asked to open, and takes it)
globalThis.__sbCode = (e, tab, anyText) => { coded.push({ path: e.path, fid: e.fid, anyText: !!anyText }); return true; };
window.b = mountBrowser(document.getElementById("box"), { ws, current: () => undefined, open: (e) => opened.push(e.path) });
window.b2 = mountBrowser(document.getElementById("box2"), { ws, heading: "planb", current: () => undefined, open: () => {} });
// (the board page's way: no __sbCode on the page; its openFile opens a code file, and any file when asked with anyText)
window.b3opened = []; window.b3files = [];
window.b3 = mountBrowser(document.getElementById("box3"), { ws, current: () => undefined, open: (e) => b3opened.push(e.path), openFile: (e, tab, anyText) => { b3files.push({ path: e.path, anyText: !!anyText }); return true; } });
// (the desktop app's way: a workspace of real files on the computer, which it says where they are)
window.b4 = mountBrowser(document.getElementById("box4"), { ws, where: () => "/home/me/Sagebrush", current: () => undefined, open: () => {} });
window.menu = () => [...document.querySelectorAll(".sbfmenu button")].map((x) => x.textContent);
window.ready = true;
</script>`);
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
  const p = new URL(req.url).pathname;
  if (p === "/") return new Response(readFileSync(join(out, "index.html")), { headers: { "content-type": "text/html" } });
  if (p === "/browser.js") return new Response(readFileSync(join(out, "browser.js")), { headers: { "content-type": "text/javascript" } });
  return new Response("not found", { status: 404 });
} });

let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-new-file-chrome-"));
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
  await sleep(300);
  const box = `document.getElementById("box")`;
  const newMenu = async () => { await ev(`(document.querySelectorAll(".sbfmenu").forEach((m) => m.remove()), ${box}.querySelector('.fh button[aria-label="New"]').click(), 1)`); await sleep(50); return ev("menu()"); };
  const choose = (label) => ev(`([...document.querySelectorAll(".sbfmenu button")].find((x) => x.textContent === ${JSON.stringify(label)}).click(), 1)`);
  const typeName = async (name) => {
    check(await until(() => ev(`!!${box}.querySelector(".frow input")`), 5000), "a name box opens for the new file");
    const sel = await ev(`(() => { const i = ${box}.querySelector(".frow input"); return [i.value, i.selectionStart, i.selectionEnd]; })()`);
    await ev(`(() => { const i = ${box}.querySelector(".frow input"); i.value = ${JSON.stringify(name)}; i.dispatchEvent(new Event("input")); i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); return 1; })()`);
    return sel;
  };

  // the heading says whose files: this browser's by default, the page's heading when it gives one
  const heads = await ev(`[...document.querySelectorAll(".sbfiles")].map((x) => [x.querySelector(".fh > b").textContent, x.querySelector(".fwho")?.textContent])`);
  check(JSON.stringify(heads) === JSON.stringify([["Files", "In this browser"], ["Files", "planb"], ["Files", "In this browser"], ["Files", "On this computer"]]), "under the heading, a line says whose files they are (the desktop app's: on this computer): " + JSON.stringify(heads));
  // (in dark mode the line keeps WCAG AA's 4.5:1 against the panel)
  const contrast = await ev(`(() => {
    document.documentElement.dataset.theme = "dark";
    const rgb = (c) => c.match(/\\d+(\\.\\d+)?/g).slice(0, 3).map(Number);
    const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
    const fg = lum(rgb(getComputedStyle(document.querySelector(".fwho")).color)), bg = lum(rgb(getComputedStyle(document.querySelector(".sbfiles")).backgroundColor));
    delete document.documentElement.dataset.theme;
    return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
  })()`);
  check(contrast >= 4.5, "the line's contrast in dark mode is at least 4.5:1: " + contrast);

  // New offers File… before Folder
  const items = await newMenu();
  check(JSON.stringify(items) === JSON.stringify(["Notebook", "Board", "File…", "Folder"]), "New offers File… before Folder: " + JSON.stringify(items));

  // File…: an empty untitled.txt, whole name selected; "test.py" typed: renamed to test.py, opened on the code page
  await choose("File…");
  const sel = await typeName("test.py");
  check(JSON.stringify(sel) === JSON.stringify(["untitled.txt", 0, 12]), "the name box holds untitled.txt, all of it selected: " + JSON.stringify(sel));
  check(await until(() => ev("coded.length === 1"), 5000), "the new file is opened");
  check(JSON.stringify(await ev("made")) === JSON.stringify([{ path: "/untitled.txt", bytes: 0 }]), "an empty file was made: " + JSON.stringify(await ev("made")));
  check(JSON.stringify(await ev("renamed")) === JSON.stringify([["/untitled.txt", "/test.py"]]), "renamed to the name typed: " + JSON.stringify(await ev("renamed")));
  const c1 = (await ev("coded"))[0];
  check(c1?.path === "/test.py" && c1.fid === "f1" && c1.anyText === true, "opened on the code page, as test.py, any text allowed: " + JSON.stringify(c1));

  // a name with no extension stays as typed (no .txt added); an unknown extension opens as text too
  await newMenu(); await choose("File…"); await typeName("Makefile");
  check(await until(() => ev("coded.length === 2"), 5000), "the second new file is opened");
  check((await ev("renamed"))[1]?.[1] === "/Makefile", "a name typed without an extension is kept as typed: " + JSON.stringify(await ev("renamed")));
  await newMenu(); await choose("File…"); await typeName("notes.weird");
  check(await until(() => ev("coded.length === 3"), 5000) && (await ev("coded"))[2]?.path === "/notes.weird", "a file of an extension the page doesn't know opens too: " + JSON.stringify(await ev("coded")));

  // Esc keeps untitled.txt, and still opens it
  await newMenu(); await choose("File…");
  check(await until(() => ev(`!!${box}.querySelector(".frow input")`), 5000), "a name box for the fourth");
  await ev(`(${box}.querySelector(".frow input").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), 1)`);
  check(await until(() => ev("coded.length === 4"), 5000) && (await ev("coded"))[3]?.path === "/untitled.txt", "Esc keeps untitled.txt and opens it: " + JSON.stringify(await ev("coded")));

  // a folder's ⋯ offers New file here…, which makes the file in that folder
  await ev(`(document.querySelectorAll(".sbfmenu").forEach((m) => m.remove()), 1)`);
  const folderMenu = await ev(`(async () => { const r = ${box}.querySelector('.frow[data-path="/data"]'); r.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })); await new Promise((x) => setTimeout(x, 50)); return menu(); })()`);
  check(folderMenu.includes("New file here…"), "a folder's menu offers New file here…: " + JSON.stringify(folderMenu));
  if (folderMenu.includes("New file here…")) {
    await choose("New file here…"); await typeName("run.sh");
    check(await until(() => ev("coded.length === 5"), 5000) && (await ev("coded"))[4]?.path === "/data/run.sh", "New file here… makes it in that folder: " + JSON.stringify(await ev("coded")));
  }
  // a reserved suffix: refused, said, and the file kept as its placeholder (a notebook or board is made by its own New)
  for (const reserved of ["draft.ipynb", "draft.board.json"]) {
    const before = (await ev("renamed")).length, codedBefore = await ev("coded.length");
    await newMenu(); await choose("File…"); await typeName(reserved);
    check(await until(() => ev(`coded.length === ${codedBefore + 1}`), 5000), `${reserved}: the placeholder is still opened`);
    check((await ev("renamed")).length === before, `${reserved}: not renamed to a document's suffix: ` + JSON.stringify((await ev("renamed")).slice(before)));
    const said = await ev(`${box}.textContent`);
    check(/notebook's or board's name/.test(said), `${reserved}: the panel says why`);
  }
  // a slash anywhere (a trailing one included, which would slip past the reserved-suffix check): refused, said
  {
    const before = (await ev("renamed")).length;
    await newMenu(); await choose("File…"); await typeName("Draft.IPYNB/");
    check(await until(() => ev(`/can't contain/.test(${box}.textContent)`), 5000), "a name with a slash: the panel says why");
    check((await ev("renamed")).length === before, "a name with a slash: not renamed: " + JSON.stringify((await ev("renamed")).slice(before)));
  }
  // the whole name as typed: spaces kept
  await newMenu(); await choose("File…"); await typeName("  padded  ");
  check(await until(() => ev(`renamed.some((r) => r[1] === "/  padded  ")`), 5000), "a name with spaces at its ends is kept as typed: " + JSON.stringify(await ev("renamed")));
  // a search typed, and Trash shown: New ▸ File… shows all files, the search cleared, and the name box on a free name
  await ev(`(() => { const i = ${box}.querySelector(".fsearch"); i.value = "zzz"; i.dispatchEvent(new Event("input")); return 1; })()`);
  await sleep(400);
  await newMenu(); await choose("File…");
  const searched = await typeName("found.py");
  check(/^untitled \(\d+\)\.txt$/.test(searched[0]) && searched[1] === 0 && searched[2] === searched[0].length, "with a search typed and untitled.txt taken: a name box on a free placeholder, all selected: " + JSON.stringify(searched));
  check(await ev(`${box}.querySelector(".fsearch").value`) === "", "…and the search cleared");
  check(await until(() => ev(`renamed.some((r) => r[1] === "/found.py")`), 5000), "…and the name typed is used");
  await ev(`(document.querySelectorAll(".sbfmenu").forEach((m) => m.remove()), ${box}.querySelector('.fh button[aria-label="More"]').click(), 1)`); await sleep(50);
  await choose("Trash"); await sleep(300);
  await newMenu(); await choose("File…");
  await typeName("from-trash.txt");
  check(await until(() => ev(`renamed.some((r) => r[1] === "/from-trash.txt")`), 5000), "from Trash's view: the file made among all files and named");
  // New file here… on a folder inside a collapsed parent, reached by a search: the search cleared, the parents opened,
  // and the name box shown (Codex round 2: it opened the file at once, skipping the name)
  await ev(`(() => { const i = ${box}.querySelector(".fsearch"); i.value = "untitled assets"; i.dispatchEvent(new Event("input")); return 1; })()`);
  check(await until(() => ev(`!!${box}.querySelector('.frow[data-path="/proj/Untitled assets"]')`), 5000), "the nested folder is shown by the search");
  await ev(`(document.querySelectorAll(".sbfmenu").forEach((m) => m.remove()), ${box}.querySelector('.frow[data-path="/proj/Untitled assets"]').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })), 1)`);
  await sleep(50);
  await choose("New file here…");
  const nested = await typeName("nested.txt");
  check(nested[0] === "untitled.txt" && nested[1] === 0 && nested[2] === 12, "in a folder inside a collapsed parent: the name box, all selected: " + JSON.stringify(nested));
  check(await until(() => ev(`renamed.some((r) => r[1] === "/proj/Untitled assets/nested.txt")`), 5000), "…and the name typed is used: " + JSON.stringify((await ev("renamed")).slice(-2)));
  // the board page (no __sbCode): its openFile asked with anyText, never the page's open (which would take an
  // extensionless file for a notebook)
  const box3 = `document.getElementById("box3")`;
  await ev(`(window.__sbCodeSaved = globalThis.__sbCode, delete globalThis.__sbCode, 1)`);
  await ev(`(document.querySelectorAll(".sbfmenu").forEach((m) => m.remove()), ${box3}.querySelector('.fh button[aria-label="New"]').click(), 1)`); await sleep(50);
  await choose("File…");
  check(await until(() => ev(`!!${box3}.querySelector(".frow input")`), 5000), "the board's panel: a name box");
  await ev(`(() => { const i = ${box3}.querySelector(".frow input"); i.value = "BoardMakefile"; i.dispatchEvent(new Event("input")); i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); return 1; })()`);
  check(await until(() => ev("b3files.length === 1"), 5000), "the board's panel: the page's openFile is asked");
  check(JSON.stringify(await ev("b3files")) === JSON.stringify([{ path: "/BoardMakefile", anyText: true }]) && (await ev("b3opened")).length === 0, "…for /BoardMakefile, any text allowed, and never the page's open: " + JSON.stringify({ files: await ev("b3files"), opened: await ev("b3opened") }));
  await ev(`(globalThis.__sbCode = window.__sbCodeSaved, 1)`);
  check((await ev("opened")).length === 0, "nothing went to the page's plain open: the code page took each file");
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
console.log(`ok: the file panel's New ▸ File… makes and opens any file, and its heading says whose files, ${checks} checks`);
process.exit(0);
