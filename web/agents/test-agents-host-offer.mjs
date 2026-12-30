// ci: web-runner-sync.1 order=57 runner=bun chrome
// What a new chat on a host is offered, in headless Chromium against the assembled host with neither Claude Code nor
// Codex installed: they're said not to be there, with their size; the open model used last there answers; a message
// that waited goes to another model once the page has said so; and a program is installed once it's chosen.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-offer.mjs
//   SHOTS=<folder>: pictures of it
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startHost } from "../../host/src/main.ts";
import { check, tempHome } from "../../host/test/kit.mjs";
import { registry } from "../../host/test/registry.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const { ok, done } = check("agents-host-offer");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server;
const site = `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port}`;

const home = tempHome("sb-agents-hostoffer-"), MB = 5;
const R = await registry(home, { mb: MB }), bytes = R.files.claude.length, mb = Math.round(bytes / 1e6);
// (a stand-in for OpenRouter as the host calls it: what each model was asked)
const asked = [];
let hold = null; // (while set, an answer waits for it)
const provider = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
  if (new URL(req.url).pathname.endsWith("/key")) return Response.json({ data: { limit: 2, limit_remaining: 1, usage: 1, expires_at: null } });
  if (req.method === "GET") return Response.json({ data: [] });
  const b = await req.json(); asked.push({ model: b.model, text: JSON.stringify(b.messages) }); await hold;
  const c = (delta, finish_reason = null) => `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: b.model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
  return new Response(c({ role: "assistant", content: `${b.model} answers.` }) + c({}, "stop") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
} });
const H = startHost({ dir: join(home, ".sagebrush-host"), name: "lite", home, work: join(home, "work"), port: 0, origins: [site], site, programs: R.programs, openModels: { openRouterBase: `http://127.0.0.1:${provider.port}/api/v1` }, log: () => {} });
const toModels = (words) => asked.filter((a) => a.text.includes(words)).map((a) => a.model).join();

