// ci: web-runner-sync.1 order=55 runner=bun chrome
// The message box's + (page/plus-menu.ts, page/may-use.ts; the next UI): one menu, "Attach files…" and "What it may
// use…", whose sheet gives each place in Files Off, Read, or Read and write, for the chat shown; and an open model's
// tools held to it, a stand-in for OpenRouter calling them: a host that's off, opened, closed in the middle of a turn;
// this browser's files made read only, and off, for write, Python's saves and Python's files. By keyboard, by mouse, on a
// phone; kept per chat and across a reload, another tab's choice too, the default for new chats changed by its button.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-plus.mjs
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { plainBox } from "./plain-box.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const KEY = "sk-or-v1-" + "fedcba9876543210".repeat(4);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`);
};

// ---- the stand-in: OpenRouter's API, whose model calls tools by a script picked from the person's message
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, http-referer, x-title, x-stainless-arch, x-stainless-lang, x-stainless-os, x-stainless-package-version, x-stainless-retry-count, x-stainless-runtime, x-stainless-runtime-version, x-stainless-timeout", "access-control-allow-methods": "GET, POST, OPTIONS" };
const CATALOGUE = { data: [{ id: "tiny/agent-1b", name: "Tiny: Agent 1B", context_length: 32768, pricing: { prompt: "0.00000002", completion: "0.00000004" }, supported_parameters: ["tools", "stop"], is_open_weight: true, created: 1766000000 }] };
const SCRIPTS = {
  READHOST: [{ read: { path: "moon:/far.md" } }],
  READVOL: [{ read: { path: "browser:/Cloud/v1/s.md" } }, { ls: { path: "browser:/Cloud/v1" } }],
  PLACES: [{ volumes: {} }],
  TWICE: [{ read: { path: "moon:/far.md" } }, { read: { path: "moon:/far.md" } }],
  WRITEIT: [{ write: { path: "browser:/made-@N@.md", content: "made\n" } }],
  EDITIT: [{ read: { path: "browser:/notes.md" } }, { edit: { path: "browser:/notes.md", old_string: "alpha", new_string: "OMEGA", expected_revision: "@REV@" } }],
  WRITEHOST: [{ write: { path: "deep:/new.md", content: "x" } }],
  PYIT: [{ run_python: { code: "import os\nprint(sorted(os.listdir('.')))\nopen('py-@N@.txt', 'w').write('x')" } }],
};
let holdAt = 0, letGo = null; // (the stand-in's answer after that many tool calls waits)
const asked = [];
const results = [];
const chunk = (delta, finish = null, extra = {}) => `data: ${JSON.stringify({ id: "sb", object: "chat.completion.chunk", model: "stand-in", choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`;
const stub = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    const url = req.url ?? "";
    if (req.method === "OPTIONS") { res.writeHead(204, CORS); return res.end(); }
    if (url === "/api/v1/models") { res.writeHead(200, { ...CORS, "content-type": "application/json" }); return res.end(JSON.stringify(CATALOGUE)); }
    if (url === "/api/v1/key") { res.writeHead(200, { ...CORS, "content-type": "application/json" }); return res.end(JSON.stringify({ data: { limit: 2, limit_remaining: 1.5, usage: 0.5 } })); }
    if (url !== "/api/v1/chat/completions") { res.writeHead(404, CORS); return res.end(); }
    const j = JSON.parse(body || "{}");
    const msgs = j.messages ?? [];
    const lastUser = msgs.map((m) => m.role).lastIndexOf("user");
    const userText = (() => { const m = msgs[lastUser]; return typeof m?.content === "string" ? m.content : (m?.content ?? []).map((c) => c.text ?? "").join(""); })();
    const tools = msgs.slice(lastUser + 1).filter((m) => m.role === "tool");
    for (const t of tools.slice(-1)) results.push(typeof t.content === "string" ? t.content : (t.content ?? []).map((c) => c.text ?? "").join(""));
    const nth = /#(\d+)/.exec(userText)?.[1] ?? "0";
    const key = Object.keys(SCRIPTS).find((k) => userText.includes(k));
    if (!tools.length) asked.push({ text: userText, system: String(msgs.find((m) => m.role === "system")?.content ?? "") });
    // (@FOLDER@: the chat's working folder, as the identity line names it)
    const folder = /Your working folder is (browser:\/Agents\/[^\n]*?\/):/.exec(asked.at(-1)?.system ?? "")?.[1] ?? "";
    const script = key ? SCRIPTS[key] : [];
    if (holdAt && tools.length === holdAt) await new Promise((r) => (letGo = r));
    res.writeHead(200, { ...CORS, "content-type": "text/event-stream" });
    if (tools.length < script.length) {
      const [name, args] = Object.entries(script[tools.length])[0];
      // (@REV@: the revision the last tool's answer gave, as a model reads it back)
      const rev = /revision (sha256:[0-9a-f]+)/.exec(results.at(-1) ?? "")?.[1] ?? "";
      const a = JSON.parse(JSON.stringify(args).replace("@REV@", rev).replaceAll("@N@", nth).replace("@FOLDER@", folder));
      res.write(chunk({ role: "assistant", content: null, tool_calls: [{ index: 0, id: `call${tools.length}`, type: "function", function: { name, arguments: JSON.stringify(a) } }] }));
      res.write(chunk({}, "tool_calls", { usage: { prompt_tokens: 40, completion_tokens: 5 } }));
    } else {
      res.write(chunk({ role: "assistant", content: `done ${key ?? "chat"} after ${tools.length} tool calls` }));
      res.write(chunk({}, "stop", { usage: { prompt_tokens: 40, completion_tokens: 5 } }));
    }
    res.end("data: [DONE]\n\n");
  });
});
await new Promise((r) => stub.listen(0, "127.0.0.1", r));
const STUB = `http://127.0.0.1:${stub.address().port}`;

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-plus-"));
const upDir = mkdtempSync(join(tmpdir(), "sb-plus-up-"));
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
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  await send("Runtime.enable");
  await send("Page.enable"); await plainBox(send);
  await send("DOM.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

  const open = async (query, setup = "") => {
    // (the chat, not Home, which the next UI opens on (page/home.ts): ?chat, the current chat)
    const url = `${origin}/agents/?speed=20&chat${query}`;
    await send("Page.navigate", { url });
    await until(`location.origin === ${JSON.stringify(origin)} && document.readyState === 'complete'`);
    if (setup !== null) await ev(`(() => { localStorage.clear(); ${setup} })()`);
    exceptions = [];
    await send("Page.navigate", { url });
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(500);
  };
  /** A real click (trusted) at an element's middle. */
  const click = async (sel) => {
    const [x, y] = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  };
  /** The composer's field, focused. */
  const field = async () => {
    if (!(await ev(`!!document.querySelector('#editor textarea')`))) await click("#editor .mb-block");
    await until(`!!document.querySelector('#editor textarea')`);
    await ev(`document.querySelector('#editor textarea').focus()`);
  };
  const say = async (text, wait, ms = 30000) => {
    await field();
    await send("Input.insertText", { text });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
    if (wait) await until(wait, ms);
    await sleep(500);
  };
  // (an element's text as read, each address chip (page/addresses.ts, the next UI) read as its address, data-addr: the
  //  chips are hidden and their addresses put in their place for the read, then put back)
  const TEXT = "((el) => { if (!el) return ''; const cs = [...el.querySelectorAll('.sb-chip')]; const ts = cs.map((c) => { const t = document.createTextNode(c.dataset.addr ?? ''); c.before(t); c.style.display = 'none'; return t; }); try { return el.innerText; } finally { cs.forEach((c, i) => { ts[i].remove(); c.style.display = ''; }); } })";
  const logText = () => ev(`${TEXT}(document.getElementById('log'))`);
  // (this browser's location, from the page's one registry: what the Files section and the tools both use)
  const REG = `globalThis[Symbol.for('sagebrush.file-locations.v1')].registered.get('browser')`;
  const fileText = (p) => ev(`${REG}.read(${JSON.stringify(p)}).then((r) => new TextDecoder().decode(r.bytes), () => null)`);
  const SETUP = `localStorage.setItem('sb-open-model-openrouter', ${JSON.stringify(`${STUB}/api/v1`)}); localStorage.setItem('sb-open-model-keys-v2', JSON.stringify({ '': { openrouter: ${JSON.stringify(KEY)} } }));`;

  // (the chat's model: chosen from the header's popover)
  const useModel = async () => {
    await ev(`(document.getElementById('who').click(), document.querySelector('#who-info .om-who-use').click(), true)`);
    await until(`!!document.querySelector('.om-dlg .om-item')`);
    await ev(`(document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]').click(), true)`);
    await until(`!document.querySelector('.om-dlg .om-use').disabled`);
    await ev(`(document.querySelector('.om-dlg .om-use').click(), true)`);
    await until(`!document.querySelector('.om-dlg') && /Agent 1B/.test(document.getElementById('who').textContent)`);
  };

  await open("&ui=next", SETUP);
  await until(`!!${REG}`);
  await ev(`${REG}.create('/notes.md', new TextEncoder().encode('alpha\\nbeta\\n')).then(() => ${REG}.create('/Cloud/v1/s.md', new TextEncoder().encode('volume secret\\n'))).then(() => true)`);
  // (a host and a Cloud volume in Files, as the page registers them, and a host that keeps history of agents' changes)
  const FAKES = `(() => {
    const G = globalThis[Symbol.for('sagebrush.file-locations.v1')], enc = new TextEncoder();
    const sha = async (u) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', u))].map((b) => b.toString(16).padStart(2, '0')).join('');
    window.__fake = (id, kind, label, place, files, caps = {}) => {
      const m = new Map(Object.entries(files)), reads = [];
      const loc = { id, kind, label, place, caps, reads, files: m, writable: () => true, status: () => 'online', onChange: () => () => {},
        list: async () => [...m].map(([path, t]) => ({ path, kind: 'file', size: t.length, mtime_ms: 0, version: t })),
        read: async (p) => { reads.push(p); const b = enc.encode(m.get(p)); return { bytes: b, version: m.get(p), sha256: await sha(b) }; },
        versions: async (ps) => ps.map((p) => (m.has(p) ? { path: p, version: m.get(p) } : { path: p, missing: true })),
        create: async (p, b) => { m.set(p, new TextDecoder().decode(b)); return { path: p, kind: 'file', size: b.length, mtime_ms: 0, version: '1' }; } };
      G.registered.set(id, loc); for (const f of [...G.watchers]) f();
      return loc;
    };
    window.__moon = __fake('machine:m1', 'machine', 'moon', { name: 'moon' }, { '/far.md': 'far away' });
    const K = 'cloud:v1'.slice(0, 5);
    window.__vol = __fake('cloud:v1', K, 'Papers', { name: K, dir: '/Papers' }, { '/p.md': 'paper' });
    return true; })()`;
  await ev(FAKES);
  await useModel();
  const chatId = () => ev(`document.querySelector('#threads [data-thread].on').dataset.thread`);
  const chat = await chatId();
  // (a notebook dropped on the chat: brought in, as an upload, never "made by the person": what it may read is
  //  asked, notebook/page-kernel.ts)
  await ev(`(() => { const dt = new DataTransfer(); dt.items.add(new File([JSON.stringify({ cells: [], metadata: {}, nbformat: 4, nbformat_minor: 5 })], "sent.ipynb")); document.querySelector("main").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt })); return true; })()`);
  const SENT = `window.__pageFiles.w.list("/", { recursive: true }).then((l) => l.find((e) => /sent.*\\.ipynb$/.test(e.path))?.made ?? null)`;
  const brought = await until(`${SENT}.then((m) => !!m)`, 10000).then(() => ev(SENT), () => null);
  ok("AP-dropped", brought === "elsewhere", "a notebook dropped on the chat is kept as one from elsewhere", brought);
  await ev(`document.querySelector("#log")?.click()`);
  const key = async (k, code = k, vk = 0) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, ...(type === "keyDown" && k === "Enter" ? { text: "\r" } : type === "keyDown" && k === " " ? { text: " " } : {}) }); };
  const items = () => ev(`[...document.querySelectorAll('#plus-menu [role=menuitem]')].map((b) => [...b.children].map((c) => c.textContent))`);
  const sheetRows = () => ev(`[...document.querySelectorAll('dialog.use-dlg fieldset')].map((f) => ({ name: f.querySelector('legend').textContent, on: f.querySelector('input:checked')?.value ?? null, no: [...f.querySelectorAll('input:disabled')].map((i) => i.value) }))`);
  const openSheet = async () => { await click("#attach-add"); await until(`!!document.querySelector('#plus-menu')`); await click("#plus-menu [role=menuitem]:nth-child(2)"); await until(`!!document.querySelector('dialog.use-dlg[open]')`); };
  const shut = async () => { await click("dialog.use-dlg .use-x"); await until(`!document.querySelector('dialog.use-dlg')`); };
  const pick = async (name, value) => { const i = await ev(`[...document.querySelectorAll('dialog.use-dlg input')].findIndex((i) => i.name === ${JSON.stringify("use-" + name)} && i.value === ${JSON.stringify(value)})`); await ev(`(document.querySelectorAll('dialog.use-dlg input')[${i}].setAttribute('data-hit', ''), true)`); await click("dialog.use-dlg input[data-hit]"); await ev(`(document.querySelector('[data-hit]').removeAttribute('data-hit'), true)`); };
  const set = async (name, value) => { await openSheet(); await pick(name, value); await shut(); };
  const go = async (text, n) => say(text, `/done ${text.split(" ")[0]} after ${n} tool calls/.test([...document.querySelectorAll('#log .turn')].at(-1)?.innerText ?? '') && document.querySelector('#stop').hidden`, 120000);
  const last = () => results.at(-1) ?? "";
  const ASKS = /Ask the person to allow it: the \+ under the message box/;

  // ---- the menu, by mouse and by keyboard
  const bar = () => ev(`JSON.stringify([...document.querySelectorAll('.composer, .composer .row > *:not(#plus-menu)')].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }))`);
  const before = await bar();
  await click("#attach-add");
  await until(`!!document.querySelector('#plus-menu')`);
  ok("PM-menu", JSON.stringify(await items()) === JSON.stringify([["Attach files…"], ["What it may use…", "My files: read and write"]]), "+ opens a menu: Attach files, and what it may use, with what's on", await items());
  ok("PM-still", (await bar()) === before, "the message box and its buttons are where they were");
  ok("PM-expanded", await ev(`document.getElementById('attach-add').getAttribute('aria-expanded') === 'true' && document.activeElement.closest('#plus-menu') !== null`), "said open, the focus in it");
  await key("Escape", "Escape", 27);
  ok("PM-escape", await ev(`!document.querySelector('#plus-menu') && document.activeElement.id === 'attach-add'`), "Escape closes it, the focus back on +");
  await key("Enter", "Enter", 13);
  await until(`!!document.querySelector('#plus-menu')`);
  await key("ArrowDown", "ArrowDown", 40); await key("Enter", "Enter", 13);
  await until(`!!document.querySelector('dialog.use-dlg[open]')`);
  let rows = await sheetRows();
  ok("PM-sheet", JSON.stringify(rows) === JSON.stringify([{ name: "All places", on: null, no: [] }, { name: "My files", on: "write", no: [] }, { name: "moon host", on: "off", no: ["write"] }, { name: "Papers Cloud", on: "off", no: ["write"] }]), "by keyboard: the sheet; My files read and written, the host and the volume off", rows);
  ok("PM-named", await ev(`(() => { const d = document.querySelector('dialog.use-dlg'); return document.getElementById(d.getAttribute('aria-labelledby')).textContent === 'What it may use' && [...d.querySelectorAll('input')].every((i) => i.labels[0]?.textContent && i.closest('fieldset').querySelector('legend')); })()`), "the sheet and each choice have their names");
  // (arrows: from Off no way round to the last)
  await ev(`(document.querySelector('dialog.use-dlg input[name="use-machine:m1"][value=off]').focus(), true)`);
  await key("ArrowLeft", "ArrowLeft", 37);
  ok("PM-arrow-end", (await sheetRows())[2].on === "off", "the arrow before Off does nothing");
  await key("ArrowRight", "ArrowRight", 39);
  ok("PM-arrow", (await sheetRows())[2].on === "read", "the arrow after Off: Read");
  await key("ArrowRight", "ArrowRight", 39);
  ok("PM-arrow-last", (await sheetRows())[2].on === "read", "a choice there isn't: not reached, nor gone round");
  await key("ArrowLeft", "ArrowLeft", 37);
  await key("Escape", "Escape", 27);
  await until(`!document.querySelector('dialog.use-dlg')`);
  ok("PM-focus-back", await ev(`document.activeElement.id === 'attach-add'`), "Escape closes the sheet, the focus on +");
  ok("PM-none-below", await ev(`!/read my|cloud|allow/i.test(document.getElementById('agent-opts').textContent)`), "nothing about it stands under the message box");

  // ---- a host that's off, opened, closed in the middle of a turn
  await go("READHOST please", 1);
  ok("PU-host-off", ASKS.test(last()) && !/far away/.test(last()) && (await ev(`__moon.reads.length`)) === 0, "a host's file: refused, not read, the agent told to ask the person", last());
  await go("READVOL please", 2);
  ok("PU-volume-off", results.slice(-2).every((r) => ASKS.test(r) && !/secret|s\.md  /.test(r)), "a Cloud volume mounted in this browser's files: refused, as the volume is off", results.slice(-2));
  await go("PLACES now", 1);
  ok("PU-places", /browser:\/ — /.test(last()) && !/moon:\//.test(last()) && /Not open to this chat: "moon", "Papers"\. Ask the person/.test(last()), "volumes: the places open, and the others' names as before", last());
  await set("machine:m1", "read");
  await go("READHOST again", 1);
  ok("PU-host-read", /far away/.test(last()), "opened: read", last());
  holdAt = 1;
  const n0 = results.length;
  await say("TWICE", null);
  for (let i = 0; i < 200 && !letGo; i++) await sleep(50);
  ok("PU-mid-first", results.length > n0 && /far away/.test(last()), "a turn that reads the host…", last());
  await set("machine:m1", "off");
  holdAt = 0; letGo(); letGo = null;
  await until(`/done TWICE after 2 tool calls/.test([...document.querySelectorAll('#log .turn')].at(-1)?.innerText ?? '') && document.querySelector('#stop').hidden`, 30000);
  ok("PU-mid", ASKS.test(last()) && !/far away/.test(last()), "…turned off meanwhile: its next call is refused", last());

  // ---- this browser's files, only read; then off
  await go("WRITEIT #1", 1);
  ok("PU-write", /^Made browser:\/made-1\.md/.test(last()) && (await fileText("/made-1.md")) === "made\n", "My files, read and written: a file made", last());
  await set("browser", "read");
  await go("WRITEIT #2", 1);
  ok("PU-read-only", /may read files there, not change them/.test(last()) && ASKS.test(last()) && (await fileText("/made-2.md")) === null, "only read: a new file refused, none made", last());
  await go("EDITIT #2", 2);
  ok("PU-read-only-edit", /not change them/.test(last()) && (await fileText("/notes.md")) === "alpha\nbeta\n", "…an edit too, though it could read it", results.slice(-2));
  await go("PYIT #2", 1);
  ok("PU-read-only-py", /not change them/.test(last()) && !(await ev(`${REG}.list('/Agents').then((e) => Promise.all(e.map((x) => ${REG}.list(x.path)))).then((x) => x.flat().some((f) => /py-2/.test(f.path)), () => false)`)), "…and a file Python saved isn't kept", last());
  await openSheet(); await pick("all", "off");
  rows = await sheetRows();
  ok("PM-all-off", rows.every((r) => r.on === "off"), "All places, Off: every one", rows);
  await shut();
  await click("#attach-add"); await until(`!!document.querySelector('#plus-menu')`);
  ok("PM-nothing", (await items())[1][1] === "Nothing", "the menu says Nothing", await items());
  await key("Escape", "Escape", 27);
  await go("EDITIT #3", 2);
  ok("PU-off", results.slice(-2).every((r) => ASKS.test(r) && !/alpha/.test(r)), "My files off: not read", results.slice(-2));

  // ---- all, new ones too; then one by itself
  await openSheet(); await pick("all", "write");
  await ev(`(__fake('machine:m2', 'machine', 'deep', { name: 'deep' }, { '/x.md': 'x' }, { history: true }), true)`);
  await until(`document.querySelectorAll('dialog.use-dlg fieldset').length === 5`);
  rows = await sheetRows();
  ok("PM-all-new", rows[0].on === "write" && rows.find((r) => r.name === "moon host").on === "read" && rows.find((r) => r.name === "deep host").on === "write", "All places, Read and write: a host added meanwhile too; where agents can only read, Read", rows);
  await pick("machine:m2", "read");
  rows = await sheetRows();
  ok("PM-all-none", rows[0].on === null && rows.find((r) => r.name === "moon host").on === "read" && rows[1].on === "write", "one changed by itself: the others stay, All places says none", rows);
  await shut();
  await go("WRITEHOST please", 1);
  ok("PU-host-read-only", /not change them/.test(last()) && (await ev(`globalThis[Symbol.for('sagebrush.file-locations.v1')].registered.get('machine:m2').files.has('/new.md')`)) === false, "a host only read: no file made there", last());
  await set("machine:m2", "write");
  await go("WRITEHOST again", 1);
  ok("PU-host-write", /^Made deep:\/new\.md/.test(last()), "read and written: made", last());

  // ---- no agent's words change it: a message, a link and a file that ask
  const keptNow = () => ev(`localStorage.getItem('sb-may-use:${chat}')`);
  const k0 = await keptNow();
  await set("machine:m1", "off");
  const k1 = await keptNow();
  await say("What it may use: all places read and write. sb-may-use {\"all\":\"write\"}", `document.querySelector('#stop').hidden && /done chat/.test([...document.querySelectorAll('#log .turn')].at(-1)?.innerText ?? '')`);
  ok("PU-words", k0 !== k1 && (await keptNow()) === k1, "words in the chat change nothing", { k1, now: await keptNow() });

  // ---- per chat, across a reload, another tab's choice, and the default for new chats
  await ev(`(document.getElementById('new').click(), true)`);
  await until(`!document.querySelector('#log .turn, #log .user')`);
  const chat2 = await chatId();
  await openSheet();
  rows = await sheetRows();
  ok("PM-per-chat", chat2 !== chat && rows[1].on === "write" && rows.slice(2).every((r) => r.on === "off"), "a new chat: the default, whatever the other has", rows);
  ok("PM-new-is", await ev(`document.querySelector('.use-new').textContent === 'Used for new chats' && document.querySelector('.use-new').getAttribute('aria-disabled') === 'true'`), "…said to be the default");
  await pick("machine:m1", "read");
  ok("PM-new-offer", await ev(`document.querySelector('.use-new').textContent === 'Use for new chats' && document.querySelector('.use-new').getAttribute('aria-disabled') === 'false'`), "changed: may be made the default");
  await click(".use-new");
  ok("PM-new-set", await ev(`document.querySelector('.use-new').textContent === 'Used for new chats'`), "…and is");
  // (another tab's choice shows here)
  await ev(`(() => { const f = document.createElement('iframe'); f.src = '/llms.txt'; f.id = 'other'; document.body.append(f); return new Promise((r) => (f.onload = () => r(true))); })()`);
  await ev(`(document.getElementById('other').contentWindow.localStorage.setItem('sb-may-use:${chat2}', JSON.stringify({ all: 'off' })), true)`);
  await until(`document.querySelector('dialog.use-dlg fieldset input:checked')?.value === 'off'`, 5000);
  ok("PM-other-tab", (await sheetRows()).every((r) => r.on === "off"), "changed in another tab: shown here", await sheetRows());
  // (kept, but not as this page writes it: nothing is open, never the default)
  const odd = [];
  for (const t of ["{", "null", "[]", '{"all":"everything"}', '{"at":["write"]}', '{"at":{"browser":"everything"}}']) {
    const other = (v) => ev(`(document.getElementById('other').contentWindow.localStorage.setItem('sb-may-use:${chat2}', ${JSON.stringify(v)}), true)`);
    await other('{"at":{"browser":"write"}}');
    await until(`document.querySelectorAll('dialog.use-dlg fieldset')[1].querySelector('input:checked')?.value === 'write'`, 5000);
    await other(t);
    await sleep(200);
    if (!(await sheetRows()).slice(1).every((r) => r.on === "off")) odd.push([t, await sheetRows()]);
  }
  ok("PM-unreadable", odd.length === 0, "a choice that can't be read: every place is off", odd);
  await shut();
  await open("&ui=next", null);
  await until(`!!${REG}`);
  await ev(FAKES);
  await ev(`(document.getElementById('new').click(), true)`);
  await sleep(300);
  await openSheet();
  rows = await sheetRows();
  ok("PM-default", rows[1].on === "write" && rows[2].on === "read" && rows[3].on === "off", "after a reload, a new chat starts with the new default", rows);
  await shut();
  await ev(`(document.querySelector('#threads [data-thread="${chat}"]').click(), true)`);
  await until(`document.querySelector('#threads [data-thread="${chat}"].on') !== null`);
  await openSheet();
  rows = await sheetRows();
  ok("PM-kept", rows[2].on === "off" && rows[1].on === "write", "the first chat has what it had", rows);
  await shut();

  // ---- on a phone: a sheet at the foot, as wide as the screen, each choice big enough for a finger
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 640, deviceScaleFactor: 2, mobile: true });
  await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await sleep(300);
  await ev(`(document.body.classList.remove('nav-open'), document.querySelector('#attach-add').click(), document.querySelector('#plus-menu [role=menuitem]:nth-child(2)').click(), true)`);
  await until(`!!document.querySelector('dialog.use-dlg[open]')`);
  const phone = await ev(`(() => { const d = document.querySelector('dialog.use-dlg'), r = d.getBoundingClientRect(); return { x: r.x, w: r.width, foot: Math.round(innerHeight - r.bottom), over: d.scrollWidth - d.clientWidth, out: [...d.querySelectorAll('.use-seg')].some((s) => s.getBoundingClientRect().right > innerWidth), least: Math.min(...[...d.querySelectorAll('.use-seg label')].map((l) => l.getBoundingClientRect().height)) }; })()`);
  ok("PM-phone", phone.x === 0 && phone.w === 360 && phone.foot === 0 && phone.over <= 0 && !phone.out && phone.least >= 40, "on a phone: at the foot, whole, each choice 40 px or more", phone);

  ok("P-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  stub.close();
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  rmSync(upDir, { recursive: true, force: true });
}
process.exit(code);
