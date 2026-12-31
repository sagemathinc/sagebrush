// ci: web-artifacts-files.1 order=22 runner=bun chrome
// The Agents page's next UI (?ui=next), page landing S4 (the tree itself since N3: web/workspace/files-tree.ts): the Files
// tree beside the chat for every Files location
// (web/workspace/locations.ts), here the mock Cloud (?cloud=mock: web/cloud-volume/mock-demo.ts). A location's folders
// open in place (deep trees; read when opened, closed again); each row says where its file is and what's wrong with it, with Keep on this device; a file opens beside the chat in a tab of the pane (the
// open action), read only where the location is (Cloud now: no ✎ Edit, "Read only"), its text the location's; the tab
// and its text are back after a reload. In the classic UI (the default) nothing of this: no Cloud chunk, no tab.
// And a writable location (a stand-in registered by the test in the page's own registry, as a paired machine will be):
// an edit saved on the version it started from; a change made elsewhere while the person's text isn't saved shows the
// pane's bar, nothing written over it; Keep mine writes theirs over; Reload theirs drops the person's by their choice.
// A change made elsewhere leaves the caret at its words, in Markdown (the block being written stays) and in code, and the
// next key goes there; another writer of the file, once a second while the person types without a pause: all of both kept.
// (A text file, notes.txt: since N4 a Markdown file is edited in the block editor, as the prototype's; the doc's rules
// are the same for both.)
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-location-files.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const KEY = "sb-agents-layout-v1";
const STORE = "sagebrush-agents-preview-v1"; // (the classic UI's chats)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-locfiles-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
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
  let fetchAnswer = null, fetchAsked = 0;
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    // (a leave guard's dialog (beforeunload): accepted, so a navigation the test makes goes on)
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    // (the account's endpoint, answered by the test while a case sets fetchAnswer: {responseCode, body}; null: 404)
    else if (m.method === "Fetch.requestPaused") {
      fetchAsked++;
      const a = fetchAnswer ?? { responseCode: 404, body: "" };
      cdp.send(JSON.stringify({ id: ++n, method: "Fetch.fulfillRequest", params: { requestId: m.params.requestId, responseCode: a.responseCode, responseHeaders: [{ name: "content-type", value: "application/json" }], body: Buffer.from(a.body).toString("base64") } }));
    }
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const size = (width, height = 900) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await send("Runtime.enable");
  await send("Page.enable");

  /** A fresh page at `width`: chats and the stored layout cleared, then `stored` (a raw string) put back if given. */
  // (speed: the scripted preview's pace; 20 by default, so its replies are over at once; a case that needs a turn still
  //  running when it looks gives a slower one)
  const fresh = async (width, { stored = null, query = "", speed = 20 } = {}) => {
    await size(width);
    // (the chat, not Home, which the next UI opens on (page/home.ts): ?chat, the current chat)
    const url = `${origin}/agents/?speed=${speed}&chat${query}`;
    await send("Page.navigate", { url });
    await until(`location.origin === ${JSON.stringify(origin)} && document.readyState === 'complete'`);
    await ev(`(() => { localStorage.clear(); ${stored == null ? "" : `localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(stored)});`} })()`);
    exceptions = [];
    await send("Page.navigate", { url });
    await sleep(300);
    // (the page loaded with its editor, as before, AND either the layout mounted (its separators wired and valued: apply()
    // writes aria-valuenow only after mountLayout wires them) OR a page exception since this navigate (a mount that throws
    // never values the separators; the case's own checks must then fail it, not this wait); 20 s)
    const loaded = `document.readyState === 'complete' && !!document.querySelector('#editor .mb')`;
    const mounted = `document.getElementById('sep-side').hasAttribute('aria-valuenow')`;
    for (const t = Date.now(); ; await sleep(50)) {
      if ((await ev(loaded).catch(() => false)) && (exceptions.length > 0 || (await ev(mounted).catch(() => false)))) break;
      if (Date.now() - t > 20000) throw new Error("timeout: the page's load with the layout's mount (or a page exception) at " + url);
    }
    await sleep(300);
  };

  // (the tree's rows: each says its place (the location's id) and path; a folder's name without a "/")
  const row = (name, loc = "cloud:mock-research") => `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => r.dataset.place === ${JSON.stringify(loc)} && !r.classList.contains('ft-place') && r.querySelector('.ft-name')?.textContent === ${JSON.stringify(name)})`;
  const names = (loc = "cloud:mock-research") => ev(`[...document.querySelectorAll('#side-files-body .ft-row:not(.ft-place):not(.ft-trashrow):not(.ft-note)')].filter((r) => r.dataset.place === ${JSON.stringify(loc)}).map((r) => r.querySelector('.ft-name').textContent)`);
  const press = (sel) => ev(`(${sel}.click(), true)`);

  // (the next UI with the mock Cloud: its volumes in the Files tree beside the chat)
  await fresh(1600, { query: "&ui=next&cloud=mock" });
  await until(`!!${row("papers")}`, 30000);
  ok("LF-top", JSON.stringify(await names()) === JSON.stringify(["data", "papers", "README.txt"]), "the volume's top folder in the Files tree beside the chat", await names());
  ok("LF-closed", (await ev(`${row("papers")}.getAttribute('aria-expanded')`)) === "false", "a folder starts closed, said so (aria-expanded)");
  // (a folder opens in place: its own entries below it, read when opened)
  await press(row("papers"));
  await until(`!!${row("draft.tex")}`, 10000);
  ok("LF-deep", JSON.stringify(await names()) === JSON.stringify(["data", "papers", "draft.tex", "refs.bib", "README.txt"]) && (await ev(`${row("papers")}.getAttribute('aria-expanded')`)) === "true", "papers/ opened in place: its files below it, indented", await names());
  const pads = await ev(`[${row("papers")}, ${row("draft.tex")}].map((r) => parseInt(r.style.paddingLeft))`);
  ok("LF-indent", pads[1] > pads[0], "…its files indented under it", pads);
  // (closed again: its files gone from the tree)
  await press(row("papers"));
  await until(`!${row("draft.tex")}`, 5000);
  ok("LF-close", JSON.stringify(await names()) === JSON.stringify(["data", "papers", "README.txt"]), "closed again: its files no longer shown", await names());
  // (by keyboard: Enter on a folder opens it)
  await ev(`${row("data")}.focus()`);
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  await until(`!!${row("results.csv")}`, 10000);
  ok("LF-keyboard", true, "Enter on a folder opens it");
  // (its listing drawn, the focus is still on the folder: Left closes it, from the keyboard alone; opened again after)
  ok("LF-keyboard-focus", await ev(`document.activeElement === ${row("data")}`), "its files listed, the folder keeps the focus", await ev(`document.activeElement?.className`));
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37 });
  ok("LF-keyboard-left", await until(`!${row("results.csv")}`, 5000).catch(() => false), "Left then closes it");
  if ((await ev(`${row("data")}.getAttribute('aria-expanded')`)) === "false") { await press(row("data")); await until(`!!${row("results.csv")}`, 10000); }
  // (where a file is, what's wrong with it, and Keep on this device: on the row, in words)
  await press(row("papers"));
  await until(`!!${row("draft.tex")}`, 10000);
  const says = (name) => ev(`${row(name)}.textContent`);
  ok("LF-states", /uploading/.test(await says("draft.tex")) && /on this device/.test(await says("refs.bib")) && /kept on this device/.test(await says("papers")) && /damaged/.test(await says("old-run.bin")) && !/device|uploading|damaged/.test((await says("results.csv")).replace("Keep", "")), "a file going up, one kept here and a damaged one each say so on their rows; a plain one says nothing", [await says("draft.tex"), await says("refs.bib"), await says("papers"), await says("old-run.bin"), await says("results.csv")]);
  const keepOf = (name) => `${row(name)}.querySelector('.ft-keep')`;
  const pinned = (name) => ev(`${keepOf(name)}?.getAttribute('aria-pressed') ?? null`);
  const before = await pinned("results.csv");
  if (before !== null) await press(keepOf("results.csv"));
  const on = await until(`${keepOf("results.csv")}?.getAttribute('aria-pressed') === 'true'`, 3000).catch(() => false);
  if (on) await press(keepOf("results.csv"));
  ok("LF-keep", before === "false" && on && (await until(`${keepOf("results.csv")}?.getAttribute('aria-pressed') === 'false'`, 3000).catch(() => false)), "Keep on this device: kept, said, and no longer", [before, on]);
  await press(row("old-run.bin"));
  await sleep(600);
  ok("LF-damaged", (await ev(`document.querySelectorAll('#artifacts [data-tab]').length`)) === 0 && /damaged/.test(await ev(`document.querySelector('#toast:not([hidden])')?.textContent ?? ""`)), "a damaged file: why, said; nothing opened", await ev(`[document.querySelectorAll('#artifacts [data-tab]').length, document.querySelector('#toast')?.textContent]`));
  await press(`[...document.querySelectorAll('#side-files-body .ft-trashrow')].find((r) => r.dataset.place === 'cloud:mock-research')`);
  await until(`!!document.querySelector('.ft-trash .ft-trash-item:not(.ft-trash-head)')`, 10000);
  const offers = await ev(`[...document.querySelectorAll('.ft-trash .ft-trash-item:not(.ft-trash-head) button')].filter((b) => !b.disabled).map((b) => b.textContent)`);
  ok("LF-trash", (await ev(`document.querySelector('.ft-trash .ft-trash-name').textContent`)) === "notes.txt" && offers.length === 0, "Cloud's Trash: listed, and only what it can do there offered (neither Open nor Restore)", offers);
  await ev(`(document.querySelector('.ft-trash').remove(), document.querySelector('#toast')?.setAttribute('hidden', ''), true)`);
  await press(row("papers"));
  // (a file opens beside the chat: a tab of the pane, its text the location's, read only)
  await press(row("README.txt"));
  await until(`!!document.querySelector('#artifacts .file-path') && /A mock Cloud volume/.test(document.querySelector('#artifacts').textContent)`, 10000);
  const pane = await ev(`(() => { const p = document.querySelector('#artifacts'); const vis = (el) => el && !el.hidden && el.offsetParent !== null; return { path: p.querySelector('.file-path')?.textContent ?? "", saved: [...p.querySelectorAll('.saved')].map((s) => s.textContent), edit: [...p.querySelectorAll('.mode-toggle')].some((b) => vis(b) && /Edit/.test(b.textContent)), tabs: [...p.querySelectorAll('[data-tab]')].map((t) => t.textContent) }; })()`);
  // (its head (N4, the prototype's): its name, then its place and folder)
  ok("LF-open", /README\.txt · Cloud \(mock\): Research · \//.test(pane.path) && pane.tabs.some((t) => /README\.txt/.test(t)), "README.txt opened beside the chat, in a tab, named with its place", pane);
  ok("LF-readonly", pane.saved.includes("Read only") && !pane.edit, "Cloud is read only for now: said so, no ✎ Edit", pane);
  // (the chat's record keeps the tab, not the file's text)
  await sleep(500);
  // (the chats as stored: the next UI keeps them in IndexedDB (agent-chat/thread-store.ts), the classic page in localStorage)
  const rec = await ev(`(async () => { const s = window.__sbChatStore ? (await window.__sbChatStore.flush(), await window.__sbChatStore.read()) : JSON.parse(localStorage.getItem(${JSON.stringify(STORE)}) ?? 'null'); const t = s?.threads.find((x) => x.id === s.current); return t?.artifacts.map((a) => ({ id: a.id, location: a.location, path: a.path, body: a.body })); })()`);
  ok("LF-record", rec?.length === 1 && rec[0].location === "cloud:mock-research" && rec[0].path === "/README.txt" && rec[0].body === "", "the chat keeps the tab (its place and path), not a copy of the file", rec);
  // (a reload: the tab and its text back)
  await send("Page.navigate", { url: `${origin}/agents/?speed=20&chat&cloud=mock` });
  await sleep(500);
  await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
  await until(`/A mock Cloud volume/.test(document.querySelector('#artifacts')?.textContent ?? "")`, 30000);
  ok("LF-reload", (await ev(`document.body.classList.contains('ui-next')`)) === true, "after a reload: the next UI remembered, the tab and its text back");
  // (offline: a file that's all on this device still opens, one that isn't says why not)
  await until(`!!${row("papers")}`, 15000);
  if (!(await ev(`!!${row("refs.bib")}`))) await press(row("papers"));
  await until(`!!${row("refs.bib")}`, 10000);
  const cloud = `globalThis[Symbol.for('sagebrush.file-locations.v1')].registered.get('cloud:mock-research')`;
  await ev(`(() => { const l = ${cloud}, s = l.status, r = l.read; window.__asked = []; l.status = () => "offline"; l.read = (p) => (window.__asked.push(p), r(p)); window.__online = () => { l.status = s; l.read = r; }; const R = globalThis[Symbol.for('sagebrush.file-locations.v1')]; for (const f of [...R.watchers]) f(); return true; })()`);
  await until(`${row("refs.bib")}?.classList.contains('off')`, 5000);
  await press(row("README.txt"));
  await sleep(400);
  const away = await ev(`[document.querySelector('#toast:not([hidden])')?.textContent ?? "", window.__asked.length]`);
  await press(row("refs.bib"));
  ok("LF-kept-offline", /offline/.test(away[0]) && away[1] === 0 && (await until(`window.__asked.includes('/papers/refs.bib')`, 5000).catch(() => false)), "offline: a file all on this device opens, another says it's offline", away);
  await ev(`(window.__online(), [...globalThis[Symbol.for('sagebrush.file-locations.v1')].watchers].forEach((f) => f()), true)`);
  await until(`!${row("refs.bib")}.classList.contains('off')`, 5000);
  await ev(`(document.querySelector('#toast')?.setAttribute('hidden', ''), true)`);
  ok("LF-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  // (a writable location: a stand-in, in the page's own registry (locations.ts, one per page on globalThis))
  await fresh(1600, { query: "&ui=next" });
  const register = (text) => ev(`(() => {
    const enc = new TextEncoder(), dec = new TextDecoder();
    const files = new Map([["/notes.txt", { t: ${JSON.stringify(text)}, v: 1 }]]);
    let gen = 1; const subs = new Set(), T = { files, subs, follows: [], fail: false, creates: 0 };
    const may = () => { if (T.fail) throw new Error("offline"); };
    const sha = async (t) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(t))), (x) => x.toString(16).padStart(2, "0")).join("");
    const tell = () => { for (const f of [...subs]) f(); };
    const loc = {
      id: "machine:test", label: "Test machine", kind: "machine", caps: {},
      writable: () => true, status: () => "online", onChange: (cb, path) => (subs.add(cb), path && T.follows.push(path), () => subs.delete(cb)),
      async list(dir) { return dir === "/" ? [...files].map(([p, f]) => ({ path: p, kind: "file", size: f.t.length, mtime_ms: 0, version: String(f.v) })) : []; },
      async read(p) { if (window.__holdRead) await window.__holdRead; const f = files.get(p); if (!f) throw Object.assign(new Error("no such file"), { code: "missing" }); return { bytes: enc.encode(f.t), version: String(f.v), sha256: await sha(f.t) }; },
      async versions(ps) { return ps.map((p) => files.has(p) ? { path: p, version: String(files.get(p).v) } : { path: p, missing: true }); },
      async writeIfUnchanged(p, bytes, base) { may(); if (window.__hold) await window.__hold; const f = files.get(p); if (!f) return { missing: true }; const now = await sha(f.t); if (now !== base) return { conflict: true, current: { version: String(f.v), sha256: now } }; f.t = dec.decode(bytes); f.v = ++gen; tell(); return { ok: true, version: String(f.v), sha256: await sha(f.t) }; },
      async create(p, bytes) { may(); T.creates++; if (files.has(p)) throw Object.assign(new Error("exists"), { code: "exists" }); files.set(p, { t: dec.decode(bytes), v: ++gen }); tell(); return { path: p, kind: "file", size: bytes.length, mtime_ms: 0, version: String(gen) }; },
      async rename() { throw new Error("no"); }, async trash() { throw new Error("no"); }, async mkdir() { throw new Error("no"); }, async unlink() {},
    };
    T.theirs = (p, t) => { const f = files.get(p); f.t = t; f.v = ++gen; tell(); };
    window.__oldLoc = window.__testLoc; window.__testLoc = T;
    const R = globalThis[Symbol.for("sagebrush.file-locations.v1")];
    R.registered.set(loc.id, loc); for (const f of [...R.watchers]) f();
    return true;
  })()`);
  await register("# Notes\n\nfirst");
  await until(`!!${row("notes.txt", "machine:test")}`, 10000);
  await press(row("notes.txt", "machine:test"));
  await until(`/first/.test(document.querySelector('#artifacts')?.textContent ?? "")`, 10000);
  const toggle = `[...document.querySelectorAll('#artifacts .mode-toggle')].find((b) => !b.hidden && b.offsetParent !== null)`;
  ok("LF-rw-edit-offered", await ev(`!!${toggle}`), "a writable location's file: ✎ Edit offered");
  await press(toggle);
  await until(`!!document.querySelector('#artifacts textarea.lf-edit')`, 5000);
  await ev(`(() => { const ta = document.querySelector('#artifacts textarea.lf-edit'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); return true; })()`);
  await send("Input.insertText", { text: " plus mine" });
  await until(`window.__testLoc.files.get("/notes.txt").t.endsWith("plus mine")`, 5000);
  ok("LF-rw-saved", await ev(`[...document.querySelectorAll('#artifacts .saved')].some((s) => s.textContent === "Saved")`), "an edit saved on the version it started from: Saved");
  // (theirs, while the person has typed and not yet saved: the bar; nothing written over theirs)
  await send("Input.insertText", { text: " again" });
  await ev(`(window.__testLoc.theirs("/notes.txt", "# Notes\\n\\ntheirs"), true)`);
  await until(`/changed elsewhere/.test(document.querySelector('.pane-bar:not([hidden])')?.textContent ?? "")`, 5000);
  await sleep(1200); // (past the edit's debounce: still nothing written over theirs)
  ok("LF-rw-conflict", (await ev(`window.__testLoc.files.get("/notes.txt").t`)) === "# Notes\n\ntheirs", "a change elsewhere while the person's text isn't saved: the bar asks, nothing written over theirs", await ev(`window.__testLoc.files.get("/notes.txt").t`));
  // (Keep mine: the person's text written over theirs)
  await press(`[...document.querySelectorAll('.pane-bar button')].find((b) => /Keep mine/.test(b.textContent))`);
  await until(`window.__testLoc.files.get("/notes.txt").t.endsWith("plus mine again")`, 5000);
  ok("LF-rw-keep-mine", await ev(`document.querySelector('.pane-bar').hidden`), "Keep mine: written over theirs, the bar gone");
  ok("LF-no-guard-when-saved", !(await ev(`(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })()`)), "everything written: leaving the page isn't held (the leave guard is there only while text is unwritten)");
  // (again, now Reload theirs: the person's unsaved text dropped by their choice, the file's shown)
  await ev(`document.querySelector('#artifacts textarea.lf-edit').focus()`);
  await send("Input.insertText", { text: " dropped" });
  await ev(`(window.__testLoc.theirs("/notes.txt", "# Notes\\n\\nfinal theirs"), true)`);
  await until(`/changed elsewhere/.test(document.querySelector('.pane-bar:not([hidden])')?.textContent ?? "")`, 5000);
  await press(`[...document.querySelectorAll('.pane-bar button')].find((b) => /Reload theirs/.test(b.textContent))`);
  await until(`document.querySelector('#artifacts textarea.lf-edit')?.value === "# Notes\\n\\nfinal theirs"`, 5000);
  ok("LF-rw-reload-theirs", (await ev(`window.__testLoc.files.get("/notes.txt").t`)) === "# Notes\n\nfinal theirs" && (await ev(`document.querySelector('.pane-bar').hidden`)), "Reload theirs: the file as it is now, the bar gone");
  ok("LF-rw-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  // (unsaved text kept across a reload of the page: a conflict left open, the page reloaded, the place back: the
  //  person's text put back and asked again, theirs untouched)
  await ev(`document.querySelector('#artifacts textarea.lf-edit').focus()`);
  await send("Input.insertText", { text: " kept over a reload" });
  await ev(`(window.__testLoc.theirs("/notes.txt", "# Notes\\n\\nthere now"), true)`);
  await until(`/changed elsewhere/.test(document.querySelector('.pane-bar:not([hidden])')?.textContent ?? "")`, 5000);
  const typed = await ev(`document.querySelector('#artifacts textarea.lf-edit').value`);
  ok("LF-kept-guard", await ev(`(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })()`), "leaving the page with text not written: asked first (beforeunload)");
  await send("Page.navigate", { url: `${origin}/agents/?speed=20&chat` });
  await sleep(500);
  await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
  await until(`/isn't connected here now/.test(document.querySelector('#artifacts')?.textContent ?? "")`, 10000);
  ok("LF-away-tab", true, "after the reload, before the place is back: the tab says so (never the workspace file)");
  await register("# Notes\n\nthere now");
  await until(`document.querySelector('#artifacts textarea.lf-edit')?.value === ${JSON.stringify(typed)}`, 10000);
  ok("LF-kept-restored", (await ev(`/changed elsewhere/.test(document.querySelector('.pane-bar:not([hidden])')?.textContent ?? "")`)) && (await ev(`window.__testLoc.files.get("/notes.txt").t`)) === "# Notes\n\nthere now", "the place back: the person's text put back and asked again, theirs untouched");

  // ---- the location editor's review (#21523), on the page: each failed before its fix
  const NOTES = `window.__testLoc.files.get("/notes.txt")`, TA = `document.querySelector('#artifacts textarea.lf-edit')`;
  const bar = `(document.querySelector('.pane-bar:not([hidden])')?.textContent ?? "")`;
  const barBtn = (re) => `[...document.querySelectorAll('.pane-bar:not([hidden]) button')].find((b) => ${re}.test(b.textContent))`;
  const label = `(document.querySelector('#artifacts .pane-host:not([hidden]) .saved')?.textContent ?? "")`;
  const watchers = `globalThis[Symbol.for("sagebrush.file-locations.v1")].watchers.size`;
  // (as the person sees it: a closed pane keeps its last head in the page, hidden)
  const closeX = `[...document.querySelectorAll('#artifacts [data-close="loc:machine:test:/notes.txt"]')].find((x) => x.offsetParent !== null)`;
  const tap = (sel) => ev(`(${sel}?.click(), true)`); // (one that isn't there: the row's own check says so)
  const unregister = () => ev(`(() => { const R = globalThis[Symbol.for("sagebrush.file-locations.v1")]; R.registered.delete("machine:test"); for (const f of [...R.watchers]) f(); return true; })()`);
  const typeEnd = async (text) => { await ev(`(() => { const t = ${TA}; if (!t) return false; t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`); await send("Input.insertText", { text }); };
  const asksToLeave = () => ev(`(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })()`);
  const settle = async (expr, ms = 6000) => until(expr, ms).catch(() => false);
  // (item 9: the place registered again under its id while the person's text waits: the tab is the new place's, the text
  //  put back there and asked about; the old place never written again)
  await register("# Notes\n\nthe new place");
  await settle(`/changed elsewhere/.test(${bar}) && ${TA}?.value === ${JSON.stringify(typed)} && window.__oldLoc.subs.size === 0`);
  ok("LF-replaced-unsaved", (await ev(`${TA}?.value`)) === typed && (await ev(`/changed elsewhere/.test(${bar})`)) && (await ev(`window.__oldLoc.subs.size`)) === 0, "the place replaced, text unsaved: the text carried to the new place and asked about; the old one let go", await ev(`({ ta: ${TA}?.value, bar: ${bar}, old: window.__oldLoc.subs.size })`));
  await tap(barBtn("/Reload theirs/"));
  await settle(`${TA}?.value === "# Notes\\n\\nthe new place"`);
  await register("# Notes\n\nnewer still");
  await settle(`${TA}?.value === "# Notes\\n\\nnewer still"`);
  await typeEnd(" here");
  await settle(`${NOTES}.t.endsWith("newer still here")`);
  ok("LF-replaced", (await ev(`${NOTES}.t`)) === "# Notes\n\nnewer still here" && (await ev(`window.__oldLoc.files.get("/notes.txt").t`)) === "# Notes\n\nthe new place", "…replaced with nothing unsaved: its text shown, still editing, an edit written there and only there", await ev(`({ now: ${NOTES}.t, old: window.__oldLoc.files.get("/notes.txt").t, ta: ${TA}?.value })`));
  // (what's typed while the place registered anew is still being read, in one go or gone for a moment: the same field, its
  //  caret where it was, every letter in the file)
  for (const [how, before, there] of [["at once", "", " here"], ["slow to read", "(window.__holdRead = new Promise((r) => { window.__goRead = r; }), 1)", " here"], ["with another line changed there", "(window.__holdRead = new Promise((r) => { window.__goRead = r; }), 1)", " there"]]) {
    await settle(`${label} === "Saved"`);
    const from = await ev(`(() => { const t = ${TA}; window.__field = t; t.focus(); t.setSelectionRange(3, 3); return t.value; })()`);
    if (before) await ev(before);
    await register(from.replace(/ here$/, "") + there);
    await send("Input.insertText", { text: "Q" });
    const at = await ev(`[${TA} === window.__field, document.activeElement === window.__field, ${TA}?.selectionStart, ${TA}?.value]`);
    await ev(`(window.__goRead?.(), window.__holdRead = null, 1)`);
    const want = from.slice(0, 3) + "Q" + from.slice(3).replace(/ here$/, "") + there;
    await settle(`${NOTES}.t === ${JSON.stringify(want)} && ${label} === "Saved"`);
    ok(`LF-anew-${how.replace(/ /g, "-")}`, at[0] && at[1] && at[2] === 4 && (await ev(`${NOTES}.t`)) === want && (await ev(`${TA}?.value`)) === want, `the place registered anew while the person types (${how}): the same field and caret, and every letter in the file`, { at, file: await ev(`${NOTES}.t`), ta: await ev(`${TA}?.value`), want });
    // (as it was)
    await ev(`(() => { const t = ${TA}; t.focus(); t.setSelectionRange(3, 4); return document.execCommand("delete"); })()`);
    if (there !== " here") await ev(`(() => { const t = ${TA}, n = t.value.length; t.setSelectionRange(n - 6, n); return document.execCommand("insertText", false, " here"); })()`);
    await settle(`${NOTES}.t === ${JSON.stringify(from)} && ${label} === "Saved"`);
  }
  // (the text put back while its save is still on its way: already in the editor, so what's typed goes on from it)
  await ev(`(window.__hold = new Promise((r) => { window.__go = r; }), true)`);
  await typeEnd(" then");
  const held = await ev(`${TA}?.value ?? ""`);
  await register("# Notes\n\nnewer still here");
  await settle(`window.__oldLoc.subs.size === 0`);
  await sleep(400);
  if (!(await ev(`!!${TA}`))) { await tap(toggle); await sleep(100); }
  const early = await ev(`${TA}?.value`);
  await typeEnd(" more");
  await ev(`(window.__go(), window.__hold = null, true)`);
  await settle(`${NOTES}.t.endsWith("more")`);
  ok("LF-restored-at-once", early === held && (await ev(`${NOTES}.t`)) === held + " more", "text put back while its save is on its way: in the editor at once, typing goes on from it", { held, early, file: await ev(`${NOTES}.t`) });
  await settle(`${label} === "Saved"`);
  // (item 16: typed and undone before it was saved)
  await settle(`${label} === "Saved"`);
  await typeEnd("z");
  const wasSaving = await ev(label);
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
  await sleep(1000);
  ok("LF-undone-saved", wasSaving === "Saving…" && (await ev(label)) === "Saved", "typed, then undone before it was saved: Saved again, never left at Saving…", { wasSaving, now: await ev(label) });
  // (another chat while the save is on its way: the text is only here until it answers, so leaving the page asks till then)
  await ev(`(window.__hold = new Promise((r) => { window.__go = r; }), true)`);
  await typeEnd(" left");
  const leftText = await ev(`${TA}?.value ?? ""`), leftChat = await ev(`(async () => (window.__sbChatStore ? (await window.__sbChatStore.flush(), await window.__sbChatStore.read()) : JSON.parse(localStorage.getItem(${JSON.stringify(STORE)}) ?? "null"))?.current ?? "")()`);
  await tap(`document.getElementById("new")`);
  await settle(`${TA}?.readOnly === true`);
  const whileClosing = { readOnly: await ev(`${TA}?.readOnly`), asks: await asksToLeave(), file: await ev(`${NOTES}.t`) };
  await ev(`(window.__go(), window.__hold = null, true)`);
  await settle(`!${TA} && !${closeX}`);
  ok("LF-leave-saving-guard", whileClosing.readOnly === true && whileClosing.asks && whileClosing.file !== leftText && (await ev(`${NOTES}.t`)) === leftText && !(await asksToLeave()), "New chat while a save is on its way: leaving the page asks until it's written, then no more", { whileClosing, file: await ev(`${NOTES}.t`), asks: await asksToLeave() });
  await ev(`(document.querySelector('[data-thread="${leftChat}"], [data-id="${leftChat}"]')?.click(), true)`);
  await settle(`!!${toggle} && ${label} === "Saved"`);
  await tap(toggle);
  await settle(`!!${TA}`);
  // (the place gone while text waits: said; Close refuses to drop it, and offers it as a download; the place back: put back)
  await typeEnd(" waiting");
  await ev(`(window.__testLoc.theirs("/notes.txt", "# Notes\\n\\nchanged there"), true)`);
  await settle(`/changed elsewhere/.test(${bar})`);
  const mineWaiting = await ev(`${TA}?.value ?? ""`);
  await unregister();
  await settle(`/isn't connected here now/.test(document.querySelector('#artifacts').textContent)`);
  ok("LF-gone-place", await ev(`/aren't saved/.test(${bar}) && (() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })()`), "the place gone while text waits: said, and leaving the page asks first", await ev(bar));
  await tap(closeX); await sleep(300);
  ok("LF-gone-place-close", await ev(`!!${closeX} && !!${barBtn("/Download a copy/")}`), "…Close doesn't drop it: the tab stays, the text offered as a download", await ev(bar));
  // (leaving the chat isn't held up: the text waits with its tab, there when the chat is shown again)
  const chat = await ev(`(async () => (window.__sbChatStore ? (await window.__sbChatStore.flush(), await window.__sbChatStore.read()) : JSON.parse(localStorage.getItem(${JSON.stringify(STORE)}) ?? "null"))?.current ?? "")()`);
  await tap(`document.getElementById("new")`);
  await settle(`!${TA} && !${closeX}`);
  const kept = await ev(`Object.keys(sessionStorage).filter((k) => k.startsWith("sb-location-unsaved:")).map((k) => JSON.parse(sessionStorage.getItem(k)).text)`);
  ok("LF-gone-place-leave", !(await ev(`!!${closeX}`)) && kept.includes(mineWaiting), "…leaving the chat isn't held up: its text kept for when it's shown again", { chat, kept, bar: await ev(bar) });
  // (it's kept only in this browser tab: closing the tab from the other chat still asks first)
  ok("LF-gone-place-leave-guard", await ev(`(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })()`), "…and leaving the page from the other chat still asks first");
  await ev(`(document.querySelector('[data-thread="${chat}"], [data-id="${chat}"]')?.click(), true)`);
  await settle(`/isn't connected here now/.test(document.querySelector('#artifacts').textContent) || !!${closeX}`);
  // (…the place back, its file slow to read: the text put back is still only here, so leaving the page asks meanwhile too)
  await ev(`(window.__holdRead = new Promise((r) => { window.__goRead = r; }), true)`);
  await register("# Notes\n\nchanged there");
  await settle(`/Loading/.test(${label})`);
  const whileReading = { label: await ev(label), asks: await asksToLeave() };
  await ev(`(window.__goRead(), window.__holdRead = null, true)`);
  ok("LF-gone-place-reading-guard", /Loading/.test(whileReading.label) && whileReading.asks, "…the place back, its file still being read: leaving the page still asks", whileReading);
  await settle(`${TA}?.value === ${JSON.stringify(mineWaiting)}`);
  ok("LF-gone-place-back", (await ev(`${TA}?.value`)) === mineWaiting && (await ev(`${NOTES}.t`)) === "# Notes\n\nchanged there", "…the place back: the text put back, theirs untouched", await ev(`({ ta: ${TA}?.value, now: ${NOTES}.t })`));
  // (item 7: a close that can keep nothing, then more typing: the download is the newest text)
  await ev(`(window.__testLoc.fail = true, window.__saved = null, URL.createObjectURL = (b) => (b.text().then((t) => { window.__saved = t; }), "blob:test"), true)`);
  await tap(closeX);
  await settle(`!!${barBtn("/Download a copy/")}`);
  await typeEnd(" newest");
  await tap(barBtn("/Download a copy/"));
  await settle(`window.__saved !== null`);
  ok("LF-download-newest", (await ev(`window.__saved`)) === mineWaiting + " newest", "a close that could keep nothing, then typing: the download has the newest text", await ev(`window.__saved`));
  await ev(`(window.__testLoc.fail = false, true)`);
  // (item 13: Close clicked twice: one copy)
  await ev(`((x) => { x?.click(); x?.click(); return true; })(${closeX})`);
  await settle(`!${closeX}`);
  await sleep(300);
  ok("LF-close-twice", (await ev(`window.__testLoc.creates`)) === 1 && (await ev(`window.__testLoc.files.get("/notes (copy).txt")?.t`)) === mineWaiting + " newest", "Close clicked twice in a conflict: one copy, with the newest text", await ev(`({ n: window.__testLoc.creates, files: [...window.__testLoc.files.keys()] })`));
  const toastNow = () => ev(`[...document.querySelectorAll("#toast:not([hidden]), #kept-said:not([hidden]) .kept-line")].map((x) => x.textContent).join("|")`);
  const hideToast = () => ev(`(document.querySelectorAll("#toast, #kept-said").forEach((x) => { x.hidden = true; }), true)`);
  ok("LF-close-copy-said", (await toastNow()).startsWith("/notes.txt: your last changes weren't saved there; they're kept as /notes (copy).txt."), "…and said, with the copy's name", await toastNow());
  await hideToast();
  // (Save as new double-clicked, the name taken again meanwhile: the question that comes up under the pointer isn't answered
  //  by the second click; a click after a moment is)
  await register("one");
  await until(`!!${row("notes.txt", "machine:test")}`, 10000);
  await tap(row("notes.txt", "machine:test"));
  await settle(`!!${toggle}`);
  await tap(toggle);
  await settle(`!!${TA}`);
  await typeEnd(" and mine");
  await ev(`(window.__testLoc.files.delete("/notes.txt"), window.__testLoc.subs.forEach((f) => f()), true)`);
  await settle(`!!${barBtn("/Save as new/")}`);
  await ev(`(window.__testLoc.files.set("/notes.txt", { t: "taken", v: 900 }), true)`);
  await tap(barBtn("/Save as new/"));
  await settle(`!!${barBtn("/Reload theirs/")}`);
  await tap(barBtn("/Reload theirs/"));
  await sleep(200);
  const twice = await ev(`${TA}?.value`);
  await sleep(600);
  await tap(barBtn("/Reload theirs/"));
  await settle(`${TA}?.value === "taken"`);
  ok("LF-double-click", twice === "one and mine" && (await ev(`${TA}?.value`)) === "taken", "a second click at once isn't an answer to the question that came up under it; one after a moment is", { twice, now: await ev(`${TA}?.value`), bar: await ev(bar) });
  await tap(closeX);
  await settle(`!${closeX}`);
  // (item 8: a CRLF file opened, Edit, closed with nothing typed: not written)
  const idle = await ev(watchers);
  await register("# Notes\r\n\r\ntwo\r\n");
  await until(`!!${row("notes.txt", "machine:test")}`, 10000);
  await tap(row("notes.txt", "machine:test"));
  await settle(`!!${toggle} && /two/.test(document.querySelector('#artifacts').textContent)`);
  await tap(toggle);
  await settle(`!!${TA}`);
  await tap(closeX);
  await settle(`!${closeX}`);
  ok("LF-close-saved-quiet", !/kept as/.test(await toastNow()), "a file with nothing unsaved closed: no copy, nothing said", await toastNow());
  ok("LF-crlf-untouched", (await ev(`${NOTES}.v`)) === 1 && (await ev(`${NOTES}.t`)) === "# Notes\r\n\r\ntwo\r\n", "a CRLF file, Edit, closed with nothing typed: not written", await ev(`({ v: ${NOTES}.v, t: ${NOTES}.t })`));
  ok("LF-no-leak", (await ev(watchers)) === idle, "its tab closed: not listening on the registry any more", { idle, now: await ev(watchers) });
  // (item 14: a tab drawn while its place isn't connected (the page reloaded before the place is back), closed: gone, and
  //  not listening either)
  await tap(row("notes.txt", "machine:test"));
  await settle(`!!${closeX}`);
  await sleep(500);
  await send("Page.navigate", { url: `${origin}/agents/?speed=20&chat` });
  await sleep(500);
  await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
  await settle(`/isn't connected here now/.test(document.querySelector('#artifacts').textContent)`, 10000);
  const listening = await ev(watchers);
  await tap(closeX);
  await settle(`!${closeX}`);
  // (the chat's other tab, shown now, is of a place that isn't connected here either: closed too)
  const other = `[...document.querySelectorAll('#artifacts [data-close^="loc:cloud:"]')].find((x) => x.offsetParent !== null)`;
  await settle(`!!${other}`);
  await tap(other);
  await settle(`!${other}`);
  ok("LF-no-leak-away", (await ev(watchers)) === listening - 1 && !(await ev(`!!${closeX}`)), "a tab whose place isn't connected, closed: gone, its listener with it", { listening, now: await ev(watchers) });
  ok("LF-review-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  // ---- Home's files, as a chat's: its place gone with text unsaved, a chat is still a click away, and the text is there
  //      when Home and the place are back
  const inHome = `document.body.classList.contains("file-main")`;
  await tap(`document.getElementById("brand")`);
  await settle(inHome);
  await register("home");
  await until(`!!${row("notes.txt", "machine:test")}`, 10000);
  await tap(row("notes.txt", "machine:test"));
  await settle(`!!${toggle}`);
  await tap(toggle);
  await settle(`!!${TA}`);
  await typeEnd(" unsaved");
  await ev(`(window.__testLoc.theirs("/notes.txt", "home, changed there"), true)`);
  await settle(`/changed elsewhere/.test(${bar})`);
  const homeText = await ev(`${TA}?.value ?? ""`), wasHome = await ev(inHome);
  await unregister();
  await settle(`/isn't connected here now/.test(document.querySelector('#artifacts').textContent)`);
  await tap(`document.querySelector("#threads [data-thread]")`);
  await settle(`!${inHome}`);
  ok("LF-home-gone-place-leave", wasHome && homeText === "home unsaved" && !(await ev(inHome)) && (await asksToLeave()), "Home's file with unsaved text, its place gone: a chat's click leaves Home, and leaving the page still asks", { wasHome, homeText, bar: await ev(bar) });
  await tap(`document.getElementById("brand")`);
  await settle(inHome);
  await register("home, changed there");
  await settle(`${TA}?.value === "home unsaved"`);
  ok("LF-home-gone-place-back", (await ev(`${TA}?.value`)) === "home unsaved" && (await ev(`${NOTES}.t`)) === "home, changed there", "…Home and the place back: the text put back, theirs untouched", await ev(`({ ta: ${TA}?.value, now: ${NOTES}.t })`));
  await tap(barBtn("/Reload theirs/"));
  await settle(`${TA}?.value === "home, changed there"`);
  await tap(closeX);
  await settle(`!${closeX}`);
  await tap(`document.querySelector("#threads [data-thread]")`);
  await settle(`!${inHome}`);
  // ---- a change made elsewhere while the person writes in the file: the next key goes where the last one did
  const FIELD = `[...document.querySelectorAll('#artifacts textarea.lf-edit, #artifacts .mb-edit textarea')].find((x) => x.offsetParent !== null)`;
  const fileText = (p) => ev(`window.__testLoc.files.get(${JSON.stringify(p)}).t`);
  /** `p` opened beside the chat as `text`, ✎ Edit, the caret after `after` in it (in Markdown: a click on its block, on a
   *  touch screen, where it's the plain editor; the other: test-agents-file-views.mjs). */
  await register("-");
  const writeIn = async (p, text, after) => {
    await send("Emulation.setTouchEmulationEnabled", { enabled: p.endsWith(".md") });
    await ev(`(window.__testLoc.files.set(${JSON.stringify(p)}, { t: ${JSON.stringify(text)}, v: 1 }), window.__testLoc.subs.forEach((f) => f()), true)`);
    const at = row(p.slice(1), "machine:test");
    await until(`!!${at}`, 10000);
    await press(at);
    await until(`!!${toggle} && ${label} === "Saved"`, 10000);
    await press(toggle);
    if (p.endsWith(".md")) {
      const block = `[...document.querySelectorAll('#artifacts .mb-block')].find((b) => b.offsetParent !== null && b.textContent.includes(${JSON.stringify(after.split("\n").at(-1))}))`;
      // (Edit puts the caret in the first block: it may be the one)
      await until(`!!${FIELD}`, 5000);
      if (!(await ev(`${FIELD}.value.includes(${JSON.stringify(after.split("\n").at(-1))})`))) await press(block);
    }
    await until(`!!${FIELD}`, 5000);
    await ev(`(() => { const t = ${FIELD}, k = t.value.indexOf(${JSON.stringify(after)}) + ${after.length}; t.focus(); t.setSelectionRange(k, k); return true; })()`);
  };
  const shut = async (p) => { const x = `[...document.querySelectorAll('#artifacts [data-close="loc:machine:test:${p}"]')].find((x) => x.offsetParent !== null)`; await tap(x); await settle(`!${x}`); };
  // (each: the text, after which words the caret is, what is typed and saved, theirs from what's there then, what's typed next, the file at the end)
  for (const [id, p, text, after, first, theirs, next, want] of [
    ["md-append", "/z.md", "first\n\nsecond\n", "first", " my", (t) => t + "\nfrom the agent\n", " next words", "first my next words\n\nsecond\n\nfrom the agent\n"],
    ["md-above", "/z.md", "one\n\nfirst\n\nsecond\n", "first", " my", (t) => "# New\n\n" + t.replace("second", "2nd"), " next", "# New\n\none\n\nfirst my next\n\n2nd\n"],
    ["md-same-block", "/z.md", "first words here\n\nsecond\n", "words", " my", (t) => t.replace("first", "The very first").replace("here", "there, now"), " next", "The very first words my next there, now\n\nsecond\n"],
    ["md-block-gone", "/z.md", "first\n\nsecond\n\nthird\n", "second", " my", (t) => t.replace("second my\n\n", ""), "new", "first\n\nnew\n\nthird\n"],
    ["code-append", "/z.py", "line one\nline two\n", "line one", " a", (t) => t + "# the agent added this\n", " MINE", "line one a MINE\nline two\n# the agent added this\n"],
    ["code-above", "/z.py", "line one\nline two\n", "line one", " a", (t) => "import x\n" + t.replace("two", "2"), " MINE", "import x\nline one a MINE\nline 2\n"],
    ["code-same-line", "/z.py", "a = one + two\n", "one", "s", (t) => t.replace("a =", "total =").replace("two", "three"), "X", "total = onesX + three\n"],
  ]) {
    await writeIn(p, text, after);
    await send("Input.insertText", { text: first });
    await settle(`window.__testLoc.files.get("${p}").t !== ${JSON.stringify(text)} && ${label} === "Saved"`);
    const saved = await fileText(p), now = theirs(saved);
    await ev(`(window.__testLoc.theirs("${p}", ${JSON.stringify(now)}), true)`);
    await sleep(400);
    const field = await ev(`document.activeElement === ${FIELD} && document.activeElement !== null`);
    await send("Input.insertText", { text: next });
    await settle(`window.__testLoc.files.get("${p}").t === ${JSON.stringify(want)}`, 3000);
    ok("LF-caret-" + id, field && (await fileText(p)) === want, "a change made elsewhere, all saved here: the caret stays at its words, the next key goes there", { field, saved, now: await fileText(p) });
    await shut(p);
  }
  // (Enter's new, still empty block, and a selection, are where they were too)
  await writeIn("/z.md", "first\n\nsecond\n", "first");
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
  await sleep(1200);
  await ev(`(window.__testLoc.theirs("/z.md", window.__testLoc.files.get("/z.md").t.replace("first", "the first") + "\\nend\\n"), true)`);
  await sleep(400);
  await send("Input.insertText", { text: "between" });
  await settle(`/between/.test(window.__testLoc.files.get("/z.md").t) && ${label} === "Saved"`, 3000);
  ok("LF-caret-md-empty", (await fileText("/z.md")).replace(/\n{2,}/g, "\n\n") === "the first\n\nbetween\n\nsecond\n\nend\n", "a new empty block: still there after a change elsewhere, a block of its own", await fileText("/z.md"));
  await shut("/z.md");
  await writeIn("/z.py", "line one\nline two\n", "line one");
  await ev(`(${FIELD}.setSelectionRange(5, 8), window.__testLoc.theirs("/z.py", "import x\\nline one\\nline two\\n"), true)`);
  await sleep(400);
  const chosen = await ev(`(() => { const t = ${FIELD}; return t.value.slice(t.selectionStart, t.selectionEnd); })()`);
  ok("LF-caret-selection", chosen === "one", "what was selected is still selected", chosen);
  await shut("/z.py");
  // (blocks right under each other, one of them only pressed and left: the file stays as it is, and is not written)
  {
    const text = "> q\na\n\nend\n";
    await writeIn("/z.md", text, "a");
    await press(`[...document.querySelectorAll('#artifacts .mb-block')].find((b) => b.offsetParent !== null && b.textContent.includes("end"))`);
    await settle(`${FIELD}?.value.startsWith("end")`);
    await send("Input.insertText", { text: "X" });
    await settle(`/X/.test(window.__testLoc.files.get("/z.md").t) && ${label} === "Saved"`, 3000);
    const now = await fileText("/z.md");
    ok("LF-only-pressed", now.replace("X", "") === text && now.includes("X"), "a block only pressed and left, another written in: nothing but what's typed is changed in the file", now);
    await shut("/z.md");
  }
  // (words put in at the edge of what's selected aren't selected; a place beside a name, and one at a line's start, though
  //  the line changed too)
  for (const [id, text, sel, theirs, key, want] of [
    ["selection", "pick one now\n", [5, 8], "pick just one now\n", "two", "pick just two now\n"],
    ["name", "x=foo+y\n", [5, 5], "total=foo+bar\n", "s", "total=foos+bar\n"],
    ["line-start", "x = 1\ny = 2\n", [0, 0], "import os\nx = 5\ny = 2\n", "my_", "import os\nmy_x = 5\ny = 2\n"],
    ["selection-line", "read()\n", [0, 4], "import data\ndata.read()\n", "_all", "import data\ndata.read_all()\n"],
    ["selection-alike", "plot(x, x_fit)\n", [5, 6], "plot(x_fit, x)\n", "s", "plot(x_fit, xs)\n"],
    ["selection-line-alike", "import sys\nimport sysconfig\n", [0, 10], "import sysconfig\nimport sys\n", "2", "import sysconfig\nimport sys2\n"],
    ["swapped", "total = quantity*price + tax\n", [22, 22], "total = price*quantity + tax\n", "s", "total = prices*quantity + tax\n"],
    ["swapped-selection", "total = quantity*price + tax\n", [17, 22], "total = price*quantity + tax\n", "s", "total = prices*quantity + tax\n"],
    ["reordered-selection", "f(red, green, blue)\n", [2, 12], "f(green, red, blue)\n", "s", "f(greens, red, blue)\n"],
    ["moved-lines-selection", "alpha\nbeta\ngamma\n", [0, 10], "alpha\ngamma\nbeta\n", "s", "alpha\ngamma\nbetas\n"],
    ["selection-inside", "pick one now\n", [5, 12], "pick one just now\n", "two", "pick two\n"],
    ["swapped-inside", "total = quantity*price + tax\n", [19, 19], "total = price*quantity + tax\n", "X", "total = prXice*quantity + tax\n"],
    ["moved", "total = price * count\n", [13, 13], "total = base + price\n", "s", "total = base + prices\n"],
  ]) for (const p of ["/z.py", "/z.md"]) {
    await writeIn(p, text, text.split("\n")[0]);
    await ev(`(${FIELD}.setSelectionRange(${sel}), window.__testLoc.theirs("${p}", ${JSON.stringify(theirs)}), true)`);
    await sleep(400);
    await send("Input.insertText", { text: key });
    await settle(`window.__testLoc.files.get("${p}").t === ${JSON.stringify(want)} && ${label} === "Saved"`, 3000);
    ok(`LF-place-${id}-${p.slice(3)}`, (await fileText(p)) === want, "changed around where the next key goes: it goes there, and nothing of theirs is lost", await fileText(p));
    await shut(p);
  }
  // (a write whose answer is lost, undone, and theirs there too: asked, and closed then, what the person has is a copy)
  {
    const text = "a\nb\nc\nd\ne\n", theirs = "A\nb\nC\nd\ne\n";
    await writeIn("/un.py", text, "a");
    const loc = `globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("machine:test")`;
    await ev(`(() => { const l = ${loc}, w = l.writeIfUnchanged; window.__back = () => { l.writeIfUnchanged = w; }; l.writeIfUnchanged = async (p, bytes) => { const f = window.__testLoc.files.get(p); f.t = new TextDecoder().decode(bytes); f.v += 1000; throw Object.assign(new Error("no answer"), { code: "offline" }); }; ${FIELD}.setSelectionRange(0, 1); return true; })()`);
    await send("Input.insertText", { text: "A" });
    await settle(`/Not saved/.test(${label})`, 4000);
    await ev(`(window.__back(), ${FIELD}.setSelectionRange(0, 1), true)`);
    await send("Input.insertText", { text: "a" });
    await ev(`(window.__testLoc.theirs("/un.py", ${JSON.stringify(theirs)}), true)`);
    await settle(`/changed elsewhere/.test(${bar})`, 4000);
    const asked = await ev(bar);
    await shut("/un.py");
    await settle(`window.__testLoc.files.has("/un (copy).py")`, 5000);
    ok("LF-undone-kept", /changed elsewhere/.test(asked) && (await ev(`window.__testLoc.files.get("/un (copy).py")?.t`)) === text && (await fileText("/un.py")) === theirs, "an unanswered write undone, theirs beside it, then closed: the text as it was is kept as a copy", { asked, files: await ev(`[...window.__testLoc.files].map(([k, v]) => [k, v.t]).filter(([k]) => /un/.test(k))`) });
  }
  // (an input method composing: what it has written so far isn't kept beside what it ends with)
  for (const p of ["/z.py", "/z.md"]) {
    const start = "start\nmiddle\nwrite here:\n\nend\n", want = start.replace("start", "new start").replace("here:", "here:你好");
    await writeIn(p, start, "write here:");
    await send("Input.imeSetComposition", { text: "ni", selectionStart: 2, selectionEnd: 2 });
    await ev(`(window.__testLoc.theirs("${p}", window.__testLoc.files.get("${p}").t.replace("start", "new start")), true)`);
    await sleep(1000);
    await send("Input.imeSetComposition", { text: "nihao", selectionStart: 5, selectionEnd: 5 });
    await sleep(200);
    await send("Input.insertText", { text: "你好" });
    await settle(`window.__testLoc.files.get("${p}").t === ${JSON.stringify(want)} && ${label} === "Saved"`, 5000);
    const shows = await ev(`document.querySelector("#artifacts").contains(${FIELD}) && ${FIELD}.value.includes("write here:你好") && document.activeElement === ${FIELD}`);
    ok(`LF-ime-${p.slice(3)}`, (await fileText(p)) === want && shows, "a change elsewhere while an input method composes: both are there, once", { file: await fileText(p), shows });
    await shut(p);
  }
  // (the item being written taken out there: leaving its place writes nothing)
  for (const [id, text, at, theirs] of [["middle", "- one\n- two\n- three\n", "two", "- one\n- three\n"], ["last", "- one\n- two\n", "two", "- one\n"], ["first", "- one\n- two\n", "one", "- two\n"], ["paragraph", "a\n\n\nbb\n\nc\n", "bb", "a\n\n\nc\n"]]) {
    await writeIn("/z.md", text, at);
    await ev(`(window.__testLoc.theirs("/z.md", ${JSON.stringify(theirs)}), true)`);
    await sleep(300);
    const empty = await ev(`${FIELD}.value`);
    await ev(`(${FIELD}.blur(), true)`);
    await sleep(1100);
    ok("LF-gone-" + id, empty === "" && (await fileText("/z.md")) === theirs && (await ev(label)) === "Saved", "the block being written taken out elsewhere, then left: nothing is written", { empty, file: await fileText("/z.md") });
    await shut("/z.md");
  }
  // (between two words, or at a new line of the last block, not saved yet: the file ends as it did)
  for (const [id, text, after, first, next, want] of [
    ["space", "first\n\nlast\n", "last", " ", "word", "FIRST\n\nlast word\n"],
    ["line", "first\n\nlast\n\n", "last", "\n", "word", "FIRST\n\nlast\nword\n\n"],
    ["no-end", "first\n\nlast", "last", " ", "word", "FIRST\n\nlast word"],
  ]) {
    await writeIn("/z.md", text, after);
    await send("Input.insertText", { text: first });
    await ev(`(window.__testLoc.theirs("/z.md", window.__testLoc.files.get("/z.md").t.replace("first", "FIRST")), true)`);
    await settle(`window.__testLoc.files.get("/z.md").t.startsWith("FIRST\\n\\nlast" + ${JSON.stringify(first)}) && ${label} === "Saved"`, 3000);
    await send("Input.insertText", { text: next });
    await settle(`window.__testLoc.files.get("/z.md").t === ${JSON.stringify(want)} && ${label} === "Saved"`, 3000);
    ok("LF-end-" + id, (await fileText("/z.md")) === want, "changed elsewhere in the middle of typing at the end: the text ends as it did", await fileText("/z.md"));
    await shut("/z.md");
  }
  // (another writer, once a second, while the person types without a pause: never saved yet when it writes)
  for (const [id, p, text] of [["md", "/w.md", "tick 0\n\nhere:\n\nlast\n"], ["code", "/w.py", "# tick 0\n\nhere = 1\n\nlast = 2\n"]]) {
    const after = id === "md" ? "here:" : "here = 1";
    await writeIn(p, text, after);
    await ev(`(() => { let n = 0; const w = () => window.__testLoc.theirs("${p}", window.__testLoc.files.get("${p}").t.replace(/tick \\d+\\n(?!.*tick)/, (x) => x + "${id === "md" ? "" : "# "}tick " + ++n + "\\n").replace(/(last.*\\n)[^]*$/, "$1ends " + n + "\\n")); window.__writer = setInterval(w, 1000); window.__wrote = () => n; return true; })()`);
    let typed = "";
    for (const t = Date.now(); Date.now() - t < 6500; ) { const c = " the quick brown fox jumps over it,"[typed.length % 35]; typed += c; await send("Input.insertText", { text: c }); await sleep(40); }
    const n = await ev(`(clearInterval(window.__writer), window.__wrote())`), tick = id === "md" ? "tick " : "# tick ";
    const want = Array.from({ length: n + 1 }, (_, i) => tick + i + "\n").join("") + "\n" + after + typed + "\n\n" + (id === "md" ? "last" : "last = 2") + "\nends " + n + "\n";
    await settle(`window.__testLoc.files.get("${p}").t === ${JSON.stringify(want)} && ${label} === "Saved"`);
    const got = await fileText(p);
    ok("LF-caret-writer-" + id, n >= 5 && got === want && (await ev(bar)) === "" && (await ev(`document.activeElement === ${FIELD}`)), "a writer once a second, typing without a pause: every key at its place, in order, and all the writer wrote", { n, typed: typed.length, bar: await ev(bar), got: got.slice(0, 200), end: got.slice(-60) });
    await shut(p);
  }
  // (one of several equal lines taken out here, one of them changed there: which one isn't known, so it's asked)
  await writeIn("/eq.txt", "0\n0\n0\n", "0");
  await ev(`(() => { const f = ${FIELD}; f.value = "0\\n0\\n"; f.dispatchEvent(new Event("input", { bubbles: true })); window.__testLoc.theirs("/eq.txt", "1\\n0\\n0\\n"); return true; })()`);
  await settle(`/changed elsewhere/.test(${bar})`, 4000);
  await sleep(1200);
  ok("LF-equal-lines", /changed elsewhere/.test(await ev(bar)) && (await fileText("/eq.txt")) === "1\n0\n0\n" && (await ev(`${FIELD}.value`)) === "0\n0\n", "one of several equal lines taken out here, one changed elsewhere: asked, neither text is changed", { bar: await ev(bar), file: await fileText("/eq.txt"), shown: await ev(`${FIELD}.value`) });
  await shut("/eq.txt");
  // (several files closed at once, each asked about: every copy is said, whole, and opens)
  const inConflict = async (p) => { await writeIn(p, "one\n", "one"); await send("Input.insertText", { text: " mine" }); await ev(`(window.__testLoc.theirs("${p}", "theirs\\n"), true)`); await settle(`/changed elsewhere/.test(${bar})`); };
  await hideToast();
  await inConflict("/ka.txt"); await inConflict("/kb.txt"); await inConflict("/kc.md");
  await tap(`document.querySelector("#artifacts #close")`);
  await settle(`["/ka (copy).txt", "/kb (copy).txt", "/kc (copy).md"].every((p) => window.__testLoc.files.get(p)?.t === "one mine\\n")`, 6000);
  await sleep(300);
  const three = await toastNow();
  ok("LF-kept-each", ["/ka.txt: your last changes weren't saved there; they're kept as /ka (copy).txt.", "/kb (copy).txt.", "/kc (copy).md."].every((x) => three.includes(x)), "a pane with three files asked about closed: each one's copy is said", three);
  await ev(`([...document.querySelectorAll("#kept-said .kept-line")].find((x) => x.textContent.includes("/kb.txt:"))?.querySelector("button")?.click(), true)`);
  const opened = await until(`[...document.querySelectorAll('#artifacts [data-close="loc:machine:test:/kb (copy).txt"]')].some((x) => x.offsetParent !== null) && /one mine/.test(document.querySelector("#artifacts").textContent)`, 5000).catch(() => false);
  ok("LF-kept-open", opened && !(await toastNow()).includes("/kb.txt:") && (await toastNow()).includes("/ka.txt:"), "…Open shows that copy, the others' lines stay", await toastNow());
  await hideToast();
  if (opened) await shut("/kb (copy).txt");
  // (a name with two spaces, a long one on a phone: as they are, on the screen)
  for (const [id, p, wide] of [["spaces", "/report  draft.py", 1600], ["long", "/results_" + "a".repeat(64) + ".txt", 390]]) {
    await inConflict(p);
    if (wide < 900) await size(wide, 844);
    await sleep(200);
    await tap(`([...document.querySelectorAll('#artifacts [data-close="loc:machine:test:${p}"]')].find((x) => x.offsetParent !== null) ?? document.querySelector("#artifacts #close"))`);
    await settle(`!!document.querySelector("#kept-said:not([hidden]), #toast:not([hidden])")`);
    const name = p.replace(/(\.\w+)$/, " (copy)$1");
    const at = await ev(`(() => { if (!document.querySelector("#kept-said:not([hidden]) .kept-line, #toast:not([hidden])")) return { none: ${JSON.stringify(p)}, tabs: [...document.querySelectorAll("#artifacts [data-close]")].map((x) => x.dataset.close), bar: ${bar}, files: [...window.__testLoc.files.keys()] }; const w = document.createTreeWalker(document.querySelector("#kept-said:not([hidden]) .kept-line, #toast:not([hidden])"), NodeFilter.SHOW_TEXT), t = w.nextNode(), k = t.data.indexOf(${JSON.stringify(name)}), r = document.createRange(); if (k < 0) return { text: t.data }; r.setStart(t, k); r.setEnd(t, k + ${name.length}); const b = [...r.getClientRects()]; return { drawn: getSelection().removeAllRanges() ?? (getSelection().addRange(r), getSelection().toString()), left: Math.min(...b.map((x) => x.left)), right: Math.max(...b.map((x) => x.right)), wide: innerWidth }; })()`);
    ok("LF-kept-name-" + id, at.drawn === name && at.left >= 0 && at.right <= at.wide, "the copy's name is said as it is, all of it on the screen", at);
    await size(1600); await hideToast(); await sleep(200);
  }
  ok("LF-caret-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  // (a tab of it again, for the classic UI's case)
  await register("# Notes\n\nthere now");
  await until(`!!${row("notes.txt", "machine:test")}`, 10000);
  await tap(row("notes.txt", "machine:test"));
  await settle(`!!${closeX}`);
  await sleep(300);

  // (each view says which file it follows, a LaTeX document's too: its place may tell only of the folders asked about)
  await ev(`(window.__testLoc.files.set("/paper.tex", { t: "\\\\documentclass{article}", v: 1 }), [...window.__testLoc.subs].forEach((f) => f()), true)`);
  await until(`!!${row("paper.tex", "machine:test")}`, 10000);
  await press(row("paper.tex", "machine:test"));
  await until(`!!document.querySelector('#artifacts iframe.tex-frame')`, 10000);
  ok("LF-follows", JSON.stringify(await ev(`[...new Set(window.__testLoc.follows)].filter((p) => /tex$/.test(p))`)) === '["/paper.tex"]', "a LaTeX document of a place, open: its place is told which file is followed", await ev(`window.__testLoc.follows`));

  // (the classic UI: the chat's location tab never opens the workspace file at the same path)
  // (the classic UI keeps its chats in localStorage, apart from the next UI's: such a tab is in them when an earlier
  //  build's next UI, which shared them, opened it)
  ok("LF-classic-record", (await ev(`(async () => { await window.__sbChatStore.flush(); const s = await window.__sbChatStore.read(); localStorage.setItem(${JSON.stringify(STORE)}, JSON.stringify({ threads: s.threads, current: s.current })); return s.threads.find((t) => t.id === s.current)?.artifacts.at(-1)?.location; })()`)) === "machine:test", "(the chat, with another place's file as its last tab, put in the classic UI's own record)");
  await send("Page.navigate", { url: `${origin}/agents/?speed=20&ui=classic` });
  await sleep(500);
  await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
  // (the classic page keeps its own chats (localStorage), apart from the next UI's (IndexedDB): the chat with the tab is
  //  shown there only where the stores are one; where it is, its tab says where it opens)
  const said = await until(`/opens in the new Agents page/.test(document.querySelector('#artifacts')?.textContent ?? "")`, 10000).catch(() => false);
  ok("LF-classic-tab", !(await ev(`!!document.querySelector('#artifacts textarea.lf-edit')`)), `the classic UI: a location's tab ${said ? "says where it opens" : "isn't there (its chats are its own)"}, never the workspace file at that path`);
  await send("Page.navigate", { url: `${origin}/agents/?speed=20&ui=next` });
  await sleep(300);

  // (the classic UI (the default): no Cloud chunk, no location rows, no tab from one)
  await fresh(1600, { query: "&ui=classic&cloud=mock" });
  await sleep(1500);
  ok("LF-classic", (await ev(`document.body.classList.contains('ui-next')`)) === false && (await ev(`document.querySelectorAll('#side-files-body .lrow, #side-files-body .ft-row').length`)) === 0, "the classic UI: no other locations in its Files (nor the next UI's tree), as before");
  ok("LF-classic-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
process.exit(code);
