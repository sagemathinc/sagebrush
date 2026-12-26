// ci: web-browser/space order=60 runner=bun chrome
// A .space.json in the Agents chat, end to end in headless Chromium against the built site, served by web/serve.py and
// reached by DEV's name (the browser maps dev.sagebrush.space to this machine), where the 3D view is offered; paired as a person pairs it with a stand-in for sagebrush-agent that writes the file with
// the workspace verbs and shows it as an artifact, as the daemon does after workspace_write. Checks: the 3D view
// appears in the pane; a click's selection is written to the file as "selected"; the agent's next write shows up with
// the camera and selection kept; a selection that names no object of the space, or a too-long id, isn't written; an
// agent's write between a click and its saving is kept, the selection put on it; a note's HTML is only formatting;
// the pane reads no files for the view.
//   (after a site build: bun web/build.ts)   CHROME=chromium bun web/space/test-agents-space.mjs
// (condensed from web/agents/test-artifacts-kit.mjs: its pairing and stand-in)
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort, startServe } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : "")); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log("FAIL the suite didn't end in 240 s"); process.exit(1); }, 240_000).unref();

let server = null;
const sitePort = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const site = `http://dev.sagebrush.space:${sitePort}`;

// ---- the stand-in agent
let sock = null, nextId = 1;
const pending = new Map(), notes = [];
const daemon = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch(req, srv) {
    if (new URL(req.url).pathname === "/sagebrush" && srv.upgrade(req)) return;
    return new Response("not here", { status: 404 });
  },
  websocket: {
    message(ws, data) {
      const m = JSON.parse(String(data));
      if (m.method === "hello") {
        sock = ws;
        ws.send(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { protocol: 1, agent: { name: "Claude", client: "claude-agent-sdk", version: "0.3.0" }, wants: { folders: ["/"], write: true, run: false } } }));
      } else if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id);
        pending.delete(m.id);
        if (m.error) p.no(Object.assign(new Error(m.error.message), { code: m.error.data?.code }));
        else p.ok(m.result);
      } else if (m.method) notes.push(m);
    },
  },
});
const call = (method, params) => new Promise((ok_, no) => {
  if (!sock) return no(new Error("no page paired"));
  const id = "s" + nextId++;
  pending.set(id, { ok: ok_, no });
  sock.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
});
let conv = null, turnN = 0;
const event = (turn_id, e) => sock.send(JSON.stringify({ jsonrpc: "2.0", method: "turn.event", params: { conversation: conv, turn_id, event: e } }));
const textOf = (r) => (typeof r.content === "string" ? r.content : r.content?.text ?? JSON.stringify(r.content));

// ---- the browser (WebGL in software)
const profile = mkdtempSync(join(tmpdir(), "sb-space-agents-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--password-store=basic",
  "--host-resolver-rules=MAP dev.sagebrush.space 127.0.0.1", `--unsafely-treat-insecure-origin-as-secure=${site}`,
  "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1500,900", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
process.on("exit", () => { chrome.kill("SIGKILL"); server?.kill("SIGKILL"); });
const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
let targets;
for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (cdp.onopen = r));
let n = 0, loads = 0;
const waiting = new Map(), logs = [], contexts = [];
cdp.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
  else if (m.method === "Page.loadEventFired") loads++;
  else if (m.method === "Runtime.executionContextCreated") contexts.push(m.params.context);
  else if (m.method === "Runtime.exceptionThrown") logs.push("exception: " + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 300));
};
const send = (method, params = {}, ms = 30000) => Promise.race([new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); }), sleep(ms).then(() => ({ timeout: method }))]);
const ev = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500));
  return r.result?.value;
};
const until = async (expr, ms = 20000) => {
  for (const t = Date.now(); Date.now() - t < ms; ) { if (await ev(expr).catch(() => false)) return true; await sleep(100); }
  const page = await ev(`({ href: location.href, text: (document.body?.innerText ?? "").slice(0, 300) })`).catch((e) => String(e));
  throw new Error("timeout: " + expr + "\n  page: " + JSON.stringify(page) + "\n  logs: " + JSON.stringify(logs.slice(-8)));
};
// (in the view's own frame, as the viewer itself would post)
const inFrame = async (expr) => {
  const ctx = contexts.filter((c) => c.auxData?.isDefault && c.auxData?.frameId && c.auxData.frameId !== contexts[0]?.auxData?.frameId).at(-1);
  const r = await send("Runtime.evaluate", { contextId: ctx?.id, awaitPromise: true, returnByValue: true, expression: expr });
  return r.result?.value;
};
await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });

