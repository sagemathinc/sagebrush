// ci: web-runner-sync.1 order=41 runner=bun chrome
// An open model in the Agents page whose key or credit fails, against a stand-in for OpenRouter on this computer: the balance
// under the composer is the one its settings say, also once an error said it's used up; an error in the middle of a reply keeps
// the words and has its link; a refused key is replaced from the error, the model as it was; and a key with a space in it is told.
// Tags a person types are shown as typed; the settings say what counts while an answer is written, which the same model chosen
// again doesn't end and another does; and the picker's list is asked anew each time it opens.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/om/test-om-credit-page.mjs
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
let left = 1.5, refuse = "";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, http-referer, x-title, x-stainless-arch, x-stainless-lang, x-stainless-os, x-stainless-package-version, x-stainless-retry-count, x-stainless-runtime, x-stainless-runtime-version, x-stainless-timeout", "access-control-allow-methods": "GET, POST, OPTIONS" };
const CATALOGUE = { data: [
  { id: "tiny/agent-1b", name: "Tiny: Agent 1B", context_length: 32768, pricing: { prompt: "0.00000002", completion: "0.00000004" }, supported_parameters: ["tools", "stop"], is_open_weight: true, created: 1766000000 },
  { id: "tiny/agent-1b:batch", name: "Tiny: Agent 1B (batch)", context_length: 32768, pricing: { prompt: "0.00000001", completion: "0.00000002" }, supported_parameters: ["tools"], is_open_weight: true, created: 1766000001 },
  { id: "open/coder-7b", name: "Open: Coder 7B", context_length: 65536, pricing: { prompt: "0.0000001", completion: "0.0000002" }, supported_parameters: ["tools", "stop"], is_open_weight: true, created: 1760000000 },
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
    if (url === "/api/v1/key") { res.writeHead(200, { ...CORS, "content-type": "application/json" }); return res.end(JSON.stringify({ data: { limit: 2, limit_remaining: left, usage: 0.5 } })); }
    if (url !== "/api/v1/chat/completions" || req.method !== "POST") { res.writeHead(404, CORS); return res.end(); }
    const j = JSON.parse(body || "{}");
    const users = (j.messages ?? []).filter((m) => m.role === "user").map((m) => (typeof m.content === "string" ? m.content : (m.content ?? []).map((c) => c.text ?? "").join("")));
    // (the person's words, without the context note the page adds after them (N2); the note itself kept for a check)
    const last = (users.at(-1) ?? "").replace(/\n\n\[Sagebrush: [\s\S]*\]$/, "");
    notes.push(/\[Sagebrush: [\s\S]*\]$/.exec(users.at(-1) ?? "")?.[0] ?? "");
    if (refuse && req.headers.authorization === `Bearer ${refuse}`) { res.writeHead(401, { ...CORS, "content-type": "application/json" }); return res.end(JSON.stringify({ error: { code: 401, message: "User not found." } })); }
    if (/CREDIT$/.test(last)) { left = 0; res.writeHead(403, { ...CORS, "content-type": "application/json" }); return res.end(JSON.stringify({ error: { code: 403, message: "Key limit exceeded (total limit). Manage it using https://openrouter.ai/settings/keys" } })); }
    if (/HALFWAY$/.test(last)) { res.writeHead(200, { ...CORS, "content-type": "text/event-stream" }); res.write(chunk({ role: "assistant", content: "half of an answer" })); await sleep(200); return void res.end(`data: ${JSON.stringify({ id: "sb", object: "chat.completion.chunk", model: "stand-in", error: { code: 402, message: "Insufficient credits", metadata: { limit_source: "openrouter_credits" } }, choices: [{ index: 0, delta: { content: "" }, finish_reason: "error" }] })}\n\n`); }
    res.writeHead(200, { ...CORS, "content-type": "text/event-stream" });
    if (/CUT/.test(last)) { res.write(chunk({ role: "assistant", content: "half of an" })); await sleep(300); return void res.destroy(); }
    if (/SLOW please$/.test(last)) { res.write(chunk({ role: "assistant", content: "thinking slowly" })); await sleep(15000); if (!res.writableEnded) res.end("data: [DONE]\n\n"); return; }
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

  await open("&ui=next", SETUP);
  await ev(`(document.getElementById('who').click(), true)`); await until(`!!document.querySelector('#who-info .om-who-use')`); await ev(`(document.querySelector('#who-info .om-who-use').click(), true)`);
  await until(`!!document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]')`); await ev(`(document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]').click(), true)`);
  await until(`!document.querySelector('.om-dlg .om-use').disabled`); await ev(`(document.querySelector('.om-dlg .om-use').click(), true)`); await until(`!document.querySelector('.om-dlg') && !!document.querySelector('#agent-opts .om-line')`);
  const line = () => ev(`document.querySelector('#agent-opts .om-line')?.textContent ?? ""`), soon = (expr, ms = 8000) => until(expr, ms).then(() => true, () => false);
  const last = `[...document.querySelectorAll('#log .turn')].at(-1)`, turn = () => ev(`${last}?.innerText ?? ""`), over = `!!${last} && document.querySelector('#stop').hidden`;
  const press = async (q) => { const [x, y] = await ev(`(() => { const e = document.querySelector(${JSON.stringify(q)}) ?? ${last}.querySelector(${JSON.stringify(q)}); e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); };
  ok("CP-left", await soon(`/\\$1\\.50 left/.test(document.querySelector('#agent-opts .om-line').textContent)`), "what's left on the key, under the composer", await line());

  // ---- used up: the line says what the settings do
  await say("CREDIT", `${over} && /credit limit is used up/.test(${last}.innerText)`);
  ok("CP-line", await soon(`/\\$0\\.00 left/.test(document.querySelector('#agent-opts .om-line').textContent)`), "its limit used up: the line says so too, not what was left before", await line());
  await ev(`(document.querySelector('#agent-opts .om-line').click(), true)`);
  ok("CP-settings", await soon(`/\\$0(\\.00)? left/.test(document.querySelector('.om-keyinfo')?.textContent ?? "")`) && /\$0\.00 left/.test(await line()), "...and its settings", [await ev(`document.querySelector('.om-keyinfo')?.textContent`), await line()]);
  await ev(`(document.querySelector('.om-set-x').click(), true)`);
  await soon(`!document.querySelector('.om-keyinfo') && document.activeElement?.classList.contains('om-line')`);

  // ---- the credit ends in the middle of a reply
  left = 1.25; await say("HALFWAY", `${over} && /half of an answer/.test(${last}.innerText)`);
  ok("CP-middle", await soon(`/Your OpenRouter account is low on credits\\./.test(${last}.innerText)`, 3000) && /half of an answer/.test(await turn()) && await ev(`[...${last}.querySelectorAll("a.credit-link")].map((a) => a.href).join()`) === "https://openrouter.ai/settings/credits", "in the middle of a reply: what had come stays, whose credit it is, and the page that helps", await turn());

  // ---- a refused key
  const KEY2 = "sk-or-v1-" + "fedcba9876543210".repeat(4); refuse = KEY; const before = await ev(`document.getElementById('who').textContent`);
  await say("are you there", `${over} && /the key was refused/.test(${last}.innerText)`);
  ok("CP-refused", await ev(`[...${last}.querySelectorAll("[data-retry]")].map((b) => b.textContent).join("|")`) === "Replace key…|Retry|Retry with another model…", "a key that's refused: Replace key first", await turn());
  await press('[data-retry="key"]'); await until(`!!document.querySelector('.om-dlg .om-key')`);
  ok("CP-key-alone", await ev(`document.querySelector('.om-dlg h2').textContent`) === "Another key for Agent 1B" && await ev(`!document.querySelector('.om-dlg .om-list') && document.querySelector('.om-dlg .om-key').getClientRects().length > 0 && document.querySelector('.om-dlg .om-key').value === "" && !document.querySelector('.om-dlg .om-tabs')`), "it asks for the key and nothing else, the old one not shown", await ev(`document.querySelector('.om-dlg').innerText`));
  const type = async (t) => { await ev(`(document.querySelector('.om-dlg .om-key').focus(), document.querySelector('.om-dlg .om-key').value = "", true)`); await send("Input.insertText", { text: t }); await press(".om-dlg .om-use"); await sleep(150); };
  await press(".om-dlg .om-use"); const none = await ev(`!!document.querySelector('.om-dlg')`); await type(`${KEY2.slice(0, 30)} ${KEY2.slice(30)}`);
  ok("CP-space", none && /There's a space or a line break in that key: copy it again\./.test(await ev(`document.querySelector('.om-dlg')?.innerText ?? ""`)) && !(await ev(`Object.values(localStorage).join().includes("fedcba")`)), "none, or one with a space in it: said, and the old one is still kept", await ev(`document.querySelector('.om-dlg')?.innerText`));
  await type(KEY2);
  ok("CP-new", await soon(`!document.querySelector('.om-dlg')`) && await ev(`Object.values(localStorage).join().includes(${JSON.stringify(KEY2)}) && !Object.values(localStorage).join().includes(${JSON.stringify(KEY)})`) && await ev(`document.getElementById('who').textContent`) === before && /\$1\.25 left/.test((await soon(`/left/.test(document.querySelector('#agent-opts .om-line').textContent)`), await line())), "the new one is kept in its place, the model is as it was, and the line is of the new one", [await ev(`document.getElementById('who').textContent`), await line()]);
  await press('[data-retry="same"]');
  ok("CP-goes", await soon(`/hello: are you there/.test(${last}.innerText)`) && seen.at(-1).auth === `Bearer ${KEY2}`, "Retry: answered, asked with it", await turn());

  // ---- words in angle brackets
  await say("read hilbert_<d>.txt <b>now</b>", `${over} && /hello: read/.test(${last}.innerText)`);
  const mine = await ev(`[...document.querySelectorAll('#log .user .bubble')].at(-1).innerText.trim()`);
  ok("CP-tags", mine === "read hilbert_<d>.txt <b>now</b>", "a person's tags are shown as they were typed", mine);
  ok("CP-tags-agent", /hilbert_<d>\.txt now/.test(await turn()), "in an answer, one that isn't HTML's too", await turn());

  // ---- while an answer is being written
  const cdlg = (q) => `document.querySelector('.om-dlg ${q}')`;
  const change = async (id) => { await ev(`(document.getElementById('who').click(), document.querySelector('#who-info .om-who-change').click(), true)`); await until(`!!${cdlg('.om-item')}`); if (id) { await ev(`(${cdlg(`.om-item[data-id="${id}"]`)}.click(), true)`); await until(`!${cdlg('.om-use')}.disabled`); } };
  await ev(`(document.querySelector('#agent-opts .om-line').click(), true)`); await until(`!!document.querySelector('.om-set-x')`);
  const idle = await ev(`!!document.querySelector('.om-set-now')`); await ev(`(document.querySelector('.om-set-x').click(), true)`); await soon(`document.activeElement?.classList.contains('om-line')`);
  await say("SLOW please", `/thinking slowly/.test(${last}.innerText)`);
  await ev(`(document.querySelector('#agent-opts .om-line').click(), true)`); await until(`!!document.querySelector('.om-set-x')`);
  ok("CP-now", !idle && /Web search and privacy count from its next step, the rest from your next message/.test(await ev(`document.querySelector('.om-set-now')?.innerText ?? ""`)), "the settings say what counts for the answer being written, only while there is one", idle);
  await ev(`(document.querySelector('.om-set-x').click(), true)`); await soon(`document.activeElement?.classList.contains('om-line')`);
  await change("tiny/agent-1b"); const says = await ev(`${cdlg('.om-ends')}.getClientRects().length > 0`); await ev(`(${cdlg('.om-use')}.click(), true)`); await until(`!document.querySelector('.om-dlg')`); await sleep(300);
  ok("CP-same", says && await ev(`!document.querySelector('#stop').hidden`) && !/Interrupted/.test(await turn()), "the same model chosen again: the answer goes on", await turn());
  await change("deep/think"); await ev(`(${cdlg('.om-use')}.click(), true)`);
  ok("CP-other", await soon(`${over} && /Interrupted/.test(${last}.innerText)`) && /Think/.test(await ev(`document.getElementById('who').textContent`)), "another ends it, as the picker says", await turn());

  // (this chat's providers may train: said in its settings)
  await ev(`(document.querySelector('#agent-opts .om-line').click(), true)`); await until(`!!document.querySelector('.om-set-dlg .om-train-toggle')`); await ev(`(() => { const b = document.querySelector('.om-set-dlg .om-train-toggle'); (b.matches("input") ? b : b.querySelector("input")).click(); document.querySelector('.om-set-x').click(); return true; })()`); await until(`!document.querySelector('.om-set-dlg')`);

  // ---- the list, asked again
  CATALOGUE.data = CATALOGUE.data.filter((m) => m.id !== "open/coder-7b"); CATALOGUE.data[0].pricing = { prompt: "0.000004", completion: "0.00002" };
  await change();
  ok("CP-list", await soon(`!${cdlg('.om-item[data-id="open/coder-7b"]')} && /\\$4\\b.*\\$20\\b/.test(${cdlg('.om-item[data-id="tiny/agent-1b"] .om-step')}?.title ?? "")`) && await ev(`${cdlg('.om-item[aria-selected="true"]')}?.dataset.id`) === "deep/think" && await ev(`!${cdlg('.om-ends')}.getClientRects().length`), "a model that's gone isn't offered, prices are the new ones, and the chat's own stays chosen", await ev(`${cdlg('.om-item[data-id="tiny/agent-1b"] .om-step')}?.title`));
  await ev(`(${cdlg('.om-foot button')}.click(), true)`);

  // ---- the header's status pressed while the page still opens this browser's files, each database half a second late
  const { identifier } = await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    const open = IDBFactory.prototype.open, late = (r, f) => (e) => setTimeout(() => f.call(r, { target: r, type: e.type }), 500);
    IDBFactory.prototype.open = function (...a) { const r = open.apply(this, a), add = r.addEventListener; Object.defineProperty(r, "onsuccess", { set: (f) => add.call(r, "success", late(r, f)) }); r.addEventListener = (t, f, o) => add.call(r, t, t === "success" ? late(r, f) : f, o); return r; };
    const t = setInterval(() => { if (!/Think/.test(document.getElementById("who")?.textContent ?? "")) return; clearInterval(t); window.early = !document.querySelector("#who-info .om-who-change"); document.getElementById("who").click(); window.shut = document.getElementById("who-info").hidden; }, 5);
  })()` });
  await send("Page.reload"); await until(`window.shut !== undefined && !!document.querySelector('#editor .mb')`);
  ok("CP-early", await ev("window.shut") && await soon(`!document.getElementById('who-info').hidden && !!document.querySelector('#who-info .om-who-change')`), "the header's status pressed before the page is ready opens once it is", await ev("[window.shut, document.getElementById('who-info').hidden, document.getElementById('who').textContent]"));
  await send("Page.removeScriptToEvaluateOnNewDocument", { identifier });

  // ---- a new chat: the model used last, with one press; what was allowed for the other chat isn't for this one
  await until(`!document.querySelector('.om-dlg')`);
  await say("a thought", `${over} && /hello: a thought/.test(${last}.innerText)`);
  // (without ?speed, which has the scripted stand-in answer a new chat)
  await ev(`(async () => { await window.__sbChatStore.flush(); location.href = location.href.replace(/speed=20&?/, ""); return true; })()`); await sleep(500);
  await until(`!/speed/.test(location.search) && !!document.querySelector('#editor .mb') && /Think/.test(document.getElementById('who').textContent) && !!window.__sbChatStore`); await sleep(500);
  await ev(`(document.getElementById('new').click(), true)`);
  await until(`document.body.classList.contains('no-agent') && /Think/.test(document.getElementById('empty-start').textContent)`);
  const start = await ev(`document.getElementById('empty-start').textContent`);
  await ev(`(document.getElementById('who').click(), true)`); const inMenu = await ev(`document.querySelector('#who-info .om-who-last')?.textContent`); await ev(`(document.getElementById('who').click(), true)`);
  await ev(`([...document.querySelectorAll('#empty-start button')].find((b) => /Think/.test(b.textContent)).click(), true)`);
  ok("CP-last", /use Think · OpenRouter again or choose another open model\.$/.test(start) && inMenu === "Use Think · OpenRouter" && await soon(`/Think · OpenRouter/.test(document.getElementById('who').textContent) && !!document.querySelector('#agent-opts .om-line')`) && !(await ev(`!!document.querySelector('.om-dlg')`)), "a new chat offers the open model used last, and one press takes it", [start, inMenu, await ev(`document.getElementById('who').textContent`)]);
  await say("a new start", `${over} && /hello: a new start/.test(${last}.innerText)`);
  const sent = JSON.parse(seen.findLast((x) => x.method === "POST" && x.url === "/api/v1/chat/completions").body);
  ok("CP-last-goes", sent.model === "deep/think" && sent.provider.data_collection === "deny", "...and it answers there, no provider that may train", sent.provider);

  // ---- the model used last is one that answered; it keeps its privacy, and asks first for what it lacks
  const asks = () => JSON.parse(seen.findLast((x) => x.method === "POST" && x.url === "/api/v1/chat/completions").body), startWords = () => ev(`document.getElementById('empty-start').textContent`);
  const fresh = async () => { await until(`!document.querySelector('.om-dlg')`); await ev(`(document.getElementById('new').click(), true)`); await until(`document.body.classList.contains('no-agent') && /again or/.test(document.getElementById('empty-start').textContent)`); await sleep(200); };
  const startPress = (words) => ev(`([...document.querySelectorAll('#empty-start button')].find((b) => b.textContent.includes(${JSON.stringify(words)})).click(), true)`);
  const inDlg = `!!document.querySelector('.om-dlg')`, setNow = `!document.querySelector('.om-dlg') && !!document.querySelector('#agent-opts .om-line')`;
  const choice = async (id) => { await startPress("another open model"); await until(inDlg); await ev(`(${cdlg('[data-tab="openrouter"]')}.click(), true)`); await until(`!!${cdlg(`.om-item[data-id="${id}"]`)}`); await ev(`(${cdlg(`.om-item[data-id="${id}"]`)}.click(), true)`); await until(`!${cdlg('.om-use')}.disabled`); await ev(`(${cdlg('.om-use')}.click(), true)`); await until(setNow); };
  const own = async () => { await ev(`(document.getElementById('who').click(), document.querySelector('#who-info .om-who-change').click(), true)`); await until(`!!${cdlg('.om-url')}`); };
  const choice2 = async (id) => { await startPress("another open model"); await until(inDlg); await ev(`(${cdlg('[data-tab="openrouter"]')}.click(), true)`); await until(`!!${cdlg(`.om-item[data-id="${id}"]`)}`); await ev(`(${cdlg(`.om-item[data-id="${id}"]`)}.click(), true)`); if (await ev(`!!${cdlg('.om-key')}?.getClientRects().length`)) await putKey(KEY2); else { await until(`!${cdlg('.om-use')}.disabled`); await ev(`(${cdlg('.om-use')}.click(), true)`); await until(setNow); } };
  const noKey = () => ev(`(localStorage.removeItem('sb-open-model-keys-v2'), true)`), putKey = async (k) => { await ev(`(${cdlg('.om-key')}.focus(), true)`); await send("Input.insertText", { text: k }); await ev(`(${cdlg('.om-use')}.click(), true)`); await until(setNow); };
  await fresh(); await choice("tiny/agent-1b");
  await until(`!!document.querySelector('#editor textarea') || !!document.querySelector('#editor .mb-block')`);
  if (!(await ev(`!!document.querySelector('#editor textarea')`))) await press('#editor .mb-block');
  await ev(`(document.querySelector('#editor textarea').focus(), true)`); await send("Input.insertText", { text: "a note to myself" }); for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 2, windowsVirtualKeyCode: 13 });
  const noted = await soon(`/a note to myself/.test(document.getElementById('log').innerText) && !document.querySelector('#log .turn')`); await sleep(500);
  await fresh();
  ok("CP-last-note", noted && /use Think · OpenRouter again/.test(await startWords()), "a chat with only a note in it: its model wasn't used, so it isn't the one offered", [noted, await startWords()]);
  await choice("tiny/agent-1b");
  await ev(`(document.querySelector('#agent-opts .om-line').click(), true)`); await until(`!!document.querySelector('.om-set-dlg .om-zdr')`); await ev(`(() => { const b = document.querySelector('.om-set-dlg .om-zdr'); (b.matches("input") ? b : b.querySelector("input")).click(); document.querySelector('.om-set-x').click(); return true; })()`); await until(`!document.querySelector('.om-set-dlg')`);
  await say("private words", `${over} && /hello: private words/.test(${last}.innerText)`); const zdr1 = asks().provider.zdr;
  await change("deep/think"); await ev(`(${cdlg('.om-use')}.click(), true)`); await until(setNow); await sleep(500);
  await fresh();
  ok("CP-last-changed", /use Agent 1B · OpenRouter again/.test(await startWords()), "a chat changed to another model after its answer: the one that answered is offered", await startWords());
  await noKey(); await startPress("Agent 1B"); await until(inDlg); await until(`!!${cdlg('.om-item[aria-selected=true]')}`); await putKey(KEY2);
  await say("more private words", `${over} && /hello: more private words/.test(${last}.innerText)`);
  ok("CP-last-zdr", zdr1 === true && asks().model === "tiny/agent-1b" && asks().provider.zdr === true, "its key gone: the window asks for it, and zero data retention is on still", [zdr1, asks().provider]);

  // (a free one, always allowed)
  CATALOGUE.data.push({ id: "gift/one:free", name: "Gift: One (free)", context_length: 32768, pricing: { prompt: "0", completion: "0" }, supported_parameters: ["tools"], is_open_weight: true, created: 1766000002 });
  await fresh(); await startPress("another open model"); await until(inDlg); await until(`!!${cdlg('.om-item')}`); await ev(`(${cdlg('.om-free-only')}.click(), true)`); await until(`!!${cdlg('.om-item[data-id="gift/one:free"]')}`); await ev(`(${cdlg('.om-item[data-id="gift/one:free"]')}.click(), true)`); await until(`!!${cdlg('.om-train-model')}`); await ev(`(${cdlg('.om-train-model')}.click(), true)`); await until(setNow);
  await say("public words", `${over} && /hello: public words/.test(${last}.innerText)`); const free1 = asks().provider.data_collection;
  await fresh(); await startPress("One · OpenRouter"); const quiet = await soon(setNow, 3000); await say("public words too", `${over} && /hello: public words too/.test(${last}.innerText)`);
  ok("CP-last-always", quiet && free1 === "allow" && asks().model === "gift/one:free" && asks().provider.data_collection === "allow", "a free model always allowed: allowed in the new chat too, and nothing is asked", [quiet, free1, asks().provider]);

  // (one's own endpoint that had a key)
  await fresh(); await startPress("another open model"); await until(inDlg); await ev(`(${cdlg('[data-tab="endpoint"]')}.click(), true)`);
  await ev(`(() => { for (const [q, v] of [[".om-url", ${JSON.stringify(`${STUB}/api/v1`)}], [".om-model", "lab/own"]]) { const i = document.querySelector(".om-dlg " + q); i.value = v; for (const t of ["input", "change"]) i.dispatchEvent(new Event(t)); } return true; })()`); await putKey("my-endpoint-key-1");
  await say("to my own", `${over} && /hello: to my own/.test(${last}.innerText)`); const own1 = seen.at(-1).auth;
  await fresh(); await startPress("own · "); const straight = await soon(setNow, 3000); await fresh();
  await noKey(); await startPress("own · ");
  ok("CP-last-endpoint", own1 === "Bearer my-endpoint-key-1" && straight && await soon(`${cdlg('.om-model')}?.value === "lab/own" && ${cdlg('.om-url')}.value === ${JSON.stringify(`${STUB}/api/v1`)}`), "an endpoint used with a key: with it, one press; without it, the window opens at that model", [own1, straight, await ev(`document.querySelector('.om-dlg')?.innerText`)]);
  await putKey("my-endpoint-key-1"); await say("to my own again", `${over} && /hello: to my own again/.test(${last}.innerText)`);
  // (its key forgotten in the picker, and the same model confirmed: it's asked for again still)
  await own(); await noKey(); await until(`!!${cdlg('.om-url')} && !${cdlg('.om-use')}.disabled`); await ev(`(${cdlg('.om-use')}.click(), true)`); await until(setNow); await sleep(300);
  await fresh(); await startPress("own · ");
  ok("CP-last-forgotten", await soon(`${cdlg('.om-model')}?.value === "lab/own"`), "its key forgotten and the same model confirmed: the next new chat asks for the key", await ev(`document.getElementById('who').textContent`));
  await putKey("my-endpoint-key-1"); await say("to the first path", `${over} && /hello: to the first path/.test(${last}.innerText)`);
  // (the same model at another path of the same server, chosen in that chat and given nothing)
  await own(); await ev(`(() => { const i = document.querySelector(".om-dlg .om-url"); i.value = ${JSON.stringify(`${STUB}/other/v1`)}; for (const t of ["input", "change"]) i.dispatchEvent(new Event(t)); return true; })()`); await putKey("my-endpoint-key-2"); await sleep(300);
  await fresh(); await startPress("own · "); await until(setNow);
  await say("where to", `${over}`); const to = seen.findLast((x) => x.method === "POST" && /where to/.test(x.body));
  ok("CP-last-path", to?.url === "/api/v1/chat/completions" && !seen.some((x) => x.url.startsWith("/other/") && x.method === "POST"), "the same model at another path that answered nothing: the message goes to the address that answered", [to?.url, seen.filter((x) => x.url.startsWith("/other/")).length]);
  // (turns that failed: with no key, and refused)
  await fresh(); await choice2("deep/think"); await say("the one that answers", `${over} && /hello: the one that answers/.test(${last}.innerText)`);
  await change("tiny/agent-1b"); await ev(`(${cdlg('.om-use')}.click(), true)`); await until(setNow);
  await say("refused CREDIT", `${over} && !/hello/.test(${last}.innerText)`); await noKey(); await say("and with no key", `${over} && !/hello/.test(${last}.innerText)`); await sleep(300);
  await fresh();
  ok("CP-last-failed", /use Think · OpenRouter again/.test(await startWords()), "a model whose turns failed gave no answer: the one before it is offered", await startWords());
  await ev(`([...document.querySelectorAll(".om-dlg .om-foot button")].find((b) => b.textContent === "Cancel")?.click(), true)`);
  ok("CP-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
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
