// ci: web-artifacts-files.1 order=22 runner=bun chrome
// The Agents page's Files tree (web/workspace/files-tree.ts) when files change under it: what the person asks for is done
// to the files they saw, or not at all, and said. A rename, its Undo and a delete's Undo mean that file, not another at
// its name since; a move to another place leaves an original changed meanwhile; an action means what's shown selected; the
// newest listing is the one shown; an upload, a copy and Cancel say what happened; New is the person's own, what's brought
// in isn't; every kind of file opens; a Trash and a dropped folder are taken whole. On This browser and on a stand-in
// machine in the page's own registry.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-files-tree-changes.mjs
//   (ONLY=<regex>: the cases whose id matches)
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, clearDatabases, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort, startServe } from "../test-port.mjs";

const here = dirname(fileURLToPath(import.meta.url));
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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-fsafe-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await socketOpen(cdp);
  let n = 0;
  const waiting = new Map();
  let exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(notYet)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const key = async (k, { code = k, vk = 0, modifiers = 0 } = {}) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, modifiers }); };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });

  /** A fresh page: storage cleared (this browser's workspace too), then the page at `query`. */
  const fresh = async (query) => {
    // (&chat: the chat view, where the next UI opens on Home (N1); harmless where it doesn't)
    const url = `${origin}/agents/?speed=20&chat${query}`;
    // (cleared from a page of the site that has no database open)
    await send("Page.navigate", { url: `${origin}/agents/connect/` });
    await until(`location.pathname === '/agents/connect/' && document.readyState === 'complete'`);
    await clearDatabases(send, origin);
    await ev(`localStorage.clear()`);
    exceptions = [];
    await send("Page.navigate", { url });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`, 30000);
  };
  // (this browser's location, from the page's one registry: what the tree shows and the tools use)
  const REG = `globalThis[Symbol.for('sagebrush.file-locations.v1')].registered.get('browser')`;
  const text = (p, loc = REG) => ev(`${loc}.read(${JSON.stringify(p)}).then((r) => new TextDecoder().decode(r.bytes), () => null)`);
  const there = (p, loc = REG) => ev(`${loc}.versions([${JSON.stringify(p)}]).then((v) => !('missing' in v[0]))`);
  const state = (...ps) => ev(`Promise.all(${JSON.stringify(ps)}.map((p) => ${REG}.list(p.slice(0, p.lastIndexOf('/')) || '/').then((es) => es.find((e) => e.path === p)).then((e) => !e ? null : e.kind === 'folder' ? 'folder' : ${REG}.read(p).then((r) => new TextDecoder().decode(r.bytes))))).then((xs) => JSON.stringify(xs))`);
  /** Until the files at `ps` are as `want` (each its text, "folder", or null: not there): true, or false after 10 s. */
  const settled = (want, ...ps) => until(`Promise.all(${JSON.stringify(ps)}.map((p) => ${REG}.list(p.slice(0, p.lastIndexOf('/')) || '/').then((es) => es.find((e) => e.path === p)).then((e) => !e ? null : e.kind === 'folder' ? 'folder' : ${REG}.read(p).then((r) => new TextDecoder().decode(r.bytes))))).then((xs) => JSON.stringify(xs) === ${JSON.stringify(JSON.stringify(want))})`, 10000).catch(notYet);
  const make = (p, t) => ev(`${REG}.create(${JSON.stringify(p)}, new TextEncoder().encode(${JSON.stringify(t)})).then(() => true)`);
  // (a row: by its place (the location's id) and path, as the tree says them on each row)
  const row = (path, place = "browser") => `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => r.dataset.place === ${JSON.stringify(place)} && r.dataset.path === ${JSON.stringify(path)} && !r.classList.contains('ft-place') && !r.classList.contains('ft-trashrow') && !r.classList.contains('ft-note'))`;
  const placeRow = (place = "browser") => `[...document.querySelectorAll('#side-files-body .ft-row.ft-place')].find((r) => r.dataset.place === ${JSON.stringify(place)})`;
  const names = (place = "browser") => ev(`[...document.querySelectorAll('#side-files-body .ft-row:not(.ft-place):not(.ft-trashrow):not(.ft-note)')].filter((r) => r.dataset.place === ${JSON.stringify(place)}).map((r) => r.dataset.path)`);
  const click = (sel) => ev(`(${sel}.click(), true)`);
  // (a row focused, as the arrow keys focus one: never a click, which opens a file beside the chat)
  const focusRow = (sel) => ev(`(${sel}.focus(), true)`);
  const menuItems = () => ev(`[...document.querySelectorAll('.ft-menu button')].map((b) => ({ t: b.firstElementChild.textContent, ext: b.querySelector('.ft-ext')?.textContent ?? "", off: b.disabled }))`);
  const pick = (label) => ev(`(() => { const b = [...document.querySelectorAll('.ft-menu button')].find((x) => x.firstElementChild.textContent === ${JSON.stringify(label)}); b.click(); return true; })()`);
  /** the right button, pressed with the mouse */
  const rightClick = async (sel) => {
    const at = await ev(`(() => { const e = ${sel}; e.scrollIntoView({ block: "nearest" }); const b = e.getBoundingClientRect(); return { x: b.left + Math.min(60, b.width / 2), y: b.top + Math.min(8, b.height / 2) }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...at, button: "right", buttons: type === "mousePressed" ? 2 : 0, clickCount: 1 });
    await until(`!!document.querySelector(".ft-menu")`, 3000);
  };
  const toastText = () => ev(`document.querySelector('#toast:not([hidden])')?.textContent ?? ""`);
  const undo = () => ev(`(document.querySelector('#toast:not([hidden]) .toast-act').click(), true)`);
  /** A name typed into the tree's field (a new file's, a rename's) over what it has selected (its name without its
   *  extension; `all`: the whole of it), then Enter. */
  const typeName = async (name, all = false) => {
    await until(`!!document.querySelector('#side-files-body input.ft-input')`, 5000);
    await sleep(50);
    await ev(`(() => { const i = document.querySelector('#side-files-body input.ft-input'); i.focus(); if (${all}) i.select(); return true; })()`);
    await send("Input.insertText", { text: name });
    await key("Enter", { vk: 13 });
  };

  const focused = (sel) => focusRow(sel);
  const press = (k, o) => key(k, o);
  const COPY = ["c", { code: "KeyC", vk: 67, modifiers: 2 }], CUT = ["x", { code: "KeyX", vk: 88, modifiers: 2 }], PASTE = ["v", { code: "KeyV", vk: 86, modifiers: 2 }], DEL = ["Delete", { vk: 46 }];
  /** Whether `expr` comes true within `ms`: a check's answer, never a stop of the suite. */
  const soon = (expr, ms = 6000) => until(expr, ms).then(() => true, notYet);
  const ctrlClick = (sel) => ev(`(${sel}.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })), true)`);
  const said = (re, ms = 6000) => soon(`${re}.test(document.querySelector('#toast:not([hidden])')?.textContent ?? "")`, ms);
  /** Paste into this browser's place once the move before is over: its toast comes a moment before that (the folder is
   *  read again), and a Paste in that moment is answered "Still moving", as one pressed too soon. */
  const pasteAfter = async (re) => { for (let i = 0; i < 20; i++) { await focused(placeRow()); await press(...PASTE); await said(`/Still moving/`, 300); if (!/Still moving/.test(await toastText())) break; await sleep(300); await ev(`(document.querySelector('#toast').hidden = true, true)`); } return said(re); };
  /** What's typed in the field open now (a rename's, a new file's), without Enter. */
  const typeOnly = async (name) => { await until(`!!document.querySelector('#side-files-body input.ft-input:not(.done)')`, 5000); await sleep(80); await ev(`(() => { const i = document.querySelector('#side-files-body input.ft-input:not(.done)'); i.focus(); i.select(); return true; })()`); await send("Input.insertText", { text: name }); };
  /** A case on its own: one that throws is that case failed, the rest still run; what it leaves open is closed. */
  const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
  const part = async (id, f) => {
    if (only && !only.test(id)) return;
    try { await f(); } catch (e) { ok(id, false, "the case didn't finish", String(e?.message ?? e)); }
    if (await ev(`!!document.querySelector('#side-files-body input.ft-input')`)) await key("Escape", { vk: 27 });
    await ev(`(document.querySelector('.ft-menu')?.remove(), document.querySelector('.ft-trash')?.remove(), document.querySelector('#toast')?.setAttribute('hidden', ''), true)`);
  };

  // (a machine, in the page's own registry: writable, in memory, each file with an id; `hook` lets a case do something
  //  just after a file's read, `slow` holds reads or listings, `calls` is what it was asked to change)
  const machine = (id, files) => ev(`(() => {
    const enc = new TextEncoder(), dec = new TextDecoder();
    const files = new Map(), dirs = new Set(["/", "/Trash"]), subs = new Set(), calls = [];
    let gen = 0;
    const sha = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
    const put = (p, t) => { for (let d = p; (d = d.slice(0, d.lastIndexOf("/"))); ) dirs.add(d); files.set(p, { b: typeof t === "string" ? enc.encode(t) : t.slice(), v: ++gen, id: "f" + gen, at: Date.now() }); };
    for (const [p, t] of Object.entries(${JSON.stringify(files)})) put(p, t);
    const S = { files, dirs, calls, put, on: true, rw: true, hook: null, slowRead: 0, held: null, trashed: null, quiet: false, tell: () => { if (!S.quiet) for (const f of [...subs]) f(); }, text: (p) => files.has(p) ? dec.decode(files.get(p).b) : null };
    const ent = (p) => files.has(p) ? { path: p, kind: "file", size: files.get(p).b.length, mtime_ms: files.get(p).at, version: String(files.get(p).v), ...(S.noIds ? {} : { id: files.get(p).id }) } : { path: p, kind: "folder", size: 0, mtime_ms: 0, version: "d" };
    const kids = (d) => [...files.keys(), ...dirs].filter((p) => p !== "/" && (p.slice(0, p.lastIndexOf("/")) || "/") === d);
    const fail = (code, m) => { throw Object.assign(new Error(m), { code }); };
    const same = (p, x) => { if (!files.has(p) && !dirs.has(p)) fail("missing", p + " isn't there"); if (x?.id !== undefined && files.get(p)?.id !== x.id) fail("conflict", p + " was replaced meanwhile"); };
    const carry = (a, b) => { for (const m of [...files.keys()]) if (m === a || m.startsWith(a + "/")) { files.set(b + m.slice(a.length), files.get(m)); files.delete(m); } for (const d of [...dirs]) if (d === a || d.startsWith(a + "/")) { dirs.add(b + d.slice(a.length)); dirs.delete(d); } };
    const loc = {
      id: ${JSON.stringify(id)}, label: "Test machine", kind: "machine", caps: { restore: true, trashRead: true }, place: { name: "testbox" }, trashDir: "/Trash",
      // (\`saved\`: gone, and each file is what its saved copy says)
      copied: () => (S.saved ? { time: 1 } : null),
      writable: () => S.rw, status: () => (S.on ? "online" : "offline"), onChange: (cb) => (subs.add(cb), () => subs.delete(cb)),
      async list(d) { const now = () => (S.cut && d !== "/" ? kids(d).slice(0, S.cut) : kids(d)).map(ent); if (S.listHook) return S.listHook(d, now); return now(); },
      // (\`cut\`: at most so many are in a folder's list, which says it's cut short; \`part\`: the folders that can't be had whole)
      async listing(d) { const entries = await loc.list(d); return { entries, ...(S.cut && d !== "/" && kids(d).length > S.cut ? { truncated: true } : {}) }; },
      async listWhole(d, x) { S.wholes = (S.wholes ?? 0) + 1; if (S.part === d) fail("too_large", "it holds more than Sagebrush there lists"); if (S.saved && x?.live) fail("offline", "Test machine isn't connected"); const now = () => kids(d).map(ent); return { entries: await (!S.cut && S.listHook ? S.listHook(d, now) : now()), left: S.links?.[d] ?? 0 }; },
      async read(p, x) { if (S.saved) { if (x?.live) fail("offline", "Test machine isn't connected"); const b = enc.encode(S.saved); return { bytes: b, version: "saved", sha256: await sha(b), copied: true }; } if (S.held?.path === p) { S.held.asked = true; await S.held.till; } if (S.slowRead) await new Promise((r) => setTimeout(r, S.slowRead)); const f = files.get(p); if (!f) fail("missing", "no such file"); const r = { bytes: f.b, version: String(f.v), sha256: await sha(f.b) }; S.hook?.(p); return r; },
      async versions(ps) { if (S.slowAsk) await new Promise((r) => setTimeout(r, S.slowAsk)); return ps.map((p) => files.has(p) || dirs.has(p) ? { path: p, version: "1" } : { path: p, missing: true }); },
      async still(p, id) { if (S.stillHook) await S.stillHook(p); return files.get(p)?.id === id; },
      async writeIfUnchanged() { return { missing: true }; },
      async create(p, b) { calls.push(["create", p]); S.creating?.(p); if (files.has(p) || dirs.has(p)) fail("exists", p + " exists"); put(p, b); S.tell(); return ent(p); },
      async rename(a, b, x) { calls.push(["rename", a, b]); if (S.slowBefore) await new Promise((r) => setTimeout(r, S.slowBefore)); same(a, x); carry(a, b); S.tell(); if (S.slowAfter) await new Promise((r) => setTimeout(r, S.slowAfter)); if (S.hold) await new Promise((r) => (S.answer = r)); return ent(b); },
      async trash(p, x) { calls.push(["trash", p]); same(p, x); if (S.trashFails === p) fail("other", "the disk said no"); const to = "/Trash/" + p.slice(p.lastIndexOf("/") + 1); carry(p, to); S.tell(); return ent(to); },
      async restore(p, x) { calls.push(["restore", p]); same(p, x); const to = "/" + p.slice(p.lastIndexOf("/") + 1); carry(p, to); S.tell(); return ent(to); },
      async unlink() {},
      // (what a file's Download reads; \`reads\`: which file, and what was in it)
      async readInParts(p, part) { const f = files.get(p); if (!f) fail("missing", "no such file"); (S.reads ??= []).push(p + " " + dec.decode(f.b)); part(f.b, f.b.length); },
      async walk() { fail("other", "no folders here"); },
      ["mk" + "dir"]: async (p) => { calls.push(["folder", p]); dirs.add(p); S.tell(); return ent(p); },
    };
    (window.__m ??= {})[${JSON.stringify(id)}] = S; S.loc = loc;
    const R = globalThis[Symbol.for("sagebrush.file-locations.v1")];
    R.registered.set(loc.id, loc); for (const f of [...R.watchers]) f();
    return true;
  })()`);
  const M = "machine:test", m = `window.__m[${JSON.stringify(M)}]`;
  const mText = (p) => ev(`${m}.text(${JSON.stringify(p)})`);
  const rowSoon = (p, place = "browser") => until(`!!${row(p, place)} && !${row(p, place)}.classList.contains('pending')`, 10000);

  await fresh("&ui=next");
  await until(`!!${placeRow()}`, 20000);
  await sleep(1600); // (the tree's own first listings are over)
  await machine(M, { "/one.txt": "one", "/two.txt": "two", "/three.txt": "three" });
  await until(`!!${placeRow(M)} && !!${row("/one.txt", M)}`, 15000);

  // ---- made by the person, or brought in: New is the person's own; an upload, a copy and a paste from elsewhere aren't
  /** Files dropped on a row, as from the desktop. */
  const dropFiles = (sel, files) => ev(`(() => { const dt = new DataTransfer(); for (const [n, t] of ${JSON.stringify(files)}) dt.items.add(new File([t], n)); const b = ${sel}; for (const t of ['dragenter', 'dragover', 'drop']) b.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt })); return true; })()`);
  await part("SF-made", async () => {
    await ev(`(() => { const l = ${REG}; window.__made = []; const o = l.createByPerson.bind(l); l.createByPerson = (p, b) => (window.__made.push(p), o(p, b)); return true; })()`);
    await ev(`(${placeRow()}.querySelector('.ft-plus').click(), true)`);
    await pick("New Markdown file");
    await typeName("mine");
    await rowSoon("/mine.md");
    await dropFiles(placeRow(), [["brought.md", "# brought"]]);
    await until(`${REG}.versions(['/brought.md']).then((v) => !('missing' in v[0]))`, 10000);
    await focused(row("/one.txt", M)); await press(...COPY); await focused(placeRow()); await press(...PASTE);
    await until(`${REG}.versions(['/one.txt']).then((v) => !('missing' in v[0]))`, 10000);
    const made = await ev(`window.__made`);
    ok("SF-made", JSON.stringify(made) === JSON.stringify(["/mine.md"]), "New is made as the person's own; an upload and a paste from another place are not", made);
  });

  // ---- a file is the one seen: a rename, its Undo, a delete's Undo
  await part("SF-rename-same", async () => {
    await make("/r.txt", "first");
    await rowSoon("/r.txt");
    await focused(row("/r.txt"));
    await press("F2", { vk: 113 });
    await typeOnly("renamed.txt");
    await ev(`${REG}.trash('/r.txt').then(() => ${REG}.create('/r.txt', new TextEncoder().encode('second'))).then(() => true)`);
    await key("Enter", { vk: 13 });
    const told = await said("/Not renamed/");
    ok("SF-rename-same", told && (await settled(["second", null], "/r.txt", "/renamed.txt")), "a file replaced while its new name is typed: not renamed, said; the one there now left as it is", [await toastText(), await state("/r.txt", "/renamed.txt")]);
  });
  // (a host far away: its answer to a rename takes a moment; its folder may be listed anew before it)
  const keyboardOn = () => ev(`(document.activeElement?.closest?.('#side-files-body .ft-row')?.dataset ?? {}).path ?? ""`), marked = () => ev(`[...document.querySelectorAll('#side-files-body .ft-row.sel')].map((r) => r.dataset.path).join()`);
  /** A row, or a button, pressed with the mouse; `modifiers`: Ctrl is 2. */
  const mouse = async (sel, modifiers = 0) => {
    const at = await ev(`(() => { const e = ${sel}; e.scrollIntoView({ block: "nearest" }); const b = e.getBoundingClientRect(); return { x: b.left + Math.min(60, b.width / 2), y: b.top + Math.min(8, b.height / 2) }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...at, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1, modifiers });
  };
  const UNDO = `document.querySelector('#toast:not([hidden]) .toast-act')`;
  /** A new name given to a row, by the keys. */
  const rename = async (path, name) => { await rowSoon(path, M); await focused(row(path, M)); await press("F2", { vk: 113 }); await typeName(name, true); };
  /** Where the keyboard is and what's shown selected, once they are `on` (or after 3 s, whatever they are). */
  const both = async (on, sel = on) => { await soon(`(document.activeElement?.closest?.('#side-files-body .ft-row')?.dataset ?? {}).path === ${JSON.stringify(on)} && [...document.querySelectorAll('#side-files-body .ft-row.sel')].map((r) => r.dataset.path).join() === ${JSON.stringify(sel)}`, 3000); const is = [await keyboardOn(), await marked()]; return { is, ok: is[0] === on && is[1] === sel }; };
  /** Delete pressed: what the machine was asked to trash. */
  const deletes = async () => { const n = await ev(`${m}.calls.length`); await press(...DEL); await soon(`${m}.calls.slice(${n}).some(([w]) => w === "trash")`, 1500); return ev(`${m}.calls.slice(${n}).filter(([w]) => w === "trash").map(([, p]) => p).join()`); };
  /** A case with files of its own on the machine (gone after), and `how` slow it is. */
  const far = (id, files, how, f) => part(id, async () => {
    await ev(`(() => { for (const p of ${JSON.stringify(files)}) ${m}.put(p, p); ${m}.tell(); Object.assign(${m}, ${JSON.stringify(how)}); return true; })()`);
    try { await rowSoon(files[0].replace(/^(\/[^/]*)\/.*/, "$1"), M); await f(); }
    finally { await ev(`(() => { Object.assign(${m}, { slowAsk: 0, slowBefore: 0, slowAfter: 0, hold: false, noIds: false, quiet: false, listHook: null, stillHook: null }); ${m}.answer?.(); ${m}.answer = null; for (const s of [${m}.files, ${m}.dirs]) for (const p of [...s.keys()]) if (p.startsWith("/q")) s.delete(p); ${m}.tell(); return true; })()`); await until(`!document.querySelector('#side-files-body .ft-row[data-path^="/q"]')`, 5000); }
  });
  /** The machine's next listing of its top waits until `letGo` is called. */
  const holdTop = () => ev(`(() => { let first = true; ${m}.holding = false; ${m}.listHook = async (d, now) => { if (d === "/" && first) { first = false; ${m}.holding = true; await new Promise((r) => (${m}.letGo = r)); } return now(); }; return true; })()`);
  await far("SF-rename-asked", ["/qa.txt", "/qb.txt", "/qd.txt"], { slowAsk: 700 }, async () => {
    await rename("/qa.txt", "qc.txt"); await sleep(150); await mouse(row("/qb.txt", M));
    await said("/Renamed qa/");
    let on = await both("/qb.txt");
    ok("SF-rename-asked", on.ok, "another file clicked while it's asked whether the new name is free: the keyboard and the selection stay on that file", on.is);
    await mouse(UNDO); await sleep(150); await mouse(row("/qb.txt", M));
    await said("/Named qa/"); on = await both("/qb.txt");
    const gone = await deletes();
    ok("SF-rename-asked-undo", on.ok && gone === "/qb.txt", "…and with its Undo; Delete is about that file", { on: on.is, gone });
  });
  await far("SF-rename-undo-keys", ["/qa.txt", "/qb.txt"], { slowAfter: 300 }, async () => {
    await rename("/qa.txt", "qc.txt"); await said("/Renamed qa/"); await mouse(row("/qb.txt", M)); await mouse(UNDO);
    await said("/Named qa/");
    const on = await both("/qa.txt"), gone = await deletes();
    ok("SF-rename-undo-keys", on.ok && gone === "/qa.txt", "Undo pressed with the mouse: the keyboard is on the file that has its name again", { on: on.is, gone });
  });
  for (const quiet of [true, false]) await far(`SF-rename-undo-in-${quiet ? "late" : "told"}`, [`/qdir${+quiet}/x.txt`], {}, async () => {
    const dir = `/qdir${+quiet}`, other = `/qother${+quiet}`;
    await mouse(row(dir, M)); await rowSoon(dir + "/x.txt", M);
    await rename(dir, other.slice(1)); await said("/Renamed qdir/"); await rowSoon(other, M);
    if (!(await ev(`!!${row(other + "/x.txt", M)}`))) await mouse(row(other, M));
    await rowSoon(other + "/x.txt", M);
    await sleep(400); // (the listings the rename asked for are over)
    await ev(`(Object.assign(${m}, { quiet: ${quiet}, slowAfter: ${quiet ? 600 : 0}, slowBefore: ${quiet ? 0 : 600} }), true)`);
    await mouse(UNDO); await sleep(150); await mouse(row(other + "/x.txt", M));
    await said("/Named qdir/");
    const on = await both(dir + "/x.txt"), gone = await deletes();
    ok(`SF-rename-undo-in-${quiet ? "late" : "told"}`, on.ok && gone === dir + "/x.txt", `a folder's rename undone, a file in it clicked meanwhile: the keyboard and the selection are on that file, and Delete is about it, not the folder${quiet ? " (the host tells of the change late)" : ""}`, { on: on.is, gone });
  });
  await far("SF-rename-lost", ["/qa.txt", "/qb.txt"], { slowAfter: 500, quiet: true }, async () => {
    await rename("/qa.txt", "qc.txt"); await sleep(100); await mouse(row("/qb.txt", M)); await holdTop();
    await until(`${m}.holding`, 5000);
    await ev(`(document.activeElement.blur(), ${m}.files.delete("/qb.txt"), ${m}.quiet = false, ${m}.tell(), true)`);
    await until(`!${row("/qb.txt", M)}`, 5000); await ev(`(${m}.letGo(), true)`);
    const told = await said("/Renamed qa/", 3000);
    ok("SF-rename-lost", told && (await ev(`!!${UNDO}`)), "the file gone to meanwhile is removed elsewhere before the new name is listed: the rename is said, with its Undo", await toastText());
  });
  for (const at of ["renamed", "listed"]) await far(`SF-rename-shut-${at}`, [`/qbox-${at}/x.txt`], { quiet: true, slowAfter: at === "renamed" ? 600 : 0 }, async () => {
    const box = `/qbox-${at}`, dest = `/qdest-${at}`;
    await mouse(row(box, M)); await rowSoon(box + "/x.txt", M);
    if (at === "listed") await holdTop();
    await rename(box, dest.slice(1)); if (at === "listed") await until(`${m}.holding`, 5000); else await sleep(150);
    await mouse(row(box + "/x.txt", M));
    if (at === "listed") await ev(`(${m}.letGo(), true)`);
    await said("/Renamed qbox/"); await rowSoon(dest, M);
    const on = await both(dest);
    ok(`SF-rename-shut-${at}`, on.ok, `a file clicked in a folder ${at === "listed" ? "just renamed, before that's listed" : "being renamed"}, which is shut under its new name: the keyboard is on the folder, and it's what's shown selected`, on.is);
  });
  await far("SF-rename-reused", ["/qa.txt", "/qb.txt"], { hold: true }, async () => {
    await rename("/qa.txt", "qc.txt"); await rowSoon("/qc.txt", M);
    await ev(`(${m}.put("/qa.txt", "another"), ${m}.tell(), true)`); await rowSoon("/qa.txt", M); await mouse(row("/qa.txt", M)); await ev(`(${m}.answer(), true)`);
    await said("/Renamed qa/");
    const on = await both("/qa.txt"), gone = await deletes();
    ok("SF-rename-reused", on.ok && gone === "/qa.txt" && (await mText("/qc.txt")) === "/qa.txt", "another file made at the old name and clicked before the answer: the keyboard, the selection and Delete are about that one", { on: on.is, gone });
  });
  // (listed anew with a change to the row while the button is held on it: not redrawn under the pointer)
  await far("SF-press-held", ["/qa.txt", "/qb.txt"], {}, async () => {
    await mouse(row("/qa.txt", M)); await until(`document.activeElement === ${row("/qa.txt", M)}`, 5000);
    const at = await ev(`(() => { const b = (window.__held = ${row("/qb.txt", M)}).getBoundingClientRect(); return { x: b.left + Math.min(60, b.width / 2), y: b.top + 8 }; })()`);
    await send("Input.dispatchMouseEvent", { type: "mousePressed", ...at, button: "left", buttons: 1, clickCount: 1 });
    await ev(`(${m}.files.get("/qb.txt").b = new TextEncoder().encode("longer now"), ${m}.files.get("/qb.txt").v += 1000, ${m}.tell(), true)`); await sleep(500);
    const same = await ev(`window.__held.isConnected`);
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...at, button: "left", buttons: 0, clickCount: 1 });
    const on = await both("/qb.txt"), drawn = await soon(`!window.__held.isConnected`, 3000);
    ok("SF-press-held", same && on.ok && drawn, "a file pressed as its folder is listed anew: its row stays until the button is let go, the click counts, and then it's drawn as it is now", { same, on: on.is, drawn });
  });
  // (the renamed file's row is drawn with the field its name was typed in, until something draws the tree again)
  await far("SF-rename-clicked", ["/qa.txt", "/qb.txt"], { hold: true, quiet: true }, async () => {
    await mouse(row("/qb.txt", M)); await rename("/qa.txt", "qc.txt"); await until(`!!${m}.answer`, 5000);
    const field = await ev(`!!${row("/qa.txt", M)}.querySelector("input.ft-input.done")`);
    await mouse(row("/qa.txt", M)); await soon(`[...document.querySelectorAll('#side-files-body .ft-row.sel')].map((r) => r.dataset.path).join() === "/qa.txt"`, 1500);
    const on = [await keyboardOn(), await marked()];
    await ev(`(${m}.answer(), true)`); await said("/Renamed qa/");
    const then = await both("/qc.txt");
    ok("SF-rename-clicked", field && on.join() === "/qa.txt,/qa.txt" && then.ok, "the file clicked while its new name is on its way to the host: the keyboard and the selection are on it at once, and under its new name after", { field, on, then: then.is });
  });
  /** The renamed row's own element pressed with the button held while the place answers and lists it, then let go. */
  const heldOver = async (path, meanwhile) => {
    const at = await ev(`(() => { const b = (window.__held = ${row(path, M)}).getBoundingClientRect(); return { x: b.left + Math.min(60, b.width / 2), y: b.top + 8 }; })()`);
    await send("Input.dispatchMouseEvent", { type: "mousePressed", ...at, button: "left", buttons: 1, clickCount: 1 });
    await meanwhile();
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...at, button: "left", buttons: 0, clickCount: 1 });
  };
  /** The files' tabs beside the chat, by their titles. */
  const tabsNow = () => ev(`[...document.querySelectorAll('#artifacts .tab-wrap')].map((t) => t.textContent.replace("×", "").trim()).join()`), paneText = () => ev(`document.querySelector('#artifacts')?.innerText ?? ""`);
  for (const again of [false, true]) await far(`SF-rename-click-selects${again ? "-replaced" : ""}`, ["/qa.txt"], { hold: true, quiet: true }, async () => {
    const was = await tabsNow();
    await rename("/qa.txt", "qc.txt"); await until(`!!${m}.answer`, 5000);
    await heldOver("/qa.txt", async () => { if (again) await ev(`(${m}.put("/qa.txt", "the other one"), true)`); await ev(`(${m}.quiet = false, ${m}.tell(), ${m}.answer(), true)`); await said("/Renamed qa/"); await sleep(200); });
    const on = await both("/qc.txt"); await sleep(400); const now = await tabsNow();
    ok(`SF-rename-click-selects${again ? "-replaced" : ""}`, on.ok && now === was, `a renamed file pressed before the answer and let go after it${again ? ", another made at its old name" : ""}: the renamed one is selected, and nothing opens`, { on: on.is, was, now });
  });
  await far("SF-rename-click-folder", ["/qdir/x.txt"], { hold: true, quiet: true }, async () => {
    await rename("/qdir", "qnew"); await until(`!!${m}.answer`, 5000);
    await heldOver("/qdir", async () => { await ev(`(${m}.quiet = false, ${m}.tell(), ${m}.answer(), true)`); await said("/Renamed qdir/"); await sleep(200); });
    const on = await both("/qnew");
    await ev(`(${m}.put("/qdir/y.txt", "y"), ${m}.tell(), true)`); await rowSoon("/qdir", M); await sleep(500);
    const open = await ev(`[!!${row("/qnew/x.txt", M)}, !!${row("/qdir/y.txt", M)}].join()`);
    ok("SF-rename-click-folder", on.ok && open === "false,false", "a renamed folder pressed before the answer and let go after it: it's selected, and neither it nor one made at its old name opens", { on: on.is, open });
  });
  await far("SF-rename-click-later", ["/qa.txt", "/qb.txt"], { hold: true, quiet: true }, async () => {
    await rename("/qa.txt", "qc.txt"); await until(`!!${m}.answer`, 5000);
    await mouse(row("/qa.txt", M)); await mouse(row("/qb.txt", M));
    await ev(`(${m}.quiet = false, ${m}.tell(), ${m}.answer(), true)`); await said("/Renamed qa/"); await sleep(500);
    const on = await both("/qb.txt"), tab = await ev(`document.querySelector('#artifacts .tab-wrap.on')?.textContent ?? ""`);
    ok("SF-rename-click-later", on.ok && /qb\.txt/.test(tab), "a file clicked during its rename, then another: the other one is opened, and stays", { on: on.is, tab });
  });
  await far("SF-rename-click-twice", ["/qa.txt"], { hold: true, quiet: true }, async () => {
    const was = await tabsNow();
    await rename("/qa.txt", "qc.txt"); await until(`!!${m}.answer`, 5000);
    const at = await ev(`(() => { const b = ${row("/qa.txt", M)}.getBoundingClientRect(); return { x: b.left + Math.min(60, b.width / 2), y: b.top + 8 }; })()`);
    for (const clickCount of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...at, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount });
    await ev(`(${m}.quiet = false, ${m}.tell(), ${m}.answer(), true)`); await said("/Renamed qa/");
    const on = await both("/qc.txt"); await sleep(400); const now = await tabsNow();
    ok("SF-rename-click-twice", on.ok && now === was, "a file double-clicked during its rename: selected, and nothing opens", { on: on.is, was, now });
  });
  await far("SF-new-icon", ["/qfolder/x.txt"], {}, async () => {
    await focused(row("/qfolder", M)); await ev(`(${row("/qfolder", M)}.querySelector('.ft-plus').click(), true)`); await pick("New file…"); await typeOnly("try.txt");
    await mouse(`document.querySelector('#side-files-body input.ft-input').closest('.ft-row').querySelector('.ft-ic')`);
    await rowSoon("/qfolder/try.txt", M); const on = await soon(`[...document.querySelectorAll("#side-files-body .ft-row.sel")].map((r) => r.dataset.path).join() === "/qfolder/try.txt"`, 3000), opened = await soon(`/try\\.txt/.test(document.querySelector('#artifacts .tab-wrap.on')?.textContent ?? "")`, 4000), pane = await paneText();
    ok("SF-new-icon", on && opened && !/no such file/.test(pane), "a new file's name typed, then its own icon clicked: it's made, selected and opened", { on: await marked(), pane: pane.slice(0, 200) });
  });
  // (the other way round: the file itself clicked again, and only then another made at its old name; `far` places may
  //  have no ids to tell files by)
  for (const noIds of [false, true]) {
    const id = `SF-rename-replaced${noIds ? "-no-ids" : ""}`;
    for (const more of [false, true]) await far(id + (more ? "-more" : ""), ["/qa.txt", "/qb.txt"], { hold: true, quiet: true, noIds }, async () => {
      if (noIds) { await ev(`(${m}.quiet = false, ${m}.tell(), true)`); await sleep(400); await ev(`(${m}.quiet = true, true)`); }
      await rename("/qa.txt", "qc.txt"); await until(`!!${m}.answer`, 5000); await mouse(row("/qb.txt", M)); await mouse(row("/qa.txt", M), more ? 2 : 0);
      await ev(`(${m}.put("/qa.txt", "another"), ${m}.quiet = false, ${m}.tell(), true)`); await rowSoon("/qc.txt", M); await ev(`(${m}.answer(), true)`);
      await said("/Renamed qa/");
      const on = await both("/qc.txt", more ? "/qb.txt,/qc.txt" : "/qc.txt"), gone = await deletes();
      ok(id + (more ? "-more" : ""), on.ok && gone === (more ? "/qb.txt,/qc.txt" : "/qc.txt") && (await mText("/qa.txt")) === "another", `the file clicked again while it's renamed${more ? ", beside another" : ""}, then another made at its old name: the keyboard, the selection and Delete are about the renamed one${noIds ? " (a place without ids)" : ""}`, { on: on.is, gone });
    });
  }
  for (const how of ["toggled", "range"]) await far(`SF-rename-listing-${how}`, ["/qa.txt", "/qb.txt"], { quiet: true }, async () => {
    await mouse(row("/qa.txt", M)); await holdTop(); await rename("/qa.txt", "qa2.txt"); await until(`${m}.holding`, 5000); await sleep(150);
    if (how === "toggled") { await mouse(row("/qb.txt", M), 2); await mouse(row("/qb.txt", M), 2); } else await mouse(row("/qb.txt", M), 8);
    await ev(`(${m}.letGo(), true)`); await said("/Renamed qa/");
    const on = await both(how === "toggled" ? "/qa2.txt" : "/qb.txt", how === "toggled" ? "/qa2.txt" : "/qa2.txt,/qb.txt"), gone = await deletes();
    ok(`SF-rename-listing-${how}`, on.ok && gone === (how === "toggled" ? "/qa2.txt" : "/qa2.txt,/qb.txt"), `before the new name is listed, ${how === "toggled" ? "another file added to the selection and taken out again" : "the selection extended to the next file"}: Delete is about what's shown selected`, { on: on.is, gone });
  });
  await far("SF-rename-again", ["/qa.txt", "/qb.txt"], { slowAfter: 1500 }, async () => {
    await mouse(row("/qa.txt", M)); await rename("/qa.txt", "qc.txt"); await rowSoon("/qc.txt", M);
    await ev(`(${m}.slowAfter = 0, true)`); await rename("/qc.txt", "qd.txt");
    await said("/Renamed qc/"); await said("/Renamed qa/");
    const on = await both("/qd.txt"), gone = await deletes();
    ok("SF-rename-again", on.ok && gone === "/qd.txt", "renamed again before the first rename is answered: the keyboard and the selection are on it, under its last name", { on: on.is, gone });
  });
  await far("SF-rename-selected", ["/qaa.txt", "/qab.txt", "/qz.txt"], { slowBefore: 700 }, async () => {
    await rename("/qaa.txt", "qac.txt"); await sleep(100); await mouse(row("/qab.txt", M)); await press("ArrowUp", { vk: 38, modifiers: 8 });
    await said("/Renamed qaa/");
    let on = await both("/qac.txt", "/qab.txt,/qac.txt");
    ok("SF-rename-selected", on.ok, "several files selected meanwhile, with the renamed one: they stay selected, it under its new name", on.is);
    await rename("/qac.txt", "qad.txt"); await sleep(100); await mouse(row("/qz.txt", M)); await mouse(row("/qac.txt", M)); await mouse(row("/qac.txt", M), 2);
    await said("/Renamed qac/");
    on = await both("/qad.txt", ""); const gone = await deletes();
    ok("SF-rename-unselected", on.ok && gone === "", "…taken out of the selection meanwhile: it stays out, and Delete deletes nothing", { on: on.is, gone });
  });
  for (const when of ["slowBefore", "slowAfter"]) await part(`SF-rename-meanwhile-${when}`, async () => {
    const n = when === "slowBefore" ? "a" : "b";
    await ev(`(() => { for (const f of ["old", "next"]) ${m}.put("/${n}" + f + ".txt", f); ${m}.put("/${n}dir/in.txt", "in"); ${m}.tell(); ${m}.${when} = 900; return true; })()`);
    try {
      await rowSoon(`/${n}old.txt`, M); await rowSoon(`/${n}next.txt`, M);
      await focused(row(`/${n}old.txt`, M)); await press("F2", { vk: 113 }); await typeName(`${n}new`);
      await said(`/Renamed ${n}old/`); await sleep(300);
      ok(`SF-rename-stays-${when}`, (await keyboardOn()) === `/${n}new.txt` && (await marked()) === `/${n}new.txt`, "a file renamed: the keyboard and the selection are on it, under its new name", [await keyboardOn(), await marked()]);
      await focused(row(`/${n}new.txt`, M)); await press("F2", { vk: 113 }); await typeName(`${n}again`);
      await mouse(row(`/${n}next.txt`, M));
      await said(`/Renamed ${n}new/`); await sleep(300);
      const on = await keyboardOn(), shown = await marked();
      await press(...DEL);
      const gone = await soon(`${m}.calls.some(([w, p]) => w === "trash" && /^\\/${n}/.test(p))`), what = await ev(`${m}.calls.filter(([w, p]) => w === "trash" && /^\\/${n}/.test(p)).map(([, p]) => p).join()`);
      ok(`SF-rename-meanwhile-${when}`, on === `/${n}next.txt` && shown === on && gone && what === `/${n}next.txt` && (await mText(`/${n}again.txt`)) === "old", "…another file gone to before the host's answer: Delete then means that one, not the renamed one", { on, shown, what });
      await said("/Trash/");
      // (Undo of a rename: the person's own press, so the keyboard goes to that file)
      await ev(`(${m}.put("/${n}un.txt", "un"), ${m}.tell(), true)`); await rowSoon(`/${n}un.txt`, M);
      await focused(row(`/${n}un.txt`, M)); await press("F2", { vk: 113 }); await typeName(`${n}undone`); await said(`/Renamed ${n}un\\.txt/`); await focused(row(`/${n}again.txt`, M)); await undo();
      await said(`/Named ${n}un\\.txt again/`); await sleep(200);
      ok(`SF-rename-undo-${when}`, (await keyboardOn()) === `/${n}un.txt`, "…a rename undone: the keyboard is on that file, under the name it had", await keyboardOn());
      // (a file in the folder that's being renamed)
      await until(`!!${row(`/${n}dir`, M)}`); await click(row(`/${n}dir`, M)); await rowSoon(`/${n}dir/in.txt`, M);
      await focused(row(`/${n}dir`, M)); await press("F2", { vk: 113 }); await typeName(`${n}dir2`, true); await focused(row(`/${n}dir/in.txt`, M));
      await said(`/Renamed ${n}dir/`);
      ok(`SF-rename-in-${when}`, await soon(`${m}.text("/${n}dir2/in.txt") === "in" && (() => { const p = document.activeElement?.dataset?.path; return p === "/${n}dir2/in.txt" || (p === "/${n}dir2" || p === undefined) && !${row(`/${n}dir2/in.txt`, M)}; })()`), "…gone into a folder that's being renamed: the keyboard is on that file still, or on its folder if that's shut", await keyboardOn());
    } finally { await ev(`(${m}.${when} = 0, true)`); }
  });
  await part("SF-rename-undo-same", async () => {
    await make("/s.txt", "first");
    await rowSoon("/s.txt");
    await focused(row("/s.txt"));
    await press("F2", { vk: 113 });
    await typeName("s2");
    await said("/Renamed s\\.txt/");
    await ev(`${REG}.trash('/s2.txt').then(() => ${REG}.create('/s2.txt', new TextEncoder().encode('second'))).then(() => true)`);
    await undo();
    const told = await said("/Not undone/");
    ok("SF-rename-undo-same", told && (await settled(["second", null], "/s2.txt", "/s.txt")), "a rename's Undo, another file at that name since: not undone, said; that file left", [await toastText(), await state("/s2.txt", "/s.txt")]);
  });
  await part("SF-delete-undo-same", async () => {
    await make("/u.txt", "first");
    await rowSoon("/u.txt");
    await focused(row("/u.txt"));
    await press(...DEL);
    await until(`${REG}.list('/Trash').then((es) => es.some((e) => e.path === '/Trash/u.txt'))`, 8000);
    // (put back from elsewhere and moved; another file of that name made and deleted: under the same name in the Trash)
    await ev(`${REG}.restore('/Trash/u.txt').then(() => ${REG}.rename('/u.txt', '/kept.txt')).then(() => ${REG}.create('/u.txt', new TextEncoder().encode('second'))).then(() => ${REG}.trash('/u.txt')).then(() => true)`);
    await undo();
    const told = await said("/Not put back/");
    ok("SF-delete-undo-same", told && (await settled(["first", null], "/kept.txt", "/u.txt")), "a delete's Undo, another file under that name in the Trash since: that one is left there, said", [await toastText(), await state("/kept.txt", "/u.txt")]);
  });
  // (Ctrl+Z in the list, right after: what the notice's Undo does; never the browser's own, in an editor of the page)
  await part("SF-undo-key", async () => {
    const Z = ["z", { code: "KeyZ", vk: 90, modifiers: 2 }];
    await make("/z.txt", "first"); await rowSoon("/z.txt");
    await ev(`(() => { const t = Object.assign(document.createElement("textarea"), { id: "typed-beside" }); document.body.append(t); t.focus(); return true; })()`);
    await send("Input.insertText", { text: "typed" });
    const beside = () => ev(`document.querySelector("#typed-beside").value`), back = () => soon(`${REG}.list('/').then((es) => es.some((e) => e.path === '/z.txt'))`), gone = () => soon(`${REG}.list('/').then((es) => !es.some((e) => e.path === '/z.txt'))`);
    await rightClick(row("/z.txt")); await pick("Delete"); const went = await gone(); await said("/moved to .* Trash/");
    await press(...Z); const one = await back(), text1 = await beside();
    ok("SF-undo-key-menu", went && one && text1 === "typed", "deleted by its menu, then Ctrl+Z: the file is back, and nothing typed elsewhere is undone", { went, one, text1 });
    await rowSoon("/z.txt"); await focused(row("/z.txt")); await press(...DEL); const went2 = await gone(); await said("/moved to .* Trash/");
    await press(...Z); const two = await back(); await said("/Put back/"); await press(...Z); await sleep(300); const text2 = await beside();
    ok("SF-undo-key", went2 && two && text2 === "typed", "deleted with the Delete key, then Ctrl+Z: back; and once more, with nothing left to undo here: nothing happens", { went2, two, text2 });
    await rowSoon("/z.txt"); await focused(row("/z.txt")); await press("F2", { vk: 113 }); await typeName("z2"); await said("/Renamed z\\.txt/");
    await press(...Z); const named = await back();
    ok("SF-undo-key-rename", named && (await beside()) === "typed", "renamed, then Ctrl+Z: it has its name again", { named });
    // (its notice closed with ✕: over with it)
    await rowSoon("/z.txt"); await ev(`${REG}["mk" + "dir"]('/zz').then(() => true)`); await rowSoon("/zz");
    await ev(`(() => { const a = ${row("/z.txt")}, b = ${row("/zz")}, dt = new DataTransfer(); a.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt })); for (const t of ['dragenter', 'dragover', 'drop']) b.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt })); a.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt })); return true; })()`);
    const moved = await said("/Moved z\\.txt to zz/"); await ev(`(document.querySelector('#toast .toast-x').click(), true)`);
    await focused(row("/zz")); await press(...Z); await sleep(1000);
    ok("SF-undo-key-closed", moved && (await settled([null, "first"], "/z.txt", "/zz/z.txt")), "moved, the notice closed with its ✕, then Ctrl+Z: it stays where it was moved to", [moved, await toastText(), await state("/z.txt", "/zz/z.txt")]);
    await ev(`(document.querySelector("#typed-beside").remove(), true)`);
  });
  await part("SF-delete-partly", async () => {
    await ev(`(${m}.put('/p1.txt', '1'), ${m}.put('/p2.txt', '2'), ${m}.trashFails = '/p2.txt', ${m}.tell(), true)`);
    await rowSoon("/p2.txt", M);
    await focused(row("/p1.txt", M)); await key("ArrowUp", { vk: 38 }); await key("ArrowDown", { vk: 40 }); await ctrlClick(row("/p2.txt", M));
    await press(...DEL);
    const told = await said("/Not deleted.*1 of 2/");
    const can = await ev(`!!document.querySelector('#toast:not([hidden]) .toast-act')`);
    if (can) await undo();
    ok("SF-delete-partly", told && can && (await soon(`${m}.text('/p1.txt') === '1' && ${m}.text('/p2.txt') === '2'`)), "one of two not deleted: said, with Undo for the one that was", await toastText());
    await ev(`(${m}.trashFails = null, true)`);
  });

  // ---- what an action applies to: what's shown selected, and a folder once with what's in it
  await part("SF-deselect", async () => {
    for (const x of ["a", "b", "c"]) await make(`/sel-${x}.txt`, x);
    await rowSoon("/sel-c.txt");
    const marks = () => ev(`[...document.querySelectorAll('#side-files-body .ft-row.sel')].map((r) => r.dataset.path)`);
    // (only a selected, then b too, then b taken out again)
    await focused(row("/sel-b.txt")); await key("ArrowUp", { vk: 38 });
    await ctrlClick(row("/sel-b.txt")); await ctrlClick(row("/sel-b.txt"));
    const shown = await marks();
    await press(...DEL);
    await said("/Trash/", 3000);
    await sleep(400);
    ok("SF-deselect", JSON.stringify(shown) === JSON.stringify(["/sel-a.txt"]) && (await settled([null, "b", "c"], "/sel-a.txt", "/sel-b.txt", "/sel-c.txt")), "a row taken out of the selection with Ctrl: Delete means what's still selected, not that row", [shown, await state("/sel-a.txt", "/sel-b.txt", "/sel-c.txt")]);
  });
  await part("SF-deselect-all", async () => {
    // (a row selected, then gone: it's in no selection any more; then one selected and taken out: Delete means nothing)
    for (const x of ["gone", "stays"]) await make(`/last-${x}.txt`, x);
    await rowSoon("/last-stays.txt");
    await focused(row("/last-stays.txt")); await key("ArrowUp", { vk: 38 });
    await ev(`${REG}.trash('/last-gone.txt').then(() => true)`);
    await until(`!${row("/last-gone.txt")}`, 8000);
    await ctrlClick(row("/last-stays.txt")); await ctrlClick(row("/last-stays.txt"));
    const shown = await ev(`document.querySelectorAll('#side-files-body .ft-row.sel').length`);
    await press(...DEL);
    await sleep(1000);
    ok("SF-deselect-all", shown === 0 && (await there("/last-stays.txt")), "nothing shown selected: Delete deletes nothing", [shown, await state("/last-stays.txt")]);
  });
  await part("SF-shift", async () => {
    for (const x of ["1", "2", "3"]) await make(`/shift-${x}.txt`, x);
    await rowSoon("/shift-3.txt");
    // (from a row focused by an arrow key: selected and the range's start)
    await focused(row("/shift-2.txt")); await key("ArrowUp", { vk: 38 });
    for (const k of ["ArrowDown", "ArrowDown", "ArrowUp"]) await key(k, { vk: k === "ArrowDown" ? 40 : 38, modifiers: 8 });
    const shown = await ev(`[...document.querySelectorAll('#side-files-body .ft-row.sel')].map((r) => r.dataset.path)`);
    ok("SF-shift", JSON.stringify(shown) === JSON.stringify(["/shift-1.txt", "/shift-2.txt"]), "Shift with the arrows: from the first row to the one reached, back again with it", shown);
  });
  await part("SF-nested", async () => {
    await ev(`(${m}.put('/box/in.txt', 'in'), ${m}.tell(), true)`);
    await until(`!!${row("/box", M)}`, 10000);
    await click(row("/box", M));
    await until(`!!${row("/box/in.txt", M)}`, 10000);
    await focused(row("/box", M)); await key("ArrowUp", { vk: 38 }); await key("ArrowDown", { vk: 40 });
    await ctrlClick(row("/box/in.txt", M));
    await ev(`(${m}.calls.length = 0, true)`);
    await press(...DEL);
    await said("/Trash/", 3000);
    await soon(`${m}.files.has('/Trash/box/in.txt')`, 4000);
    await sleep(500);
    const calls = await ev(`${m}.calls`), t = await toastText();
    ok("SF-nested", JSON.stringify(calls) === JSON.stringify([["trash", "/box"]]) && !/Not deleted/.test(t) && (await ev(`${m}.files.has('/Trash/box/in.txt')`)), "a folder selected with a file in it: deleted once, as the folder", [calls, t]);
  });

  // ---- a move to another place takes what it read, or leaves the original
  await part("SF-move-changed", async () => {
    await ev(`(${m}.put('/live.txt', 'before'), ${m}.tell(), ${m}.hook = (p) => { if (p === '/live.txt') { ${m}.hook = null; const f = ${m}.files.get(p); f.b = new TextEncoder().encode('written since'); f.v++; } }, true)`);
    await rowSoon("/live.txt", M);
    await focused(row("/live.txt", M)); await press(...CUT); await focused(placeRow()); await press(...PASTE);
    const told = await said("/Not moved/");
    ok("SF-move-changed", told && (await mText("/live.txt")) === "written since", "a file changed while it's moved to another place: it stays, with what was written, said", [await toastText(), await mText("/live.txt")]);
  });
  await part("SF-move-folder-changed", async () => {
    await ev(`(${m}.put('/dir/x.txt', 'x'), ${m}.put('/dir/y.txt', 'y'), ${m}.tell(), ${m}.hook = (p) => { if (p === '/dir/x.txt') { ${m}.hook = null; ${m}.put('/dir/new.txt', 'added since'); } }, true)`);
    await until(`!!${row("/dir", M)}`, 10000);
    await focused(row("/dir", M)); await press(...CUT); await focused(placeRow()); await press(...PASTE);
    const told = await said("/Not moved/");
    ok("SF-move-folder-changed", told && (await mText("/dir/new.txt")) === "added since" && (await mText("/dir/x.txt")) === "x", "…and a folder something was added to: it stays, whole", [await toastText(), await mText("/dir/new.txt")]);
    // (left alone, a folder moves)
    await ev(`(${m}.put('/calm/x.txt', 'x'), ${m}.put('/calm/deep/y.txt', 'y'), ${m}.tell(), true)`);
    await until(`!!${row("/calm", M)}`, 10000);
    await focused(row("/calm", M)); await press(...CUT); await focused(placeRow()); await press(...PASTE);
    ok("SF-move-folder", (await settled(["x", "y"], "/calm/x.txt", "/calm/deep/y.txt")) && (await soon(`!${m}.files.has('/calm/x.txt') && ${m}.files.has('/Trash/calm/deep/y.txt')`)), "a folder left alone: moved, the original in its place's Trash", await toastText());
  });

  // ---- a folder's list says when it isn't whole; a copy or a move takes every file, or says it can't and changes nothing
  {
    const inHere = (dir) => ev(`${REG}.list(${JSON.stringify(dir)}).then((es) => es.length, () => 0)`);
    const gone = (dir) => ev(`(async () => { const l = ${REG}; if (!("missing" in (await l.versions([${JSON.stringify(dir)}]))[0])) await l.trash(${JSON.stringify(dir)}); return true; })()`);
    const over = `/^(Moved|Copied|Not moved|Not copied|Cancelled)/`;
    /** `n` files in a folder of the machine, whose lists are cut at `cut`; copied or moved to This browser. */
    const goes = async (dir, n, cut, keys, ms, more = "") => {
      await ev(`(() => { ${m}.quiet = true; for (let i = 0; i < ${n}; i++) ${m}.put(${JSON.stringify(dir)} + "/f" + String(i).padStart(5, "0") + ".txt", "file " + i); ${more} ${m}.cut = ${cut}; ${m}.calls.length = 0; ${m}.quiet = false; ${m}.tell(); document.querySelector("#toast").hidden = true; return true; })()`);
      await until(`!!${row(dir, M)}`, 15000);
      await focused(row(dir, M)); await press(...keys); await ev(`(document.querySelector("#toast").hidden = true, true)`); await focused(placeRow()); await press(...PASTE);
      await said(over, ms);
      return toastText();
    };
    const left = (dir) => ev(`[...${m}.files.keys()].filter((p) => p.startsWith(${JSON.stringify(dir + "/")})).length`);
    const asked = () => ev(`${m}.calls.filter(([w]) => w === "trash").length`);
    const clear = (dir) => ev(`(() => { Object.assign(${m}, { cut: 0, part: null, hook: null, links: null, saved: null }); for (const s of [${m}.files, ${m}.dirs]) for (const p of [...s.keys()]) if (p.startsWith(${JSON.stringify(dir)}) || p.startsWith(${JSON.stringify("/Trash" + dir)})) s.delete(p); ${m}.tell(); return true; })()`);
    const each = (id, dir, f) => part(id, async () => { try { await f(dir); } finally { await clear(dir); await gone(dir); } });
    // (a moved folder is compared, by the machine that gives it, with what the page copied; and Cancel counts until then)
    for (const action of ["add", "edit", "cancel"]) await each("SF-last-" + action, "/last-" + action, async (dir) => {
      const more = `{
        const s = ${m}, dir = "${dir}", action = "${action}", trash = s.loc.trash;
        s.put(dir + "/a/f", "original"); s.dirs.add(dir + "/z"); s.last = "";
        s.loc.trash = async (p,x) => {
          if (p === dir && x?.folder) {
            const rows = [...s.files].filter(([k]) => k.startsWith(dir + "/")).map(([k,f]) => [k.slice(dir.length+1), f.b.length, String(f.v)]);
            rows.push(["a",-1,""], ["z",-1,""]);
            rows.sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0);
            const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(rows)));
            if (x.folder.sum !== [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2,"0")).join("")) throw new Error("changed during move");
          }
          return trash(p,x);
        };
        s.oldTrash = trash;
        // (its file is read for the copy, then once more after the first of the last lists: the next list of the empty folder
        //  is the last one before the Trash)
        let reads = 0, done = false;
        s.hook = (p) => { if (p === dir + "/a/f") reads++; };
        s.listHook = async (d, now) => {
          if (d === dir + "/z" && reads === 2 && !done) {
            done = true;
            if (action === "cancel") {
              await new Promise(r => setTimeout(r, 950));
              const b = document.querySelector(".ft-transfer-cancel:not(:disabled)");
              if (b) { b.click(); s.last = action; }
            } else { s.put(dir + (action === "edit" ? "/a/f" : "/a/new"), "latest"); s.last = action; }
          }
          return now();
        };
      }`;
      try {
        const t = await goes(dir, 1, 0, CUT, 6000, more);
        const stayed = await mText(dir + (action === "add" ? "/a/new" : "/a/f"));
        ok("SF-last-" + action, await ev(`${m}.last`) === action && !(await asked()) &&
          (action === "cancel" ? /^Cancelled/.test(t) && stayed === "original" : /Not moved: .*changed during move/.test(t) && stayed === "latest"),
          `the last list of a move, and ${action} meanwhile: the original stays as it is now`, [t, stayed]);
      } finally { await ev(`(${m}.listHook = null, ${m}.loc.trash = ${m}.oldTrash, true)`); }
    });
    // (a stopped move takes back only what it wrote: another tab's edit stays, and a link that can't be followed)
    for (const action of ["edit", "link"]) await each("SF-back-" + action, "/back-" + action, async (dir) => {
      await ev(`(async () => {
        const s = ${m}, d = "${dir}", l = s.loc;
        await ${REG}.mkdir(d); await ${REG}.mkdir(d + "/z");
        s.calls.length = 0; s.oldVersions = l.versions;
        l.versions = async ps => ps.map(p => s.files.has(p) ? {path:p, version:String(s.files.get(p).v)} : {path:p, missing:true});
        s.creating = p => {
          if (p !== d + "/z/last") return;
          s.listHook = (where, now) => {
            if (where === d) {
              s.listHook = null;
              if ("${action}" === "edit") s.put(d + "/first","later edit");
              else s.links = { [d]:1 };
            }
            return now();
          };
          throw new Error("no more room");
        };
        return true;
      })()`);
      try {
        await make(dir + "/first", "mine"); await make(dir + "/z/last", "last");
        await rowSoon(dir); await focused(row(dir)); await press(...CUT); await focused(placeRow(M)); await press(...PASTE);
        const told = await said("/Not moved: .*no more room/");
        const stayed = await ev(`${m}.dirs.has("${dir}") && !${m}.calls.some(([what,p]) => what === "trash" && p === "${dir}")`);
        ok("SF-back-" + action, told && stayed && (await mText(dir + "/first")) === (action === "edit" ? "later edit" : null),
          "taking back a partial move keeps a later " + action, [await toastText(), await ev(`${m}.calls`)]);
      } finally { await ev(`(${m}.loc.versions = ${m}.oldVersions, ${m}.creating = ${m}.listHook = null, true)`); }
    });
    // (this browser's folder to the machine: compared here with what was counted, its folders too; a folder there that
    //  isn't the move's stays, and only what the move wrote in it goes)
    const out = async (dir, more) => {
      await ev(`(async () => { const s = ${m}, d = "${dir}", l = s.loc; await ${REG}.mkdir(d); await ${REG}.mkdir(d + "/z"); s.oldVersions = l.versions; l.versions = async ps => ps.map(p => s.files.has(p) ? {path:p, version:String(s.files.get(p).v)} : {path:p, missing:true}); s.oldMkdir = l.mkdir; s.oldCreate = l.create; ${more} return true; })()`);
      await make(dir + "/one", "mine"); await make(dir + "/z/two", "too");
      await rowSoon(dir); await focused(row(dir)); await press(...CUT); await focused(placeRow(M)); await press(...PASTE);
      await said(over);
      return toastText();
    };
    const outOver = () => ev(`(${m}.loc.versions = ${m}.oldVersions, ${m}.loc.mkdir = ${m}.oldMkdir, ${m}.loc.create = ${m}.oldCreate, ${m}.creating = null, true)`);
    for (const action of ["add", "delete"]) await each("SF-empty-" + action, "/empty-" + action, async (dir) => {
      try {
        const t = await out(dir, `${action === "delete" ? `await ${REG}.mkdir(d + "/later");` : ""} l.create = async (p, b) => { if (p === d + "/z/two") await ${REG}.${action === "add" ? "mkdir" : "trash"}(d + "/later"); return s.oldCreate(p, b); };`);
        const there = await settled(["mine", "too", action === "add" ? "folder" : null], dir + "/one", dir + "/z/two", dir + "/later");
        ok("SF-empty-" + action, /^Not moved: later was (added to it|moved or deleted) meanwhile/.test(t) && there && !(await ev(`${m}.dirs.has("${dir}")`)), `an empty folder ${action === "add" ? "added to" : "deleted from"} a folder on its way: the original stays as it is now`, t);
      } finally { await outOver(); }
    });
    await each("SF-mkdir-theirs", "/theirs", async (dir) => {
      try {
        const t = await out(dir, `l.mkdir = async p => { if (p !== d) return s.oldMkdir(p); s.dirs.add(d); return { ...(await s.oldMkdir(p)), existed: true }; }; s.creating = p => { if (p === d + "/z/two") throw new Error("no more room"); };`);
        const now = await ev(`({ dir: ${m}.dirs.has("${dir}"), one: ${m}.text("${dir}/one"), z: ${m}.dirs.has("${dir}/z") })`);
        ok("SF-mkdir-theirs", /^Not moved: no more room/.test(t) && now.dir && now.one === null && !now.z && (await settled(["mine", "too"], dir + "/one", dir + "/z/two")), "a folder somebody else made there at that moment: it stays as the move stops, and what the move wrote goes", [t, now]);
      } finally { await outOver(); }
    });
    // (the copy looked at once more before the original goes)
    await each("SF-copy-gone", "/copy-gone", async (dir) => {
      const t = await goes(dir, 2, 0, CUT, 6000, `{ let n = 0; ${m}.hook = (p) => { if (p === "${dir}/f00000.txt" && ++n === 2) ${m}.did = ${REG}.trash(p); }; ${m}.listHook = async (d, now) => { await ${m}.did; return now(); }; }`);
      await ev(`(${m}.listHook = ${m}.did = null, true)`);
      ok("SF-copy-gone", /^Not moved: f00000\.txt isn't in the copy/.test(t) && (await left(dir)) === 2 && !(await asked()), "a file deleted from the copy before the move is done: the original stays, whole", t);
    });
    await each("SF-link-added", "/link-added", async (dir) => {
      const t = await goes(dir, 2, 0, CUT, 6000, `${m}.hook = (p) => { if (p === "${dir}/f00000.txt") ${m}.links = { "${dir}": 1 }; };`);
      ok("SF-link-added", /^Not moved: a link in link-added was added, changed or deleted meanwhile/.test(t) && (await left(dir)) === 2 && !(await asked()), "a link added to a folder on its way: the original stays, whole", t);
    });
    await each("SF-cancel-late", "/cancel-late", async (dir) => {
      try {
        const t = await goes(dir, 2, 0, CUT, 6000, `{ const s = ${m}, trash = s.loc.trash; s.oldTrash = trash; s.loc.trash = async (p, x) => { await new Promise((r) => setTimeout(r, 950)); const b = document.querySelector(".ft-transfer-cancel:not(:disabled)"); s.last = b ? "pressed" : ""; b?.click(); return trash(p, x); }; }`);
        ok("SF-cancel-late", await ev(`${m}.last`) === "pressed" && /^Cancelled too late: cancel-late was moved to /.test(t) && (await left(dir)) === 0 && (await inHere(dir)) === 2, "Cancel once the original is on its way to the Trash: it's moved, and that's said", [t, await left(dir)]);
      } finally { await ev(`(${m}.loc.trash = ${m}.oldTrash, true)`); }
    });
    // (begun with the place connected: read from it to the end)
    for (const [w, keys, no] of [["copy", COPY, /^Not copied: .*isn't connected/], ["move", CUT, /^Not moved: .*isn't connected/]]) await each(`SF-${w}-live`, `/live-${w}`, async (dir) => {
      const t = await goes(dir, 30, 0, keys, 6000, `${m}.hook = (p) => { if (p.endsWith("/f00003.txt")) ${m}.saved = "an older one"; };`);
      const old = await ev(`(async () => { const l = ${REG}, es = await l.list("${dir}").catch(() => []); for (const e of es) if (new TextDecoder().decode((await l.read(e.path)).bytes) === "an older one") return e.path; return null; })()`);
      ok(`SF-${w}-live`, no.test(t) && old === null && !(await asked()) && (await left(dir)) === 30, `a ${w} whose place disconnects stops, said, and takes nothing from its saved copy`, [t, old]);
    });
    await each("SF-copy-saved", "/saved-copied", async (dir) => {
      const t = await goes(dir, 5, 0, COPY, 6000, `${m}.saved = "an older one";`);
      ok("SF-copy-saved", /^Copied/.test(t) && (await inHere(dir)) === 5, "a copy begun from the saved copy, the place away: whole", t);
    });
    // (a folder is copied by the lists it was counted by)
    await each("SF-copy-counted", "/counted", async (dir) => {
      const t = await goes(dir, 3, 0, COPY, 6000, `${m}.put("${dir}/z/in", "in"); ${m}.hook = (p) => { if (p.startsWith("${dir}/f")) { ${m}.part = "${dir}/z"; ${m}.put("${dir}/z/later", "later"); } };`);
      ok("SF-copy-counted", /^Copied/.test(t) && (await inHere(dir)) === 4 && (await inHere(dir + "/z")) === 1, "a folder in it that can't be listed again once the copy writes: copied as it was counted", [t, await inHere(dir), await inHere(dir + "/z")]);
    });
    await each("SF-move-unsaid-back", "/unsaid-back", async (dir) => {
      try {
        const t = await goes(dir, 2, 0, CUT, 9000, `{ const s = ${m}, l = s.loc; s.oldTrash = l.trash; l.trash = async (p, x) => { const at = (await s.oldTrash(p, x)).path; setTimeout(() => void l.restore(at), 1500); throw Object.assign(new Error("that computer's connection closed"), { code: "offline" }); }; }`);
        ok("SF-move-unsaid-back", /^Not moved: .*is still in Test machine/.test(t) && !/Trash/.test(t) && (await left(dir)) === 2, "no answer to the last step of a move, and the original is in its place: it says so", t);
      } finally { await ev(`(${m}.loc.trash = ${m}.oldTrash, true)`); }
    });
    await each("SF-move-unsaid", "/unsaid", async (dir) => {
      try {
        const t = await goes(dir, 2, 0, CUT, 12_000, `{ const s = ${m}, trash = s.loc.trash; s.oldTrash = trash; s.loc.trash = async (p, x) => { await trash(p, x); throw Object.assign(new Error("that computer didn't answer in time"), { code: "offline" }); }; }`);
        ok("SF-move-unsaid", /^Not moved: .*may be in the Trash/.test(t) && !/still in/.test(t) && (await inHere(dir)) === 2, "no answer to the last step of a move: it says where the original may be", t);
      } finally { await ev(`(${m}.loc.trash = ${m}.oldTrash, true)`); }
    });
    await each("SF-list-cut", "/cut-list", async (dir) => {
      await ev(`(() => { for (let i = 0; i < 12; i++) ${m}.put(${JSON.stringify(dir)} + "/f" + i, "x"); ${m}.cut = 10; ${m}.tell(); return true; })()`);
      await until(`!!${row(dir, M)}`, 15000); await mouse(row(dir, M));
      const note = `[...document.querySelectorAll('#side-files-body .ft-row')].some((r) => /more not shown/.test(r.textContent))`;
      const cut = await soon(note, 5000);
      await ev(`(${m}.cut = 0, ${m}.tell(), true)`);
      const whole = await soon(`!${note}`, 5000);
      ok("SF-list-cut", cut && whole, "a folder's list that isn't whole says so, and one that is doesn't", { cut, whole });
      await mouse(row(dir, M));
    });
    await each("SF-copy-520", "/many-copied", async (dir) => {
      const t = await goes(dir, 520, 500, COPY, 240_000);
      ok("SF-copy-520", (await inHere(dir)) === 520 && (await left(dir)) === 520 && !(await asked()) && /^Copied/.test(t), "a folder of 520 files, whose list is cut at 500, copied to another place: every file is there", [t, await inHere(dir), await left(dir)]);
    });
    await each("SF-move-520", "/many-moved", async (dir) => {
      const t = await goes(dir, 520, 500, CUT, 240_000);
      ok("SF-move-520", (await inHere(dir)) === 520 && (await asked()) === 1 && (await left(dir)) === 0 && /^Moved/.test(t), "…and moved: every file is there before the original goes to the Trash", [t, await inHere(dir), await left(dir)]);
    });
    // (the folder in it that can't be had whole comes last: nothing is written before that's known)
    for (const [w, keys, no] of [["copy", COPY, /^Not copied: .*holds more/], ["move", CUT, /^Not moved: .*holds more/]]) await each(`SF-${w}-part`, `/part-${w}`, async (dir) => {
      const t = await goes(dir, 8, 5, keys, 20_000, `${m}.put(${JSON.stringify(dir + "/deep/x.txt")}, "x"); ${m}.part = ${JSON.stringify(dir + "/deep")};`);
      const here = await ev(`${REG}.versions([${JSON.stringify(dir)}]).then((v) => !("missing" in v[0]))`);
      ok(`SF-${w}-part`, no.test(t) && !here && !(await asked()) && (await left(dir)) === 9, `a folder that can't be listed whole isn't ${w === "copy" ? "copied" : "moved"}: said, and nothing is changed in either place`, [t, here, await left(dir)]);
    });
    for (const [w, keys, did] of [["copy", COPY, "Copied"], ["move", CUT, "Moved"]]) await each(`SF-${w}-links`, `/links-${w}`, async (dir) => {
      const t = await goes(dir, 3, 0, keys, 20_000, `${m}.put(${JSON.stringify(dir + "/deep/x.txt")}, "x"); ${m}.links = { ${JSON.stringify(dir)}: 1, ${JSON.stringify(dir + "/deep")}: 1 };`);
      ok(`SF-${w}-links`, t.startsWith(`${did} ${dir.slice(1)} to This browser; without 2 links that can't be followed`) && (await inHere(dir)) === 4, `a folder with links that can't be followed, ${w === "copy" ? "copied" : "moved"}: how many aren't in the ${w} is said`, [t, await inHere(dir)]);
    });
    await each("SF-move-late", "/late", async (dir) => {
      // (added, and one written, while the files are read a second time: after the list that check began with)
      const t = await goes(dir, 6, 0, CUT, 20_000, `{ let reads = 0; ${m}.hook = () => { if (++reads === 12) { ${m}.hook = null; ${m}.put(${JSON.stringify(dir + "/late.txt")}, "late"); } }; }`);
      ok("SF-move-late", /^Not moved: .*late\.txt was added/.test(t) && !(await asked()) && (await left(dir)) === 7 && (await mText(dir + "/late.txt")) === "late", "a file added just before the original would go: the folder stays, whole, said", [t, await left(dir)]);
    });
    await each("SF-move-written", "/written", async (dir) => {
      const t = await goes(dir, 6, 0, CUT, 20_000, `{ let reads = 0; ${m}.hook = () => { if (++reads === 12) { ${m}.hook = null; ${m}.put(${JSON.stringify(dir + "/f00000.txt")}, "written since"); } }; }`);
      ok("SF-move-written", /^Not moved: .*f00000\.txt was changed/.test(t) && !(await asked()) && (await mText(dir + "/f00000.txt")) === "written since", "…and a file written then: the same", [t, await left(dir)]);
    });
  }

  await part("SF-copy-same", async () => {
    await make("/cc.txt", "first");
    await rowSoon("/cc.txt");
    await focused(row("/cc.txt")); await press(...COPY);
    await ev(`${REG}.trash('/cc.txt').then(() => ${REG}.create('/cc.txt', new TextEncoder().encode('second'))).then(() => true)`);
    await focused(placeRow()); await press(...PASTE);
    const told = await said("/^cc\\.txt: it isn't there any more\\. Nothing was done/");
    ok("SF-copy-same", told && !(await there("/cc (copy).txt")), "a file replaced between Copy and Paste: not copied, said", await toastText());
  });
  await part("SF-copy-folder", async () => {
    await make("/cf/in/deep.txt", "deep"); await make("/cf/top.txt", "top");
    await rowSoon("/cf");
    await focused(row("/cf")); await press(...COPY); await focused(placeRow()); await press(...PASTE);
    ok("SF-copy-folder", await settled(["deep", "top", "top"], "/cf (copy)/in/deep.txt", "/cf (copy)/top.txt", "/cf/top.txt"), "a folder copied within a place: all of it, the original kept", await toastText());
  });
  await part("SF-paste-twice", async () => {
    await ev(`(${m}.put('/t1.txt', '1'), ${m}.put('/t2.txt', '2'), ${m}.tell(), true)`);
    await rowSoon("/t2.txt", M);
    await focused(row("/t1.txt", M)); await key("ArrowUp", { vk: 38 }); await key("ArrowDown", { vk: 40 }); await ctrlClick(row("/t2.txt", M));
    // (the second file is read only once the second Paste was answered, however slow this machine is)
    await press(...CUT);
    await ev(`(${m}.held = { path: '/t2.txt', asked: false }, ${m}.held.till = new Promise((r) => (${m}.held.go = r)), true)`);
    await focused(placeRow()); await press(...PASTE);
    await soon(`${m}.held.asked`, 8000);
    await focused(placeRow()); await press(...PASTE);
    const still = await said("/Still moving/");
    await ev(`(${m}.held.go(), ${m}.held = null, true)`);
    const moved = await said("/^Moved 2 files/", 8000);
    ok("SF-paste-twice", still && moved && (await pasteAfter("/Nothing to paste/")) && (await settled(["1", "2"], "/t1.txt", "/t2.txt")), "Paste again while what was cut is still moving: said; moved once, and nothing left to paste after", await toastText());
  });
  await part("SF-move-rest", async () => {
    await ev(`(${m}.put('/w1.txt', '1'), ${m}.put('/w2.txt', '2'), ${m}.trashFails = '/w2.txt', ${m}.tell(), true)`);
    await rowSoon("/w2.txt", M);
    await focused(row("/w1.txt", M)); await key("ArrowUp", { vk: 38 }); await key("ArrowDown", { vk: 40 }); await ctrlClick(row("/w2.txt", M));
    await press(...CUT); await focused(placeRow()); await press(...PASTE);
    const told = await said("/Not moved.*1 of 2 were moved/");
    await ev(`(${m}.trashFails = null, document.querySelector('#toast').hidden = true, true)`);
    ok("SF-move-rest", told && (await pasteAfter("/^Moved w2\\.txt to This browser/")) && !(await ev(`${m}.files.has('/w1.txt') || ${m}.files.has('/w2.txt')`)), "one of two moved: said, and Paste again takes the one that's left", await toastText());
  });

  // ---- every file opens: one no editor takes, shown beside the chat as it is
  await part("SF-preview", async () => {
    await make("/table.csv", "n,value\n1,0.5\n");
    await rowSoon("/table.csv");
    await click(row("/table.csv"));
    ok("SF-preview", await soon(`/table\\.csv/.test(document.querySelector('#artifacts .tab-wrap.on')?.textContent ?? "") && /0\\.5/.test(document.querySelector('#artifacts').innerText)`), "a table opens beside the chat, with its rows", await toastText());
  });

  // ---- a copy is of the same kind, by its name
  await part("SF-copy-kind", async () => {
    await ev(`${REG}.create('/Plan.board.json', new TextEncoder().encode(JSON.stringify({ format: 'sagebrush-board', version: 1, title: 'Plan', nodes: [], edges: [] }))).then(() => true)`);
    await rowSoon("/Plan.board.json");
    await focused(row("/Plan.board.json")); await press(...COPY); await press(...PASTE);
    ok("SF-copy-kind", (await soon(`${REG}.versions(['/Plan (copy).board.json']).then((v) => !('missing' in v[0]))`)) && !(await names()).some((p) => /Plan\.board \(/.test(p)), "a whiteboard's copy: Plan (copy).board.json, a whiteboard", (await names()).filter((p) => /Plan/.test(p)));
  });

  // ---- a whiteboard is drawn on at any place: made there, and moved there with nothing to say about it
  await part("SF-board-there", async () => {
    const items = async (at) => { await ev(`(${placeRow(at)}.querySelector('.ft-plus').click(), true)`); const v = await ev(`({ items: [...document.querySelectorAll('.ft-menu button')].map((b) => b.firstElementChild.textContent), title: ${placeRow(at)}.querySelector('.ft-plus').title })`); await ev(`(document.querySelector('.ft-menu')?.remove(), true)`); return v; };
    const there = await items(M), here = await items("browser");
    ok("SF-board-there-menu", [there, here].every((x) => x.items.includes("New whiteboard") && /whiteboard/.test(x.title)), "New whiteboard on a host as in this browser", { there, here });
    await ev(`${REG}.create('/Sketch.board.json', new TextEncoder().encode(JSON.stringify({ format: 'sagebrush-board', version: 1, title: 'Sketch', nodes: [], edges: [] }))).then(() => true)`);
    await rowSoon("/Sketch.board.json");
    await focused(row("/Sketch.board.json")); await press(...CUT); await focused(placeRow(M)); await press(...PASTE);
    ok("SF-board-there-moved", await soon(`/^Moved Sketch\\.board\\.json to (?!.*whiteboard)/.test(document.querySelector('#toast:not([hidden])')?.textContent ?? "")`), "a whiteboard moved there: said as any file is", await toastText());
  });

  // ---- New with a name that's taken: said, and asked again; the next name is made
  await part("SF-new-taken", async () => {
    await make("/taken.txt", "mine");
    await rowSoon("/taken.txt");
    await ev(`(${placeRow()}.querySelector('.ft-plus').click(), true)`);
    await pick("New file…");
    await typeOnly("taken.txt"); await key("Enter", { vk: 13 });
    const told = await said("/already there/");
    await sleep(200);
    const again = await ev(`document.querySelector('#side-files-body input.ft-input')?.value ?? null`);
    await typeOnly("free.txt").catch(notYet); await key("Enter", { vk: 13 });
    ok("SF-new-taken", told && again === "taken.txt" && (await settled(["mine", ""], "/taken.txt", "/free.txt")), "New with a name that's taken: said, the name asked for again, and the next one made", [again, await state("/taken.txt", "/free.txt")]);
  });

  await part("SF-new-left", async () => {
    await make("/left.txt", "mine");
    await rowSoon("/left.txt");
    await ev(`(${placeRow()}.querySelector('.ft-plus').click(), true)`);
    await pick("New file…");
    await typeOnly("left.txt");
    await ev(`(document.querySelector('#side-files-body input.ft-input').blur(), true)`);
    const told = await said("/already there/");
    await sleep(300);
    ok("SF-new-left", told && !(await ev(`!!document.querySelector('#side-files-body input.ft-input')`)) && (await settled(["mine"], "/left.txt")), "…left by a click elsewhere: said, and not asked again");
  });
  await part("SF-kind", async () => {
    await make("/kind.txt", "text");
    await rowSoon("/kind.txt");
    await focused(row("/kind.txt")); await press("F2", { vk: 113 });
    await typeOnly("kind.ipynb"); await key("Enter", { vk: 13 });
    ok("SF-kind", (await said("/Not renamed.*notebook/")) && (await settled(["text", null], "/kind.txt", "/kind.ipynb")), "a text file named as a notebook: not renamed, why said", await toastText());
  });

  // ---- the listing shown is the newest asked for, of the place that's there now
  await part("SF-listing-order", async () => {
    // (the first listing answers last, with what was there when it was asked)
    await ev(`(() => { let first = true; ${m}.listHook = async (d, now) => { const es = now(); if (d === '/' && first) { first = false; await new Promise((r) => setTimeout(r, 1500)); window.__late = true; } return es; }; ${m}.tell(); return true; })()`);
    await sleep(500);
    await ev(`(${m}.put('/newest.txt', 'n'), ${m}.tell(), true)`);
    const came = await soon(`!!${row("/newest.txt", M)}`, 5000);
    await until(`window.__late === true`, 5000);
    await sleep(300);
    ok("SF-listing-order", came && (await ev(`!!${row("/newest.txt", M)}`)), "an older listing that answers late doesn't replace a newer one");
    await ev(`(${m}.listHook = null, true)`);
  });
  await part("SF-listing-place", async () => {
    await machine("machine:two", { "/old-a.txt": "a" });
    await rowSoon("/old-a.txt", "machine:two");
    // (a listing of the first on its way while another place is registered under its key)
    await ev(`(() => { const S = window.__m["machine:two"]; S.listHook = async (d, now) => { const es = now(); await new Promise((r) => setTimeout(r, 1200)); window.__late2 = true; return es; }; S.tell(); return true; })()`);
    await sleep(400);
    await machine("machine:two", { "/new-b.txt": "b" });
    const came = await soon(`!!${row("/new-b.txt", "machine:two")}`, 5000);
    await soon(`window.__late2 === true`, 5000);
    await sleep(300);
    ok("SF-listing-place", came && JSON.stringify(await names("machine:two")) === JSON.stringify(["/new-b.txt"]), "a place registered anew under the same key: its own files, none of the other's", await names("machine:two"));
    await ev(`(() => { const R = globalThis[Symbol.for("sagebrush.file-locations.v1")]; R.registered.delete("machine:two"); for (const f of [...R.watchers]) f(); return true; })()`);
  });

  // ---- an upload: counted only when it's there; Cancel; a folder whole or not at all
  await part("SF-upload-taken", async () => {
    // (the name is taken between the tree's look and its write)
    await ev(`(${m}.creating = (p) => { if (p === '/up.txt') { ${m}.creating = null; ${m}.put('/up.txt', 'theirs'); } }, true)`);
    await dropFiles(placeRow(M), [["up.txt", "mine"]]);
    await said("/Uploaded|Not uploaded|Stopped/");
    const t = await toastText();
    ok("SF-upload-taken", /Uploaded 1 file/.test(t) && (await mText("/up.txt")) === "theirs" && (await mText("/up (copy).txt")) === "mine", "an upload whose name is taken at that moment: beside it, under a free name, nothing written over", [t, await mText("/up.txt"), await mText("/up (copy).txt")]);
  });
  await part("SF-upload-odd", async () => {
    await ev(`(() => {
      const file = (n, t) => ({ isFile: true, isDirectory: false, name: n, file: (ok) => ok(new File([t], n)) });
      let left = [file('Icon\\r', 'odd'), file('p.txt', 'p')];
      const dir = { isFile: false, isDirectory: true, name: 'Photos', createReader: () => ({ readEntries: (ok) => { ok(left); left = []; } }) };
      const e = new Event('drop', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'dataTransfer', { value: { types: ['Files'], files: [new File([], 'd')], items: [{ kind: 'file', webkitGetAsEntry: () => dir }], getData: () => '' } });
      ${placeRow(M)}.dispatchEvent(e);
      return true;
    })()`);
    const told = await said("/Uploaded 1 file.*Icon/");
    ok("SF-upload-odd", told && (await mText("/Photos/p.txt")) === "p" && (await mText("/Photos")) === null, "a dropped folder with a name that can't be used: that file left out, said, the rest uploaded", [await toastText(), await mText("/Photos/p.txt"), await mText("/Photos")]);
  });
  await part("SF-upload-alike", async () => {
    // (the workspace refuses a name that only looks the same as one there)
    await make("/r\u00e9sum\u00e9.txt", "one");
    await dropFiles(placeRow(), [["re\u0301sume\u0301.txt", "two"], ["after.txt", "after"]]);
    const alike = () => ev(`${REG}.list('/').then((es) => Promise.all(es.filter((e) => /sum/.test(e.path)).map((e) => ${REG}.read(e.path).then((r) => new TextDecoder().decode(r.bytes))))).then((xs) => xs.sort())`);
    ok("SF-upload-alike", (await said("/Uploaded 2 files/")) && (await settled(["after"], "/after.txt")) && JSON.stringify(await alike()) === '["one","two"]', "a name that looks the same as one there: beside it, and the files after it uploaded too", await toastText());
  });
  await part("SF-drag-undo", async () => {
    // (dragged into a folder: one press puts it back; not where something else has its name since)
    await make("/drag.txt", "mine"); await ev(`${REG}["mk" + "dir"]('/into').then(() => true)`);
    await rowSoon("/drag.txt"); await rowSoon("/into");
    const drag = () => ev(`(() => { const a = ${row("/drag.txt")}, b = ${row("/into")}, dt = new DataTransfer(); a.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt })); for (const t of ['dragenter', 'dragover', 'drop']) b.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt })); a.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt })); return true; })()`);
    await drag(); await said("/Moved drag\\.txt to into/");
    const there = await settled([null, "mine"], "/drag.txt", "/into/drag.txt");
    await undo();
    ok("SF-drag-undo", there && (await said("/Moved drag\\.txt back/")) && (await settled(["mine", null], "/drag.txt", "/into/drag.txt")) && !!(await rowSoon("/drag.txt").then(() => true, notYet)), "a file dragged into a folder: Undo puts it back", [await toastText(), await state("/drag.txt", "/into/drag.txt")]);
    await drag(); await said("/Moved drag\\.txt to into/");
    await make("/drag.txt", "another"); await undo();
    ok("SF-drag-undo-taken", (await said("/Not undone: drag\\.txt is there again/")) && (await settled(["another", "mine"], "/drag.txt", "/into/drag.txt")), "…another file at its name since: said, both left", [await toastText(), await state("/drag.txt", "/into/drag.txt")]);
  });
  await part("SF-move-mixed", async () => {
    // (a file and a folder cut together: both said, and one Undo for both)
    await make("/mixed.txt", "mixed"); await ev(`(async () => { for (const d of ['/mixed', '/mixed-to']) await ${REG}["mk" + "dir"](d); return true; })()`); await make("/mixed/in.txt", "in");
    for (const p of ["/mixed.txt", "/mixed", "/mixed-to"]) await rowSoon(p);
    await click(row("/mixed")); await ctrlClick(row("/mixed.txt"));
    await press(...CUT); await focused(row("/mixed-to")); await press(...PASTE);
    const told = await said("/Moved 1 file and 1 folder to mixed-to/"), paths = ["/mixed.txt", "/mixed/in.txt", "/mixed-to/mixed.txt", "/mixed-to/mixed/in.txt"], words = await toastText();
    const there = await settled([null, null, "mixed", "in"], ...paths).catch(notYet), has = await ev(`!!${UNDO}`);
    if (has) await undo();
    ok("SF-move-mixed", told && there && has && (await settled(["mixed", "in", null, null], ...paths).catch(notYet)), "a file and a folder moved together: both said, and Undo puts both back", [words, there, has, await toastText()]);
  });
  await far("SF-undo-shown", ["/qmove.txt", "/qinto/x.txt"], {}, async () => {
    // (Undo before the machine has listed the folder without the file: what came back is shown at once)
    await ev(`(() => { const S = ${m}; let held = false; S.waits = true; S.listHook = async (d, now) => { if (d === "/" && !held && S.calls.some(([w, a]) => w === "rename" && a === "/qmove.txt")) { held = true; while (S.waits) await new Promise((r) => setTimeout(r, 30)); } return now(); }; return true; })()`);
    await focused(row("/qmove.txt", M)); await press(...CUT); await focused(row("/qinto", M)); await press(...PASTE);
    await said("/Moved qmove\\.txt to qinto/"); await until(`!${row("/qmove.txt", M)}`, 5000);
    await undo(); await said("/Moved qmove\\.txt back/"); await ev(`(${m}.waits = false, true)`);
    ok("SF-undo-shown", await soon(`!!${row("/qmove.txt", M)}`, 3000), "a move undone: the file is shown where it was, at once", await ev(`[...document.querySelectorAll('#side-files-body .ft-row')].map((r) => r.dataset.path).filter((p) => /q/.test(p))`));
  });
  await part("SF-drag-lost", async () => {
    // (a drag whose dragend never came, then files from the desktop dropped)
    await make("/lost.txt", "lost"); await ev(`${REG}["mk" + "dir"]('/target').then(() => true)`);
    await rowSoon("/lost.txt"); await rowSoon("/target");
    await ev(`(${row("/lost.txt")}.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() })), true)`);
    await dropFiles(row("/target"), [["desk.txt", "desk"]]);
    ok("SF-drag-lost", !(await ev(`!!document.querySelector('#side-files-body .dragging')`)) && await settled(["lost", null, "desk"], "/lost.txt", "/target/lost.txt", "/target/desk.txt"), "files from the desktop after a drag that never ended: uploaded, and nothing else moved", await state("/lost.txt", "/target/lost.txt", "/target/desk.txt"));
  });
  await part("SF-cancel", async () => {
    await ev(`(${m}.slowRead = 900, true)`);
    await ev(`Promise.all(['/one.txt', '/two.txt', '/three.txt'].map((p) => ${REG}.trash(p).catch(() => {}))).then(() => true)`);
    await sleep(500);
    await focused(row("/one.txt", M)); await key("ArrowUp", { vk: 38 }); await key("ArrowDown", { vk: 40 });
    await ctrlClick(row("/two.txt", M)); await ctrlClick(row("/three.txt", M));
    await press(...COPY); await focused(placeRow()); await press(...PASTE);
    await until(`!!document.querySelector('.ft-transfer-cancel')`, 5000);
    await click(`document.querySelector('.ft-transfer-cancel')`);
    const told = await said("/Cancelled/", 8000);
    await ev(`(${m}.slowRead = 0, true)`);
    const got = JSON.parse(await state("/one.txt", "/two.txt", "/three.txt")).filter((x) => x !== null).length;
    ok("SF-cancel", told && got <= 1, "Cancel while several files are copied: stopped after the one it's on, said", [await toastText(), got]);
  });
  /** A folder dropped from the desktop, of `n` empty files. */
  const dropFolder = (sel, name, n) => ev(`(() => {
    const file = (i) => ({ isFile: true, isDirectory: false, name: 'f' + i + '.txt', file: (ok) => ok(new File(['x'], 'f' + i + '.txt')) });
    let at = 0;
    const dir = { isFile: false, isDirectory: true, name: ${JSON.stringify(name)}, createReader: () => ({ readEntries: (ok) => { const out = []; while (out.length < 100 && at < ${n}) out.push(file(at++)); ok(out); } }) };
    const e = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'dataTransfer', { value: { types: ['Files'], files: [new File([], 'd')], items: [{ kind: 'file', webkitGetAsEntry: () => dir }], getData: () => '' } });
    ${sel}.dispatchEvent(e);
    return true;
  })()`);
  await part("SF-drop-folder", async () => {
    await dropFolder(placeRow(M), "big", 2100);
    await said("/Uploaded|Not uploaded|Nothing/", 40000);
    const n = await ev(`[...${m}.files.keys()].filter((p) => p.startsWith('/big/')).length`);
    ok("SF-drop-folder", n === 2100 && /Uploaded 2,100 files/.test(await toastText()), "a folder of 2,100 files from the desktop: every one uploaded", [n, await toastText()]);
  });
  await part("SF-drop-too-many", async () => {
    await dropFolder(placeRow(M), "huge", 20_001);
    const told = await said("/Nothing uploaded: more than 20,000 files/", 30000);
    ok("SF-drop-too-many", told && !(await ev(`[...${m}.files.keys(), ...${m}.dirs].some((p) => p.startsWith('/huge'))`)), "more than 20,000: nothing uploaded, said", await toastText());
  });

  // ---- a Paste that can't be: nothing left of it in the tree
  await part("SF-paste-away", async () => {
    await focused(row("/two.txt", M)); await press(...COPY);
    await ev(`(${m}.on = false, ${m}.tell(), true)`);
    await make("/into.txt", "x"); await rowSoon("/into.txt");
    const before = (await names()).length;
    await focused(placeRow()); await press(...PASTE);
    const told = await said("/offline/");
    await sleep(300);
    ok("SF-paste-away", told && !(await ev(`!!document.querySelector('#side-files-body .ft-row.pending')`)) && (await names()).length === before, "Paste from a place that's offline: said, no row left", await names());
    await ev(`(${m}.on = true, ${m}.tell(), true)`);
    await rowSoon("/two.txt", M);
  });

  // ---- a place back after being offline: Refresh finds it, and what's all here opens meanwhile
  await part("SF-back", async () => {
    // (as a location does that learns it's back only from a call that works)
    await ev(`(${m}.on = false, ${m}.listHook = async (d, now) => { if (!${m}.back) throw new Error('offline'); if (!${m}.on) { ${m}.on = true; ${m}.tell(); } return now(); }, ${m}.tell(), true)`);
    await until(`${placeRow(M)}.classList.contains('off')`, 5000);
    await ev(`(${m}.back = true, true)`);
    await rightClick(placeRow(M));
    await until(`!!document.querySelector('.ft-menu')`, 5000);
    await pick("Refresh");
    ok("SF-back", await soon(`!${placeRow(M)}.classList.contains('off') && !!${row("/two.txt", M)}`), "Refresh on an offline place that's reachable again: back, its files listed");
    await ev(`(${m}.listHook = null, ${m}.on = true, ${m}.tell(), true)`);
  });

  // ---- a place that becomes read only: its folders' "+" goes at once, and back
  await part("SF-read-only", async () => {
    await ev(`(${m}.put('/ro/x.txt', 'x'), ${m}.tell(), true)`);
    await until(`!!${row("/ro", M)}?.querySelector('.ft-plus')`, 10000);
    await ev(`(${m}.rw = false, ${m}.tell(), true)`);
    const gone = await soon(`!${row("/ro", M)}.querySelector('.ft-plus') && !${placeRow(M)}.querySelector('.ft-plus')`, 4000);
    await ev(`(${m}.rw = true, ${m}.tell(), true)`);
    ok("SF-read-only", gone && (await soon(`!!${row("/ro", M)}.querySelector('.ft-plus')`, 4000)), "a place that turns read only: no + on it or its folders, and back when it can be changed");
  });

  // ---- Delete is about what's selected: all of it, or nothing
  {
    const f = (d, i) => `${d}/f${String(i).padStart(4, "0")}.txt`, many = (d, n) => Array.from({ length: n }, (_, i) => f(d, i));
    const taken = () => ev(`${m}.calls.filter(([w]) => w === "trash").map(([, p]) => p).sort()`);
    const scroller = `(() => { let e = document.querySelector('#side-files-body .ft-row'); while (e && !(/auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight)) e = e.parentElement; return e; })()`;
    /** Files `a` to `b` of the open folder `d` selected: a click, and a click with Shift. */
    const range = async (d, a, b) => {
      await mouse(row(d, M)); await rowSoon(f(d, a), M); await mouse(row(f(d, a), M));
      for (let t = 0; t < 40 && !(await ev(`!!${row(f(d, b), M)}`)); t++) { await ev(`(${scroller}.scrollTop = ${b - 5} * document.querySelector('#side-files-body .ft-row[data-path^="${d}/f"]').offsetHeight, true)`); await sleep(150); }
      await mouse(row(f(d, b), M), 8); await soon(`${row(f(d, b), M)}?.classList.contains("sel")`);
      await ev(`(${m}.calls.length = 0, true)`);
    };
    await far("SF-end-gone", many("/qend", 40), {}, async () => {
      await range("/qend", 10, 20);
      await ev(`(${m}.files.delete("${f("/qend", 20)}"), ${m}.tell(), true)`); await soon(`!${row(f("/qend", 20), M)}`); await sleep(200);
      await press(...DEL); await sleep(400);
      const none = await taken(), t = await toastText(), still = (await marked()).split(",").length;
      ok("SF-part-gone", !none.length && still === 10 && /^1 of the 11 selected isn't there any more\. Nothing was done: the other 10 are still selected/.test(t), "one of the files selected isn't there any more: a press says so, and takes nothing", { none, still, t });
      await press(...DEL); await soon(`${m}.calls.length >= 10`, 3000); await sleep(200);
      const l = await taken();
      ok("SF-part-left", l.join() === many("/qend", 20).slice(10).join(), "…and the next press takes the others, still shown selected", l);
    });
    for (const [what, start] of [["cut", () => press(...CUT)], ["copy", () => press(...COPY)], ["menu", async () => { await rightClick(row(f("/qtake-menu", 12), M)); await pick("Delete"); }]]) await far(`SF-part-gone-${what}`, many(`/qtake-${what}`, 40), {}, async () => {
      await range(`/qtake-${what}`, 10, 20);
      await ev(`(${m}.files.delete(${JSON.stringify(f(`/qtake-${what}`, 15))}), ${m}.tell(), true)`); await soon(`!${row(f(`/qtake-${what}`, 15), M)}`); await sleep(200);
      await start(); await sleep(300);
      const t = await toastText(), l = await taken(), cut = await ev(`document.querySelectorAll('#side-files-body .ft-row.cut').length`);
      ok(`SF-part-gone-${what}`, !l.length && !cut && /^1 of the 11 selected isn't there any more/.test(t), "…the same for Cut, Copy and the menu", { t, l, cut });
    });
    await far("SF-menu-open", many("/qmenu", 20), {}, async () => {
      await range("/qmenu", 3, 6);
      await rightClick(row(f("/qmenu", 4), M));
      await ev(`(${m}.files.delete("${f("/qmenu", 5)}"), ${m}.tell(), true)`); await soon(`!${row(f("/qmenu", 5), M)}`); await sleep(200);
      await pick("Delete"); await sleep(400);
      const l = await taken(), t = await toastText();
      ok("SF-menu-open", !l.length && /^1 of the 4 selected isn't there any more/.test(t), "…and for one gone while the menu is open", { l, t });
    });
    await far("SF-menu-replaced", many("/qswap", 20), {}, async () => {
      await range("/qswap", 3, 6);
      await rightClick(row(f("/qswap", 4), M));
      await ev(`(${m}.put("${f("/qswap", 5)}", "another"), ${m}.tell(), true)`); await sleep(500);
      await pick("Cut"); await sleep(300);
      const t = await toastText(), cut = await ev(`document.querySelectorAll('#side-files-body .ft-row.cut').length`);
      ok("SF-menu-replaced", !cut && /^1 of the 4 selected isn't there any more/.test(t), "…and for another file at one's path since the menu opened", { t, cut });
    });
    // (what's selected is the files, as they were then: another at one's path isn't it; one that's only written to is)
    for (const [id, noIds, change, takes] of [
      ["SF-replaced", false, (p) => `${m}.put("${p}", "another")`, false],
      ["SF-written", false, (p) => `(${m}.files.get("${p}").b = new TextEncoder().encode("more"), ${m}.files.get("${p}").v += 1000)`, true],
      ["SF-replaced-kind", true, (p) => `(${m}.files.delete("${p}"), ${m}.dirs.add("${p}"))`, false],
      ["SF-written-no-ids", true, (p) => `${m}.put("${p}", "more")`, true],
    ]) await far(id, many(`/q${id}`, 12), { noIds }, async () => {
      const d = `/q${id}`;
      await range(d, 3, 6);
      await ev(`(${change(f(d, 5))}, ${m}.tell(), true)`); await sleep(700);
      const still = (await marked()).split(",").length;
      await press(...DEL); await sleep(600);
      const l = await taken(), t = await toastText();
      ok(id, takes ? still === 4 && l.length === 4 : still === 3 && !l.length && /^1 of the 4 selected isn't there any more/.test(t), takes ? `a selected file that's written to stays selected${noIds ? ", where the place gives files no ids too" : ""}` : `${noIds ? "a folder" : "another file"} at the path of one selected: said, and Delete takes nothing`, { still, l, t });
    });
    for (const [id, keys] of [["SF-replaced-cut", CUT], ["SF-replaced-copy", COPY]]) await far(id, many(`/q${id}`, 6), {}, async () => {
      const d = `/q${id}`;
      await range(d, 2, 3);
      await ev(`(${m}.put("${f(d, 3)}", "another"), ${m}.tell(), true)`); await sleep(700);
      await press(...keys); await sleep(300);
      const t = await toastText();
      ok(id, /^1 of the 2 selected isn't there any more/.test(t), "…the same for " + (keys === CUT ? "Cut" : "Copy"), t);
    });
    // (replaced, and the list not told yet: asked of its place before any of them is touched)
    for (const [id, start] of [["SF-unseen", () => press(...DEL)], ["SF-unseen-menu", async (d) => { await rightClick(row(f(d, 4), M)); await pick("Delete"); }]]) await far(id, many(`/q${id}`, 12), {}, async () => {
      const d = `/q${id}`;
      await range(d, 3, 6);
      await ev(`(${m}.put("${f(d, 6)}", "another"), true)`);
      await start(d); await sleep(700);
      const l = await taken(), t = await toastText(), still = (await marked()).split(",").length, cut = await ev(`document.querySelectorAll('#side-files-body .ft-row.cut').length`);
      ok(id, !l.length && !cut && still === 3 && /^1 of the 4 selected isn't there any more/.test(t), "one replaced before the list says so: said, and none of them is touched", { l, t, still, cut });
      if (id !== "SF-unseen") return;
      await press(...DEL); await soon(`${m}.calls.filter(([w]) => w === "trash").length >= 3`, 3000); await sleep(200);
      ok("SF-unseen-then", (await taken()).join() === [3, 4, 5].map((i) => f(d, i)).join(), "…and the next press takes the others", [await taken(), await toastText()]);
    });
    const done = () => ev(`${m}.calls.filter(([w]) => w !== "folder").map((c) => c.join(" "))`);
    /** another file put at a path; `told`: and the list says so */
    const another = async (p, told) => { await ev(`(${m}.put(${JSON.stringify(p)}, "another"), ${told ? `${m}.tell()` : "0"}, true)`); if (told) await sleep(600); };
    /** the place's answers about `p` wait till its `go()` is called */
    const slowly = (p) => ev(`(${m}.go = null, ${m}.stillHook = (x) => x === ${JSON.stringify(p)} ? new Promise((r) => (${m}.go = r)) : null, true)`);
    // (Cut and Copy take what's shown, at once; the paste asks about all of it before any of it goes)
    for (const [id, keys, word] of [["SF-paste-cut", CUT, "rename"], ["SF-paste-copy", COPY, "create"]]) await far(id, [...many(`/q${id}`, 8), "/qto/x.txt"], {}, async () => {
      const d = `/q${id}`;
      await range(d, 3, 6); await another(f(d, 6)); await press(...keys); await sleep(200);
      await mouse(row("/qto", M)); await press(...PASTE); await sleep(700);
      const l = await done(), t = await toastText();
      ok(id, !l.length && /^f0006\.txt: it isn't there any more\. Nothing was done/.test(t), "one of the files another one by the time of the paste: said, and none of them goes", { l, t });
      await focused(row("/qto", M)); await press(...PASTE); await soon(`${m}.files.has("/qto/f0005.txt")`, 4000); await sleep(300);
      const to = await ev(`[...${m}.files.keys()].filter((p) => p.startsWith("/qto/f")).sort().join()`);
      ok(`${id}-then`, to === [3, 4, 5].map((i) => f("/qto", i)).join(), "…and the next paste is of the others", { to, l: await done(), word });
    });
    await far("SF-copy-after-cut", ["/qa.txt", "/qb.txt", "/qto/x.txt"], {}, async () => {
      await ev(`(${m}.calls.length = 0, true)`);
      await mouse(row("/qa.txt", M)); await press(...CUT); await mouse(row("/qb.txt", M)); await another("/qb.txt"); await press(...COPY); await sleep(500);
      await mouse(row("/qto", M)); await press(...PASTE); await sleep(700);
      const l = await done(), here = await mText("/qa.txt");
      ok("SF-copy-after-cut", !l.length && here !== null, "a Cut, then a Copy of a file that's another by now: Paste does nothing, and what was cut before stays", { l, here, t: await toastText() });
    });
    for (const copy of [false, true]) await far(`SF-drag-${copy ? "copy" : "move"}`, [...many(`/qdrag${+copy}`, 8), "/qto/x.txt"], {}, async () => {
      const d = `/qdrag${+copy}`;
      await range(d, 3, 4);
      await ev(`(() => { const dt = (window.__dt = new DataTransfer()); ${row(f(d, 3), M)}.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: dt })); return true; })()`);
      await another(f(d, 4));
      await ev(`(() => { const b = ${row("/qto", M)}; for (const t of ["dragenter", "dragover", "drop"]) b.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: window.__dt, ctrlKey: ${copy} })); ${row(f(d, 3), M)}.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: window.__dt })); return true; })()`); await sleep(800);
      const l = await done(), t = await toastText();
      ok(`SF-drag-${copy ? "copy" : "move"}`, !l.length && /^f0004\.txt: it isn't there any more\. Nothing was done/.test(t), `two files dragged${copy ? " with Ctrl" : ""}, one of them another by the drop: said, and neither goes`, { l, t });
    });
    // (an answer that comes late changes nothing that was selected since)
    await far("SF-late-delete", many("/qlate", 8), {}, async () => {
      await range("/qlate", 1, 1); await slowly(f("/qlate", 1));
      await press(...DEL); await soon(`!!${m}.go`);
      await mouse(row(f("/qlate", 4), M)); await mouse(row(f("/qlate", 5), M), 8);
      await ev(`(${m}.go(), ${m}.stillHook = null, true)`); await soon(`${m}.calls.length === 1`, 3000); await sleep(400);
      const on = await marked(); await press(...DEL); await soon(`${m}.calls.length >= 3`, 3000); await sleep(200);
      const l = await taken();
      ok("SF-late-delete", on === [4, 5].map((i) => f("/qlate", i)).join() && l.join() === [1, 4, 5].map((i) => f("/qlate", i)).join(), "a Delete whose place answers late, two others selected meanwhile: they stay selected, and the next Delete takes both", { on, l });
    });
    /** the place's first answer about `p` waits till its `go()`, its later ones don't */
    const firstSlowly = (p) => ev(`(${m}.go = null, ${m}.stillHook = (x) => x === ${JSON.stringify(p)} && !${m}.go ? new Promise((r) => (${m}.go = r)) : null, true)`);
    await far("SF-delete-overlap", many("/qover", 6), {}, async () => {
      await range("/qover", 1, 1); await firstSlowly(f("/qover", 1));
      await press(...DEL); await soon(`!!${m}.go`);
      await mouse(row(f("/qover", 4), M), 2); await another(f("/qover", 1));
      await press(...DEL); await sleep(500); const l1 = await taken();
      await ev(`(${m}.go(), true)`); await sleep(500);
      const l = await taken();
      ok("SF-delete-overlap", !l1.length && !l.length, "a Delete of two while the Delete of one of them is still asked about, that one another file by now: neither goes", { l1, l, t: await toastText() });
    });
    for (const [id, early] of [["SF-late-anew", false], ["SF-late-anew-gone", true]]) await far(id, many(`/q${id}`, 8), {}, async () => {
      const d = `/q${id}`;
      await range(d, 1, 1); await firstSlowly(f(d, 1));
      await press(...DEL); await soon(`!!${m}.go`);
      await another(f(d, 1), true); await mouse(row(f(d, 4), M)); await mouse(row(f(d, 1), M), 2);
      const on = await marked();
      if (early) await another(f(d, 1), true);
      await ev(`(${m}.go(), true)`); await sleep(500);
      if (!early) await another(f(d, 1), true);
      await press(...DEL); await sleep(600);
      const l = await taken(), t = await toastText();
      ok(id, on === [1, 4].map((i) => f(d, i)).join() && !l.length && /^1 of the 2 selected isn't there any more/.test(t), `the new file at a path a Delete still asks about is selected with another, and is then replaced too (${early ? "before" : "after"} the answer): the next Delete says so, and takes neither`, { on, l, t });
    });
    await far("SF-late-copy", many("/qcopy", 8), {}, async () => {
      await range("/qcopy", 1, 1); await slowly(f("/qcopy", 1));
      await press(...COPY); await sleep(200); await another(f("/qcopy", 1), true);
      await mouse(row(f("/qcopy", 4), M)); await mouse(row(f("/qcopy", 1), M), 2);
      await ev(`(${m}.go?.(), ${m}.stillHook = null, true)`); await sleep(500);
      const on = await marked(); await press(...DEL); await soon(`${m}.calls.length >= 2`, 3000); await sleep(200);
      const l = await taken();
      ok("SF-late-copy", on === [1, 4].map((i) => f("/qcopy", i)).join() && l.join() === on, "a Copy, and then others selected, the new file at its path among them: Delete takes those", { on, l });
    });
    await far("SF-chosen-anew", many("/qanew", 6), {}, async () => {
      await range("/qanew", 2, 2); await another(f("/qanew", 2), true);
      await mouse(row(f("/qanew", 2), M)); await sleep(400);
      const on = await marked(); await press(...DEL); await soon(`${m}.calls.length === 1`, 3000); await sleep(200);
      const l = await taken();
      ok("SF-chosen-anew", on === f("/qanew", 2) && l.join() === f("/qanew", 2), "another file at the path of the one selected, and then clicked: it's what is selected, and Delete takes it", { on, l, t: await toastText() });
    });
    await far("SF-download-now", many("/qdown", 6), {}, async () => {
      await range("/qdown", 2, 3); await slowly(f("/qdown", 2));
      await ev(`(${m}.reads = [], true)`);
      await rightClick(row(f("/qdown", 2), M)); await pick("Download"); await soon(`${m}.reads.length >= 2`, 4000);
      const l = await ev(`${m}.reads.join()`); await ev(`(${m}.go?.(), true)`);
      ok("SF-download-now", l === [2, 3].map((i) => `${f("/qdown", i)} ${f("/qdown", i)}`).join(), "Download reads what's selected at once, asking nothing first", l);
    });
    await far("SF-right-click", many("/qright", 8), {}, async () => {
      await range("/qright", 3, 5);
      await ev(`(${m}.files.delete("${f("/qright", 4)}"), ${m}.tell(), true)`); await soon(`!${row(f("/qright", 4), M)}`); await sleep(200);
      await rightClick(row(f("/qright", 3), M)); await pick("Delete"); await sleep(500);
      const l = await taken(), t = await toastText();
      ok("SF-right-click", !l.length && /^1 of the 3 selected isn't there any more/.test(t), "one of three gone, and Delete from the menu of another of them than the one with the keyboard: said, and nothing taken", { l, t });
    });
    await far("SF-menu-escape", many("/qesc", 6), {}, async () => {
      await range("/qesc", 2, 2); await rightClick(row(f("/qesc", 2), M)); await another(f("/qesc", 2), true);
      await press("Escape", { vk: 27 }); await sleep(200);
      const on = await marked(); await press(...DEL); await sleep(500);
      const l = await taken();
      ok("SF-menu-escape", on === "" && !l.length, "another file at its path while the menu is open, then Escape: it isn't selected, and Delete takes nothing", { on, l, t: await toastText() });
    });
    await far("SF-unasked", [...many("/qunasked", 6), "/qto/x.txt"], {}, async () => {
      await range("/qunasked", 2, 3);
      await ev(`(${m}.stillHook = () => { throw new Error("no answer"); }, true)`);
      await press(...DEL); await sleep(500); const t = await toastText(); await press(...CUT); await sleep(200);
      await focused(row("/qto", M)); await press(...PASTE); await sleep(500); const t2 = await toastText(), l = await done();
      ok("SF-unasked", !l.length && [t, t2].every((x) => /no answer.*Nothing was done/.test(x)), "its place can't say whether they're there: nothing is done, and it's said", { l, t, t2 });
    });
    await far("SF-press-once", many("/qheld", 20), {}, async () => {
      await range("/qheld", 3, 6);
      await ev(`(${m}.files.delete("${f("/qheld", 5)}"), ${m}.tell(), true)`); await soon(`!${row(f("/qheld", 5), M)}`); await sleep(200);
      for (let i = 0; i < 4; i++) { await send("Input.dispatchKeyEvent", { type: "keyDown", key: "x", code: "KeyX", windowsVirtualKeyCode: 88, modifiers: 2, autoRepeat: i > 0 }); await sleep(80); }
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "x", code: "KeyX", windowsVirtualKeyCode: 88, modifiers: 2 });
      const t = await toastText(), cut = await ev(`document.querySelectorAll('#side-files-body .ft-row.cut').length`);
      ok("SF-press-once", !cut && /^1 of the 4 selected isn't there any more/.test(t), "Cut held down is one press: said, and nothing cut", { t, cut });
    });
    await far("SF-focus-keeps", many("/qfocus", 20), {}, async () => {
      await range("/qfocus", 3, 6);
      await focused(row(f("/qfocus", 9), M)); await sleep(200);
      const still = (await marked()).split(",").length;
      await press(...DEL); await sleep(400);
      ok("SF-focus-keeps", still === 4 && !(await taken()).length, "the focus put on another row with several selected: they stay selected, and Delete takes nothing", { still, l: await taken() });
    });
    await far("SF-one-gone", many("/qone", 6), {}, async () => {
      await mouse(row("/qone", M)); await rowSoon(f("/qone", 2), M); await mouse(row(f("/qone", 2), M)); await ev(`(${m}.calls.length = 0, true)`);
      await ev(`(${m}.files.delete("${f("/qone", 2)}"), ${m}.tell(), true)`); await soon(`!${row(f("/qone", 2), M)}`); await sleep(200);
      await press(...DEL); await sleep(300); const t = await toastText(); await press(...DEL); await sleep(300);
      const l = await taken();
      ok("SF-one-gone", !l.length && /What was selected isn't there any more/.test(t), "the one file selected isn't there any more: Delete takes no other in its place", { l, t });
      await mouse(row(f("/qone", 4), M)); await press(...DEL); await soon(`${m}.calls.length === 1`, 3000); await press(...DEL); await soon(`${m}.calls.length === 2`, 3000);
      ok("SF-one-next", (await taken()).join() === [f("/qone", 4), f("/qone", 5)].join(), "Delete, and Delete again: the next one", await taken());
    });
    for (const [id, its, want] of [["SF-folder-shut", true, "/qshut"], ["SF-folder-shut-other", false, ""]]) await far(id, many("/qshut", 6), {}, async () => {
      await mouse(row("/qshut", M)); await rowSoon(f("/qshut", 1), M);
      await mouse(row(f("/qshut", 1), M)); await mouse(row(f("/qshut", 2), M), 2);
      if (its) await mouse(row("/qshut", M), 2); else await focused(row("/qshut", M));
      await ev(`(${m}.calls.length = 0, true)`);
      await press("ArrowLeft", { vk: 37 }); await soon(`!${row(f("/qshut", 1), M)}`);
      const shown = await marked(); await press(...DEL); await sleep(500);
      const l = (await taken()).join(), t = await toastText();
      ok(id, shown === want && l === want && !/there any more/.test(t), its ? "a folder selected with files in it, then shut: Delete takes the folder, which is what's shown selected" : "…the folder itself not selected: Delete takes nothing", { shown, l, t });
    });
    await far("SF-away-part", many("/qaway", 1200), {}, async () => {
      await range("/qaway", 10, 1100);
      await ev(`(${m}.on = false, ${m}.tell(), true)`); await sleep(700);
      const t = await toastText();
      await ev(`(${m}.on = true, ${m}.tell(), true)`); await soon(`${scroller}.scrollHeight > 1200 * 15`); await sleep(500);
      await press(...DEL); await sleep(1500);
      const l = await taken();
      ok("SF-away-part", !l.length || l.join() === many("/qaway", 1101).slice(10).join(), "its machine offline and back with many selected: Delete takes all of them, or none", { n: l.length, last: l.at(-1), t });
      ok("SF-away-said", l.length > 0 || /Nothing is selected any more: .* is offline/.test(t), "…and that nothing is selected any more is said", t);
    });
  }

  // ---- a key held down: one press, however often it repeats
  await part("SF-held", async () => {
    const hold = async (k, { code = k, vk, modifiers = 0 }) => { for (let i = 0; i < 5; i++) { await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers, autoRepeat: i > 0 }); await sleep(120); } await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers }); };
    const NAMES = ["a", "b", "c", "d", "e"].map((c) => `/held-${c}.txt`);
    for (const p of NAMES) await make(p, "x");
    await until(`!!${row("/held-e.txt")}`);
    await focused(row("/held-a.txt"));
    await hold(...DEL);
    await said("/held-a\\.txt moved to/"); await sleep(600);
    const left = await state(...NAMES);
    ok("SF-held-delete", left === JSON.stringify([null, "x", "x", "x", "x"]), "Delete held down: one file in the Trash, the rows after it stay", left);
    await focused(row("/held-b.txt"));
    await press(...COPY); await sleep(200);
    await hold(...PASTE);
    await said("/Copied held-b/"); await sleep(800);
    const copies = (await names()).filter((p) => /held-b/.test(p));
    ok("SF-held-paste", copies.length === 2, "…and Paste: one copy", copies);
  });

  // ---- a Trash of more than 300: all of it reached
  await part("SF-trash-more", async () => {
    await ev(`(() => { for (let i = 0; i < 350; i++) ${m}.put('/Trash/t' + i + '.txt', 't'); return true; })()`);
    const all = await ev(`${m}.loc.list('/Trash').then((es) => es.length)`);
    await click(`[...document.querySelectorAll('#side-files-body .ft-trashrow')].find((r) => r.dataset.place === ${JSON.stringify(M)})`);
    await until(`document.querySelectorAll('.ft-trash .ft-trash-item:not(.ft-trash-head)').length >= 300`, 10000);
    const first = await ev(`[document.querySelectorAll('.ft-trash .ft-trash-item:not(.ft-trash-head)').length, document.querySelector('.ft-trash-more')?.textContent ?? null]`);
    await ev(`(document.querySelector('.ft-trash-more')?.click(), true)`);
    const then = await ev(`document.querySelectorAll('.ft-trash .ft-trash-item:not(.ft-trash-head)').length`);
    ok("SF-trash-more", first[0] === 300 && first[1] === `Show more (${all - 300} older)` && then === all && !(await ev(`!!document.querySelector('.ft-trash-more')`)), "a Trash of more than 300: the rest said and shown by Show more", [all, first, then]);
    await click(`document.querySelector('.ft-trash .ft-trash-item:not(.ft-trash-head) button.primary')`);
    ok("SF-trash-back", await soon(`document.querySelectorAll('.ft-trash .ft-trash-item:not(.ft-trash-head)').length === ${all - 1}`), "…one put back from it: gone from the list");
  });

  ok("SF-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
}
process.exit(code);
