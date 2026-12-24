// ci: web-artifacts.2 order=41 runner=bun chrome
// A terminal on a paired host in the Agents page (page/host-term.ts), in headless Chromium against the assembled host
// (host/src/main.ts) with real shells, over a link that can be cut and is slow: the shell from a host's page and a host
// chat's header; hidden and shown, and across a reload, as it was left; typing while the link is down, in once and in
// order; what a program asked of the terminal isn't answered again; a shell in a folder from Files; its end, and a new
// one; a host without a terminal says to update it; a forgotten host's screen goes from the page.
//   bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-term.mjs
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";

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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostterm-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

const home = mkdtempSync(join(tmpdir(), "sb-agents-termhome-"));
mkdirSync(join(home, "proj", "sub"), { recursive: true });
Object.assign(process.env, { SHELL: "/bin/sh", PS1: "$ " });
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const opts = (name, dir) => ({ dir: join(home, dir), name, home, work: join(home, "work"), origins: [origin], site: origin, port: 0, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
const H = startHost(opts("lab box", ".host-a"));
// (a host from before it had terminals)
const register = VerbTable.prototype.register;
VerbTable.prototype.register = function (v) { if (!v.name.startsWith("term.")) register.call(this, v); };
const OLD = startHost(opts("old box", ".host-old"));
VerbTable.prototype.register = register;

// (the way to it: 60 ms each way, and cut and refused while `down`)
const link = { down: false, ms: 60, socks: new Set() };
const flush = (s) => { if (!s.up || !s.q?.length) return; const n = s.write(s.q); s.q = s.q.subarray(Math.max(0, n)); };
const later = (s, d) => { const b = Buffer.from(d); setTimeout(() => { s.q = Buffer.concat([s.q ?? Buffer.alloc(0), b]); flush(s); }, link.ms); };
const way = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: {
  open(c) { if (link.down) { c.end(); return; } link.socks.add(c); c.up = true; c.early = []; void Bun.connect({ hostname: "127.0.0.1", port: H.transport.loopbackPort, socket: { open(h) { h.up = true; h.peer = c; c.peer = h; for (const d of c.early) later(h, d); }, data(h, d) { later(c, d); }, drain: flush, close() { c.end(); } } }); },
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
  const said = `${D}?.querySelector('.ht-say')?.textContent ?? ""`;
  const press = (sel) => ev(`(${sel}.click(), true)`);
  const btn = (words, at = "document") => `[...${at}.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(words)} && b.offsetParent !== null)`;
  const key = async (k, code, n) => { for (const t of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type: t, key: k, code, windowsVirtualKeyCode: n, ...(t === "keyDown" && k === "Enter" ? { text: "\r" } : {}) }); };
  const ctrl = async (k, n) => { for (const t of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type: t, key: k, code: `Key${k.toUpperCase()}`, windowsVirtualKeyCode: n, modifiers: 2 }); };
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
  // (hidden again while the terminal's script still loads: it stays hidden, and nothing is opened)
  await send("Fetch.enable", { patterns: [{ urlPattern: "*sagebrush-remote-terminal.js*" }] });
  await press(`document.querySelector('.ht-open')`);
  await until(`/Loading/.test(${said})`, 5000);
  await press(`${D}.querySelector('.ht-hide')`);
  for (let i = 0; i < 100 && !paused; i++) await sleep(50);
  await send("Fetch.continueRequest", { requestId: paused });
  await send("Fetch.disable");
  await until(`performance.getEntriesByType('resource').some((e) => e.name.includes('sagebrush-remote-terminal.js'))`);
  await sleep(700);
  ok("HT-load-hidden", !!paused && await ev(`${D}.hidden && !${D}.querySelector('.ht-tab')`) && H.terms.list({ key: "" }).length === 0, "hidden while it loads: it stays hidden, and no shell is started");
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
  const bg = () => ev(`getComputedStyle(${D}).backgroundColor`), ink = () => ev(`getComputedStyle(${D}.querySelector('.ht-body:not([hidden]) .xterm-rows')).color`), dark = [await bg(), await ink()];
  await press(btn("Light", D)); await sleep(200);
  const light = [await bg(), await ink()], lum = (c) => c.match(/\d+/g).slice(0, 3).reduce((a, x) => a + +x, 0);
  ok("HT-look", lum(dark[0]) < 150 && lum(dark[1]) > 500 && lum(light[0]) > 650 && lum(light[1]) < 200, "dark, then light: each readable", { dark, light });
  await press(btn("Full screen", D)); await sleep(200);
  const p4 = await rect();
  await press(btn("Smaller", D)); await sleep(200);
  ok("HT-full", p4.w > 1570 && p4.h > 870 && near(await rect(), p3), "full screen, and back to its place", p4);
  ok("HT-keep", await ev(`!!localStorage.getItem('sb-host-term-place') && localStorage.getItem('sb-term-theme') === 'light'`), "its place, size and look are kept in this browser");
  await press(btn("Dark", D));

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
  await ctrl("c", 67);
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
  await press(`document.querySelector('.ht-open')`);
  ok("HT-reload", await has(/asked/, 15000) && H.terms.list({ key: "" }).length === was, "after a reload: the same shell, with what it showed", await ev(text).catch(() => "?"));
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
    ok("HT-size-used", size() !== "101x31" && size() !== mine, "typed in here, it has this page's size", size());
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
  await press(`document.querySelector('.ht-open')`);
  ok("HT-back-tab", await seen(`${D}?.querySelectorAll('.ht-tab').length === 2 && ${D}.querySelector('.ht-tab[aria-selected=true]').textContent === "Terminal on lab box"`, 15000), "after a reload a folder's shell is back beside the host's", await ev(`${D}?.innerText ?? ""`));
  await press(`[...${D}.querySelectorAll('.ht-tab')].find((x) => x.textContent === "proj")`);
  await line("echo st=$KEPT.");
  ok("HT-back-same", await has(/^st=present\./m), "…the same one", await ev(text));
  await reload();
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
  await reload();
  for (let i = 0; i < 100 && H.terms.list({ key: "" }).some((t) => t.kind === "folder"); i++) await sleep(50);
  await terminalHere();
  ok("HT-back-ended", await has(/^final=42/m, 15000) && await seen(`/The shell ended \\(7\\)/.test(${said})`), "a folder's shell that ended during a reload: Terminal here shows the last of its output, and how it ended", [await ev(text), await ev(said)]);
  await press(btn("New shell", D));
  ok("HT-back-new", await has(/^\$/m) && !/final/.test(await ev(text)) && (await ev(said)) === "", "…and New shell starts one there", await ev(text));
  await press(`document.querySelector('.ht-open')`);
  await until(`${D}.querySelectorAll('.ht-tab').length === 2`);
  await press(`[...${D}.querySelectorAll('.ht-tab')].find((x) => x.textContent === "proj")`);
  {
    await more("End this shell");
    ok("HT-end", await seen(`/^(Ended|The shell ended: ended by the person)/.test(${said})`) && H.terms.list({ key: "" }).length === 1, "End this shell ends it on the host, and only it", await ev(said));
  }
  await more("Close this one");
  ok("HT-left", await seen(`${D}.querySelectorAll('.ht-tab').length === 1`) && await has(/clean/), "closed, the shell is shown again");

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

  // ---- it ended while hidden: one press shows a new one
  await line("sleep 0.4; exit");
  await press(`${D}.querySelector('.ht-hide')`);
  for (let i = 0; i < 100 && H.terms.list({ key: "" }).length; i++) await sleep(50);
  await sleep(300);
  await press(`document.querySelector('.ht-open')`);
  ok("HT-hidden-end", await seen(`!${D}.hidden && ${D}.querySelectorAll('.ht-tab').length === 1`, 5000) && await has(/^\$/m) && await ev(`document.activeElement === ${D}.querySelector('.ht-body:not([hidden]) textarea')`), "the shell ended while hidden: one press shows a new one, with the keyboard", await ev(`${D}.innerText`));

  // ---- a host without a terminal
  ok("HT-old-paired", await pairWith(OLD), "a second host is paired: an older one");
  await ev(`(document.querySelector('dialog[open]')?.close(), true)`);
  await until(`document.querySelector('.ht-open')?.title === "Terminal on old box" && !document.querySelector('.ht-open').hidden`, 15000);
  await press(`document.querySelector('.ht-open')`);
  ok("HT-old", await seen(`/older version/.test(${said}) && /sagebrush-host upgrade/.test(${said})`, 15000), "it says to update the host, and how", await ev(said));

  // ---- forgotten: its screen goes
  await ev(`(localStorage.setItem("sb-hosts-v1", "[]"), window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-v1" })), true)`);
  ok("HT-forgotten", await seen(`${D}.hidden && !${D}.querySelector('.ht-body')`, 5000), "the hosts forgotten: their screens go from the page");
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
