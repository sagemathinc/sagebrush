// ci: web-runner-sync.1 order=43 runner=bun chrome
// The next UI's in-browser models (WebLLM, om/webllm/) in the Agents page, against a stand-in for WebLLM's worker (the
// same messages worker.ts speaks, served at /agents/webllm-worker.js; WebGPU stood in too): no GPU, no download.
// - the picker's "This browser (WebLLM)" tab: the pinned models, each with its size, its weights' licence and whether
//   it likely fits this GPU;
// - a turn: the model's download and load on ONE card in the turn (its line and bar replaced, never appended), then a
//   quiet "ready" line with how long it took and its context; nothing of it in Thinking; the answer; the footer's speeds
//   ("input N at X tok/s · output M at Y tok/s"); while it works, "generating" on the Working line;
// - the GPU dropping the model: reloaded and the step tried again (said on the card); dropped again: a plain error;
// - the Context setting: "auto" (4,096 tokens for a 4B model on a laptop's GPU), and a choice kept;
// - WebLLM's worker fetched only when a chat uses such a model; the classic UI (the default) fetches nothing of it;
// - N2: at the 2,048-token context, the model's steps call run_python (real Python in this browser: a spiral drawn with
//   matplotlib, the PNG saved in the chat's working folder) and write; its step is offered the lean tools, and its whole
//   request fits the context's budget; the tool rows are drawn.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/om/test-om-webllm-page.mjs
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, clearDatabases, notYet, socketOpen } from "../../test-deadline.mjs";
import { devtoolsPort, startServe } from "../../test-port.mjs";
import { plainBox } from "../plain-box.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const STORE = "sagebrush-agents-preview-v1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`);
};

// ---- the stand-in worker: worker.ts's messages, its state (downloaded; dropped once) in a cache of its own, so a new
//      worker (after the GPU dropped the model) sees it
const WORKER = `
const post = (m) => self.postMessage(m);
const mark = async (k, set) => { const c = await caches.open("sb-test-webllm"); if (set) { await c.put("/" + k, new Response("1")); return true; } return !!(await c.match("/" + k)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let chain = Promise.resolve();
self.onmessage = (ev) => { const m = ev.data; if (m.op === "stop") return post({ id: m.id, result: true }); chain = chain.then(() => handle(m)); };
async function handle(m) {
  const { id, op } = m;
  try {
    if (op === "download") {
      const total = 2e9, have = await mark("downloaded");
      post({ id, progress: { done: have ? total : 0, total, file: "" } });
      if (!have) { for (const done of [6e8, 1.3e9, 2e9]) { await sleep(350); post({ id, progress: { done, total, file: "params_shard_0.bin" } }); } await mark("downloaded", true); }
      return post({ id, result: { have: total, total } });
    }
    if (op === "load") {
      await mark("ctx-" + m.context, true);
      post({ id, progress: { text: "Loading model from cache[3/10]: 300MB loaded. 30% completed", frac: 0.3 } });
      await sleep(300);
      post({ id, progress: { text: "Loading GPU shader modules[9/9]: 100% completed", frac: 1 } });
      await sleep(400);
      return post({ id, result: { ms: 200 } });
    }
    if (op === "chat") {
      const users = m.messages.filter((x) => x.role === "user");
      // (the person's words, without the context note the page adds after them)
      const said = String(users.at(-1)?.content ?? "").replace(/\\n\\n\\[Sagebrush: [\\s\\S]*\\]$/, "");
      const last = said.split("\\n").filter(Boolean).at(-1) ?? "";
      // (a spiral: Python first, then a write, then the answer with what the request held)
      const all = m.messages.map((x) => x.content).join("\\n");
      if (/SPIRAL/.test(all)) {
        const names = (m.schema?.anyOf ?? []).map((a) => a.properties?.tool?.enum?.[0]).join(",");
        const size = m.messages.reduce((a, x) => a + x.content.length, 0);
        const step = (tool, args) => post({ id, result: { content: JSON.stringify({ thought: "", tool, args }), finish: "stop", usage: { prompt_tokens: 600, completion_tokens: 40, prefill_tps: 200, decode_tps: 6 } } });
        if (!/Result of run_python/.test(all)) return step("run_python", { code: 'import numpy as np\\nimport matplotlib.pyplot as plt\\nt = np.linspace(0, 6 * np.pi, 300)\\nplt.plot(t * np.cos(t), t * np.sin(t))\\nplt.savefig("spiral.png")\\nprint("points", len(t))' });
        const folder = /\\[saved: (browser:\\/Agents\\/[^\\]]*\\/)spiral\\.png\\]/.exec(all)?.[1] ?? "browser:/Agents/none/";
        if (!/Result of write/.test(all)) return step("write", { path: folder + "spiral.md", content: "A spiral, r = t." });
        return step("final", { answer: "spiral done: saved=" + folder + "|tools=" + names + "|size=" + size + "|sys=" + m.messages[0].content.length });
      }
      const lost = { reason: "unknown", message: "out of memory (stand-in)" };
      if (/LOSE ALWAYS/.test(last)) return post({ id, error: { name: "OperationError", message: "mapAsync: Buffer was unmapped before mapping was resolved", lost } });
      if (/LOSE ONCE/.test(last) && !(await mark("lost-once"))) { await mark("lost-once", true); return post({ id, error: { name: "OperationError", message: "mapAsync: Buffer was unmapped before mapping was resolved", lost } }); }
      if (/SLOW/.test(last)) await sleep(2500);
      const answer = "local: " + last.slice(0, 40);
      return post({ id, result: { content: JSON.stringify({ thought: "", tool: "final", args: { answer } }), finish: "stop", usage: { prompt_tokens: 40, completion_tokens: 8, prefill_tps: 200, decode_tps: 6 } } });
    }
    return post({ id, result: true });
  } catch (e) { post({ id, error: { name: "Error", message: String(e) } }); }
}
`;
// ---- WebGPU, stood in: an integrated GPU with shader-f16 (so a 4B model is "tight" and gets the laptop's context)
const GPU = `Object.defineProperty(navigator, "gpu", { configurable: true, value: { requestAdapter: async () => ({ info: { vendor: "intel", architecture: "xe-lpg", description: "Stand-in GPU" }, features: new Set(["shader-f16"]), limits: { maxStorageBufferBindingSize: 2 ** 30, maxBufferSize: 2 ** 30 } }) } });
Object.defineProperty(navigator, "deviceMemory", { configurable: true, value: 8 });`;

const tmp = mkdtempSync(join(tmpdir(), "sb-om-webllm-"));
const workerFile = join(tmp, "webllm-worker.js"), log = join(tmp, "serve.log"), overrides = join(tmp, "overrides.json");
writeFileSync(workerFile, WORKER);
writeFileSync(overrides, JSON.stringify({ "/agents/webllm-worker.js": { file: workerFile } }));
writeFileSync(log, "");
const workerFetches = () => readFileSync(log, "utf8").split("\n").filter((l) => l.includes("webllm-worker.js")).length;

// ---- OpenRouter's catalogue, stood in (CORS, as OpenRouter answers a browser): held while `held` is set, as a slow
//      network would hold it
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, OPTIONS" };
const CATALOGUE = { data: [{ id: "tiny/agent-1b", name: "Tiny: Agent 1B", context_length: 32768, pricing: { prompt: "0.00000002", completion: "0.00000004" }, supported_parameters: ["tools", "stop"], is_open_weight: true, created: 1766000000 }] };
let held = null, catAsked = 0, catAnswered = 0;
const stub = createServer(async (req, res) => {
  if (req.method === "OPTIONS") { res.writeHead(204, CORS); return res.end(); }
  if (req.url === "/api/v1/models") { catAsked++; if (held) await held.promise; catAnswered++; res.writeHead(200, { ...CORS, "content-type": "application/json" }); return res.end(JSON.stringify(CATALOGUE)); }
  if (req.url === "/api/v1/key") { res.writeHead(200, { ...CORS, "content-type": "application/json" }); return res.end(JSON.stringify({ data: { limit: 2, limit_remaining: 1.5, usage: 0.5 } })); }
  res.writeHead(404, CORS); res.end();
});
await new Promise((r) => stub.listen(0, "127.0.0.1", r));
const STUB = `http://127.0.0.1:${stub.address().port}`;

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, SB_SERVE_LOG: log, SB_SERVE_OVERRIDES: overrides } }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-om-webllm-chrome-"));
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
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(notYet)) return true; await sleep(40); } throw new Error("timeout: " + expr); };
  /** `look` again and again while `turn` goes on; one never answered ends the suite (they're waited for). */
  const meanwhile = async (gap, look, turn) => {
    let on = true;
    const looks = (async () => { while (on) { await look(); await sleep(gap); } })(); looks.catch(() => {});
    try { await turn(); } finally { on = false; }
    await looks;
  };
  await send("Runtime.enable");
  await send("Page.enable"); await plainBox(send);
  await send("Page.addScriptToEvaluateOnNewDocument", { source: GPU });
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

  const open = async (query, setup = "") => {
    // (the chat, not Home, which the next UI opens on (page/home.ts): ?chat, the current chat)
    const url = `${origin}/agents/?speed=20&chat${query}`;
    // (cleared from a page of the site that has no database open)
    await send("Page.navigate", { url: `${origin}/agents/connect/` });
    await until(`location.pathname === '/agents/connect/' && document.readyState === 'complete'`);
    if (setup !== null) await clearDatabases(send, origin), await ev(`(async () => { localStorage.clear(); await caches.delete("sb-test-webllm"); ${setup} })()`);
    exceptions = [];
    await send("Page.navigate", { url });
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(500);
  };
  const say = async (text, wait, ms = 30000) => {
    if (!(await ev(`!!document.querySelector('#editor textarea')`))) {
      const [x, y] = await ev(`(() => { const r = document.querySelector('#editor .mb-block').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    }
    await until(`!!document.querySelector('#editor textarea')`);
    await ev(`document.querySelector('#editor textarea').focus()`);
    await send("Input.insertText", { text });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
    if (wait) await until(wait, ms);
    await sleep(500); // (the chats' save, 300 ms after the last change)
  };
  // (the chats as stored: the next UI keeps them in IndexedDB (agent-chat/thread-store.ts), the classic page in localStorage)
  const stored = () => ev(`(async () => { if (window.__sbChatStore) { await window.__sbChatStore.flush(); const r = await window.__sbChatStore.read(); return JSON.stringify({ current: r.current, threads: r.threads }); } return localStorage.getItem(${JSON.stringify(STORE)}) ?? ""; })()`);
  // (an element's text as read, each address chip (page/addresses.ts, the next UI) read as its address, data-addr: the
  //  chips are hidden and their addresses put in their place for the read, then put back)
  const TEXT = "((el) => { if (!el) return ''; const cs = [...el.querySelectorAll('.sb-chip')]; const ts = cs.map((c) => { const t = document.createTextNode(c.dataset.addr ?? ''); c.before(t); c.style.display = 'none'; return t; }); try { return el.innerText; } finally { cs.forEach((c, i) => { ts[i].remove(); c.style.display = ''; }); } })";
  const lastTurn = `[...document.querySelectorAll('#log .turn')].at(-1)`;
  const idle = `document.querySelector('#stop').hidden`;

  // ---- the classic UI (the default): nothing of WebLLM fetched
  await open("", "");
  ok("W-classic", workerFetches() === 0, "the classic UI fetches nothing of WebLLM");

  // ---- the next UI: the picker's "This browser (WebLLM)" tab
  await open("&ui=next", "");
  await ev(`(document.getElementById('who').click(), document.querySelector('#who-info .om-who-use').click(), true)`);
  await until(`!!document.querySelector('.om-dlg .om-tabs [data-tab="webllm"]')`);
  await ev(`(document.querySelector('.om-dlg .om-tabs [data-tab="webllm"]').click(), true)`);
  await until(`document.querySelectorAll('.om-dlg .om-item').length > 3`);
  const rows = await ev(`[...document.querySelectorAll('.om-dlg .om-item')].map((d) => ({ id: d.dataset.id, text: d.innerText }))`);
  ok("W-tab", rows.length >= 4 && rows.every((r) => /GB download/.test(r.text) && /apache-2\.0|mit/.test(r.text)), "the tab lists the pinned models: size and the weights' licence", rows.map((r) => r.text.slice(0, 120)));
  ok("W-tab-gpu", /WebGPU: intel/.test(await ev(`document.querySelector('.om-dlg .om-pane').innerText`)) && rows.some((r) => /tight/.test(r.text)) && rows.some((r) => /fits/.test(r.text)), "this GPU is named, and each model said to fit, be tight, or be unlikely");
  ok("W-lazy", workerFetches() === 0, "choosing in the picker fetches nothing of WebLLM yet");
  const four = rows.find((r) => /^Qwen3\.5-4B/.test(r.id))?.id;
  await ev(`(document.querySelector('.om-dlg .om-item[data-id="${four}"]').click(), true)`);
  await until(`!document.querySelector('.om-dlg .om-use').disabled`);
  await ev(`(document.querySelector('.om-dlg .om-use').click(), true)`);
  await until(`!document.querySelector('.om-dlg') && /Qwen3\\.5 4B · this browser/.test(document.getElementById('who').textContent)`);
  ok("W-header", true, "the header names the model, in this browser");
  await until(`!!document.querySelector('#agent-opts .om-line')`);
  ok("W-line", /context auto/.test(await ev(`document.querySelector('#agent-opts .om-line').textContent`)), "the quiet line says its context is auto");

  // ---- a turn: the card replaced in place, then a quiet ready line; the answer; its speeds
  let cards = 0, sawDownload = false, sawLoad = false, sawShaders = false;
  const bytes = new Set();
  await meanwhile(30, async () => {
    const v = await ev(`(() => { const t = ${lastTurn}; if (!t) return null; return { n: t.querySelectorAll('.model-prep').length, s: [...t.querySelectorAll('.model-prep')].map((c) => c.dataset.prep + ':' + c.innerText).join('|'), bar: !!t.querySelector('.model-prep progress') }; })()`).catch(notYet);
    if (!v) return;
    cards = Math.max(cards, v.n);
    const b = /download:Downloading Qwen3\.5 4B · ([\d.]+)\s?GB of 2\.00\s?GB/.exec(v.s);
    if (b && v.bar) { sawDownload = true; bytes.add(b[1]); }
    if (/load:Loading Qwen3\.5 4B onto the GPU · 30%/.test(v.s)) sawLoad = true;
    if (/shaders:Compiling shaders · 9\/9/.test(v.s)) sawShaders = true;
  }, () => say("hello there", `/local: hello there/.test(${TEXT}(${lastTurn})) && ${idle}`));
  const t1 = await ev(`(() => { const t = ${lastTurn}; return { text: ${TEXT}(t), prep: [...t.querySelectorAll('.model-prep')].map((c) => c.dataset.prep + ':' + c.innerText), thinking: [...t.querySelectorAll('.thinking, details.think')].map((x) => x.innerText).join(' ') }; })()`);
  ok("W-card", cards === 1 && sawDownload && bytes.size >= 3 && sawLoad && sawShaders, "one card in the turn: the download's bytes with a bar (several updates), then the GPU load and the shaders, replaced in place", { cards, bytes: [...bytes], sawDownload, sawLoad, sawShaders });
  ok("W-ready", t1.prep.length === 1 && /^ready:Qwen3\.5 4B ready \(downloaded 2\.00 GB, [\d.]+ s; context 4,096 tokens\)/.test(t1.prep[0]), "then one quiet line: downloaded, how long, its context (4,096 on a laptop's GPU)", t1.prep);
  ok("W-no-thinking", !/Download|Loading|shader/i.test(t1.thinking), "nothing of it in Thinking");
  ok("W-answer", /local: hello there/.test(t1.text), "the model's answer");
  ok("W-speeds", /input 40 at 200 tok\/s\s+·\s+output 8 at 6(\.0)? tok\/s/.test(t1.text), "the footer: how fast it read and wrote", t1.text.slice(-300));
  ok("W-worker", workerFetches() === 1, "WebLLM's worker fetched once, when the chat first used the model");
  ok("W-kept", /"openModel":\{[^}]*"provider":"webllm"/.test(await stored()), "the chat keeps its model");

  // ---- the next turn: already loaded, no card; while it works, "generating"
  let generating = false;
  await meanwhile(50, async () => { if (await ev(`/Working…[^\\n]*generating/.test(${TEXT}(${lastTurn}))`).catch(notYet)) generating = true; },
    () => say("SLOW one", `/local: SLOW one/.test(${TEXT}(${lastTurn})) && ${idle}`));
  ok("W-loaded", (await ev(`${lastTurn}.querySelectorAll('.model-prep').length`)) === 0, "the next turn: the model is loaded, no card");
  ok("W-generating", generating, "while it works, the Working line says it's generating");

  // ---- the GPU drops the model: reloaded from this browser and the step tried again, said on the card
  await say("LOSE ONCE please", `/local: LOSE ONCE please/.test(${TEXT}(${lastTurn})) && ${idle}`);
  const t3 = await ev(`[...${lastTurn}.querySelectorAll('.model-prep')].map((c) => c.dataset.prep + ':' + c.innerText)`);
  ok("W-recover", t3.length === 1 && /^ready:The GPU dropped Qwen3\.5 4B \(likely out of memory\): reloaded it from this browser/.test(t3[0]), "dropped once: reloaded from this browser, the step tried again, and the card says so", t3);
  ok("W-new-worker", workerFetches() === 2, "the reload is in a new worker");
  // ---- dropped again: a plain error
  await say("LOSE ALWAYS please", `${idle} && /too big for this device/.test(${TEXT}(${lastTurn}))`);
  ok("W-too-big", /smaller model|smaller context|close other tabs/.test(await ev(`${TEXT}(${lastTurn})`)), "dropped twice: a plain error saying what to do");

  // ---- the Context setting: auto said with its value here; a choice kept and said on the line
  await ev(`(document.querySelector('#agent-opts .om-line').click(), document.querySelector('.om-menu [role=group]:last-of-type button').click(), true)`);
  await until(`!!document.querySelector('select.om-ctx') && /Auto \\(4,096 tokens here\\)/.test(document.querySelector('select.om-ctx').options[0].textContent)`);
  ok("W-ctx-auto", true, "Model settings: Context, auto said as 4,096 tokens here");
  await ev(`(() => { const s = document.querySelector('select.om-ctx'); s.value = '2048'; s.dispatchEvent(new Event('change')); return true; })()`);
  await until(`/context 2,048/.test(document.querySelector('#agent-opts .om-line')?.textContent ?? '')`);
  ok("W-ctx-set", true, "a chosen context kept and said on the line");
  await ev(`(document.querySelector('.om-set-dlg, [role=dialog]')?.querySelector('button[aria-label=Close], .om-close')?.click(), document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })), true)`);

  // ---- a reload: the chat's model kept; its next turn loads it from this browser, at the chosen context
  await open("&ui=next", null);
  await until(`/Qwen3\\.5 4B · this browser/.test(document.getElementById('who').textContent)`);
  await say("after reload", `/local: after reload/.test(${TEXT}(${lastTurn})) && ${idle}`);
  const t5 = await ev(`[...${lastTurn}.querySelectorAll('.model-prep')].map((c) => c.dataset.prep + ':' + c.innerText)`);
  ok("W-cached", t5.length === 1 && /^ready:Qwen3\.5 4B ready \(loaded from this browser, [\d.]+ s; context 2,048 tokens\)/.test(t5[0]), "after a reload: loaded from this browser (nothing downloaded), at the chosen context", t5);

  // ---- N2: draw a spiral, at 2,048 tokens: run_python (real Python in this browser), then write, then the answer
  await say("draw a SPIRAL please", `/spiral done/.test(${TEXT}(${lastTurn})) && ${idle}`, 180000);
  const sp = await ev(`(() => { const t = ${lastTurn}; return { text: ${TEXT}(t) }; })()`);
  const said = /spiral done: saved=([^|]+)\|tools=([^|]+)\|size=(\d+)\|sys=(\d+)/.exec(sp.text);
  const budget = (2048 - 512 - 300) * 3;
  ok("W-lean-tools", said && said[2] === "ls,read,write,edit,open,notebook_check,run_python,search,final" && Number(said[4]) + 1500 <= budget && Number(said[3]) <= budget, "its steps are offered the lean tools (at 2,048 tokens without the whiteboards'), the system prompt leaves room for a turn, and each request fits the 2,048-token budget", said?.slice(1));
  const REG = `globalThis[Symbol.for('sagebrush.file-locations.v1')].registered.get('browser')`;
  const folder = said?.[1]?.slice("browser:".length) ?? "";
  const png = folder ? await ev(`${REG}.read(${JSON.stringify(folder + "spiral.png")}).then((r) => [...r.bytes.slice(0, 4)], () => null)`) : null;
  const md = folder ? await ev(`${REG}.read(${JSON.stringify(folder + "spiral.md")}).then((r) => new TextDecoder().decode(r.bytes), () => null)`) : null;
  ok("W-spiral", /^\/Agents\/[^/]+\/$/.test(folder) && JSON.stringify(png) === "[137,80,78,71]" && md === "A spiral, r = t.", "the in-browser model drew the spiral: Python's PNG saved in the chat's working folder, and its write made a file there", { folder, png, md });
  ok("W-spiral-rows", /Ran Python/.test(sp.text) && /Wrote/.test(sp.text), "its tool rows are drawn: Ran Python, Wrote", sp.text.slice(0, 400));

  // ---- the picker opened on a chat's OpenRouter model, "This browser" chosen before OpenRouter's catalogue arrives:
  //      the catalogue's late answer never brings the OpenRouter model back (Codex's review, Dec 21: Use chose it)
  await open("&ui=next", `localStorage.setItem('sb-open-model-openrouter', ${JSON.stringify(`${STUB}/api/v1`)}); localStorage.setItem('sb-open-model-keys-v1', JSON.stringify({ openrouter: 'sk-or-stand-in' }));`);
  await ev(`(document.getElementById('who').click(), document.querySelector('#who-info .om-who-use').click(), true)`);
  await until(`!!document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]')`);
  await ev(`(document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]').click(), true)`);
  await until(`!document.querySelector('.om-dlg .om-use').disabled`);
  await ev(`(document.querySelector('.om-dlg .om-use').click(), true)`);
  await until(`!document.querySelector('.om-dlg') && /Agent 1B · OpenRouter/.test(document.getElementById('who').textContent)`);
  await sleep(500); // (the chats' save)
  let release;
  held = { promise: new Promise((r) => (release = r)) };
  const asked = catAsked;
  await open("&ui=next", null);
  await until(`/Agent 1B · OpenRouter/.test(document.getElementById('who').textContent)`);
  await ev(`(document.getElementById('who').click(), document.querySelector('#who-info .om-who-change').click(), true)`);
  await until(`!!document.querySelector('.om-dlg .om-tabs [data-tab="openrouter"][aria-selected=true]')`);
  for (let i = 0; i < 100 && catAsked === asked; i++) await sleep(50);
  await ev(`(document.querySelector('.om-dlg .om-tabs [data-tab="webllm"]').click(), true)`);
  await until(`!!document.querySelector('.om-dlg .om-item[data-id="${four}"]')`);
  await ev(`(document.querySelector('.om-dlg .om-item[data-id="${four}"]').click(), true)`);
  await until(`/in this browser/.test(document.querySelector('.om-dlg .om-chosen').textContent)`);
  const answered = catAnswered;
  release(); held = null;
  for (let i = 0; i < 100 && catAnswered === answered; i++) await sleep(50);
  await sleep(600);
  const chosen = await ev(`document.querySelector('.om-dlg .om-chosen').textContent`);
  await ev(`(document.querySelector('.om-dlg .om-use').click(), true)`);
  await sleep(300);
  const who = await ev(`document.querySelector('.om-dlg') ? 'still open' : document.getElementById('who').textContent`);
  ok("W-late-catalogue", catAsked > asked && catAnswered > answered && /in this browser/.test(chosen) && /Qwen3\.5 4B · this browser/.test(who), "This browser chosen while OpenRouter's catalogue was loading: its late answer leaves the choice, and Use takes the model in this browser", { chosen, who, catAsked, asked });

  ok("W-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  stub.close(); stub.closeAllConnections?.();
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  rmSync(tmp, { recursive: true, force: true });
}
process.exit(code);
