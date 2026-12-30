// ci: web-browser/latex order=48 chrome
// Running a talk's code while presenting it (S2), in headless Chrome against the built site:
//   - a slider over a list shows the value, drawn and as it moves;
//   - an interact's controls have the size of the slide's text, presented too;
//   - a frame's title, a formula in it too, is one line as wide as its slide;
//   - S with no Run under way does nothing;
//   - while a Run is under way the count says so ("9 / 10 · running… (S stops)"), and S stops that Run;
//   - an item the Run didn't reach keeps its value from an earlier run, marked out of date, its title saying why
//     (the run was stopped; an item before it failed); a new item with no earlier value shows its chip;
//   - after a reload, the same (the results file);
//   - with no network, a Run says so within seconds, not after its minute to start.
//   - the presenter is fetched before Present is pressed; Present starts Sage's sandbox and runs none of the code; the network gone
//     then, the first Shift+Enter still runs it.
//   - in one page, a document of this browser and those of two hosts, opened one after the other, by Run and by Present:
//     each one's code goes to its own place.
//   bun web/build.ts && python3 web/serve.py 8765 &  CHROME=google-chrome node web/latex/test-latex-present-run.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort } from "../test-port.mjs";
import { KEPT } from "./engine/sagetex.mjs";

const site = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "sb-tex-pres-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", "--window-size=1200,800", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const fails = [];
let checks = 0;
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what); console.log((ok ? "ok   " : "FAIL ") + what + (ok || detail === undefined ? "" : " " + JSON.stringify(detail).slice(0, 400))); };

// the talk: a sleep whose length the test sets, a value and a slider over a list, and a value after them
const DOC = (secs, two = "\\sage{3+3}", more = "") => `\\documentclass{beamer}
\\usepackage{sagetex}
\\begin{document}
\\begin{frame}[fragile]{One}
\\begin{sagesilent}
import time
time.sleep(${secs})
\\end{sagesilent}
A: \\sage{1+1}
\\end{frame}
\\begin{frame}[fragile]{Two}
B: ${two}
\\begin{sagesilent}
@interact
def f(n=slider([10, 20, 30], default=20)):
    print('n =', n)
\\end{sagesilent}
\\end{frame}
\\begin{frame}{Three}
C: \\sage{2+2}${more}
\\end{frame}
\\end{document}
`;