// ---- pair (a ?pair= link, Connect, Allow everything), then a chat
const before = loads;
const nav = await send("Page.navigate", { url: `${site}/agents/?pair=123-456&port=${daemon.port}` });
if (!nav?.frameId || nav.errorText) throw new Error("navigate: " + JSON.stringify(nav));
for (let t = Date.now(); loads === before && Date.now() - t < 20000; ) await sleep(50);
await until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Connect' && b.offsetParent)`);
await ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Connect' && b.offsetParent).click()`);
await until(`[...document.querySelectorAll('button')].some((b) => b.textContent === 'Allow' && b.offsetParent)`);
await ev(`(() => { const all = [...document.querySelectorAll('label')].find((l) => l.textContent.startsWith('Everything')).querySelector('input'); all.checked = true; all.dispatchEvent(new Event('change')); [...document.querySelectorAll('button')].find((b) => b.textContent === 'Allow').click(); })()`);
await until(`document.querySelector('#connect').textContent === 'Connected'`);
ok(true, "paired");
await ev(`document.querySelector('#new').click()`);
// (the message box: already being written in as the page leaves it, or a block to click)
await until(`!!document.querySelector('#editor .mb-block, #editor textarea')`);
if (!(await ev(`!!document.querySelector('#editor textarea')`))) {
  const [x, y] = await ev(`(() => { const r = document.querySelector('#editor .mb-block').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
}
await until(`!!document.querySelector('#editor textarea')`);
await ev(`document.querySelector('#editor textarea').focus()`);
await send("Input.insertText", { text: "Show me the space" });
await ev(`document.querySelector('#send').click()`);
for (let t = Date.now(); !notes.some((m) => m.method === "chat.message") && Date.now() - t < 5000; ) await sleep(50);
conv = notes.find((m) => m.method === "chat.message")?.params.conversation;
if (!conv) throw new Error("no chat.message from the page");

// ---- the agent writes a space (as workspace_write does) and the daemon shows it as an artifact
const path = "/intro.space.json";
const space = JSON.parse(readFileSync(join(here, "examples", "intro.space.json"), "utf8"));
await call("workspace.create", { path, content: { text: JSON.stringify(space, null, 1) } });
const t = `t${++turnN}`;
event(t, { type: "turn_started" });
event(t, { type: "text_delta", message: "m0", revision: 1, text: "Here it is in 3D." });
event(t, { type: "artifact", id: path, kind: "code", lang: "json", title: "intro.space.json", path, body: "" });
event(t, { type: "turn_finished", outcome: "completed" });
const W = `document.querySelector('#artifacts .pane-host:not([hidden]) .space-frame')?.contentWindow?.space3d`;
await until(`(${W})?.space?.nodes?.length === ${space.nodes.length}`, 30000);
ok(true, `the 3D view is shown in the pane (${space.nodes.length} objects)`);
ok(await ev(`performance.getEntriesByType("resource").some((r) => r.name.endsWith("/sagebrush-space3d.js"))`), "its chunk was fetched for it");
const box = await ev(`(() => { const r = document.querySelector('.space-frame').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })()`);
ok(box[0] > 500 && box[1] > 600, "the frame fills the pane", box);

// ---- the person selects an object: the agent reads it in the file
const pick = space.nodes.find((x) => x.kind === "code");
await ev(`(${W}).select(${JSON.stringify(pick.id)})`);
// (and the camera's flight to it over, 0.9 s: it stands still from frame to frame, however slow the machine)
await ev(`new Promise((r) => {
  const t = performance.now();
  let last = "", still = 0;
  const step = () => {
    const at = (${W}).camera.position.toArray().join();
    still = at === last && performance.now() - t > 1500 ? still + 1 : 0;
    last = at;
    if (still >= 5) r(true); else requestAnimationFrame(step);
  };
  step();
})`);
const read1 = await call("workspace.read", { path });
ok(JSON.parse(textOf(read1)).selected === pick.id, `the selection is in the file: "selected": ${JSON.stringify(pick.id)}`, JSON.parse(textOf(read1)).selected);
const camBefore = await ev(`(${W}).camera.position.toArray().map((x) => +x.toFixed(2))`);

// ---- the agent writes the space again (one more object, on the revision it read)
const next = { ...JSON.parse(textOf(read1)), nodes: [...space.nodes, { id: "added", kind: "note", title: "Added by the agent", text: "A new note with $\\frac{p}{q}$.\n\n<img src=x onerror=\"parent.__pwned = 1\"> <script>parent.__pwned = 2</script> <b>bold</b>" }] };
const w2 = await call("workspace.write", { path, content: { text: JSON.stringify(next, null, 1) }, base: read1.rev });
await until(`(${W})?.space?.nodes?.length === ${space.nodes.length + 1}`, 10000);
ok(true, "the agent's rewrite shows up in the view");
ok((await ev(`(${W}).selection?.id`)) === pick.id, "the selection is kept");
const camAfter = await ev(`(${W}).camera.position.toArray().map((x) => +x.toFixed(2))`);
ok(JSON.stringify(camAfter) === JSON.stringify(camBefore), "the camera is kept", [camBefore, camAfter]);

// ---- a note's Markdown: raw HTML only formatting, never a script
await ev(`(${W}).select("added")`);
const DOC = `document.querySelector('#artifacts .pane-host:not([hidden]) .space-frame').contentDocument`;
await until(`!!${DOC}.querySelector('[data-c="overlay"] .md b')`, 10000);
ok((await ev(`${DOC}.querySelector('[data-c="overlay"] .md b')?.textContent ?? null`)) === "bold", "a note's formatting HTML is kept");
await sleep(300);
ok((await ev(`window.__pwned ?? null`)) === null && (await ev(`${DOC}.querySelectorAll('[data-c="overlay"] .md script, [data-c="overlay"] .md [onerror]').length`)) === 0, "a note's script and handlers never run (nor are kept)");
let read2;
for (const start = Date.now(); Date.now() - start < 10000;) {
  read2 = await call("workspace.read", { path });
  if (JSON.parse(textOf(read2)).selected === "added") break;
  await sleep(150);
}
ok(JSON.parse(textOf(read2)).selected === "added" && JSON.parse(textOf(read2)).nodes.length === space.nodes.length + 1, "a new selection replaces it, and keeps the agent's objects");

// ---- a selection is written only when it names an object of the space shown
const post = (sel) => inFrame(`(window.parent.postMessage({ sagebrush: "space-select", version: 1, selection: ${JSON.stringify(sel)} }, location.origin), true)`);
await post({ id: "no-such-object" });
await sleep(1200);
ok(JSON.parse(textOf(await call("workspace.read", { path }))).selected === "added", "a selection naming no object of the space isn't written");
await post({ id: "x".repeat(2000) });
await sleep(1200);
ok(JSON.parse(textOf(await call("workspace.read", { path }))).selected === "added", "nor one with a 2,000-character id");
await post({ id: 7 });
await sleep(1200);
ok(JSON.parse(textOf(await call("workspace.read", { path }))).selected === "added", "nor one whose id isn't text");
await post(null);
await sleep(1200);
ok(JSON.parse(textOf(await call("workspace.read", { path }))).selected === null, "and none (null) is written as null");

// ---- the agent writes between a click and its saving: its write is kept, the selection put on it
const read3 = await call("workspace.read", { path });
await post({ id: pick.id });
const third = { ...JSON.parse(textOf(read3)), nodes: [...JSON.parse(textOf(read3)).nodes, { id: "later", kind: "note", title: "Written meanwhile" }] };
await call("workspace.write", { path, content: { text: JSON.stringify(third, null, 1) }, base: read3.rev });
await sleep(2000);
const after = JSON.parse(textOf(await call("workspace.read", { path })));
ok(after.nodes.some((x) => x.id === "later") && after.selected === pick.id, "the agent's newer write is kept, and the selection is on it", { selected: after.selected, n: after.nodes.length });

// ---- a selection held just before its write, the agent writing meanwhile: the write on the old revision is refused,
//      the file read again, and the selection put on the agent's newer text
await ev(`(async () => {
  const m = await import(new URL("/sagebrush-space3d.js", location.href).href);
  window.__held = false;
  m.SPACE3D_TESTING.beforeSelectionWrite = () => new Promise((r) => { window.__held = true; window.__release = () => { m.SPACE3D_TESTING.beforeSelectionWrite = null; r(); }; });
  return true;
})()`);
const read4 = await call("workspace.read", { path });
const held = space.nodes.find((x) => x.kind === "note").id;
await post({ id: held });
await until(`window.__held === true`, 10000);
const fourth = { ...JSON.parse(textOf(read4)), nodes: [...JSON.parse(textOf(read4)).nodes, { id: "newer", kind: "note", title: "Written while the selection waited" }] };
await call("workspace.write", { path, content: { text: JSON.stringify(fourth, null, 1) }, base: read4.rev });
await until(`(${W}).space.nodes.some((x) => x.id === "newer")`, 10000);
await ev(`(window.__release(), true)`);
await sleep(2000);
const after4 = JSON.parse(textOf(await call("workspace.read", { path })));
ok(after4.nodes.some((x) => x.id === "newer") && after4.selected === held, "a selection written on an old revision is refused, and made again on the agent's newer text, which is kept", { selected: after4.selected, newer: after4.nodes.some((x) => x.id === "newer") });

// ---- edits go to this file even after selection-only writes. Never replace a dirty view.
const press = (id) => ev(`${DOC}.querySelector('[data-c="${id}"]').click()`);
await press("edit");
await press("add");
await press("note");
await press("save");
await until(`!${W}.unsaved`, 10000);
const edited = await call("workspace.read", { path });
const written = JSON.parse(textOf(edited));
ok(written.nodes.length === after4.nodes.length + 1 && written.nodes.at(-1).groundPosition?.length === 2 && written.selected === held,
  "an edit is saved on the selected file's revision");
await press("delete");
await call("workspace.write", { path, content: { text: JSON.stringify({ ...written, title: "Another version" }) }, base: edited.rev });
await until(`!${DOC}.querySelector('[data-c="copy"]').hidden`, 10000);
ok(await ev(`(${W}).unsaved && (${W}).space.nodes.length === ${after4.nodes.length} && !${DOC}.querySelector('[data-c="save"]').disabled`),
  "an external change leaves the draft intact and offers Save a copy");
await press("save");
await until(`!${DOC}.querySelector('[data-c="save"]').disabled`, 10000).catch(() => false);
ok(JSON.parse(textOf(await call("workspace.read", { path }))).title === "Another version", "retry never overwrites the external revision");
await ev(`window.cleared = false;
  window.addEventListener("message", e => {
    if (e.data?.sagebrush === "space-select" && e.source === ${DOC}.defaultView && e.data.selection === null) window.cleared = true;
  })`);
await press("undo");
ok(await until(`!${W}.unsaved && ${W}.space.title === "Another version"`, 10000).catch(() => false),
  "undo after conflict shows the latest revision before Saved");
if (await ev(`${DOC}.querySelector('[data-c="tools"]').hidden`)) await press("edit");
await press("add");
await press("note");
ok(await ev(`${W}.unsaved && !${DOC}.querySelector('[data-c="save"]').disabled`), "Save enabled after conflict recovery");
await press("save");
const savedAgain = await until(`!${W}.unsaved`, 10000).catch(() => false);
const latest = JSON.parse(textOf(await call("workspace.read", { path })));
ok(!await ev("window.cleared") && latest.selected === held, "undo does not write the editor highlight over the file selection");
ok(savedAgain && latest.title === "Another version" && latest.nodes.length === written.nodes.length + 1,
  "next edit saves to the new revision", { savedAgain, title: latest.title, count: latest.nodes.length });
await press("edit");

// ---- a space closed right after a selection, before its delayed write: it is written
const chosen = async () => JSON.parse(textOf(await call("workspace.read", { path }))).selected;
const [one, two] = latest.nodes.filter((x) => x.kind === "note" && x.id !== held).map((x) => x.id);
// (the write of it slow, and an edit made in the view meanwhile: looked at again once it is written, and it stays open)
await ev(`(async () => {
  const m = await import(new URL("/sagebrush-space3d.js", location.href).href);
  window.__held = false;
  m.SPACE3D_TESTING.beforeSelectionWrite = () => new Promise((r) => { window.__held = true; window.__release = () => { m.SPACE3D_TESTING.beforeSelectionWrite = null; r(); }; });
  (${W}).select(${JSON.stringify(one)});
  setTimeout(() => document.querySelector('#artifacts [data-close]').click(), 130);
  return true;
})()`);
await until(`window.__held === true`, 10000);
if (await ev(`${DOC}.querySelector('[data-c="tools"]').hidden`)) await press("edit");
await press("add");
await press("note");
await ev(`(window.__release(), true)`);
for (let i = 0; i < 100 && (await chosen()) !== one; i++) await sleep(100); // (closing waits 3 s for the write, which may end after)
await until(`!(${W}) || !!document.querySelector('.pane-bar:not([hidden])')`, 10000);
const left = await ev(`({ open: !!${W}, nodes: (${W})?.space.nodes.length, unsaved: !!(${W})?.unsaved, bar: document.querySelector('.pane-bar:not([hidden])')?.textContent ?? "" })`).catch((e) => ({ error: String(e) }));
ok(left.open && left.unsaved && left.nodes === latest.nodes.length + 1 && /Unsaved changes in the 3D view/.test(left.bar) && (await chosen()) === one, "a space closed as its selection is still being written, an edit made meanwhile: it stays open with the edit, and says so", left);
await press("undo");
await until(`!(${W}).unsaved`, 10000);
await press("edit");
await ev(`((${W}).select(${JSON.stringify(two)}), setTimeout(() => document.querySelector('#artifacts [data-close]').click(), 130), true)`);
await until(`!document.querySelector('#artifacts .pane-host:not([hidden]) .space-frame')`);
await sleep(300);
ok((await chosen()) === two, "a space closed right after a selection: it is in the file", { chosen: await chosen(), two });

// ---- a .space.json larger than a space may be isn't read whole: the pane says so
//      (written by the person, in another tab: an agent's write is at most 8 MiB a call)
const bigPath = "/huge.space.json";
{
  const tab = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(site + "/")}`, { method: "PUT" }).then((r) => r.json());
  const c2 = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r) => (c2.onopen = r));
  let k = 0;
  const w2 = new Map();
  c2.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && w2.has(m.id)) { w2.get(m.id)(m.result ?? m.error); w2.delete(m.id); } };
  const ev2 = (expression) => Promise.race([new Promise((r) => { const id = ++k; w2.set(id, r); c2.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } })); }), sleep(30000).then(() => ({ timeout: true }))]);
  for (let t0 = Date.now(); Date.now() - t0 < 30000; await sleep(200)) if ((await ev2(`!!window.sagebrush?.workspace`))?.result?.value) break;
  const made = await ev2(`window.sagebrush.workspace.create(${JSON.stringify(bigPath)}, { content: JSON.stringify({ format: "sagebrush-space", version: 1, nodes: [{ id: "a", kind: "note", title: "a", text: "x".repeat(9 << 20) }] }) }).then(() => "made", (e) => String(e))`);
  ok(made?.result?.value === "made", "a 9 MiB .space.json is made in another tab", made);
  c2.close();
}
await ev(`(async () => {
  const m = await import(new URL("/sagebrush-space3d.js", location.href).href);
  window.__hows = [];
  m.SPACE3D_TESTING.reading = (p, d, how) => { if (d > 0) window.__hows.push([p, how?.method ?? null, how?.cap ?? null]); };
  return true;
})()`);
const t2 = `t${++turnN}`;
event(t2, { type: "turn_started" });
event(t2, { type: "artifact", id: bigPath, kind: "code", lang: "json", title: "huge.space.json", path: bigPath, body: "" });
event(t2, { type: "turn_finished", outcome: "completed" });
ok(await until(`/Too large to show \\(over 8 MiB\\)/.test(document.querySelector('#artifacts .pane-host:not([hidden]) .file-path')?.textContent ?? '')`, 20000).catch(() => false), "a 9 MiB .space.json: too large to show, and not read whole");
const sh = await ev(`window.__hows.filter((h) => h[0] === ${JSON.stringify(bigPath)})`);
ok(sh.length >= 1 && sh.every((h) => h[1] === "readUpTo" && h[2] === 8 << 20), "the .space.json is read with its bytes capped at 8 MiB (readUpTo), never whole", sh);

