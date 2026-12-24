// ci: web-artifacts.2 order=32 runner=bun chrome
// The memory of the person's computers (memory/view.ts, page/memory.ts), in headless Chromium against two assembled hosts
// whose agents write notes with their own tools: every note of both in one list; what an agent says the person decided
// waits for them, is shown whole with what doesn't show written out, and is confirmed by their own click only; a new
// version of their note replaces it once they say so; a brief approved; pinned, put away, brought back; a message of
// theirs, or the part they selected, remembered; words being typed stay while notes change and over a closed window; an
// edit undone; an agent's markup makes no element; a computer that stops is shown as it was; one forgotten leaves nothing.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-memory.mjs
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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-memory-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder with a project in it, removed at the end unless KEEP=1; its own folder inside that
//  home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-memhome-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
process.env.STUB_REQUESTS = join(home, "requests.jsonl");
process.env.STUB_HOLD = join(home, "hold");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
// (what the test does before one of the page's calls is answered)
const before = {}, call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { await before[name]?.(raw); return call0.call(this, name, raw, ctx); };
let H = startHost({ ...hostOpts, port: 0 });
const home2 = mkdtempSync(join(tmpdir(), "sb-agents-memhome2-"));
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
  const helper = await agent(H, c1, "helper", []), far = await agent(H2, c2, "faraway", []);
  const verb = async (c, m, p = {}) => { const r = await c.call(m, p); if (r.error) throw new Error(`${m}: ${r.error.message}`); return r.result; };
  const ID = H.transport.keys.id, ID2 = H2.transport.keys.id;

  const text = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`);
  const D = "dialog.win ", has = (q, re, ms) => seen(`${re}.test(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`, ms);
  /** the person's own click (what a script's click isn't), on the button whose key starts so */
  const at = (q) => ev(`(() => { const e = document.querySelector(${JSON.stringify(q)}); if (!e || e.disabled) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  const mouse = async (q) => { const p = await at(q); if (!p) return false; for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: p[0], y: p[1], button: "left", clickCount: 1 }); return true; };
  const key = (k) => `${D}[data-key^="${k}"]`;
  const press = async (k) => (await seen(`!!document.querySelector(${JSON.stringify(key(k))}) && !document.querySelector(${JSON.stringify(key(k))}).disabled`, 5000)) && mouse(key(k));
  const said = (re, ms) => has(D + ".win-said", re, ms), body = () => text(D + ".win-body");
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


  // ---- what agents wrote
  await shot("nothing"); await wide();
  const write = async (a, x) => /[a-z0-9]{6,12}-[0-9a-f]{8}/.exec(await a.call("memory_write", x))[0];
  const notes = async (c = c1) => (await verb(c, "memory.list", { archived: true })).notes, note = async (id, c) => (await notes(c)).find((n) => n.id === id);
  const fact = await write(helper, { kind: "fact", description: "<b>Builds</b> take nine minutes", body: "<img src=x onerror=window.pwned=1>\nMeasured on Monday." });
  const says = await write(helper, { kind: "decision", description: "Never push on Fridays", body: "They said so.\u202e\nIn the morning." });
  const brief = await write(helper, { kind: "brief", name: "style", description: "How we write", body: "Short sentences." });
  const mine = (await verb(c1, "memory.write", { kind: "decision", description: "Use tabs", body: "Everywhere." })).note.id;
  await write(far, { kind: "lesson", description: "The far disk fills up", body: "Watch it.", triggers: ["disk"] });

  await ev(`document.querySelector('#threads [data-thread="${helper.id}"]').click()`);
  ok("M-lazy", !(await ev(`performance.getEntriesByType("resource").some((x) => x.name.includes("/agents/memory.js"))`)), "its file isn't fetched before it's opened");
  // (from a computer's own page)
  const openPanel = async () => { await ev(`document.querySelector('#threads [title^="lab box:"]').click()`); await until(`!!document.querySelector("dialog.host-page-dlg")`, 5000); };
  await openPanel();
  await ev(`[...document.querySelectorAll("dialog.host-page-dlg button")].find((b) => b.textContent === "Memory…").click()`);
  ok("M-open", await has(D + ".win-body", /Waiting for you[^]*Never push on Fridays[^]*Kept[^]*Use tabs/, 10000) && !/far disk/.test(await body()), "a computer's page opens its memory, what waits first", await body());
  ok("M-inert", (await body()).includes("<b>Builds</b> take nine minutes") && !(await ev(`!!window.pwned || !!document.querySelector("dialog.win .mem-t b, dialog.win img")`)), "an agent's markup is text");
  await ev(`(() => { const s = document.querySelector('dialog.win [data-key="only"]'); s.value = ""; s.onchange(); })()`);
  ok("M-both", await has(D + ".win-body", /The far disk fills up[^]*workshop/, 5000), "every computer's, in one list", await body());
  await shot("memory"); await shot("memory-phone", 390, 780, true); await wide();

  // ---- the person's word
  await press(`note ${ID}/${says}`);
  ok("M-whole", await has(D + ".mem-text", /They said so\.U\+202E\s+In the morning\./) && /An agent says you said this/.test(await body()), "opened: the whole of it, what doesn't show written out", await body());
  await ev(`document.querySelector(${JSON.stringify(key("confirm"))}).click()`); await sleep(300);
  ok("M-person", (await note(says)).provenance === "relayed", "a script's click on Confirm confirms nothing");
  await shot("memory-open");
  await press("confirm");
  ok("M-confirm", await said(/^Confirmed/) && (await note(says)).provenance === "confirmed" && await seen(`!document.querySelector(${JSON.stringify(key("confirm"))})`), "the person's click does", await text(D));
  const tabs2 = await write(helper, { kind: "decision", description: "Use spaces", body: "Two.", replaces: mine });
  ok("M-version", await seen(`!!document.querySelector(${JSON.stringify(key(`note ${ID}/${tabs2}`))})`) && await press(`note ${ID}/${tabs2}`) && await has(D + ".mem-more", /replace “Use tabs”\. That one holds until you confirm this/), "a new version an agent wrote of the person's note says so", await body());
  await press("confirm"); await said(/^Confirmed/);
  ok("M-replaced", (await note(mine)).superseded_by === tabs2 && await seen(`!/Use tabs/.test(document.querySelector("dialog.win .win-body").innerText)`), "confirmed: the old one is replaced, and out of the list");
  await press(`note ${ID}/${brief}`); await press("approve");
  ok("M-brief", await said(/^Approved/) && !!(await note(brief)).approved, "a brief approved as it is");
  await press("approve");
  ok("M-brief-back", await said(/aren't given it/) && !(await note(brief)).approved, "and the approval taken back");

  // ---- changed, pinned, put away
  await press(`note ${ID}/${fact}`); await press(`pinned ${ID}/${fact}`);
  ok("M-pin", await said(/^Pinned/) && (await note(fact)).pinned, "pinned");
  await press(`edit ${ID}/${fact}`);
  await ev(`(() => { const e = document.querySelector(${JSON.stringify(key("text"))}); e.focus(); e.setSelectionRange(0, 0); })()`);
  await send("Input.insertText", { text: "Words of mine. " });
  await write(helper, { kind: "fact", description: "Another one", body: "" });
  ok("M-typing", await ev(`(() => { const e = document.activeElement; return e.dataset.key?.startsWith("text ") && e.value.startsWith("Words of mine. ") && e.selectionStart === 15; })()`), "a note written meanwhile: the words typed and the caret stay", await ev(`document.activeElement?.outerHTML.slice(0, 200)`));
  await press("close"); await until(`!document.querySelector("dialog.win")`);
  await openPanel(); await ev(`[...document.querySelectorAll("dialog.host-page-dlg button")].find((b) => b.textContent === "Memory…").click()`);
  await until(`!!document.querySelector("dialog.win")`); if (!(await ev(`!!document.querySelector(${JSON.stringify(key(`edit ${ID}/${fact}`))})`))) await press(`note ${ID}/${fact}`);
  await press(`edit ${ID}/${fact}`);
  ok("M-kept", await seen(`document.querySelector(${JSON.stringify(key("text"))})?.value.startsWith("Words of mine. ")`), "the window closed and opened: they're still there", await body());
  await press("save");
  ok("M-saved", await said(/^Saved/) && (await note(fact)).body.startsWith("Words of mine. "), "saved", await text(D));
  await press("log");
  ok("M-log", await has(D + ".win-body", /edited/, 5000) && /Words of mine/.test(await body()), "What changed lists it, with the words before and after", await body());
  await shot("memory-log");
  await press(`undo ${ID}`);
  ok("M-undo", await said(/Put back/) && !(await note(fact)).body.startsWith("Words of mine"), "and puts it back");
  await press("all");
  await press(`note ${ID}/${fact}`); if (!(await ev(`!!document.querySelector(${JSON.stringify(key("archived"))})`))) await press(`note ${ID}/${fact}`);
  await press("archived");
  ok("M-away", await said(/^Put away/) && (await note(fact)).archived && await seen(`!/nine minutes/.test(document.querySelector("dialog.win .win-body").innerText)`), "put away: out of the list, never deleted");
  await mouse(key("old")); await seen(`/nine minutes/.test(document.querySelector("dialog.win .win-body").innerText)`);
  if (!(await ev(`!!document.querySelector(${JSON.stringify(key("archived"))})`))) await press(`note ${ID}/${fact}`);
  await press("archived");
  ok("M-back", await said(/^Back/) && !(await note(fact)).archived, "and brought back");
  await press("close"); await until(`!document.querySelector("dialog.win")`);

  // ---- one of their messages
  await seen(`!!document.querySelector("#log .user .remember-msg")`);
  await mouse("#log .user .remember-msg");
  ok("M-remember", await seen(`document.querySelector(${JSON.stringify(key("line new"))})?.value === "echo hello"`), "Remember on a message: its words are ready to keep", await body());
  await ev(`(() => { const e = document.querySelector(${JSON.stringify(key("line new"))}); e.focus(); e.select(); })()`); await send("Input.insertText", { text: "Say hello first" });
  await ev(`(() => { const s = document.querySelector('dialog.win [data-key="kind new"]'); s.value = "profile"; s.onchange(); })()`);
  ok("M-choices", await ev(`document.querySelector(${JSON.stringify(key("line new"))}).value === "Say hello first"`), "another choice keeps the words");
  await shot("remember");
  await press("keep new");
  ok("M-remembered", await said(/^Kept on lab box/) && (await notes()).some((n) => n.description === "Say hello first" && n.kind === "profile" && n.provenance === "confirmed" && n.author.by === "person"), "kept as the person's own", await text(D));
  await press("close"); await until(`!document.querySelector("dialog.win")`);
  await ev(`(() => { const t = document.querySelector("#log .user .bubble"), w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT).nextNode(), r = document.createRange(); r.setStart(w, 5); r.setEnd(w, 10); getSelection().removeAllRanges(); getSelection().addRange(r); })()`);
  await mouse("#log .user .remember-msg");
  ok("M-part", await seen(`document.querySelector(${JSON.stringify(key("line new"))})?.value === "hello"`), "only what was selected of it", await ev(`document.querySelector(${JSON.stringify(key("line new"))})?.value`));
  await press("drop new"); await sleep(100);

  // ---- a computer that stops
  await ev(`(() => { const s = document.querySelector('dialog.win [data-key="only"]'); s.value = ""; s.onchange(); })()`);
  await H2.stop();
  ok("M-off", await has(D + ".win-body", /workshop isn't connected[^]*as they last were[^]*far disk/, 15000), "one that stopped is shown as it last was", await body());
  await press("new"); await ev(`(() => { const e = document.querySelector(${JSON.stringify(key("line new"))}); e.focus(); })()`); await send("Input.insertText", { text: "Unsaved secret plan" });
  ok("M-page", exceptions.length === 0, "nothing of it threw on the page", exceptions);
  await ev(`(localStorage.removeItem("sb-hosts-v1"), window.dispatchEvent(new CustomEvent("sb-hosts-forgotten")), window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-v1" })), true)`);
  ok("M-forgotten", await seen(`!/far disk|Use spaces|Say hello/.test(document.querySelector("dialog.win")?.innerText ?? "")`), "the computers forgotten: nothing of theirs is left in it", await text(D));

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
