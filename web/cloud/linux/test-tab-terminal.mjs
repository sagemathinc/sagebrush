// ci: web-artifacts.1 order=100 runner=bun chrome
// The terminal of Linux in this tab, in the Agents page's one terminal panel (web/agents/page/host-term.ts, linux-frame.ts):
// the real page and the real frame (this Worker, ./src/dev.ts) with the real xterm, across their origins; only the guest is
// a stand-in, a shell in the frame that echoes, says its size, prints colours and ticks. Beside it a real host's shell.
// Checked: it opens at its place, nothing drawn in it in another look first; dark and light, the very colours of a host's
// terminal, each readable, the frame's words too; resized at every edge, also with the pointer over the frame, and moved;
// full screen; hidden and shown, and while the host's tab is shown, the same shell going on in a frame that never loads
// again; its place and look kept over a reload; a sign-in shows it and is done with it, without taking a host's shell away
// from under the person's hands; a start that fails is said and tried again; on a phone, its keys; an older frame as it is.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/cloud/linux/test-tab-terminal.mjs
//   (PICS=dir, one that is there: pictures of it)
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../../test-port.mjs";
import { startHost } from "../../../host/src/main.ts";
import worker from "./src/dev.ts";

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, "..", "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => { checks++; if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`); };

// ---- the guest: a shell that answers a few words
const GUEST = String.raw`
const enc = new TextEncoder();
const F = globalThis.__guest = { shells: 0, booted: 0, cols: 0, rows: 0 };
export async function checkSupport() { return { ok: true, problems: [] }; }
export const autoMemoryMiB = () => ({ mib: 2048, why: "auto" });
export const opfsAvailable = async () => false, dataDiskInfo = async () => ({ exists: false });
export class MemoryFs { writeFile() {} }
export async function createKernel() {
  if (globalThis.__fails) throw new Error("no room");
  F.booted++;
  // (its worker, from a blob: URL of its own text, as the SDK starts it)
  URL.revokeObjectURL(URL.createObjectURL(new Blob([""], { type: "text/javascript" })));
  return {
    disks: [{ index: 0, persistent: true }],
    async exec(cmd, args = []) {
      const s = [cmd, ...args].join(" ");
      if (s.includes("claude --version")) return { exitCode: 0, stdout: "2.1.354 (Claude Code)\n", stderr: "" };
      if (s.includes(".claude/.credentials.json")) return { exitCode: globalThis.__signedIn === false ? 1 : 0, stdout: "", stderr: "" };
      return { exitCode: 0, stdout: "aarch64\n", stderr: "" };
    },
    async spawn(cmd, args, o) {
      if (cmd.endsWith("/claude")) return { stdin: new WritableStream(), stdout: new ReadableStream(), stderr: new ReadableStream(), kill() {} };
      const me = ++F.shells; F.cols = o.cols; F.rows = o.rows;
      let c, line = "", ticks = 0, timer;
      const output = new ReadableStream({ start(x) { c = x; } }), say = (t) => { try { c.enqueue(enc.encode(t)); } catch {} };
      const run = (l) => {
        if (l === "colors") say("\x1b[1;37mbold white\x1b[0m \x1b[33myellow\x1b[0m \x1b[31mred\x1b[0m \x1b[32mgreen\x1b[0m \x1b[34mblue\x1b[0m \x1b[90mgrey\x1b[0m\r\n");
        else if (l === "tick") timer = setInterval(() => { F.ticks = ++ticks; say("tick " + ticks + "\r\n"); }, 200);
        else if (l === "stop") clearInterval(timer);
        else if (l === "size") say(F.cols + "x" + F.rows + "\r\n");
        else if (l) say("ran " + l + " in " + me + "\r\n");
        say("person@linux:~$ ");
      };
      setTimeout(() => say(String(args[1]).startsWith("claude") ? "Welcome to Claude Code\r\n\r\nSign in: https://claude.example/login\r\nPaste the code here > " : "person@linux:~$ "), 30);
      return { output, resize(cols, rows) { F.cols = cols; F.rows = rows; }, kill() { clearInterval(timer); try { c.close(); } catch {} },
        write(d) { for (const x of String(d)) if (x === "\r") { say("\r\n"); const l = line; line = ""; run(l); } else { line += x; say(x === "\x1b" ? "^[" : x); } } };
    },
    async addCommand() {}, async mount() { return { unmount: async () => {} }; }, async sync() { return true; },
  };
}`;
const X = join(root, "node_modules/@xterm/xterm");
const ASSETS = {
  "unkernel-0.3.0-261211-8c60aa6/web.mjs": ["text/javascript", GUEST],
  "xterm-6.0.0/xterm.mjs": ["text/javascript", readFileSync(join(X, "lib/xterm.mjs"), "utf8")],
  "xterm-6.0.0/xterm.css": ["text/css", readFileSync(join(X, "css/xterm.css"), "utf8")],
  "xterm-addon-web-links-0.12.0/addon-web-links.mjs": ["text/javascript", "export class WebLinksAddon { activate() {} dispose() {} }"],
};

