// ci: web-browser/terminal.2 order=11
// The terminals' extra keys and their Paste (web/term/xterm-view.ts extraKeysRow) at an iPhone's size, tapped: every key
// arrives once; Paste reads the clipboard on that press alone; what it has arrives exactly once, runs nothing and is kept
// nowhere; where the browser refuses, a text field opens above the terminal, the same there; there is room for the terminal upright and on its side; a computer with a mouse has no such button.
// A paste into the field is the browser's own, from its clipboard; what the browser answers a page that asks is put here
// (each has its own way to ask the person), and in Chromium its own answer too.
//   CHROME=google-chrome node web/term/test-touch-paste.mjs
//   BROWSER=webkit|firefox PLAYWRIGHT=<playwright's dir> node web/term/test-touch-paste.mjs   (touch in WebKit, as on an iPhone)
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort } from "../test-port.mjs";

const here = dirname(fileURLToPath(import.meta.url)), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ENGINE = process.env.BROWSER ?? "chromium", dir = mkdtempSync(join(tmpdir(), "sb-touch-paste-"));
let checks = 0, fails = 0;
const ok = (c, what, got) => { checks++; if (!c) fails++; console.log(`${c ? "ok  " : "FAIL"} ${what}${c || got === undefined ? "" : "  " + JSON.stringify(got).slice(0, 500)}`); };

// (a terminal as the host's is made, over what it is given; `lines`: as the page's own Terminal, which edits them)
writeFileSync(join(dir, "page.ts"), `
import { attachXterm, ensureXtermCss, extraKeysRow, KEYS_CSS } from ${JSON.stringify(join(here, "..", "notebook", "remote-terminal-view.ts"))};
ensureXtermCss();
document.head.append(Object.assign(document.createElement("style"), { textContent: KEYS_CSS(".keys") }));
const w = window as any, lines = location.search === "?lines";
w.got = []; w.takes = true;
// (what the browser answers: refused, till a row says otherwise)
w.reads = 0; w.answer = () => Promise.reject(new DOMException("no", "NotAllowedError"));
if (location.search !== "?own") Object.defineProperty(navigator, "clipboard", { value: { readText: () => { w.reads++; return w.answer(); } }, configurable: true });
const body = document.getElementById("body")!;
w.term = attachXterm(body, { onTitle() {}, input: (d) => { w.got.push(d); w.term.write(String(d).replace(/\\r/g, "\\r\\n")); }, onResize() {} }).term;
w.row = extraKeysRow("keys", (d) => w.got.push(d), () => w.term.focus(), { above: body, lines, paste: (t) => { if (!w.takes) return false; if (lines) w.got.push(t); else w.term.paste(t); return true; } });
if (w.row) body.after(w.row);
w.term.focus();
w.ready = true;
`);
execFileSync("bun", ["build", join(dir, "page.ts"), "--target=browser", "--outfile", join(dir, "page.js")], { stdio: ["ignore", "ignore", "inherit"] });
const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>html, body { margin: 0; height: 100%; } #dock { position: fixed; inset: 0 0 90px; display: flex; flex-direction: column; } #body { flex: 1; min-height: 0; } #src { position: fixed; bottom: 0; }</style><div id="dock"><div id="body"></div></div><textarea id="src"></textarea><script type="module" src="/page.js"></script>`;
const server = createServer((q, r) => { const js = q.url === "/page.js"; r.writeHead(200, { "content-type": js ? "text/javascript" : "text/html" }); r.end(js ? readFileSync(join(dir, "page.js")) : html); });
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

