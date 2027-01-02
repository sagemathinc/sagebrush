// ci: web-artifacts.2 order=35 runner=bun chrome
// The line in the message box of a chat on a host, and its menu (page/host-agents.ts, om/settings.ts lineMenu), in
// headless Chromium against an assembled host and a stand-in for OpenRouter: another open model in the middle of a chat, a
// third added, by mouse, by keyboard and on a phone; "Model settings…", the window it was; Claude's and Codex's models and
// thinking levels; a new chat's, before its first message.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-model-line.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/test/host-yes.mjs";
import { newDevice, pairedClient } from "../../host/test/client.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 1500) : ""}`);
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
// (a stand-in for OpenRouter as the host calls it, and for a server of the person's own)
const KEY = "sk-or-v1-" + "a1b2c3d4".repeat(8), asked = [];
let slow = false, slowList = 0;
const provider = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
  if (new URL(req.url).pathname.endsWith("/key")) return Response.json({ data: { limit: 2, limit_remaining: 1.5, usage: 0.5, expires_at: null } });
  // (its catalogue, asked without a key: those that can be told how much to think; `slowList`: later)
  if (req.method === "GET") await sleep(slowList);
  if (req.method === "GET") return Response.json({ data: ["a", "b", "c", "d", "e", "f", "g", "h", "i"].map((x) => ({ id: `tiny/deep-${x}`, context_length: 32768, supported_parameters: ["tools", "reasoning"], reasoning: { supported_efforts: x === "c" ? ["none", "high"] : ["none", "low", "high", "max"] } })) });
  asked.push(await req.json());
  const c = (delta, finish_reason = null) => `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
  if (slow) await sleep(4000);
  return new Response(c({ role: "assistant", content: `Answer ${asked.length} of ${asked.at(-1).model}.` }) + c({}, "stop") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
} });
const OR0 = `http://127.0.0.1:${provider.port}/api/v1`;
const H = startHost({ ...hostOpts, port: 0, openModels: { openRouterBase: OR0 } });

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
  ok("ML-line", await lineIs("/^Big 9B/"), "a chat on an open model there: what it runs on stands in the message box", await line());
  const at0 = await ev(`(() => { const b = document.querySelector(".composer").getBoundingClientRect(), r = document.querySelector("${LINE}").getBoundingClientRect(), s = document.querySelector("#send").getBoundingClientRect(); return [r.top - b.top, b.bottom - r.bottom, s.left - r.right, innerHeight - b.bottom]; })()`);
  ok("ML-place", at0[0] > 0 && at0[1] > 0 && at0[2] >= 0 && at0[2] < 60 && at0[3] >= 0 && at0[3] < 20, "in it, before Send, and nothing under it", at0);
  await turn(chat, "What are primes?");
  await openMenu();
  const m1 = await menu();
  ok("ML-menu", m1?.rows.join() === "* Big 9B,Small 2B,Add another model…,Model settings…,Show usage" && m1.note === "A change takes effect at its next turn.", "its menu: this host's open models, the chat's marked; another; its settings; and when a change counts", m1);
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
  slow = true; H.chats.send(chat, { id: "m-slow-000001", text: "slowly" }); await until(`!document.querySelector("#stop").hidden`, 5000);
  await openMenu(); await key("Escape"); await sleep(300);
  ok("ML-escape", !(await menu()) && H.chats.isRunning(chat) && await ev(`document.activeElement?.matches("${LINE}")`), "Escape closes it, and the turn goes on");
  slow = false; await until(`document.querySelector("#stop").hidden`, 15000);
  await openMenu(); await press(`document.querySelector("#log")`); ok("ML-away", await seen(`!document.querySelector(".om-menu")`, 2000), "a press elsewhere closes it too");
  await openMenu(); await press(`document.querySelector("${LINE}")`); await sleep(200); ok("ML-again", !(await menu()), "and one on the line again");

  // ---- a third, added from the menu
  // (a host that has a key offers it, and the field only for another one)
  const typeKey = async () => {
    const other = `document.querySelector(".om-dlg .om-other-key:not([hidden])")`, field = `document.querySelector(".om-dlg .om-key")`;
    if (await ev(`!!${other} && !${field}.getClientRects().length`)) await press(other);
    await ev(`${field}.focus()`); await send("Input.insertText", { text: KEY });
  };
  await openMenu(); await item("Add another model…");
  await until(`document.querySelectorAll(".om-dlg .om-item").length > 0`, 15000);
  await typeKey();
  await ev(`document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]').click()`); await press(`document.querySelector(".om-dlg .om-use:not([disabled])")`);
  ok("ML-added", await lineIs("/Agent 1B/", 15000) && H.models.get(meta().model)?.model === "tiny/agent-1b" && H.models.list().length === 3 && !(await ev(`!!document.querySelector("dialog[open]")`)), "one more, added on that host straight from the menu, and the chat is on it", [await line(), H.models.list().length, meta().model]);

  // ---- its settings: the last line, and the window is the one of the chat's ⋯
  await openMenu(); await item("Model settings…");
  ok("ML-settings", await seen(`!!document.querySelector('${D} [data-k="Model"]')`, 5000) && (await row("Agent")).value === "open" && /Agent 1B/.test((await row("Model")).all), "Model settings…: the chat's own window", [await row("Agent"), await row("Model")]);
  await row("Model", big); await button("Cancel"); await closed();
  ok("ML-cancel", H.models.get(meta().model)?.model === "tiny/agent-1b" && await lineIs("/Agent 1B/"), "Cancel changes nothing", [meta().model, await line()]);

  // ---- the chat's own temperature and limit of steps
  await openMenu(); await item("Model settings…"); await until(`!!document.querySelector('${D} [data-k="Max steps"]')`, 5000).catch(() => {});
  const t0 = await row("Temperature"), s0 = await row("Max steps");
  ok("ML-own-rows", t0?.value === "0" && t0.all === "0,0.3,0.7,1" && s0?.value === "50" && s0.all === "12,24,50,100,200,500,Unlimited", "Temperature and Max steps, as the host has them", [t0, s0]);
  await row("Temperature", "0.7"); await row("Max steps", "12"); await shot("settings"); await shot("settings-phone", 390, 800, true); await wide(); await button("Cancel"); await closed();
  ok("ML-own-cancel", meta().temperature === undefined && meta().maxSteps === undefined, "Cancel changes neither", meta());
  await openMenu(); await item("Model settings…"); await until(`!!document.querySelector('${D} [data-k="Model"]')`, 5000); await row("Temperature", "0.7"); await row("Max steps", "12"); await button("Save"); await closed();
  ok("ML-own-save", meta().temperature === 0.7 && meta().maxSteps === 12 && await lineIs("/temp 0\\.7 · 12 steps/") && meta(claude).maxSteps === undefined, "Save: this chat's own, and the line says so", [meta(), await line()]);
  const own = await turn(chat, "And cousins?"); ok("ML-own-turn", own[0]?.temperature === 0.7, "its next turn has that temperature", own[0]?.temperature);
  await openMenu(); await item("Model settings…"); await until(`!!document.querySelector('${D} [data-k="Model"]')`, 5000); await row("Max steps", "0"); await button("Save"); await closed();
  ok("ML-own-unlimited", meta().maxSteps === 0 && await lineIs("/∞ steps/"), "Unlimited", [meta().maxSteps, await line()]);

  // ---- Claude's and Codex's line there, and a new chat's
  const others = [];
  for (const [id, re] of [[claude, "/^(Opus|Sonnet|Fable|Haiku|Claude)/"], [codex, "/./"]]) {
    await show(id); await lineIs(re); await sleep(500); await openMenu(); const m = await menu(); others.push([await line(), m]); await shot(id === claude ? "claude-menu" : "codex-menu"); await wide(); await key("Escape");
  }
  ok("ML-claude", others.every(([l, m]) => l && m?.rows.at(-2) === "Agent and model…" && !m.rows.includes("Add another model…") && m.rows.some((r) => r.startsWith("* "))), "Claude's and Codex's: their models and thinking levels, and last Agent and model…", others);
  await show(claude); await openMenu(); await item("high"); for (let i = 0; i < 60 && meta(claude).effort !== "high"; i++) await sleep(50);
  ok("ML-level", meta(claude).effort === "high" && await lineIs("/ · high$/"), "a thinking level chosen there", [meta(claude).effort, await line()]);
  await openMenu(); await item("Agent and model…"); ok("ML-claude-rows", await seen(`!!document.querySelector('${D} [data-k="Thinking"]')`, 5000), "its last row opens the same window"); await button("Cancel"); await closed();
  // (offered what was used last there: here Claude Code)
  await ev(`(localStorage.setItem("sb-host-chat-choice-v1", '{"${H.transport.keys.id}":{"agent":"claude"}}'), document.querySelector('#threads .tnew-host[title="New chat on lab box"]').click(), true)`); await until(`!document.querySelector("#log .turn")`, 5000); await sleep(300);
  await openMenu(); await item("Agent and model…"); await until(`!!document.querySelector('${D} [data-k="Agent"]')`, 5000); await row("Agent", "open"); await row("Model", small); await row("Max steps", "24"); await button("Save"); await closed();
  await openMenu(); await item("Big 9B"); await lineIs("/^Big 9B/");
  ok("ML-new", (await line()) === "Big 9B · 24 steps", "a new chat, before its first message: chosen for it", await line());
  await ev(`document.querySelector("#editor .mb-block, #editor textarea").focus()`).catch(() => {}); await press(`document.querySelector("#editor .mb")`); await send("Input.insertText", { text: "Hello there" }); await sleep(200); await press(`document.querySelector("#send")`);
  await until(`!!document.querySelector("#log .turn")`, 10000); await sleep(500);
  const made = H.chats.list().find((c) => ![chat, claude, codex].includes(c.id));
  ok("ML-new-made", made?.model === big && made.maxSteps === 24, "…and its host has it with the first message", made);

  // ---- the menu is its chat's: another chat shown, or its agent changed elsewhere, and it's gone
  const lag = (ms) => ev(`(window.lag = ${ms}, true)`), settled = async (f) => { for (let i = 0; i < 100 && !f(); i++) await sleep(50); await sleep(300); };
  await show(chat); await show(claude); await openMenu();
  const had = [meta(chat).model, meta(claude).model];
  await ev(`(history.back(), true)`); await until(`document.querySelector('#threads [data-thread="${chat}"]').classList.contains("on")`, 10000);
  ok("ML-back", await seen(`!document.querySelector(".om-menu")`, 2000) && [meta(chat).model, meta(claude).model].join() === had.join(), "Back to another chat: the menu goes, and nothing is changed", [await menu(), had]);
  if (await menu()) { await press(`document.querySelector("#log")`); await seen(`!document.querySelector(".om-menu")`, 2000); }
  await show(claude); const was1 = await openMenu(); H.chats.set(claude, { agent: "codex" });
  ok("ML-agent", was1 && await seen(`!document.querySelector(".om-menu")`, 5000), "its agent changed from elsewhere: the menu of the one before goes", await menu());
  H.chats.set(claude, { agent: "claude" }); await lineIs("/^(Opus|Sonnet|Fable|Haiku|Claude)/", 10000);

  // ---- two choices, the second before the host has answered the first
  H.chats.set(claude, { model: "", effort: "" }); await lineIs("/^Opus/", 10000); await sleep(300);
  await openMenu(); const names = (await menu()).rows.map((r) => r.replace(/^\* /, "")), sonnet = names.find((r) => /^Sonnet/.test(r)), haiku = names.find((r) => /^Haiku/.test(r)); await key("Escape");
  await lag(850); await openMenu(); await item("high"); await openMenu(); await item(sonnet);
  await settled(() => /sonnet/.test(meta(claude).model ?? "") && meta(claude).effort === "high"); await lag(0);
  ok("ML-quick", /sonnet/.test(meta(claude).model ?? "") && meta(claude).effort === "high" && await lineIs(`/^${sonnet}.* high$/`, 5000), "two choices, one right after the other: both count", [meta(claude).model, meta(claude).effort, await line()]);

  // ---- while a new chat is being made: nothing can be chosen that would be lost
  try {
  const before = new Set(H.chats.list().map((c) => c.id));
  await ev(`(document.querySelector('#threads .tnew-host[title="New chat on lab box"]').click(), true)`); await until(`!document.querySelector("#log .turn") && !!document.querySelector("${LINE}")`, 5000); await sleep(300);
  await openMenu(); await item("Agent and model…").then((x) => x || item("Model settings…")); await until(`!!document.querySelector('${D} [data-k="Agent"]')`, 5000); await row("Agent", "claude"); await button("Save"); await closed();
  // (the box is drawn anew for the agent just chosen: written in once it holds what's typed)
  const typed = `/Hello again/.test(document.querySelector("#editor").innerText + [...document.querySelectorAll("#editor textarea")].map((t) => t.value).join())`;
  let wrote = false;
  for (let i = 0; i < 5 && !wrote; i++) { await sleep(300); await press(`document.querySelector("#editor .me-c, #editor .mb")`); await sleep(100); await send("Input.insertText", { text: "Hello again" }); wrote = await seen(typed, 1500); }
  if (!wrote) throw new Error(`nothing typed: ${await ev(`JSON.stringify([document.activeElement?.outerHTML?.slice(0, 200), document.querySelector("#editor").outerHTML.slice(0, 500), document.querySelector("dialog[open]")?.className, document.querySelector("#threads .on")?.innerText, document.elementFromPoint(...(() => { const r = document.querySelector("#editor").getBoundingClientRect(); return [r.x + 60, r.y + r.height / 2]; })())?.outerHTML?.slice(0, 200)])`)}`);
  await sleep(200); await lag(1500);
  await press(`document.querySelector("#send")`); await until(`/Hello again/.test(document.querySelector("#log").innerText)`, 5000);
  await press(`document.querySelector("${LINE}")`); await sleep(150);
  const while0 = [await menu(), await ev(`(() => { const t = document.querySelector("#toast"); return t && !t.hidden ? t.innerText : ""; })()`)];
  ok("ML-making", while0[0] === null && /^The chat is being made on lab box: choose it once it is\.$/.test(while0[1]), "a chat on its way to its host: the menu doesn't open, and it says why", while0);
  await lag(0); await until(`!!document.querySelector('#threads .thread.on') && [...document.querySelectorAll("#log .turn")].length > 0`, 15000).catch(() => {}); await sleep(2500);
  const fresh = H.chats.list().find((c) => !before.has(c.id)); await openMenu(); await item(haiku); await settled(() => /haiku/.test(meta(fresh.id).model ?? ""));
  ok("ML-made", /haiku/.test(meta(fresh.id).model ?? ""), "…and once it's made, a choice counts", [fresh?.id, fresh && meta(fresh.id).model, await line()]);

  } catch (e) { ok("ML-making-ran", false, "these ran to their end", String(e?.message ?? e)); await lag(0); }

  // ---- open models that can be told how much to think
  const deepA = add("tiny/deep-a", "Deep A"), deepB = add("tiny/deep-b", "Deep B"), deepC = add("tiny/deep-c", "Deep C"), deep = make("open", "deep", { model: deepA });
  // (a host asks the catalogue of a new model when a page asks for its models: so that this page has the levels from the start)
  await H.models.refreshFacts(); await settled(() => H.models.list().filter((m) => m.levels?.length).length === 3);
  await go(`${origin}/agents/?speed=20&n=deep&chat=${deep}`); await lineIs("/^Deep A/", 15000); await sleep(500); await openMenu(); const m4 = await menu();
  ok("ML-levels", ["none", "low", "* high (default)", "max"].every((x) => m4?.rows.includes(x)) && await lineIs("/ · high$/"), "an open model's thinking levels are offered, the one that runs marked", [m4, await line()]);
  await item("low"); await settled(() => meta(deep).effort === "low"); await openMenu(); await item("Deep B"); await settled(() => meta(deep).model === deepB);
  const r6 = await turn(deep, "Think a little");
  ok("ML-levels-kept", meta(deep).model === deepB && meta(deep).effort === "low" && r6[0]?.model === "tiny/deep-b" && r6[0].reasoning?.effort === "low" && await lineIs("/^Deep B.* low$/"), "another model that has the level chosen keeps it, and the next turn has it", [meta(deep), r6[0]?.reasoning, await line()]);

  // (a level chosen while the menu is still the last model's, and the new one hasn't got it)
  await lag(850); await openMenu(); await item("Deep C"); await openMenu(); await item("low");
  const no6 = await seen(`/^Not changed: Deep C.* has no thinking level "low": choose again$/.test(document.querySelector("#toast")?.innerText ?? "")`, 8000); await lag(0); await sleep(500);
  const r7 = await turn(deep, "Think again");
  ok("ML-level-gone", no6 && meta(deep).model === deepC && meta(deep).effort !== "low" && r7[0]?.model === "tiny/deep-c" && r7[0].reasoning?.effort === "high" && await lineIs("/^Deep C.* high$/"), "a level the new model hasn't got: refused in words, and the line says what the next turn has", [no6, meta(deep), r7[0]?.reasoning, await line(), await ev(`document.querySelector("#toast")?.innerText`)]);

  // (one added, that its host learns of a second later: the level stays, for it has it; from the menu, and from the window)
  const pickIt = async (id) => {
    await until(`document.querySelectorAll(".om-dlg .om-item").length > 0`, 15000);
    await typeKey();
    await ev(`document.querySelector('.om-dlg .om-item[data-id="${id}"]').click()`); await press(`document.querySelector(".om-dlg .om-use:not([disabled])")`);
  };
  answerMe = { data: ["d", "e", "f", "g", "h", "i"].map((x) => ({ ...answerMe.data[0], id: `tiny/deep-${x}`, name: `Tiny: Deep ${x.toUpperCase()}`, supported_parameters: ["tools", "stop", "reasoning"] })) };
  if (await menu()) await key("Escape");
  H.chats.set(deep, { model: deepA, effort: "low" }); await lineIs("/^Deep A.* low$/", 10000); slowList = 1000;
  await openMenu(); await item("Add another model…"); await pickIt("tiny/deep-d");
  await settled(() => H.models.get(meta(deep).model)?.model === "tiny/deep-d"); const r8 = await turn(deep, "And one more");
  ok("ML-add-keeps", r8[0]?.model === "tiny/deep-d" && r8[0].reasoning?.effort === "low" && await lineIs("/Deep D.* low$/"), "a model added from the menu that has the level chosen keeps it, though its host hears of that later", [meta(deep), r8[0]?.model, r8[0]?.reasoning, await line()]);
  // (pressed once the key's facts are there: they come in above the button, which moves)
  await openMenu(); await item("Model settings…"); await until(`/asked just now/.test(document.querySelector("${D}")?.innerText ?? "")`, 10000); await button("Add another…"); await pickIt("tiny/deep-e");
  await until(`!!document.querySelector('${D} [data-k="Thinking"]')`, 15000); const kept9 = await row("Thinking"); await button("Save"); await closed();
  await settled(() => H.models.get(meta(deep).model)?.model === "tiny/deep-e"); const r9 = await turn(deep, "And the last"); slowList = 0;
  ok("ML-add-keeps-window", kept9?.value === "low" && r9[0]?.model === "tiny/deep-e" && r9[0].reasoning?.effort === "low", "…and one added from the settings window", [kept9, meta(deep), r9[0]?.reasoning]);

  // ---- one added while its host hears of its levels only later: its place among the choices is when it was pressed
  const said = async (text) => { for (let i = 0; i < 300 && !asked.some((q) => wasAsked(q).includes(text)); i++) await sleep(50); await sleep(300); const q = asked.find((q) => wasAsked(q).includes(text)); return q && [q.model, q.reasoning?.effort]; };
  const write = async (text) => { for (let i = 0; i < 5; i++) { await press(`document.querySelector("#editor .me-c, #editor .mb")`); await sleep(100); await send("Input.insertText", { text }); if (await seen(`(document.querySelector("#editor").innerText + [...document.querySelectorAll("#editor textarea")].map((t) => t.value).join()).includes(${JSON.stringify(text)})`, 1500)) return; await sleep(300); } throw new Error(`not typed: ${text}`); };
  const addOne = async (x) => { await openMenu(); await item("Add another model…"); await pickIt(`tiny/deep-${x}`); await until(`!document.querySelector(".om-dlg")`, 5000); };
  const from = async (effort) => { slowList = 0; if (await menu()) await key("Escape"); await settled(() => !H.chats.isRunning(deep)); H.chats.set(deep, { model: deepA, effort }); await lineIs(effort ? "/^Deep A.* low$/" : "/^Deep A.* high$/", 10000); await sleep(300); };
  await from(""); slowList = 1000; await addOne("f"); await lineIs("/^Deep F/", 10000); const lvl = await lineIs("/^Deep F.* high$/", 6000); await openMenu(); const m10 = await menu(); await item("Deep A"); await lineIs("/^Deep A/"); await openMenu(); await item("low"); await lineIs("/^Deep A.* low$/"); await openMenu(); await item("Deep F"); await lineIs("/^Deep F/"); await sleep(300);
  await write("Said to F"); await press(`document.querySelector("#send")`); const s10 = await said("Said to F");
  ok("ML-add-levels", lvl && ["low", "* high (default)"].every((x) => m10?.rows.includes(x)) && s10?.join() === "tiny/deep-f,low", "one added at the default level has its levels in the menu once its host knows them, and a level chosen on another stays with it", [lvl, m10, s10, await line()]);
  await from("low"); await write("Said to G"); slowList = 2500; await addOne("g"); await sleep(400); await press(`document.querySelector("#send")`); const s11 = await said("Said to G");
  ok("ML-add-send", s11?.join() === "tiny/deep-g,low", "a message sent right after one was added goes to that one, with the level chosen", [s11, await line()]);
  await from("low"); slowList = 2500; await addOne("h"); await sleep(400); await openMenu(); await item("Deep B"); await sleep(4500); await lineIs("/^Deep B.* low$/", 10000);
  await write("Said to B"); await press(`document.querySelector("#send")`); const s12 = await said("Said to B");
  ok("ML-add-then", s12?.join() === "tiny/deep-b,low" && await lineIs("/^Deep B.* low$/", 2000), "another chosen right after one was added is the later choice, and counts", [s12, await line()]);
  // (and in a new chat, before its first message)
  slowList = 0; await ev(`(document.querySelector('#threads .tnew-host[title="New chat on lab box"]').click(), true)`); await until(`!document.querySelector("#log .turn")`, 5000); await sleep(500);
  if (!(await lineIs("/^Deep/", 1000))) { await openMenu(); await item("Agent and model…").then((x) => x || item("Model settings…")); await until(`!!document.querySelector('${D} [data-k="Agent"]')`, 5000); await row("Agent", "open"); await row("Model", deepA); await button("Save"); await closed(); }
  await openMenu(); await item("Deep A"); await openMenu(); await item("low"); await lineIs("/^Deep A.* low$/", 5000); await write("Said to I"); slowList = 2500; await addOne("i"); await sleep(400); await press(`document.querySelector("#send")`); const s13 = await said("Said to I"); slowList = 0;
  ok("ML-add-new", s13?.join() === "tiny/deep-i,low", "in a new chat, too, the first message waits for the one just added", [s13, await line()]);

  // ---- a direct link to a chat, the page's sizes kept of another: the message box stays where it is as the line comes
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  await show(claude); await sleep(1500); await ev(`(sessionStorage.setItem("lag0", "250"), true)`);
  const { identifier } = await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { window.boxAt = []; const f = () => { const b = document.querySelector(".composer"); if (b && document.querySelector("#first-box, #editor .mb") && b.getBoundingClientRect().height) { const t = Math.round(b.getBoundingClientRect().bottom); if (window.boxAt.at(-1) !== t) window.boxAt.push(t); } requestAnimationFrame(f); }; f(); })()` });
  await go(`${origin}/agents/?speed=20&n=steady&chat=${chat}`); await lineIs("/Agent 1B/", 15000); await sleep(600);
  const boxAt = await ev(`window.boxAt`);
  ok("ML-steady", boxAt.length > 0 && Math.max(...boxAt) - Math.min(...boxAt) <= 1, "by a direct link, too, the message box stays where it is as its line comes", boxAt);
  await send("Page.removeScriptToEvaluateOnNewDocument", { identifier }); await ev(`(sessionStorage.removeItem("lag0"), true)`); await wide();

  // ---- a phone
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 780, deviceScaleFactor: 2, mobile: true }); await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 }); phone = true;
  await go(`${origin}/agents/?ui=next&n=phone&chat=${chat}`); await until(`!!document.querySelector("${LINE}")`, 15000); await until(`/Agent 1B/.test(document.querySelector("${LINE}")?.getAttribute("aria-label") ?? "")`, 15000);
  const opened = await openMenu(), fits = await ev(`(() => { const r = document.querySelector(".om-menu")?.getBoundingClientRect(), b = document.querySelector(".om-menu button")?.getBoundingClientRect(); return r && [r.left >= 0, r.right <= innerWidth, r.top >= 0, r.bottom <= innerHeight, b.height >= 40, document.documentElement.scrollWidth <= innerWidth]; })()`);
  await shot("open-phone", 390, 780, true);
  await item("Small 2B"); ok("ML-phone", opened && fits?.every(Boolean) && await seen(`/: Small 2B/.test(document.querySelector("${LINE}")?.getAttribute("aria-label") ?? "")`) && meta().model === small, "on a phone, where the empty box has only the sign: the menu is on the screen, and a touch chooses", [opened, fits, await ev(`document.querySelector("${LINE}")?.getAttribute("aria-label")`)]);
  await openMenu(); await item("Model settings…"); ok("ML-phone-settings", await seen(`(() => { const r = document.querySelector('${D} [data-k="Model"]')?.getBoundingClientRect(); return r && r.width > 0 && r.right <= innerWidth; })()`, 5000), "and its settings"); await button("Cancel"); await closed();
  phone = false; await send("Emulation.setTouchEmulationEnabled", { enabled: false }); await wide();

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
