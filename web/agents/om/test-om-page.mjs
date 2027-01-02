// ci: web-runner-sync.1 order=40 runner=bun chrome
// The next UI's open models in the Agents page (page/open-models.ts, om/), against a stand-in for OpenRouter on this
// computer (its catalogue, a key's limit, and chat.completions streamed as server-sent events): no real key, no network.
// The person chooses a model from the header's popover; the chat's messages go to it, streamed into the chat; its key
// goes only to that endpoint, in the Authorization header, and is in no chat; OpenRouter's web search is offered and
// its pages shown as a row; Stop ends a turn at once; a key's used-up credit is said plainly; a reload keeps the chat's
// model and gives the next turn the conversation; the classic UI (the default) shows none of it and asks nothing.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/om/test-om-page.mjs
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, clearDatabases, notYet, socketOpen } from "../../test-deadline.mjs";
import { devtoolsPort, startServe } from "../../test-port.mjs";
import { plainBox } from "../plain-box.mjs";
// (texts compared whole: a zone said would add the person's local time to them)
process.env.TZ = "UTC";

const here = dirname(fileURLToPath(import.meta.url));
const STORE = "sagebrush-agents-preview-v1";
const KEY = "sk-or-v1-" + "0123456789abcdef".repeat(4);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`);
};

// ---- the stand-in: OpenRouter's API at /api/v1, answered as OpenRouter answers a browser (CORS)
const seen = [], notes = [];
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, http-referer, x-title, x-stainless-arch, x-stainless-lang, x-stainless-os, x-stainless-package-version, x-stainless-retry-count, x-stainless-runtime, x-stainless-runtime-version, x-stainless-timeout", "access-control-allow-methods": "GET, POST, OPTIONS" };
const CATALOGUE = { data: [
  { id: "tiny/agent-1b", name: "Tiny: Agent 1B", context_length: 32768, pricing: { prompt: "0.00000002", completion: "0.00000004" }, supported_parameters: ["tools", "stop"], is_open_weight: true, created: 1766000000 },
  { id: "tiny/schema-1b", name: "Tiny: Schema 1B", context_length: 32768, pricing: { prompt: "0.00000002", completion: "0.00000004" }, supported_parameters: ["tools", "stop", "structured_outputs", "response_format"], is_open_weight: true, created: 1765999999 },
  { id: "tiny/agent-1b:batch", name: "Tiny: Agent 1B (batch)", context_length: 32768, pricing: { prompt: "0.00000001", completion: "0.00000002" }, supported_parameters: ["tools"], is_open_weight: true, created: 1766000001 },
  { id: "open/coder-7b", name: "Open: Coder 7B", context_length: 65536, pricing: { prompt: "0.0000001", completion: "0.0000002" }, supported_parameters: ["tools", "stop"], is_open_weight: true, created: 1760000000 },
  { id: "tiny/gift-1b:free", name: "Tiny: Gift 1B (free)", context_length: 32768, pricing: { prompt: "0", completion: "0" }, supported_parameters: ["tools", "stop"], is_open_weight: true, created: 1750000000 },
  { id: "deep/think", name: "Deep: Think", context_length: 1048576, pricing: { prompt: "0.000001", completion: "0.000002" }, supported_parameters: ["tools", "reasoning"], reasoning: { mandatory: true, supported_efforts: ["max", "high", "low"] }, top_provider: { max_completion_tokens: 200000 }, is_open_weight: true, created: 1750000000 },
] };
const chunk = (delta, extra = {}) => `data: ${JSON.stringify({ id: "sb", object: "chat.completion.chunk", model: "stand-in", choices: [{ index: 0, delta, finish_reason: null }], ...extra })}\n\n`;
const stub = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    const url = req.url ?? "";
    seen.push({ method: req.method, url, auth: req.headers.authorization ?? "", body });
    if (req.method === "OPTIONS") { res.writeHead(204, CORS); return res.end(); }
    if (url === "/api/v1/models") { res.writeHead(200, { ...CORS, "content-type": "application/json" }); return res.end(JSON.stringify(CATALOGUE)); }
    if (url === "/api/v1/key") { res.writeHead(200, { ...CORS, "content-type": "application/json" }); return res.end(JSON.stringify({ data: { limit: 2, limit_remaining: /-ben-/.test(req.headers.authorization ?? "") ? 0.75 : 1.5, usage: 0.5 } })); }
    if (url !== "/api/v1/chat/completions" || req.method !== "POST") { res.writeHead(404, CORS); return res.end(); }
    const j = JSON.parse(body || "{}");
    const users = (j.messages ?? []).filter((m) => m.role === "user").map((m) => (typeof m.content === "string" ? m.content : (m.content ?? []).map((c) => c.text ?? "").join("")));
    // (the person's words, without the context note the page adds after them (N2); the note itself kept for a check)
    const last = (users.at(-1) ?? "").replace(/\n\n\[Sagebrush: [\s\S]*\]$/, "");
    notes.push(/\[Sagebrush: [\s\S]*\]$/.exec(users.at(-1) ?? "")?.[0] ?? "");
    if (/CREDIT/.test(last)) { res.writeHead(402, { ...CORS, "content-type": "application/json" }); return res.end(JSON.stringify({ error: { code: 402, message: "This request requires more credits, or fewer max_tokens. You requested up to 1024 tokens, but can only afford 3. To increase, visit https://openrouter.ai/settings/keys and create a key with a higher total limit" } })); }
    res.writeHead(200, { ...CORS, "content-type": "text/event-stream" });
    if (/CUT/.test(last)) { res.write(chunk({ role: "assistant", content: "half of an" })); await sleep(300); return void res.destroy(); }
    if (/SLOW/.test(last)) { res.write(chunk({ role: "assistant", content: "thinking slowly" })); await sleep(15000); if (!res.writableEnded) res.end("data: [DONE]\n\n"); return; }
    // (DEAR: a dollar a step, and it never ends by itself)
    if (/DEAR/.test(last)) {
      const k = j.messages.filter((m) => m.role === "tool").length; if (k) await sleep(150);
      res.write(chunk({ role: "assistant", content: "", tool_calls: [{ index: 0, id: `d${seen.length}`, type: "function", function: { name: "read", arguments: JSON.stringify({ path: `browser:/dear${k}.txt` }) } }] }));
      return void res.end(`data: ${JSON.stringify({ id: "sb", object: "chat.completion.chunk", model: "stand-in", choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }], usage: { prompt_tokens: 50, completion_tokens: 7, cost: 1 } })}\n\ndata: [DONE]\n\n`);
    }
    // ("WRITE name": the model writes that file in the working folder it was told of, then answers)
    const w = /WRITE (\S+)$/.exec(last), dir = /Your working folder is (browser:\/Agents\/[^:]*?)\/?(?:[:.] )/.exec(body)?.[1];
    if (w && j.messages.at(-1).role !== "tool") {
      res.write(chunk({ role: "assistant", content: "", tool_calls: [{ index: 0, id: `c${seen.length}`, type: "function", function: { name: "write", arguments: JSON.stringify({ path: `${dir}/${w[1]}`, content: `words of ${w[1]}` }) } }] }));
      res.write(`data: ${JSON.stringify({ id: "sb", object: "chat.completion.chunk", model: "stand-in", choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] })}\n\n`);
      return void res.end("data: [DONE]\n\n");
    }
    if (/SEARCH/.test(last)) res.write(chunk({ role: "assistant", content: "", annotations: [{ type: "url_citation", url_citation: { url: "https://www.python.org/downloads/", title: "Python downloads", start_index: 0, end_index: 0, content: "x" } }] }));
    // (the reply says what it was given: the message, and how many person's messages the request carried)
    res.write(chunk({ role: "assistant", content: `hello: ${last.split("\n").at(-1).slice(0, 40)}` }));
    res.write(chunk({ content: ` (${users.length} msgs)` }));
    res.write(`data: ${JSON.stringify({ id: "sb", object: "chat.completion.chunk", model: "stand-in", choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 50, completion_tokens: 7, cost: 0.0001, ...(/SEARCH/.test(last) ? { server_tool_use_details: { web_search_requests: 1 } } : {}) } })}\n\n`);
    res.end("data: [DONE]\n\n");
  });
});
await new Promise((r) => stub.listen(0, "127.0.0.1", r));
const STUB = `http://127.0.0.1:${stub.address().port}`;

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-om-page-"));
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
  let exceptions = [], held = 0, paused = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Fetch.requestPaused") held++, paused.push(m.params.requestId);
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(notYet)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  await send("Runtime.enable");
  await send("Page.enable"); await plainBox(send);
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

  /** The page loaded at `query`, its storage as `setup` leaves it (after a first load cleared it). */
  const open = async (query, setup = "") => {
    // (the chat, not Home, which the next UI opens on (page/home.ts): ?chat, the current chat)
    const url = `${origin}/agents/?speed=20&chat${query}`;
    // (cleared from a page of the site that has no database open)
    await send("Page.navigate", { url: `${origin}/agents/connect/` });
    await until(`location.pathname === '/agents/connect/' && document.readyState === 'complete'`);
    if (setup !== null) await clearDatabases(send, origin), await ev(`(async () => { localStorage.clear(); ${setup} })()`);
    exceptions = [];
    await send("Page.navigate", { url });
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    // (the message box is drawn before this browser's files are open, and the header's button answers only after that, as the
    //  address says which chat it is)
    await until(`!/[?&]chat(&|$)/.test(location.search)`);
    await sleep(500);
  };
  const say = async (text, wait) => {
    if (!(await ev(`!!document.querySelector('#editor textarea')`))) {
      const [x, y] = await ev(`(() => { const r = document.querySelector('#editor .mb-block').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    }
    await until(`!!document.querySelector('#editor textarea')`);
    await ev(`document.querySelector('#editor textarea').focus()`);
    await send("Input.insertText", { text });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
    if (wait) await until(wait, 30000);
    await sleep(500); // (the chats' save, 300 ms after the last change)
  };
  const logText = () => ev(`document.getElementById('log').innerText`);
  // (the chats as stored: the next UI keeps them in IndexedDB (agent-chat/thread-store.ts), the classic page in localStorage)
  const store = () => ev(`(async () => { if (window.__sbChatStore) { await window.__sbChatStore.flush(); const r = await window.__sbChatStore.read(); return JSON.stringify({ current: r.current, threads: r.threads }); } return localStorage.getItem(${JSON.stringify(STORE)}) ?? ""; })()`);
  const SETUP = `localStorage.setItem('sb-open-model-openrouter', ${JSON.stringify(`${STUB}/api/v1`)}); localStorage.setItem('sb-open-model-keys-v2', JSON.stringify({ '': { openrouter: ${JSON.stringify(KEY)} } }));`;

  // ---- the next UI: choose an open model from the header's popover
  await open("&ui=next", SETUP);
  ok("OM-offer", await ev(`(document.getElementById('who').click(), true)`) && await until(`!document.getElementById('who-info').hidden && !!document.querySelector('#who-info .om-who-use')`), "the header's popover offers an open model in this browser");
  await ev(`(document.querySelector('#who-info .om-who-use').click(), true)`);
  ok("OM-offer-closed", await ev(`document.getElementById('who-info').hidden && document.getElementById('who').getAttribute('aria-expanded') === "false"`), "…chosen there, the popover is closed, and the chat's name says so");
  await until(`!!document.querySelector('.om-dlg .om-item')`);
  const ids = await ev(`[...document.querySelectorAll('.om-dlg .om-item')].map((d) => d.dataset.id)`);
  ok("OM-picker", ids.includes("tiny/agent-1b") && !ids.some((x) => /:batch$/.test(x)), "the picker lists OpenRouter's catalogue, no Batch-API-only entry", ids);
  // (a phone with its keyboard up, the details open: what is above the list scrolls with it, and nothing is drawn over the details)
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 520, deviceScaleFactor: 1, mobile: false });
  await ev(`(document.querySelector(".om-box summary").click(), true)`); await new Promise((r) => setTimeout(r, 300));
  const at = await ev(`(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), p = r(".om-pane"), b = r(".om-box"); return { pane: p.bottom, details: r(".om-box .om-details").top, foot: r(".om-foot").bottom, box: b.bottom, scrolls: getComputedStyle(document.querySelector(".om-pane")).overflowY, list: r(".om-list").bottom, wide: document.querySelector(".om-pane").scrollWidth - document.querySelector(".om-pane").clientWidth }; })()`);
  ok("OM-narrow", at.pane <= at.details && (at.list <= at.details || at.scrolls === "auto") && at.foot <= at.box && at.wide <= 0, "on a phone, with the details open, the list isn't drawn over them", at);
  // (lower still, no key kept yet: its field can be scrolled to, whole, and pressed, with the buttons in sight)
  await send("Emulation.setDeviceMetricsOverride", { width: 375, height: 410, deviceScaleFactor: 1, mobile: false });
  await ev(`([...document.querySelectorAll(".om-pane button")].find((b) => b.textContent === "Replace")?.click(), true)`); await until(`!!document.querySelector(".om-pane .om-key")?.checkVisibility()`);
  const low = await ev(`(() => { const k = document.querySelector(".om-pane .om-key"); k.scrollIntoView({ block: "center" }); const r = k.getBoundingClientRect(), x = r.x + r.width / 2, hit = (y) => document.elementFromPoint(x, y) === k, whole = hit(r.top + 2) && hit(r.bottom - 2), f = document.querySelector(".om-foot").getBoundingClientRect(), list = document.querySelector(".om-list"); list.scrollIntoView({ block: "center" }); const l = list.getBoundingClientRect(); return { field: [r.top, r.bottom], whole, foot: f.bottom <= innerHeight && f.height > 20, list: document.elementFromPoint(l.x + 40, Math.max(l.top + 10, 60))?.closest(".om-list") === list }; })()`);
  ok("OM-low", low.whole && low.foot && low.list, "in a window as low as a phone's with its keyboard up: the key's field is reached whole, the list too, and the buttons stay", low);
  // (another tab begins at its top, however far this one was scrolled)
  for (const height of [410, 520, 640]) {
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height, deviceScaleFactor: 1, mobile: false });
    const far = await ev(`(() => { const s = [".om-box", ".om-pane"].map((q) => document.querySelector(q)); for (const e of s) e.scrollTop = 9999; const was = s.map((e) => e.scrollTop); document.querySelector('.om-tabs [data-tab="webllm"]').click(); return { was, now: s.map((e) => e.scrollTop) }; })()`);
    ok(`OM-tab-top-${height}`, Math.max(...far.was) > 0 && far.now.every((v) => v === 0), `another tab begins at its top (390 by ${height})`, far);
    await ev(`(document.querySelector('.om-tabs [data-tab="openrouter"]').click(), true)`); await until(`!!document.querySelector('.om-dlg .om-item')`);
  }
  const badge = await ev(`["schema", "agent"].map((k) => [...document.querySelectorAll('.om-dlg .om-item[data-id="tiny/' + k + '-1b"] .om-badge')].some((b) => b.textContent === "schema"))`);
  ok("OM-schema", badge[0] && !badge[1], "a model that keeps to a schema says so, and no other", badge);
  await ev(`(document.querySelector(".om-box summary").click(), true)`);
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const says = await ev(`({ where: document.querySelector(".om-dlg .om-sub").textContent, note: [...document.querySelectorAll(".om-dlg .om-note")].some((n) => n.checkVisibility() && /^A step is one thing the agent does/.test(n.textContent)), price: document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"] .om-step').textContent })`);
  ok("OM-where", says.where === "The model runs at OpenRouter. Your key is kept in this browser and sent only there.", "the picker says where the model runs", says);
  ok("OM-step-words", says.note && / a step$/.test(says.price), "…and what a step is, beside the price of one", says);
  ok("OM-no-password", await ev(`!document.querySelector('.om-dlg input[type=password]')`), "the key is never in a password field");
  await ev(`(document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]').click(), true)`);
  await until(`!document.querySelector('.om-dlg .om-use').disabled`);
  await ev(`(document.querySelector('.om-dlg .om-use').click(), true)`);
  await until(`!document.querySelector('.om-dlg') && /Agent 1B · OpenRouter/.test(document.getElementById('who').textContent)`);
  ok("OM-header", /in your browser/.test(await ev(`document.getElementById('who').textContent`)), "the header names the chat's model, in your browser");
  await until(`!!document.querySelector('#agent-opts .om-line')`);
  ok("OM-line", /temp 0/.test(await ev(`document.querySelector('#agent-opts .om-line').textContent`)), "the quiet line under the composer: the model's settings");
  ok("OM-placeholder", /Message Agent 1B/.test(await ev(`[...document.querySelectorAll('#editor [data-placeholder]')].map((x) => x.dataset.placeholder).join(' ') + ' ' + (document.querySelector('#editor textarea')?.placeholder ?? '')`)) || /Message Agent 1B/.test(await ev(`document.getElementById('stop').textContent + ' ' + document.querySelector('#editor').innerHTML`)), "the composer's placeholder names it");

  // ---- a turn: streamed, from the stand-in, with the key in the Authorization header only
  const before = seen.length;
  await say("hello there", `/hello: hello there/.test(document.getElementById('log').innerText) && document.querySelector('#stop').hidden`);
  const calls = seen.slice(before).filter((s) => s.method === "POST" && s.url === "/api/v1/chat/completions");
  ok("OM-turn", calls.length === 1 && /hello: hello there \(1 msgs\)/.test(await logText()), "a message: its answer streamed into the chat", { calls: calls.length });
  ok("OM-note", notes.at(-1) === "[Sagebrush: no file open beside this chat.]", "N2: the message ends with the context note (no file open)", notes.at(-1));
  // (their local time, with a zone known: a note of its own before that one, in no message of the chat)
  await send("Emulation.setTimezoneOverride", { timezoneId: "Asia/Tokyo" });
  await say("hello tokyo", `/hello: hello tokyo/.test(document.getElementById('log').innerText) && document.querySelector('#stop').hidden`);
  const said = JSON.parse(await store()).threads.flatMap((t) => t.entries);
  ok("OM-time", /^\[Sagebrush: The person's local time: \w+day, \w+ \d+, \d{4}, \d+:\d\d [AP]M \(Asia\/Tokyo\)\.\]\n\n\[Sagebrush: no file open beside this chat\.\]$/.test(notes.at(-1)) && !JSON.stringify(said).includes("local time") && !/local time/.test(await logText()), "the person's local time goes with their turn, and is in no message of the chat", notes.at(-1));
  await send("Emulation.setTimezoneOverride", { timezoneId: "" });
  ok("OM-key-header", calls.every((c) => c.auth === `Bearer ${KEY}` && !c.body.includes(KEY)), "the key goes in the Authorization header, never in a request's body");
  ok("OM-web-offered", calls.every((c) => /"openrouter:web_search"/.test(c.body)), "OpenRouter's web search is offered (on by default)");
  ok("OM-privacy", calls.every((c) => /"data_collection":"deny"/.test(c.body)), "providers that may store or train on prompts are refused unless allowed");
  const s1 = await store();
  ok("OM-kept", /"openModel":\{[^}]*"model":"tiny\/agent-1b"/.test(s1) && !s1.includes(KEY), "the chat keeps its model, never the key");

  // ---- web search: its pages shown as a row
  await say("SEARCH the web", `/Searched the web/.test(document.getElementById('log').innerText) && document.querySelector('#stop').hidden`);
  ok("OM-web-row", /python\.org/.test(await logText()), "a search's pages shown in the chat");

  // ---- Stop, mid-turn
  await say("SLOW please", `/thinking slowly/.test(document.getElementById('log').innerText)`);
  await ev(`(document.querySelector('#stop').click(), true)`);
  await until(`document.querySelector('#stop').hidden`, 5000);
  ok("OM-stop", true, "Stop ends a running turn at once");

  // ---- a line at each dollar of a turn, Stop beside the last one: still under the finger as more lines come
  ok("OM-no-limit", /∞ steps/.test(await ev(`document.querySelector('#agent-opts .om-line').textContent`)), "a chat that chose no step limit has none, and its line says so");
  const DEAR = `[...document.querySelectorAll('#log .turn')].at(-1)`;
  await say("DEAR please", `/This turn has cost \\$2 so far/.test(${DEAR}?.innerText ?? "")`);
  const dear = await ev(`({ stops: ${DEAR}.querySelectorAll('[data-stop-turn]').length, beside: ${DEAR}.querySelector('[data-stop-turn]')?.parentElement.innerText ?? "", last: [...${DEAR}.innerText.matchAll(/This turn has cost \\$\\d+ so far\\./g)].at(-1)[0] })`);
  ok("OM-dollars", dear.stops === 1 && dear.beside.startsWith(dear.last), "a line at each full dollar, with one Stop, beside the last", dear);
  // (pressed and let go 0.4 s apart)
  const [sx, sy] = await ev(`(() => { const b = ${DEAR}.querySelector('[data-stop-turn]'); b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: sx, y: sy, button: "left", clickCount: 1 }); await sleep(400);
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: sx, y: sy, button: "left", clickCount: 1 });
  ok("OM-dollar-stop", await until(`document.querySelector('#stop').hidden`, 5000).catch(notYet) && !(await ev(`${DEAR}.querySelectorAll('[data-stop-turn]').length`)) && /This turn has cost \$\d+ so far\./.test(await logText()), "pressed, it ends the turn; the lines stay, without it", (await logText()).slice(-400));

  // ---- a key out of credit: said plainly
  await say("CREDIT check", `document.querySelector('#stop').hidden && /credit/i.test(document.getElementById('log').innerText.split('CREDIT check').at(-1))`);
  ok("OM-credit", /This key.s credit limit is used up on OpenRouter\. This isn.t your account.s balance/.test((await logText()).split("CREDIT check").at(-1)), "a key whose credit is used up: said in plain words", (await logText()).slice(-300));
  ok("OM-credit-link", await ev(`(() => { const a = [...document.querySelectorAll('#log .turn')].at(-1).querySelectorAll('a.credit-link'); return a.length === 1 && [...a].every((x) => x.href === "https://openrouter.ai/settings/keys" && x.target === "_blank" && x.rel.includes("noopener") && x.getClientRects().length > 0); })()`), "…and the page of OpenRouter's that helps is a click away", await ev(`[...document.querySelectorAll('#log .turn')].at(-1).innerHTML.slice(-600)`));

  // ---- a reload: the chat's model kept; its next turn given the conversation
  await open("", null);
  await until(`/Agent 1B · OpenRouter/.test(document.getElementById('who').textContent)`);
  ok("OM-reload", true, "after a reload, the chat's model is still its agent (the next UI remembered)");
  const before2 = seen.length;
  await say("and again", `/hello: and again/.test(document.getElementById('log').innerText) && document.querySelector('#stop').hidden`);
  const c2 = seen.slice(before2).find((s) => s.method === "POST" && s.url === "/api/v1/chat/completions");
  ok("OM-history", !!c2 && /hello there/.test(c2.body), "the next turn carries the conversation so far");

  // ---- Clear context: the old folder's files aren't told to the model, until the person opens one again in Files (each
  //      kind of tab: one of this browser's own editors, one of a location's)
  const idle = `document.querySelector('#stop').hidden`;
  for (const f of ["kept.md", "plain.csv"]) await say(`WRITE ${f}`, `document.getElementById('log').innerText.includes("hello: WRITE ${f}") && ${idle}`);
  const row = (end) => `[...document.querySelectorAll('#side-files [data-path]')].find((r) => r.dataset.path.endsWith(${JSON.stringify(end)}))`;
  const told = () => ["kept.md", "plain.csv"].filter((f) => (notes.at(-1) ?? "").includes(f)).join();
  const artIds = async () => JSON.parse(await store()).threads.flatMap((t) => t.artifacts).filter((a) => /^\/Agents\//.test(a.path ?? "")).map((a) => a.id);
  // (its folders opened in the tree, then a file: a single click)
  const pickFile = async (f) => {
    await until(`!!${row("/Agents")}`, 5000);
    if (!(await ev(`!!${row("/" + f)}`))) await ev(`(${row("/Agents")}.click(), true)`);
    await until(`[...document.querySelectorAll('#side-files [data-path^="/Agents/"]')].length > 0`, 5000);
    if (!(await ev(`!!${row("/" + f)}`))) await ev(`(document.querySelector('#side-files [data-path^="/Agents/"]').click(), true)`);
    await until(`!!${row("/" + f)}`, 5000);
    await ev(`(${row("/" + f)}.click(), true)`);
    await until(`document.getElementById('artifacts').innerText.includes("${f}")`, 8000);
    await sleep(400);
  };
  await pickFile("plain.csv"); await pickFile("kept.md");
  await say("before it", `document.getElementById('log').innerText.includes("hello: before it") && ${idle}`);
  const told0 = told(), n0 = notes.at(-1);
  await say("/clear");
  await until(`!!document.querySelector('.cl-clear-go')`, 5000);
  await ev(`(document.querySelector('.cl-clear-go').click(), true)`);
  await until(`/Context cleared/.test(document.getElementById('log').innerText)`, 5000);
  await say("after it", `document.getElementById('log').innerText.includes("hello: after it") && ${idle}`);
  const told1 = told();
  // (a tab there already, then one that isn't)
  await pickFile("kept.md");
  await say("one again", `document.getElementById('log').innerText.includes("hello: one again") && ${idle}`);
  const told2 = told(), id2 = await artIds();
  await pickFile("plain.csv");
  await say("other again", `document.getElementById('log').innerText.includes("hello: other again") && ${idle}`);
  const told3 = told(), id3 = await artIds();
  ok("OM-clear-left", told0 === "kept.md" && told1 === "", "Clear context: a file of the old folder open beside the chat isn't told to the model any more", { told0, told1 });
  ok("OM-clear-again", told2 === "kept.md" && told3 === "plain.csv" && id3.some((x) => x.startsWith("loc:")), "…opened again from Files, its tab there already or not: told", { told2, told3, id2, id3 });

  // ---- an answer that never ended: said in words, what came of it kept
  const lastTurn = `[...document.querySelectorAll('#log .turn')].at(-1).innerText`;
  await say("CUT here", `/before the answer was done/.test(${lastTurn}) && ${idle}`);
  const cut = await ev(lastTurn);
  ok("OM-cut", /half of an/.test(cut) && /The connection to the model was lost before the answer was done\./.test(cut) && !/network error|Failed to fetch/i.test(cut) && /Retry/.test(cut), "the connection lost in the middle: said so, what had come kept, Retry", cut);
  await say("SLOW at the reload", `/thinking slowly/.test(${lastTurn})`);
  await send("Page.reload"); await sleep(300);
  await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && /SLOW at the reload/.test(document.getElementById('log').innerText)`);
  await sleep(500);
  const re = await ev(lastTurn);
  ok("OM-cut-reload", /thinking slowly/.test(re) && !/network error|Failed to fetch|Error:/i.test(re) && /Retry/.test(re), "…or the page reloaded meanwhile: no error of the browser's, Retry", re);

  // ---- stop using it, while a turn runs: the turn stopped at once, and its transcript never saved back
  await say("SLOW once more", `/thinking slowly/.test(document.getElementById('log').innerText.split('SLOW once more').at(-1))`);
  await ev(`(document.getElementById('who').click(), document.querySelector('#who-info .om-who-stop').click(), true)`);
  await until(`!/Agent 1B/.test(document.getElementById('who').textContent) && !document.querySelector('#agent-opts .om-line')`);
  const stoppedAtOnce = await until(`document.querySelector('#stop').hidden`, 5000).catch(notYet);
  ok("OM-stop-using-running", stoppedAtOnce, "Stop using it during a turn: the turn stopped at once");
  await sleep(1500); // (the chats' save, and any late end of the stopped turn)
  const s3 = await store();
  ok("OM-stop-using", !/"openModel"/.test(s3) && !/"omSession"/.test(s3), "Stop using it: the chat's model and its transcript forgotten, not written back by the stopped turn");

  // ---- an endpoint's saved key: never carried to another endpoint typed after it
  await open("&ui=next", `localStorage.setItem('sb-open-model-last-tab', 'endpoint'); localStorage.setItem('sb-open-model-keys-v2', JSON.stringify({ '': { 'http://10.0.0.1/v1': 'sk-A-SAVED' } }));`);
  const carried = await ev(`(async () => {
    const { pickOpenModel } = await import('/agents/open-models.js');
    const p = pickOpenModel(null);
    await new Promise((r) => setTimeout(r, 300));
    const url = document.querySelector('.om-dlg .om-url'), model = document.querySelector('.om-dlg .om-model'), key = document.querySelector('.om-dlg .om-key');
    const set = (el, v) => { el.value = v; el.dispatchEvent(new Event('input')); };
    const savedShown = () => !document.querySelector('.om-dlg .om-key-saved').hidden;
    set(url, 'http://10.0.0.1/v1');
    const shown = savedShown(), filled = key.value;
    set(url, 'https://other.example.net/v1');
    const shownAfter = savedShown(), after = key.value;
    set(model, 'm1');
    document.querySelector('.om-dlg .om-use').click();
    await p;
    return { shown, filled, shownAfter, after, keys: JSON.parse(localStorage.getItem('sb-open-model-keys-v2') ?? '{}')[''] ?? {} };
  })()`);
  ok("OM-key-carry", carried.shown && carried.filled === "" && !carried.shownAfter && carried.after === "" && !Object.values(carried.keys).filter((k) => k === "sk-A-SAVED").slice(1).length && !carried.keys["https://other.example.net/v1"], "an endpoint's kept key shown as kept (never put in the field) for its URL only, and never saved for another", carried);

  // ---- the chat's agent changed by the status's chooser (Claude and Codex in the browser offered: a loopback page given a Linux origin): a line says
  //  each change of model, also between two whose names are the same, and none when the same one is chosen again
  await open("&ui=next", `localStorage.setItem('lp-linux-origin', 'http://127.0.0.1:1'); localStorage.setItem('sb-open-model-last-tab', 'endpoint');`);
  const choose = async (model) => {
    await ev(`(document.getElementById('who').click(), true)`);
    await until(`!!document.querySelector('.om-open-opt')`);
    await ev(`(document.querySelector('.om-open-opt').click(), true)`);
    await until(`!!document.querySelector('.om-dlg .om-model')`);
    await ev(`(() => { const set = (s, v) => { const e = document.querySelector('.om-dlg ' + s); e.value = v; e.dispatchEvent(new Event('input')); }; set('.om-url', ${JSON.stringify(`${STUB}/api/v1`)}); set('.om-model', ${JSON.stringify(model)}); document.querySelector('.om-dlg .om-use').click(); return true; })()`);
    await until(`!document.querySelector('.om-dlg')`);
    await sleep(300);
  };
  const lines = async () => { const s = JSON.parse(await store()); return s.threads.find((t) => t.id === s.current).entries.filter((e) => e.marker === "agent-switched").map((e) => e.text); };
  await choose("a/small");
  // (a message may lie over the composer for a while)
  await until(`!!document.querySelector('#agent-opts .om-line') && document.getElementById('toast').hidden`, 30000);
  await say("hi small", `/hello: hi small/.test(document.getElementById('log').innerText) && document.querySelector('#stop').hidden`);
  await choose("b/small");
  const l1 = await lines();
  ok("OM-switch-same-name", l1.length === 1 && l1[0].includes("b/small") && /given the conversation so far/.test(l1[0]) && (await logText()).includes(l1[0]), "a/small changed for b/small at one endpoint: a line says so, by the model's id", l1);
  await choose("b/small");
  ok("OM-switch-none", (await lines()).length === l1.length, "the same model chosen again: no line", await lines());
  await choose("b/medium");
  const l3 = await lines();
  ok("OM-switch-name", l3.length === l1.length + 1 && /^Switched to medium · [^(]*, which was given/.test(l3.at(-1)), "a model of another name: its name alone", l3);

  // ---- where that chooser can't be had, the status's own menu: a line there too; and Back with the picker open closes it
  await open("&ui=next", `localStorage.setItem('sb-open-model-last-tab', 'endpoint');`);
  const byMenu = async (which, model) => {
    await ev(`(document.getElementById('who').click(), document.querySelector('#who-info ${which}').click(), true)`);
    await until(`!!document.querySelector('.om-dlg .om-model')`);
    if (!model) return;
    await ev(`(() => { const set = (s, v) => { const e = document.querySelector('.om-dlg ' + s); e.value = v; e.dispatchEvent(new Event('input')); }; set('.om-url', ${JSON.stringify(`${STUB}/api/v1`)}); set('.om-model', ${JSON.stringify(model)}); document.querySelector('.om-dlg .om-use').click(); return true; })()`);
    await until(`!document.querySelector('.om-dlg')`);
    await sleep(300);
  };
  await byMenu(".om-who-use", "a/small");
  await until(`!!document.querySelector('#agent-opts .om-line') && document.getElementById('toast').hidden`, 30000);
  await say("hi menu", `/hello: hi menu/.test(document.getElementById('log').innerText) && document.querySelector('#stop').hidden`);
  await byMenu(".om-who-change", "b/small");
  const l4 = await lines();
  ok("OM-switch-menu", l4.length === 1 && l4[0].includes("b/small") && (await logText()).includes(l4[0]), "a/small changed for b/small from the status's menu: a line says so", l4);
  await ev(`(document.querySelector('#new').click(), true)`);
  await until(`!/hi menu/.test(document.getElementById('log').innerText)`);
  await byMenu(".om-who-use");
  await ev(`(history.back(), true)`);
  await until(`/hi menu/.test(document.getElementById('log').innerText)`);
  await sleep(200);
  ok("OM-back-picker", await ev(`!document.querySelector('.om-dlg')`), "Back to another chat with the picker open: it goes");

  // ---- the same chat in another tab, given another model while this one's picker is open: the line compares with the model
  //  the chat has by then; and a failed message's "Retry with another model", closed without a choice, sends nothing
  {
    const { targetId } = await send("Target.createTarget", { url: await ev(`location.href`) }), { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const on = async (expression) => { const r = await browserCall("Runtime.evaluate", {}, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true }, sessionId })); return () => waiting.delete(id); }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
    const there = async (expr) => { for (let i = 0; i < 400; i++) { if (await on(expr).catch(notYet)) return; await sleep(50); } throw new Error("timeout in the other tab: " + expr); };
    const pick = (model) => `(() => { const set = (s, v) => { const e = document.querySelector('.om-dlg ' + s); e.value = v; e.dispatchEvent(new Event('input')); }; set('.om-url', ${JSON.stringify(`${STUB}/api/v1`)}); set('.om-model', ${JSON.stringify(model)}); document.querySelector('.om-dlg .om-use').click(); return true; })()`;
    const otherTab = async (model) => {
      await there(`!!document.querySelector('#who-info .om-who-change')`);
      await on(`(document.getElementById('who').click(), document.querySelector('#who-info .om-who-change').click(), true)`);
      await there(`!!document.querySelector('.om-dlg .om-model')`);
      await on(pick(model));
      await there(`!document.querySelector('.om-dlg')`);
      await until(`document.getElementById('log').innerText.includes(${JSON.stringify(`Switched to ${model.split("/")[1]}`)})`, 10000);
    };
    await there(`/hi menu/.test(document.getElementById('log')?.innerText)`);
    await send("Page.bringToFront");
    await byMenu(".om-who-change");
    await otherTab("c/other");
    await ev(pick("b/small"));
    await until(`!document.querySelector('.om-dlg')`);
    await sleep(500);
    const l5 = await lines();
    ok("OM-switch-meanwhile", l5.length === l4.length + 2 && /^Switched to other/.test(l5.at(-2)) && /^Switched to small/.test(l5.at(-1)), "another tab's choice while the picker was open, then the model of before chosen here: a line for each", l5);
    await say("CREDIT please", `!!document.querySelector('#log button.retry[data-retry=other]') && document.querySelector('#stop').hidden`);
    const sent = () => seen.filter((r) => r.method === "POST" && r.url === "/api/v1/chat/completions").length, before = sent();
    // (a press of the mouse: Retry takes no other)
    const [x, y] = await ev(`(() => { const b = document.querySelector('#log button.retry[data-retry=other]'); b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    await until(`!!document.querySelector('.om-dlg .om-model')`);
    await otherTab("d/another");
    await ev(`([...document.querySelectorAll('.om-dlg .om-foot button')].find((b) => b.textContent === "Cancel").click(), true)`);
    await sleep(1500);
    ok("OM-retry-cancel", sent() === before && await ev(`!document.querySelector('.om-dlg') && !document.querySelector('#log .retried')`), "Retry with another model, the chat's model changed in another tab, then Cancel: nothing is sent", { sent: sent() - before });
    await send("Target.closeTarget", { targetId });
  }

  // ---- Stop while the open models' code is still being fetched (it never comes): the turn ends at once
  // (from the server each time: the browser's own copy, which it takes for fresh the longer the older the build is, would
  //  come without a request to hold)
  await send("Network.enable");
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Fetch.enable", { patterns: [{ urlPattern: "*open-models.js*" }] });
  await open("&ui=next", null);
  await say("before the code");
  const waited = await ev(`!document.querySelector('#stop').hidden`);
  await ev(`(document.querySelector('#stop').click(), true)`);
  ok("OM-stop-loading", held > 0 && waited && await until(`document.querySelector('#stop').hidden && /Interrupted/.test(document.getElementById('log').innerText)`, 2000).catch(notYet), "Stop before the open models' code has come: the turn ends at once", [held, waited, (await logText()).slice(-300)]);
  await send("Fetch.disable");
  await send("Network.setCacheDisabled", { cacheDisabled: false });

  // ---- a key typed signed out, then somebody signs in: asked once whether their account uses it; and it's theirs alone then
  {
  const accountStub = `{ const f = window.fetch.bind(window); window.fetch = (u, ...a) => { if (String(u) === "/api/share/delete-account") { if (JSON.parse(a[0].body).account !== localStorage.getItem("test-me")) return Promise.resolve(Response.json({ error: "another account" }, { status: 409 })); localStorage.setItem("test-me", ""); return Promise.resolve(Response.json({ ok: true, request_id: "r" })); } const id = String(u?.url ?? u).endsWith("/api/share/me") ? localStorage.getItem("test-me") : null; const say = (id) => (id ? new Response(JSON.stringify({ account_id: id, name: id, email: id + "@example.com", delete_account: true }), { headers: { "content-type": "application/json" } }) : new Response("", { status: 401 })); return id === null ? f(u, ...a) : id === "?" ? new Promise((r) => { (window.__asked ??= []).push((id) => r(say(id))); }) : Promise.resolve(say(id)); }; }`;
  await send("Page.addScriptToEvaluateOnNewDocument", { source: accountStub });
  const mark = async (id) => { await ev(`(localStorage.setItem('test-me', ${JSON.stringify(id)}), true)`); await open("&ui=next", null); await sleep(1500); };
  // (what is pressed may move until the list is there: pressed once it is still)
  const press = async (sel) => { const at = () => ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); let [x, y] = await at(); for (let same = 0; same < 5;) { await sleep(50); const [x2, y2] = await at(); same = x2 === x && y2 === y ? same + 1 : 0; [x, y] = [x2, y2]; } for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); };
  const ASKS = `!!document.querySelector('dialog.sb-mkeys[open]')`, paid = () => seen.filter((s) => s.method === "POST" && s.auth.includes(KEY)).length, paidBy = (id) => seen.filter((s) => s.method === "POST" && s.auth.includes(`sk-fake-${id}-`)).length;
  const row = async () => { await ev(`(window.p1 = import('/agents/open-models.js').then((c) => { c.pickOpenModel(null); }), true)`); await until(`!!document.querySelector('.om-dlg .om-key-block')`); const r = await ev(`(() => { const on = (s) => { const e = document.querySelector('.om-dlg ' + s); return !!e && e.getClientRects().length > 0; }; return [on('.om-key-saved'), on('.om-key-before'), on('.om-key')]; })()`); return r.join(); };
  await open("&ui=next", `localStorage.setItem('test-me', ''); ${SETUP}`);
  await ev(`(document.getElementById('who').click(), document.querySelector('#who-info .om-who-use').click(), true)`);
  await until(`!!document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]')`);
  await ev(`(document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]').click(), true)`); await until(`!document.querySelector('.om-dlg .om-use').disabled`);
  await ev(`(document.querySelector('.om-dlg .om-use').click(), true)`); await until(`!document.querySelector('.om-dlg') && !!document.querySelector('#agent-opts .om-line')`);
  await say("signed out", `/hello: signed out/.test(document.getElementById('log').innerText) && document.querySelector('#stop').hidden`);
  const n0 = paid();
  await mark("ada"); await until(ASKS);
  const words = await ev(`document.querySelector('dialog.sb-mkeys').innerText`);
  await press("dialog.sb-mkeys .sb-no"); await until(`!(${ASKS})`);
  await say("not yet", `document.querySelector('#stop').hidden && /needs your key/.test(document.getElementById('log').innerText)`);
  const none = paid() - n0; await mark("ada"); await sleep(1500);
  ok("OM-key-asked", /^Is this key yours\?\s+This browser has a key for OpenRouter from before\.\s+Not now\s+Use it$/.test(words) && n0 > 0 && none === 0 && !(await ev(ASKS)), "a key typed signed out, and somebody signs in: asked whether their account uses it; not now: it isn't used, and they aren't asked again", { words, n0, none });
  const r1 = await row(); await press(".om-dlg .om-key-take"); await until(`document.querySelector('.om-dlg .om-key-saved').getClientRects().length > 0`); await ev(`(document.querySelector('.om-dlg .om-cancel')?.click(), true)`); await mark("ada");
  await say("it is mine", `/hello: it is mine/.test(document.getElementById('log').innerText) && document.querySelector('#stop').hidden`);
  ok("OM-key-taken", r1 === "false,true,true" && paid() > n0, "…the key's row in the picker offers it: taken, it's used", r1);
  // (the picker open, and another account comes in, in another tab: it closes, and a key typed in it is nobody's)
  const shown = await row(); await ev(`(document.querySelector('.om-dlg .om-key-replace').click(), document.querySelector('.om-dlg .om-key').value = 'sk-fake-typed-for-ada-0123', document.querySelector('.om-dlg .om-key').dispatchEvent(new Event('input')), true)`);
  const ada = await ev(`localStorage.getItem('sagebrush-signed-in')`); await ev(`(localStorage.setItem('sagebrush-signed-in', 'b'.repeat(64)), dispatchEvent(new StorageEvent('storage', { key: 'sagebrush-signed-in' })), true)`);
  const closed = await until(`!document.querySelector('.om-dlg')`, 5000).catch(notYet), typed = await ev(`Object.values(localStorage).some((v) => v.includes('typed-for-ada'))`);
  await ev(`(localStorage.setItem('sagebrush-signed-in', ${JSON.stringify(ada)}), true)`);
  ok("OM-key-open", shown.startsWith("true") && closed && !typed, "the picker is open as another account comes in, in another tab: it closes, with the key shown and the one being typed", { shown, closed, typed });
  const n1 = paid(), rows = [];
  for (const who of ["", "ben"]) { await mark(who); await sleep(1500); rows.push(await ev(ASKS), await row()); await mark(who); await say(`from ${who || "nobody"}`, `document.querySelector('#stop').hidden && /from ${who || "nobody"}[^]*needs your key/.test(document.getElementById('log').innerText)`); }
  ok("OM-key-theirs", rows.join() === "false,false,false,true,false,false,false,true" && paid() === n1, "…and for nobody else: signed out, or another account in, it's neither shown, offered nor sent", { rows, sent: paid() - n1 });

  // (from here each of two accounts has a key; `other`: somebody else, or nobody, is signed in now, in another tab; `answer`:
  //  what the site says to a page that has been waiting for it)
  const hashOf = (id) => (id ? createHash("sha256").update(`sagebrush-account\n${id}`).digest("hex") : ""), KEYS = "sb-open-model-keys-v2", ofWho = (id) => `sk-fake-${id}-0123456789abcdef`;
  const two = `localStorage.setItem('${KEYS}', ${JSON.stringify(JSON.stringify({ [hashOf("ada")]: { openrouter: ofWho("ada") }, [hashOf("ben")]: { openrouter: ofWho("ben") } }))});`;
  const other = (id) => ev(`(localStorage.setItem('test-me', '${id}'), localStorage.setItem('sagebrush-signed-in', '${hashOf(id)}'), localStorage.setItem('sagebrush-signed-in-asked', String(Date.now())), dispatchEvent(new StorageEvent('storage', { key: 'sagebrush-signed-in' })), true)`);
  const answer = async (id) => { await until(`!!window.__asked?.length`); await ev(`(localStorage.setItem('test-me', '${id}'), window.__asked.splice(0).forEach((f) => f('${id}')), true)`); await until(`localStorage.getItem('sagebrush-signed-in') === '${hashOf(id)}' && Number(localStorage.getItem('sagebrush-signed-in-asked')) >= performance.timeOrigin`); await sleep(300); };
  const fill = (sel, v) => ev(`(() => { const e = document.querySelector('.om-dlg ${sel}'); e.focus(); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input')); return true; })()`), val = (sel) => ev(`document.querySelector('.om-dlg ${sel}')?.value ?? null`), click = (sel) => ev(`(document.querySelector(${JSON.stringify(sel)}).click(), true)`);
  const withKey = (k) => seen.filter((x) => x.auth.includes(k)).length, picker = () => ev(`(import('/agents/open-models.js').then((c) => { c.pickOpenModel(null); }), true)`), shows = (sel) => ev(`(document.querySelector(${JSON.stringify(sel)})?.getClientRects().length ?? 0) > 0`);
  const waits = async () => { await ev(`(localStorage.setItem('test-me', '?'), true)`); await open("&ui=next", null); };

  await mark("ada"); await ev(`(() => { ${two} localStorage.setItem('sb-open-model-last-tab', 'openrouter'); return true; })()`); await waits();
  await picker(); await until(`!!document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]')`);
  const TYPED = "sk-fake-typed-while-waiting-0123"; await fill(".om-key", TYPED); await click(`.om-dlg .om-item[data-id="tiny/agent-1b"]`); await click(".om-dlg .om-use"); await sleep(900);
  const early = [withKey(TYPED), withKey(ofWho("ada")), await shows(".om-dlg .om-key-saved"), await ev(`document.querySelector('.om-dlg .om-key-bad').textContent`)];
  await answer("ada"); await sleep(900); const stay = [await val(".om-key"), withKey(TYPED), await shows(".om-dlg .om-key-bad")]; await ev(`(document.querySelector('.om-dlg .om-cancel, .om-dlg .om-foot button').click(), true)`);
  ok("OM-key-wait", early.slice(0, 3).join() === "0,0,false" && /^It isn't known yet who is signed in here/.test(early[3]) && stay[0] === TYPED && stay[1] > 0 && !stay[2], "a key typed in the picker before it's known who is signed in: asked with nowhere, and not taken; the same account then: it's still there", [early, stay]);

  await waits(); await picker(); await until(`!!document.querySelector('.om-dlg [data-tab="endpoint"]')`); await click('.om-dlg [data-tab="endpoint"]'); await fill(".om-url", `${STUB}/api/v1`); await fill(".om-model", "mine"); await answer("ada");
  const same = [await val(".om-url"), await val(".om-model")]; await click(".om-dlg .om-foot button");
  await waits(); await picker(); await until(`!!document.querySelector('.om-dlg .om-url')`); await fill(".om-url", `${STUB}/api/v1`); await fill(".om-key", TYPED); await answer("ben");
  ok("OM-key-fields", same.join() === `${STUB}/api/v1,mine` && !(await ev(`!!document.querySelector('.om-dlg')`)), "what is typed in the picker meanwhile: the same account keeps it; another one is there: it closes", [same, await val(".om-url")]);

  // (sent as the page still loads the open models' code, and another account is in by the time it has come)
  await mark("ada"); await say("before the switch", `document.querySelector('#stop').hidden && /hello: before the switch/.test(document.getElementById('log').innerText)`);
  await send("Network.setCacheDisabled", { cacheDisabled: true }); await send("Fetch.enable", { patterns: [{ urlPattern: "*open-models.js*" }] }); paused = []; await open("&ui=next", null); await sleep(1200);
  const b0 = withKey(ofWho("ben")), a0 = paidBy("ada"); await say("from ada alone"); await other("ben"); await sleep(300);
  await send("Fetch.disable"); await send("Network.setCacheDisabled", { cacheDisabled: false }); await until(`document.querySelector('#stop').hidden && /Who is signed in here has changed/.test(document.getElementById('log').innerText)`).catch(notYet);
  ok("OM-key-late", paused.length > 0 && paidBy("ben") === 0 && paidBy("ada") === a0 && /Who is signed in here has changed, so this turn was stopped/.test(await logText()), "a message sent before the open models' code has come, and then somebody else is in: it's sent with no key", [paused.length, withKey(ofWho("ben")) - b0, (await logText()).slice(-300)]);

  // (the credit under the composer and in the settings)
  await mark("ada"); await until(`/1\\.50 left/.test(document.querySelector('#agent-opts .om-line')?.innerText ?? '')`); await click("#agent-opts .om-line"); await until(`/left/.test(document.querySelector('.om-set-dlg .om-keyinfo')?.textContent ?? '')`);
  const credit = () => ev(`[!!document.querySelector('.om-set-dlg'), /\\S+(?= left)/.exec(document.querySelector('#agent-opts').innerText)?.[0] ?? '']`), was = await credit();
  await other("ben"); await sleep(900); const bens = await credit(); await other(""); await sleep(600); const nobodys = await credit();
  ok("OM-key-credit", [was, bens, nobodys].join("|") === "true,$1.50|false,$0.75|false,", "what is left of a key goes from the settings and the composer with its account; the next one sees theirs", [was, bens, nobodys]);

  // (one from before, and no room in the browser's storage)
  const OLD = "sk-fake-from-before-0123456789", full = (on) => ev(`(() => { localStorage.removeItem('test-fill'); if (${on}) { let v = '', n = 6e6; while (n >= 1) { try { localStorage.setItem('test-fill', v + 'x'.repeat(n)); v += 'x'.repeat(n); } catch { n = Math.floor(n / 2); } } } return true; })()`);
  await ev(`(localStorage.removeItem('${KEYS}'), localStorage.removeItem('sb-open-model-keys-asked'), localStorage.setItem('sb-open-model-last-tab', 'openrouter'), localStorage.setItem('sb-open-model-keys-v1', JSON.stringify({ openrouter: ${JSON.stringify(OLD)} })), true)`);
  await mark("ada"); await until(ASKS); const n2 = withKey(OLD); await full(true); await press("dialog.sb-mkeys .sb-yes"); await sleep(300);
  const told = [await ev(ASKS), await ev(`document.querySelector('.sb-mkeys-full')?.innerText ?? ''`), withKey(OLD) - n2]; if (told[0]) await press("dialog.sb-mkeys .sb-no"); await until(`!(${ASKS})`);
  const r2 = await row(); await click(".om-dlg .om-key-take"); const told2 = await ev(`document.querySelector('.om-dlg .om-key-bad').innerText`); await full(false); await click(".om-dlg .om-key-take"); const got = [await shows(".om-dlg .om-key-saved"), await shows(".om-dlg .om-key-bad")];
  ok("OM-key-full", told.join("|") === "true|This browser's storage is full. Make some room, then try again.|0" && r2 === "false,true,true" && told2 === told[1] && got.join() === "true,false", "a key from before, with no room to keep it: the question and the picker say so, and it's offered still; then it's theirs", [told, r2, told2, got]);
  await full(true); await click(".om-dlg .om-key-clear"); await click(".om-dlg .om-key-forget"); await sleep(200);
  await fill(".om-key", TYPED); await until(`!!document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]')`); await click(`.om-dlg .om-item[data-id="tiny/agent-1b"]`); await click(".om-dlg .om-use"); const room = [await ev(`document.querySelector('.om-dlg .om-key-bad')?.innerText ?? ''`), await ev(`document.querySelector('.om-dlg .om-key-state')?.innerText ?? ''`)];
  await ev(`(document.querySelector('.om-dlg .om-use')?.click(), true)`); await sleep(200); room.push(await ev(`!document.querySelector('.om-dlg')`)); await full(false); await mark("ada"); const r3 = await row();
  ok("OM-key-forget", r3 === "false,false,true" && !(await ev(`Object.values(localStorage).some((v) => v.includes(${JSON.stringify(OLD)}))`)) && !/left/.test(await ev(`document.querySelector('#agent-opts').innerText`)), "forgotten with a full storage: it's gone for good, and what was left of it with it", r3);
  ok("OM-key-room", /^This browser's storage is full, so the key is kept until this tab closes\.$/.test(room[0]) && /^Key kept until this tab closes/.test(room[1]) && room[2] === true, "a key to be remembered, with no room for it: said, and then used", room);

  // (a key typed signed out and kept in this tab only; then somebody signs in, in another tab)
  const popover = async () => { await click("#who"); await until(`!document.getElementById('who-info').hidden`); await click("#who-info .om-who-use, #who-info .om-who-change"); await until(`!!document.querySelector('.om-dlg .om-item')`); };
  await open("&ui=next", `localStorage.setItem('test-me', ''); localStorage.setItem('sb-open-model-openrouter', ${JSON.stringify(`${STUB}/api/v1`)});`);
  const TAB = "sk-fake-for-this-tab-0123456789"; await popover(); await click(".om-dlg .om-key-row input[type=checkbox]"); await fill(".om-key", TAB); await click(`.om-dlg .om-item[data-id="tiny/agent-1b"]`); await click(".om-dlg .om-use"); await until(`!document.querySelector('.om-dlg')`);
  await say("nobody here", `/hello: nobody here/.test(document.getElementById('log').innerText) && document.querySelector('#stop').hidden`); const t0 = withKey(TAB), stored = await ev(`Object.values(localStorage).some((v) => v.includes('${TAB}'))`);
  await other("ada"); const q = await until(ASKS, 6000).catch(notYet) ? await ev(`document.querySelector('dialog.sb-mkeys').innerText`) : ""; if (q) await press("dialog.sb-mkeys .sb-yes"); await until(`!(${ASKS})`); await sleep(300); const t1 = withKey(TAB);
  await say("ada has it", `/ada has it/.test(document.getElementById('log').innerText) && document.querySelector('#stop').hidden`);
  ok("OM-key-tab", t0 > 0 && !stored && /^Is this key yours\?/.test(q) && withKey(TAB) > t1 && !(await ev(`Object.values(localStorage).some((v) => v.includes('${TAB}'))`)), "a key kept in this tab only: whoever signs in is asked about it too; it's theirs then, still in this tab only", { t0, stored, q, after: withKey(TAB) - t1 });

  // (leave to train on the prompts: "always", with no room to keep that; then one chat, two accounts, each its own answer)
  const FREE = "tiny/gift-1b:free", ALWAYS = "sb-open-model-allow-always-v2", trains = () => seen.filter((x) => x.method === "POST" && x.url.endsWith("/chat/completions")).map((x) => JSON.parse(x.body).provider?.data_collection).at(-1);
  await open("&ui=next", `localStorage.setItem("test-me","ada"); ${SETUP} ${two}`); await popover(); await click(".om-dlg .om-free-only"); await until(`!!document.querySelector('.om-dlg .om-item[data-id="${FREE}"]')`); await click(`.om-dlg .om-item[data-id="${FREE}"]`);
  await full(true); await click(".om-dlg .om-train-model"); await sleep(200); const noRoom = [await ev(`document.querySelector('.om-dlg .om-train-full')?.innerText ?? ''`), await shows(".om-dlg .om-train-full"), await ev(`document.querySelector('.om-dlg .om-chosen')?.textContent ?? ''`), await ev(`localStorage.getItem('${ALWAYS}')`)];
  await ev(`(document.querySelector('.om-dlg .om-use')?.click(), true)`); await until(`!document.querySelector('.om-dlg')`); await full(false);
  ok("OM-train-room", noRoom[0] === "This browser's storage is full, so this model is allowed for this chat only." && noRoom[1] && /allowed for this chat\)$/.test(noRoom[2]) && noRoom[3] === null, "\"Always allow this model\" with no room to keep it: said, and then used, for this chat", noRoom);
  let nth = 0; const BTN = (t) => `[...document.querySelectorAll('#log button')].find((b) => b.textContent.trim() === ${JSON.stringify(t)} && b.getClientRects().length)`;
  const turn = async (answer) => { const words = `message ${++nth}.`, over = `document.querySelector('#stop').hidden && document.getElementById('log').innerText.includes('hello: ${words}')`; await say(words); await until(`!!(${BTN("Don't allow")}) || (${over})`); const asked = await ev(`!!(${BTN("Don't allow")})`); if (asked) await ev(`(${BTN(answer ?? "Don't allow")}.click(), true)`); await until(over); await sleep(500); return `${asked ? "asked " : ""}${trains()}`; };
  const tick = async () => { await click("#agent-opts .om-line"); await until(`!!document.querySelector('.om-set-dlg .om-train-toggle')`); const was = await ev(`document.querySelector('.om-set-dlg .om-train-toggle').checked`); await click(".om-set-dlg .om-train-toggle"); await sleep(500); await ev(`(document.querySelector('.om-set-dlg').close(), true)`); return was; };
  const train = [await turn()]; await mark("ben"); train.push(await turn("Don't allow")); await mark("ada"); train.push(await turn());
  const sharedBody = seen.findLast(x => x.method === "POST" && x.url.endsWith("/chat/completions")).body;
  ok("OM-train-all", train[2] === "deny" && [1, 2, 3].every(i => sharedBody.includes(`message ${i}.`)), "a request with all three messages respects the other writer's refusal", train);
  const settingsReason = async () => {
    await click("#agent-opts .om-line"); await until(`!!document.querySelector('.om-set-dlg .om-train-toggle:checked')`);
    const explained = () => ev(`/not everyone|hasn't allowed|before .*recorded/i.test(document.querySelector('.om-set-priv').innerText)`);
    const reason = [await explained()];
    for (let i = 0; i < 2; i++) { await click(".om-set-dlg .om-train-toggle"); reason.push(await explained()); }
    await ev(`document.querySelector('.om-set-dlg').close()`);
    return reason.join();
  };
  const reason = await settingsReason();
  ok("OM-train-why", reason === "true,false,true", "settings explain why my tick alone cannot allow training, including after toggling", reason);
  await mark("ben"); train.push(await turn(), await tick(), await turn()); await mark("ada"); train.push(await tick(), await turn()); await mark("ben"); train.push(await turn()); await mark("ada"); train.push(await tick(), await turn());
  ok("OM-train-each", train.join() === "allow,asked deny,deny,deny,false,allow,true,deny,deny,false,allow", "one chat, two accounts: each answers once, either can refuse and both can change their answer in settings", train);
  await mark("ben"); await tick(); await mark("ada");
  // (an account is deleted, on this page, with a chat open: what it has here for open models goes with it)
  const MINE = "sk-fake-ada-only-in-this-tab-0123"; await popover(); await click(".om-dlg .om-key-replace"); await ev(`(() => { const r = document.querySelector('.om-dlg .om-key-row input[type=checkbox]'); if (r.checked) r.click(); return true; })()`); await fill(".om-key", MINE); await ev(`(() => { const f = document.querySelector('.om-dlg .om-free-only'); if (!f.checked) f.click(); return true; })()`); await click(`.om-dlg .om-item[data-id="${FREE}"]`); await click(".om-dlg .om-train-chat"); await until(`!document.querySelector('.om-dlg')`);
  const again = [await turn()], used = withKey(MINE); await other("ben"); await sleep(300); again.push(await turn("Don't allow")); await other("ada"); await until(`document.querySelector('#acctslot .sbacct-nm')?.textContent === 'ada'`); again.push(await turn());
  ok("OM-train-same", again.join() === "deny,deny,deny", "replacing a key and choosing the same model keeps the other writer's refusal without asking again", again);
  const models = async () => JSON.parse(await store()).threads.flatMap((t) => (t.openModel ? [[t.openModel.allowBy ?? [], t.openModel.refusedBy ?? []]] : [])), ours = await models();
  await click("#acctslot .sbacct-btn"); await ev(`([...document.querySelectorAll('#acctslot button')].find((b) => b.textContent === 'Delete account…').click(), true)`); await until(`!!document.querySelector('.sbacct-delete[open]')`);
  await ev(`(() => { const d = document.querySelector('.sbacct-delete'), i = d.querySelector('input'); i.value = 'delete my account'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  // (its button is off until the site has said which folders are closed: pressed before that, nothing happens)
  await until(`document.querySelector('.sbacct-danger')?.disabled === false`); await click(".sbacct-danger"); await until(`/Your account is closed/.test(document.querySelector('.sbacct-delete')?.innerText ?? '')`);
  const left = [await models(), await ev(`Object.keys(JSON.parse(localStorage.getItem('${KEYS}') ?? '{}'))`), await ev(`Object.keys(localStorage).filter((k) => k.startsWith('sb-open-model') && localStorage.getItem(k).includes('${hashOf("ada")}'))`)];
  await other("ada"); await sleep(300); await picker(); await until(`!!document.querySelector('.om-dlg .om-key-block')`); left.push(await shows(".om-dlg .om-key-saved"));
  const A = hashOf("ada"), N = hashOf("ben"), S2 = JSON.stringify;
  ok("OM-account-gone", used > 0 && S2(ours.at(-1)) === S2([[A], [N]]) && S2(left) === S2([ours.map((l) => l.map((w) => w.filter((x) => x !== A))), [N], [], false]), "an account is deleted with a chat open: its keys go, also this tab's, and its answers in the chats, as they are stored; the other account's stay", { again, used, ours, left });

  // Another tab can replace the chat's model object without changing the model.
  await open("&ui=next", `localStorage.setItem("test-me","ada"); ${SETUP} ${two}`);
  const chooseFree = async () => {
    await popover();
    await ev(`(() => { const f = document.querySelector('.om-dlg .om-free-only'); if (!f.checked) f.click(); })()`);
    await until(`!!document.querySelector('.om-dlg .om-item[data-id="${FREE}"]')`);
    await click(`.om-dlg .om-item[data-id="${FREE}"]`); await click(".om-dlg .om-train-chat");
    await until(`!document.querySelector('.om-dlg')`);
  };
  await chooseFree(); await turn(); await store();
  const second = async () => {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const call = (method, params) => browserCall(method, params, (r) => {
      const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params, sessionId })); return () => waiting.delete(id);
    });
    const on = async (expression) => {
      const r = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300));
      return r.result?.value;
    };
    const there = async (expr) => { for (let i = 0; i < 400; i++) { if (await on(expr).catch(notYet)) return; await sleep(50); } throw new Error("timeout in the other tab: " + expr); };
    await call("Page.enable", {});
    await call("Page.addScriptToEvaluateOnNewDocument", { source: accountStub });
    await call("Page.navigate", { url: await ev("location.href") });
    await there(`document.querySelector('#acctslot .sbacct-nm')?.textContent === 'ada' && !!document.querySelector('#agent-opts .om-line')`);
    return { on, there, close: () => send("Target.closeTarget", { targetId }) };
  };
  const remote = await second();
  await send("Page.bringToFront");
  await click("#agent-opts .om-line"); await until(`!!document.querySelector('.om-set-dlg .om-train-toggle:checked')`);
  await remote.on(`(() => { document.querySelector('#editor .mb-block')?.click(); })()`);
  await remote.there(`!!document.querySelector('#editor textarea')`);
  await remote.on(`(() => {
    const e = document.querySelector('#editor textarea'); e.focus(); e.value = 'elsewhere'; e.dispatchEvent(new Event('input', { bubbles: true }));
    e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', shiftKey: true, bubbles: true, cancelable: true }));
  })()`);
  await until(`document.getElementById('log').innerText.includes('hello: elsewhere')`);
  await click(".om-set-dlg .om-train-toggle"); await ev(`document.querySelector('.om-set-dlg').close()`);
  await store(); await remote.close(); await mark("ada");
  const after = await turn();
  ok("OM-train-elsewhere", after === "deny", "turning training off after a message in another tab applies to the next request", after);
  // Start the clone from a known opt-in, independently of the other-tab check.
  await chooseFree();
  await ev(`document.querySelector('#threads .thread.on').closest('.trow').querySelector('.thread-more').click()`);
  await ev(`[...document.querySelectorAll('.tmenu button')].find(b => b.textContent === 'Clone…').click()`);
  await until(`!!document.querySelector('.cl-dlg .cl-go')`);
  await click(".cl-dlg .cl-go"); await until(`!document.querySelector('.cl-dlg')`);
  const cloned = await turn();
  ok("OM-train-clone", cloned === "asked deny", "a clone has no permission to train from the original chat", cloned);

  // A summary still contains the original writer's words. Their identity goes with it, their permission does not.
  await open("&ui=next", `localStorage.setItem("test-me","ada"); ${SETUP} ${two}`);
  await chooseFree(); await turn();
  await ev(`document.querySelector('#threads .thread.on').closest('.trow').querySelector('.thread-more').click()`);
  await ev(`[...document.querySelectorAll('.tmenu button')].find(b => b.textContent === 'Clone…').click()`);
  await until(`!!document.querySelector('.cl-dlg .cl-go')`);
  await click(".cl-dlg .cl-summary"); await click(".cl-dlg .cl-go"); await until(`!document.querySelector('.cl-dlg')`);
  const summary = await turn("Allow for this chat");
  ok("OM-train-summary", summary === "asked allow", "the only writer can opt in again for a clone with a summary", summary);

  // A message steered into an open turn never starts a turn of its own.
  await say("SLOW first", `/thinking slowly/.test(document.getElementById('log').innerText)`);
  await other("ben"); await until(`document.querySelector('#acctslot .sbacct-nm')?.textContent === 'ben'`);
  await say("while running");
  const copy = JSON.parse(await store()), steered = copy.threads.find(t => t.id === copy.current);
  const mode = steered?.entries.find(e => e.text === "while running")?.mode;
  ok("OM-train-steer", mode === "steer" && steered.omWriters?.includes(hashOf("ben")), "a second account steering while the first request runs counts as a writer", [mode, steered?.omWriters]);
  await ev(`document.querySelector('#stop').click()`); await until(`document.querySelector('#stop').hidden`);

  // A saved chat from before writers were recorded, before the first new send.
  await open("&ui=next", `localStorage.setItem("test-me","ada"); ${SETUP} ${two}`);
  await chooseFree();
  const emptyReason = await settingsReason();
  await turn();
  const legacy = JSON.parse(await store());
  for (const t of legacy.threads) delete t.omWriters;
  await open("&ui=next", `localStorage.setItem("test-me","ada"); ${SETUP} ${two} localStorage.setItem("${STORE}",${JSON.stringify(JSON.stringify(legacy))});`);
  const oldReason = await settingsReason(), policy = await turn();
  ok("OM-train-old", emptyReason === "false,false,false" && oldReason === "true,false,true" && policy === "deny", "settings distinguish an older chat from an empty one before sending", { emptyReason, oldReason, policy });

  // Use the test page's scripted agent for one turn in between open-model turns.
  for (const who of ["ada", "ben"]) {
    await open("&ui=next", `localStorage.setItem("test-me","ada"); ${SETUP} ${two}`);
    await chooseFree(); await turn();
    await ev(`(document.getElementById('who').click(), document.querySelector('#who-info .om-who-stop').click(), true)`);
    await until(`!document.querySelector('#agent-opts .om-line')`);
    await mark(who);
    await say("middle message", `/scripted/.test(document.getElementById('log').innerText) && document.querySelector('#stop').hidden`);
    await mark("ada"); await chooseFree();
    const policy = await turn(), body = seen.findLast(x => x.method === "POST" && x.url.endsWith("/chat/completions")).body;
    ok("OM-train-handover-" + who, body.includes("middle message") && policy === (who === "ada" ? "allow" : "deny"), "after another agent answered, all writers still count", [policy, body.includes("middle message")]);
  }

  // The other page deletes the account. This page stays open, including its in-memory copy of the key.
  await open("&ui=next", `localStorage.setItem("test-me","ada"); ${SETUP} ${two}`);
  await popover(); await click(".om-dlg .om-key-replace");
  await ev(`(() => { const r = document.querySelector('.om-dlg .om-key-row input[type=checkbox]'); if (r.checked) r.click(); })()`);
  await fill(".om-key", MINE);
  await ev(`(() => { const f = document.querySelector('.om-dlg .om-free-only'); if (f.checked) f.click(); })()`);
  await click('.om-dlg .om-item[data-id="tiny/agent-1b"]'); await click(".om-dlg .om-use"); await until(`!document.querySelector('.om-dlg')`);
  await turn(); await store();
  // Miss the marker's notification as a suspended tab could. Reading the marker must suffice.
  await ev(`window.addEventListener("storage", e => { if (e.key?.startsWith("sagebrush-account-deleted-")) e.stopImmediatePropagation(); }, true)`);
  const del = await second();
  await del.on(`document.querySelector('#acctslot .sbacct-btn').click()`);
  await del.on(`[...document.querySelectorAll('#acctslot button')].find(b => b.textContent === 'Delete account…').click()`);
  await del.there(`!!document.querySelector('.sbacct-delete[open]')`);
  // Signing out can redraw the account slot and detach the dialog while it finishes.
  await del.on(`(() => { const d = document.querySelector('.sbacct-delete'), i = d.querySelector('input'); window.__deletion = d.querySelector('.sbacct-said'); i.value = 'delete my account'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await del.there(`document.querySelector('.sbacct-danger')?.disabled === false`);
  await del.on(`document.querySelector('.sbacct-danger').click()`);
  await del.there(`/Your account is closed/.test(window.__deletion.textContent)`);
  await del.close(); await send("Page.bringToFront"); await other("ada");
  await until(`document.querySelector('#acctslot .sbacct-nm')?.textContent === 'ada'`);
  const beforeDelete = withKey(MINE);
  await say("after deletion", `document.querySelector('#stop').hidden && /needs your key|hello: after deletion/.test(document.getElementById('log').innerText)`);
  const shownAfter = await row();
  ok("OM-tab-gone", shownAfter.startsWith("false,") && withKey(MINE) === beforeDelete, "another tab deleted this account, its tab-only key is neither offered nor used", [shownAfter, withKey(MINE) - beforeDelete]);
  }

  // ---- a model that thinks: high at first, changed for the chat in its settings, and the last choice kept for the next chat
  {
    await open("", SETUP);
    await ev(`(document.getElementById('who').click(), true)`); await until(`!!document.querySelector('#who-info .om-who-use')`);
    await ev(`(document.querySelector('#who-info .om-who-use').click(), true)`);
    await until(`!!document.querySelector('.om-dlg .om-item[data-id="deep/think"]')`);
    const price = await ev(`document.querySelector('.om-dlg .om-item[data-id="deep/think"] .om-step').title`);
    await ev(`(document.querySelector('.om-dlg .om-item[data-id="deep/think"]').click(), true)`); await until(`!document.querySelector('.om-dlg .om-use').disabled`);
    await ev(`(document.querySelector('.om-dlg .om-use').click(), true)`);
    const line = `(document.querySelector('#agent-opts .om-line')?.title ?? "")`, sent = () => { const c = JSON.parse(seen.findLast((s) => s.method === "POST" && s.url === "/api/v1/chat/completions").body); return [c.reasoning?.effort, c.max_tokens, "temperature" in c].join(); };
    await until(`/thinks: high/.test(${line})`);
    ok("OM-think-price", /about 3k of thinking/.test(price), "its price counts what it's likely to think", price);
    await say("think of it", `/hello: think of it/.test(document.getElementById('log').innerText) && document.querySelector('#stop').hidden`);
    ok("OM-think", sent() === "high,65536,false", "a model that thinks is asked for high, and for a long reply", sent());
    await ev(`(document.querySelector('#agent-opts .om-line').click(), true)`); await until(`!!document.querySelector('.om-set-dlg .om-think')`);
    const opts = await ev(`[...document.querySelectorAll('.om-set-dlg .om-think option')].map((o) => o.textContent).join()`);
    await ev(`(() => { const s = document.querySelector('.om-set-dlg .om-think'); s.value = "max"; s.dispatchEvent(new Event("change")); document.querySelector('.om-set-dlg .om-set-x').click(); return true; })()`);
    await until(`/thinks: highest/.test(${line})`);
    await say("more of it", `/hello: more of it/.test(document.getElementById('log').innerText) && document.querySelector('#stop').hidden`);
    ok("OM-think-set", opts === "Low,High,Highest" && sent() === "max,65536,false" && (await ev(`localStorage.getItem("sb-open-model-think")`)) === "max", "its settings offer the levels it has; the one chosen counts from the next message, and for the next chat", [opts, sent()]);
    // (the picker opened again, for this chat: the price at what it thinks, whatever another chat chose since)
    await ev(`(localStorage.setItem("sb-open-model-think", "low"), document.querySelector('#agent-opts .om-line').click(), true)`); await until(`!!document.querySelector('.om-set-dlg .om-change')`); await ev(`(document.querySelector('.om-set-dlg .om-change').click(), true)`);
    await until(`!!document.querySelector('.om-dlg .om-item[data-id="deep/think"] .om-step')`);
    const again = await ev(`(() => { const e = document.querySelector('.om-dlg .om-item[data-id="deep/think"] .om-step'); return [e.textContent, e.title]; })()`);
    ok("OM-think-price-own", again[0].includes("$0.028") && /about 8k of thinking/.test(again[1]), "the picker opened for a chat that thinks its highest: priced so", again);
  }

  // ---- the classic UI (the default): none of it, and nothing asked of the endpoint
  const before3 = seen.length;
  await open("&ui=classic", SETUP);
  ok("OM-classic", (await ev(`(document.getElementById('who').click(), !document.querySelector('.om-who-use') && !document.querySelector('#agent-opts .om-line'))`)) && seen.length === before3, "the classic UI: no open model offered, nothing fetched");

  // ---- the key never left for anywhere else
  ok("OM-key-only-there", seen.filter((s) => s.auth.includes(KEY)).every((s) => s.url === "/api/v1/chat/completions" || s.url === "/api/v1/key"), "the key went only to the model's endpoint and its key-limit query");
  ok("OM-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  stub.close();
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
process.exit(code);
