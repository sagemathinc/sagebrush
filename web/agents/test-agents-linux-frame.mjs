// ci: web-artifacts.1 order=23 runner=bun chrome
// Claude and Codex in the browser on the Agents page (page/linux.ts, page/linux-frame.ts, workspace/agent-frame-host.ts),
// with a stand-in for /linux/frame on another origin (the real frame is web/cloud/linux's, tested there across real
// origins): the page makes the frame only when a turn (or >_) needs it, hands it a port only after its hello from that
// frame at that origin, and answers its tool calls from the real file tools and run verbs, under the grant.
// Checked: the chooser and the per-chat model and thinking menus with exact versions (Claude Code 2.1.354; Opus 5.6,
// Fable 5.2, Sonnet 5.6, Haiku 5.5; Codex's own catalog); a turn's events drawn in the chat; a hello from another
// window ignored; the grant (exactly the file tools and run verbs); read and write of this browser's files through it,
// the change credited to the agent; a tool outside the grant, the other agent's actor, a call for another chat and a
// write outside this browser refused; a message while the turn can't take a steer queued and sent after it, and once it
// can, a steer; handoff to another agent carrying the conversation, and given again by Retry after a failed start;
// notebook_check running code cells; a new chat keeping the agent it inherited when another chat switches later; a
// context clear kept across reloads until the frame has it; >_ shows the panel; the reload guard.
// Pictures: read on a PNG, JPEG, GIF, WebP (drawn for real: scaled, its first frame, a photo's place dropped) and on what
// can't be one; a message's pictures sent with its turn and its steer to a frame that takes them, and to an older one said.
// A picture Codex drew: kept in this browser with the chat's others, shown in the chat, there after a reload.
// The page's CSP admits only the two deployments' Linux origins in frame-src (test-agent-frame-host.mjs checks that), so
// this test bypasses CSP to frame its loopback stand-in. Who is offered any of it: test-agents-linux-offer.mjs.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=/usr/bin/chromium bun web/agents/test-agents-linux-frame.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { plainBox } from "./plain-box.mjs";
// (texts compared whole: a zone said would add the person's local time to them)
process.env.TZ = "UTC";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => { checks++; if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`); };

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const APP = `http://127.0.0.1:${port}`;
// (the stand-in frame: its handshake as the real one does it, and a handle for this test to act as the frame)
const FRAME_JS = (app) => `window.__f = { seen: [], connects: 0 };
addEventListener("message", (e) => {
  if (e.source !== parent || e.origin !== ${JSON.stringify(app)} || !e.data?.connect || e.ports.length !== 1) return;
  __f.connects++;
  __f.port = e.ports[0];
  __f.port.onmessage = (m) => __f.seen.push(m.data);
  __f.port.postMessage({ tells: { steers: true } });
  __f.port.postMessage({ ready: { v: 1, claude: "2.1.354", codex: "0.177.4" } });
});
__f.send = (m) => __f.port.postMessage(m);
parent.postMessage({ hello: { v: 1 } }, ${JSON.stringify(app)});`;
const ISO = { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "cross-origin" };
const linux = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch(req) {
  const u = new URL(req.url);
  if (u.pathname === "/linux/frame") return new Response(`<!doctype html><html><body><p>stand-in frame</p><script src="/linux/frame.js"></script></body></html>`, { headers: { "content-type": "text/html", ...ISO } });
  if (u.pathname === "/linux/frame.js") return new Response(FRAME_JS(APP), { headers: { "content-type": "text/javascript", ...ISO } });
  if (u.pathname === "/evil") return new Response(`<!doctype html><script>parent.postMessage({ hello: { v: 1 } }, "*"); addEventListener("message", (e) => { window.__got = (window.__got ?? 0) + 1; });</script>`, { headers: { "content-type": "text/html", ...ISO } });
  return new Response("not found", { status: 404 });
} });
const LINUX = `http://localhost:${linux.port}`;
// (another window at the Linux origin itself: the right origin, but not the frame the page made)
const EVIL = LINUX;