/** a page of its own: go, ev, tap, press (with Control), size, shot */
let browser, open;
if (process.env.PLAYWRIGHT) {
  const require = createRequire(join(process.env.PLAYWRIGHT, "package.json"));
  let pw;
  try { pw = require("playwright-core"); } catch { pw = require("playwright"); }
  browser = await pw[ENGINE].launch(process.env.CHROME && ENGINE === "chromium" ? { executablePath: process.env.CHROME, args: ["--no-sandbox"] } : {});
  console.log(`(${ENGINE} ${browser.version()})`);
  open = async (touch) => {
    const c = await browser.newContext({ viewport: { width: 390, height: 664 }, hasTouch: touch, ...(ENGINE === "firefox" ? {} : { isMobile: touch }) }), p = await c.newPage();
    p.on("pageerror", (e) => ok(false, "no error in the page", String(e)));
    return {
      go: (u) => p.goto(u), ev: (x) => p.evaluate(x), size: (width, height) => p.setViewportSize({ width, height }), shot: (path) => p.screenshot({ path }),
      tap: (x, y) => (touch ? p.touchscreen.tap(x, y) : p.mouse.click(x, y)), press: (k, ctrl) => p.keyboard.press(ctrl ? `Control+${k}` : k), type: (t) => p.keyboard.insertText(t), close: () => c.close(), allow: () => c.grantPermissions(["clipboard-read"], { origin: url.slice(0, -1) }),
    };
  };
} else {
  const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${join(dir, "profile")}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  browser = { close: () => chrome.kill("SIGKILL") };
  const port = await devtoolsPort(join(dir, "profile"), undefined, { child: chrome });
  open = async (touch) => {
    const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json(), ws = new WebSocket(t.webSocketDebuggerUrl), waiting = new Map();
    await new Promise((r) => (ws.onopen = r));
    let n = 0;
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) (waiting.get(m.id)?.(m.result ?? m.error), waiting.delete(m.id)); else if (m.method === "Runtime.exceptionThrown") ok(false, "no error in the page", m.params.exceptionDetails.exception?.description); };
    const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
    const size = (width, height) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: touch });
    await send("Runtime.enable"); await send("Page.enable"); await size(390, 664);
    if (touch) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    const COMMANDS = { a: "selectAll", c: "copy", v: "paste" };
    return {
      go: (u) => send("Page.navigate", { url: u }), size,
      ev: async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; },
      shot: async (path) => writeFileSync(path, Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")),
      tap: async (x, y) => {
        if (touch) { await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); }
        else for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      },
      press: async (key, ctrl) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: { Enter: 13, Escape: 27 }[key] ?? key.toUpperCase().charCodeAt(0), modifiers: ctrl ? 2 : 0, ...(type === "keyDown" && ctrl ? { commands: [COMMANDS[key]] } : {}), ...(type === "keyDown" && key === "Enter" ? { text: "\r" } : {}) }); },
      type: (text) => send("Input.insertText", { text }), close: () => ws.close(), allow: () => send("Browser.grantPermissions", { permissions: ["clipboardReadWrite"], origin: url.slice(0, -1) }),
    };
  };
}

