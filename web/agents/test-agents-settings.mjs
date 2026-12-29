// ci: web-runner-sync.1 order=67 runner=bun chrome
// The Agents page's Settings (page/settings.ts), in headless Chromium: opened from the sidebar's foot by who isn't signed in,
// and from the account's menu by who is. Its first setting is how the page looks, light, dark or as the system is: the
// site's one setting (workspace/theme.ts), which counts at once, in the page and in every frame in it, and before the first
// paint of the next visit; the notebook page has the same. What a dark page shows can be read, and nothing in it is light
// but a document's own paper. The classic page stays light.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-settings.mjs
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-settings-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

const home = mkdtempSync(join(tmpdir(), "sb-agents-hosthome-")), at = (n) => join(home, "proj", n);
mkdirSync(join(home, "proj"), { recursive: true });
writeFileSync(at("one.tex"), "\\documentclass{article}\n\\begin{document}\nThe first.\n\\end{document}\n");
writeFileSync(at("a.py"), "# a comment\nimport os\nprint('x' * 3)\n");
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
const H = startHost({ ...hostOpts, port: 0 });


// what on a dark page isn't: words that can't be read on what's behind them, and light areas
const AUDIT = `((skip, min = 3, checkLight = false) => {
  const cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = (c) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = "#000"; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const lum = (c) => { const f = (x) => (x /= 255) <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const behind = (e) => { const l = []; for (; e; e = e.parentElement) { const s = getComputedStyle(e), c = rgba(s.backgroundColor); if (/gradient/.test(s.backgroundImage)) return null; if (c[3]) l.push(c); if (c[3] === 1) break; } return l.reverse().reduce((b, c) => over(c, b), [22, 25, 23, 1]); };
  const out = [], name = (e) => e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (typeof e.className === "string" && e.className ? "." + e.className.trim().split(/\\s+/).join(".") : "");
  for (const e of document.querySelectorAll("body, body *")) {
    if (e.closest("svg *, script, style, .katex-mathml") || skip && e.closest(skip) || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
    const s = getComputedStyle(e), bg = rgba(s.backgroundColor), b = behind(e);
    if (!b) continue;
    if (checkLight && bg[3] > .5 && lum(b) > .45 && !e.matches("button, label, #toast") && r.width * r.height > 900) out.push("light " + name(e) + " " + s.backgroundColor);
    const words = [...e.childNodes].some((t) => t.nodeType === 3 && t.data.trim()) || e.matches("button, input:not([type=checkbox], [type=radio]), textarea, select");
    if (words && rgba(s.color)[3]) { const c = over(rgba(s.color), b), k = (Math.max(lum(c), lum(b)) + .05) / (Math.min(lum(c), lum(b)) + .05); if (k < min && !e.matches(":disabled, :disabled *")) out.push("words " + name(e) + " " + s.color + " on " + b.slice(0, 3).map(Math.round) + " " + k.toFixed(1) + " " + e.textContent.trim().slice(0, 30)); }
  }
  return [...new Set(out)];
})`;