// ---- the origins: the app (web/dist, and the site's relay token), and Linux's
let server;
const inner = await startServe(() => (server = spawn("python3", [join(root, "web", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const KEY = randomBytes(32), exp = () => Math.floor(Date.now() / 1000) + 600;
const pass = (e = exp()) => `acct_1.${e}.${createHmac("sha256", KEY).update(`linux-pass-v1|acct_1|${e}`).digest("base64url")}`;
let LINUX = "", old = false, slow = 0;
const app = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
  const u = new URL(req.url);
  if (u.pathname === "/api/relay/token") return Response.json({ token: "acct_1.1.sig", expires: 1, relay: "wss://relay.invalid/", pass: pass() }, { headers: { "access-control-allow-origin": LINUX, "access-control-allow-credentials": "true" } });
  const r = await fetch(`http://127.0.0.1:${inner}${u.pathname}${u.search}`, { method: req.method, redirect: "manual" });
  const h = new Headers(r.headers); h.delete("content-encoding"); h.delete("content-length");
  return new Response(r.body, { status: r.status, headers: h });
} });
const APP = `http://localhost:${app.port}`;
const env = { APP_ORIGIN: APP, RELAY_ORIGIN: "wss://relay.invalid", LINUX_ASSET_HMAC: KEY.toString("base64"), LINUX_ASSETS: { head: async () => null, get: async () => null } };
let loads = 0;
const linux = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
  const p = new URL(req.url).pathname, a = ASSETS[p.slice("/linux/assets/".length)];
  if (p === "/linux/frame") { loads++; await sleep(slow); }
  if (p.startsWith("/linux/assets/")) return a ? new Response(a[1], { headers: { "content-type": a[0], "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "same-origin" } }) : new Response("no", { status: 404 });
  const r = await worker.fetch(req, env);
  // (a frame from before it knew of a look)
  if (old && p === "/linux/frame.js") return new Response((await r.text()).replace(/^ {2}look: \(l\) => keysAre.*\n/m, ""), r);
  return r;
} });
LINUX = `http://localhost:${linux.port}`;

const home = mkdtempSync(join(tmpdir(), "sb-tabterm-home-")), profile = mkdtempSync(join(tmpdir(), "sb-tabterm-"));
Object.assign(process.env, { SHELL: "/bin/sh", PS1: "$ ", STUB_LOG: join(home, "stub.log") });
const STUBS = join(root, "host/test/stubs");
const H = startHost({ dir: join(home, ".host"), name: "lab box", home, work: join(home, "work"), origins: [APP], site: APP, port: 0, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const waiting = new Map(), contexts = new Map(), sessions = new Map(), exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); return; }
    if (m.method === "Runtime.executionContextCreated" && m.params.context.auxData?.isDefault) contexts.set(m.params.context.auxData.frameId, { contextId: m.params.context.id, sessionId: m.sessionId });
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
    else if (m.method === "Target.attachedToTarget") { const s = m.params.sessionId; sessions.set(m.params.targetInfo.targetId, s); void send("Runtime.enable", {}, s); void send("Runtime.runIfWaitingForDebugger", {}, s); }
  };
  const send = (method, params = {}, sessionId) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  const evalIn = async (where, expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, ...(where?.contextId ? { contextId: where.contextId } : {}) }, where?.sessionId); if (r?.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r?.result?.value; };
  const ev = (x) => evalIn(null, x);
  const frame = async () => {
    const all = []; const walk = (t) => { all.push(t.frame); for (const c of t.childFrames ?? []) walk(c); };
    walk((await send("Page.getFrameTree")).frameTree);
    const f = all.find((x) => x.url.includes("/linux/frame"));
    if (f && contexts.has(f.id)) return contexts.get(f.id);
    const t = ((await send("Target.getTargets")).targetInfos ?? []).findLast((x) => x.type === "iframe" && x.url.includes("/linux/frame") && sessions.has(x.targetId));
    if (!t) throw new Error("no frame");
    return { sessionId: sessions.get(t.targetId) };
  };
  const fe = async (x) => evalIn(await frame(), x);
  const seen = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await (typeof f === "string" ? ev(f) : f()).catch(() => false)) return true; await sleep(40); } return false; };
  const until = async (f, ms = 20000) => { if (!(await seen(f, ms))) throw new Error("timeout: " + f); };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Page.setBypassCSP", { enabled: true });
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  const size = (width, height, mobile = false) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
  const shot = async (name) => { if (process.env.PICS) { writeFileSync(join(process.env.PICS, `${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); } };
  const go = async (url) => { await send("Page.navigate", { url }); await sleep(300); await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && !!document.querySelector('#lp-term-btn')`, 30000); await sleep(300); };
  await size(1500, 900);

  const D = "document.querySelector('#host-term')", B = "document.querySelector('#lp-term-btn')", OWN = `${D}?.querySelector('.ht-own')`;
  const press = (x) => ev(`(${x}.click(), true)`);
  const btn = (words) => `[...${D}.querySelectorAll('.ht-head button')].find((b) => b.textContent.trim() === ${JSON.stringify(words)})`;
  const tab = (words) => `[...${D}.querySelectorAll('.ht-tab')].find((b) => !b.hidden && b.textContent === ${JSON.stringify(words)})`;
  const said = `${D}?.querySelector('.ht-say')?.textContent ?? ""`;
  const rect = () => ev(`(() => { const r = ${D}.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  const near = (a, b, d = 1.5) => ["x", "y", "w", "h"].every((k) => Math.abs(a[k] - b[k]) < d);
  const text = `[...document.querySelectorAll('.xterm-rows > div')].map((r) => r.textContent.replace(/\\u00a0/g, " ").trimEnd()).join("\\n")`;
  const has = (re, ms) => seen(() => fe(`${re}.test(${text})`), ms);
  const guest = async () => JSON.parse(await fe("JSON.stringify(__guest)"));
  // (typed as a person does, to whatever has the keyboard)
  const line = async (s) => { for (const c of s) await send("Input.dispatchKeyEvent", { type: "keyDown", key: c, text: c }); for (const t of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type: t, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(t === "keyDown" ? { text: "\r" } : {}) }); };
  const drag = async (x, y, dx, dy) => {
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    for (const f of [0.25, 0.5, 0.75, 1]) await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + dx * f, y: y + dy * f, button: "left", buttons: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: x + dx, y: y + dy, button: "left", clickCount: 1 });
    await sleep(200);
  };
  const rgb = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
  const contrast = (a, b) => { const l = (c) => { const [r, g, b] = rgb(c).map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }, [x, y] = [l(a), l(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

  // ---- a host paired, and a chat of this browser's own
  await send("Page.navigate", { url: `${APP}/agents/connect/` });
  await until(`location.origin === ${JSON.stringify(APP)} && document.readyState === 'complete'`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("lp-proto", "1"), localStorage.setItem("sagebrush-md-editor", "0"), localStorage.setItem("lp-agent", "claude"), localStorage.setItem("lp-linux-origin", ${JSON.stringify(LINUX)}), true)`);
  await go(`${APP}/agents/?speed=20#${H.transport.pairing().query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`);
  await press(`document.querySelector('dialog[open] .sb-yes')`);
  await until(`!!document.querySelector('.ht-open:not([hidden])')`);
  ok("TT-button-host", await ev(`getComputedStyle(${B}).display`) === "none", "in a host's chat the host's terminal has the only button");
  const mine = async () => {
    await ev(`(document.querySelector('dialog[open]')?.close(), true)`);
    await press(`document.querySelector('.tnew-host[title="New chat in this browser"]')`);
    await until(`!document.body.classList.contains('chat-on-host') && getComputedStyle(${B}).display !== 'none'`);
  };
  const again = async (url) => { await go(url); await sleep(300); if (await ev(`document.body.classList.contains('chat-on-host')`)) await mine(); };
  await mine();
  ok("TT-lazy", loads === 0 && await ev(`!document.querySelector('iframe[src*="/linux/frame"]')`), "nothing of Linux is loaded before it's asked for");
  const b0 = await ev(`JSON.stringify(${B}.getBoundingClientRect())`);

  // ---- opened: at its place at once, in its own colour until the frame is drawn as it is
  slow = 700;
  await press(B);
  const p0 = await rect(), wait = await ev(`(() => { const f = ${OWN}.querySelector('iframe'); return { frame: getComputedStyle(f).visibility, bg: getComputedStyle(${D}).backgroundColor, say: ${said} }; })()`);
  ok("TT-opens", p0.w > 500 && p0.h > 300 && wait.frame === "hidden" && wait.bg === "rgb(251, 251, 248)" && wait.say === "Loading…", "the button opens the panel at once; the frame isn't seen before it's drawn as the panel is: light, as the page is", { p0, wait });
  ok("TT-shell", await has(/^person@linux:~\$/m, 20000), "Linux starts, and its shell is there");
  slow = 0;
  ok("TT-no-jump", near(await rect(), p0, 0.5) && (await ev(`JSON.stringify(${B}.getBoundingClientRect())`)) === b0 && (await ev(said)) === "", "nothing moved as it opened, the button neither; running, it says nothing", { p0, now: await rect(), said: await ev(said) });
  ok("TT-one-head", await fe(`['head', 'net', 'status'].every((x) => getComputedStyle(document.getElementById(x)).display === 'none')`) && await ev(`${D}.querySelectorAll('.ht-head button:not([hidden]):not(.ht-tab)').length === 4 && ${B}.getAttribute('aria-pressed') === 'true'`), "one head, the panel's: the frame's own is gone");
  await line("hello");
  ok("TT-types", await has(/^ran hello in 1$/m), "it has the keyboard: what's typed runs there", await fe(text));
  await line("colors");
  await has(/bold white/);

  // ---- the very colours of a host's terminal, both looks readable
  const looks = () => fe(`(() => { const v = document.querySelector('.xterm-scrollable-element') ?? document.querySelector('.xterm-viewport'), rows = document.querySelector('.xterm-rows'), spans = [...rows.querySelectorAll('span')].filter((s) => /yellow|red|green|blue|grey|bold white/.test(s.textContent)); return { page: getComputedStyle(document.body).backgroundColor, ink: getComputedStyle(rows).color, term: getComputedStyle(v).backgroundColor, words: spans.map((s) => [s.textContent, getComputedStyle(s).color]) }; })()`);
  const readable = (l) => l.words.length >= 6 && [l.ink, ...l.words.map((w) => w[1])].every((c) => contrast(c, l.page) >= 4.4);
  await press(btn("Dark")); await sleep(400);
  const dark = await looks();
  await shot("after-dark");
  await press(btn("Light")); await sleep(400);
  const light = await looks();
  await shot("after-light");
  ok("TT-dark", dark.page === "rgb(14, 17, 22)" && dark.ink === "rgb(230, 237, 243)" && readable(dark), "dark: every word readable", dark);
  ok("TT-light", light.page === "rgb(251, 251, 248)" && light.ink === "rgb(31, 35, 40)" && readable(light), "light, by the same switch: every word readable", light);

  // ---- resized at every edge and corner, the pointer over the frame as it goes; moved; full screen
  const col = () => guest().then((g) => g.cols), c0 = await col();
  await line("size");
  let was = await rect(), bad = [];
  await drag(was.x + 300, was.y + 18, -200, 60);
  let now = await rect();
  ok("TT-move", near(now, { ...was, x: was.x - 200, y: was.y + 60 }), "dragged by its head: moved", { was, now });
  // (inwards goes over the frame)
  for (const [k, fx, fy, dx, dy, to] of [
    ["e", 1, .5, -120, 0, (b) => ({ ...b, w: b.w - 120 })], ["w", 0, .5, 80, 0, (b) => ({ ...b, x: b.x + 80, w: b.w - 80 })],
    ["s", .5, 1, 0, -90, (b) => ({ ...b, h: b.h - 90 })], ["n", .5, 0, 0, 40, (b) => ({ ...b, y: b.y + 40, h: b.h - 40 })],
    ["se", 1, 1, 200, 150, (b) => ({ ...b, w: b.w + 200, h: b.h + 150 })], ["nw", 0, 0, -60, -50, (b) => ({ x: b.x - 60, y: b.y - 50, w: b.w + 60, h: b.h + 50 })],
    ["ne", 1, 0, -70, 30, (b) => ({ ...b, y: b.y + 30, w: b.w - 70, h: b.h - 30 })], ["sw", 0, 1, -50, 40, (b) => ({ ...b, x: b.x - 50, w: b.w + 50, h: b.h + 40 })],
  ]) {
    was = await rect();
    await drag(was.x + was.w * fx + (fx === 1 ? -5 : fx === 0 ? 5 : 0), was.y + was.h * fy + (fy === 1 ? -5 : fy === 0 ? 5 : 0), dx, dy);
    now = await rect();
    if (!near(now, to(was))) bad.push([k, was, now]);
  }
  ok("TT-resize", bad.length === 0, "dragged at every edge and corner: as large as the pointer says, over the frame too", bad);
  const f1 = await fe(`(() => { const t = document.querySelector('.xterm-screen').getBoundingClientRect(); return { w: t.width, h: t.height, iw: innerWidth, ih: innerHeight }; })()`);
  ok("TT-fits", (await col()) !== c0 && f1.w <= f1.iw && f1.h <= f1.ih && f1.iw - f1.w < 45 && f1.ih - f1.h < 32, "…its shell the size of it", { c0, now: await guest(), f1 });
  const kept = await rect();
  await press(btn("Full screen")); await sleep(300);
  const full = await rect(), fullCols = await col();
  await shot("after-full");
  await press(btn("Smaller")); await sleep(300);
  ok("TT-full", full.w > 1470 && full.h > 870 && fullCols > 150 && near(await rect(), kept), "full screen, and back to its place", { full, fullCols });

  // ---- hidden and shown, its shell going on; the host's shell beside it
  await line("tick");
  await has(/tick 3/);
  await press(`${D}.querySelector('.ht-hide')`);
  const t1 = (await guest()).ticks, sz = (await guest()).cols;
  ok("TT-hidden", await ev(`${D}.hidden && getComputedStyle(${D}).visibility === 'hidden' && ${B}.getAttribute('aria-pressed') === 'false' && ${OWN}.inert && document.elementFromPoint(${kept.x + 200}, ${kept.y + 200})?.closest('#host-term') === null`), "hidden: gone from the page, nothing of it takes a press or a key");
  await sleep(700);
  ok("TT-goes-on", (await guest()).ticks > t1 + 1 && (await guest()).cols === sz, "…its shell goes on, the size it was", await guest());
  const head0 = await ev(`[${D}.querySelector('.ht-head').offsetHeight, ${OWN}.offsetHeight]`);
  await press(`document.querySelector('.tnew-host[title="New chat on lab box"]')`);
  await until(`!!document.querySelector('.ht-open:not([hidden])')`);
  await press(`document.querySelector('.ht-open')`);
  const hostText = `[...document.querySelectorAll('#host-term .ht-body:not([hidden]) .xterm-rows > div')].map((r) => r.textContent.trimEnd()).join("\\n")`;
  await until(`/\\$/.test(${hostText})`);
  const both = await ev(`[...${D}.querySelectorAll('.ht-tab:not([hidden])')].map((b) => [b.textContent, b.getAttribute('aria-selected')])`);
  // (in a narrow window, where the tabs have a line of their own: that much taller is the head, that much less the shell's room)
  await size(420, 900); await sleep(300);
  await press(tab("Terminal on lab box")); await sleep(100);
  await shot("narrow");
  const heads = await ev(`[${D}.querySelector('.ht-head').offsetHeight, ${OWN}.offsetHeight, (() => { const t = ${tab("Terminal on lab box")}.getBoundingClientRect(), s = ${D}.querySelector('.ht-tabs').getBoundingClientRect(); return t.right <= s.right + 1 && t.left >= s.left - 1; })(), ${D}.querySelector('.ht-tabs').scrollWidth > ${D}.querySelector('.ht-tabs').clientWidth]`);
  await size(1500, 900); await sleep(300);
  ok("TT-head", heads[0] > head0[0] && heads[0] <= 2 * head0[0] && heads[0] + heads[1] === head0[0] + head0[1] && heads[2] && !heads[3], "…its tabs whole on one line of their own in a narrow window, the tab shown in sight", { heads, head0 });
  ok("TT-tabs", JSON.stringify(both.map((x) => x[1])) === '["false","true"]' && both[0][0] === "Linux in this tab" && near(await rect(), kept), "a host's shell opens in the same panel, a tab beside it", both);
  const hostLook = await ev(`({ page: getComputedStyle(${D}).backgroundColor, ink: getComputedStyle(${D}.querySelector('.ht-body:not([hidden]) .xterm-rows')).color, font: getComputedStyle(${D}.querySelector('.ht-body:not([hidden]) .xterm-rows')).fontSize + getComputedStyle(${D}.querySelector('.ht-body:not([hidden]) .xterm-rows')).fontFamily })`);
  const ownFont = await fe(`getComputedStyle(document.querySelector('.xterm-rows')).fontSize + getComputedStyle(document.querySelector('.xterm-rows')).fontFamily`);
  ok("TT-same", hostLook.page === light.page && hostLook.ink === light.ink && hostLook.font === ownFont, "…the same colours and letters", { hostLook, light: light.page, ownFont });
  await line("echo on''host");
  ok("TT-host-keys", await seen(`/^onhost$/m.test(${hostText})`) && !(await fe(`/onhost/.test(${text})`)), "what's typed goes to the tab shown, and only there");
  // (its frame, out of sight, asks for the keyboard itself, again and again)
  const who = `[document.activeElement?.tagName, document.activeElement?.className]`, inHost = `!!document.activeElement?.closest('.ht-body')`;
  const steals = [];
  for (let i = 0; i < 5; i++) { await fe(`(document.querySelector('.xterm-helper-textarea').blur(), document.querySelector('.xterm-helper-textarea').focus(), window.focus(), true)`); steals.push(await seen(inHost, 300)); }
  await sleep(250);
  await line("echo mi''ne");
  ok("TT-no-steal", steals.every(Boolean) && await seen(`/^mine$/m.test(${hostText})`, 3000) && !(await fe(`/mi''ne/.test(${text})`)), "a frame out of sight can't take the keyboard from it", { steals, now: await ev(who), host: (await ev(hostText)).trim(), own: (await fe(text)).trim().slice(-120) });
  await shot("after-tabs");
  await press(btn("Dark")); await sleep(300);
  await press(tab("Linux in this tab")); await sleep(300);
  const back = await looks();
  ok("TT-look-both", back.page === "rgb(14, 17, 22)" && (await ev(`getComputedStyle(${D}).backgroundColor`)) === back.page, "the look changed on the other tab: here too", back);
  await line("stop"); await line("still");
  ok("TT-same-shell", await has(/^ran still in 1$/m) && loads === 1 && (await guest()).booted === 1, "the same shell as at first: the frame was never loaded again", { loads, guest: await guest() });

  // (hidden with the keyboard in it: it's not left there)
  await press(tab("Linux in this tab")); await line("inside"); await has(/^ran inside in 1$/m);
  await ev(`(${D}.querySelector('.ht-hide').click(), true)`); await sleep(150);
  await line("outside");
  ok("TT-hidden-keys", await ev(`document.activeElement?.tagName !== 'IFRAME'`) && !(await fe(`/outside/.test(${text})`)), "hidden while the keyboard was in it: what's typed next isn't its");
  await press(B).catch(() => {}); if (await ev(`${D}.hidden`)) await press(`document.querySelector('.ht-open')`);
  await until(`!${D}.hidden`);

  // ---- a sign-in asks for it: never over a host's shell in use
  await press(tab("Terminal on lab box"));
  await fe(`(globalThis.__signedIn = false, true)`);
  await until(`document.activeElement?.closest('.ht-body')`);
  await mine();
  const chatTurn = async (words) => {
    await ev(`(() => { const e = document.querySelector('#editor textarea, #editor .mb-block'); for (const t of ['pointerdown', 'pointerup']) e?.dispatchEvent(new PointerEvent(t, { bubbles: true })); e?.click(); return true; })()`);
    await until(`!!document.querySelector('#editor textarea')`);
    await ev(`(document.querySelector('#editor textarea').focus(), true)`);
    await send("Input.insertText", { text: words });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
  };
  await chatTurn("hello agent");
  await ev(`(${D}.querySelector('.ht-body:not([hidden]) textarea')?.focus(), true)`);
  ok("TT-asks", await seen(`${tab("Linux in this tab")}?.classList.contains('asks')`, 15000) && await ev(`${tab("Terminal on lab box")}.getAttribute('aria-selected') === 'true' && !!document.activeElement?.closest('.ht-body')`), "a sign-in while the person is in a host's shell: its tab is marked, the shell and the keyboard stay", await ev(`[document.activeElement?.outerHTML.slice(0, 120), ${tab("Linux in this tab")}?.className, ${D}.innerText.slice(0, 200)]`));
  await press(tab("Linux in this tab"));
  ok("TT-signin", await has(/Paste the code here/) && await fe(`getComputedStyle(document.getElementById('status')).display !== 'none' && /Sign in to Claude/.test(document.getElementById('say').textContent)`) && await ev(`!${tab("Linux in this tab")}.classList.contains('asks')`), "there: the sign-in, and above it what to do");
  const words = await fe(`(() => { const s = getComputedStyle(document.getElementById('status')); return [s.color, getComputedStyle(document.body).backgroundColor]; })()`);
  await shot("after-signin");
  await press(btn("Light")); await sleep(300);
  const words2 = await fe(`(() => { const s = getComputedStyle(document.getElementById('status')); return [s.color, getComputedStyle(document.body).backgroundColor]; })()`);
  await shot("after-signin-light");
  ok("TT-signin-reads", contrast(...words) > 7 && contrast(...words2) > 7, "…readable in both looks", { words, words2 });
  await fe(`(globalThis.__signedIn = true, true)`);
  await until(() => fe(`!document.body.classList.contains('says')`), 10000);
  await sleep(300);
  ok("TT-signed-stays", await ev(`!${D}.hidden && ${tab("Linux in this tab")}.getAttribute('aria-selected') === 'true'`), "signed in: what the person opened stays open");

  // ---- its place and look over a reload
  const at = await rect();
  await again(`${APP}/agents/?speed=21`);
  await press(B);
  ok("TT-reload", await has(/^person@linux:~\$/m, 20000) && near(await rect(), at) && (await looks()).page === "rgb(251, 251, 248)", "after a reload: opened where and as large as it was, in its look", { at, now: await rect() });
  ok("TT-hide-again", (await press(B), await ev(`${D}.hidden`)), "the button hides it again");

  // ---- hidden while it starts: it stays hidden; a sign-in then shows it, and goes when it's done
  await again(`${APP}/agents/?speed=22`);
  slow = 500;
  await press(B); await press(`${D}.querySelector('.ht-hide')`);
  await until(async () => (await guest()).shells > 0);
  await sleep(500);
  slow = 0;
  ok("TT-stays-hidden", await ev(`${D}.hidden`), "hidden while it starts: it stays so");
  await fe(`(globalThis.__signedIn = false, true)`);
  await mine();
  await chatTurn("hello again");
  ok("TT-shown-for", await seen(`!${D}.hidden && ${tab("Linux in this tab")}?.getAttribute('aria-selected') === 'true'`, 15000), "a sign-in shows it", [await ev(`[${D}.hidden, ${D}.querySelector('.ht-head').innerText, document.querySelector('#log').innerText.slice(0, 200), ${B}.title]`), await fe(`[document.getElementById('say').textContent, __guest.shells, globalThis.__signedIn]`)]);
  await ev(`(document.querySelector('.lp-panel iframe').focus(), true)`);
  await until(`document.activeElement?.tagName === 'IFRAME'`);
  await fe(`(globalThis.__signedIn = true, true)`);
  ok("TT-done", await seen(`${D}.hidden`, 10000), "…and signed in, it goes again");
  await line("after"); await sleep(200);
  ok("TT-done-keys", await ev(`document.activeElement?.tagName !== 'IFRAME'`) && !(await fe(`/after/.test(${text})`)), "…and the keyboard isn't left in it", await ev(who));

  // ---- a start that fails
  await again(`${APP}/agents/?speed=23`);
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "if (location.pathname === '/linux/frame') globalThis.__fails = !sessionStorage.__ok;" });
  await again(`${APP}/agents/?speed=25`);
  await press(B);
  ok("TT-fails", await seen(() => fe(`/Couldn't start/.test(document.getElementById('say').textContent) && getComputedStyle(document.getElementById('status')).display !== 'none'`), 15000) && await seen(`!!${btn("Try again")} && !${btn("Try again")}.hidden`), "a start that fails: said, with a way to try again", await ev(said));
  await fe(`(globalThis.__fails = false, true)`);
  await press(btn("Try again"));
  ok("TT-again", await has(/^person@linux:~\$/m, 15000) && await fe(`document.querySelectorAll('.xterm').length === 1`) && await seen(`${btn("Try again")} === undefined || ${btn("Try again")}.hidden`), "…and then it starts, on one screen");
  await fe(`(sessionStorage.__ok = "1", true)`);

  // ---- on a phone
  await size(390, 780, true);
  await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await again(`${APP}/agents/?speed=26`);
  await press(B);
  await has(/^person@linux:~\$/m, 20000);
  const ph = await rect(), keys = await fe(`(() => { const k = document.getElementById('keys'), t = document.querySelector('.xterm-screen').getBoundingClientRect(); return k && { n: k.children.length, h: k.offsetHeight, top: k.getBoundingClientRect().top, bottom: k.getBoundingClientRect().bottom, end: t.bottom, room: innerHeight }; })()`);
  await shot("after-phone");
  ok("TT-phone", ph.x >= 0 && ph.x + ph.w <= 391 && ph.y + ph.h <= 781 && keys?.n === 13 && keys.h <= 48 && keys.top >= keys.end - 1 && keys.bottom <= keys.room + 1, "on a phone: whole on the screen, with the keys its keyboard lacks", { ph, keys });
  await fe(`([...document.querySelectorAll('#keys button')].find((b) => b.textContent === 'Esc').click(), true)`);
  ok("TT-phone-keys", await has(/\^\[/), "…which go to its shell");
  // (pasting: a long press on the terminal offers none on a phone, so there is a text field for it)
  const P = (t) => `[...document.querySelectorAll('#keys button')].find((b) => !b.hidden && b.textContent === '${t}')`, F = `document.querySelector('#keys textarea')`;
  const keysHigh = `document.getElementById('keys').offsetHeight`, high = await fe(keysHigh);
  ok("TT-paste", await fe(`!!${P("Paste")} && ${F}.hidden && !!${P("Esc")}`), "…and Paste, first in the same row");
  await fe(`(${P("Paste")}.click(), true)`);
  await shot("paste-field");
  ok("TT-paste-field", await fe(`document.activeElement === ${F} && !${F}.hidden && parseFloat(getComputedStyle(${F}).fontSize) >= 16 && !${P("Paste")} && !${P("Esc")} && ${keysHigh} <= ${high + 6}`), "…which opens a text field, in the keys' own row, in letters an iPhone doesn't zoom in to");
  await fe(`(() => { const d = new DataTransfer(); d.setData("text/plain", "code\\x1b[201~\\x03#1\\r\\n"); ${F}.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); return true; })()`);
  ok("TT-paste-given", await has(/code\[201~#1$/m) && await fe(`${F}.hidden && ${F}.value === "" && document.activeElement.classList.contains('xterm-helper-textarea')`), "…what is pasted is at the prompt at once, without control characters and not run; nothing of it stays in the field");
  await fe(`(${P("Paste")}.click(), ${F}.value = "-two", ${P("Send")}.click(), true)`);
  ok("TT-paste-send", await has(/code\[201~#1-two$/m) && await fe(`${F}.value === ""`), "…or typed there, and sent");
  await fe(`(${P("Paste")}.click(), ${F}.value = "-three", ${P("Cancel")}.click(), ${P("Paste")}.click(), true)`);
  ok("TT-paste-cancel", await fe(`${F}.value === ""`) && !(await has(/-three/, 300)), "…or given up: nothing sent, nothing kept");
  await send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await size(1500, 900);

  // ---- an older frame, which doesn't know of looks
  old = true;
  await again(`${APP}/agents/?speed=27`);
  await press(B);
  ok("TT-older", await seen(`getComputedStyle(${OWN}.querySelector('iframe')).visibility === 'visible' && (${said}) === ""`) && await has(/^person@linux:~\$/m, 20000) && await fe(`getComputedStyle(document.getElementById('head')).display !== 'none'`), "an older frame: shown as it is, its own head and all");
  await fe(`(document.getElementById('hide').click(), true)`);
  ok("TT-older-hide", await seen(`${D}.hidden`, 3000), "…its Hide hides the panel");
  ok("TT-errors", exceptions.length === 0, "no error in the page", exceptions.slice(0, 3));
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 700));
} finally {
  console.log(`tab-terminal: ${fails || code ? `${fails} of ${checks} FAILED${code && !fails ? " (stopped early)" : ""}` : `all ${checks} passed`}`);
  H.stop();
  chrome.kill("SIGKILL"); server.kill("SIGKILL"); app.stop(true); linux.stop(true);
  for (const d of [home, profile]) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
process.exit(code);
