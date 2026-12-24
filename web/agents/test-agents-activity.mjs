// ci: web-artifacts.2 order=31 runner=bun chrome
// What runs, and what can wake the person's agents (activity/view.ts, page/activity.ts), in headless Chromium against two
// assembled hosts whose agents propose with their own tools: a proposal counted in the sidebar and said over its chat's
// message box; read whole, its hidden characters written out, before it can be approved, by the person's own click only,
// and only as it was read; declined; one line a chat in the overview, each thing in the chat's own list: run now, deleted
// after it's asked; everything paused and resumed; the budget raised, set and put back; a running turn stopped; an agent's
// markup makes no element; a computer that stops is shown as it was, with nothing to press; one forgotten leaves nothing.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-activity.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-activity-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder with a project in it, removed at the end unless KEEP=1; its own folder inside that
//  home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-acthome-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
process.env.STUB_REQUESTS = join(home, "requests.jsonl");
process.env.STUB_HOLD = join(home, "hold");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
// (what the test does before one of the page's calls is answered)
const before = {}, call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { await before[name]?.(raw); return call0.call(this, name, raw, ctx); };
let H = startHost({ ...hostOpts, port: 0 });
const home2 = mkdtempSync(join(tmpdir(), "sb-agents-acthome2-"));
const H2 = startHost({ ...hostOpts, dir: join(home2, ".sagebrush-host"), name: "workshop", home: home2, work: join(home2, "work"), port: 0 });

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
  let confirmed = "", leaveAsked = 0, sees = null, answerMe = {};
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Fetch.requestPaused") cdp.send(JSON.stringify({ id: ++n, method: "Fetch.fulfillRequest", params: { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "application/json" }, { name: "cache-control", value: "no-store" }], body: Buffer.from(JSON.stringify(answerMe)).toString("base64") } }));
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
  // (window.lag: so many ms for each message from a computer to come in, in their order)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const W = WebSocket; let left = 0; window.lag = 0; window.WebSocket = class extends W { constructor(...a) { super(...a); this.addEventListener("message", (e) => { if (e.late || (!window.lag && !left)) return; e.stopImmediatePropagation(); left++; setTimeout(() => { left--; const x = new MessageEvent("message", { data: e.data, origin: e.origin }); x.late = true; this.dispatchEvent(x); }, Math.max(window.lag, 1)); }); } }; })()` });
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

  // ---- the agents: three on the first computer, one on the second, each with a turn behind it
  const paired = async (h) => { const p = h.pairingLink(); return (await pairedClient({ url: `ws://127.0.0.1:${h.transport.loopbackPort}/sagebrush`, hostId: h.transport.keys.id, hostKey: h.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: p.code })).client; };
  const agent = async (h, c, handle, tags) => {
    const id = (await c.call("chat.create", { agent: "claude", title: handle })).result.conversation.id;
    await c.call("messages.set", { conversation: id, handle, tags });
    await c.call("chat.send", { conversation: id, id: `m-${handle}-000001`, text: "echo hello" });
    for (let i = 0; i < 200 && !(h.chats.get(id)?.last > 0 && !h.chats.get(id).running); i++) await sleep(50);
    return { id, call: async (name, args) => { const r = await h.tools.call(id, name, args); if (r.isError) throw new Error(`${name}: ${r.text}`); return r.text; } };
  };
  const [c1, c2] = [await paired(H), await paired(H2)];
  const nightly = await agent(H, c1, "nightly", []), docs = await agent(H, c1, "docs", []), far = await agent(H2, c2, "faraway", []);
  const verb = async (c, m, p = {}) => { const r = await c.call(m, p); if (r.error) throw new Error(`${m}: ${r.error.message}`); return r.result; };
  const every = { kind: "interval", minutes: 60 };
  const propose = async (a, x, replaces) => /s[0-9a-f]{8}/.exec(await a.call("sensor_propose", { schedule: every, ...x, ...(replaces ? { replaces } : {}) }))[0];
  const ID = H.transport.keys.id, ID2 = H2.transport.keys.id;

  const text = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`);
  const D = "dialog.act-dlg ", has = (q, re, ms) => seen(`${re}.test(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`, ms);
  /** the person's own click (what a script's click isn't), on the button whose key starts so */
  const at = (q) => ev(`(() => { const e = document.querySelector(${JSON.stringify(q)}); if (!e || e.disabled) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  const mouse = async (q) => { const p = await at(q); if (!p) return false; for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: p[0], y: p[1], button: "left", clickCount: 1 }); return true; };
  const key = (k) => `${D}[data-key^="${k}"]`;
  const press = async (k) => (await seen(`!!document.querySelector(${JSON.stringify(key(k))}) && !document.querySelector(${JSON.stringify(key(k))}).disabled`, 5000)) && mouse(key(k));
  const said = (re, ms) => has(D + ".act-said", re, ms), body = () => text(D + ".act-body");
  const shut = async () => { await press("close"); await until(`!document.querySelector("dialog.act-dlg")`); };

  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
  await go(`${origin}/agents/?speed=20&next=1`);
  exceptions = [];
  ok("A-none", await ev(`document.querySelector("#activity-btn").hidden && document.querySelector("#chat-activity").hidden && document.querySelector("#activity-strip").hidden`), "no computer paired: nothing of it on the page");
  for (const [h, name] of [[H, "lab box"], [H2, "workshop"]]) {
    await go(`${origin}/agents/?speed=20&n=${name.length}#${h.transport.pairing().query}`);
    await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
    await ev(`document.querySelector("dialog[open] .sb-yes").click()`);
    await until(`new RegExp(${JSON.stringify(name)}).test(document.querySelector("#threads").innerText)`, 15000);
  }
  await until(`!document.querySelector("dialog[open]")`, 10000).catch(() => ev(`document.querySelector("dialog[open]").close()`));

  // ---- a proposal: counted, and said in its chat
  const HID = "echo start # all well\u2028\u202e\necho '<img src=x onerror=window.pwned=1>'\n" + Array.from({ length: 60 }, (_, i) => `echo line ${i} ${" ".repeat(i === 40 ? 400 : 1)}end${i}`).join("\n");
  const ping = await propose(nightly, { kind: "script", title: "<b>Night</b> report", purpose: "Says how the night went. <img src=x onerror=window.pwned=1>", language: "sh", script: HID });
  ok("A-count", await seen(`document.querySelector("#activity-btn .bcount").textContent === "1" && !document.querySelector("#activity-btn .bcount").hidden`), "the sidebar's button says one waits", await ev(`document.querySelector("#activity-btn").title`));
  ok("A-lazy", !(await ev(`performance.getEntriesByType("resource").some((x) => x.name.includes("/agents/activity.js"))`)), "its file isn't fetched before it's opened");
  await ev(`document.querySelector('#threads [data-thread="${docs.id}"]').click()`);
  ok("A-other", await seen(`document.querySelector("#threads .thread.on")?.dataset.thread === ${JSON.stringify(docs.id)}`) && await ev(`document.querySelector("#activity-strip").hidden && document.querySelector("#chat-activity").hidden`), "another chat says nothing of it");
  await ev(`document.querySelector('#threads [data-thread="${nightly.id}"]').click()`);
  ok("A-strip", await has("#activity-strip", /wants “<b>Night<\/b> report” to run by itself/) && await ev(`!document.querySelector("#activity-strip b") && !document.querySelector("#chat-activity").hidden`), "its own chat says so over the message box, as text", await text("#activity-strip"));
  await shot("strip");

  // ---- read whole, then approved, by the person only
  await mouse("#activity-strip button");
  ok("A-review", await has(D + ".act-ask.open", /The whole script, 62 lines/), "Review opens it there", await body());
  const shown = await text(D + ".act-code");
  ok("A-whole", /end0/.test(shown) && /end59/.test(shown) && /as you, with your files/.test(await body()) && /every hour; next /.test(await body()) && /Says how the night went\. <img/.test(await body()), "every line of it, when it runs and as whom", await body());
  ok("A-hidden", /# all wellU\+2028U\+202E/.test(shown) && /2 characters in it don't show/.test(await body()), "what doesn't show is written out, a line separator too", shown.slice(0, 200));
  ok("A-wrapped", await ev(`(() => { const e = document.querySelector("dialog.act-dlg .act-code"); return e.scrollWidth <= e.clientWidth + 1; })()`), "nothing of it is off to the side, long gaps too");
  ok("A-inert", !(await ev(`!!window.pwned || !!document.querySelector("dialog.act-dlg img, dialog.act-dlg .act-ask b b")`)), "an agent's markup is text");
  await shot("review");
  await ev(`document.querySelector(${JSON.stringify(key("yes"))}).click()`); await sleep(400);
  ok("A-person", (await verb(c1, "sensor.pending")).proposals.length === 1, "a script's click on Approve approves nothing");
  // (it changes while it's read)
  await propose(nightly, { kind: "script", title: "Night report", purpose: "Says how the night went.", language: "sh", script: "touch \"$HOME/../changed\"\necho '{\"wake\": true, \"summary\": \"fine\"}'" }, ping);
  ok("A-changed", await said(/has changed\. Review it again/) && await ev(`!document.querySelector(${JSON.stringify(key("yes"))})`), "it changed while it was read: folded, to be read again", await body());
  await press("read"); await has(D + ".act-ask.open", /The whole script, 2 lines/);
  await press("yes");
  ok("A-approved", await said(/Approved “Night report”/) && (await verb(c1, "sensor.pending")).proposals.length === 0, "Approve approves what was shown", await text(D));
  ok("A-gone", await seen(`document.querySelector("#activity-btn .bcount").hidden && document.querySelector("#activity-strip").hidden`), "nothing waits any more: the count and the line go");
  ok("A-list", await has(D + ".act-body", /Night report", every hour/), "it's in the chat's list", await body());

  // ---- one of the list
  await press(`row ${ID}/${ping}`);
  ok("A-facts", await has(D + ".act-more", /Wakes\s+0 in the last 24 hours/), "a line opens in place, with its facts", await text(D + ".act-more"));
  await press(`run ${ID}/${ping}`);
  ok("A-run", await said(/Started|as soon as it can/) && await has(D + ".act-more", /Last\s+woke, just now/, 15000), "Run now runs it, and the list says what came of it", await text(D + ".act-more"));
  await shot("chat-list");
  const v2 = await propose(nightly, { kind: "script", title: "Night report", purpose: "", language: "sh", script: "echo two" }, ping);
  ok("A-version", v2 === ping && await has(D + ".act-ask", /proposed a new version of this/), "a new version says it's one", await body());
  await press("no");
  ok("A-declined", await said(/The version you approved before still runs/) && (await verb(c1, "sensor.list")).items.some((i) => i.id === ping && i.state === "active"), "declined: the approved one runs on", await text(D));
  await press(`ask ${ID}/${ping}`);
  ok("A-sure", await has(D + ".act-more", /It stops, and won't wake the agent again/) && await ev(`document.activeElement?.dataset.key?.startsWith("keep")`) && (await verb(c1, "sensor.list")).items.some((i) => i.id === ping), "Delete asks first, with Keep under the caret");
  await press(`keep ${ID}/${ping}`);
  await shut();

  // ---- the overview: both computers, one line a chat
  const p2 = await propose(far, { kind: "prompt", title: "Morning plan", prompt: "Plan the day.\n\nThen begin." });
  await docs.call("watch", { kind: "time", in_minutes: 600, note: "look again" });
  await ev(`(document.querySelector("#side-board").click(), true)`);
  await mouse("#activity-btn");
  ok("A-all", await has(D + ".act-body", /Waiting for you[^]*Morning plan[^]*lab box[^]*nightly[^]*workshop/, 10000), "one window over both computers, what waits first", await body());
  ok("A-words", /of \d+ wakes used in 24 hours/.test(await body()), "each says how much may wake its agents");
  await shot("overview"); await shot("overview-phone", 390, 780, true); await wide();
  await press("read"); 
  ok("A-prompt", await has(D + ".act-ask.open", /this prompt is sent to [^]*on workshop by itself[^]*The whole prompt, 3 lines/), "a prompt says it's sent, and that each time starts a turn", await body());
  await press("yes");
  ok("A-prompt-on", await said(/Approved “Morning plan”/) && (await verb(c2, "sensor.list")).items.some((i) => i.id === p2 && i.state === "active"), "approved on its own computer", await text(D));

  // ---- a computer's wake-ups
  const menu = async (item) => { await press(`menu ${ID}`); return press(`menu ${ID} ${item}`); };
  await menu("Pause");
  ok("A-pause", await has(`${D}[data-host="${ID}"]`, /Wake-ups on lab box are paused/) && (await verb(c1, "sensor.list")).paused && !(await verb(c2, "sensor.list")).paused, "one computer's wake-ups paused, and said", await body());
  await press(`pause ${ID}`);
  ok("A-resume", await seen(`!/are paused/.test(document.querySelector("dialog.act-dlg .act-body").innerText)`) && !(await verb(c1, "sensor.list")).paused, "and on again");
  const was = (await verb(c1, "sensor.list")).budget.limit;
  await menu("Allow");
  ok("A-raise", await said(/50 more/) && (await verb(c1, "sensor.list")).budget.limit === was + 50, "50 more for a day");
  await menu("Wakes");
  ok("A-daily-box", await seen(`document.activeElement?.dataset.key === ${JSON.stringify(`daily ${ID}`)}`), "a number of the person's: the box has the caret");
  await send("Input.insertText", { text: "7x" }); await press(`set ${ID}`);
  ok("A-daily-bad", await said(/whole number/) && (await verb(c1, "sensor.list")).budget.daily === null, "what isn't a number is refused, and stays to be put right", await ev(`document.querySelector(${JSON.stringify(key("daily"))})?.value`));
  await ev(`(() => { const e = document.querySelector(${JSON.stringify(key("daily"))}); e.focus(); e.select(); })()`); await send("Input.insertText", { text: "7" }); await press(`set ${ID}`);
  ok("A-daily", await said(/At most 7 wakes a day/) && (await verb(c1, "sensor.list")).budget.daily === 7, "set");
  await menu("Set the number");
  ok("A-formula", await said(/sets its number/) && (await verb(c1, "sensor.list")).budget.daily === null, "and given back");

  // ---- what runs now
  writeFileSync(process.env.STUB_HOLD, "a long one");
  await verb(c1, "chat.send", { conversation: docs.id, id: "m-long-0000001", text: "echo a long one" });
  if (await seen(`/Running now[^]*docs/.test(document.querySelector("dialog.act-dlg .act-body").innerText)`, 8000)) {
    ok("A-running", await ev(`document.querySelector("#activity-btn").classList.contains("on")`), "a turn that runs is listed, and the button is lit");
    await press(`stop ${docs.id}`);
    ok("A-stop", await seen(`!/Running now/.test(document.querySelector("dialog.act-dlg .act-body").innerText)`, 15000), "Stop stops it", await body());
  } else ok("A-running", false, "a turn that runs is listed", await body());
  rmSync(process.env.STUB_HOLD, { force: true });

  // ---- to a chat, from the board
  await press(`chat ${ID}/${nightly.id}`);
  ok("A-chat", await has(D + ".act-title", /nightly/), "a chat's line opens its own list", await text(D + ".act-title"));
  await press("chat");
  ok("A-open", await seen(`!document.querySelector("dialog.act-dlg") && !document.body.classList.contains("board-on") && document.querySelector("#threads .thread.on")?.dataset.thread === ${JSON.stringify(nightly.id)}`), "and the chat itself, over the board that was shown");
  await mouse("#chat-activity");
  await press(`row ${ID}/${ping}`); await press(`ask ${ID}/${ping}`); await press(`end ${ID}/${ping}`);
  ok("A-delete", await said(/Deleted/) && !(await verb(c1, "sensor.list")).items.some((i) => i.id === ping && !i.state.startsWith("ended")) && await seen(`document.querySelector("#chat-activity").hidden`), "deleted: gone from the list, and the chat's button with it", await body());

  // ---- a computer that stops
  await press("all");
  await H2.stop();
  ok("A-off", await has(`${D}[data-host="${ID2}"]`, /workshop isn't connected\. This is how it last was[^]*faraway/, 15000) && !(await ev(`!!document.querySelector('dialog.act-dlg [data-key="menu ${ID2}"]')`)), "one that stopped is shown as it last was", await body());
  await press(`chat ${ID2}/${far.id}`); await press(`row ${ID2}/${p2}`);
  ok("A-off-acts", await ev(`[...document.querySelectorAll("dialog.act-dlg .act-more button")].length > 0 && [...document.querySelectorAll("dialog.act-dlg .act-more button")].every((b) => b.disabled)`), "with nothing of it to press");
  await shut();
  ok("A-page", exceptions.length === 0, "nothing of it threw on the page", exceptions);

  // ---- signed out
  await mouse("#activity-btn"); await until(`!!document.querySelector("dialog.act-dlg")`);
  await ev(`(localStorage.removeItem("sb-hosts-v1"), window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-v1" })), true)`);
  ok("A-forgotten", await seen(`document.querySelector("#activity-btn").hidden && !/nightly|faraway|Morning plan/.test(document.querySelector("dialog.act-dlg")?.innerText ?? "")`), "the computers forgotten, in another tab: nothing of theirs is left in it", await text(D));

  console.log(fails ? `${fails} of ${checks} FAILED` : `all ${checks} pass`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  try { await H.stop(); } catch {}
  try { await H2.stop(); } catch {}
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") for (const d of [home, home2]) rmSync(d, { recursive: true, force: true });
}
process.exit(code);
