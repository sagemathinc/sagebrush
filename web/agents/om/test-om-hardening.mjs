// ci: web-runner-sync.1 order=42 runner=bun chrome
// The next UI's open models in the Agents page, against a stand-in for OpenRouter (and for an endpoint of one's own)
// on this computer: no real key, no network. A provider's error is shown and kept without any key in it; a key stays
// with the endpoint it was typed or kept for, and as the person said to keep it; the picker gives the model on the tab
// shown when Use is pressed; a filter that hides the chosen model unchooses it; a model id typed by hand has unknown
// prices and the default privacy; a click held on the settings line or on Stop while the answer streams still works.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/om/test-om-hardening.mjs
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../../test-port.mjs";
import { plainBox } from "../plain-box.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const STORE = "sagebrush-agents-preview-v1";
// (fake keys only: strings made here, never a real one)
const KEY = "sk-or-v1-" + "fedcba9876543210".repeat(4);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : ""}`);
};

// ---- the stand-in: OpenRouter's API at /api/v1, and an endpoint of one's own at /own/v1 (both CORS)
const seen = [];
let catDelay = 0;
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, http-referer, x-title", "access-control-allow-methods": "GET, POST, OPTIONS" };
const CATALOGUE = { data: [
  { id: "tiny/agent-1b", name: "Tiny: Agent 1B", context_length: 32768, pricing: { prompt: "0.00000002", completion: "0.00000004" }, supported_parameters: ["tools", "stop"], is_open_weight: true, created: 1766000000 },
  { id: "tiny/agent-1b:free", name: "Tiny: Agent 1B (free)", context_length: 32768, pricing: { prompt: "0", completion: "0" }, supported_parameters: ["tools", "stop"], is_open_weight: true, hugging_face_id: "tiny/agent-1b", created: 1766000000 },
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
    if (url === "/api/v1/models") { if (catDelay) await sleep(catDelay); res.writeHead(200, { ...CORS, "content-type": "application/json" }); return res.end(JSON.stringify(CATALOGUE)); }
    // (Hugging Face's model card, for a licence: answered after a while)
    if (url === "/api/models/tiny/agent-1b") { await sleep(600); res.writeHead(200, { ...CORS, "content-type": "application/json" }); return res.end(JSON.stringify({ cardData: { license: "apache-2.0" } })); }
    if (url === "/api/v1/key") { res.writeHead(200, { ...CORS, "content-type": "application/json" }); return res.end(JSON.stringify({ data: { limit: 2, limit_remaining: 1.5, usage: 0.5 } })); }
    if (!/^\/(api|own)\/v1\/chat\/completions$/.test(url) || req.method !== "POST") { res.writeHead(404, CORS); return res.end(); }
    const j = JSON.parse(body || "{}");
    const last = (j.messages ?? []).filter((m) => m.role === "user").map((m) => (typeof m.content === "string" ? m.content : (m.content ?? []).map((c) => c.text ?? "").join(""))).at(-1)?.replace(/\n\n\[Sagebrush: [\s\S]*\]$/, "").split("\n").at(-1) ?? "";
    // (a provider whose error repeats the request's key back, as some proxies do)
    if (/ECHO/.test(last)) {
      const auth = req.headers.authorization ?? "";
      res.writeHead(400, { ...CORS, "content-type": "application/json" });
      return res.end(JSON.stringify({ error: { code: 400, message: `invalid request (headers: Authorization: ${auth}; key ${auth.replace(/^Bearer /, "")})` } }));
    }
    res.writeHead(200, { ...CORS, "content-type": "text/event-stream" });
    // (an answer streamed in small pieces, one every 30 ms, for a few seconds)
    if (/WANDER/.test(last)) {
      res.write(chunk({ role: "assistant", tool_calls: [{ index: 0, id: `w${seen.length}`, type: "function", function: { name: "ls", arguments: JSON.stringify({ path: `browser:/none${seen.length}` }) } }] }));
      res.write(`data: ${JSON.stringify({ id: "sb", object: "chat.completion.chunk", model: "stand-in", choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] })}\n\n`);
      return res.end("data: [DONE]\n\n");
    }
    if (/STREAM/.test(last)) {
      res.write(chunk({ role: "assistant", content: "streaming" }));
      for (let i = 0; i < 200 && !res.writableEnded && !res.destroyed; i++) { await sleep(30); res.write(chunk({ content: ` w${i}` })); }
    } else res.write(chunk({ role: "assistant", content: `hello: ${last.slice(0, 40)}` }));
    if (res.destroyed) return;
    res.write(`data: ${JSON.stringify({ id: "sb", object: "chat.completion.chunk", model: "stand-in", choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 50, completion_tokens: 7, cost: 0.0001 } })}\n\n`);
    res.end("data: [DONE]\n\n");
  });
});
await new Promise((r) => stub.listen(0, "127.0.0.1", r));
const STUB = `http://127.0.0.1:${stub.address().port}`;

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-om-hard-"));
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
  const say = async (text, wait) => {
    if (!(await ev(`!!document.querySelector('#editor textarea')`))) {
      const [x, y] = await ev(`(() => { const r = document.querySelector('#editor .mb-block').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    }
    await until(`!!document.querySelector('#editor textarea')`);
    await ev(`document.querySelector('#editor textarea').focus()`);
    await send("Input.insertText", { text });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
    if (wait) await until(wait, 30000).catch(async (e) => { console.log("log was:", (await ev(`document.getElementById('log').innerText`)).slice(-400)); throw e; });
    await sleep(500);
  };
  /** A click held down `ms` on the element `sel` (as a person's click is: a press, a pause, a release). */
  const hold = async (sel, ms) => {
    const [x, y] = await ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x + Math.min(r.width / 2, 30), r.y + r.height / 2]; })()`);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await sleep(ms);
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  };
  const store = () => ev(`localStorage.getItem(${JSON.stringify(STORE)}) ?? ''`);
  const SETUP = `localStorage.setItem('sb-open-model-hf', ${JSON.stringify(STUB)}); localStorage.setItem('sb-open-model-openrouter', ${JSON.stringify(`${STUB}/api/v1`)}); localStorage.setItem('sb-open-model-keys-v1', JSON.stringify({ openrouter: ${JSON.stringify(KEY)} }));`;
  // (in the page: the picker, a field set as typing sets it, and the dialog's parts)
  const PRE = `const { pickOpenModel, openModels } = await import('/agents/open-models.js');
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const $d = (s) => document.querySelector('.om-dlg ' + s);
    const set = (el, v) => { el.value = v; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); };
    const keys = () => localStorage.getItem('sb-open-model-keys-v1') ?? '';`;

  // ---- 1: a provider's error that repeats the key: shown and kept without it
  await open("&ui=next", SETUP);
  await ev(`(document.getElementById('who').click(), document.querySelector('#who-info .om-who-use').click(), true)`);
  await until(`!!document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]')`);
  await ev(`(document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]').click(), true)`);
  await until(`!document.querySelector('.om-dlg .om-use').disabled`);
  await ev(`(document.querySelector('.om-dlg .om-use').click(), true)`);
  await until(`!document.querySelector('.om-dlg') && /Agent 1B · OpenRouter/.test(document.getElementById('who').textContent)`);
  await say("ECHO this", `document.querySelector('#stop').hidden && /HTTP 400/.test(document.getElementById('log').innerText)`);
  const tail = KEY.slice(-24);
  const page1 = await ev(`document.documentElement.outerHTML`), st1 = await store();
  ok("H1-key-scrubbed", !page1.includes(tail) && !st1.includes(tail), "a provider's error repeating the key: the key is in neither the page nor the kept chat", { inPage: page1.includes(tail), inStore: st1.includes(tail) });
  ok("H1-error-said", /invalid request/.test(await ev(`document.getElementById('log').innerText`)), "…and the error itself is still said");

  // ---- 10: a click held on the settings line, or on Stop, while the answer streams
  await say("STREAM please", `/streaming w0 w1 w2 w3/.test(document.getElementById("log").innerText)`);
  await hold("#agent-opts .om-line", 135);
  let opened = true;
  try { await until(`!!document.querySelector('.om-menu')`, 1500); } catch { opened = false; }
  ok("H10-line-click", opened, "a click held on the settings line while the answer streams opens its menu");
  await ev(`(document.querySelector('.om-menu')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), true)`);
  await sleep(200);
  const streaming = await ev(`!document.querySelector('#stop').hidden`);
  await hold("#stop", 135);
  let stopped = true;
  try { await until(`document.querySelector('#stop').hidden`, 2000); } catch { stopped = false; }
  ok("H10-stop-click", streaming && stopped, "a click held on Stop while the answer streams stops it", { streaming });

  // ---- the settings closed: the keyboard is on their line again, but never taken from the message box pressed just after
  const onAt = () => ev(`(() => { const e = document.activeElement; return e?.closest("#editor") ? "box" : e?.closest(".om-line") ? "line" : e?.tagName; })()`);
  const settingsOn = async () => { await ev(`(() => { const l = document.querySelector("#agent-opts .om-line"); l.focus(); l.click(); document.querySelector('.om-menu [role=group]:last-of-type button').click(); return true; })()`); await until(`!!document.querySelector("dialog.om-set-dlg[open]")`); };
  await settingsOn(); await ev(`(document.querySelector("dialog.om-set-dlg .om-set-x").click(), true)`); await sleep(200);
  const onLine = await onAt();
  // (pressed in the same moment: the browser says that a dialog closed only after it did)
  await settingsOn();
  await ev(`(() => { document.querySelector("dialog.om-set-dlg .om-set-x").click(); const box = document.querySelector("#editor textarea, #editor .mb-block"); if (box.matches("textarea")) box.focus(); else for (const t of ["mousedown", "mouseup", "click"]) box.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, detail: 1 })); return true; })()`);
  const pressed = await onAt(); await sleep(300);
  ok("H-closed-focus", onLine === "line" && pressed === "box" && (await onAt()) === "box", "Model settings closed: the keyboard is on their line again, or stays in the message box pressed meanwhile", [onLine, pressed, await onAt()]);

  // ---- 5 (in the page too): zero retention kept when the same model is chosen again
  await ev(`(document.querySelector('#agent-opts .om-line').click(), document.querySelector('.om-menu [role=group]:last-of-type button').click(), true)`);
  await until(`!!document.querySelector('dialog.om-set-dlg .om-zdr')`);
  await ev(`(document.querySelector('dialog.om-set-dlg .om-zdr').click(), document.querySelector('dialog.om-set-dlg').close(), true)`);
  await sleep(400);
  await ev(`(document.getElementById('who').click(), document.querySelector('#who-info .om-who-change').click(), true)`);
  await until(`!!document.querySelector('.om-dlg .om-key-replace')`);
  await ev(`(() => { document.querySelector('.om-dlg .om-key-replace').click(); const k = document.querySelector('.om-dlg .om-key'); k.value = ${JSON.stringify(KEY)}; k.dispatchEvent(new Event('input')); return true; })()`);
  await until(`!!document.querySelector('.om-dlg .om-item[aria-selected=true]') && !document.querySelector('.om-dlg .om-use').disabled`);
  await ev(`(document.querySelector('.om-dlg .om-use').click(), true)`);
  await until(`!document.querySelector('.om-dlg')`);
  const before5 = seen.length;
  await say("after the change", `/hello: after the change/.test(document.getElementById('log').innerText) && document.querySelector('#stop').hidden`);
  const c5 = seen.slice(before5).find((s) => s.method === "POST" && /chat\/completions$/.test(s.url));
  ok("H5-zdr-kept", !!c5 && /"zdr":true/.test(c5.body), "zero retention, then a new key and the same model chosen: the next request still asks for zero retention", c5?.body.slice(0, 300));

  // ---- the line's menu: another model in the middle of the chat, and back; and the limit's link to its settings
  const menuOf = () => ev(`(() => { document.querySelector("#agent-opts .om-line").click(); const m = document.querySelector(".om-menu"); return [...m.querySelectorAll("button")].map((b) => (b.getAttribute("aria-checked") === "true" ? "* " : "") + b.textContent); })()`), choose = (t) => ev(`([...document.querySelectorAll(".om-menu button")].find((b) => b.textContent === ${JSON.stringify(t)}).click(), true)`);
  const m1 = await menuOf(); await choose("Add another model…");
  await until(`!!document.querySelector('.om-dlg .om-item[data-id="open/coder-7b"]')`);
  await ev(`(document.querySelector('.om-dlg .om-item[data-id="open/coder-7b"]').click(), true)`); await until(`!document.querySelector('.om-dlg .om-use').disabled`); await ev(`(document.querySelector('.om-dlg .om-use').click(), true)`);
  await until(`!document.querySelector('.om-dlg') && /^Coder 7B/.test(document.querySelector("#agent-opts .om-line").innerText)`);
  const m2 = await menuOf(); await choose("Agent 1B · OpenRouter"); await until(`/^Agent 1B/.test(document.querySelector("#agent-opts .om-line").innerText)`);
  const beforeM = seen.length; await say("back again", `/hello: back again/.test(document.getElementById('log').innerText) && document.querySelector('#stop').hidden`);
  const cm = seen.slice(beforeM).find((s) => /chat\/completions$/.test(s.url) && s.method === "POST");
  ok("OM-menu", m1.join() === "* Agent 1B · OpenRouter,Add another model…,Model settings…" && m2.length === 4 && m2.includes("* Coder 7B · OpenRouter") && m2.includes("Agent 1B · OpenRouter"), "the line's menu: this browser's open models, one more, and Model settings…", [m1, m2]);
  ok("OM-menu-talk", /"model":"tiny\/agent-1b"/.test(cm?.body ?? "") && /after the change/.test(cm?.body ?? "") && /"zdr":true/.test(cm.body), "one chosen there answers next, with the talk so far, and the chat's privacy as it was", cm?.body.slice(-400));
  await ev(`(() => { document.querySelector(".thread.on").closest(".trow").querySelector(".thread-more").click(); [...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Agent and model…").click(); return true; })()`);
  await until(`!!document.querySelector("dialog.om-set-dlg .om-steps")`);
  const steps = await ev(`(() => { const s = document.querySelector("dialog.om-set-dlg .om-steps"), was = [s.value, [...s.options].map((o) => o.textContent).join()]; s.value = "12"; s.onchange(); document.querySelector("dialog.om-set-dlg").close(); return was; })()`);
  ok("OM-steps", steps[0] === "50" && steps[1] === "12,24,50,100,200,500,Unlimited", "the chat's ⋯, Agent and model…: the same window, with Max steps", steps);
  await say("WANDER", `!!document.querySelector("#log .settings-link") && document.querySelector('#stop').hidden`);
  await ev(`(document.querySelector("#log .settings-link").click(), true)`);
  ok("OM-limit", /Stopped after 12 steps\. Say "go on" to let it continue, or raise the limit in Model settings\./.test(await ev(`document.getElementById("log").innerText`)) && await until(`document.activeElement?.matches("dialog.om-set-dlg[open] .om-steps")`, 3000).catch(() => false), "at the limit: what to do, and its link opens the settings at Max steps");
  await ev(`(document.querySelector("dialog.om-set-dlg")?.close(), true)`); await sleep(300);

  // ---- 10 (the header): its popover opened, and Stop using it, each by a click held while the answer streams
  await say("STREAM again", `/streaming w0 w1 w2 w3/.test(document.getElementById("log").innerText.split("STREAM again").at(-1))`);
  await hold("#who", 135);
  let popped = true;
  try { await until(`!document.getElementById('who-info').hidden && !!document.querySelector('#who-info .om-who-stop')`, 1500); } catch { popped = false; }
  if (!popped) await ev(`(document.getElementById('who').click(), true)`);
  await until(`!document.getElementById('who-info').hidden && !!document.querySelector('#who-info .om-who-stop')`, 3000);
  await hold("#who-info .om-who-stop", 135);
  let released = true;
  try { await until(`document.querySelector('#stop').hidden && !/Agent 1B/.test(document.getElementById('who').textContent)`, 2000); } catch { released = false; }
  ok("H10-header-clicks", popped && released, "the header's popover, and its Stop using it, each opened or done by a click held while the answer streams", { popped, released });

  // ---- 4: "Your endpoint" chosen before the reloaded catalogue lands: Use gives the endpoint shown
  await open("&ui=next", SETUP);
  catDelay = 1500;
  const r4 = await ev(`(async () => { ${PRE}
    const p = pickOpenModel({ provider: 'openrouter', model: 'tiny/agent-1b', name: 'Agent 1B' });
    await wait(100);
    $d('.om-tabs [data-tab=endpoint]').click();
    set($d('.om-url'), 'http://127.0.0.1:9/v1'); set($d('.om-model'), 'local-m');
    await wait(2200);
    const tab = $d('.om-tabs [aria-selected=true]')?.dataset.tab;
    $d('.om-use').click();
    const m = await Promise.race([p, wait(500).then(() => 'open')]);
    if (m === 'open') $d('button:not(.om-use)')?.click();
    return { tab, m };
  })()`);
  catDelay = 0;
  ok("H4-destination", r4.tab === "endpoint" && r4.m?.provider === "endpoint" && r4.m?.model === "local-m", "Your endpoint chosen while OpenRouter's list loads: Use gives the endpoint shown, never the earlier OpenRouter model", r4);

  // ---- 11: a paid model chosen, then Free only: it's no longer chosen
  const r11 = await ev(`(async () => { ${PRE}
    localStorage.setItem('sb-open-model-last-tab', 'openrouter');
    const p = pickOpenModel(null);
    for (let i = 0; i < 100 && !$d('.om-item[data-id="open/coder-7b"]'); i++) await wait(50);
    $d('.om-item[data-id="open/coder-7b"]').click();
    const before = !$d('.om-use').disabled;
    $d('.om-free-only').click();
    const after = { use: !$d('.om-use').disabled, chosen: $d('.om-chosen').textContent, shown: !!$d('.om-item[data-id="open/coder-7b"]') };
    $d('.om-use').click();
    const m = await Promise.race([p, wait(300).then(() => 'open')]);
    if (m === 'open') [...document.querySelectorAll('.om-dlg .om-foot button')].find((b) => b.textContent === 'Cancel')?.click();
    return { before, after, m };
  })()`);
  ok("H11-free-only", r11.before && !r11.after.use && !r11.after.chosen && !r11.after.shown && r11.m === "open", "a paid model chosen, then Free only: unchosen, Use off, nothing given", r11);

  // ---- 12: a model id typed by hand, not in the list: unknown prices, the default privacy
  const r12 = await ev(`(async () => { ${PRE}
    localStorage.setItem('sb-open-model-last-tab', 'openrouter');
    const p = pickOpenModel(null);
    for (let i = 0; i < 100 && !$d('.om-item'); i++) await wait(50);
    const q = $d('input[aria-label="Filter models"]');
    q.value = 'unknown/model-x';
    q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await wait(50);
    const asked = !!$d('.om-train'), use = !$d('.om-use').disabled;
    // (a question asked is answered Allow; else Use)
    if (asked) $d('.om-train-chat').click(); else if (use) $d('.om-use').click();
    const m = await Promise.race([p, wait(300).then(() => 'open')]);
    if (m === 'open') [...document.querySelectorAll('.om-dlg .om-foot button')].find((b) => b.textContent === 'Cancel')?.click();
    return { asked, use, m };
  })()`);
  ok("H12-unknown-price", !r12.asked && r12.use && r12.m?.model === "unknown/model-x" && !r12.m.allowCollection && !r12.m.free, "a model id typed by hand: not called free, no training asked or allowed", r12);

  // ---- 2: a key typed for endpoint A, then the URL changed to B: the field cleared; nothing kept or sent for B
  const B = `${STUB}/own/v1`;
  const r2 = await ev(`(async () => { ${PRE}
    localStorage.setItem('sb-open-model-last-tab', 'endpoint');
    const p = pickOpenModel(null);
    await wait(200);
    set($d('.om-url'), 'http://10.0.0.1/v1');
    set($d('.om-key'), 'sk-fake-typed-for-A-000111222333');
    set($d('.om-url'), ${JSON.stringify(B)});
    set($d('.om-model'), 'm-b');
    const field = $d('.om-key').value;
    $d('.om-use').click();
    const m = await p;
    // (a turn on B, as the chat would run it)
    const t = { id: 'h2', title: 'x', entries: [], artifacts: [], applied_seq: 0, openModel: m };
    const om = openModels({ thread: (id) => (id === 'h2' ? t : undefined), save() {} });
    const evs = []; await om.turn('hi', (d) => evs.push(d), 'h2').done;
    return { field, m, keys: keys() };
  })()`);
  const toB = seen.filter((s) => s.url === "/own/v1/chat/completions" && s.method === "POST");
  ok("H2-key-endpoint", r2.field === "" && !r2.keys.includes("sk-fake-typed-for-A") && toB.length >= 1 && toB.every((s) => !s.auth.includes("sk-fake-typed-for-A")), "a key typed for one endpoint, then another URL: the field cleared, the key neither kept for nor sent to the other", { field: r2.field, keys: r2.keys, auth: toB.map((s) => s.auth) });

  // ---- 3: Remember as the person left it for that endpoint; a URL cleared and typed again keeps its kept key
  const r3 = await ev(`(async () => { ${PRE}
    localStorage.setItem('sb-open-model-last-tab', 'endpoint');
    let p = pickOpenModel(null);
    await wait(200);
    set($d('.om-url'), 'http://10.0.0.2/v1'); set($d('.om-model'), 'm2');
    set($d('.om-key'), 'sk-fake-tab-only-444555666777');
    const rem = $d('.om-key-row input[type=checkbox]'); if (rem.checked) rem.click();
    $d('.om-use').click(); await p;
    const afterFirst = keys();
    p = pickOpenModel(null);
    await wait(200);
    set($d('.om-url'), 'http://10.0.0.2/v1'); set($d('.om-model'), 'm2');
    const remAgain = $d('.om-key-row input[type=checkbox]').checked;
    $d('.om-use').click(); await p;
    return { afterFirst, remAgain, keys: keys() };
  })()`);
  ok("H3-remember", !r3.afterFirst.includes("sk-fake-tab-only") && !r3.keys.includes("sk-fake-tab-only"), "a key kept for this tab only, its endpoint chosen again: still not written to the browser's storage", r3);
  const r3b = await ev(`(async () => { ${PRE}
    localStorage.setItem('sb-open-model-keys-v1', JSON.stringify({ 'http://10.0.0.3/v1': 'sk-fake-saved-C-888999000111', 'http://10.0.0.4/v1': 'sk-fake-saved-D-222333444555' }));
    localStorage.setItem('sb-open-model-last-tab', 'endpoint');
    const p = pickOpenModel({ provider: 'endpoint', base: 'http://10.0.0.3/v1', model: 'm3', name: 'm3' });
    await wait(200);
    set($d('.om-url'), ''); set($d('.om-url'), 'http://10.0.0.3/v1');
    const savedLine = !!$d('.om-key-saved') && !$d('.om-key-saved').hidden;
    $d('.om-use').click(); await p;
    return { savedLine, keys: keys() };
  })()`);
  ok("H3-retyped-url", r3b.keys.includes("sk-fake-saved-C") && r3b.keys.includes("sk-fake-saved-D"), "an endpoint's URL cleared and typed again: its kept key stays, and no other endpoint's is touched", r3b);

  // ---- a key under 8 characters: refused, said plainly, never kept
  const r1s = await ev(`(async () => { ${PRE}
    localStorage.setItem('sb-open-model-last-tab', 'endpoint');
    const p = pickOpenModel(null);
    await wait(200);
    set($d('.om-url'), 'http://10.0.0.5/v1'); set($d('.om-model'), 'm5');
    set($d('.om-key'), 'k3y9Z');
    $d('.om-use').click();
    const m = await Promise.race([p, wait(300).then(() => 'open')]);
    const said = $d('.om-key-bad')?.textContent ?? '';
    if (m === 'open') [...document.querySelectorAll('.om-dlg .om-foot button')].find((b) => b.textContent === 'Cancel')?.click();
    return { m, said, keys: keys() };
  })()`);
  ok("H1-short-key", r1s.m === "open" && /not a key/i.test(r1s.said) && !r1s.keys.includes("k3y9Z"), "a key under 8 characters: refused with a plain word, never kept", r1s);

  // ---- a short placeholder key for an endpoint on this computer: taken, for this tab only (never remembered)
  const r1l = await ev(`(async () => { ${PRE}
    localStorage.setItem('sb-open-model-last-tab', 'endpoint');
    const p = pickOpenModel(null);
    await wait(200);
    set($d('.om-url'), 'http://127.0.0.1:11434/v1'); set($d('.om-model'), 'qwen3:8b');
    set($d('.om-key'), 'ollama');
    const rem = $d('.om-key-row input[type=checkbox]'); if (!rem.checked) rem.click();
    $d('.om-use').click();
    const m = await Promise.race([p, wait(300).then(() => 'open')]);
    if (m === 'open') [...document.querySelectorAll('.om-dlg .om-foot button')].find((b) => b.textContent === 'Cancel')?.click();
    return { m, keys: keys() };
  })()`);
  ok("H1-short-key-local", r1l.m?.provider === "endpoint" && !r1l.keys.includes("ollama"), "a short key for an endpoint on this computer: taken, and never written to the browser's storage, even with Remember", r1l);

  // ---- 15: Clear opened for endpoint A, the URL changed to B, then Forget it: A forgotten, B kept
  const r15 = await ev(`(async () => { ${PRE}
    localStorage.setItem('sb-open-model-keys-v1', JSON.stringify({ 'http://10.0.0.11/v1': 'sk-fake-saved-A-121212121212', 'http://10.0.0.12/v1': 'sk-fake-saved-B-343434343434' }));
    localStorage.setItem('sb-open-model-last-tab', 'endpoint');
    const p = pickOpenModel({ provider: 'endpoint', base: 'http://10.0.0.11/v1', model: 'ma', name: 'ma' });
    await wait(200);
    $d('.om-key-clear').click();
    set($d('.om-url'), 'http://10.0.0.12/v1');
    $d('.om-key-forget')?.click();
    const k = keys();
    [...document.querySelectorAll('.om-dlg .om-foot button')].find((b) => b.textContent === 'Cancel')?.click();
    await p;
    return { k };
  })()`);
  ok("H15-forget-slot", !r15.k.includes("sk-fake-saved-A") && r15.k.includes("sk-fake-saved-B"), "Forget opened for one endpoint's key, the URL then changed: that key forgotten, the other endpoint's kept", r15);

  // ---- 11 (after a reload): Free only ticked before OpenRouter's list arrives: the chat's paid model is never chosen
  await open("&ui=next", SETUP);
  catDelay = 1500;
  const r11r = await ev(`(async () => { ${PRE}
    const p = pickOpenModel({ provider: 'openrouter', model: 'open/coder-7b', name: 'Coder 7B' });
    await wait(100);
    $d('.om-free-only').click();
    await wait(2200);
    const use = !$d('.om-use').disabled;
    $d('.om-use').click();
    const m = await Promise.race([p, wait(300).then(() => 'open')]);
    if (m === 'open') [...document.querySelectorAll('.om-dlg .om-foot button')].find((b) => b.textContent === 'Cancel')?.click();
    return { use, m };
  })()`);
  catDelay = 0;
  ok("H11-free-before-list", !r11r.use && r11r.m === "open", "Free only ticked before the list arrives: the paid model isn't chosen, Use off, nothing given", r11r);

  // ---- a free model chosen while its licence is looked up: its question stays when the lookup lands
  const r11b = await ev(`(async () => { ${PRE}
    localStorage.removeItem('sb-open-model-licences');
    localStorage.setItem('sb-open-model-last-tab', 'openrouter');
    const p = pickOpenModel(null);
    for (let i = 0; i < 100 && !$d('.om-item'); i++) await wait(50);
    $d('.om-free-only').click();
    $d('.om-item[data-id="tiny/agent-1b:free"]').click();
    const asked = !!$d('.om-train');
    await wait(1200);
    const still = !!$d('.om-train');
    [...document.querySelectorAll('.om-dlg .om-foot button')].find((b) => b.textContent === 'Cancel')?.click();
    await p;
    return { asked, still };
  })()`);
  ok("H11b-licence-pending", r11b.asked && r11b.still, "a free model chosen while its licence is looked up: the question stays after the lookup", r11b);

  ok("H-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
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
