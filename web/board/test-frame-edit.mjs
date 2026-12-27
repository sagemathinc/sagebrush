// ci: web-runner order=100 runner=bun chrome
// The frame's editing side in a real frame (web/board/edit-channel.ts, page.ts; web/board-host-protocol.md,
// "Editing"): a parent page on another origin plays the host, with the host's own merge and checks
// (editState, bundled for the page).  Without edit: true, no Edit.  Granted: an edit made in the frame reaches
// the host as changes with their was, passes its checks, and is saved; a change made elsewhere is shown;
// editing ended with keepUnsaved: Edit left, the unsaved changes kept in a bar, downloadable (one object URL
// live at a time) and discardable.
// Build web/dist first, then
//   python3 web/serve.py 8765 &   bun web/board/test-frame-edit.mjs
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const site = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const shots = process.env.SB_SHOTS ?? "";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) failed++; };

const BOARD = JSON.stringify({ format: "sagebrush-board", version: 1, title: "Editing", nodes: [
  { id: "a", text: "hello", x: 0, y: 0, w: 200, h: 80 },
  { id: "b", text: "other", x: 300, y: 0, w: 200, h: 80 },
] });
const PAGED = JSON.stringify({ format: "sagebrush-board", version: 1, pages: [
  { id: "first", nodes: JSON.parse(BOARD).nodes }, { id: "next", nodes: [] },
] });
const ARROWS = JSON.stringify({ ...JSON.parse(BOARD),
  nodes: [...JSON.parse(BOARD).nodes, { id: "c", text: "third", x: 0, y: 260, w: 200, h: 80 }],
  edges: [{ from: "a", to: "b", label: "ab" }, { from: "a", to: "c", label: "ac" }, { from: "b", to: "c", label: "bc" }],
});
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const BOARD_PIC = JSON.stringify({ format: "sagebrush-board", version: 1, title: "Editing", images: { pic: { w: 1, h: 1, src: PNG } }, nodes: [
  { id: "a", text: "with a picture", image: "pic", x: 0, y: 0, w: 200, h: 120 },
  { id: "b", text: "b0", x: 300, y: 0, w: 200, h: 120 },
] });
// (pictures by reference: one the host holds, named by its bytes' SHA-256, as the frame names them)
const PNG_REF = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const nameOfBytes = async (b) => "i" + [...new Uint8Array(await crypto.subtle.digest("SHA-256", b)).slice(0, 16)].map((x) => x.toString(16).padStart(2, "0")).join("");
const REF_NAME = await nameOfBytes(Buffer.from(PNG_REF, "base64"));
const BOARD_REF = JSON.stringify({ format: "sagebrush-board", version: 1, title: "Editing", images: { [REF_NAME]: { w: 1, h: 1 } }, nodes: [
  { id: "a", text: "a picture by reference", image: REF_NAME, x: 0, y: 0, w: 200, h: 120 },
  { id: "b", text: "b0", x: 300, y: 0, w: 200, h: 120 },
] });
const NONCE = crypto.randomUUID();
// (the host's merge, for the page)
const built = await Bun.build({ entrypoints: [join(import.meta.dir, "edit-state.ts")], target: "browser", format: "esm" });
if (!built.success) throw new Error("edit-state.ts didn't build: " + built.logs.join("; "));
const editStateJs = await built.outputs[0].text();
const parent = createServer((req, res) => {
  if (req.url === "/edit-state.js") { res.writeHead(200, { "content-type": "text/javascript" }); return res.end(editStateJs); }
  res.writeHead(200, { "content-type": "text/html" });
  res.end(`<!doctype html><title>host</title><body style="margin:0;overflow:hidden">
<script type="module">
import { editState } from "/edit-state.js";
window.got = []; window.mode = "save";
const ref = location.search.includes("ref=1");
const text = location.search.includes("arrows=") ? ${JSON.stringify(ARROWS)} : location.search.includes("pages=1") ? ${JSON.stringify(PAGED)} : ref ? ${JSON.stringify(BOARD_REF)} : location.search.includes("pic=1") ? ${JSON.stringify(BOARD_PIC)} : ${JSON.stringify(BOARD)}, grant = !location.search.includes("edit=0");
// (the host's pictures, and those this channel may name: the board's as posted, and those put and checked)
const pictures = new Map(), allowed = new Set();
if (ref) { pictures.set(${JSON.stringify(REF_NAME)}, { type: "image/png", bytes: Uint8Array.from(atob(${JSON.stringify(PNG_REF)}), (c) => c.charCodeAt(0)).buffer }); allowed.add(${JSON.stringify(REF_NAME)}); }
const st = window.st = editState(text, ref ? { pictures: "by-reference", pictureAllowed: (n) => allowed.has(n) } : {});
let rev = 0, port = null, granted = false;
window.rev = () => "r" + rev;
const f = document.createElement("iframe");
f.style.cssText = "width:100vw;height:100vh;border:0;display:block";
f.src = ${JSON.stringify(site + "frame/board/")} + "#sb-nonce=" + ${JSON.stringify(NONCE)};
document.body.append(f);
window.post = (m, t) => port.postMessage(m, t ?? []);
// (a change made elsewhere, sent as a remote)
window.remote = (changes) => { const r = st.remote(changes); if (!r.ok) throw new Error(r.message); const base = "r" + rev; post({ sagebrush: "remote", version: 1, base, revision: "r" + ++rev, changes }); };
window.holdGets = false;
const heldGets = [];
window.releaseGets = () => { window.holdGets = false; for (const m of heldGets.splice(0)) answer(m); };
// (a picture the host has, by its own rules, given to this channel: for a remote change naming it)
window.hostPicture = async (b64) => { const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer; const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), name = "i" + [...d.slice(0, 16)].map((x) => x.toString(16).padStart(2, "0")).join(""); pictures.set(name, { type: "image/png", bytes }); allowed.add(name); return name; };
window.answer = async (m) => {
  if (m.sagebrush === "imagePut") {
    if (mode === "refusePut") return post({ sagebrush: "refused", version: 1, id: m.id, message: "Your picture quota is spent.", reason: "quota" });
    const d = new Uint8Array(await crypto.subtle.digest("SHA-256", m.bytes)), name = "i" + [...d.slice(0, 16)].map((x) => x.toString(16).padStart(2, "0")).join("");
    if (name !== m.name) return post({ sagebrush: "refused", version: 1, id: m.id, message: "not that picture", reason: "invalid" });
    pictures.set(name, { type: m.type, bytes: m.bytes });
    allowed.add(name);
    return post({ sagebrush: "imageSaved", version: 1, id: m.id, name });
  }
  if (m.sagebrush === "imageGet" && window.holdGets) return heldGets.push(m);
  if (m.sagebrush === "imageGet") {
    const images = [], missing = [];
    for (const n of m.names) { const p = allowed.has(n) && pictures.get(n); if (p) images.push({ name: n, type: p.type, bytes: p.bytes.slice(0) }); else missing.push(n); }
    return post({ sagebrush: "images", version: 1, id: m.id, images, missing, more: [] }, images.map((i) => i.bytes));
  }
  if (m.sagebrush === "resync") return post({ sagebrush: "replace", version: 1, revision: "r" + ++rev, text: JSON.stringify(st.board()), answered: [] });
  if (m.sagebrush !== "edit" || mode === "hold") return;
  const a = st.apply(m, Date.now());
  if (!a.ok) return post({ sagebrush: "refused", version: 1, id: m.id, message: a.message, ...(a.retryAfter ? { retryAfter: a.retryAfter } : {}) });
  const base = "r" + rev;
  post({ sagebrush: "saved", version: 1, id: m.id, base, revision: "r" + ++rev, changes: a.changes, dropped: a.dropped });
};
addEventListener("message", (e) => {
  if (e.source !== f.contentWindow) return;
  got.push({ ready: e.data });
  if (e.data?.sagebrush !== "ready" || granted) return;
  granted = true;
  const ch = new MessageChannel();
  port = ch.port1;
  port.onmessage = (ev) => { got.push({ port: ev.data }); answer(ev.data); };
  f.contentWindow.postMessage({ sagebrush: "board", version: 1, text, name: "e.board.json", revision: "r0", ...(grant ? { edit: true } : {}), ...(ref ? { pictures: "by-reference" } : {}) }, "*", [ch.port2]);
});
</script></body>`);
}).listen(0, "127.0.0.1");
await new Promise((r) => parent.once("listening", r));
const parentUrl = `http://127.0.0.1:${parent.address().port}/`;

