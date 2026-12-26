// ci: web-runner-sync.1 order=44 runner=bun chrome
// A long turn of an open model in the page (om/pi-harness.ts, om/open-model.ts), against a stand-in for OpenRouter on this
// computer: no step limit unless one is chosen; 1,000 steps of long results, each request within what's sent at most and
// the page quick all the while; a line at each full dollar with Stop beside the last; the same calls over and over, asked
// about; a tab closed in the middle; and what the next turn knows of it.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/om/test-om-long.mjs
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../../test-port.mjs";
import { plainBox } from "../plain-box.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const KEY = "sk-or-v1-" + "fedcba9876543210".repeat(4); // (a fake one, made here)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 700) : ""}`);
};

// ---- the stand-in: `script(messages)` says what the model does: a call ([tool, args]) or its answer, and what it costs
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, http-referer, x-title", "access-control-allow-methods": "GET, POST, OPTIONS" };
const CATALOGUE = { data: [{ id: "tiny/agent-1b", name: "Tiny: Agent 1B", context_length: 131072, pricing: { prompt: "0.00000002", completion: "0.00000004" }, supported_parameters: ["tools", "stop"], is_open_weight: true, created: 1766000000 }] };
const textOf = (m) => (typeof m?.content === "string" ? m.content : (m?.content ?? []).map((c) => c.text ?? "").join(""));
let script = () => "ok", cost = 0, wait = 0, calls = 0;
const asked = []; // (each request: its size, and its messages as text; the last few only)
const stub = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    const url = req.url ?? "", json = (x, code = 200) => { res.writeHead(code, { ...CORS, "content-type": "application/json" }); res.end(JSON.stringify(x)); };
    if (req.method === "OPTIONS") { res.writeHead(204, CORS); return res.end(); }
    if (url === "/api/v1/models") return json(CATALOGUE);
    if (url === "/api/v1/key") return json({ data: { limit: 50, limit_remaining: 40, usage: 10 } });
    if (url !== "/api/v1/chat/completions" || req.method !== "POST") { res.writeHead(404, CORS); return res.end(); }
    const messages = JSON.parse(body).messages, said = JSON.stringify(messages);
    asked.push({ size: said.length, said, messages }); if (asked.length > 3) asked.at(-4).said = asked.at(-4).messages = null;
    const what = script(messages, said);
    if (wait) await sleep(wait);
    if (what.refuse) return json(what.refuse[1], what.refuse[0]);
    const c = (delta, finish_reason = null, extra = {}) => `data: ${JSON.stringify({ id: "sb", object: "chat.completion.chunk", model: "stand-in", choices: [{ index: 0, delta, finish_reason }], ...extra })}\n\n`;
    res.writeHead(200, { ...CORS, "content-type": "text/event-stream" });
    res.write(typeof what === "string" ? c({ role: "assistant", content: what }) : c({ role: "assistant", tool_calls: [{ index: 0, id: `call_${++calls}`, type: "function", function: { name: what[0], arguments: JSON.stringify(what[1]) } }] }));
    res.end(c({}, typeof what === "string" ? "stop" : "tool_calls", { usage: { prompt_tokens: Math.round(said.length / 4), completion_tokens: 20, ...(cost ? { cost } : {}) } }) + "data: [DONE]\n\n");
  });
});
await new Promise((r) => stub.listen(0, "127.0.0.1", r));
const STUB = `http://127.0.0.1:${stub.address().port}`;

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`, url = `${origin}/agents/?speed=20&chat&ui=next`;
const profile = mkdtempSync(join(tmpdir(), "sb-om-long-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--enable-precise-memory-info", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const waiting = new Map(), exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
  const seen = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } return false; };
  const until = async (expr, ms) => { if (!(await seen(expr, ms))) throw new Error("timeout: " + expr); };
  await send("Runtime.enable");
  await send("Page.enable"); await plainBox(send);
  const size = (w, h, mobile = false) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
  await size(1440, 900);
  const shot = async (name) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const load = async () => { await send("Page.navigate", { url }); await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`); await sleep(500); };
  const say = async (text) => {
    if (!(await ev(`!!document.querySelector('#editor textarea')`))) await click("#editor .mb-block");
    await until(`!!document.querySelector('#editor textarea')`);
    await ev(`document.querySelector('#editor textarea').focus()`);
    await send("Input.insertText", { text });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
  };
  const click = async (sel, held = 0) => {
    const [x, y] = await ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x + Math.min(r.width / 2, 30), r.y + r.height / 2]; })()`);
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 }); await sleep(held);
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  };
  const RUNS = `!document.querySelector('#stop').hidden`, log = () => ev(`document.getElementById("log").innerText`), last = () => ev(`[...document.querySelectorAll("#log .turn")].at(-1)?.innerText ?? ""`);
  const turn = async (text, ms = 30_000) => { await say(text); await until(RUNS); if (!(await seen(`document.querySelector('#stop').hidden`, ms))) throw new Error("still running: " + (await last()).slice(-300)); await sleep(300); };
  // (while the turn runs: none of it is waited for once it's over)
  const during = async (expr, ms) => (await seen(`(${expr}) || document.querySelector('#stop').hidden`, ms)) && await ev(expr);
  const line = () => ev(`document.querySelector("#agent-opts .om-line")?.innerText ?? ""`);
  const steps = async (v) => { await ev(`(document.querySelector("#agent-opts .om-line").click(), [...document.querySelectorAll(".om-menu button")].find((b) => b.textContent === "Model settings…").click(), true)`); await until(`!!document.querySelector("dialog.om-set-dlg .om-steps")`); const was = await ev(`document.querySelector("dialog.om-set-dlg .om-steps").value`); await ev(`(() => { const s = document.querySelector("dialog.om-set-dlg .om-steps"); s.value = ${JSON.stringify(String(v))}; s.onchange(); document.querySelector("dialog.om-set-dlg").close(); return true; })()`); return was; };

  await send("Page.navigate", { url }); await until(`location.origin === ${JSON.stringify(origin)} && document.readyState === 'complete'`);
  await ev(`(localStorage.clear(), localStorage.setItem('sb-open-model-hf', ${JSON.stringify(STUB)}), localStorage.setItem('sb-open-model-openrouter', ${JSON.stringify(`${STUB}/api/v1`)}), localStorage.setItem('sb-open-model-keys-v1', JSON.stringify({ openrouter: ${JSON.stringify(KEY)} })), true)`);
  await load();
  await ev(`(document.getElementById('who').click(), document.querySelector('#who-info .om-who-use').click(), true)`);
  await until(`!!document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]')`); await ev(`(document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]').click(), true)`);
  await until(`!document.querySelector('.om-dlg .om-use').disabled`); await ev(`(document.querySelector('.om-dlg .om-use').click(), true)`); await until(`!document.querySelector('.om-dlg') && !!document.querySelector("#agent-opts .om-line")`);
  ok("OL-default", /∞ steps/.test(await line()), "a chat that chose no limit has none", await line());

  // ---- the files the long turn reads: written by the model, a step each
  const FILES = 7, file = (i) => `browser:/long${i}.txt`; let i = 0;
  script = () => (i < FILES ? ["write", { path: file(i), content: `part ${i++}\n${`${"lorem ipsum ".repeat(10)}\n`.repeat(70)}` }] : "Written.");
  await turn("write the parts");

  // ---- 1,000 steps: until it answers; what it's sent within bounds; the page quick; a line at each dollar
  let left = 1000, big = 0, same = 0, before = "", lacks = 0; cost = 0.0032; asked.length = 0;
  script = (_m, said) => { big = Math.max(big, said.length); if (!said.includes("read all of it")) lacks++; if (before.length > 60_000 && said.startsWith(before.slice(0, 60_000))) same++; before = said; return left-- > 0 ? ["read", { path: file(left % FILES) }] : "All read."; };
  await ev(`(window.gaps = [], window.watchOn = true, (() => { let t = performance.now(); const f = () => { const n = performance.now(); if (n - t > 100) window.gaps.push(Math.round(n - t)); t = n; if (window.watchOn) requestAnimationFrame(f); }; requestAnimationFrame(f); })(), true)`);
  const heap = () => ev(`(globalThis.gc?.(), Math.round(performance.memory.usedJSHeapSize / 1e6))`), h0 = await heap(), t0 = Date.now();
  await say("read all of it"); await until(RUNS);
  const soon = await during(`/\\$0\\.\\d\\d so far/.test(document.querySelector("#log .status.working")?.innerText ?? "")`, 60_000);
  const one = await during(`/This turn has cost \\$1 so far\\./.test(document.getElementById("log").innerText)`, 120_000), oneStop = await ev(`document.querySelectorAll("#log [data-stop-turn]").length`), soFar = await ev(`/\\$1\\.\\d\\d so far/.test(document.querySelector("#log .status.working")?.innerText ?? "")`);
  await shot("page-dollar");
  const two = await during(`/This turn has cost \\$2 so far\\./.test(document.getElementById("log").innerText)`, 120_000), stops = await ev(`[...document.querySelectorAll("#log .spent")].map((d) => d.innerText.replace(/\\s+/g, " ").trim()).join("|")`);
  const done = await during(`/All read\\./.test(document.getElementById("log").innerText)`, 300_000), took = Date.now() - t0;
  const gaps = await ev(`(window.watchOn = false, window.gaps.sort((a, b) => b - a))`), h1 = await heap();
  console.log(`     (${took} ms, the page's longest stops ${gaps.slice(0, 5).join(", ")} ms, ${gaps.length} over 100 ms, its memory ${h0} to ${h1} MB, at most ${big} characters sent)`);
  ok("OL-1000", asked.length === 1001 && done, "1,000 steps in one turn, to its answer", { n: asked.length, end: (await last()).slice(-200) });
  ok("OL-so-far", soon, "what it has cost so far, where it says Working");
  ok("OL-sent", big < 280_000 && !lacks && same > 850, "each request within what's sent at most, with what was asked, and mostly the same start as the one before", { big, lacks, same });
  ok("OL-quick", gaps.length === 0 || (gaps[0] < 1500 && gaps.reduce((a, b) => a + b, 0) < took / 3), "with no long stop on the page", { gaps: gaps.slice(0, 8), n: gaps.length, all: gaps.reduce((a, b) => a + b, 0), took });
  ok("OL-dollars", one && two && oneStop === 1 && soFar && stops === "This turn has cost $2 so far. Stop", "a line at each full dollar, Stop beside the last one, and what it has cost so far where it says Working", { one, two, oneStop, soFar, stops });
  const lines = (await last()).match(/This turn has cost \$\d+ so far\./g) ?? [];
  ok("OL-dollars-after", lines.length === 3 && (await ev(`document.querySelectorAll("#log [data-stop-turn]").length`)) === 0 && /All read\.\s/.test((await last()).split("$3 so far.").at(-1)), "over: the lines stay, no Stop, and none comes after its answer", lines);
  // (the next turn: it knows that it did more, and has the latest)
  cost = 0; script = () => "Going on."; await turn("go on");
  ok("OL-after", /\[Earlier steps of this work were left out here, to make room\./.test(asked.at(-1).said) && asked.at(-1).said.includes("read all of it") && /lorem ipsum/.test(asked.at(-1).said) && asked.at(-1).size < 160_000, "the next turn: its latest steps, and that earlier ones were left out", asked.at(-1).size);

  // ---- a file read in a turn that ended at its limit is known in the next one
  ok("OL-choose", (await steps(12)) === "0" && /12 steps/.test(await line()), "a limit chosen", await line());
  let at = 0; script = () => (at++ ? ["read", { path: file(at % FILES) }] : ["write", { path: "browser:/RULES.md", content: "x" }]); await turn("start");
  at = 0; script = () => ["read", { path: at++ ? file(at % FILES) : "browser:/RULES.md" }]; await turn("follow the rules");
  script = () => "Going on."; await turn("go on");
  const tools = asked.at(-1).messages.filter((m) => m.role === "tool");
  ok("OL-known", /RULES\.md/.test(asked.at(-1).said) && tools.slice(-12).filter((m) => textOf(m).split("lorem ipsum").length > 400).length === 11 && !/cut here, to make room/.test(JSON.stringify(asked.at(-1).messages.slice(-26))), "\"go on\" after a limit: all it read there", tools.slice(-12).map((m) => textOf(m).length));
  await steps(0);

  // ---- Stop beside the dollar, pressed while more comes
  cost = 1; wait = 100; at = 0; script = () => { if (at) cost = 0.0001; return ["read", { path: file(at++ % FILES) }]; };
  await say("spend"); await until(`!!document.querySelector("#log [data-stop-turn]")`); await ev(`(document.querySelector("#log [data-stop-turn]").scrollIntoView({ block: "center" }), true)`); await click("#log [data-stop-turn]", 200);
  ok("OL-stop", await seen(`document.querySelector('#stop').hidden && /Interrupted/.test([...document.querySelectorAll("#log .turn")].at(-1).innerText)`, 4000), "Stop there ends the turn, also held a moment while steps come", (await last()).slice(-200));
  if (await ev(RUNS)) { await click("#stop"); await until(`document.querySelector('#stop').hidden`); }
  cost = 1; at = 0; await say("spend more"); await until(`!!document.querySelector("#log [data-stop-turn]")`); await ev(`(document.querySelector("#log [data-stop-turn]").focus(), true)`); const a0 = at; while (at < a0 + 4) await sleep(50);
  const kept = await ev(`document.activeElement?.matches("[data-stop-turn]")`); for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
  ok("OL-stop-key", kept && await seen(`document.querySelector('#stop').hidden`, 4000), "by keyboard: the focus stays on it while steps come, and Enter stops the turn", { kept });
  if (await ev(RUNS)) { await click("#stop"); await until(`document.querySelector('#stop').hidden`); }
  cost = 0; wait = 0;

  // ---- a model with less room says so; the key's limit ends a long turn
  let refused = 0, went = 0; left = 60;
  script = (_m, said) => (said.length > 90_000 ? (refused++, { refuse: [400, { error: { message: "This endpoint's maximum context length is 32768 tokens. However, you requested about 60000 tokens." } }] }) : (went++, left-- > 0 ? ["read", { path: file(left % FILES) }] : "Read with less."));
  await turn("with less room", 60_000);
  ok("OL-less", refused > 0 && refused < 6 && went === 61 && /Read with less\./.test(await last()), "a model with less room is sent less, and goes on", { refused, went, end: (await last()).slice(-200) });
  left = 40; at = 0; script = () => (left-- > 0 ? ["read", { path: file(at++ % FILES) }] : { refuse: [402, { error: { message: "This key's credit limit was reached", metadata: { limit_source: "openrouter_key_limit" } } }] });
  await turn("until the key's limit"); ok("OL-key", /credit limit/i.test(await last()) && at === 40, "the key's limit ends it, and it's said", { at, end: (await last()).slice(-200) });

  // ---- the same two calls over and over: asked; Continue goes on, Stop ends it. Results that change aren't circles
  at = 0; script = () => ["read", { path: file(at++ % 2) }]; const CARD = `[...document.querySelectorAll("#log .attention.open")].at(-1)`;
  await say("look around"); const card = await seen(`!!${CARD}`, 20_000), cardWords = await ev(`${CARD}?.innerText ?? ""`), n0 = at;
  await shot("page-circle");
  ok("OL-circle", card && n0 === 21 && /in circles/.test(cardWords) && /the same 2 calls over and over \(read\)/.test(cardWords) && /Continue/.test(cardWords) && /Stop/.test(cardWords), "the same two calls ten times over: it's asked whether to go on", { n0, cardWords });
  if (card) await ev(`(${CARD}.querySelector('[data-approve="1"]').click(), true)`); await sleep(300);
  const again = await seen(`!!${CARD}`, 20_000), n1 = at; if (again) await ev(`(${CARD}.querySelector('[data-approve="0"]').click(), true)`);
  ok("OL-circle-on", again && n1 === n0 + 20 && await seen(`document.querySelector('#stop').hidden && /Stopped: the agent kept repeating read\\./.test([...document.querySelectorAll("#log .turn")].at(-1).innerText)`, 5000), "Continue: counted afresh, asked again; Stop: it ends there", { n0, n1, end: (await last()).slice(-300) });
  if (await ev(RUNS)) { await click("#stop"); await until(`document.querySelector('#stop').hidden`); }
  at = 0; script = () => (at++ < 60 ? (at % 2 ? ["write", { path: "browser:/count.txt", content: `${at}` }] : ["read", { path: "browser:/count.txt" }]) : "Counted.");
  await say("count"); const free = await seen(`document.querySelector('#stop').hidden && /Counted\\./.test([...document.querySelectorAll("#log .turn")].at(-1).innerText)`, 30_000);
  ok("OL-changing", free, "calls whose results change aren't asked about", (await last()).slice(-300));
  if (await ev(RUNS)) { await click("#stop"); await until(`document.querySelector('#stop').hidden`); }

  // ---- the tab closed in the middle of a long turn: what was done is there, the turn is over, and the chat goes on
  at = 0; wait = 20; script = () => ["read", { path: file(at++ % FILES) }];
  await say("read on and on"); await until(`/1\\d\\d steps/.test([...document.querySelectorAll("#log .turn")].at(-1).innerText)`, 60_000);
  const n2 = at; await load(); await sleep(500); const n3 = at; await sleep(600);
  const shut = await last();
  ok("OL-closed", n2 > 90 && /\b\d{2,3} steps/.test(shut) && /Interrupted/.test(shut) && (await ev(`document.querySelector('#stop').hidden`)) && at === n3, "a tab closed in a long turn: its steps are kept, it's said to be interrupted, and nothing more is asked of the model", { n2, n3, at, shut: shut.slice(-200) });
  wait = 0; script = () => "Here again."; await turn("still there?");
  ok("OL-closed-on", /Here again\./.test(await last()), "…and the chat goes on");
  ok("OL-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  console.log(fails ? `${fails} of ${checks} FAILED` : `${checks}/${checks} passed, all passed`);
  code = fails ? 1 : 0;
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  stub.close();
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
process.exit(code);