const B = await browser({ plain: true, args: ["--window-size=1280,900"] });
try {
  const P = await B.tab();
  const text = (q) => `(document.querySelector(${JSON.stringify(q)})?.innerText.replace(/\\s+/g, " ") ?? "")`, log = text("#log"), card = text("#log .turn:last-of-type .model-prep");
  const seenIn = async (p, expr, ms = 15_000) => { try { await p.until(expr, ms); return true; } catch { return false; } };
  const seen = (expr, ms) => seenIn(P, expr, ms);
  const shot = async (p, n) => { if (!process.env.SHOTS) return; mkdirSync(process.env.SHOTS, { recursive: true }); await sleep(200); writeFileSync(join(process.env.SHOTS, `${n}.png`), Buffer.from((await p.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const size = (p, w, h, mobile = false) => p.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile });
  const press = async (q) => {
    const [x, y] = await P.ev(`(() => { const r = document.querySelector(${JSON.stringify(q)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  };
  const say = async (t, now = false) => {
    if (!(await P.ev(`!!document.querySelector("#editor textarea")`))) { await press("#editor .mb-block"); await P.until(`!!document.querySelector("#editor textarea")`); }
    await P.ev(`(document.querySelector("#editor textarea").focus(), true)`);
    await P.send("Input.insertText", { text: t }); await sleep(80);
    if (now) return P.ev(`(document.querySelector("#send-now").click(), true)`);
    for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 });
  };
  const open = async (id) => { await P.navigate(`${site}/agents/?speed=20&chat=${id}&n=${Math.random()}`); await P.until(`!!document.querySelector("#threads .thost .conn.on")`); };

  const who = text("#who"), D = "dialog.host-chat-dlg ", GONE = `not installed here (${mb} MB)`;
  // The header's accessible name can include a warning that isn't visible on the page.
  const visibleWarning = (agent) => P.ev(`(() => {
    const w = document.querySelector("#agent-opts .om-l-warn"), r = w?.getBoundingClientRect();
    return !!w && w.textContent === "not installed here" && document.querySelector("#agent-opts .om-l-name")?.textContent === "${agent}"
      && r.width > 50 && r.height > 8 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight
      && w.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  })()`);
  const row = (label, v) => P.ev(`(() => { const s = [...document.querySelectorAll("${D}.hcs-row")].find((r) => r.firstChild.textContent === ${JSON.stringify(label)})?.querySelector("select"); if (!s) return null; const v = ${JSON.stringify(v ?? null)}; if (v !== null) { s.value = v; s.onchange(); } return { value: s.value, all: [...s.options].map((o) => o.textContent) }; })()`);
  const button = (t) => P.ev(`([...document.querySelectorAll("${D}button")].find((b) => b.textContent === ${JSON.stringify(t)}).click(), true)`);
  // (a page that has just begun shows the name before a press on it does anything)
  const settings = async () => { for (let i = 0; i < 10; i++) { await press("#who"); if (await seen(`!!document.querySelector("${D}select")`, 2000)) return; } throw new Error("no settings"); };
  const buttons = `[...document.querySelectorAll("#log .turn:last-of-type .retry")].map((b) => b.textContent).join("|")`;
  const fresh = async () => { await P.ev(`(document.querySelector('#threads .tnew-host[title="New chat on lite"]').click(), true)`); await P.until(`!document.querySelector("#log .turn")`); };

  // ---- nothing there yet
  await P.navigate(`${site}/agents/?speed=20&setup=1`);
  await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await P.navigate(`${site}/agents/?speed=20#${H.transport.pairing().query}`);
  await P.until(`!!document.querySelector("dialog[open] .sb-yes")`);
  await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
  await P.until(`!!document.querySelector("#threads .thost .conn.on") && /on lite/.test(${who})`);
  ok(await seen(`${who} === "Claude Code · not installed here on lite"`), "HO-none: nothing is ready: Claude Code, and that it isn't installed", await P.ev(who));
  ok(await visibleWarning("Claude Code"), "HO-visible-Claude: Claude Code and its installation warning are in sight under the message box");
  await shot(P, "offer-wide-0-none");
  await settings();
  ok(await seen(`[...document.querySelectorAll("${D}option")].filter((o) => o.textContent.endsWith("${GONE}")).length === 2`) && await P.ev(`document.querySelector("${D}.hcs-size").textContent === "Claude Code isn't on lite yet. Your first message to it installs it: a download of ${mb} MB."`), "HO-size: where it's chosen: both, each with the size its host gives", [await row("Agent"), await P.ev(text(D))]);
  await shot(P, "offer-wide-1-choose"); await button("Cancel");

  // ---- a message to it waits; the open model the host has meanwhile gets it, once that's said
  await say("first question");
  ok(await seen(`${buttons} === "Install it (${mb} MB)|Another model…"`) && R.asked.length === 0 && await P.ev(`!document.querySelector("#log .model-prep.failed") && !!document.querySelector("#log .model-prep.asks")`), "HO-asks: sent all the same: the size on the button, or another model", [await P.ev(buttons), R.asked]);
  await shot(P, "offer-wide-2-asks");
  const KEY = "sk-or-v1-" + "a1b2c3d4".repeat(8), A = H.models.add({ provider: "openrouter", model: "maker/small", name: "Small One", key: KEY }), Z = H.models.add({ provider: "openrouter", model: "maker/large", name: "Large One", key: KEY });
  await say("and one more"); await P.until(`document.querySelectorAll("#log .turn").length === 2 && ${buttons}.startsWith("Install it")`);
  await press(`#log .turn:last-of-type [data-retry="other"]`); await seen(`[...document.querySelectorAll("${D}option")].some((o) => o.textContent === "Open model")`);
  await row("Agent", "open"); await P.until(`[...document.querySelectorAll("${D}option")].some((o) => o.textContent.includes("Large One"))`); await row("Model", Z.id); await button("Save");
  ok(await seen(`${buttons} === "Send it to Large One|Another model…" && /“first question” and 1 more wait here\\. Large One gets them once you say so, or with your next message\\./.test(${log})`) && asked.length === 0, "HO-says: another one chosen: which messages go where, and when; and nothing went yet", [await P.ev(log), await P.ev(buttons), asked.length]);
  await shot(P, "offer-wide-3-says"); await size(P, 390, 844, true); await shot(P, "offer-phone-3-says");
  ok(await P.ev(`(() => { const r = [...document.querySelectorAll("#log .turn:last-of-type .retry")].map((b) => b.getBoundingClientRect()); return r.length === 2 && r.every((x) => x.left >= 0 && x.right <= innerWidth); })()`), "HO-phone: both buttons whole on a phone"); await size(P, 1280, 900);
  // (pressed, and before it's let go the chat's model is another, chosen in another browser: that one gets nothing by it)
  for (const how of ["mouse", "finger"]) { const id = await P.ev(`document.querySelector("#threads .thread.on").dataset.thread`), sel = `#log .turn:last-of-type [data-retry="same"]`;
    await P.ev(`(document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: "center" }), true)`); await sleep(200);
    const at = await P.ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    const press = (down) => how === "mouse" ? P.send("Input.dispatchMouseEvent", { type: down ? "mousePressed" : "mouseReleased", ...at, button: "left", clickCount: 1 }) : P.send("Input.dispatchTouchEvent", { type: down ? "touchStart" : "touchEnd", touchPoints: down ? [at] : [] });
    await press(true); H.chats.set(id, { model: A.id });
    const heard = await seen(`${who}.includes("Small One")`); await sleep(400);
    const held = await P.ev(buttons); await press(false);
    const now = await seen(`${buttons} === "Send it to Small One|Another model…"`); await sleep(1000);
    ok(heard && held === "Send it to Large One|Another model…" && now && asked.length === 0, `HO-held-${how}: the model changed elsewhere while the button is pressed: nothing is sent to one it didn't name`, [heard, held, await P.ev(buttons), asked.length]);
    H.chats.set(id, { model: Z.id }); await seen(`${buttons} === "Send it to Large One|Another model…"`); }
  // (its host's list of models comes after the page has drawn that)
  { const list = H.models.list, chat = await P.ev(`new URLSearchParams(location.search).get("chat")`); H.models.list = () => { throw new Error("not yet"); };
    await P.navigate(`${site}/agents/?speed=20&n=late${chat ? `&chat=${chat}` : ""}`); const early = await seen(`${buttons} === "Send it to Open model|Another model…"`);
    H.models.list = list; await settings(); await button("Cancel");
    ok(await seen(`${buttons} === "Send it to Large One|Another model…"`) && early, "HO-says-late: the model's name once its host has said it", [early, await P.ev(buttons), await P.ev(log)]); }
  // (another page gives the chat its first agent back as this one's press is on its way: that one is neither installed nor
  //  given the messages, and it's asked again)
  { const its = H.chats.list()[0].id, was = H.chats.retry;
    H.chats.retry = function (...a) { H.chats.retry = was; H.chats.set(its, { agent: "claude" }); return was.apply(this, a); };
    await press(`#log .turn:last-of-type [data-retry="same"]`);
    const said = await seen(`/this chat has Claude Code now/.test(document.querySelector("#toast")?.innerText ?? "")`), again = await seen(`${buttons}.startsWith("Install it")`);
    ok(said && again && R.asked.length === 0 && !H.chats.isRunning(its), "HO-other-now: the chat got another agent before the press arrived: nothing is installed or sent, and it's asked again", [said, await P.ev(buttons), R.asked]);
    H.chats.set(its, { agent: "open", model: Z.id }); await seen(`${buttons} === "Send it to Large One|Another model…"`);
    // (…nor another open model than the one the button named)
    H.chats.retry = function (...a) { H.chats.retry = was; H.chats.set(its, { model: A.id }); return was.apply(this, a); };
    await press(`#log .turn:last-of-type [data-retry="same"]`);
    const model = await seen(`/this chat has another open model now/.test(document.querySelector("#toast")?.innerText ?? "")`), now = await seen(`${buttons} === "Send it to Small One|Another model…"`);
    ok(model && now && asked.length === 0 && !H.chats.isRunning(its), "HO-other-model: another open model by then: it isn't sent, and the button names that one", [model, await P.ev(buttons), asked.length]);
    H.chats.set(its, { model: Z.id }); await seen(`${buttons} === "Send it to Large One|Another model…"`); }
  await press(`#log .turn:last-of-type [data-retry="same"]`);
  ok(await seen(`/maker\\/large answers/.test(${log}) && !/Working/.test(${log})`, 30_000) && toModels("first question") === "maker/large" && toModels("and one more") === "maker/large" && R.asked.length === 0, "HO-gets: pressed: it has it, once, and nothing was installed", [await P.ev(log), toModels("first question"), R.asked]);

  // ---- the next new chat: the open model used last there
  await fresh();
  ok(await seen(`/^Open model · Large One/.test(${who})`), "HO-next: a new chat is on the open model used last there", await P.ev(who));
  await P.navigate(`${site}/agents/?speed=20&n=again`); await P.until(`!!document.querySelector("#threads .thost .conn.on")`);
  await P.ev(`(localStorage.removeItem("sb-host-chat-choice-v1"), true)`); await fresh();
  ok(await seen(`/^Open model · Large One/.test(${who})`), "HO-next-again: …also in a page that didn't choose it", await P.ev(who));
  await say("second question");
  ok(await seen(`/maker\\/large answers/.test(${log}) && !/Working/.test(${log})`, 30_000) && toModels("second question") === "maker/large" && R.asked.length === 0, "HO-next-runs: its message is answered, with nothing more to choose", [await P.ev(log), toModels("second question")]);
  // (a model chosen in the menu of a chat that's there: the next new chat is offered it)
  const menu = async (name) => { await P.until(`!!document.querySelector("#agent-opts > .om-line")`); await press("#agent-opts > .om-line"); await P.until(`!!document.querySelector(".om-menu")`);
    await P.ev(`([...document.querySelectorAll(".om-menu button")].find((b) => b.textContent.startsWith(${JSON.stringify(name)})).click(), true)`); await P.until(`${who}.startsWith(${JSON.stringify(`Open model · ${name}`)})`); };
  await menu("Small One"); await say("third question"); await seen(`/maker\\/small answers/.test(${log}) && !/Working/.test(${log})`); await fresh();
  ok(await seen(`/^Open model · Small One/.test(${who})`) && toModels("third question") === "maker/small", "HO-next-menu: a new chat is on the model chosen last in a chat's own menu", [await P.ev(who), toModels("third question")]);
  // (a message that waits behind a running turn says which open model gets it, whichever is chosen meanwhile)
  { const LONG = "A model with a name far longer than any phone of ours is wid", L = H.models.add({ provider: "openrouter", model: "maker/long", name: LONG, key: KEY });
    const chat = H.chats.create("open").id; H.chats.set(chat, { model: A.id }); let go; hold = new Promise((r) => { go = r; });
    H.chats.send(chat, { id: "g1", text: "a question at work" }); await open(chat); await seen(`/Working/.test(${log})`); H.chats.send(chat, { id: "g2", text: "a question behind it" });
    const tag = text("#log .user.queued .tag"), at = (n) => `${tag} === ${JSON.stringify(`Queued: sent to ${n} when the current turn ends`)}`;
    ok(await seen(at("Small One")), "HO-goes-to: a message waiting behind a running turn says which open model gets it", await P.ev(tag));
    await menu("Large One"); ok(await seen(at("Large One")), "HO-goes-to-other: another one chosen while it waits: that one", await P.ev(tag)); await shot(P, "goes-to");
    H.chats.set(chat, { model: L.id }); await size(P, 390, 844, true); const named = await seen(at(LONG)), box = await P.ev(`(() => { const t = document.querySelector("#log .user.queued .tag"), r = t.getBoundingClientRect(), n = t.querySelector(".name"), end = t.querySelector(".goes-to").lastChild.getBoundingClientRect(); return { left: r.left, right: r.right, end: end.right, high: r.height, line: parseFloat(getComputedStyle(t).lineHeight) || 20, cut: n.scrollWidth > n.clientWidth && n.clientWidth > 30, title: n.title, wide: innerWidth }; })()`);
    ok(named && box.left >= 0 && box.right <= box.wide && box.end <= box.right + 1 && box.high < box.line * 1.6 && box.cut && box.title === LONG, "HO-goes-to-long: a long name is cut on a phone, and the line stays one line with its last words", box); await shot(P, "goes-to-long");
    { const at223 = async () => P.ev(`(() => { const t = document.querySelector("#log .user.queued .tag"), n = t.querySelector(".name"), log = document.querySelector("#log").getBoundingClientRect(), rs = [...t.querySelectorAll(".goes-to > span")].flatMap((s) => [...s.getClientRects()]); return { whole: n.scrollWidth <= n.clientWidth + 1 && n.getClientRects().length > 0 && n.getBoundingClientRect().width > 30, left: Math.min(...rs.map((r) => r.left)) - log.left, right: log.right - Math.max(...rs.map((r) => r.right)), wide: innerWidth, high: t.getBoundingClientRect().height }; })()`);
      const fits = (b) => b.whole && b.left >= 0 && b.right >= 0 && b.wide === 223, got = [];
      await size(P, 223, 480, true); got.push(await at223()); await shot(P, "goes-to-long-223"); H.chats.set(chat, { model: A.id }); const short = await seen(at("Small One")); got.push(await at223()); await shot(P, "goes-to-223");
      ok(short && got.every(fits), "HO-goes-to-narrow: on a very narrow screen the line wraps, with the whole name, short or long", got); }
    await size(P, 1280, 900); H.chats.set(chat, { model: Z.id }); await seen(at("Large One")); hold = null; go(); ok(await seen(`!document.querySelector("#log .user.queued") && !/Working/.test(${log})`, 30_000) && toModels("a question behind it") === "maker/large", "HO-goes-to-gets: …and it does", [toModels("a question behind it"), await P.ev(log)]);
    H.models.remove(L.id); await fresh(); }
  // (one taken away while the person writes: the offer stays, and what's wrong is said; with nothing written it's another)
  { const Y = H.models.add({ provider: "openrouter", model: "maker/brief", name: "Brief One", key: KEY });
    await settings(); await row("Agent", "open"); await P.until(`[...document.querySelectorAll("${D}option")].some((o) => o.textContent.includes("Brief One"))`); await row("Model", Y.id); await button("Save"); await say("fourth question"); await seen(`/maker\\/brief answers/.test(${log}) && !/Working/.test(${log})`);
    await fresh(); const offered = await seen(`/^Open model · Brief One/.test(${who})`);
    const box = async () => { if (!(await P.ev(`!!document.querySelector("#editor textarea")`))) { await press("#editor .mb-block"); await P.until(`!!document.querySelector("#editor textarea")`); } await P.ev(`(document.querySelector("#editor textarea").focus(), document.querySelector("#editor textarea").select(), true)`); };
    await box(); await P.send("Input.insertText", { text: "half a thought" }); await sleep(100);
    // (the page hears of it as its settings are opened)
    H.models.remove(Y.id); await settings(); await button("Cancel"); const gone = await seen(`${who} === "Open model · model removed on lite"`); await sleep(200);
    ok(offered && gone && await P.ev(who) === "Open model · model removed on lite", "HO-writes: the offered model taken away while the person writes: no other takes its place", [offered, gone, await P.ev(who)]);
    await box(); for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 }); await sleep(100); await fresh();
    ok(await seen(`/^Open model · (Large|Small) One/.test(${who})`), "HO-writes-not: …with nothing written, one that's there", await P.ev(who)); }
  // (sent before the page has reached its host: it's for the one the header named then, whatever the host turns out to have)
  const { identifier } = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const W = window.WebSocket; window.__held = []; window.__go = () => { window.__open = true; for (const f of window.__held.splice(0)) f(); };
    const H = class extends EventTarget { constructor(...a) { super(); this.a = a; this.readyState = 0; this.q = []; this.bt = "blob"; const go = () => { if (this.dead) return; const w = this.w = new W(...a); w.binaryType = this.bt; for (const t of ["open","message","close","error"]) w.addEventListener(t, (e) => { this.readyState = w.readyState; const n = t === "message" ? new MessageEvent(t, { data: e.data }) : t === "close" ? new CloseEvent(t, { code: e.code, reason: e.reason, wasClean: e.wasClean }) : new Event(t); this["on" + t]?.(n); this.dispatchEvent(n); }); }; if (window.__open) go(); else window.__held.push(go); }
      set binaryType(v) { this.bt = v; if (this.w) this.w.binaryType = v; } get binaryType() { return this.bt; } send(x) { this.w.send(x); } close(...a) { if (this.w) this.w.close(...a); else { this.dead = true; this.readyState = 3; } } get bufferedAmount() { return this.w?.bufferedAmount ?? 0; } get url() { return this.a[0]; } get protocol() { return this.w?.protocol ?? ""; } };
    for (const [k, v] of Object.entries({ CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 })) { H[k] = v; H.prototype[k] = v; } window.WebSocket = H; })()` });
  await P.ev(`(localStorage.removeItem("sb-host-chat-choice-v1"), true)`); await P.navigate(`${site}/agents/?speed=20&n=early`);
  await P.until(`!!document.querySelector('#threads .tnew-host[title="New chat on lite"]')`); await fresh();
  const named = await seen(`/^Claude Code/.test(${who})`), sentAs = await P.ev(who); await say("early words"); await sleep(300);
  const kept = await P.ev(`__held.length > 0 && !document.querySelector("#log .turn")`); await P.ev("(__go(), true)");
  ok(await seen(`${buttons} === "Install it (${mb} MB)|Another model…"`) && named && kept && /^Claude Code/.test(await P.ev(who)) && toModels("early words") === "" && R.asked.length === 0, "HO-early: sent while the host isn't reached yet: it stays with the one named then, and goes to no other model", [sentAs, kept, await P.ev(who), toModels("early words"), await P.ev(buttons), await P.ev(log)]);
  await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  // (one chosen in the menu under the message box is the person's: no later offer takes its place)
  await fresh(); await P.until(`/^Open model/.test(${who})`); await menu("Large One"); await menu("Small One");
  await P.ev(`(localStorage.removeItem("sb-host-chat-choice-v1"), true)`); await fresh(); await sleep(500);
  ok(/^Open model · Small One/.test(await P.ev(who)), "HO-menu: a model chosen in the menu stays, also when New chat is pressed again", await P.ev(who));
  H.models.remove(Z.id); await P.navigate(`${site}/agents/?speed=20&n=gone`); await P.until(`!!document.querySelector("#threads .thost .conn.on")`); await fresh();
  ok(await seen(`/^Open model · Small One/.test(${who})`), "HO-gone: that one removed there: the one the host still has", await P.ev(who));

  // (an answer to its agent's question waits: a next message doesn't take it along, and the page doesn't say that it does)
  { const its = H.chats.create("claude").id; H.chats.ask(its, [{ text: "Tea or coffee?" }]); H.chats.answer(its, "q1", { id: "tea", text: "tea" });
    for (let i = 0; i < 100 && H.chats.isRunning(its); i++) await sleep(50);
    H.chats.set(its, { agent: "open", model: A.id }); await open(its);
    ok(await seen(`/“tea” waits here\\. Small One gets it once you say so\\./.test(${log})`) && !(await P.ev(`/next message/.test(${log})`)), "HO-answer: an answer that waits goes by the button, and nothing else is promised", await P.ev(log));
    await press(`#log .turn:last-of-type [data-retry="same"]`);
    ok(await seen(`/maker\\/small answers/.test(${log}) && !/Working/.test(${log})`, 30_000) && toModels("tea").includes("maker/small"), "HO-answer-goes: …and there it goes", [await P.ev(log), toModels("tea")]); await fresh(); }

  // (its question dismissed, an answer goes to nobody: it isn't offered, nor counted with what waits behind it)
  for (const how of ["seen as it's dismissed", "opened after"]) { const words = how === "opened after" ? "water the garden" : "water the plants", its = H.chats.create("claude").id; H.chats.ask(its, [{ text: "Tea or coffee?" }]); H.chats.answer(its, "q1", { id: "tea2", text: "green tea" });
    for (let i = 0; i < 100 && H.chats.isRunning(its); i++) await sleep(50);
    H.chats.set(its, { agent: "open", model: A.id }); if (how !== "opened after") { await open(its); await seen(`/“green tea” waits here/.test(${log})`); }
    H.chats.dismiss(its, "q1"); if (how === "opened after") await open(its);
    ok(await seen(`/green tea/.test(${log}) && !/waits? here/.test(${log}) && !document.querySelector("#log [data-retry]")`), `HO-dismissed: an answer whose question was dismissed isn't offered (${how})`, [await P.ev(log), await P.ev(buttons)]);
    H.chats.paused = "the host is restarting"; H.chats.send(its, { id: "b1", text: words }); H.chats.paused = null;
    ok(await seen(`/“${words}” waits here\\. Small One gets it once you say so, or with your next message\\./.test(${log})`), "…and what waits behind it is offered alone", await P.ev(log));
    await press(`#log [data-retry="same"]`); ok(await seen(`/maker\\/small answers/.test(${log}) && !/Working/.test(${log})`, 30_000) && toModels(words) === "maker/small" && toModels("green tea") === "", "…and goes alone", [toModels(words), toModels("green tea")]); await fresh(); }
  // (what waits is counted as it goes: an answer that waits behind goes with a next message, one whose own turn failed before
  //  another did goes with none)
  { const its = H.chats.create("claude").id, idle = async (id = its) => { await sleep(100); for (let i = 0; i < 100 && H.chats.isRunning(id); i++) await sleep(50); }; H.chats.ask(its, [{ text: "Red or blue?" }]);
    H.chats.send(its, { id: "w1", text: "paint the door" }); await idle(); H.chats.set(its, { agent: "open", model: A.id });
    H.chats.paused = "the host is restarting"; H.chats.answer(its, "q1", { id: "w2", text: "blue" }); H.chats.paused = null; await open(its);
    ok(await seen(`/“paint the door” and 1 more wait here\\. Small One gets them once you say so, or with your next message\\./.test(${log})`), "HO-answer-behind: an answer that waits behind the message: the next message takes both, and it says so", await P.ev(log));
    await say("and the window"); ok(await seen(`/maker\\/small answers/.test(${log}) && !/Working/.test(${log})`, 30_000) && ["paint the door", "blue", "and the window"].every((w) => toModels(w).includes("maker/small")), "…and it does", asked.at(-1)?.text.slice(-600));
    const two = H.chats.create("claude").id; H.chats.ask(two, [{ text: "Oak or pine?" }]); H.chats.answer(two, "q1", { id: "o1", text: "oak, please" }); await idle(two);
    H.chats.send(two, { id: "o2", text: "sand the table" }); await idle(two); H.chats.set(two, { agent: "open", model: A.id }); await open(two);
    ok(await seen(`/“sand the table” waits here\\. Small One gets it once you say so, or with your next message\\./.test(${log})`), "HO-count: an answer whose turn failed before the last one isn't promised: its question is open again", await P.ev(log));
    await press(`#log .turn:last-of-type [data-retry="same"]`); ok(await seen(`/maker\\/small answers/.test(${log}) && !/Working/.test(${log})`, 30_000) && toModels("sand the table") === "maker/small" && toModels("oak, please") === "", "…and what is promised goes", [toModels("sand the table"), toModels("oak, please")]); }
  // (two models of one name: the chat gets the other between the press and its release)
  { const [T1, T2] = ["one", "two"].map((m) => H.models.add({ provider: "openrouter", model: `twin/${m}`, name: "Twin", key: KEY })), its = H.chats.create("claude").id;
    H.chats.send(its, { id: "t1", text: "for one of the twins" }); await sleep(300); H.chats.set(its, { agent: "open", model: T1.id }); await open(its); await seen(`${buttons} === "Send it to Twin|Another model…"`); await settings(); await button("Cancel"); await seen(`!document.querySelector("${D}")`);
    const [x, y] = await P.ev(`(() => { const r = document.querySelector('#log .turn:last-of-type [data-retry="same"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`), mouse = (type) => P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    await mouse("mousePressed"); H.chats.set(its, { model: T2.id }); await sleep(500); await mouse("mouseReleased"); await sleep(700);
    ok(toModels("for one of the twins") === "" && !H.chats.isRunning(its) && await P.ev(buttons) === "Send it to Twin|Another model…", "HO-twins: another model of the same name chosen while the button is pressed: neither has it, and it's asked again", [toModels("for one of the twins"), await P.ev(buttons)]);
    await press(`#log .turn:last-of-type [data-retry="same"]`); ok(await seen(`/twin\\/two answers/.test(${log})`, 30_000) && toModels("for one of the twins") === "twin/two", "…pressed again, that one has it", toModels("for one of the twins"));
    // (a command has a turn of its own: another model chosen in that one, and what was to follow it waits)
    // (what is queued stands below the turn: the buttons are looked for in the whole log)
    const all = `[...document.querySelectorAll("#log .retry")].map((b) => b.textContent).join("|")`, last = H.chats.create("claude").id; H.chats.send(last, { id: "c1", text: "/compact" }); H.chats.send(last, { id: "c2", text: "then this one" }); await sleep(300); H.chats.set(last, { agent: "open", model: T1.id }); await open(last);
    await seen(`/“\\/compact” and 1 more wait here/.test(${log})`); const was = H.chats.retry; H.chats.retry = function (...a) { H.chats.retry = was; const r = was.apply(this, a); H.chats.set(last, { model: A.id }); return r; };
    await press(`#log [data-retry="same"]`);
    ok(await seen(`/“then this one” waits here\\. Small One gets it once you say so, or with your next message\\./.test(${log}) && ${all} === "Send it to Small One|Another model…"`) && toModels("then this one") === "", "HO-rest: both were to go to one model, and another is chosen as the first runs: the second waits, and it's asked whose it is", [await P.ev(log), await P.ev(all), toModels("then this one")]);
    await shot(P, "offer-wide-9-rest");
    await press(`#log [data-retry="same"]`); ok(await seen(`/maker\\/small answers/.test(${log}) && !/Working/.test(${log})`, 30_000) && toModels("then this one") === "maker/small", "…and it goes there once pressed", toModels("then this one"));
    // (an open model, and none chosen)
    const none = H.chats.create("claude").id; H.chats.send(none, { id: "n1", text: "to whom" }); await sleep(300); H.chats.set(none, { agent: "open", model: "" }); await open(none);
    ok(await seen(`${buttons} === "Choose a model…" && /“to whom” waits here\\. No model is chosen yet\\./.test(${log})`), "HO-no-model: no model chosen: it says so, and offers to choose one, not to send", [await P.ev(buttons), await P.ev(log)]); await shot(P, "offer-wide-9-none");
    await press(`#log .turn:last-of-type [data-retry="same"]`); ok(await seen(`!!document.querySelector("${D}select")`) && toModels("to whom") === "", "…which it does"); await button("Cancel");
    H.models.remove(T1.id); H.models.remove(T2.id); await fresh(); }

  // ---- one chosen that isn't there: that's the yes, with its size in view
  await settings(); await row("Agent", "codex"); await P.until(`/a download of/.test(${text(D)})`); await button("Save");
  ok(await seen(`${who} === "Codex · not installed here on lite"`) && R.asked.length === 0, "HO-chosen: chosen by the person: it stays, and nothing is downloaded yet", [await P.ev(who), R.asked]);
  ok(await visibleWarning("Codex"), "HO-visible-Codex: Codex and its installation warning are in sight under the message box");
  await say("write a haiku");
  ok(await seen(`/haiku/.test(${text("#log .turn:last-of-type")}) && !/Working|Install it/.test(${log})`, 60_000) && !!H.programs.find("codex") && await P.ev(`!document.querySelector("#log .retry")`), "HO-chosen-runs: its first message installs it, with no second question", await P.ev(log));
  ok(await seen(`!/not installed/.test(${who})`), "HO-there: …and the header says so no more", await P.ev(who));
  await fresh();
  ok(await seen(`/^Codex/.test(${who}) && !/not installed/.test(${who})`), "HO-ready: a new chat is on it now", await P.ev(who));
  ok(!H.programs.find("claude"), "HO-only: Claude Code was never installed"); void A;
  // (a chat that's there already, on the program that isn't: another model of it saved, with the size in view)
  { const E = H.chats.create("claude"); await open(E.id); await P.until(`/not installed here/.test(${who})`); await settings();
    const other = await P.ev(`[...[...document.querySelectorAll("${D}.hcs-row")].find((r) => r.firstChild.textContent === "Model").querySelectorAll("option")].map((o) => o.value).at(-1)`);
    await row("Agent", "codex"); await row("Agent", "claude"); await row("Model", other); await P.until(`/a download of/.test(${text(D)})`); await button("Save"); await P.until(`!document.querySelector("${D}select")`); await say("write a limerick");
    ok(await seen(`/limerick/.test(${text("#log .turn:last-of-type")}) && !/Working|Install it/.test(${log})`, 60_000) && !!H.programs.find("claude"), "HO-saved-runs: saved with its size in view, only its model another: that's the yes too", [other, await P.ev(log)]); }
  ok(!P.errors.length, "HO-errors: no error in the page", P.errors);
} catch (e) { ok(false, "stopped early", String(e?.stack ?? e).slice(0, 600)); }
finally { try { H.stop(); } catch {} provider.stop(true); R.stop(); server.kill(); await B.close(); }
done();
