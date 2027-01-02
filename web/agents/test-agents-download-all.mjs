// ci: web-artifacts-files.1 order=56 runner=bun chrome
// The Agents page: Files' "Download everything…" (page/download-all.ts): all of this browser's files as one .zip, by the
// classic page's own export (its bytes and its limits: workspace/test-export.mjs). Here: where it's offered; the .zip has
// every notebook, file and folder, what was typed a moment ago too, and nothing of the Trash; Cancel and Escape end it;
// what couldn't be saved, and a part of the page that can't be loaded, are said.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-download-all.mjs
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { inspect, member } from "../workspace/export/testing-zip.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-all-")), out = mkdtempSync(join(tmpdir(), "sb-agents-all-out-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const waiting = new Map(), exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const seen = (expr, ms) => until(expr, ms).catch(() => false);
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Page.navigate", { url: `${origin}/agents/?speed=20&chat` });
  await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && !!document.querySelector('#side-files-body .ft-place')`, 30000);

  const REG = `globalThis[Symbol.for('sagebrush.file-locations.v1')].registered.get('browser')`;
  const make = (p, t) => ev(`${REG}.create(${JSON.stringify(p)}, new TextEncoder().encode(${JSON.stringify(t)})).then(() => true)`);
  const row = (path) => `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => r.dataset.place === "browser" && r.dataset.path === ${JSON.stringify(path)} && !r.classList.contains('ft-place'))`;
  const top = `document.querySelector('#side-files-body .ft-row.ft-place[data-place="browser"]')`;
  const menu = async (sel) => { await ev(`(() => { const r = ${sel}, b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5 })); return true; })()`); await until(`!!document.querySelector('.ft-menu')`, 5000); return ev(`[...document.querySelectorAll('.ft-menu button')].map((b) => b.firstElementChild.textContent + " " + (b.querySelector('.ft-ext')?.textContent ?? ""))`); };
  const D = `document.querySelector('dialog.sb-all-dlg[open]')`, said = () => ev(`${D}?.innerText ?? ""`);
  const press = (t) => ev(`(() => { const b = [...${D}.querySelectorAll('button')].find((x) => x.textContent === ${JSON.stringify(t)}); b?.click(); return !!b; })()`);
  const start = async () => { await menu(top); await ev(`([...document.querySelectorAll('.ft-menu button')].find((x) => x.firstElementChild.textContent === "Download everything…").click(), true)`); };
  const ready = () => seen(`/Ready: /.test(${D}?.innerText ?? "")`, 30000);
  // (the .zip handed over, kept instead of saved)
  await ev(`(window.__SB_EXPORT_TEST__ = { noPicker: true, onHand: (blob, name) => { window.__zip = { blob, name }; } }, true)`);

  await make("/notes.txt", "first\n");
  await ev(`${REG}.mkdir("/data").then(() => true)`);
  await ev(`${REG}.mkdir("/empty").then(() => true)`);
  await make("/data/rows.csv", "a,b\n1,2\n");
  await make("/gone.txt", "in the trash\n");
  await make("/sum.ipynb", JSON.stringify({ cells: [{ cell_type: "code", id: "c1", metadata: {}, execution_count: null, outputs: [], source: ["print(1 + 1)"] }], metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 }));
  await until(`!!${row("/gone.txt")} && !!${row("/data")} && !!${row("/sum.ipynb")}`, 10000);
  await ev(`${REG}.trash("/gone.txt").then(() => true)`);
  await until(`!${row("/gone.txt")}`, 10000);

  const inFolder = await menu(row("/data"));
  await ev(`(document.querySelector('.ft-menu')?.remove(), true)`);
  const inPlace = await menu(top);
  await ev(`(document.querySelector('.ft-menu')?.remove(), true)`);
  ok("DA-offered", inPlace.includes("Download everything… .zip") && !inFolder.some((x) => /everything/.test(x)), "This browser's menu has Download everything…, a folder's doesn't", { inPlace, inFolder });

  // (a file open beside the chat, typed in just now)
  await ev(`(${row("/notes.txt")}.click(), true)`);
  const box = `[...document.querySelectorAll('#artifacts textarea.code-edit')].find((t) => t.getClientRects().length && t.value.startsWith("first"))`;
  const edit = `[...document.querySelectorAll('#artifacts .mode-toggle')].find((b) => /Edit/.test(b.textContent) && b.getClientRects().length)`;
  await until(`!!${edit}`, 10000);
  await ev(`(${edit}.click(), true)`);
  await until(`!!${box}`, 10000);
  await ev(`(() => { const t = ${box}; t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);
  await send("Input.insertText", { text: "typed just now" });
  await start();
  const r1 = await ready(), words = await said();
  ok("DA-ready", r1 && /3 files and 2 folders/.test(words) && /Chats, the Trash and earlier versions aren't in it/.test(words) && !/could be saved/.test(words), "it counts what's there, and says what isn't in it", words);
  ok("DA-no-store", !(await ev(`indexedDB.databases().then((l) => l.map((d) => d.name))`)).includes("sagebrush-tex-drafts") && !/could be checked/.test(words), "a browser that has no drafts of a .tex: none looked for in vain, no database made for them", words);
  await press("Save…");
  ok("DA-saved", (await seen(`!!window.__zip && /Exported sagebrush-/.test(${D}?.innerText ?? "")`, 30000)) && (await ev(`window.__zip.name`)).endsWith(".zip"), "Save…: saved, and said", await said());
  const file = join(out, "all.zip");
  writeFileSync(file, Buffer.from(await ev(`window.__zip.blob.arrayBuffer().then((b) => { let s = ""; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s); })`), "base64"));
  const z = inspect(file);
  ok("DA-whole", z.bad === null && z.unzip === 0 && z.mismatch?.length === 0, "the .zip is whole: Python's zipfile and unzip read it, each file as its list says", z);
  ok("DA-names", ["files/notes.txt", "files/data/", "files/data/rows.csv", "files/empty/", "files/sum.ipynb"].every((x) => z.names?.includes(x)) && !z.names.some((x) => /gone/.test(x)), "every file, notebook and folder, and nothing of the Trash", z.names);
  ok("DA-typed", member(file, "files/notes.txt").toString() === "first\ntyped just now", "what was typed a moment before is in it", member(file, "files/notes.txt").toString());
  const nb = (() => { try { return JSON.parse(member(file, "files/sum.ipynb").toString()); } catch { return null; } })();
  ok("DA-notebook", [nb?.cells?.[0]?.source].flat().join("") === "print(1 + 1)" && nb.nbformat === 4, "a notebook is in it as an .ipynb", nb);
  await press("Close");
  ok("DA-close", await seen(`!document.querySelector('dialog.sb-all-dlg')`, 5000), "Close: the window is gone");

  // (cancelled: by Cancel, by Escape; begun again after each)
  await start();
  const r2 = await ready();
  await press("Cancel");
  ok("DA-cancel", r2 && (await seen(`!document.querySelector('dialog.sb-all-dlg')`, 5000)), "Cancel: the window is gone");
  await start();
  const r3 = await ready();
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  const gone = await seen(`!document.querySelector('dialog.sb-all-dlg')`, 5000);
  await sleep(300);
  await start();
  ok("DA-escape", r3 && gone && (await ready()), "Escape: gone too, and asked for again it counts anew", await said());
  await press("Cancel");
  await until(`!document.querySelector('dialog.sb-all-dlg')`, 5000);

  // (this browser can write nothing now, a full disk: what was typed can't be saved, the rest can still be taken away)
  await ev(`(() => { const T = IDBDatabase.prototype.transaction; window.__full = () => { IDBDatabase.prototype.transaction = T; }; IDBDatabase.prototype.transaction = function (s, m, ...a) { if (m === "readwrite") throw new DOMException("full", "QuotaExceededError"); return T.call(this, s, m, ...a); }; return true; })()`);
  await ev(`(() => { const t = ${box}; t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);
  await send("Input.insertText", { text: " and more" });
  await start();
  const r4 = await ready(), full = await said();
  ok("DA-unsaved", r4 && /Not all that was typed in \/notes\.txt could be saved: the \.zip has it as last saved\./.test(full), "what can't be saved is named, and the rest offered all the same", full);
  await press("Cancel");
  await ev(`(window.__full(), true)`);
  await until(`!document.querySelector('dialog.sb-all-dlg')`, 5000);

  // (closed while it was starting, and at once asked for again: that one waits till the first has stopped)
  await ev(`(() => { const L = navigator.locks, was = L.request.bind(L); window.__quick = () => { delete L.request; }; L.request = (name, ...a) => (/export/.test(name) ? new Promise((r) => setTimeout(r, 1500)).then(() => was(name, ...a)) : was(name, ...a)); return true; })()`);
  await start();
  await seen(`/Checking/.test(${D}?.innerText ?? "")`, 10000);
  await sleep(300);
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await until(`!document.querySelector('dialog.sb-all-dlg')`, 5000);
  await start();
  const r4b = await ready(), again = await said();
  ok("DA-again-at-once", r4b, "closed as it was starting and asked for again at once: it counts", again);
  // (there's room again: what couldn't be saved before is saved now, first, so that file isn't named here nor later on)
  const late = await ev(`window.__pageFiles.w.read("/notes.txt").then((r) => new TextDecoder().decode(r.content))`);
  ok("DA-saved-later", late === "first\ntyped just now and more" && !/could be saved/.test(again), "…and what couldn't be saved before, with no room, is in the file now", [late, again]);
  await press("Cancel");
  await until(`!document.querySelector('dialog.sb-all-dlg')`, 5000);
  await ev(`(window.__quick(), true)`);

  // ("Export again" closed as it starts, and asked for anew at once: that one waits till it has stopped)
  await ev(`(__SB_EXPORT_TEST__.beforePreflight = () => { throw new Error("stopped by the test"); }, true)`);
  await start();
  await seen(`/The export stopped/.test(${D}?.innerText ?? "")`, 15000);
  await ev(`(() => { delete __SB_EXPORT_TEST__.beforePreflight; const L = navigator.locks, was = L.request.bind(L); window.__quick = () => { delete L.request; }; L.request = (name, ...a) => (/export/.test(name) ? new Promise((r) => setTimeout(r, 3000)).then(() => was(name, ...a)) : was(name, ...a)); return true; })()`);
  const pressed = await press("Export again");
  await sleep(100);
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await until(`!document.querySelector('dialog.sb-all-dlg')`, 5000);
  await start();
  ok("DA-waits-again", pressed && (await ready()), "asked for while an Export again is stopping: it waits for it, and counts", await said());
  await press("Cancel");
  await until(`!document.querySelector('dialog.sb-all-dlg')`, 5000);
  await ev(`(window.__quick(), true)`);
  await sleep(3200);

  // ---- open here and not saved: a .tex, a board, a notebook renamed elsewhere, and five files in all, each by its name
  const PANE = `document.querySelector('#artifacts .pane-host:not([hidden])')`;
  const show = async (path, drawn) => { await until(`!!${row(path)}`, 10000); await ev(`(${row(path)}.click(), true)`); await until(`!!${PANE} && (${drawn})`, 40000); };
  const full2 = `((w) => { const P = w.IDBDatabase.prototype, T = P.transaction; P.transaction = function (s, m, ...a) { if (m === "readwrite") throw new w.DOMException("full", "QuotaExceededError"); return T.call(this, s, m, ...a); }; return true; })`;
  await make("/paper.tex", "\\documentclass{article}\n\\begin{document}\nFirst.\n\\end{document}\n");
  await ev(`window.__pageFiles.w.create("/plan.board.json", { content: { title: "Original", nodes: [], edges: [] } }).then(() => true)`);
  await make("/b.txt", "first b\n");
  const FR = (c) => `${PANE}.querySelector('iframe.${c}')`;
  // (its source beside it, as if chosen: it is typed in)
  await ev(`(localStorage.setItem("sagebrush-tex-view", '{"last":"both"}'), true)`);
  await show("/paper.tex", `!!${FR("tex-frame")}?.contentDocument?.querySelector(".tex-page[data-view] .tex-src") && ((t) => /First/.test(t.value) && !t.readOnly)(${FR("tex-frame")}.contentDocument.querySelector(".tex-src"))`);
  await ev(`(() => { const f = ${FR("tex-frame")}, t = f.contentDocument.querySelector(".tex-src"); window.__tex = f; t.focus(); t.setSelectionRange(0, 0); return f.contentDocument.execCommand("insertText", false, "% typed\\n") && t.value.startsWith("% typed"); })()`).then((is) => ok("DA-tex-typed", is, "a .tex, typed in"));
  await start();
  const r5 = await ready(), tex = await said();
  await press("Save…");
  await seen(`/Exported sagebrush-/.test(${D}?.innerText ?? "")`, 30000);
  const inZip = async (name) => { writeFileSync(file, Buffer.from(await ev(`window.__zip.blob.arrayBuffer().then((b) => { let s = ""; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s); })`), "base64")); return member(file, name).toString(); };
  ok("DA-tex", r5 && !/paper\.tex/.test(tex) && (await inZip("files/paper.tex")).startsWith("% typed"), "a .tex typed in just now: saved first, and in it", [tex, (await inZip("files/paper.tex")).slice(0, 80), await ev(`__tex.contentDocument?.querySelector(".tex-src")?.value.slice(0, 40)`)]);
  await press("Close");
  await until(`!document.querySelector('dialog.sb-all-dlg')`, 5000);
  await ev(`(() => { const t = __tex.contentDocument.querySelector(".tex-src"); return !t.readOnly; })()`).then((is) => ok("DA-tex-goes-on", is, "…and it can be typed in as before"));

  await show("/sum.ipynb", `!!${PANE}.querySelector('.cell textarea') && /Saved/.test(${PANE}.innerText)`);
  await ev(`(() => { const t = ${PANE}.querySelector('.cell textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);
  await send("Input.insertText", { text: " # new text" });
  await ev(`(window.__cell = ${PANE}.querySelector('.cell textarea'), window.__pageFiles.w.rename("/sum.ipynb", "/moved.ipynb").then(() => true))`);
  await start();
  const r6 = await ready(), movedSaid = await said();
  await press("Save…");
  await seen(`/Exported sagebrush-/.test(${D}?.innerText ?? "")`, 30000);
  // (its tab goes along to the new name, with what was typed)
  const codeIn = async (name) => { try { return JSON.parse(await inZip(name)).cells.map((c) => [c.source].flat().join("")); } catch (e) { return String(e).slice(0, 200); } };
  const movedCode = await codeIn("files/moved.ipynb"), names6 = inspect(file).names;
  ok("DA-moved", r6 && !/\.ipynb|paper|plan/.test(movedSaid) && JSON.stringify(movedCode) === '["print(1 + 1) # new text"]' && !names6.includes("files/sum.ipynb"), "a notebook renamed elsewhere with something typed in it: in it under its new name, with what was typed", [movedSaid, movedCode, names6]);
  await press("Close");
  await until(`!document.querySelector('dialog.sb-all-dlg')`, 5000);

  await show("/b.txt", `/first b/.test(${PANE}.innerText)`);
  await ev(`(${edit}?.click(), true)`);
  const boxB = `[...document.querySelectorAll('#artifacts textarea.code-edit')].find((t) => t.getClientRects().length && t.value.startsWith("first b"))`;
  await until(`!!${boxB}`, 10000);
  await ev(`(() => { const t = ${boxB}; t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);
  await send("Input.insertText", { text: "x" }); // (typed in: its tab stays)
  await ev(`(window.__b = ${boxB}, true)`);
  await show("/plan.board.json", `!!${FR("board-frame")}?.contentWindow?.sagebrushBoard && !!${FR("board-frame")}.contentDocument.querySelector('[data-sbb="title"]')?.textContent`); // (drawn: before the storage is full)
  await ev(`(window.__board = ${FR("board-frame")}, true)`);
  for (const w of ["window", "__tex.contentWindow", "__board.contentWindow"]) await ev(`${full2}(${w})`);
  await ev(`(() => { __b.value += "more"; __b.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`); // (behind the board's tab)
  await ev(`(() => { const t = __tex.contentDocument.querySelector(".tex-src"); t.value = "% not kept\\n" + t.value; t.dispatchEvent(new __tex.contentWindow.Event("input", { bubbles: true })); return true; })()`);
  await ev(`(() => { __cell.value += " # not kept"; __cell.dispatchEvent(new Event("input", { bubbles: true })); return __cell.isConnected; })()`).then((is) => ok("DA-moved-goes-on", is, "the notebook that was renamed is as it was, and can be typed in"));
  // (its title can be changed once the board is drawn: a click before that does nothing)
  await until(`(() => { const t = __board.contentDocument.querySelector('[data-sbb="title"]'); if (!t.querySelector("input")) t.click(); return !!t.querySelector("input"); })()`, 30000);
  await ev(`(() => { const d = __board.contentDocument, t = d.querySelector('[data-sbb="title"]'); const i = t.querySelector("input"); i.focus(); i.select(); d.execCommand("insertText", false, "New title"); i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); i.blur(); return true; })()`);
  await start();
  const r7 = await seen(`/Ready: /.test(${D}?.innerText ?? "")`, 60000), all = await said();
  ok("DA-all-named", r7 && ["/b.txt", "/paper.tex", "/plan.board.json"].every((p) => all.includes(p)) && !/notes\.txt/.test(all) && all.includes("/moved.ipynb") && !/ more/.test(all), "nothing can be saved now: a text, a .tex, a board and a notebook, each named, and none that is saved", all);
  await press("Cancel");
  await until(`!document.querySelector('dialog.sb-all-dlg')`, 5000);
  ok("DA-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  // ---- .tex files nobody has open, closed before their last save: each has its text in a draft
  await send("Page.reload");
  await sleep(300);
  await until(`document.readyState === 'complete' && !!${top}`, 30000);
  await ev(`(window.__SB_EXPORT_TEST__ = { noPicker: true, onHand: (blob, name) => { window.__zip = { blob, name }; } }, true)`);
  const TEX = "\\documentclass{article}\n\\begin{document}\nOne.\n\\end{document}\n";
  for (const p of ["/late.tex", "/big.tex", "/same.tex", "/asked.tex", "/since.tex", "/two.tex", "/older.tex", "/gens.tex", "/away.tex", "/binned.tex"]) await make(p, TEX);
  await make("/mark.tex", "\ufeff" + TEX.replaceAll("\n", "\r\n"));
  await ev(`(async () => {
    const w = window.__pageFiles.w, T = ${JSON.stringify(TEX)};
    for (const k of Object.keys(localStorage)) if (k.startsWith("sb-tex-draft:")) localStorage.removeItem(k);
    const db = await new Promise((r, no) => { const q = indexedDB.open("sagebrush-tex-drafts", 1); q.onupgradeneeded = () => q.result.createObjectStore("drafts", { keyPath: ["fid", "writerId"] }); q.onsuccess = () => r(q.result); q.onerror = () => no(q.error); });
    const d = async (p, text, more = {}) => ({ fid: (await w.stat(p)).fid, writerId: "0123456789abcdef".repeat(2), gen: 1, path: p, baseRev: (await w.stat(p)).rev, text, t: 1, ...more });
    const other = "fedcba9876543210".repeat(2);
    const ls = (x) => localStorage.setItem("sb-tex-draft:" + x.fid + ":" + x.writerId, JSON.stringify(x));
    ls(await d("/late.tex", "% typed late\\n" + T)); ls(await d("/same.tex", T)); ls(await d("/mark.tex", "\\ufeff" + T)); ls(await d("/asked.tex", "% asked about, not answered\\n" + T, { down: 1 }));
    ls(await d("/since.tex", "% typed before\\n" + T, { baseRev: 123456789012 }));
    ls(await d("/two.tex", "% first\\n" + T)); ls(await d("/two.tex", "% second\\n" + T, { writerId: other }));
    ls(await d("/older.tex", "% from before\\n" + T, { fid: "${createHash("sha256").update("\0browser\0/older.tex").digest("hex").slice(0, 16)}", baseRev: 123456789012 }));
    ls(await d("/gens.tex", T, { gen: 2 })); ls(await d("/away.tex", "% typed here\\n" + T)); ls(await d("/binned.tex", "% gone\\n" + T));
    const big = await d("/big.tex", "%" + "x".repeat(1100000) + "\\n" + T);
    const before = await d("/gens.tex", "% the one before\\n" + T);
    const tx = db.transaction("drafts", "readwrite"); tx.objectStore("drafts").clear(); tx.objectStore("drafts").put(big); tx.objectStore("drafts").put(before);
    await new Promise((r) => (tx.oncomplete = r)); db.close();
    await w.remove("/binned.tex");
    // (in Cloud, not on this device any more)
    const files = await new Promise((r, no) => { const q = indexedDB.open("sagebrush-workspace"); q.onsuccess = () => r(q.result); q.onerror = () => no(q.error); });
    const es = files.transaction("entries", "readwrite"), at = es.objectStore("entries").get("/away.tex");
    at.onsuccess = () => es.objectStore("entries").put({ ...at.result, remote: true, cloud: { sha256: "0".repeat(64), size: at.result.size, rev: at.result.rev } });
    await new Promise((r) => (es.oncomplete = r)); files.close();
    window.__fetched = []; const was = w.fetched; w.fetched = function (e) { window.__fetched.push(e?.path); return was.call(this, e); };
    return (await w.stat("/away.tex")).remote === true;
  })()`);
  await start();
  const r8 = await ready(), drafted = await said();
  const line = (p) => drafted.split("\n").find((l) => l.trim().startsWith(p + ": ")) ?? "";
  ok("DA-drafts", r8 && /What was last typed in these files isn't saved in them yet; the \.zip has them as last saved\./.test(drafted) && /open it once and it is/.test(line("/late.tex")) && !/(same|mark|binned)\.tex/.test(drafted) && !/could be saved|could be checked/.test(drafted), "a .tex with text only in a draft: named; not one that has it (another's line ends too), or one in the Trash", drafted.slice(0, 900));
  ok("DA-drafts-asked", ["/asked.tex", "/since.tex", "/big.tex"].every((p) => /open it and choose which text to keep/.test(line(p))), "one asked about and not answered, one typed before the file changed, and a large one, which only the browser's database has: opening asks, and that's said", [line("/asked.tex"), line("/since.tex"), line("/big.tex")]);
  ok("DA-drafts-several", /there's more than one text: open it and each is kept as a version in TimeTravel/.test(line("/two.tex")), "typed in two windows: opening chooses neither, and that's said", line("/two.tex"));
  ok("DA-drafts-older", /choose which text to keep/.test(line("/older.tex")), "one kept from when the page knew the file by its name: named too", line("/older.tex"));
  ok("DA-drafts-latest", !/gens\.tex/.test(drafted), "of one window's texts only the latest counts: the file has it", line("/gens.tex"));
  ok("DA-drafts-away", (drafted.match(/away\.tex/g) ?? []).length === 1 && !line("/away.tex") && (await ev(`__fetched.length === 0 && window.__pageFiles.w.stat("/away.tex").then((e) => e.remote === true)`)), "a file that is in Cloud only: listed as left out and not fetched", [drafted.slice(-500), await ev(`__fetched`)]);
  await press("Cancel");
  await until(`!document.querySelector('dialog.sb-all-dlg')`, 5000);
  await ev(`(async () => { for (const p of ["/asked.tex", "/since.tex", "/two.tex", "/older.tex", "/gens.tex", "/away.tex"]) for (const k of Object.keys(localStorage)) if (k.startsWith("sb-tex-draft:") && JSON.parse(localStorage.getItem(k)).path === p) localStorage.removeItem(k); const e = await window.__pageFiles.w.stat("/gens.tex"), db = await new Promise((r) => { const q = indexedDB.open("sagebrush-tex-drafts"); q.onsuccess = () => r(q.result); }), tx = db.transaction("drafts", "readwrite"); tx.objectStore("drafts").delete([e.fid, "0123456789abcdef".repeat(2)]); await new Promise((r) => (tx.oncomplete = r)); db.close(); return true; })()`);
  // (opened once, as the window says: its text is in it)
  await show("/late.tex", `!!${FR("tex-frame")}?.contentDocument?.querySelector(".tex-page[data-view] .tex-src") && ((t) => /typed late/.test(t.value) && !t.readOnly)(${FR("tex-frame")}.contentDocument.querySelector(".tex-src"))`);
  await seen(`window.__pageFiles.w.read("/late.tex").then((r) => /typed late/.test(typeof r.content === "string" ? r.content : new TextDecoder().decode(r.content)))`, 10000);
  await start();
  const r9 = await ready(), one = await said();
  await press("Save…");
  await seen(`/Exported sagebrush-/.test(${D}?.innerText ?? "")`, 30000);
  ok("DA-drafts-opened", r9 && /What was last typed in \/big\.tex isn't saved in it yet\. Open it and choose which text to keep; the \.zip has it as last saved\./.test(one) && !/late\.tex/.test(one) && (await inZip("files/late.tex")).startsWith("% typed late"), "opened once, it isn't named any more, and its text is in the .zip", one.slice(0, 600));
  await press("Close");
  await until(`!document.querySelector('dialog.sb-all-dlg')`, 5000);
  // (the export stopped; what was named is saved meanwhile, and another typed in: Export again looks again)
  await ev(`(async () => {
    const w = window.__pageFiles.w, db = await new Promise((r) => { const q = indexedDB.open("sagebrush-tex-drafts"); q.onsuccess = () => r(q.result); });
    const tx = db.transaction("drafts", "readwrite"); tx.objectStore("drafts").clear(); await new Promise((r) => (tx.oncomplete = r)); db.close();
    window.__draft = async (p, text) => { const e = await w.stat(p); const x = { fid: e.fid, writerId: "0123456789abcdef".repeat(2), gen: 1, path: p, baseRev: e.rev, text, t: 1 }; localStorage.setItem("sb-tex-draft:" + x.fid + ":" + x.writerId, JSON.stringify(x)); return x; };
    await window.__draft("/two.tex", "% first\\n" + ${JSON.stringify(TEX)});
    __SB_EXPORT_TEST__.beforePreflight = () => { throw new Error("stopped by the test"); };
    return true;
  })()`);
  await start();
  await seen(`/The export stopped/.test(${D}?.innerText ?? "")`, 15000);
  const stopped1 = await said();
  await ev(`(async () => { delete __SB_EXPORT_TEST__.beforePreflight; const w = window.__pageFiles.w; for (const k of Object.keys(localStorage)) if (k.startsWith("sb-tex-draft:")) localStorage.removeItem(k); await window.__draft("/since.tex", "% new\\n" + ${JSON.stringify(TEX)}); return true; })()`);
  await press("Export again");
  ok("DA-again-anew", /typed in \/two\.tex/.test(stopped1) && (await ready()) && /typed in \/since\.tex/.test(await said()) && !/two\.tex/.test(await said()), "Export again: what isn't saved is looked for anew", [stopped1, await said()]);
  await press("Cancel");
  await until(`!document.querySelector('dialog.sb-all-dlg')`, 5000);

  // (a large draft, and the browser's answer about it late: waited for; not coming: said)
  const slow = (ms) => ev(`(async () => {
    for (const k of Object.keys(localStorage)) if (k.startsWith("sb-tex-draft:")) localStorage.removeItem(k);
    const x = await window.__draft("/two.tex", "%" + "x".repeat(1100000)); localStorage.removeItem("sb-tex-draft:" + x.fid + ":" + x.writerId);
    const db = await new Promise((r) => { const q = indexedDB.open("sagebrush-tex-drafts"); q.onsuccess = () => r(q.result); });
    const st = db.transaction("drafts", "readwrite").objectStore("drafts"), till = Date.now() + ${ms};
    st.put(x).onsuccess = function go() { if (Date.now() < till) st.count().onsuccess = go; else db.close(); };
    return true;
  })()`);
  await slow(3600);
  await start();
  ok("DA-slow", (await ready()) && /typed in \/two\.tex/.test(await said()) && !/could be checked/.test(await said()), "a draft the browser gives after some seconds: waited for, and named", await said());
  await press("Cancel");
  await until(`!document.querySelector('dialog.sb-all-dlg')`, 5000);
  await slow(9000);
  await start();
  ok("DA-too-slow", (await ready()) && /Not everything could be checked: a \.tex closed before its last save may have text that isn't in the \.zip/.test(await said()), "no answer from the browser: said, and the rest offered", await said());
  await press("Cancel");
  await until(`!document.querySelector('dialog.sb-all-dlg')`, 5000);
  ok("DA-drafts-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  // (the export's own part of the page can't be had)
  await send("Page.reload");
  await sleep(300);
  await until(`document.readyState === 'complete' && !!${top}`, 30000);
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Network.setBypassServiceWorker", { bypass: true });
  await send("Network.setBlockedURLs", { urls: ["*sagebrush-export.js*"] });
  await start();
  ok("DA-not-loaded", await seen(`/It couldn't be made: /.test(${D}?.innerText ?? "")`, 10000), "a part of the page that can't be loaded: said", await said());
  await press("Close");
  ok("DA-not-loaded-close", await seen(`!document.querySelector('dialog.sb-all-dlg')`, 5000), "…and Close closes it");

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  for (const d of [profile, out]) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
process.exit(code);
