// ci: web-artifacts.2 order=31 runner=bun chrome
// What runs, and what can wake the person's agents (activity/view.ts, page/activity.ts), in headless Chromium against two
// assembled hosts whose agents propose with their own tools: a proposal counted in the sidebar and said over its chat's
// message box; read whole, its hidden characters written out, before it can be approved, by the person's own click only,
// and only as it was read; declined; one line a chat in the overview, each thing in the chat's own list: run now, deleted
// after it's asked; everything paused and resumed; the budget raised, and its number changed in the computer's own window; a running turn stopped; an agent's
// markup makes no element; a computer that stops is shown as it was, with nothing to press; one forgotten leaves nothing.
// What it says is what the computer does: the budget with what was raised, the next runs, a paused version, a wake kept.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-activity.mjs
import "../own-home.mjs";
import { nextAllowed } from "../../host/src/sensors/schedule.ts";
import { when } from "./window/window.ts";
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
const before = {}, after = {}, gone = new Set(), call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { await before[name]?.(raw); const a = await call0.call(this, gone.has(name) ? "none.such" : name, raw, ctx); return after[name]?.(a, raw) ?? a; };
let H = startHost({ ...hostOpts, port: 0 });
writeFileSync(join(home, "held.txt"), "one\n");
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
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const W = WebSocket; let left = 0; window.lag = 0; window.WebSocket = class extends W { constructor(...a) { super(...a); (window.socks ??= []).push(this); this.addEventListener("message", (e) => { if (e.late || (!window.lag && !left)) return; e.stopImmediatePropagation(); left++; setTimeout(() => { left--; const x = new MessageEvent("message", { data: e.data, origin: e.origin }); x.late = true; this.dispatchEvent(x); }, Math.max(window.lag, 1)); }); } }; })()` });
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
  const key = (k) => `${D}[data-key^="${k}"]`;
  /** the first computer's lists asked for again by the page, as after a change there */
  const activityAgain = async () => { let n = 0; const was = before["sensor.pending"]; before["sensor.pending"] = () => { n++; }; H.watches.setPaused(true); H.watches.setPaused(false); for (let i = 0; i < 60 && !n; i++) await sleep(50); before["sensor.pending"] = was; await sleep(400); };
  const press = async (k) => (await seen(`!!document.querySelector(${JSON.stringify(key(k))}) && !document.querySelector(${JSON.stringify(key(k))}).disabled`, 5000)) && mouse(key(k));
  const said = (re, ms) => has(D + ".win-said", re, ms), body = () => text(D + ".win-body");
  const shut = async () => { await press("close"); await until(`!document.querySelector("dialog.win")`); };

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
  ok("A-not-yet", await ev(`/^0 wake-ups, 1 waits for you: what can start this agent by itself$/.test(document.querySelector("#chat-activity").title)`), "what isn't approved can't wake it yet", await ev(`document.querySelector("#chat-activity").title`));
  await shot("strip");

  // ---- read whole, then approved, by the person only
  await mouse("#activity-strip button");
  ok("A-review", await has(D + ".act-ask.open", /The whole script, 62 lines/), "Review opens it there", await body());
  const shown = await text(D + ".win-code");
  ok("A-whole", /end0/.test(shown) && /end59/.test(shown) && /as you, with your files/.test(await body()) && /every hour; next /.test(await body()) && /Says how the night went\. <img/.test(await body()), "every line of it, when it runs and as whom", await body());
  ok("A-hidden", /# all wellU\+2028U\+202E/.test(shown) && /2 characters in it don't show/.test(await body()), "what doesn't show is written out, a line separator too", shown.slice(0, 200));
  ok("A-wrapped", await ev(`(() => { const e = document.querySelector("dialog.win .win-code"); return e.scrollWidth <= e.clientWidth + 1; })()`), "nothing of it is off to the side, long gaps too");
  ok("A-inert", !(await ev(`!!window.pwned || !!document.querySelector("dialog.win img, dialog.win .act-ask b b")`)), "an agent's markup is text");
  await shot("review");
  await ev(`document.querySelector(${JSON.stringify(key("yes"))}).click()`); await sleep(400);
  ok("A-person", (await verb(c1, "sensor.pending")).proposals.length === 1, "a script's click on Approve approves nothing");
  // (it changes while it's read)
  await propose(nightly, { kind: "script", title: "Night report", purpose: "Says how the night went.", language: "sh", script: "touch \"$HOME/../changed\"\necho '{\"wake\": true, \"summary\": \"fine\"}'" }, ping);
  ok("A-changed", await said(/has changed\. Review it again/) && await ev(`!document.querySelector(${JSON.stringify(key("yes"))})`), "it changed while it was read: folded, to be read again", await body());
  await press("read"); await has(D + ".act-ask.open", /The whole script, 2 lines/);
  // (read, and taken back by its agent)
  const back = await propose(nightly, { kind: "script", title: "Second try", purpose: "", language: "sh", script: "echo 1\necho 2\n", schedule: { kind: "daily", times: ["09:00", "17:30"], timezone: "Asia/Kathmandu" } });
  await press(`read ${ID}/${back}`); await has(D + ".act-ask.open", /Second try/);
  ok("A-lines", /The whole script, 2 lines/.test(await body()), "a line's end at the end of a script isn't one more line", await body());
  const times = await text(D + "[data-runs]");
  ok("A-zone", /^daily at 09:00, 17:30 \(Asia\/Kathmandu\); next, in your time: [^;]*\b\d\d:\d\d; [^;]*\d\d:\d\d; [^;]*\d\d:\d\d$/.test(times) && !/[AP]M/.test(times), "a schedule in another time zone: its next runs are said to be in the person's own, on the same clock", times);
  await nightly.call("sensor_delete", { id: back });
  ok("A-back", await said(/“Second try” doesn't wait any more: its agent took it back[^]*Nothing was approved here/), "taken back while it's read: said", await text(D));
  await press("read"); await has(D + ".act-ask.open", /The whole script, 2 lines/);
  await press("yes");
  ok("A-approved", await said(/Approved “Night report”/) && (await verb(c1, "sensor.pending")).proposals.length === 0, "Approve approves what was shown", await text(D));
  ok("A-gone", await seen(`document.querySelector("#activity-btn .bcount").hidden && document.querySelector("#activity-strip").hidden`), "nothing waits any more: the count and the line go");
  ok("A-list", await has(D + ".win-body", /Night report", every hour/), "it's in the chat's list", await body());

  await press(`row ${ID}/${ping}`); await has(D + ".act-more", /Next/);
  ok("A-own-zone", !/your time/.test(await body()), "an hourly one has no zone to speak of", await body());
  // (one paused by the person, and a file that isn't there yet)
  const watching = await nightly.call("watch", { kind: "file", path: "~/work/app.log", regex: "ERROR.*" });
  await verb(c1, "sensor.suspend", { id: ping });
  ok("A-by-you", await has(D + ".act-more", /State\s+paused by you/), "paused by the person: said to them", await text(D + ".act-more"));
  ok("A-awaits", await has(D + ".win-body", /app\.log[^]*waiting for the file/, 30000) && !/failing/.test(await body()), "a watched file that isn't there yet is waited for, not failing", [watching, await body()]);
  await press("all");
  // (what can wake a chat: at the end of its line, or, once something woke it, in the title of its name by the picture)
  const canWake = (id, re) => seen(`(() => { const e = document.querySelector(${JSON.stringify(`${D}[data-key="chat ${ID}/`)} + ${JSON.stringify(id)} + '"]'); return ${re}.test(e?.querySelector(".act-when")?.innerText ?? e?.title ?? ""); })()`);
  const line = `${D}[data-key="chat ${ID}/${nightly.id}"] .act-when`;
  ok("A-can", await canWake(nightly.id, /1 paused · 1 can wake it/) && !(await ev(`!!document.querySelector(${JSON.stringify(line + " .bad")})`)) && await ev(`document.querySelector("#chat-activity span").textContent === "1" && /^1 wake-up, 1 paused: /.test(document.querySelector("#chat-activity").title)`), "the paused one isn't counted as able to wake it", [await text(line), await ev(`document.querySelector("#chat-activity").title`)]);
  await verb(c1, "sensor.resume", { id: ping }); await press(`chat ${ID}/${nightly.id}`);
  for (const i of (await verb(c1, "sensor.list")).items.filter((i) => i.source === "watch" && i.conversation === nightly.id)) await verb(c1, "sensor.end", { id: i.id });

  // ---- one of the list
  await press(`row ${ID}/${ping}`);
  ok("A-facts", await has(D + ".act-more", /Wakes\s+0 in the last 24 hours/), "a line opens in place, with its facts", await text(D + ".act-more"));
  await press(`run ${ID}/${ping}`);
  ok("A-run", await said(/Started|as soon as it can/) && await has(D + ".act-more", /Last\s+woke, just now/, 15000), "Run now runs it, and the list says what came of it", await text(D + ".act-more"));
  await press(`runs ${ID}/${ping}`);
  ok("A-runs-list", await seen(`/you ran it/.test(document.querySelector("dialog.win .act-runs li")?.innerText ?? "") && /woke its agent: fine/.test(document.querySelector("dialog.win .act-runs li").innerText) && !/[AP]M/.test(document.querySelector("dialog.win .act-runs li").innerText)`), "its last runs, and what each said", await body());
  const ran = await ev(`document.querySelectorAll("dialog.win .act-runs li").length`);
  await verb(c1, "sensor.run", { id: ping });
  ok("A-runs-more", await seen(`document.querySelectorAll("dialog.win .act-runs li").length === ${ran + 1}`), "it ran again: the runs shown say so");
  // (a wake at one time and an end, both in another year)
  {
    const far = new Date(new Date().getFullYear() + 1, 0, 2, 12, 34).getTime(), y = String(new Date(far).getFullYear()), utc = new Date(far).toISOString();
    after["sensor.list"] = (a) => ({ ...a, result: { ...a.result, items: a.result.items.map((i) => (i.id === ping ? { ...i, what: `at ${utc.slice(0, 10)} ${utc.slice(11, 16)} UTC`, until: far } : i)) } });
    await verb(c1, "sensor.run", { id: ping });
    ok("A-year", await has(D + ".act-more", new RegExp(`Ends\\s+\\w+, Jan 2, ${y}, 12:34`)) && new RegExp(`Jan 2, ${y}, 12:34`).test(await text(`${D}.act-row[aria-expanded="true"] .act-t`)), "a time in another year says which", [await text(`${D}.act-row[aria-expanded="true"]`), await text(D + ".act-more")]);
    delete after["sensor.list"];
    await verb(c1, "sensor.run", { id: ping });
    await seen(`!/${y}/.test(document.querySelector("dialog.win .act-more")?.innerText ?? "")`);
  }
  await press(`spec ${ID}/${ping}`);
  ok("A-script", await has(D + ".act-more pre", /touch "\$HOME\/\.\.\/changed"/) && /As you approved it/.test(await text(D + ".act-more")) && !(await ev(`!!document.querySelector("dialog.win .act-runs")`)), "the script as it was approved, whole, in the runs' place", await text(D + ".act-more"));
  await shot("chat-list");
  await press(`spec ${ID}/${ping}`);
  await press(`suspend ${ID}/${ping}`);
  ok("A-suspend", await said(/Paused until you resume it/) && (await verb(c1, "sensor.list")).items.find((i) => i.id === ping).state === "paused: by the person" && await has(D + ".act-more", /State\s+paused by you/), "one of them paused, alone", await text(D + ".act-more"));
  await press(`resume ${ID}/${ping}`);
  ok("A-on-again", await said(/It runs again/) && (await verb(c1, "sensor.list")).items.find((i) => i.id === ping).state === "active", "and on again");
  gone.add("sensor.suspend"); await press(`suspend ${ID}/${ping}`);
  ok("A-older", await said(/lab box runs an older Sagebrush, which can't do this\. Update it there/), "a computer that can't yet: said, nothing else"); gone.clear();
  ok("A-woken", await seen(`[...document.querySelectorAll("#log .marker")].some((e) => /^Woken by “Night report”: "fine"(, and \\d more)?$/.test(e.textContent))`, 15000), "the chat says what woke its agent", await ev(`[...document.querySelectorAll("#log .marker")].map((e) => e.textContent)`));
  const v2 = await propose(nightly, { kind: "script", title: "Night report", purpose: "", language: "sh", script: "echo two" }, ping);
  ok("A-version", v2 === ping && await has(D + ".act-ask", /proposed a new version of this/), "a new version says it's one", await body());
  await press(`read ${ID}/${ping}`);
  ok("A-changes", await has(D + ".act-ask.open", /What changes, against the version you approved[^]*What for\s+Says how the night went\. → nothing[^]*The whole script, 1 line/) && await ev(`document.querySelectorAll("dialog.win .act-diff del").length === 2 && document.querySelector("dialog.win .act-diff ins")?.textContent === "+ echo two\\n"`), "what it changes, its fields and its lines, over the whole of it", await body());
  await shot("changes");
  // (its line opened under it: what was approved, beside what changes; and once the new one is approved, that one)
  const pre = D + ".act-more pre", sums = `document.querySelectorAll("dialog.win .act-ask.open .act-diff del").length`;
  if (!(await ev(`!!document.querySelector(${JSON.stringify(D + ".act-more")})`))) await press(`row ${ID}/${ping}`);
  ok("A-changes-stay", await ev(`${sums} === 2`), "a line opened: the review keeps its comparison", await body());
  await press(`spec ${ID}/${ping}`); await has(pre, /touch/);
  ok("A-changes-both", await ev(`${sums} === 2`) && /touch/.test(await text(pre)), "the script shown too: both", await body());
  gone.add("sensor.approved"); await press("shut"); await press(`read ${ID}/${ping}`); await has(D + ".act-ask.open", /The whole script, 1 line/); await sleep(300);
  ok("A-changes-older", await ev(`![...document.querySelector("dialog.win .act-ask.open").childNodes].some((x) => x.nodeType === 3) && !/What changes/.test(document.querySelector("dialog.win .act-ask.open").innerText)`), "a computer that can't say what was approved: the proposal alone", await body()); gone.clear();
  // (what one that's paused, or a prompt, changes: in words only, never an empty part)
  const loose = `[...document.querySelector("dialog.win .act-ask.open").childNodes].some((x) => x.nodeType === 3)`, OLD = { kind: "script", title: "Night report", purpose: "Says how the night went.", language: "sh", script: "touch \"$HOME/../changed\"\necho '{\"wake\": true, \"summary\": \"fine\"}'" };
  const review = async (x, re) => { await propose(nightly, x, ping); await said(/Review it again/, 3000); await press(`read ${ID}/${ping}`); return (await has(D + ".act-ask.open", re)) && !(await ev(loose)); };
  await press("shut");
  ok("A-only-script", await review({ ...OLD, script: "echo three" }, /What changes, against/) && await ev(`!document.querySelector("dialog.win .act-ask.open .act-cap + dl")`), "only its lines change: only they are said to", await body());
  await press("shut");
  ok("A-only-title", await review({ ...OLD, title: "Night words" }, /What changes, against[^]*Title\s+Night report → Night words/) && await ev(`!document.querySelector("dialog.win .act-ask.open .act-diff")`), "only its title", await body());
  await press("shut");
  ok("A-nothing", await review(OLD, /It's the same as the version you approved\./), "nothing", await body());
  await press("shut");
  ok("A-kind", await review({ kind: "prompt", title: "Night report", prompt: OLD.script }, /Kind\s+script → prompt\s+What for\s+Says how the night went\. → nothing\s+Language\s+sh → nothing\s+Time limit\s+\d+ s → nothing/), "a script that becomes a prompt: what goes with it is said", await body());
  // (one that starts a new session each time: its instructions are shown whole, and what changes in them)
  await press("shut");
  ok("A-fresh", await review({ ...OLD, fresh: { instructions: "Read night.log.\nWrite <b>notes.md</b>." } }, /it can start a new session of [^]*on your account[^]*In a new session\s+nothing → Read night\.log\.[^]*What each new session is told\s+Read night\.log\.\nWrite <b>notes\.md<\/b>\./), "a new session each time: what it's told is shown with the script", await body());
  await press("shut");
  ok("A-fresh-prompt", await review({ kind: "prompt", title: "Night report", prompt: "Go.", fresh: { instructions: "Write notes.md." } }, /this prompt is sent to a new session of /), "…and with a prompt", await body());
  // (approved on another device while the approved one is being read)
  await press("shut"); await review({ ...OLD, script: "echo four" }, /What changes/);
  if (!/touch/.test(await text(pre))) await press(`spec ${ID}/${ping}`);
  const four = (await verb(c1, "sensor.pending")).proposals.find((x) => x.id === ping).sha;
  await verb(c1, "sensor.approve", { id: ping, sha: four });
  ok("A-script-new", await has(pre, /^echo four\s*$/), "another version approved elsewhere: the script shown is that one", await text(D));
  // (another version approved elsewhere before this page asked: nothing it lists has changed, as after it was away)
  { const x = await propose(nightly, { ...OLD, script: "echo five" }, ping); await verb(c1, "sensor.approve", { id: x, sha: (await verb(c1, "sensor.pending")).proposals.find((y) => y.id === x).sha }); }
  ok("A-script-quiet", await has(pre, /^echo five\s*$/, 8000), "…though nothing else about it changed: that one", await text(D));
  {
    const own = await propose(nightly, { ...OLD, title: "On its own", fresh: { instructions: "Write notes.md." } });
    await press(`read ${ID}/${own}`); await has(D + ".act-ask.open", /What each new session is told\s+Write notes\.md\./); await press("yes");
    ok("A-fresh-approved", await said(/Approved “On its own”/) && !(await verb(c1, "sensor.pending")).proposals.length, "approved where its instructions are shown", await text(D));
    await verb(c1, "sensor.run", { id: own }); await press(`row ${ID}/${own}`); await has(D + ".act-more", /Last\s+woke, just now/, 15000); await press(`runs ${ID}/${own}`);
    ok("A-fresh-run", await seen(`/started a new session: fine/.test(document.querySelector("dialog.win .act-runs li")?.innerText ?? "")`), "its runs say that each started a new session", await text(D));
    await verb(c1, "sensor.end", { id: own });
    await press(`row ${ID}/${ping}`); await press(`spec ${ID}/${ping}`);
  }
  await propose(nightly, OLD, ping); await press(`read ${ID}/${ping}`); await has(D + ".act-ask.open", /What changes/); await press("yes");
  ok("A-script-again", await said(/Approved “Night report”/) && await has(pre, /touch/), "and approved here", await text(D));
  await propose(nightly, { ...OLD, script: "echo two" }, ping);
  await press("no");
  ok("A-declined", await said(/The version you approved before stays\./) && (await verb(c1, "sensor.list")).items.some((i) => i.id === ping && i.state === "active"), "declined: the approved one runs on", await text(D));
  await press(`ask ${ID}/${ping}`);
  ok("A-sure", await has(D + ".act-more", /It won't run again\. A wake it gave before[^]*still reaches the agent/) && await ev(`document.activeElement?.dataset.key?.startsWith("keep")`) && (await verb(c1, "sensor.list")).items.some((i) => i.id === ping), "Delete asks first, with Keep under the caret");
  await press(`keep ${ID}/${ping}`);
  await shut();

  // ---- the overview: both computers, one line a chat
  const p2 = await propose(far, { kind: "prompt", title: "Morning plan", prompt: "Plan the day.\n\nThen begin." });
  await docs.call("watch", { kind: "time", in_minutes: 600, note: "look again" });
  await ev(`(document.querySelector("#side-board").click(), true)`);
  await mouse("#activity-btn");
  ok("A-all", await has(D + ".win-body", /Waiting for you[^]*Morning plan[^]*lab box[^]*nightly[^]*workshop/, 10000), "one window over both computers, what waits first", await body());
  // (ten hours ahead: tomorrow, or next year on its eve, and then with its year)
  ok("A-time", /docs\s+at (\w+, \w+ \d+, (\d{4}, )?)?\d\d:\d\d: "look again"/.test(await body()), "a wake at a time says it in this browser's time, on the clock the rest is on", await body());
  ok("A-words", /of [\d,]+ wakes used in 24 hours/.test(await body()), "each says how much may wake its agents");
  await shot("overview"); await shot("overview-phone", 390, 780, true); await wide();
  await press("read");
  ok("A-prompt", await has(D + ".act-ask.open", /this prompt is sent to [^]*on workshop by itself[^]*The whole prompt, 3 lines/), "a prompt says it's sent, and that each time starts a turn", await body());
  await press("yes");
  ok("A-prompt-on", await said(/Approved “Morning plan”/) && (await verb(c2, "sensor.list")).items.some((i) => i.id === p2 && i.state === "active"), "approved on its own computer", await text(D));

  // ---- a computer's wake-ups
  const menu = async (item) => { await press(`menu ${ID}`); return press(`menu ${ID} ${item}`); };
  await menu("Pause");
  ok("A-pause", await has(`${D}[data-host="${ID}"]`, /Wake-ups are paused on lab box/) && (await verb(c1, "sensor.list")).paused && !(await verb(c2, "sensor.list")).paused, "one computer's wake-ups paused, and said", await body());
  await press(`pause ${ID}`);
  ok("A-resume", await seen(`!/are paused/.test(document.querySelector("dialog.win .win-body").innerText)`) && !(await verb(c1, "sensor.list")).paused, "and on again");
  const was = (await verb(c1, "sensor.list")).budget.limit;
  await menu("Allow");
  ok("A-raise", await said(/1,000 more/) && (await verb(c1, "sensor.list")).budget.limit === was + 1000, "1,000 more for a day");
  // (the number a day has one place, the computer's own window: page/host-wakes.ts, test-agents-host-wakes.mjs)
  const HOST = `document.querySelector("dialog.host-page-dlg[open]")`, there = (what = "the") => seen(`!document.querySelector("dialog.win[open]") && ${HOST}?.querySelector("h3").textContent === "lab box" && ${HOST}.querySelector(".hp-details").open && document.activeElement?.getAttribute("aria-label")?.startsWith("Wakes a day on lab box${what === "the" ? "," : " for each chat"}")`);
  const leave = () => ev(`(${HOST}?.close(), true)`);
  ok("A-daily-one", !(await ev(`!!document.querySelector("dialog.win input[inputmode=numeric]")`)), "no second box for it here");
  await menu("Wakes");
  ok("A-daily", await there(), "Wakes a day…: the computer's own window, the caret in the number", await ev(`document.activeElement?.outerHTML.slice(0, 200)`));
  await leave(); await mouse("#activity-btn"); await until(`!!document.querySelector(${JSON.stringify(key("wakes"))})`);
  await press(`wakes ${ID}`);
  ok("A-daily-value", await there(), "and the value itself, pressed, goes there too");
  await leave(); await verb(c1, "sensor.budget", { paidDaily: 125 }); await mouse("#activity-btn"); await until(`!!document.querySelector(${JSON.stringify(key("wakes"))})`);
  // (the line the computer's own notice of a paid chat's limit sends a person to)
  await menu("Paid OpenRouter wakes per chat");
  ok("A-daily-paid", await there("paid"), "Paid OpenRouter wakes per chat…: there too, the caret in the number for each of those chats", await ev(`document.activeElement?.outerHTML.slice(0, 200)`));
  await leave(); await mouse("#activity-btn"); await until(`!!document.querySelector(${JSON.stringify(key("wakes"))})`);


  // ---- what a proposal says of its runs, and of the version it replaces
  const day = await propose(docs, { kind: "prompt", title: "Once a day", prompt: "Look.", schedule: { kind: "interval", minutes: 1439, timezone: "UTC", window: { start: "00:00", end: "23:59" } } });
  await press(`read ${ID}/${day}`);
  await has(D + "[data-runs]", /next/);
  const runs = (await text(D + "[data-runs]")).split("next")[1] ?? "", RT = `document.querySelector("dialog.win [data-runs]")?.textContent`;
  ok("A-runs", (runs.match(/:59/g) ?? []).length === 3 && !/:00/.test(runs), "the next runs are those the computer makes: none within 5 minutes of the one before", runs);
  await press("no"); await said(/Declined/); await until(`!document.querySelector('dialog.win [data-proposal="${day}"]')`);
  // (the one it replaces ran just now: the first run keeps its distance from that, as the computer will)
  const slot = Date.now(), soon = { kind: "daily", times: [new Date(slot + 120_000).toISOString().slice(11, 16)], timezone: "UTC" };
  after["sensor.pending"] = (a) => ({ ...a, result: { proposals: a.result.proposals.map((x) => ({ ...x, slot })) } });
  const near = await propose(docs, { kind: "prompt", title: "Soon", prompt: "Look.", schedule: soon });
  await press(`read ${ID}/${near}`); await has(D + "[data-runs]", /next/);
  // (on December 31 it's in the next year, which the page says too)
  const clock = (at) => new Date(at).toLocaleString("en-US", { ...(new Date(at).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }), weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const want = nextAllowed({ kind: "prompt", schedule: soon }, slot, slot), plain = (s) => s.replace(/\s+/g, " ");
  ok("A-runs-slot", want - slot > 80_000_000 && plain((await text(D + "[data-runs]")).split("; next ")[1] ?? "").startsWith(plain(clock(want))), "a new version's next run is said by the computer's rule: not within 5 minutes of the last one", [await text(D + "[data-runs]"), clock(want)]);
  delete after["sensor.pending"];
  await press("no"); await said(/Declined/); await until(`!document.querySelector('dialog.win [data-proposal="${near}"]')`);
  const often = await propose(docs, { kind: "script", title: "a".repeat(100), purpose: "", language: "sh", script: "exit 1", schedule: { kind: "interval", minutes: 1 } });
  await press(`read ${ID}/${often}`);
  if (!(await seen(`!!document.querySelector("dialog.win pre") && !!${RT}`, 5000))) throw new Error("the proposal isn't open");
  const before1 = await ev(RT);
  await ev(`(() => { document.querySelector("dialog.win pre").mine = 1; const now = Date.now; window.realNow = now; Date.now = () => now() + 70000; return true; })()`);
  ok("A-runs-past", await seen(`${RT} !== ${JSON.stringify(before1)}`, 5000) && await ev(`document.querySelector("dialog.win pre").mine === 1`), "a run that is past gives way to the next, and what's read under it stays as it is", [before1, await ev(RT)]);
  await ev(`(Date.now = window.realNow, true)`);
  await press("yes"); await said(/Approved/);
  const slowed = async () => (await H.tools.call(docs.id, "sensors", {})).text.split("\n").find((x) => x.includes(often)) ?? "";
  for (let i = 0; i < 12 && !/tried once an hour/.test(await slowed()); i++) { await verb(c1, "sensor.run", { id: often }); await H.sensors?.idle?.(); await sleep(300); }
  const state = async () => (await verb(c1, "sensor.list")).items.find((x) => x.id === often)?.state;
  ok("A-fails", /10 failed runs in a row: tried once an hour/.test(await slowed()) && (await state()) === "active", "a script that fails ten times goes on, once an hour", [await slowed(), await state()]);
  await verb(c1, "sensor.suspend", { id: often });
  await propose(docs, { kind: "script", title: "a".repeat(100), purpose: "", language: "sh", script: "exit 0" }, often);
  await press(`read ${ID}/${often}`);
  ok("A-old-paused", await has(D + ".act-ask.open", /which is paused: by you\. Approving this one starts it again/), "a new version of a paused one says the old one doesn't run", await body());
  await press("no");
  ok("A-old-stays", await said(/The version you approved before stays, paused/) && /^paused/.test(await state()), "nor after it's declined");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 780, deviceScaleFactor: 1, mobile: true });
  ok("A-narrow", await ev(`(() => { const e = document.querySelector("dialog.win"); return e.scrollWidth <= e.clientWidth && document.querySelector("dialog.win .win-said").scrollWidth <= e.clientWidth; })()`), "a long name wraps on a phone", await ev(`[document.querySelector("dialog.win").scrollWidth, document.querySelector("dialog.win").clientWidth]`));
  await wide();
  await verb(c1, "sensor.end", { id: often });

  // ---- approved, and the answer to that never comes; a time zone given as an offset; what counts as able to wake
  {
    const lost = await propose(docs, { kind: "script", title: "Lost answer", purpose: "", language: "sh", script: "echo 1", schedule: { kind: "daily", times: ["09:00"], timezone: "+05:30" } });
    await press(`read ${ID}/${lost}`);
    ok("A-offset", await has(D + "[data-runs]", /\(\+05:30\); next, in your time: /), "a zone given as an offset: its runs are said to be in the person's time", await text(D + "[data-runs]"));
    await ev(`(window.lag = 1e6, true)`);
    await press("yes");
    for (let i = 0; i < 100 && (await verb(c1, "sensor.pending")).proposals.length; i++) await sleep(50);
    await ev(`(window.lag = 0, window.socks.forEach((w) => w.url.includes(":${H.transport.loopbackPort}/") && w.close()), window.dispatchEvent(new Event("online")), true)`);
    ok("A-lost", await said(/“Lost answer” doesn't wait any more\. No answer came when you pressed Approve, so it may be approved/, 20000) && !/Nothing was approved/.test(await text(D)), "the answer to Approve lost: it's said that it may be approved", await text(D + ".win-said"));
    // (another version of it proposed, read, and declined elsewhere: Approve was never pressed for that one)
    const next = await propose(docs, { kind: "script", title: "Lost answer", purpose: "", language: "sh", script: "echo 2", schedule: { kind: "daily", times: ["09:00"], timezone: "+05:30" } }, lost);
    await press(`read ${ID}/${next}`); await has(D + ".act-ask.open", /echo 2/); await verb(c1, "sensor.reject", { id: next });
    ok("A-lost-other", next === lost && await said(/“Lost answer” doesn't wait any more: .*Nothing was approved here/) && !/may be approved/.test(await text(D + ".win-said")), "another version of it declined elsewhere: not said that it may be approved", [next, lost, await text(D + ".win-said")]);
    await press(`chat ${ID}/${docs.id}`);
    ok("A-offset-row", await has(D + ".win-body", /\(\+05:30\)[^]*your time/), "and in the list", await body());
    await press("all");
    await verb(c1, "sensor.pause", { paused: true });
    const chatLine = `${D}[data-key="chat ${ID}/${docs.id}"] .act-when`;
    ok("A-all-paused", await canWake(docs.id, /2 paused$/) && await seen(`document.querySelector("#chat-activity span").textContent === "0" && /^0 wake-ups, 1 paused: /.test(document.querySelector("#chat-activity").title)`), "all of them paused: none can wake an agent", [await text(chatLine), await ev(`[document.querySelector("#chat-activity").title, document.querySelector("#activity-btn").title]`)]);
    await verb(c1, "sensor.pause", { paused: false });
    ok("A-all-back", await canWake(docs.id, /2 can wake it$/) && await seen(`document.querySelector("#chat-activity span").textContent === "1"`), "and on again: both", await text(chatLine));
    await verb(c1, "sensor.end", { id: lost });
  }

  // ---- what runs now
  writeFileSync(process.env.STUB_HOLD, "a long one");
  await verb(c1, "chat.send", { conversation: docs.id, id: "m-long-0000001", text: "echo a long one" });
  if (await seen(`/Running now[^]*docs/.test(document.querySelector("dialog.win .win-body").innerText)`, 8000)) {
    ok("A-running", await ev(`document.querySelector("#activity-btn").classList.contains("on")`), "a turn that runs is listed, and the button is lit");
    let asked = null; before["chat.interrupt"] = (p) => { asked = p; }; const runs = H.chats.list().find((c) => c.id === docs.id).turn;
    await press(`stop ${docs.id}`);
    ok("A-stop", await seen(`!/Running now/.test(document.querySelector("dialog.win .win-body").innerText)`, 15000), "Stop stops it", await body());
    ok("A-stop-turn", !!runs && asked?.turn === runs, "…naming the turn that was shown: a later one isn't ended by it", { asked, runs }); delete before["chat.interrupt"];
  } else ok("A-running", false, "a turn that runs is listed", await body());
  rmSync(process.env.STUB_HOLD, { force: true });

  // ---- to a chat, from the board
  await press(`chat ${ID}/${nightly.id}`);
  ok("A-chat", await has(D + ".win-title", /nightly/), "a chat's line opens its own list", await text(D + ".win-title"));
  await press("chat");
  ok("A-open", await seen(`!document.querySelector("dialog.win") && !document.body.classList.contains("board-on") && document.querySelector("#threads .thread.on")?.dataset.thread === ${JSON.stringify(nightly.id)}`), "and the chat itself, over the board that was shown");
  // (the chat behind the board, shown again: the address says it, not the board)
  const place = `(new URLSearchParams(location.search).get("chat") === ${JSON.stringify(nightly.id)} && !new URLSearchParams(location.search).has("board"))`;
  await ev(`(document.querySelector("#side-board").click(), true)`); await until(`new URLSearchParams(location.search).has("board")`);
  await mouse("#activity-btn"); await press(`chat ${ID}/${nightly.id}`); await press("chat");
  ok("A-address", await seen(place), "the chat behind the board, opened from here, is the address's again", await ev("location.search"));
  await ev(`(document.querySelector("#side-board").click(), true)`); await until(`new URLSearchParams(location.search).has("board")`);
  await ev(`(document.querySelector('#threads [data-thread="${nightly.id}"]').click(), true)`);
  ok("A-address-side", await seen(place), "and from the sidebar", await ev("location.search"));
  await mouse("#chat-activity"); await mouse("#wakes-list .wl-more");
  await press(`row ${ID}/${ping}`); await press(`ask ${ID}/${ping}`); await press(`end ${ID}/${ping}`);
  ok("A-delete", await said(/Deleted/) && !(await verb(c1, "sensor.list")).items.some((i) => i.id === ping && !i.state.startsWith("ended")) && await seen(`document.querySelector("#chat-activity").hidden`), "deleted: gone from the list, and the chat's button with it", await body());

  // ---- a chat of this browser's that runs, its part of the sidebar folded
  await shut();
  await go(`${origin}/agents/?speed=0.02&chat=`);
  const own = await ev(`document.querySelector('#threads .tgroup[data-key="browser"] ~ .trow .thread').dataset.thread`);
  await ev(`(document.querySelector('#threads [data-thread="${own}"]').click(), true)`); await until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${JSON.stringify(own)}`);
  await ev(`(document.querySelector("#editor .mb").focus(), true)`); await send("Input.insertText", { text: "plot a sine" }); await sleep(60);
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 });
  await until(`!!document.querySelector('#threads [data-thread="${own}"] .dot')`);
  await ev(`(document.querySelector('#threads .tgroup[data-key="browser"] .tcaret').click(), document.querySelector('#threads [data-thread="${nightly.id}"]').click(), true)`);
  await until(`new URLSearchParams(location.search).get("chat") === ${JSON.stringify(nightly.id)} && !document.querySelector('#threads [data-thread="${own}"]')`);
  await mouse("#activity-btn"); await press(`open ${own}`);
  ok("A-folded", await seen(`!document.querySelector("dialog.win") && new URLSearchParams(location.search).get("chat") === ${JSON.stringify(own)}`), "Open shows it all the same", await ev("location.search"));
  await mouse("#activity-btn"); await press(`stop ${own}`);
  await seen(`!/Running now/.test(document.querySelector("dialog.win .win-body").innerText)`);

  // ---- an idle agent whose turn was cut off: what can start it by itself, and the person's Stop for that turn
  await shut();
  // (a chat of its own: nothing else wakes it meanwhile)
  const idle = await agent(H, c1, "idle", []);
  const cutId = await propose(idle, { kind: "prompt", title: "Tidy the notes", prompt: "Tidy." }), cutSha = (await verb(c1, "sensor.pending")).proposals.find((p) => p.id === cutId).sha;
  await verb(c1, "sensor.approve", { id: cutId, sha: cutSha });
  await go(`${origin}/agents/?speed=20&chat=${idle.id}`);
  // (the clock by the message box says how many can start it, idle or not; its list says which. Nothing is over the box)
  const alarm = () => ev(`(() => { const b = document.querySelector("#chat-activity"); return [!b.hidden && b.querySelector("span").textContent, b.title, b.getAttribute("aria-label"), b.classList.contains("held"), b.querySelector("path").getAttribute("d")]; })()`), ONE = "1 wake-up: what can start this agent by itself", CLOCK = `(!document.querySelector("#chat-activity").hidden && document.querySelector("#chat-activity").title === ${JSON.stringify(ONE)})`;
  const above = () => ev(`(() => { const c = document.querySelector(".composer"), r = c.getBoundingClientRect(); return [r.top, r.height, [...c.parentElement.children].filter((e) => e.getClientRects().length).length].join(); })()`);
  ok("A-wakes", await seen(CLOCK) && (await alarm())[0] === "1" && (await alarm())[2] === ONE && !(await ev(`/start by itself/.test(document.querySelector("main").innerText)`)), "an idle agent: the clock says how many can start it, in words too, and no line stands over the message box", await alarm());
  const box0 = await above(), usual = (await alarm())[4];
  await mouse("#chat-activity");
  ok("A-wakes-list", await has("#wakes-list .wl-rows", /^Every hour: Tidy the notes$/) && (await above()) === box0 && await ev(`document.querySelector("#chat-activity").getAttribute("aria-expanded") === "true" && document.querySelector("#wakes-list").contains(document.activeElement)`), "a click lists them in plain words, and nothing on the page moves", [await text("#wakes-list"), box0, await above()]);
  await shot("wakes"); await wide();
  if (!(await ev(`!!document.querySelector("#wakes-list")`))) await mouse("#chat-activity");
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  ok("A-wakes-escape", await seen(`!document.querySelector("#wakes-list") && document.activeElement?.id === "chat-activity"`), "Escape closes it, back on the clock");
  const stopsOf = () => H.chats.get(idle.id).after(0, 1e9).filter((e) => e.method === "chat.stop").map((e) => e.params.turn_id);
  ok("A-dont-none", !(await ev(`!!document.querySelector("#log [data-dont]")`)), "its last turn completed: nothing to stop");
  await verb(c1, "chat.send", { conversation: idle.id, id: "m-idle-cut-1", text: "hold it" });
  ok("A-wakes-busy", await seen(`!!document.querySelector('#threads [data-thread="${idle.id}"] .dot')`) && await ev(CLOCK), "while it works, the clock is there as before", await alarm());
  for (let i = 0; i < 200 && H.chats.isRunning(idle.id); i++) await sleep(50);
  await verb(c1, "chat.send", { conversation: idle.id, id: "m-idle-cut-2", text: "exits 3" });
  ok("A-dont", await seen(`document.querySelectorAll("#log [data-dont]").length === 1`) && await ev(CLOCK) && await has("#log", /Cut off: /), "its program ended under a turn: that turn says so, and offers “Don't go on”, and the clock still says what can start it", [H.chats.list().find((c) => c.id === idle.id)?.cut, await alarm(), (await text("#log")).slice(-200)]);
  const stopped0 = stopsOf().length;
  await shot("cut-off"); await shot("cut-off-phone", 390, 844, true); await wide();
  await ev(`(document.querySelector("#log [data-dont]").click(), true)`); await sleep(300);
  ok("A-dont-script", stopsOf().length === stopped0, "a script's click does nothing");
  const last = H.chats.list().find((c) => c.id === idle.id).cut;
  await mouse("#log [data-dont]");
  ok("A-dont-done", await seen(`!document.querySelector("#log [data-dont]") && /You stopped this turn/.test(document.querySelector("#log").innerText)`) && stopsOf().slice(stopped0).join() === last.turn && !H.chats.isRunning(idle.id), "pressed: the host has the person's Stop for that turn, and the turn says so", { stops: stopsOf(), last, log: await text("#log") });
  await shot("cut-stopped"); await wide();
  await go(`${origin}/agents/?speed=20&again=1&chat=${idle.id}`);
  ok("A-dont-kept", await seen(`/You stopped this turn/.test(document.querySelector("#log").innerText)`) && !(await ev(`!!document.querySelector("#log [data-dont]")`)), "after a reload too");
  H.chats.wake(idle.id, { id: "w-idle-cut-1", text: "a wake" });
  let told = ""; for (let i = 0; i < 100 && !(told = readFileSync(process.env.STUB_REQUESTS, "utf8").trim().split("\n").map((l) => JSON.parse(l).text).find((t) => t.endsWith("a wake")) ?? ""); i++) await sleep(50);
  ok("A-dont-told", /the person stopped your last turn, and hasn't written since/.test(told), "a wake after that: its agent is told that the person stopped it", told);
  // (ten files watched too: they scroll in the list; its host's budget used: said there, and by another picture)
  for (let i = 0; i < 10; i++) await idle.call("watch", { kind: "file", path: `~/work/some/folder/log-${i}` });
  await seen(`document.querySelector("#chat-activity span").textContent === "11"`);
  await mouse("#chat-activity");
  const many = await ev(`(() => { const u = document.querySelector("#wakes-list .wl-rows"), r = document.querySelector("#wakes-list").getBoundingClientRect(), l = [...u.children]; return { n: l.length, scrolls: u.scrollHeight > u.clientHeight + 20, inside: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, words: l.at(-1).textContent, title: l.at(-1).title }; })()`);
  ok("A-wakes-ten", many.n === 11 && many.scrolls && many.inside && /^When a line is added to log-\d \(in .*work\/some\/folder\)$/.test(many.words) && /work\/some\/folder\/log-\d"/.test(many.title), "eleven of them: a row each, scrolled in the list, the full path in the title", many);
  await shot("wakes-ten"); await wide();
  // (two new lines come as it works: they wait for the turn's end. That's no fault: said in plain words and colour, the
  //  clock as it was)
  const opened = async () => { if (!(await ev(`!!document.querySelector("#wakes-list")`))) await mouse("#chat-activity"); };
  const note = () => ev(`(() => { const p = document.querySelector("#wakes-list .wl-note"); return p && { words: p.textContent, holds: p.classList.contains("holds"), plain: (() => { const m = document.createElement("i"); m.style.color = "var(--muted)"; document.body.append(m); const c = getComputedStyle(m).color; m.remove(); return getComputedStyle(p).color === c; })(), act: p.querySelector("button")?.textContent ?? "" }; })()`);
  const dark = (on) => send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: on ? "dark" : "light" }] });
  const both = async (name) => { for (const on of [false, true]) { await opened(); await dark(on); await shot(`${name}-${on ? "dark" : "light"}`); } await dark(false); await wide(); await opened(); };
  await verb(c1, "chat.send", { conversation: idle.id, id: "m-idle-cut-3", text: "slower look at the notes" });
  await seen(`!!document.querySelector('#threads [data-thread="${idle.id}"] .dot')`);
  mkdirSync(join(home, "work", "some", "folder"), { recursive: true }); writeFileSync(join(home, "work", "some", "folder", "log-0"), "one\ntwo\n"); H.watches.tick();
  await opened();
  const CAME = "2 new lines came. The agent gets them within a minute.";
  await seen(`document.querySelector("#wakes-list .wl-note")?.textContent.startsWith("2 ")`);
  const wait = [await note(), await alarm(), H.watches.held().map((x) => x.reason)];
  ok("A-wakes-turn", wait[0]?.words === CAME && !wait[0].holds && wait[0].plain && !wait[1][3] && wait[1][4] === usual && wait[1][0] === "11" && !/held|paused/.test(wait[1][1]) && wait[2].join() === "busy", "new lines that go into the running turn: said so, with no warning's colour, sign or count", wait);
  await both("wakes-turn");
  await mouse("#wakes-list .wl-more");
  ok("A-wakes-turn-window", await seen(`[...document.querySelectorAll("dialog.win .act-none")].some((e) => e.textContent === "2 new lines came. “idle” gets them within a minute.") && !document.querySelector("dialog.win .holds")`, 3000), "…the same in Activity, as plainly", await text(D));
  await shut();
  for (let i = 0; i < 400 && (H.chats.isRunning(idle.id) || H.watches.held().length); i++) await sleep(50);
  ok("A-wakes-turn-over", !H.watches.held().length && await seen(`!/came/.test(document.querySelector("#chat-activity").title)`), "…the turn over: it has them, and nothing is said any more", await alarm());
  await opened();
  await verb(c1, "sensor.pause", { paused: true });
  ok("A-wakes-paused", await seen(`/^0 wake-ups, 11 paused/.test(document.querySelector("#chat-activity").title)`), "all of them paused: none can start it, and the clock says so", await alarm());
  await opened(); await seen(`!!document.querySelector("#wakes-list .wl-act")`);
  const still = [await note(), await alarm()];
  await both("wakes-paused"); await mouse("#wakes-list .wl-act");
  ok("A-wakes-resume", /^Wake-ups are paused on lab box\. Resume$/.test(still[0]?.words) && still[0].holds && !still[0].plain && still[1][3] && still[1][4] !== usual && await seen(`!document.querySelector("#wakes-list .wl-note") && !document.querySelector("#chat-activity").classList.contains("held")`) && !H.watches.isPaused(), "the pause is said with another picture, and Resume beside it ends it", still);
  await verb(c1, "sensor.pause", { paused: true });
  // (as a computer says it whose budget is used)
  const WHY = "this host's wake budget is used (50 of 50 in 24 hours)";
  after["sensor.list"] = (a) => ({ ...a, result: { ...a.result, held: [{ conversation: idle.id, n: 2, lines: 2, oldest: 0, why: WHY, reason: "limit", limit: { of: "host", used: 50, limit: 50 } }] } });
  await verb(c1, "sensor.pause", { paused: false });
  const kept = await seen(`/All 50 wake-ups for today on lab box are used/.test(document.querySelector("#chat-activity").title)`), look = await alarm();
  await opened();
  const spent = await note();
  ok("A-wakes-held", kept && look[3] && look[4] !== usual && spent?.words === "All 50 wake-ups for today on lab box are used. 2 new lines wait. Raise…" && spent.holds && !spent.plain, "the day's limit reached: another picture, and in the list what it is, with what to do about it", [look, spent]);
  await both("wakes-held"); await mouse("#wakes-list .wl-act");
  ok("A-wakes-raise", await there(), "Raise…: the computer's own window, with the number a day to change", await ev(`document.activeElement?.outerHTML.slice(0, 200)`));
  await shot("wakes-raise"); await wide(); await leave();
  // (a paid chat's own limit: the box for that one)
  after["sensor.list"] = (a) => ({ ...a, result: { ...a.result, held: [{ conversation: idle.id, n: 2, lines: 2, oldest: 0, why: "", reason: "limit", limit: { of: "chat", used: 125, limit: 125 } }] } });
  await verb(c1, "sensor.pause", { paused: true }); await verb(c1, "sensor.pause", { paused: false });
  await seen(`/has used its 125 wake-ups/.test(document.querySelector("#chat-activity").title)`); await mouse("#chat-activity"); await seen(`!!document.querySelector("#wakes-list .wl-act")`); await mouse("#wakes-list .wl-act");
  ok("A-wakes-raise-paid", await there("paid"), "for a chat on a paid model: the box for each of those", await ev(`document.activeElement?.outerHTML.slice(0, 200)`));
  await leave();
  delete after["sensor.list"];
  for (const i of (await verb(c1, "sensor.list")).items.filter((i) => i.conversation === idle.id && !i.state.startsWith("ended"))) await verb(c1, "sensor.end", { id: i.id });
  ok("A-wakes-gone", await seen(`document.querySelector("#chat-activity").hidden && !document.querySelector("#wakes-list")`), "all of them deleted: the clock goes, and its list with it", await alarm());

  // ---- what an agent left running after its turn: listed where its wake-ups are, and ended there
  const job = (title) => H.tools.call(idle.id, "job", { command: `echo "<b>${title}</b> is up"; sleep 300`, title }).then((r) => /j[0-9a-f]{8}/.exec(r.text)[0]);
  const js = [await job("dev server"), await job("long test")], LIST = "#wakes-list .wl-jobs";
  ok("A-jobs", await seen(`/^0 wake-ups, 2 jobs run: /.test(document.querySelector("#chat-activity").title)`), "two jobs run: the clock is there, and says so", await alarm());
  ok("A-jobs-count", (await alarm())[0] === "2", "…and counts them", await alarm());
  await mouse("#chat-activity");
  ok("A-jobs-list", await has(LIST, /long test[^]*for less than a minute: <b>long test<\/b> is up[^]*End/) && (await ev(`document.querySelectorAll("${LIST} li").length`)) === 2 && !(await ev(`!!document.querySelector("${LIST} b")`)), "its list has each: its name, since when and its last line, as text", await text("#wakes-list"));
  await shot("jobs-list"); await shot("jobs-list-phone", 390, 844, true); await wide();
  if (!(await ev(`!!document.querySelector("#wakes-list")`))) await mouse("#chat-activity");
  // (a new last line comes while the second one's End has the focus, and while it's being pressed; then that job ends by itself)
  const says = async (cmd, title) => { const f = join(home, `say-${title}`); writeFileSync(f, ""); const id = /j[0-9a-f]{8}/.exec((await H.tools.call(idle.id, "job", { command: cmd(f), title })).text)[0]; return [id, (x) => appendFileSync(f, `${x}\n`)]; };
  const [talks, say] = await says((f) => `tail -n 0 -f ${f} & while ! grep -q over ${f}; do sleep 0.1; done`, "talks"), inFocus = () => ev(`(() => { const e = document.activeElement; return [e.closest("[data-job]")?.dataset.job ?? "", e.className || e.id]; })()`);
  await seen(`document.querySelectorAll("${LIST} li").length === 3`);
  const third = `${LIST} [data-job="${talks}"]`, printed = async (x) => { say(x); return seen(`document.querySelector(${JSON.stringify(third)})?.textContent.includes(${JSON.stringify(x)})`, 12_000); };
  await ev(`(document.querySelector(${JSON.stringify(`${third} button`)}).focus(), true)`);
  const line1 = await printed("first news"), focus1 = await inFocus();
  ok("A-jobs-focus", line1 && focus1.join() === `${talks},wl-end`, "a job prints a line: the focus stays on that job's End", [line1, focus1, talks]);
  await until(`!!document.querySelector(${JSON.stringify(`${LIST} [data-job="${js[0]}"]`)})`);
  await ev(`(window.__same = document.querySelector(${JSON.stringify(`${third} button`)}), window.__more = document.querySelector("#wakes-list .wl-more, #wakes-list .wl-rows"), true)`);
  await printed("second news");
  ok("A-jobs-press", await ev(`window.__same.isConnected && window.__same === document.querySelector(${JSON.stringify(`${third} button`)}) && (!window.__more || window.__more.isConnected)`), "…and it's the same button, so a press under way isn't lost");
  say("over"); await seen(`document.querySelectorAll("${LIST} li").length === 2`, 12_000);
  const focus2 = await inFocus();
  ok("A-jobs-gone", focus2.join() === ",wakes-list" && (await verb(c1, "job.list")).jobs.length === 2, "the job in focus ends by itself: the focus goes to the list, never to another job's End", focus2);
  await ev(`(document.querySelector("${LIST} li:nth-child(2) button").focus(), true)`);
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
  ok("A-jobs-end", await seen(`document.querySelectorAll("${LIST} li").length === 1`) && (await verb(c1, "job.list")).jobs.map((j) => j.id).join() === js[0], "End ends that one, and the list has the other", await text("#wakes-list"));
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await job("another"); await until(`/ 2 jobs run/.test(document.querySelector("#chat-activity").title)`);
  await mouse("#activity-btn");
  ok("A-jobs-window", await has(D, /Jobs that go on after a turn[^]*another[^]*of “[^”]*” on lab box, for less than a minute/), "the Activity window lists them too, with their chat", await body());
  // (as long as real ones are: the button keeps its word on one line, and both texts show whole)
  const longRow = await ev(`(() => { const r = [...document.querySelectorAll(".win [data-job]")].find((x) => x.getClientRects().length), [t, s, b] = [".act-t", ".act-sub", "button"].map((q) => r.querySelector(q)), one = b.getBoundingClientRect().height;
    t.textContent = "Long turns with kept notes, plain words and told limits on the test machine, the last round"; s.textContent = "of “another one of them” on the lab box, for 2 hours: load 43.95 29.27, exit 0, 374 of 374 passed there";
    const lines = document.createRange(); lines.selectNodeContents(b); return { grew: b.getBoundingClientRect().height - one, lines: lines.getClientRects().length, cut: [t, s].filter((x) => x.scrollWidth > x.clientWidth + 1).length, under: s.getBoundingClientRect().top >= t.getBoundingClientRect().bottom - 1 }; })()`);
  ok("A-jobs-long", longRow.grew < 1 && longRow.lines === 1 && !longRow.cut && longRow.under, "a long name and what it last said show whole, and End stays one word beside them", longRow);
  // (two whose agent gave no name: one line, which opens; those with a name stay as they are)
  const nameless = []; for (const c of ["cd . &&  sleep 301", "echo '⚙️ running'; sleep 302"]) nameless.push(/j[0-9a-f]{8}/.exec((await H.tools.call(idle.id, "job", { command: c })).text)[0]);
  const rows = () => ev(`document.querySelectorAll("dialog.win [data-job]").length`);
  ok("A-jobs-fold", await has(D, /2 more, without a name or quiet for hours/) && (await rows()) === 2, "those whose name says nothing are one line", await body());
  await shot("jobs-fold"); await press("more jobs");
  ok("A-jobs-unfold", await seen(`document.querySelectorAll("dialog.win [data-job]").length === 4`), "which shows them, each with its End", await body());
  for (const id of nameless) await verb(c1, "job.end", { id });
  await shot("jobs-window"); await shut();
  await verb(c1, "chat.send", { conversation: idle.id, id: "stop-me", text: "slower work" }); await until(`!!document.querySelector("#stop") && document.querySelector("#stop").offsetParent !== null`);
  await mouse("#stop");
  ok("A-jobs-stop", await has("#toast", /2 jobs go on[^]*End them too/), "Stop ends the turn: the jobs go on, which is said, with a way to end them", await text("#toast"));
  await shot("jobs-stop");
  const later = await job("begun since"); await until(`/ 3 jobs run/.test(document.querySelector("#chat-activity").title)`);
  await mouse("#toast button");
  ok("A-jobs-all", await seen(`/ 1 job runs/.test(document.querySelector("#chat-activity").title)`) && (await verb(c1, "job.list")).jobs.map((j) => j.id).join() === later, "End them too: those that were named end, not one begun since", await alarm());
  await verb(c1, "job.end", { id: later });
  ok("A-jobs-none", await seen(`document.querySelector("#chat-activity").hidden`), "none left: the button goes", await alarm());
  await mouse("#activity-btn");

  // ---- what woke the agents in the last 24 hours: a picture, and one agent asked to look through it
  {
    const Q = 900_000, last = Math.floor(Date.now() / Q), one = `${D}[data-host="${ID}"] `, lane = (c) => `${one}.wk-lane[data-key="lane ${ID}/${c}"]`;
    const wakes = { from: last - 90, sources: ["end:jobs", "news:board", `script:${ping}`], chats: { [docs.id]: [[4, [24, 0], [6, 1]], [88, [2, 1]], [90, [1, 0]]], [nightly.id]: [[40, [3, 2]]] } };
    const many = Object.fromEntries(Array.from({ length: 24 }, (_, i) => [`c${String(i).padStart(8, "0")}`, [[i * 3, [1, 0]]]]));
    const has24 = (x) => { after["sensor.list"] = (r) => (r.result?.items.some((i) => i.conversation === far.id) ? r : { ...r, result: { ...r.result, wakes: x } }); };
    has24(wakes); await verb(c1, "sensor.pause", { paused: true }); await verb(c1, "sensor.pause", { paused: false });
    await wide();
    ok("A-day", await has(one + ".wk-say", /^36 wakes in the last 24 hours, about 2 an hour\. About two thirds are commands that ended or went quiet\.$/) && await ev(`[...document.querySelectorAll(${JSON.stringify(one + ".wk-n")})].map((e) => e.textContent).join() === "33,3" && [...document.querySelectorAll(${JSON.stringify(one + ".wk-name")})].map((e) => e.textContent).join() === "docs,nightly"`), "a lane for each agent, the busiest first, with commands that ended counted, and one sentence over it", await text(one));
    ok("A-day-one-number", await ev(`document.querySelector(${JSON.stringify(one + ".act-wakes")}).textContent === "at most 21,000 in 24 hours"`), "how many there were is said once, over the picture; beside the name, how many there may be", await text(one + ".act-h"));
    await shot("day-wide"); await wide();
    const over = async (q, part) => { const r = await ev(`(() => { const e = document.querySelector(${JSON.stringify(q)}); e.scrollIntoView({ block: "center" }); const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`); await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: r[0] + r[2] * part, y: r[1] + r[3] / 2 }); };
    await over(lane(docs.id), 10.5 / 97);
    ok("A-day-why", await has(one + ".wk-tip", /^30 wakes .*\d\d:\d\d to \d\d:\d\d\s+A command that ended, 24 times\s+A post on the message board, 6 times$/), "the pointer on a mark: when, and why", await text(one + ".wk-tip"));
    await shot("day-tip"); await wide();
    await over(lane(docs.id), 0.5);
    ok("A-day-off", await seen(`!document.querySelector(${JSON.stringify(one + ".wk-tip")})`), "beside them: nothing");
    await ev(`(document.querySelector(${JSON.stringify(lane(docs.id))}).focus(), true)`);
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37 });
    const tip0 = await text(one + ".wk-tip"); await verb(c1, "sensor.pause", { paused: true }); await has(one, /are paused/);
    ok("A-day-keys", /^1 wake /.test(tip0) && await has(one + ".wk-tip", /^1 wake /) && await ev(`document.activeElement?.dataset.key === "lane ${ID}/${docs.id}"`), "with the arrow keys too, from now back; it stays as the lists come anew", [tip0, await text(one + ".wk-tip")]);
    await verb(c1, "sensor.pause", { paused: false });
    has24({ ...wakes, chats: { ...wakes.chats, ...many } }); await activityAgain();
    ok("A-day-many", await seen(`document.querySelectorAll(${JSON.stringify(one + ".wk-lane")}).length === 20`) && await has(one, /6 more agents, 6 wakes/), "of very many agents the busiest twenty", await text(one));
    await press(`lanes ${ID}`);
    ok("A-day-all", await seen(`document.querySelectorAll(${JSON.stringify(one + ".wk-lane")}).length === 26`), "and all of them, asked for");
    await shot("day-many"); await shot("day-phone", 390, 844, true);
    ok("A-day-phone", await ev(`(() => { const e = document.querySelector("dialog.win .win-body"); return e.scrollWidth <= e.clientWidth && document.querySelector(${JSON.stringify(lane(docs.id))}).offsetWidth > 280 && Math.abs(document.querySelector(${JSON.stringify(one + ".wk-name")}).getBoundingClientRect().top - document.querySelector(${JSON.stringify(one + ".wk-n")}).getBoundingClientRect().top) < 20; })()`), "on a phone a lane has the whole width, its name and count over it, and nothing is off to the side");
    if (shots) {
      // (a busy day, for a picture: the same one each time)
      let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647, names = (await verb(c1, "chat.list")).chats.map((c) => c.id);
      has24({ ...wakes, chats: Object.fromEntries(names.map((id, k) => [id, Array.from({ length: 91 }, (_, q) => { const n = rnd() < 0.75 - k * 0.12 ? 1 + Math.floor(rnd() * 5) : 0, j = Math.round(n * rnd()); return n ? [q, ...(j ? [[j, 0]] : []), ...(n - j ? [[n - j, 1]] : [])] : null; }).filter(Boolean)])) });
      await activityAgain(); await shot("day-busy"); await shot("day-busy-phone", 390, 844, true);
      await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] }); await shot("day-busy-dark"); await send("Emulation.setEmulatedMedia", { features: [] });
    }
    await wide(); has24(wakes); await activityAgain(); await seen(`document.querySelectorAll(${JSON.stringify(one + ".wk-lane")}).length === 2`);
    // (one more than there's room for: behind the fold)
    has24({ ...wakes, chats: { ...wakes.chats, ...Object.fromEntries(Object.entries(many).slice(0, 19)) } }); await activityAgain();
    // (all of them were asked for before: folded again)
    if (await has(one, /Show fewer/, 2000)) await press(`lanes ${ID}`);
    ok("A-day-21", await has(one, /1 more agent, 1 wake/) && await ev(`document.querySelectorAll(${JSON.stringify(one + ".wk-lane")}).length === 20 && document.querySelector(${JSON.stringify(key("lanes " + ID))}).getAttribute("aria-expanded") === "false"`), "twenty-one agents: twenty, and one behind the fold", await text(one));
    // (a chat that nothing but commands woke, renamed)
    const plain = await agent(H, c1, "plain", []);
    has24({ ...wakes, chats: { [plain.id]: [[90, [1, 0]]] } }); await activityAgain(); await has(one + ".wk-name", /plain/);
    await verb(c1, "chat.set", { conversation: plain.id, title: "renamed one" });
    ok("A-day-renamed", await has(one + ".wk-name", /^renamed one$/), "an agent only commands woke, renamed: by its new name", await text(one + ".wk-name"));
    await verb(c1, "chat.remove", { conversation: plain.id });
    // (a tap on one lane, then on another, on a phone)
    has24(wakes); await activityAgain(); await seen(`document.querySelectorAll(${JSON.stringify(one + ".wk-lane")}).length === 2`);
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await send("Emulation.setTouchEmulationEnabled", { enabled: true }); await sleep(300);
    const tap = async (q, part) => { const r = await ev(`(() => { const e = document.querySelector(${JSON.stringify(q)}); e.scrollIntoView({ block: "center" }); const b = e.getBoundingClientRect(); return [b.x + b.width * ${part}, b.y + b.height / 2]; })()`); await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: r[0], y: r[1] }] }); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(400); return text(one + ".wk-tip"); };
    const taps = [await tap(lane(docs.id), 10.5 / 97), await tap(lane(nightly.id), 46.5 / 97), await tap(lane(docs.id), 10.5 / 97)];
    ok("A-day-tap", /^30 wakes /.test(taps[0]) && /^3 wakes /.test(taps[1]) && /^30 wakes /.test(taps[2]), "a tap on another lane: its words stay", taps);
    await send("Emulation.setTouchEmulationEnabled", { enabled: false }); await wide();
    has24(undefined);
    await activityAgain();
    ok("A-day-old", await has(one + ".wk-say", /^What is known of the last 24 hours: [^]*too old to say more: commands, messages and what was deleted since are missing\.$/), "an older host: what it has, and what isn't in it", await text(one));
    after["sensor.list"] = (r) => (r.result?.items.some((i) => i.conversation === far.id) ? r : { ...r, result: { ...r.result, items: [], wakes: undefined, budget: { ...r.result.budget, used: 1 } } }); await activityAgain();
    ok("A-day-old-command", await has(one + ".wk-say", /too old to say what that wake came from, or when: a command, a message/) && !/Nothing here wakes/.test(await text(one)), "…and where only a command woke one", await text(one));
    has24(wakes); await activityAgain();
    await press(`chat ${ID}/${docs.id}`);
    ok("A-day-chat", await has(D + ".win-title", /docs/), "an agent's name opens its own list", await text(D + ".win-title"));
    await press("all");
    // (of very many, how some turns ended isn't read: said)
    has24({ ...wakes, chats: { ...wakes.chats, ...many } }); await activityAgain(); await press(`check ${ID}`); await press(`check-read ${ID}`);
    ok("A-check-some", await has(one + ".wk-check pre", /How turns ended was read for the busiest 20 of 26 chats that were woken, not for the others\./) && await has(one + ".wk-check .act-note", /the last words of the busiest 20 agents\./), "whose last words it doesn't get is said, to the person and in the file", (await text(one + ".wk-check pre")).slice(0, 900));
    await press(`check-no ${ID}`); has24(wakes); await activityAgain();
    // (asked for: nothing is sent before the person does)
    const sent = () => H.chats.get(docs.id).last, before0 = sent();
    // (a computer that answers with the same event again and again isn't asked for ever)
    let asked = 0; after["chat.events"] = (r, raw) => (raw?.conversation === nightly.id && ++asked < 400 ? { ...r, result: { events: raw.after > 1e9 ? [] : [{ seq: 1, t: 0, method: "turn.event", params: {} }], last: 50 } } : r);
    await press(`check ${ID}`); await press(`check-read ${ID}`);
    ok("A-check-stuck", await has(one + ".wk-check pre", /"nightly"[^]*How its turns ended couldn't be read\./) && asked < 10, "a computer whose answers go no further: said, and not asked again and again", [asked, (await text(one + ".wk-check pre")).slice(-600)]);
    await press(`check-no ${ID}`);
    // (one of them has a long turn that runs, which wrote its last 1,000 events; its computer gives at most 150 at once)
    const log = [["turn.event", { turn_id: "t1", event: { type: "text_delta", message: "m", text: "All is well." } }], ["turn.event", { turn_id: "t1", event: { type: "turn_finished", outcome: "completed" } }], ...Array.from({ length: 1000 }, () => ["turn.event", { turn_id: "t2", event: { type: "text_delta", message: "n", text: "x" } }])].map(([method, params], i) => ({ seq: i + 1, t: 0, method, params }));
    // (and of another, the last 400 events begin in the middle of an answer, with three turns' ends after it)
    const said = (turn_id, event) => ({ t: 0, method: "turn.event", params: { turn_id, event } }), log2 = [said("u1", { type: "turn_started" }), said("u1", { type: "message_revised", message: "m", revision: 1 }), ...["It is", " not ", "safe to proceed."].map((text) => said("u1", { type: "text_delta", message: "m", revision: 1, text })), said("u1", { type: "turn_finished", outcome: "completed" }), ...["u2", "u3"].flatMap((u) => [said(u, { type: "turn_started" }), ...Array.from({ length: 197 }, () => said(u, { type: "thinking_delta", text: "x" })), said(u, { type: "turn_finished", outcome: "completed" })])].map((e, i) => ({ seq: i + 1, ...e }));
    after["chat.events"] = (r, raw) => { const l = { [nightly.id]: log, [docs.id]: log2 }[raw?.conversation]; return l ? { ...r, result: { events: l.filter((e) => e.seq > raw.after).slice(0, Math.min(raw.max, 150)), last: l.length } } : r; };
    await press(`check ${ID}`); await press(`check-read ${ID}`);
    ok("A-check-read", await has(one + ".wk-check pre", /# What woke the agents on lab box[^]*commands that ended or went quiet[^]*By source:\n- "A command that ended": 25/) && await has(one + ".wk-check pre", /How its last turns ended:\n- completed/) && await ev(`document.querySelector(${JSON.stringify(one + ".wk-check pre")}).innerHTML.indexOf("<b>") < 0`), "all that it gets can be read first, as text", await text(one + ".wk-check pre"));
    ok("A-check-long", /"nightly"[^]*How its last turns ended:\n- completed; its last words: "All is well\."/.test(await text(one + ".wk-check pre")), "how a turn ended is found also before a long one that runs", (await text(one + ".wk-check pre")).slice(-900));
    ok("A-check-whole", log2.length === 404 && /completed; its last words: "It is not safe to proceed\."/.test(await text(one + ".wk-check pre")), "an answer is quoted from its beginning, also where the last events begin in its middle", [log2.length, /[^\n]*safe to proceed[^\n]*/.exec(await text(one + ".wk-check pre"))?.[0]]);
    delete after["chat.events"];
    await shot("day-check"); await wide();
    const offered = await ev(`[...document.querySelector(${JSON.stringify(one + ".wk-check select")}).options].map((x) => x.textContent)`);
    ok("A-check-who", offered[0] === "A new chat" && offered.includes("docs") && offered.includes("nightly") && !offered.includes("faraway"), "that computer's chats to choose from, a new one first", offered);
    await ev(`(() => { const e = document.querySelector(${JSON.stringify(one + ".wk-check select")}); e.value = ${JSON.stringify(docs.id)}; e.dispatchEvent(new Event("change")); return true; })()`);
    await press(`check-go ${ID}`);
    const inBox = `(document.querySelector("#editor")?.innerText ?? "")`;
    ok("A-check-write", await seen(`!document.querySelector("dialog.win") && document.querySelector("#threads .thread.on")?.dataset.thread === ${JSON.stringify(docs.id)} && /Look through what woke my agents on lab box[^]*Change nothing yet\.[^]*wakes\.txt/.test(${inBox})`, 15000), "that chat, with the question and the file in its box", await ev(inBox));
    const file = readdirSync(join(home, "work"), { recursive: true }).concat(readdirSync(home, { recursive: true })).map(String).filter((f) => /Attachments\/wakes\.txt$/.test(f));
    ok("A-check-unsent", sent() === before0 && !H.chats.isRunning(docs.id) && file.length > 0, "nothing is sent: that's for the person to press", [before0, sent(), file]);
    await shot("day-written"); await wide();
    // (the new chat doesn't open, as that computer was forgotten at that moment: the chat shown, on another, gets nothing)
    await ev(`(document.querySelector('#threads [data-thread="${far.id}"]').click(), true)`); await until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${JSON.stringify(far.id)}`);
    await mouse("#activity-btn"); await until(`!!document.querySelector("dialog.win")`); await press(`check ${ID}`);
    await until(`document.querySelector(${JSON.stringify(key("check-go " + ID))})?.disabled === false`);
    await ev(`(() => { const k = "sb-hosts-v1", now = () => dispatchEvent(new StorageEvent("storage", { key: k })), l = window.hosts0 = localStorage.getItem(k), v = JSON.parse(l), b = document.querySelector(${JSON.stringify(key("check-go " + ID))});
      localStorage.setItem(k, JSON.stringify(Array.isArray(v) ? v.filter((h) => h.id !== ${JSON.stringify(ID)}) : { ...v, hosts: v.hosts.filter((h) => h.id !== ${JSON.stringify(ID)}) })); now(); b.click(); return true; })()`);
    ok("A-check-stays", await has("#toast", /didn't open, so nothing was written/) && !/Look through/.test(await ev(inBox)) && !readdirSync(home2, { recursive: true }).some((f) => /wakes/.test(String(f))), "the new chat didn't open: nothing is written into the chat that is shown, nor on its computer", [await text("#toast"), await ev(inBox)]);
    await ev(`(localStorage.setItem("sb-hosts-v1", window.hosts0), dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-v1" })), true)`);
    await until(`!!document.querySelector('#threads [data-thread="${docs.id}"]')`, 15000);
    delete after["sensor.list"];
    // (Home shown over the chosen chat, and not left, as a file open there can't be saved, nor a copy of it: nothing for the chat behind it)
    await ev(`(document.querySelector('#threads [data-thread="${docs.id}"]').click(), true)`); await until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${JSON.stringify(docs.id)}`);
    await mouse("#brand"); await until(`document.body.classList.contains("file-main")`);
    const treeRow = `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.querySelector(".ft-name")?.textContent === "held.txt")`, shownHost = `document.querySelector("#artifacts .pane-host:not([hidden])")`, area = `${shownHost}?.querySelector("textarea.lf-edit")`, place = `globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("machine:${ID}")`;
    await until(`!!${treeRow}`); await ev(`(${treeRow}.click(), true)`);
    await until(`[...${shownHost}?.querySelectorAll(".place-head .mode-toggle") ?? []].some((b) => !b.hidden && /Edit/.test(b.textContent))`);
    await ev(`([...${shownHost}.querySelectorAll(".place-head .mode-toggle")].find((b) => !b.hidden && /Edit/.test(b.textContent)).click(), true)`); await until(`!!${area}`);
    await ev(`(() => { const l = ${place}; window.write0 = l.writeIfUnchanged; window.create0 = l.create; l.writeIfUnchanged = async () => { throw new Error("refused"); }; l.create = function (path, ...x) { return /held/.test(path) ? Promise.reject(new Error("refused")) : window.create0.call(this, path, ...x); }; ${area}.focus(); return true; })()`); await send("Input.insertText", { text: "mine " });
    const kept = () => readdirSync(join(home, "Attachments")).length, kept0 = kept();
    await mouse("#activity-btn"); await until(`!!document.querySelector("dialog.win")`); await press(`check ${ID}`);
    await until(`document.querySelector(${JSON.stringify(key("check-go " + ID))})?.disabled === false`);
    await ev(`(() => { const e = document.querySelector(${JSON.stringify(one + ".wk-check select")}); e.value = ${JSON.stringify(docs.id)}; e.dispatchEvent(new Event("change")); document.querySelector("#toast").textContent = ""; return true; })()`);
    await press(`check-go ${ID}`);
    ok("A-check-home", await has("#toast", /didn't open, so nothing was written/, 15000) && await ev(`document.body.classList.contains("file-main") && /mine /.test(${area}?.value ?? "")`) && kept() === kept0, "Home wasn't left: nothing is saved or written for the chat behind it, and the text there stays", [await text("#toast"), kept0, kept(), await ev(`document.body.className`)]);
    await ev(`(${place}.writeIfUnchanged = window.write0, ${place}.create = window.create0, ${area}.focus(), true)`); await send("Input.insertText", { text: "again " });
    for (let i = 0; i < 200 && !/again/.test(readFileSync(join(home, "held.txt"), "utf8")); i++) await sleep(50);
    await mouse("#activity-btn"); await until(`!!document.querySelector("dialog.win")`);
    await press(`check ${ID}`); await press(`check-go ${ID}`);
    ok("A-check-new", await seen(`!document.querySelector("dialog.win") && ![${[docs.id, nightly.id].map((x) => JSON.stringify(x)).join()}].includes(document.querySelector("#threads .thread.on")?.dataset.thread) && /Look through what woke/.test(${inBox})`, 15000), "or a new chat there, the same", await ev(inBox));
    await mouse("#activity-btn"); await until(`!!document.querySelector("dialog.win")`);
  }

  // ---- a computer that stops
  await H2.stop();
  ok("A-off", await has(`${D}[data-host="${ID2}"]`, /workshop isn't connected\. This is how it last was[^]*faraway/, 15000) && !(await ev(`!!document.querySelector('dialog.win [data-key="menu ${ID2}"]')`)), "one that stopped is shown as it last was", await body());
  await press(`chat ${ID2}/${far.id}`); await press(`row ${ID2}/${p2}`);
  ok("A-off-acts", await ev(`[...document.querySelectorAll("dialog.win .act-more button")].length > 0 && [...document.querySelectorAll("dialog.win .act-more button")].every((b) => b.disabled)`), "with nothing of it to press");
  await shut();
  ok("A-page", exceptions.length === 0, "nothing of it threw on the page", exceptions);

  // ---- signed out
  const secret = await propose(nightly, { kind: "prompt", title: "Private proposal", prompt: "Look." });
  await mouse("#activity-btn"); await press(`no ${ID}/${secret}`);
  ok("A-said", await said(/Declined “Private proposal”/), "declined, and said");
  await ev(`(localStorage.removeItem("sb-hosts-v1"), window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-v1" })), true)`);
  ok("A-forgotten", await seen(`document.querySelector("#activity-btn").hidden && !/nightly|faraway|Morning plan|Private/.test(document.querySelector("dialog.win")?.innerText ?? "")`), "the computers forgotten, in another tab: nothing of theirs is left in it", await text(D));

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