// ---- the pane reads no files for the view
const refused = await inFrame(`new Promise((res) => { const h = (e) => { if (e.data?.sagebrush === "space-file" && e.data.id === 7001) { removeEventListener("message", h); res(e.data.error ?? "read"); } };
  addEventListener("message", h); window.parent.postMessage({ sagebrush: "space-read", version: 1, id: 7001, path: "intro.space.json" }, location.origin);
  setTimeout(() => res("no answer"), 3000); })`);
ok(/only Open in 3D reads your files/.test(refused), "a read asked of the Agents pane is refused at once", refused);

// ---- the page into the browser's back/forward cache and back right after a selection: written, then the page loads
//      afresh (its file read by the new page: the stand-in isn't paired with that one); with an edit in the view not saved
//      the page stays
{
  const HIDE = `dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }))`, SHOW = `dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }))`;
  const t3 = `t${++turnN}`;
  event(t3, { type: "turn_started" });
  event(t3, { type: "artifact", id: path, kind: "code", lang: "json", title: "intro.space.json", path, body: "" });
  event(t3, { type: "turn_finished", outcome: "completed" });
  const shown = `(${W})?.space?.nodes?.length === ${latest.nodes.length}`;
  // (selected at once, before the viewer selects what the file names: the person's selection stays)
  await until(shown, 30000);
  await ev(`(window.__old = true, (${W}).select(${JSON.stringify(one)}), setTimeout(() => { ${HIDE}; ${SHOW}; }, 130), true)`);
  const row = `document.querySelector('#side-files-body .ft-row[data-place="browser"][data-path="${path}"]')`;
  // (in front again, over the tab opened above: Files draws in the page's frames, and a hidden page has none)
  await send("Page.bringToFront");
  await until(`!window.__old && !!${row}`, 30000);
  await ev(`(${row}.click(), true)`);
  await until(shown, 30000);
  ok(await until(`(${W}).selection?.id === ${JSON.stringify(one)}`, 5000).catch(() => false), "back from the browser's cache right after a selection: it is in the file", { now: await ev(`(${W}).selection?.id ?? null`), one });
  await ev(`(window.__old = true, true)`);
  await press("edit"); await press("add"); await press("note");
  await until(`(${W}).unsaved`);
  await ev(`(${HIDE}, ${SHOW}, true)`);
  await sleep(2500);
  ok(await ev(`!!window.__old && (${W})?.unsaved && /older copy of the page.*isn't saved/.test(document.querySelector("#older-copy").textContent)`), "with an edit in the view not saved, the page stays with it and says so");
}

if (logs.length) console.log("page logs:", logs.slice(-10));
ok(!logs.some((l) => l.startsWith("exception")), "no page errors", logs.slice(-3));
daemon.stop(true);
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