const F = "document.querySelector('.term-paste textarea')", TERM = "document.activeElement?.classList.contains('xterm-helper-textarea')";
const B = (words) => `[...document.querySelectorAll('button')].find((b) => b.textContent.startsWith(${JSON.stringify(words)}))`;
const until = async (p, x, ms = 5000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(40)) if (await p.ev(x).catch(() => false)) return true; return false; };
try {
  const start = async (touch, query = "") => { const p = await open(touch); await p.go(url + query); if (!(await until(p, "!!window.ready", 20000))) throw new Error("the page didn't start"); return p; };
  const tap = async (p, x) => { const [a, b] = await p.ev(`(() => { const e = ${x}; e.scrollIntoView({ block: "nearest", inline: "nearest" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); await p.tap(a, b); await sleep(120); };
  const got = (p) => p.ev("window.got.splice(0)");
  /** `text` on the browser's clipboard, by its own copy */
  const copy = async (p, text) => { await p.ev(`(() => { const s = document.getElementById("src"); s.value = ${JSON.stringify(text)}; s.focus(); s.select(); return true; })()`); await p.press("c", true); await sleep(60); };
  const pasteIn = async (p, text) => { await copy(p, text); await tap(p, B("Paste")); await until(p, `document.activeElement === ${F}`, 2000); await p.press("v", true); await sleep(150); };

  const p = await start(true);
  // ---- the keys
  const want = { Enter: "\r", Esc: "\x1b", Tab: "\t", "^C": "\x03", "←": "\x1b[D", "↑": "\x1b[A", "↓": "\x1b[B", "→": "\x1b[C" };
  const keys = {};
  for (const k of Object.keys(want)) { await tap(p, B(k)); await until(p, "window.got.length > 0", 2000); keys[k] = await got(p); }
  ok(JSON.stringify(keys) === JSON.stringify(Object.fromEntries(Object.entries(want).map(([k, v]) => [k, [v]]))), "each key, tapped, arrives once", keys);
  ok(await p.ev(TERM), "...and the terminal keeps the keyboard");
  // (WebKit on Linux clicks either way)
  const [down, mouse] = await p.ev(`(() => { const b = ${B("Esc")}, e = ["pointerdown", "mousedown"].map((t) => new MouseEvent(t, { bubbles: true, cancelable: true })); for (const x of e) b.dispatchEvent(x); return e.map((x) => x.defaultPrevented); })()`);
  ok(!down && mouse, "...held at mousedown, never at pointerdown, after which an iPhone gives a tap no click", { down, mouse });

  // ---- the field
  ok(await p.ev(`!${F} && window.reads === 0`), "no field, and the clipboard not asked for, until Paste is tapped");
  await tap(p, B("Paste"));
  const look = await p.ev(`(() => { const f = ${F}, r = f.getBoundingClientRect(), s = getComputedStyle(f); return { focus: document.activeElement === f, size: parseFloat(s.fontSize), h: r.height, end: r.bottom, top: document.getElementById("body").getBoundingClientRect().top }; })()`);
  ok(look.focus && look.size >= 16 && look.h >= 44 && look.end <= look.top, "the browser refuses the clipboard: Paste opens a text field above the terminal, 44 px high in 16 px letters, with the keyboard in it", look);
  for (const [w, h] of [[390, 664], [360, 560], [664, 390], [560, 360]]) {
    await p.size(w, h); await sleep(150);
    const r = await p.ev(`(() => { const t = document.getElementById("body").getBoundingClientRect(), b = [...document.querySelectorAll(".term-paste > *")].map((e) => e.getBoundingClientRect()); return { h: t.height, rows: window.term.rows, in: b.every((x) => x.left >= 0 && x.right <= innerWidth && x.width >= 44), wide: document.documentElement.scrollWidth <= innerWidth }; })()`);
    ok(r.h >= 120 && r.rows >= 6 && r.in && r.wide, `${w} by ${h}: the field and its buttons fit, and the terminal has room`, r);
    if (process.env.SHOTS) await p.shot(join(process.env.SHOTS, `${ENGINE}-${w}.png`));
  }
  await p.size(390, 664);
  await tap(p, B("Cancel"));
  ok(await p.ev(`!${F} && ${TERM}`) && !(await got(p)).length, "Cancel: the field gone, the keyboard the terminal's, nothing sent");

  // ---- one press
  const answers = (js) => p.ev(`(window.reads = 0, window.answer = ${js}, 1)`), says = (t) => answers(`() => Promise.resolve(${JSON.stringify(t)})`), refuses = () => answers(`() => Promise.reject(new DOMException("no", "NotAllowedError"))`);
  let g;
  const height = await p.ev("window.row.getBoundingClientRect().height");
  await says("one\x1b[201~#press\r\n"); await tap(p, B("Paste")); g = await got(p);
  ok(g.join("|") === "one[201~#press" && await p.ev(`!${F} && ${TERM} && window.reads === 1`), "one press: the clipboard's text goes, once, cleaned and not run, with no field", g);
  await tap(p, B("Esc")); await tap(p, B("Tab")); await got(p); await sleep(300);
  ok(await p.ev("window.reads === 1"), "...and the clipboard is asked for on that press alone");
  await says("echo one\necho two\n"); await tap(p, B("Paste")); g = await got(p);
  ok(!g.length && await p.ev(`${F}?.value === "echo one\\necho two" && !!${B("Send 2 lines")}`), "several lines: in the field, not run, with Send 2 lines", g);
  await tap(p, B("Send 2 lines")); g = await got(p);
  ok(g.join("|") === "echo one\recho two" && await p.ev(`!${F}`), "...and go as it's tapped", g);
  for (const [what, js] of [["has no text", `() => Promise.resolve("")`], ["has only a new line", `() => Promise.resolve("\\n")`], ["can't be asked", `() => { throw new TypeError("no clipboard"); }`]]) {
    await answers(js); await tap(p, B("Paste"));
    ok(await p.ev(`${F}?.value === "" && document.activeElement === ${F}`) && !(await got(p)).length, `a clipboard that ${what}: the empty field`);
    await tap(p, B("Cancel"));
  }
  await p.ev("window.takes = false, 1"); await says("later"); await tap(p, B("Paste"));
  ok(await p.ev(`${F}?.value === "later"`), "a terminal that can't take it now: it's in the field");
  await p.ev("window.takes = true, 1"); await tap(p, B("Cancel"));
  const slow = `() => new Promise((r) => { window.say = r; })`;
  await answers(slow); await tap(p, B("Paste"));
  ok(await p.ev(`!${F}`), "the browser still asking the person: nothing yet");
  await p.ev(`(window.row.closePaste(), window.say("gone"), 1)`); await sleep(100); g = await got(p);
  ok(!g.length && await p.ev(`!${F}`), "...and the terminal goes from sight meanwhile: what comes then is let go", g);
  await answers(slow); await tap(p, B("Paste")); await tap(p, B("Paste"));
  ok(await p.ev(`!!${F} && window.reads === 1`), "...or Paste is tapped again: the field");
  await p.ev(`(window.say("late"), 1)`); await sleep(100); g = await got(p);
  ok(!g.length && await p.ev(`${F}?.value === ""`), "...and what comes for the first tap is let go", g);
  await tap(p, B("Cancel"));
  // (as in a message box beside it: the browser's answer comes after the person went there)
  for (const [what, js] of [["an answer", `() => new Promise((r) => { window.say = () => r("too late"); })`], ["a refusal", `() => new Promise((_, no) => { window.say = () => no(new DOMException("no", "NotAllowedError")); })`]]) {
    await answers(js); await tap(p, B("Paste"));
    await p.ev(`(document.getElementById("src").focus(), window.say(), 1)`); await sleep(100); g = await got(p);
    ok(!g.length && await p.ev(`!${F} && document.activeElement.id === "src"`), `${what} that comes once the person writes elsewhere: nothing pasted, no field, and the keyboard stays there`, g);
    await p.ev("window.term.focus(), 1");
  }
  // (the editor they were in all along; and the terminal itself, by the keyboard or by the row's keys)
  const SRC = `document.getElementById("src")`;
  for (const [what, js] of [["an answer", `() => new Promise((r) => { window.say = () => r("too late"); })`], ["a refusal", `() => new Promise((_, no) => { window.say = () => no(new DOMException("no", "NotAllowedError")); })`]]) {
    await answers(js); await p.ev(`(${SRC}.value = "", ${SRC}.focus(), 1)`); await tap(p, B("Paste")); await p.type("note"); await p.ev("window.say(), 1"); await sleep(100); g = await got(p);
    ok(!g.length && await p.ev(`!${F} && document.activeElement === ${SRC} && ${SRC}.value === "note"`), `${what} that comes once the person wrote on where they were: nothing pasted, no field, and the keyboard stays there`, g);
    await p.ev(`(${SRC}.value = "", window.term.focus(), 1)`); await got(p);
    await tap(p, B("Paste")); await p.type("l"); await tap(p, B("Tab")); await p.ev("window.say(), 1"); await sleep(100); g = await got(p);
    ok(g.join("|") === "l|\t" && await p.ev(`!${F} && ${TERM}`), `...or on in the terminal: only what they typed`, g);
    await tap(p, B("Paste")); await tap(p, B("Esc")); await p.ev("window.say(), 1"); await sleep(100); g = await got(p);
    ok(g.join("|") === "\x1b" && await p.ev(`!${F} && ${TERM}`), `...or tapped another of the row's keys: only that`, g);
  }
  await answers(slow); await p.ev(`(${SRC}.focus(), 1)`); await tap(p, B("Paste")); await p.ev(`(window.term.focus(), window.say("to it"), 1)`); await sleep(100); g = await got(p);
  ok(g.join("|") === "to it", "...the terminal having taken the keyboard by itself: pasted as ever", g);
  await answers(slow); await tap(p, B("Paste")); await p.ev(`(document.activeElement.blur(), window.say("mine"), 1)`); await sleep(100); g = await got(p);
  ok(g.join("|") === "mine" && await p.ev(`!${F} && ${TERM}`), "...and once nothing has the keyboard: pasted as ever", g);
  await says("again"); await tap(p, B("Paste")); g = await got(p);
  ok(g.join("|") === "again", "...and the next press asks anew", g);
  ok(await p.ev("window.row.getBoundingClientRect().height") === height && height <= 48, "the row of keys is no higher than before", height);
  await refuses();

  // ---- pasting into the field
  await pasteIn(p, "code#one\r\n");
  g = await got(p);
  ok(g.join("|") === "code#one" && await p.ev(`!${F} && ${TERM}`), "a paste goes at once, exactly once, without the new line at its end", g);
  await p.press("Enter"); await sleep(80); g = await got(p);
  ok(g.join("|") === "\r", "...and is run by Enter", g);
  await pasteIn(p, "a\x1b[201~\x03b\tc\x7f\u009bd"); g = await got(p);
  ok(g.join("|") === "a[201~b\tcd", "control characters but the tab don't go", g);
  await pasteIn(p, "echo one\necho two\n\n"); g = await got(p);
  const held = await p.ev(`({ text: ${F}?.value, send: document.querySelectorAll(".term-paste button")[0]?.textContent })`);
  ok(!g.length && held.text?.startsWith("echo one\necho two") && held.send === "Send 2 lines", "several lines don't run: they wait in the field, and Send says how many", { g, held });
  await tap(p, B("Send")); g = await got(p);
  ok(g.join("|") === "echo one\recho two" && await p.ev(`!${F}`), "...and go with Send, the last one not run", g);
  await tap(p, B("Paste")); await p.type("typed"); await p.press("Enter"); await sleep(100); g = await got(p);
  ok(g.join("|") === "typed", "typed there, Enter sends it and doesn't run it", g);
  await p.ev("window.takes = false, 1"); await pasteIn(p, "later"); g = await got(p);
  ok(!g.length && await p.ev(`${F}.value === "later"`), "a terminal that can't take it: it stays in the field", g);
  await tap(p, B("Send"));
  ok(!(await got(p)).length && await p.ev(`${F}.value === "later" && document.activeElement === ${F}`), "...also with Send, the keyboard in it");
  await p.ev(`(window.field = ${F}, window.had = [window.row.closePaste(), window.row.closePaste()], 1)`);
  ok(await p.ev(`!${F} && window.field.value === "" && window.had.join() === "true,false"`), "the terminal ends: the field is emptied and gone, and the caller told that there was something in it", await p.ev("window.had"));
  await p.ev("window.takes = true, 1"); await tap(p, B("Paste"));
  ok(await p.ev(`${F}.value === ""`), "...and empty when it's opened again");
  ok(await p.ev(`!localStorage.length && !sessionStorage.length`), "nothing of it is stored");
  await p.close();

  const q = await start(true, "?lines");
  await pasteIn(q, "echo one\necho two\n"); g = await got(q);
  ok(g.join("|") === "echo one\necho two", "a terminal that edits several lines gets them at once, without the last new line", g);
  await q.ev(`(window.answer = () => Promise.resolve("echo 3\\necho 4"), 1)`); await tap(q, B("Paste")); g = await got(q);
  ok(g.join("|") === "echo 3\necho 4" && await q.ev(`!${F}`), "...with one press too", g);
  await q.close();

  if (ENGINE === "chromium") {
    const o = await start(true, "?own");
    await copy(o, "its own"); await o.allow(); await tap(o, B("Paste")); await sleep(300); g = await got(o);
    ok(g.join("|") === "its own" && await o.ev(`!${F}`), "Chromium's own clipboard, where the person allows it", g);
    await o.close();
  }

  const m = await start(false);
  ok(await m.ev(`!window.row && !${B("Paste")}`), "a computer with a mouse: no keys and no Paste");
  await m.close();
} catch (e) { ok(false, "it ran", String(e?.stack ?? e)); }
await browser.close(); server.close(); await sleep(200); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
console.log(`${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
