// ci: web-artifacts-hosts.1 order=100 runner=bun chrome
// A large notebook of a host edited over a slow upload, in the Agents page's next UI, in headless Chrome against the
// assembled host: at 0.5 and 0.1 Mbit/s it says how much has gone till it's saved, never that it isn't; what is typed meanwhile goes
// after it, once; the page closed on the way, what was typed is back when the notebook is opened again, and no cell is run;
// one too large to be kept says so; the file changed there since: asked, nothing written over it; the host gone on the way
// and back: saved.
//   (built as test-agents-host-notebook.mjs says)
//   CHROME=google-chrome bun web/agents/test-agents-host-slow-save.mjs      (LARGE=1: 5 MB, and 1 MB at 0.1 Mbit/s, too: 6 minutes)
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
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : ""}`);
};
let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-slowsave-profile-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

const home = mkdtempSync(join(tmpdir(), "sb-agents-slowsave-"));
mkdirSync(join(home, "proj"));
const at = (n) => join(home, "proj", n), MARK = "a result of the file";
/** a notebook of about `size` bytes, nearly all of them one cell's output */
const book = (size) => JSON.stringify({
  cells: [
    { cell_type: "code", id: "c1", metadata: {}, source: ["x = 1"], execution_count: null, outputs: [] },
    { cell_type: "code", id: "c2", metadata: {}, source: ["print(big)"], execution_count: 3, outputs: [{ output_type: "stream", name: "stdout", text: [`${MARK}\n`, ...Array.from({ length: Math.ceil(size / 101) }, (_, i) => `${String(i).padStart(9, "0")} ${"abcdefghi ".repeat(9)}\n`)] }] },
  ],
  metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5,
}, null, 1) + "\n";
const read = (n) => { try { return JSON.parse(readFileSync(at(n), "utf8")); } catch { return null; } };
const src = (n, i = 0) => { const s = read(n)?.cells[i]?.source; return Array.isArray(s) ? s.join("") : s ?? ""; };
const whole = (n) => { const o = read(n)?.cells[1]?.outputs?.[0]?.text; return (Array.isArray(o) ? o.join("") : o ?? "").startsWith(MARK); };

const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
let H = startHost({ ...hostOpts, port: 0 });
const LOC = `machine:${H.transport.keys.id}`;
/** 0.5 and 0.1 Mbit/s, in bytes a second */
const HALF = 62_500, TENTH = 12_500;

let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  for (let i = 0; i < 300 && !(await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.ok, () => false)); i++) await sleep(100);
  const exceptions = [];
  const row = (name) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === ${JSON.stringify(LOC)} && r.dataset.path.split("/").pop() === ${JSON.stringify(name)})`;
  // (of the tab that is shown: others typed in before are open beside it)
  const shown = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.offsetParent !== null)`;
  const nb = shown("#artifacts .nb-root");
  const cell = `${nb}?.querySelectorAll('.cell textarea')[0]`;
  const saved = `(${shown("#artifacts .hnb-saved")}?.textContent ?? "")`, bar = `(${shown(".pane-bar:not([hidden])")}?.textContent ?? "")`;
  const page = async (script = "") => {
    const t = await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json()), w = new WebSocket(t.webSocketDebuggerUrl), wait = new Map();
    await new Promise((r) => (w.onopen = r));
    let n = 0;
    const send = (method, params = {}) => new Promise((r) => { const id = ++n; wait.set(id, r); w.send(JSON.stringify({ id, method, params })); });
    w.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && wait.has(m.id)) { wait.get(m.id)(m.result ?? m.error); wait.delete(m.id); }
      else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      else if (m.method === "Page.javascriptDialogOpening") void send("Page.handleJavaScriptDialog", { accept: true });
    };
    const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
    const until = async (expr, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (await ev(expr).catch(() => false)) return true; throw new Error("timeout: " + expr); };
    const seen = (expr, ms) => until(expr, ms).catch(() => false);
    await send("Runtime.enable"); await send("Page.enable");
    // (what a page sends goes out at __rate bytes a second, in order, from a queue that is gone with the page; 0: at once)
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
      const W = WebSocket; window.__rate = 0;
      window.WebSocket = class extends W {
        q = []; busy = false; left = 0;
        send(d) { this.q.push(d); if (!this.busy) void this.pump(); }
        async pump() {
          this.busy = true;
          while (this.q.length) {
            this.left = this.q[0].byteLength ?? this.q[0].length;
            while (window.__rate && this.left > 0) { const t = performance.now(); await new Promise((r) => setTimeout(r, Math.min(100, this.left / window.__rate * 1000))); this.left -= (performance.now() - t) / 1000 * window.__rate; }
            if (this.readyState !== 1) { this.q = []; break; }
            super.send(this.q.shift());
          }
          this.busy = false;
        }
        get bufferedAmount() { return super.bufferedAmount + this.q.reduce((n, d, i) => n + (i ? d.byteLength ?? d.length : this.left), 0); }
        close(...x) { this.q = []; super.close(...x); }
      };
    })()` });
    await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    // (all that was said of the save, and on the bar, since __said was last emptied)
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__said = []; setInterval(() => { for (const t of [${saved}, ${bar}]) if (t && window.__said.at(-1) !== t && window.__said.at(-2) !== t) window.__said.push(t); }, 20)` });
    if (script) await send("Page.addScriptToEvaluateOnNewDocument", { source: script });
    const go = async (url) => { await send("Page.navigate", { url }); await sleep(300); await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`); await sleep(300); };
    const press = (sel) => ev(`(${sel}.click(), true)`);
    const P = {
      ev, until, seen, go, press,
      /** what goes out, in bytes a second; 0: as fast as it goes */
      upload: (rate) => ev(`(window.__rate = ${rate}, true)`),
      find: async (name) => { await until(`!!${row("proj")}`, 15000); if (!(await seen(`!!${row(name)}`, 3000))) await press(row("proj")); await until(`!!${row(name)}`, 10000); },
      open: async (name) => { await P.find(name); await press(row(name)); await until(`!!${cell}`, 20000); },
      /** typed at the end of the first cell, as by keys */
      type: async (text) => { await ev(`(() => { const t = ${cell}; t.focus(); t.setSelectionRange(t.value.length, t.value.length); window.__said.length = 0; return true; })()`); await send("Input.insertText", { text }); },
      said: () => ev(`window.__said`),
      /** closed as a crash closes it: nothing more of it runs */
      close: async () => { await fetch(`http://127.0.0.1:${cdpPort}/json/close/${t.id}`); w.close(); await sleep(500); },
    };
    return P;
  };
  let P = await page();
  await P.go(`${origin}/agents/?speed=20&setup=1`);
  await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await P.go(`${origin}/agents/?editor=plain&speed=20#${H.transport.pairing().query}`);
  await P.until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
  await P.press(`document.querySelector('dialog[open] .sb-yes')`);
  await P.until(`!document.querySelector("dialog[open]") && !!document.querySelector("#threads .thost .conn")?.classList.contains("on")`, 30000);
  const URL_ = `${origin}/agents/?editor=plain&speed=20&home`;
  const fresh = async (script) => { P = await page(script); await P.go(URL_); return P; };
  const onHost = async (f, ms) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) if (f()) return true; return false; };
  // (that it's too large to be kept if the page is closed is said rightly)
  const bad = (l) => l.filter((x) => /not saved|couldn't|can't|didn't/i.test(x));

  // ---- a large one typed in over a slow upload: Saving… till it's there
  const slow = async (id, name, size, rate, ms) => {
    writeFileSync(at(name), book(size));
    await fresh(); await P.open(name);
    await P.upload(rate);
    const t0 = Date.now();
    await P.type(" # one");
    await sleep(4000);
    const during = await P.ev(saved), held = H.files.pieces.bytes;
    await P.type(" # two");
    const said0 = await P.said();
    const there = await onHost(() => src(name) === "x = 1 # one # two", ms), took = Date.now() - t0;
    const end = await P.seen(`/^Saved in/.test(${saved})`, 15000), said = [...said0, ...(await P.said())];
    ok(`HS-${id}`, there && end && whole(name) && new RegExp(`^Saving, \\d\\.\\d of ${(readFileSync(at(name)).length / 1e6).toFixed(1)} MB${size > 400_000 ? "\\. Keep this page open" : ""}$`).test(during) && !bad(said).length, `${Math.round(size / 1000)} kB at ${rate * 8 / 1e6} Mbit/s: how much of it has gone, till it's saved, with what was typed on the way`, { there, end, during, took, said, src: src(name), cells: JSON.stringify(read(name)?.cells ?? null)?.slice(0, 500) });
    ok(`HS-${id}-pieces`, held > 0 && held < size && H.files.pieces.bytes === 0, "…in pieces, so that what is pressed meanwhile goes between them; none is held on afterwards", { held, after: H.files.pieces.bytes });
    console.log(`     (${Math.round(took / 1000)} s)`);
    await P.upload(0);
    await P.close();
  };
  await slow("half", "half.ipynb", 1_000_000, HALF, 90_000);
  await slow("tenth", "tenth.ipynb", 200_000, TENTH, 90_000);
  if (process.env.LARGE) { await slow("tenth-large", "tenthlarge.ipynb", 1_000_000, TENTH, 300_000); await slow("large", "large.ipynb", 5_000_000, HALF, 300_000); }

  // ---- the page closed on the way: what was typed is there when it's opened again
  const closed = async (name, size = 300_000) => {
    writeFileSync(at(name), book(size));
    await fresh(); await P.open(name);
    await P.upload(HALF);
    await P.type(" # typed");
    await sleep(3500);
    const said = await P.said();
    await P.close();
    return said;
  };
  {
    const before = await closed("closed.ipynb"), untouched = src("closed.ipynb") === "x = 1";
    await fresh(); await P.open("closed.ipynb");
    const back = await P.seen(`${cell}?.value === "x = 1 # typed"`, 10000), there = await onHost(() => src("closed.ipynb") === "x = 1 # typed", 20000);
    ok("HS-closed", untouched && back && there && whole("closed.ipynb") && !bad(before).length && H.kernels.count() === 0, "the page closed half way: the typed words are back, and saved; nothing ran", { untouched, back, there, whole: whole("closed.ipynb"), before, src: src("closed.ipynb"), kernels: H.kernels.count() });
    ok("HS-closed-over", await P.seen(`/^Saved in/.test(${saved}) && !Object.keys(localStorage).some((k) => k.startsWith("sb-host-file-kept:"))`, 10000), "…and kept no more once the file has them", await P.ev(saved));
    await P.close();
  }
  // (one too large to be kept: the page says so while it isn't saved, and the file is as it was)
  {
    const before = await closed("large-closed.ipynb", 1_000_000), was = readFileSync(at("large-closed.ipynb"), "utf8");
    ok("HS-large", before.some((x) => /^Saving, \d\.\d of 1\.1 MB\. Keep this page open$/.test(x)) && was === book(1_000_000), "a notebook too large to be kept says so while it's on its way; closed half way, its file is as it was", { before, src: src("large-closed.ipynb") });
  }
  // (a browser that says for seconds that the closed tab is still open)
  {
    await closed("lock.ipynb");
    await fresh(`if (!window.__held) { window.__held = true; for (const k of Object.keys(localStorage)) if (k.startsWith("sb-host-file-kept:")) navigator.locks.request("sb-file-kept-" + JSON.parse(k.slice(18))[2], () => new Promise((r) => setTimeout(r, 9000))); }`);
    await P.open("lock.ipynb");
    const first = await P.ev(`${cell}?.value`), back = await P.seen(`${cell}?.value === "x = 1 # typed"`, 20000), there = await onHost(() => src("lock.ipynb") === "x = 1 # typed", 20000);
    ok("HS-lock", first === "x = 1" && back && there && whole("lock.ipynb"), "the closed tab counts as open for seconds: the words are put back once it doesn't", { first, back, there, src: src("lock.ipynb") });
    await P.close();
  }
  // (the file changed there since)
  {
    await closed("theirs.ipynb");
    const theirs = book(300_000).replace("x = 1", "x = 2");
    writeFileSync(at("theirs.ipynb"), theirs);
    await fresh(); await P.open("theirs.ipynb");
    const asks = await P.seen(`/changed elsewhere/.test(${bar}) && ${cell}?.value === "x = 1 # typed"`, 10000);
    await sleep(2000);
    ok("HS-theirs", asks && readFileSync(at("theirs.ipynb"), "utf8") === theirs, "the file changed there meanwhile: the words are shown and the bar asks, nothing is written over it", { asks, bar: await P.ev(bar), src: src("theirs.ipynb") });
    await P.ev(`([...document.querySelectorAll('.pane-bar button')].find((b) => /Reload theirs/.test(b.textContent)).click(), true)`);
    ok("HS-theirs-reload", await P.seen(`${cell}?.value === "x = 2"`, 10000), "…Reload theirs: the file's", await P.ev(`${cell}?.value`));
    await P.close();
  }
  // (the host away as it's opened again: the words wait)
  {
    await closed("away.ipynb");
    const p = H.transport.loopbackPort;
    H.stop();
    // (the page shows it again by itself: it was typed in)
    await fresh(); await sleep(4000);
    const kept = await P.ev(`Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:")).map((k) => localStorage.getItem(k)).join(" ")`), says = await P.ev(bar);
    H = startHost({ ...hostOpts, port: p });
    const there = await onHost(() => src("away.ipynb") === "x = 1 # typed", 40000);
    ok("HS-away", /# typed/.test(kept) && there && whole("away.ipynb"), "the host off as it's opened again: the words are kept, and saved once it's back", { kept: kept.slice(0, 200), says, there, src: src("away.ipynb") });
    await P.close();
  }
  // ---- the host gone on the way, and back
  {
    writeFileSync(at("gone.ipynb"), book(1_000_000));
    await fresh(); await P.open("gone.ipynb");
    await P.upload(HALF);
    await P.type(" # typed");
    await sleep(3500);
    const p = H.transport.loopbackPort;
    H.stop(); await sleep(3000);
    await P.upload(0);
    H = startHost({ ...hostOpts, port: p });
    const there = await onHost(() => src("gone.ipynb") === "x = 1 # typed", 40000);
    ok("HS-gone", there && whole("gone.ipynb") && await P.seen(`/^Saved in/.test(${saved}) && !${bar}`, 10000), "the host gone half way, and back: saved, with nothing pressed", { there, said: await P.said(), bar: await P.ev(bar) });
    await P.close();
  }
  ok("HS-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 900));
} finally {
  try { H.stop(); } catch {}
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true });
}
process.exit(code);
