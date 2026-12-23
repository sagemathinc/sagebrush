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
  cdp.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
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
  await menu("new"); await sleep(500); // (another opened while it waits: never what is written)
  await ev("window.__letGo()");
  const replaced = await until(`${title}.value === "doc" && !${title}.readOnly && ${NBOPEN}.includes("newer")`, 15000);
  await typeIn("newer!");
  await ev("sagebrush.notebook.saved().then(() => 1)");
  const disk = await ev(`JSON.parse(window.__phone.files.get("/phone/nb/doc.ipynb")).cells.map((c) => [c.source].flat().join(""))`);
  check(again && replaced && disk.includes("newer!") && !disk.includes("older"), "Save As over a file whose saves are still under way, another notebook opened meanwhile: the replacement is what stays and opens: " + JSON.stringify({ again, replaced, disk }));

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
  await until(`window.__phone.files.has("/phone/nb/late.txt") || window.__phone.files.get("/phone/other/late.txt") !== "keep"`, 15000);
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
  const allCopies = () => ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const g = r.result.transaction("notebooks").objectStore("notebooks").getAll(); g.onsuccess = () => { ok(g.result.flatMap((n) => (n.cells ?? []).map((c) => c.code)).filter((c) => /^(four|five|six|seven)$/.test(c)).join()); r.result.close(); }; }; })`);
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
  await ev(`(() => { const fs = window.__TAURI__.fs; fs.writeTextFile = window.__write; const read = fs.readTextFile; fs.readTextFile = async (p) => { const t = await read(p); window.__reading = true; await new Promise((ok) => (window.__letRead = ok)); fs.readTextFile = read; return t; }; return 1; })()`);
  await ev(`(window.__TAURI__.dialog.open = async () => "/phone/nb/doc.ipynb", 1)`);
  await menu("openfile");
  await until(`window.__reading === true`, 15000);
  await ev(`(window.__resend = sagebrush.notebook.saved().then(() => 1, () => 1), 1)`);
  await new Promise((r) => setTimeout(r, 300));
  await ev(`(window.__letRead(), window.__resend)`);
  await until(`${title}.value === "doc" && !${title}.readOnly`, 15000);
  const reading = { file: (await settle()).file, copies: await allCopies() };
  check(reading.file === "four" && reading.copies === "five", "a failed save retried while its file is being opened again: kept as a copy, the file as the page read it: " + JSON.stringify(reading));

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
  check(kept.stored && kept.file && kept.wrote === 0 && /as a copy/.test(named.status), "…as a copy, said so: a change is saved in the app, the picked file (as a rule read-only) never written: " + JSON.stringify(kept));
  const empty = await pickFile(at + "43", "notebook.ipynb", nbOf(null));
  check(empty.name === "notebook" && !empty.cells.join("").includes("nbformat"), "an empty notebook too: " + JSON.stringify(empty));
  const unnamed = await pickFile(at + "44", null, nbOf("print(44)"));
  check(unnamed.name === "44" && unnamed.cells.join() === "print(44)", "with no name to be had, a notebook is known by its text: " + JSON.stringify(unnamed));
  const script = await pickFile(at + "45", "prog.py", "x = 1\nprint(x)\n");
  check(script.cells.join("\n").includes("print(x)") && script.name === "prog", "a Python file so picked opens as one: " + JSON.stringify(script));

  // Save As there, under a name without .ipynb: the notebook, never its text in a cell; no file beside it
  await ev(`(async () => { const p = window.__phone; p.fs.length = 0; p.names[${JSON.stringify(at + "46")}] = "foo"; window.__TAURI__.dialog = { save: async () => ${JSON.stringify(at + "46")} }; document.querySelector('[data-f="saveas"]').click(); return 1; })()`);
  await until(`window.__phone.files.has(${JSON.stringify(at + "46")})`, 10000);
  await sleep(500);
  const savedAs = await ev(`({ name: document.querySelector("#nbname")?.value, cells: sagebrush.notebook.snapshot().cells.map((c) => c.code), file: (window.__phone.files.get(${JSON.stringify(at + "46")}) ?? "").includes("nbformat") })`);
  check(savedAs.name === "foo" && savedAs.file && savedAs.cells.join().includes("print(x)") && !savedAs.cells.join().includes("nbformat"), "Save As under a name without .ipynb stays the notebook: " + JSON.stringify(savedAs));

  const fails = results.filter(([ok]) => !ok);
  console.log(fails.length ? `FAIL: ${fails.length} of ${results.length} checks` : `ok: a phone's notebook opened and saved by its path, ${results.length} checks`);
  code = fails.length ? 1 : 0;
  cdp.close();
} catch (e) {
  console.error("FAIL", e?.stack ?? e);
} finally {
  chrome.kill();
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
}
process.exit(code);
