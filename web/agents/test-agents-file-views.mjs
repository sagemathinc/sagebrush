// ci: web-artifacts.1 order=23 runner=bun chrome
// The Agents page's next UI (?ui=next), page landing N4: files beside the chat and in Home, in their own views, as the
// Agents prototype has them. From the Files tree, a place's file (here a stand-in machine registered in the page's own
// Files registry, web/workspace/locations.ts, and This browser) opens beside the chat:
// - a notebook in the notebook component with the notebook page's toolbar (Run all, the language, File, ⋯) and its line
//   ("Runs in this browser", the kernel's state); an agent's change to its file shown live, in place; a change there
//   that its save meets asked on the pane's bar (Keep mine / Reload theirs: the LocationDoc's states);
// - a .tex in the LaTeX editor's own page, in a frame, the document read through this page (web/latex/place-ws.ts);
// - a picture as itself, with Download; code in colour;
// - the pane head as the prototype's: tabs, then ⤢ (another place's file) or ⇱ (this browser's: to Home), and ✕; each
//   file's head with its place, folder and Copy address; a single click in the tree a preview tab (in italics, the next
//   single click replaces it), a double click kept; tabs dragged into another order; ⇱ opens the file in Home at full
//   width, where the tree opens any place's file too (a .tex there with its source and PDF side by side);
// - This browser's files as the prototype has its own: a single click a preview tab, also for a file whose tab was closed
//   beside the chat (its artifact kept there); a .tex with its source and PDF side by side, File ▾ and no Terminal, beside
//   a chat as in Home; a notebook's toolbar flush with the pane.
// - ✎ Edit on a Markdown file: the caret in it at once, its words where they were, the block being written not cut off;
// - the Files list stays where it's scrolled to when a place that was away is back;
// - a 3D view under the same head as any file; a whiteboard's own bar without the site's name or "Untitled" for one;
// - a PDF drawn in the pane, a newer version of it in place of the old one once it's drawn.
// The classic UI (the default) keeps its pane head (☰, Open ↗, ⧉, ⤢, ✕).
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-file-views.mjs
//   (SHOTS=<folder>: screenshots of each view there, at 1440x900)
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const KEY = "sb-agents-layout-v1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : ""}`);
};

