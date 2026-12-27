// ci: web-runner-sync.1 order=20 runner=bun chrome
// The Agents page's next UI (?ui=next): files beside the chat while something else happens to them. Nothing the person
// typed is lost and nothing of anyone else's is written over, when: the file is renamed or moved to another place with
// its save refused or on its way (a text, a LaTeX document); a notebook's file changes while it opens, while it's edited,
// or to something that isn't a notebook; its place is connected again under it. A file only looked at is never written.
// And: leaving the page asks exactly while something isn't saved; Try again opens a notebook whose first read failed; the
// language follows the file; an edit, however made, keeps a preview tab; two quick clicks leave one preview, the last
// one's; a picture comes back after a failed read; a closed notebook leaves no listener behind.
// And: Copy address after a place is renamed; a read-only notebook takes no change and says so; data replaced by text can be
// edited; where the next preview tab goes; a chat's Artifacts window goes with its chat; ?new is never a chat with a file.
// And: a page shown again from the back/forward cache loads afresh only once every view has said its text is written.
// Each case has a page and a stand-in machine of its own (as test-agents-file-views.mjs), and fails alone.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-file-edits.mjs [case ...]
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { inParts } from "./test-parts.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mine = await inParts(import.meta.url, 4, 115);
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : ""}`);
};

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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-fileedits-"));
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
  let exceptions = [], left = [], stay = false; // (stay: "Leave site?" answered with Cancel)
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Page.javascriptDialogOpening") { const asks = m.params.type === "beforeunload"; if (asks) left.push(Date.now()); cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: !(asks && stay) } })); }
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const size = (width, height = 900) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await send("Runtime.enable");
  await send("Page.enable");
  // (the page focused, as a window the person is in: the clipboard is the focused page's)
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  const fresh = async (width, query = "") => {
    await size(width);
    const url = `${origin}/agents/?speed=20&chat${query}`;
    // (nothing of the case before: cleared with only a file of this site open, and till it stays so: what that case's
    // page wrote as it closed, its chats and their tabs, can come after the first clearing)
    const plain = `${origin}/agents/manifest.none`, empty = `(async () => !localStorage.length && !(await indexedDB.databases()).length)()`;
    await send("Page.navigate", { url: plain });
    await until(`location.href === ${JSON.stringify(plain)} && document.readyState === "complete"`);
    for (let kept = 0, n = 0; kept < 3; n++) {
      if (n > 100) throw new Error("the case before's storage can't be cleared");
      if (n && (await ev(empty))) kept++;
      else { kept = 0; await send("Storage.clearDataForOrigin", { origin, storageTypes: "all" }); }
      await sleep(50);
    }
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
  // (the stand-in machine: `slow` ms per read or write, `fail` a read's error, `ro` read only; it can be registered again)
  const register = (files = FILES, o = {}) => ev(`(() => {
    const enc = new TextEncoder(), dec = new TextDecoder();
    const files = new Map(Object.entries(${JSON.stringify(files)}).map(([p, t]) => [p, { b: enc.encode(t), v: 1 }]));
    files.set("/pic.png", { b: Uint8Array.from(atob(${JSON.stringify(PNG)}), (c) => c.charCodeAt(0)), v: 1 });
    files.set("/data.bin", { b: new Uint8Array([0, 1, 2]), v: 1 });
    let gen = 1; const subs = new Set(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const sha = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
    const tell = () => { for (const f of [...subs]) f(); };
    const T = window.__t = { files, writes: 0, creates: 0, ro: false, slowRead: 0, slowWrite: 0, fail: "", ...${JSON.stringify(o)}, tell,
      text: (p) => files.has(p) ? dec.decode(files.get(p).b) : null,
      theirs: (p, t, quiet) => { files.set(p, { b: enc.encode(t), v: ++gen }); if (!quiet) tell(); } };
    const missing = () => Object.assign(new Error("no such file"), { code: "missing" });
    const entry = (p) => ({ path: p, kind: "file", size: files.get(p).b.length, mtime_ms: 0, version: String(files.get(p).v) });
    const make = () => ({
      id: "machine:test", label: "Test machine", kind: "machine", caps: {}, place: { name: "testbox" },
      writable: () => !T.ro, status: () => "online", onChange: (cb) => (subs.add(cb), () => subs.delete(cb)),
      async list(dir) { return dir === "/" ? [...files.keys()].map(entry) : []; },
      async read(p) { const f = files.get(p); if (T.slowRead) await wait(T.slowRead); if (T.fail) throw new Error(T.fail); if (T.large === p) throw Object.assign(new Error("too large to open here (70 MB)"), { code: "too_large" }); if (!f) throw missing(); return { bytes: f.b.slice(), version: String(f.v), sha256: await sha(f.b) }; },
      async versions(ps) { if (T.fail) throw new Error(T.fail); return ps.map((p) => files.has(p) ? { path: p, version: String(files.get(p).v) } : { path: p, missing: true }); },
      async writeIfUnchanged(p, bytes, base) { if (T.slowWrite) await wait(T.slowWrite); const f = files.get(p); if (!f) return { missing: true }; const now = await sha(f.b); if (now !== base) return { conflict: true, current: { version: String(f.v), sha256: now } }; T.writes++; files.set(p, { b: bytes.slice(), v: ++gen }); tell(); return { ok: true, version: String(gen), sha256: await sha(bytes) }; },
      async create(p, bytes) { if (files.has(p)) throw Object.assign(new Error("exists"), { code: "exists" }); T.creates++; files.set(p, { b: bytes.slice(), v: ++gen }); tell(); return entry(p); },
      async rename(a, b) { const f = files.get(a); if (!f) throw missing(); files.delete(a); files.set(b, { b: f.b, v: ++gen }); tell(); return entry(b); },
      ${o.parts ? "readInParts: async () => { throw new Error('not here'); }," : ""}
      async trash(p) { const e = entry(p); files.delete(p); tell(); return e; }, mkdir: async () => { throw new Error("no"); }, async unlink() {},
    });
    const R = globalThis[Symbol.for("sagebrush.file-locations.v1")], say = () => { for (const f of [...R.watchers]) f(); };
    T.connect = () => { const l = make(); R.registered.set(l.id, l); say(); };
    T.make = make; T.say = say;
    T.away = () => { R.registered.delete("machine:test"); say(); };
    T.connect();
    return true;
  })()`);
  const REG = `globalThis[Symbol.for('sagebrush.file-locations.v1')].registered.get('browser')`;
  const row = (name, loc = "machine:test") => `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => r.dataset.place === ${JSON.stringify(loc)} && !r.classList.contains('ft-place') && r.querySelector('.ft-name')?.textContent === ${JSON.stringify(name)})`;
  const place = (loc) => `[...document.querySelectorAll('#side-files-body .ft-row.ft-place')].find((r) => r.dataset.place === ${JSON.stringify(loc)})`;
  const press = async (name, loc) => { await until(`!!${row(name, loc)}`, 10000); return ev(`(${row(name, loc)}.click(), true)`); };
  const shown = `[...document.querySelectorAll('#artifacts .pane-host')].find((h) => !h.hidden)`;
  const tabs = () => ev(`[...document.querySelectorAll('#artifacts .pane-head [data-tab]')].filter((t) => t.offsetParent).map((t) => ({ title: t.textContent.replace(/^\\W+/, "").trim(), on: t.classList.contains('on'), preview: t.classList.contains('preview') }))`);
  const file = (p) => ev(`window.__t.text(${JSON.stringify(p)})`);
  const T = (js) => ev(`(async () => { const t = window.__t; ${js}; return true; })()`);
  const barText = `(document.querySelector('.pane-bar:not([hidden])')?.textContent ?? "")`;
  const button = (re) => ev(`(() => { const b = [...document.querySelectorAll('.pane-bar button')].find((x) => ${re}.test(x.textContent)); b?.click(); return !!b; })()`);
  const held = () => ev(`(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })()`);
  const cells = `[...${shown}?.querySelectorAll('.nb-root .cell textarea') ?? []].map((t) => t.value).join("|")`;
  const key = async (k, code, vk, modifiers = 0) => { for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, modifiers }); };
  const type = async (sel, text) => { await ev(`(() => { const t = ${sel}; t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`); await send("Input.insertText", { text }); };
  const edit = async () => { await until(`[...${shown}?.querySelectorAll('.place-head .mode-toggle') ?? []].some((b) => !b.hidden && /Edit/.test(b.textContent))`, 10000); await ev(`([...${shown}.querySelectorAll('.place-head .mode-toggle')].find((b) => !b.hidden && /Edit/.test(b.textContent)).click(), true)`); };
  const area = `${shown}?.querySelector('textarea.lf-edit')`;
  const editText = async (text) => { await edit(); await until(`!!${area}`, 5000); await type(area, text); };
  const notebook = (name = "notes.ipynb", want = "x = 1") => press(name).then(() => until(`!!${shown}?.querySelector('[data-nb=runall]') && ${cells} === ${JSON.stringify(want)}`, 20000)).then(() => sleep(300));
  const cell = `${shown}.querySelector('.nb-root .cell textarea')`;
  const texSrc = `${shown}?.querySelector('iframe.tex-frame')?.contentDocument?.querySelector('.tex-page .tex-src')`;
  const latex = async (name = "paper.tex") => { await press(name); await until(`/Hello/.test(${texSrc}?.value ?? "") && !${texSrc}.readOnly`, 40000); await sleep(200); };
  const rename = async (name, to, loc) => {
    await ev(`(${row(name, loc)}.focus(), true)`);
    await key("F2", "F2", 113);
    await until(`!!document.querySelector('#side-files-body input.ft-input')`, 5000);
    await sleep(50);
    await ev(`(() => { const i = document.querySelector('#side-files-body input.ft-input'); i.focus(); i.select(); return true; })()`);
    await send("Input.insertText", { text: to });
    await key("Enter", "Enter", 13);
    await until(`!!${row(to, loc)}`, 15000);
  };
  const addText = () => ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith("+ Text cell")); b.click(); return true; })()`);

  // (the page goes into the back/forward cache and is shown again; what the machine then has is kept past its next load)
  const comeBack = async () => {
    await T(`window.__same = true; const put = t.files.set.bind(t.files); t.files.set = (p, f) => { put(p, f); sessionStorage.setItem("far:" + p, new TextDecoder().decode(f.b)); return t.files; }`);
    await ev(`(dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })), dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })), true)`);
  };
  const afresh = async (ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) if (await ev(`!window.__same && document.readyState === "complete"`).catch(() => false)) return true; return false; };
  const stays = async () => { try { await until(`/older copy of the page/.test(document.body.innerText)`, 15000); } catch { return false; } await sleep(1500); return ev(`!!window.__same`); };
  const far = (p) => ev(`sessionStorage.getItem(${JSON.stringify("far:" + p)}) ?? ""`);

  const own = `${shown}?.querySelector('textarea.code-edit')`;
  const mineText = (p) => ev(`${REG}.read(${JSON.stringify(p)}).then((r) => new TextDecoder().decode(r.bytes))`);
  const theirs = (p, t) => ev(`(async () => { const l = ${REG}, r = await l.read(${JSON.stringify(p)}); const h = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", r.bytes)), (x) => x.toString(16).padStart(2, "0")).join(""); await l.writeIfUnchanged(${JSON.stringify(p)}, new TextEncoder().encode(${JSON.stringify(t)}), h); return true; })()`);
  const mine0 = async (p, t) => {
    await ev(`${REG}.create(${JSON.stringify(p)}, new TextEncoder().encode(${JSON.stringify(t)})).then(() => true)`);
    await press(p.slice(1), "browser");
    await edit();
    await until(`!!${own}`, 5000);
  };

  // (a newer build is ready: its Reload shown, then pressed)
  const stale = async () => {
    await ev(`(() => { const f = window.fetch; window.fetch = (u, o) => /build\\.json/.test(String(u)) ? Promise.resolve(new Response(JSON.stringify({ build: "0123456789abcdef" }))) : f(u, o); })()`);
    await ev(`window.__sbCheckPageBuild()`); await until(`!document.getElementById('page-reload').hidden`, 5000);
  };
  const reload = () => ev(`window.__same = true; document.getElementById('page-reload').click(), true`);
  const notReloaded = () => until(`/Not reloaded/.test(document.querySelector('#toast')?.textContent ?? "") && !document.getElementById('page-reload').disabled`, 15000).then(() => true, () => false);

  const cases = {
    async backTexSaving() {
      await latex(); await T(`t.slowWrite = 2500`); await type(texSrc, "% last\n"); await comeBack();
      const a = await afresh();
      ok("FE-back-tex", a && /% last/.test(await far("/paper.tex")), "a LaTeX document typed in, then Back: the page loads afresh only once the machine has the edit", { a, f: await far("/paper.tex") });
    },
    async backTexRefused() {
      await latex(); await T(`const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("machine:test"); l.writeIfUnchanged = async () => { throw new Error("refused"); }`);
      await ev(`(() => { const w = ${shown}.querySelector("iframe.tex-frame").contentWindow; window.__asked = 0; w.confirm = () => (window.__asked++, false); return true; })()`);
      await type(texSrc, "% last\n"); await comeBack();
      const a = await stays(), s = await ev(`({ text: ${texSrc}?.value ?? "", ro: ${texSrc}?.readOnly, asked: window.__asked })`);
      ok("FE-back-tex-refused", a && /% last/.test(s.text) && s.ro === false && s.asked <= 1, "…refused there: the page stays with the edit, which can be gone on with", { a, ...s });
    },
    async backTexHeld() {
      // (edited, so its tab isn't the preview one the next file takes)
      await latex(); await type(texSrc, "% first\n"); await until(`/% first/.test(window.__t.text("/paper.tex"))`, 10000);
      await press("code.py"); await editText("# mine\n"); await T(`t.theirs("/code.py", "print('theirs')\\n")`); await until(`/changed elsewhere/.test(${barText})`, 10000);
      await comeBack(); const a = await stays(); await press("paper.tex"); await until(`!!${texSrc}`, 10000);
      const ro = await ev(`${texSrc}.readOnly`); await type(texSrc, "% later\n");
      for (let i = 0; i < 60 && !/% later/.test(await file("/paper.tex")); i++) await sleep(100);
      ok("FE-back-tex-held", a && !ro && /% later/.test(await file("/paper.tex")), "a page that stays for another file's sake: its LaTeX document can be written in, and is saved", { a, ro });
    },
    async backTexHere() {
      await ev(`${REG}.create("/here.tex", new TextEncoder().encode(${JSON.stringify(FILES["/paper.tex"])})).then(() => true)`);
      await press("here.tex", "browser"); await until(`/Hello/.test(${texSrc}?.value ?? "") && !${texSrc}.readOnly`, 40000); await sleep(200);
      await ev(`(() => { const l = ${REG}, w = l.writeIfUnchanged; l.writeIfUnchanged = async (...a) => { await new Promise((r) => setTimeout(r, 2500)); return w.apply(l, a); }; return true; })()`);
      await type(texSrc, "% last\n"); await comeBack();
      const a = await afresh(); await until(`!!globalThis[Symbol.for('sagebrush.file-locations.v1')]?.registered.get('browser')`, 15000);
      const t = await ev(`${REG}.read("/here.tex").then((r) => new TextDecoder().decode(r.bytes))`);
      ok("FE-back-tex-here", a && /% last/.test(t), "this browser's LaTeX document: the same", { a, t: t.slice(0, 80) });
    },
    async backNotebook() {
      await notebook(); await T(`t.slowWrite = 2500`); await type(cell, "0"); await comeBack();
      const a = await afresh();
      ok("FE-back-notebook", a && /x = 10/.test(await far("/notes.ipynb")), "a machine's notebook typed in, then Back: loaded afresh once the machine has the edit", { a, f: (await far("/notes.ipynb")).slice(0, 200) });
    },
    async backNotebookAsked() {
      await notebook(); await T(`t.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 5"]]))}, true)`); await type(cell, "0"); await comeBack();
      const a = await stays();
      ok("FE-back-notebook-asked", a && (await ev(cells)) === "x = 10" && /x = 5/.test(await file("/notes.ipynb")), "…changed there meanwhile: the page stays with the edit, theirs as it is", { a, cells: await ev(cells) });
    },
    async backReadOnly() {
      // (the place takes no writes from the first key on: another tab found this browser's files damaged, say)
      await press("code.py"); await edit(); await until(`!!${area}`, 5000);
      await ev(`(${area}.addEventListener("input", () => { window.__t.ro = true; }, { capture: true, once: true }), true)`); await type(area, "# mine\n");
      const inTime = (p, ms) => Promise.race([p, sleep(ms).then(() => null)]);
      await inTime(comeBack(), 5000); await sleep(2500);
      const alive = await inTime(ev("true"), 5000);
      if (!alive) await send("Runtime.terminateExecution");
      ok("FE-back-readonly", alive === true && (await stays()) && /# mine/.test(await ev(`${area}?.value ?? ${shown}?.innerText ?? ""`)), "typed where nothing can be written any more, then Back: the page goes on working, stays and says so", { alive });
    },
    async backTexNotLoaded() {
      // (the network gone as the document opens: the browser's own error page is in its frame)
      const gone = `(() => { const f = ${shown}?.querySelector("iframe.tex-frame"); return !!f && f.contentDocument === null; })()`;
      await send("Network.enable"); await send("Network.setBypassServiceWorker", { bypass: true });
      const cut = (e) => { const m = JSON.parse(e.data); if (m.method === "Fetch.requestPaused") void send("Fetch.failRequest", { requestId: m.params.requestId, errorReason: "InternetDisconnected" }); };
      cdp.addEventListener("message", cut); await send("Fetch.enable", { patterns: [{ urlPattern: "*tex=*" }] });
      try {
        await press("paper.tex"); await until(gone, 15000); await sleep(300);
        const n = (await tabs()).length; await ev(`(document.querySelector('#artifacts [data-close]').click(), true)`); await sleep(1000);
        ok("FE-tex-not-loaded-close", n === 1 && (await tabs()).length === 0, "a LaTeX document whose editor never loaded: its tab closes", { n, tabs: await tabs(), bar: await ev(barText) });
        await fresh(1440, "&ui=next"); await register(); await press("paper.tex"); await until(gone, 15000); await sleep(300);
      } finally { await send("Fetch.disable"); cdp.removeEventListener("message", cut); await send("Network.setBypassServiceWorker", { bypass: false }); }
      await comeBack(); const a = await afresh();
      ok("FE-back-tex-not-loaded", a, "…and Back: loaded afresh, nothing said to be unsaved", { a, said: await ev(`document.getElementById("older-copy")?.textContent ?? ""`) });
    },
    async backUntouched() {
      await notebook(); await latex(); await press("pic.png"); await until(`!!${shown}?.querySelector("img")`, 10000); await comeBack();
      const a = await afresh();
      ok("FE-back-untouched", a && !(await far("/notes.ipynb")) && !(await far("/paper.tex")), "files only looked at, then Back: loaded afresh, nothing written", { a });
    },
    async backHanded() {
      await press("code.py"); await editText("# mine\n"); await T(`t.theirs("/code.py", "print('theirs')\\n")`); await until(`/changed elsewhere/.test(${barText})`, 10000);
      await press("pic.png"); await sleep(300); await rename("code.py", "kept.py"); await comeBack(); const a = await stays();
      // (a later page of this tab kept its own text of two files: this one leaves it alone, whatever is renamed here)
      const K = (p) => `sb-location-unsaved:${JSON.stringify(["machine:test", p])}`, later = JSON.stringify({ text: "later", base: null });
      await ev(`(sessionStorage.setItem(${JSON.stringify(K("/kept.py"))}, ${JSON.stringify(later)}), sessionStorage.setItem(${JSON.stringify(K("/data.bin"))}, ${JSON.stringify(later)}), true)`);
      await rename("kept.py", "again.py"); await rename("data.bin", "data2.bin"); await press("again.py"); await until(`/changed elsewhere/.test(${barText})`, 10000).catch(() => {});
      const s = await ev(`({ text: ${area}?.value ?? ${shown}?.innerText ?? "", kept: sessionStorage.getItem(${JSON.stringify(K("/kept.py"))}), data: sessionStorage.getItem(${JSON.stringify(K("/data.bin"))}), data2: sessionStorage.getItem(${JSON.stringify(K("/data2.bin"))}) })`);
      ok("FE-back-handed", a && /# mine/.test(s.text), "unsaved text of a renamed file, not shown yet, then Back: the page stays, and the text follows the file", { a, ...s });
      ok("FE-back-later", s.kept === later && s.data === later && s.data2 === null, "…and what a later page of the tab kept is neither replaced, removed nor taken", s);
    },
    async rename() {
      await press("code.py"); await editText("# mine\n");
      await T(`t.theirs("/code.py", "print('theirs')\\n")`);
      await until(`/changed elsewhere/.test(${barText})`, 8000);
      await rename("code.py", "kept.py");
      await until(`/changed elsewhere/.test(${barText}) && /# mine/.test(${area}?.value ?? "")`, 8000).catch(() => {});
      const s = await ev(`({ text: ${area}?.value ?? ${shown}?.textContent, bar: ${barText} })`);
      ok("FE-rename-keeps", /# mine/.test(s.text) && /changed elsewhere/.test(s.bar) && (await held()), "renamed while the bar asks: the person's text, the question and the leave guard are still there", s);
      ok("FE-rename-theirs", (await file("/kept.py")) === "print('theirs')\n" && (await file("/code.py")) === null, "…nothing written over theirs, no file at the old name", [await file("/kept.py"), await file("/code.py")]);
      await sleep(700);
      await button("/Keep mine/");
      await until(`/# mine/.test(window.__t.text("/kept.py"))`, 5000).catch(() => {});
      ok("FE-rename-keep-mine", /# mine/.test(await file("/kept.py")) && !(await held()), "…Keep mine: written to the file as it's named now", await file("/kept.py"));
    },
    async renameNotebook() {
      await notebook(); await T(`t.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 5"]]))}, true)`);
      await type(cell, "0"); await until(`/changed elsewhere/.test(${barText})`, 10000);
      await rename("notes.ipynb", "kept.ipynb");
      await until(`/changed elsewhere/.test(${barText}) && ${cells} === "x = 10"`, 15000).catch(() => {});
      const s = await ev(`({ cells: ${cells}, bar: ${barText} })`);
      ok("FE-rename-notebook", s.cells === "x = 10" && /changed elsewhere/.test(s.bar) && (await held()) && /x = 5/.test(await file("/kept.ipynb")), "a notebook renamed while the bar asks: its edited cells and the question still there", s);
      await sleep(700); await button("/Keep mine/");
      await until(`/x = 10/.test(window.__t.text("/kept.ipynb"))`, 5000).catch(() => {});
      ok("FE-rename-notebook-keep", /x = 10/.test(await file("/kept.ipynb")) && (await file("/notes.ipynb")) === null, "…Keep mine: written to it as it's named now", await file("/kept.ipynb"));
    },
    async renameTwice() {
      // (the tab renamed isn't the one shown: its text waits for its view, through a second rename)
      await press("code.py"); await editText("# mine\n"); await T(`t.theirs("/code.py", "print('theirs')\\n")`); await until(`/changed elsewhere/.test(${barText})`, 8000);
      await press("notes.ipynb"); await until(`${cells} === "x = 1"`, 20000);
      await rename("code.py", "b.py"); await sleep(200); await rename("b.py", "c.py"); await sleep(200);
      const a = await held(); await press("c.py"); await until(`/changed elsewhere/.test(${barText})`, 5000).catch(() => {});
      const s = await ev(`({ text: ${area}?.value ?? "", bar: ${barText} })`);
      await sleep(700); await button("/Keep mine/"); await until(`/# mine/.test(window.__t.text("/c.py"))`, 5000).catch(() => {}); await sleep(200);
      ok("FE-rename-twice", a && /# mine/.test(s.text) && /changed elsewhere/.test(s.bar) && /# mine/.test(await file("/c.py")) && !(await held()), "renamed twice behind another tab: the text and the question there when it's shown, leaving asks till it's settled", { a, s, file: await file("/c.py") });
    },
    async closeWaiting() {
      await press("code.py"); await editText("# mine\n"); await T(`t.theirs("/code.py", "print('theirs')\\n")`); await until(`/changed elsewhere/.test(${barText})`, 8000);
      await press("notes.ipynb"); await until(`${cells} === "x = 1"`, 20000); await rename("code.py", "b.py"); await sleep(300);
      await ev(`([...document.querySelectorAll('#artifacts [data-close]')].find((b) => /b\\.py/.test(b.dataset.close)).click(), true)`); await sleep(1500);
      const copy = await file("/b (copy).py");
      ok("FE-close-waiting", /# mine/.test(copy ?? "") && !(await held()), "…or its tab closed without being shown: its text kept as a copy", { copy, held: await held() });
    },
    async notebookHome() {
      await notebook(); await T(`t.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 5"]]))}, true)`); await type(cell, "0"); await until(`/changed elsewhere/.test(${barText})`, 10000);
      await ev(`(${row("notes.ipynb")}.focus(), true)`); await key("x", "KeyX", 88, 2); await ev(`(${place("browser")}.focus(), true)`); await key("v", "KeyV", 86, 2);
      await until(`${REG}.list("/").then((es) => es.some((e) => /notes \\(copy\\)/.test(e.path)))`, 10000).catch(() => {}); await sleep(500);
      const s = await ev(`(async () => { const L = ${REG}, r = async (p) => { try { return new TextDecoder().decode((await L.read(p)).bytes); } catch { return null; } }; return { it: await r("/notes.ipynb"), copy: await r("/notes (copy).ipynb") }; })()`);
      ok("FE-move-notebook-home", /x = 5/.test(s.it ?? "") && /x = 10/.test(s.copy ?? "") && !(await held()), "a machine's notebook with edits not saved there, moved to This browser: theirs moved, the edits kept as a copy", s);
    },
    async typeWhileMoving() {
      await press("code.py"); await editText("# a\n"); await until(`/# a/.test(window.__t.text("/code.py"))`, 5000);
      await T(`const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("machine:test"), w = l.trash; l.trash = async (p) => { await new Promise((r) => setTimeout(r, 1500)); return w(p); }`);
      await ev(`(${row("code.py")}.focus(), true)`); await key("x", "KeyX", 88, 2); await ev(`(${place("browser")}.focus(), true)`); await key("v", "KeyV", 86, 2); await sleep(700);
      const still = await file("/code.py") !== null; await ev(`(${area}?.focus(), true)`); await send("Input.insertText", { text: "# late\n" }); await sleep(100); const took = await ev(`/late/.test(${area}?.value ?? "")`);
      await until(`window.__t.text("/code.py") === null`, 8000); await until(`!!${shown}?.querySelector('.code-view')`, 8000).catch(() => {});
      ok("FE-type-while-moving", still && !took && /# a/.test(await ev(`${shown}?.textContent ?? ""`)), "while a file is copied to another place, it takes no typing (which would go to the one left behind)", { still, took });
    },
    async texHome() {
      await latex(); await ev(`(${row("paper.tex")}.focus(), true)`); await key("x", "KeyX", 88, 2); await ev(`(${place("browser")}.focus(), true)`); await key("v", "KeyV", 86, 2);
      await until(`window.__t.text("/paper.tex") === null`, 8000); await until(`/Hello/.test(${texSrc}?.value ?? "") && /This browser/.test(${shown}.querySelector('.place-head')?.textContent ?? "")`, 20000).catch(() => {});
      const a = await ev(`!!${texSrc} && /This browser/.test(${shown}.querySelector('.place-head')?.textContent ?? "")`); await press("paper.tex", "browser"); await sleep(400); const t = await tabs();
      ok("FE-tex-home", a && t.length === 1, "a machine's LaTeX document moved to This browser: in the LaTeX editor, and one tab for it", { a, t });
    },
    async typeAtOnce() {
      await notebook(); await T(`t.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 5"]]))}, true)`); await type(cell, "0"); await until(`/changed elsewhere/.test(${barText})`, 10000);
      await T(`t.slowRead = 2500`); await rename("notes.ipynb", "kept.ipynb"); await until(`${cells} === "x = 10"`, 10000); await type(cell, "0"); await sleep(900); const a = await held();
      await until(`/changed elsewhere/.test(${barText})`, 8000); await T(`t.slowRead = 0`); await sleep(700); await button("/Keep mine/"); await until(`/x = 100/.test(window.__t.text("/kept.ipynb"))`, 6000).catch(() => {});
      ok("FE-nb-type-at-once", a && /x = 100/.test(await file("/kept.ipynb")), "typed in a renamed notebook before its file is read there: not said as saved, and written with the rest", { a, file: (await file("/kept.ipynb")).slice(0, 200) });
    },
    async failedClose() {
      await notebook(); await T(`t.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 5"]]))}, true)`); await type(cell, "0"); await until(`/changed elsewhere/.test(${barText})`, 10000);
      await T(`globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("machine:test").create = async () => { throw new Error("offline"); }`);
      await ev(`(document.querySelector('#artifacts [data-close]').click(), true)`); await until(`/kept as a copy/.test(${barText})`, 9000);
      ok("FE-nb-failed-close", (await held()) && (await ev(cells)) === "x = 10", "a close that could neither save nor keep a copy: it stays, and leaving the page asks", await ev(cells));
    },
    async leaveClosing() {
      await notebook(); await T(`t.slowWrite = 1500`); await type(cell, "0"); await ev(`(document.querySelector('#artifacts [data-close]').click(), true)`); await sleep(700);
      const a = { held: await held(), file: /x = 10/.test(await file("/notes.ipynb")) }; await until(`/x = 10/.test(window.__t.text("/notes.ipynb"))`, 6000); await sleep(700);
      ok("FE-nb-leave-closing", a.held && !a.file && !(await held()), "a notebook closed while its save is on its way: leaving the page asks until it's written, then no more", { a, held: await held() });
    },
    async leaveReading() {
      await notebook(); await T(`t.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 5"]]))}, true)`); await type(cell, "0"); await until(`/changed elsewhere/.test(${barText})`, 10000);
      await T(`t.slowRead = 3000`); await rename("notes.ipynb", "kept.ipynb"); await sleep(150);
      ok("FE-nb-leave-reading", (await held()) && !(await ev(barText)), "a renamed notebook with edits, its file still being read: leaving the page asks", await ev(barText));
    },
    async renameHidden() {
      await press("code.py"); await editText("# mine\n"); await T(`t.theirs("/code.py", "print('theirs')\\n")`); await until(`/changed elsewhere/.test(${barText})`, 8000);
      await press("pic.png"); await until(`!!${shown}?.querySelector('.host-img')`, 10000); const a = await held(); await rename("code.py", "b.py"); await sleep(300);
      ok("FE-rename-hidden", a && (await held()), "a file with a question open, renamed once behind another tab: leaving the page still asks", { a, b: await held() });
    },
    async renameHiddenNotebook() {
      await notebook(); await T(`t.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 5"]]))}, true)`); await type(cell, "0"); await until(`/changed elsewhere/.test(${barText})`, 10000);
      await press("pic.png"); await until(`!!${shown}?.querySelector('.host-img')`, 10000); await rename("notes.ipynb", "b.ipynb"); await sleep(400);
      ok("FE-rename-hidden-notebook", await held(), "…a notebook: the same");
    },
    async unreadableMoved() {
      await notebook(); await T(`t.theirs("/notes.ipynb", "in progress")`); await until(`/can't be read as a notebook/.test(${shown}.innerText)`, 8000); await type(cell, "0"); await until(`/changed elsewhere/.test(${barText})`, 6000);
      await T(`t.away()`); await sleep(300); await T(`t.connect()`); await sleep(1800);
      const a = { file: await file("/notes.ipynb"), bar: await ev(barText), held: await held() };
      ok("FE-unreadable-reconnect", a.file === "in progress" && /changed elsewhere/.test(a.bar) && a.held, "edits over a file that can't be read as a notebook, its place connected again: still asked, the file as it is", a);
      await rename("notes.ipynb", "b.ipynb"); await sleep(2000);
      const b = { file: await file("/b.ipynb"), bar: await ev(barText), held: await held(), cells: await ev(cells) };
      ok("FE-unreadable-rename", b.file === "in progress" && /changed elsewhere/.test(b.bar) && b.held && b.cells === "x = 10", "…renamed: the same, the edits shown", b);
    },
    async goneBack() {
      await notebook(); const was = await file("/notes.ipynb"); await T(`t.files.delete("/notes.ipynb"); t.tell()`); await sleep(400); await type(cell, "0"); await sleep(200); await T(`t.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 1"]]))})`);
      await until(`/x = 10/.test(window.__t.text("/notes.ipynb"))`, 5000).catch(() => {}); const a = { back: was.length, file: await file("/notes.ipynb"), bar: await ev(barText), held: await held() };
      ok("FE-nb-gone-back", /x = 10/.test(a.file) || (/changed elsewhere|deleted/.test(a.bar) && a.held), "its file gone, a cell typed in, the file back: the edit written or asked about", a);
    },
    async goneOther() {
      await notebook(); await T(`t.files.delete("/notes.ipynb"); t.tell()`); await sleep(400); await type(cell, "0"); await sleep(1200); const a = await ev(barText); await T(`t.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 5"]]))})`); await sleep(1500);
      const b = { file: await file("/notes.ipynb"), cells: await ev(cells), bar: await ev(barText), held: await held() };
      ok("FE-nb-gone-other", /deleted/.test(a) && /x = 5/.test(b.file) && b.cells === "x = 10" && !!b.bar && b.held, "…another version back: asked, neither text lost", { a, b });
    },
    async unreadableAtOnce() {
      await notebook(); await T(`t.theirs("/notes.ipynb", "in progress")`); await until(`/can't be read as a notebook/.test(${shown}.innerText)`, 8000); await type(cell, "0"); await T(`t.connect()`); await sleep(1500);
      const a = { file: await file("/notes.ipynb"), bar: await ev(barText) };
      ok("FE-unreadable-at-once", a.file === "in progress" && /changed elsewhere/.test(a.bar), "a file that can't be read as a notebook, its place connected again right after a key: asked, the file as it is", a);
      await sleep(700); await button("/Keep mine/"); await type(cell, "0"); await until(`/x = 100/.test(window.__t.text("/notes.ipynb"))`, 6000).catch(() => {}); await sleep(400);
      const b = { bar: await ev(barText), warn: await ev(`/can't be read/.test(${shown}.innerText)`), held: await held(), file: await file("/notes.ipynb") };
      ok("FE-unreadable-kept", !b.bar && !b.warn && !b.held && /x = 100/.test(b.file), "…Keep mine, typing on: written, the warning gone, nothing more asked", b);
    },
    async unreadableReload() {
      await notebook(); await T(`t.theirs("/notes.ipynb", "in progress")`); await until(`/can't be read as a notebook/.test(${shown}.innerText)`, 8000); await type(cell, "0"); await until(`/changed elsewhere/.test(${barText})`, 6000);
      await sleep(700); await button("/Reload theirs/"); await sleep(1500);
      ok("FE-unreadable-reload", !(await ev(barText)) && !(await held()) && (await file("/notes.ipynb")) === "in progress", "…Reload theirs: settled, the file as it is", await ev(barText));
    },
    async binaryBack() {
      await notebook(); const was = await file("/notes.ipynb"); await T(`t.theirs("/notes.ipynb", "a\\0b")`); await until(`${cell}?.readOnly`, 5000); await T(`t.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 1"]]))})`); await sleep(500);
      const a = await ev(`({ ro: ${cell}.readOnly, warn: /not a text file/.test(${shown}.innerText) })`);
      await T(`t.files.delete("/notes.ipynb"); t.tell()`); await sleep(300); await T(`t.connect()`); await sleep(300); await T(`t.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 1"]]))})`); await sleep(500);
      const b = await ev(`${cell}.readOnly`); await type(cell, "0"); await until(`/x = 10/.test(window.__t.text("/notes.ipynb"))`, 5000).catch(() => {});
      ok("FE-nb-back-writable", !!was && !a.ro && !a.warn && !b && /x = 10/.test(await file("/notes.ipynb")), "a notebook's file replaced or gone, then as it was: written in again, no warning left", { a, b });
    },
    async binaryAway() {
      await notebook(); await T(`t.theirs("/notes.ipynb", "a\\0b")`); await until(`${cell}?.readOnly`, 5000); await T(`t.away()`); await sleep(400); const a = await ev(`${cell}.readOnly`); await type(cell, "0"); await sleep(700);
      const b = await ev(cells); await T(`t.files.delete("/notes.ipynb"); t.connect()`); await sleep(500); const c = await ev(`${cell}.readOnly`);
      await T(`t.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 1"]]))})`); await until(`!${cell}.readOnly`, 5000).catch(() => {}); await type(cell, "0"); await until(`/x = 10/.test(window.__t.text("/notes.ipynb"))`, 5000).catch(() => {});
      ok("FE-nb-binary-away", a && b === "x = 1" && c && /x = 10/.test(await file("/notes.ipynb")), "a notebook replaced by what isn't text, then its place gone, or the file: nothing is typed that couldn't be kept; back as it was: written in again", { a, b, c, file: await file("/notes.ipynb") });
    },
    async dropped() {
      await notebook(); await T(`t.theirs("/notes.ipynb", "in progress")`); await until(`/can't be read as a notebook/.test(${shown}.innerText)`, 8000); await type(cell, "0"); await until(`/changed elsewhere/.test(${barText})`, 6000);
      await sleep(700); await button("/Reload theirs/"); await sleep(600); const a = await ev(cells); await T(`t.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 8"]]))})`); await until(`${cells} === "x = 8"`, 5000).catch(() => {}); const b = await ev(cells);
      await type(cell, "2"); await until(`/x = 82/.test(window.__t.text("/notes.ipynb"))`, 5000).catch(() => {}); const f = JSON.parse(await file("/notes.ipynb")).cells.map((c) => c.source.join(""));
      ok("FE-unreadable-dropped", a === "x = 1" && b === "x = 8" && f.join("|") === "x = 82", "Reload theirs over a file that isn't a notebook, then it's one again: the edits dropped never come back", { a, b, f });
    },
    async droppedRenamed() {
      await notebook(); await T(`t.theirs("/notes.ipynb", "in progress")`); await until(`/can't be read as a notebook/.test(${shown}.innerText)`, 8000); await type(cell, "0"); await until(`/changed elsewhere/.test(${barText})`, 6000);
      await rename("notes.ipynb", "b.ipynb"); await until(`/changed elsewhere/.test(${barText}) && ${cells} === "x = 10"`, 8000).catch(() => {}); await sleep(1000); await button("/Reload theirs/"); await sleep(600);
      await T(`t.theirs("/b.ipynb", ${JSON.stringify(nb([["c1", "x = 8"]]))})`); await until(`${cells} === "x = 8"`, 5000).catch(() => {}); await type(cell, "2"); await until(`/x = 82/.test(window.__t.text("/b.ipynb"))`, 5000).catch(() => {}); const f = JSON.parse(await file("/b.ipynb")).cells.map((c) => c.source.join(""));
      ok("FE-unreadable-dropped-renamed", f.join("|") === "x = 82", "…renamed before Reload theirs: the same", f);
    },
    async droppedTwice() {
      await notebook(); await T(`t.theirs("/notes.ipynb", "in progress")`); await until(`/can't be read as a notebook/.test(${shown}.innerText)`, 8000);
      await ev(`(${cell}.focus(), true)`); await key("Enter", "Enter", 13, 8); await until(`/changed elsewhere/.test(${barText})`, 30000); const ran = await ev(`/\\d/.test(${shown}.querySelector('.nb-root .cell').innerText)`);
      await sleep(700); await button("/Reload theirs/"); await sleep(1500); await type(cell, "0"); await until(`/changed elsewhere/.test(${barText})`, 6000).catch(() => {}); await sleep(700); await button("/Reload theirs/"); await sleep(800);
      const a = { cells: await ev(cells), bar: await ev(barText), held: await held(), file: await file("/notes.ipynb") };
      ok("FE-unreadable-dropped-twice", ran && a.cells === "x = 1" && !a.bar && !a.held && a.file === "in progress", "…a cell run, dropped, then typed in and dropped again: settled each time", a);
    },
    async droppedSame() {
      await notebook(); await T(`t.theirs("/notes.ipynb", "in progress")`); await until(`/can't be read as a notebook/.test(${shown}.innerText)`, 8000); await type(cell, "0"); await until(`/changed elsewhere/.test(${barText})`, 6000);
      await sleep(700); await button("/Reload theirs/"); await sleep(600); await T(`t.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 1"]]))})`); await sleep(600); await type(cell, "2"); await until(`/x = 12/.test(window.__t.text("/notes.ipynb"))`, 5000).catch(() => {});
      ok("FE-unreadable-dropped-same", (await ev(cells)) === "x = 12" && /x = 12/.test(await file("/notes.ipynb")), "…as it was before: the same", { cells: await ev(cells), file: await file("/notes.ipynb") });
    },
    async droppedBinary() {
      await notebook(); await T(`t.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 5"]]))}, true)`); await type(cell, "0"); await until(`/changed elsewhere/.test(${barText})`, 10000); await T(`t.theirs("/notes.ipynb", "a\\0b")`);
      await sleep(700); await button("/Reload theirs/"); await sleep(600); const a = await ev(`({ cells: ${cells}, ro: ${cell}.readOnly })`); await T(`t.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 11"]]))})`); await until(`${cells} === "x = 11"`, 5000).catch(() => {});
      await type(cell, "2"); await until(`/x = 112/.test(window.__t.text("/notes.ipynb"))`, 5000).catch(() => {}); const f = JSON.parse(await file("/notes.ipynb")).cells.map((c) => c.source.join(""));
      ok("FE-binary-dropped", a.cells === "x = 1" && a.ro && f.join("|") === "x = 112", "…over what isn't text: the same", { a, f });
    },
    async reloadThenTheirs() {
      await notebook(); await T(`t.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 5"]]))}, true)`); await type(cell, "0"); await until(`/changed elsewhere/.test(${barText})`, 10000); await sleep(700); await button("/Reload theirs/"); await until(`${cells} === "x = 5"`, 5000).catch(() => {}); const a = await ev(cells);
      await T(`t.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 6"]]))})`); await until(`${cells} === "x = 6"`, 5000).catch(() => {});
      ok("FE-nb-reload-then-theirs", a === "x = 5" && (await ev(cells)) === "x = 6", "Reload theirs, then another change there: shown in place, one cell", { a, b: await ev(cells) });
    },
    async becomesNotebook() {
      await T(`t.theirs("/notes.ipynb", "unfinished")`); await press("notes.ipynb"); await until(`/isn't a notebook/.test(${shown}?.innerText ?? "")`, 15000);
      await T(`t.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 8"]]))})`); await until(`${cells} === "x = 8"`, 8000).catch(() => {});
      ok("FE-nb-becomes", (await ev(cells)) === "x = 8" && !/isn't a notebook/.test(await ev(`${shown}.innerText`)), "a file that isn't a notebook yet: opened once it is", await ev(cells));
    },
    async becomesBinary() {
      await notebook(); await T(`t.theirs("/notes.ipynb", "a\\0b")`); await until(`${cell}?.readOnly`, 5000).catch(() => {});
      ok("FE-nb-becomes-binary", await ev(`${cell}?.readOnly === true && /not a text file/.test(${shown}.innerText)`), "a notebook replaced by what isn't text: said, and nothing more is typed in it");
    },
    async lookedAt() {
      const plain = nb([["c1", "x = 1"]]); await notebook(); await press("pic.png");
      await until(`!!${shown}?.querySelector('.host-img')`, 10000); await sleep(300);
      ok("FE-nb-untouched", (await file("/notes.ipynb")) === plain && (await ev(`window.__t.writes`)) === 0, "a notebook only looked at, then closed: not written", await file("/notes.ipynb"));
    },
    async changedOpening() {
      await T(`t.slowRead = 0`);
      // (its first text read; changed before the notebook is up)
      await ev(`(() => { const t = window.__t, get = t.files.get.bind(t.files); let n = 0; t.files.get = (p) => { const f = get(p); if (p === "/notes.ipynb" && ++n === 1) setTimeout(() => t.theirs(p, ${JSON.stringify(nb([["c1", "x = 7"]]))}), 0); return f; }; return true; })()`);
      await press("notes.ipynb"); await until(`!!${shown}?.querySelector('.nb-root .cell textarea')`, 20000); await until(`${cells} === "x = 7"`, 3000).catch(() => {});
      const c = await ev(cells); await press("pic.png"); await until(`!!${shown}?.querySelector('.host-img')`, 10000); await sleep(300);
      ok("FE-nb-changed-opening", c === "x = 7" && /x = 7/.test(await file("/notes.ipynb")) && (await ev(`window.__t.writes`)) === 0, "changed while it opens: the change shown, and never written over", { c, file: await file("/notes.ipynb") });
    },
    async unreadable() {
      await notebook(); await T(`t.theirs("/notes.ipynb", "in progress")`); await until(`/can't be read as a notebook/.test(${shown}.innerText)`, 8000);
      await press("pic.png"); await until(`!!${shown}?.querySelector('.host-img')`, 10000); await sleep(300);
      ok("FE-nb-unreadable-close", (await file("/notes.ipynb")) === "in progress", "its file changed to what isn't a notebook, then closed with nothing edited: left as it is", await file("/notes.ipynb"));
    },
    async unreadableEdited() {
      await notebook(); await T(`t.theirs("/notes.ipynb", "in progress")`); await until(`/can't be read as a notebook/.test(${shown}.innerText)`, 8000);
      await type(cell, "0"); await until(`/changed elsewhere/.test(${barText})`, 6000).catch(() => {});
      ok("FE-nb-unreadable-edit", (await file("/notes.ipynb")) === "in progress" && /changed elsewhere/.test(await ev(barText)), "…an edit over it: asked first", [await file("/notes.ipynb"), await ev(barText)]);
    },
    async together() {
      await notebook(); await type(cell, "0"); await T(`t.theirs("/notes.ipynb", ${JSON.stringify(nb([["c1", "x = 5"]]))})`);
      await until(`/changed elsewhere/.test(${barText})`, 5000).catch(() => {}); await sleep(1200);
      const s = { cells: await ev(cells), bar: await ev(barText), file: JSON.parse(await file("/notes.ipynb")).cells.map((c) => c.source) };
      ok("FE-nb-together", /changed elsewhere/.test(s.bar) && s.cells === "x = 10" && s.file.length === 1 && /x = 5/.test(s.file[0]), "typed here and changed there at once: the bar asks, nothing merged or written before", s);
      ok("FE-nb-together-held", await held(), "…and leaving the page asks");
    },
    async undo() {
      await register({ ...FILES, "/a.md": "A\n" }); await press("a.md"); await edit();
      await until(`document.activeElement === ${shown}.querySelector('.me-c')`, 5000);
      await key("End", "End", 35); await send("Input.insertText", { text: "B" }); await until(`window.__t.text("/a.md") === "AB\\n"`, 6000);
      await key("Backspace", "Backspace", 8);
      await until(`window.__t.text("/a.md") === "A\\n"`, 4000).catch(() => {}); await sleep(200);
      const said = await ev(`${shown}.querySelector('.saved').textContent`);
      ok("FE-md-undo", (await file("/a.md")) === "A\n" && said === "Saved", "Markdown typed, saved, then undone: the file as it was, said as saved", { file: await file("/a.md"), said });
    },
    async texRename() {
      await latex(); await T(`t.slowWrite = 900`); await type(texSrc, "% mine\n"); await sleep(1300);
      await rename("paper.tex", "thesis.tex"); await sleep(1500);
      ok("FE-tex-rename", /% mine/.test(await file("/thesis.tex")) && (await file("/paper.tex")) === null, "a LaTeX document renamed while its save is on its way: one file, the edit in it", [await file("/thesis.tex"), await file("/paper.tex")]);
      await until(`/% mine/.test(${texSrc}?.value ?? "")`, 30000).catch(() => {});
      ok("FE-tex-rename-shown", /% mine/.test(await ev(`${texSrc}?.value ?? ""`)), "…and shown in its tab");
    },
    async texRenameAtOnce() {
      await latex(); await type(texSrc, "% mine\n"); await rename("paper.tex", "thesis.tex"); await sleep(1500);
      ok("FE-tex-rename-typed", /% mine/.test(await file("/thesis.tex")) && (await file("/paper.tex")) === null, "…renamed right after typing, before its save began: the same", [await file("/thesis.tex"), await file("/paper.tex")]);
    },
    async texConflict() {
      // (answered No to "leave anyway?": the harness accepts dialogs, so the question is answered in the frame)
      await latex(); await ev(`(() => { const w = ${shown}.querySelector('iframe.tex-frame').contentWindow; window.__asked = 0; w.confirm = () => (window.__asked++, false); return true; })()`);
      await T(`t.theirs("/paper.tex", t.text("/paper.tex") + "% theirs\\n", true)`); await type(texSrc, "% mine\n"); await sleep(1500);
      await ev(`(${row("paper.tex")}.focus(), true)`); await key("F2", "F2", 113); await until(`!!document.querySelector('#side-files-body input.ft-input')`, 5000); await sleep(50);
      await ev(`(document.querySelector('#side-files-body input.ft-input').select(), true)`); await send("Input.insertText", { text: "thesis.tex" }); await key("Enter", "Enter", 13); await sleep(1500);
      const s = await ev(`({ asked: window.__asked, mine: /% mine/.test(${texSrc}?.value ?? ""), ro: ${texSrc}?.readOnly })`), f = [await file("/paper.tex"), await file("/thesis.tex")];
      ok("FE-tex-conflict", s.asked === 1 && s.mine && s.ro === false && /% theirs/.test(f[0]) && f[1] === null, "a LaTeX document whose save meets a change there, then renamed: asked before its edits go; No keeps them, and its name", { s, f });
    },
    async texNotRenamed() {
      await latex(); await T(`globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("machine:test").rename = async () => { throw new Error("refused"); }`);
      await ev(`(${row("paper.tex")}.focus(), true)`); await key("F2", "F2", 113); await until(`!!document.querySelector('#side-files-body input.ft-input')`, 5000); await sleep(50);
      await ev(`(document.querySelector('#side-files-body input.ft-input').select(), true)`); await send("Input.insertText", { text: "thesis.tex" }); await key("Enter", "Enter", 13);
      await until(`/refused/.test(document.querySelector('#toast')?.textContent ?? "")`, 8000); await sleep(200);
      ok("FE-tex-not-renamed", (await ev(`${texSrc}.readOnly`)) === false, "a rename that's refused: the document can still be written in");
    },
    async readOnly() {
      await T(`t.ro = true`); await notebook(); const ro = () => ev(`${cell}?.readOnly`);
      const before = await ro(); await ev(`(document.querySelector('#artifacts .tab-x, #artifacts [data-close]').click(), true)`); await sleep(1200);
      ok("FE-nb-readonly-close", before === true && (await tabs()).length === 0 && !(await ev(barText)), "a read-only notebook closed: it closes, nothing said about unsaved changes", { before, tabs: await tabs(), bar: await ev(barText) });
    },
    async guard() {
      await notebook(); const a = await held(); await T(`t.slowWrite = 800`); await addText(); await sleep(50); const b = await held();
      await until(`window.__t.writes > 0`, 8000); await sleep(600); const c = await held();
      ok("FE-nb-guard-menu", !a && b && !c, "a text cell added from the menu: leaving asks till it's saved, not after", { a, b, c });
      await T(`t.slowWrite = 0`); const w = await ev(`window.__t.writes`); await type(cell, "0"); await sleep(30); const d = await held(); await until(`window.__t.writes > ${w}`, 8000); await sleep(400); const e = await held();
      ok("FE-nb-guard-typed", d && !e, "…typed: the same", { d, e });
    },
    async retry() {
      await T(`t.fail = "the line is down"`); await press("notes.ipynb"); await until(`/the line is down/.test(${barText})`, 10000);
      await T(`t.fail = ""`); await sleep(700); await button("/Try again/"); await until(`${cells} === "x = 1"`, 10000).catch(() => {});
      const s = await ev(`({ cells: ${cells}, bar: ${barText}, text: ${shown}.innerText })`);
      ok("FE-nb-retry", s.cells === "x = 1" && !s.bar && !/Couldn't open it/.test(s.text), "its first read failed, then Try again: its cells shown, the warning gone", { ...s, text: s.text.slice(0, 200) });
    },
    async retrySave() {
      await notebook(); await T(`t.fail = ""; const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("machine:test"), w = l.writeIfUnchanged; t.refuse = true; l.writeIfUnchanged = (...x) => t.refuse ? Promise.reject(new Error("disk full")) : w(...x)`);
      await type(cell, "0"); await until(`/disk full/.test(${barText})`, 8000); const a = await held();
      await T(`t.refuse = false`); await sleep(700); await button("/Try again/"); await until(`/x = 10/.test(window.__t.text("/notes.ipynb"))`, 8000); await sleep(700);
      const b = { held: await held(), bar: await ev(barText) }, w = await ev(`window.__t.writes`); await type(cell, "0"); await until(`/x = 100/.test(window.__t.text("/notes.ipynb"))`, 8000).catch(() => {});
      ok("FE-nb-retry-save", a && !b.held && !b.bar && /x = 100/.test(await file("/notes.ipynb")), "a save refused, then Try again: written, leaving no longer asks, and the next edit saves", { a, b, w });
    },
    async language() {
      await notebook(); const mode = () => ev(`(() => { const s = [...${shown}.querySelectorAll('select')].find((x) => [...x.options].some((o) => /sage/i.test(o.value + o.textContent))); return s ? s.selectedOptions[0].textContent : null; })()`);
      const a = await mode(); const j = JSON.parse(nb([["c1", "2^3"]])); j.metadata.kernelspec = { name: "sagemath", display_name: "SageMath", language: "sage" }; j.metadata.language_info = { name: "sage" };
      await T(`t.theirs("/notes.ipynb", ${JSON.stringify(JSON.stringify(j))})`); await until(`${cells} === "2^3"`, 8000); await sleep(200); const b = await mode();
      ok("FE-nb-language", /python/i.test(a) && /sage/i.test(b), "its file changed to a Sage notebook: the language shown follows", { a, b });
    },
    async pinTex() {
      const tab = (all) => all.find((x) => x.title === "paper.tex"); await latex(); const a = await tabs(); await type(texSrc, "% mine\n"); await sleep(200); const b = await tabs(); await press("code.py"); await until(`!!${shown}?.querySelector('.code-view')`, 15000); const c = await tabs();
      ok("FE-tex-pin", tab(a)?.preview && tab(b) && !tab(b).preview && c.length === 2, "a LaTeX document edited in its frame: its preview tab is kept", { a, b, c });
    },
    async pinNotebook() {
      const tab = (all) => all.find((x) => x.title === "notes.ipynb"); await notebook(); const a = await tabs(); await addText(); await sleep(400); const b = await tabs();
      ok("FE-nb-pin", a.length === 1 && tab(a)?.preview && tab(b) && !tab(b).preview, "a text cell added from the notebook's menu: its preview tab is kept", { a, b });
    },
    async pinMarkdown() {
      const field = `${shown}?.querySelector('.me-doc, .mb-edit, textarea')`, caret = `(() => { const e = ${shown}.querySelector('[contenteditable=true], textarea'); e.focus(); return true; })()`;
      await ev(`${REG}.create("/mine.md", new TextEncoder().encode("abc\\n")).then(() => true)`);
      await register({ ...FILES, "/a.md": "abc\n" });
      for (const [name, loc, id] of [["a.md", "machine:test", "place"], ["mine.md", "browser", "browser"]]) {
        const tab = (all) => all.find((x) => x.title === name);
        await press(name, loc); await until(`/abc/.test(${shown}?.querySelector('.place-view, .place-body, .file-body')?.textContent ?? "")`, 10000); const a = await tabs();
        await edit(); await until(`!!${shown}?.querySelector('[contenteditable=true], textarea')`, 8000); await ev(caret); const b = await tabs();
        await send("Input.insertText", { text: "x" }); await sleep(1200); await press("code.py"); await until(`!!${shown}?.querySelector('.code-view')`, 15000); const c = await tabs();
        ok(`FE-md-pin-${id}`, tab(a)?.preview && tab(b)?.preview && tab(c) && !tab(c).preview, `a Markdown file (${id}) edited: its preview tab is kept, and not before`, { a, b, c });
      }
    },
    async renamePlace() {
      await ev(`(navigator.clipboard.writeText = async (t) => { window.__copied = t; }, true)`);
      await register({ ...FILES, "/a.md": "abc\n" });
      const views = [["notes.ipynb", `!!${shown}?.querySelector('[data-nb=runall]') && ${cells} === "x = 1"`], ["pic.png", `!!${shown}?.querySelector('.host-img')`], ["plan.board.json", `!!${shown}?.querySelector('.board-frame')`], ["data.bin", `!!${shown}?.querySelector('.host-dl')`], ["code.py", `!!${shown}?.querySelector('.code-view')`], ["paper.tex", `/Hello/.test(${texSrc}?.value ?? "")`]];
      const to = async (name) => { await T(`t.away(); const l = t.make(); l.label = "${name} label"; l.place = { name: "${name}" }; globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.set(l.id, l); t.say()`); await sleep(400); };
      let n = 0;
      for (const [name, there] of views) {
        await press(name); await until(there, 40000);
        const box = `box${++n}`; await to(box);
        await ev(`(window.__copied = "", ${shown}.querySelector('.place-copy').click(), true)`); await sleep(100);
        const s = { copied: await ev(`window.__copied`), title: await ev(`${shown}.querySelector('.place-copy').title`), where: await ev(`${shown}.querySelector('.place-where').textContent`) };
        ok(`FE-place-renamed-${name}`, s.copied === `${box}:/${name}` && s.title === s.copied && s.where.includes(`${box} label`), `${name} open, its place renamed: Copy address and the head have the new name`, s);
        if (name === "notes.ipynb") {
          await ev(`(window.__copied = "", ${shown}.querySelector('[data-nb=filebtn]').click(), [...document.querySelectorAll('[data-f=copyaddr]')].find((b) => b.offsetParent).click(), true)`); await sleep(100);
          const c = await ev(`window.__copied`); ok("FE-place-renamed-file-menu", c === `${box}:/${name}`, "…and the notebook's File menu", c);
        }
      }
    },
    async readOnlyMenu() {
      const more = async () => { await ev(`(${shown}.querySelector('[data-nb=morebtn]').click(), true)`); return ev(`(() => { const b = [...document.querySelectorAll('[data-nb=addtext]')].find((x) => x.offsetParent), m = ${shown}.querySelector('[data-nb=mode]'); const r = { off: b.disabled, mode: m.disabled }; b.click(); if (b.offsetParent) ${shown}.querySelector('[data-nb=morebtn]').click(); return r; })()`); };
      const n = () => ev(`${shown}.querySelectorAll('.nb-root .cell').length`), said = () => ev(`${shown}.querySelector('.hnb-saved').textContent`);
      await T(`t.ro = true`); await notebook(); const first = await said(); await sleep(2500);
      const b = { first, later: await said(), writes: await ev(`window.__t.writes`) }; ok("FE-nb-readonly-says", b.first === "Read only" && b.later === "Read only" && b.writes === 0, "a read-only notebook left alone: it goes on saying Read only", b);
      const a = { ...(await more()), cells: await n(), held: await held() }; ok("FE-nb-readonly-menu", a.off && a.mode && a.cells === 1 && !a.held, "…+ Text cell and the language are off, and leaving asks nothing", a);
      await T(`t.ro = false`); await register(); await notebook(); await T(`t.files.set("/notes.ipynb", { b: new Uint8Array([0, 1, 2]), v: 99 }); t.tell()`); await sleep(1200);
      const c = { ...(await more()), cells: await n(), held: await held() }; ok("FE-nb-data-menu", c.off && c.cells === 1 && !c.held, "a notebook whose file is data now: the same", c);
      await T(`t.theirs("/notes.ipynb", ${JSON.stringify(FILES["/notes.ipynb"])})`); await sleep(1500); await ev(`(document.body.click(), true)`);
      const d = { ...(await more()), cells: await n() }; ok("FE-nb-menu-again", !d.off && !d.mode && d.cells === 2, "…and once it's a notebook again, a text cell can be added", d);
    },
    async dataToText() {
      await press("data.bin"); await until(`!!${shown}?.querySelector('.host-dl')`, 8000); await T(`t.theirs("/data.bin", "hello")`);
      const e = await until(`/hello/.test(${shown}?.querySelector('.place-body')?.textContent ?? "") && [...${shown}.querySelectorAll('.mode-toggle')].some((b) => !b.hidden && /Edit/.test(b.textContent))`, 5000).catch(() => false);
      if (e) { await editText("!"); await until(`window.__t.text("/data.bin") === "hello!"`, 6000).catch(() => {}); }
      ok("FE-data-to-text", e && (await file("/data.bin")) === "hello!", "data replaced by text elsewhere: ✎ Edit, and what's typed is saved", { e, file: await file("/data.bin") });
      await register(); await press("data.bin"); await until(`!!${shown}?.querySelector('.host-dl')`, 8000); await T(`t.away()`); await sleep(300); await register(); await sleep(500); await T(`t.theirs("/data.bin", "hello")`);
      const b = await until(`/hello/.test(${shown}?.querySelector('.place-body')?.textContent ?? "") && [...${shown}.querySelectorAll('.mode-toggle')].some((b) => !b.hidden && /Edit/.test(b.textContent))`, 5000).catch(() => false);
      if (b) { await editText("!"); await until(`window.__t.text("/data.bin") === "hello!"`, 6000).catch(() => {}); }
      ok("FE-data-to-text-back", b && (await file("/data.bin")) === "hello!", "…and the same once its host has been away and is back", { b, file: await file("/data.bin") });
    },
    async readOnlyHistory() {
      const revert = `[...${shown}.querySelectorAll('.hnb-tt button')].find((b) => /Revert/.test(b.textContent))`, history = () => ev(`(${shown}.querySelector('[data-nb=morebtn]').click(), [...document.querySelectorAll('[data-nb=timetravel]')].find((b) => b.offsetParent).click(), true)`);
      const first = () => ev(`(() => { const r = ${shown}.querySelector('.hnb-tt input[type=range]'); r.value = "0"; r.dispatchEvent(new Event("input", { bubbles: true })); return +r.max; })()`), off = () => ev(`${revert}.disabled`);
      const may = async (on) => { await T(`t.ro = ${!on}; t.tell()`); await until(`[...${shown}.querySelectorAll('.nb-root')].at(-1).querySelector('.cell textarea').readOnly === ${!on}`, 15000); await sleep(200); }; // (TimeTravel's own view is before it)
      await notebook(); await type(cell, "0"); await until(`/x = 10/.test(window.__t.text("/notes.ipynb"))`, 8000); await sleep(1500);
      await may(false); await history(); await until(`+${shown}.querySelector('.hnb-tt input[type=range]').max >= 1`, 8000); await first();
      const ro = await off(); await may(true); const rw = await off(); await may(false); const again = await off();
      ok("FE-nb-readonly-history", ro && !rw && again, "TimeTravel open as the notebook turns read only, or can be written again: Revert is off, and on, with it", { ro, rw, again });
      await may(true); await ev(`(${revert}.click(), true)`); const back = await until(`(JSON.parse(window.__t.text("/notes.ipynb")).cells.map((c) => [].concat(c.source).join("")).join("|") === "x = 1")`, 8000).catch(() => false);
      ok("FE-nb-revert-again", back, "…and then an earlier version is put back, and saved", { file: await file("/notes.ipynb") });
    },
    async previewPlace() {
      const names = async () => (await tabs()).map((t) => t.title).join(" "), dbl = async (name) => { await until(`!!${row(name)}`, 10000); return ev(`(${row(name)}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 })), true)`); };
      const drag = (from, to) => ev(`(() => { const f = (n) => [...document.querySelectorAll('#artifacts [data-drag]')].find((w) => w.textContent.includes(n)), a = f(${JSON.stringify(from)}), b = f(${JSON.stringify(to)}), d = new DataTransfer(), at = (e, type) => e.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: d, clientX: e.getBoundingClientRect().left + 2 })); at(a, 'dragstart'); at(b, 'dragover'); at(b, 'drop'); at(a, 'dragend'); return true; })()`);
      for (const where of ["chat", "home"]) {
        if (where === "home") { await ev(`(document.querySelector('#brand').click(), true)`); await until(`document.body.classList.contains('file-main')`, 5000); }
        await dbl("pic.png"); await sleep(500); await press("code.py"); await until(`!!${shown}?.querySelector('.code-view')`, 10000); await drag("code.py", "pic.png"); await sleep(200); const a = await names();
        await press("data.bin"); await sleep(700); const b = await names();
        ok(`FE-preview-first-${where}`, a === "code.py pic.png" && b === "data.bin pic.png", `the preview first of the tabs (${where}): the next one takes its place`, { a, b });
      }
      await ev(`(document.querySelector('#new').click(), true)`); await until(`!document.body.classList.contains('file-main') && !document.querySelector('#artifacts [data-tab]')?.offsetParent`, 5000);
      await dbl("pic.png"); await sleep(500); await dbl("code.py"); await sleep(500); await press("data.bin"); await sleep(500);
      const c = await names(); await ev(`(document.querySelector('#artifacts .tab.preview').closest('.tab-wrap').querySelector('[data-close]').click(), true)`); await sleep(500);
      await ev(`([...document.querySelectorAll('#artifacts [data-tab]')].find((t) => /pic/.test(t.textContent)).click(), true)`); await press("plan.board.json"); await sleep(700); const d = await names();
      ok("FE-preview-closed", c === "pic.png code.py data.bin" && d === "pic.png plan.board.json code.py", "the preview closed, another tab shown, and a file clicked: beside the tab shown", { c, d });
    },
    async besideChat() {
      // (a file beside a chat with nothing said in it, then Home, whose own tab of it was closed)
      const id = `new URLSearchParams(location.search).get("chat")`;
      await press("pic.png"); await until(`!!${shown}?.querySelector('.host-img')`, 10000); await sleep(600); const chat = await ev(id);
      await ev(`(document.querySelector('#brand').click(), true)`); await until(`document.body.classList.contains('file-main')`, 5000);
      await ev(`(document.querySelector('#threads [data-thread]').click(), true)`); await until(`!document.body.classList.contains('file-main')`, 5000);
      await ev(`(document.querySelector('#arts-top').click(), true)`); await until(`!!document.querySelector('dialog.arts-dlg[open]')`, 5000);
      await ev(`(history.back(), true)`); await until(`document.body.classList.contains('file-main')`, 5000); await sleep(300);
      const left = await ev(`!!document.querySelector('dialog.arts-dlg')`); if (left) await ev(`(document.querySelector('dialog.arts-dlg .arts-item').click(), true)`); await sleep(300);
      const s = await ev(`location.search`); ok("FE-artifacts-back", !left && !/file=/.test(s), "a chat's Artifacts open, then Back to Home: its window goes too, and Home's address names no file", { left, s });
      await send("Page.navigate", { url: `${origin}/agents/?speed=20&ui=next&new` }); await sleep(500); await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && !!${id}`, 20000); await sleep(500);
      const n = { chat: await ev(id), arts: await ev(`!document.querySelector('#arts-top').hidden`), rows: await ev(`document.querySelectorAll('#threads [data-thread]').length`) };
      ok("FE-new-beside-file", n.chat !== chat && !n.arts && n.rows === 2, "?new, the last chat with a file beside it and nothing said: a chat of its own, with no file", { was: chat, ...n });
      await send("Page.navigate", { url: `${origin}/agents/?speed=20&ui=next&new&x` }); await sleep(500); await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && !!${id}`, 20000); await sleep(500);
      ok("FE-new-unused", (await ev(id)) === n.chat, "…and ?new once more, that one unused: the same chat", await ev(id));
    },
    async twoClicks() {
      await latex();
      // (its frame answers the close after 900 ms)
      await ev(`(() => { const w = ${shown}.querySelector('iframe.tex-frame').contentWindow; w.addEventListener('message', (e) => { if (e.data?.t !== 'may-close' || e.late) return; e.stopImmediatePropagation(); setTimeout(() => { const m = new MessageEvent('message', { data: e.data, origin: e.origin, source: e.source }); m.late = true; w.dispatchEvent(m); }, 900); }, true); return true; })()`);
      await press("code.py"); await sleep(125); await press("pic.png"); await sleep(2500); const t = await tabs();
      ok("FE-two-clicks", t.length === 1 && t[0].preview && t[0].on && /pic\.png/.test(t[0].title), "two files clicked while the preview still closes: one preview, the last click's", t);
    },
    async move() {
      await ev(`${REG}.create("/mine.txt", new TextEncoder().encode("hello\\n")).then(() => true)`);
      await press("mine.txt", "browser"); await until(`!!${shown}?.querySelector('.code-view, .place-view')`, 10000);
      await ev(`(${row("mine.txt", "browser")}.focus(), true)`); await key("x", "KeyX", 88, 2); await ev(`(${place("machine:test")}.focus(), true)`); await key("v", "KeyV", 86, 2);
      await until(`window.__t.text("/mine.txt") !== null`, 10000); await until(`/Test machine/.test(${shown}?.querySelector('.place-head')?.textContent ?? "")`, 5000).catch(() => {}); await sleep(300);
      const s = { tabs: await tabs(), head: await ev(`${shown}?.querySelector('.place-head')?.textContent ?? ""`), file: await file("/mine.txt") };
      ok("FE-move-across", s.tabs.length === 1 && /Test machine/.test(s.head) && s.file === "hello\n", "cut in This browser, pasted on a machine: its tab shows it there", s);
      await editText("more\n"); await until(`window.__t.text("/mine.txt") === "hello\\nmore\\n"`, 6000).catch(() => {});
      ok("FE-move-across-edit", (await file("/mine.txt")) === "hello\nmore\n", "…and an edit goes to it there", await file("/mine.txt"));
    },
    async binary() {
      await press("data.bin"); await until(`!!${shown}?.querySelector('.host-dl')`, 8000).catch(() => {});
      const s = await ev(`({ dl: !!${shown}?.querySelector('.host-dl'), edit: [...${shown}.querySelectorAll('.mode-toggle')].some((b) => !b.hidden && /Edit/.test(b.textContent)) })`);
      ok("FE-binary", s.dl && !s.edit, "bytes 0 1 2: Download, no ✎ Edit", s);
    },
    async large() {
      const field = `!!${shown}?.querySelector('.lf-edit, .mb, .me')`, reload = () => ev(`(() => { const b = ${shown}.querySelector('.place-reload'); b?.click(); return !!b && !b.hidden; })()`);
      const now = () => ev(`({ said: /Too large to open here \\(70 MB\\)/.test(${shown}?.querySelector('.place-body')?.textContent ?? ""), download: [...${shown}?.querySelectorAll('.host-dl') ?? []].filter((b) => b.offsetParent).length, field: ${field}, held: (() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })() })`);
      const right = (s) => s.said && s.download === 1 && !s.field && !s.held;
      for (const [id, name] of [["code", "rows.csv"], ["md", "a.md"]]) {
        const p = `/${name}`;
        await register({ ...FILES, [p]: "one\n" }, { parts: true }); await press(name); await until(`/one/.test(${shown}?.querySelector('.place-body')?.textContent ?? "")`, 10000);
        await edit(); await until(field, 5000);
        await T(`t.large = "${p}"; t.theirs("${p}", "more")`); await until(`/Too large/.test(${shown}.textContent)`, 5000).catch(() => {}); await sleep(200);
        const a = await now(); ok(`FE-large-${id}`, right(a), `${name}, too large while it's edited: said, with Download, no field`, a);
        const pressed = await reload(); await sleep(700);
        const b = await now(); ok(`FE-large-${id}-reload`, pressed && right(b), "…then Reload: the same, no field whose text nothing keeps", b);
        await T(`t.connect()`); await sleep(1000);
        const c = await now(); ok(`FE-large-${id}-back`, right(c), "…then its place connected again: the same", c);
        await T(`t.large = ""; t.theirs("${p}", "two\\n")`); await until(`/two/.test(${shown}?.querySelector('.place-body')?.textContent ?? "")`, 5000).catch(() => {});
        const d = { ...(await now()), text: await ev(`${shown}?.querySelector('.place-body')?.textContent ?? ""`) }; ok(`FE-large-${id}-small`, !d.said && /two/.test(d.text), "…then small again: its text shown", d);
      }
      // (what it is now is no text, found out by Reload: shown as it is, no field over it)
      await register({ ...FILES, "/rows.csv": "one\n" }); await press("rows.csv"); await edit(); await until(field, 5000);
      await T(`t.theirs("/rows.csv", "\\0", true)`); await reload(); await sleep(1000);
      const e = await ev(`({ field: ${field}, download: !!${shown}?.querySelector('.host-dl') })`); ok("FE-data-reload", !e.field && e.download, "text replaced by data, then Reload: shown as it is, no field", e);
    },
    async picture() {
      await press("pic.png"); await until(`!!${shown}?.querySelector('.host-img')`, 10000);
      await T(`t.fail = "offline"; t.tell()`); await until(`/offline/.test(${shown}.textContent)`, 5000); await T(`t.fail = ""; t.tell()`);
      await until(`!!${shown}?.querySelector('.host-img')`, 4000).catch(() => {});
      ok("FE-picture-back", await ev(`!!${shown}?.querySelector('.host-img') && !/offline/.test(${shown}.textContent)`), "a picture that couldn't be read for a moment: shown again");
    },
    // (a text file of this browser, written 0.7 s after the last key)
    async mineReload() {
      await mine0("/words.txt", "original\n");
      await ev(`window.__same = true`); await type(own, "!"); await sleep(300);
      const saving = await ev(`${shown}.innerText + document.querySelector('#artifacts').innerText`);
      left = []; await stale(); await type(own, "?");
      await ev(`(document.getElementById('page-reload').click(), true)`);
      const a = await afresh(); await until(`!!${REG}`, 20000);
      ok("FE-mine-reload", a && (await mineText("/words.txt")) === "original\n!?" && !left.length, "the newer page's Reload just after a key: the file has it, and nothing is asked", { a, text: await mineText("/words.txt"), asked: left.length, saving: /Saving/.test(saving) });
    },
    async mineRefused() {
      await mine0("/words.txt", "original\n"); await type(own, "!");
      await until(`/Saved/.test(document.querySelector('#artifacts').innerText)`, 8000);
      await ev(`window.__same = true`); await type(own, "mine"); await theirs("/words.txt", "theirs\n");
      await until(`/Not saved/.test(document.querySelector('#artifacts').innerText)`, 8000).catch(() => {});
      left = []; stay = true; await stale();
      await ev(`(document.getElementById('page-reload').click(), true)`); await sleep(1500); stay = false;
      const r = { asked: left.length, same: await ev(`!!window.__same`), typed: await ev(`${own}?.value ?? ""`), again: await ev(`!document.getElementById('page-reload').disabled`), said: await ev(`/Not reloaded: a change in an open file/.test(document.querySelector('#toast')?.textContent ?? "")`) };
      ok("FE-mine-refused", !r.asked && r.same && /mine/.test(r.typed) && r.again && r.said, "text that couldn't be saved: Reload keeps the page and the text, and says so", r);
    },
    async reloadOpened() {
      await ev(`${REG}.create("/here.tex", new TextEncoder().encode(${JSON.stringify(FILES["/paper.tex"])})).then(() => true)`);
      await T(`const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("machine:test"), w = l.writeIfUnchanged; l.writeIfUnchanged = async (...a) => { await new Promise((go) => (t.go = go)); return w(...a); }`);
      await press("code.py"); await editText("# mine\n"); await stale(); left = []; await reload(); await until(`!!window.__t.go`, 5000);
      await press("here.tex", "browser"); await until(`/Hello/.test(${texSrc}?.value ?? "") && !${texSrc}.readOnly`, 40000); await type(texSrc, "% late\n"); await type(texSrc, "% later\n"); await T(`t.go()`);
      const a = await afresh(30000); await until(`!!${REG}`, 20000); const t = await mineText("/here.tex");
      ok("FE-reload-opened", a && /% late\n% later/.test(t) && !left.length, "Reload while a file is still being saved, another opened and typed in meanwhile: that is saved too", { a, t: t.slice(-60), asked: left.length });
    },
    async reloadStays() {
      await latex(); await type(texSrc, "% first\n"); await until(`/% first/.test(window.__t.text("/paper.tex"))`, 10000);
      await press("code.py"); await editText("# mine\n"); await T(`t.theirs("/code.py", "print('theirs')\\n")`); await until(`/changed elsewhere/.test(${barText})`, 10000);
      await stale(); left = []; await reload(); const a = await notReloaded();
      await press("paper.tex"); await until(`!!${texSrc}`, 10000); await sleep(200); const ro = await ev(`${texSrc}.readOnly`); await type(texSrc, "% later\n");
      for (let i = 0; i < 60 && !/% later/.test(await file("/paper.tex")); i++) await sleep(100);
      ok("FE-reload-stays", a && !ro && /% later/.test(await file("/paper.tex")) && !left.length, "Reload with a file that can't be saved: the page stays, and another, a LaTeX document, is written in and saved as before", { a, ro, asked: left.length });
      await press("code.py"); await until(`/changed elsewhere/.test(${barText})`, 10000); const h = await held(); await sleep(700); await button("/Keep mine/"); await until(`/# mine/.test(window.__t.text("/code.py"))`, 8000); await sleep(500);
      ok("FE-reload-settled", h && !(await held()), "...that file's own question answered and saved: leaving the page asks nothing more", { h, after: await held() });
      await reload(); ok("FE-reload-then", await afresh(), "...and Reload loads the page again");
    },
    async reloadTexRefused() {
      await latex(); await T(`const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("machine:test"); l.writeIfUnchanged = async () => { throw new Error("refused"); }`);
      await ev(`(() => { const w = ${shown}.querySelector("iframe.tex-frame").contentWindow; window.__asked = 0; w.confirm = () => (window.__asked++, false); return true; })()`);
      await type(texSrc, "% last\n"); await stale(); left = []; await reload(); const a = await notReloaded(); await sleep(1000);
      const s = await ev(`({ same: !!window.__same, text: ${texSrc}?.value.slice(-30), ro: ${texSrc}?.readOnly, asked: window.__asked })`);
      ok("FE-reload-tex-refused", a && s.same && /% last/.test(s.text) && s.ro === false && s.asked === 1 && !left.length, "a LaTeX document that can't be saved, its question answered with Cancel: asked once, the page stays with the edit", { a, ...s, browser: left.length });
    },
    async mineBrowserReload() {
      await mine0("/words.txt", "original\n"); const none = await held();
      await ev(`window.__same = true`); await type(own, "!"); await sleep(100);
      left = []; stay = true; void send("Page.reload"); await sleep(1500); stay = false;
      const r = { none, asked: left.length, same: await ev(`!!window.__same`), text: await mineText("/words.txt"), after: await held() };
      ok("FE-mine-asks", !r.none && r.asked === 1 && r.same, "the browser's own reload just after a key: it asks first, and doesn't with nothing typed", r);
      ok("FE-mine-asked-saved", r.text === "original\n!" && !r.after, "...and stayed on: saved, nothing more to ask", r);
    },
    async listeners() {
      const count = async () => { const w = await send("Runtime.evaluate", { expression: "window" }); const r = await send("DOMDebugger.getEventListeners", { objectId: w.result.objectId }); return r.listeners.filter((l) => l.type === "resize").length; };
      const n = []; for (let i = 0; i < 4; i++) { await notebook(); await press("pic.png"); await until(`!!${shown}?.querySelector('.host-img')`, 10000); await sleep(400); await send("HeapProfiler.collectGarbage"); n.push(await count()); }
      ok("FE-nb-listeners", n[3] === n[0], "a notebook previewed and closed again and again: no window listener more each time", n);
    },
    async home() {
      await ev(`${REG}.create("/mine.png", Uint8Array.from(atob(${JSON.stringify(PNG)}), (c) => c.charCodeAt(0))).then(() => true)`);
      await press("mine.png", "browser"); await until(`!!${shown}?.querySelector('.host-img')`, 10000);
      const ids = await ev(`[...document.querySelectorAll('#artifacts .pane-head > button')].map((b) => b.id)`);
      ok("FE-picture-to-home", JSON.stringify(ids) === '["to-home","close"]', "This browser's picture: ⇱ (to Home) and ✕", ids);
      await ev(`(document.querySelector('#to-home').click(), true)`); await until(`document.body.classList.contains('file-main') && !!${shown}?.querySelector('.host-img')`, 8000).catch(() => {});
      ok("FE-picture-in-home", await ev(`document.body.classList.contains('file-main') && !!${shown}?.querySelector('.host-img')`), "…⇱: shown in Home");
    },
    async reconnect() {
      await notebook(); await T(`t.away()`); await type(cell, "0"); await sleep(1500);
      const a = { cells: await ev(cells), held: await held() }; await ev(`(${shown}.querySelector('.nb-root .cell').__same = 1, true)`);
      await T(`t.connect()`); await until(`/x = 10/.test(window.__t.text("/notes.ipynb"))`, 8000).catch(() => {}); await sleep(300);
      const b = { cells: await ev(cells), held: await held(), bar: await ev(barText), same: await ev(`${shown}.querySelector('.nb-root .cell').__same === 1`), file: await file("/notes.ipynb") };
      ok("FE-nb-reconnect", a.cells === "x = 10" && a.held && b.cells === "x = 10" && b.same && /x = 10/.test(b.file) && !b.bar && !b.held, "typed while its place is away: kept, the same notebook, and written once the place is back", { a, b });
    },
  };
  const want = process.argv.slice(2);
  for (const [i, [name, f]] of Object.entries(cases).entries()) {
    if (!mine(i)) continue;
    if (want.length && !want.includes(name)) continue;
    try { await fresh(1440, "&ui=next"); await register(); await f(); if (exceptions.length) ok("FE-" + name + "-errors", false, "no page exceptions", exceptions.slice(0, 2)); }
    catch (e) { ok("FE-" + name + "-ran", false, "the case ran to its end", String(e?.message ?? e)); }
  }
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