const profile = mkdtempSync(join(tmpdir(), "sb-agents-linux-frame-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await socketOpen(cdp);
  let n = 0;
  const waiting = new Map(), sessions = new Map();
  let exceptions = [], dialogs = 0;
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); return; }
    if (m.method === "Page.javascriptDialogOpening") dialogs++, cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
    else if (m.method === "Runtime.exceptionThrown" && !m.sessionId) exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Target.attachedToTarget") { const s = m.params.sessionId; sessions.set(m.params.targetInfo.targetId, s); void send("Runtime.runIfWaitingForDebugger", {}, s); }
  };
  const send = (method, params = {}, sessionId) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); return () => waiting.delete(id); });
  const evalIn = async (sessionId, expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId); if (r?.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r?.result?.value; };
  const ev = (expression) => evalIn(undefined, expression);
  const until = async (expr, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(notYet)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  /** The stand-in frame's own session (another site: its own process, an attached target). */
  const frameSession = async (part = "/linux/frame") => {
    for (let i = 0; i < 200; i++) {
      const t = ((await send("Target.getTargets")).targetInfos ?? []).findLast((x) => x.type === "iframe" && x.url.includes(part) && sessions.has(x.targetId));
      if (t) return sessions.get(t.targetId);
      await sleep(50);
    }
    throw new Error("no frame " + part);
  };
  let F = null;
  const fe = (expr) => evalIn(F, expr);
  const fUntil = async (expr, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fe(expr).catch(notYet)) return true; await sleep(50); } throw new Error("timeout (frame): " + expr); };
  const say = async (text) => {
    if (!(await ev(`!!document.querySelector('#editor textarea')`))) {
      const [x, y] = await ev(`(() => { const r = document.querySelector('#editor .mb-block').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    }
    await until(`!!document.querySelector('#editor textarea')`);
    await ev(`document.querySelector('#editor textarea').focus()`);
    await send("Input.insertText", { text });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
  };
  await send("Page.enable"); await plainBox(send);
  await send("Runtime.enable");
  await send("Page.setBypassCSP", { enabled: true });
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
  const url = `${APP}/agents/?speed=20&ui=next&chat`;
  // (the frame's address set from an address of this site that has no page: nothing is wiped under a page that runs)
  await send("Page.navigate", { url: `${APP}/agents/manifest.none` });
  await until(`location.origin === ${JSON.stringify(APP)} && document.readyState === 'complete'`);
  await ev(`localStorage.setItem("lp-linux-origin", ${JSON.stringify(LINUX)})`);
  await send("Page.navigate", { url });
  await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`, 30000);
  const REG = `globalThis[Symbol.for('sagebrush.file-locations.v1')].registered.get('browser')`;
  await until(`!!${REG}`, 20000);
  await ev(`${REG}.create("/notes.md", new TextEncoder().encode("hello notes\\n")).then(() => true)`);
  ok("LF-button", await ev(`!!document.getElementById('lp-term-btn') && !document.querySelector('.lp-panel')`), ">_ beside the status; no frame yet (nothing has needed Linux)");

  // ---- the chooser: Claude or Codex, then in your browser or on your computer
  await ev(`(document.getElementById('who').click(), true)`);
  await until(`!!document.querySelector('.lp-dlg .lp-two .lp-agent')`);
  const cards = await ev(`[...document.querySelectorAll('.lp-dlg .lp-two .lp-agent')].map((b) => b.querySelector('b')?.textContent)`);
  ok("LF-chooser", JSON.stringify(cards.slice(0, 2)) === JSON.stringify(["Claude", "Codex"]), "the chooser: Claude and Codex (and the open models' card)", cards);
  await ev(`([...document.querySelectorAll('.lp-dlg .lp-agent')].find((b) => b.querySelector('b')?.textContent === 'Claude').click(), true)`);
  await until(`[...document.querySelectorAll('.lp-dlg .lp-opt b')].some((b) => b.textContent === 'Claude in your browser')`);
  const ways = await ev(`[...document.querySelectorAll('.lp-dlg .lp-opt b')].map((b) => b.textContent)`);
  ok("LF-ways", JSON.stringify(ways) === JSON.stringify(["Claude in your browser", "Claude on your computer"]), "then where it runs: in your browser, or on your computer", ways);
  await ev(`([...document.querySelectorAll('.lp-dlg .lp-opt')].find((b) => b.textContent.startsWith('Claude in your browser')).click(), true)`);
  await until(`!document.querySelector('.lp-dlg') && !document.getElementById('agent-opts').hidden`);
  const menus = await ev(`(() => { const box = document.getElementById('agent-opts'); const [m, e] = box.querySelectorAll('select'); return { ver: box.querySelector('.lp-ver')?.textContent, models: [...m.options].map((o) => [o.value, o.text]), model: m.value, efforts: [...e.options].map((o) => [o.value, o.text]) }; })()`);
  ok("LF-menus", menus.ver === "Claude Code 2.1.354" && JSON.stringify(menus.models) === JSON.stringify([["claude-opus-5-6", "Opus 5.6"], ["claude-fable-5-2", "Fable 5.2"], ["claude-sonnet-5-6", "Sonnet 5.6"], ["claude-haiku-5-5", "Haiku 5.5"]]) && menus.model === "claude-opus-5-6" && JSON.stringify(menus.efforts) === JSON.stringify([["low", "Low"], ["", "Medium (default)"], ["high", "High"], ["xhigh", "Xhigh"], ["max", "Max"]]), "the chat's menus: Claude Code 2.1.354, the four models by exact ID and version (Opus by default), the thinking levels, the default one by name", menus);
  ok("LF-lazy", await ev(`!document.querySelector('.lp-panel')`), "choosing makes no frame");
  // (on a phone: not squeezed into the empty box's one row; tapped, the box opens with both, each to read and to press, and
  // stays open while one of them is used)
  for (const w of [390, 320]) {
    await ev(`(document.activeElement?.blur(), true)`);
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: 684, deviceScaleFactor: 1, mobile: true }); await send("Emulation.setTouchEmulationEnabled", { enabled: true });
    const slim = `document.querySelector('.composer').classList.contains('slim')`, two = `[...document.querySelectorAll('#agent-opts select')]`;
    const tap = async (sel) => { const [x, y] = await ev(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(450); };
    const shut = await until(slim, 5000) && await ev(`${two}.map((e) => e.checkVisibility())`);
    // (the list beside the chat has slid away)
    const free = await until(`(() => { const e = document.querySelector('#editor'), r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })()`, 5000).catch(() => false);
    if (!free) console.log("over the box:", await ev(`(() => { const r = document.querySelector('#editor').getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2).outerHTML.slice(0, 200) + document.body.className; })()`));
    await tap("#editor");
    const open = await ev(`({ slim: ${slim}, two: ${two}.map((e) => { const r = e.getBoundingClientRect(), c = document.createElement('canvas').getContext('2d'); c.font = getComputedStyle(e).font; return { words: e.selectedOptions[0].text, w: Math.round(r.width), need: Math.round(c.measureText(e.selectedOptions[0].text).width), in: r.left >= 0 && r.right <= innerWidth, hit: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === e }; }) })`);
    const kept = await ev(`(${two}[1].focus(), new Promise((r) => setTimeout(() => r(!${slim} && ${two}.every((e) => e.checkVisibility())), 400)))`);
    ok(`LF-menus-${w}`, JSON.stringify(shut) === "[false,false]" && !open.slim && open.two.every((x) => x.in && x.hit && x.w >= x.need + 4) && kept, `on a phone of ${w} px: the box, tapped, has both menus, each wide enough for its words, and stays open while one is used`, { shut, open, kept });
    if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `tab-${w}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  }
  await ev(`(document.activeElement?.blur(), true)`); await send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
  await ev(`(() => { const [m, e] = document.querySelectorAll('#agent-opts select'); m.value = 'claude-sonnet-5-6'; m.dispatchEvent(new Event('change')); const e2 = document.querySelectorAll('#agent-opts select')[1]; e2.value = 'high'; e2.dispatchEvent(new Event('change')); return true; })()`);

  // ---- a turn: the frame made, the port handed over, the turn sent with the chat's model and thinking level
  await say("hello frame");
  await until(`!!document.querySelector('.lp-panel iframe')`);
  const attrs = await ev(`(() => { const f = document.querySelector('.lp-panel iframe'); return { src: f.src, allow: f.getAttribute('allow'), sandbox: f.getAttribute('sandbox'), hidden: getComputedStyle(f).visibility === 'hidden' && !!f.closest('[inert]') }; })()`);
  ok("LF-frame", attrs.src === `${LINUX}/linux/frame` && attrs.allow === "cross-origin-isolated" && attrs.sandbox === "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" && attrs.hidden, "the frame: on the Linux origin's /linux/frame, cross-origin isolated, sandboxed (no top navigation), its panel hidden", attrs);
  F = await frameSession();
  await fUntil(`__f.seen.some((m) => m.turn)`);
  const first = JSON.parse(await fe(`JSON.stringify(__f.seen)`));
  const grantMsg = first[0], turnMsg = first.find((m) => m.turn);
  ok("LF-order", !!grantMsg?.grant && first.indexOf(turnMsg) > 0 && !!first[1].look && first.slice(2, first.indexOf(turnMsg)).every((m) => m.clear || m.hold) && first.slice(0, first.indexOf(turnMsg)).findLast((m) => m.hold)?.hold.on !== true, "the grant first, then the look; anything else before the turn only the chat's queued clear (its agent chosen before the frame existed), and a hold that is over (till this tab has Linux)", first.map((m) => Object.keys(m)[0]));
  const names = grantMsg?.grant?.tools?.map((t) => t.name) ?? [];
  ok("LF-time-rule", /Give times in the person's time zone/.test(grantMsg?.grant?.instructions ?? ""), "the agents' instructions: times in the person's zone");
  ok("LF-grant", JSON.stringify(names) === JSON.stringify(["volumes", "ls", "read", "write", "edit", "open", "notebook_check", "whiteboard_read", "whiteboard_add", "whiteboard_change", "whiteboard_delete", "whiteboard_run", "find_message", "run_notebook", "run_file", "latex_build", "memory_index", "memory_search", "memory_read", "memory_brief", "memory_write", "memory_archive", "board_read", "board_search", "board_post", "board_reply", "board_claim", "board_done", "find_bookmark"]) && /by address/.test(grantMsg.grant.instructions), "the grant, first: exactly the address file tools, find_message and find_bookmark, the three run verbs and those of the memory and the board, and their instructions", names);
  const T = turnMsg?.turn;
  ok("LF-turn", T && T.agent === "claude" && T.model === "claude-sonnet-5-6" && T.effort === "high" && T.prompt === "hello frame" && /^[\w.-]+$/.test(T.chat), "then the turn: Claude, the chat's model and thinking level, the message", T);
  const chat = T.chat, tid = T.id;
  ok("LF-connects", await fe(`__f.connects`) === 1, "one port handed over");
  // (a window of another site in the page says hello too: ignored)
  await ev(`(() => { const f = document.createElement('iframe'); f.src = ${JSON.stringify(EVIL + "/evil")}; document.body.append(f); return true; })()`);
  await sleep(800);
  ok("LF-evil-hello", await fe(`__f.connects`) === 1 && (await evalIn(await frameSession("/evil"), "window.__got ?? 0")) === 0, "a hello from another window, even at the Linux origin: no port for it, and the frame keeps its own");
  // events: drawn in the chat
  await fe(`(() => { for (const d of [{ type: "turn_started" }, { type: "turn_info", model: "claude-sonnet-5-6", effort: "high" }, { type: "message_revised", message: "m1", revision: 1 }, { type: "text_delta", message: "m1", revision: 1, text: "Hello from the frame" }]) __f.send({ event: { turn: ${tid}, draft: d } }); return true; })()`);
  await until(`document.body.innerText.includes('Hello from the frame')`);
  ok("LF-text", true, "the turn's text drawn in the chat");

  // ---- tool calls through the grant
  const call = async (c, ms = 20000) => {
    const id = await fe(`(__f.nextId = (__f.nextId ?? 100) + 1)`);
    await fe(`(__f.send({ call: { id: ${id}, ...${JSON.stringify(c)} } }), true)`);
    await fUntil(`__f.seen.some((m) => m.result?.id === ${id})`, ms);
    return JSON.parse(await fe(`JSON.stringify(__f.seen.find((m) => m.result?.id === ${id}).result)`));
  };
  let r = await call({ chat, actor: "agent:claude-in-browser", name: "read", args: { path: "browser:/notes.md" } });
  const rev = /revision (sha256:[0-9a-f]+)/.exec(r.content?.[0]?.text ?? "")?.[1];
  ok("LF-read", !r.isError && /hello notes/.test(r.content[0].text) && !!rev, "read browser:/notes.md: its text and revision, from the page's own file tools", r);
  r = await call({ chat, actor: "agent:claude-in-browser", name: "write", args: { path: "browser:/made/by-claude.md", content: "# made in the frame\n" } });
  ok("LF-write", !r.isError && /Made browser:\/made\/by-claude\.md/.test(r.content[0].text), "write a new file in this browser", r);
  ok("LF-written", await ev(`${REG}.read("/made/by-claude.md").then((x) => new TextDecoder().decode(x.bytes))`) === "# made in the frame\n", "  ...it is there, in this browser's workspace");
  r = await call({ chat, actor: "agent:claude-in-browser", name: "edit", args: { path: "browser:/notes.md", old_string: "hello", new_string: "hi", expected_revision: rev } });
  ok("LF-edit", !r.isError && await ev(`${REG}.read("/notes.md").then((x) => new TextDecoder().decode(x.bytes))`) === "hi notes\n", "edit on the revision read: changed", r);
  r = await call({ chat, actor: "agent:claude-in-browser", name: "write", args: { path: "browser:/notes.md", content: "overwritten" } });
  ok("LF-no-blind", r.isError && await ev(`${REG}.read("/notes.md").then((x) => new TextDecoder().decode(x.bytes))`) === "hi notes\n", "a write over a file without its revision: refused, nothing written", r);
  r = await call({ chat, actor: "agent:claude-in-browser", name: "write", args: { path: "browser:/Cloud/x/y.md", content: "x" } });
  ok("LF-no-cloud", r.isError && /Cloud/.test(r.content[0].text), "a write into this browser's /Cloud/ (Cloud's): refused", r);
  r = await call({ chat, actor: "agent:claude-in-browser", name: "workspace_write", args: { path: "/notes.md", text: "x", base: 0 } });
  ok("LF-not-granted", r.isError && /no tool workspace_write/.test(r.content[0].text), "a tool outside the grant (the prototype's workspace_write): refused", r);
  r = await call({ chat, actor: "agent:codex-in-browser", name: "read", args: { path: "browser:/notes.md" } });
  ok("LF-other-actor", r.isError && /only during a turn/.test(r.content[0].text), "the other agent's actor in this Claude turn: refused", r);
  r = await call({ chat: "another-chat", actor: "agent:claude-in-browser", name: "read", args: { path: "browser:/notes.md" } });
  ok("LF-other-chat", r.isError, "a call for a chat with no turn running: refused", r);
  r = await call({ chat, actor: "agent:claude-in-browser", name: "run_file", args: { path: "cloud:/My files/x.py" } });
  ok("LF-run-browser-only", r.isError && /in this browser/.test(r.content[0].text), "run verbs take this browser's files only", r);
  // ---- what the person lets this chat use (page/may-use.ts), asked at every call while the turn runs
  const use = (v) => ev(`(localStorage.setItem('sb-may-use:${chat}', ${JSON.stringify(JSON.stringify(v))}), true)`);
  const mine = (name, args, ms) => call({ chat, actor: "agent:claude-in-browser", name, args }, ms);
  const there = (p) => ev(`${REG}.read(${JSON.stringify(p)}).then((x) => new TextDecoder().decode(x.bytes), () => null)`);
  const ASKS = /Ask the person to allow it/;
  await ev(`Promise.all([${REG}.create("/Cloud/v1/s.txt", new TextEncoder().encode("volume secret")), ${REG}.create("/look.py", new TextEncoder().encode("import os\\nprint('ran', os.path.exists('/Cloud/v1/s.txt'), os.path.exists('/notes.md'))\\n"))]).then(() => true)`);
  r = await mine("read", { path: "browser:/Cloud/v1/s.txt" });
  ok("LF-use-volume", r.isError && ASKS.test(r.content[0].text) && !/secret/.test(r.content[0].text), "a Cloud volume in this browser's files, not opened to the chat: refused", r);
  r = await mine("run_file", { path: "/look.py" }, 90000);
  ok("LF-use-run-without", !r.isError && /ran False True/.test(r.content[0].text), "  ...and a run of code isn't given it, though it has the rest", r);
  await ev(`${REG}.create("/Cloud/v2/look.py", new TextEncoder().encode("import os\\nprint('ran', os.path.exists('/Cloud/v1/s.txt'), os.path.exists('/Cloud/v2/look.py'), os.path.exists('/notes.md'))\\n")).then(() => true)`);
  await use({ at: { browser: "write", "cloud:v2": "read" } });
  r = await mine("run_file", { path: "/Cloud/v2/look.py" }, 90000);
  ok("LF-use-run-volume", !r.isError && /ran False True True/.test(r.content[0].text), "  ...a script in a volume that's open runs, without the one that isn't", r);
  r = await mine("run_file", { path: "/Cloud/v1/look.py" });
  ok("LF-use-volume-named", r.isError && /\/Cloud\/v1 is off for this chat/.test(r.content[0].text) && !/My files is off/.test(r.content[0].text) && ASKS.test(r.content[0].text), "  ...one in the other is refused by that volume's name", r);
  // (which volumes there are can't be read: that isn't having none)
  await ev(`(window.__ga = IDBObjectStore.prototype.getAll, IDBObjectStore.prototype.getAll = function (q, ...a) { if (typeof q?.lower === "string" && q.lower.startsWith("/Cloud")) throw new DOMException("no storage", "UnknownError"); return window.__ga.call(this, q, ...a); }, true)`);
  r = await mine("run_file", { path: "/look.py" }, 90000);
  ok("LF-use-run-unknown", r.isError && /couldn't be read, so nothing was run/.test(r.content[0].text), "the volumes can't be listed: nothing runs, rather than with them all", r);
  await ev(`(IDBObjectStore.prototype.getAll = window.__ga, true)`);
  await use({ at: { browser: "read" } });
  r = await mine("write", { path: "browser:/no.md", content: "x" });
  ok("LF-use-read", r.isError && /not change them/.test(r.content[0].text) && ASKS.test(r.content[0].text) && (await there("/no.md")) === null, "My files only read, from the next call on: a write refused", r);
  r = await mine("read", { path: "browser:/notes.md" });
  ok("LF-use-read-reads", !r.isError && /hi notes/.test(r.content[0].text), "  ...and still read", r);
  await ev(`${REG}.create("/run.ipynb", new TextEncoder().encode(JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ id: "a", cell_type: "code", metadata: {}, source: ["print(6*7)"], outputs: [], execution_count: null }] }))).then(() => true)`);
  const nb0 = await there("/run.ipynb");
  r = await mine("run_notebook", { path: "/run.ipynb" }, 90000);
  ok("LF-use-read-run", !r.isError && /42/.test(r.content[0].text) && (await there("/run.ipynb")) === nb0, "  ...a notebook run on a copy, itself unchanged", { r, now: await there("/run.ipynb") });
  await use({ all: "off" });
  for (const [name, args] of [["read", { path: "browser:/notes.md" }], ["ls", { path: "browser:/" }], ["open", { path: "browser:/notes.md" }], ["notebook_check", { path: "browser:/run.ipynb" }], ["whiteboard_read", { path: "browser:/plan.board.json" }], ["whiteboard_add", { path: "browser:/plan.board.json", kind: "note", text: "x" }], ["write", { path: "browser:/no.md", content: "x" }], ["run_file", { path: "/look.py" }], ["run_notebook", { path: "/run.ipynb" }], ["latex_build", { path: "/x.tex" }]]) {
    r = await mine(name, args);
    ok(`LF-use-off-${name}`, r.isError && ASKS.test(r.content[0].text) && !/hi notes|look\.py  /.test(r.content[0].text), `My files off: ${name} refused, the person to be asked`, r);
  }
  await ev(`(localStorage.removeItem('sb-may-use:${chat}'), true)`);
  // ---- read on a picture: the image the agent sees, drawn by the page
  await ev(`(async () => {
    const draw = async (type, w, h) => { const c = new OffscreenCanvas(w, h), g = c.getContext("2d"); g.fillStyle = "#c00"; g.fillRect(0, 0, w, h); g.fillStyle = "#00c"; g.fillRect(0, 0, w / 2, h); return new Uint8Array(await (await c.convertToBlob({ type })).arrayBuffer()); };
    const put = (p, u) => ${REG}.create(p, u);
    window.__draw = draw;
    await put("/pics/wide.png", await draw("image/png", 3000, 1000));
    const jpg = await draw("image/jpeg", 40, 20), exif = new TextEncoder().encode("Exif\\0\\0GPS 47.6 N 122.3 W");
    await put("/pics/photo.dat", new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, exif.length + 2, ...exif, ...jpg.slice(2)]));
    await put("/pics/w.webp", await draw("image/webp", 30, 10));
    await put("/pics/one.gif", Uint8Array.from(atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"), (c) => c.charCodeAt(0)));
    const bomb = await draw("image/png", 4, 4); new DataView(bomb.buffer).setUint32(16, 60000); new DataView(bomb.buffer).setUint32(20, 60000);
    await put("/pics/bomb.png", bomb);
    await put("/pics/cut.png", (await draw("image/png", 300, 300)).slice(0, 60));
    const noise = new OffscreenCanvas(1500, 1500), ng = noise.getContext("2d"), im = ng.createImageData(1500, 1500); for (let i = 0; i < im.data.length; i += 65536) crypto.getRandomValues(im.data.subarray(i, i + 65536)); ng.putImageData(im, 0, 0);
    window.__noise = new Uint8Array(await (await noise.convertToBlob({ type: "image/jpeg", quality: 0.92 })).arrayBuffer());
    await put("/pics/noise.jpg", window.__noise);
    return true; })()`);
  // (what the agent got, drawn again: its size, and the colours of its left and right)
  const looks = (c) => ev(`(async () => { const b = await createImageBitmap(await (await fetch(${JSON.stringify(`data:${c.mimeType};base64,${c.data}`)})).blob()); const k = new OffscreenCanvas(b.width, b.height), g = k.getContext("2d"); g.drawImage(b, 0, 0); const at = (x) => [...g.getImageData(x, 0, 1, 1).data].slice(0, 3).map((v) => (v > 128 ? 1 : 0)).join(""); return b.width + "x" + b.height + " " + at(0) + " " + at(b.width - 1); })()`);
  const see = (path) => call({ chat, actor: "agent:claude-in-browser", name: "read", args: { path } });
  r = await see("browser:/pics/wide.png");
  ok("LF-see-png", !r.isError && r.content.length === 2 && /\(PNG, 3000 × 1000 pixels, .*revision sha256:[0-9a-f]{16}\), shown to you, at 1568 × 523\./.test(r.content[0].text) && r.content[1].mimeType === "image/png" && (await looks(r.content[1])) === "1568x523 001 100", "read a PNG 3000 across: an image 1568 across, the same picture, and its line", r.content?.[0]);
  r = await see("browser:/pics/photo.dat");
  ok("LF-see-jpeg", r.content?.[1]?.mimeType === "image/jpeg" && (await looks(r.content[1])) === "40x20 001 100" && !atob(r.content[1].data).includes("GPS"), "a photo, whatever its name: a JPEG, without where it was taken", r.content?.[0]);
  r = await see("browser:/pics/w.webp"); const gifR = await see("browser:/pics/one.gif");
  ok("LF-see-webp-gif", r.content?.[1]?.mimeType === "image/png" && (await looks(r.content[1])).startsWith("30x10 ") && gifR.content?.[1]?.mimeType === "image/png" && /its first frame/.test(gifR.content[0].text), "a WebP and a GIF: as PNGs", [r.content?.[0], gifR.content?.[0]]);
  r = await see("browser:/pics/bomb.png"); const cutR = await see("browser:/pics/cut.png");
  ok("LF-see-bad", r.isError && r.content.length === 1 && /too many pixels/.test(r.content[0].text) && cutR.isError && cutR.content.length === 1, "a PNG that says 60000 × 60000, and one cut off: refused, said", [r, cutR]);
  r = await see("browser:/pics/noise.jpg");
  ok("LF-see-large", r.content?.[1]?.mimeType === "image/jpeg" && r.content[1].data.length <= 2 << 20, "a noisy photo: within the port's 2 MiB", [r.content?.[0], r.content?.[1]?.data?.length]);
  // (a malformed message: refused, back to the frame)
  await fe(`(__f.send({ call: { id: 1, chat: ${JSON.stringify(chat)}, actor: "agent:root", name: "read", args: {} } }), true)`);
  await fUntil(`__f.seen.some((m) => m.refused)`);
  ok("LF-refused", true, "a malformed call: refused");
  // (the change is the agent's in the file's history (S6))
  const by = await ev(`${REG}.history ? ${REG}.history("/notes.md").then((h) => JSON.stringify(h.slice(-1)[0]?.author ?? h.slice(-1)[0]?.by ?? null), () => null) : null`);
  if (by !== null) ok("LF-author", /claude-in-browser|Claude in your browser/.test(by), "the edit is credited to Claude in your browser in the file's history", by);
  // (a notebook changed, and TimeTravel's version of the result refused as it is stored: the person is told in this turn)
  const NB = { cells: [{ cell_type: "code", id: "m1", execution_count: null, metadata: {}, outputs: [], source: "m = 1" }], metadata: {}, nbformat: 4, nbformat_minor: 5 };
  await ev(`${REG}.create("/late.ipynb", new TextEncoder().encode(${JSON.stringify(JSON.stringify(NB))})).then(() => true)`);
  r = await call({ chat, actor: "agent:claude-in-browser", name: "read", args: { path: "browser:/late.ipynb" } });
  await ev(`(() => { const P = IDBObjectStore.prototype; window.__put = [P.put, P.add]; window.__no = 0;
    for (const k of ["put", "add"]) { const was = P[k]; P[k] = function (v, ...a) { if (/"step":"after"/.test(JSON.stringify(v) ?? "")) { window.__no++; const q = was.call(this, v, ...a); this.transaction.abort(); return q; } return was.call(this, v, ...a); }; } return true; })()`);
  r = await call({ chat, actor: "agent:claude-in-browser", name: "edit", args: { path: "browser:/late.ipynb", old_string: "m = 1", new_string: "m = 2", expected_revision: /revision (sha256:[0-9a-f]+)/.exec(r.content?.[0]?.text ?? "")?.[1] } });
  const refused = await ev(`(() => { const P = IDBObjectStore.prototype; [P.put, P.add] = window.__put; return window.__no; })()`);
  const TOLD = `document.querySelector("#log").innerText.split("TimeTravel didn't keep a version of its result").length - 1`;
  await until(`${TOLD} > 0`, 5000).catch(notYet);
  const told = await ev(TOLD);
  ok("LF-missed", refused > 0 && !r.isError && /Edited/.test(r.content[0].text) && told === 1, "a change whose result TimeTravel didn't keep: made, and the person is told in that turn, once", { refused, told, r });

  // ---- a message while the turn can't take a steer: queued, sent as the next turn; once it can, a steer
  await send("Emulation.setTimezoneOverride", { timezoneId: "Asia/Tokyo" });
  await say("queued one");
  await sleep(500);
  ok("LF-queued", !(await fe(`__f.seen.some((m) => m.steer)`)), "before the frame says it takes steers: not steered (queued)");
  await send("Emulation.setTimezoneOverride", { timezoneId: "America/New_York" }); // (it goes out from there)
  await fe(`(__f.send({ steerable: { turn: ${tid}, on: true } }), true)`);
  await sleep(200);
  await send("Emulation.setTimezoneOverride", { timezoneId: "Asia/Tokyo" });
  await say("steer this");
  await fUntil(`__f.seen.some((m) => m.steer?.turn === ${tid} && m.steer.text.startsWith("steer this"))`);
  const words1 = await fe(`__f.seen.find((m) => m.steer).steer.text`);
  ok("LF-steer-time", /^steer this\n\n\[Sagebrush: The person's local time: \w+day, .* [AP]M \(Asia\/Tokyo\)\.\]$/.test(words1), "a message into a running turn brings the person's local time too", words1);
  await send("Emulation.setTimezoneOverride", { timezoneId: "" });
  const tagOf = (words) => ev(`[...document.querySelectorAll("#log .user")].find((u) => u.innerText.includes(${JSON.stringify(words)}))?.querySelector(".tag")?.innerText ?? ""`), steered = (words, on) => fe(`(__f.send({ steered: { turn: ${tid}, n: __f.seen.find((m) => m.steer?.text.startsWith(${JSON.stringify(words)})).steer.n, ok: ${on} } }), true)`);
  const onWay = await tagOf("steer this");
  await steered("steer this", true); await sleep(300);
  ok("LF-steer", /^Steering/.test(onWay) && (await tagOf("steer this")) === "Delivered to the running turn", "once steerable: the message steers the running turn, and is said to be delivered as the frame says so, not before", { onWay, now: await tagOf("steer this") });
  await say("steer that");
  await fUntil(`__f.seen.some((m) => m.steer?.text === "steer that")`);
  await steered("steer that", false); await sleep(300);
  ok("LF-steer-not", /^Not sent: the turn ended before the agent had it/.test(await tagOf("steer that")), "...one its agent wasn't given: said not to be sent", await tagOf("steer that"));
  await send("Emulation.setTimezoneOverride", { timezoneId: "Asia/Tokyo" });
  await say("/agenda.md lists tomorrow");
  await fUntil(`__f.seen.some((m) => m.steer?.text.startsWith("/agenda.md"))`);
  const path = await fe(`__f.seen.findLast((m) => m.steer).steer.text`);
  ok("LF-path-time", /^\/agenda\.md lists tomorrow\n\n\[Sagebrush: The person's local time: /.test(path), "a message that begins with a file's path is no command: it has the time", path);
  await steered("/agenda.md", true);
  await say("/compact");
  await fUntil(`__f.seen.some((m) => m.steer?.text.startsWith("/compact"))`);
  const slash = await fe(`__f.seen.findLast((m) => m.steer).steer.text`);
  ok("LF-command-no-time", slash === "/compact", "a /command goes as it is: the time would be part of its words", slash);
  await steered("/compact", true);
  await send("Emulation.setTimezoneOverride", { timezoneId: "" });
  // (a steer with a picture; the stand-in is an older frame till it says it takes them)
  await ev(`(async () => { for (const n of ["one", "two", "three"]) await ${REG}.create("/Attachments/c1/" + n + ".png", await __draw("image/png", 60, 30)); return true; })()`);
  await say('older <img src="/Attachments/c1/one.png">');
  await fUntil(`__f.seen.some((m) => /^older/.test(m.steer?.text ?? ""))`);
  const older = JSON.parse(await fe(`JSON.stringify(__f.seen.find((m) => /^older/.test(m.steer?.text ?? "")).steer)`));
  ok("LF-pics-older", !("pictures" in older) && /Look at each with the read tool: browser:\/Attachments\/c1\/one\.png\]$/.test(older.text), "a frame that takes no pictures: the message goes, saying where to look at them", older);
  await fe(`(__f.send({ takes: { pictures: true } }), true)`);
  await sleep(200);
  await say("newer ![](/Attachments/c1/one.png)");
  await fUntil(`__f.seen.some((m) => /^newer/.test(m.steer?.text ?? ""))`);
  const newer = JSON.parse(await fe(`JSON.stringify(__f.seen.find((m) => /^newer/.test(m.steer?.text ?? "")).steer)`));
  ok("LF-pics-steer", newer.pictures?.length === 1 && newer.pictures[0].name === "/Attachments/c1/one.png" && (await looks(newer.pictures[0])) === "60x30 001 100" && newer.text === "newer ![](/Attachments/c1/one.png)", "a steer with a picture: sent with it", { ...newer, pictures: newer.pictures?.map((p) => p.name) });
  // the reload guard, while it runs
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "r", code: "KeyR", modifiers: 2, windowsVirtualKeyCode: 82 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "r", code: "KeyR", modifiers: 2, windowsVirtualKeyCode: 82 });
  await sleep(300);
  ok("LF-reload-guard", await ev(`!!document.getElementById('lp-reload')?.open && /working in this tab/.test(document.getElementById('lp-reload').textContent)`), "Ctrl+R while the agent works: the page asks first");
  await ev(`(document.getElementById('lp-reload').close(''), true)`);
  // the turn ends; the queued message goes as the next turn
  await fe(`(__f.send({ event: { turn: ${tid}, draft: { type: "turn_finished", outcome: "completed" } } }), true)`);
  await fUntil(`__f.seen.filter((m) => m.turn).length >= 2`, 20000);
  const t2 = JSON.parse(await fe(`JSON.stringify(__f.seen.filter((m) => m.turn)[1].turn)`));
  ok("LF-queued-time", /queued one\n\n\[Sagebrush: The person's local time: [^\]]*\(Asia\/Tokyo\)\.\]$/.test(t2.prompt), "…with the person's local time by the zone they wrote it in, wherever they are as it goes", t2.prompt);
  ok("LF-queued-sent", /queued one/.test(t2.prompt) && t2.chat === chat, "the queued message: sent as the chat's next turn when the first ended", t2);
  await fe(`(__f.send({ event: { turn: ${t2.id}, draft: { type: "turn_finished", outcome: "completed" } } }), true)`);
  await sleep(300);

  // ---- a message with pictures: pasted as a person does; one that's gone, one on the web, one it doesn't name
  let sent = 2;
  const nextTurn = async () => { await fUntil(`__f.seen.filter((m) => m.turn).length > ${sent}`, 20000); const t = JSON.parse(await fe(`JSON.stringify(__f.seen.filter((m) => m.turn)[${sent}].turn)`)); sent++; await fe(`(__f.send({ event: { turn: ${t.id}, draft: { type: "turn_finished", outcome: "completed" } } }), true)`); await sleep(300); return t; };
  await ev(`(async () => { const d = new DataTransfer(); d.items.add(new File([await __draw("image/png", 80, 40)], "image.png", { type: "image/png" })); document.querySelector(".composer").dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); return true; })()`);
  await until(`/Attachments\\//.test(document.querySelector('#editor').innerText + (document.querySelector('#editor textarea')?.value ?? ''))`, 5000);
  await say("");
  let tp = await nextTurn();
  ok("LF-pics-paste", tp.pictures?.length === 1 && tp.prompt.includes(tp.pictures[0].name) && tp.pictures[0].name.startsWith(`/Attachments/${chat}/`) && (await looks(tp.pictures[0])) === "80x40 001 100", "a picture pasted into the message: it goes with the turn, named as the message names it", { prompt: tp.prompt, names: tp.pictures?.map((p) => p.name) });
  await say('both <img src="/Attachments/c1/two.png" width=30> ![gone](/Attachments/c1/gone.png) ![web](https://example.com/Attachments/c1/three.png) ![up](/Attachments/c1/../../pics/wide.png)');
  tp = await nextTurn();
  ok("LF-pics-turn", JSON.stringify(tp.pictures?.map((p) => p.name)) === JSON.stringify(["/Attachments/c1/two.png"]) && /not shown to you with this message: \/Attachments\/c1\/gone\.png \(it couldn't be read/.test(tp.prompt) && !/not shown[\s\S]*(three|wide)/.test(tp.prompt), "  ...only this browser's attachments that the message names; one that's gone is said to the agent", { prompt: tp.prompt, names: tp.pictures?.map((p) => p.name) });
  ok("LF-pics-said", await ev(`/A picture in your message couldn't be shown to the agent: it couldn't be read: is it still there\\?(?!\\.)/.test(document.body.innerText)`), "  ...and to the person, with one mark at its end");

  // ---- >_ : the panel, and the terminal asked for
  await ev(`(document.getElementById('lp-term-btn').click(), true)`);
  await sleep(200);
  ok("LF-terminal", await ev(`!document.querySelector('#host-term').hidden && !document.querySelector('.lp-panel').closest('[inert]') && document.getElementById('lp-term-btn').getAttribute('aria-pressed') === 'true'`) && await fe(`__f.seen.some((m) => m.terminal)`), ">_ shows the frame's panel and asks it for the terminal");
  // (the memory of that Linux: a line under its terminal, with a frame that knows of sizes)
  const memNow = () => ev(`(() => { const m = document.querySelector('.lp-mem'), s = m.querySelector('select'), f = document.querySelector('.lp-panel iframe').getBoundingClientRect(), p = document.querySelector('.lp-panel').getBoundingClientRect(); return { there: m.checkVisibility(), offers: s && [...s.options].map((o) => o.text), on: s?.value, says: m.querySelector('[role=status]')?.textContent, bar: Math.round(m.getBoundingClientRect().height), left: Math.round(p.height - f.height), kept: localStorage.getItem('lp-linux-memory') }; })()`);
  const pickMem = async (v) => { await ev(`(() => { const s = document.querySelector('.lp-mem select'); s.focus(); s.value = '${v}'; s.dispatchEvent(new Event('change')); dispatchEvent(new Event('focus')); })()`); await sleep(150); };
  const memSent = () => fe(`JSON.stringify(__f.seen.filter((m) => m.memory).map((m) => m.memory.mib))`);
  let mm = await memNow();
  ok("LF-mem-older", !mm.there && mm.left === 0, "a frame that says nothing of sizes: no line about Linux's memory, the terminal has the whole panel", mm);
  await fe(`(__f.send({ memory: { sizes: [512, 1024, 2048], asked: 0, runs: null } }), true)`); await sleep(200);
  mm = await memNow();
  ok("LF-mem", mm.there && JSON.stringify(mm.offers) === JSON.stringify(["Right for this device", "512 MB", "1,024 MB", "2,048 MB"]) && mm.on === "0" && mm.says === "" && mm.left === mm.bar && mm.bar < 40, "one that does: the sizes, the device's own chosen, in a low line under the terminal", mm);
  const made = await ev(`(() => { const a = document.querySelector('.lp-mem a'); return a && { to: a.getAttribute('href'), text: a.textContent, there: a.checkVisibility(), target: a.target, same: getComputedStyle(a).color === getComputedStyle(a.parentElement).color }; })()`);
  ok("LF-licenses", made?.to === "/docs/linux-in-a-tab-licenses" && made.text === "Licenses and source" && made.there && made.target === "_blank" && made.same, "...and at its end, the page of what that Linux is made of", made);
  await fe(`(__f.send({ memory: { sizes: [512, 1024, 2048], asked: 0, runs: 2048 } }), true)`); await sleep(200);
  // (the select has a colour and a background of its own, in both looks: Safari draws a native one white, whatever is behind it)
  const inLook = () => ev(`(() => { const c = getComputedStyle(document.querySelector('.lp-mem select')), lum = (x) => { const [r, g, b, a = 1] = x.match(/[\\d.]+/g).map(Number); const f = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return [0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b), a]; }, [ink] = lum(c.color), [back, a] = lum(c.backgroundColor); return { a, ratio: (Math.max(ink, back) + 0.05) / (Math.min(ink, back) + 0.05) }; })()`);
  const wasLight = await ev(`(() => { const t = document.querySelector('#host-term'), l = t.classList.contains('light'); t.classList.add('light'); return l; })()`), light = await inLook();
  await ev(`(document.querySelector('#host-term').classList.remove('light'), true)`); const dark = await inLook();
  await ev(`(document.querySelector('#host-term').classList.toggle('light', ${wasLight}), true)`);
  ok("LF-mem-looks", light.a === 1 && dark.a === 1 && light.ratio > 7 && dark.ratio > 7, "the size chosen can be read, light and dark", [light, dark]);
  const ran = (await memNow()).says;
  await pickMem("1024"); mm = await memNow();
  ok("LF-mem-chosen", ran === "Linux runs with 2,048 MB." && mm.says === "Linux runs with 2,048 MB. To use the new size, reload this page." && mm.kept === "1024" && (await memSent()) === "[1024]" && await ev(`document.activeElement === document.querySelector('.lp-mem select')`), "a size chosen: kept, told to the frame, and that it takes a reload; the keyboard stays there", [ran, mm, await memSent()]);
  await fe(`(__f.send({ memory: { sizes: [512, 1024, 2048], asked: 1024, runs: 512 } }), true)`); await sleep(200);
  ok("LF-mem-less", (await memNow()).says === "Linux runs with 512 MB: this browser didn't give it more.", "less than was asked for: said", await memNow());
  await pickMem("0"); mm = await memNow();
  ok("LF-mem-auto", mm.kept === null && (await memSent()) === "[1024,0]", "back to the device's own: nothing kept", [mm, await memSent()]);
  // (a sign-in, asked for while the person has the terminal open: the words on trust above it, and no line under it)
  const trustThere = () => ev(`document.querySelector('.lp-trust').checkVisibility()`);
  const status = async (short) => { await fe(`(__f.send({ status: { text: ${JSON.stringify(short)}, frac: null, short: ${JSON.stringify(short)} } }), true)`); await sleep(200); };
  await status("Claude Code: sign in");
  const during = [await trustThere(), (await memNow()).there];
  await status("Claude Code ready");
  ok("LF-mem-trust", JSON.stringify([during, [await trustThere(), (await memNow()).there]]) === "[[true,false],[false,true]]", "during a sign-in the words on trust are there and the memory line isn't; after it, the other way round", during);
  await fe(`(__f.send({ show: { on: false } }), true)`);
  await sleep(200);
  ok("LF-hide", await ev(`document.querySelector('#host-term').hidden && document.getElementById('lp-term-btn').getAttribute('aria-pressed') === 'false'`), "the frame's Hide hides the panel");
  await fe(`(__f.send({ show: { on: true } }), true)`); await sleep(200);
  ok("LF-mem-sign-in", await ev(`!document.querySelector('#host-term').hidden`) && !(await memNow()).there, "shown by itself, for a sign-in: the terminal has all the room, no line about memory", await memNow());
  await fe(`(__f.send({ show: { on: false } }), true)`); await sleep(200);

  // ---- handoff: the chat switched to Codex, given the conversation so far; Codex's menus from its catalog
  await fe(`(__f.send({ catalog: { codex: [{ slug: "gpt-5.6-codex", name: "GPT-5.6 Codex", efforts: ["low", "medium", "high"], isDefault: true, defaultEffort: "medium" }] } }), true)`);
  await ev(`(document.getElementById('who').click(), true)`);
  await until(`!!document.querySelector('.lp-dlg .lp-two .lp-agent')`);
  await ev(`([...document.querySelectorAll('.lp-dlg .lp-agent')].find((b) => b.querySelector('b')?.textContent === 'Codex').click(), true)`);
  await until(`!!document.querySelector('.lp-dlg .lp-carry input')`);
  ok("LF-carry", await ev(`document.querySelector('.lp-dlg .lp-carry input').checked`), "switching a chat with turns to Codex: give it the conversation so far, ticked");
  await ev(`([...document.querySelectorAll('.lp-dlg .lp-opt')].find((b) => b.textContent.startsWith('Codex in your browser')).click(), true)`);
  await until(`!document.querySelector('.lp-dlg')`);
  await fUntil(`__f.seen.some((m) => m.clear?.chat === ${JSON.stringify(chat)})`);
  ok("LF-switch-clear", true, "the switch: the chat's session in the frame forgotten");
  const cx = await ev(`(() => { const box = document.getElementById('agent-opts'); const [m, e] = box.querySelectorAll('select'); return { ver: box.querySelector('.lp-ver')?.textContent, models: [...m.options].map((o) => o.text), efforts: [...e.options].map((o) => o.text) }; })()`);
  ok("LF-codex-menus", cx.ver === "Codex 0.177.4" && JSON.stringify(cx.models) === JSON.stringify(["GPT-5.6 Codex (default)"]) && JSON.stringify(cx.efforts) === JSON.stringify(["Low", "Medium (default)", "High"]), "Codex's menus: Codex 0.177.4, its own catalog, its default named", cx);
  // (Codex on the person's own computer: a host, and this page has the window that adds one)
  await ev(`(localStorage.setItem('sb-hosts-preview', '1'), window.__same = 1, document.getElementById('who').click(), true)`);
  await until(`!!document.querySelector('.lp-dlg .lp-two .lp-agent')`);
  await ev(`([...document.querySelectorAll('.lp-dlg .lp-agent')].find((b) => b.querySelector('b')?.textContent === 'Codex').click(), true)`);
  await until(`!!document.querySelector('.lp-dlg a.lp-link')`);
  await ev(`(document.querySelector('.lp-dlg a.lp-link').click(), true)`);
  await until(`[...document.querySelectorAll('dialog[open] h3')].some((h) => h.textContent === 'Connect a computer')`).catch(notYet);
  ok("LF-on-computer", await ev(`window.__same === 1 && !document.querySelector('.lp-dlg') && [...document.querySelectorAll('dialog[open] h3')].some((h) => h.textContent === 'Connect a computer')`), "Codex on your computer: the window that adds a host, on this page", await ev(`[location.href, [...document.querySelectorAll('dialog[open] h3')].map((h) => h.textContent)]`));
  await ev(`(localStorage.removeItem('sb-hosts-preview'), document.querySelector('dialog[open] .sb-close')?.click(), true)`);
  await send("Emulation.setTimezoneOverride", { timezoneId: "Asia/Tokyo" });
  await say("carry on");
  await fUntil(`__f.seen.filter((m) => m.turn).length >= 5`);
  const t3 = JSON.parse(await fe(`JSON.stringify(__f.seen.filter((m) => m.turn)[4].turn)`));
  ok("LF-handoff", t3.agent === "codex" && /continuing a conversation that another coding agent had/.test(t3.prompt) && /hello frame/.test(t3.prompt) && /The person's new message:\s+carry on\n\n\[Sagebrush: The person's local time: \w+day, \w+ \d+, \d{4}, \d+:\d\d [AP]M \(Asia\/Tokyo\)\.\]$/.test(t3.prompt), "Codex's first turn: the conversation so far, then the new message, and the person's local time", t3.prompt.slice(0, 200));
  await send("Emulation.setTimezoneOverride", { timezoneId: "" });
  await fe(`(__f.send({ event: { turn: ${t3.id}, draft: { type: "turn_finished", outcome: "completed" } } }), true)`);
  await sleep(300);
  const turnsSent = () => fe(`JSON.stringify(__f.seen.filter((m) => m.turn).map((m) => m.turn))`).then(JSON.parse);
  const nthTurn = async (n) => { await fUntil(`__f.seen.filter((m) => m.turn).length >= ${n}`, 20000); return (await turnsSent())[n - 1]; };
  const pick = async (short) => {
    await ev(`(document.getElementById('who').click(), true)`);
    await until(`!!document.querySelector('.lp-dlg .lp-two .lp-agent')`);
    await ev(`([...document.querySelectorAll('.lp-dlg .lp-agent')].find((b) => b.querySelector('b')?.textContent === ${JSON.stringify(short)}).click(), true)`);
    await until(`[...document.querySelectorAll('.lp-dlg .lp-opt')].some((b) => b.textContent.startsWith(${JSON.stringify(short + " in your browser")}))`);
    await ev(`([...document.querySelectorAll('.lp-dlg .lp-opt')].find((b) => b.textContent.startsWith(${JSON.stringify(short + " in your browser")})).click(), true)`);
    await until(`!document.querySelector('.lp-dlg')`);
  };
  // (a person's click, where the page asks for one (isTrusted): at the element's middle)
  const press = async (sel) => {
    await until(`!!document.querySelector(${JSON.stringify(sel)})`, 10000);
    const [x, y] = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  };
  const showChat = async (id) => { await press(`#threads [data-thread="${id}"]`); await until(`!!document.querySelector('#threads [data-thread="${id}"].on')`); };

  // ---- Retry after the agent failed to start (before it took the prompt): the conversation carried at a switch goes again
  await pick("Claude");
  await say("retry me");
  const t4 = await nthTurn(6);
  ok("LF-retry-first", t4.agent === "claude" && /continuing a conversation that another coding agent had/.test(t4.prompt) && /The person's new message:\s+retry me$/.test(t4.prompt), "switched back to Claude, carrying the conversation: its first turn has it", t4.prompt.slice(0, 120));
  await fe(`(() => { for (const d of [{ type: "turn_started" }, { type: "thinking_delta", text: "Starting Claude Code in this tab…" }, { type: "turn_error", code: "claude", message: "Couldn't reach Claude Code: it didn't start" }, { type: "turn_finished", outcome: "error" }]) __f.send({ event: { turn: ${t4.id}, draft: d } }); return true; })()`);
  await until(`!!document.querySelector('#log .turn button.retry')`, 10000);
  await press("#log .turn button.retry");
  const t5 = await nthTurn(7);
  ok("LF-retry-handoff", t5.agent === "claude" && /continuing a conversation that another coding agent had/.test(t5.prompt) && /hello frame/.test(t5.prompt) && /The person's new message:\s+retry me$/.test(t5.prompt), "Retry after a failed start: the carried conversation sent again, then the message", t5.prompt.slice(0, 160));

  // ---- notebook_check runs the code cells, on a copy (during that turn)
  const nb = { cells: [{ cell_type: "code", source: ["x = 1\n"], metadata: {}, outputs: [], execution_count: null }, { cell_type: "code", source: ["1/0\n"], metadata: {}, outputs: [], execution_count: null }], metadata: {}, nbformat: 4, nbformat_minor: 5 };
  await ev(`${REG}.create("/check.ipynb", new TextEncoder().encode(${JSON.stringify(JSON.stringify(nb))})).then(() => true)`);
  r = await call({ chat, actor: "agent:claude-in-browser", name: "notebook_check", args: { path: "browser:/check.ipynb" } }, 120000);
  ok("LF-nb-check", /code cells run on a copy: 1 failed/.test(r.content?.[0]?.text ?? "") && /code cell 2: .*ZeroDivisionError/.test(r.content[0].text), "notebook_check: its code cells run on a copy, the failing one said with its error", r.content?.[0]?.text?.slice(0, 300));
  // (in the notebook's own language: in Sage, 2^3 is 8; in Python it's 1)
  const sage = { ...nb, metadata: { kernelspec: { name: "sagemath", display_name: "SageMath", language: "sage" } }, cells: [{ ...nb.cells[0], source: ["assert 2^3 == 8\n"] }] };
  await ev(`${REG}.create("/sage.ipynb", new TextEncoder().encode(${JSON.stringify(JSON.stringify(sage))})).then(() => true)`);
  r = await call({ chat, actor: "agent:claude-in-browser", name: "notebook_check", args: { path: "browser:/sage.ipynb" } }, 120000);
  ok("LF-nb-check-sage", /code cells run on a copy: none failed/.test(r.content?.[0]?.text ?? ""), "a Sage notebook's cells run as Sage", r.content?.[0]?.text?.slice(0, 300));
  await fe(`(() => { __f.send({ steerable: { turn: ${t5.id}, on: true } }); __f.send({ event: { turn: ${t5.id}, draft: { type: "turn_finished", outcome: "completed" } } }); return true; })()`);
  await sleep(300);

  // ---- each chat keeps its agent: a new chat's inherited agent is its own once used, whatever another chat chooses later
  const chatA = chat;
  await pick("Codex");
  await press("#new");
  await until(`!!document.querySelector('#threads [data-thread].on') && document.querySelector('#threads [data-thread].on').dataset.thread !== ${JSON.stringify(chatA)}`);
  const chatB = await ev(`document.querySelector('#threads [data-thread].on').dataset.thread`);
  await say("in B");
  const t6 = await nthTurn(8);
  ok("LF-inherit", t6.chat === chatB && t6.agent === "codex", "a new chat with the agent last chosen (Codex): its turn goes to Codex", t6);
  await fe(`(__f.send({ event: { turn: ${t6.id}, draft: { type: "turn_finished", outcome: "completed" } } }), true)`);
  await sleep(300);
  await showChat(chatA);
  await pick("Claude");
  await showChat(chatB);
  await say("B again");
  const t7 = await nthTurn(9);
  ok("LF-chat-keeps-agent", t7.chat === chatB && t7.agent === "codex", "another chat switched to Claude afterwards: this chat's next turn still goes to Codex", t7);
  // ---- a picture Codex drew: kept in this browser with the chat's others, shown in the chat, opened beside with a click
  const draws = (call, bytes) => fe(`(async () => {
    const e = (draft) => __f.send({ event: { turn: ${t7.id}, draft } });
    e({ type: "tool_call_started", call: ${JSON.stringify(call)}, tool: "Drew a picture", name: "Drew a picture", summary: "" });
    __f.send({ drew: { turn: ${t7.id}, call: ${JSON.stringify(call)}, bytes: await (${bytes})() } });
    e({ type: "tool_call_finished", call: ${JSON.stringify(call)}, status: "ok", summary: "a numbat", body: "a numbat", duration_ms: 40 });
    return true; })()`);
  const keptHere = () => ev(`${REG}.list(${JSON.stringify(`/Attachments/${chatB}`)}).then((l) => l.map((e) => e.path), () => [])`);
  const pictureThere = `[...document.querySelectorAll("#log .drawn img")].some((i) => i.naturalWidth === 90 && i.naturalHeight === 60)`;
  await draws("d1", `async () => { const c = new OffscreenCanvas(90, 60); c.getContext("2d").fillRect(0, 0, 90, 60); return new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer()); }`);
  const drawnOk = await until(pictureThere, 8000).catch(notYet), files1 = await keptHere();
  ok("LF-drawn", drawnOk && files1.length === 1 && new RegExp(`^/Attachments/${chatB}/drawn-[0-9a-f]{12}\\.png$`).test(files1[0]), "a picture Codex drew: in the chat, and kept with that chat's others", [drawnOk, files1]);
  await press("#log .drawn");
  ok("LF-drawn-beside", await until(`[...document.querySelectorAll("#artifacts img")].some((i) => i.naturalWidth === 90)`, 8000).catch(notYet), "  ...a click opens it beside", await ev(`document.querySelector("#artifacts")?.innerText`));
  await ev(`(document.querySelector('#artifacts [data-close]').click(), true)`); await until(`!document.body.classList.contains('has-artifact')`);
  await draws("d2", `async () => new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>")`);
  ok("LF-drawn-not", await until(`/drawn, but it isn't a picture that can be shown here/.test(document.querySelector("#log").textContent)`, 8000).catch(notYet) && (await keptHere()).length === 1 && await ev(`document.querySelectorAll("#log .drawn").length === 1`), "  ...one that isn't a picture: said, and nothing kept", await keptHere());
  await fe(`(__f.send({ event: { turn: ${t7.id}, draft: { type: "turn_finished", outcome: "completed" } } }), true)`);
  await sleep(500);

  // ---- a context clear kept across reloads: confirmed before the frame is made, then reloaded, it reaches the frame first
  // (the page before it is marked: on a slow machine it's still there a while after the reload is asked for. And the chat's
  //  own agent is known once its menus are there)
  const reload = async () => { await ev(`(window.__old = true)`); await send("Page.reload"); await until(`!window.__old && document.readyState === 'complete' && !!document.querySelector('#editor .mb') && !!document.querySelector('#agent-opts:not([hidden]) select')`, 30000); };
  await reload();
  await until(`!!document.querySelector('#threads [data-thread="${chatB}"].on')`, 10000).catch((e) => notYet(e) || showChat(chatB));
  ok("LF-drawn-reload", await until(pictureThere, 20000).catch(notYet), "a picture Codex drew: there after a reload", await ev(`document.querySelector("#log .drawn")?.outerHTML`));
  await say("/clear");
  await until(`!!document.querySelector('.cl-dlg')`, 5000);
  await press(".cl-dlg .cl-clear-go");
  await until(`[...document.querySelectorAll('#log .marker')].some((m) => /^Context cleared/.test(m.textContent))`, 5000);
  ok("LF-clear-noframe", await ev(`!document.querySelector('.lp-panel')`), "/clear confirmed before Linux is needed: no frame made for it");
  // (typed while the page starts: its files not open yet, so the chat's menus aren't there. A write of this page's own
  //  holds them, until it's let go)
  const early = (await send("Page.addScriptToEvaluateOnNewDocument", { source: `if (window === top) { const q = indexedDB.open("sagebrush-workspace"); q.onsuccess = () => { const db = q.result, st = db.transaction("meta", "readwrite").objectStore("meta"); const on = () => { if (window.__go) db.close(); else st.get("device").onsuccess = on; }; window.__held = true; on(); }; }` })).identifier;
  await ev(`(window.__old = true)`);
  await send("Page.reload");
  await until(`!window.__old && window.__held && !!document.querySelector('#editor .mb') && !!document.querySelector('#threads [data-thread="${chatB}"].on')`, 30000);
  await say("/clear");
  const asked = await until(`!!document.querySelector('.cl-dlg')`, 5000).catch(notYet), shown = await ev(`({ menus: !!document.querySelector('#agent-opts:not([hidden]) select'), workspace: document.querySelector('#connect').hidden, said: document.querySelector('.cl-dlg p')?.textContent ?? document.body.innerText.match(/nothing to clear/)?.[0] })`);
  ok("LF-clear-early", asked && shown.workspace && /forgets this conversation/.test(shown.said), "/clear typed before the page's files are open: the same question, not that there's nothing to clear", shown);
  await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: early });
  await ev(`(window.__go = true)`);
  if (asked) await ev(`([...document.querySelectorAll('.cl-dlg button')].find((b) => b.textContent === 'Cancel').click(), true)`);
  await reload();
  await until(`!!document.querySelector('#threads [data-thread="${chatB}"].on')`, 10000).catch((e) => notYet(e) || showChat(chatB));
  await say("after the clear");
  await until(`!!document.querySelector('.lp-panel iframe')`);
  F = await frameSession();
  await fUntil(`__f.seen.some((m) => m.turn)`);
  const afterClear = JSON.parse(await fe(`JSON.stringify(__f.seen)`)).filter((m) => !m.hold);
  ok("LF-clear-reload", JSON.stringify(afterClear.map((m) => Object.keys(m)[0]).slice(0, 4)) === JSON.stringify(["grant", "look", "clear", "turn"]) && afterClear[2].clear.chat === chatB && afterClear[3].turn.chat === chatB, "after two reloads: the grant and the look, the chat's clear, then its turn", afterClear.map((m) => Object.keys(m)[0]));
  const t8 = afterClear.find((m) => m.turn).turn;
  await fe(`(__f.send({ event: { turn: ${t8.id}, draft: { type: "turn_finished", outcome: "completed" } } }), true)`);
  await sleep(300);
  // ---- a message goes to the agent the header names, whatever another tab chooses meanwhile, and with the settings the menus show
  const turnsNow = async () => JSON.parse(await fe(`JSON.stringify(__f.seen.filter((m) => m.turn).map((m) => m.turn))`));
  const goes = async (text) => { const k = (await turnsNow()).length; await say(text); await fUntil(`__f.seen.filter((m) => m.turn).length > ${k}`); const t = (await turnsNow()).at(-1); await fe(`(__f.send({ event: { turn: ${t.id}, draft: { type: "turn_finished", outcome: "completed" } } }), true)`); await sleep(400); return t; };
  const whoNow = () => ev(`document.getElementById('who').textContent`);
  const inOtherTab = async (js) => {
    const { targetId } = await send("Target.createTarget", { url: `${APP}/agents/manifest.none` }), { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    for (let i = 0; i < 100 && (await evalIn(sessionId, "location.origin").catch(notYet)) !== APP; i++) await sleep(50);
    // (written there, not here: this page is told of it by its storage event alone)
    await ev(`(window.__told = 0, window.__count ??= (addEventListener('storage', () => window.__told++), true))`);
    if (await evalIn(sessionId, `typeof window.__told`) !== "undefined") throw new Error("not another tab");
    await evalIn(sessionId, js);
    await until(`window.__told > 0`, 5000);
    await sleep(300);
    await send("Target.closeTarget", { targetId });
    await send("Page.bringToFront");
    await sleep(200);
  };
  await ev(`localStorage.setItem('lp-agent', 'codex')`);
  await press("#new");
  await until(`!!document.querySelector('#threads [data-thread].on') && document.querySelector('#threads [data-thread].on').dataset.thread !== ${JSON.stringify(chatB)}`);
  const chatC = await ev(`document.querySelector('#threads [data-thread].on').dataset.thread`), who0 = await whoNow();
  await inOtherTab(`localStorage.setItem('lp-agent', 'claude')`);
  const who1 = await whoNow(), c1 = await goes("blue");
  ok("LF-inherit-shown", /Codex/.test(who0) && who1 === who0 && c1.chat === chatC && c1.agent === "codex", "another tab chose Claude for its own chat: this one's first message goes to Codex, as its header says", { who0, who1, agent: c1.agent });
  await inOtherTab(`localStorage.setItem('lp-chat-${chatC}', JSON.stringify({ agent: "claude" }))`);
  const who2 = await whoNow(), c2 = await goes("green");
  await inOtherTab(`localStorage.setItem('lp-chat-${chatC}', JSON.stringify({ agent: "codex" }))`);
  ok("LF-other-tab-shown", /Claude/.test(who2) && c2.agent === "claude", "this very chat given to Claude in another tab: the header says so here too, and the message goes there", { who2, agent: c2.agent });
  await fe(`(__f.send({ catalog: { codex: [{ slug: "alpha", name: "Alpha", efforts: ["low", "medium", "high"], isDefault: true, defaultEffort: "medium" }, { slug: "beta", name: "Beta", efforts: ["low", "medium", "high"], isDefault: false, defaultEffort: "low" }] } }), true)`);
  await until(`[...document.querySelectorAll('#agent-opts select')[0].options].some((o) => o.value === "beta")`);
  const setMenu = (k, v) => ev(`(() => { const s = document.querySelectorAll('#agent-opts select')[${k}]; s.value = ${JSON.stringify(v)}; s.dispatchEvent(new Event('change')); return true; })()`);
  await setMenu(0, "beta"); await setMenu(1, "high");
  const c3 = await goes("beta high");
  await setMenu(0, "");
  const shown4 = await ev(`[...document.querySelectorAll('#agent-opts select')].map((s) => s.selectedOptions[0].text).join("/")`), c4 = await goes("default model");
  await setMenu(1, "");
  const shown5 = await ev(`[...document.querySelectorAll('#agent-opts select')].map((s) => s.selectedOptions[0].text).join("/")`), c5 = await goes("defaults");
  ok("LF-defaults-sent", c3.model === "beta" && c3.effort === "high" && shown4 === "Alpha (default)/High" && c4.model === "alpha" && c4.effort === "high" && shown5 === "Alpha (default)/Medium (default)" && c5.model === "alpha" && c5.effort === "medium", "back to the defaults after another choice: sent by name, for Codex goes on with a thread's last ones", { c3: [c3.model, c3.effort], shown4, c4: [c4.model, c4.effort], shown5, c5: [c5.model, c5.effort] });
  // (a tab with no list of Codex's models yet, showing this very chat: what's chosen here isn't undone by it, and it
  //  shows and would send the same)
  {
    await setMenu(0, "beta"); await setMenu(1, "high");
    const list = await ev(`localStorage.getItem('lp-codex-models')`), chose = await ev(`localStorage.getItem('lp-chat-${chatC}')`);
    await ev(`(localStorage.removeItem('lp-codex-models'), true)`);
    const { targetId } = await send("Target.createTarget", { url: await ev(`location.href`) }), { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const menus = `[...document.querySelectorAll('#agent-opts select')].map((s) => s.value).join("/")`;
    const there = async (expr) => { for (let i = 0; i < 300; i++) { if (await evalIn(sessionId, expr).catch(notYet)) return true; await sleep(50); } return false; };
    await there(`!!document.querySelector('#threads [data-thread="${chatC}"]')`);
    await evalIn(sessionId, `(document.querySelector('#threads [data-thread="${chatC}"]').click(), true)`);
    const drawn = await there(`!!document.querySelector('#threads [data-thread="${chatC}"].on') && document.querySelectorAll('#agent-opts select').length === 2`), unlisted = await evalIn(sessionId, `document.querySelectorAll('#agent-opts select')[0].options.length`);
    await sleep(300);
    const s = { drawn, unlisted, there: await evalIn(sessionId, menus), kept: (await ev(`localStorage.getItem('lp-chat-${chatC}')`)) === chose };
    await send("Target.closeTarget", { targetId });
    await send("Page.bringToFront");
    await ev(`(localStorage.setItem('lp-codex-models', ${JSON.stringify(list)}), true)`);
    await sleep(200);
    s.here = await ev(menus);
    const c6 = await goes("still beta");
    ok("LF-no-list-yet", s.drawn && s.unlisted === 2 && s.there === "beta/high" && s.kept && s.here === "beta/high" && c6.model === "beta" && c6.effort === "high", "the same chat in a tab that has no list of the models yet: the choice stays, there and here, and is sent", { ...s, sent: [c6.model, c6.effort] });
  }
  // (Back with the chooser open: it says "this chat", and another is shown now)
  await showChat(chatB); await showChat(chatC);
  const kept = await ev(`localStorage.getItem('lp-chat-${chatC}')`);
  for (const step of [1, 2]) {
    await ev(`(document.getElementById('who').click(), true)`);
    await until(`!!document.querySelector('.lp-dlg .lp-two .lp-agent')`);
    if (step === 2) { await ev(`(document.querySelector('.lp-dlg .lp-agent').click(), true)`); await until(`!document.querySelector('.lp-dlg .lp-two')`); }
    await ev(`(history.back(), true)`);
    await until(`!!document.querySelector('#threads [data-thread="${chatB}"].on')`);
    await sleep(200);
    ok(`LF-back-chooser-${step}`, await ev(`!document.querySelector('.lp-dlg') && localStorage.getItem('lp-chat-${chatC}') === ${JSON.stringify(kept)}`), `Back to another chat with the chooser open (step ${step}): it goes, nothing changed`);
    await showChat(chatC);
  }
  // ---- into the back/forward cache with an agent at work, and back: it's ended as the page goes, and the page loads
  //      afresh without the browser's "Leave site?", though the frame hasn't said the turn ended
  const before = (await turnsNow()).length;
  await say("work on");
  await fUntil(`__f.seen.filter((m) => m.turn).length > ${before}`);
  await ev(`(window.__same = true, dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })), true)`);
  // (its Linux with it: page/linux-tab.ts)
  ok("LF-left-ended", await until(`!document.querySelector('.lp-panel iframe')`), "left with an agent at work: the frame is gone, and its Linux and the agent with it");
  dialogs = 0;
  await ev(`(dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })), true)`).catch(notYet);
  let again = false;
  for (let i = 0; i < 40 && !again; i++) { await sleep(100); again = await ev(`!window.__same`).catch(notYet); }
  ok("LF-back-unasked", again && dialogs === 0, "left with an agent at work, then Back: loaded afresh, unasked", { again, dialogs });
  // ---- the classic page: no + menu there, so what else the chat may read is a checkbox by its menus
  ok("LF-next-no-box", await ev(`!document.querySelector('.lp-wide')`), "the next UI has the + for it, no checkbox");
  await send("Page.navigate", { url: `${APP}/agents/?speed=20&ui=classic&chat=${chatB}` });
  await sleep(500); await until(`document.readyState === 'complete' && document.body.classList.contains('ui-classic') && !!document.querySelector('#agent-opts .lp-wide input')`, 30000);
  ok("LF-classic-box", await ev(`document.querySelector('.lp-wide').innerText.trim() === "Also read my computers and Cloud" && !document.querySelector('.lp-wide input').checked && !!document.querySelector('.lp-wide').getClientRects().length`), "the classic page: the checkbox, off");
  await until(`!!${REG}`, 20000);
  await say("classic");
  await until(`!!document.querySelector('.lp-panel iframe')`); F = await frameSession(); await fUntil(`__f.seen.some((m) => m.turn)`);
  const tc = JSON.parse(await fe(`JSON.stringify(__f.seen)`)).find((m) => m.turn).turn, vol = () => call({ chat: tc.chat, actor: `agent:${tc.agent}-in-browser`, name: "read", args: { path: "browser:/Cloud/v1/s.txt" } });
  r = await vol();
  ok("LF-classic-off", r.isError && /"Also read my computers and Cloud" under the message box/.test(r.content[0].text) && !/secret/.test(r.content[0].text), "  ...a volume refused, the checkbox named", r);
  await press(".lp-wide input");
  r = await vol();
  ok("LF-classic-on", !r.isError && /volume secret/.test(r.content[0].text) && await ev(`document.querySelector('.lp-wide input').checked`), "  ...ticked: read, from the next call on", r);
  r = await call({ chat: tc.chat, actor: `agent:${tc.agent}-in-browser`, name: "write", args: { path: "browser:/Cloud/v1/n.txt", content: "x" } });
  ok("LF-classic-read-only", r.isError, "  ...never changed", r);
  await press(".lp-wide input");
  r = await vol();
  ok("LF-classic-off-again", r.isError && !/secret/.test(r.content[0].text), "  ...unticked: refused again", r);
  // (Escape in the chooser while the turn runs: it closes, at either step and wherever the keyboard is; the turn goes on)
  await fe(`(__f.send({ event: { turn: ${tc.id}, draft: { type: "turn_started" } } }), true)`);
  await until(`!document.querySelector('#stop').hidden`);
  const shut = [];
  for (const [step, out] of [[1, false], [2, false], [2, true]]) {
    await ev(`(document.getElementById('who').click(), true)`);
    await until(`!!document.querySelector('.lp-dlg .lp-two .lp-agent')`);
    if (step === 2) { await ev(`(document.querySelector('.lp-dlg .lp-agent').click(), true)`); await until(`!!document.querySelector('.lp-dlg a.lp-link')`); }
    if (out) await ev(`(document.activeElement.blur(), true)`);
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await sleep(300);
    shut.push([await ev(`!document.querySelector('.lp-dlg')`), await fe(`__f.seen.filter((m) => m.interrupt).length`)]);
    await ev(`(document.querySelector('.lp-dlg')?.remove(), true)`);
  }
  ok("LF-classic-escape", JSON.stringify(shut) === JSON.stringify([[true, 0], [true, 0], [true, 0]]), "Escape in the chooser while a turn runs: the chooser closes, the turn isn't stopped", shut);
  await fe(`(__f.send({ event: { turn: ${tc.id}, draft: { type: "turn_finished", outcome: "completed" } } }), true)`);
  ok("LF-no-exceptions", exceptions.length === 0, "no page exceptions", exceptions);
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL " + (e?.stack ?? e));
  code = 1;
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  linux.stop(true);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
}
process.exit(code);
