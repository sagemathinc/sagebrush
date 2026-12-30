// ci: web-runner order=506 chrome
// A notebook the phone apps open from the device (web/index.html openDiskFile): by its path, through the fs plugin,
// never the desktop app's grant commands, which a phone doesn't have. In headless Chromium against the built site,
// with window.__TAURI__ before the page's scripts as a phone's web view has it (no __SB_DESKTOP_APP__): its fs plugin
// over files in memory, and every desktop grant command (file_*, folder_*) refused as a phone refuses it, "not found".
// The notebook handed to the app at its start opens, the files beside it are read for Python, a change is saved to the
// notebook's own path, and a file Python writes reaches the notebook's folder; opened again, or replaced by Save As,
// while its saves are slow, it is what was saved last. (#1436's first page took the opened file for a grant, "undefined", on phones: every
// read went to file_read_text.)
// (SB_REACTIVE=0: the same with the notebook's reactivity off)
//   bun web/build.ts && (python3 web/serve.py 8765 &) && CHROME=chromium node web/test-app-phone-file.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "./test-port.mjs";
import { allowFiles } from "./test-allow.mjs";

const url = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const profile = mkdtempSync(join(tmpdir(), "sb-phone-file-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const results = [];
const check = (ok, what) => { results.push([!!ok, what]); console.log(`${ok ? "ok  " : "FAIL"} ${what}`); };
const NB = JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, cells: [{ cell_type: "code", source: "print(1 + 1)", metadata: {}, outputs: [], execution_count: null }] });
// (the phone's web view: its fs plugin over a folder in memory, and no desktop command)
const TAURI = `(() => {
  const files = new Map([["/phone/nb/doc.ipynb", ${JSON.stringify(NB)}], ["/phone/nb/data.csv", "a,b\\n1,2\\n"]]);
  const enc = new TextEncoder(), dec = new TextDecoder();
  const get = (p) => { if (!files.has(p)) throw new Error("no such file: " + p); return files.get(p); };
  window.__phone = { files, refused: [], fs: [], start: ["/phone/nb/doc.ipynb"], names: {} };
  const fs = (name, f) => async (...a) => { window.__phone.fs.push(name + " " + a[0]); return f(...a); };
  window.__TAURI__ = {
    core: { invoke: async (c) => {
      if (c === "startup_files") return window.__phone.start;
      if (/^(file|folder)_/.test(c)) { window.__phone.refused.push(c); throw new Error("Command " + c + " not found"); }
      return null;
    } },
    event: { listen: async () => () => {} },
    window: { getCurrentWindow: () => ({ setTitle: async () => {} }) },
    // (Android's file_name(): the name the app holding a content: address gives; for another, its last part)
    path: { basename: async (p) => { const n = window.__phone.names[p]; if (n === undefined) throw new Error("no name"); return n; } },
    fs: {
      readTextFile: fs("readTextFile", (p) => get(p)),
      writeTextFile: fs("writeTextFile", (p, t) => { files.set(p, t); }),
      readDir: fs("readDir", (d) => [...files.keys()].filter((k) => k.startsWith(d + "/") && !k.slice(d.length + 1).includes("/")).map((k) => ({ name: k.slice(d.length + 1), isFile: true }))),
      stat: fs("stat", (p) => ({ size: enc.encode(get(p)).length })),
      readFile: fs("readFile", (p) => enc.encode(get(p))),
      writeFile: fs("writeFile", (p, d) => { files.set(p, dec.decode(d)); }),
    },
  };
})();`;
let code = 1;
try {
  const port = await devtoolsPort(profile);
  let targets;
  for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.some((t) => t.type === "page")) break; } catch {} await sleep(100); }
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const waiting = new Map();
  const dialogs = [];
  cdp.onmessage = (e) => { const m = JSON.parse(e.data); if (m.method === "Page.javascriptDialogOpening") dialogs.push(m.params.type); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500)); return r.result?.value; };
  const until = async (expression, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await ev(expression).catch(() => false)) return true; await sleep(100); } return false; };
  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: TAURI });
  await send("Page.navigate", { url: url + (process.env.SB_REACTIVE === "0" ? "?reactive=0" : "") });

  const opened = await until(`document.querySelector("#nbname")?.value === "doc" && [...document.querySelectorAll(".cell textarea")].some((t) => t.value.includes("print(1 + 1)"))`);
  // (the file beside it read for Python: the status line says so only until the page's next status, so the fs log)
  await until(`window.__phone.fs.includes("readFile /phone/nb/data.csv")`, 10000);
  const seen = await ev(`({ refused: window.__phone.refused, fs: window.__phone.fs })`);
  check(opened, "the notebook handed to the app opens");
  check(seen.refused.length === 0 && seen.fs.includes("readTextFile /phone/nb/doc.ipynb") && seen.fs.includes("readFile /phone/nb/data.csv"), "…from its path through the fs plugin, the file beside it read, no desktop command asked: " + JSON.stringify(seen));

  // a change saved: to the notebook's own path, through the fs plugin
  await ev(`(() => { const t = [...document.querySelectorAll(".cell textarea")].find((t) => t.value.includes("print(1 + 1)")); t.value = "print(2 + 2)"; t.dispatchEvent(new Event("input", { bubbles: true })); return 1; })()`);
  const saved = await until(`(window.__phone.files.get("/phone/nb/doc.ipynb") ?? "").includes("print(2 + 2)")`, 20000);
  const after = await ev(`({ refused: window.__phone.refused, wrote: window.__phone.fs.filter((f) => f.startsWith("writeTextFile")) })`);
  check(saved && after.refused.length === 0 && after.wrote.every((w) => w === "writeTextFile /phone/nb/doc.ipynb"), "a change saved to the notebook's own path, by the fs plugin: " + JSON.stringify(after));

  // what Python writes, to the notebook's folder (writeDisk): by the fs plugin, beside the notebook (file changes
  // allowed first, as a person does: every notebook starts with them off)
  await allowFiles(send, ev);
  await ev(`(() => { const c = [...document.querySelectorAll(".cell")].at(-1); const ta = c.querySelector("textarea"); ta.value = "open('out.txt', 'w').write('from python')"; ta.dispatchEvent(new Event("input", { bubbles: true })); c.querySelector("[data-a=run]").click(); return 1; })()`);
  const pyWrote = await until(`window.__phone.files.get("/phone/nb/out.txt") === "from python"`, 120000);
  const last = await ev(`({ refused: window.__phone.refused, wrote: window.__phone.fs.filter((f) => f.startsWith("writeFile")), out: [...document.querySelectorAll(".cell .out")].at(-1)?.textContent.slice(0, 200) })`);
  check(pyWrote && last.refused.length === 0 && last.wrote.includes("writeFile /phone/nb/out.txt"), "what Python wrote reaches the notebook's folder, by the fs plugin: " + JSON.stringify(last));

  // the file's saves slow (their answers held): opened again meanwhile, its title can't be typed into (it is still the
  // last notebook's, and would rename this one); and Save As over it lands after them, never under an older one
  const NBOPEN = `[...document.querySelectorAll(".cell textarea")].map((t) => t.value)`;
  const typeIn = (text) => ev(`(() => { const t = document.querySelector(".cell textarea"); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event("input", { bubbles: true })); sagebrush.notebook.flush(); return 1; })()`);
  await ev(`(() => { const fs = window.__TAURI__.fs, w = fs.writeTextFile; window.__held = []; fs.writeTextFile = async (p, t) => { const r = await w(p, t); if (window.__hold) await new Promise((r) => window.__held.push(r)); return r; };
    window.__letGo = () => { window.__hold = false; window.__held.splice(0).forEach((f) => f()); return 1; };
    window.__TAURI__.dialog = { open: async () => "/phone/nb/doc.ipynb", save: async () => "/phone/nb/doc.ipynb" };
    sagebrush.notebook.flush(); return sagebrush.notebook.saved().then(() => 1); })()`);
  const menu = (what) => ev(`(document.querySelector('[data-f="${what}"]').click(), 1)`);
  const title = `document.querySelector("#nbname")`;
  await ev("window.__hold = true"); await typeIn("first");
  await menu("new");
  const other = await until(`${title}.value !== "doc" && !${title}.readOnly && !${NBOPEN}.includes("first")`, 15000);
  await menu("openfile");
  const locked = await until(`${title}.readOnly`, 5000);
  await sleep(300);
  const waits = await ev(`({ title: ${title}.value, locked: ${title}.readOnly })`);
  await ev("window.__letGo()");
  const reopened = await until(`${title}.value === "doc" && !${title}.readOnly && ${NBOPEN}.includes("first")`, 15000);
  check(other && locked && waits.title !== "doc" && waits.locked && reopened, "opened again during its save: its title read-only until it is shown, then as saved: " + JSON.stringify({ other, locked, waits, reopened }));
  await ev("window.__hold = true"); await typeIn("old"); await typeIn("older");
  await menu("new");
  const again = await until(`${title}.value !== "doc" && !${title}.readOnly && !${NBOPEN}.includes("older")`, 15000);
  await typeIn("newer");
  await menu("saveas"); await sleep(300);
  const saving = await ev(`({ title: ${title}.readOnly, cell: document.querySelector(".cell textarea").readOnly })`);
  await menu("new"); await sleep(500); // (another opened while it waits: never what is written, typed in at once, and what stays on screen)
  const typing = await ev(`(() => { window.__saved = false; sagebrush.notebook.saved().then(() => (window.__saved = true)); return !document.querySelector(".cell textarea").readOnly && !${title}.readOnly; })()`);
  await typeIn("typed meanwhile"); await sleep(300);
  const waited = await ev("!window.__saved");
  await ev("window.__letGo()");
  await until(`window.__phone.files.get("/phone/nb/doc.ipynb").includes("newer")`, 15000);
  await sleep(500);
  const stays = await ev(`${title}.value !== "doc" && ${NBOPEN}.includes("typed meanwhile")`);
  check(saving.title && saving.cell && typing && waited && stays, "during a slow Save As the notebook written can't be typed in; one opened meanwhile can, and stays on screen; saved() waits for it: " + JSON.stringify({ saving, typing, waited, stays }));
  await menu("openfile");
  const replaced = await until(`${title}.value === "doc" && !${title}.readOnly && ${NBOPEN}.includes("newer")`, 15000);
  await typeIn("newer!");
  await ev("sagebrush.notebook.saved().then(() => 1)");
  const disk = await ev(`JSON.parse(window.__phone.files.get("/phone/nb/doc.ipynb")).cells.map((c) => [c.source].flat().join(""))`);
  check(again && replaced && disk.includes("newer!") && !disk.includes("older"), "Save As over a file whose saves are still under way, another notebook opened meanwhile: the replacement is what stays: " + JSON.stringify({ again, replaced, disk }));

  // the same, the notebook opened meanwhile being one of another folder: what the replacement's Python writes goes to its
  // own folder, never over the other's file of that name
  await ev(`(() => { const p = window.__phone.files; p.set("/phone/other/c.ipynb", p.get("/phone/nb/doc.ipynb")); p.set("/phone/other/out.txt", "keep"); p.delete("/phone/nb/out.txt"); window.__TAURI__.dialog.open = async () => "/phone/other/c.ipynb"; return 1; })()`);
  await ev("window.__hold = true"); await typeIn("slow");
  await menu("new");
  await until(`${title}.value !== "doc" && !${title}.readOnly && !${NBOPEN}.includes("slow")`, 15000);
  await typeIn("open('out.txt', 'w').write('from A')");
  await menu("saveas"); await sleep(300);
  await menu("openfile");
  const between = await until(`${title}.value === "c"`, 15000);
  await ev("window.__letGo()");
  await until(`window.__phone.files.get("/phone/nb/doc.ipynb").includes("from A")`, 15000);
  await ev(`(window.__TAURI__.dialog.open = async () => "/phone/nb/doc.ipynb", 1)`);
  await menu("openfile");
  const back = await until(`${title}.value === "doc" && !${title}.readOnly && ${NBOPEN}.some((t) => t.includes("from A"))`, 15000);
  await allowFiles(send, ev);
  await ev(`(document.querySelector(".cell [data-a=run]").click(), 1)`);
  await until(`window.__phone.files.get("/phone/nb/out.txt") === "from A" || window.__phone.files.get("/phone/other/out.txt") !== "keep"`, 60000);
  const folders = await ev(`["/phone/nb/out.txt", "/phone/other/out.txt"].map((p) => window.__phone.files.get(p) ?? null)`);
  check(between && back && folders.join() === "from A,keep", "after that Save As, Python's files go to the folder of the notebook shown, the other folder's file as it was: " + JSON.stringify({ between, back, folders }));

  // a Save As the disk refuses: said, and the notebook shown goes on being saved where it was
  await menu("new");
  await until(`${title}.value !== "doc" && !${title}.readOnly && !${NBOPEN}.some((t) => t.includes("from A"))`, 15000);
  await typeIn("before");
  const refusal = await ev(`(async () => { const nb = sagebrush.notebook, fs = window.__TAURI__.fs, w = fs.writeTextFile, was = nb.store?.id; said = [], bar = document.querySelector("#status"), seen = new MutationObserver(() => said.push(bar.textContent)); seen.observe(bar, { childList: true, characterData: true, subtree: true }); fs.writeTextFile = async () => { throw new Error("disk full"); }; document.querySelector('[data-f="saveas"]').click(); await new Promise((r) => setTimeout(r, 1000)); fs.writeTextFile = w; return { was, now: nb.store?.id, status: said.join(" | ") }; })()`);
  await typeIn("after");
  const goesOn = await ev(`(async () => { const nb = sagebrush.notebook; await nb.saved(); return { locked: document.querySelector(".cell textarea").readOnly, stored: (await nb.store?.load())?.cells.map((c) => c.code) ?? null }; })()`);
  check(refusal.was && refusal.was === refusal.now && !goesOn.locked && goesOn.stored?.includes("after") && /disk full/.test(refusal.status), "a Save As refused by the disk says so and leaves the notebook as it was, still saved: " + JSON.stringify({ refusal, goesOn }));

  // a notebook kept in the browser has no folder: its Python's files never go to the last disk notebook's
  await typeIn("open('out.txt', 'w').write('from the browser')\nprint('wrote')");
  await allowFiles(send, ev);
  await ev(`(document.querySelector(".cell [data-a=run]").click(), 1)`);
  const ran = await until(`document.querySelector(".cell .out")?.textContent.includes("wrote")`, 60000);
  await sleep(500);
  const beside = await ev(`window.__phone.files.get("/phone/nb/out.txt")`);
  check(ran && beside === "from A", "a browser notebook's Python files don't go to the folder of the disk notebook shown before: " + JSON.stringify({ ran, beside }));

  // a cell still running when another disk notebook is opened: what it writes goes to its own notebook's folder (#22845)
  const openFile = async (path, name) => { await ev(`(window.__TAURI__.dialog.open = async () => ${JSON.stringify(path)}, 1)`); await menu("openfile"); return until(`${title}.value === "${name}" && !${title}.readOnly`, 15000); };
  await openFile("/phone/nb/doc.ipynb", "doc");
  await typeIn("import time\nprint('begun')\ntime.sleep(3)\nopen('late.txt', 'w').write('from A')");
  await ev(`(window.__phone.files.set("/phone/other/late.txt", "keep"), window.__phone.files.delete("/phone/nb/late.txt"), 1)`);
  await allowFiles(send, ev);
  await ev(`(document.querySelector(".cell [data-a=run]").click(), 1)`);
  const begun = await until(`document.querySelector(".cell .out")?.textContent.includes("begun")`, 60000);
  const left = await openFile("/phone/other/c.ipynb", "c");
  const stillKeep = await ev(`window.__phone.files.get("/phone/other/late.txt")`);
  // (its content and not only the file: open() makes it empty first)
  await until(`window.__phone.files.get("/phone/nb/late.txt") === "from A" || window.__phone.files.get("/phone/other/late.txt") !== "keep"`, 15000);
  const late = await ev(`["/phone/nb/late.txt", "/phone/other/late.txt"].map((p) => window.__phone.files.get(p) ?? null)`);
  check(begun && left && stillKeep === "keep" && late.join() === "from A,keep", "a file written by a cell still running after another notebook is opened goes to its own notebook's folder: " + JSON.stringify({ begun, left, late }));

  // a save that failed, the notebook left, the file then written anew by Save As: the old text is never sent over it
  // (#22846), and is kept as a notebook of its own
  await openFile("/phone/nb/doc.ipynb", "doc");
  await ev(`(() => { const fs = window.__TAURI__.fs; window.__write = fs.writeTextFile; fs.writeTextFile = async () => { throw new Error("disk full"); }; return 1; })()`);
  await typeIn("old text");
  await until(`/not saved/.test(document.querySelector("#saved")?.textContent ?? "")`, 5000);
  await ev(`(async () => { document.querySelector('[data-f="new"]').click(); return 1; })()`);
  const gone = await until(`${title}.value !== "doc" && !${title}.readOnly && !${NBOPEN}.some((t) => t.includes("old text"))`, 15000);
  await ev(`(window.__TAURI__.fs.writeTextFile = window.__write, 1)`);
  await typeIn("new text");
  await menu("saveas");
  const over = await until(`${title}.value === "doc" && !${title}.readOnly && ${NBOPEN}.includes("new text")`, 15000);
  await typeIn("new text, and more");
  const said2 = await ev(`sagebrush.notebook.saved().then(() => "saved", (e) => String(e?.message ?? e))`);
  await ev(`sagebrush.notebook.saved().then(() => 1, () => 1)`);
  const now = await ev(`JSON.parse(window.__phone.files.get("/phone/nb/doc.ipynb")).cells.map((c) => [c.source].flat().join(""))`);
  const copies = await ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const g = r.result.transaction("notebooks").objectStore("notebooks").getAll(); g.onsuccess = () => { ok(g.result.filter((n) => n.cells?.some((c) => c.code === "old text")).map((n) => n.name)); r.result.close(); }; }; })`);
  check(gone && over && now.join() === "new text, and more" && copies.length === 1, "an old save that failed is never sent over a newer Save As, and is kept as a copy: " + JSON.stringify({ gone, over, said2, now, copies }));

  // …nor under the file opened again meanwhile, which shows what the file holds
  await ev(`(() => { window.__TAURI__.fs.writeTextFile = async () => { throw new Error("disk full"); }; return 1; })()`);
  await typeIn("lost?");
  await until(`/not saved/.test(document.querySelector("#saved")?.textContent ?? "")`, 5000);
  await menu("new");
  await until(`${title}.value !== "doc" && !${title}.readOnly && !${NBOPEN}.includes("lost?")`, 15000);
  await ev(`(window.__TAURI__.fs.writeTextFile = window.__write, 1)`);
  await openFile("/phone/nb/doc.ipynb", "doc");
  const reread = await ev(NBOPEN);
  await ev(`sagebrush.notebook.saved().then(() => 1, () => 1)`);
  const under = await ev(`JSON.parse(window.__phone.files.get("/phone/nb/doc.ipynb")).cells.map((c) => [c.source].flat().join(""))`);
  const kept2 = await ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const g = r.result.transaction("notebooks").objectStore("notebooks").getAll(); g.onsuccess = () => { ok(g.result.filter((n) => n.cells?.some((c) => c.code === "lost?")).map((n) => n.name)); r.result.close(); }; }; })`);
  check(reread.join() === under.join() && kept2.length === 1, "…nor under the file opened again: the page shows what the file holds, the unsaved text is a copy: " + JSON.stringify({ reread, under, kept2 }));

  // two texts of one file that both failed: the later one is what the file gets, the earlier one a copy; and a file with
  // one failed save, not written since, still gets it
  const failing = async (text) => {
    await ev(`(() => { window.__TAURI__.fs.writeTextFile = async () => { throw new Error("disk full"); }; return 1; })()`);
    await openFile("/phone/nb/doc.ipynb", "doc");
    await typeIn(text);
    await until(`/not saved/.test(document.querySelector("#saved")?.textContent ?? "")`, 5000);
    await menu("new");
    await until(`${title}.value !== "doc" && !${title}.readOnly && !${NBOPEN}.includes(${JSON.stringify(text)})`, 15000);
  };
  const settle = async () => { await ev(`(window.__TAURI__.fs.writeTextFile = window.__write, 1)`); await ev(`sagebrush.notebook.saved().then(() => 1, () => 1)`); return ev(`new Promise((ok) => { const file = JSON.parse(window.__phone.files.get("/phone/nb/doc.ipynb")).cells.map((c) => [c.source].flat().join("")).join(); const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const g = r.result.transaction("notebooks").objectStore("notebooks").getAll(); g.onsuccess = () => { ok({ file, copies: g.result.flatMap((n) => (n.cells ?? []).map((c) => c.code)).filter((c) => /^(one|two|three)$/.test(c)) }); r.result.close(); }; }; })`); };
  await failing("one"); await failing("two");
  const both = await settle();
  check(both.file === "two" && both.copies.join() === "one", "two failed texts of one file: the later one is written, the earlier one kept as a copy by the time saved() resolves: " + JSON.stringify(both));
  await failing("three");
  const once = await settle();
  check(once.file === "three" && !once.copies.includes("three"), "a file with one failed save, not written since, still gets it: " + JSON.stringify(once));

  // a failed save of the file shown, then Save As onto that same file: written, and no copy left behind; and one failed,
  // retried while the file is being opened again: a copy, never written under the page reading it
  const allCopies = () => ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const g = r.result.transaction("notebooks").objectStore("notebooks").getAll(); g.onsuccess = () => { ok(g.result.flatMap((n) => (n.cells ?? []).map((c) => c.code)).filter((c) => /^(four|five|six|seven|eight|ten|n[0-3])$/.test(c)).join()); r.result.close(); }; }; })`);
  await ev(`(() => { window.__TAURI__.fs.writeTextFile = async () => { throw new Error("disk full"); }; return 1; })()`);
  await openFile("/phone/nb/doc.ipynb", "doc");
  await typeIn("four");
  await until(`/not saved/.test(document.querySelector("#saved")?.textContent ?? "")`, 5000);
  // (the disk has room again only once Save As itself writes, the cells locked: the failed save isn't sent again before)
  await ev(`(window.__TAURI__.fs.writeTextFile = async (p, t) => { if (!document.querySelector(".cell textarea")?.readOnly) throw new Error("disk full"); return window.__write(p, t); }, 1)`);
  await menu("saveas");
  await until(`window.__phone.files.get("/phone/nb/doc.ipynb").includes("four") && !${title}.readOnly`, 15000);
  await menu("new");
  await until(`${title}.value !== "doc" && !${title}.readOnly`, 15000);
  await settle();
  const same = { file: (await settle()).file, copies: await allCopies() };
  check(same.file === "four" && same.copies === "", "a failed save of the file shown, then Save As onto it: written, no copy of it: " + JSON.stringify(same));
  await failing("five");
  await ev(`(() => { const fs = window.__TAURI__.fs; fs.writeTextFile = window.__write; const read = fs.readTextFile; fs.readTextFile = async (p) => { const t = await read(p); window.__reading = true; await new Promise((ok) => (window.__reads ??= []).push(ok)); return t; }; window.__letRead = () => { fs.readTextFile = read; window.__reads.splice(0).forEach((ok) => ok()); }; return 1; })()`);
  await ev(`(window.__TAURI__.dialog.open = async () => "/phone/nb/doc.ipynb", 1)`);
  await menu("openfile");
  await until(`window.__reading === true`, 15000);
  await ev(`(window.__resend = sagebrush.notebook.saved().then(() => 1, () => 1), 1)`);
  await new Promise((r) => setTimeout(r, 300));
  await ev(`(window.__letRead(), window.__resend)`);
  const readShown = await until(`${title}.value === "doc" && !${title}.readOnly && !document.querySelector(".cell textarea").readOnly && ${NBOPEN}.join() === "four"`, 15000);
  const reading = { shown: readShown, file: (await settle()).file, copies: await allCopies() };
  check(reading.shown && reading.file === "four" && reading.copies === "five", "a failed save retried while its file is being opened again: kept as a copy, the file as the page read it: " + JSON.stringify(reading));

  // a failed save, its file then written by Save As from another notebook and left too: neither is shown, the newer stays
  await failing("six");
  await ev(`(window.__TAURI__.fs.writeTextFile = window.__write, 1)`);
  await typeIn("seven");
  await menu("saveas");
  await until(`${title}.value === "doc" && !${title}.readOnly`, 15000);
  await menu("new");
  await until(`${title}.value !== "doc" && !${title}.readOnly`, 15000);
  const neither = { file: (await settle()).file, copies: await allCopies() };
  check(neither.file === "seven" && neither.copies.split(",").includes("six"), "a failed save whose file was replaced by Save As, neither shown any more: the newer stays, the older is a copy: " + JSON.stringify(neither));

  // …replaced by another program, or put back as it was by a later showing: not written over either
  await failing("eight");
  await ev(`(() => { const p = window.__phone.files, k = "/phone/nb/doc.ipynb"; window.__TAURI__.fs.writeTextFile = window.__write; p.set(k, p.get(k).replace("seven", "nine")); return 1; })()`);
  const outside = { file: (await settle()).file, copies: await allCopies() };
  check(outside.file === "nine" && outside.copies.split(",").includes("eight"), "a failed save whose file another program replaced: its text stays, the unsaved one is a copy: " + JSON.stringify(outside));
  await failing("ten");
  await ev(`(window.__TAURI__.fs.writeTextFile = window.__write, 1)`);
  await openFile("/phone/nb/doc.ipynb", "doc");
  for (const t of ["other", "nine"]) { await typeIn(t); await until(`window.__phone.files.get("/phone/nb/doc.ipynb").includes('"${t}"')`, 5000); }
  await menu("new");
  await until(`${title}.value !== "doc" && !${title}.readOnly`, 15000);
  const undone = { file: (await settle()).file, copies: await allCopies() };
  check(undone.file === "nine" && undone.copies.split(",").includes("ten"), "a failed save whose file was changed since and changed back: it stays so: " + JSON.stringify(undone));

  // Save As onto the file shown after failed saves of it: answered, said, and none left counted against opening another
  await openFile("/phone/nb/doc.ipynb", "doc");
  const counts = [];
  for (let i = 0; i < 4; i++) {
    await ev(`(window.__TAURI__.fs.writeTextFile = async () => { throw new Error("disk full"); }, 1)`);
    await typeIn("n" + i);
    await until(`/not saved/.test(document.querySelector("#saved")?.textContent ?? "")`, 5000);
    await sleep(1200); // (the notebook's own next try, failed too)
    await ev(`(window.__TAURI__.fs.writeTextFile = window.__write, 1)`);
    await menu("saveas");
    await until(`window.__phone.files.get("/phone/nb/doc.ipynb").includes("n${i}") && !${title}.readOnly`, 15000);
    await ev(`sagebrush.notebook.saved().then(() => 1, () => 1)`);
    counts.push(await ev(`[sagebrush.notebook.leftOutstanding, document.querySelector("#saved").textContent]`));
  }
  const needless = (await allCopies()).split(",").filter((c) => /^n/.test(c));
  check(counts.every(([n, t]) => n === 0 && !/not saved/.test(t)) && !needless.length, "Save As onto the file shown after its saves failed: nothing left counted or said unsaved, no copy of it: " + JSON.stringify({ counts, needless }));

  // a file slow to read: the last notebook, still on screen, can't be typed in (nothing would keep it)
  await menu("new");
  await until(`${title}.value !== "doc" && !${title}.readOnly`, 15000);
  await ev(`(() => { const fs = window.__TAURI__.fs, read = fs.readTextFile; window.__reading = false; fs.readTextFile = async (p) => { window.__reading = true; await new Promise((ok) => (window.__letRead = ok)); fs.readTextFile = read; return read(p); }; return 1; })()`);
  await menu("openfile");
  await until(`window.__reading === true`, 15000);
  const held0 = await ev(`window.__phone.files.get("/phone/nb/doc.ipynb")`);
  await menu("saveas"); await sleep(300); // (nor saved over it: refused, and said)
  const meanwhile = await ev(`document.querySelector(".cell textarea").readOnly && /being opened/.test(document.querySelector("#status").textContent)`);
  await ev(`(window.__letRead(), 1)`);
  const then = await until(`${title}.value === "doc" && !${title}.readOnly && !document.querySelector(".cell textarea").readOnly`, 15000);
  const same0 = held0 === (await ev(`window.__phone.files.get("/phone/nb/doc.ipynb")`));
  check(meanwhile && then && same0, "while a file is read, the notebook left can't be typed in or saved as it; the one read can: " + JSON.stringify({ meanwhile, then, same0 }));

  // a write that fails part way, then the edit undone: the file is written again, never taken as already saved
  await typeIn("whole"); await until(`window.__phone.files.get("/phone/nb/doc.ipynb").includes('"whole"')`, 5000);
  await ev(`(window.__TAURI__.fs.writeTextFile = async (p, t) => { window.__phone.files.set(p, t.slice(0, 40)); throw new Error("disk full"); }, 1)`);
  await typeIn("more");
  await until(`/not saved/.test(document.querySelector("#saved")?.textContent ?? "")`, 5000);
  await ev(`(window.__TAURI__.fs.writeTextFile = window.__write, 1)`);
  await typeIn("whole");
  await ev(`sagebrush.notebook.saved().then(() => 1, () => 1)`);
  const partial = await ev(`window.__phone.files.get("/phone/nb/doc.ipynb")`);
  check(partial.includes('"whole"'), "a write that failed part way, its edit undone: the file is whole again: " + JSON.stringify(partial.slice(0, 60)));

  // a notebook kept in the browser, saved as a file while its cell runs: what the cell then writes goes beside that file
  await menu("new");
  await until(`${title}.value !== "doc" && !${title}.readOnly`, 15000);
  await typeIn("import time\nprint('begun')\ntime.sleep(3)\nopen('mid.txt', 'w').write('mid')");
  await allowFiles(send, ev);
  await ev(`(document.querySelector(".cell [data-a=run]").click(), 1)`);
  await until(`document.querySelector(".cell .out")?.textContent.includes("begun")`, 60000);
  await menu("saveas");
  const mid = await until(`window.__phone.files.get("/phone/nb/mid.txt") === "mid"`, 15000);
  check(mid, "a browser notebook saved as a file while its cell runs: the cell's file goes beside it");
  // …the notebook kept in the browser shown again before the write: still beside the file; run again after, in the browser
  await menu("new");
  await until(`${title}.value !== "doc" && !${title}.readOnly`, 15000);
  await typeIn("import time\nprint('begun')\ntime.sleep(3)\nopen('mid2.txt', 'w').write('mid')");
  const orig = await ev(`sagebrush.notebook.saved().then(() => sagebrush.notebook.store.id)`);
  await allowFiles(send, ev);
  await ev(`(document.querySelector(".cell [data-a=run]").click(), 1)`);
  await until(`document.querySelector(".cell .out")?.textContent.includes("begun")`, 60000);
  await menu("saveas");
  await until(`${title}.value === "doc" && !${title}.readOnly`, 15000);
  // (opened again, the page moves its interpreter's permissions on, and a cell still running is refused its writes, which
  // it says; held still here: this checks the folder)
  await ev(`(window.__k = sagebrush.kernels.get(${JSON.stringify(orig)}).kernel, window.__policy = window.__k.setPolicy, window.__k.setPolicy = () => {}, 1)`);
  await ev(`(void sagebrush.open(${JSON.stringify(orig)}), 1)`);
  const backTo = await until(`sagebrush.notebook.store?.id === ${JSON.stringify(orig)}`, 15000);
  const mid2 = await until(`window.__phone.files.get("/phone/nb/mid2.txt") === "mid"`, 15000);
  await sleep(500);
  await ev(`(window.__k.setPolicy = window.__policy, 1)`);
  await ev(`(window.__phone.files.delete("/phone/nb/mid2.txt"), document.querySelector(".cell [data-a=run]").click(), 1)`);
  await until(`!document.querySelector(".cell.running, .cell.queued")`, 15000);
  await sleep(500);
  const after2 = await ev(`window.__phone.files.has("/phone/nb/mid2.txt")`);
  check(backTo && mid2 && !after2, "…that notebook shown again before the write: still beside the file; run again there, in the browser only: " + JSON.stringify({ backTo, mid2, after2 }));

  // …and what it writes while the disk is still slow to take the notebook itself
  await menu("new");
  await until(`![${JSON.stringify(orig)}, undefined].includes(sagebrush.notebook.store?.id) && !${title}.readOnly`, 15000);
  const slow = await ev(`sagebrush.notebook.store.id`);
  await typeIn("import time\nprint('begun')\ntime.sleep(1)\nopen('midhold.txt', 'w').write('mid')");
  await allowFiles(send, ev);
  await ev(`(document.querySelector(".cell [data-a=run]").click(), 1)`);
  await until(`document.querySelector(".cell .out")?.textContent.includes("begun")`, 60000);
  await ev("window.__hold = true");
  await menu("saveas");
  const idle = `!sagebrush.kernels.get(${JSON.stringify(slow)}).kernel.pending.size`;
  const wrote = await until(idle, 10000);
  await sleep(300);
  const early = await ev(`window.__phone.files.has("/phone/nb/midhold.txt")`), stillHeld = await ev("window.__held.length > 0");
  await ev("window.__letGo()");
  const midhold = await until(`window.__phone.files.get("/phone/nb/midhold.txt") === "mid"`, 10000);
  await until(`${title}.value === "doc" && !${title}.readOnly`, 15000);
  check(wrote && !early && stillHeld && midhold, "a browser notebook's cell that writes while its Save As waits for the disk: its file goes beside the new one once that is written: " + JSON.stringify({ wrote, early, stillHeld, midhold }));
  await ev(`(void sagebrush.open(${JSON.stringify(slow)}), 1)`);
  await until(`sagebrush.notebook.store?.id === ${JSON.stringify(slow)}`, 15000);

  // …and with a cell still queued when the notebook is left (it never runs): the folder isn't kept for later runs
  await menu("new");
  await until(`![${JSON.stringify(slow)}, undefined].includes(sagebrush.notebook.store?.id) && !${title}.readOnly`, 15000);
  await typeIn("import time\nprint('begun')\ntime.sleep(2)\nx = 1");
  await ev(`(sagebrush.notebook.addCell("y = x\\nopen('late3.txt', 'w').write('mid')"), 1)`);
  const queued = await ev(`sagebrush.notebook.saved().then(() => sagebrush.notebook.store.id)`);
  await allowFiles(send, ev);
  await ev(`(void sagebrush.notebook.runAll(), 1)`);
  await until(`document.querySelector(".cell .out")?.textContent.includes("begun")`, 60000);
  await menu("saveas");
  await until(`${title}.value === "doc" && !${title}.readOnly`, 15000);
  await sleep(2500);
  await ev(`(void sagebrush.open(${JSON.stringify(queued)}), 1)`);
  await until(`sagebrush.notebook.store?.id === ${JSON.stringify(queued)}`, 15000);
  await ev(`(window.__phone.files.delete("/phone/nb/late3.txt"), sagebrush.notebook.runAll().then(() => 1))`);
  await sleep(500);
  const kept3 = await ev(`[window.__phone.files.has("/phone/nb/late3.txt"), [...document.querySelectorAll(".cell .out")].map((o) => o.textContent).join("|")]`);
  check(!kept3[0] && !/Error/.test(kept3[1]), "…with a cell still queued as it was left: run again later, its files stay in the browser: " + JSON.stringify(kept3));

  // …the notebook kept in the browser opened again while its Save As waits, and a cell run there: in the browser only
  const fresh = async () => { const was = await ev("sagebrush.notebook.store?.id ?? null"); await menu("new"); await until(`(sagebrush.notebook.store?.id ?? null) !== ${JSON.stringify(was)} && !${title}.readOnly && !document.querySelector(".cell textarea").readOnly`, 15000); return ev("sagebrush.notebook.store.id"); };
  const runCell = async (text, id) => { await typeIn(text); await allowFiles(send, ev); await ev(`(document.querySelector(".cell [data-a=run]").click(), 1)`); await sleep(300); await until(`!sagebrush.kernels.get(${JSON.stringify(id)}).kernel.pending.size`, 60000); await sleep(300); };
  const has = (name) => ev(`window.__phone.files.has("/phone/nb/${name}")`);
  const again4 = await fresh();
  await runCell("1", again4);
  await ev(`sagebrush.notebook.saved().then(() => 1)`);
  await ev("window.__hold = true");
  await menu("saveas"); await sleep(300);
  await ev(`(void sagebrush.open(${JSON.stringify(again4)}), 1)`);
  await until(`sagebrush.notebook.store?.id === ${JSON.stringify(again4)} && !${title}.readOnly`, 15000);
  await runCell("open('fresh.txt', 'w').write('x')\nprint('ran')", again4);
  const ran4 = await ev(`document.querySelector(".cell .out")?.textContent.includes("ran")`);
  await ev("window.__letGo()"); await sleep(500);
  const fresh4 = await has("fresh.txt");
  check(ran4 && !fresh4, "a notebook opened again while its Save As waits, a cell run there: its files stay in the browser: " + JSON.stringify({ ran4, fresh4 }));

  // …the Save As refused by the disk: what a cell wrote meanwhile stays with the notebook, nothing beside a file not written
  const refused5 = await fresh();
  await runCell("1", refused5);
  await ev(`(() => { const fs = window.__TAURI__.fs, w = fs.writeTextFile; fs.writeTextFile = async () => { await new Promise((ok) => (window.__refuse = ok)); fs.writeTextFile = w; throw new Error("disk full"); }; return 1; })()`);
  await typeIn("import time\nprint('begun')\ntime.sleep(2)\nopen('refused.txt', 'w').write('x')");
  await allowFiles(send, ev);
  await ev(`(document.querySelector(".cell [data-a=run]").click(), 1)`);
  await until(`document.querySelector(".cell .out")?.textContent.includes("begun")`, 60000);
  await menu("saveas");
  await until("!!window.__refuse", 15000);
  await until(`!sagebrush.kernels.get(${JSON.stringify(refused5)}).kernel.pending.size`, 15000);
  await ev("(window.__refuse(), 1)"); await sleep(500);
  const after5 = { file: await has("refused.txt"), said: await ev(`document.querySelector("#status").textContent`), stays: await ev(`sagebrush.notebook.store.id === ${JSON.stringify(refused5)} && !${title}.readOnly`) };
  check(!after5.file && /not saved: .*disk full/.test(after5.said) && after5.stays, "a Save As the disk refuses: a cell's file written meanwhile stays in the browser with the notebook: " + JSON.stringify(after5));

  // two Save As in a row, both waiting for the disk, the first answered first: the last one asked for is opened and typed into
  await fresh();
  await typeIn("both");
  await ev(`(() => { const fs = window.__TAURI__.fs, w = fs.writeTextFile; fs.writeTextFile = async (p, t) => { const n = /\\/(one|two)\\.ipynb$/.exec(p)?.[1]; if (n && !window["__" + n]) await new Promise((ok) => (window["__" + n] = ok)); return w(p, t); };
    const names = ["/phone/nb/one.ipynb", "/phone/nb/two.ipynb"]; window.__TAURI__.dialog.save = async () => names.shift(); return 1; })()`);
  await menu("saveas"); await until("!!window.__one", 15000);
  await menu("saveas"); await until("!!window.__two", 15000);
  await ev("(window.__one(), 1)"); await until(`window.__phone.files.has("/phone/nb/one.ipynb")`, 15000); await sleep(700);
  await ev("(window.__two(), 1)");
  const two = await until(`${title}.value === "two" && !${title}.readOnly`, 15000);
  await typeIn("later");
  await ev(`sagebrush.notebook.saved().then(() => 1)`);
  const text6 = (name) => ev(`JSON.parse(window.__phone.files.get("/phone/nb/${name}")).cells.map((c) => [c.source].flat().join("")).join()`);
  const last6 = { two, shown: await ev(`${title}.value`), one: await text6("one.ipynb"), twoHas: await text6("two.ipynb") };
  check(two && last6.shown === "two" && last6.one === "both" && last6.twoHas === "later", "two Save As in a row, the first answered first: the last is opened, and later typing goes to it: " + JSON.stringify(last6));

  // Save As over the file shown, which fails part way: never said saved while the file is cut short
  await ev(`(() => { const fs = window.__TAURI__.fs, w = fs.writeTextFile; let n = 0; window.__TAURI__.dialog.save = async () => "/phone/nb/two.ipynb";
    fs.writeTextFile = async (p, t) => { if (n++) return w(p, t); window.__phone.files.set(p, t.slice(0, 40)); window.__cut = true; throw new Error("disk full"); }; return 1; })()`);
  await menu("saveas"); await until("!!window.__cut", 15000);
  const said7 = await ev(`sagebrush.notebook.saved().then(() => "saved", (e) => String(e.message))`);
  const whole7 = await ev(`window.__phone.files.get("/phone/nb/two.ipynb")`);
  check(said7 === "saved" && whole7.includes('"later"'), "a Save As over the file shown that fails part way: saved() writes it whole again: " + JSON.stringify({ said7, whole7: whole7.slice(0, 60) }));
  // …the disk still full: saved() says so
  await ev(`(() => { const fs = window.__TAURI__.fs; window.__w8 = fs.writeTextFile; window.__cut = false; fs.writeTextFile = async (p, t) => { window.__phone.files.set(p, t.slice(0, 40)); window.__cut = true; throw new Error("disk full"); }; return 1; })()`);
  await menu("saveas"); await until("!!window.__cut", 15000);
  const said8 = await ev(`sagebrush.notebook.saved().then(() => "saved", (e) => String(e.message))`);
  // …and the notebook left meanwhile, with nothing else to save: it still counts, and is written once there is room
  await fresh();
  await ev(`(window.__TAURI__.fs.writeTextFile = window.__w8, 1)`);
  const said9 = await ev(`sagebrush.notebook.saved().then(() => "saved", (e) => String(e.message))`);
  const whole9 = await ev(`window.__phone.files.get("/phone/nb/two.ipynb")`);
  check(/disk full/.test(said8) && said9 === "saved" && whole9.includes('"later"'), "…the disk still full: saved() rejects; left, then room again: written whole: " + JSON.stringify({ said8, said9, whole9: whole9.slice(0, 60) }));
  // …left while that Save As waits, its failure coming only then
  await ev(`(void window.__TAURI__.event, window.__TAURI__.dialog.open = async () => "/phone/nb/two.ipynb", 1)`);
  await menu("openfile"); await until(`${title}.value === "two" && !${title}.readOnly`, 15000);
  await ev(`(() => { const fs = window.__TAURI__.fs, w = fs.writeTextFile; window.__cut = null; fs.writeTextFile = async (p, t) => { await new Promise((ok) => (window.__cut = ok)); fs.writeTextFile = w; window.__phone.files.set(p, t.slice(0, 40)); throw new Error("disk full"); }; return 1; })()`);
  await menu("saveas"); await until("!!window.__cut", 15000);
  await fresh();
  await ev("(window.__cut(), 1)"); await sleep(300);
  const said10 = await ev(`sagebrush.notebook.saved().then(() => "saved", (e) => String(e.message))`);
  const whole10 = await ev(`window.__phone.files.get("/phone/nb/two.ipynb")`);
  check(said10 === "saved" && whole10.includes('"later"'), "…the notebook left before the Save As over it fails: written whole again: " + JSON.stringify({ said10, whole10: whole10.slice(0, 60) }));

  // …and another notebook saved as that file while it waits: the later Save As is what stays, the earlier text a copy
  await menu("openfile"); await until(`${title}.value === "two" && !${title}.readOnly`, 15000);
  await typeIn("ours"); await ev(`sagebrush.notebook.saved().then(() => 1)`);
  await ev(`(() => { const fs = window.__TAURI__.fs, w = fs.writeTextFile; window.__cut = null; fs.writeTextFile = async (p, t) => { await new Promise((ok) => (window.__cut = ok)); fs.writeTextFile = w; window.__phone.files.set(p, t.slice(0, 40)); throw new Error("disk full"); }; return 1; })()`);
  await menu("saveas"); await until("!!window.__cut", 15000);
  await fresh(); await typeIn("theirs"); await menu("saveas"); await sleep(300);
  await ev("(window.__cut(), 1)");
  const opened10 = await until(`${title}.value === "two" && !${title}.readOnly && ${NBOPEN}.join() === "theirs"`, 15000);
  await ev(`sagebrush.notebook.saved().then(() => 1, () => 1)`);
  const later10 = { opened10, file: await text6("two.ipynb"), copy: await ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const g = r.result.transaction("notebooks").objectStore("notebooks").getAll(); g.onsuccess = () => { ok(g.result.some((n) => n.cells?.some((c) => c.code === "ours"))); r.result.close(); }; }; })`) };
  check(opened10 && later10.file === "theirs" && later10.copy, "…another notebook saved as that file meanwhile: its text stays, the other's is a copy: " + JSON.stringify(later10));

  // a failed save sent again, a cell writing the same file while its check reads it: the cell's text is what stays
  await ev(`(window.__kept = (code) => new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const g = r.result.transaction("notebooks").objectStore("notebooks").getAll(); g.onsuccess = () => { ok(g.result.filter((n) => n.cells?.some((c) => c.code === code)).length); r.result.close(); }; }; }), 1)`);
  const kept4 = (code) => ev(`window.__kept(${JSON.stringify(code)})`);
  const cell11 = await fresh();
  await runCell("1", cell11);
  await menu("saveas"); // (over two.ipynb: a file notebook whose cells write in /phone/nb)
  await until(`${title}.value === "two" && !${title}.readOnly`, 15000);
  await runCell("import time\nprint('begun')", "file:/phone/nb/two.ipynb");
  await ev(`(window.__TAURI__.dialog.save = async () => "/phone/nb/three.ipynb", 1)`);
  await fresh(); await typeIn("three"); await menu("saveas"); await until(`${title}.value === "three" && !${title}.readOnly`, 15000);
  await ev(`(() => { const fs = window.__TAURI__.fs; window.__w11 = fs.writeTextFile; fs.writeTextFile = async () => { throw new Error("disk full"); }; return 1; })()`);
  await typeIn("three, unsaved");
  await until(`/not saved/.test(document.querySelector("#saved")?.textContent ?? "")`, 5000);
  await menu("openfile"); await until(`${title}.value === "two" && !${title}.readOnly`, 15000);
  await ev(`(() => { const fs = window.__TAURI__.fs, read = fs.readTextFile; fs.writeTextFile = window.__w11; window.__check = null; fs.readTextFile = async (p) => { const t = await read(p); if (p.endsWith("/three.ipynb")) { await new Promise((ok) => (window.__check = ok)); fs.readTextFile = read; } return t; }; return 1; })()`);
  await ev(`(window.__saved11 = sagebrush.notebook.saved().then(() => "saved", (e) => String(e.message)), 1)`);
  await until("!!window.__check", 15000);
  await runCell("open('three.ipynb', 'w').write('the cell\\'s')", "file:/phone/nb/two.ipynb");
  await ev("(window.__check(), 1)");
  await ev("window.__saved11"); await sleep(500);
  const text11 = await ev(`window.__phone.files.get("/phone/nb/three.ipynb")`);
  const copy11 = await kept4("three, unsaved");
  check(text11 === "the cell's" && copy11 === 1, "a failed save sent again, a cell writing that file between its check and its write: the cell's text stays, the unsaved one is a copy: " + JSON.stringify([text11.slice(0, 80), copy11]));

  // What becomes of a file and of a notebook's text once a write of it failed, by whether the notebook is still shown, what
  // the file holds by then, and whether the next write succeeds
  const FILE = "/phone/nb/four.ipynb";
  const fsSet = (js) => ev(`(() => { const fs = window.__TAURI__.fs; ${js}; return 1; })()`);
  const works = () => fsSet("fs.writeTextFile = window.__w11; fs.readTextFile = window.__r12");
  await ev("(window.__r12 = window.__TAURI__.fs.readTextFile, 1)");
  const savedSays = () => ev(`sagebrush.notebook.saved().then(() => "saved", (e) => String(e.message))`);
  const onDisk = () => ev(`(() => { const t = window.__phone.files.get(${JSON.stringify(FILE)}); try { return JSON.parse(t).cells.map((c) => [c.source].flat().join("")).join(); } catch { return "text: " + t; } })()`);
  // (four.ipynb shown, holding "base"; its write of `text` then failed)
  const begin = async (text) => {
    await works();
    await fresh(); await typeIn("base");
    await ev(`(window.__TAURI__.dialog.save = async () => ${JSON.stringify(FILE)}, 1)`);
    await menu("saveas"); await until(`${title}.value === "four" && !${title}.readOnly && ${NBOPEN}.join() === "base"`, 15000);
    await fsSet(`fs.writeTextFile = async () => { throw new Error("disk full"); }`);
    await typeIn(text);
    await until(`/not saved/.test(document.querySelector("#saved")?.textContent ?? "")`, 5000);
  };
  const rows = [];
  const row = async (what, text, want) => { const got = { said: await savedSays(), disk: await onDisk(), copies: await kept4(text) }; rows.push(what); check(got.said.replace(/.*(disk full|can't be read).*/, "$1") === want.said && got.disk === want.disk && got.copies === want.copies, `after a failed write, ${what}: ` + JSON.stringify(got)); };
  await begin("r1"); await works();
  await row("shown, the file unchanged, room again: written", "r1", { said: "saved", disk: "r1", copies: 0 });
  await begin("r2");
  await row("shown, the disk still full: said, nothing taken as saved", "r2", { said: "disk full", disk: "base", copies: 0 });
  await begin("r3"); await fsSet(`fs.writeTextFile = window.__w11; window.__phone.files.set(${JSON.stringify(FILE)}, "newer")`);
  await row("shown, the file changed since: the newer text stays, this one is a copy", "r3", { said: "saved", disk: "text: newer", copies: 1 });
  await typeIn("r3, more");
  await row("…typed into further: still not over the newer text, the same copy follows", "r3, more", { said: "saved", disk: "text: newer", copies: 1 });
  check(await kept4("r3") === 0 && /changed by something else/.test(await ev(`document.querySelector("#saved").textContent`)), "…one copy, and the page says it isn't saved there: " + JSON.stringify(await ev(`document.querySelector("#saved").textContent + " / " + document.querySelector("#status").textContent`)));
  await begin("r4"); await fsSet(`fs.writeTextFile = window.__w11; fs.readTextFile = async () => { throw new Error("no such device"); }`);
  await row("shown, the file unreadable: left as it is, said", "r4", { said: "can't be read", disk: "base", copies: 0 });
  await works();
  await row("…readable again, nothing typed: written", "r4", { said: "saved", disk: "r4", copies: 0 });
  await begin("r4é"); await fsSet(`fs.writeTextFile = async (p, t) => { window.__phone.files.set(p, t.slice(0, t.indexOf("é")) + "\uFFFD"); throw new Error("disk full"); }`);
  await typeIn("r4éé"); await savedSays(); await works();
  await row("shown, its write cut inside a character, room again: written whole", "r4éé", { said: "saved", disk: "r4éé", copies: 0 });
  // (its text refused, its copy too; then the file is as it was: saved, and nothing of the earlier text kept or said)
  await begin("r4b"); await fsSet(`fs.writeTextFile = window.__w11; window.__base = window.__phone.files.get(${JSON.stringify(FILE)}); window.__phone.files.set(${JSON.stringify(FILE)}, "newer"); window.__keep = sagebrush.notebook.onDetachedConflict(async () => { throw new Error("browser storage full"); })`);
  const unkept4 = await savedSays();
  await fsSet(`window.__phone.files.set(${JSON.stringify(FILE)}, window.__base)`);
  await typeIn("r4c"); const said4 = await savedSays();
  await ev("(sagebrush.notebook.onDetachedConflict(window.__keep), 1)");
  await row("shown, the file changed and changed back, a copy refused between: written", "r4b", { said: "saved", disk: "r4c", copies: 0 });
  check(unkept4 === "browser storage full" && said4 === "saved", "…saved() rejects while the text is nowhere, not after: " + JSON.stringify({ unkept4, said4 }));
  await begin("r4d"); await fsSet(`fs.writeTextFile = window.__w11; window.__base = window.__phone.files.get(${JSON.stringify(FILE)}); window.__phone.files.set(${JSON.stringify(FILE)}, "newer")`);
  await savedSays(); await fsSet(`window.__phone.files.set(${JSON.stringify(FILE)}, window.__base)`);
  await row("shown, the file changed and changed back, nothing typed: written", "r4d", { said: "saved", disk: "r4d", copies: 1 });
  await begin("r4e"); await fsSet(`fs.writeTextFile = window.__w11; window.__phone.files.delete(${JSON.stringify(FILE)})`);
  await row("shown, the file deleted since: written anew", "r4e", { said: "saved", disk: "r4e", copies: 0 });
  await begin("r4f"); await fsSet(`fs.writeTextFile = window.__w11; window.__phone.files.set(${JSON.stringify(FILE)}, "newer"); window.__keep = sagebrush.notebook.onDetachedConflict(async () => { throw new Error("browser storage full"); })`);
  const unkept6 = await savedSays();
  await menu("saveas"); await until(`window.__phone.files.get(${JSON.stringify(FILE)}).includes("r4f") && !document.querySelector(".cell textarea").readOnly`, 15000);
  const said6 = await savedSays();
  await ev("(sagebrush.notebook.onDetachedConflict(window.__keep), 1)");
  check(unkept6 === "browser storage full" && said6 === "saved" && await onDisk() === "r4f" && await kept4("r4f") === 0, "…Save As over a file changed since, a copy refused before: written, nothing left unsaved: " + JSON.stringify({ unkept6, said6 }));
  await begin("r5"); await fresh(); await works();
  await row("left, the file unchanged, room again: written", "r5", { said: "saved", disk: "r5", copies: 0 });
  await begin("r6"); await fresh();
  await row("left, the disk still full: a copy", "r6", { said: "saved", disk: "base", copies: 1 });
  await begin("r7"); await fresh(); await fsSet(`fs.writeTextFile = window.__w11; window.__phone.files.set(${JSON.stringify(FILE)}, "newer")`);
  await row("left, the file changed since: the newer text stays, this one is a copy", "r7", { said: "saved", disk: "text: newer", copies: 1 });
  await begin("r8"); await fresh(); await fsSet(`fs.writeTextFile = window.__w11; fs.readTextFile = async () => { throw new Error("no such device"); }`);
  await row("left, the file unreadable: left as it is, a copy", "r8", { said: "saved", disk: "base", copies: 1 });
  await works();

  // the same of a Save As over the file shown that fails, a cell of another notebook having written that file meanwhile
  const cut = (then) => fsSet(`window.__cut = null; fs.writeTextFile = async (p, t) => { await new Promise((ok) => (window.__cut = ok)); fs.writeTextFile = window.__w11; window.__phone.files.set(p, t.slice(0, 40)); ${then}; throw new Error("disk full"); }`);
  for (const left of [false, true]) {
    const text = left ? "s2" : "s1";
    await begin("x"); await works(); await typeIn(text); await savedSays();
    await ev(`(window.__TAURI__.dialog.open = async () => "/phone/nb/two.ipynb", 1)`);
    await menu("openfile"); await until(`${title}.value === "two" && !${title}.readOnly`, 15000);
    await typeIn("import time\nprint('begun')\ntime.sleep(3)\nopen('four.ipynb', 'w').write('cell')");
    await allowFiles(send, ev);
    await ev(`(document.querySelector(".cell [data-a=run]").click(), 1)`);
    await until(`document.querySelector(".cell .out")?.textContent.includes("begun")`, 60000);
    await ev(`(window.__TAURI__.dialog.open = async () => ${JSON.stringify(FILE)}, 1)`);
    await menu("openfile"); await until(`${title}.value === "four" && !${title}.readOnly`, 15000);
    await cut("");
    await menu("saveas"); await until("!!window.__cut", 15000);
    if (left) await fresh();
    await until(`!sagebrush.kernels.get("file:/phone/nb/two.ipynb").kernel.pending.size`, 15000); await sleep(300);
    await ev("(window.__cut(), 1)"); await sleep(300);
    await row(`by a Save As over it, ${left ? "left" : "shown"}, a cell having written the file meanwhile: the cell's text stays, this one is a copy`, text, { said: "saved", disk: "text: cell", copies: 1 });
  }
  // a cell still running when Save As over the file shown is asked for, after a write that failed: what it then prints is
  // this page's own, never refused as another's
  await begin("import time\nprint('begun')\ntime.sleep(3)\nprint('late out')");
  await ev(`(document.querySelector(".cell [data-a=run]").click(), 1)`);
  await until(`document.querySelector(".cell .out")?.textContent.includes("begun")`, 60000); await savedSays();
  await fsSet(`window.__cut = null; fs.writeTextFile = async (p, t) => { await new Promise((ok) => (window.__cut = ok)); fs.writeTextFile = window.__w11; return window.__w11(p, t); }`);
  await menu("saveas"); await until("!!window.__cut", 15000);
  await until(`document.querySelector(".cell .out")?.textContent.includes("late out")`, 15000); await sleep(800);
  await ev("(window.__cut(), 1)"); await until(`!document.querySelector(".cell textarea").readOnly`, 15000);
  const out14 = { said: await savedSays(), file: (await ev(`window.__phone.files.get(${JSON.stringify(FILE)})`)).includes('"late out'), copies: await kept4("import time\nprint('begun')\ntime.sleep(3)\nprint('late out')") };
  check(out14.said === "saved" && out14.file && out14.copies === 0, "Save As over the file shown while its cell runs, a write having failed before: the cell's last output is in the file, no copy: " + JSON.stringify(out14));

  // saved() asked for again while a refused save's copy is being kept, and that copy then refused by the browser: neither
  // call says it is saved
  await begin("again"); await fresh();
  await fsSet(`fs.writeTextFile = window.__w11; window.__phone.files.set(${JSON.stringify(FILE)}, "newer")`);
  await ev(`(() => { window.__copying = null; const nb = sagebrush.notebook; window.__keep = nb.onDetachedConflict(async () => { await new Promise((ok) => (window.__copying = ok)); throw new Error("browser storage full"); });
    window.__says = []; window.__ask = () => void nb.saved().then(() => window.__says.push("saved"), (e) => window.__says.push(String(e.message))); window.__ask(); return 1; })()`);
  await until("!!window.__copying", 15000);
  await typeIn("in the other"); await ev("(window.__ask(), 1)"); await sleep(700);
  const early13 = await ev("window.__says.length");
  await ev(`(async () => { for (let i = 0; i < 200 && window.__says.length < 2; i++) { window.__copying?.(); window.__copying = null; await new Promise((ok) => setTimeout(ok, 20)); } return 1; })()`);
  const says13 = await ev("window.__says"), left13 = await ev("sagebrush.notebook.leftOutstanding");
  await ev("(sagebrush.notebook.onDetachedConflict(window.__keep), 1)");
  const then13 = [await savedSays(), await kept4("again"), await onDisk()];
  check(early13 === 0 && says13.length === 2 && says13.every((t) => t === "browser storage full") && left13 === 1 && then13.join() === "saved,1,text: newer", "saved() asked for again while a refused save's copy is being kept: it waits too, and both say why it can't be kept; kept once it can be: " + JSON.stringify({ early13, says13, left13, then13 }));

  // the same file by another spelling, on a disk that ignores case: one file
  await begin("y"); await works(); await typeIn("whole12"); await savedSays();
  await ev(`(window.__TAURI__.dialog.save = async () => "/Phone/NB/Four.ipynb", 1)`);
  await fsSet(`window.__cut = false; fs.writeTextFile = async (p, t) => { fs.writeTextFile = window.__w11; window.__phone.files.set(${JSON.stringify(FILE)}, t.slice(0, 40)); window.__cut = true; throw new Error("disk full"); }`);
  await menu("saveas"); await until("window.__cut", 15000); await sleep(300);
  const said12 = await savedSays(), disk12 = await onDisk();
  check(said12 === "saved" && disk12 === "whole12", "a Save As that fails over the file shown, its path in another case: written whole again: " + JSON.stringify({ said12, disk12 }));

  // Android's picker: a content: address, which doesn't say the file's name (#7745)
  const pickFile = async (uri, name, text) => {
    await ev(`(async () => { const p = window.__phone; p.fs.length = 0; p.files.set(${JSON.stringify(uri)}, ${JSON.stringify(text)}); ${name ? `p.names[${JSON.stringify(uri)}] = ${JSON.stringify(name)};` : ""} p.start = [${JSON.stringify(uri)}]; p.said = []; p.watch ??= new MutationObserver(() => p.said.push(document.querySelector("#status").textContent)); p.watch.observe(document.querySelector("#status"), { childList: true, characterData: true, subtree: true }); await window.__sbFilesWaiting(); return 1; })()`);
    await sleep(300);
    return ev(`({ name: document.querySelector("#nbname")?.value, cells: sagebrush.notebook.snapshot().cells.map((c) => c.code), status: window.__phone.said.join(" | "), dirs: window.__phone.fs.filter((f) => f.startsWith("readDir")).length })`);
  };
  const nbOf = (code) => JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: code === null ? [] : [{ cell_type: "code", source: code, metadata: {}, outputs: [], execution_count: null }] });
  const at = "content://com.android.providers.downloads.documents/document/";
  const named = await pickFile(at + "42", "Homework 3.ipynb", nbOf("print(42)"));
  check(named.name === "Homework 3" && named.cells.join() === "print(42)" && named.dirs === 0 && !/could not/.test(named.status), "a picked content: address opens as the notebook it is, by the name its app gives: " + JSON.stringify(named));
  await ev(`(() => { const t = [...document.querySelectorAll(".cell textarea")].find((t) => t.value.includes("print(42)")); t.value = "print(43)"; t.dispatchEvent(new Event("input", { bubbles: true })); return 1; })()`);
  await ev("sagebrush.notebook.flush(), sagebrush.notebook.saved().then(() => 1)");
  const kept = await ev(`({ stored: sagebrush.notebook.store?.id !== undefined, file: window.__phone.files.get(${JSON.stringify(at + "42")}).includes("print(42)"), wrote: window.__phone.fs.filter((f) => /^write\\w*File content:/.test(f)).length })`);
  check(kept.stored && kept.file && kept.wrote === 0, "…as a copy, said so: a change is saved in the app, the picked file (as a rule read-only) never written: " + JSON.stringify(kept));
  // (said where a phone shows it, and staying: not in the status line, which has no room and is soon replaced)
  const bar = () => ev(`(() => { const b = document.querySelector("#copybar"), s = b.querySelector("span"), r = s.getBoundingClientRect(), t = document.createRange(); t.selectNodeContents(s); const q = t.getBoundingClientRect(); return { hidden: b.hidden, text: s.textContent, w: innerWidth, seen: q.width > 0 && q.left >= 0 && q.right <= innerWidth && q.height <= r.height + 1 && b.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)) }; })()`);
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 740, deviceScaleFactor: 2, mobile: true });
  await ev(`document.documentElement.classList.add("phone"), scrollTo(0, 0), 1`); await sleep(1200);
  const bar1 = await bar();
  check(!bar1.hidden && bar1.w === 360 && bar1.seen && /copy of Homework 3\.ipynb.*not in that file/.test(bar1.text), "…and the whole notice is in sight at 360 pixels, still there later: " + JSON.stringify(bar1));
  await ev(`document.querySelector("#copybar button").click(), 1`);
  check((await bar()).hidden, "…until it is closed");
  await send("Emulation.clearDeviceMetricsOverride");
  const empty = await pickFile(at + "43", "notebook.ipynb", nbOf(null));
  check(empty.name === "notebook" && !empty.cells.join("").includes("nbformat"), "an empty notebook too: " + JSON.stringify(empty));
  const unnamed = await pickFile(at + "44", null, nbOf("print(44)"));
  check(unnamed.name === "44" && unnamed.cells.join() === "print(44)", "with no name to be had, a notebook is known by its text: " + JSON.stringify(unnamed));
  const nan = await pickFile(at + "47", "foo", nbOf("x = 2").replace('"metadata":{}', '"metadata":{"k":NaN}'));
  check(nan.name === "foo" && nan.cells.join() === "x = 2", "…a notebook with NaN in it too: " + JSON.stringify(nan));
  const v1 = await pickFile(at + "48", null, JSON.stringify({ cells: [{ cell_type: "code", code: "print(42)", prompt_number: 1 }, { cell_type: "text", text: "hello" }] }));
  check(v1.cells.join("|") === "print(42)|hello", "…and nbformat 1's, which names no version: " + JSON.stringify(v1));
  const json = await pickFile(at + "49", "data.json", JSON.stringify({ cells: [1, 2], k: 3 }));
  check(json.cells.length === 1 && json.cells[0].includes('"cells"'), "…but other JSON with \"cells\" is no notebook: " + JSON.stringify(json));
  const sheets = await pickFile(at + "51", "sheet.json", JSON.stringify({ worksheets: [{ name: "Sheet1", rows: [1] }] }));
  check(sheets.cells.length === 1 && sheets.cells[0].includes("Sheet1"), "…nor a spreadsheet's worksheets: " + JSON.stringify(sheets));
  const script = await pickFile(at + "45", "prog.py", "x = 1\nprint(x)\n");
  check(script.cells.join("\n").includes("print(x)") && script.name === "prog", "a Python file so picked opens as one: " + JSON.stringify(script));

  // Save As there, under a name without .ipynb: the notebook, never its text in a cell; no file beside it
  await ev(`(async () => { const p = window.__phone; p.fs.length = 0; p.names[${JSON.stringify(at + "46")}] = "foo"; window.__TAURI__.dialog = { save: async () => ${JSON.stringify(at + "46")} }; document.querySelector('[data-f="saveas"]').click(); return 1; })()`);
  await until(`window.__phone.files.has(${JSON.stringify(at + "46")})`, 10000);
  await sleep(500);
  const savedAs = await ev(`({ name: document.querySelector("#nbname")?.value, cells: sagebrush.notebook.snapshot().cells.map((c) => c.code), file: (window.__phone.files.get(${JSON.stringify(at + "46")}) ?? "").includes("nbformat") })`);
  check(savedAs.name === "foo" && savedAs.file && savedAs.cells.join().includes("print(x)") && !savedAs.cells.join().includes("nbformat"), "Save As under a name without .ipynb stays the notebook: " + JSON.stringify(savedAs));
  check((await bar()).hidden, "…and is no copy any more: the notice goes");

  // the same file picked while its last save is still being written: opened with it
  await ev(`(() => { const fs = window.__TAURI__.fs, w = fs.writeTextFile; window.__slow = null; fs.writeTextFile = async (p, t) => { await new Promise((ok) => (window.__slow = ok)); fs.writeTextFile = w; return w(p, t); }; const t = document.querySelector(".cell textarea"); t.value = "x = 'last edit'"; t.dispatchEvent(new Event("input", { bubbles: true })); sagebrush.notebook.flush(); return 1; })()`);
  await until("!!window.__slow", 10000);
  await ev(`(async () => { window.__TAURI__.dialog.open = async () => ${JSON.stringify(at + "46")}; document.querySelector('[data-f="openfile"]').click(); return 1; })()`);
  await sleep(500); await ev("window.__slow(), 1");
  await until(`!document.querySelector("#copybar").hidden`, 10000);
  const picked = await ev("sagebrush.notebook.snapshot().cells.map((c) => c.code)");
  check(picked.join().includes("last edit"), "a file picked again while its last save is being written opens with it: " + JSON.stringify(picked));

  // Save As whose name comes late, another notebook opened meanwhile: the file gets the one it was asked for
  await ev(`(async () => { const p = window.__phone; window.__basename = window.__TAURI__.path.basename; window.__TAURI__.path.basename = () => new Promise((r) => { window.__named = () => r("intended.ipynb"); }); window.__TAURI__.dialog = { save: async () => ${JSON.stringify(at + "50")} }; document.querySelector('[data-f="saveas"]').click(); return 1; })()`);
  await until("window.__named", 10000);
  await pickFile("/phone/nb/other.ipynb", null, nbOf("print('other notebook')"));
  await ev("window.__named(), window.__TAURI__.path.basename = window.__basename, 1");
  await until(`window.__phone.files.has(${JSON.stringify(at + "50")})`, 10000);
  await sleep(500);
  const lateAs = await ev(`({ file: window.__phone.files.get(${JSON.stringify(at + "50")}), cells: sagebrush.notebook.snapshot().cells.map((c) => c.code), status: document.querySelector("#status").textContent })`);
  check(lateAs.file.includes("last edit") && !lateAs.file.includes("other notebook") && lateAs.cells.join() === "print('other notebook')", "a Save As whose file's name comes late writes the notebook it was asked for, and the one opened meanwhile stays: " + JSON.stringify({ ...lateAs, file: lateAs.file.length }));

  // the page reloaded while the text shown is nowhere but here (its file changed since, its copy refused by the browser):
  // the browser asks first, and staying keeps it; once its copy is kept, a reload asks nothing
  await begin("total = 42"); await fsSet(`fs.writeTextFile = window.__w11; window.__phone.files.set(${JSON.stringify(FILE)}, "newer"); window.__here = 1; window.__keep = sagebrush.notebook.onDetachedConflict(async () => { throw new Error("browser storage full"); })`);
  await ev(`(() => { const t = document.querySelector(".cell textarea"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return 1; })()`);
  await send("Input.insertText", { text: "0" });
  const refused15 = await until(`/couldn't be kept/.test(document.querySelector("#saved")?.textContent ?? "")`, 10000);
  const says15 = await ev(`document.querySelector("#saved").textContent`);
  const said15 = await savedSays();
  const reload = async () => { const from = dialogs.length; void send("Page.reload"); for (let i = 0; i < 50 && dialogs.length === from; i++) { await sleep(100); } const asked = dialogs.length > from; if (asked) await send("Page.handleJavaScriptDialog", { accept: false }); await sleep(300); return asked; };
  const asked15 = await reload();
  const here15 = await ev(`window.__here ? ${NBOPEN}.join() : "reloaded"`);
  check(refused15 && said15 === "browser storage full" && asked15 && here15 === "total = 420", "reloading while the text shown is neither in its file nor kept: the browser asks, and staying keeps it: " + JSON.stringify({ refused15, said15, asked15, here15 }));
  check(!/closed here/.test(says15), "…the notebook on screen isn't said to be closed: " + says15);
  await ev("(sagebrush.notebook.onDetachedConflict(window.__keep), 1)").catch(() => {});
  const then15 = asked15 ? [await savedSays(), await kept4("total = 420"), await reload(), await ev("!window.__here")] : [];
  check(then15.join() === "saved,1,false,true", "…its copy kept: a reload asks nothing: " + JSON.stringify(then15));

  const fails = results.filter(([ok]) => !ok);
  console.log(fails.length ? `FAIL: ${fails.length} of ${results.length} checks` : `ok: a phone's notebook opened and saved by its path, ${results.length} checks`);
  code = fails.length ? 1 : 0;
  cdp.close();
} catch (e) {
  console.error("FAIL", e?.stack ?? e);
} finally {
  chrome.kill();
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
process.exit(code);
