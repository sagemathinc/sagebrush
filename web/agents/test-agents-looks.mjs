// ci: web-artifacts.1 order=56 runner=bun chrome
// How the Agents page's next UI looks where a plain desktop doesn't show it, against the assembled host with stand-ins
// for its agents: the dialog that asks whether to pair, forced colors (a contrast theme), and buttons for a finger.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-looks.mjs
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-looks-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder with a project in it, removed at the end unless KEEP=1; its own folder inside that
//  home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-lookshome-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
let H = startHost({ ...hostOpts, port: 0 });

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
  let leaveAsked = 0, sees = null, answerMe = {};
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Fetch.requestPaused") cdp.send(JSON.stringify({ id: ++n, method: "Fetch.fulfillRequest", params: { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "application/json" }, { name: "cache-control", value: "no-store" }], body: Buffer.from(JSON.stringify(answerMe)).toString("base64") } }));
    // (the page's "leave this page?" on a reload: counted, and accepted)
    else if (m.method === "Page.javascriptDialogOpening") { if (m.params.type === "beforeunload") leaveAsked++; cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } })); }
    else if (sees && !m.id) sees(m);
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch { return false; } };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const go = async (url) => {
    await send("Page.navigate", { url });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(300);
  };

  const ID = H.transport.keys.id;
  const text = (q) => `(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`;
  const side = text("#threads"), log = text("#log"), who = text("#who");
  const click = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.click(), true)`);
  const enter = async () => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 }); };
  // (a click in the box, as a person's: it may be drawn, not being written in, since the page last changed)
  const box = async () => {
    if (!(await ev(`!!document.querySelector("#editor textarea")`))) {
      const [x, y] = await ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      await until(`!!document.querySelector("#editor textarea")`, 5000).catch(() => {});
    }
    await ev(`(document.querySelector("#editor textarea")?.focus(), true)`);
  };
  const say = async (t) => { await box(); await send("Input.insertText", { text: t }); await sleep(60); await enter(); };
  const turns = (k) => `document.querySelectorAll("#log .turn").length === ${k} && !/Working|Thinking…/.test(${log})`;

  const go2 = (q) => go(`${origin}/agents/?speed=20&${q}`);
  await go2("setup=1");
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);

  // ---- the dialog that asks whether to pair
  await go(`${origin}/agents/?speed=20#${H.transport.pairing().query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
  const ask = await ev(`(() => { const d = document.querySelector("dialog[open]"), y = d.querySelector(".sb-yes"), n = d.querySelector(".sb-no"), s = getComputedStyle(y), r = y.getBoundingClientRect(), q = n.getBoundingClientRect(); return { name: document.getElementById(d.getAttribute("aria-labelledby") ?? "")?.textContent ?? "", radius: parseFloat(s.borderTopLeftRadius), style: s.borderTopStyle, high: r.height, gap: r.left - q.right, bg: s.backgroundColor !== getComputedStyle(n).backgroundColor }; })()`);
  ok("LO-pair", ask.name === "Pair this browser with a host?" && ask.radius >= 6 && ask.style === "solid" && ask.gap >= 8 && ask.bg, "the pairing dialog has its heading for a name, and buttons as the other dialogs'", ask);
  await click("dialog[open] .sb-yes");
  await until(`!!document.querySelector("#threads .thost .conn.on") && /on lab box/.test(${who})`, 15000);
  await say("hello host");
  await until(turns(1), 20000);

  // ---- forced colors: what is only a color, or a background, is still told apart
  const look = () => ev(`(() => { const g = (q) => { const e = document.querySelector(q); return e ? getComputedStyle(e) : null; }, dot = g("#threads .thost .conn.on"), on = g("#threads .thread.on"), b = g("#log .user .bubble"), body = getComputedStyle(document.body).backgroundColor;
    return { dot: !!dot && dot.backgroundColor !== body && dot.forcedColorAdjust, on: on?.outlineStyle, bubble: b?.borderTopStyle }; })()`);
  await send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
  const forced = await look();
  ok("LO-forced", forced.dot === "none" && forced.on === "solid" && forced.bubble === "solid", "forced colors: the dot of a connected host, the chat shown and one's own messages can be seen", forced);
  await send("Emulation.setEmulatedMedia", { features: [] });
  const plain = await look();
  ok("LO-plain", plain.on !== "solid" && plain.bubble !== "solid", "…and nothing of it otherwise", plain);

  // ---- a finger: the buttons of the list and the header
  const small = () => ev(`[...document.querySelectorAll("nav.side button, main > .top button")].filter((b) => b.getClientRects().length && getComputedStyle(b).visibility === "visible").map((b) => { const r = b.getBoundingClientRect(); return [b.id || b.className || b.textContent.slice(0, 20), Math.round(r.width), Math.round(r.height)]; }).filter(([, w, h]) => h < 36 || w < 32)`);
  const desk = await small();
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await go(await ev("location.href"));
  await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000);
  await click("#menu");
  await until(`document.querySelector("#threads .thread.on")?.getClientRects().length > 0`, 5000);
  await sleep(400);
  const coarse = await ev(`matchMedia("(pointer: coarse)").matches`), left = await small();
  ok("LO-finger", coarse && desk.length > 0 && !left.length, "with a finger every button of the list and the header is at least 36 high and 32 wide", { coarse, desk: desk.length, left });
  const wide = await ev(`[document.documentElement.scrollWidth, innerWidth]`);
  ok("LO-fits", wide[0] <= wide[1], "…and nothing is wider than the phone", wide);
  ok("LO-errors", exceptions.length === 0, "no page errors", exceptions.slice(0, 3));
  code = fails ? 1 : 0;
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  try { H.stop(); } catch {}
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true });
}
process.exit(code);
