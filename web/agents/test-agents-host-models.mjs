// ci: web-artifacts.2 order=33 runner=bun chrome
// A host's open models in a chat's settings (page/host-models.ts), in headless Chromium against an assembled host and a
// stand-in for OpenRouter: none at first; one added from the picker, its key given to the host and kept nowhere in
// the page; a chat answered by it; what more it may do, a switch at a time, by the person's own click and with the
// host's warning; one removed; a strict host; an older one; one that isn't connected yet; one forgotten while the picker is open.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-models.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/test/host-yes.mjs";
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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-models-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder with a project in it, removed at the end unless KEEP=1; its own folder inside that
//  home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-memhome-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
process.env.STUB_REQUESTS = join(home, "requests.jsonl");
process.env.STUB_HOLD = join(home, "hold");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
// (what the test does before one of the page's calls is answered, with the host's verbs; what it gives is the answer)
const before = {}, call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { const a = await before[name]?.(raw, this, ctx); return a ?? call0.call(this, name, raw, ctx); };
// (a stand-in for OpenRouter as the host calls it, and for a server of the person's own)
const KEY = "sk-or-v1-" + "a1b2c3d4".repeat(8), asked = [];
let left = 1.5, keysAsked = 0, deaf = false, spent = "", refuse = "";
const provider = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
  if (new URL(req.url).pathname.endsWith("/key")) { keysAsked++; await sleep(700); if (deaf) return new Response("busy", { status: 503 }); return Response.json({ data: { limit: 2, limit_remaining: left, usage: 2 - left, expires_at: null } }); }
  if (req.method === "GET") return Response.json({ data: [] });
  asked.push({ auth: req.headers.get("authorization") });
  if (refuse && asked.at(-1).auth === `Bearer ${refuse}`) return Response.json({ error: { code: 401, message: "User not found." } }, { status: 401 });
  if (spent) return Response.json({ error: { code: 402, message: spent } }, { status: 402 });
  const c = (delta, finish_reason = null) => `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
  return new Response(c({ role: "assistant", content: "Forty-two, says the model." }) + c({}, "stop") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
} });
const OR0 = `http://127.0.0.1:${provider.port}/api/v1`;
let H = startHost({ ...hostOpts, port: 0, openModels: { openRouterBase: OR0 } });
const home2 = mkdtempSync(join(tmpdir(), "sb-agents-memhome2-"));
const H2 = startHost({ ...hostOpts, dir: join(home2, ".sagebrush-host"), name: "workshop", home: home2, work: join(home2, "work"), port: 0, openModels: { strict: true, openRouterBase: OR0 } });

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

  // ---- the agents: three on the first host, one on the second, each with a turn behind it
  const paired = async (h) => { const p = h.pairingLink(); return (await pairedClient({ url: `ws://127.0.0.1:${h.transport.loopbackPort}/sagebrush`, hostId: h.transport.keys.id, hostKey: h.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: p.code })).client; };
  const agent = async (h, c, handle, tags) => {
    const id = (await c.call("chat.create", { agent: "claude", title: handle })).result.conversation.id;
    await c.call("messages.set", { conversation: id, handle, tags });
    await c.call("chat.send", { conversation: id, id: `m-${handle}-000001`, text: "echo hello" });
    for (let i = 0; i < 200 && !(h.chats.get(id)?.last > 0 && !h.chats.get(id).running); i++) await sleep(50);
    return { id, call: async (name, args) => { const r = await h.tools.call(id, name, args); if (r.isError) throw new Error(`${name}: ${r.text}`); return r.text; } };
  };
  const [c1, c2] = [await paired(H), await paired(H2)];
  let table2; before["messages.list"] = (raw, verbs) => { table2 = verbs; }; await c2.call("messages.list", {}); delete before["messages.list"];
  const helper = await agent(H, c1, "helper", []), far = await agent(H2, c2, "faraway", []);
  const verb = async (c, m, p = {}) => { const r = await c.call(m, p); if (r.error) throw new Error(`${m}: ${r.error.message}`); return r.result; };
  const ID = H.transport.keys.id, ID2 = H2.transport.keys.id;

  const text = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`);
  const D = "dialog.win ", has = (q, re, ms) => seen(`${re}.test(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`, ms);
  /** the person's own click (what a script's click isn't), on the button whose key starts so */
  const at = (q) => ev(`(() => { const e = document.querySelector(${JSON.stringify(q)}); if (!e || e.disabled) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  //  (a list drawn anew between the look and the click can put something else there: such a click is caught before it does
  //   anything, and made again)
  const mouse = async (q) => {
    for (let i = 0; i < 20; i++) {
      const p = await at(q);
      if (!p) return false;
      await ev(`(window.aim?.abort(), window.aim = new AbortController(), window.hit = null, window.addEventListener("click", (e) => { window.aim.abort(); window.hit = !!document.querySelector(${JSON.stringify(q)})?.contains(e.target); if (!window.hit) { e.stopImmediatePropagation(); e.preventDefault(); } }, { capture: true, signal: window.aim.signal }), true)`);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: p[0], y: p[1], button: "left", clickCount: 1 });
      if (await ev(`(window.aim.abort(), window.hit)`)) return true;
      await sleep(50);
    }
    return false;
  };
  /** the button under turn `t` that tries it again so (the turn may be drawn anew after the button is found: found again) */
  const tryAgain = async (t, how, id) => { for (let i = 0; i < 20; i++) { if (await ev(`(() => { const b = ${t}?.querySelector('[data-retry="${how}"]'); if (b) b.id = "${id}"; return !!b; })()`) && await mouse("#" + id)) return; await sleep(50); } throw new Error("not pressed: " + how); };
  const key = (k) => `${D}[data-key^="${k}"]`;
  const press = async (k) => (await seen(`!!document.querySelector(${JSON.stringify(key(k))}) && !document.querySelector(${JSON.stringify(key(k))}).disabled`, 5000)) && mouse(key(k));
  const said = (re, ms) => has(D + ".win-said", re, ms), body = () => text(D + ".win-body");
  /** the page loaded again, at the helper's chat */
  const go2 = async (n) => { await go(`${origin}/agents/?speed=20&n=${n}`); await until(`!!document.querySelector('#threads [data-thread="${helper.id}"]')`, 15000); await ev(`document.querySelector('#threads [data-thread="${helper.id}"]').click()`); await until(`!!document.querySelector("#log .user .remember-msg")`, 15000); };
  const shut = async () => { await press("close"); await until(`!document.querySelector("dialog.win")`); };

  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
  await go(`${origin}/agents/?speed=20&next=1`);
  exceptions = [];
  for (const [h, name] of [[H, "lab box"], [H2, "workshop"]]) {
    await go(`${origin}/agents/?speed=20&n=${name.length}#${h.transport.pairing().query}`);
    await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
    await ev(`document.querySelector("dialog[open] .sb-yes").click()`);
    await until(`new RegExp(${JSON.stringify(name)}).test(document.querySelector("#threads").innerText)`, 15000);
  }
  await until(`!document.querySelector("dialog[open]")`, 10000).catch(() => ev(`document.querySelector("dialog[open]").close()`));


  const OR = { data: [{ id: "tiny/agent-1b", name: "Tiny: Agent 1B", context_length: 32768, pricing: { prompt: "0.00000002", completion: "0.00000004" }, supported_parameters: ["tools", "stop"], is_open_weight: true, created: 1766000000 }, { id: "tiny/agent-1b:free", name: "Tiny: Agent 1B (free)", context_length: 32768, pricing: { prompt: "0", completion: "0" }, supported_parameters: ["tools"], is_open_weight: true, created: 1766000001 }] };
  answerMe = OR; await send("Fetch.enable", { patterns: [{ urlPattern: "https://openrouter.ai/*" }] });
  const S = "dialog.host-chat-dlg ", box = (k) => `${S}[data-k="${k}"]`;
  const row = (label, v) => ev(`(() => { const s = [...document.querySelectorAll("dialog.host-chat-dlg .hcs-row")].find((r) => r.firstChild.textContent === ${JSON.stringify(label)})?.querySelector("select"); if (!s) return null; const v = ${JSON.stringify(v ?? null)}; if (v !== null) { s.value = v; s.onchange(); } return { value: s.value, all: [...s.options].map((o) => o.textContent) }; })()`);
  const pick = async (q) => { await until(`(() => { const e = document.querySelector(${JSON.stringify(q)}); return e && !e.disabled; })()`, 8000); return mouse(q); };
  const button = (t) => ev(`[...document.querySelectorAll("dialog.host-chat-dlg button")].find((b) => b.textContent === ${JSON.stringify(t)}).click()`);
  // (on a stop it says whether the press reached the header's name, what lay there, and whether a dialog came and went)
  const settings = async () => {
    await ev(`(window.dlgs?.disconnect(), window.came = [], window.t0 = performance.now(), window.dlgs = new MutationObserver((l) => { for (const m of l) for (const [k, ns] of [["+", m.addedNodes], ["-", m.removedNodes]]) for (const n of ns) if (n.localName === "dialog") window.came.push(k + n.className + " at " + Math.round(performance.now() - window.t0)); }), window.dlgs.observe(document.body, { childList: true }), true)`);
    const t = Date.now(), hit = await mouse("#who"), pressed = Date.now() - t;
    try { await until(`!!document.querySelector("dialog.host-chat-dlg")`, 5000); } catch (e) {
      const now = await ev(`(() => { const w = document.querySelector("#who"), r = w.getBoundingClientRect(), o = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { there: o && o.localName + "#" + o.id + "." + o.className, who: w.innerText, on: document.querySelector("#threads .thread.on")?.dataset.thread ?? null, body: document.body.className, open: [...document.querySelectorAll("dialog[open]")].map((d) => d.className), info: !document.querySelector("#who-info").hidden, came: window.came, after: Math.round(performance.now() - window.t0) }; })()`).catch((x) => String(x));
      console.log("SETTINGS-STOP " + JSON.stringify({ hit, pressed, waited: Date.now() - t, now }));
      throw e;
    }
  };
  const models = () => H.models.list(), models2 = () => H2.models.list(), at0 = async (id) => { await ev(`document.querySelector('#threads [data-thread="${id}"]').click()`); await until(`document.querySelector('#threads [data-thread="${id}"]').classList.contains("on")`, 10000); };
  const typeKey = async (q, t) => { await ev(`document.querySelector(${JSON.stringify(q)}).focus()`); await send("Input.insertText", { text: t }); };
  const chat = (await c1.call("chat.create", { agent: "claude", title: "sums" })).result.conversation.id;
  await until(`!!document.querySelector('#threads [data-thread="${chat}"]')`); await at0(chat);

  // ---- none yet, then one from OpenRouter's list
  await settings();
  ok("O-offered", await seen(`[...document.querySelectorAll("dialog.host-chat-dlg option")].some((o) => o.textContent === "Open model")`) , "an open model is among the agents", await row("Agent"));
  await row("Agent", "open");
  ok("O-none", await has(S, /lab box has no open model yet/) && !(await row("Model")), "none yet: it says what one can be", await text(S));
  await button("Save"); await sleep(200);
  ok("O-needs-one", await ev(`!!document.querySelector("dialog.host-chat-dlg")`) && H.chats.get(chat).meta.agent === "claude", "Save without one changes nothing");
  const told = await seen(`/Choose an open model first/.test(document.querySelector(".hcs-no")?.innerText ?? "")`); await row("Agent", "claude");
  ok("O-needs-past", told && await ev(`!document.querySelector(".hcs-no")`), "it says to choose one, until another choice is made"); await row("Agent", "open");
  await pick(box("add"));
  await until(`document.querySelectorAll(".om-dlg .om-item").length > 0`, 15000);
  ok("O-picker", await ev(`!/WebLLM|this browser\\b/i.test(document.querySelector(".om-dlg .om-tabs").innerText) && /Open model on lab box/.test(document.querySelector(".om-dlg h2").innerText) && !document.querySelector("dialog.host-chat-dlg")`), "the picker, for that host: OpenRouter and an endpoint, not this browser's own", await text(".om-dlg"));
  await shot("models-picker"); await wide();
  await typeKey(".om-dlg .om-key", KEY); await ev(`(window.keyBox = document.querySelector(".om-dlg .om-key"), true)`);
  await ev(`document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]').click()`);
  await pick(".om-dlg .om-use");
  ok("O-added", await seen(`/^Tiny|^Agent/.test([...document.querySelectorAll("dialog.host-chat-dlg .hcs-row")].find((r) => r.firstChild.textContent === "Model")?.querySelector("select")?.selectedOptions[0]?.textContent ?? "")`) && models().length === 1 && models()[0].model === "tiny/agent-1b", "added there, and chosen in the chat's settings, which are back", [await text(S), models()]);
  const om = models()[0]?.id;
  ok("O-key", await has(S, /Key ending in 3d4 is on lab box · \$1\.50 left of \$2 on this key · asked just now Manage on OpenRouter/, 8000), "its key's last four characters, and what is left on it once that is known", await text(S));
  ok("O-key-let-go", await ev(`window.keyBox.value === "" && !window.keyBox.isConnected`), "the picker closed: no key left in its field");
  await shot("models-settings"); await wide();
  await button("Save");
  ok("O-set", await seen(`!document.querySelector("dialog.host-chat-dlg")`) && H.chats.get(chat).meta.agent === "open" && H.chats.get(chat).meta.model === om && await seen(`/Open model[^]*(Tiny|Agent 1B)/.test(document.querySelector("#who").title)`), "the chat is on it", [H.chats.get(chat).meta, await text("#who")]);
  await c1.call("chat.send", { conversation: chat, id: "m-open-0001", text: "What is 6 times 7?" });
  ok("O-answers", await has("#log", /Forty-two, says the model\./, 15000) && asked.at(-1)?.auth === `Bearer ${KEY}`, "it answers there, asked with that key", await text("#log"));
  const kept = await ev(`(async () => { const all = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), document.documentElement.outerHTML]; for (const d of await indexedDB.databases()) { const db = await new Promise((r) => { const q = indexedDB.open(d.name); q.onsuccess = () => r(q.result); q.onerror = () => r(null); }); if (!db) continue; for (const st of db.objectStoreNames) all.push(JSON.stringify(await new Promise((r) => { const q = db.transaction(st).objectStore(st).getAll(); q.onsuccess = () => r(q.result); q.onerror = () => r([]); }))); db.close(); } return all.join().includes(${JSON.stringify(KEY)}); })()`);
  ok("O-key-gone", kept === false, "the key is nowhere in the page or its storage");

  // (no credit: whose, as OpenRouter's answer says; and what helps)
  for (const [i, [words, says, links]] of [["This request requires more credits. To increase, visit https://openrouter.ai/settings/keys and create a key with a higher total limit", /This key's credit limit is used up on OpenRouter\. This isn't your account's balance\./, "keys"], ["Insufficient credits. Add more using https://openrouter.ai/settings/credits", /Your OpenRouter account is low on credits\. This isn't the key's limit\./, "credits"], ["This request requires more credits, or fewer max_tokens", /OpenRouter says: This request requires more credits, or fewer max_tokens/, "credits,keys"]].entries()) {
    spent = words; await c1.call("chat.send", { conversation: chat, id: `m-spent-000${i}`, text: `spent ${i}` });
    const last = `[...document.querySelectorAll("#log .turn")].at(-1)`, there = await seen(`${says}.test(${last}?.innerText ?? "")`, 20000), got = await ev(`[...${last}.querySelectorAll("a.credit-link")].map((a) => a.href.replace(/.*\\//, "")).join()`);
    ok(`O-spent-${i}`, there && got === links, "a turn there without credit: whose it is, if that's said, and the page that helps", [await ev(`${last}.innerText`), got]);
  }
  spent = "";

  // (its key is refused: another one from the error itself, and the model stays, its name too)
  {
    const KEY2 = "sk-or-v1-" + "77aa88bb".repeat(8), last = `[...document.querySelectorAll("#log .turn")].at(-1)`, two = H.models.get(om).name; H.models.set(om, { name: "Practice" });
    refuse = KEY; await c1.call("chat.send", { conversation: chat, id: "m-refused-01", text: "are you there" });
    ok("O-refused-key", await seen(`/the key was refused/.test(${last}?.innerText ?? "") && !!${last}.querySelector('[data-retry="key"]')`, 20000), "a key that was refused: Replace key beside Retry", await ev(`${last}.innerText`));
    await tryAgain(last, "key", "the-new-key"); await until(`!!document.querySelector(".om-dlg .om-key")`, 15000);
    ok("O-refused-dialog", await text(".om-dlg h2") === "Another key for Practice on lab box" && await ev(`!document.querySelector(".om-dlg .om-list")`), "...which asks for the key alone", await text(".om-dlg"));
    await typeKey(".om-dlg .om-key", KEY2.slice(0, 30) + " " + KEY2.slice(30)); await pick(".om-dlg .om-use");
    ok("O-key-space", await has(".om-dlg", /There's a space or a line break in that key: copy it again\./) && H.models.get(om).key === KEY, "a space inside it is said, and nothing is sent", await text(".om-dlg"));
    await ev(`(document.querySelector(".om-dlg .om-key").value = "", true)`); await typeKey(".om-dlg .om-key", KEY2); await pick(".om-dlg .om-use"); await until(`!document.querySelector(".om-dlg")`);
    for (let i = 0; i < 60 && H.models.get(om).key !== KEY2; i++) await sleep(50);
    ok("O-new-key", H.models.get(om).key === KEY2 && H.models.get(om).name === "Practice" && models().length === 1 && H.chats.get(chat).meta.model === om, "that model has the new key, and is otherwise as it was", { ...models()[0] });
    await tryAgain(last, "same", "the-retry");
    ok("O-new-key-goes", await seen(`/Forty-two/.test(${last}?.innerText ?? "")`, 15000) && asked.at(-1).auth === `Bearer ${KEY2}`, "Retry: answered, asked with the new key", await ev(`${last}.innerText`));
    refuse = ""; H.models.add({ provider: "openrouter", model: "tiny/agent-1b", name: two, key: KEY });
  }

  // ---- what more it may do
  await settings();
  await ev(`document.querySelector(${JSON.stringify(box("run"))}).click()`); await sleep(300);
  ok("O-person", models()[0].run === false && await ev(`!document.querySelector(${JSON.stringify(box("run"))}).checked`), "a script's click on a switch does nothing");
  // (ticked: nothing there is changed, and it's said what Save would do; Cancel leaves it all as it was)
  const checked = (k) => ev(`document.querySelector(${JSON.stringify(box(k))})?.checked`), save = async () => { await button("Save"); return seen(`!document.querySelector("dialog.host-chat-dlg")`); };
  const again0 = async () => { await settings(); await seen(`!!document.querySelector(${JSON.stringify(box("run"))})`); };
  ok("O-every", await has(S, /What it may do, in every chat on lab box that uses this model:/), "it's said that the switches are for every chat there with that model", await text(S));
  await pick(box("run")); await sleep(400);
  ok("O-run-waits", await has(S, /Not saved yet\. With Save, it may run commands as you, which can read your keys on lab box: in every chat on lab box that uses this model, not only this one\./) && models()[0].run === false && await ev(`document.activeElement?.dataset.k === "run" && document.activeElement.checked`), "a switch ticked: said what Save would do and for which chats, nothing changed there", [await text(S), models()[0]]);
  await shot("models-may"); await shot("models-phone", 390, 780, true); await wide();
  await button("Cancel"); await sleep(400); const cancelled = models()[0].run; await again0();
  ok("O-run-cancel", cancelled === false && models()[0].run === false && await checked("run") === false, "Cancel: as it was, there and in the settings", models()[0]);
  await pick(box("run")); await pick(box("run"));
  ok("O-run-back", await seen(`!document.querySelector("dialog.host-chat-dlg .hcs-new")`), "ticked and cleared again: nothing to save");
  await pick(box("run")); const closed = await save(); await again0();
  ok("O-run", closed && models()[0].run === true && await checked("run") && await has(S, /this model's commands run as you and can read Sagebrush's keys/), "saved: it may run commands, with the host's warning", await text(S));
  await pick(box("run"));
  ok("O-run-off-waits", await has(S, /With Save, it may no longer run commands/) && models()[0].run === true, "cleared: said, and still so until Save", await text(S));
  await save(); await again0();
  ok("O-run-off", models()[0].run === false && await checked("run") === false && await ev(`!document.querySelector("dialog.host-chat-dlg .hcs-warn")`), "and off again");
  await pick(box("readChats")); await pick(box("web")); await save(); await again0();
  ok("O-each", await checked("web") === false && models()[0].readChats && !models()[0].web && !models()[0].ghReads, "several at once, each on its own", models()[0]);

  // (their bookmarks and history: a switch of its own; not shown for a host that doesn't have it)
  const offFirst = await checked("readMarks"); await pick(box("readMarks"));
  const wouldLook = await has(S, /With Save, it may look through your bookmarks and history/); await save(); await again0();
  ok("O-marks", offFirst === false && wouldLook && models()[0].readMarks === true && await checked("readMarks") && await has(S, /Bookmarks are on: /), "find things in their bookmarks and history: off at first, and saved when ticked", await text(S));
  await pick(box("readMarks")); await save(); await again0();
  const notesOff = await checked("readNotes"); await pick(box("readNotes")); const wouldGet = await has(S, /With Save, it may be given notes from your memory that fit a message, but none marked “Not for other people”, and your posts on the message board, all sent to \S/); await save(); await again0();
  ok("O-notes", notesOff === false && wouldGet && models()[0].readNotes === true && await checked("readNotes") && await has(S, /Memory and the board are on: /), "notes from their memory and posts on the board: off at first, and saved when ticked", await text(S));
  await pick(box("readNotes")); await save(); await again0();

  // (saved, and then the list doesn't come: the switch is as the host said it is)
  await sleep(1500); // (the lists asked for before are in)
  before["models.list"] = () => ({ error: { code: -32000, message: "too busy" } });
  await pick(box("run")); await save(); await again0(); await sleep(300);
  ok("O-set-shown", await checked("run") && await ev(`!!document.querySelector("dialog.host-chat-dlg .hcs-warn")`) && models()[0].run, "a switch saved is shown on, with its warning, though the list couldn't be read after", await text(S));
  delete before["models.list"]; await pick(box("run")); await save(); await again0();
  // (a turn cost something: what's left is asked for as the settings open)
  left = 1; await button("Cancel"); await settings();
  ok("O-credit", await has(S, /\$1 left of \$2/), "what's left on the key is as it is now", await text(S));

  // (and as another model is chosen, or an open model instead of another agent)
  const second = H.models.add({ provider: "openrouter", model: "tiny/agent-2b", key: KEY }).id;
  await button("Cancel"); await settings(); await seen(`[...document.querySelectorAll("dialog.host-chat-dlg option")].some((o) => o.value === ${JSON.stringify(second)})`); await sleep(1000);
  left = 0.75; await row("Model", second);
  ok("O-credit-other", await has(S, /tiny\/agent-2b[^]*\$0\.75 left of \$2/), "another model chosen: what's left on its key now", await text(S));
  left = 0.5; await row("Model", om);
  ok("O-credit-back", await has(S, /tiny\/agent-1b[^]*\$0\.50 left of \$2/), "and the first again: not what it was before", await text(S));
  await row("Agent", "claude"); await sleep(1000); left = 0.25; await row("Agent", "open");
  ok("O-credit-agent", await has(S, /tiny\/agent-1b[^]*\$0\.25 left of \$2/), "an open model instead of another agent: what's left now", await text(S));
  // (a host from before `keyOf`: all it says but that)
  let olds = 0; const older = before["models.list"] = async (raw, verbs, ctx) => { const a = await call0.call(verbs, "models.list", raw, ctx); setTimeout(() => olds++, 300); return a.result ? { result: { ...a.result, keyOf: undefined } } : a; };
  H.models.remove(second); await button("Cancel"); await settings(); await seen(`!document.querySelector("dialog.host-chat-dlg").innerText.includes("Agent 2B") && ![...document.querySelectorAll("dialog.host-chat-dlg option")].some((o) => o.value === ${JSON.stringify(second)})`);

  // ---- the key there is, in the picker
  const dlg = ".om-dlg ", again1 = async () => { await pick(box("add")); await until(`document.querySelectorAll(".om-dlg .om-item").length > 0`, 15000); }, field = () => ev(`document.querySelector(".om-dlg .om-key").getClientRects().length > 0`);
  const choose = (id) => ev(`document.querySelector('.om-dlg .om-item[data-id="${id}"]').click()`), leave = async () => { await ev(`[...document.querySelectorAll(".om-dlg .om-foot button")].find((b) => b.textContent === "Cancel").click()`); await until(`!!document.querySelector("dialog.host-chat-dlg")`); };
  left = 1.25; let n0 = keysAsked; await again1();
  ok("O-there", await has(dlg + ".om-host-keys", /Key ending in 3d4 is on lab box · \$1\.25 left of \$2 on this key · asked just now/) && keysAsked > n0 && await ev(`(() => { const a = document.querySelector(".om-dlg .om-manage"); return a.href === "https://openrouter.ai/settings/keys" && a.target === "_blank" && /noopener/.test(a.rel); })()`), "a host with a key: which, and what's left on it, asked for now", await text(dlg));
  ok("O-there-again", await field() && await has(dlg, /To add another model, lab box needs the key again, or a new one\./), "one whose keys a new model can't use says that it needs it again, before anything is chosen", await text(dlg));
  await shot("key-older-host"); await shot("key-older-host-phone", 390, 780, true); await wide();
  await choose("tiny/agent-1b"); await pick(dlg + ".om-use");
  ok("O-there-same", await seen(`!!document.querySelector("dialog.host-chat-dlg") && !document.querySelector(".om-dlg")`) && !(await ev(`!!document.querySelector(".hcs-no")`)) && models().length === 1 && H.models.get(om).key === KEY, "a model it has already needs no key again", [await text(S), models()]);
  for (let i = 0; i < 100 && !H.models.get(om).keyInfo; i++) await sleep(50);
  await button("Cancel"); await settings(); await has(S, /asked just now/); deaf = true; await again1();
  ok("O-there-deaf", await has(dlg + ".om-host-keys", /left of \$2 on this key · OpenRouter didn't answer now: as of .*\d:\d\d/), "OpenRouter doesn't answer: when the figure is from", await text(dlg)); deaf = false; await leave();
  // (a host's program that can: what it's asked, and the field only for another key)
  const KEY3 = "sk-or-v1-" + "e5f6a7b8".repeat(8), third = H.models.add({ provider: "openrouter", model: "tiny/agent-3b", name: "Agent 3B", key: KEY3 }).id, adds = [];
  delete before["models.list"]; before["models.add"] = (raw) => { adds.push(raw); };
  await button("Cancel"); await settings(); await seen(`[...document.querySelectorAll("dialog.host-chat-dlg option")].some((o) => o.value === ${JSON.stringify(third)})`); await has(S, /asked just now/); await again1();
  ok("O-lends", !(await field()) && await ev(`document.querySelectorAll(".om-dlg .om-host-key").length === 2 && document.querySelectorAll(".om-dlg .om-host-key input:checked").length === 1`) && await has(dlg + ".om-host-keys", /ending in 3d4 [^]* for [^]*ending in 7b8 [^]* for Agent 3B/), "several keys: each with the models that use it, no empty field", await text(dlg));
  await shot("key-two"); await shot("key-two-phone", 390, 780, true); await wide();
  await mouse(dlg + ".om-host-key:nth-child(2) input"); await choose("tiny/agent-1b"); await pick(dlg + ".om-use"); await seen(`!!document.querySelector("dialog.host-chat-dlg")`);
  ok("O-lent", adds.length === 1 && adds[0].keyOf === third && !("key" in adds[0]) && H.models.get(om).key === KEY3, "the one chosen is named, never a key", adds.map((a) => ({ ...a, key: !!a.key })));
  // (another key for the model shown, from its settings: that model's key, and nothing else of it, nor what is ticked and not saved)
  H.models.set(om, { name: "My little one", readChats: true }); await button("Cancel"); await settings(); await until(`[...document.querySelectorAll("dialog.host-chat-dlg option")].some((o) => /^My little one/.test(o.textContent))`); await until(`document.querySelector(${JSON.stringify(box("readChats"))})?.checked`);
  await pick(box("readChats")); await until(`!document.querySelector(${JSON.stringify(box("readChats"))}).checked`);
  await pick(box("other")); await until(`!!document.querySelector(".om-dlg .om-key")`, 15000);
  ok("O-other", await field() && await text(dlg + "h2") === "Another key for My little one on lab box" && await ev(`document.querySelector(".om-dlg .om-use").textContent === "Use this key" && !document.querySelector(".om-dlg .om-list") && !document.querySelector(".om-dlg .om-tabs") && !/\bnull\b/.test(document.querySelector(".om-dlg").innerText)`), "another key for this model: the field, and no other model or endpoint to choose", await text(dlg));
  await shot("key-other"); await shot("key-other-phone", 390, 780, true); await wide();
  await pick(dlg + ".om-use"); const bare = adds.length; await typeKey(dlg + ".om-key", KEY); await pick(dlg + ".om-use"); await seen(`!!document.querySelector("dialog.host-chat-dlg")`);
  ok("O-other-set", bare === 1 && adds.length === 2 && adds[1].model === "tiny/agent-1b" && H.models.get(om).key === KEY && H.models.get(third).key === KEY3 && models().length === 2, "nothing without one; then this model has it, the other keeps its own", adds.length);
  ok("O-other-rest", models().find((m) => m.id === om).name === "My little one" && await has(S, /With Save, it may no longer read the other chats/) && !(await checked("readChats")), "its name is as it was, and what was cleared still waits for Save", await text(S));
  await button("Save"); await seen(`!document.querySelector("dialog.host-chat-dlg")`);
  ok("O-other-saved", models().find((m) => m.id === om).readChats === false, "…which then takes it from the model", models()); H.models.set(om, { name: "Agent 1B" }); await settings();
  // (two keys with the same last four characters; the one chosen is still it after a look at the field; and ten of them)
  const KEY4 = "sk-or-v1-" + "0a0a0a0a".repeat(7) + "c5d6c3d4", fourth = H.models.add({ provider: "openrouter", model: "tiny/agent-2b", name: "Agent 2B", key: KEY4 }).id;
  await button("Cancel"); await settings(); await seen(`[...document.querySelectorAll("dialog.host-chat-dlg option")].some((o) => o.value === ${JSON.stringify(fourth)})`); await again1();
  const lines = await ev(`[...document.querySelectorAll(".om-dlg .om-host-key")].map((x) => x.innerText)`), nth = lines.findIndex((x) => /for Agent 2B$/.test(x.trim())) + 1;
  ok("O-twins", lines.length === 3 && nth > 0 && lines.filter((x) => /ending in 3d4 /.test(x)).length === 2, "two keys that end alike are two", lines);
  await mouse(dlg + `.om-host-key:nth-child(${nth}) input`); await pick(dlg + ".om-other-key"); const typed = await field(); await pick(dlg + ".om-other-key");
  await choose("tiny/agent-1b"); await pick(dlg + ".om-use"); await seen(`!!document.querySelector("dialog.host-chat-dlg")`);
  ok("O-twin-lent", typed && adds.length === 3 && adds[2].keyOf === fourth && H.models.get(om).key === KEY4, "…the one chosen is used, also after a look at the field for another", adds.map((a) => ({ ...a, key: !!a.key })));
  H.models.add({ provider: "openrouter", model: "tiny/agent-1b", name: "Agent 1B", key: KEY });
  const many = Array.from({ length: 8 }, (_, i) => H.models.add({ provider: "openrouter", model: `many/m${i}`, name: `Many ${i}`, key: "sk-or-v1-" + `${i}b7c8d9e`.repeat(8) }).id);
  await button("Cancel"); await settings(); await seen(`[...document.querySelectorAll("dialog.host-chat-dlg option")].some((o) => o.value === ${JSON.stringify(many[7])})`); await again1();
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 780, deviceScaleFactor: 1, mobile: true }); await sleep(300);
  const first = await ev(`(() => { const x = document.querySelector(".om-dlg .om-item"); x.scrollIntoView({ block: "nearest" }); const r = x.getBoundingClientRect(); return { keys: document.querySelectorAll(".om-dlg .om-host-key").length, top: r.top, bottom: r.bottom, hit: x.contains(document.elementFromPoint(r.x + 40, r.y + 10)) }; })()`);
  ok("O-many-keys", first.keys === 11 && first.bottom <= 780 && first.hit, "eleven keys on a phone: the models are still within reach", first);
  await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 568, deviceScaleFactor: 1, mobile: true }); await sleep(300);
  const tiny = await ev(`[...document.querySelectorAll(".om-dlg .om-item, .om-dlg .om-foot button, .om-dlg .om-host-key, .om-dlg .om-sort")].filter((x) => { x.scrollIntoView({ block: "center" }); const r = x.getBoundingClientRect(); return !x.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }).map((x) => x.textContent.slice(0, 40))`);
  ok("O-small-screen", tiny.length === 0, "and on the smallest one nothing in it lies under another part", tiny); await shot("key-many-small", 320, 568, true); await shot("key-many-phone", 390, 780, true); await wide(); await leave();
  for (const x of [...many, fourth]) H.models.remove(x);
  delete before["models.add"]; before["models.list"] = older; H.models.remove(third);
  // (a list asked for before that may come now, and says the other: the one that this window asks for is waited for)
  await button("Cancel"); await sleep(300); const olds0 = olds; await settings(); for (let i = 0; i < 200 && olds === olds0; i++) await sleep(50);
  await seen(`![...document.querySelectorAll("dialog.host-chat-dlg option")].some((o) => o.value === ${JSON.stringify(third)})`);

  // ---- a free one is asked about; one removed
  // (this browser has a key of its own, and allows that model always: neither is the host's)
  const OWN = { "sb-open-model-keys-v2": JSON.stringify({ "": { openrouter: "sk-or-v1-" + "9f8e7d6c".repeat(8) } }), "sb-open-model-allow-always-v2": JSON.stringify({ "": ["tiny/agent-1b:free"] }) };
  await ev(`(Object.entries(${JSON.stringify(OWN)}).forEach(([k, v]) => localStorage.setItem(k, v)), true)`);
  await pick(box("add")); await until(`document.querySelectorAll(".om-dlg .om-item").length > 0`, 15000);
  ok("O-own-key", await ev(`document.querySelector(".om-dlg .om-key").getClientRects().length > 0 && !document.querySelector(".om-dlg .om-key").value && !document.querySelector(".om-dlg .om-key-saved").getClientRects().length`), "this browser's own key isn't offered to the host", await text(".om-dlg"));
  await ev(`document.querySelector(".om-dlg .om-free-only").click()`); await typeKey(".om-dlg .om-key", KEY);
  await ev(`document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b:free"]').click()`);
  ok("O-free", await has(".om-dlg .om-train", /may train on your prompts[^]*Allow it on lab box/) && !/this chat/.test(await text(".om-dlg .om-train")), "a free one asks first, for that host", await text(".om-dlg .om-train"));
  await ev(`(() => { const x = document.querySelector(".om-dlg .om-sort"); x.value = [...x.options].find((y) => y.value !== x.value).value; x.onchange(); })()`);
  ok("O-free-sorted", await has(".om-dlg .om-train", /Allow it on lab box/) && !/this chat/.test(await text(".om-dlg .om-train")), "the list sorted anew under the question: the same question", await text(".om-dlg .om-train"));
  await ev(`document.querySelector(".om-dlg .om-train-model").click()`);
  ok("O-free-added", await has(S, /its providers may train on what it's sent/) && models().find((m) => m.model.endsWith(":free"))?.allowCollection === true && await ev(`Object.entries(${JSON.stringify(OWN)}).every(([k, v]) => localStorage.getItem(k) === v)`), "allowed there; what this browser keeps is as it was", models());
  await ev(`(Object.keys(${JSON.stringify(OWN)}).forEach((k) => localStorage.removeItem(k)), true)`);
  // (another one is the first of the list now, the chat's own the last)
  const free = models().find((m) => m.model.endsWith(":free")).id, zero = H.models.add({ provider: "endpoint", base: OR0, model: "zero-7b" }).id;
  H.models.add({ provider: "openrouter", model: "tiny/agent-1b", name: models().find((m) => m.id === om).name });
  H.models.remove(free); const again = H.models.add({ provider: "openrouter", model: "tiny/agent-1b:free", key: KEY, allowCollection: true }).id;
  await button("Cancel"); await settings(); await seen(`[...document.querySelectorAll("dialog.host-chat-dlg option")].some((o) => o.value === ${JSON.stringify(again)})`); await row("Model", again); await has(S, /may train on what/);
  await pick(box("drop"));
  ok("O-removed", await seen(`!/may train on what/.test(document.querySelector("dialog.host-chat-dlg").innerText)`) && /with its key/.test(confirmed) && models().length === 2 && models()[0].id === zero && (await row("Model")).value === om, "removed after a question; the chat's own is shown again, not the first there is", [confirmed, models().length]);
  H.models.remove(zero);
  before["models.add"] = () => ({ error: { code: -32000, message: "the disk is full" } });
  await pick(box("add")); await until(`document.querySelectorAll(".om-dlg .om-item").length > 0`, 15000); await typeKey(".om-dlg .om-key", KEY);
  await ev(`document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]').click()`);
  ok("O-there-said", /lab box has it already\. Another key here is for every chat there that uses it$/.test(await text(".om-dlg .om-chosen")), "a model that's there already: said, with whom another key would be for", await text(".om-dlg .om-chosen")); await pick(".om-dlg .om-use");
  ok("O-not-added", await has(S + ".hcs-no", /^Not added: the disk is full/), "one it couldn't add: said in the settings, which are back", await text(S)); delete before["models.add"];
  before["models.set"] = () => ({ error: { code: -32602, message: "the disk is full" } });
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 780, deviceScaleFactor: 1, mobile: true });
  await pick(box("ghReads"));
  await button("Save");
  const inView = `(() => { const e = document.querySelector("dialog.host-chat-dlg .hcs-no"); if (!e) return false; const r = e.getBoundingClientRect(), x = document.elementFromPoint(r.x + 20, r.y + r.height / 2); return e.contains(x) && /the disk is full/.test(e.innerText); })()`;
  ok("O-refused", await seen(`${inView} && document.querySelector(${JSON.stringify(box("ghReads"))})?.checked && !!document.querySelector("dialog.host-chat-dlg .hcs-new")`) && models().find((m) => m.id === om).ghReads === false, "a change it refuses: said where it can be read, on a phone too, and the tick stays, not saved", await text(S)); await shot("models-refused", 390, 780, true); await wide(); delete before["models.set"];
  // (Save waits for its answer: nothing here is another choice meanwhile. None comes: not said to be not saved)
  let answer; before["models.set"] = () => new Promise((r) => (answer = r));
  await button("Save"); await seen(`!!document.querySelector("dialog.host-chat-dlg .hcs")?.inert`, 3000);
  const was = await checked("run"); await mouse(box("run")); await sleep(200);
  ok("O-save-waits", !!answer && await ev(`!!document.querySelector("dialog.host-chat-dlg .hcs")?.inert`) && await checked("run") === was, "while Save waits, its switches and lists do nothing", [was, await checked("run")]);
  answer?.({}); delete before["models.set"];
  ok("O-no-answer", await has(S + ".hcs-no", /^No answer from lab box: it may have done it, or not\.$/) && await ev(`!document.querySelector("dialog.host-chat-dlg .hcs").inert`), "no answer: said as that, and they work again", await text(S));
  await button("Cancel");

  // (an endpoint's key refused: another one for it, from the error; for the model that was refused, and no other)
  {
    const NAME = "DevelopmentAssistantPrototype", KEY3 = "sk-or-v1-" + "5c6d7e8f".repeat(8), last = `[...document.querySelectorAll("#log .turn")].at(-1)`, key = `${last}?.querySelector('[data-retry="key"]')`;
    const ep = H.models.add({ provider: "endpoint", base: OR0, model: "ep-7b", name: NAME, key: KEY3 }).id, base0 = H.models.get(ep).base;
    await c1.call("chat.set", { conversation: chat, model: ep }); refuse = KEY3; await c1.call("chat.send", { conversation: chat, id: "m-ep-0001", text: "are you there, endpoint" });
    const there = await seen(`!!(${key}) && /the endpoint: the key was refused/.test(${last}.innerText)`, 20000);
    await c1.call("chat.set", { conversation: chat, model: om }); const away = await seen(`!(${key}) && !!${last}.querySelector('[data-retry="same"]')`, 8000);
    ok("O-refused-other", there && away, "the chat on another model since: no other key is offered under the old one's error", [there, away, await ev(`${last}.innerText`)]);
    // (another address that serves one of the same name, with a key of its own)
    const twin = H.models.add({ provider: "endpoint", base: `${OR0}/other`, model: "ep-7b", name: "Its twin", key: KEY }).id; await c1.call("chat.set", { conversation: chat, model: twin });
    await pick("#who"); await until(`!!document.querySelector("dialog.host-chat-dlg select")`, 15000); await seen(`/Its twin/.test(document.querySelector("dialog.host-chat-dlg").textContent)`, 8000); await ev(`([...document.querySelectorAll("dialog.host-chat-dlg button")].find((b) => b.textContent === "Cancel").click(), true)`);
    ok("O-two-same", twin !== ep && await seen(`!(${key}) && /Its twin/.test(document.querySelector("#who").title)`, 8000), "two endpoints with one model id: no other key is offered while the chat is on the one that didn't refuse", [twin, ep, await text("#who"), await ev(`${last}.innerText`)]);
    await c1.call("chat.set", { conversation: chat, model: ep }); await seen(`!!(${key})`, 8000);
    await tryAgain(last, "key", "the-ep-key"); await until(`!!document.querySelector(".om-dlg .om-key")`, 15000);
    const alone = await text(".om-dlg h2") === `Another key for ${NAME} on lab box` && await ev(`!document.querySelector(".om-dlg .om-url") && !document.querySelector(".om-dlg .om-list") && !document.querySelector(".om-dlg .om-tabs")`);
    await typeKey(".om-dlg .om-key", KEY); await pick(".om-dlg .om-use"); await until(`!document.querySelector(".om-dlg")`); for (let i = 0; i < 60 && H.models.get(ep).key !== KEY; i++) await sleep(50);
    ok("O-ep-key", alone && H.models.get(ep).key === KEY && H.models.get(ep).name === NAME && H.models.get(ep).base === base0 && H.models.get(om).key === KEY, "it asks for the key alone, and the endpoint's model is otherwise as it was", [alone, { ...models().find((m) => m.id === ep), key: 0 }]);
    refuse = "";
    // (added again: it's there, by its name, also on a narrow screen, and the name stays)
    await settings(); await pick(box("add")); await until(`!!document.querySelector('.om-dlg [data-tab="endpoint"]')`, 15000); await ev(`document.querySelector('.om-dlg [data-tab="endpoint"]').click()`);
    await typeKey(".om-dlg .om-url", OR0); await typeKey(".om-dlg .om-model", "ep-7b"); const says = await text(".om-dlg .om-chosen");
    await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 568, deviceScaleFactor: 1, mobile: true }); await sleep(200);
    const seenAll = await ev(`[".om-chosen", ".om-foot button", ".om-use"].every((q) => { const r = document.querySelector(".om-dlg " + q).getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= 320; })`), rect = await ev(`JSON.stringify(document.querySelector(".om-dlg .om-chosen").getBoundingClientRect())`); await wide();
    ok("O-ep-there", says.endsWith(`lab box has it already, as ${NAME}. Another key here is for every chat there that uses it`) && seenAll, "an endpoint's model that's there already: said, by its name, and readable at 320 pixels", [says, rect]);
    await pick(".om-dlg .om-use"); await until(`!document.querySelector(".om-dlg")`); await seen(`!!document.querySelector("dialog.host-chat-dlg")`); await sleep(200);
    ok("O-ep-name", H.models.get(ep).name === NAME && models().filter((m) => m.model === "ep-7b").length === 2 && H.models.get(twin).name === "Its twin", "added again, it keeps its name (and its twin its own)", models().map((m) => [m.model, m.name]));
    await button("Cancel");
    // (removed elsewhere, the page not told: the turn says it, and so do the header and its button)
    H.models.remove(ep); await c1.call("chat.send", { conversation: chat, id: "m-ep-0002", text: "and now?" });
    ok("O-gone-elsewhere", await seen(`${last}?.querySelector('[data-retry="same"]')?.textContent === "Choose another model…"`, 15000) && await has("#who", /: model removed$/) && await seen(`/Open model · model removed/.test(document.querySelector("#who").title)`), "a model removed elsewhere: its turn offers another one, with no visit to the settings", [await ev(`${last}?.innerText`), await text("#who")]);
    await c1.call("chat.set", { conversation: chat, model: om }); await seen(`!/model removed/.test(document.querySelector("#who").textContent)`, 8000);
  }
  // (the chat's own model removed elsewhere: Save changes nothing, and another is never put in its place)
  const other = H.models.add({ provider: "endpoint", base: OR0, model: "other-7b" }).id;
  H.models.remove(om); await settings();
  ok("O-gone", await has(S, /lab box doesn't have this model any more/) && (await row("Model")).value === om, "the chat's model isn't there any more: said, and still the one shown", await text(S));
  await button("Save"); await seen(`!document.querySelector("dialog.host-chat-dlg")`);
  ok("O-gone-stays", H.chats.get(chat).meta.model === om, "Save without a choice puts no other in its place", [H.chats.get(chat).meta.model, other]);
  // (said in the header, and under the turn that needs it, with the way to another one)
  await c1.call("chat.send", { conversation: chat, id: "m-gone-0001", text: "still there?" });
  const lastTurn = `[...document.querySelectorAll("#log .turn")].at(-1)`;
  // (the turn before it says the same: this message's, once the message is there, and its turn after it)
  ok("O-gone-turn", await seen(`document.querySelector("#log").textContent.split("still there?").at(1)?.includes("Choose another model…") && ${lastTurn}?.querySelector('[data-retry="same"]')?.textContent === "Choose another model…"`, 15000) && await has("#who", /: model removed$/) && await seen(`/Open model · model removed/.test(document.querySelector("#who").title)`), "its turn says so: another one can be chosen there, and the header names no id", [await ev(`${lastTurn}?.innerText`), await text("#who")]);
  // (its button pressed as another message comes behind it, which takes the button away: what it offers still comes)
  await ev(`(window.__was = ${lastTurn}.querySelector('[data-retry="same"]'), true)`);
  await c1.call("chat.send", { conversation: chat, id: "m-gone-0002", text: "one more" });
  const behind = await seen(`document.querySelector("#log").textContent.split("one more").at(1)?.includes("Choose another model…") && !window.__was.isConnected`, 15000);
  // (with the mouse, as it takes no other press: the button as it was, put over the page)
  await ev(`(window.__was.id = "was-retry", window.__was.style.cssText = "position:fixed;left:40%;top:40%;z-index:99999", document.body.append(window.__was), true)`);
  await mouse("#was-retry");
  await ev(`(window.__was.remove(), true)`);
  ok("O-gone-behind", behind && await seen(`!!document.querySelector("dialog.host-chat-dlg")`, 5000), "pressed as another message came behind it: the choice of a model comes all the same", [behind, await text("#toast")]);
  if (await ev(`!!document.querySelector("dialog.host-chat-dlg")`)) await button("Cancel");
  await tryAgain(lastTurn, "same", "the-other"); await until(`!!document.querySelector("dialog.host-chat-dlg")`, 5000); await seen(`[...document.querySelectorAll("dialog.host-chat-dlg option")].some((o) => o.value === ${JSON.stringify(other)})`);
  await row("Model", other); await button("Save"); await seen(`!document.querySelector("dialog.host-chat-dlg")`);
  ok("O-gone-other", await seen(`${lastTurn}?.querySelector('[data-retry="same"]')?.textContent === "Retry"`, 8000) && await seen(`/other-7b/.test(document.querySelector("#who").title)`) && !/removed/.test(await text("#who")), "once one is, Retry gives it the message", [await ev(`${lastTurn}?.innerText`), await text("#who")]);
  H.models.remove(other);

  // ---- an endpoint, on a host started strict; an older one
  await at0(far.id); await settings(); await seen(`[...document.querySelectorAll("dialog.host-chat-dlg option")].some((o) => o.textContent === "Open model")`); await row("Agent", "open");
  await pick(box("add")); await until(`!!document.querySelector('.om-dlg [data-tab="endpoint"]')`, 15000); await ev(`document.querySelector('.om-dlg [data-tab="endpoint"]').click()`);
  await typeKey(".om-dlg .om-url", OR0); await typeKey(".om-dlg .om-model", "local-7b"); await pick(".om-dlg .om-use");
  ok("O-strict", await has(S, /local-7b at 127\.0\.0\.1:\d+; no key/) && await has(S, /started so that no open model may do more/) && await ev(`["run", "readChats", "ghReads", "readMarks", "readNotes"].every((k) => document.querySelector('dialog.host-chat-dlg [data-k="' + k + '"]').disabled) && !document.querySelector(${JSON.stringify(box("web"))})`), "an endpoint without a key; a strict host's switches stay off", await text(S));
  H2.models.set(H2.models.list()[0].id, { run: true, readChats: true, ghReads: true }); await button("Cancel"); await settings(); await seen(`[...document.querySelectorAll("dialog.host-chat-dlg option")].some((o) => o.textContent === "Open model")`); await row("Agent", "open");
  ok("O-strict-off", await has(S, /started so that no open model may do more/) && await ev(`["run", "readChats", "ghReads"].every((k) => { const e = document.querySelector('dialog.host-chat-dlg [data-k="' + k + '"]'); return e.disabled && !e.checked; })`) && models2()[0].run, "allowed before the host was started so: shown off, as they are", await text(S));
  await button("Cancel");

  // ---- the model last chosen for a new chat there: the next one's too, from New chat and in the place of the last chat
  //      deleted, for as long as the host has it
  const shown = () => ev(`document.querySelector("#threads .thread.on")?.dataset.thread`), local = models2()[0].id;
  const newThere = async () => { const was = await shown(); await ev(`(document.querySelector('#threads .tnew-host[title="New chat on workshop"]').click(), true)`); return seen(`![undefined, ${JSON.stringify(was)}].includes(document.querySelector("#threads .thread.on")?.dataset.thread) && /on workshop/.test(document.querySelector("#who").innerText)`, 5000); };
  const deleted = async (id) => {
    await at0(id); await ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').closest(".trow").querySelector(".thread-more").click(), true)`); await until(`!!document.querySelector(".tmenu")`);
    await ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Delete").click(), true)`);
    return seen(`!document.querySelector('#threads [data-thread="${id}"]') && /on workshop/.test(document.querySelector("#who").innerText) && !document.querySelector("#log .turn")`, 8000);
  };
  await newThere(); await settings(); await seen(`[...document.querySelectorAll("dialog.host-chat-dlg option")].some((o) => o.textContent === "Open model")`); await row("Agent", "open"); await row("Model", local); await button("Save"); await seen(`!document.querySelector("dialog.host-chat-dlg")`);
  await at0(far.id);
  ok("O-next-new", await newThere() && await seen(`/Open model[^]*local-7b/.test(document.querySelector("#who").title)`, 3000), "New chat: on the open model last chosen there", [await text("#who"), exceptions]);
  ok("O-next-deleted", await deleted(far.id) && await seen(`/Open model[^]*local-7b/.test(document.querySelector("#who").title)`, 3000), "the last chat there deleted: the new one in its place is on it too", [await text("#who"), exceptions]);
  H2.models.remove(local); await settings(); const goneThere = await has(S, /workshop doesn't have this model any more/); await button("Cancel");
  await at0(helper.id);
  ok("O-next-new-gone", goneThere && await newThere() && await seen(`/Claude/.test(document.querySelector("#who").title)`, 3000) && !/Open model/.test(await ev(`document.querySelector("#who").title`)), "that model removed there: New chat is Claude Code's", [await text("#who"), exceptions]);
  await at0(helper.id); const last2 = (await c2.call("chat.create", { agent: "claude", title: "the last one" })).result.conversation.id; await until(`!!document.querySelector('#threads [data-thread="${last2}"]')`);
  ok("O-next-deleted-gone", await deleted(last2) && await seen(`/Claude/.test(document.querySelector("#who").title)`, 3000) && !/Open model/.test(await ev(`document.querySelector("#who").title`)), "and so is the one in the place of the last chat deleted", [await text("#who"), exceptions]);

  before["models.list"] = () => ({ error: { code: -32601, message: "no method" } });
  await go(`${origin}/agents/?speed=20&n=older`); await until(`!!document.querySelector('#threads [data-thread="${helper.id}"]')`, 15000); await at0(helper.id); await settings(); await sleep(500);
  ok("O-older", (await row("Agent")).all.join() === "Claude Code,Codex", "a host without open models offers none", await row("Agent")); delete before["models.list"];
  await button("Cancel");

  // ---- opened before the host is connected, which says its open models late
  await ev(`(sessionStorage.setItem("lag0", "800"), true)`); before["models.list"] = async () => { await sleep(5000); };
  await go(`${origin}/agents/?speed=20&n=late`); await until(`!!document.querySelector('#threads [data-thread="${helper.id}"]')`, 15000); await at0(helper.id); await settings();
  const off = await has(S, /lab box isn't connected/, 1000), none = (await row("Agent")).all.join();
  ok("O-late", off && none === "Claude Code,Codex" && await seen(`[...document.querySelectorAll("dialog.host-chat-dlg option")].some((o) => o.textContent === "Open model")`, 20000), "settings opened before the host is connected: its open models are offered once it says them", [off, none, await row("Agent")]);
  delete before["models.list"]; await ev(`(sessionStorage.removeItem("lag0"), true)`); await button("Cancel");

  // ---- forgotten while the picker is open
  await go(`${origin}/agents/?speed=20&n=gone`); await until(`!!document.querySelector('#threads [data-thread="${chat}"]')`, 15000); await at0(chat); await settings(); await pick(box("add")); await until(`!!document.querySelector(".om-dlg .om-key")`, 15000);
  await typeKey(".om-dlg .om-key", KEY); const count = models().length;
  ok("O-page", exceptions.length === 0, "nothing of it threw on the page", exceptions);
  await ev(`(localStorage.removeItem("sb-hosts-v1"), window.dispatchEvent(new CustomEvent("sb-hosts-forgotten")), window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-v1" })), true)`);
  ok("O-forgotten", await seen(`!document.querySelector(".om-dlg") && !document.querySelector("dialog.host-chat-dlg")`) && models().length === count, "the picker goes with the host, and the key typed in it", await text(".om-dlg"));

  console.log(fails ? `${fails} of ${checks} FAILED` : `all ${checks} pass`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  try { await H.stop(); } catch {}
  try { await H2.stop(); } catch {}
  provider.stop(true);
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") for (const d of [home, home2]) rmSync(d, { recursive: true, force: true });
}
process.exit(code);
