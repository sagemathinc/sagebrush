// ci: web-runner-sync.1 order=42 runner=bun chrome
// An agent in the browser at work on a whiteboard, in the Agents page (om/whiteboard-tools.ts, board/agent-ops.ts), against a
// stand-in for OpenRouter whose model calls the tools: read, add (a formula, code, an arrow), change, delete, run; each
// change shows at once in the whiteboard a person has open and is typing in, who loses nothing; TimeTravel there has the
// version before each and its result, with the agent's name, and what it deleted can be had again; a run is on a copy, ends
// with the person's Stop, and leaves nothing; and at random, the person and the agent at once.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/om/test-om-whiteboard-page.mjs   (SHOTS=folder)
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../../test-port.mjs";
import { plainBox } from "../plain-box.mjs";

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
const CATALOGUE = { data: [{ id: "tiny/agent-1b", name: "Tiny: Agent 1B", context_length: 32768, pricing: { prompt: "0.00000002", completion: "0.00000004" }, supported_parameters: ["tools", "stop"], is_open_weight: true, created: 1766000000 },
  { id: "deep/thinker-2", name: "Deep: Thinker 2", context_length: 1048576, top_provider: { max_completion_tokens: 131072 }, pricing: { prompt: "0.0000001", completion: "0.0000004", input_cache_read: "0.00000001" }, supported_parameters: ["tools", "reasoning"], reasoning: { mandatory: true, supported_efforts: ["max", "high", "low"], default_effort: "max" }, is_open_weight: true, created: 1766000001 }] };
