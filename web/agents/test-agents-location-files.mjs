// ci: web-artifacts.1 order=22 runner=bun chrome
// The Agents page's next UI (?ui=next), page landing S4 (the tree itself since N3: web/workspace/files-tree.ts): the Files
// tree beside the chat for every Files location
// (web/workspace/locations.ts), here the mock Cloud (?cloud=mock: web/cloud-volume/mock-demo.ts). A location's folders
// open in place (deep trees; read when opened, closed again); each row says where its file is and what's wrong with it, with Keep on this device; a file opens beside the chat in a tab of the pane (the
// open action), read only where the location is (Cloud now: no ✎ Edit, "Read only"), its text the location's; the tab
// and its text are back after a reload. In the classic UI (the default) nothing of this: no Cloud chunk, no tab.
// And a writable location (a stand-in registered by the test in the page's own registry, as a paired machine will be):
// an edit saved on the version it started from; a change made elsewhere while the person's text isn't saved shows the
// pane's bar, nothing written over it; Keep mine writes theirs over; Reload theirs drops the person's by their choice.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-location-files.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const KEY = "sb-agents-layout-v1";
const STORE = "sagebrush-agents-preview-v1";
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
    const url = `${origin}/agents/?speed=${speed}${query}`;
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
  ok("LF-damaged", (await ev(`document.querySelectorAll('#artifacts [data-tab]').length`)) === 0 && /damaged/.test(await ev(`document.querySelector('.ft-toast:not([hidden])')?.textContent ?? ""`)), "a damaged file: why, said; nothing opened", await ev(`[document.querySelectorAll('#artifacts [data-tab]').length, document.querySelector('.ft-toast')?.textContent]`));
  await press(`[...document.querySelectorAll('#side-files-body .ft-trashrow')].find((r) => r.dataset.place === 'cloud:mock-research')`);
  await until(`!!document.querySelector('.ft-trash .ft-trash-item:not(.ft-trash-head)')`, 10000);
  const offers = await ev(`[...document.querySelectorAll('.ft-trash .ft-trash-item:not(.ft-trash-head) button')].filter((b) => !b.disabled).map((b) => b.textContent)`);
  ok("LF-trash", (await ev(`document.querySelector('.ft-trash .ft-trash-name').textContent`)) === "notes.txt" && offers.length === 0, "Cloud's Trash: listed, and only what it can do there offered (neither Open nor Restore)", offers);
  await ev(`(document.querySelector('.ft-trash').remove(), document.querySelector('.ft-toast')?.setAttribute('hidden', ''), true)`);
  await press(row("papers"));
  // (a file opens beside the chat: a tab of the pane, its text the location's, read only)
  await press(row("README.txt"));
  await until(`!!document.querySelector('#artifacts .file-path') && /A mock Cloud volume/.test(document.querySelector('#artifacts').textContent)`, 10000);
  const pane = await ev(`(() => { const p = document.querySelector('#artifacts'); const vis = (el) => el && !el.hidden && el.offsetParent !== null; return { path: p.querySelector('.file-path')?.textContent ?? "", saved: [...p.querySelectorAll('.saved')].map((s) => s.textContent), edit: [...p.querySelectorAll('.mode-toggle')].some(vis), tabs: [...p.querySelectorAll('[data-tab]')].map((t) => t.textContent) }; })()`);
  ok("LF-open", /Cloud \(mock\): Research: \/README\.txt/.test(pane.path) && pane.tabs.some((t) => /README\.txt/.test(t)), "README.txt opened beside the chat, in a tab, named with its place", pane);
  ok("LF-readonly", pane.saved.includes("Read only") && !pane.edit, "Cloud is read only for now: said so, no ✎ Edit", pane);
  // (the chat's record keeps the tab, not the file's text)
  await sleep(500);
  // (the chats as stored: the next UI keeps them in IndexedDB (agent-chat/thread-store.ts), the classic page in localStorage)
  const rec = await ev(`(async () => { const s = window.__sbChatStore ? (await window.__sbChatStore.flush(), await window.__sbChatStore.read()) : JSON.parse(localStorage.getItem(${JSON.stringify(STORE)}) ?? 'null'); const t = s?.threads.find((x) => x.id === s.current); return t?.artifacts.map((a) => ({ id: a.id, location: a.location, path: a.path, body: a.body })); })()`);
  ok("LF-record", rec?.length === 1 && rec[0].location === "cloud:mock-research" && rec[0].path === "/README.txt" && rec[0].body === "", "the chat keeps the tab (its place and path), not a copy of the file", rec);
  // (a reload: the tab and its text back)
  await send("Page.navigate", { url: `${origin}/agents/?speed=20&cloud=mock` });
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
  const away = await ev(`[document.querySelector('.ft-toast:not([hidden])')?.textContent ?? "", window.__asked.length]`);
  await press(row("refs.bib"));
  ok("LF-kept-offline", /offline/.test(away[0]) && away[1] === 0 && (await until(`window.__asked.includes('/papers/refs.bib')`, 5000).catch(() => false)), "offline: a file all on this device opens, another says it's offline", away);
  await ev(`(window.__online(), [...globalThis[Symbol.for('sagebrush.file-locations.v1')].watchers].forEach((f) => f()), true)`);
  await until(`!${row("refs.bib")}.classList.contains('off')`, 5000);
  await ev(`(document.querySelector('.ft-toast')?.setAttribute('hidden', ''), true)`);
  ok("LF-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  // (a writable location: a stand-in, in the page's own registry (locations.ts, one per page on globalThis))
  await fresh(1600, { query: "&ui=next" });
  const register = (text) => ev(`(() => {
    const enc = new TextEncoder(), dec = new TextDecoder();
    const files = new Map([["/notes.md", { t: ${JSON.stringify(text)}, v: 1 }]]);
    let gen = 1; const subs = new Set();
    const sha = async (t) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(t))), (x) => x.toString(16).padStart(2, "0")).join("");
    const tell = () => { for (const f of [...subs]) f(); };
    const loc = {
      id: "machine:test", label: "Test machine", kind: "machine", caps: {},
      writable: () => true, status: () => "online", onChange: (cb) => (subs.add(cb), () => subs.delete(cb)),
      async list(dir) { return dir === "/" ? [...files].map(([p, f]) => ({ path: p, kind: "file", size: f.t.length, mtime_ms: 0, version: String(f.v) })) : []; },
      async read(p) { const f = files.get(p); if (!f) throw new Error("no such file"); return { bytes: enc.encode(f.t), version: String(f.v), sha256: await sha(f.t) }; },
      async versions(ps) { return ps.map((p) => files.has(p) ? { path: p, version: String(files.get(p).v) } : { path: p, missing: true }); },
      async writeIfUnchanged(p, bytes, base) { const f = files.get(p); if (!f) return { missing: true }; const now = await sha(f.t); if (now !== base) return { conflict: true, current: { version: String(f.v), sha256: now } }; f.t = dec.decode(bytes); f.v = ++gen; tell(); return { ok: true, version: String(f.v), sha256: await sha(f.t) }; },
      async create(p, bytes) { if (files.has(p)) throw Object.assign(new Error("exists"), { code: "exists" }); files.set(p, { t: dec.decode(bytes), v: ++gen }); tell(); return { path: p, kind: "file", size: bytes.length, mtime_ms: 0, version: String(gen) }; },
      async rename() { throw new Error("no"); }, async trash() { throw new Error("no"); }, async mkdir() { throw new Error("no"); }, async unlink() {},
    };
    window.__testLoc = { files, theirs: (p, t) => { const f = files.get(p); f.t = t; f.v = ++gen; tell(); } };
    const R = globalThis[Symbol.for("sagebrush.file-locations.v1")];
    R.registered.set(loc.id, loc); for (const f of [...R.watchers]) f();
    return true;
  })()`);
  await register("# Notes\n\nfirst");
  await until(`!!${row("notes.md", "machine:test")}`, 10000);
  await press(row("notes.md", "machine:test"));
  await until(`/first/.test(document.querySelector('#artifacts')?.textContent ?? "")`, 10000);
  const toggle = `[...document.querySelectorAll('#artifacts .mode-toggle')].find((b) => !b.hidden && b.offsetParent !== null)`;
  ok("LF-rw-edit-offered", await ev(`!!${toggle}`), "a writable location's file: ✎ Edit offered");
  await press(toggle);
  await until(`!!document.querySelector('#artifacts textarea.lf-edit')`, 5000);
  await ev(`(() => { const ta = document.querySelector('#artifacts textarea.lf-edit'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); return true; })()`);
  await send("Input.insertText", { text: " plus mine" });
  await until(`window.__testLoc.files.get("/notes.md").t.endsWith("plus mine")`, 5000);
  ok("LF-rw-saved", await ev(`[...document.querySelectorAll('#artifacts .saved')].some((s) => s.textContent === "Saved")`), "an edit saved on the version it started from: Saved");
  // (theirs, while the person has typed and not yet saved: the bar; nothing written over theirs)
  await send("Input.insertText", { text: " again" });
  await ev(`(window.__testLoc.theirs("/notes.md", "# Notes\\n\\ntheirs"), true)`);
  await until(`/changed elsewhere/.test(document.querySelector('.pane-bar:not([hidden])')?.textContent ?? "")`, 5000);
  await sleep(1200); // (past the edit's debounce: still nothing written over theirs)
  ok("LF-rw-conflict", (await ev(`window.__testLoc.files.get("/notes.md").t`)) === "# Notes\n\ntheirs", "a change elsewhere while the person's text isn't saved: the bar asks, nothing written over theirs", await ev(`window.__testLoc.files.get("/notes.md").t`));
  // (Keep mine: the person's text written over theirs)
  await press(`[...document.querySelectorAll('.pane-bar button')].find((b) => /Keep mine/.test(b.textContent))`);
  await until(`window.__testLoc.files.get("/notes.md").t.endsWith("plus mine again")`, 5000);
  ok("LF-rw-keep-mine", await ev(`document.querySelector('.pane-bar').hidden`), "Keep mine: written over theirs, the bar gone");
  ok("LF-no-guard-when-saved", !(await ev(`(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })()`)), "everything written: leaving the page isn't held (the leave guard is there only while text is unwritten)");
  // (again, now Reload theirs: the person's unsaved text dropped by their choice, the file's shown)
  await ev(`document.querySelector('#artifacts textarea.lf-edit').focus()`);
  await send("Input.insertText", { text: " dropped" });
  await ev(`(window.__testLoc.theirs("/notes.md", "# Notes\\n\\nfinal theirs"), true)`);
  await until(`/changed elsewhere/.test(document.querySelector('.pane-bar:not([hidden])')?.textContent ?? "")`, 5000);
  await press(`[...document.querySelectorAll('.pane-bar button')].find((b) => /Reload theirs/.test(b.textContent))`);
  await until(`document.querySelector('#artifacts textarea.lf-edit')?.value === "# Notes\\n\\nfinal theirs"`, 5000);
  ok("LF-rw-reload-theirs", (await ev(`window.__testLoc.files.get("/notes.md").t`)) === "# Notes\n\nfinal theirs" && (await ev(`document.querySelector('.pane-bar').hidden`)), "Reload theirs: the file as it is now, the bar gone");
  ok("LF-rw-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  // (unsaved text kept across a reload of the page: a conflict left open, the page reloaded, the place back: the
  //  person's text put back and asked again, theirs untouched)
  await ev(`document.querySelector('#artifacts textarea.lf-edit').focus()`);
  await send("Input.insertText", { text: " kept over a reload" });
  await ev(`(window.__testLoc.theirs("/notes.md", "# Notes\\n\\nthere now"), true)`);
  await until(`/changed elsewhere/.test(document.querySelector('.pane-bar:not([hidden])')?.textContent ?? "")`, 5000);
  const typed = await ev(`document.querySelector('#artifacts textarea.lf-edit').value`);
  ok("LF-kept-guard", await ev(`(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })()`), "leaving the page with text not written: asked first (beforeunload)");
  await send("Page.navigate", { url: `${origin}/agents/?speed=20` });
  await sleep(500);
  await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
  await until(`/isn't connected here now/.test(document.querySelector('#artifacts')?.textContent ?? "")`, 10000);
  ok("LF-away-tab", true, "after the reload, before the place is back: the tab says so (never the workspace file)");
  await register("# Notes\n\nthere now");
  await until(`document.querySelector('#artifacts textarea.lf-edit')?.value === ${JSON.stringify(typed)}`, 10000);
  ok("LF-kept-restored", (await ev(`/changed elsewhere/.test(document.querySelector('.pane-bar:not([hidden])')?.textContent ?? "")`)) && (await ev(`window.__testLoc.files.get("/notes.md").t`)) === "# Notes\n\nthere now", "the place back: the person's text put back and asked again, theirs untouched");
  // (the classic UI: the chat's location tab never opens the workspace file at the same path)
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
  rmSync(profile, { recursive: true, force: true });
}
process.exit(code);