let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-fedit-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--js-flags=--expose-gc", `--remote-debugging-port=${port}`, "--window-size=1100,760", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
if (!port) port = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(100); } }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const waiting = new Map(); const errors = [];
// (each frame's main world, by its frame id; and frames in processes of their own, by session)
const contexts = new Map(), sessions = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
  if (m.method === "Runtime.executionContextCreated" && m.params.context.auxData?.isDefault) contexts.set(m.params.context.auxData.frameId, { id: m.params.context.id, session: m.sessionId });
  if (m.method === "Target.attachedToTarget" && m.params.targetInfo.type === "iframe") {
    sessions.push(m.params.sessionId);
    send("Runtime.enable", {}, m.params.sessionId).catch(() => {});
    send("Runtime.runIfWaitingForDebugger", {}, m.params.sessionId).catch(() => {});
  }
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? JSON.stringify(m.params.exceptionDetails));
};
// (an answer that never comes, the page or the browser gone, fails by name instead of leaving node nothing to wait for)
const send = (method, params = {}, sessionId, ms = 60000) => new Promise((resolve, reject) => { const id = ++n, timer = setTimeout(() => { waiting.delete(id); reject(new Error(`${method}: no answer within ${ms / 1000} s`)); }, ms); waiting.set(id, (r) => { clearTimeout(timer); resolve(r); }); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
const evalIn = async (expression, sessionId, contextId) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, ...(contextId ? { contextId } : {}) }, sessionId);
  if (r?.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description ?? JSON.stringify(r.exceptionDetails)).slice(0, 300) + " in: " + expression.slice(0, 300));
  return r?.result?.value;
};
const top = (e) => evalIn(e);
const until = async (f, ms = 60000) => { const t = Date.now(); for (;;) { const v = await f().catch(() => null); if (v) return v; if (Date.now() - t > ms) return null; await sleep(200); } };
// the frame's main world (its own globals, the board's page)
async function frameEval() {
  return until(async () => {
    for (const s of sessions) if ((await evalIn("location.pathname", s).catch(() => null)) === "/frame/board/") return (e) => evalIn(e, s);
    const tree = await send("Page.getFrameTree");
    const child = tree.frameTree.childFrames?.[0]?.frame, c = child && contexts.get(child.id);
    return c && !c.session ? (e) => evalIn(e, undefined, c.id) : null;
  }, 30000);
}
async function shot(name) {
  if (!shots) return;
  const r = await send("Page.captureScreenshot", { format: "png" });
  await Bun.write(join(shots, name), Buffer.from(r.data, "base64"));
}
const sent = (kind) => top(`JSON.stringify(got.filter((g) => g.port?.sagebrush === ${JSON.stringify(kind)}).map((g) => g.port))`).then(JSON.parse);
const $ = (part) => `document.querySelector('[data-sbb="${part}"]')`;

