// ci: web-artifacts-files.1 order=23 runner=bun chrome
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
import { CLOUD_KIND } from "../cloud-volume/location.ts";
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
// (a headless Chrome on a machine without a mouse says "(hover: none)": it's started as beside one)
const MOUSE = "--blink-settings=primaryPointerType=4,availablePointerTypes=4,primaryHoverType=2,availableHoverTypes=2";
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", MOUSE, "--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--hide-scrollbars", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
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
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.exception?.description ?? JSON.stringify(r.exceptionDetails)}\n  in: ${expression}`); return r.result?.value; };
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
    let gen = 1; const subs = new Set(), had = new Map();
    const sha = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
    const tell = () => { for (const f of [...subs]) f(); };
    const entry = (p, f) => ({ path: p, kind: "file", size: f.b.length, mtime_ms: 0, version: String(f.v) });
    const loc = {
      id: "machine:test", label: "Test machine", kind: "machine", caps: {}, place: { name: "testbox" },
      writable: () => true, status: () => "online", onChange: (cb) => (subs.add(cb), () => subs.delete(cb)),
      recent: async (p) => had.get(p) ?? null,
      async list(dir) { return dir === "/" ? [...files].map(([p, f]) => entry(p, f)) : []; },
      // (a file that's gone: in the words of a host's own answer)
      async read(p) { const f = files.get(p); if (!f) throw Object.assign(new Error("no such file"), { code: "not_found" }); const r = { bytes: f.b.slice(), version: String(f.v), sha256: await sha(f.b) }; if (/\.space\.json$/.test(p)) had.set(p, r); return r; },
      async versions(ps) { return ps.map((p) => files.has(p) ? { path: p, version: String(files.get(p).v) } : { path: p, missing: true }); },
      async writeIfUnchanged(p, bytes, base) { const f = files.get(p); if (!f) return { missing: true }; const now = await sha(f.b); if (now !== base) return { conflict: true, current: { version: String(f.v), sha256: now } }; f.b = bytes.slice(); f.v = ++gen; window.__testLoc.writes++; tell(); return { ok: true, version: String(f.v), sha256: await sha(f.b) }; },
      async create(p, bytes) { if (window.__slow) await new Promise((r) => setTimeout(r, window.__slow)); if (files.has(p)) throw Object.assign(new Error("exists"), { code: "exists" }); files.set(p, { b: bytes.slice(), v: ++gen }); tell(); return entry(p, files.get(p)); },
      async rename(a, b) { if (files.has(b)) throw Object.assign(new Error("exists"), { code: "exists" }); files.set(b, files.get(a)); files.delete(a); had.delete(a); tell(); return entry(b, files.get(b)); },
      async trash() { throw new Error("no"); }, mkdir: async () => { throw new Error("no"); }, async unlink() {},
    };
    window.__testLoc = { files, writes: 0, text: (p) => new TextDecoder().decode(files.get(p).b), theirs: (p, t, quiet) => { const f = files.get(p); f.b = enc.encode(t); f.v = ++gen; if (!quiet) tell(); } };
    const R = globalThis[Symbol.for("sagebrush.file-locations.v1")];
    R.registered.set(loc.id, loc); for (const f of [...R.watchers]) f();
    return true;
  })()`);
  const row = (name, loc = "machine:test") => `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => r.dataset.place === ${JSON.stringify(loc)} && !r.classList.contains('ft-place') && r.querySelector('.ft-name')?.textContent === ${JSON.stringify(name)})`;
  // (the list may be drawn again at this moment: the row is waited for)
  const press = async (sel) => { await until(`!!${sel}`, 10000); return ev(`(${sel}.click(), true)`); };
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
  const head = await ev(`(() => { const h = document.querySelector('#artifacts .pane-head'); return { ids: [...h.querySelectorAll('button, a')].filter((b) => !b.closest('.tabs') && b.checkVisibility()).map((b) => b.id), text: [...h.querySelectorAll('button')].filter((b) => !b.closest('.tabs') && b.checkVisibility()).map((b) => b.textContent) }; })()`);
  ok("FV-pane-head", JSON.stringify(head.ids) === JSON.stringify(["mark-file", "full", "close"]) && JSON.stringify(head.text) === JSON.stringify(["", "⤢", "✕"]), "the pane head as the prototype's: the tab, then its bookmark, ⤢ and ✕ (no Open ↗, no ⧉)", head);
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
  // (as wide as a phone: the bar's rows end inside it)
  const narrow = await ev(`(async () => { const f = ${shown}.querySelector('iframe.tex-frame'), was = f.style.cssText; f.style.cssText += ";width:360px;max-width:none;flex:none"; await new Promise((r) => setTimeout(r, 300)); const w = f.contentWindow.innerWidth, past = [...f.contentDocument.querySelectorAll('.tex-head button')].filter((b) => b.offsetParent && b.getBoundingClientRect().right > w).map((b) => b.textContent); f.style.cssText = was; return { w, past }; })()`);
  ok("FV-tex-narrow", narrow.w === 360 && !narrow.past.length, "…360 px wide: every button of its bar is in sight", narrow);
  // (on a dark system: dark, as the page around it is; and its bar begins where the pane does)
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
  const barLook = await ev(`(() => { const d = ${shown}.querySelector('iframe.tex-frame').contentDocument, s = d.defaultView.getComputedStyle(d.querySelector('.tex-head')); return { dark: matchMedia("(prefers-color-scheme: dark)").matches, bar: Math.max(...s.backgroundColor.match(/\\d+/g).slice(0, 3)), left: s.paddingLeft }; })()`);
  await send("Emulation.setEmulatedMedia", { features: [] });
  ok("FV-tex-light", barLook.dark && barLook.bar < 90 && barLook.left === "12px", "…dark on a dark system, as the page around it is, its bar from the pane's edge on", barLook);
  // (an answer about a file stands for a moment, never over a write: changed there with no word of it, the write from the
  //  old text is refused, and what the page reads next is the text that is there. Asked as the frame's page asks, of a file
  //  beside the document: a write of the document itself keeps its tab)
  const texFrame = (await send("Page.getFrameTree")).frameTree.childFrames.find((f) => /place=1/.test(f.frame.url)).frame;
  const { executionContextId: contextId } = await send("Page.createIsolatedWorld", { frameId: texFrame.id });
  const asks = async (op, more = "{}") => {
    const r = await send("Runtime.evaluate", { contextId, awaitPromise: true, returnByValue: true, expression: `(async () => { const id = "check-" + Math.random(), fid = new URLSearchParams(location.search).get("tex");
      const said = new Promise((r) => addEventListener("message", function f(e) { if (e.data?.id !== id) return; removeEventListener("message", f); r(e.data.value); }));
      parent.postMessage({ t: "place", fid, id, op: ${JSON.stringify(op)}, path: "/code.py", ...(${more}) }, location.origin);
      const v = await said; return v.bytes ? { text: new TextDecoder().decode(v.bytes), etag: v.etag } : v; })()` });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };
  const old = await asks("read");
  await ev(`(window.__testLoc.theirs("/code.py", ${JSON.stringify(old.text + "# theirs\n")}, true), true)`);
  const refused = await asks("write", `{ etag: ${JSON.stringify(old.etag)}, bytes: new TextEncoder().encode("mine") }`), after = await asks("read");
  ok("FV-tex-asked-again", refused.conflict === true && after.text === old.text + "# theirs\n", "a write refused as the file changed there: read again at once, it's the text that is there, not the answer from before", { refused, after });
  await ev(`(window.__testLoc.theirs("/code.py", ${JSON.stringify(old.text)}, true), true)`);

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
  // (an .html: the page it is, in the frame that has no way out (test-html-page.mjs tries them), under a bar of ours; its
  //  source by a press; edited as any text, and drawn anew when it changes there)
  await ev(`(() => { window.__heard = []; addEventListener("message", (e) => { if (e.data?.sb === "page-frame") __heard.push(e.data.is); }); const l = window.__testLoc; l.files.set("/report.html", { b: new Uint8Array(), v: 1 }); l.theirs("/report.html", "<!doctype html><title>r</title><h1>Report</h1><p style='color:teal'>42 rows</p><script>document.body.append('ran')</script>"); return true; })()`);
  await until(`!!${row("report.html")}`, 10000);
  await press(row("report.html"));
  await until(`__heard.includes("shown") && !!${shown}?.querySelector(".html-page iframe")`, 10000);
  const htm = () => ev(`(() => { const h = ${shown}, b = [...h.querySelectorAll("button")].filter((x) => x.checkVisibility()).map((x) => x.textContent), f = h.querySelector(".html-page iframe"), r = f?.getBoundingClientRect(); return { b, bar: h.querySelector(".html-page-bar")?.innerText, sandbox: f?.getAttribute("sandbox"), high: r && Math.round(r.height), code: !!h.querySelector("pre.code-view") }; })()`);
  let page = await htm();
  ok("FV-html", page.sandbox === "allow-scripts" && page.high > 300 && /^\s*Run Scripts\s+Security\s*$/.test(page.bar) && page.b.includes("Source") && !page.code, "an .html of a place's: the page it is, under a bar with Run Scripts and Security", page);
  await shot("12h-html-page");
  await ev(`(__heard.length = 0, window.__testLoc.theirs("/report.html", "<h1>Newer</h1>"), true)`);
  ok("FV-html-newer", await until(`__heard.includes("shown")`, 8000), "…changed there: drawn anew");
  const byHand = async (x) => { await until(`!!${x}`, 8000); for (let i = 0; i < 20; i++) { const [px, py] = await ev(`(window.__had = 0, window.__hears ??= (addEventListener("pointerdown", () => { window.__had = 1; }, true), 1), ((r) => [r.x + r.width / 2, r.y + r.height / 2])(${x}.getBoundingClientRect()))`); for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: px, y: py, button: type === "mouseMoved" ? "none" : "left", clickCount: 1 }); if (await ev("window.__had")) return; await sleep(50); } throw new Error("the press never came: " + x); };
  // (its scripts: by one press, for exactly this text; in a Cloud folder, which others may write to, there's none)
  {
  const its = (n) => `<h1>Report</h1><script>parent.parent.postMessage('ran ${n}', '*')</script>`, ranNow = (n) => `(window.__said ?? []).includes("ran ${n}")`, BTN = `[...${shown}.querySelectorAll(".html-page-run")].find((b) => b.checkVisibility())`, said = async () => { await sleep(400); return ev(`${BTN}?.textContent ?? ""`); };
  const put = async (n) => { await ev(`(window.__said ??= [], window.__listens ??= (addEventListener("message", (e) => { if (typeof e.data === "string") __said.push(e.data); }), 1), __heard.length = 0, window.__testLoc.theirs("/report.html", ${JSON.stringify(its(n))}), true)`); await until(`__heard.includes("shown")`, 8000); return said(); };
  const off1 = await put(1), still = !(await ev(ranNow(1))); await byHand(BTN); const ran = await until(ranNow(1), 5000), on = await said(), off2 = await put(2);
  ok("FV-html-run", off1 === "Run Scripts" && still && ran && on === "Stop Scripts", "its scripts run by one press, not before", { off1, still, ran, on });
  ok("FV-html-run-newer", off2 === "Run Scripts" && !(await ev(ranNow(2))), "…changed since: off again", off2);
  // (at a phone's size, under a finger: what the finger meets in the middle of the button is the button, and a tap runs them)
  const phone = [];
  for (const [n, width] of [[4, 390], [5, 320]]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 700, deviceScaleFactor: 2, mobile: true }); await send("Emulation.setTouchEmulationEnabled", { enabled: true }); await put(n);
    const at = await ev(`(() => { const b = ${BTN}, sec = ${shown}.querySelector(".html-page-sec"); if (!b) return null; const r = b.getBoundingClientRect(), s = sec.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; return { x, y, met: b.contains(document.elementFromPoint(x, y)), sec: sec.contains(document.elementFromPoint(s.x + s.width / 2, s.y + s.height / 2)), high: Math.round(r.height), whole: r.left >= 0 && r.right <= s.left && s.right <= innerWidth && r.bottom <= innerHeight }; })()`);
    await shot("12h-html-phone-" + width);
    if (at) { await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at.x, y: at.y }] }); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); }
    phone.push({ width, ...at, ran: await until(ranNow(n), 5000).catch(() => false) });
  }
  ok("FV-html-phone", phone.every((p) => p.met && p.sec && p.whole && p.high >= 40 && p.ran), "on a phone: Run Scripts and Security whole in the bar, under the finger, and a tap runs the scripts", phone);
  await send("Emulation.setTouchEmulationEnabled", { enabled: false }); await size(1440);
  const CLOUD = "cloud:team";
  await ev(`(() => { const R = globalThis[Symbol.for("sagebrush.file-locations.v1")], bytes = new TextEncoder().encode(${JSON.stringify(its(3))}), mine = R.registered.get("machine:test"), file = { path: "/report.html", kind: "file", size: bytes.length, mtime_ms: 0, version: "1" }, no = async () => { throw new Error("no"); };
    R.registered.set(${JSON.stringify(CLOUD)}, { ...mine, id: ${JSON.stringify(CLOUD)}, label: "Team", kind: ${JSON.stringify(CLOUD_KIND)}, place: undefined, recent: async () => null, list: async (d) => (d === "/" ? [file] : []), read: async () => ({ bytes, version: "1", sha256: "1" }), versions: async (ps) => ps.map((path) => ({ path, version: "1" })), writeIfUnchanged: no, create: no, rename: no }); for (const f of [...R.watchers]) f(); __heard.length = 0; return true; })()`);
  if (!(await until(`!!${row("report.html", CLOUD)}`, 1500).catch(() => false))) await press(`[...document.querySelectorAll('#side-files-body .ft-row.ft-place')].find((r) => r.dataset.place === ${JSON.stringify(CLOUD)})`);
  await until(`!!${row("report.html", CLOUD)}`, 5000); await press(row("report.html", CLOUD)); await until(`__heard.includes("shown")`, 10000); const cloud = await said();
  ok("FV-html-cloud", cloud === "" && !(await ev(ranNow(3))), "…the same file in a Cloud folder: off, and no button for them", cloud);
  await ev("(__heard.length = 0, true)"); await press(row("report.html")); await until(`__heard.includes("shown") && !!${shown}?.querySelector(".html-page iframe")`, 10000);
  }
  await press(`[...${shown}.querySelectorAll("button")].find((b) => b.textContent === "Source")`);
  await until(`!!${shown}?.querySelector("pre.code-view")`, 5000); page = await htm();
  ok("FV-html-source", page.code && page.sandbox === undefined && page.b.includes("Page"), "…its source by a press, and back", page);
  await ev(`(window.__testLoc.files.delete("/report.html"), true)`);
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
  // (said over the middle of the chat, not of the window, whose middle is the file's edge)
  const said = await ev(`(() => { const t = document.querySelector("#toast:not([hidden])"), r = t?.getBoundingClientRect(), m = document.querySelector("main").getBoundingClientRect(); return r && { text: t.textContent, by: (r.left + r.right - m.left - m.right) / 2, left: r.left - m.left, right: m.right - r.right, off: Math.abs((m.left + m.right) / 2 - innerWidth / 2) }; })()`);
  ok("FV-toast", !!said && /Copied testbox/.test(said.text) && Math.abs(said.by) <= 1 && said.left >= 0 && said.right >= 0 && said.off > 50, "what the page says for a moment is in the middle of the chat", said);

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
  await until(`!!${shown}?.querySelector('[data-nb=runall]') && ${shown}?.querySelector('.nb-root .cell textarea')?.value === "z = 3" && !document.querySelector('.nb-opening')`, 20000);
  const mine = await ev(`(() => { const h = ${shown}; return { where: h.querySelector('.hnb-where')?.textContent, notice: !!h.querySelector('.nb-notice'), title: h.querySelector('.hnb-where')?.title, at: h.querySelector('.place-head .place-where')?.textContent, head: [...document.querySelectorAll('#artifacts .pane-head > button')].filter((b) => b.checkVisibility()).map((b) => b.textContent) }; })()`);
  ok("FV-browser-nb", /^Runs in this browser/.test(mine.where ?? "") && !mine.notice && /asks before it changes one/.test(mine.title ?? "") && /This browser/.test(mine.at ?? ""), "This browser's notebook beside a chat: the same toolbar and line (its notice in the line's words)", mine);
  ok("FV-browser-open", await until(`document.querySelector('#open-main:not([hidden])')?.getAttribute("href")?.startsWith("/?nb=")`, 3000).catch(() => false), "the local notebook has Open ↗ to the notebook page");
  ok("FV-browser-head", JSON.stringify(mine.head) === JSON.stringify(["", "⇱", "✕"]), "…its pane head: its bookmark, ⇱ (to Home) and ✕, as the prototype's for this browser's files", mine.head);
  // (its toolbar and cells flush with the pane, as the prototype's: no inset of the notebook's own)
  const inset = await ev(`(() => { const h = ${shown}, bar = h.querySelector('.hnb-bar'), hnb = h.querySelector('.hnb'); return { pad: hnb ? getComputedStyle(hnb).paddingLeft : null, dx: bar ? Math.round(bar.getBoundingClientRect().left - h.getBoundingClientRect().left) : null }; })()`);
  ok("FV-nb-flush", inset.pad === "0px" && inset.dx === 0, "This browser's notebook beside a chat: its toolbar flush with the pane's left edge", inset);
  // (no band of another shade, which ended before the scrollbar)
  const shades = await ev(`['.hnb-bar', '#artifacts'].map((q) => getComputedStyle((q === '#artifacts' ? document : ${shown}).querySelector(q)).backgroundColor)`);
  ok("FV-nb-bar-ground", shades[0] === shades[1], "…its toolbar on the pane's own ground", shades);

  // (its toolbar stays as the notebook is scrolled, over the cells; back at the top it's where it was)
  await ev(`(async () => { const R = globalThis[Symbol.for("sagebrush.file-locations.v1")]; await R.registered.get("browser").createByPerson("/Long.ipynb", new TextEncoder().encode(${JSON.stringify(nb(Array.from({ length: 40 }, (_, i) => ["l" + i, "x" + i + " = " + i])))})); return true; })()`);
  await until(`!!${row("Long.ipynb", "browser")}`, 10000);
  await press(row("Long.ipynb", "browser"));
  await until(`${shown}?.querySelectorAll('.nb-root .cell').length === 40 && !!${shown}.querySelector('[data-nb=runall]') && !${shown}.querySelector('.nb-opening')`, 20000);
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
  await until(`${onTab("Mine.ipynb")} && ${shown}?.querySelector('.nb-root .cell textarea')?.value === "z = 3" && !document.querySelector('.nb-opening')`, 20000);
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
    await size(280);
    const narrow = await inSight("Mine.ipynb");
    ok("FV-tab-narrow", narrow.whole, "a tab wider than the bar is all in sight too, its name cut short", narrow);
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

  {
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
  await press(`[...${pages}.querySelectorAll('button')].find((b) => b.title === "Next page")`);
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

  // (the place away: the list stays where it is when the place is back)
  await until(`!!${row("doc.pdf")}`, 10000);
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
  // (…and one of another place: the same view, over that place's file)
  const space = (more = {}, ids = ["a", "b"]) => JSON.stringify({ format: "sagebrush-space", version: 1, title: "Room", nodes: ids.map((id, i) => ({ id, kind: "note", title: "Note " + id, text: "Words.", position: [3 * i, 0, 0] })), edges: [], ...more });
  const V = `${shown}?.querySelector('.space-frame')?.contentWindow?.space3d`, spaceSaid = `${shown}?.querySelector('.place-head .saved')?.textContent`;
  await ev(`(window.__testLoc.files.set("/Room.space.json", { b: new Uint8Array(), v: 1 }), window.__testLoc.theirs("/Room.space.json", ${JSON.stringify(space())}), true)`);
  await until(`!!${row("Room.space.json")}`, 10000);
  await press(row("Room.space.json"));
  ok("FV-3d-place", await until(`${V}?.space?.nodes?.length === 2 && /Test machine/.test(${shown}.querySelector('.place-head')?.textContent)`, 30000).catch(() => false), "a space of another place: the 3D view too, not its text", await ev(`${shown}?.textContent.slice(0, 200)`));
  await ev(`(${V}.select("b"), true)`);
  ok("FV-3d-place-selected", await until(`JSON.parse(window.__testLoc.text("/Room.space.json")).selected === "b"`, 10000).catch(() => false), "…the object selected is written to its file there", await ev(`window.__testLoc.text("/Room.space.json").slice(-60)`));
  await ev(`(window.__testLoc.theirs("/Room.space.json", ${JSON.stringify(space({ selected: "b" }, ["a", "b", "c"]))}), true)`);
  ok("FV-3d-place-theirs", await until(`${V}?.space?.nodes?.length === 3 && ${V}.selection?.id === "b"`, 10000).catch(() => false), "…written there again: shown, the selection kept");
  await ev(`(window.__gone = window.__testLoc.files.get("/Room.space.json"), window.__testLoc.files.delete("/Room.space.json"), window.__testLoc.theirs("/code.py", "1"), true)`);
  const away = await until(`${spaceSaid} === "(deleted or moved)"`, 5000).catch(() => false);
  await ev(`(window.__testLoc.files.set("/Room.space.json", window.__gone), window.__testLoc.theirs("/Room.space.json", ${JSON.stringify(space({}, ["a"]))}), true)`);
  ok("FV-3d-place-back", away && (await until(`${V}?.space?.nodes?.length === 1 && !${spaceSaid}`, 10000).catch(() => false)), "…deleted there: said; there again: shown", { away, said: await ev(spaceSaid) });

  // (its machine away: the space as it was last read here, only to look at; back: read again, and edited)
  await ev(`(document.querySelector('#artifacts .tab-x[data-close="loc:machine:test:/Room.space.json"]').click(), true)`);
  await until(`!${shown}?.querySelector('.space-frame')`, 5000).catch(() => {});
  // (the view shows a file that's there again before the Files list does; a list of a machine that's away stays as it is)
  await until(`!!${row("Room.space.json")}`, 10000);
  await ev(`(window.__testLoc.go(true), window.__wrote = window.__testLoc.writes, true)`);
  await press(row("Room.space.json"));
  const D = `${shown}?.querySelector('.space-frame')?.contentDocument`, tool = (c) => ev(`(${D}.querySelector('[data-c="${c}"]').click(), true)`);
  const draw = async () => { if (await ev(`${D}.querySelector('[data-c="tools"]').hidden`)) await tool("edit"); await tool("add"); await tool("note"); return until(`${V}.unsaved`, 5000).catch(() => false); };
  const seen = await until(`${V}?.space?.nodes?.length === 1 && ${spaceSaid} === "Not connected"`, 15000).catch(() => false);
  const was3d = { seen, said: await ev(spaceSaid), pane: await ev(`${shown}?.textContent.slice(0, 200)`) };
  await ev(`(${V}?.select("a"), true)`); await sleep(700);
  ok("FV-3d-away", seen && (await ev(`${spaceSaid} === "Not connected" && window.__testLoc.writes === window.__wrote`)), "a space of a machine that's away: the copy kept here, only to look at", { ...was3d, now: await ev(spaceSaid) });
  await ev(`(window.__testLoc.go(false), true)`);
  ok("FV-3d-away-back", (await until(`!${spaceSaid}`, 10000).catch(() => false)) && (await draw()), "…back: it can be edited", await ev(spaceSaid));

  // (its file renamed with an edit in the view not saved: the same view, the edit in it, saved to the file's new name;
  //  not renamed into another kind of file, which would close the view)
  const rename = async (name, place, to) => {
    await ev(`(${row(name, place)}.focus(), true)`);
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "F2", code: "F2", windowsVirtualKeyCode: 113 });
    await until(`!!document.querySelector('#side-files-body input.ft-input')`, 5000);
    await ev(`(document.querySelector('#side-files-body input.ft-input').select(), true)`);
    await send("Input.insertText", { text: to });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
  };
  const drawn = await ev(`${V}?.space?.nodes?.length`), theSame = `${V}?.__same === 1 && ${V}.unsaved && ${V}.space.nodes.length === ${drawn}`;
  await ev(`(((v) => { v.__same = 1; })(${V}), true)`);
  await rename("Room.space.json", "machine:test", "Room.json");
  ok("FV-3d-renamed-kind", (await until(`/Unsaved changes in the 3D view/.test(document.querySelector('#toast')?.textContent)`, 5000).catch(() => false)) && (await ev(`window.__testLoc.files.has("/Room.space.json") && ${theSame}`)), "a space with an edit not saved, renamed to another kind of file: not renamed, said why, the edit still there", await ev(`[document.querySelector('#toast')?.textContent, [...window.__testLoc.files.keys()].join()]`));
  await rename("Room.space.json", "machine:test", "Hall.space.json");
  await until(`window.__testLoc.files.has("/Hall.space.json") && ${shown}?.querySelector('.place-head .place-name')?.textContent === "Hall.space.json"`, 8000).catch(() => {});
  const stays = await ev(theSame).catch(() => false);
  await tool("save").catch(() => {});
  ok("FV-3d-renamed", stays && (await until(`!${V}.unsaved && JSON.parse(window.__testLoc.text("/Hall.space.json")).nodes.length === ${drawn}`, 8000).catch(() => false)), "…renamed as a space: the edit is still in the view, and saved there", { stays, now: await ev(`[${shown}?.querySelector('.place-head')?.textContent, ${spaceSaid}, ${V}?.unsaved, ${V}?.space?.nodes?.length, [...window.__testLoc.files.keys()].join()]`).catch(String) });
  await ev(`(window.__testLoc.theirs("/Hall.space.json", ${JSON.stringify(space({}, ["a"]))}), true)`);
  ok("FV-3d-renamed-theirs", await until(`${V}?.space?.nodes?.length === 1`, 8000).catch(() => false), "…and it follows the file there");
  // (…this browser's own, in a folder that's renamed)
  await ev(`(async () => { const R = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser"); await R.mkdir("/deep"); await R.createByPerson("/deep/In.space.json", new TextEncoder().encode(${JSON.stringify(space())})); return true; })()`);
  await until(`!!${row("deep", "browser")}`, 10000); await press(row("deep", "browser"));
  await until(`!!${row("In.space.json", "browser")}`, 10000); await press(row("In.space.json", "browser"));
  await until(`${V}?.space?.nodes?.length === 2 && ${shown}.querySelector('.place-name').textContent === "In.space.json"`, 20000);
  const edited3d = await draw();
  await ev(`(((v) => { v.__same = 1; })(${V}), true)`);
  await rename("deep", "browser", "deeper");
  await until(`/deeper/.test(${shown}?.querySelector('.place-head')?.textContent)`, 8000).catch(() => {});
  const goesOn = await ev(`${V}?.__same === 1 && ${V}.unsaved && ${V}.space.nodes.length === 3`).catch(() => false);
  await tool("save").catch(() => {});
  ok("FV-3d-renamed-own", edited3d && goesOn && (await until(`globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser").read("/deeper/In.space.json").then((r) => JSON.parse(new TextDecoder().decode(r.bytes)).nodes.length === 3)`, 8000).catch(() => false)), "a space of this browser's, its folder renamed with an edit not saved: the same", { edited3d, goesOn, now: await ev(`[${shown}?.querySelector('.place-head')?.textContent, ${spaceSaid}, ${V}?.unsaved, ${D}?.body.innerText.slice(0, 600)]`).catch(String) });

  // (a whiteboard of this browser's: the pane has the site's name and the file's, its own bar neither again)
  await ev(`(async () => { const R = globalThis[Symbol.for("sagebrush.file-locations.v1")]; await R.registered.get("browser").createByPerson("/Mine.board.json", new TextEncoder().encode(JSON.stringify({ format: "sagebrush-board", version: 1, title: "Untitled board", nodes: [], edges: [] }))); return true; })()`);
  await until(`!!${row("Mine.board.json", "browser")}`, 10000);
  await press(row("Mine.board.json", "browser"));
  const own = `(() => { const d = ${shown}?.querySelector(".board-frame")?.contentDocument, at = (k) => d?.querySelector('#board [data-sbb="' + k + '"]'), vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility === "visible"; return { there: !!at("title") && !!at("home"), brand: vis(at("home")), title: vis(at("title")) && at("title").textContent.trim() }; })()`;
  ok("FV-board-bar", await until(`((b) => b.there && !b.brand && (!b.title || b.title === "Mine"))(${own})`, 20000).catch(() => false), "a whiteboard in the pane: no second brand, no \"Untitled\" for a name", await ev(own));
  ok("FV-views-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  }

  // ---- a Markdown file: read, and edited where it's read
  await fresh(1440, "&ui=next");
  await register();
  await ev(`(window.__testLoc.files.set("/words.md", { b: new TextEncoder().encode("# Words\\n\\nSome of them.\\n"), v: 1 }), true)`);
  await until(`!!${row("words.md")}`, 10000);

  // (✎ Edit on a Markdown file: typed at once, and the line being written all there to read)
  await press(row("words.md"));
  await until(`/Some of them/.test(${shown}?.textContent ?? "")`, 10000);
  const top = `(() => { const e = [...${shown}.querySelectorAll('p')].find((x) => /Some of them/.test(x.textContent)), r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().top; })()`, read = await ev(top);
  await press(`[...${shown}.querySelectorAll('.place-head .mode-toggle')].find((b) => !b.hidden && /Edit/.test(b.textContent))`);
  await until(`!!${shown}.querySelector('.me-c')`, 5000);
  ok("FV-md-still", Math.abs((await ev(top)) - read) < 1, "✎ Edit on a Markdown file: its words stay where they are", { read, now: await ev(top) });
  await send("Input.insertText", { text: "My " });
  ok("FV-md-caret", await until(`/^# My Words/.test(window.__testLoc.text("/words.md"))`, 5000).catch(() => false), "✎ Edit on a Markdown file: what's typed next is written in it, where it's read", await ev(`window.__testLoc.text("/words.md")`));

  // (every kind of block: each where it was and as large as Edit is pressed, wherever the text is scrolled to; only what's
  //  typed changes in the file, its line ends and the way it's written stay; a change made elsewhere is shown, the caret
  //  at its words; the Markdown itself from the menu)
  const toggle = `[...${shown}.querySelectorAll('.place-head .mode-toggle')].find((b) => !b.hidden && /Edit|^View$/.test(b.textContent))`, body = `${shown}.querySelector('.file-body')`;
  const many = "Title\n=====\n\nSome *text* with $x^2$, `code` and a [link](https://example.com/), and it\ngoes on in the next line.\n\n## Lists\n\n* one\n* two\n  * inner\n* three\n\n1. first\n\n2. second\n\n- [ ] to do\n- [x] done\n\n### Code\n\n```python\ndef f(x):\n    return x\n```\n\n> A quotation\n> of two lines.\n\n| a | b |\n|--|:-:|\n| 1 | $\\alpha$ |\n\n***\n\n$$\\int_0^1 x\\,dx = \\frac12$$\n\n![a dot](pic.png)\n\nBefore a long formula: $a_1 + a_2 + a_3 + a_4 + a_5 + a_6 + a_7 + a_8 + a_9 + b_1 + b_2 + b_3 + b_4 + b_5 + b_6 + b_7 + b_8 + b_9 + c_1 + c_2 + c_3 = d$, and those after it.\n\n#### Four\n\n".replaceAll("\n", "\r\n") + Array.from({ length: 40 }, (_, i) => `Paragraph ${i} of many.\r\n\r\n`).join("") + "__The end.__\r\n";
  const spots = () => ev(`(() => [...${shown}.querySelector('.place-view, .me-c').children].map((e) => { const r = e.getBoundingClientRect(); return [r.top, r.height]; }))()`);
  // (…and where the words in it begin, by the first of each piece of text, its checkboxes, pictures and formulas)
  const words = () => ev(`(() => { const at = {}, w = document.createTreeWalker(${shown}.querySelector('.place-view, .me-c'), 4); for (let t; (t = w.nextNode()); ) { const i = t.data.search(/[\\w,_]/); if (i < 0 || t.parentElement.closest(".katex, pre, .me-ch, button")) continue; const g = document.createRange(); g.setStart(t, i); g.setEnd(t, i + 1); const r = g.getBoundingClientRect(), k = t.data.slice(i).split(/\\s/)[0]; let n = 0; while (k + n in at) n++; if (r.width) at[k + n] = [r.top, r.left]; } for (const q of ["li input", "img", ".katex-html"]) w.root.querySelectorAll(q).forEach((e, i) => { const r = e.getBoundingClientRect(); at[q + i] = [r.top, r.left]; }); return at; })()`);
  // (to a tenth of a pixel, as Chrome lays it out: the ones that differ, with both)
  const apart = (x, y) => !y || Math.abs(x[0] - y[0]) > .1 || Math.abs(x[1] - y[1]) > .1;
  const where = async () => ({ blocks: await spots(), words: await words() });
  const moved = (a, b) => [...(a.blocks.length === b.blocks.length ? [] : [["blocks", a.blocks.length, b.blocks.length]]), ...a.blocks.map((x, i) => [i, x, b.blocks[i]]), ...Object.entries(a.words).map(([k, x]) => [k, x, b.words[k]])].filter(([, x, y]) => typeof x === "number" || apart(x, y));
  const text = () => ev(`window.__testLoc.text("/words.md")`), theirs = (t) => ev(`(window.__testLoc.theirs("/words.md", ${JSON.stringify(t)}), true)`);
  // (KaTeX's fonts come 700 ms after they are asked for: a formula is shown once they're there, and nothing moves after)
  const paused = cdp.onmessage;
  cdp.onmessage = (e) => { const m = JSON.parse(e.data); if (m.method === "Fetch.requestPaused") setTimeout(() => send("Fetch.continueRequest", { requestId: m.params.requestId }), 700); else paused(e); };
  await send("Fetch.enable", { patterns: [{ urlPattern: "*KaTeX_*" }] });
  await press(toggle); await theirs(many);
  await until(`!!${shown}.querySelector('.place-view .katex-display') && !!${shown}.querySelector('.place-view td .katex')`, 10000);
  const dot = (at) => until(`${shown}.querySelector('${at} img')?.naturalWidth > 0 && /^blob:/.test(${shown}.querySelector('${at} img').src)`, 5000).then(() => true, () => false);
  const dots = [await dot(".place-view")];
  const drawn = await where(); await ev(`document.fonts.ready.then(() => new Promise((r) => setTimeout(r, 1000, true)))`);
  const was = await where(), late = moved(drawn, was);
  ok("FV-md-fonts", was.blocks.length > 50 && Object.keys(was.words).length > 60 && !late.length, "a Markdown file with formulas: nothing moves once they're drawn, their fonts slow to come", late.slice(0, 6));
  const asked = await ev(`(() => { const l = performance.getEntriesByType("resource").map((e) => [new URL(e.name).pathname.split("/").at(-1), e.startTime, e.responseEnd]), of = (n) => l.find((e) => e[0] === n); return ["sagebrush-math.js", "katex.min.css", "KaTeX_Main-Regular.woff2", "KaTeX_Math-Italic.woff2", "KaTeX_Size1-Regular.woff2", "KaTeX_Size2-Regular.woff2"].map(of); })()`);
  ok("FV-md-fonts-early", asked.every((e) => e && e[1] < asked[0]?.[2]), "…its styles and fonts asked for with the formulas' script, not after it", asked);
  // (…the rarer ones too, asked for once a formula has them)
  await theirs("Real $\\mathbb{R}$ numbers, $\\mathbf{v}$ words.\n\nA $\\mathcal{C}$ curve, $\\mathtt{t}$ typed, $\\mathfrak{g}$ algebra, $\\mathsf{s}$ sans.\n\n$$\\left(\\begin{matrix}1\\\\2\\\\3\\\\4\\end{matrix}\\right)$$\n\nEnd\n");
  await until(`${shown}.querySelectorAll('.place-view .katex').length === 7`, 10000);
  const drawn2 = await where(); await ev(`new Promise((r) => setTimeout(r, 1500, true))`);
  const late2 = moved(drawn2, await where()), faces = await ev(`[...document.fonts].filter((f) => /KaTeX/.test(f.family) && f.status === "loaded").length`);
  ok("FV-md-fonts-rare", faces >= 9 && "End0" in drawn2.words && !late2.length, "…nor with letters of the rarer fonts (blackboard, bold, script), which come later still", { faces, late2: late2.slice(0, 6) });
  await send("Fetch.disable"); cdp.onmessage = paused;
  // (what each of these is as it's read, and nothing moved as Edit is pressed and as it's read again)
  const both = async (t) => {
    await theirs(t); await until(`/End/.test(${shown}.querySelector('.place-view').lastElementChild?.textContent ?? "")`, 5000); await sleep(200);
    const a = await where(); await press(toggle); await until(`!!${shown}.querySelector('.me-c')`, 5000); await sleep(200);
    const b = await where(); await press(toggle); await until(`!!${shown}.querySelector('.place-view')`, 5000); await sleep(200);
    return { a, off: [...moved(a, b), ...moved(a, await where())] };
  };
  await theirs("- [x] <!-- done -->\n- [ ] second\n  - [ ] <!-- inner -->\n\nTasks\n"); await until(`/Tasks/.test(${shown}.textContent)`, 5000); await sleep(200);
  const boxes = await ev(`[...${shown}.querySelectorAll('.place-view li input')].map((e) => { const r = e.getBoundingClientRect(), l = e.closest("li").getBoundingClientRect(); return [r.top, r.bottom, l.height]; })`);
  ok("FV-md-task-empty", boxes.length === 3 && boxes.every(([top, , high], i) => high > 20 && (!i || top - boxes[i - 1][0] > 20 && top >= boxes[i - 1][1])), "a task that shows no words has its line: no checkbox over another", boxes);
  const loose = await both("- [ ] first\n\n- [x] second\n\n  more of it\n\n- [ ] $x$ third\n  - [x] inner\n\n    loose\n\n1. [ ] one\n2. [x] two\n\n- [ ] " + "long".repeat(60) + "\n\nEnd\n");
  ok("FV-md-tasks", Object.keys(loose.a.words).filter((k) => /^li input/.test(k)).length === 7 && !loose.off.length, "✎ Edit on tasks with room between them: words and checkboxes where they were", loose.off.slice(0, 6));
  const cells = await both("| Axis | Distance |\n|---:|:---:|\n|short|" + Array(24).fill("long").join(" ") + "|\n| | |\n\n| A | B | C |\n|---|:---:|--:|\n|" + Array(24).fill("long").join(" ") + "|" + Array(30).fill("word").join(" ") + "|x|\n|1||" + "9".repeat(90) + "|\n\nEnd\n");
  ok("FV-md-tables", "End0" in cells.a.words && !cells.off.length, "✎ Edit on tables whose cells go on in more lines, or have no words: nothing moves", cells.off.slice(0, 6));
  await theirs(many); await until(`!!${shown}.querySelector('.place-view .katex-display') && !!${shown}.querySelector('.place-view td .katex')`, 10000); await dot(".place-view");
  // (read, Edit, read, at each size of a screen's pixels; 1.1: the browser's zoom at 110%)
  const reads = `!!${shown}.querySelector('.place-view .katex-display') && !!${shown}.querySelector('.place-view img')?.naturalWidth`, edits = `!!${shown}.querySelector('.me-c .katex-display') && !!${shown}.querySelector('.me-c img')?.naturalWidth`;
  const off = [];
  for (const scale of [1.25, 2, 1.1, 1]) {
    await send("Emulation.setDeviceMetricsOverride", { width: Math.round(1440 / (scale === 1.1 ? 1.1 : 1)), height: Math.round(900 / (scale === 1.1 ? 1.1 : 1)), deviceScaleFactor: scale, mobile: false }); await sleep(200);
    // (the pane has its new width once the page is drawn again, which on a busy machine may be later than that)
    await ev(`new Promise((done) => { let was = -1, n = 0, all = 0; const look = () => { const w = ${shown}?.getBoundingClientRect().width ?? 0; n = w === was ? n + 1 : 0; was = w; if (n > 2 || ++all > 300) done(n > 2); else requestAnimationFrame(look); }; requestAnimationFrame(look); })`);
    const read = await where(); await press(toggle); await until(edits, 5000); await sleep(200);
    const edit = await where(); off.push(...moved(read, edit).map((x) => [scale, "Edit", ...x]));
    if (scale === 1) break;
    await press(toggle); await until(reads, 5000); await sleep(200);
    off.push(...moved(read, await where()).map((x) => [scale, "back", ...x]));
  }
  ok("FV-md-blocks", !off.length, "✎ Edit: every kind of block and its words where they were, and as large, to a tenth of a pixel, and so again as it's read", off.slice(0, 6));
  dots.push(await dot(".me-c"));
  ok("FV-md-picture", dots[0] && dots[1], "…a picture beside the file: shown, read and edited", dots);
  await shot("md-edit");
  await press(toggle); await ev(`(${body}.scrollTop = 900, true)`); await sleep(100);
  const mid = await spots(); await press(toggle); await until(`document.activeElement?.className === "me-c"`, 5000).catch(() => {}); await sleep(200);
  const midEdit = await spots(); await send("Input.insertText", { text: "My " });
  await until(`/My Paragraph/.test(window.__testLoc.text("/words.md"))`, 5000).catch(() => {});
  const typed = /My Paragraph (\d+)/.exec(await text())?.[1], at = await ev(`(() => { const e = [...${shown}.querySelectorAll('.me-c > p')].find((e) => /^My /.test(e.textContent)), h = ${shown}.querySelector('.place-head').getBoundingClientRect().bottom, t = e?.getBoundingClientRect().top; return e ? t - h : null; })()`);
  ok("FV-md-mid", mid[0][0] < -500 && Math.abs(mid[0][0] - midEdit[0][0]) <= .1 && at !== null && at >= 0 && at < 60, "…scrolled: the same, the head still there, and what's typed goes into the first line shown", { view: mid[0], edit: midEdit[0], at });
  ok("FV-md-exact", (await text()) === many.replace(`Paragraph ${typed} `, `My Paragraph ${typed} `), "…only that changed in the file: its line ends, and how the rest is written, as they were");
  await theirs((await text()).replace("Title\r\n", "Their title\r\n").replace(`Paragraph ${typed} of`, `Paragraph ${typed} of very`));
  await until(`/Their title/.test(${body}.textContent)`, 5000).catch(() => {}); await send("Input.insertText", { text: "own " });
  await until(`/own /.test(window.__testLoc.text("/words.md"))`, 5000).catch(() => {});
  ok("FV-md-theirs", (await text()) === many.replace("Title\r\n", "Their title\r\n").replace(`Paragraph ${typed} `, `My own Paragraph ${typed} `).replace(`Paragraph ${typed} of`, `Paragraph ${typed} of very`), "…changed elsewhere meanwhile: shown, and the next word goes where the last one did", (await text()).slice(0, 40) + " … " + /.*own.*/.exec(await text())?.[0]);
  // (one click to the Markdown itself and one back: the line being written stays where it is; kept for the next file)
  const caret = () => ev(`(() => { const ta = ${shown}.querySelector('.me textarea'), r = document.createRange(), s = getSelection(); if (ta) { const t = ${shown}.querySelector('.me pre').firstChild; r.setStart(t, ta.selectionStart); r.setEnd(t, ta.selectionStart + 1); } else { r.setStart(s.focusNode, s.focusOffset); r.collapse(true); } return r.getClientRects()[0]?.top ?? null; })()`);
  const plain = `${shown}.querySelector('.md-plain')`, c0 = await caret();
  await press(plain); await sleep(100);
  const src = await ev(`({ text: ${shown}.querySelector('.me textarea')?.value.slice(0, 18), on: ${plain}.getAttribute("aria-pressed"), focus: document.activeElement === ${shown}.querySelector('.me textarea') })`), c1 = await caret();
  ok("FV-md-source", src.text === "Their title\n=====\n" && src.on === "true" && src.focus, "Markdown: one click, and the file is there as plain text, written in", src);
  ok("FV-md-source-still", c0 !== null && Math.abs(c1 - c0) < 8, "…the line being written stays at its height", { c0, c1 });
  // (the field's letters are see-through, and those under it are what's read: the two are at the same places)
  const same = await ev(`(() => { const ta = ${shown}.querySelector('.me textarea'), h = ${shown}.querySelector('.me pre'), a = getComputedStyle(ta), b = getComputedStyle(h), r = ta.getBoundingClientRect(), q = h.getBoundingClientRect(); return { by: [q.left - r.left, q.top - r.top, q.width - r.width], pad: [a.padding, b.padding], font: a.font === b.font, bg: b.backgroundColor }; })()`);
  ok("FV-md-source-caret", same.by.every((x) => Math.abs(x) < 0.5) && same.pad[0] === same.pad[1] && same.font && /, 0\)$/.test(same.bg), "…the caret is where the letters are, on the page's own ground", same);
  await shot("md-source");
  await press(toggle); await press(toggle); await until(`!!${shown}.querySelector('.me')`, 5000).catch(() => {});
  ok("FV-md-source-kept", await ev(`!!${shown}.querySelector('.me textarea')`), "…read, and edited again: plain text, as it was left");
  const c2 = await caret(); await press(plain); await sleep(100);
  const c3 = await caret();
  ok("FV-md-source-back", (await ev(`!${shown}.querySelector('.me textarea') && !!${shown}.querySelector('.me-c h1') && ${plain}.getAttribute("aria-pressed") === "false"`)) && Math.abs(c3 - c2) < 8, "Markdown again: as it looks, the line where it was", { c2, c3 });
  // (a picture pasted there: a file beside it, under a name that's free, shown at once; a file that's no picture: said, nothing written)
  const put = (name, b64, type) => ev(`(() => { const dt = new DataTransfer(); dt.items.add(new File([Uint8Array.from(atob(${JSON.stringify(b64)}), (c) => c.charCodeAt(0))], ${JSON.stringify(name)}, { type: ${JSON.stringify(type)} })); ${shown}.querySelector('.me-c').dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
  const files = () => ev(`[...window.__testLoc.files.keys()].filter((p) => /pic|image|note/.test(p) && !/ipynb/.test(p)).sort()`), before = await text(), had = await files();
  await put("pic.png", PNG, "image/png");
  await until(`/pic-2\\.png/.test(window.__testLoc.text("/words.md")) && ${shown}.querySelector('.me-c img[src^="blob:"]')`, 5000).catch(() => {});
  const with1 = await text(), added = /!\[pic\]\(pic-2\.png\)|<img src="pic-2\.png" alt="pic" width="\d+">/.exec(with1)?.[0];
  ok("FV-md-paste", !!added && with1.replace(added, "").replace(/\s+/g, "") === before.replace(/\s+/g, "") && (await files()).join() === [...had, "/pic-2.png"].sort().join() && await until(`[...${shown}.querySelectorAll('.me-c img')].filter((i) => i.naturalWidth === 8).length >= 2`, 3000).catch(() => false), "a picture pasted: a file beside it, and shown in the text", { added, files: await files() });
  await put("note.txt", btoa("words"), "text/plain"); await sleep(400);
  ok("FV-md-paste-other", (await text()) === with1 && (await files()).length === had.length + 1 && await ev(`/Only PNG/.test(document.querySelector("#toast")?.textContent ?? "")`), "…a file that isn't one: said, nothing written", await ev(`document.querySelector("#toast")?.textContent`));
  await press(toggle);
  ok("FV-md-paste-read", await until(`[...${shown}.querySelectorAll('.place-view img')].filter((i) => i.naturalWidth === 8).length >= 2`, 5000).catch(() => false), "…and read: both pictures are there");
  await press(toggle); await until(`!!${shown}.querySelector('.me')`, 5000).catch(() => {});
  // (View pressed while a picture is still being saved: it comes once that's in the text. The editor gone meanwhile, by a
  //  reload of the file: said, as the picture is in no text)
  const slow = (ms) => ev(`(window.__slow = ${ms}, true)`);
  await slow(1200); await put("late.png", PNG, "image/png"); await sleep(300); await press(toggle); await sleep(200);
  const midway = await ev(`!!${shown}.querySelector('.me')`), came = await until(`!${shown}.querySelector('.me') && /late\\.png/.test(window.__testLoc.text("/words.md"))`, 6000).catch(() => false);
  ok("FV-md-paste-view", midway && came && await until(`[...${shown}.querySelectorAll('.place-view img')].filter((i) => i.naturalWidth === 8).length >= 3`, 5000).catch(() => false), "View pressed while a picture is being saved: read, with the picture, once it's in the text", { midway, came, text: (await text()).slice(-120) });
  await press(toggle); await until(`!!${shown}.querySelector('.me-c')`, 5000).catch(() => {}); const with3 = await text();
  await put("lost.png", PNG, "image/png"); await sleep(300); await press(`${shown}.querySelector('.place-reload')`);
  ok("FV-md-paste-late", await until(`/Saved beside words\\.md, but not put in its text: .*lost\\.png/.test(document.querySelector("#toast:not([hidden])")?.textContent ?? "")`, 6000).catch(() => false) && (await text()) === with3, "…its editor gone meanwhile: said, with what to put in the text", await ev(`document.querySelector("#toast")?.textContent`));
  await slow(0); await until(`!!${shown}.querySelector('.me')`, 5000).catch(() => {});
  await press(toggle);
  ok("FV-md-view", (await ev(`!${shown}.querySelector('.me') && !!${shown}.querySelector('.place-view') && ${shown}.querySelector('.md-format').hidden && ${plain}.hidden`)), "View: read again");

  // (this browser's own Markdown file: the same buttons, the same editor)
  await ev(`(async () => { await globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser").createByPerson("/Own.md", new TextEncoder().encode("# Own\\n\\nWords.\\n")); return true; })()`);
  await until(`!!${row("Own.md", "browser")}`, 10000);
  await press(row("Own.md", "browser")); await until(`/Words/.test(${shown}?.querySelector('.place-view')?.textContent ?? "")`, 5000).catch(() => {});
  const own = await ev(`({ read: !!${shown}.querySelector('.place-view h1'), edit: ${toggle}?.textContent })`);
  await press(toggle); await until(`!!${shown}.querySelector('.me-c')`, 5000).catch(() => {}); await send("Input.insertText", { text: "My " });
  const file = `(async () => new TextDecoder().decode((await globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser").read("/Own.md")).bytes))()`;
  await until(`(${file}).then((t) => /My/.test(t))`, 5000).catch(() => {});
  ok("FV-md-browser", own.read && /Edit/.test(own.edit ?? "") && (await ev(file)) === "# My Own\n\nWords.\n", "This browser's Markdown file: read, ✎ Edit, and written in, as any other place's", { own, file: await ev(file) });

  // (its links: one to a file beside it opens that file, one to a heading goes there; the page itself stays)
  await ev(`(async () => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser"), t = (s) => new TextEncoder().encode(s); await l.createByPerson("/Links.md", t("# Links\\n\\n[mine](Own.md) and [down](#far-down) and [gone](Gone.md) and [up](../other.md)\\n\\n" + "Words.\\n\\n".repeat(80) + "## Far, down\\n\\nEnd.\\n")); return true; })()`);
  await until(`!!${row("Links.md", "browser")}`, 10000); await press(row("Links.md", "browser"));
  const name = `${shown}?.querySelector('.place-name')?.textContent`, linkTo = (t) => press(`[...${shown}.querySelectorAll('.place-view a')].find((a) => a.textContent === ${JSON.stringify(t)})`);
  await until(`${name} === "Links.md" && !!${shown}.querySelector('.place-view a')`, 5000); await ev(`(window.__same = 1, true)`);
  await linkTo("down"); await sleep(150);
  ok("FV-md-link-heading", await ev(`(() => { const h = ${shown}.querySelector('.place-view h2').getBoundingClientRect(), b = ${shown}.querySelector('.file-body').getBoundingClientRect(); return !location.hash && h.top >= b.top - 1 && h.top < b.bottom; })()`), "a link to a heading of the file: there");
  await linkTo("gone"); await sleep(300);
  ok("FV-md-link-gone", await ev(`${name} === "Links.md" && /isn't there/.test(document.querySelector("#toast:not([hidden])")?.textContent ?? "")`), "…to a file that isn't there: said", await ev(`document.querySelector("#toast")?.textContent`));
  await linkTo("up"); await sleep(400);
  ok("FV-md-link-up", await ev(`window.__same === 1 && ${name} === "Links.md" && /Can't open \\.\\.\\/other\\.md/.test(document.querySelector("#toast:not([hidden])")?.textContent ?? "")`), "…to one above the place's folder: said, and the page stays", await ev(`[location.href, document.querySelector("#toast")?.textContent]`));
  await linkTo("mine");
  ok("FV-md-link", (await until(`${name} === "Own.md"`, 5000).catch(() => false)) && await ev(`window.__same === 1`), "…to a file beside it: that file, in the same page", await ev(name));

  // (a file's head at a phone's width: one line, its buttons at the right whatever it is, all in sight)
  await size(390, 800); await sleep(200);
  for (const n of ["words.md", "notes.ipynb", "code.py"]) {
    await ev(`(document.body.classList.remove("nav-open"), true)`); await press(row(n)); await until(`${shown}?.querySelector('.place-name')?.textContent === ${JSON.stringify(n)}`, 5000).catch(() => {}); await sleep(300);
    const head = await ev(`(() => { const h = ${shown}.querySelector('.place-head'), r = h.getBoundingClientRect(), c = [...h.querySelectorAll('button')].filter((b) => b.offsetWidth).at(-1).getBoundingClientRect(); return { copy: h.querySelector('.place-copy').offsetWidth, h: r.height, right: h.parentElement.getBoundingClientRect().left + h.parentElement.clientWidth - c.right, name: h.querySelector('.place-name').getBoundingClientRect().width, over: h.scrollWidth - h.clientWidth, w: r.width }; })()`);
    ok("FV-head-phone", head.w > 300 && head.h < 40 && head.copy > 0 && head.copy < 40 && head.right >= 0 && head.right < 24 && head.name > 40 && head.over <= 0, `${n} at a phone's width: its head is one line, its buttons at the right`, head);
  }
  await size(1440);

  // ---- a Markdown file with something of its own: `there`, on the machine or in this browser, opened, its Edit pressed
  const make = async (n, t, there = "machine:test") => { await ev(`(async () => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("${there}"), t = ${JSON.stringify(t)}; await (l.createByPerson ?? l.create).call(l, "/${n}", typeof t === "string" ? new TextEncoder().encode(t) : new Uint8Array(t)); return true; })()`); await until(`!!${row(n, there)}`, 10000); };
  const look = async (n, there) => { await press(row(n, there)); await until(`${name} === ${JSON.stringify(n)} && !!${shown}.querySelector('.place-view, .me, .mb')`, 5000); await sleep(150); };
  const edit = async (what = ".me-c") => { await press(toggle); await until(`!!${shown}.querySelector('${what}')`, 7000).catch(() => {}); await sleep(200); };
  const has = (n, there = "machine:test") => ev(`globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("${there}").read("/${n}").then((r) => new TextDecoder().decode(r.bytes))`);
  const holds = (n, re, there = "machine:test") => until(`globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("${there}").read("/${n}").then((r) => ${re}.test(new TextDecoder().decode(r.bytes)))`, 5000).catch(() => {});

  // (scrolled within one long paragraph: Edit, its Markdown and View leave it there, and what's typed goes where it's read)
  const LONG = "a few ordinary words in a long paragraph. ".repeat(500);
  await make("long.md", `Begin\n\n${LONG}\n\nLast\n`); await look("long.md"); await ev(`(${body}.scrollTop = 1000, true)`); await sleep(100);
  const readAt = (k = 0) => ev(`(() => { const b = ${body}.getBoundingClientRect(), p = document.caretPositionFromPoint(b.left + b.width / 2, b.top + 60); return p.offset - ${k}; })()`), at0 = await readAt();
  await edit(); const at1 = await readAt(), y1 = await ev(`${body}.scrollTop`); await press(plain); await sleep(200); const at2 = await readAt(7);
  ok("FV-md-source-shared", await ev(`document.querySelector("#md-plain").getAttribute("aria-pressed")`) === "true", "the Markdown itself chosen in a file: the message box's button says it's chosen, before that is written in too");
  await ev(`(${body}.scrollTop += 700, true)`); await sleep(100); const at3 = await readAt(7); await press(toggle); await until(`!!${shown}.querySelector('.place-view')`, 3000); await sleep(100); const at4 = await readAt();
  await edit(".me"); await press(plain); await sleep(200); await send("Input.insertText", { text: "HERE " }); await holds("long.md", "/HERE/"); const typedAt = (await has("long.md")).indexOf("HERE") - 7;
  ok("FV-md-long", at0 > 2000 && y1 === 1000 && Math.abs(at1 - at0) < 5 && Math.abs(at2 - at0) < 300 && Math.abs(at4 - at3) < 300 && at3 > at0 + 1000 && Math.abs(typedAt - at4) < 500, "within a long paragraph: Edit, its Markdown and View stay where it's read, and what's typed goes there", { at0, at1, y1, at2, at3, at4, typedAt });

  // (a file typed in has its tab kept: closed, it's opened anew)
  const shut = async (n) => { const x = `document.querySelector('#artifacts .tab-x[data-close="loc:machine:test:/${n}"]')`; await ev(`(${x}?.click(), true)`); await until(`!${x}`, 5000); };
  // (a pane beside the chat in a narrow window: every button of the file's head in sight, read and edited)
  const parts = (on) => ev(`(() => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("machine:test"); if (${on}) l.readInParts = async () => {}; else delete l.readInParts; return true; })()`);
  await shut("words.md"); await parts(true); await size(960); await look("code.py"); await look("words.md");
  const inSight = () => ev(`(() => { const h = ${shown}.querySelector('.place-head'), r = h.getBoundingClientRect(), bs = [...h.querySelectorAll('button')].filter((b) => b.offsetWidth); return { w: r.width, h: r.height, over: h.scrollWidth - h.clientWidth, n: bs.length, hidden: bs.filter((b) => { const q = b.getBoundingClientRect(); return q.left < r.left || q.right > r.right || !b.contains(document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2)); }).map((b) => b.textContent) }; })()`);
  const h0 = await inSight(); await edit(); const h1 = await inSight(); await shot("head-narrow");
  ok("FV-head-narrow", h1.w < 400 && h0.n >= 3 && h1.n >= 5 && !h0.hidden.length && !h1.hidden.length && h1.over <= 0 && h1.h === h0.h && h1.n === 6, "a narrow pane beside the chat: every button of the file's head in sight, read and edited", { h0, h1 });
  // (narrower yet, as a wider font makes it: the file's name gives way, no button does)
  const width = (w) => ev(`(${shown}.querySelector('.place-head').style.width = ${JSON.stringify(w)}, true)`);
  await width("300px"); const h2 = await inSight(); await width("");
  ok("FV-head-narrower", h2.w === 300 && !h2.hidden.length && h2.over <= 0 && h2.h === h1.h && h2.n === 6, "300 px wide, being edited: every button of the head still in sight", h2);
  await parts(false); await size(1440); await look("code.py");

  // (a picture that's in the text itself; one pasted whose name has a colon; one changed there since: told, or at Reload)
  const three = await ev(`(async () => { const c = Object.assign(document.createElement("canvas"), { width: 3, height: 6 }); c.getContext("2d").fillRect(0, 0, 3, 6); return [...new Uint8Array(await (await new Promise((r) => c.toBlob(r))).arrayBuffer())]; })()`);
  const wide = (at, w) => until(`[...${shown}.querySelectorAll('${at} img')].at(-1)?.naturalWidth === ${w}`, 5000).then(() => true, () => false);
  await make("data.md", `![dot](data:image/png;base64,${PNG})\n`); await look("data.md"); const d0 = await wide(".place-view", 8); await edit();
  ok("FV-md-data", d0 && await wide(".me-c", 8), "a picture that's in the text itself: shown, read and edited", d0);
  await put("plot:1.png", PNG, "image/png"); await holds("data.md", "/plot/"); await sleep(300);
  const colon = /plot[^\]]*\]\(([^)]+)\)|src="(plot[^"]+)"/.exec(await has("data.md")); const e0 = await wide(".me-c", 8); await press(toggle);
  ok("FV-md-paste-colon", (colon?.[1] ?? colon?.[2]) === "plot_1.png" && e0 && await until(`[...${shown}.querySelectorAll('.place-view img')].filter((i) => i.naturalWidth === 8).length === 2`, 5000).catch(() => false), "a picture pasted whose name has a colon: a file of a name that's an address, shown edited and read", colon);
  await make("dot.png", [...Buffer.from(PNG, "base64")]); await make("dots.md", "![dot](dot.png)\n"); await look("dots.md");
  const change = (b, quiet) => ev(`(() => { const l = window.__testLoc, f = l.files.get("/dot.png"); if (${quiet}) { f.b = new Uint8Array(${JSON.stringify(b)}); f.v += 1000; } else { l.theirs("/dot.png", "", true); f.b = new Uint8Array(${JSON.stringify(b)}); l.theirs("/code.py", l.text("/code.py")); } return true; })()`);
  const eight = [...Buffer.from(PNG, "base64")], seen = [await wide(".place-view", 8)];
  await change(three, true); await press(`${shown}.querySelector('.place-reload')`); seen.push(await wide(".place-view", 3));
  await edit(); await change(eight, true); await press(`${shown}.querySelector('.place-reload')`); seen.push(await wide(".me-c", 8));
  await change(three, false); seen.push(await wide(".me-c", 3)); await press(toggle); await change(eight, false); seen.push(await wide(".place-view", 8));
  await ev(`(window.__testLoc.files.delete("/dot.png"), window.__testLoc.theirs("/code.py", window.__testLoc.text("/code.py")), true)`); seen.push(await until(`!${shown}.querySelector('.place-view img')?.naturalWidth`, 5000).then(() => true, () => false));
  ok("FV-md-picture-changed", seen.every(Boolean), "a picture changed where it is: the new one at Reload, and once that's told, read and edited; none once it's gone", seen);

  // (this browser's files: each line's own end kept; a picture beside one, changed)
  const ENDS = "First\r\n\r\nSecond\n\nLast\r\n";
  await make("Ends.md", ENDS, "browser"); await look("Ends.md", "browser"); await edit(); await send("Input.insertText", { text: "X" }); await holds("Ends.md", "/X/", "browser"); await until(`${shown}.querySelector('.saved').textContent === "Saved"`, 5000).catch(() => {});
  await press(`${shown}.querySelector('.me-c > :last-child')`); await ev(`(() => { const p = ${shown}.querySelector('.me-c > :last-child'); getSelection().selectAllChildren(p); getSelection().collapseToEnd(); return true; })()`); await sleep(100); await send("Input.insertText", { text: "Y" }); await holds("Ends.md", "/Y/", "browser");
  ok("FV-md-ends", (await has("Ends.md", "browser")) === "X" + ENDS.replace("Last", "LastY"), "this browser's file with both kinds of line ends: every line keeps its own", await has("Ends.md", "browser"));
  await make("Mine.png", eight, "browser"); await make("Mine dots.md", "![dot](Mine.png)\n", "browser"); await look("Mine dots.md", "browser"); const m0 = await wide(".place-view", 8);
  await ev(`(async () => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser"); await l.writeIfUnchanged("/Mine.png", new Uint8Array(${JSON.stringify(three)}), (await l.read("/Mine.png")).sha256); return true; })()`);
  ok("FV-md-picture-browser", m0 && await wide(".place-view", 3), "a picture of this browser changed: shown as it is now", m0);

  // (a touch screen: the plain editor, a block at a time, its line being written all there to read)
  await send("Emulation.setTouchEmulationEnabled", { enabled: true }); await send("Emulation.setEmitTouchEventsForMouse", { enabled: false }).catch(() => {});
  await shut("words.md"); await press(row("words.md")); await until(`!!${shown}?.querySelector('.place-view')`, 5000); await press(toggle);
  await until(`!!${shown}.querySelector('.mb, .me')`, 5000).catch(() => {});
  const touch = await ev(`({ coarse: matchMedia("(pointer: coarse)").matches, plain: !!${shown}.querySelector('.mb-edit textarea'), menu: !${shown}.querySelector('.md-format').hidden || !${plain}.hidden })`);
  ok("FV-md-touch", touch.coarse && touch.plain && !touch.menu, "a touch screen: the plain editor", touch);
  const line = await ev(`(() => { const e = ${shown}.querySelector('.mb-edit'), p = e?.querySelector('pre'), c = p && getComputedStyle(p); return e && { box: e.clientHeight, text: p.scrollHeight, bg: c.backgroundColor }; })()`);
  ok("FV-md-line", !!line && line.text <= line.box + 1 && /, 0\)$/.test(line.bg), "…the block being written isn't cut off, nor on grey", line);

  // ---- the new editor can't be fetched: the plain one opens, at once, and the next Edit tries again; turned off: the plain one
  await send("Emulation.setTouchEmulationEnabled", { enabled: false }); await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true }); await send("Network.setBlockedURLs", { urls: ["*/md-editor.js*"] });
  await fresh(1440, "&ui=next"); await register();
  await make("down.md", "# Down\n\nWords.\n"); await make("Down.md", "# Down\n\nWords.\n", "browser");
  for (const there of ["machine:test", "browser"]) {
    const n = there === "browser" ? "Down.md" : "down.md";
    await look(n, there); await ev(`(() => { window.__drawn = 0; new MutationObserver((l) => { window.__drawn += l.length; }).observe(${body}, { childList: true }); return true; })()`);
    await edit(".mb-edit textarea"); const drawn = await ev("window.__drawn"); await send("Input.insertText", { text: "My " }); await holds(n, "/My/", there);
    ok("FV-md-no-editor", drawn <= 3 && (await ev(`!!${shown}.querySelector('.mb-edit textarea')`)) && (await has(n, there)) === "My # Down\n\nWords.\n", `the new editor can't be fetched: the plain one opens, and is written in (${there})`, { drawn, text: await has(n, there) });
  }
  await send("Network.setBlockedURLs", { urls: ["*/no-such-file*"] }); await send("Network.disable"); await press(toggle); await edit();
  ok("FV-md-editor-back", await ev(`!!${shown}.querySelector('.me-c')`), "…and once it can be, Edit opens it", await ev(`${body}.firstElementChild?.className`));
  await fresh(1440, "&ui=next&editor=plain"); await register(); await make("off.md", "# Off\n"); await look("off.md"); await edit(".mb-edit textarea");
  // (a picture that comes, or comes anew, after its text: drawn in the plain editor too, what's being written in left alone)
  await make("late.png", eight); await make("late.md", "Report\n\n![dot](late.png)\n\nEnd\n"); await look("late.md");
  await ev(`(() => { const l = window.__testLoc, r = l.read; l.read = async function (p, ...x) { if (p === "/late.png") await new Promise((ok) => setTimeout(ok, 300)); return r.call(this, p, ...x); }; return true; })()`);
  await edit(".mb-edit textarea"); const l0 = await wide(".mb", 8); await send("Input.insertText", { text: "My " });
  await holds("late.md", "/My/"); await until(`${shown}.querySelector('.saved').textContent === "Saved"`, 5000).catch(() => {});
  await ev(`(() => { const f = window.__testLoc.files.get("/late.png"); f.b = new Uint8Array(${JSON.stringify(three)}); f.v += 1000; return true; })()`); await press(`${shown}.querySelector('.place-reload')`);
  ok("FV-md-plain-picture", l0 && await wide(".mb", 3) && !!(await ev(`${shown}.querySelector('.mb').textContent.includes("End")`)), "the plain editor: a picture read again after its text is the new one", l0);
  await look("off.md"); if (!(await ev(`!!${shown}.querySelector('.mb-edit textarea')`))) await edit(".mb-edit textarea");
  ok("FV-md-off", await ev(`!!${shown}.querySelector('.mb-edit textarea') && !${shown}.querySelector('.me') && ${plain}.hidden`), "?editor=plain: a file's plain editor too");

  // ---- an .html's script without an end: a notebook and a board beside it go on, while it runs and once it's stopped. (All
  // the site's sandboxed frames would share one process with it, but for its Document-Isolation-Policy, web/csp.ts)
  await fresh(1440, "&ui=next"); await register(); await make("loop.html", "<p>loop</p><script>setTimeout(()=>{for(;;);},300)</script>"); await make("runs.ipynb", nb([["r1", "print(6 * 7)"]]));
  {
  const button = (t) => `[...document.querySelectorAll("button")].find((b) => b.textContent === ${JSON.stringify(t)} && b.checkVisibility())`;
  const runsNow = async () => { await press(row("runs.ipynb")); await until(`!!${shown}?.querySelector('[data-nb=runall]') && !!${shown}.querySelector('.nb-root .cell')`, 10000); await ev(`(${shown}.querySelectorAll(".cell .out").forEach((e) => e.replaceChildren()), true)`); await press(`${shown}.querySelector('[data-nb=runall]')`); return until(`/42/.test(${shown}.innerText)`, 10000).catch(() => false); };
  // (whether a frame of ours still answers, asked as the browser's own tools ask it)
  const answers = async (part) => { const all = (await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json())).filter((t) => t.type === "iframe" && t.url.includes(part)); const got = await Promise.all(all.map(async (t) => { const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r)); const yes = new Promise((r) => { ws.onmessage = () => r(true); }); ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: "1" } })); const said = await Promise.race([yes, sleep(2000).then(() => false)]); ws.close(); return said; })); return got.length > 0 && got.every(Boolean); };
  const beside = async () => ({ notebook: await answers("/runner/"), board: await answers("/frame/board") });
  const first = await runsNow(); await dbl(row("runs.ipynb")); await press(row("plan.board.json")); await until(`!!${shown}?.querySelector('iframe.board-frame')`, 8000); await dbl(row("plan.board.json"));
  for (let i = 0; i < 100 && !(await answers("/frame/board")); i++) await sleep(100);
  const before = await beside();
  await press(row("loop.html")); await byHand(button("Run Scripts")); await until(`!!${button("Stop Scripts")}`, 5000); await sleep(1500);
  const during = await beside(); await byHand(button("Stop Scripts")); await until(`!${button("Stop Scripts")}`, 5000); await sleep(500);
  const after = await beside(), again = await runsNow(), all = { first, before, during, after, again };
  ok("FV-html-loop", first && again && [before, during, after].every((x) => x.notebook && x.board), "an .html's script without an end: a notebook and a whiteboard beside it answer while it runs and after Stop, and the notebook runs", all);
  }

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
