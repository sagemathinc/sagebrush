// ci: web-hosts.1 order=61 runner=bun chrome
// A terminal on a paired host in the Agents page (page/host-term.ts), in headless Chromium against the assembled host
// (host/src/main.ts) with real shells, over a link that can be cut and is slow: the shell from a host's page and a host
// chat's header; hidden and shown, and across a reload, as it was left; typing while the link is down, in once and in
// order; what a program asked of the terminal isn't answered again, and text entered while that is drawn again goes; a shell in a folder from Files; its end, and a new
// one; the host started again: a new shell each by itself; a host without a terminal says to update it; a forgotten host's screen goes from the page.
//   bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-term.mjs
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { retryAfter } from "./page/term-retry.ts";
import { TermError } from "../../host/src/term/terms.ts";
import { VerbTable } from "../../host/src/verbs.ts";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : ""}`);
};

// Elapsed waits without the time spent connecting. A host that announced its shutdown may
// already be back in the gap between 1.5 and 3.5 seconds. Later attempts stay where they were.
{
  const times = (restarting) => {
    let at = 0;
    return Array.from({ length: 9 }, (_, i) => (at += retryAfter(i, restarting)));
  };
  const again = times(true), broken = times(false);
  ok("HT-sooner", again[3] === 2500 && !broken.includes(2500), "an extra attempt after two and a half seconds only for an announced restart", { again, broken });
  ok("HT-later", again.filter((_, i) => i !== 3).every((t, i) => t === broken[i]) && broken[8] - broken[7] === 15_000, "the earlier and later attempts stay put, and a broken connection backs off as before", { again, broken });
}

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostterm-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

const home = mkdtempSync(join(tmpdir(), "sb-agents-termhome-"));
mkdirSync(join(home, "proj", "sub"), { recursive: true });
Object.assign(process.env, { SHELL: "/bin/sh", PS1: "$ " });
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const opts = (name, dir) => ({ dir: join(home, dir), name, home, work: join(home, "work"), origins: [origin], site: origin, port: 0, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
let H = startHost(opts("lab box", ".host-a"));
// (a host from before it had terminals)
const register = VerbTable.prototype.register;
VerbTable.prototype.register = function (v) { if (!v.name.startsWith("term.")) register.call(this, v); };
const OLD = startHost(opts("old box", ".host-old"));
VerbTable.prototype.register = register;

// (the way to it: 60 ms each way, what was sent before a close too, and cut and refused while `down`)
const link = { down: false, ms: 60, socks: new Set() };
const flush = (s) => { if (!s.up || !s.q?.length) return; const n = s.write(s.q); s.q = s.q.subarray(Math.max(0, n)); };
const later = (s, d) => { const b = Buffer.from(d); setTimeout(() => { s.q = Buffer.concat([s.q ?? Buffer.alloc(0), b]); flush(s); }, link.ms); };
const way = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: {
  open(c) { if (link.down) { c.end(); return; } link.socks.add(c); c.up = true; c.early = []; void Bun.connect({ hostname: "127.0.0.1", port: H.transport.loopbackPort, socket: { open(h) { h.up = true; h.peer = c; c.peer = h; for (const d of c.early) later(h, d); }, data(h, d) { later(c, d); }, drain: flush, close() { setTimeout(() => c.end(), link.ms + 20); } } }).catch(() => c.end()); },
  data(c, d) { if (c.peer) later(c.peer, d); else c.early?.push(Buffer.from(d)); }, drain: flush, close(c) { link.socks.delete(c); c.peer?.end(); } } });
const cut = () => { link.down = true; for (const s of link.socks) { s.peer?.terminate?.(); s.terminate?.(); } };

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
  let leaveAsked = 0;
  let paused = null;
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method === "Fetch.requestPaused") { paused = m.params.requestId; return; }
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    // (the page's "leave this page?" on a reload: counted, and accepted)
    else if (m.method === "Page.javascriptDialogOpening") { if (m.params.type === "beforeunload") leaveAsked++; cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } })); }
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
  globalThis.look = () => ev(`[document.body.innerText.slice(0, 1500), document.querySelector('dialog[open]')?.innerText ?? '', document.querySelector('#host-term')?.innerText ?? ''].join(' -- ')`);

  const D = "document.querySelector('#host-term')";
  const text = `[...document.querySelectorAll('#host-term .ht-body:not([hidden]) .xterm-rows > div')].map((r) => r.textContent.replace(/\\u00a0/g, " ").trimEnd()).join("\\n")`;
  const has = (re, ms) => seen(`${re}.test(${text})`, ms);
  const said = `(${D}?.querySelector('.ht-say')?.textContent ?? "")`;
  const press = (sel) => ev(`(${sel}.click(), true)`);
  const btn = (words, at = "document") => `[...${at}.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(words)} && b.offsetParent !== null)`;
  const key = async (k, code, n) => { for (const t of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type: t, key: k, code, windowsVirtualKeyCode: n, ...(t === "keyDown" && k === "Enter" ? { text: "\r" } : {}) }); };
  const ctrl = async (k, n) => { for (const t of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type: t, key: k, code: `Key${k.toUpperCase()}`, windowsVirtualKeyCode: n, modifiers: 2 }); };
  // (Ctrl+C at the shell's prompt, and its next one there: bash drops what's typed before that, with any terminal)
  const stop = async () => { const n = `(${text}.split("^C").length)`, had = await ev(n); await ctrl("c", 67); await seen(`${n} > ${had} && /(^|\\n)\\$\\s*$/.test(${text})`, 3000); };
  const type = async (s) => { await send("Input.insertText", { text: s }); };
  const line = async (s) => { await type(s); await key("Enter", "Enter", 13); };
  const more = async (words) => { await press(`${D}.querySelector('.ht-more')`); await until(`!!${btn(words, D)}`, 3000); await press(btn(words, D)); };
  const pairWith = async (host, port) => {
    const { query } = host.transport.pairing();
    const q = new URLSearchParams(query);
    if (port) for (const [k, v] of [...q]) if (v === String(host.transport.loopbackPort)) q.set(k, String(port));
    await go(`${origin}/agents/?speed=${20 + ++pairs}#${q}`);
    await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
    await press(`document.querySelector('dialog[open] .sb-yes')`);
    return seen(`JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").some((r) => r.id === ${JSON.stringify(host.transport.keys.id)})`, 15000);
  };
  let pairs = 0;
  // (a host's own page, from its heading in the list)
  const hostPage = async (name) => {
    await until(`!!document.querySelector('[data-host-page]') || [...document.querySelectorAll('#chats *')].some((x) => x.children.length === 0 && x.textContent === ${JSON.stringify(name)})`, 10000);
    await press(`(${JSON.stringify(name)}, [...document.querySelectorAll('.host-more, .host-h button, .sec-h button, #chats button')].find((b) => (b.title + (b.getAttribute("aria-label") ?? "")).includes(${JSON.stringify(name)}) && /About|More|⋯/.test(b.title + b.textContent + (b.getAttribute("aria-label") ?? ""))))`);
  };

  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  exceptions = [];
  await go(`${origin}/agents/?speed=19`);
  ok("HT-no-button", await ev(`!!document.querySelector('.ht-open')?.hidden`), "a chat of this browser's own has no terminal button");
  ok("HT-paired", await pairWith(H, way.port), "the page pairs with the host");
  ok("HT-lazy", await ev(`!${D} && !performance.getEntriesByType('resource').some((e) => e.name.includes('sagebrush-remote-terminal.js'))`), "nothing of the terminal is loaded before one is opened");

  // ---- the shell, from a host chat's header
  await until(`!!${btn("New chat")} || true`);
  await ev(`(document.querySelector('dialog[open]')?.close(), true)`);
  ok("HT-button", await seen(`!!document.querySelector('.ht-open') && !document.querySelector('.ht-open').hidden`, 10000), "a chat on the host has one in its header", await ev(`document.querySelector('.ht-open')?.outerHTML ?? "none"`));
  // (the terminal's script, held on its way; past the browser's cache, where nothing is)
  const hold = async () => { paused = null; await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true }); await send("Fetch.enable", { patterns: [{ urlPattern: "*sagebrush-remote-terminal.js*" }] }); };
  const held = async () => { for (let i = 0; i < 100 && !paused; i++) await sleep(50); };
  const letGo = async () => { await send("Fetch.continueRequest", { requestId: paused }); await send("Fetch.disable"); await send("Network.setCacheDisabled", { cacheDisabled: false }); };
  // (hidden again while it still loads: it stays hidden, and nothing is opened)
  await hold();
  await press(`document.querySelector('.ht-open')`);
  await until(`/Loading/.test(${said})`, 5000);
  await press(`${D}.querySelector('.ht-hide')`);
  await held();
  await letGo();
  await until(`performance.getEntriesByType('resource').some((e) => e.name.includes('sagebrush-remote-terminal.js'))`);
  await sleep(700);
  ok("HT-load-hidden", !!paused && await ev(`${D}.hidden && !${D}.querySelector('.ht-tab')`) && H.terms.list({ key: "" }).length === 0, "hidden while it loads: it stays hidden, and no shell is started");
  // (…and the person typing elsewhere by the time it has: the keyboard stays there, or the rest of it would be the shell's)
  await ev(`(window.before = 1, true)`);
  await send("Page.reload");
  await until(`window.before === undefined && document.readyState === "complete" && document.querySelector('.ht-open')?.hidden === false && !!document.querySelector('#editor textarea')`);
  await hold();
  await ev(`(document.querySelector('.ht-open').focus(), document.querySelector('.ht-open').click(), true)`);
  await held();
  await ev(`(document.querySelector('#editor textarea').focus(), true)`);
  await type("echo to the ");
  await letGo();
  const opened = await has(/^\$/m, 15000);
  await sleep(300);
  await type("agent");
  await sleep(300);
  ok("HT-load-typing", opened && !!paused && /echo to the agent$/.test(await ev(`document.querySelector('#editor').innerText + (document.querySelector('#editor textarea')?.value ?? "")`)) && !/agent/.test(await ev(text)), "opened once its script is there, the person typing a message by then: the message has it all, the shell nothing", [!!paused, opened, await ev(`[document.activeElement?.className, document.querySelector("#editor").innerText, document.querySelector("#editor textarea")?.value]`), await ev(text)]);
  await ev(`(() => { const t = document.querySelector('#editor textarea'); if (!t) return false; t.value = ""; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  await press(`${D}.querySelector('.ht-hide')`);
  ok("HT-button-hides", await ev(`(() => { const b = document.querySelector('.ht-open'), was = b.hidden; b.hidden = true; const d = getComputedStyle(b).display; b.hidden = was; return d; })()`) === "none", "with the terminal's styles in the page its button still goes where there's none");
  await press(`document.querySelector('.ht-open')`);
  ok("HT-open", await has(/^\$/m, 15000), "it opens the host's shell", await ev(text).catch(() => "?"));
  await line("echo a$((20+22))b; echo mypid=$$.");
  ok("HT-runs", await has(/^a42b$/m), "what's typed runs there", await ev(text));
  const pid = async () => Number(/mypid=(\d+)\./.exec((await ev(text)).split("\n").filter((l) => /^mypid=\d/.test(l)).at(-1) ?? "")?.[1]);
  const first = await pid();
  ok("HT-quiet", (await ev(said)) === "" && await ev(`${D}.querySelectorAll('.ht-head button:not([hidden]):not(.ht-tab)').length === 4`), "connected, it says nothing; its look, full screen, ⋯ and ✕ are its only buttons", await ev(said));
  ok("HT-beside", await ev(`document.querySelector('#who').nextElementSibling === document.querySelector('.ht-open') && document.body.classList.contains('chat-on-host')`), "its button is beside the chat's agent, and is the only terminal's there");

  // ---- the panel: moved by its head, resized from its edges, light or dark, whole on the screen; all kept
  const rect = () => ev(`(() => { const r = ${D}.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  const cols = () => ev(`${D}.querySelector('.ht-body:not([hidden]) .xterm-rows > div').getBoundingClientRect().width`);
  const drag = async (x, y, dx, dy) => {
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    for (const f of [0.5, 1]) await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + dx * f, y: y + dy * f, button: "left", buttons: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: x + dx, y: y + dy, button: "left", clickCount: 1 });
    await sleep(150);
  };
  const near = (a, b) => ["x", "y", "w", "h"].every((k) => Math.abs(a[k] - b[k]) < 1.5);
  const p0 = await rect(), at0 = await ev(`(() => { const r = ${D}.querySelector('.ht-say').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await drag(at0.x, at0.y, -300, 120);
  const p1 = await rect();
  ok("HT-move", near(p1, { ...p0, x: p0.x - 300, y: p0.y + 120 }), "dragged by its head: moved, its size as it was", { p0, p1 });
  const c0 = await cols();
  await drag(p1.x + 4, p1.y + p1.h - 4, -160, 90);
  const p2 = await rect();
  ok("HT-resize", near(p2, { x: p1.x - 160, y: p1.y, w: p1.w + 160, h: p1.h + 90 }) && (await cols()) > c0 + 100, "dragged at a corner: larger, the opposite corner where it was, and the shell with it", { p1, p2 });
  await drag(at0.x - 300, at0.y + 120, 4000, 4000);
  const p3 = await rect();
  ok("HT-inside", p3.x + p3.w <= 1601 && p3.y + p3.h <= 901, "dragged past the window's edge: it stays whole on the screen", p3);
  const bg = () => ev(`getComputedStyle(${D}).backgroundColor`), ink = () => ev(`getComputedStyle(${D}.querySelector('.ht-body:not([hidden]) .xterm-rows')).color`), light = [await bg(), await ink()];
  await press(btn("Dark", D)); await sleep(200);
  const dark = [await bg(), await ink()], lum = (c) => c.match(/\d+/g).slice(0, 3).reduce((a, x) => a + +x, 0);
  ok("HT-look", lum(dark[0]) < 150 && lum(dark[1]) > 500 && lum(light[0]) > 650 && lum(light[1]) < 200, "light as the page is, then dark: each readable", { dark, light });
  await press(btn("Full screen", D)); await sleep(200);
  const p4 = await rect();
  await press(btn("Smaller", D)); await sleep(200);
  ok("HT-full", p4.w > 1570 && p4.h > 870 && near(await rect(), p3), "full screen, and back to its place", p4);
  ok("HT-keep", await ev(`!!localStorage.getItem('sb-host-term-place') && localStorage.getItem('sb-term-theme') === 'dark'`), "its place, size and look are kept in this browser");
  await press(btn("Light", D));

  // ---- hidden and shown
  await press(`${D}.querySelector('.ht-hide')`);
  ok("HT-hide", await ev(`${D}.hidden`) && process.kill(first, 0), "hidden: the shell goes on");
  await press(`document.querySelector('.ht-open')`);
  ok("HT-show", await ev(`!${D}.hidden`) && await has(/^a42b$/m), "shown again as it was, at once");

  // ---- the link down: typing waits, and goes in once
  await line("cat > typed.txt");
  await sleep(300);
  cut();
  ok("HT-away", await seen(`/reconnecting/.test(${said})`), "the connection gone: it says it's reconnecting", await ev(said));
  for (const w of ["one ", "two ", "three"]) { await type(w); await sleep(30); }
  await key("Enter", "Enter", 13);
  ok("HT-waits", await seen(`/what you typed goes when it's back/.test(${said})`), "…and that what's typed goes when it's back", await ev(said));
  link.down = false;
  ok("HT-back", await seen(`(${said}) === ""`, 25000), "it comes back by itself", await ev(said));
  // (cut again with typing on its way: whether each call arrived isn't known here, so it's sent again)
  link.ms = 250;
  for (let i = 0; i < 12; i++) { await type(`<${i}>`); if (i === 6) { await sleep(330); cut(); await sleep(100); link.down = false; } await sleep(20); }
  await key("Enter", "Enter", 13);
  await seen(`(${said}) === ""`, 25000);
  link.ms = 60;
  await sleep(1500);
  await ev(`(${D}.querySelector('.ht-body:not([hidden]) textarea').focus(), true)`);
  await ctrl("d", 68);
  await sleep(1200);
  const typed = readFileSync(join(home, "typed.txt"), "utf8");
  ok("HT-once", typed.startsWith("one two three\n" + Array.from({ length: 12 }, (_, i) => `<${i}>`).join("") + "\n"), "typed while it was down, and as it broke: all of it, once, in order", typed);

  // ---- a reload: the same shell, its screen as it was; what a program asked long ago isn't answered into it
  await stop();
  await line("clear; printf '\\033[6n\\033[c'; sleep 1; echo; echo as''ked");
  await until(`/asked/.test(${text})`);
  await key("Enter", "Enter", 13);
  await sleep(500);
  const was = H.terms.list({ key: "" }).length;
  // (the page that's going has the button too: its mark gone, the new one is there)
  await ev(`(window.before = 1, true)`);
  await send("Page.reload");
  await until(`window.before === undefined && document.readyState === "complete"`);
  await until(`!!document.querySelector('.ht-open') && !document.querySelector('.ht-open').hidden`, 20000);
  ok("HT-reload", await has(/asked/, 15000) && H.terms.list({ key: "" }).length === was, "after a reload: the terminal is there again, the same shell, with what it showed", await ev(text).catch(() => "?"));
  ok("HT-reload-keys", await ev(`!${D}.contains(document.activeElement)`), "…the keyboard left where it is", await ev(`document.activeElement?.className`));
  await sleep(800);
  // (the page, starting, gave the message box the caret: a click in the terminal)
  await ev(`(${D}.querySelector('.ht-body:not([hidden]) textarea').focus(), true)`);
  const before = (await ev(text)).trimEnd().split("\n").at(-1);
  await line("echo mypid=$$. cl''ean");
  ok("HT-replay", await has(/^mypid=\d+\. clean$/m) && !/[0-9]R|\?1;2c/.test(before) && (await pid()) === first, "what a program asked of the terminal before isn't answered again into the shell", { before, now: await ev(text) });

  // ---- the same shell in another browser (stood in for at the host): one of them is in use
  {
    const other = { id: "other", key: Buffer.alloc(32, 7).toString("base64url"), got: [], notify: (m, p) => { other.got.push([m, p]); return true; }, onClose: () => {} };
    const typedBy = [], input = H.terms.input;
    H.terms.input = function (v, id, data, ...r) { typedBy.push([v.id, Buffer.from(data).toString()]); return input.call(this, v, id, data, ...r); };
    const answers = () => typedBy.filter(([v, d]) => v !== "other" && /\x1b\[\d+;\d+R/.test(d)).length, size = () => { const t = H.terms.terms.get("main"); return `${t.size.cols}x${t.size.rows}`; };
    await H.terms.open(other, "main", { cols: 100, rows: 30 });
    ok("HT-count", await seen(`(${said}) === "Open in 2 windows"`, 5000), "it says that it's open in two", await ev(said));
    const mine = size();
    H.terms.resize(other, "main", { cols: 101, rows: 31 });
    const kept = size();
    H.terms.resize(other, "main", { cols: 101, rows: 31 }, true);
    await sleep(300);
    // (the caret is still in this page's terminal, as it is with two browsers side by side)
    H.terms.input(other, "main", Buffer.from("printf '\\033[6n'; echo que''ried\n"));
    await has(/^queried/m);
    await sleep(500);
    ok("HT-one-answers", mine !== "101x31" && kept === mine && size() === "101x31" && answers() === 0, "a program asks where the cursor is while the other one is in use: this page doesn't answer", { mine, kept, now: size(), typedBy });
    await send("Emulation.setDeviceMetricsOverride", { width: 1300, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(600);
    ok("HT-size-kept", size() === "101x31", "…nor does its window's size become the shell's", size());
    await key("Enter", "Enter", 13);
    await sleep(500);
    ok("HT-size-used", size() === mine, "typed in here, it has this page's size", { now: size(), mine });
    await line("printf '\\033[6n'; echo ask''ed2");
    await has(/^asked2/m);
    await sleep(500);
    ok("HT-answers", answers() === 1, "…and this page answers", typedBy.slice(-6));
    await key("Enter", "Enter", 13);
    H.terms.input = input;
    H.terms.close(other, "main");
    await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    ok("HT-count-1", await seen(`(${said}) === ""`, 5000), "the other one gone, it says nothing", await ev(said));
  }

  // ---- a title is text, and nothing written makes an element
  await line("printf '\\033]0;<img src=x onerror=boom()>\\007'; echo '<b id=evil>x</b>'");
  ok("HT-text", await has(/<b id=evil>/) && await seen(`${D}.querySelector('.ht-tab').title === "<img src=x onerror=boom()>"`) && await ev(`!document.querySelector('#evil') && !${D}.querySelector('img')`), "output and titles are shown as text");

  // ---- a shell in a folder, from Files
  const row = `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === ${JSON.stringify(`machine:${H.transport.keys.id}`)} && r.dataset.path.split("/").pop() === "proj")`;
  await until(`!!${row}`, 15000);
  await ev(`(${row}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 100, clientY: 300 })), true)`);
  const here1 = `[...document.querySelectorAll('[role=menu] *, .ft-menu *, .menu *')].find((x) => x.children.length === 0 && x.textContent === "Terminal here")`;
  ok("HT-menu", await seen(`!!${here1}`, 5000), "a folder of the host's has Terminal here in its menu");
  await press(`(${here1}.closest('button') ?? ${here1})`);
  ok("HT-two", await seen(`${D}.querySelectorAll('.ht-tab').length === 2`), "it opens beside the shell, each with its tab");
  await has(/^\$/m);
  await line("pwd");
  ok("HT-folder", await has(new RegExp(`^${join(home, "proj")}$`, "m")), "it starts in that folder", await ev(text));
  // (a reload: the folder's shell is there again, by its tab beside the shell, and from the folder's menu)
  await line("KEPT=pre''sent");
  await sleep(300);
  const reload = async () => { await ev(`(window.before = 1, true)`); await send("Page.reload"); await until(`window.before === undefined && document.readyState === "complete"`); await until(`!!document.querySelector('.ht-open') && !document.querySelector('.ht-open').hidden`, 20000); };
  await reload();
  ok("HT-back-up", await seen(`!${D}?.hidden && ${D}.querySelector('.ht-tab[aria-selected=true]')?.textContent === "proj"`, 15000) && await has(/KEPT=/), "a folder's shell that was shown is, after a reload", await ev(`${D}?.innerText ?? ""`));
  await press(`document.querySelector('.ht-open')`);
  ok("HT-back-tab", await seen(`${D}?.querySelectorAll('.ht-tab').length === 2 && ${D}.querySelector('.ht-tab[aria-selected=true]').textContent === "Terminal on lab box"`, 15000), "after a reload a folder's shell is back beside the host's", await ev(`${D}?.innerText ?? ""`));
  await press(`[...${D}.querySelectorAll('.ht-tab')].find((x) => x.textContent === "proj")`);
  await line("echo st=$KEPT.");
  ok("HT-back-same", await has(/^st=present\./m), "…the same one", await ev(text));
  // (…also when the host refuses to join it just then: it's asked again, and neither ended nor begun anew)
  {
    const attach = H.terms.attach, close = H.terms.close, runs = () => H.terms.list({ key: "" }).filter((t) => t.kind === "folder").map((t) => t.run).join(), was = runs();
    let no = 0, closed = 0;
    H.terms.attach = function (v, id, ...r) { if (id !== "main" && no++ < 2) throw new TermError("too much waits here", "busy"); return attach.call(this, v, id, ...r); };
    H.terms.close = function (v, id) { if (id !== "main") closed++; return close.call(this, v, id); };
    await reload();
    ok("HT-back-busy", await seen(`/trying again/.test(${said})`, 15000) && await has(/^st=present\./m, 15000) && no === 3 && !closed && !!was && runs() === was, "a folder's shell that can't be joined at once after a reload: it's joined a moment later, the same one", { no, closed, was, runs: runs(), said: await ev(said) });
    H.terms.attach = attach; H.terms.close = close;
  }
  await press(`${D}.querySelector('.ht-hide')`);
  // (someone at the terminal's button before the page has quite started: the message box doesn't take the focus from there)
  const { identifier } = await send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const t = setInterval(() => { const b = document.querySelector(".ht-open"); if (b && !b.hidden && b.checkVisibility()) { clearInterval(t); b.focus(); } }, 0); }` });
  await reload();
  await send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  await sleep(1000);
  ok("HT-load-focus", await ev(`document.activeElement?.classList.contains("ht-open")`), "the page's start leaves the focus where the person put it", await ev(`[document.activeElement?.tagName, document.activeElement?.className]`));
  ok("HT-back-hidden", await ev(`!${D} || ${D}.hidden`), "one hidden before a reload stays so");
  const terminalHere = async () => {
    // (offered once the host is connected again)
    for (let i = 0; i < 30 && !(await ev(`!!${here1}`)); i++) {
      await ev(`(${row}?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 100, clientY: 300 })), true)`);
      await sleep(400);
    }
    await press(`(${here1}.closest('button') ?? ${here1})`);
  };
  await terminalHere();
  await until(`!!${D}?.querySelector('.ht-body')`, 15000);
  await has(/^st=present\./m);
  await line("echo again=$KEPT.");
  ok("HT-back-menu", await has(/^again=present\./m) && H.terms.list({ key: "" }).filter((t) => t.kind === "folder").length === 1, "…and Terminal here on that folder finds it, starting no other", await ev(text));
  await press(`document.querySelector('.ht-open')`);
  await until(`${D}.querySelectorAll('.ht-tab').length === 2`);
  await press(`[...${D}.querySelectorAll('.ht-tab')].find((x) => x.textContent === "proj")`);
  // (one that ended while the page was being loaded again: its last output and its end, not another in its place)
  await line("exec sh -c 'sleep 1.5; echo final=$((6*7)); exit 7'");
  await sleep(300);
  await press(`${D}.querySelector('.ht-hide')`);
  await reload();
  for (let i = 0; i < 100 && H.terms.list({ key: "" }).some((t) => t.kind === "folder"); i++) await sleep(50);
  await terminalHere();
  ok("HT-back-ended", await has(/^final=42/m, 15000) && await seen(`/The shell ended \\(7\\)/.test(${said})`), "a folder's shell that ended during a reload: Terminal here shows the last of its output, and how it ended", [await ev(text), await ev(said)]);
  await press(btn("New shell", D));
  ok("HT-back-new", await has(/^\$/m) && !/final/.test(await ev(text)) && (await ev(said)) === "", "…and New shell starts one there", await ev(text));
  // (the one shown is gone from the host by the time the page is back, and another takes its place: not the keyboard too)
  await ev(`(() => { const k = "sb-host-terms-v1", l = JSON.parse(sessionStorage.getItem(k)).filter((x) => !x.up), h = l[0].host; sessionStorage.setItem(k, JSON.stringify([...l, { host: h, id: "tgone", name: "gone", what: { folder: "/proj/sub" } }, { host: h, up: "tgone" }])); return true; })()`);
  await reload();
  ok("HT-back-gone", await seen(`!${D}?.hidden && ${D}.querySelectorAll('.ht-tab').length === 1 && ${D}.querySelector('.ht-tab[aria-selected=true]')?.textContent === "proj"`, 15000) && await has(/^\$/m) && await ev(`!${D}.contains(document.activeElement)`), "after a reload the one that was shown has ended: another is shown, the keyboard left where it is", await ev(`[${D}?.innerText, document.activeElement?.className]`));
  await press(`document.querySelector('.ht-open')`);
  await until(`${D}.querySelectorAll('.ht-tab').length === 2`);
  await press(`[...${D}.querySelectorAll('.ht-tab')].find((x) => x.textContent === "proj")`);
  {
    await more("End this shell");
    ok("HT-end", await seen(`/^(Ended|The shell ended: ended by the person)/.test(${said})`) && H.terms.list({ key: "" }).length === 1, "End this shell ends it on the host, and only it", await ev(said));
  }
  await more("Close this one");
  ok("HT-left", await seen(`${D}.querySelectorAll('.ht-tab').length === 1`) && await has(/clean/), "closed, the shell is shown again");

  // ---- ended while it's being opened: once as the page still asks where the home folder is, once with the opening on its way
  for (const [id, wait] of [["HT-end-early", 0], ["HT-end-opening", 1100]]) {
    const open = H.terms.open;
    let asked = 0;
    H.terms.open = function (...a) { asked++; return open.apply(this, a); };
    link.ms = 400;
    await terminalHere();
    await until(`${D}.querySelectorAll('.ht-tab').length === 2`);
    await sleep(wait);
    await more("End this shell");
    const first = await ev(said), over = await seen(`/^(Ended\\.|The shell ended: ended by the person)/.test(${said})`, 5000), words = await ev(said);
    await sleep(wait ? 500 : 2500);
    link.ms = 60;
    H.terms.open = open;
    ok(id, over && first === (wait ? "ending…" : "Ended.") && asked === (wait ? 1 : 0) && !H.terms.list({ key: "" }).some((t) => t.kind === "folder"), wait ? "ended with its opening on its way: nothing goes on there" : "ended before the host was asked for it: it isn't opened after that", { first, words, asked, now: H.terms.list({ key: "" }) });
    await more("Close this one");
    await until(`${D}.querySelectorAll('.ht-tab').length === 1`);
  }

  // ---- the shell's end, and a new one
  await line("exit 3");
  ok("HT-exit", await seen(`/The shell ended \\(3\\)/.test(${said})`) && await ev(`!!${btn("New shell", D)}`), "exit: it says so, and offers a new one", await ev(said));
  await press(btn("New shell", D));
  await has(/^\$/m, 10000);
  await line("echo mypid=$$.");
  await until(`/^mypid=\\d/m.test(${text})`);
  ok("HT-new", (await pid()) !== first && (await ev(said)) === "", "New shell starts one", await ev(text));
  {
    // (End pressed on a slow link; meanwhile that shell ended and another browser started the next: that one goes on)
    const other = { id: "other", key: Buffer.alloc(32, 7).toString("base64url"), notify: () => true, onClose: () => {} }, run = () => H.terms.terms.get("main")?.run, was = run();
    link.ms = 1200;
    await more("End this shell");
    await sleep(200);
    H.terms.endOne({ key: "" }, "main");
    await H.terms.open(other, "main", { cols: 100, rows: 30 });
    const next = run();
    await sleep(2600);
    link.ms = 60;
    ok("HT-late-end", !!next && next !== was && run() === next && !H.terms.terms.get("main").over, "End arrives late, for a shell that's over: the one started since goes on", { was, next, now: run() });
    ok("HT-late-said", await seen(`/ended by the person/.test(${said})`), "…and the page says how its own ended", await ev(said));
    H.terms.endOne({ key: "" }, "main");
    // (the answer to the opening never comes: what's typed then is for a shell that may be over by the next)
    link.ms = 400;
    await press(btn("New shell", D));
    for (let i = 0; i < 100 && !run(); i++) await sleep(20);
    cut();
    await line("echo QUE''UED");
    ok("HT-unsure", await seen(`/^Not typed/.test(${said})`, 5000), "typed while it isn't known which shell it's for: it says it isn't typed", await ev(said));
    H.terms.endOne({ key: "" }, "main");
    link.ms = 60; link.down = false;
    ok("HT-unsure-open", await has(/^\$/m, 25000), "…then the shell opens", await ev(text));
    await sleep(700);
    ok("HT-unsure-not", !/QUE/.test(await ev(text)), "…without it", await ev(text));
    await ev(`(${D}.querySelector('.ht-body:not([hidden]) textarea').focus(), true)`);
    // (the rest of a line whose beginning wasn't typed is another command)
    await line("; echo RE''ST");
    await sleep(700);
    ok("HT-held", !/REST/.test(await ev(text)) && /^Not typed/.test(await ev(said)) && await ev(`!!${btn("Type again", D)}`), "a part wasn't typed: nor is what follows, and it goes on saying so", [await ev(said), await ev(text)]);
    await press(btn("Type again", D));
    await line("echo go''ing");
    ok("HT-held-on", await has(/^going$/m) && (await ev(said)) === "", "Type again: typing goes on, with the keyboard in it", [await ev(said), await ev(text)]);

    // (more than is kept while the connection is down)
    cut();
    await seen(`/reconnecting/.test(${said})`);
    await type("echo be''gun ");
    await type("x".repeat(66000));
    await line("; echo TA''IL");
    ok("HT-full", await seen(`/^Not typed: too much/.test(${said})`, 5000), "too much typed while it's away: said", await ev(said));
    link.down = false;
    await has(/echo be''gun/, 25000);
    await key("Enter", "Enter", 13);
    await sleep(1000);
    ok("HT-full-held", /^Not typed: too much/.test(await ev(said)) && !/^begun|TA''IL|^TAIL/m.test(await ev(text)), "connected again: what came before it is there, nothing after it, and it isn't run", [await ev(said), await ev(text)]);
    await stop();
    await line("echo af''ter");
    ok("HT-full-ctrl-c", await has(/^after$/m) && !/^begun|^TAIL/m.test(await ev(text)) && (await ev(said)) === "", "Ctrl+C gives that line up, and typing goes on", [await ev(said), await ev(text)]);

    // (the host refuses typing for a limit of its own)
    const input = H.terms.input;
    let no = true;
    H.terms.input = function (...a) { if (no) throw new TermError("too many pages have typed in this terminal: end it, and open a new one", "limit"); return input.apply(this, a); };
    await line("echo LI''MITED");
    ok("HT-limit", await seen(`/^Not typed: too many pages have typed/.test(${said})`, 5000), "a limit of the host's on typing is said", await ev(said));
    no = false;
    await line("echo LI''MITED2");
    await sleep(500);
    ok("HT-limit-held", !/LI/.test(await ev(text)), "…and nothing typed after it goes, though the host would take it now", await ev(text));
    await press(btn("Type again", D));
    await line("echo free''d");
    ok("HT-limit-on", await has(/^freed$/m), "…until the person goes on", await ev(text));

    // (the first piece of a page's typing comes too late, the next in time: as after a freeze of the connection)
    no = true;
    await type("z");
    await until(`/^Not typed/.test(${said})`, 5000);
    no = false;
    await press(btn("Type again", D));
    const calls = [];
    H.terms.input = function (...a) { calls.push(a[4]); if (calls.length === 1) throw new TermError("it came too late, so it wasn't done", "late"); return input.apply(this, a); };
    link.ms = 300;
    await type("echo ");
    await type("echo NE''XT");
    await key("Enter", "Enter", 13);
    ok("HT-late", await seen(`/^Not typed: the connection was held up/.test(${said})`, 5000), "the beginning of a line refused as too late: said", await ev(said));
    await sleep(1000);
    link.ms = 60;
    ok("HT-late-rest", calls.length > 1 && calls[1] > 0 && !/NEXT|NE''XT/.test(await ev(text)), "…and the rest of it, on its way already, isn't run", { calls, text: await ev(text) });
    H.terms.input = input;
    await press(btn("Type again", D));
    await line("echo ne''xt");
    ok("HT-late-on", await has(/^next$/m), "…and typing goes on after that", await ev(text));
  }
  // (one that ended while the page couldn't know: typing meant for it isn't given to another)
  cut();
  await seen(`/reconnecting/.test(${said})`);
  await line("rm -rf important");
  H.terms.endOne({ key: "" }, "main");
  link.down = false;
  ok("HT-gone", await seen(`/ended while this page was away/.test(${said})`, 25000), "a shell that ended while the link was down: said", await ev(said));
  await press(btn("New shell", D));
  await has(/^\$/m, 10000);
  await sleep(500);
  ok("HT-not-typed", !/important/.test(await ev(text)), "what was typed for it isn't typed into the new one", await ev(text));

  // ---- typed while old output is drawn again (held there: the page's own terminal view, always drawing)
  {
    const kit = await ev(`performance.getEntriesByType("resource").map((e) => e.name).find((n) => /sagebrush-remote-terminal\\.js/.test(n)) ?? ""`);
    await ev(`(async () => {
      const k = await import(${JSON.stringify(kit)}), box = Object.assign(document.createElement("div"), { id: "ht-redraw" });
      box.style.cssText = "position:fixed;left:0;top:0;width:600px;height:300px;z-index:1000"; document.body.append(box);
      window.redraw = { on: true, got: [], box };
      const v = k.attachXterm(box, { onTitle: () => {}, onResize: () => {}, replaying: () => redraw.on, input: (d) => redraw.got.push(typeof d === "string" ? d : [...d]) });
      redraw.v = v; v.term.focus(); return true; })()`);
    const got = async (f) => { await ev(`(redraw.got.length = 0, true)`); await f(); await sleep(150); return ev(`redraw.got.join("|")`); };
    const paste = (t) => ev(`(() => { const d = new DataTransfer(); d.setData("text/plain", ${JSON.stringify(t)}); redraw.v.term.textarea.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); return true; })()`);
    const asked = "\\x1b[6n\\x1b[c\\x1b[>c\\x1b[5n\\x1b[?25$p\\x1bP$qm\\x1b\\\\";
    const write = (t) => ev(`new Promise((done) => redraw.v.term.write("${t}", () => done(true)))`);
    const words = await got(() => type("echo wo''rds")), pasted = await got(() => paste("echo pa''sted")), keys = await got(async () => { await key("a", "KeyA", 65); await key("Enter", "Enter", 13); });
    const answers = await got(() => write(asked));
    await write("\\x1b[?1000h\\x1b[?1006h");
    const click = await got(async () => { for (const t of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type: t, x: 60, y: 40, button: "left", clickCount: 1 }); });
    ok("HT-redraw-text", words === "echo wo''rds" && pasted === "echo pa''sted", "text entered at once, or pasted, while old output is drawn again: it goes, once", [kit, words, pasted]);
    // (a paste no pattern may take long over: at 40 of them one that tries it two ways takes seconds, and 7 times more for each 4)
    const long = "\x1b[M".repeat(40) + "x", t0 = Date.now(), whole = await got(() => paste(long)), took = Date.now() - t0;
    ok("HT-redraw-long", whole === long && took < 2000, "…a paste of ESC [ M over and over too, at once", [took, whole === long]);
    // (xterm brackets no paste here (attachXterm), so it's no matter whether the redraw has come to where the shell asked for that)
    await write("\\x1b[?2004h");
    const lines = await got(() => paste("one\ntwo"));
    ok("HT-redraw-lines", lines === "one\rtwo", "…and one of several lines is what it is outside a redraw: its text, with no marks around it", lines);
    ok("HT-redraw-keys", keys === "a|\r", "…and so does a key, once", keys);
    ok("HT-redraw-answers", answers === "" && click === "", "…what xterm answers to the old output, and the mouse, doesn't", [answers, click]);
    await ev(`(redraw.on = false, true)`);
    const live = await got(() => write(asked)), clicked = await got(async () => { for (const t of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type: t, x: 60, y: 40, button: "left", clickCount: 1 }); });
    ok("HT-redraw-live", live.split("|").length === 6 && clicked.split("|").length === 2, "…and both do for output that's new", [live, clicked]);
    await ev(`(redraw.v.observer.disconnect(), redraw.v.term.dispose(), redraw.box.remove(), true)`);
  }

  // ---- End pressed before the page has joined the shell, or as the connection breaks
  {
    const main = () => H.terms.terms.get("main"), other = { id: "other", key: Buffer.alloc(32, 7).toString("base64url"), notify: () => true, onClose: () => {} };
    // (the page made anew: the shell runs on, and this page hasn't joined it yet)
    const anew = async (ms) => {
      link.ms = 60;
      // (hidden, so it isn't there again by itself)
      if (await ev(`!!${D} && !${D}.hidden`)) await press(`${D}.querySelector('.ht-hide')`);
      await ev(`(window.before = 1, true)`);
      await send("Page.reload");
      await until(`window.before === undefined && document.readyState === "complete"`);
      await until(`!!document.querySelector('.ht-open') && !document.querySelector('.ht-open').hidden`, 20000);
      // (its connection is up, and the terminal's script is there)
      await seen(`performance.getEntriesByType('resource').length > 0 && !/reconnect|connecting/i.test(document.querySelector('#chats')?.innerText ?? '')`, 5000);
      await sleep(1200);
      link.ms = ms;
      await press(`document.querySelector('.ht-open')`);
      await until(`!!${D}.querySelector('.ht-tab')`);
    };
    const reopened = async () => { link.ms = 60; link.down = false; if (!await ev(`!!${btn("Open again", D)}`)) return false; await press(btn("Open again", D)); return has(/^\$/m, 25000); };
    // (another browser ends that shell and starts the next, with work in it: before this page's opening arrives, and after)
    for (const [id, wait] of [["HT-end-before", 0], ["HT-end-between", 1500]]) {
      await anew(1200);
      const was = main()?.run;
      await sleep(wait);
      const said1 = await ev(said);
      // (a line typed for it, waiting for it to be here)
      if (!wait) { await ev(`(${D}.querySelector('.ht-body:not([hidden]) textarea').focus(), true)`); await line("exit 42"); }
      await more("End this shell");
      await sleep(200);
      H.terms.endOne({ key: "" }, "main");
      await H.terms.open(other, "main", { cols: 100, rows: 30 });
      H.terms.input(other, "main", Buffer.from("draft='unsaved edits'; echo draft-ready; read more\n"));
      const next = main();
      await sleep(8000);
      ok(id, !!was && next.run !== was && !next.over && main() === next && !/^Ended/.test(await ev(said)), `End pressed before this page has the shell, which another page replaced ${wait ? "after" : "before"} the opening arrived: the new one keeps its work`, { said1, was, next: next.run, over: next.over, now: main()?.run, said: await ev(said) });
      ok(`${id}-said`, wait ? /ended/.test(await ev(said)) : /may have started after you pressed End, so it goes on.*Not typed: you had pressed End/.test(await ev(said)), "…and the page says what came of it, and that what was typed for it wasn't", await ev(said));
      H.terms.endOne({ key: "" }, "main");
      link.ms = 60;
      await H.terms.open(other, "main", { cols: 100, rows: 30 });
      await sleep(300);
    }
    // (and one nobody replaced ends)
    await anew(600);
    await more("End this shell");
    ok("HT-end-joining", await seen(`/^(Ended\\.|The shell ended: ended by the person)/.test(${said})`, 8000) && !main(), "End pressed before this page has the shell: it ends once it's here, and only then does it say so", [await ev(said), main()?.run]);
    await H.terms.open(other, "main", { cols: 100, rows: 30 });
    // (the connection breaks before the shell is here)
    await anew(600);
    await sleep(300);
    const kept = main()?.run;
    await more("End this shell");
    await sleep(75);
    cut();
    ok("HT-end-cut", await seen(`/^The connection broke before the shell was ended: it may still be running/.test(${said})`, 5000) && main()?.run === kept, "End pressed, and the connection breaks before the shell is here: it doesn't say it ended", await ev(said));
    ok("HT-end-cut-again", await reopened() && main()?.run === kept && !main().over, "…and Open again shows it, still running", [await ev(said), main()?.run, kept]);
    // (…and with the shell here)
    link.ms = 600;
    await more("End this shell");
    await line("echo for''it; read mark");
    await sleep(75);
    cut();
    // (more output than is kept, meanwhile)
    H.terms.input(other, "main", Buffer.from("head -c 1114112 /dev/zero | tr '\\0' x; echo\n"));
    ok("HT-end-lost", await seen(`/may still be running/.test(${said})`, 5000), "End pressed, and the connection breaks before the answer: the shell may still be running", await ev(said));
    const full = main().total;
    for (let i = 0; i < 200 && main().total < full + 1114112; i++) await sleep(50);
    link.ms = 60; link.down = false;
    ok("HT-end-lost-back", await seen(`/^The shell wasn't ended: it's still running\\. Not typed: you had pressed End.* Some output was skipped\\.$/.test(${said})`, 25000) && main()?.run === kept, "…and back again it says that it is, that what was typed meanwhile wasn't, and that output was skipped", [await ev(said), main()?.run, kept]);
    await press(btn("Type again", D));
    await line("echo go''on");
    ok("HT-end-lost-typed", await has(/^goon$/m) && !/forit/.test(await ev(text)), "…and what was typed after End isn't typed into it", await ev(text));
    // (typed and on its way when End was pressed, and the connection breaks before either is answered: it ran)
    const ran = join(home, "ran");
    link.ms = 250;
    await line(`echo x >> ${ran}`);
    await sleep(305);
    await more("End this shell");
    await sleep(60);
    cut();
    await sleep(600);
    const once = () => { try { return readFileSync(ran, "utf8"); } catch { return ""; } };
    ok("HT-end-sent", once() === "x\n" && await seen(`/What you typed last may have run\\./.test(${said}) && !/Not typed/.test(${said})`, 5000), "typed, on its way when End was pressed, and unanswered: it says that it may have run, as it did", [once(), await ev(said)]);
    link.ms = 60; link.down = false;
    ok("HT-end-sent-back", await seen(`/^The shell wasn't ended: it's still running\\. What you typed last may have run\\./.test(${said})`, 25000), "…and so when it's back", await ev(said));
    await press(btn("Type again", D));
    await line("echo af''ter");
    ok("HT-end-sent-once", await has(/^after$/m) && once() === "x\n", "…and it isn't typed a second time", once());
    // (…and another browser starts the next meanwhile)
    link.ms = 600;
    await more("End this shell");
    await sleep(75);
    cut();
    H.terms.endOne({ key: "" }, "main");
    await H.terms.open(other, "main", { cols: 100, rows: 30 });
    link.ms = 60; await sleep(300); link.down = false;
    ok("HT-end-lost-other", await seen(`${said} === "The shell you pressed End on has ended: this is another one."`, 25000) && !main().over, "End pressed, the connection breaks, and another shell is there when it's back: it says so", await ev(said));
    H.terms.close(other, "main");

    // (a folder's shell, started on the host, its answer not here yet: End, and the connection breaks. Open again finds that one)
    const folder = () => [...H.terms.terms.values()].filter((t) => t.kind === "folder" && !t.over).map((t) => t.run);
    link.ms = 600;
    await terminalHere();
    for (let i = 0; i < 200 && !folder().length; i++) await sleep(25);
    const its = folder();
    await more("End this shell");
    cut();
    const broke = await seen(`/^The connection broke before the shell was ended/.test(${said})`, 5000);
    link.ms = 60; link.down = false;
    await press(btn("Open again", D));
    ok("HT-end-cut-folder", broke && its.length === 1 && await has(/\$\s*$/, 25000) && folder().join() === its.join() && [...H.terms.terms.values()].find((t) => t.run === its[0])?.subs.size === 1, "End on a folder's shell, and the connection breaks before it's here: Open again shows that one, and starts no other", { broke, its, now: folder(), said: await ev(said) });
    await more("End this shell");
    await seen(`/^(Ended|The shell ended)/.test(${said})`);
    await more("Close this one");
    await until(`${D}.querySelectorAll('.ht-tab').length === 1`);

    // (a program asks where the cursor is while its only page is disconnected, and waits a few seconds)
    await line(`(sleep 0.8; stty raw -echo; printf '\\033[6n'; timeout --foreground 5 dd bs=1 count=6 of=${join(home, "ans")} 2>/dev/null; stty sane; echo answ''ered)`);
    await sleep(300);
    cut();
    await sleep(1500);
    link.down = false;
    ok("HT-asked", await has(/^\s*answered/m, 20000) && /^\x1b\[\d+;\d*R?/.test(readFileSync(join(home, "ans"), "latin1")), "asked with no page connected: answered when it's back", [await ev(text), readFileSync(join(home, "ans"), "latin1")]);
    await stop();
    // (…and something else came first, too long ago to be answered)
    await line(`(sleep 0.8; stty raw -echo; printf 'old'; sleep 5.5; printf '\\033[6n'; timeout --foreground 5 dd bs=1 count=6 of=${join(home, "ans2")} 2>/dev/null; stty sane; echo again''answered)`);
    await sleep(300);
    cut();
    await sleep(6800);
    link.down = false;
    ok("HT-asked-late", await has(/againanswered/m, 20000) && /^\x1b\[\d+;\d*R?/.test(readFileSync(join(home, "ans2"), "latin1")), "asked just now, after older output that comes with it: answered", [await ev(text), readFileSync(join(home, "ans2"), "latin1")]);
    await stop();

    // (the connection breaks before the first of the output; more than is kept comes meanwhile)
    H.terms.endOne({ key: "" }, "main");
    await until(`!!${btn("New shell", D)}`, 10000);
    const pump = H.terms.pump;
    H.terms.pump = () => {};
    await press(btn("New shell", D));
    for (let i = 0; i < 100 && !main(); i++) await sleep(20);
    await until(`${said} === ""`, 5000);
    await sleep(500);
    cut();
    await sleep(300);
    await H.terms.open(other, "main", { cols: 100, rows: 30 });
    H.terms.pump = pump;
    H.terms.input(other, "main", Buffer.from("head -c 1114112 /dev/zero | tr '\\0' x; echo; echo fl''ood\n"));
    for (let i = 0; i < 200 && main().total < 1114112; i++) await sleep(50);
    await sleep(300);
    H.terms.close(other, "main");
    link.down = false;
    ok("HT-skipped", await has(/^flood$/m, 25000) && await seen(`${said} === "Some output was skipped."`, 5000), "more output than is kept, before this page had any of it: it says that some was skipped", [await ev(said), main()?.total]);
    await line("echo se''en");
    ok("HT-skipped-seen", await has(/^seen$/m) && await seen(`${said} === ""`, 3000), "…until the person types", await ev(said));
  }

  // ---- it ended while hidden: one press shows a new one
  await line("sleep 0.4; exit");
  await press(`${D}.querySelector('.ht-hide')`);
  for (let i = 0; i < 100 && H.terms.list({ key: "" }).length; i++) await sleep(50);
  await sleep(300);
  await press(`document.querySelector('.ht-open')`);
  ok("HT-hidden-end", await seen(`!${D}.hidden && ${D}.querySelectorAll('.ht-tab').length === 1`, 5000) && await has(/^\$/m) && await ev(`document.activeElement === ${D}.querySelector('.ht-body:not([hidden]) textarea')`), "the shell ended while hidden: one press shows a new one, with the keyboard", await ev(`${D}.innerText`));

  // ---- the host is started again (an update): its shells end with it, and each is there anew by itself, in its folder
  {
    const anew = "Sagebrush restarted: this is a new shell.", kinds = () => H.terms.list({ key: "" }).map((t) => t.kind).sort().join();
    const again = () => { H = startHost(opts("lab box", ".host-a")); };
    const tab = (i) => press(`${D}.querySelectorAll('.ht-tab')[${i}]`);
    await until(`!!${row}`, 15000);
    await ev(`(${row}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 100, clientY: 300 })), true)`);
    await until(`!!${here1}`, 5000);
    await press(`(${here1}.closest('button') ?? ${here1})`);
    await seen(`${D}.querySelectorAll('.ht-tab').length === 2`);
    await has(/\$\s*$/);
    await line("cd sub; echo be''fore");
    await has(/^before$/m);
    H.stop();
    ok("HT-restarting", await seen(`${said} === "restarting…" && !${btn("New shell", D)}`, 5000), "the host stops for an update: it says it's restarting, and asks for nothing", await ev(said));
    await sleep(1200);
    again();
    ok("HT-anew", await seen(`${said} === ${JSON.stringify(anew)}`, 25000) && await has(/^\$\s*$/) && kinds() === "folder,shell", "the host is back: a new shell each by itself, and it says so", [await ev(said), await ev(text), kinds()]);
    cut();
    await until(`/reconnecting/.test(${said})`);
    link.down = false;
    ok("HT-anew-still", await seen(`${said} === ${JSON.stringify(anew)}`, 10000), "the notice stays across a reconnect until the person types", await ev(said));
    await line("pwd");
    ok("HT-anew-folder", await has(/^\/.*\/proj$/m) && await seen(`${said} === ""`, 3000), "…in the folder it was opened for; the words go as the person types", [await ev(text), await ev(said)]);
    await tab(0);
    await line("echo ma''in");
    ok("HT-anew-shell", await has(/^main$/m) && !/before/.test(await ev(text)), "…and the host's shell too", await ev(text));
    // (this page hears nothing of it: a laptop that slept)
    cut();
    await seen(`/reconnecting/.test(${said})`);
    await line("rm -rf important");
    H.stop();
    again();
    link.down = false;
    ok("HT-anew-away", await seen(`${said}.includes("this is another shell than it was for")`, 25000) && await has(/^\$\s*$/), "started again while this page was away: a new shell by itself, and what was typed for the old one isn't typed into it", [await ev(said), await ev(text)]);
    // (a narrow terminal in a wide window, and on a phone: the whole notice, and room for the shell)
    for (const [where, width, panel] of [["wide window, narrow terminal", 1600, 420], ["phone", 390, 0], ["small phone", 320, 0]]) {
      await send("Emulation.setDeviceMetricsOverride", { width, height: panel ? 900 : 568, deviceScaleFactor: 1, mobile: !panel });
      const was = panel && await ev(`(() => { const s = ${D}.style, w = s.width; s.width = "${panel}px"; return w; })()`);
      const fits = () => ev(`(() => { const d = ${D}, s = d.querySelector(".ht-say"), r = s.getBoundingClientRect(); return { words: s.textContent, wide: d.offsetWidth, cut: [s.scrollWidth - s.clientWidth, s.scrollHeight - s.clientHeight], inside: r.width > 0 && r.left >= 0 && r.right <= innerWidth, stage: d.querySelector(".ht-stage").clientHeight }; })()`);
      let f; for (let i = 0; i < 30; i++) { f = await fits(); if (/another shell/.test(f.words) && f.wide <= Math.min(width, 640) && f.inside && f.cut.every((x) => x <= 0) && f.stage > 100) break; f.no = true; await sleep(100); }
      ok(`HT-notice-${width}`, !f.no, `${where}: the whole notice is there to read, above the shell`, f);
      if (panel) await ev(`(${D}.style.width = ${JSON.stringify(was)}, true)`);
    }
    await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await press(btn("Type again", D));
    await line("echo on''wards");
    ok("HT-anew-on", await has(/^onwards$/m) && !/important/.test(await ev(text)) && kinds() === "folder,shell", "…typing goes on", [await ev(text), kinds()]);
    // (another window opens the new one first, and closes: this page joins that one, and says that it's new)
    for (const [id, stop, words] of [["HT-anew-joined", () => { H.stop(); again(); }, anew], ["HT-other-joined", () => H.terms.endOne({ key: "" }, "main"), "The shell ended: this is another one."]]) {
      await line("cd proj; echo th''ere");
      await has(/^there$/m);
      cut();
      await seen(`/reconnecting/.test(${said})`);
      stop();
      const other = { id: "other", key: Buffer.alloc(32, 7).toString("base64url"), notify: () => true, onClose: () => {} };
      for (let i = 0; i < 100 && H.terms.list({ key: "" }).some((t) => t.kind === "shell"); i++) await sleep(20);
      await H.terms.open(other, "main", { cols: 100, rows: 30 });
      link.down = false;
      const told = await seen(`${said}.includes(${JSON.stringify(words)})`, 25000);
      ok(id + "-two", told && await seen(`${said}.includes(${JSON.stringify(words)}) && ${said}.includes("Open in 2 windows")`, 3000), "the notice also says another window has it open", await ev(said));
      H.terms.close(other, "main");
      await sleep(400);
      const still = await ev(said);
      await line("echo ne''xt");
      ok(id, told && still === words && await has(/^next$/m) && await seen(`${said} === ""`, 3000), "…and one that another window opened first: this page says that it's new, until the person types", [told, still, await ev(said), await ev(text)]);
    }
    // (one that ended by itself, the host running: it's said, as before)
    cut();
    await seen(`/reconnecting/.test(${said})`);
    H.terms.endOne({ key: "" }, "main");
    link.down = false;
    ok("HT-ended-stays", await seen(`/ended while this page was away/.test(${said}) && !!${btn("New shell", D)}`, 25000), "…and a shell that ended by itself, the host running on, still says so and waits", await ev(said));
    await press(btn("New shell", D));
    await has(/^\$/m);
    await tab(1);
    // End during automatic reopening, before the folder is known or while the open is on its way.
    for (const method of ["fs.home", "term.open"]) {
      const call = VerbTable.prototype.call;
      let release, held = false, attaching = false;
      const gate = new Promise((r) => { release = r; });
      VerbTable.prototype.call = async function (name, raw, ctx) {
        if (name === "term.attach" && raw.id !== "main") attaching = true;
        if (attaching && name === method && raw.id !== "main") { held = true; await gate; }
        return call.call(this, name, raw, ctx);
      };
      try {
        H.stop();
        await until(`${said} === "restarting…"`);
        again();
        for (let i = 0; !held && i < 500; i++) await sleep(40);
        await sleep(300); // the missing-shell answer has reached the page
        await more("End this shell");
        await sleep(500); // any End sent for the old run gets there before the reply
      } finally { VerbTable.prototype.call = call; release(); }
      const ended = await seen(`!!${btn("New shell", D)}`, 5000);
      await sleep(400);
      ok(method === "fs.home" ? "HT-end-home" : "HT-end-reopening", held && ended && kinds() === "shell", "End while restarting leaves no folder shell and offers a new one", [held, kinds(), await ev(said)]);
      if (!ended) { await more("End this shell"); await until(`!!${btn("New shell", D)}`); }
      if (method === "fs.home") { await press(btn("New shell", D)); await until(`/\\$/.test(${text}.trim())`); }
    }
    await more("Close this one");
    await until(`${D}.querySelectorAll('.ht-tab').length === 1`);
  }

  // ---- on a phone: its keys, and pasting (web/term/test-touch-paste.mjs has the field itself, in each browser)
  {
    const reopen = async () => {
      await ev(`(window.before = 1, true)`);
      await send("Page.reload");
      await until(`window.before === undefined && !!document.querySelector('.ht-open') && !document.querySelector('.ht-open').hidden`, 20000);
      await until(`${D} && !${D}.hidden && !!${D}.querySelector('.xterm-rows') || (document.querySelector('.ht-open').click(), false)`, 15000);
      await has(/\$\s*$/);
    };
    ok("HT-mouse", await ev(`!${D}.querySelector('.ht-keys, .term-paste')`), "with a mouse there are no such keys, and no Paste");
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 664, deviceScaleFactor: 1, mobile: true });
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await reopen();
    const K = `${D}.querySelector('.ht-body:not([hidden]) + .ht-keys')`, F = `${D}.querySelector('.term-paste textarea')`;
    const tap = async (sel) => { const [x, y] = await ev(`(() => { const e = ${sel}; e.scrollIntoView({ block: "nearest", inline: "nearest" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(150); };
    const paste = async (t) => { await tap(btn("Paste", K)); await ev(`(() => { const d = new DataTransfer(); d.setData("text/plain", ${JSON.stringify(t)}); ${F}.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); return true; })()`); };
    // (what the browser answers a page that asks for the clipboard; refused: the field)
    const clip = (t) => ev(`(Object.defineProperty(navigator, "clipboard", { value: { readText: async () => { const t = ${JSON.stringify(t)}; if (t === null) throw new DOMException("no", "NotAllowedError"); return t; } }, configurable: true }), true)`);
    await clip("echo one''press-1\n");
    await tap(btn("Paste", K));
    ok("HT-press", await has(/echo one''press-1$/m) && !(await has(/^onepress-1/m, 400)) && await ev(`!${F}`), "one press: the clipboard's text is at the shell's prompt, not run, with no field", await ev(text));
    await tap(btn("Enter", K));
    ok("HT-press-run", await has(/^onepress-1$/m), "…and the row's Enter runs it", await ev(text));
    await clip("echo two''a\necho two''b\n");
    await tap(btn("Paste", K));
    ok("HT-press-lines", await ev(`${F}?.value === "echo two''a\\necho two''b"`) && !(await has(/two/, 400)), "several lines wait in the field, not run", await ev(text));
    await tap(btn("Send 2 lines", D));
    // (its first output may stand right behind the second line, which the terminal shows as it comes)
    ok("HT-press-sent", await has(/twoa$/m) && !(await has(/twob/, 400)), "…and go with Send, the last one not run", await ev(text));
    await tap(btn("Enter", K));
    await has(/^twob$/m);
    await clip(null);
    await tap(btn("Paste", K));
    const room = [];
    for (const [width, height] of [[390, 664], [360, 560], [664, 390]]) {
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
      await sleep(400);
      room.push(await ev(`(() => { const t = ${D}.querySelector('.ht-body:not([hidden])').getBoundingClientRect(), f = ${F}.getBoundingClientRect(), k = ${K}.getBoundingClientRect(); return { h: t.height, field: f.height, fits: f.bottom <= t.top && f.left >= 0 && [...document.querySelectorAll('.term-paste button')].every((b) => b.getBoundingClientRect().right <= innerWidth) && k.bottom <= innerHeight, size: parseFloat(getComputedStyle(${F}).fontSize) }; })()`));
      if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `host-${width}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
    }
    ok("HT-paste-room", room.every((r) => r.h >= 100 && r.field >= 44 && r.fits && r.size >= 16), "on a phone, upright and on its side: Paste's field above the terminal, which has room", room);
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 664, deviceScaleFactor: 1, mobile: true });
    await sleep(400);   // (as above: a tap goes by where its button is, once that size is drawn)
    await tap(btn("Cancel", D));
    ok("HT-paste-cancel", await until(`!${F}`, 3000), "Cancel: the field is gone");
    await paste("echo pas''ted-1\r\n");
    ok("HT-paste", await has(/echo pas''ted-1$/m) && !(await has(/^pasted-1/m, 400)) && await ev(`!${F}`), "what's pasted is at the shell's prompt, not run", await ev(text));
    await tap(btn("Enter", K));
    ok("HT-paste-run", await has(/^pasted-1$/m) && (await ev(text)).split("echo pas''ted-1").length === 2, "…once, and the row's Enter runs it", await ev(text));
    ok("HT-paste-kept", await ev(`!JSON.stringify([{ ...localStorage }, { ...sessionStorage }]).includes("ted-1") && !document.querySelector('#editor').textContent.includes("ted-1")`), "…and it's nowhere else on the page");
    // (the host not reached: what's in the field stays there, short or long, and goes once it's sent again to the same shell)
    const put = (t) => ev(`(${F}.value = ${t}, true)`), field = () => ev(`${F}?.value.length`);
    cut();
    await seen(`/reconnecting/.test(${said})`);
    await tap(btn("Paste", K));
    const kept2 = [];
    for (const t of [`"echo st''ays"`, `"x".repeat(65537)`]) { await put(t); await tap(btn("Send", D)); kept2.push(await field(), await ev(said)); }
    ok("HT-paste-away", kept2[0] === 12 && kept2[2] === 65537 && !kept2.some((x) => /Not typed|what you typed/.test(x)), "the host not reached: what Paste's field has stays in it with Send", kept2);
    await put(`"echo st''ays"`);
    link.down = false;
    const back = await seen(`${said} === ""`, 25000) && await field() === 12;
    await tap(btn("Send", D)); await tap(btn("Enter", K));
    ok("HT-paste-back", back && await has(/^stays$/m) && await ev(`!${F}`), "…and goes to that same shell with Send, once it's reached", [back, await ev(said), await ev(text)]);
    // (started again: another shell. What was in the field, or came from the clipboard, for the old one isn't for it)
    for (const [id, begin, end] of [["HT-paste-anew", async () => { await tap(btn("Paste", K)); await put(`"rm -rf important"`); await ev(`(window.field = ${F}, true)`); }, () => ev(`window.field.value === ""`)],
      ["HT-press-anew", async () => { await ev(`(navigator.clipboard.readText = () => new Promise((r) => { window.say = r; }), true)`); await tap(btn("Paste", K)); }, () => ev(`(window.say("rm -rf important"), true)`)]]) {
      await line("echo be''fore"); await has(/^before$/m);
      await begin();
      cut();
      await seen(`/reconnecting/.test(${said})`);
      H.stop(); H = startHost(opts("lab box", ".host-a"));
      link.down = false;
      const told = await seen(`${said}.includes("this is another shell than it was for")`, 25000), prompt = await has(/^\$\s*$/);
      const over = await end();
      await sleep(500);
      ok(id, told && prompt && over && await ev(`!${F}`) && !/important/.test(await ev(text)), "the shell replaced by another one: what Paste had for the old one doesn't reach it, and it says so", [told, prompt, over, await ev(said), await ev(text)]);
      await press(btn("Type again", D));
    }
    await clip(null);
    await tap(btn("Paste", K));
    await ev(`(window.field = ${F}, window.field.value = "secret", document.querySelector('.ht-hide').click(), true)`);
    ok("HT-paste-hidden", await ev(`!document.querySelector('.term-paste') && window.field.value === ""`), "the terminal hidden: the field is emptied and gone");
    await send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await ev(`(window.before = 1, true)`);
    await send("Page.reload");
    await until(`window.before === undefined && document.readyState === 'complete' && !!document.querySelector('#editor .mb')`, 20000);
  }

  // ---- a host without a terminal
  ok("HT-old-paired", await pairWith(OLD), "a second host is paired: an older one");
  await ev(`(document.querySelector('dialog[open]')?.close(), true)`);
  await until(`document.querySelector('.ht-open')?.title === "Terminal on old box" && !document.querySelector('.ht-open').hidden`, 15000);
  await press(`document.querySelector('.ht-open')`);
  ok("HT-old", await seen(`/older version/.test(${said}) && /sagebrush-host upgrade/.test(${said})`, 15000), "it says to update the host, and how", await ev(said));

  // ---- forgotten: its screen goes
  const records = await ev(`localStorage.getItem("sb-hosts-v1")`), forget = () => ev(`(localStorage.setItem("sb-hosts-v1", "[]"), window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-v1" })), true)`);
  await forget();
  ok("HT-forgotten", await seen(`${D}.hidden && !${D}.querySelector('.ht-body')`, 5000), "the hosts forgotten: their screens go from the page");
  // (…also one whose script still loads by then)
  await ev(`(localStorage.setItem("sb-hosts-v1", ${JSON.stringify(records)}), window.before = 1, true)`);
  await send("Page.reload");
  await until(`window.before === undefined && !!document.querySelector('.thost .tnew-host')`, 20000);
  await press(`document.querySelector('.thost .tnew-host')`);
  await until(`document.querySelector('.ht-open')?.hidden === false`, 10000);
  await hold();
  await press(`document.querySelector('.ht-open')`);
  await held();
  await forget();
  await letGo();
  await until(`performance.getEntriesByType('resource').some((e) => e.name.includes('sagebrush-remote-terminal.js') && e.responseEnd)`);
  await sleep(700);
  ok("HT-load-forgotten", !!paused && await ev(`${D}.hidden && !${D}.querySelector('.ht-body, .ht-tab')`), "…also one whose script still loads by then: nothing of it comes", [!!paused, await ev(`${D}.outerHTML.slice(0, 900)`)]);
  ok("HT-errors", exceptions.length === 0, "no error in the page", exceptions);
  code = fails ? 1 : 0;
} catch (e) {
  console.log(String(e?.stack ?? e));
  try { console.log("shown:", await globalThis.look?.()); } catch {}
  code = 1;
} finally {
  console.log(fails || code ? `host-term page: ${fails} of ${checks} FAILED${code && !fails ? " (stopped early)" : ""}` : `host-term page: all ${checks} passed`);
  way.stop(true); H.stop(); OLD.stop();
  chrome.kill(); server.kill();
  for (const d of [home, profile]) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  process.exit(code);
}
