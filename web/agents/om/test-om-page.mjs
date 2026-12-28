// ci: web-runner-sync.1 order=40 runner=bun chrome
// The next UI's open models in the Agents page (page/open-models.ts, om/), against a stand-in for OpenRouter on this
// computer (its catalogue, a key's limit, and chat.completions streamed as server-sent events): no real key, no network.
// The person chooses a model from the header's popover; the chat's messages go to it, streamed into the chat; its key
// goes only to that endpoint, in the Authorization header, and is in no chat; OpenRouter's web search is offered and
// its pages shown as a row; Stop ends a turn at once; a key's used-up credit is said plainly; a reload keeps the chat's
// model and gives the next turn the conversation; the classic UI (the default) shows none of it and asks nothing.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/om/test-om-page.mjs
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, clearDatabases, notYet, socketOpen } from "../../test-deadline.mjs";
import { devtoolsPort, startServe } from "../../test-port.mjs";
import { plainBox } from "../plain-box.mjs";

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
  { id: "tiny/agent-1b:batch", name: "Tiny: Agent 1B (batch)", context_length: 32768, pricing: { prompt: "0.00000001", completion: "0.00000002" }, supported_parameters: ["tools"], is_open_weight: true, created: 1766000001 },
  { id: "open/coder-7b", name: "Open: Coder 7B", context_length: 65536, pricing: { prompt: "0.0000001", completion: "0.0000002" }, supported_parameters: ["tools", "stop"], is_open_weight: true, created: 1760000000 },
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
    if (url === "/api/v1/key") { res.writeHead(200, { ...CORS, "content-type": "application/json" }); return res.end(JSON.stringify({ data: { limit: 2, limit_remaining: 1.5, usage: 0.5 } })); }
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
  let exceptions = [], held = 0;
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Fetch.requestPaused") held++;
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
  const SETUP = `localStorage.setItem('sb-open-model-openrouter', ${JSON.stringify(`${STUB}/api/v1`)}); localStorage.setItem('sb-open-model-keys-v1', JSON.stringify({ openrouter: ${JSON.stringify(KEY)} }));`;

  // ---- the next UI: choose an open model from the header's popover
  await open("&ui=next", SETUP);
  ok("OM-offer", await ev(`(document.getElementById('who').click(), true)`) && await until(`!document.getElementById('who-info').hidden && !!document.querySelector('#who-info .om-who-use')`), "the header's popover offers an open model in this browser");
  await ev(`(document.querySelector('#who-info .om-who-use').click(), true)`);
  ok("OM-offer-closed", await ev(`document.getElementById('who-info').hidden && document.getElementById('who').getAttribute('aria-expanded') === "false"`), "…chosen there, the popover is closed, and the chat's name says so");
  await until(`!!document.querySelector('.om-dlg .om-item')`);
  const ids = await ev(`[...document.querySelectorAll('.om-dlg .om-item')].map((d) => d.dataset.id)`);
  ok("OM-picker", ids.includes("tiny/agent-1b") && !ids.some((x) => /:batch$/.test(x)), "the picker lists OpenRouter's catalogue, no Batch-API-only entry", ids);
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

  // ---- a key out of credit: said plainly
  await say("CREDIT check", `document.querySelector('#stop').hidden && /credit/i.test(document.getElementById('log').innerText.split('CREDIT check').at(-1))`);
  ok("OM-credit", /credit limit is used up|out of credits/i.test((await logText()).split("CREDIT check").at(-1)), "a key whose credit is used up: said in plain words", (await logText()).slice(-300));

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
  await open("&ui=next", `localStorage.setItem('sb-open-model-last-tab', 'endpoint'); localStorage.setItem('sb-open-model-keys-v1', JSON.stringify({ 'http://10.0.0.1/v1': 'sk-A-SAVED' }));`);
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
    return { shown, filled, shownAfter, after, keys: JSON.parse(localStorage.getItem('sb-open-model-keys-v1') ?? '{}') };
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