const edits = () => top(`JSON.stringify(got.filter((g) => g.port?.sagebrush === "edit").map((g) => g.port))`).then(JSON.parse);
const textOf = (id) => `(sagebrush.board.snapshot().doc.nodes.find((n) => n.id === ${JSON.stringify(id)})?.text)`;

try {
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });

  // no edit: true: the board shows, with no Edit
  await send("Page.navigate", { url: parentUrl + "?edit=0" });
  let frame = await frameEval();
  check(!!(await until(() => frame("document.title.startsWith('Editing')"))), "a host that doesn't grant editing: the board shows");
  await sleep(1000);
  check(await frame(`${$("edit")}.hidden`), "and offers no Edit");

  // granted
  contexts.clear();
  await send("Page.navigate", { url: parentUrl });
  frame = await frameEval();
  check(!!(await until(() => frame("document.title.startsWith('Editing') && !!window.sagebrushEdit"))), "a host that grants editing: the board shows, editing taken");
  check(await frame(`!${$("edit")}.hidden && !${$("edit")}.disabled`), "Edit offered");

  // an edit in the frame: to the host, with its was, merged by the host's own checks, saved
  await frame(`sagebrush.board.edit((d) => { d.nodes.find((n) => n.id === "a").text = "hello world"; })`);
  check(!!(await until(async () => (await edits()).length === 1, 10000)), "the edit reaches the host");
  const e1 = (await edits())[0];
  const c1 = e1.changes.find((c) => c.key.id === "a");
  check(e1.base === "r0" && c1?.fields.text === "hello world" && c1?.was.text === "hello", "with what it changed and what that was: " + JSON.stringify(c1));
  check(!!(await until(() => top(`st.board().nodes.find((n) => n.id === "a").text === "hello world"`))), "merged into the host's board");
  check(!!(await until(() => frame(`sagebrushEdit.revision === "r1" && sagebrushEdit.pending === 0`))), "saved: the frame at the host's revision, nothing pending");

  // a change made elsewhere: shown
  await top(`remote([{ op: "set", key: { type: "item", page: "", id: "b" }, fields: { text: "changed elsewhere" } }])`);
  check(!!(await until(() => frame(`${textOf("b")} === "changed elsewhere"`), 10000)), "a change made elsewhere: shown in the frame");
  check(await frame(`${textOf("a")} === "hello world"`), "the frame's own saved change still there");

  // editing ended with keepUnsaved: Edit left, the unsaved change kept, downloadable, discardable
  await top(`mode = "hold"`);
  await frame(`sagebrush.board.edit((d) => { d.nodes.find((n) => n.id === "a").text = "not saved yet"; })`);
  check(!!(await until(async () => (await edits()).length === 2, 10000)), "a second edit sent, the host holding it");
  await top(`post({ sagebrush: "editing", version: 1, allowed: false, message: "The history is full.", reason: "history-full", keepUnsaved: true })`);
  check(!!(await until(() => frame(`${$("edit")}.disabled && !!document.getElementById("sbb-unsaved")`))), "keepUnsaved: Edit left and disabled, the unsaved change kept in a bar");
  check(await frame(`document.getElementById("sbb-unsaved").textContent.includes("The history is full.")`), "the bar says why");
  // (Download: a Blob from parts, one object URL live at a time; an earlier one revoked: the hardening review's check 3)
  await frame(`(() => { window.__blobs = []; window.__revoked = []; const c = URL.createObjectURL.bind(URL), r = URL.revokeObjectURL.bind(URL); URL.createObjectURL = (b) => { const u = c(b); __blobs.push([u, b]); return u; }; URL.revokeObjectURL = (u) => { __revoked.push(u); r(u); }; })()`);
  await frame(`${$("unsaved-download")}.click()`);
  await frame(`${$("unsaved-download")}.click()`);
  const dl = await frame(`(async () => { const t = JSON.parse(await __blobs[0][1].text()); return { n: __blobs.length, firstRevoked: __revoked.includes(__blobs[0][0]), view: t.view?.nodes?.find((n) => n.id === "a")?.text, tx: t.transactions?.[0]?.[0]?.fields?.text, was: t.transactions?.[0]?.[0]?.was?.text }; })()`);
  check(dl?.n === 2 && dl.firstRevoked && dl.view === "not saved yet" && dl.tx === "not saved yet" && dl.was === "hello world", "Download: the board as seen and the transaction with its was; the earlier URL revoked: " + JSON.stringify(dl));
  check(!!(await until(() => frame(`__revoked.includes(__blobs[1][0])`), 5000)), "...and the last one revoked once handed over");
  await frame(`${$("unsaved-discard")}.click()`);
  check(!!(await until(() => frame(`!document.getElementById("sbb-unsaved") && sagebrushEdit.totals().bytes === 0`))), "Discard: the bar gone, nothing held");
  // Keep an edit's starting point while the host delivers a new revision.
  contexts.clear();
  await send("Page.navigate", { url: parentUrl + "?pages=1" });
  frame = await frameEval();
  await until(() => frame("!!window.sagebrushEdit && !!window.sagebrush?.board?.snapshot().doc?.pages"));
  if (!await frame(`${$("edit")}.getAttribute("aria-pressed") === "true"`)) await frame(`${$("edit")}.click()`);
  await sleep(400);
  const point = text => frame(`(() => {
    const el = [...document.querySelectorAll("#board *")].reverse().find(e => e.textContent.trim() === ${JSON.stringify(text)});
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  const mouse = (type, p, clickCount = 1) => send("Input.dispatchMouseEvent", { type, ...p, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount });
  const change = async (id, fields) => {
    const rev = await top(`(remote([{ op:"set", key:{ type:"item", page:"first", id:${JSON.stringify(id)} }, fields:${JSON.stringify(fields)} }]), rev())`);
    if (!await until(() => frame(`sagebrushEdit.revision === "${rev}"`), 5000)) throw Error("host update did not arrive");
  };
  const both = test => until(async () => await top(`(n => ${test})(st.board().pages[0].nodes)`) &&
    await frame(`!sagebrushEdit.pending && (n => ${test})(sagebrush.board.snapshot().doc.pages[0].nodes)`), 5000);
  const start = await point("hello"), drop = { x: start.x + 90, y: start.y + 40 };
  await mouse("mousePressed", start); await mouse("mouseMoved", drop);
  await change("b", { text: "new words" });
  await mouse("mouseReleased", drop);
  check(await both('n[0].x > 0 && n[1].text === "new words"'), "a host update during a drag keeps the drop and the update");

  await frame("sagebrush.board.edit(d => { d.pages[0].nodes[0].title = 'My title'; })");
  if (!await both('n[0].title === "My title"')) throw Error("title edit not saved");
  await change("a", { y: 130 });
  await frame('document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }))');
  check(await both('!n[0].title && n[0].y === 130'), "undo after a host update removes only the local title");

  const note = await point("new words");
  for (const c of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, note, c);
  if (!await until(() => frame("document.activeElement.matches('textarea, [contenteditable=true]')"))) throw Error("note did not open");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "End", code: "End", windowsVirtualKeyCode: 35, modifiers: 2 });
  await send("Input.insertText", { text: " typed" });
  await change("b", { title: "Host", text: "More new words" });
  await frame(`${$("pgnext")}.click()`);
  check(await both('n[1].title === "Host" && n[1].text === "More new words typed"') && await frame("sagebrush.board.snapshot().page === 1"),
    "switching pages keeps both ends of a note and the host's title");

  // Each time start afresh. The host removes the first arrow while the second is selected.
  for (const action of ["label", "delete", "undo"]) {
    contexts.clear();
    await send("Page.navigate", { url: parentUrl + "?arrows=" + action });
    frame = await frameEval();
    if (!await until(() => frame("window.sagebrush?.board?.snapshot().doc?.edges?.length === 3"))) throw Error("missing arrows");
    if (!await frame(`${$("edit")}.getAttribute("aria-pressed") === "true"`)) await frame(`${$("edit")}.click()`);
    const remote = async changes => {
      const rev = await top(`(remote(${JSON.stringify(changes)}), rev())`);
      if (!await until(() => frame(`sagebrushEdit.revision === "${rev}"`))) throw Error("missing host write");
    };
    const saved = test => until(async () => await top(`(d => ${test})(st.board())`) &&
      await frame(`!sagebrushEdit.pending && (d => ${test})(sagebrush.board.snapshot().doc)`), 5000);
    if (action === "undo") {
      await frame("sagebrush.board.edit(d => { d.nodes.shift(); d.edges.splice(0, 2); })");
      if (!await saved('d.nodes.length === 2 && d.edges.length === 1')) throw Error("delete did not arrive");
      await remote([{ op: "set", key: { type: "item", page: "", id: "new" }, fields: { parent: "", pos: 2, text: "added" }, create: true }]);
      await until(() => frame("sagebrush.board.snapshot().doc.nodes.length === 3"));
      await frame('document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }))');
      check(await saved('d.nodes.map(n => n.id).join() === "a,b,c,new" && d.edges.map(e => e.label).join() === "ab,ac,bc"'),
        "undo a deletion after an unrelated append restores the note and arrows in order");
      // A genuinely conflicting move cannot be undone. The preceding step still can.
      await frame("sagebrush.board.edit(d => { d.title = 'Mine'; })");
      await frame("sagebrush.board.edit(d => { d.nodes.find(n => n.id === 'b').x = 80; })");
      if (!await saved('d.title === "Mine" && d.nodes.find(n => n.id === "b").x === 80')) throw Error("move did not arrive");
      await remote([{ op: "set", key: { type: "item", page: "", id: "b" }, fields: { x: 120 } }]);
      await until(() => frame("sagebrush.board.snapshot().doc.nodes.find(n => n.id === 'b').x === 120"));
      for (let i = 0; i < 2; i++) await frame('document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }))');
      check(await saved('d.title === "Editing" && d.nodes.find(n => n.id === "b").x === 120'), "after a conflict a second undo can still take back the title");
      continue;
    }
    const pt = await frame(`(() => {
      const s = sagebrush.board.snapshot(), r = document.getElementById("board").getBoundingClientRect();
      const e = s.edges.find(x => x.src === 1), c = s.camera;
      return { x: r.x + (e.lx - c.x) * c.z, y: r.y + (e.ly - c.y) * c.z };
    })()`);
    for (const clickCount of action === "label" ? [1, 2] : [1]) for (const type of ["mousePressed", "mouseReleased"])
      await send("Input.dispatchMouseEvent", { type, ...pt, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount });
    if (action === "label") {
      if (!await until(() => frame('document.activeElement.value === "ac"'), 4000)) throw Error("wrong label opened");
      await send("Input.insertText", { text: " typed" });
    }
    await remote([{ op: "delete", key: { type: "edge", page: "", id: JSON.stringify(["a", "b", 1]) } }]);
    await until(() => frame("sagebrush.board.snapshot().doc.edges.length === 2"));
    const key = action === "label" ? "Enter" : "Delete";
    await send("Input.dispatchKeyEvent", { type: "keyDown", key, code: key, windowsVirtualKeyCode: key === "Enter" ? 13 : 46 });
    check(await saved(`d.edges.map(e => e.label).join() === "${action === "label" ? "ac typed,bc" : "bc"}"`),
      "arrow " + action + " still affects ac after the host removes ab");
  }
  // a board with a picture, kept inline by the host: an edit sends it with its bytes, and the host's board keeps them
  contexts.clear();
  await send("Page.navigate", { url: parentUrl + "?pic=1" });
  frame = await frameEval();
  await until(() => frame("!!window.sagebrushEdit && !!document.querySelector('img')"));
  await frame(`sagebrush.board.edit((d) => { d.nodes.find((n) => n.id === "a").text = "edited"; })`);
  check(!!(await until(() => top(`st.board().nodes[0].text === "edited"`), 10000)), "a board with a picture: the edit saved");
  const pics = await top(`(() => { const b = st.board(); return { refs: b.nodes.map((n) => n.image).filter(Boolean), images: Object.fromEntries(Object.entries(b.images ?? {}).map(([k, v]) => [k, String(v.src ?? "").slice(0, 22)])) }; })()`);
  check(pics.refs.length === 1 && pics.refs.every((r) => pics.images[r]?.startsWith("data:image/png")), "every picture the host's board names has its bytes: " + JSON.stringify(pics));

  // the correctness review's CORR-FRAMEEDIT-1, in the real frame: an action on a board whose picture is still being read (held: the
  // first action after a load reads the board's picture, which the editor renamed by its content), then (a) a
  // disjoint remote change: only the user's changes sent, the host keeps both; (b) keepUnsaved: the action kept in
  // the download
  // (held where any way of reading a picture as a data: URL goes: FileReader)
  const hold = `(() => { window.__hold = new Promise((r) => (window.__release = r)); const orig = FileReader.prototype.readAsDataURL; FileReader.prototype.readAsDataURL = function (b) { window.__hold.then(() => orig.call(this, b)); }; })()`;
  const freshPictureBoard = async () => {
    contexts.clear();
    await send("Page.navigate", { url: parentUrl + "?pic=1" });
    const f = await frameEval();
    await until(() => f("!!window.sagebrushEdit && !!document.querySelector('img')"));
    return f;
  };
  frame = await freshPictureBoard();
  await frame(hold);
  const editsBefore = (await edits()).length;
  await frame(`sagebrush.board.edit((d) => { d.nodes.find((x) => x.id === "a").text = "user edit"; })`);
  await sleep(500);
  await top(`remote([{ op: "set", key: { type: "item", page: "", id: "b" }, fields: { text: "remote edit" } }])`);
  await until(() => frame(`${textOf("b")} === "remote edit"`), 10000);
  await frame(`__release()`);
  check(!!(await until(() => top(`st.board().nodes.find((n) => n.id === "a").text === "user edit" && st.board().nodes.find((n) => n.id === "b").text === "remote edit"`), 10000)), "(a) a remote change while the action's picture is read: the host keeps both edits");
  const sentA = (await edits()).slice(editsBefore);
  check(sentA.length >= 1 && !sentA.some((e) => e.changes.some((c) => c.key.id === "b")), "...and the edit holds only the user's changes: " + JSON.stringify(sentA.map((e) => e.changes.map((c) => c.key.id))));
  frame = await freshPictureBoard();
  await frame(hold);
  await frame(`sagebrush.board.edit((d) => { d.nodes.find((x) => x.id === "a").text = "kept edit"; })`);
  await sleep(500);
  await top(`post({ sagebrush: "editing", version: 1, allowed: false, message: "The history is full.", reason: "history-full", keepUnsaved: true })`);
  await frame(`__release()`);
  await until(() => frame(`!!document.getElementById("sbb-unsaved")`), 10000);
  const keptB = await frame(`(async () => { const c = sagebrushEdit.copies().at(-1); if (!c) return null; const t = JSON.parse(await sagebrushEdit.download(c.id).blob.text()); return { n: t.transactions.length, a: t.transactions.flat().find((x) => x.key.id === "a")?.fields?.text, view: t.view?.nodes?.find((x) => x.id === "a")?.text }; })()`);
  check(keptB?.n >= 1 && keptB.a === "kept edit" && keptB.view === "kept edit", "(b) keepUnsaved while the action's picture is read: the action kept, in the download and its view: " + JSON.stringify(keptB));

  // pictures by reference: the frame says it can; the board's picture fetched and shown; a picture added is put,
  // and saved by the host, before the edit that names it; the edit carries no bytes; a picture refused (quota): no
  // edit names it, and the frame says why
  contexts.clear();
  await send("Page.navigate", { url: parentUrl + "?ref=1" });
  frame = await frameEval();
  check(!!(await until(() => top(`!!got.find((g) => g.ready?.sagebrush === "ready")?.ready?.pictures?.includes("by-reference")`), 15000)), "ready says the frame takes pictures by reference");
  check(!!(await until(() => frame(`!!window.sagebrushPictures && [...document.querySelectorAll('img')].some((i) => i.src.startsWith("blob:") && i.naturalWidth === 1)`), 15000)), "the board's picture fetched from the host (imageGet) and shown");
  check(await top(`got.some((g) => g.port?.sagebrush === "imageGet" && g.port.names.includes(${JSON.stringify(REF_NAME)}))`), "...asked for by its name");
  const added = await frame(`(async () => { const b = await (await fetch("${PNG}")).blob(); const n = await sagebrushImages.put(b); await sagebrush.board.edit((d) => { d.images = { ...(d.images ?? {}), [n]: { w: 1, h: 1 } }; d.nodes.push({ id: "q", image: n, text: "", x: 300, y: 0, w: 100, h: 100 }); }); return n; })()`);
  check(!!(await until(() => top(`!!st.board().images?.[${JSON.stringify(added)}] && !st.board().images[${JSON.stringify(added)}].src`), 10000)), "a picture added: the edit naming it saved, the board naming it only");
  const order = await top(`(() => { const i = got.findIndex((g) => g.port?.sagebrush === "imagePut" && g.port.name === ${JSON.stringify(added)}), e = got.findIndex((g) => g.port?.sagebrush === "edit" && JSON.stringify(g.port.changes).includes(${JSON.stringify(added)})); return { i, e, dataUrl: got.some((g) => g.port?.sagebrush === "edit" && JSON.stringify(g.port).includes("data:")) }; })()`);
  check(order.i >= 0 && order.e > order.i && !order.dataUrl, "its imagePut came before the edit naming it, and no edit carries a data: URL: " + JSON.stringify(order));
  // CORR-PICREF-1: a picture of the user's, its bytes still being read, and a remote change meanwhile: its imagePut
  // still sent, the edit taken by the host (never marked as the host's by the board the frame shows)
  const PNG_P1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const p1 = await frame(`(async () => { const b = await (await fetch("data:image/png;base64,${PNG_P1}")).blob(); const n = await sagebrushImages.put(b); const im = sagebrushImages, orig = im.blob.bind(im); window.__p1 = new Promise((r) => (window.__p1go = r)); im.blob = async (x) => { if (x === n) await window.__p1; return orig(x); }; await sagebrush.board.edit((d) => { d.images = { ...(d.images ?? {}), [n]: { w: 1, h: 1 } }; const a = d.nodes.find((x) => x.id === "a"); a.text = "a with a new picture"; a.image = n; }); return n; })()`);
  await sleep(400);
  await top(`remote([{ op: "set", key: { type: "item", page: "", id: "b" }, fields: { text: "remote while reading" } }])`);
  await until(() => frame(`${textOf("b")} === "remote while reading"`), 10000);
  await frame(`__p1go()`);
  check(!!(await until(() => top(`!!st.board().images?.[${JSON.stringify(p1)}] && st.board().nodes.find((n) => n.id === "a").text === "a with a new picture"`), 10000)), "a remote change while a new picture is read: its imagePut sent, the edit taken");
  check(await top(`got.some((g) => g.port?.sagebrush === "imagePut" && g.port.name === ${JSON.stringify(p1)}) && st.board().nodes.find((n) => n.id === "b").text === "remote while reading"`), "...and the host keeps the remote change");
  // CORR-PICREF-2: a remote change naming a picture this browser doesn't hold, its imageGet held: the user, on the
  // board still shown, changes only a; the host keeps both
  const P2 = await top(`hostPicture(${JSON.stringify(PNG_REF.slice(0, 40) + "AAAAAElFTkSuQmCC")})`);
  await top(`(() => { window.holdGets = true; const b = st.board(); remote([{ op: "set", key: { type: "doc", page: "", id: "" }, fields: { images: { ...(b.images ?? {}), [${JSON.stringify(P2)}]: { w: 1, h: 1 } } } }, { op: "set", key: { type: "item", page: "", id: "b" }, fields: { text: "remote with a picture", image: ${JSON.stringify(P2)} } }]); })()`);
  await until(() => top(`got.some((g) => g.port?.sagebrush === "imageGet" && g.port.names.includes(${JSON.stringify(P2)}))`), 10000);
  check(await frame(`${textOf("b")} !== "remote with a picture"`), "while its picture is fetched (held), the frame still shows the board before the remote change");
  await frame(`sagebrush.board.edit((d) => { d.nodes.find((x) => x.id === "a").text = "edited while fetching"; })`);
  await sleep(600);
  await top(`releaseGets()`);
  check(!!(await until(() => top(`st.board().nodes.find((n) => n.id === "a").text === "edited while fetching" && st.board().nodes.find((n) => n.id === "b").text === "remote with a picture"`), 10000)), "the host keeps both: the user's change to a, and the remote change to b");
  check(!!(await until(() => frame(`${textOf("b")} === "remote with a picture" && ${textOf("a")} === "edited while fetching"`), 10000)), "...and the frame then shows both");

  await top(`mode = "refusePut"`);
  const edits0 = (await edits()).length;
  const refused = await frame(`(async () => { const b = new Blob([Uint8Array.from(atob("${PNG_REF}"), (c) => c.charCodeAt(0)).slice(0, 60), new Uint8Array([1, 2, 3])], { type: "image/png" }); const n = await sagebrushImages.put(b); await sagebrush.board.edit((d) => { d.images = { ...(d.images ?? {}), [n]: { w: 1, h: 1 } }; d.nodes.push({ id: "r", image: n, text: "", x: 500, y: 0, w: 100, h: 100 }); }); return n; })()`);
  await sleep(2000);
  const afterRefused = await frame(`({ shown: !!sagebrush.board.snapshot().doc.images?.[${JSON.stringify(refused)}], said: document.body.innerText.includes("A picture couldn't be saved") })`);
  check((await edits()).length === edits0 && !afterRefused.shown && afterRefused.said, "a picture the host refuses (quota): no edit names it, the action not taken, and said: " + JSON.stringify(afterRefused));

  // a host that never answers, the same near-limit field changed over and over (LIMIT-9B5-1's acceptance):
  // Edit paused before the bound, nothing lost, the totals exact, the heap within a constant times the bound
  contexts.clear();
  await send("Page.navigate", { url: parentUrl });
  frame = await frameEval();
  await until(() => frame("!!window.sagebrushEdit && !!window.gc"));
  await top(`mode = "hold"`);
  const heap = () => frame("(() => { gc(); gc(); return performance.memory.usedJSHeapSize; })()");
  const base = await heap();
  let made = 0;
  for (let i = 0; i < 40; i++) {
    const r = await frame(`(async () => { if (sagebrushEdit.isPaused) return "paused"; const before = sagebrushEdit.pending; await sagebrush.board.edit((d) => { d.nodes.find((n) => n.id === "a").text = String(${i} % 10).repeat(300000); }); return sagebrushEdit.pending > before ? "taken" : "not"; })()`);
    if (r === "paused") break;
    if (r === "taken") made++;
    await sleep(300);
  }
  const st1 = await frame(`(() => { const t = sagebrushEdit.totals(); return { paused: sagebrushEdit.isPaused, t, pending: sagebrushEdit.pending, edit: ${$("edit")}.disabled }; })()`);
  const held = await heap();
  check(st1.paused && st1.edit && st1.t.bytes <= 8 * 2 ** 20 && st1.t.bytes > 7 * 2 ** 20 && st1.pending === made, "a silent host: Edit paused before the bound, every change made still held: " + JSON.stringify({ ...st1, made }));
  check(held - base < 6 * 8 * 2 ** 20, "the heap within 6 times the bound of where it began: " + JSON.stringify({ base, held, mb: Math.round((held - base) / 2 ** 20) }));
  await top(`post({ sagebrush: "editing", version: 1, allowed: false, message: "Can't take more now.", keepUnsaved: true })`);
  await until(() => frame(`!!document.getElementById("sbb-unsaved")`));
  const before = await heap();
  await frame(`(() => { window.__big = []; const c = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { __big.push(b); return c(b); }; })()`);
  await frame(`${$("unsaved-download")}.click()`);
  const after = await heap();
  const parsed = await frame(`(async () => { const t = JSON.parse(await __big[0].text()); return { n: t.transactions.length, view: t.view.nodes.find((n) => n.id === "a").text.length }; })()`);
  check(parsed.n === made && parsed.view === 300000, "the download holds every transaction, and the view: " + JSON.stringify(parsed));
  check(after - before < 2 ** 20, "making it kept no second copy in the heap: " + JSON.stringify({ before, after, kb: Math.round((after - before) / 1024) }));
  check(errors.length === 0, "no exceptions" + (errors.length ? ": " + errors.slice(0, 3).join(" | ") : ""));
} finally {
  ws.close(); chrome.kill(); parent.close();
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