let code = 1, ws;
try {
  const port = await devtoolsPort(profile);
  let targets;
  for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(100); } }
  ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0; const waiting = new Map(), errors = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description); };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 600)); return r.result?.value; };
  const until = async (expr, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } return false; };
  const key = async (k, code, vk, mods = 0) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, modifiers: mods }); };
  const shiftEnter = () => key("Enter", "Enter", 13, 8);
  const status = () => ev(`document.querySelector(".tex-status")?.textContent ?? ""`);
  const ran = (ms = 120000) => until(`/^Ran /.test(document.querySelector(".tex-status")?.textContent ?? "") && document.querySelector(".tex-run")?.textContent === "Run"`, ms);
  const count = () => ev(`document.querySelector(".tex-present .tp-count")?.textContent ?? null`);
  // (a slide of the preview by its frame's title, shown: "One", "Two", "Three"; a value as KaTeX's HTML shows it)
  const slide = (t) => `Array.from(document.querySelectorAll(".tex-preview .slide")).find((s) => s.offsetParent && s.querySelector(".slide-title")?.textContent.trim() === ${JSON.stringify(t)})`;
  const kept = (t) => ev(`(() => { const s = ${slide(t)}; return Array.from(s?.querySelectorAll(".sagestale") ?? []).map((x) => [(x.querySelector(".katex-html") ?? x).textContent.trim(), x.title]); })()`);
  // (an edit as typed: the page's own input event; then its render, which says its items are out of date)
  const setText = async (t) => { await ev(`(() => { const s = document.querySelector(".tex-src"); s.value = ${JSON.stringify(t)}; s.dispatchEvent(new Event("input")); return true; })()`); return until(`document.querySelector(".tex-src").value === ${JSON.stringify(t)} && /out of date/.test(document.querySelector(".tex-status")?.textContent ?? "")`, 15000); };

  await send("Page.enable");
  // a server of this test's own, ended while the talk is open: no network from then on
  const cutOff = async (path, before) => {
    const srv = spawn("python3", [join(dirname(fileURLToPath(import.meta.url)), "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "ignore"] });
    try {
      const at = `http://127.0.0.1:${await new Promise((r) => srv.stdout.once("data", (d) => r(Number(String(d).match(/\d+/)[0]))))}/`;
      await send("Page.navigate", { url: at });
      check(await until(`location.origin + "/" === ${JSON.stringify(at)} && !!window.sagebrush?.workspace`, 60000), "(the workspace at a server of its own)");
      const id = await ev(`window.sagebrush.workspace.create(${JSON.stringify(path)}, { content: new TextEncoder().encode(${JSON.stringify(DOC(0))}) }).then((e) => e.fid)`);
      await send("Page.navigate", { url: at + "?tex=" + encodeURIComponent(id) });
      check(await until(`!!document.querySelector(".tex-page .tex-run") && document.querySelectorAll(".tex-preview .slide").length >= 3`, 60000), "(the talk open there)");
      // (Run's own code is here before the network goes)
      await ev(`import("/sagebrush-latex-run.js").then(() => true)`);
      await before();
    } finally { srv.kill("SIGKILL"); await sleep(300); }
  };
  await send("Page.enable");
  // with no network, Run says so at once, not after its minute to start
  await cutOff("/no-network.tex", async () => {});
  const t0 = Date.now();
  await ev(`document.querySelector(".tex-run").click(), true`);
  const saidIt = await until(`/without a network connection/.test(document.querySelector(".tex-status")?.textContent ?? "")`, 15000);
  check(saidIt && Date.now() - t0 < 10000 && (await ev(`document.querySelector(".tex-run").textContent`)) === "Run", "no network: Run says so at once", [await status(), Date.now() - t0]);
  // Present pressed, then the network gone: the first Shift+Enter runs the code
  await cutOff("/cut-off.tex", async () => {
    await ev(`document.querySelector(".tex-present-btn").click(), true`);
    check(await until(`!!document.querySelector(".tex-present .tp-stage .slide") && !!document.querySelector('iframe[sandbox="allow-scripts"]')`, 15000), "(presenting there)");
    await sleep(8000);
  });
  await shiftEnter();
  check((await ran(60000)) && /^Ran 5 /.test(await status()), "the network gone after Present was pressed: the first Shift+Enter runs the code", [await status(), await ev(`[...document.querySelectorAll(".tex-preview .sagechip")].map((c) => c.textContent.slice(0, 200) + c.title.slice(-300))`)]);
  await key("2", "Digit2", 50); await key("Enter", "Enter", 13);
  const live = `document.querySelector(".tex-present .tp-stage .sageinteract")`;
  check(await until(`!!${live}?.querySelector("input[type=range]:not([disabled])")`, 10000), "its slider is live on the slide", await ev(`document.querySelector(".tex-present .tp-stage")?.textContent.slice(0, 200)`));
  await ev(`(() => { const i = ${live}.querySelector("input[type=range]"); i.value = "2"; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
  check(await until(`/n = 30/.test(${live}?.querySelector(".si-out")?.textContent ?? "")`, 15000), "moved without a network, its code runs", await ev(`${live}?.textContent`));
  errors.length = 0;

  await send("Page.navigate", { url: site });
  check(await until(`!!window.sagebrush?.workspace`, 60000), "(the workspace)");
  const fid = await ev(`window.sagebrush.workspace.create("/present-run.tex", { content: new TextEncoder().encode(${JSON.stringify(DOC(0))}) }).then((e) => e.fid)`);
  const openIt = async () => { await send("Page.navigate", { url: site + "?tex=" + encodeURIComponent(fid) }); return until(`!!document.querySelector(".tex-page .tex-run") && document.querySelectorAll(".tex-preview .slide").length >= 3`, 60000); };
  check(await openIt(), "(the talk open, three slides)");
  // (before any Run, presenting: a code item not run yet names Shift+Enter, the key that runs it here, never the Run
  //  button a slide doesn't have)
  const frames = () => ev(`document.querySelectorAll('iframe[sandbox="allow-scripts"]').length`), saved = () => ev(`window.sagebrush.workspace.stat("/present-run.tex.results.json").then((e) => !!e, () => false)`);
  check(await until(`performance.getEntriesByType("resource").some((r) => /sagebrush-latex-present\.js/.test(r.name))`, 15000) && (await frames()) === 0, "a talk opened: the presenter fetched before Present is pressed, no sandbox yet", await frames());
  await ev(`document.querySelector(".tex-present-btn").click(), true`);
  await until(`!!document.querySelector(".tex-present .tp-stage .slide")`, 15000);
  check(await until(`document.querySelectorAll('iframe[sandbox="allow-scripts"]').length === 1`, 15000), "Present starts the sandbox", await frames());
  await sleep(4000);
  check((await count()) === "1 / 3" && (await ev(`document.querySelector(".tex-run").textContent`)) === "Run" && !(await saved()), "Present by itself runs nothing: no Run under way, no results", [await count(), await status(), await saved()]);
  const hints = [];
  for (const d of ["1", "2", "3"]) {
    await key(d, "Digit" + d, 48 + Number(d)); await key("Enter", "Enter", 13); await sleep(200);
    hints.push(...(await ev(`[...document.querySelectorAll(".tex-present .tp-stage .sagechip.s-notrun")].map((c) => c.textContent)`)));
  }
  check(hints.length > 0 && hints.every((t) => /: not run yet \(press Shift\+Enter\)$/.test(t)), "presenting, before any Run: an item not run yet says to press Shift+Enter, not Run", hints);
  await key("Escape", "Escape", 27);
  check(await until(`!document.querySelector(".tex-present")`, 5000), "(presenting stopped)");
  await ev(`document.querySelector(".tex-run").click(), true`);
  check(await ran(), "(the first Run)", await status());

  // a slider over a list: the value shown, drawn and as it moves (the preview's live widget)
  check(await until(`${slide("Two")}?.querySelector(".sageinteract .si-v")?.textContent === "20"`, 20000), "a slider over a list shows its value, not its position", await ev(`${slide("Two")}?.querySelector(".si-v")?.textContent ?? null`));
  await ev(`(() => { const i = ${slide("Two")}.querySelector(".sageinteract input[type=range]"); i.value = "2"; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
  check(await until(`${slide("Two")}.querySelector(".si-v")?.textContent === "30" && /n = 30/.test(${slide("Two")}.querySelector(".si-out")?.textContent ?? "")`, 20000), "moved, it shows the new value, and its code ran with it", await ev(`[${slide("Two")}.querySelector(".si-v")?.textContent, ${slide("Two")}.querySelector(".si-out")?.textContent]`));

  // the controls beside their words: the same type size, in the preview and on the slide presented, whatever its width
  const sizes = (root) => ev(`(() => { const at = ${root}?.querySelector(".sageinteract .si-controls"); if (!at) return null; const extra = document.createElement("div"); extra.innerHTML = '<input type="text"><select><option>a</option></select><button>b</button>'; at.append(extra); const px = (e) => parseFloat(getComputedStyle(e).fontSize), r = [px(at), ...[...extra.children].map(px)]; const w = at.querySelector("input[type=range]").getBoundingClientRect().width / r[0]; extra.remove(); return [...r, Math.round(w)]; })()`);
  const same = (r) => !!r && r.slice(1, 4).every((x) => Math.abs(x - r[0]) < 0.1) && r[4] === 9;
  const small = await sizes(slide("Two"));
  await ev(`document.querySelector(".tex-present-btn").click(), true`);
  await until(`!!document.querySelector(".tex-present .tp-stage .slide")`, 15000);
  await key("2", "Digit2", 50); await key("Enter", "Enter", 13);
  await until(`!!document.querySelector(".tex-present .tp-stage .sageinteract")`, 5000);
  const big = await sizes(`document.querySelector(".tex-present .tp-stage")`);
  check(same(small) && same(big) && big[0] > small[0] * 1.2, "an interact's controls have the size of the slide's text, in the preview and presented", { small, big });
  await key("Escape", "Escape", 27);
  await until(`!document.querySelector(".tex-present")`, 5000);

  // a title's words and formula, on a wide slide: one line from the slide's left, the page's own header rules not in it; and
  // in Metropolis, whose bar is higher than its line, that line in the bar's middle
  for (const theme of ["", "metropolis"]) {
    const wide = DOC(0).replace("\\end{document}", "\\begin{frame}{A title with $x^2+1$ in it}\nD\n\\end{frame}\n\\end{document}").replace("\\begin{document}", (theme && `\\usetheme{${theme}}\n`) + "\\begin{document}");
    await ev(`(() => { const s = document.querySelector(".tex-src"); s.value = ${JSON.stringify(wide)}; s.dispatchEvent(new Event("input")); return true; })()`);
    check(await until(`document.querySelectorAll(".tex-preview .slide").length === 4 && document.querySelectorAll(".tex-preview .slide.th-metro").length === ${theme ? 4 : 0}`, 15000), `(a frame added${theme && ", in " + theme})`);
    await send("Emulation.setDeviceMetricsOverride", { width: 2560, height: 1440, deviceScaleFactor: 1, mobile: false });
    await ev(`document.querySelector(".tex-present-btn").click(), true`);
    await until(`!!document.querySelector(".tex-present .tp-stage .slide")`, 15000);
    await key("4", "Digit4", 52); await key("Enter", "Enter", 13); await sleep(300);
    const title = await ev(`(() => { const t = document.querySelector(".tex-present .tp-stage .slide-title"); if (!t) return null; const s = t.parentElement.getBoundingClientRect(), b = t.getBoundingClientRect(), em = parseFloat(getComputedStyle(t).fontSize); const at = [...t.childNodes].filter((n) => n.nodeType === 3 && n.data.trim()).map((n) => { const q = document.createRange(); q.selectNode(n); return q.getBoundingClientRect(); }); return { count: document.querySelector(".tex-present .tp-count")?.textContent, words: at.length, formula: t.children.length, slide: Math.round(s.width), title: Math.round(b.width), lines: new Set(at.map((r) => Math.round(r.top))).size, high: b.height / em, off: at.length ? ((at[0].top + at[0].bottom) / 2 - (b.top + b.bottom) / 2) / em : null }; })()`);
    check(!!title && title.count.startsWith("4 / 4") && title.words === 2 && title.formula === 1 && Math.abs(title.slide - title.title) <= 4 && title.lines === 1 && title.high < 2.6 && (!theme || Math.abs(title.off) < 0.2), `a title with a formula, presented wide${theme && " in " + theme}: one line, as wide as its slide`, title);
    await key("Escape", "Escape", 27);
    await until(`!document.querySelector(".tex-present")`, 5000);
    await send("Emulation.clearDeviceMetricsOverride");
  }

  // run in the editor first, then presented: an interact still has the names the document's code gave it
  // (on a page of its own: no sandbox there yet, none made ready by an earlier Present)
  check((await openIt()) && (await frames()) === 0, "(the talk opened again, no sandbox yet)", await frames());
  await ev(`(() => { const s = document.querySelector(".tex-src"); s.value = s.value.replace("@interact", "talk_scale = 7\\n@interact").replace("print('n =', n)", "print('n =', talk_scale*n)"); s.dispatchEvent(new Event("input")); return true; })()`);
  await until(`/out of date/.test(document.querySelector(".tex-status")?.textContent ?? "")`, 15000);
  await ev(`document.querySelector(".tex-run").click(), true`);
  check((await ran()) && (await until(`/n = 140/.test(${slide("Two")}?.querySelector(".si-out")?.textContent ?? "")`, 10000)), "(a Run whose interact uses a name of the document's)", await status());
  await ev(`document.querySelector(".tex-present-btn").click(), true`);
  await until(`!!document.querySelector(".tex-present .tp-stage .slide")`, 15000);
  await key("2", "Digit2", 50); await key("Enter", "Enter", 13); await sleep(3000);
  const shown = `document.querySelector(".tex-present .tp-stage .sageinteract")`;
  await ev(`(() => { const i = ${shown}.querySelector("input[type=range]"); i.value = "2"; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
  check(await until(`/n = 210/.test(${shown}?.querySelector(".si-out")?.textContent ?? "")`, 15000), "Present after a Run leaves the session as it is: the slider moved, its code runs with that name", await ev(`${shown}?.textContent`));
  await key("Escape", "Escape", 27);
  await until(`!document.querySelector(".tex-present")`, 5000);

  // presenting: S with no Run does nothing; Shift+Enter runs, the count says so, and S stops it
  check((await setText(DOC(30))), "(the sleep made long)");
  await ev(`document.querySelector(".tex-present-btn").click(), true`);
  check(await until(`!!document.querySelector(".tex-present .tp-stage .slide")`, 15000), "(presenting)");
  await key("3", "Digit3", 51); await key("Enter", "Enter", 13);
  check(await until(`document.querySelector(".tex-present .tp-count")?.textContent === "3 / 3"`, 5000), "(at the last slide)", await count());
  await key("s", "KeyS", 83);
  await sleep(300);
  check((await count()) === "3 / 3" && (await ev(`!!document.querySelector(".tex-present")`)) && (await ev(`document.querySelector(".tex-run").textContent`)) === "Run", "S with no Run under way does nothing", await count());
  await shiftEnter();
  check(await until(`document.querySelector(".tex-present .tp-count")?.textContent === "3 / 3 · running… (S stops)"`, 15000), "while a Run is under way, the count says so", await count());
  // (S once its code runs, in the 30 s sleep: an S while it still waits for the session stops it before anything runs,
  //  and then nothing is written, the page's "Stopped before it ran")
  check(await until(`document.querySelector(".tex-run")?.textContent === "Running…"`, 30000), "(the Run's code started)");
  await sleep(1000);
  await key("s", "KeyS", 83);
  check(await until(`document.querySelector(".tex-run")?.textContent === "Run"`, 20000) && /^Ran /.test(await status()), "S stops the Run (what ran before it is written)", await status());
  check(await until(`document.querySelector(".tex-present .tp-count")?.textContent === "3 / 3"`, 5000) && (await ev(`!!document.querySelector(".tex-present")`)), "the Run stopped: the count as before, still presenting", await count());
  const stopped = await kept("Three");
  check(JSON.stringify(stopped) === JSON.stringify([["4", KEPT.stopped]]), "stopped: the value not reached kept, marked out of date, saying the run was stopped", stopped);
  check(await ev(`(() => { const s = document.querySelector(".tex-present .tp-stage .slide"); return !!s && /C:/.test(s.textContent) && !!s.querySelector(".sagestale") && !s.querySelector(".sagechip"); })()`), "on the slide presented too, no chip", await ev(`document.querySelector(".tex-present .tp-stage .slide")?.innerHTML.slice(0, 300) ?? null`));
  await key("Escape", "Escape", 27);

  // a failed item: it shows its error; the one after it keeps its value, saying why; a new item has no value to keep
  check(await setText(DOC(0, "\\sage{undefined_name}", " D: \\sage{7+7}")), "(an item made to fail, one added after)");
  await ev(`document.querySelector(".tex-run").click(), true`);
  check(await ran(), "(the Run with a failed item)", await status());
  check(/^Ran 3 of 6 SageTeX items in [\d.]+ s; 1 failed$/.test(await status()), "the status counts only what ran", await status());
  check(await ev(`/error: NameError/.test(${slide("Two")}.querySelector(".sagechip")?.textContent ?? "")`), "the failed item shows its error");
  const failed = await kept("Three");
  check(JSON.stringify(failed) === JSON.stringify([["4", KEPT.failed]]), "after a failed item: its value kept, saying an item before it failed", failed);
  check(await ev(`/Not run: an item before this one failed/.test(${slide("Three")}.querySelector(".sagechip")?.textContent ?? "")`), "a new item with no earlier value: its chip, as before");

  // a reload: the results file shows the same
  check(await openIt(), "(reloaded)");
  check(await until(`${slide("Three")}?.querySelector(".sagestale")?.title === ${JSON.stringify(KEPT.failed)}`, 20000) && JSON.stringify(await kept("Three")) === JSON.stringify(failed), "after a reload, the same: the value kept, saying why", await kept("Three"));

  // documents of several places opened in one page, one after the other: a session is only used for the place it was made for.
  // (the hosts are stand-ins that write down what they're given to run, and answer with no results; the files are in memory)
  const places = async () => {
    const M = await import("/sagebrush-latex.js"), root = document.querySelector(".tex-page").parentElement, given = (window.__given = []), files = new Map();
    const entry = (path, f) => ({ path, kind: "file", ref: path, size: f.bytes.length, created: 1, updated: f.rev, rev: f.rev, fid: f.fid });
    const put = (path, bytes, fid) => { const f = { bytes, rev: (files.get(path)?.rev ?? 0) + 1, fid: files.get(path)?.fid ?? fid ?? path }; files.set(path, f); return entry(path, f); };
    const ws = {
      agentGrants: async () => ({}), list: async () => [...files].map(([p, f]) => entry(p, f)), watch: () => () => {}, identity: { workspace: "test:places" },
      pathOfFile: async (fid) => { const at = [...files].find(([, f]) => f.fid === fid); return at ? { ok: true, path: at[0], entry: entry(...at) } : { ok: false, why: "missing" }; },
      stat: async (p) => (files.has(p) ? entry(p, files.get(p)) : undefined),
      readUpTo: async (p) => { const f = files.get(p); if (!f) throw Object.assign(new Error("missing"), { code: "missing" }); return { entry: entry(p, f), content: f.bytes }; },
      write: async (p, bytes) => put(p, bytes), createByPerson: async (p, o) => put(p, o.content),
    };
    class K {
      constructor(o) { this.o = o; this.pending = new Map(); this.nextId = 1; this.generation = 0; }
      start() { this.generation++; this.worker = this.o.createWorker(); }
      restart() {}
      close() {}
      execute(code, _o, cb) { this.nextId++; this.worker.postMessage({ code }); setTimeout(() => cb.done(0, {}), 50); }
    }
    const host = (label) => ({ label, on: true, said: true, tell: null, choose() {}, tellSaid() {}, pressed() {}, cut: async () => false, module: async () => ({ WorkerKernel: K }), worker: () => ({ postMessage() { given.push(label); }, interrupt() {}, terminate() {} }) });
    const docs = { browser: [1, null], "host A": [2, host("host A")], "host B": [3, host("host B")] };
    for (const [n] of Object.values(docs)) put(`/place-${n}.tex`, new TextEncoder().encode(["\\documentclass{beamer}", "\\begin{document}", `\\begin{frame}{Place${n}}`, `Value \\sage{${n}000+234}`, "\\end{frame}", "\\end{document}", ""].join("\n")), "00000000000000a" + n);
    window.__openAt = async (place) => {
      const [n, there] = docs[place], fid = "00000000000000a" + n;
      history.replaceState(null, "", "/?tex=" + fid);
      await M.mount(root, { ws, fid, back() {}, sandbox: { load: () => import("/sagebrush-latex-sandbox.js") }, there, site: "" });
      return true;
    };
    return true;
  };
  await ev(`(${places})()`);
  const N = { browser: 1, "host A": 2, "host B": 3 };
  let before = null;
  for (const [place, by] of [["browser", "Run"], ["host A", "Run"], ["browser", "Run"], ["host B", "Run"], ["host A", "Run"], ["browser", "Present"], ["host A", "Present"], ["browser", "Present"], ["host B", "Present"], ["host A", "Present"]]) {
    await ev(`(window.__given.length = 0, window.__openAt(${JSON.stringify(place)}))`);
    const open = await until(`document.querySelectorAll(".tex-page").length === 1 && document.querySelector(".tex-src")?.value.includes("Place${N[place]}") && !!document.querySelector(".tex-preview .slide") && document.querySelector(".tex-run")?.textContent === "Run"`, 20000);
    // (what an earlier Run said, gone: only a new one says it again)
    await ev(`document.querySelector(".tex-status").textContent = "", true`);
    let presented = by !== "Present";
    if (by === "Present") {
      await ev(`document.querySelector(".tex-present-btn").click(), true`);
      presented = await until(`!!document.querySelector(".tex-present .tp-stage .slide")`, 15000);
      await sleep(1000);
    }
    const early = (await ev(`window.__given.length`));
    if (by === "Present") await shiftEnter(); else await ev(`document.querySelector(".tex-run").click(), true`);
    await ran(60000);
    const got = { open, presented, early, given: await ev(`window.__given.join()`), said: await status(), shown: await ev(`document.querySelector(".tex-preview").textContent.replace(/[\\s,\u2009]/g, "")`) };
    check(open && presented && early === 0 && (place === "browser" ? got.given === "" && /^Ran 1 .* s$/.test(got.said) && got.shown.includes("1234") : got.given === place && got.said.includes(" on " + place)), `in one page, ${by}, ${place === "browser" ? "a document of this browser" : "one of " + place}${before ? " after one of " + before.replace("browser", "this browser") : ""}: its code goes there and nowhere else`, got);
    if (by === "Present") { await key("Escape", "Escape", 27); await until(`!document.querySelector(".tex-present")`, 5000); }
    before = place;
  }
  check(errors.length === 0, "no page errors", errors);
  code = fails.length ? 1 : 0;
} catch (e) {
  fails.push("threw: " + (e?.stack ?? e));
  console.log("FAIL threw", e?.stack ?? e);
} finally {
  try { ws?.close(); } catch {}
  chrome.kill();
  await sleep(300);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks}` : `ok: running code while presenting, ${checks} checks`);
process.exit(code);
