// ci: web-runner-sync.1 order=58 runner=bun chrome
// A whiteboard on a host, in the Agents page (page/place-board.ts): drawn on in the board's own frame, saved to its
// file on that host. First the board and its file without a page: nothing the frame doesn't know of lost from the file,
// pictures apart from the board and in the file, two sides' changes joined. Then in Chrome, the host a stand-in in the
// page's own Files registry: New whiteboard there, an edit saved, an agent's change shown, both at once kept, what's
// being typed kept as the tab closes, the host away and back, the host's words where it can't be edited, one file that
// isn't a board, a reload with unsaved work; and the pane's one name for it, not the board page's own.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-place-board.mjs
//   (SHOTS=<folder>: screenshots there)
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { Written, WRITTEN_FILES, WRITTEN_MAX } from "../board/written.ts";
import { BoardFile, engineParts, mergeBoards, PICTURE_MAX, PICTURES_MAX, readBoard } from "./page/place-board.ts";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : ""}`);
};
const board = (nodes, more = {}) => JSON.stringify({ format: "sagebrush-board", version: 1, title: "Plan", nodes, edges: [], ...more }, null, 1) + "\n";
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAXklEQVR4nA3JIQEAQQhFQZKgCUEI9Cb5SdAvBCHQJLobO2aGG2k8Q0YbY5xhFniQwQsUdDDBxR+FF1m8QkUXU1z9IVykeEKixYjTH+CQ8EDQMHD8sfiSy1u09DLLLR+InURxBXkSbQAAAABJRU5ErkJggg==";
const PIC = "i" + createHash("sha256").update(Buffer.from(PNG, "base64")).digest("hex").slice(0, 32), SRC = "data:image/png;base64," + PNG;

// ---- the board and its file, without a page
{
  const edit = (changes) => ({ sagebrush: "edit", version: 1, id: randomUUID(), base: "r1", changes });
  const item = (id, page = "") => ({ type: "item", page, id });
  const text = board([{ id: "a", text: "one", x: 0, y: 0 }, { id: "b", text: "two", x: 300, y: 0 }], { tools: { pen: "red" }, edges: [{ id: "mine", from: "a", to: "b" }], images: { [PIC]: { w: 8, h: 6, src: SRC }, logo: { w: 8, h: 6, src: SRC } } });
  const f = new BoardFile(text), shown = JSON.parse(f.shown());
  ok("PB-apart", !shown.images[PIC].src && shown.images.logo.src === SRC && f.pictures.get(PIC) === SRC, "a picture named by its bytes goes to the frame apart; any other stays in the board", shown.images);
  const a = f.edit(edit([{ op: "set", key: item("a"), fields: { text: "one more" }, was: { text: "one" } }]));
  const d = JSON.parse(f.text);
  ok("PB-edit", a.ok && d.nodes[0].text === "one more" && d.nodes[1].text === "two" && f.text.endsWith("}\n"), "an edit is in the file's text", a);
  ok("PB-lossless", d.tools.pen === "red" && d.edges[0].id === "mine" && d.images[PIC].src === SRC && d.images.logo.src === SRC, "what the frame doesn't know of, and the pictures, stay in the file", d);
  const c = f.now(JSON.stringify({ ...d, nodes: [d.nodes[0], { ...d.nodes[1], text: "two by an agent" }] }));
  ok("PB-now", c?.length === 1 && c[0].fields.text === "two by an agent" && Object.keys(c[0].fields).length === 1, "a change made elsewhere is only that change for the frame", c);
  ok("PB-now-over", f.edit(edit([{ op: "set", key: item("b"), fields: { x: 5 }, was: { x: 300 } }])).ok && JSON.parse(f.text).nodes[1].text === "two by an agent", "the next edit is made over it");
  const no = f.edit(edit([{ op: "set", key: { type: "doc", page: "", id: "" }, fields: { images: { ...JSON.parse(f.shown()).images, ["i" + "0".repeat(32)]: { w: 1, h: 1 } } }, was: { images: JSON.parse(f.shown()).images } }]));
  ok("PB-picture-unknown", !no.ok && !f.text.includes("0".repeat(32)), "a picture nobody gave is refused, the file as it was", no);
  ok("PB-empty", JSON.parse(new BoardFile("").text || '{"nodes":[]}').nodes.length === 0 && readBoard(" \n").doc.format === "sagebrush-board", "an empty file is an empty whiteboard");
  for (const [bad, why] of [["{", "not JSON"], ['{"cells":[]}', "another document"], [JSON.stringify({ format: "sagebrush-board", version: 99, nodes: [] }), "a newer format"]]) {
    let said = ""; try { new BoardFile(bad); } catch (e) { said = e.message; }
    ok("PB-not", said.length > 10, `${why}: said, never taken for a board`, said);
  }
  // (pictures from the frame: checked, and no more of them held than a board may have)
  const png = (i, size, w = 8) => { const b = Buffer.alloc(size); Buffer.from(PNG, "base64").copy(b, 0, 0, 24); b.writeUInt32BE(w, 16); b.writeUInt32BE(i, 24); return { type: "image/png", name: "i" + createHash("sha256").update(b).digest("hex").slice(0, 32), bytes: b.buffer }; };
  const g = new BoardFile(text), t0 = await g.take(png(1, 100)), noPng = Buffer.alloc(100, 7), wrong = { type: "image/png", name: "i" + createHash("sha256").update(noPng).digest("hex").slice(0, 32), bytes: new Uint8Array(noPng).buffer };
  ok("PB-take", !!t0.name && g.pictures.has(t0.name) && (await g.take(wrong)).reason === "invalid" && (await g.take({ ...png(2, 100), name: PIC.replace(/.$/, "x") })).reason === "invalid" && (await g.take({ ...png(2, 100), name: "i" + "0".repeat(32) })).reason === "invalid" && (await g.take(png(3, 100, 9000))).reason === "invalid" && (await g.take(png(4, PICTURE_MAX + 1))).what === "image", "a picture is taken; what isn't one, isn't the one it's called, or is too large, isn't");
  const five = await Promise.all([5, 6, 7, 8, 9].map((i) => g.take(png(i, 100))));
  ok("PB-take-busy", five.filter((x) => x.reason === "busy").length === 1, "more than four at once: the fifth is asked to wait", five);
  const doc0 = JSON.parse(g.shown()).images, put = (names) => g.edit(edit([{ op: "set", key: { type: "doc", page: "", id: "" }, fields: { images: { ...doc0, ...Object.fromEntries(names.map((x) => [x, { w: 8, h: 6 }])) } }, was: { images: doc0 } }]));
  const held = () => [...g.pictures.values()].reduce((x, y) => x + y.length, 0), big = [];
  for (let i = 0; i < 10; i++) big.push((await g.take(png(100 + i, PICTURE_MAX))).name);
  ok("PB-take-on", big.every(Boolean) && put(big).ok, "(ten large ones put on the board)");
  for (let i = 0; i < 40; i++) await g.take(png(200 + i, PICTURE_MAX));
  ok("PB-take-bound", held() <= PICTURES_MAX && big.every((x) => g.pictures.has(x)) && g.pictures.has(PIC), "many more, never put on it: no more held than a board may have, and none of the board's own let go", held());

  const paged = JSON.stringify({ format: "sagebrush-board", version: 1, title: "P", pages: [{ title: "1", nodes: [{ id: "a", text: "x" }] }, { title: "2", nodes: [] }] });
  const p = new BoardFile(paged), pid = JSON.parse(p.shown()).pages[0].id;
  ok("PB-pages", pid && p.edit(edit([{ op: "set", key: item("a", pid), fields: { text: "y" }, was: { text: "x" } }])).ok && JSON.parse(p.text).pages[0].nodes[0].text === "y" && JSON.parse(p.text).pages.length === 2, "pages written without ids can be edited", pid);

  const B = board([{ id: "a", text: "one", x: 0, y: 0 }, { id: "b", text: "two", x: 300, y: 0 }]), at = (g) => { const x = JSON.parse(B); g(x); return JSON.stringify(x, null, 1) + "\n"; };
  const m = (x, y) => { const r = mergeBoards(B, x, y); return r && JSON.parse(r); };
  let r = m(at((x) => { x.nodes[0].text = "mine"; }), at((x) => { x.nodes[1].text = "theirs"; x.nodes.push({ id: "c", text: "new", x: 0, y: 200 }); }));
  ok("PB-merge", r?.nodes.map((x) => x.text).join() === "mine,theirs,new", "changes to different notes: both kept", r);
  r = m(at((x) => { x.nodes[0].x = 50; }), at((x) => { x.nodes[0].x = 70; x.nodes[0].text = "said"; }));
  ok("PB-merge-place", r?.nodes[0].x === 50 && r.nodes[0].text === "said", "one note moved by both: it stays where the person put it, the other's words in it", r);
  ok("PB-merge-words", m(at((x) => { x.nodes[0].text = "mine"; }), at((x) => { x.nodes[0].text = "theirs"; })) === null, "the same words changed by both: asked, neither lost");
  r = m(at((x) => { x.images = { [PIC]: { w: 8, h: 6, src: SRC } }; }), at((x) => { x.images = { other: { w: 1, h: 1, src: SRC } }; }));
  ok("PB-merge-pictures", r && Object.keys(r.images).length === 2, "a picture put in by each: both are in it", r?.images && Object.keys(r.images));
  ok("PB-merge-not", mergeBoards(B, B, "{") === null, "what isn't a board: never joined with one");
  // (the engine's parts, had for the frame's code: what it asks for all at once is had a few at a time, and only this site's own)
  const f0 = globalThis.fetch, id = "ab".repeat(10), all = 1000, went = [];
  let now = 0, most = 0, wanted = true;
  globalThis.fetch = async (at) => { went.push(at); most = Math.max(most, ++now); await sleep(2); now--; return new Response(new Uint8Array(10), { headers: { "Content-Type": "application/wasm" } }); };
  const part = engineParts(), ask = (name, engine = id) => part(engine, name, () => wanted);
  const got = (await Promise.all(Array.from({ length: all }, () => ask("sagebrush-engine.wasm")))).filter(Boolean).length;
  ok("PB-parts-bound", most <= 16 && got >= 300 && got < all, "a thousand parts asked for at once: a few had at a time, those past an engine's own given none", { most, got });
  ok("PB-parts-after", (await ask("sagebrush-engine.wasm"))?.byteLength === 10 && now === 0, "…and one asked for after them is given");
  went.length = 0;
  const none = await Promise.all([ask("../api/me"), ask("lib/../../x.0123456789abcdef.json"), ask("lib/a/b.0123456789abcdef.json"), ask("sagebrush-engine.wasm?x"), ask("sagebrush-engine.wasm", "../../../../../x/yy"), ask("sagebrush-engine.wasm", null), ask(["sagebrush-engine.wasm"])]);
  ok("PB-parts-names", none.every((x) => x === null) && !went.length, "no other address is asked", went);
  const late = Array.from({ length: 100 }, () => ask("sagebrush-engine.wasm"));
  wanted = false;
  await Promise.all(late);
  ok("PB-parts-gone", went.length <= 16, "the frame gone: what it still waited for isn't asked", went.length);
  globalThis.fetch = f0;

  // (the files a board's code wrote: which are named, and how much of them is held)
  globalThis.window ??= globalThis;
  const w = new Written(), clear = globalThis.setTimeout; globalThis.setTimeout = () => 1;
  try {
    const say = (path, data) => w.heard({ fsChanged: path, data }), names = () => w.list().map((x) => x.path).join();
    ok("PB-written", !w.heard({ id: 1, done: true }) && say("/a.csv", new Uint8Array(3)) && say("/tmp/x", new Uint8Array(3)) && say("/$pyjs/y", new Uint8Array(3)) && say("no", new Uint8Array(3)) && say("/b", "text") && names() === "/a.csv", "a file the code wrote is one of them; its temporary ones aren't, nor what isn't a file", names());
    say("/a.csv", new Uint8Array(5)); say("/c", new Uint8Array(1)); say("/c", null);
    ok("PB-written-now", names() === "/a.csv" && w.list()[0].bytes.length === 5, "as it is now: written again the newer one, deleted none");
    for (let i = 0; i < 9; i++) say(`/big${i}`, new Uint8Array(8 * 2 ** 20));
    const held = () => w.list().reduce((x, f) => x + (f.bytes?.length ?? 0), 0);
    ok("PB-written-bound", held() <= WRITTEN_MAX && w.list().length === 10 && w.list().at(-1).bytes === null, "more than is kept: named all the same", held());
    for (let i = 0; i < 9; i++) say(`/big${i}`, null);
    ok("PB-written-room", held() === 5, "…and there's room again once they're deleted", held());
    for (let i = 0; i < WRITTEN_FILES + 50; i++) say(`/n${i}`, new Uint8Array(1));
    ok("PB-written-many", w.list().length === WRITTEN_FILES, "no more are named than a bound", w.list().length);
  } finally { globalThis.setTimeout = clear; }
}

// ---- in the page
const WRITES = 'open("out.csv", "w").write("a,b\\n1,2\\n")\nimport os\nos.makedirs("/tmp", exist_ok=True)\nopen("/tmp/temporary.txt", "w").write("x")\nprint("wrote", 6 * 7)';
const FILES = { "/plan.board.json": board([{ id: "a", text: "A note on a computer.", x: 0, y: 0 }, { id: "b", text: "Another.", x: 420, y: 0 }], { tools: { keep: "me" } }), "/broken.board.json": "{ not a board",
  ...Object.fromEntries([["python", "2 + 389"], ["sage", "factor(2^67-1)"], ["python-own", "3 + 389"], ["writes", WRITES]].map(([n, code]) => [`/run-${n}.board.json`, board([{ id: "c1", code, x: 0, y: 0 }], { mode: n === "writes" ? "python" : n.split("-")[0] })])) };
let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-placeboard-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", "--window-size=1440,900", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0, exceptions = [], asked = [], engineAsked = [];
  const waiting = new Map(), frames = new Map(), contexts = new Map();
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data), p = m.params;
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Page.javascriptDialogOpening") { asked.push(p.type); cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } })); }
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text);
    else if (m.method === "Target.attachedToTarget" && p.targetInfo.type === "iframe") { frames.set(p.sessionId, p.targetInfo); for (const method of ["Runtime.enable", "Network.enable"]) cdp.send(JSON.stringify({ id: ++n, method, sessionId: p.sessionId })); }
    else if (m.method === "Network.requestWillBeSent" && /\/(engine|lib)\//.test(new URL(p.request.url).pathname)) engineAsked.push({ frame: /\/frame\/board\//.test(p.documentURL), at: new URL(p.request.url).pathname });
    else if (m.method === "Target.detachedFromTarget") frames.delete(p.sessionId);
    else if (m.method === "Runtime.executionContextCreated" && !m.sessionId && p.context.auxData?.isDefault) contexts.set(p.context.id, p.context.auxData.frameId);
    else if (m.method === "Runtime.executionContextDestroyed" && !m.sessionId) contexts.delete(p.executionContextId);
  };
  // (a frame that goes away takes its answer with it: asked again)
  const send = (method, params = {}, sessionId) => new Promise((r) => { const id = ++n; waiting.set(id, r); if (method === "Runtime.evaluate") setTimeout(() => { if (waiting.delete(id)) r({ error: "no answer" }); }, 12000); cdp.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  const evAt = async (expression, sessionId, contextId) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, ...(contextId ? { contextId } : {}) }, sessionId); if (r.exceptionDetails || !r.result) throw new Error(JSON.stringify(r.exceptionDetails ?? r).slice(0, 400)); return r.result.value; };
  const ev = (x) => evAt(x);
  const until = async (expr, ms = 20000, by = ev) => { const t = Date.now(); while (Date.now() - t < ms) { if (await by(expr).catch(() => false)) return true; await sleep(50); } return false; };
  const need = async (expr, ms, by) => { if (!(await until(expr, ms, by))) throw new Error("timeout: " + expr); };
  // (the board's page in its frame, whichever process Chrome gives it: the newest that has a board)
  const inBoard = async (x) => {
    for (const s of [...frames.keys()].reverse()) if ((await evAt("location.pathname", s).catch(() => "")) === "/frame/board/") return evAt(x, s);
    for (const c of [...contexts.keys()].reverse()) if ((await evAt("location.pathname", undefined, c).catch(() => "")) === "/frame/board/") return evAt(x, undefined, c);
    throw new Error("no board frame");
  };
  const shots = process.env.SHOTS ?? "";
  const shot = async (name) => { if (!shots) return; await sleep(500); const r = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(shots, `pb-${name}.png`), Buffer.from(r.data, "base64")); };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Network.enable");
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // (the stand-in host: its files in this test, so a reload finds them as they are; `away`: it answers nothing)
  const files = new Map(Object.entries(FILES).map(([p, t]) => [p, { b: t, v: 1 }]));
  const register = () => ev(`(() => {
    const enc = new TextEncoder(), files = new Map(${JSON.stringify([...files])}.map(([p, f]) => [p, { b: enc.encode(f.b), v: f.v }]));
    let gen = 100, away = false, ro = false; const subs = new Set();
    const sha = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
    const tell = () => { for (const f of [...subs]) f(); }, up = () => { if (away) throw Object.assign(new Error("the host is away"), { code: "offline" }); };
    const entry = (p, f) => ({ path: p, kind: "file", size: f.b.length, mtime_ms: 0, version: String(f.v) });
    const make = () => ({
      id: "machine:testtesttesttesttesttestte", label: "Test host", kind: "machine", caps: {}, place: { name: "testbox" },
      writable: () => !away && !ro, status: () => (away ? "offline" : "online"), onChange: (cb) => (subs.add(cb), () => subs.delete(cb)),
      async list(dir) { up(); return dir === "/" ? [...files].map(([p, f]) => entry(p, f)) : []; },
      async read(p) { up(); const f = files.get(p); if (!f) throw Object.assign(new Error("no such file"), { code: "missing" }); return { bytes: f.b.slice(), version: String(f.v), sha256: await sha(f.b) }; },
      async versions(ps) { up(); return ps.map((p) => files.has(p) ? { path: p, version: String(files.get(p).v) } : { path: p, missing: true }); },
      async writeIfUnchanged(p, bytes, base) { up(); const f = files.get(p); if (!f) return { missing: true }; const now = await sha(f.b); if (now !== base) return { conflict: true, current: { version: String(f.v), sha256: now } }; f.b = bytes.slice(); f.v = ++gen; window.__host.writes++; tell(); return { ok: true, version: String(f.v), sha256: await sha(f.b) }; },
      async create(p, bytes) { up(); if (files.has(p)) throw Object.assign(new Error("exists"), { code: "exists" }); files.set(p, { b: bytes.slice(), v: ++gen }); tell(); return entry(p, files.get(p)); },
      async rename() { throw new Error("no"); }, async trash() { throw new Error("no"); }, mkdir: async () => { throw new Error("no"); }, async unlink() {},
    });
    const R = globalThis[Symbol.for("sagebrush.file-locations.v1")], put = () => { R.registered.set("machine:testtesttesttesttesttestte", make()); for (const f of [...R.watchers]) f(); };
    window.__host = { writes: 0, text: (p) => files.has(p) ? new TextDecoder().decode(files.get(p).b) : null, put: (p, t) => { files.set(p, { b: enc.encode(t), v: ++gen }); tell(); }, theirs: (p, t, quiet) => { const f = files.get(p); f.b = enc.encode(t); f.v = ++gen; if (!quiet) tell(); },
      cut: (p, t) => { const f = files.get(p), b = enc.encode(t); f.b = b.slice(0, b.findIndex((x) => x > 0xbf) + 1); f.v = ++gen; tell(); },
      // (away and back: registered anew, as a host that reconnects is)
      line: (on) => { away = !on; tell(); },
      away: (on) => { away = on; if (!on) put(); else for (const f of [...R.watchers]) f(); tell(); }, readOnly: (on) => { ro = on; put(); tell(); } };
    put();
    return true;
  })()`);
  const load = async (clear) => {
    const url = `${origin}/agents/?speed=20&chat&ui=next`;
    await send("Page.navigate", { url });
    await need(`location.origin === ${JSON.stringify(origin)} && document.readyState === 'complete'`);
    if (clear) { await ev(`(() => { localStorage.clear(); sessionStorage.clear(); })()`); await send("Page.navigate", { url }); await sleep(300); }
    await need(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && document.getElementById('sep-side').hasAttribute('aria-valuenow')`);
    await sleep(300);
    await register();
  };
  const row = (name) => `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => r.dataset.place === "machine:testtesttesttesttesttestte" && !r.classList.contains('ft-place') && r.querySelector('.ft-name')?.textContent === ${JSON.stringify(name)})`;
  const press = (sel) => ev(`(${sel}.click(), true)`);
  const dbl = async (name) => { await need(`!!${row(name)}`, 10000); await press(row(name)); await ev(`(${row(name)}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 })), true)`); };
  const shown = `[...document.querySelectorAll('#artifacts .pane-host')].find((h) => !h.hidden)`;
  const line = () => ev(`${shown}?.querySelector('.place-head .saved')?.textContent ?? ""`);
  const file = async (p = "/plan.board.json") => JSON.parse(await ev(`window.__host.text(${JSON.stringify(p)})`));
  const inFile = (test, p = "/plan.board.json", ms = 10000) => until(`((d) => ${test})(JSON.parse(window.__host.text(${JSON.stringify(p)})))`, ms);
  const node = (id) => `sagebrush.board.snapshot().doc.nodes.find((n) => n.id === ${JSON.stringify(id)})`;
  const editable = (ms = 30000) => need(`!!window.sagebrushEdit && !sagebrushEdit.isEnded && !!window.sagebrush?.board?.snapshot()?.doc`, ms, inBoard);
  const change = (js) => inBoard(`sagebrush.board.edit((d) => { ${js} }).then(() => true)`);
  const top = (part) => `document.querySelector('[data-sbb="top"] > [data-sbb="${part}"]')`;

  // The page belongs to this tab. An insertion while it reloads changes
  // the page number, but the same page of this board is still there.
  // Reuse the file below. A second open file would leave a hidden
  // board frame that could be mistaken for the live one on reconnect.
  const plan = files.get("/plan.board.json");
  const pair = [{ id: "east", nodes: [{ id: "a", text: "East" }] }, { id: "west", title: "West", nodes: [{ id: "b", text: "West" }] }];
  const routes = (pages) => JSON.stringify({ format: "sagebrush-board", version: 1, title: "Routes", pages });
  files.set("/plan.board.json", { b: routes(pair), v: 1 });
  await load(true);
  await dbl("plan.board.json");
  await editable();
  const picker = 'document.querySelector("[data-sbb=pgsel]")';
  await inBoard(`(${picker}.value = "1", ${picker}.dispatchEvent(new Event("change")))`);
  await need("sagebrush.board.snapshot().page === 1", 10000, inBoard);
  files.set("/plan.board.json", { b: routes([{ id: "north", nodes: [] }, ...pair]), v: 2 });
  await load(false);
  await dbl("plan.board.json");
  await editable();
  ok("PB-page", await until('sagebrush.board.snapshot().doc.pages?.[sagebrush.board.snapshot().page]?.id === "west"', 5000, inBoard),
    "the same page after reload, even with another page inserted before it", await inBoard(`${picker}.value`));

  // Add two pages at the same spot. The first one added is now third.
  await inBoard('document.querySelector("[data-sbb=edit]").click()');
  const pick = async (n) => {
    await inBoard(`(${picker}.value = "${n}", ${picker}.dispatchEvent(new Event("change")))`);
    await need(`sagebrush.board.snapshot().page === ${n}`, 10000, inBoard);
  };
  for (const count of [4, 5]) {
    await pick(0);
    await inBoard('document.querySelector("[data-sbb=addpage]").click()');
    await need(`sagebrush.board.snapshot().doc.pages.length === ${count} && sagebrush.board.snapshot().page === 1`, 10000, inBoard);
  }
  await pick(2);
  const labels = await inBoard(`(() => {
    const get = k => document.querySelector('[data-sbb="' + k + '"]');
    return [[...get("pgsel").options].map(o => o.text), get("pagecur").textContent,
      get("say").querySelector("strong")?.textContent, window.board.linkLabel("#p3"), window.board.linkLabel("#p5")];
  })()`);
  ok("PB-labels", JSON.stringify(labels) === JSON.stringify([["Page 1", "Page 2", "Page 3", "Page 4", "5. West"], "Page 3", "Page 3", "Page 3", "West"]),
    "untitled pages are numbered by position in the picker, menu, caption and links, and West keeps its title", labels);
  // Removing a different page must not turn an existing page-1 into
  // the board's canvas, even when it has no title.
  const original = { id: "page-1", intro: "Local intro", nodes: [{ id: "a", title: "East" }, { id: "link", ref: "#page-1/a" }] };
  files.set("/plan.board.json", { b: JSON.stringify({ ...JSON.parse(routes([original, { id: "page-2", nodes: [] }])), intro: "Board intro" }), v: 1 });
  await load(true);
  await dbl("plan.board.json");
  await editable();
  await inBoard('document.querySelector("[data-sbb=edit]").click()');
  await pick(1);
  await inBoard('document.querySelector("[data-sbb=rmpage]").click()');
  await need("window.__host.writes > 0", 10000);
  const remaining = await file();
  ok("PB-survivor", remaining.intro === "Board intro" && remaining.pages?.length === 1 && remaining.pages[0].id === "page-1" &&
    remaining.pages[0].intro === "Local intro" && await inBoard('window.board.linkLabel("#page-1/a") === "East"'),
    "deleting the other page keeps both introductions and the link to East", remaining);

  files.set("/plan.board.json", { b: routes(pair), v: 1 });
  const openReadOnly = async (clear) => {
    await load(clear);
    await ev("window.__host.readOnly(true)");
    await dbl("plan.board.json");
    await need("!!window.sagebrush?.board?.snapshot()?.doc?.pages", 20000, inBoard);
  };
  await openReadOnly(true);
  await pick(1);
  await openReadOnly(false);
  ok("PB-read-place", await inBoard("!window.sagebrushEdit && sagebrush.board.snapshot().page === 1") && await ev("window.__host.writes === 0"),
    "a read-only file remembers West without an editor or a write");

  const unnamed = (text) => routes([pair[0], { title: "West", nodes: [{ id: "b", text }] }]);
  files.set("/plan.board.json", { b: unnamed("West"), v: 1 });
  await load(true);
  await dbl("plan.board.json");
  await editable();
  await pick(1);
  const updated = unnamed("updated");
  await ev(`window.__host.theirs("/plan.board.json", ${JSON.stringify(updated)})`);
  await need('sagebrush.board.snapshot().doc.pages[1].nodes[0].text === "updated"', 10000, inBoard);
  files.set("/plan.board.json", { b: updated, v: 2 });
  await load(false);
  await dbl("plan.board.json");
  await editable();
  ok("PB-live-place", await inBoard('sagebrush.board.snapshot().page === 1 && sagebrush.board.snapshot().doc.pages[1].title === "West"'),
    "West without an id stays selected after an outside edit and reload");

  files.set("/plan.board.json", plan);

  // Give Chrome the touch device before it creates the board frame.
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
  await load(true);
  await dbl("plan.board.json");
  await editable();
  ok("PB-shown", await until(`${node("a")}?.text === "A note on a computer."`, 20000, inBoard), "the file's board, in its frame");
  const head = await inBoard(`({ name: getComputedStyle(${top("home")}).display, title: ${top("title")}.textContent, edit: !document.querySelector('[data-sbb="edit"]').hidden })`);
  ok("PB-head", head.name === "none" && head.title === "Plan" && head.edit, "in the pane: no name of the site over it, the board's own title, and Edit", head);
  ok("PB-sandbox", await ev(`(() => { const f = ${shown}.querySelector('iframe.board-frame'); try { return !f.contentDocument; } catch { return true; } })()`), "its frame is an origin of its own");
  await sleep(1200);
  ok("PB-looked-at", (await ev(`window.__host.writes`)) === 0, "a board only looked at isn't written");
  await shot("1-shown");

  // A press that starts a drag cancels the browser's usual change of focus.
  // The next Undo belongs to the board, even with a message being written.
  await inBoard(`document.querySelector('[data-sbb="edit"]').click()`);
  const box = 'document.querySelector("#editor [contenteditable=true], #editor textarea:not([hidden])")';
  await ev(`${box}.focus()`);
  await send("Input.insertText", { text: "Meet at noon." });
  const draft = `[...document.querySelectorAll("#editor, #editor textarea")].some(e => (e.value ?? e.innerText).includes("Meet at noon."))`;
  await need(draft);
  const [fx, fy] = await ev(`(() => { const r = ${shown}.querySelector("iframe.board-frame").getBoundingClientRect(); return [r.x, r.y]; })()`);
  const [ax, ay] = await inBoard(`(() => { const s = sagebrush.board.snapshot(), a = s.items.find(i => i.id === "a");
    const c = s.camera, r = window.board.el.getBoundingClientRect();
    return [r.x + (a.x + a.w / 2 - c.x) * c.z, r.y + (a.y + a.h / 2 - c.y) * c.z]; })()`);
  for (const [type, dx] of [["mousePressed", 0], ["mouseMoved", 46], ["mouseReleased", 46]]) {
    await send("Input.dispatchMouseEvent", { type, x: fx + ax + dx, y: fy + ay, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
  }
  const dragged = await inFile("d.nodes[0].x > 0");
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: 2 });
  ok("PB-undo-move", dragged && await inFile("d.nodes[0].x === 0", undefined, 5000) && await ev(draft), "Undo after a drag puts the note back and leaves the message alone");
  // A touch gives the frame focus only on release. No soft keyboard.
  const chatAt = await ev(`(() => { const r = document.querySelector("#editor .mb").getBoundingClientRect(); return { x: r.left + 12, y: r.top + 8 }; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...chatAt, button: "left", clickCount: 1 });
  await need('document.querySelector("#editor").contains(document.activeElement)');
  // Let the mouse gesture expire before testing what touch alone can do.
  await need("!navigator.userActivation.isActive", 10000, inBoard);
  for (const [type, dx] of [["touchStart", 0], ["touchMove", 20], ["touchMove", 62], ["touchEnd", 62]]) {
    await send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: Math.round(fx + ax + dx), y: Math.round(fy + ay), id: 1 }] });
  }
  const touched = await inFile("d.nodes[0].x > 0");
  const canvas = await inBoard("document.hasFocus() && document.activeElement === window.board.el");
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: 2 });
  ok("PB-touch-undo", touched && canvas && await inFile("d.nodes[0].x === 0", undefined, 5000) && await ev(draft), "Undo after a touch drag leaves the draft alone and no keyboard opens");
  await send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await inBoard(`document.querySelector('[data-sbb="edit"]').click()`);

  await change(`d.nodes.find((n) => n.id === "a").text = "Changed here.";`);
  ok("PB-saved", await inFile(`d.nodes[0].text === "Changed here." && d.nodes[1].text === "Another." && d.tools.keep === "me"`), "a change is saved in the file on the host, the rest of it as it was", await file());
  ok("PB-said", await until(`/^Saved/.test(${shown}.querySelector('.place-head .saved').textContent)`, 5000), "and said to be", await line());

  // (an agent's change to the file: shown in place, the frame the same one; the caret and view stay)
  await inBoard(`(window.__same = 1, true)`);
  await ev(`(() => { const d = JSON.parse(window.__host.text("/plan.board.json")); d.nodes[1].text = "By the agent."; d.nodes.push({ id: "c", text: "Made by it.", x: 0, y: 300 }); window.__host.theirs("/plan.board.json", JSON.stringify(d, null, 2)); return true; })()`);
  ok("PB-agent", await until(`${node("b")}?.text === "By the agent." && ${node("c")}?.text === "Made by it." && window.__same === 1`, 10000, inBoard), "an agent's change to the file is shown in the open board");
  // (both at once, the agent's not told before the save meets it)
  await ev(`(() => { const d = JSON.parse(window.__host.text("/plan.board.json")); d.nodes[1].text = "By the agent, again."; window.__host.theirs("/plan.board.json", JSON.stringify(d, null, 2), true); return true; })()`);
  await change(`d.nodes.find((n) => n.id === "a").text = "At the same time.";`);
  ok("PB-both", await inFile(`d.nodes.find((n) => n.id === "a").text === "At the same time." && d.nodes.find((n) => n.id === "b").text === "By the agent, again."`), "the person's change and the agent's, made at once: both in the file", await file());
  ok("PB-both-shown", await until(`${node("b")}?.text === "By the agent, again." && ${node("a")}?.text === "At the same time."`, 10000, inBoard), "and both on the board");

  // (a picture put on it: its bytes in the file)
  await inBoard(`(async () => { const b = await (await fetch(${JSON.stringify(SRC)})).blob(); const n = await sagebrushImages.put(b); await sagebrush.board.edit((d) => { d.images = { ...(d.images ?? {}), [n]: { w: 8, h: 6 } }; d.nodes.find((x) => x.id === "c").image = n; }); return n; })()`);
  ok("PB-picture", await inFile(`d.images?.[${JSON.stringify(PIC)}]?.src === ${JSON.stringify(SRC)} && d.nodes.find((n) => n.id === "c").image === ${JSON.stringify(PIC)}`), "a picture put on the board is in the file whole");
  await shot("2-picture");

  // (the host away: drawn on all the same, kept, and saved once it's back, the same frame through it all)
  const writes = await ev(`window.__host.writes`);
  await ev(`(window.__host.away(true), true)`);
  await change(`d.nodes.find((n) => n.id === "a").text = "While it was away.";`);
  await sleep(1500);
  ok("PB-away", (await ev(`window.__host.writes`)) === writes && (await inBoard(`${node("a")}.text === "While it was away." && !sagebrushEdit.isEnded`)), "the host away: the board can still be drawn on", await line());
  await ev(`(window.__host.away(false), true)`);
  ok("PB-back", (await inFile(`d.nodes.find((n) => n.id === "a").text === "While it was away."`, undefined, 15000)) && (await inBoard(`window.__same === 1`)), "back: saved, in the same frame");

  // (words being typed in a note as the tab is closed: in the file)
  await inBoard(`(async () => { if (!document.querySelector('[data-sbb="edit"][aria-pressed="true"]')) document.querySelector('[data-sbb="edit"]').click(); return true; })()`);
  const typed = await (async () => {
    await sleep(500);
    const at = await inBoard(`(() => { const e = [...document.querySelectorAll('#board *')].reverse().find((x) => x.textContent.trim() === "By the agent, again."); const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    const f = await ev(`(() => { const r = ${shown}.querySelector('iframe.board-frame').getBoundingClientRect(); return [r.left, r.top]; })()`);
    const x = at[0] + f[0], y = at[1] + f[1];
    for (const c of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: c });
    await sleep(700);
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "End", code: "End", windowsVirtualKeyCode: 35, modifiers: 2 });
    await send("Input.insertText", { text: " Typed now." });
    return until(`window.sagebrush.board && document.activeElement !== document.body`, 3000, inBoard);
  })();
  ok("PB-writing", typed && (await inFile(`d.nodes.find((n) => n.id === "b").text === "By the agent, again. Typed now."`)) && (await inBoard(`!!document.querySelector(".board-editing")`)), "a note being written, and not left: its words are in the computer's file a moment later", (await file()).nodes);
  ok("PB-saved-open", await until(`${shown}.querySelector(".place-head .saved").textContent === "Saved"`, 4000), "…and the header says Saved", await line());
  await shot("3-typing");
  await send("Input.insertText", { text: " And closed." });
  await press(`document.querySelector('#artifacts .tab-x[data-close="loc:machine:testtesttesttesttesttestte:/plan.board.json"]')`);
  ok("PB-close", await inFile(`/Typed now\\. And closed\\./.test(d.nodes.find((n) => n.id === "b").text)`), "the tab closed in the middle of a note: its words are in the file", (await file()).nodes);

  // (a note being written as the file is, for a moment, no board: half of what an agent is writing, read; then whole)
  const write = async (id, words, then = () => sleep(700)) => {
    if (!(await inBoard(`document.querySelector('[data-sbb="edit"]').getAttribute("aria-pressed") === "true"`))) await inBoard(`(document.querySelector('[data-sbb="edit"]').click(), true)`);
    await sleep(500);
    const at = await inBoard(`(() => { const t = ${node(id)}.text.trim(), e = [...document.querySelectorAll('#board *')].reverse().find((x) => x.textContent.trim() === t); const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    const f = await ev(`(() => { const r = ${shown}.querySelector('iframe.board-frame').getBoundingClientRect(); return [r.left, r.top]; })()`), x = at[0] + f[0], y = at[1] + f[1];
    for (const c of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: c });
    await sleep(700);
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "End", code: "End", windowsVirtualKeyCode: 35, modifiers: 2 });
    await send("Input.insertText", { text: words });
    await then();
    return inBoard(`document.activeElement !== document.body`);
  };
  // (an agent writes the file in two pieces, its change in it: as the note is typed in, so that the pause's save comes while
  //  the file is half; as that save has come to the page and isn't written yet; and once it's in the file)
  let met;
  const arrived = async () => met = await until(`/^Saving/.test(${shown}?.querySelector(".place-head .saved")?.textContent ?? "")`, 1500);
  for (const [what, words, then, half, letter = ""] of [["as the note is typed in", " Typed first.", async () => {}, arrived], ["as the note is typed in, the first piece ending within a letter", " Cut in a letter.", async () => {}, arrived, "é"], ["as its save is on its way", " On its way.", arrived, () => sleep(600)], ["just after its save", " Just saved.", () => inFile(`d.nodes.find((n) => n.id === "b").text.includes("Just saved.")`), () => sleep(600)]]) {
    await dbl("plan.board.json"); await sleep(500); await editable();
    await until(`${node("b")}?.text`, 8000, inBoard);
    met = null;
    const began = await write("b", words, then), bars = [], theirs = "An agent:" + letter + words;
    await ev(`(() => { const d = JSON.parse(window.__host.text("/plan.board.json")); d.nodes.find((n) => n.id === "c").text = ${JSON.stringify(theirs)}; window.__whole = JSON.stringify(d, null, 2); ${letter ? `window.__host.cut("/plan.board.json", window.__whole)` : `window.__host.theirs("/plan.board.json", window.__whole.slice(0, 80))`}; return true; })()`);
    await half();
    await ev(`(window.__host.theirs("/plan.board.json", window.__whole), true)`);
    const both = await inFile(`d.nodes.find((n) => n.id === "b").text.includes(${JSON.stringify(words.trim())}) && d.nodes.find((n) => n.id === "c").text === ${JSON.stringify(theirs)}`);
    bars.push(await ev(`document.querySelector('.pane-bar')?.innerText ?? ""`), await inBoard(`!!document.querySelector(".board-editing")`));
    ok("PB-two-pieces", began && both && !bars[0] && bars[1], `an agent writes the file in two pieces ${what}: its change and the note's words are in the file, nothing is asked, and the note stays open`, { began, met, both, bars, file: await ev(`window.__host.text("/plan.board.json").slice(0, 900)`) });
    await press(`document.querySelector('#artifacts .tab-x[data-close="loc:machine:testtesttesttesttesttestte:/plan.board.json"]')`);
    await until(`!document.querySelector('#artifacts .tab-x[data-close="loc:machine:testtesttesttesttesttestte:/plan.board.json"]')`, 12000);
  }
  {
    await dbl("plan.board.json"); await sleep(500); await editable();
    await until(`${node("b")}?.text`, 8000, inBoard);
    const began = await write("b", " Shut under way.", arrived);
    await ev(`(window.__host.readOnly(true), true)`); await sleep(1200);
    const shut = (await file()).nodes.find((n) => n.id === "b").text;
    await ev(`(() => { const d = JSON.parse(window.__host.text("/plan.board.json")); d.nodes.find((n) => n.id === "c").text = "An agent, meanwhile."; window.__host.theirs("/plan.board.json", JSON.stringify(d, null, 2)); window.__host.readOnly(false); return true; })()`);
    ok("PB-shut", began && (await inFile(`d.nodes.find((n) => n.id === "b").text.includes("Shut under way.") && d.nodes.find((n) => n.id === "c").text === "An agent, meanwhile."`)), "the place takes no changes as a note's save is on its way, and an agent changes the file meanwhile: both are in it", { began, shut, file: (await file()).nodes.map((n) => n.text), bar: await ev(`document.querySelector('.pane-bar')?.innerText ?? ""`) });
    await press(`document.querySelector('#artifacts .tab-x[data-close="loc:machine:testtesttesttesttesttestte:/plan.board.json"]')`);
    await until(`!document.querySelector('#artifacts .tab-x[data-close="loc:machine:testtesttesttesttesttestte:/plan.board.json"]')`, 12000);
  }
  {
    // (code being typed is no edit till its note is left: the page keeps it meanwhile, as the frame can't)
    // (kept for a computer this browser is paired with only, as the stand-in is for this one)
    await ev(`(localStorage.setItem("sb-hosts-v1", JSON.stringify([{ id: "testtesttesttesttesttestte", name: "Test host", key: "${"A".repeat(43)}", port: 9, paired: 1 }])), true)`);
    await ev(`(() => { const d = JSON.parse(window.__host.text("/plan.board.json")); window.__before = JSON.stringify(d, null, 2); (d.pages?.[0] ?? d).nodes.push({ id: "k", title: "Sum", code: "1+1", x: 0, y: 900, w: 300 }); window.__host.theirs("/plan.board.json", JSON.stringify(d, null, 2)); return true; })()`);
    await dbl("plan.board.json"); await sleep(500); await editable();
    await until(`${node("k")}?.code`, 8000, inBoard);
    if (!(await inBoard(`document.querySelector('[data-sbb="edit"]').getAttribute("aria-pressed") === "true"`))) await inBoard(`(document.querySelector('[data-sbb="edit"]').click(), true)`);
    await sleep(500);
    const at = await inBoard(`(() => { window.board.setCamera({ x: -100, y: 800, z: 1 }); window.board.render(); const r = window.board.clientRect("k"); return [r.left + 30, r.top + 14]; })()`), f = await ev(`(() => { const r = ${shown}.querySelector('iframe.board-frame').getBoundingClientRect(); return [r.left, r.top]; })()`);
    for (const c of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: at[0] + f[0], y: at[1] + f[1], button: "left", clickCount: c });
    const open = await until(`!!document.querySelector(".board-editing .be-code")`, 5000, inBoard);
    await inBoard(`(() => { const t = document.querySelector(".board-editing .be-code"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return 1; })()`);
    await send("Input.insertText", { text: "+5" });
    const rec = `Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:") && k.includes("/plan.board.json/a whiteboard's note")).map((k) => JSON.parse(JSON.parse(localStorage.getItem(k)).text)[0].now.code)`;
    const kept = await until(`${rec}[0] === "1+1+5"`, 5000), still = (await file()).nodes?.find((n) => n.id === "k")?.code;
    await press(`document.querySelector('#artifacts .tab-x[data-close="loc:machine:testtesttesttesttesttestte:/plan.board.json"]')`);
    const inIt = await inFile(`d.nodes.find((n) => n.id === "k").code === "1+1+5"`), gone = await until(`!${rec}.length`, 5000);
    ok("PB-code-kept", kept && still === "1+1" && inIt && gone, "code being typed in a note is kept by the page, not yet in the file; the tab closed, it's in the file and no longer kept apart", { open, kept, still, inIt, gone, rec: await ev(rec), file: (await file()).nodes });
    await ev(`(localStorage.removeItem("sb-hosts-v1"), true)`);
    await until(`!document.querySelector('#artifacts .tab-x[data-close="loc:machine:testtesttesttesttesttestte:/plan.board.json"]')`, 12000);
    await ev(`(window.__host.theirs("/plan.board.json", window.__before), true)`);
  }
  for (const [what, words, off, on] of [["the file no board for a moment", " Half read.", `window.__host.theirs("/plan.board.json", window.__whole.slice(0, 80))`, `window.__host.theirs("/plan.board.json", window.__whole)`],
    ["the place taking no changes for a moment", " Shut out.", `window.__host.readOnly(true)`, `window.__host.readOnly(false)`]]) {
    await dbl("plan.board.json"); await sleep(500); await editable();
    await until(`${node("b")}?.text`, 8000, inBoard);
    const began = await write("b", words);
    await ev(`(() => { const d = JSON.parse(window.__host.text("/plan.board.json")); (d.nodes.find((n) => n.id === "c") ?? {}).text = "An agent:" + ${JSON.stringify(words)}; window.__whole = JSON.stringify(d, null, 2); ${off}; return true; })()`);
    await sleep(600);
    await ev(`(${on}, true)`);
    await sleep(600); await editable();
    await press(`document.querySelector('#artifacts .tab-x[data-close="loc:machine:testtesttesttesttesttestte:/plan.board.json"]')`);
    ok("PB-half", began && await inFile(`d.nodes.find((n) => n.id === "b").text.includes(${JSON.stringify(words.trim())})`), `${what} while a note is written: its words are kept`, { began, file: (await file()).nodes.map((n) => n.text), line: await line() });
  }

  // (drawn on while the file is no board: asked, never written over what's there)
  await dbl("plan.board.json"); await sleep(500); await editable();
  await ev(`(() => { window.__whole = window.__host.text("/plan.board.json"); window.__host.theirs("/plan.board.json", "{ half"); return true; })()`);
  ok("PB-half-said", await until(`/isn't a whiteboard/.test(${shown}.querySelector('.place-head .saved').textContent)`, 5000), "a file that isn't a board any more: said, the board before it still shown", await line());
  await change(`d.nodes.find((n) => n.id === "a").text = "Over a half.";`);
  await sleep(1500);
  const bar = await ev(`document.querySelector('.pane-bar')?.innerText ?? ""`), half = await ev(`window.__host.text("/plan.board.json")`);
  ok("PB-half-asked", half === "{ half" && /changed/i.test(bar), "…drawn on then: asked, and not written over what's there", { half: half.slice(0, 60), bar });
  await ev(`(window.__host.theirs("/plan.board.json", window.__whole), true)`);
  await sleep(500);
  ok("PB-half-kept", (await ev(`window.__host.text("/plan.board.json") === window.__whole`)) && (await inBoard(`${node("a")}.text`)) === "Over a half.", "…a board again: still asked, both there");
  // (the answer was about the half: asked once more about the whole)
  for (let i = 0; i < 2; i++) { await ev(`([...document.querySelectorAll('.pane-bar button')].find((b) => /Keep mine/.test(b.textContent))?.click(), true)`); await sleep(1500); }
  ok("PB-half-mine", await inFile(`d.nodes.find((n) => n.id === "a").text === "Over a half."`), "…Keep mine: written", await file());
  // (its line down and up again, the same host: what the head says of it follows, though the file is the same)
  await dbl("plan.board.json"); await sleep(500); await editable();
  await ev(`(window.__host.line(false), true)`);
  const off1 = await until(`/Not connected/.test(${shown}?.querySelector('.place-head .saved')?.textContent ?? "")`, 4000);
  await ev(`(window.__host.line(true), true)`);
  ok("PB-line", off1 && (await until(`/^Saved$/.test(${shown}?.querySelector('.place-head .saved')?.textContent ?? "")`, 4000)), "a host connected again: the head no longer says otherwise", [off1, await line()]);
  // (Edit turned on by its button: nothing about a file it was exported to, for what's edited here is saved there)
  await inBoard(`(() => { const b = document.querySelector('[data-sbb="edit"]'); if (b.getAttribute("aria-pressed") === "true") b.click(); b.click(); return true; })()`);
  await sleep(300);
  ok("PB-words", await inBoard(`document.querySelector('[data-sbb="edit"]').getAttribute("aria-pressed") === "true" && !/not in the file/.test(document.body.innerText)`), "Edit turned on: it isn't said that changes stay out of the file");
  ok("PB-opened", await ev(`!${shown}.querySelector(".frame-opening")`), "the board drawn: no Opening… over it");
  await press(`document.querySelector('#artifacts .tab-x[data-close="loc:machine:testtesttesttesttesttestte:/plan.board.json"]')`);

  // (changes that can't be saved here (the board too large with them), kept in the frame to download: neither the tab
  //  closed nor the file renamed takes them away unasked; once discarded, both go on)
  {
    const tab = `document.querySelector('#artifacts .tab-x[data-close="loc:machine:testtesttesttesttesttestte:/large.board.json"]')`, keptBar = `document.getElementById("sbb-unsaved")`, bar = () => ev(`document.querySelector('.pane-bar:not([hidden])')?.innerText ?? ""`);
    await ev(`(window.__host.put("/large.board.json", JSON.stringify({ format: "sagebrush-board", version: 1, title: "Large", nodes: [{ id: "n0", text: "Large.", x: 0, y: 0 }], edges: [], images: { logo: { w: 8, h: 6, src: "data:image/png;base64," + "A".repeat(8 * 2 ** 20 - 3000) } } })), true)`);
    await dbl("large.board.json"); await sleep(500); await editable(60000);
    await until(`${node("n0")}?.text`, 30000, inBoard);
    await change(`d.nodes.find((n) => n.id === "n0").text = "Too much. ".repeat(500);`);
    const kept = await until(`!!${keptBar}`, 15000, inBoard), asks = await until(`(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })()`, 3000);
    await press(tab);
    const why = await until(`/Some of your changes to large\\.board\\.json couldn't be saved/.test(document.querySelector('.pane-bar:not([hidden])')?.innerText ?? "")`, 15000);
    ok("PB-kept-close", kept && asks && why && (await inBoard(`!!${keptBar}`).catch(() => false)), "changes that couldn't be saved: the tab isn't closed over them, nor the page left without a question", { kept, asks, bar: await bar(), log: await inBoard("JSON.stringify([sagebrushEdit.isEnded, sagebrushEdit.log.slice(-6)])").catch(String) });
    await ev(`(${row("large.board.json")}.focus(), true)`);
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "F2", code: "F2", windowsVirtualKeyCode: 113 });
    await need(`!!document.querySelector('#side-files-body input.ft-input')`, 5000);
    await ev(`(document.querySelector('#side-files-body input.ft-input').select(), true)`);
    await send("Input.insertText", { text: "larger.board.json" });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
    ok("PB-kept-rename", await until(`/Some of your changes to large\\.board\\.json couldn't be saved/.test(document.querySelector("#toast")?.textContent ?? "")`, 15000), "…nor its file renamed, which would begin the frame again", await ev(`document.querySelector("#toast")?.textContent`));
    // (another writer's change meanwhile, the board no longer to be edited: the frame isn't begun again over them)
    await ev(`(window.__host.readOnly(true), window.__host.theirs("/large.board.json", JSON.stringify({ format: "sagebrush-board", version: 1, title: "Large", nodes: [{ id: "n0", text: "Small now.", x: 0, y: 0 }], edges: [] })), true)`);
    await sleep(1500);
    ok("PB-kept-theirs", await inBoard(`!!${keptBar}`).catch(() => false), "…nor taken away by a change to the file", await line());
    await ev(`(window.__host.readOnly(false), true)`); await sleep(500);
    await inBoard(`(() => { for (let b; (b = ${keptBar}?.querySelector('[data-sbb="unsaved-discard"]')); ) b.click(); return true; })()`);
    ok("PB-kept-discarded", await until(`${node("n0")}?.text === "Small now."`, 20000, inBoard), "…discarded: the board as the file has it");
    await press(tab);
    ok("PB-kept-closed", await until(`!${shown}?.querySelector("iframe.board-frame")`, 15000), "…and the tab closes", await bar());
  }

  // (New whiteboard on the host: named by its file, ready to be drawn on)
  await ev(`([...document.querySelectorAll('#side-files-body .ft-row.ft-place')].find((r) => r.dataset.place === "machine:testtesttesttesttesttestte").querySelector('.ft-plus').click(), true)`);
  await need(`[...document.querySelectorAll('.ft-menu button')].some((b) => /New whiteboard/.test(b.textContent))`, 5000);
  await press(`[...document.querySelectorAll('.ft-menu button')].find((b) => /New whiteboard/.test(b.textContent))`);
  await need(`!!document.querySelector('#side-files-body input.ft-input')`, 5000);
  await sleep(100);
  await ev(`(document.querySelector('#side-files-body input.ft-input').focus(), true)`);
  await send("Input.insertText", { text: "ideas" });
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
  await need(`!!window.__host.text("/ideas.board.json")`, 8000);
  ok("PB-new-file", (await file("/ideas.board.json")).title === "ideas", "New whiteboard on a host: its title is its file's name", await file("/ideas.board.json"));
  if (!(await until(`/ideas/.test(${shown}?.querySelector('.place-head')?.textContent ?? "")`, 4000))) await dbl("ideas.board.json");
  await sleep(500); await editable();
  ok("PB-new", await until(`document.querySelector('[data-sbb="edit"]').getAttribute("aria-pressed") === "true" && ${top("title")}.textContent === "ideas"`, 10000, inBoard), "it opens ready to be drawn on");
  await shot("4-new");
  await change(`d.nodes.push({ id: "first", text: "First.", x: 0, y: 0 });`);
  ok("PB-new-saved", await inFile(`d.nodes[0]?.text === "First."`, "/ideas.board.json"), "and is saved");

  // (a file that isn't a board: said, and never written)
  await dbl("broken.board.json");
  ok("PB-broken", await until(`/isn't a whiteboard/.test(${shown}?.querySelector('.place-head .saved')?.textContent ?? "")`, 10000), "a file that isn't a board: said", await line());
  await ev(`(window.__host.theirs("/broken.board.json", ${JSON.stringify(board([{ id: "z", text: "Whole again.", x: 0, y: 0 }]))}), true)`);
  await sleep(300); await editable();
  ok("PB-mended", await until(`${node("z")}?.text === "Whole again."`, 15000, inBoard), "made a board again: shown, and editable");

  // (read only there: shown, and no Edit; an old board nobody named: its file's name)
  await ev(`(window.__host.theirs("/broken.board.json", ${JSON.stringify(board([{ id: "z", text: "Unnamed.", x: 0, y: 0 }], { title: "Untitled" }))}), window.__host.readOnly(true), true)`);
  ok("PB-readonly", await until(`window.sagebrushEdit?.isEnded !== false && ${node("z")}?.text === "Unnamed."`, 15000, inBoard), "a place that takes no changes: the board shown, not edited", await line());
  await ev(`(window.__host.readOnly(false), true)`);
  await sleep(300); await editable();
  ok("PB-untitled", await until(`${top("title")}.textContent === "broken"`, 10000, inBoard), "a board nobody named goes by its file's name");

  // (the page loaded again with a change the host never got: put back, and saved once the host is there)
  await ev(`(window.__host.away(true), true)`);
  await change(`d.nodes.find((n) => n.id === "z").text = "Not lost.";`);
  await sleep(1000);
  files.set("/broken.board.json", { b: board([{ id: "z", text: "Unnamed.", x: 0, y: 0 }], { title: "Untitled" }), v: 9 });
  asked = [];
  await load(false);
  if (!(await until(`/broken/.test(${shown}?.querySelector('.place-head')?.textContent ?? "")`, 5000))) await dbl("broken.board.json");
  ok("PB-reload", await inFile(`d.nodes[0].text === "Not lost."`, "/broken.board.json", 20000), "a reload with the host away: the change is kept in this browser, and saved once it's back", await file("/broken.board.json"));

  // (code in a whiteboard on a host: it runs in the frame, the engine's parts given by this page from the browser's cache;
  // a page that gives none: the frame's own way to the site)
  for (const [name, mode, want] of [["run-python", "Python", "391"], ["run-sage", "Sage", "193707721"], ["run-python-own", "Python, the page giving none", "392"]]) {
    const own = /own/.test(name);
    if (own) await ev(`(() => { const f = window.fetch; window.fetch = (u, ...r) => /\\/(engine|lib)\\//.test(String(u?.url ?? u)) ? Promise.reject(new TypeError("no")) : f(u, ...r); return true; })()`);
    engineAsked = [];
    if (name === "run-python") await ev(`(() => { window.__told = 0; const f = () => { if (/Code in this whiteboard runs in this browser, not on Test host\./.test(document.body.innerText)) { if (!window.__there) window.__told++; window.__there = true; } else window.__there = false; }; new MutationObserver(f).observe(document.body, { childList: true, subtree: true, characterData: true }); return true; })()`);
    await dbl(name + ".board.json");
    await need(`window.sagebrush?.board?.snapshot()?.doc?.title !== undefined && !!${node("c1")} && ${node("c1")}.code === ${JSON.stringify(JSON.parse(FILES[`/${name}.board.json`]).nodes[0].code)} && !!document.querySelector(".board-code-run")`, 20000, inBoard);
    await inBoard(`(document.querySelector(".board-code-run").click(), true)`);
    ok("PB-run-" + name, await until(`document.body.innerText.includes(${JSON.stringify(want)})`, 90000, inBoard), `code runs in a whiteboard on a host (${mode})`, await inBoard("document.body.innerText.slice(0, 400)").catch(String));
    const by = (f) => engineAsked.filter((x) => x.frame === f).map((x) => x.at);
    if (own) ok("PB-engine-own", by(true).some((x) => /\.wasm$/.test(x)), "the frame asks the site itself where the page gives it none", engineAsked);
    else ok("PB-engine-page-" + mode, by(true).length === 0 && by(false).some((x) => /\.wasm$/.test(x)), "the engine is asked for by the page, never by the frame", engineAsked);
  }

  // (where that code runs is said in the head, in room it has; and the files it writes are named on the board, to be had)
  {
    const note = `${shown}.querySelector(".place-head .place-note")`, bar = `document.getElementById("sbb-written")`;
    ok("PB-where-once", (await ev(`window.__told`)) === 1, "code run in three whiteboards of a host: said once that it runs in this browser, not there", await ev(`window.__told`));
    ok("PB-where-quiet", !(await inBoard(`!!${bar}`)), "code that writes no file: nothing is said of files");
    await dbl("broken.board.json");
    await need(`${shown}.querySelector(".place-name").textContent === "broken.board.json" && !${shown}.querySelector(".frame-opening")`);
    const height = await ev(`${shown}.querySelector(".place-head").offsetHeight`), none = await ev(`${note}.textContent`);
    await dbl("run-writes.board.json");
    ok("PB-where", none === "" && (await until(`${note}?.textContent === "Runs in this browser"`, 10000)) && (await ev(`(${note}.scrollWidth <= ${note}.clientWidth || ${note}.clientWidth > 90) && /runs in this browser, not on Test host\./.test(${note}.title) && ${shown}.querySelector(".place-head").offsetHeight === ${height}`)), "a whiteboard with code on a host: where it runs is said, as much as there's room for and whole in its title, and the head keeps its height", { none, height, now: await ev(`[${note}?.textContent, ${note}?.scrollWidth, ${note}?.clientWidth, ${shown}.querySelector(".place-head").offsetHeight]`) });
    await need(`${node("c1")}?.code.includes("out.csv") && !!document.querySelector(".board-code-run")`, 20000, inBoard);
    await inBoard(`(document.querySelector(".board-code-run").click(), true)`);
    await need(`document.body.innerText.includes("wrote 42")`, 90000, inBoard);
    ok("PB-wrote", await until(`/out\.csv/.test(${bar}?.textContent ?? "") && !/temporary/.test(${bar}.textContent)`, 5000, inBoard), "a file its code wrote is named there", await inBoard(`${bar}?.textContent ?? null`));
    await shot("6-wrote");
    const to = mkdtempSync(join(tmpdir(), "sb-agents-placeboard-dl-"));
    try {
      await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: to });
      await inBoard(`(${bar}.querySelector('[data-sbb="written-download"]').click(), true)`);
      for (let t = Date.now(); !existsSync(join(to, "out.csv")) && Date.now() - t < 10000; ) await sleep(50);
      ok("PB-wrote-had", existsSync(join(to, "out.csv")) && readFileSync(join(to, "out.csv"), "utf8") === "a,b\n1,2\n", "Download: the file as the code wrote it");
    } finally { rmSync(to, { recursive: true, force: true }); }
    await inBoard(`(${bar}.querySelector('[data-sbb="written-close"]').click(), document.querySelector(".board-code-run").click(), true)`);
    await sleep(1500);
    ok("PB-wrote-closed", await inBoard(`!${bar}`), "closed: it stays so as the same file is written again");
    ok("PB-wrote-host", (await ev(`window.__host.text("/out.csv")`)) === null, "nothing is put on the host by itself");
    // (on a narrow page the head keeps its height too)
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(500);
    const tall = (hide) => ev(`(() => { const n = ${note}, h = ${shown}.querySelector(".place-head"), was = n.textContent; if (${hide}) n.textContent = ""; const y = h.offsetHeight; n.textContent = was; return y; })()`);
    ok("PB-where-narrow", (await tall(true)) === (await tall(false)), "a narrow page: the head is as high with it as without", [await tall(true), await tall(false)]);
    await shot("7-narrow");
    await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  }

  // (opening: said over the frame until its page says the board is there, also when that page is slow to come)
  await send("Fetch.enable", { patterns: [{ urlPattern: "*/frame/board/*" }] });
  await dbl("plan.board.json");
  ok("PB-opening", await until(`getComputedStyle(${shown}?.querySelector(".frame-opening") ?? document.createElement("i")).opacity === "1"`, 5000), "a whiteboard slow to open says Opening…");
  await shot("5-opening");
  await send("Fetch.disable");

  ok("PB-exceptions", exceptions.length === 0, "no exceptions on the page", exceptions);
} catch (e) { fails++; console.log("FAIL", e.stack ?? e); } finally {
  chrome.kill(); server.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}
console.log(`${checks - fails}/${checks} passed, ${fails ? `${fails} FAILED` : "all passed"}`);
process.exit(fails ? 1 : 0);