let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const waiting = new Map(), exceptions = [];
  let me = null, unavailable = false, held = null;
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    // (the account's endpoint answers `me`; anything else asked to be held is held)
    else if (m.method === "Fetch.requestPaused" && /share\/me/.test(m.params.request.url)) {
      const reply = () => send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: unavailable ? 503 : me ? 200 : 401, responseHeaders: [{ name: "content-type", value: "application/json" }], body: Buffer.from(JSON.stringify(me ?? {})).toString("base64") });
      if (held) held.push(reply); else void reply();
    }
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const seen = async (expr, ms = 10000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (await ev(expr).catch(() => false)) return true; return false; };
  const until = async (expr, ms = 20000) => { if (!(await seen(expr, ms))) throw new Error("timeout: " + expr); };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  const system = (value) => send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value }] });
  await system("light");
  const go = async (path) => { await send("Page.navigate", { url: origin + path }); await sleep(300); await until(`document.readyState === "complete" && !!document.querySelector("#editor .mb, #editor .me")`); await sleep(300); };
  const press = (q) => ev(`(() => { const e = document.querySelector(${JSON.stringify(q)}); e.focus(); e.click(); return true; })()`);
  const dark = (win = "window") => ev(`(() => { const w = ${win}, cv = w.document.createElement("canvas").getContext("2d"); cv.fillStyle = w.getComputedStyle(w.document.body).backgroundColor; const h = cv.fillStyle; return parseInt(h.slice(1, 3), 16) < 90; })()`);
  const choose = (name, v) => ev(`(document.querySelector('dialog[open] [aria-label="${name}"] input[value="${v}"]').click(), true)`);
  const shut = async () => { await ev(`(document.querySelector("dialog[open]")?.close(), true)`); await until(`!document.querySelector("dialog[open]")`); };
  const SET = `dialog.om-set-dlg[open]`;

  // ---- not signed in: its row at the sidebar's foot
  await go("/agents/?setup=1");
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await go("/agents/?ui=next&home");
  const foot = await ev(`(() => { const b = document.querySelector("#side-settings"), r = b?.getBoundingClientRect(), n = document.querySelector("nav.side").getBoundingClientRect(); return b && { shown: b.checkVisibility(), low: n.bottom - r.bottom < 80 && r.top > n.top + n.height / 2, text: b.innerText }; })()`);
  ok("ST-help", await ev(`(() => { const a = document.querySelector("#side-help"), b = document.querySelector("#side-settings"); return a?.checkVisibility() && a.textContent === "Help" && a.pathname === "/docs/" && a.target === "_blank" && a.getBoundingClientRect().left >= b.getBoundingClientRect().right; })()`), "Help beside Settings opens the docs in another tab");
  // (a phone or tablet on its side: Settings and Help are in the name's row. The list from its least width on)
  await send("Emulation.setTouchEmulationEnabled", { enabled: true }); await send("Emulation.setDeviceMetricsOverride", { width: 1100, height: 480, deviceScaleFactor: 1, mobile: true });
  const tops = [];
  for (const key of ["Home", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight"]) {
    await ev(`(() => { const s = document.querySelector("#sep-side"); s.dispatchEvent(new KeyboardEvent("keydown", { key: "${key}", bubbles: true, cancelable: true })); s.dispatchEvent(new KeyboardEvent("keyup", { key: "${key}", bubbles: true })); return true; })()`); await sleep(50);
    tops.push(await ev(`(() => { const r = (q) => { const e = document.querySelector(q); return e.checkVisibility() ? e.getBoundingClientRect() : null; }, b = r("#brand"), h = r("#side-help"), s = r("#side-settings"), at = [], hit = (x) => document.elementFromPoint(x, b.top + b.height / 2)?.closest("#brand") !== null;
      for (let x = b.left + 2; x < Math.min(b.right, s.left) - 1; x += 4) if (!hit(x)) at.push(Math.round(x));
      return { width: document.querySelector("nav.side").getBoundingClientRect().width, home: [b.left, b.right], help: h && [h.left, h.right], settings: s.left, over: at, row: s.top < 20 }; })()`));
  }
  ok("ST-low", tops[0].width === 200 && tops.at(-1).width > 272 && tops.every((t) => t.row && !t.over.length && (!t.help || (t.help[0] >= t.home[1] && t.help[1] <= t.settings))) && !!tops.at(-1).help, "on its side: the name opens Home over all its width, at every width of the list", tops);
  await ev(`(localStorage.removeItem("sagebrush-files-width"), true)`);
  await send("Emulation.setTouchEmulationEnabled", { enabled: false }); await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  await go("/agents/?ui=next&home");
  ok("ST-row", foot?.shown && foot.low && foot.text === "Settings", "not signed in: Settings, at the sidebar's foot", foot);
  await press("#side-settings"); await seen(`!!document.querySelector("${SET}")`, 5000);
  const set = await ev(`(() => { const d = document.querySelector("${SET}"); return { modal: d?.matches(":modal"), title: d?.querySelector("h2").textContent, first: d?.querySelector("section h3").textContent, of: [...(d?.querySelector("section").querySelectorAll("label") ?? [])].map((l) => l.textContent + (l.querySelector("input").checked ? "*" : "")).join() }; })()`);
  ok("ST-modal", set.modal && set.title === "Settings" && set.first === "Appearance" && set.of === "Light,Dark,System*", "a modal, Appearance first: light, dark, or as the system is, which it is till said otherwise", set);

  await send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
  await choose("Appearance", "light");
  const marked = await ev(`(() => {
    const d = document.querySelector("${SET}");
    d.querySelector(".om-set-x").focus();
    return [...d.querySelectorAll('[aria-label="Appearance"] label')].filter((l) => getComputedStyle(l).textDecorationLine.includes("underline")).map((l) => l.textContent);
  })()`);
  ok("ST-forced", marked.join() === "Light", "in forced colors only the chosen appearance is underlined even after focus moves to Close", marked);
  await system("light");
  await choose("Appearance", "system");

  // A storage write can fail even while reads still work.
  const full = (key) => ev(`(() => {
    const put = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k, v) { if (k === ${JSON.stringify(key)}) throw new DOMException("Full", "QuotaExceededError"); return put.call(this, k, v); };
    window.restoreStorage = () => { Storage.prototype.setItem = put; };
    return true;
  })()`);
  await full("sagebrush-theme");
  await choose("Appearance", "dark");
  ok("ST-full", (await dark()) && await ev(`document.querySelector('${SET} [aria-label="Appearance"] input:checked').value === "dark"`), "when storage is full the selected appearance still agrees with the page");
  await ev("window.restoreStorage()");
  await choose("Appearance", "light");
  await choose("Appearance", "system");

  // ---- at once, here and in the frames
  ok("ST-light", !(await dark()), "a light system: the page is light");
  await choose("Appearance", "dark");
  ok("ST-dark", (await dark()) && (await ev(`localStorage.getItem("sagebrush-theme") === "dark" && document.querySelector("${SET}") !== null`)), "Dark: the page is, at once, behind the dialog, and it's the site's setting");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  ok("ST-back", await seen(`!document.querySelector("dialog[open]") && document.activeElement?.id === "side-settings"`), "Escape closes it, the keyboard back on what opened it");
  await go(`/agents/?ui=next&speed=20#${H.transport.pairing().query}`);
  await until(`!!document.querySelector("dialog[open] .sb-yes")`);
  await press("dialog[open] .sb-yes");
  const row = (name) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => (r.dataset.path ?? "").split("/").pop() === ${JSON.stringify(name)})`;
  const open = async (name) => { await until(`!!${row(name)}`); await ev(`(${row(name)}.click(), true)`); };
  // A black line on a transparent background, as in a saved plot.
  const png = await ev(`(() => { const c = document.createElement("canvas"); c.width = c.height = 32; c.getContext("2d").fillRect(2, 15, 28, 2); return c.toDataURL().split(",")[1]; })()`);
  writeFileSync(at("line.png"), Buffer.from(png, "base64"));
  writeFileSync(at("line.md"), "![line](line.png)\n");
  writeFileSync(at("line.ipynb"), JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [
    { id: "line", cell_type: "code", metadata: {}, execution_count: 1, source: ["draw()"], outputs: [
      { output_type: "display_data", metadata: {}, data: { "image/png": png } },
    ] },
  ] }));
  await open("proj");
  for (const [file, selector] of [["line.png", ".host-img"], ["line.md", ".doc img"], ["line.ipynb", "figure.plot > img"]]) {
    await open(file);
    const img = `[...document.querySelectorAll('#artifacts ${selector}')].find(i => i.checkVisibility() && i.naturalWidth === 32)`;
    await until(`!!${img}`);
    const bg = await ev(`getComputedStyle(${img}).backgroundColor`);
    ok(`ST-paper-${file}`, await dark() && bg === "rgb(255, 255, 255)", `${file} on a dark page keeps the black line on white`, bg);
  }
  const unread = async (id, what) => { await sleep(400); const l = await ev(AUDIT + `("iframe", 3, true)`); ok(id, l.length === 0, `${what}: every word can be read, and nothing is light`, l); };
  await press("#artifacts .hnb-kstate");
  await until(`document.querySelector("#artifacts .hnb-kpop")?.checkVisibility()`);
  const panel = await ev(AUDIT + `("iframe", 4.5)`);
  ok("ST-read-kernel", panel.length === 0, "dark notebook beside chat, with the kernel panel open", panel);
  await press("#artifacts .hnb-kstate");
  await open("a.py");
  await until(`/a comment/.test(document.querySelector("#artifacts").innerText)`);
  await unread("ST-read-code", "a dark page with a chat and code");
  await open("one.tex");
  const frame = `[...document.querySelectorAll("#artifacts iframe.tex-frame")].find((f) => f.checkVisibility())?.contentWindow`;
  await until(`/The first/.test(${frame}?.document.querySelector(".tex-preview")?.textContent ?? "")`);
  const tex = () => ev(`(() => { const w = ${frame}, c = (q, p) => w.getComputedStyle(w.document.querySelector(q))[p].match(/\\d+/g).slice(0, 3).reduce((a, b) => a + +b, 0) / 3; return { bar: c(".tex-head", "backgroundColor"), source: c(".tex-left", "backgroundColor"), words: c(".tex-hl", "color"), paper: c(".page", "backgroundColor"), ink: c(".page", "color") }; })()`);
  const t1 = await tex();
  ok("ST-tex", t1.bar < 90 && t1.source < 90 && t1.words > 150 && t1.paper > 240 && t1.ink < 90, "LaTeX: its bar and source are dark, the document's page white, as it prints", t1);
  await press("#side-settings"); await seen(`!!document.querySelector("${SET}")`, 5000);
  await unread("ST-read-dialog", "Settings, dark");
  await choose("Appearance", "light");
  // (a frame hears of it a moment later)
  let t2; for (let i = 0; i < 20 && (t2 = await tex()).bar < 90; i++) await sleep(50);
  ok("ST-tex-now", !(await dark()) && t2.bar > 200 && t2.source > 200 && t2.words < 90, "Light: the page and the LaTeX editor in it, at once", t2);

  // ---- the terminal follows the page by default and can have its own colours
  const term = `document.querySelector("#host-term")`;
  await shut();
  await press(".top [aria-label*=erminal], .top [title*=erminal], .top [title*=hell]");
  await until(`${term}?.checkVisibility() && !!${term}.querySelector(".xterm")`);
  const light = () => ev(`${term}.classList.contains("light")`);
  const t0 = await light();
  await press("#side-settings"); await seen(`!!document.querySelector("${SET}")`, 5000);
  const follows = await ev(`document.querySelector('${SET} [aria-label="Terminal"] input:checked').value === "page"`);
  await choose("Terminal", "dark");
  const ownDark = !(await light());
  await choose("Terminal", "page");
  const t3 = await light();
  await choose("Appearance", "dark");
  ok("ST-term", t0 && follows && ownDark && t3 && !(await light()), "the terminal follows the page by default, can go dark on its own and can follow the page again", { t0, follows, ownDark, t3, light: await light() });

  await full("sb-term-theme");
  await choose("Terminal", "light");
  ok("ST-term-full", await light(), "when the terminal setting cannot be saved, the terminal still changes colour");
  await ev("window.restoreStorage()");
  await choose("Terminal", "page");

  // ---- voice: the same as the microphone's own question
  const voice = await ev(`(() => { const c = document.querySelector("${SET} .set-voice"); if (!c) return typeof webkitSpeechRecognition === "undefined"; c.click(); const on = localStorage.getItem("sb-dictation-on-v1"); c.click(); return on === "1" && localStorage.getItem("sb-dictation-on-v1") === null; })()`);
  ok("ST-voice", voice === true, "Voice: on and off, where the browser has it");

  // (a stand-in for the browser's speech service, from the next page on)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__listens = false; window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { window.__listens = true; } stop() { window.__listens = false; this.onend?.(); } abort() { this.stop(); } };` });

  // ---- the system's, and as it changes
  await choose("Appearance", "system");
  const s1 = await dark(); await system("dark"); await sleep(100); const s2 = await dark(); await system("light"); await sleep(100);
  ok("ST-system", !s1 && s2 && !(await dark()) && (await ev(`!document.documentElement.dataset.theme`)), "System: as the system is, also as it changes", [s1, s2]);
  await shut();

  // ---- chosen in another tab (a frame of the site's is one, to the browser)
  await ev(`(() => { const f = document.createElement("iframe"); f.id = "other"; f.src = "/tex-frame/"; document.body.append(f); return new Promise((r) => { f.onload = () => r(true); }); })()`);
  await ev(`(document.querySelector("#other").contentWindow.localStorage.setItem("sagebrush-theme", "dark"), true)`);
  ok("ST-other", await seen(`document.documentElement.dataset.theme === "dark"`, 3000) && (await dark()), "chosen in another tab: this one has it at once");

  await press("#side-settings"); await seen(`!!document.querySelector("${SET}")`, 5000);
  await ev(`(document.querySelector("#other").contentWindow.localStorage.setItem("sb-term-theme", "light"), true)`);
  ok("ST-term-other", await seen(`${term}.classList.contains("light") && document.querySelector('${SET} [aria-label="Terminal"] input:checked').value === "light"`, 2000), "a change in another tab reaches both the terminal and its open setting");
  await choose("Terminal", "dark");
  await choose("Terminal", "page");
  await shut();
  // ---- kept: dark from the first paint on, before the page's script is there; and in the notebook page
  await send("Network.enable");
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Network.setBypassServiceWorker", { bypass: true });
  await send("Fetch.enable", { patterns: [{ urlPattern: "*/agents/agents*.js*" }] });
  await send("Page.navigate", { url: `${origin}/agents/?ui=next&home` });
  await until(`!!document.querySelector("#side-settings")?.checkVisibility()`);
  ok("ST-first", (await ev(`document.body.classList.contains("first")`)) && (await dark()), "the next visit: dark from its first paint");
  const queued = await ev(`(document.querySelector("#side-settings").click(), window.__sbFirst?.asked?.id === "side-settings")`);
  await send("Fetch.disable");
  await until(`!document.body.classList.contains("first")`);
  ok("ST-first-click", queued && await seen(`!!document.querySelector("${SET}")`, 3000), "a press on Settings before the page script loads opens it once ready");
  await shut();
  await ev(`(localStorage.setItem("sagebrush-files-sidebar", "0"), true)`);
  await send("Page.navigate", { url: `${origin}/?new` });
  await until(`location.pathname === "/" && document.readyState === "complete"`);
  ok("ST-one", (await ev(`document.documentElement.dataset.theme === "dark"`)) && (await dark()), "the notebook page has the same setting");

  // Exercise the notebook's own styles for short-lived controls without starting a run or pairing a real agent.
  const css = ["agent-ui", "run-holder"].map((file) => readFileSync(join(here, "../workspace", file + ".ts"), "utf8").split("const CSS = `")[1].split("`")[0]);
  await ev(`(() => {
    const style = document.createElement("style");
    style.textContent = ${JSON.stringify(css.join("\n"))};
    const sample = document.createElement("div");
    sample.id = "controls";
    sample.innerHTML = '<div class="sbag-run">Running<button>Stop</button></div><div class="sbag-bar"><span class="made"><button class="cta">Open</button></span></div>' +
      '<div class="sbacct-dlg"><div class="sbacct-foot"><button class="sbacct-plain sbacct-danger">Delete</button></div></div>' +
      '<div class="sbnb"><div class="cell active edited"><button class="runb">Run</button></div><div class="interact"><span class="valid bad">Invalid</span><span class="valid ok">Valid</span></div></div>' +
      '<span class="badge st-works">Works</span><span class="badge st-partly">Partly</span><span class="badge st-not-yet">Not yet</span>';
    document.head.append(style); document.body.append(sample);
    return true;
  })()`);
  const issues = await ev(AUDIT + `("iframe", 4.5)`);
  ok("ST-read-notebook", !issues.length && await ev(`[...document.querySelectorAll("#controls button, #controls .badge, #controls .valid")].filter((b) => b.checkVisibility({ visibilityProperty: true })).length === 9`), "dark notebook text, Stop, Open, account actions and status badges have readable contrast", issues);
  await ev(`(document.querySelector("#controls").remove(), true)`);

  // Two choices before this page handles either event. The first must never be written back over the second.
  await ev(`(async () => {
    const f = document.createElement("iframe");
    f.src = "/tex-frame/";
    await new Promise((r) => { f.onload = r; document.body.append(f); });
    const key = "sagebrush-theme", store = f.contentWindow.localStorage;
    window.themeValues = [];
    function changed(e) {
      if (e.key !== key) return;
      themeValues.push(localStorage.getItem(key));
      if (themeValues.length === 2) { removeEventListener("storage", changed); f.remove(); }
    }
    addEventListener("storage", changed);
    store.setItem(key, "light");
    store.setItem(key, "dark");
    return true;
  })()`);
  await until("themeValues.length === 2");
  const kept = await ev("themeValues");
  ok("ST-newest", kept.join() === "dark,dark" && (await dark()), "the notebook page never writes an earlier choice back over the latest one", kept);

  // ---- signed in: in the account's menu, and only there
  me = { account_id: "a-1", name: "Ada", email: "ada@example.com", usage: 0, limits: null };
  await send("Fetch.enable", { patterns: [{ urlPattern: "*/api/share/me*" }] });
  await go("/agents/?ui=next&home");
  await until(`!!document.querySelector("#acctslot .sbacct-btn")`);
  const alone = await ev(`!document.querySelector("#side-settings").checkVisibility()`);
  await press("#acctslot .sbacct-btn");
  await unread("ST-read-home", "Home and the account's menu, dark");
  await ev(`([...document.querySelectorAll("#acctslot [role=menuitem]")].find((b) => b.textContent === "Settings…")?.click(), true)`);
  ok("ST-account", alone && (await seen(`!!document.querySelector("${SET}")`, 3000)), "signed in: Settings… in the account's menu, and no row of its own", alone);
  await shut();

  // The first paint remembers a sign-in. The sidebar must not grow a Settings row while the menu is on its way.
  held = [];
  const frameCheck = await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    requestAnimationFrame(function check() {
      if (document.querySelector("#side-settings")?.checkVisibility()) window.hadSettingsRow = true;
      if (!document.querySelector("#acctslot .sbacct-btn")) requestAnimationFrame(check);
    });
  ` });
  await go("/agents/?ui=next&home");
  const replies = held;
  held = null;
  await Promise.all(replies.map((reply) => reply()));
  await until(`!!document.querySelector("#acctslot .sbacct-btn")`);
  ok("ST-wait-account", replies.length > 0 && await ev(`!window.hadSettingsRow && document.querySelector("#side-settings").hidden`), "a remembered sign-in, the account slow to answer: no flash of a second Settings button");
  await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: frameCheck.identifier });

  unavailable = true;
  await go("/agents/?ui=next&home");
  const fallback = await ev(`!!localStorage.getItem("sagebrush-signed-in") && !document.querySelector("#acctslot .sbacct-btn") && document.querySelector("#side-settings").checkVisibility()`);
  if (fallback) await press("#side-settings");
  ok("ST-unavailable", fallback && await seen(`!!document.querySelector("${SET}")`, 3000), "after a successful sign-in, Settings still opens if the account lookup returns 503");
  unavailable = false;

  // ---- voice turned off while it listens
  await go("/agents/?ui=next&chat");
  await ev(`(localStorage.setItem("sb-dictation-on-v1", "1"), document.querySelector("#mic").click(), true)`);
  const heard = await seen("window.__listens", 3000);
  await ev(`(document.querySelector("#acctslot .sbacct-btn").click(), [...document.querySelectorAll("#acctslot [role=menuitem]")].find((b) => b.textContent === "Settings…").click(), true)`);
  await seen(`!!document.querySelector("${SET} .set-voice")`, 5000); await ev(`(document.querySelector("${SET} .set-voice").click(), true)`);
  ok("ST-voice-stops", heard && (await seen("!window.__listens", 3000)) && (await ev(`localStorage.getItem("sb-dictation-on-v1") === null`)), "Voice turned off while the microphone listens: it stops", heard);
  await shut();

  // ---- a phone's window
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 1, mobile: false });
  await press("#acctslot .sbacct-btn");
  await ev(`([...document.querySelectorAll("#acctslot [role=menuitem]")].find((b) => b.textContent === "Settings…")?.click(), true)`);
  await seen(`!!document.querySelector("${SET}")`, 5000);
  const phone = await ev(`(() => { const d = document.querySelector("${SET}"), r = d.getBoundingClientRect(); return { in: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, wide: d.scrollWidth <= d.clientWidth }; })()`);
  ok("ST-phone", phone.in && phone.wide, "in a phone's window: all of it in sight", phone);

  // ---- the classic page has one look
  await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  await system("dark");
  await go("/agents/?ui=classic");
  ok("ST-classic", !(await dark()) && (await ev(`!document.querySelector("#side-settings").checkVisibility() && getComputedStyle(document.documentElement).colorScheme === "light"`)), "the classic page stays light, on a dark system too");

  ok("ST-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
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