// (the stand-in machine's files: a notebook, a LaTeX document, a picture, code, a board)
const nb = (cells) => JSON.stringify({ cells: cells.map(([id, src]) => ({ cell_type: "code", execution_count: null, id, metadata: {}, outputs: [], source: [src] })), metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 }, null, 1) + "\n";
const FILES = {
  "/notes.ipynb": nb([["c1", "x = 1"]]),
  "/paper.tex": "\\documentclass{article}\n\\begin{document}\n\\section{Hello}\nA paper on a machine.\n\\end{document}\n",
  "/code.py": "def double(x):\n    return x * 2\n\nprint(double(21))\n",
  "/plan.board.json": JSON.stringify({ format: "sagebrush-board", version: 1, title: "Plan", nodes: [{ id: "a", title: "Start", text: "A note on a machine." }] }, null, 1) + "\n",
};
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAXklEQVR4nA3JIQEAQQhFQZKgCUEI9Cb5SdAvBCHQJLobO2aGG2k8Q0YbY5xhFniQwQsUdDDBxR+FF1m8QkUXU1z9IVykeEKixYjTH+CQ8EDQMHD8sfiSy1u09DLLLR+InURxBXkSbQAAAABJRU5ErkJggg==";

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-fileviews-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const waiting = new Map();
  let exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const size = (width, height = 900) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  const shots = process.env.SHOTS ?? "";
  const shot = async (name) => { if (!shots) return; await sleep(400); const r = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(shots, `n4-${name}.png`), Buffer.from(r.data, "base64")); };
  await send("Runtime.enable");
  await send("Page.enable");
  // (the page focused, as a window the person is in: the clipboard is the focused page's)
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  const fresh = async (width, query = "") => {
    await size(width);
    const url = `${origin}/agents/?speed=20&chat${query}`;
    await send("Page.navigate", { url });
    await until(`location.origin === ${JSON.stringify(origin)} && document.readyState === 'complete'`);
    await ev(`(() => { localStorage.clear(); sessionStorage.clear(); })()`);
    exceptions = [];
    await send("Page.navigate", { url });
    await sleep(300);
    const loaded = `document.readyState === 'complete' && !!document.querySelector('#editor .mb')`;
    const mounted = `document.getElementById('sep-side').hasAttribute('aria-valuenow')`;
    for (const t = Date.now(); ; await sleep(50)) {
      if ((await ev(loaded).catch(() => false)) && (exceptions.length > 0 || (await ev(mounted).catch(() => false)))) break;
      if (Date.now() - t > 20000) throw new Error("timeout: the page's load at " + url);
    }
    await sleep(300);
  };
  // (the stand-in machine, writable, in the page's own registry: its files' bytes, a version per change, a sha256 per
  //  text; `theirs` changes a file as another writer would (told, or `quiet`: not told, so only a save finds it))
  const register = () => ev(`(() => {
    const enc = new TextEncoder();
    const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
    const files = new Map(Object.entries(${JSON.stringify(FILES)}).map(([p, t]) => [p, { b: enc.encode(t), v: 1 }]));
    files.set("/pic.png", { b: b64(${JSON.stringify(PNG)}), v: 1 });
    files.set("/data.bin", { b: new Uint8Array([0, 1, 2, 0, 255, 254, 0, 7]), v: 1 });
    let gen = 1; const subs = new Set();
    const sha = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
    const tell = () => { for (const f of [...subs]) f(); };
    const entry = (p, f) => ({ path: p, kind: "file", size: f.b.length, mtime_ms: 0, version: String(f.v) });
    const loc = {
      id: "machine:test", label: "Test machine", kind: "machine", caps: {}, place: { name: "testbox" },
      writable: () => true, status: () => "online", onChange: (cb) => (subs.add(cb), () => subs.delete(cb)),
      async list(dir) { return dir === "/" ? [...files].map(([p, f]) => entry(p, f)) : []; },
      async read(p) { const f = files.get(p); if (!f) throw Object.assign(new Error("no such file"), { code: "missing" }); return { bytes: f.b.slice(), version: String(f.v), sha256: await sha(f.b) }; },
      async versions(ps) { return ps.map((p) => files.has(p) ? { path: p, version: String(files.get(p).v) } : { path: p, missing: true }); },
      async writeIfUnchanged(p, bytes, base) { const f = files.get(p); if (!f) return { missing: true }; const now = await sha(f.b); if (now !== base) return { conflict: true, current: { version: String(f.v), sha256: now } }; f.b = bytes.slice(); f.v = ++gen; window.__testLoc.writes++; tell(); return { ok: true, version: String(f.v), sha256: await sha(f.b) }; },
      async create(p, bytes) { if (window.__slow) await new Promise((r) => setTimeout(r, window.__slow)); if (files.has(p)) throw Object.assign(new Error("exists"), { code: "exists" }); files.set(p, { b: bytes.slice(), v: ++gen }); tell(); return entry(p, files.get(p)); },
      async rename() { throw new Error("no"); }, async trash() { throw new Error("no"); }, mkdir: async () => { throw new Error("no"); }, async unlink() {},
    };
    window.__testLoc = { files, writes: 0, text: (p) => new TextDecoder().decode(files.get(p).b), theirs: (p, t, quiet) => { const f = files.get(p); f.b = enc.encode(t); f.v = ++gen; if (!quiet) tell(); } };
    const R = globalThis[Symbol.for("sagebrush.file-locations.v1")];
    R.registered.set(loc.id, loc); for (const f of [...R.watchers]) f();
    return true;
  })()`);
  const row = (name, loc = "machine:test") => `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => r.dataset.place === ${JSON.stringify(loc)} && !r.classList.contains('ft-place') && r.querySelector('.ft-name')?.textContent === ${JSON.stringify(name)})`;
  const press = (sel) => ev(`(${sel}.click(), true)`);
  const dbl = (sel) => ev(`(${sel}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 })), true)`);
  const shown = `[...document.querySelectorAll('#artifacts .pane-host')].find((h) => !h.hidden)`;
  const tabs = () => ev(`[...document.querySelectorAll('#artifacts .pane-head [data-tab]')].map((t) => ({ title: t.textContent.trim(), on: t.classList.contains('on'), preview: t.classList.contains('preview') }))`);

  // ---- the next UI, beside a chat
  await fresh(1440, "&ui=next");
  await register();
  await until(`!!${row("notes.ipynb")}`, 10000);

  // (a notebook of another place: the notebook component with the notebook page's toolbar, run in this browser)
  await press(row("notes.ipynb"));
  await until(`!!${shown}?.querySelector('[data-nb=runall]') && !!${shown}?.querySelector('.nb-root .cell')`, 20000);
  const nbv = await ev(`(() => { const h = ${shown}; const vis = (e) => !!e && !e.hidden && e.offsetParent !== null; return { runall: vis(h.querySelector('[data-nb=runall]')), mode: h.querySelector('[data-nb=mode]')?.value, file: vis(h.querySelector('[data-nb=filebtn]')), more: vis(h.querySelector('[data-nb=morebtn]')), where: h.querySelector('.hnb-where')?.textContent, kstate: h.querySelector('.hnb-kstate')?.textContent, name: h.querySelector('.place-head .place-name')?.textContent, at: h.querySelector('.place-head .place-where')?.textContent, copy: vis(h.querySelector('.place-head .place-copy')), cell: h.querySelector('.nb-root .cell textarea')?.value }; })()`);
  ok("FV-nb-toolbar", nbv.runall && nbv.mode === "python" && nbv.file && nbv.more, "a place's notebook beside the chat: the notebook page's toolbar (Run all, the language, File, ⋯)", nbv);
  ok("FV-nb-line", /^Runs in this browser/.test(nbv.where ?? "") && nbv.kstate === "not started", "under it: where it runs and the kernel's state", nbv);
  ok("FV-nb-cell", nbv.cell === "x = 1", "its cells, read from the place", nbv);
  await sleep(2500);
  const opened = await ev(`({ writes: window.__testLoc.writes, text: window.__testLoc.text("/notes.ipynb") })`);
  ok("FV-nb-no-write", opened.writes === 0, "a notebook only looked at isn't written", opened);
  ok("FV-head", nbv.name === "notes.ipynb" && /Test machine · \//.test(nbv.at ?? "") && nbv.copy, "its head: its name, its place and folder, Copy address", nbv);
  const head = await ev(`(() => { const h = document.querySelector('#artifacts .pane-head'); return { ids: [...h.querySelectorAll('button, a')].filter((b) => !b.closest('.tabs')).map((b) => b.id), text: [...h.querySelectorAll('button')].filter((b) => !b.closest('.tabs')).map((b) => b.textContent) }; })()`);
  ok("FV-pane-head", JSON.stringify(head.ids) === JSON.stringify(["full", "close"]) && JSON.stringify(head.text) === JSON.stringify(["⤢", "✕"]), "the pane head as the prototype's: the tab, then ⤢ and ✕ (no Open ↗, no ⧉)", head);
  let t = await tabs();
  ok("FV-preview", t.length === 1 && t[0].preview && t[0].on, "a single click in the tree: a preview tab (in italics)", t);
  ok("FV-preview-italic", (await ev(`getComputedStyle(document.querySelector('#artifacts .tab.preview')).fontStyle`)) === "italic", "…its title in italics");
  await shot("12a-place-notebook-beside-chat");

  // (a .tex: the LaTeX editor's own page in a frame, the document read through this page; it replaces the preview)
  await press(row("paper.tex"));
  await until(`!!${shown}?.querySelector('iframe.tex-frame')`, 10000);
  t = await tabs();
  ok("FV-preview-replaced", t.length === 1 && /paper\.tex/.test(t[0].title) && t[0].preview, "the next single click replaces the preview tab", t);
  ok("FV-tex-frame", /place=1/.test(await ev(`${shown}.querySelector('iframe.tex-frame').src`)), "a place's .tex: the LaTeX editor's page in a frame (place=1)");
  await until(`/Hello/.test(${shown}.querySelector('iframe.tex-frame').contentDocument?.querySelector('.tex-page .tex-src')?.value ?? "")`, 40000);
  ok("FV-tex-source", true, "…its source read from the place, through this page (place-ws)");
  // (beside a chat as in Home: the source and the PDF side by side, its File menu, no Terminal button, as the prototype)
  const texUi = () => ev(`(() => { const f = ${shown}.querySelector('iframe.tex-frame'), d = f.contentDocument, vis = (e) => !!e && !e.hidden && e.offsetParent !== null && getComputedStyle(e).display !== 'none'; const p = d?.querySelector('.tex-page'); return { both: /view=both/.test(f.src), view: p?.dataset.view, left: vis(d?.querySelector('.tex-main > .tex-left')), right: vis(d?.querySelector('.tex-main > .tex-right')), file: vis(d?.querySelector('.tex-filebtn')), terminal: [...(d?.querySelectorAll('button') ?? [])].some((b) => vis(b) && /Terminal/.test(b.textContent)) }; })()`);
  await until(`(${shown}.querySelector('iframe.tex-frame').contentDocument?.querySelector('.tex-page')?.dataset.view ?? "") !== ""`, 10000);
  let tx = await texUi();
  ok("FV-tex-both-beside-chat", tx.both && tx.view === "both" && tx.left && tx.right && tx.file && !tx.terminal, "a place's .tex beside a chat: source and PDF side by side, File ▾, no Terminal", tx);
  await shot("12b-tex-beside-chat");

  // (a picture, kept by a double click: shown as itself, with Download)
  await press(row("pic.png"));
  await dbl(row("pic.png"));
  await until(`${shown}?.querySelector('img.host-img')?.naturalWidth === 8`, 10000);
  t = await tabs();
  ok("FV-image", (await ev(`!!${shown}.querySelector('.place-head .host-dl')`)) && t.length === 1 && /pic\.png/.test(t[0].title) && !t[0].preview, "a picture: shown as itself, with Download; a double click keeps its tab", t);
  await shot("12c-image-beside-chat");

  // (a board of the machine's: the board frame (an opaque origin), its document posted to it; anything binary: its size and
  //  Download)
  await press(row("plan.board.json"));
  await until(`/\\/frame\\/board\\/\\?/.test(${shown}?.querySelector('iframe.board-frame')?.src ?? "")`, 10000);
  await until(`/^Saved/.test(${shown}.querySelector('.place-head .saved')?.textContent ?? "")`, 10000);
  ok("FV-board", (await ev(`window.__testLoc.text("/plan.board.json")`)) === FILES["/plan.board.json"], "a place's board: the board frame, its file as it was (test-agents-place-board edits it)");
  await sleep(1500);
  await shot("12g-board-beside-chat");
  await press(row("data.bin"));
  await until(`/8 bytes, not shown here/.test(${shown}?.textContent ?? "") && !!${shown}.querySelector('.place-head .host-dl')`, 10000);
  ok("FV-binary", (await tabs()).length === 2, "anything binary: its size and Download, in the preview tab");
  // (code, a preview beside the kept tab: in colour)
  await press(row("code.py"));
  await until(`!!${shown}?.querySelector('pre.code-view span')`, 10000);
  t = await tabs();
  ok("FV-code", t.length === 2 && /pic\.png/.test(t[0].title) && /code\.py/.test(t[1].title) && t[1].preview && !t[0].preview, "code in colour, in a preview tab beside the kept one", t);
  await shot("12d-preview-tabs");

  // (tabs dragged into another order: code.py before pic.png)
  await ev(`(() => {
    const w = (name) => [...document.querySelectorAll('#artifacts .pane-head [data-drag]')].find((x) => x.textContent.includes(name));
    const from = w("code.py"), to = w("pic.png"), r = to.getBoundingClientRect(), dt = new DataTransfer();
    from.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt }));
    to.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 2, clientY: r.top + 5 }));
    to.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 2, clientY: r.top + 5 }));
    from.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: dt }));
    return true;
  })()`);
  await sleep(200);
  t = await tabs();
  ok("FV-drag", t.length === 2 && /code\.py/.test(t[0].title) && /pic\.png/.test(t[1].title), "a tab dragged before another: the new order", t);
  await sleep(600);
  const order = await ev(`(async () => { await window.__sbChatStore?.flush(); const s = await window.__sbChatStore.read(); return s.threads.find((x) => x.id === s.current).artifacts.map((a) => a.path); })()`);
  ok("FV-drag-kept", JSON.stringify(order) === JSON.stringify(["/code.py", "/pic.png"]), "…kept with the chat", order);

  // (Copy address: the file's canonical address, on the clipboard)
  await ev(`(document.querySelector('#artifacts .pane-head [data-tab*="code.py"]').click(), true)`);
  await until(`!!${shown}?.querySelector('.place-copy')`);
  // (what is written to the clipboard, seen on its way: a headless page may not read it back)
  await ev(`(() => { const w = navigator.clipboard.writeText.bind(navigator.clipboard); navigator.clipboard.writeText = (t) => { window.__copied = t; return w(t).catch(() => {}); }; return true; })()`);
  await press(`${shown}.querySelector('.place-copy')`);
  await sleep(300);
  const clip = await ev(`window.__copied ?? null`);
  ok("FV-copy-address", clip === "testbox:/code.py", "Copy address: the file's address, copied", clip);

  // (a change in the place while the person's text isn't saved: the pane's bar asks; Keep mine writes theirs over)
  await press(`[...${shown}.querySelectorAll('.place-head .mode-toggle')].find((b) => !b.hidden && /Edit/.test(b.textContent))`);
  await until(`!!${shown}?.querySelector('textarea.lf-edit')`, 5000);
  await ev(`(() => { const ta = ${shown}.querySelector('textarea.lf-edit'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); return true; })()`);
  await send("Input.insertText", { text: "# mine\n" });
  await ev(`(window.__testLoc.theirs("/code.py", "print('theirs')\\n"), true)`);
  await until(`/changed elsewhere/.test(document.querySelector('.pane-bar:not([hidden])')?.textContent ?? "")`, 8000);
  await shot("12e-conflict-bar");
  ok("FV-text-conflict", (await ev(`window.__testLoc.text("/code.py")`)) === "print('theirs')\n", "code edited here, changed there: the bar asks, nothing written over theirs");
  await press(`[...document.querySelectorAll('.pane-bar button')].find((b) => /Keep mine/.test(b.textContent))`);
  await until(`window.__testLoc.text("/code.py").endsWith("# mine\\n")`, 8000);
  ok("FV-text-keep-mine", await ev(`document.querySelector('.pane-bar').hidden`), "Keep mine: written over theirs, the bar gone");

  // (the notebook again: an agent's change to its file shown live, in place; then a change its save meets, asked)
  await press(row("notes.ipynb"));
  await until(`!!${shown}?.querySelector('[data-nb=runall]') && !!${shown}?.querySelector('.nb-root .cell')`, 20000);
  await ev(`(window.__testLoc.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 1"], ["c2", "y = x + 1"]]))}), true)`);
  await until(`[...${shown}.querySelectorAll('.nb-root .cell textarea')].map((t) => t.value).join("|") === "x = 1|y = x + 1"`, 10000);
  ok("FV-nb-live", (await ev(`document.querySelector('.pane-bar').hidden`)) === true, "an agent's change to the notebook's file: shown live, in place, nothing asked");
  // (theirs changed with no word of it, then an edit here: its save meets the change, and the bar asks)
  await ev(`(window.__testLoc.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 5"]]))}, true), true)`);
  await ev(`(() => { const ta = ${shown}.querySelector('.nb-root .cell textarea'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); return true; })()`);
  await send("Input.insertText", { text: "0" });
  await until(`/changed elsewhere/.test(document.querySelector('.pane-bar:not([hidden])')?.textContent ?? "")`, 10000);
  const bar = await ev(`[...document.querySelectorAll('.pane-bar button')].map((b) => b.textContent)`);
  ok("FV-nb-conflict", bar.some((x) => /Keep mine/.test(x)) && bar.some((x) => /Reload theirs/.test(x)) && /x = 5/.test(await ev(`window.__testLoc.text("/notes.ipynb")`)), "a notebook edited here, changed there: the bar asks (Keep mine / Reload theirs), theirs untouched", bar);
  await shot("12f-notebook-conflict");
  await press(`[...document.querySelectorAll('.pane-bar button')].find((b) => /Reload theirs/.test(b.textContent))`);
  await until(`[...${shown}.querySelectorAll('.nb-root .cell textarea')].map((t) => t.value).join("|") === "x = 5"`, 10000);
  ok("FV-nb-reload-theirs", await ev(`document.querySelector('.pane-bar').hidden`), "Reload theirs: the file as it is now, the bar gone");
  ok("FV-nb-guard-clear", !(await ev(`(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })()`)), "nothing unsaved: leaving the page isn't held");

  // (This browser's notebook beside a chat: the same toolbar, over production's notebook pane; its head ⇱ and ✕)
  await ev(`(async () => { const R = globalThis[Symbol.for("sagebrush.file-locations.v1")]; await R.registered.get("browser").createByPerson("/Mine.ipynb", new TextEncoder().encode(${JSON.stringify(nb([["m1", "z = 3"]]))})); return true; })()`);
  await until(`!!${row("Mine.ipynb", "browser")}`, 10000);
  await press(row("Mine.ipynb", "browser"));
  await until(`!!${shown}?.querySelector('[data-nb=runall]') && ${shown}?.querySelector('.nb-root .cell textarea')?.value === "z = 3"`, 20000);
  const mine = await ev(`(() => { const h = ${shown}; return { where: h.querySelector('.hnb-where')?.textContent, notice: !!h.querySelector('.nb-notice'), title: h.querySelector('.hnb-where')?.title, at: h.querySelector('.place-head .place-where')?.textContent, head: [...document.querySelectorAll('#artifacts .pane-head > button')].map((b) => b.textContent) }; })()`);
  ok("FV-browser-nb", /^Runs in this browser/.test(mine.where ?? "") && !mine.notice && /full notebook access/.test(mine.title ?? "") && /This browser/.test(mine.at ?? ""), "This browser's notebook beside a chat: the same toolbar and line (its notice in the line's words)", mine);
  ok("FV-browser-head", JSON.stringify(mine.head) === JSON.stringify(["⇱", "✕"]), "…its pane head: ⇱ (to Home) and ✕, as the prototype's for this browser's files", mine.head);
  // (its toolbar and cells flush with the pane, as the prototype's: no inset of the notebook's own)
  const inset = await ev(`(() => { const h = ${shown}, bar = h.querySelector('.hnb-bar'), hnb = h.querySelector('.hnb'); return { pad: hnb ? getComputedStyle(hnb).paddingLeft : null, dx: bar ? Math.round(bar.getBoundingClientRect().left - h.getBoundingClientRect().left) : null }; })()`);
  ok("FV-nb-flush", inset.pad === "0px" && inset.dx === 0, "This browser's notebook beside a chat: its toolbar flush with the pane's left edge", inset);

  // (its toolbar stays as the notebook is scrolled, over the cells; back at the top it's where it was)
  await ev(`(async () => { const R = globalThis[Symbol.for("sagebrush.file-locations.v1")]; await R.registered.get("browser").createByPerson("/Long.ipynb", new TextEncoder().encode(${JSON.stringify(nb(Array.from({ length: 40 }, (_, i) => ["l" + i, "x" + i + " = " + i])))})); return true; })()`);
  await until(`!!${row("Long.ipynb", "browser")}`, 10000);
  await press(row("Long.ipynb", "browser"));
  await until(`${shown}?.querySelectorAll('.nb-root .cell').length === 40 && !!${shown}.querySelector('[data-nb=runall]')`, 20000);
  const stays = await ev(`(async () => { const h = ${shown}, bar = h.querySelector('.hnb-bar'), top = () => Math.round(bar.getBoundingClientRect().top - h.getBoundingClientRect().top), first = top(), frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); h.scrollTop = 900; await frame(); const b = h.querySelector('[data-nb=runall]').getBoundingClientRect(), r = { first, scrolled: h.scrollTop, top: top(), shadow: bar.classList.contains('stuck'), hit: document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.dataset?.nb }; h.scrollTop = 0; await frame(); return { ...r, back: top(), flat: !bar.classList.contains('stuck') }; })()`);
  ok("FV-nb-bar-stays", stays.scrolled >= 800 && stays.top === 0 && stays.hit === "runall" && stays.shadow && stays.back === stays.first && stays.flat, "a long notebook scrolled down: its toolbar stays at the top of the pane, over the cells", stays);
  await press(row("Mine.ipynb", "browser"));
  await until(`${shown}?.querySelector('.nb-root .cell textarea')?.value === "z = 3"`, 20000);

  // (what's in it starts where the file's name does, and ends where the head's buttons do)
  const edges = await ev(`(() => { const h = ${shown}, l = (s) => Math.round(h.querySelector(s).getBoundingClientRect().left), bar = h.querySelector('.hnb-bar').getBoundingClientRect(), last = [...h.querySelectorAll('.hnb-bar > *')].filter((e) => e.offsetParent).at(-1).getBoundingClientRect(); return { name: l('.place-name'), run: Math.min(l('[data-nb=runall]')), where: l('.hnb-where'), right: Math.round(bar.right - last.right) }; })()`);
  ok("FV-nb-edges", Math.abs(edges.run - edges.name) <= 1 && Math.abs(edges.where - edges.name) <= 1 && edges.right >= 17, "…and what's in it in line with the file's name", edges);

  // (This browser's files from the tree, as another place's: a single click a preview tab (in italics) that the next
  //  single click replaces, a double click or an edit keeps it; a tab closed beside the chat (its artifact kept with the
  //  chat, #1792) and its file clicked again: a preview again, in the preview tab's place, not a kept tab beside it)
  const mineTabs = async () => (await tabs()).filter((x) => /Mine\./.test(x.title));
  const onTab = (name) => `[...document.querySelectorAll('#artifacts .pane-head [data-tab]')].some((t) => t.classList.contains('on') && t.textContent.includes(${JSON.stringify(name)}))`;
  t = await mineTabs();
  ok("FV-browser-preview", t.length === 1 && t[0].preview && t[0].on, "This browser's notebook from a single click: a preview tab", t);
  await ev(`(async () => { const R = globalThis[Symbol.for("sagebrush.file-locations.v1")]; await R.registered.get("browser").createByPerson("/Mine.md", new TextEncoder().encode("# Mine\\n")); return true; })()`);
  await until(`!!${row("Mine.md", "browser")}`, 10000);
  await press(row("Mine.md", "browser"));
  await until(onTab("Mine.md"), 10000);
  t = await mineTabs();
  ok("FV-browser-preview-replaced", t.length === 1 && /Mine\.md/.test(t[0].title) && t[0].preview, "…the next single click replaces it", t);
  await dbl(row("Mine.md", "browser"));
  await until(`!document.querySelector('#artifacts .tab.preview.on')`, 5000);
  t = await mineTabs();
  ok("FV-browser-pin", t.length === 1 && !t[0].preview, "…a double click keeps it", t);
  await press(`document.querySelector('#artifacts .tab-x[data-close="/Mine.md"]')`);
  await until(`!${onTab("Mine.md")}`, 10000);
  await press(row("Mine.md", "browser"));
  await until(onTab("Mine.md"), 10000);
  t = await mineTabs();
  ok("FV-browser-reopen-preview", t.length === 1 && t[0].preview, "a tab closed beside the chat, its file clicked again: a preview tab again, not a kept one", t);
  await press(row("Mine.ipynb", "browser"));
  await until(`${onTab("Mine.ipynb")} && ${shown}?.querySelector('.nb-root .cell textarea')?.value === "z = 3"`, 20000);
  t = await mineTabs();
  ok("FV-browser-reopen-replaced", t.length === 1 && /Mine\.ipynb/.test(t[0].title) && t[0].preview, "…which the next single click replaces", t);
  await ev(`(() => { const ta = ${shown}.querySelector('.nb-root .cell textarea'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); return true; })()`);
  await send("Input.insertText", { text: " " });
  await until(`!document.querySelector('#artifacts .tab.preview.on')`, 5000);
  ok("FV-browser-edit-pins", true, "…an edit in it keeps it");
  // (This browser's .tex beside a chat, as the prototype has its files: source and PDF side by side, File ▾, no Terminal)
  await ev(`(async () => { const R = globalThis[Symbol.for("sagebrush.file-locations.v1")]; await R.registered.get("browser").createByPerson("/Mine.tex", new TextEncoder().encode(${JSON.stringify(FILES["/paper.tex"].replace("on a machine", "in this browser"))})); return true; })()`);
  await until(`!!${row("Mine.tex", "browser")}`, 10000);
  await press(row("Mine.tex", "browser"));
  await until(`${onTab("Mine.tex")} && /in this browser/.test(${shown}?.querySelector('iframe.tex-frame')?.contentDocument?.querySelector('.tex-page .tex-src')?.value ?? "")`, 40000);
  tx = await texUi();
  ok("FV-browser-tex", tx.both && tx.view === "both" && tx.left && tx.right && tx.file && !tx.terminal, "This browser's .tex beside a chat: source and PDF side by side, File ▾, no Terminal", tx);
  t = await mineTabs();
  ok("FV-browser-tex-tab", t.length === 2 && /Mine\.ipynb/.test(t[0].title) && !t[0].preview && /Mine\.tex/.test(t[1].title) && t[1].preview, "…in a preview tab beside the kept notebook", t);
  await sleep(1500);
  await shot("12f-browser-tex-beside-chat");
  await press(`document.querySelector('#artifacts .pane-head [data-tab="/Mine.ipynb"]')`);
  await until(`${onTab("Mine.ipynb")} && !!${shown}?.querySelector('[data-nb=runall]')`, 10000);

  // (a notebook in a language this pane doesn't run, GNU Octave: nothing done in it replaces a saved output, nor does an
  //  automatic rerun: a cell deleted, read by one that also reads one in a cycle; code Sagebrush's parser can't read, said over it)
  {
    const oct = JSON.parse(nb([["o1", "b = 1"], ["o2", "d = e + 1"], ["o3", "e = d + 1"], ["o4", "f = b + d"], ["o5", "g = 3 ** 2"]]));
    oct.metadata = { kernelspec: { name: "octave", display_name: "Octave", language: "octave" }, sagebrush: { mode: "octave" } };
    oct.cells.forEach((c, i) => Object.assign(c, { execution_count: i + 1, outputs: [{ output_type: "stream", name: "stdout", text: ["SAVED-" + c.id + "\n"] }] }));
    await ev(`(async () => { const R = globalThis[Symbol.for("sagebrush.file-locations.v1")]; await R.registered.get("browser").createByPerson("/Oct.ipynb", new TextEncoder().encode(${JSON.stringify(JSON.stringify(oct))})); return true; })()`);
    await until(`!!${row("Oct.ipynb", "browser")}`, 10000);
    await press(row("Oct.ipynb", "browser"));
    const cellsNow = () => ev(`[...${shown}.querySelectorAll('.nb-root .cell')].map((c) => ({ code: c.querySelector('textarea')?.value, out: c.querySelector('.out')?.textContent, said: c.querySelector('.problem')?.textContent ?? null }))`);
    await until(`/SyntaxError/.test(${shown}?.querySelector('.nb-root .cell:last-child .problem')?.textContent ?? "")`, 30000);
    await press(`${shown}.querySelector('.nb-root .cell [data-a=del]')`);
    await until(`${shown}.querySelectorAll('.nb-root .cell').length === 4`, 10000);
    await sleep(2500);
    const left = await cellsNow();
    ok("FV-octave-outputs", left.map((c) => c.out).join("") === "SAVED-o2\nSAVED-o3\nSAVED-o4\nSAVED-o5\n" && /in a cycle/.test(left[0].said) && /SyntaxError/.test(left[3].said), "a GNU Octave notebook beside a chat, a cell deleted: the others keep their saved outputs, an error said over each cell that has one", left);
    // (…and another place's: Run, Run all and a cell deleted; the file keeps every output)
    await ev(`(async () => { const R = globalThis[Symbol.for("sagebrush.file-locations.v1")]; await R.registered.get("machine:test").create("/There.ipynb", new TextEncoder().encode(${JSON.stringify(JSON.stringify(oct))})); return true; })()`);
    await until(`!!${row("There.ipynb")}`, 10000);
    await press(row("There.ipynb"));
    await until(`/SyntaxError/.test(${shown}?.querySelector('.nb-root .cell:last-child .problem')?.textContent ?? "") && ${shown}?.querySelector('.place-head .place-name')?.textContent === "There.ipynb"`, 30000);
    const warned = () => ev(`[...${shown}.querySelectorAll('*')].some((e) => !e.children.length && e.getClientRects().length && /GNU Octave/.test(e.textContent) && /run/.test(e.textContent) && !e.closest('.nb-root'))`);
    await press(`${shown}.querySelector('.nb-root .cell:nth-child(1) [data-a=run]')`);
    await sleep(1000);
    const word = await warned();
    await press(`${shown}.querySelector('[data-nb=runall]')`);
    await sleep(1000);
    const ran = (await cellsNow()).map((c) => c.out).join("");
    await press(`${shown}.querySelector('.nb-root .cell [data-a=del]')`);
    await until(`JSON.parse(__testLoc.text("/There.ipynb")).cells.length === 4`, 15000);
    await sleep(2500);
    const there = await cellsNow(), file = await ev(`JSON.parse(__testLoc.text("/There.ipynb")).cells.map((c) => (c.outputs ?? []).map((o) => [].concat(o.text ?? o.evalue ?? "?").join("")).join("")).join("")`);
    ok("FV-octave-elsewhere", word && ran === "SAVED-o1\nSAVED-o2\nSAVED-o3\nSAVED-o4\nSAVED-o5\n" && there.map((c) => c.out).join("") === "SAVED-o2\nSAVED-o3\nSAVED-o4\nSAVED-o5\n" && file === "SAVED-o2\nSAVED-o3\nSAVED-o4\nSAVED-o5\n", "a machine's GNU Octave notebook: Run and Run all refused, said, a cell deleted; every other saved output kept, in the page and in the file", { word, ran, there, file });
    // (more tabs than a narrow window holds)
    await size(300);
    const inSight = async (name) => { await press(`[...document.querySelectorAll('#artifacts .pane-head [data-tab]')].find((t) => t.textContent.includes(${JSON.stringify(name)}))`); await until(onTab(name), 10000); return ev(`(() => { const b = document.querySelector('#artifacts .tabs'), r = b.getBoundingClientRect(), t = b.querySelector('.tab-wrap.on').getBoundingClientRect(), x = b.querySelector('.tab-wrap.on .tab-x').getBoundingClientRect(); return { more: b.scrollWidth > b.clientWidth, whole: t.left >= r.left - 1 && x.right <= r.right + 1, bar: [r.left, r.right], tab: [t.left, x.right] }; })()`); };
    const first = await inSight("Mine.ipynb"), last = await inSight("There.ipynb");
    ok("FV-tab-in-sight", last.more && last.whole && first.whole, "more tabs than fit: the one shown is all in sight, its ✕ too", { first, last });
    await size(1400);
    await press(`document.querySelector('#artifacts .pane-head [data-tab="/Mine.ipynb"]')`);
    await until(`${onTab("Mine.ipynb")} && !!${shown}?.querySelector('[data-nb=runall]')`, 10000);
  }

  // (⇱: the file in Home at full width, among Home's tabs)
  await press(`document.querySelector('#to-home')`);
  await until(`document.body.classList.contains('file-main') && !!${shown}?.querySelector('[data-nb=runall]')`, 15000);
  const home = await ev(`({ main: document.body.classList.contains('file-main'), tabs: [...document.querySelectorAll('#artifacts .pane-head [data-tab]')].map((t) => t.textContent.trim()), url: location.search })`);
  ok("FV-to-home", home.main && home.tabs.some((x) => /Mine\.ipynb/.test(x)) && /home/.test(home.url), "⇱: the notebook in Home, at full width, among Home's tabs", home);
  await shot("16b-notebook-in-home");
  // (in Home, another place's files too, from the tree: a notebook with its toolbar, a .tex with its source and PDF side
  //  by side)
  await press(row("notes.ipynb"));
  await until(`document.body.classList.contains('file-main') && !!${shown}?.querySelector('[data-nb=runall]') && ${shown}?.querySelector('.place-head .place-name')?.textContent === "notes.ipynb"`, 15000);
  ok("FV-home-place-nb", true, "another place's notebook in Home, with its toolbar");
  await press(row("paper.tex"));
  await until(`/view=both/.test(${shown}?.querySelector('iframe.tex-frame')?.src ?? "")`, 10000);
  ok("FV-tex-wide", true, "a .tex in Home: its page asked for the source and the PDF side by side (view=both)");
  await until(`/Hello/.test(${shown}.querySelector('iframe.tex-frame').contentDocument?.querySelector('.tex-page .tex-src')?.value ?? "")`, 40000);
  await sleep(1500);
  await shot("17-tex-in-home");
  ok("FV-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  // ---- what a file's view may not do: cut text off, say what isn't so, or jump
  await fresh(1440, "&ui=next");
  await register();
  const pdf = (words) => {
    const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R 3 0 R] /Count 2 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>", `<< /Length ${30 + words.length} >>\nstream\nBT /F1 24 Tf 40 100 Td (${words}) Tj ET\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
    let out = "%PDF-1.4\n";
    const at = objs.map((o, i) => { const a = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return a; }), x = out.length;
    return out + `xref\n0 6\n0000000000 65535 f \n${at.map((a) => String(a).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  };
  // (more of its files than the Files list holds; it can go away, and come back)
  await ev(`(() => {
    const R = globalThis[Symbol.for("sagebrush.file-locations.v1")], loc = R.registered.get("machine:test"), T = window.__testLoc, enc = new TextEncoder(), subs = new Set();
    for (let i = 10; i < 50; i++) T.files.set("/z" + i + ".txt", { b: enc.encode("file " + i + "\\n"), v: 1 });
    T.files.set("/words.md", { b: enc.encode("# Words\\n\\nSome of them.\\n"), v: 1 });
    T.files.set("/doc.pdf", { b: enc.encode(${JSON.stringify(pdf("One"))}), v: 1 });
    const { read, list, versions, onChange } = loc, away = () => { if (T.away) throw Object.assign(new Error("Can't reach it"), { code: "offline" }); };
    R.registered.set(loc.id, Object.assign({ ...loc }, {
      status: () => (T.away ? "offline" : "online"), writable: () => !T.away,
      onChange: (cb, p) => { subs.add(cb); const off = onChange(cb, p); return () => { subs.delete(cb); off(); }; },
      async read(p) { away(); return read(p); },
      async list(d) { away(); return list(d); }, async versions(ps) { away(); return versions(ps); },
      async reach() { return !T.away; },
    }));
    T.go = (off) => { T.away = off; for (const f of [...R.watchers]) f(); for (const f of [...subs]) f(); };
    T.go(false);
    return true;
  })()`);
  await until(`!!${row("words.md")}`, 10000);

  // (a PDF: page 2 of it, then a newer version: at page 2 still, the old pages shown until it's drawn)
  const pages = `${shown}?.querySelector('.host-pages')`, onPage = `${pages}?.querySelector('.sbpdf-bar')?.textContent ?? ""`;
  await press(row("doc.pdf"));
  ok("FV-pdf", await until(`!!${pages}?.querySelector('canvas')?.width && /Page 1 of 2/.test(${onPage})`, 20000).catch(() => false), "a place's PDF: its pages drawn in the pane", await ev(`${shown}?.textContent.slice(0, 200)`));
  await press(`[...${pages}.querySelectorAll('button')].find((b) => /Next/.test(b.textContent))`);
  await until(`/Page 2 of 2/.test(${onPage})`, 10000);
  await ev(`(() => { window.__old = ${pages}; window.__bare = 0; new MutationObserver(() => { if (!${pages}) window.__bare++; }).observe(${shown}, { childList: true, subtree: true }); window.__testLoc.theirs("/doc.pdf", ${JSON.stringify(pdf("Two words"))}); return true; })()`);
  ok("FV-pdf-newer", await until(`!!${pages} && ${pages} !== window.__old && !window.__old.isConnected && /Page 2 of 2/.test(${onPage})`, 20000).catch(() => false) && (await ev(`window.__bare`)) === 0, "…written again: the new one in its place, at the same page, the old one shown till then", await ev(`[window.__bare, ${onPage}]`));
  await ev(`(window.__testLoc.theirs("/doc.pdf", "%PDF-1.4 half"), true)`);
  await sleep(1500);
  ok("FV-pdf-half", /Page 2 of 2/.test(await ev(onPage)), "…half written: the pages before it stay", await ev(`${shown}?.textContent.slice(0, 200)`));
  ok("FV-pdf-half-said", /newest version can't be shown/.test(await ev(`${shown}?.querySelector('.place-head')?.textContent ?? ""`)), "…and it's said that they are", await ev(`${shown}?.querySelector('.place-head')?.textContent`));
  // (gone while a version of it is still being drawn (its worker held here till then): that one isn't put over the reason;
  //  back again: its pages, where they were)
  await ev(`(() => { const W = window.Worker; window.__held = []; window.Worker = class extends W { postMessage(...a) { if (window.__held) window.__held.push(() => super.postMessage(...a)); else super.postMessage(...a); } }; window.__testLoc.theirs("/doc.pdf", ${JSON.stringify(pdf("Three"))}); return true; })()`);
  await until(`window.__held.length > 0`, 10000);
  await ev(`(() => { const T = window.__testLoc, f = T.files.get("/doc.pdf"); T.files.delete("/doc.pdf"); T.go(false); window.__back = () => { T.files.set("/doc.pdf", f); T.go(false); }; return true; })()`);
  const lost = await until(`/Couldn't read it/.test(${shown}?.textContent ?? "")`, 10000).catch(() => false);
  await ev(`(() => { const h = window.__held; window.__held = null; for (const f of h) f(); return true; })()`);
  await sleep(1500);
  ok("FV-pdf-gone", !!lost && await ev(`/Couldn't read it/.test(${shown}?.textContent ?? "") && !${pages}`), "a PDF gone while its new version is being drawn: said, its pages not put back over that", await ev(`${shown}?.textContent.slice(0, 200)`));
  await ev(`(window.__back(), true)`);
  ok("FV-pdf-back", await until(`!!${pages}?.querySelector('canvas')?.width && /Page 2 of 2/.test(${onPage})`, 20000).catch(() => false), "…there again: its pages, at the page it was at", await ev(`${shown}?.textContent.slice(0, 200)`));

  // (✎ Edit on a Markdown file: typed at once, and the line being written all there to read)
  await press(row("words.md"));
  await until(`/Some of them/.test(${shown}?.textContent ?? "")`, 10000);
  const top = `(() => { const e = [...${shown}.querySelectorAll('p')].find((x) => /Some of them/.test(x.textContent)), r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().top; })()`, read = await ev(top);
  await press(`[...${shown}.querySelectorAll('.place-head .mode-toggle')].find((b) => !b.hidden && /Edit/.test(b.textContent))`);
  await until(`!!${shown}.querySelector('.mb-edit textarea, .mb')`, 5000);
  ok("FV-md-still", Math.abs((await ev(top)) - read) < 1, "✎ Edit on a Markdown file: its words stay where they are", { read, now: await ev(top) });
  await send("Input.insertText", { text: "My " });
  ok("FV-md-caret", await until(`/^My # Words/.test(window.__testLoc.text("/words.md"))`, 5000).catch(() => false), "✎ Edit on a Markdown file: what's typed next is written in it", await ev(`window.__testLoc.text("/words.md")`));
  const line = await ev(`(() => { const e = ${shown}.querySelector('.mb-edit'), p = e?.querySelector('pre'), c = p && getComputedStyle(p); return e && { box: e.clientHeight, text: p.scrollHeight, bg: c.backgroundColor }; })()`);
  ok("FV-md-line", !!line && line.text <= line.box + 1 && /, 0\)$/.test(line.bg), "…the block being written isn't cut off, nor on grey", line);

  // (the place away: the list stays where it is when the place is back)
  const list = `(() => { let e = ${row("words.md")} ?? ${row("z20.txt")}; while (e && !/auto|scroll/.test(getComputedStyle(e).overflowY)) e = e.parentElement; return e; })()`;
  await ev(`(window.__list = ${list}, window.__list.scrollTop = 300, window.__testLoc.go(true), true)`);
  await until(`${row("z20.txt")}?.classList.contains("off") || /offline/i.test(document.querySelector("#side-files-body").textContent)`, 5000).catch(() => {});
  await ev(`(${row("z20.txt")}.focus(), true)`);
  const before = await ev(`window.__list.scrollTop`);
  await ev(`(window.__testLoc.go(false), true)`);
  await until(`!${row("z20.txt")}?.classList.contains("off")`, 5000);
  await sleep(700);
  ok("FV-back-still", before > 100 && (await ev(`window.__list.scrollTop`)) === before, "…back: the Files list where it was scrolled to", { before, now: await ev(`window.__list.scrollTop`) });

  // (a 3D view: its file's head as any file's)
  await ev(`(async () => { const R = globalThis[Symbol.for("sagebrush.file-locations.v1")]; await R.registered.get("browser").createByPerson("/Mine.space.json", new TextEncoder().encode(JSON.stringify({ format: "sagebrush-space", version: 1, title: "", nodes: [], edges: [] }))); return true; })()`);
  await until(`!!${row("Mine.space.json", "browser")}`, 10000);
  await press(row("Mine.space.json", "browser"));
  ok("FV-3d-head", await until(`${shown}?.querySelector('.space-frame') && ${shown}.querySelector('.place-head .place-name')?.textContent === "Mine.space.json" && !!${shown}.querySelector('.place-head .place-copy') && !${shown}.querySelector('.file-path:not(.place-head)')`, 15000).catch(() => false), "a 3D view: its name, place and Copy address over it, as any file's", await ev(`${shown}?.innerHTML.slice(0, 300)`));

  // (a whiteboard of this browser's: the pane has the site's name and the file's, its own bar neither again)
  await ev(`(async () => { const R = globalThis[Symbol.for("sagebrush.file-locations.v1")]; await R.registered.get("browser").createByPerson("/Mine.board.json", new TextEncoder().encode(JSON.stringify({ format: "sagebrush-board", version: 1, title: "Untitled board", nodes: [], edges: [] }))); return true; })()`);
  await until(`!!${row("Mine.board.json", "browser")}`, 10000);
  await press(row("Mine.board.json", "browser"));
  const own = `(() => { const d = ${shown}?.querySelector(".board-frame")?.contentDocument, at = (k) => d?.querySelector('#board [data-sbb="' + k + '"]'), vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility === "visible"; return { there: !!at("title") && !!at("home"), brand: vis(at("home")), title: vis(at("title")) && at("title").textContent.trim() }; })()`;
  ok("FV-board-bar", await until(`((b) => b.there && !b.brand && (!b.title || b.title === "Mine"))(${own})`, 20000).catch(() => false), "a whiteboard in the pane: no second brand, no \"Untitled\" for a name", await ev(own));
  ok("FV-views-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  // ---- the classic UI: its pane head as it was
  await fresh(1440, "&ui=classic");
  ok("FV-classic", (await ev(`document.body.classList.contains('ui-next')`)) === false, "the classic UI is the one shown");
  ok("FV-classic-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped):", e?.stack ?? e);
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
process.exit(code);