const SCRIPTS = {};
const asked = [];
const results = [];
const chunk = (delta, finish = null, extra = {}) => `data: ${JSON.stringify({ id: "sb", object: "chat.completion.chunk", model: "stand-in", choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`;
let upload = "", uploadNb = "";
const stub = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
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
    const key = Object.keys(SCRIPTS).find((k) => userText.includes(k));
    if (!tools.length) asked.push({ reasoning: j.reasoning, text: userText, system: String(msgs.find((m) => m.role === "system")?.content ?? "") });
    // (@FOLDER@: the chat's working folder, as the identity line names it)
    const folder = /Your working folder is (browser:\/Agents\/[^\n]*?\/):/.exec(asked.at(-1)?.system ?? "")?.[1] ?? "";
    const script = key ? SCRIPTS[key] : [];
    // (@NEW@: the id the last answer gave)
    res.writeHead(200, { ...CORS, "content-type": "text/event-stream" });
    if (tools.length < script.length) {
      const [name, args] = Object.entries(script[tools.length])[0];
      // (@REV@: the revision the last tool's answer gave, as a model reads it back)
      const rev = /revision (sha256:[0-9a-f]+)/.exec(results.at(-1) ?? "")?.[1] ?? "";
      const a = JSON.parse(JSON.stringify(args).replace("@UPLOAD@", upload).replace("@UPLOADNB@", uploadNb).replace("@REV@", rev).replace("@FOLDER@", folder).replaceAll("@NEW@", /\[([a-z0-9]+)\]/.exec(results.at(-1) ?? "")?.[1] ?? ""));
      res.write(chunk({ role: "assistant", content: null, tool_calls: [{ index: 0, id: `call${tools.length}`, type: "function", function: { name, arguments: JSON.stringify(a) } }] }));
      res.write(chunk({}, "tool_calls", { usage: { prompt_tokens: 40, completion_tokens: 5 } }));
    } else {
      if (j.reasoning) for (const text of ["Which way round? ", "The short one."]) res.write(chunk({ role: "assistant", content: "", reasoning: text, reasoning_details: [{ type: "reasoning.text", text, index: 0 }] }));
      res.write(chunk({ role: "assistant", content: `done ${key ?? "chat"} after ${tools.length} tool calls` }));
      res.write(chunk({}, "stop", { usage: { prompt_tokens: 40, completion_tokens: 5, ...(j.reasoning ? { cost: 0.0123, completion_tokens_details: { reasoning_tokens: 3 } } : {}) } }));
    }
    res.end("data: [DONE]\n\n");
  });
});
await new Promise((r) => stub.listen(0, "127.0.0.1", r));
const STUB = `http://127.0.0.1:${stub.address().port}`;

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-om-files-"));
const upDir = mkdtempSync(join(tmpdir(), "sb-om-up-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--window-size=1600,900", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let exit = 1;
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

  await open("&ui=next", SETUP);
  await until(`!!${REG}`);
  // (the chat's model: chosen from the header's popover)
  const useModel = async (id = "tiny/agent-1b", name = /Agent 1B/) => {
    await ev(`(document.getElementById('who').click(), document.querySelector('#who-info .om-who-use').click(), true)`);
    await until(`!!document.querySelector('.om-dlg .om-item')`);
    await ev(`(document.querySelector('.om-dlg .om-item[data-id="${id}"]').click(), true)`);
    await until(`!document.querySelector('.om-dlg .om-use').disabled`);
    await ev(`(document.querySelector('.om-dlg .om-use').click(), true)`);
    await until(`!document.querySelector('.om-dlg') && ${name}.test(document.getElementById('who').textContent)`);
  };
  await ev("performance.setResourceTimingBufferSize(2000)");
  await useModel();
  const boardFiles = () => ev(`performance.getEntriesByType("resource").map(e => new URL(e.name).pathname).filter(p => p.startsWith("/agents/whiteboard-"))`);
  const atChoice = await boardFiles();

  // ---- the rig: a turn of the model's, by a script of calls; the person's own tab with the whiteboard
  let turn = 0;
  const DONE = (k, n) => `/done ${k} after ${n} tool calls/.test(${TEXT}(document.getElementById('log'))) && document.querySelector('#stop').hidden`;
  const work = async (...calls) => { const k = `TURN${++turn}Z`; SCRIPTS[k] = calls; const from = results.length; await say(`please ${k}`, DONE(k, calls.length), 180000); return results.slice(from); };
  const page = async () => {
    const t = await (await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" })).json(), ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    let m = 0; const w = new Map(), errors = [];
    ws.onmessage = (e) => { const j = JSON.parse(e.data); if (j.id) (w.get(j.id)?.(j.result ?? j.error), w.delete(j.id)); else if (j.method === "Runtime.exceptionThrown") errors.push(j.params.exceptionDetails.exception?.description ?? "?"); };
    const send = (method, params = {}) => new Promise((r) => { const id = ++m; w.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
    const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
    const until = async (x, ms = 20000) => { const s = Date.now(); while (Date.now() - s < ms) { if (await ev(x).catch(() => false)) return true; await sleep(60); } return false; };
    await send("Page.enable"); await send("Runtime.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    return { send, ev, until, errors };
  };
  const shot = async (p, name) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, name + ".png"), Buffer.from((await p.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const J = JSON.stringify, S = "window.sagebrush.board.snapshot()", P = "browser:/plan.board.json";
  const make = (path, d) => ev(`${REG}.create(${J(path)}, new TextEncoder().encode(${J(J(d))})).then(() => true)`);
  const file = async (path = "/plan.board.json") => JSON.parse(await fileText(path));
  const node = (d, id) => { let out; const walk = (l) => { for (const n of l ?? []) { if (n.id === id) out = n; walk(n.children); } }; walk(d.nodes); return out; };
  const refOf = (path) => ev(`${REG}.list("/").then((l) => JSON.parse(l.find((e) => e.path === ${J(path)}).id)[3])`);
  const START = { format: "sagebrush-board", version: 1, title: "Week 3", nodes: [{ id: "a", title: "Plan", text: "Compute the rank first.", x: 0, y: 0, glow: "soft" }, { id: "b", text: "My own words", x: 340, y: 0 }, { id: "c", code: "x = 6", x: 680, y: 0 }, { id: "d", text: "Worth keeping", x: 0, y: 260 }], edges: [{ from: "a", to: "b", label: "then" }] };
  await make("/plan.board.json", START);
  const ref = await refOf("/plan.board.json");
  const B = await page();
  const show = async (r = ref, n = 4) => { await B.send("Page.navigate", { url: `${origin}/board/?doc=local:${r}` }); const there = await B.until(`!!window.sagebrush?.board?.snapshot?.()?.doc && ${S}.items.length >= ${n}`, 60000); await B.ev(`window.sagebrush.board.editing(true), window.board.setCamera({ x: -60, y: -200, z: 1 }), window.board.render(), 1`); await sleep(200); return there; };
  const has = (id, p = "true") => `(() => { const all = []; const walk = (l) => { for (const n of l ?? []) { all.push(n); walk(n.children); } }; walk(${S}.doc.nodes); const n = all.find((n) => n.id === ${J(id)}); return !!n && (${p}); })()`;
  const key = async (key, mods = 0) => { const vk = key.length === 1 ? key.toUpperCase().charCodeAt(0) : { Escape: 27, End: 35 }[key]; for (const type of ["rawKeyDown", "keyUp"]) await B.send("Input.dispatchKeyEvent", { type, key, code: key.length === 1 ? "Key" + key.toUpperCase() : key, windowsVirtualKeyCode: vk, modifiers: mods }); };
  const write = async (id) => {
    const p = await B.ev(`(() => { window.board.render(); const s = ${S}, i = s.items.find((i) => i.id === ${J(id)}), r = window.board.el.getBoundingClientRect(), c = s.camera; return { x: r.left + (i.x + i.w / 2 - c.x) * c.z, y: r.top + (i.y + i.h / 2 - c.y) * c.z }; })()`);
    for (const n of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await B.send("Input.dispatchMouseEvent", { type, x: p.x, y: p.y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: n });
    const on = await B.until(`!!document.querySelector(".board-editing")`); await key("End", 2); return on;
  };
  const typed = `(() => { const e = document.querySelector(".board-editing"); return e && [...e.querySelectorAll("textarea, .me, .be-block, [contenteditable]")].map((x) => x.value ?? x.textContent).join("|"); })()`;
  const saved = () => B.until(`(async () => { const q = window.sagebrush.wsFlush(); await q; return window.sagebrush.wsFlush() === q; })()`);
  // (the bar's words for each version, as the person goes through them)
  const bar = async () => {
    await B.ev(`(document.querySelector('[data-sbb="timetravel"]').click(), 1)`);
    await B.until(`!document.querySelector('[data-sbb="tt"]').hidden && !!document.querySelector('[data-sbb="ttwhen"]').textContent`);
    await sleep(300);
    return B.ev(`(async () => { const s = document.querySelector('[data-sbb="ttslider"]'), out = []; for (let i = 0; i <= Number(s.max); i++) { s.value = String(i); s.dispatchEvent(new Event("input", { bubbles: true })); await new Promise((r) => setTimeout(r, 60)); out.push(document.querySelector('[data-sbb="ttwhen"]').textContent); } return out; })()`);
  };
  const goTo = async (i) => { await B.ev(`(() => { const s = document.querySelector('[data-sbb="ttslider"]'); s.value = "${i}"; s.dispatchEvent(new Event("input", { bubbles: true })); return 1; })()`); await sleep(300); };

  // ---- the tools, on a whiteboard the person is typing in
  ok("W-open", await show(), "the person has the whiteboard open in a tab of their own");
  ok("W-writing", await write("b"), "…and writes in a note");
  await B.send("Input.insertText", { text: " MINE" });
  let r = await work({ whiteboard_read: { path: P } }, { whiteboard_add: { path: P, kind: "formula", text: "y^2 = x^3 - 1", title: "The curve", x: 340, y: 260 } }, { whiteboard_add: { path: P, kind: "code", text: "print(x * 7)", x: 680, y: 260 } },
    { whiteboard_add: { path: P, kind: "arrow", from: "c", to: "@NEW@", text: "next" } }, { whiteboard_change: { path: P, id: "a", text: "Compute the torsion first." } });
  const atEdit = await boardFiles();
  ok("W-lazy", !atChoice.length && ["tools", "history"].every((x) => atEdit.includes(`/agents/whiteboard-${x}.js`)), "choosing a model loads no whiteboard code. Its first edit loads the tools and history", { atChoice, atEdit });
  ok("W-read", /Whiteboard "Week 3"; its code is Python/.test(r[0]) && /\[a\] note, at 0,0 "Plan"\n  \| Compute the rank first\./.test(r[0]) && /\[a->b\] "then"/.test(r[0]), "the model reads it as text, with ids", r[0]);
  ok("W-added", /^Added formula \[n\w+\], at 340,260\./.test(r[1]) && /^Added code \[c\w+\]/.test(r[2]) && /^Added arrow \[c->c\w+\]/.test(r[3]) && /^Changed note \[a\]: text\./.test(r[4]), "it adds a formula, code and an arrow, and changes a note", r);
  const code = /\[(c\w+)\]/.exec(r[2])?.[1];
  ok("W-shown", await B.until(`${has("a", 'n.text === "Compute the torsion first."')} && ${has(code)} && ${S}.doc.edges.length === 2 && ${S}.doc.nodes.some((n) => n.title === "The curve")`), "the person sees all of it at once, with no reload", await B.ev(`${S}.doc.nodes`));
  ok("W-typing", /MINE/.test((await B.ev(typed)) ?? ""), "…and is still typing", await B.ev(typed));
  await B.send("Input.insertText", { text: " MORE" });
  await sleep(600);
  await shot(B, "whiteboard-agent-adds");
  await key("Escape");
  ok("W-typed", await B.until(has("b", 'n.text === "My own words MINE MORE"')), "…all of what they typed is in their note", await B.ev(`${S}.doc.nodes`));
  await saved();
  let d = await file();
  ok("W-file", node(d, "b").text === "My own words MINE MORE" && node(d, "a").text === "Compute the torsion first." && node(d, code).code === "print(x * 7)" && d.edges.length === 2, "…the file has both", d);
  ok("W-one", (await ev(`${REG}.list("/").then((l) => l.filter((e) => /board\\.json$/.test(e.path)).length)`)) === 1, "…in one whiteboard");
  await ev(`(document.querySelectorAll("#log details.steps").forEach((d) => { d.open = true; }), 1)`); await sleep(200);
  ok("W-row", /Read the whiteboard[^]*Added to the whiteboard[^]*Changed the whiteboard/.test(await logText()), "each step is a row in the chat, in plain words", (await logText()).slice(-500));

  // ---- a text the person changed since: theirs stays, and the model gets it
  r = await work({ whiteboard_change: { path: P, id: "b", text: "The agent's words" } });
  ok("W-theirs", /haven't read the text of \[b\] as it is now[^]*My own words MINE MORE/.test(r[0]) && node(await file(), "b").text === "My own words MINE MORE", "a text the person changed since is not written over; the model is given it", r[0]);
  // ---- run: on a copy, after the one before it; the whiteboard as it was
  const was = await fileText("/plan.board.json");
  r = await work({ whiteboard_run: { path: P, id: code } });
  ok("W-run", /was run on a copy, after the 1 before it; the whiteboard isn't changed\. Its output:\n42$/.test(r[0]), "a code item run on a copy gives its output", r[0]);
  ok("W-run-nothing", (await fileText("/plan.board.json")) === was, "…and nothing of the run stays in the whiteboard");
  // (the person's Stop while it runs)
  await make("/loop.board.json", { title: "Loop", nodes: [{ id: "l", code: "open('left.txt', 'w').write('x')\nwhile True: pass" }] });
  { const k = `TURN${++turn}Z`; SCRIPTS[k] = [{ whiteboard_run: { path: "browser:/loop.board.json", id: "l" } }]; await say(`please ${k}`, `!document.querySelector('#stop').hidden`);
    await sleep(2500); const t0 = Date.now(); await ev(`(document.querySelector('#stop').click(), 1)`); const ended = await until(`document.querySelector('#stop').hidden`, 20000).catch(() => false);
    ok("W-stop", ended && Date.now() - t0 < 8000, "a run that doesn't end: the person's Stop ends it", Date.now() - t0);
    const names = await ev(`${REG}.list("/").then((l) => l.map((e) => e.path))`); ok("W-stop-nothing", !names.some((x) => /left/.test(x)), "…and what its code wrote isn't in their files", names); }
  r = await work({ whiteboard_run: { path: P, id: code } });
  ok("W-run-again", /Its output:\n42$/.test(r[0]), "…the next run works as ever", r[0]);

  // ---- deleted by the agent, had again by the person: TimeTravel, with who did it
  r = await work({ whiteboard_delete: { path: P, ids: ["d"] } });
  ok("W-deleted", /^Deleted note \[d\] "Worth keeping"\. The person can bring it back/.test(r[0]) && await B.until(`!${has("d")}`), "the agent deletes a note, and it goes from the open whiteboard", r[0]);
  const line = await bar(), last = line.length - 1;
  await shot(B, "whiteboard-timetravel-after");
  ok("W-tt-by", /changed by “[^”]*Agent 1B[^”]*”, an agent in this browser, for you/.test(line[last] ?? ""), "TimeTravel says whose change the last version is", line);
  let before = -1;
  for (let i = last; i >= 0 && before < 0; i--) { await goTo(i); if (await B.ev(`!!document.querySelector('[data-id="d"]') || /Worth keeping/.test(window.board.el.textContent)`)) before = i; }
  ok("W-tt-before", before >= 0 && before === last - 1, "…the version just before it still has the note", { before, last, line });
  await goTo(before); await shot(B, "whiteboard-timetravel-before");
  await B.ev(`(document.querySelector('[data-sbb="ttrevert"]').click(), 1)`);
  ok("W-back", await B.until(has("d", 'n.text === "Worth keeping"')) && await B.ev(has("b", '/MINE MORE/.test(n.text)')), "…and taking it brings the note back, with all else", await B.ev(`${S}.doc.nodes`));
  await saved();

  // ---- a whiteboard no page has opened yet: changed; what isn't known stays; its first opening has the versions
  await make("/closed.board.json", { ...START, title: "Closed" });
  r = await work({ whiteboard_read: { path: "browser:/closed.board.json" } }, { whiteboard_change: { path: "browser:/closed.board.json", id: "d", text: "Changed while closed" } }, { whiteboard_add: { path: "browser:/closed.board.json", kind: "note", text: "Broken $\\frac{1$ math" } }, { whiteboard_change: { path: "browser:/closed.board.json", id: "@NEW@", text: "Whole $\\frac{1}{2}$ math" } });
  d = await file("/closed.board.json");
  ok("W-closed", node(d, "d").text === "Changed while closed" && node(d, "a").glow === "soft", "a whiteboard that isn't open is changed, and a field this doesn't know stays", { r, d });
  ok("W-math", /Problems now, to put right:\n- \[n\w+\], text: math error/.test(r[2]) && !/right/.test(r[3]), "math that can't be typeset is said at once", r.slice(2));
  await show(await refOf("/closed.board.json"));
  const its = await bar();
  ok("W-closed-tt", its.some((x) => /before the change by “/.test(x)) && its.some((x) => /changed by “/.test(x)), "…and its TimeTravel has them, before and after, with the agent's name", its);
  await goTo(0); ok("W-closed-first", await B.ev(`/Worth keeping/.test(window.board.el.textContent)`), "…the first as it was before the agent came");

  await make("/roll.board.json", { mode: "python", seed: "1".repeat(64), nodes: [{ id: "roll", code: "import random\nprint(random.random())" }] });
  r = await work({ whiteboard_run: { path: "browser:/roll.board.json", id: "roll" } });
  ok("W-seed", r[0].includes("0.9164642836245501"), "the copy draws the same first number as board run", r[0]);
  await make("/scope.board.json", { mode: "python", nodes: [{ id: "a", code: "_t = 42" }, { id: "b", code: "print(_t)" }] });
  r = await work({ whiteboard_run: { path: "browser:/scope.board.json", id: "b" } });
  ok("W-local", /NameError/.test(r[0]), "a name starting with an underscore belongs to one code item", r[0]);
  await make("/extra.board.json", { nodes: [{ id: "a", text: "Still here", type: "note" }, { id: "b", text: "Other" }] });
  const other = "browser:/extra.board.json";
  r = await work({ whiteboard_read: { path: other } }, { whiteboard_delete: { path: other, ids: ["a"] } });
  await show(await refOf("/extra.board.json"), 1);
  await bar(); await goTo(0);
  ok("W-extension", /Deleted/.test(r[1]) && await B.ev(`/Still here/.test(window.board.el.textContent)`), "the version before deletion has the note even with a type field", r);

  // A repeated id makes a board unreadable by the editor. TimeTravel must
  // keep both original notes, even if the repair only changes the second id.
  for (const how of ["remove", "rename", "replace"]) {
    const p = `/repair-${how}.board.json`, path = "browser:" + p;
    const first = { id: "a", text: "First note" }, second = { id: "a", text: "Second note" };
    await make(p, { nodes: [first, second] });
    const args = { path, expected_revision: "@REV@" };
    const fix = how === "replace" ? { write: { ...args, content: J({ nodes: [{ id: "c", text: "New note" }] }) } }
      : how === "rename" ? { edit: { ...args, old_string: J(second), new_string: J({ ...second, id: "b" }) } }
      : { edit: { ...args, old_string: J(first) + ",", new_string: "" } };
    const answers = await work({ read: { path } }, fix);
    const after = await file(p);
    await show(await refOf(p), 1);
    const before = await B.ev("window.sagebrush.board.version(0)");
    const pairs = (d) => d?.nodes?.map(({ id, text }) => [id, text]);
    const want = how === "replace" ? [["c", "New note"]] : how === "rename" ? [["a", first.text], ["b", second.text]] : [["a", second.text]];
    ok(`W-repair-${how}`, J(pairs(after)) === J(want) && J(pairs(before)) === J([["a", first.text], ["a", second.text]]),
      `TimeTravel keeps both notes as they were before a repair (${how})`, { answers, before, after });
    if (how === "remove") {
      await bar(); await goTo(0);
      const shown = await B.ev("window.board.el.textContent");
      await B.ev(`(document.querySelector('[data-sbb="ttrevert"]').click(), 1)`);
      const both = await B.until(`${S}.doc.nodes.length === 2`, 3000);
      await saved();
      const restored = (await file(p)).nodes;
      ok("W-repair-back", shown.includes(first.text) && shown.includes(second.text) && both && restored.length === 2 &&
        restored[0].text === first.text && restored[1].text === second.text && restored[0].id !== restored[1].id,
        "both original notes can be seen and restored as two separate items", { shown, restored });
    }
  }

  // Refuse the version before an agent's edit, in the transaction that would save it.
  {
    const path = "/refused.board.json", address = "browser:" + path;
    await make(path, START);
    const before = await fileText(path), prefix = "board:local:" + await refOf(path) + ":";
    await ev(`(() => {
      const put = IDBObjectStore.prototype.put;
      window.restoreBoardPut = () => { IDBObjectStore.prototype.put = put; };
      window.refusedBefore = false;
      IDBObjectStore.prototype.put = function (row, ...rest) {
        const req = put.call(this, row, ...rest);
        if (this.name === "history" && row?.nb?.startsWith(${J(prefix)}) && row.env?.meta?.step === "before") {
          req.onsuccess = () => { this.transaction.abort(); window.refusedBefore = true; };
        }
        return req;
      };
      return true;
    })()`);
    try {
      const [, answer] = await work({ whiteboard_read: { path: address } }, { whiteboard_delete: { path: address, ids: ["d"] } });
      ok("W-refused", await ev("window.refusedBefore") && /TimeTravel.*nothing was written/i.test(answer) && await fileText(path) === before,
        "TimeTravel refused the version before deletion, so the file is unchanged", answer);
    } finally { await ev("restoreBoardPut(), true"); }
  }

  // ---- a picture carried in the board, the browser's picture store refusing every write (in the agent's page): what the
  // agent takes away or changes can still be had again, picture and all
  {
    const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const withPicture = { format: "sagebrush-board", version: 1, title: "Pictures", images: { p: { w: 100, h: 80, src: PNG } }, nodes: [{ id: "a", text: "Caption", image: "p", x: 0, y: 0 }, { id: "b", text: "Other", x: 300, y: 0 }] };
    await ev(`(() => { const P = IDBObjectStore.prototype; window.picPut = P.put; window.picRefused = 0; P.put = function (v, ...a) { const r = window.picPut.call(this, v, ...a), t = this.transaction; if (t.db.name === "sagebrush-board-images") r.addEventListener("success", () => { window.picRefused++; t.abort(); }); return r; }; return true; })()`);
    try {
      for (const how of ["delete", "change"]) {
        const p = `/pic-${how}.board.json`, path = "browser:" + p;
        await make(p, withPicture);
        const step = how === "delete" ? { whiteboard_delete: { path, ids: ["a"] } } : { whiteboard_change: { path, id: "a", text: "Other words" } };
        const answers = await work({ whiteboard_read: { path } }, step);
        const after = await file(p);
        await show(await refOf(p), 1);
        const v0 = await B.ev("window.sagebrush.board.version(0)");
        await bar(); await goTo(0);
        const seen = await B.until(`[...document.querySelectorAll("img")].some((i) => i.complete && i.naturalWidth === 1 && i.offsetWidth > 20)`, 4000);
        await B.ev(`(document.querySelector('[data-sbb="ttrevert"]').click(), 1)`);
        const back = await B.until(has("a", 'n.text === "Caption" && !!n.image'), 4000);
        await saved();
        const shown = await B.until(`[...document.querySelectorAll("img")].some((i) => i.complete && i.naturalWidth === 1 && i.offsetWidth > 20)`, 4000);
        ok(`W-picture-${how}`, !/Nothing was/i.test(answers[1]) && v0?.images?.p?.src === PNG && seen && back && shown, `a picture in the board: the version before has its bytes, shows it and brings it back (${how})`, { answers, after, v0, seen, back, shown, refused: await ev("window.picRefused") });
      }
    } finally { await ev("(IDBObjectStore.prototype.put = window.picPut, true)"); }
  }

  // ---- the whiteboard beside the chat, as the agent opens it and goes on
  r = await work({ open: { path: P } }, { whiteboard_add: { path: P, kind: "frame", title: "Next week" } }, { whiteboard_change: { path: P, id: "d", in: "@NEW@" } });
  await sleep(1500); await shot({ send }, "whiteboard-beside-chat");
  ok("W-beside", /Shown beside the chat/.test(r[0]) && /into frame/.test(r[2]), "a whiteboard beside the chat, changed as it is shown", r);

  // ---- at random: the person and the agent at once
  await show();
  let k = 987654; const rnd = (n) => { k = (Math.imul(k, 1103515245) + 12345) & 0x7fffffff; return (k >> 8) % n; };
  const calls = [{ whiteboard_read: { path: P } }], theirs = [], mine = [];
  for (let i = 0; i < 14; i++) { const w = `AG${i}x`; theirs.push(w); calls.push(rnd(4) ? { whiteboard_add: { path: P, kind: ["note", "code", "formula"][rnd(3)], text: w, x: rnd(900), y: 300 + rnd(400) } } : { whiteboard_add: { path: P, kind: "arrow", from: "a", to: "b", text: w } }, { whiteboard_change: { path: P, id: "a", x: rnd(200), y: rnd(100) } }); }
  let over = false; const agent = work(...calls).finally(() => { over = true; });
  for (let i = 0; !over && i < 400; i++) {
    const w = `ME${i}x`;
    if (rnd(3)) { await B.ev(`window.sagebrush.board.personEditForTests((d) => { const n = d.nodes.find((n) => n.id === "b"); n.text += "\\n${w}"; }).then(() => 1)`); mine.push(w); }
    else { await B.ev(`document.activeElement?.blur(), 1`); await key("z", 2); await sleep(rnd(60)); await key("z", 10); }
    await sleep(40 + rnd(120));
  }
  const said = await agent; await saved(); await sleep(500); await saved();
  const all = J(await file()), lost = [...mine, ...theirs].filter((w) => !all.includes(w));
  ok("W-random", mine.length > 5 && !lost.length && said.slice(1).every((x) => /^(Added|Changed)/.test(x)), `at random, ${mine.length} of the person's words and ${theirs.length} of the agent's: none is lost`, { lost, bad: said.slice(1).filter((x) => !/^(Added|Changed)/.test(x)).slice(0, 4) });
  const seenAll = J(await B.ev(`${S}.doc`)); ok("W-random-shown", [...mine, ...theirs].every((w) => seenAll.includes(w)), "…and the page shows them all");
  await shot(B, "whiteboard-random");
  ok("W-errors", !exceptions.length && !B.errors.length, "no errors in either page", [...exceptions, ...B.errors].slice(0, 3));
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  exit = fails ? 1 : 0;
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  stub.close();
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  rmSync(upDir, { recursive: true, force: true });
}
process.exit(exit);
