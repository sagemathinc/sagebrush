// ci: web-artifacts.2 order=35 runner=bun chrome
// The line under the message box of a chat on a host, and its menu (page/host-agents.ts, om/settings.ts lineMenu), in
// headless Chromium against an assembled host and a stand-in for OpenRouter: another open model in the middle of a chat, a
// third added, by mouse, by keyboard and on a phone; "Model settings…" with the chat's Temperature and Max steps, which its
// next turn has; what's said at the limit, whose link opens that row, and "go on"; Claude's and Codex's; an older host.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-model-line.mjs
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { newDevice, pairedClient } from "../../host/test/client.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-line-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder with a project in it, removed at the end unless KEEP=1; its own folder inside that
//  home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-linehome-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
process.env.STUB_REQUESTS = join(home, "requests.jsonl");
process.env.STUB_HOLD = join(home, "hold");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
// (what the test does before one of the page's calls is answered, with the host's verbs; what it gives is the answer)
const before = {}, call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { const a = await before[name]?.(raw, this); return a ?? call0.call(this, name, raw, ctx); };
// (a stand-in for OpenRouter as the host calls it, and for a server of the person's own)
const KEY = "sk-or-v1-" + "a1b2c3d4".repeat(8), asked = [];
let calls = 0, tools = false, many = Infinity, cost = 0;
const provider = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
  if (new URL(req.url).pathname.endsWith("/key")) return Response.json({ data: { limit: 2, limit_remaining: 1.5, usage: 0.5, expires_at: null } });
  asked.push(await req.json());
  const c = (delta, finish_reason = null) => `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
  if (tools === "slow") await sleep(4000);
  if (many !== Infinity) await sleep(10);
  const more = tools === true && many-- > 0;
  const said = more && many !== Infinity ? c({ role: "assistant", tool_calls: [{ index: 0, id: `call_${++calls}`, type: "function", function: { name: "read", arguments: JSON.stringify({ path: `long${calls % 7}.txt` }) } }] }) + c({}, "tool_calls") : more ? c({ role: "assistant", tool_calls: [{ index: 0, id: `call_${++calls}`, type: "function", function: { name: "ls", arguments: JSON.stringify({ path: "./".repeat(1 + (calls % 5)) }) } }] }) + c({}, "tool_calls") : c({ role: "assistant", content: tools === true ? "All read." : `Answer ${++calls} of ${asked.at(-1).model}.` }) + c({}, "stop");
  return new Response(said + (cost ? `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", choices: [], usage: { prompt_tokens: 900, completion_tokens: 20, cost } })}\n\n` : "") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
} });
const OR0 = `http://127.0.0.1:${provider.port}/api/v1`;
let H = startHost({ ...hostOpts, port: 0, openModels: { openRouterBase: OR0 } });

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
  let confirmed = "", leaveAsked = 0, sees = null, answerMe = {}, held = null;
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Fetch.requestPaused" && held) held.push(m.params.requestId);
    else if (m.method === "Fetch.requestPaused") cdp.send(JSON.stringify({ id: ++n, method: "Fetch.fulfillRequest", params: { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "application/json" }, { name: "cache-control", value: "no-store" }, { name: "access-control-allow-origin", value: "*" }], body: Buffer.from(JSON.stringify(answerMe)).toString("base64") } }));
    // (the page's "leave this page?" on a reload: counted, and accepted)
    else if (m.method === "Page.javascriptDialogOpening") { if (m.params.type === "beforeunload") leaveAsked++; else confirmed = m.params.message; cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } })); }
    else if (sees && !m.id) sees(m);
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch { return false; } };
  await send("Runtime.enable");
  await send("Page.enable");
  // (window.lag: so many ms for each message from a host to come in, in their order)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const W = WebSocket; let left = 0; window.lag = Number(sessionStorage.getItem("lag0") ?? 0); window.WebSocket = class extends W { constructor(...a) { super(...a); this.addEventListener("message", (e) => { if (e.late || (!window.lag && !left)) return; e.stopImmediatePropagation(); left++; setTimeout(() => { left--; const x = new MessageEvent("message", { data: e.data, origin: e.origin }); x.late = true; this.dispatchEvent(x); }, Math.max(window.lag, 1)); }); } }; })()` });
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const go = async (url) => {
    await send("Page.navigate", { url });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(300);
  };

  // (SHOTS: a folder there is, for pictures of it)
  const shots = process.env.SHOTS;
  const shot = async (name, w = 1440, h = 900, mobile = false) => {
    if (!shots) return;
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
    await sleep(400);
    writeFileSync(join(shots, `${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  };
  const wide = () => send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // ---- a chat on each agent there; two open models
  const p0 = H.pairingLink(), c1 = (await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: p0.code })).client;
  const add = (model, name) => H.models.add({ provider: "openrouter", model, name, key: KEY }).id;
  const big = add("tiny/big-9b", "Big 9B"), small = add("tiny/small-2b", "Small 2B");
  const make = (agent, title, set = {}) => { const { id } = H.chats.create(agent, title); H.chats.set(id, set); return id; };
  const chat = make("open", "primes", { model: big }), claude = make("claude", "claude's"), codex = make("codex", "codex's");
  const meta = (id = chat) => H.chats.get(id).meta;

  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
  await go(`${origin}/agents/?speed=20&n=1#${H.transport.pairing().query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
  await ev(`document.querySelector("dialog[open] .sb-yes").click()`);
  await until(`!!document.querySelector('#threads [data-thread="${codex}"]')`, 15000);
  await until(`!document.querySelector("dialog[open]")`, 10000).catch(() => ev(`document.querySelector("dialog[open]").close()`));
  answerMe = { data: [{ id: "tiny/agent-1b", name: "Tiny: Agent 1B", context_length: 32768, pricing: { prompt: "0.00000002", completion: "0.00000004" }, supported_parameters: ["tools", "stop"], is_open_weight: true, created: 1766000000 }] };
  await send("Fetch.enable", { patterns: [{ urlPattern: "https://openrouter.ai/*" }] });
  const show = async (id) => { await ev(`document.querySelector('#threads [data-thread="${id}"]').click()`); await until(`document.querySelector('#threads [data-thread="${id}"]').classList.contains("on")`, 10000); };
  const LINE = "#agent-opts > .om-line", line = () => ev(`(() => { const e = document.querySelector("${LINE}"); return e && !e.closest("[hidden]") ? e.innerText.replace(/\\s+/g, " ").replace(" · OpenRouter", "").trim() : ""; })()`);
  const lineIs = (re, ms) => seen(`${re}.test(document.querySelector("${LINE}")?.innerText ?? "")`, ms);
  const spot = (js) => ev(`(() => { const e = ${js}; if (!e || e.disabled) return null; e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(), x = r.x + Math.min(r.width / 2, 60), y = r.y + r.height / 2; return e.contains(document.elementFromPoint(x, y)) ? [x, y] : null; })()`);
  let phone = false;
  const press = async (js) => {
    let at = null; for (let i = 0; i < 60 && !at; i++) { at = await spot(js).catch(() => null); if (!at) await sleep(50); }
    if (!at) return false;
    if (phone) { await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at[0], y: at[1] }] }); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); }
    else for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: "left", clickCount: 1 });
    return true;
  };
  const key = async (k, text) => { const code = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38, End: 35 }[k]; await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: k, windowsVirtualKeyCode: code, ...(k === "Enter" ? { text: "\r" } : {}) }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: code }); };
  const menu = () => ev(`(() => { const m = document.querySelector(".om-menu"); return m && { rows: [...m.querySelectorAll("button")].map((b) => (b.getAttribute("aria-checked") === "true" ? "* " : "") + b.textContent.replace(" · OpenRouter", "")), note: m.querySelector("p")?.textContent ?? "" }; })()`);
  const openMenu = async () => (await press(`document.querySelector("${LINE}")`)) && seen(`!!document.querySelector(".om-menu")`, 3000);
  const item = (t) => press(`[...document.querySelectorAll(".om-menu button")].find((b) => b.textContent.replace(" · OpenRouter", "") === ${JSON.stringify(t)})`);
  const D = "dialog.host-chat-dlg", row = (label, v) => ev(`(() => { const s = document.querySelector('${D} [data-k="${label}"]'); if (!s) return null; const v = ${JSON.stringify(v ?? null)}; if (v !== null) { s.value = v; s.onchange(); } const n = document.querySelector('${D} [data-k="${label}"]'); return { value: n.value, all: [...n.options].map((o) => o.textContent).join() }; })()`);
  const button = (t) => press(`[...document.querySelectorAll("${D} button")].find((b) => b.textContent === ${JSON.stringify(t)})`), closed = () => seen(`!document.querySelector("${D}")`, 5000);
  const turn = async (id, text) => { const L = H.chats.get(id), n0 = asked.length, over = () => L.after(0, 1e9).filter((e) => e.params.event?.type === "turn_finished" || e.params.type === "turn_finished").length, was = over(); H.chats.send(id, { id: `m-${Math.random().toString(36).slice(2, 12)}`, text }); for (let i = 0; i < 4000 && over() === was; i++) await sleep(50); return asked.slice(n0); };
  const wasAsked = (r) => JSON.stringify(r?.messages ?? "");

  // ---- the line, and another model in the middle of a chat, by mouse
  await show(chat);
  ok("ML-line", await lineIs("/^Big 9B/"), "a chat on an open model there: what it runs on stands under the message box", await line());
  ok("ML-line-says", (await line()) === "Big 9B · temp 0 · ∞ steps", "…with its temperature and its limit of steps", await line());
  const at0 = await ev(`(() => { const b = document.querySelector(".composer").getBoundingClientRect(), r = document.querySelector("${LINE}").getBoundingClientRect(); return [r.top - b.bottom, r.right - b.right, innerHeight - r.bottom]; })()`);
  ok("ML-place", at0[0] >= 0 && at0[0] < 14 && Math.abs(at0[1]) < 14 && at0[2] >= 0, "just under it, at its right", at0);
  await turn(chat, "What are primes?");
  await openMenu();
  const m1 = await menu();
  ok("ML-menu", m1?.rows.join() === "* Big 9B,Small 2B,Add another model…,Model settings…" && m1.note === "A change takes effect at its next turn.", "its menu: this host's open models, the chat's marked; another; its settings; and when a change counts", m1);
  await shot("open-menu"); await wide();
  await item("Small 2B");
  ok("ML-other", await lineIs("/^Small 2B/") && meta().model === small && !(await menu()), "another one chosen: the chat's on it at once", [meta().model, await line()]);
  const r2 = await turn(chat, "And twins?");
  ok("ML-other-talk", r2[0]?.model === "tiny/small-2b" && /What are primes\?/.test(wasAsked(r2[0])) && /Answer 1 of tiny.big-9b/.test(wasAsked(r2[0])), "the next turn is that one's, with the talk so far", wasAsked(r2[0]).slice(-500));

  // ---- by keyboard; Escape closes the menu alone, also while a turn runs
  await ev(`(document.querySelector("${LINE}").focus(), true)`);
  await key("Enter"); await until(`!!document.querySelector(".om-menu")`, 3000);
  const on1 = await ev(`document.activeElement?.textContent.replace(" · OpenRouter", "")`);
  await key("ArrowUp"); const on2 = await ev(`document.activeElement?.textContent.replace(" · OpenRouter", "")`); await key("Enter");
  ok("ML-keys", on1 === "Small 2B" && on2 === "Big 9B" && await lineIs("/^Big 9B/") && meta().model === big && await seen(`document.activeElement?.matches("${LINE}")`, 3000), "by keyboard: from the one chosen to the one above it, and back on the line", [on1, on2, meta().model, await ev(`document.activeElement?.outerHTML?.slice(0, 120)`)]);
  tools = "slow"; H.chats.send(chat, { id: "m-slow-000001", text: "slowly" }); await until(`!document.querySelector("#stop").hidden`, 5000);
  await openMenu(); await key("Escape"); await sleep(300);
  ok("ML-escape", !(await menu()) && H.chats.isRunning(chat) && await ev(`document.activeElement?.matches("${LINE}")`), "Escape closes it, and the turn goes on");
  tools = false; await until(`document.querySelector("#stop").hidden`, 15000);
  await openMenu(); await press(`document.querySelector("#log")`); ok("ML-away", await seen(`!document.querySelector(".om-menu")`, 2000), "a press elsewhere closes it too");
  await openMenu(); await press(`document.querySelector("${LINE}")`); await sleep(200); ok("ML-again", !(await menu()), "and one on the line again");

  // ---- a third, added from the menu
  await openMenu(); await item("Add another model…");
  await until(`document.querySelectorAll(".om-dlg .om-item").length > 0`, 15000);
  await ev(`document.querySelector(".om-dlg .om-key").focus()`); await send("Input.insertText", { text: KEY });
  await ev(`document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]').click()`); await press(`document.querySelector(".om-dlg .om-use:not([disabled])")`);
  ok("ML-added", await lineIs("/Agent 1B/", 15000) && H.models.get(meta().model)?.model === "tiny/agent-1b" && H.models.list().length === 3 && !(await ev(`!!document.querySelector("dialog[open]")`)), "one more, added on that host straight from the menu, and the chat is on it", [await line(), H.models.list().length, meta().model]);

  // ---- its settings: the last line, or the chat's ⋯
  await openMenu(); await item("Model settings…"); await until(`!!document.querySelector('${D} [data-k="Max steps"]')`, 5000);
  const t0 = await row("Temperature"), s0 = await row("Max steps");
  ok("ML-rows", t0.value === "0" && t0.all === "0,0.3,0.7,1" && s0.value === "0" && s0.all === "12,24,50,100,200,500,Unlimited", "Model settings…: Temperature, and Max steps up to Unlimited", [t0, s0]);
  const words = await ev(`document.querySelector("${D}").innerText`);
  ok("ML-words", /0 gives the steadiest answers; higher ones vary more\./.test(words) && /The most model steps in one turn before it must answer\. Unlimited: until it answers, you press Stop, or your key's limit is reached\./.test(words), "in the words of a model in the page", words);
  await shot("open-settings"); await shot("open-settings-phone", 390, 780, true); await wide();
  await row("Temperature", "0.7"); await row("Max steps", "12"); await button("Cancel"); await closed();
  ok("ML-cancel", meta().maxSteps === undefined && meta().temperature === undefined, "Cancel changes nothing", meta());
  await openMenu(); await item("Model settings…"); await until(`!!document.querySelector('${D} [data-k="Max steps"]')`, 5000);
  await row("Temperature", "0.7"); await row("Max steps", "12"); await button("Save"); await closed();
  ok("ML-save", meta().maxSteps === 12 && meta().temperature === 0.7 && await lineIs("/temp 0\\.7 · 12 steps/") && meta(claude).maxSteps === undefined, "Save: this chat's own, and the line says so", [meta(), await line()]);

  // ---- the limit reached: what to do, a link to that row, and "go on"
  tools = true; const r3 = await turn(chat, "List every folder");
  const LINK = `[...document.querySelectorAll("#log .settings-link")].at(-1)`;
  await until(`!!${LINK}`, 10000);
  ok("ML-limit", r3.length === 12 && r3.every((r) => r.temperature === 0.7) && await ev(`${LINK}.parentElement.innerText`) === 'Stopped after 12 steps. Say "go on" to let it continue, or raise the limit in Model settings.', "after 12 steps it says so, and what to do", [r3.length, await ev(`${LINK}.parentElement.innerText`)]);
  await shot("limit"); await wide();
  await press(LINK);
  ok("ML-link", await seen(`document.querySelector("${D}")?.open && document.activeElement?.dataset.k === "Max steps"`, 5000), "the link opens the window at Max steps", await ev(`document.activeElement?.outerHTML?.slice(0, 100)`));
  await row("Max steps", "0"); await button("Save"); await closed();
  ok("ML-unlimited", meta().maxSteps === 0 && await lineIs("/∞ steps/"), "Unlimited", [meta().maxSteps, await line()]);
  await ev(`${LINK}.focus()`); await key("Enter");
  ok("ML-link-key", await seen(`document.querySelector("${D}")?.open && document.activeElement?.dataset.k === "Max steps"`, 5000), "by keyboard too"); await key("Escape"); await closed();
  tools = false; const r4 = await turn(chat, "go on"), all4 = wasAsked(r4[0]);
  ok("ML-go-on", /List every folder/.test(all4) && r4[0].messages.filter((m) => m.role === "tool").length >= 12 && !/one reply left/.test(all4), "\"go on\": it has what it was asked and each step it took", { n: r4[0]?.messages.length });
  await ev(`(document.querySelector('#threads [data-thread="${chat}"]').closest(".trow").querySelector(".thread-more").click(), true)`); await press(`[...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Agent and model…")`);
  ok("ML-more", await seen(`!!document.querySelector('${D} [data-k="Max steps"]') && !!document.querySelector('${D} [data-k="Temperature"]')`, 5000) && (await row("Max steps")).value === "0", "the chat's ⋯, Agent and model…: the same rows"); await button("Cancel"); await closed();

  // ---- a turn of 1,000 steps, in the chat shown: the page stays quick, and says how far it is
  mkdirSync(join(home, "work"), { recursive: true }); for (let i = 0; i < 7; i++) writeFileSync(join(home, "work", `long${i}.txt`), `part ${i} ${"lorem ipsum ".repeat(600)}`);
  many = 1000; tools = true; cost = 0.0005;
  await ev(`(window.gaps = [], window.watchOn = true, (() => { let t = performance.now(); const f = () => { const n = performance.now(); if (n - t > 100) window.gaps.push(Math.round(n - t)); t = n; if (window.watchOn) requestAnimationFrame(f); }; requestAnimationFrame(f); })(), true)`);
  const t1 = Date.now(), run = turn(chat, "Read all of it"), midway = await seen(`/\\$0\\.\\d+ so far/.test(document.querySelector("#log .status.working")?.innerText ?? "") && /\\d+ steps/.test([...document.querySelectorAll("#log details.steps > summary")].at(-1)?.innerText ?? "")`, 60_000);
  await shot("long-turn"); await wide();
  const r5 = await run, took = Date.now() - t1; tools = false; many = Infinity; cost = 0;
  const drawn = await seen(`/All read\\./.test(document.querySelector("#log").innerText) && document.querySelector("#stop").hidden`, 20000), gaps = await ev(`(window.watchOn = false, window.gaps.sort((a, b) => b - a))`);
  ok("ML-long", r5.length === 1001 && drawn && gaps.length > 0 ? Math.max(...gaps) < 1500 : drawn, "1,000 steps: drawn to the end, with no long stop on the page", { n: r5.length, drawn, took, gaps: gaps.slice(0, 8), all: gaps.reduce((x, y) => x + y, 0) });
  console.log(`     (${took} ms, the page's longest stops ${gaps.slice(0, 5).join(", ")} ms)`);
  ok("ML-so-far", midway, "while it runs: its steps, and what it has cost so far", await ev(`document.querySelector("#log").innerText.slice(-300)`));

  // (a line at each full dollar, with Stop beside it)
  many = 500; tools = true; cost = 1; const T = `[...document.querySelectorAll("#log .turn")].at(-1)`, dear = turn(chat, "Read it once more");
  const said1 = await seen(`!!document.querySelector("#log [data-stop-turn]")`); cost = 0.0001; const words1 = await ev(`document.querySelector("#log .spent")?.innerText.replace(/\\s+/g, " ").trim()`);
  await ev(`(document.querySelector("#log [data-stop-turn]")?.click(), true)`); const ended = await Promise.race([dear, sleep(5000).then(() => null)]); if (!ended) { many = 0; await dear; } tools = false; many = Infinity; cost = 0;
  ok("ML-dollar", said1 && /^This turn has cost \$\d so far\. Stop$/.test(words1) && ended?.length < 400 && await seen(`document.querySelector("#stop").hidden && !${T}.querySelector("[data-stop-turn]") && /This turn has cost \\$1 so far/.test(${T}.innerText)`, 5000), "what it has cost, at a full dollar; Stop beside it ends the turn, the line stays", { said1, words1, n: ended?.length, end: await ev(`${T}.innerText.slice(-200)`) });

  // ---- Claude's and Codex's line there, a new chat's, and in this browser none of it
  const others = [];
  for (const [id, re] of [[claude, "/^(Opus|Sonnet|Fable|Haiku|Claude)/"], [codex, "/./"]]) {
    await show(id); await lineIs(re); await sleep(500); await openMenu(); const m = await menu(); others.push([await line(), m]); await shot(id === claude ? "claude-menu" : "codex-menu"); await wide(); await key("Escape");
  }
  ok("ML-claude", others.every(([l, m]) => l && m?.rows.at(-1) === "Agent and model…" && !m.rows.includes("Add another model…") && m.rows.some((r) => r.startsWith("* "))), "Claude's and Codex's: their models and thinking levels, and last Agent and model…", others);
  await show(claude); await openMenu(); await item("high"); for (let i = 0; i < 60 && meta(claude).effort !== "high"; i++) await sleep(50);
  ok("ML-level", meta(claude).effort === "high" && await lineIs("/ · high$/"), "a thinking level chosen there", [meta(claude).effort, await line()]);
  await openMenu(); await item("Agent and model…"); ok("ML-claude-rows", await seen(`!!document.querySelector('${D} [data-k="Thinking"]')`, 5000) && (await row("Max steps")) === null && (await row("Temperature")) === null, "its window has no rows of an open model"); await button("Cancel"); await closed();
  await ev(`(document.querySelector('#threads .tnew-host[title="New chat on lab box"]').click(), true)`); await until(`!document.querySelector("#log .turn")`, 5000); await sleep(300);
  await openMenu(); await item("Agent and model…"); await until(`!!document.querySelector('${D} [data-k="Agent"]')`, 5000); await row("Agent", "open"); await row("Model", small); await row("Max steps", "24"); await button("Save"); await closed();
  await openMenu(); await item("Big 9B"); await lineIs("/^Big 9B/");
  ok("ML-new", (await line()) === "Big 9B · temp 0 · 24 steps", "a new chat, before its first message: chosen for it", await line());
  await ev(`document.querySelector("#editor .mb-block, #editor textarea").focus()`).catch(() => {}); await press(`document.querySelector("#editor .mb")`); await send("Input.insertText", { text: "Hello there" }); await sleep(200); await press(`document.querySelector("#send")`);
  await until(`!!document.querySelector("#log .turn")`, 10000); await sleep(500);
  const made = H.chats.list().find((c) => ![chat, claude, codex].includes(c.id));
  ok("ML-new-made", made?.model === big && made.maxSteps === 24, "…and its host has it with the first message", made);

  // ---- a phone
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 780, deviceScaleFactor: 2, mobile: true }); await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 }); phone = true;
  await go(`${origin}/agents/?ui=next&n=phone&chat=${chat}`); await until(`!!document.querySelector("${LINE}") && ${JSON.stringify("x")} && /on lab box/.test(document.querySelector("#who").innerText + " on lab box")`, 15000); await lineIs("/Agent 1B/", 15000);
  const opened = await openMenu(), fits = await ev(`(() => { const r = document.querySelector(".om-menu")?.getBoundingClientRect(), b = document.querySelector(".om-menu button")?.getBoundingClientRect(); return r && [r.left >= 0, r.right <= innerWidth, r.top >= 0, r.bottom <= innerHeight, b.height >= 40, document.documentElement.scrollWidth <= innerWidth]; })()`);
  await shot("open-phone", 390, 780, true);
  await item("Small 2B"); ok("ML-phone", opened && fits?.every(Boolean) && await lineIs("/^Small 2B/") && meta().model === small, "on a phone: the menu is on the screen, and a touch chooses", [opened, fits, await line()]);
  await openMenu(); await item("Model settings…"); ok("ML-phone-settings", await seen(`(() => { const r = document.querySelector('${D} [data-k="Max steps"]')?.getBoundingClientRect(); return r && r.width > 0 && r.right <= innerWidth; })()`, 5000), "and its settings"); await button("Cancel"); await closed();
  phone = false; await send("Emulation.setTouchEmulationEnabled", { enabled: false }); await wide();

  // ---- a host from before a chat had them
  const list0 = () => ({ result: { models: H.models.list(), strict: false } });
  before["models.list"] = list0;
  await go(`${origin}/agents/?speed=20&n=older&chat=${chat}`); await lineIs("/^Small 2B/", 15000); await sleep(500);
  const old = await line(); await openMenu(); const m9 = await menu(); await item("Model settings…"); await until(`!!document.querySelector('${D} [data-k="Model"]')`, 5000); await sleep(300);
  ok("ML-older", old === "Small 2B" && m9.rows.length === 5 && (await row("Max steps")) === null && (await row("Temperature")) === null, "an older host: neither is shown, and its models are changed all the same", [old, m9]);
  await button("Cancel"); delete before["models.list"];
  ok("ML-page", exceptions.length === 0, "nothing threw on the page", exceptions);

  console.log(fails ? `${fails} of ${checks} FAILED` : `all ${checks} pass`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  try { await H.stop(); } catch {}
  provider.stop(true);
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true });
}
process.exit(code);
