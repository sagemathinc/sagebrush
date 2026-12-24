// ci: none (network: downloads Pyodide 314.0.8 and webR 0.6.1 from their CDNs; run nightly by agents-ui's real-runtime row)
// The fallback runtimes themselves, through the real page (web/fallback/index.html, as built, with its CSP and the
// site's COOP/COEP) and the real kernel (web/notebook/fallback-kernel.js), in headless Chromium:
//  - Python (CPython): a partial line stays in its own run; an error fails the run, its traceback from the cell on;
//    the person's globals can rebind repr, globals or __sb_v; a cell's private names (_x) are its own and shown as
//    written; _, __ and ___ follow the cells above (and, outside the reactive notebook, the last values shown);
//    page-order scoping's names shown as written; NumPy and a matplotlib figure; Stop: KeyboardInterrupt with every
//    variable kept, the queued run skipped; a run that can't be interrupted (time.sleep) restarted.
//  - R (GNU R): output before an error kept, the error failing the run; a message isn't an error; a warning as R says
//    it; a base plot as PNG; add-on packages and the repository policy; Stop restarts R (webR 0.6.1 can't evaluate
//    again after its interrupt); a WebAssembly trap restarts R, said in its cell, never an R error with its text.
// Needs a built site (bun web/build.ts).  CHROME=google-chrome bun web/fallback/test-fallback-runtimes.mjs
// Add --octave to run only the self-hosted GNU Octave suite (see web/vendor/octave/README.md).
// Append --r-notebook lesson.ipynb to run only that notebook and print one JSON result.
// Set NO_JSPI=1 to exercise browsers without WebAssembly stack switching.
import { distribution } from "../../scripts/octave-sources.mjs";
import { octaveChecks } from "./octave-checks.mjs";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname, web = join(here, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const dist = join(web, "dist");
if (!existsSync(join(dist, "fallback", "index.html"))) { console.log("FAIL: no built site (bun web/build.ts first)"); process.exit(1); }
const site = mkdtempSync(join(tmpdir(), "sb-fbrt-site-")), profile = mkdtempSync(join(tmpdir(), "sb-fbrt-chrome-"));
let server, chrome, ws, checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what + (detail === undefined ? "" : " " + J(detail).slice(0, 500))); };
async function run() {
  // (the built page and its headers, as the site serves them, and a harness page beside it)
  cpSync(join(dist, "fallback"), join(site, "fallback"), { recursive: true });
  const octave = process.argv.includes("--octave");
  const sources = octave ? distribution() : undefined;
  if (octave) {
    const { archives } = sources;
    check(archives.some(a => a.file === "lock.json") && archives.filter(a => /^octave-\d+\.patch$/.test(a.file)).length === 19,
      "Octave: verified build lock and 19 patches");
    const vendor = join(dist, "vendor/octave");
    if (!existsSync(vendor)) throw new Error("No Octave runtime");
    cpSync(join(dist, "index.html"), join(site, "notebook.html"));
    cpSync(vendor, join(site, "vendor/octave"), { recursive: true });
  }
  cpSync(join(dist, "sagebrush-analyze.js"), join(site, "sagebrush-analyze.js"));
  cpSync(join(dist, "_headers"), join(site, "_headers"));
  const { scriptHashes } = await import("../csp.ts");
  if (process.env.NO_JSPI) {
    // Hide the browser API before Pyodide starts, updating only the inline
    // script hash in this temporary site's policy.
    const file = join(site, "fallback", "index.html"), headers = join(site, "_headers");
    const src = readFileSync(file, "utf8");
    const patched = src.replace("function pyWorker(PIN, PY_HELPER, withFiles) {", "$& delete WebAssembly.Suspending; delete WebAssembly.promising;");
    writeFileSync(file, patched);
    writeFileSync(headers, readFileSync(headers, "utf8").replace(scriptHashes(src)[0], scriptHashes(patched)[0]));
  }
  // A second copy only in this temporary site. Faults are injected at our
  // frame's calls into webR, never in the built page or the notebook protocol.
  const original = readFileSync(join(site, "fallback/index.html"), "utf8");
  const faults = original
    .replace("let started = false;", `let started = false, fault = location.hash ? { where: "startup", trap: location.hash === "#trap" } : null;
      function inject(where, call) {
        return (...args) => {
          if (fault?.where !== where) return call(...args);
          const { trap, gate } = fault;
          fault = where === "complete" ? { where: "purge" } : where === "list" ? { where: "destroy" } : null;
          const e = Object.assign(new Error("injected " + where), { name: trap ? "RuntimeError" : "Error" });
          if (where === "interrupt") throw e;
          if (gate) return new Promise((_, reject) => { gate.onmessage = () => reject(e); });
          return Promise.reject(e);
        };
      }`)
    .replace('if (msg.op === "files")', 'if (msg.op === "inject") { fault = msg; return; } $&')
    .replace("await R.init();", 'await inject("startup", R.init.bind(R))();')
    .replace("timer = setTimeout(poke, 1000);", 'if (fault?.where === "interrupt") queueMicrotask(poke); else if (fault?.where === "late") interrupted = true; else $&')
    .replace("R.interrupt();", 'inject("interrupt", R.interrupt.bind(R))();')
    .replace('R.evalRVoid("base::local(base::tryCatch', 'inject("late", R.evalRVoid.bind(R))("base::local(base::tryCatch')
    .replace("shelter.evalR(", 'inject("complete", shelter.evalR.bind(shelter))(')
    .replace("shelter.purge()", 'inject("purge", shelter.purge.bind(shelter))()')
    .replace("R.evalRVoid(`base::rm", 'inject("forget", R.evalRVoid.bind(R))(`base::rm')
    .replace("const observed = await R.evalRString(", 'const observed = await inject("network", R.evalRString.bind(R))(')
    .replace("R.evalRVoid(R_WATCH_REQUESTS)", 'inject("watch", R.evalRVoid.bind(R))(R_WATCH_REQUESTS)')
    .replace("const rows = await result.toArray()", 'const rows = await inject("list", result.toArray.bind(result))()')
    .replace("R.destroy(result)", 'inject("destroy", R.destroy.bind(R))(result)')
    .replace("c.convertToBlob(", 'inject("display", c.convertToBlob.bind(c))(');
  writeFileSync(join(site, "fallback/faults.html"), faults);
  const policy = join(site, "_headers");
  writeFileSync(policy, readFileSync(policy, "utf8").replace(scriptHashes(original)[0], "$& " + scriptHashes(faults)[0]));

  writeFileSync(join(site, "entry.js"), [
    `import ${J(join(web, "notebook/octave-names.js"))};`,
    `export { routeNotebookKernel } from ${J(join(web, "notebook/fallback-kernel.js"))};`,
    `export { fallbackFiles } from ${J(join(web, "notebook/fallback-files.js"))};`,
    `export { Workspace } from ${J(join(web, "workspace/api.ts"))};`,
    `export { FakeFileSync } from ${J(join(web, "project/file-sync.ts"))};`,
    `export { FallbackKernel } from ${J(join(web, "notebook", "fallback-kernel.js"))};`,
    `export { createNotebook } from ${J(join(web, "notebook", "notebook.js"))};`,
  ].join("\n"));
  const built = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "kernel.js", target: "browser", format: "esm" });
  if (!built.success) throw new Error(String(built.logs));
  writeFileSync(join(site, "harness.js"), `
import { routeNotebookKernel, fallbackFiles, Workspace, FakeFileSync, createNotebook, FallbackKernel } from "/kernel.js";
window.FallbackKernel = FallbackKernel;
window.store = await Workspace.open();
const book = "/lesson/book.ipynb";
const owner = (await store.stat(book) ?? await store.create(book)).ref;
window.writable = true;
window.listing = async () => (await store.list("/lesson")).map(e => e.path);
window.text = async (path) => new TextDecoder().decode((await store.read(path)).content);
window.project = new FakeFileSync();
window.inProject = false;
window.rootBook = false;
const files = (live) => fallbackFiles({ owner: rootBook ? "cocalc:book.ipynb" : owner, workspace: store, project: inProject ? project : null, live, allowed: () => writable });
window.filesForTest = () => files(() => true);
window.refused = async (name) => {
  const snap = await files(() => true);
  try { await snap.save([[name, new Uint8Array()]]); return false; } catch (e) { return /relative data file/.test(e.message); }
};
// (stand-ins for Sagebrush's own interpreters, local and remote: what the router calls on the kernel it wraps; every
//  cell of these tests is a fallback mode's, so none of them runs there)
const stand = () => ({ on: () => () => {}, execute() {}, ask: async () => null, warm() {}, interrupt() {}, restart() {}, pending: new Set() });
const local = stand(), stores = new WeakMap([[local, files]]);
const remote = stand();
window.select = (useRemote) => { window.K = routeNotebookKernel(useRemote ? remote : local, local, stores); };
select(false);
window.exec = (mode, code, o = {}) => new Promise((res) => {
  const r = { out: "", disp: [] };
  K.execute(code, { mode, ...o }, { start() {}, input(prompt, reply) { r.prompt = prompt; reply(window.answer ?? null); }, out(t, e) { r.out += (e ? "[err]" : "") + t; }, display(b) { r.disp.push(mode === "octave" ? b : b["text/plain"] ?? (b["image/png"] ? "PNG" : "?")); }, interact(spec) { (r.interacts ??= []).push(spec); }, clear() {}, done(ms, info) { r.info = info; res(r); }, stopped(m) { r.stopped = m; res(r); }, skipped() { r.skipped = true; res(r); } });
});
// Observe package traffic at the notebook boundary, without changing the runtime's CSP.
window.requests = [];
const direct = window.fetch;
window.fetch = (url, options) => {
  requests.push(String(url));
  return window.corrupt && String(url).endsWith(".whl") ? new Response("changed wheel") : direct(url, options);
};
const nb = createNotebook(document.body.appendChild(document.createElement("div")), { kernel: K, reactive: false });
// (a control moved: the interact's function run again; its own output area stood in by a buffer)
window.areas = {};
K.targetSink = (t) => { const a = (areas[t] ??= { out: "" }); return { out(x) { a.out += x; }, display() {}, interact() {}, clear() { a.out = ""; } }; };
window.move = (iid, values) => new Promise((res) => {
  const r = { out: "" };
  K.interact(iid, values, { start() {}, out(t) { r.out += t; }, display() {}, interact() {}, clear() {}, done(ms, info) { r.info = info; res(r); }, stopped(m) { r.stopped = m; res(r); } });
});
// (K is the router's proxy, whose get trap always answers its own ask: record the fallback's answers at the class, so a
//  Tab row waits for the very ask the notebook made)
const ask = FallbackKernel.prototype.ask;
FallbackKernel.prototype.ask = function (...args) { return window.answered = ask.apply(this, args); };
window.prepare = (mode, text) => {
  nb.load({ mode, cells: [{ code: text }] });
  window.editor = nb.cells()[0].ta;
  editor.focus();
  editor.setSelectionRange(text.length, text.length);
  window.answered = Promise.resolve();
};
// Hold Tab in the test frame until the notebook has queued its runs or replaced its cells.
window.completionTrap = async (kind) => {
  window.K = new FallbackKernel({ src: "/fallback/faults.html" });
  const insert = kind === "insert";
  const reactive = kind === "reactive" || insert;
  const analyzer = { analyze: async () => ({ defs: [], refs: [], deleted: [], opaque: true }) };
  const setup = "options(tax = 0.1)";
  const analyzing = Promise.withResolvers(), restarted = Promise.withResolvers();
  const worker = insert && new Worker("/sagebrush-analyze.js");
  if (insert) {
    // Run the built analyzer, holding only the new cell's answer until the restart.
    const ask = (msg) => new Promise((resolve, reject) => {
      worker.onmessage = e => resolve(e.data);
      worker.onerror = reject;
      worker.postMessage(msg);
    });
    analyzer.analyze = async (code, mode) => {
      const answer = ask({ code, mode });
      if (code === setup) { analyzing.resolve(); await restarted.promise; }
      return answer;
    };
    analyzer.rename = async rename => (await ask({ rename })).sources;
  }
  const root = document.body.appendChild(document.createElement("div"));
  const book = createNotebook(root, { kernel: K, reactive, analyzer });
  const doc = { id: "original", mode: "gnur", cells: [
    { id: "first", code: "later <- 91L; print(later)" }, { id: "second", code: "print(123)" }, { id: "asking", code: "obj$field" },
  ] };
  if (insert) {
    doc.cells[0].code = 'print(100 * (1 + getOption("tax", 0)))';
    doc.cells[2].code = "pi";
  }
  book.load(doc);
  const [first, second, asking] = book.cells();
  const warm = () => exec("gnur", "beforeTrap <- 1L");
  await warm();
  const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
  const untilBusy = async () => {
    for (let i = 0; i < 200 && !K.busy(); i++) await sleep(10);
    if (!K.busy()) throw new Error("run did not reach R");
  };
  const result = { restarts: 0 };
  if (kind === "stop") {
    book.setInput(asking, "Sys.sleep(10)");
    const run = book.run(asking);
    await untilBusy();
    await sleep(100);
    book.interrupt();
    await run;
    result.stopped = asking.time.textContent;
    book.clearOutputs();
    result.cleared = asking.stoppedAfter == null && !asking.time.textContent && !asking.time.title;
    book.setInput(asking, "obj$field");
    await warm();
  }
  if (insert) {
    await book.runAll();
    book.addCell(setup, { first: true }, false, "code", "setup");
  }
  const off = K.on("restart", () => { result.restarts++; restarted.resolve(); });
  const { port1, port2 } = new MessageChannel();
  K.frames.get("webr").port.postMessage({ op: "inject", where: "complete", trap: true, gate: port2 }, [port2]);
  const ta = asking.ta;
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
  ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
  const pending = [answered];
  if (insert) {
    pending.push(book.runAll());
    await analyzing.promise;
  } else if (kind === "other") {
    book.load({ ...doc, id: "other" });
    pending.push(book.run(book.cells()[2]));
    await untilBusy();
  } else if (reactive) {
    pending.push(book.run(second));
    await untilBusy();
    pending.push(book.run(first));
  } else if (kind === "reopen") {
    book.load({ ...doc, id: "other" });
    book.load(doc);
  } else if (kind === "same") {
    pending.push(book.run(asking));
    await untilBusy();
  }
  port1.postMessage("release");
  const [, report] = await Promise.all(pending);
  if (insert) {
    result.cancelled = report.ran;
    result.state = book.graph()[0].state;
    const stale = () => book.reactive.staleSummary().cells;
    result.ran = (await book.runCells(stale(), { budget: Infinity })).ran;
    result.left = stale();
    worker.terminate();
  }
  result.out = book.cells().map(c => c.out.textContent);
  result.time = [asking.time.textContent, asking.time.title];
  if (kind === "reactive") {
    result.fresh = (await exec("gnur", 'exists("later")')).out;
    result.old = (await exec("gnur", 'exists("beforeTrap")')).out;
  }
  off();
  K.restart();
  root.remove();
  return result;
};
window.ready = true;
`);
  writeFileSync(join(site, "index.html"), '<!doctype html><meta charset="utf-8"><script type="module" src="/harness.js"></script>');
  // (web/serve.py: the site's headers, COOP/COEP included, so the frame is cross-origin isolated as on the site)
  server = spawn("python3", [join(web, "serve.py"), "0"], { env: { ...process.env, SB_DIST: site }, stdio: ["ignore", "pipe", "ignore"] });
  const port = await new Promise((ok, no) => { server.stdout.once("data", (d) => ok(String(d).trim())); setTimeout(() => no(new Error("no server")), 10000); });
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
  // (Chrome's port through devtoolsPort, which waits while the file is missing or empty, #13262)
  const dport = await devtoolsPort(profile, undefined, { child: chrome });
  const targets = await (await fetch(`http://127.0.0.1:${dport}/json`, { signal: AbortSignal.timeout(5000) })).json();
  ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let n = 0;
  const pending = new Map();
  const requests = new Set();
  let transferred = 0;
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) pending.get(m.id)?.(m);
    if (m.method === "Network.requestWillBeSent" && m.params.request.url.includes("/vendor/octave/")) requests.add(m.params.requestId);
    if (m.method === "Network.loadingFinished" && requests.delete(m.params.requestId)) transferred += m.params.encodedDataLength;
  };
  const send = (method, params = {}, ms = 15000, sessionId) => new Promise((ok, no) => {
    const id = ++n, t = setTimeout(() => { pending.delete(id); no(new Error("CDP timeout " + method)); }, ms);
    pending.set(id, (m) => { clearTimeout(t); pending.delete(id); ok(m.result ?? m.error); });
    ws.send(J({ id, method, params, sessionId }));
  });
  const ev = async (expression, ms = 300000) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, ms); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  // (localhost: a secure context, as the site is)
  if (octave) await send("Network.enable");
  await send("Page.navigate", { url: `http://localhost:${port}/` });
  for (let i = 0; i < 200 && !(await ev("window.ready === true", 5000).catch(() => false)); i++) await sleep(50);
  const py = (code, o) => ev(`exec("cpython", ${J(code)}, ${J(o ?? {})})`);
  const R = (code, o) => ev(`exec("gnur", ${J(code)}, ${J(o ?? {})})`);

  // Optional corpus probe: treat every code cell of one R notebook as GNU R.
  // Use a fresh workspace and report the first failing cell (one-based, including text cells).
  if (process.argv[2] === "--r-notebook") {
    const { cells } = JSON.parse(readFileSync(process.argv[3], "utf8"));
    let ran = 0;
    for (const [i, cell] of cells.entries()) {
      if (cell.cell_type !== "code") continue;
      const result = await R(Array.isArray(cell.source) ? cell.source.join("") : cell.source);
      ran++;
      if (result.info?.error !== false) {
        console.log(J({ ran, cell: i + 1, error: result.out || result.stopped || "cell did not finish" }));
        process.exitCode = 1;
        return;
      }
    }
    console.log(J({ ran, error: null }));
    return;
  }

  // Exercise Tab itself, including the prefix the editor replaces, in the same
  // frame as the cells above. Wait for the answer even for an empty list.
  const ask = (mode, line, ctx = {}) => ev(`K.ask(${J({ complete: line, ...ctx })}, ${J(mode)}, {})`);
  // (a run, or nothing, within ms: {late: true} if it hasn't ended by then)
  const within = (mode, code, ms) => ev(`Promise.race([exec(${J(mode)}, ${J(code)}), new Promise((r) => setTimeout(() => r({ late: true }), ${ms}))])`);
  const tab = async (mode, text, expected) => {
    await ev(`prepare(${J(mode)}, ${J(text)})`);
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    const actual = await ev("answered.then(() => editor.value)");
    check(actual === expected, `${mode}: ${text} + Tab gives ${expected}`, actual);
  };

  if (octave) await octaveChecks({ sources, site, send, ev, ask, tab, check, transferred: () => transferred });
  else {
  const reason = "R (webR) stopped with an error: injected complete. The R session was restarted; run the cells again.\n";
  const queueMessage = "Stopped: the runtime restarted after an error in an earlier cell";
  for (const kind of ["reactive", "stop", "reopen", "same", "insert", "other"]) {
    const r = await ev(`completionTrap(${J(kind)})`);
    const ok = r.restarts === 1 && r.out[2] === reason;
    if (kind === "reactive") check(ok && r.out.slice(0, 2).every(s => !s || s === queueMessage) && r.fresh === "[1] FALSE\n" && r.old === "[1] FALSE\n",
      "R: a completion trap stops both reactive actions and keeps its explanation", r);
    if (kind === "stop") check(ok && r.stopped.startsWith("stopped after ") && r.cleared && !r.time.some(Boolean),
      "R: clear outputs and a completion trap leave no previous Stop timing or tooltip", r);
    if (kind === "insert") check(r.restarts === 1 && !r.cancelled.length && r.state === "stale" &&
      r.ran[0] === "setup" && r.ran.includes("first") && r.out[1] === "[1] 110\n" && !r.left.length,
      "R: Run stale executes setup inserted during a completion restart before computing tax", r);
    if (kind === "other") check(r.restarts === 1 && r.out[2] === queueMessage,
      "R: a queued run with the same cell id in another document gets only its cancellation", r);
    if (kind === "reopen") check(ok, "R: a completion trap reaches the reopened cell by id", r);
    if (kind === "same") check(ok && !r.time.some(Boolean), "R: running the asking cell during completion gives only the trap reason", r);
  }

  // One fault at a time, alternating ordinary rejections with traps. The
  // completion and directory-list probes arm a second, ordinary cleanup failure.
  await ev(`window.K = new FallbackKernel({ src: "/fallback/faults.html" });
    window.restarts = 0; K.on("restart", () => restarts++); 0`);
  const diagnostic = `Error: URL ${await ev("location.origin")}/PACKAGES.rds: Download failed. See the Javascript console for further information`;
  for (const [where, code, expected] of [
    ["interrupt"], ["late"], ["complete"], ["purge"], ["forget", ""], ["forget", "kept"],
    ["network", `stop(${J(diagnostic.slice(7))})`, diagnostic],
    ["watch", "kept", "injected watch"], ["list", "invisible(NULL)", "injected destroy"],
    ["display", "plot(1)", "Error: injected display"],
  ]) {
    for (const trap of [false, true]) {
      const setup = await R("kept <- 17L");
      const [first, next, after, count, note] = await ev(`(async () => {
        const n = restarts;
        let note = "";
        K.files = ${where === "list"} ? async () => ({ message: { dirs: [], files: [], budget: 0, count: 0 }, save() {} }) : null;
        K.frames.get("webr").port.postMessage({ op: "inject", where: ${J(where)}, trap: ${trap} });
        const a = ${code === undefined ? 'K.ask({ complete: "kep", onFatal(m) { note = m; } }, "gnur", {})'
          : `exec("gnur", ${J(code)}, ${where === "forget" ? '{ forget: ["kept"] }' : '{}'})`};
        const b = exec("gnur", "kept");
        const pair = await Promise.all([a, b]);
        K.files = null;
        return [...pair, await exec("gnur", 'exists("kept")'), restarts - n, note];
      })()`);
      const ok = code === undefined ? where === "late" || where === "interrupt" ? first.matches?.includes("kept") : J(first) === "{}"
        : where === "forget" ? first.info?.error === false && first.out === (code ? "[1] 17\n" : "")
        : first.info?.error === true && first.out === "[err]" + expected + "\n";
      const reason = `R (webR) stopped with an error: injected ${where}. The R session was restarted; run the cells again.\n`;
      check(setup.info?.error === false && after.info?.error === false && (trap
        ? (code === undefined ? note : first.stopped) === reason && count === 1 && next.stopped === queueMessage && next.out === "" && after.out === "[1] FALSE\n"
        : ok && !note && count === 0 && next.out === "[1] 17\n" && after.out === "[1] TRUE\n"),
        `R: ${where}${code === "" ? " only" : ""} ${trap ? "trap restarts once, stops the queue and clears variables" : "ordinary rejection keeps the session"}`,
        [setup, first, next, after, count, note]);
    }
  }
  for (const trap of [false, true]) {
    const [first, next, count, after] = await ev(`(async () => {
      K.restart();
      window.K = new FallbackKernel({ src: "/fallback/faults.html#${trap ? "trap" : "ordinary"}" });
      let count = 0;
      K.on("restart", () => count++);
      const pair = await Promise.all([exec("gnur", "kept <- 1L"), exec("gnur", "kept")]);
      K.connect = new FallbackKernel().connect;
      return [...pair, count, await exec("gnur", 'exists("kept")')];
    })()`);
    check(trap ? first.stopped === "R (webR) stopped with an error: injected startup. The R session was restarted; run the cells again.\n" &&
      next.stopped === queueMessage && count === 1 && after.out === "[1] FALSE\n"
      : count === 0 && [first, next, after].every(r => r.info?.error && r.out.includes("couldn't start: injected startup")),
      "R: " + (trap ? "startup trap restarts for the first waiting cell" : "ordinary startup failure stays failed"), [first, next, count, after]);
  }
  await ev("K.restart(); select(false)");

  // ---- Python (CPython)
  if (process.env.NO_JSPI) {
    const sync = await py("from pyodide.ffi import can_run_sync; can_run_sync()");
    check(sync.disp[0] === "False", "Python: stack switching is unavailable", sync);
  }
  const a = await py('print("prefix", end="")'), b = await py('print("suffix")');
  check(a.out === "prefix" && b.out === "suffix\n", "Python: a partial line stays in its own run", [a, b]);
  await py("import math\nmy_long_name = 1");
  await tab("cpython", "math.sq", "math.sqrt");
  await tab("cpython", "my_lo", "my_long_name");
  await py("del my_long_name");
  await tab("cpython", "my_lo", "my_lo");
  await tab("cpython", "answer = pri", "answer = print");
  await tab("cpython", "whil", "while");
  await tab("cpython", "from math import sq", "from math import sqrt");
  check((await ask("cpython", "import mat")).matches?.includes("math"), "Python: import offers math");
  await py(`calls = []
def f():
    calls.append(1)
    return obj
class Example:
    xattr = 1
    def __dir__(self): return f()
    def __getitem__(self, key): return f()
    @property
    def nested(self): return f()
obj = Example()`);
  await tab("cpython", "obj.xa", "obj.xattr");
  await py("obj.child = Example()");
  await tab("cpython", "obj.child.xa", "obj.child.xattr");
  for (const line of ["f().x", "obj[0].x", "obj.nested.x"]) {
    await py("calls.clear()");
    const answer = await ask("cpython", line), calls = await py("len(calls)");
    check(answer.matches?.length === 0 && J(calls.disp) === J(["0"]), `Python: ${line} runs nothing`, [answer, calls]);
  }
  await py("globals().update({'many_' + str(i): i for i in range(501)})");
  check((await ask("cpython", "many_")).matches?.length === 500, "Python: at most 500 names");
  // (the reviews of 2f445331 and 0e78b7c3: no code of the person's runs, and only what the cell can evaluate is offered)
  await py(`calls = []
class M(type):
    def __getattribute__(cls, name):
        calls.append(name)
        return super().__getattribute__(name)
class C(metaclass=M):
    child = "hello"
    cattr = "x"
c = C()
calls.clear()`);
  const meta = [await ask("cpython", "c.child.upp"), await ask("cpython", "C.cattr.x"), await ask("cpython", "C.ca")], metaCalls = await py("calls");
  check(meta[0].matches?.length === 0 && meta[1].matches?.length === 0 && J(meta[2].matches) === J(["C.cattr"]) && J(metaCalls.disp) === J(["[]"]), "Python: a metaclass's __getattribute__ never runs (c.child.upp, C.cattr.x: nothing past it; C.ca still completes)", [meta, metaCalls]);
  await py(`class P:
    name = property(lambda self: "Bob")
pobj = P()
class S:
    __slots__ = ("s",)
t = S()
t.s = "str"`);
  const desc = [await ask("cpython", "pobj.name.fg"), await ask("cpython", "t.s.__objc")];
  check(desc.every((x) => Array.isArray(x.matches) && !x.matches.length), "Python: a property's or a slot's own attributes are never offered (pobj.name.fg, t.s.__objc)", desc);
  await py("['old']");
  await py("'new'");
  const outs = [await ask("cpython", "_.app"), await ask("cpython", "_.upp")];
  check(outs[0].matches?.length === 0 && J(outs[1].matches) === J(["_.upper"]), "Python: _ is the latest value shown (_.upp, never the list before it: _.app)", outs);
  await py("_private_value = 42", { cell: "cell1", mangle: true, above: [] });
  const own = { cell: "cell1", mangle: true, above: [] };
  const priv = [await ask("cpython", "_priv", own), await ask("cpython", "_cell1_pr", own), await ask("cpython", "_priv", { ...own, cell: "cell2" })];
  check(J(priv[0].matches) === J(["_private_value"]) && priv[1].matches?.length === 0 && priv[2].matches?.length === 0, "Python: a reactive cell's private names complete as it spells them (never mangled, never another cell's)", priv);
  await py("a·private = 42");
  await tab("cpython", "a·pri", "a·private");
  await tab("cpython", "math.__cl", "math.__class__");
  await tab("cpython", "from math import sin, sq", "from math import sin, sqrt");
  const multi = await ask("cpython", "from math import sin, pri");
  check(Array.isArray(multi.matches) && !multi.matches.includes("print"), "Python: from math import sin, pri offers no builtin", multi);
  await py("globals().update({'wide_a' + str(i): i for i in range(500)})\nwide_b = 9");
  await tab("cpython", "wide_", "wide_");
  // Keep 4.5 million base-class visits in the unbounded lookup. A 3000-deep
  // hierarchy can overflow Pyodide's Wasm stack during garbage collection
  // (even during an unrelated SciPy import). Walk a shallower chain more times.
  const hierarchy = `B = type('B0', (), {})
for i in range(300): B = type('B', (B,), {})
deep = B()
deep.s = deep`;
  const longLookup = "deep" + ".s".repeat(15000) + ".x";
  await py(hierarchy);
  const tz = Date.now(), huge = await ask("cpython", longLookup), hugeMs = Date.now() - tz;
  const afterHuge = await within("cpython", "1 + 1", 30000), allMs = Date.now() - tz;
  await py("del B, deep");
  // (completing changes nothing in the session, whatever its path (a match, a refused receiver, nothing past a hook,
  //  interrupted by the bound): every global, the same object, _ and sys.modules' names as they were)
  await py(`import sys as sys_snap
def __snap():
    g = globals()
    return ({k: g[k] for k in g if k != "__snapped"}, set(sys_snap.modules), g.get("_"), g.get("__"))
${hierarchy}
__snapped = __snap()`);
  for (const line of ["math.sq", "my_l", "c.child.upp", "pobj.name.fg", "_.up", longLookup]) await ask("cpython", line);
  const pySame = await py("(lambda s: (s[0].keys() == __snapped[0].keys() and all(s[0][k] is __snapped[0][k] for k in s[0]), s[1] == __snapped[1], s[2] is __snapped[2], s[3] is __snapped[3]))(__snap())");
  check(J(pySame.disp) === J(["(True, True, True, True)"]), "Python: completing (a match, a refused receiver, one interrupted by the bound) leaves every global, _ and sys.modules as they were", pySame);
  await py("del __snapped, B, deep");
  // (interrupted from 1 s on, as Pyodide next checks its interrupt buffer: within the kernel's 2 s deadline; unbounded,
  //  this lookup takes over 30 s)
  check(huge.matches === undefined && hugeMs < 2100 && allMs < 3000 && J(afterHuge.disp) === J(["2"]), "Python: completion is bounded (KeyboardInterrupt from 1 s on): unavailable, and the next run isn't held up", { huge, hugeMs, allMs, afterHuge });
  const e = await py('x = 2\nraise ValueError("boom")');
  check(e.info?.error === true && /^\[err\]Traceback \(most recent call last\):\n  File "<cell>", line 2/.test(e.out) && !/_pyodide|_base\.py/.test(e.out), "Python: an error fails the run, its traceback from the cell on", e);
  const shifted = await py("\n\n1/0");
  check(shifted.info?.error && shifted.out.includes('File "<cell>", line 3'), "Python: leading blank lines count in a traceback", shifted);
  const recordSource = "with open('rows.txt', 'a') as f: print('row', file=f)\nimport importlib\nparser = importlib.import_module('bs4')";
  await ev(`store.create("/lesson/record.py", { content: ${J(recordSource)} }).then(() => true)`);
  const record = await py("import record");
  const rows = await ev('text("/lesson/rows.txt").catch(() => null)');
  check(record.info?.error === false && rows === "row\n", "Python: one import saves exactly one row across a dynamic dependency", [record, rows]);
  // A module can itself raise a named import error even when the dependency exists.
  const brokenSource = "print('load once')\nraise ModuleNotFoundError('initialization failed', name='bs4')";
  await ev(`store.create("/lesson/broken.py", { content: ${J(brokenSource)} }).then(() => true)`);
  const broken = await py("import broken");
  check(broken.info?.error && broken.out.startsWith("load once\n[err]") && broken.out.includes("ModuleNotFoundError: initialization failed"), "Python: a failing loader is never replayed", broken);
  const dynamic = await py("import importlib; importlib.import_module('yaml').safe_load('42')");
  check(dynamic.disp[0] === "42", "Python: dynamic import loads a locked package", dynamic);
  const latin = await py("from pathlib import Path\nPath('latin.py').write_bytes('# coding: latin-1\\ns = \"é\"'.encode('latin-1'))");
  const encoded = await py("from latin import s; s");
  check(!latin.info?.error && encoded.disp[0] === "'é'", "Python: workspace source encoding is respected", [latin, encoded]);
  const g = await py('repr = "summary"\nglobals = {}\n__sb_v = 1\n42'), g2 = await py("__sb_v + 1");
  check(J(g.disp) === J(["42"]) && J(g2.disp) === J(["2"]), "Python: the person's globals rebind repr, globals and __sb_v without breaking a run", [g, g2]);
  await py("del repr, globals");
  await py("_tmp = 1\ndef get_tmp(): return _tmp", { cell: "c1", mangle: true, above: [] });
  await py("_tmp = 2", { cell: "c2", mangle: true, above: ["c1"] });
  const p1 = await py("get_tmp()", { cell: "c3", mangle: true, above: ["c2", "c1"] });
  const p2 = await py("_tmp", { cell: "c4", mangle: true, above: ["c3", "c2", "c1"] });
  const p3 = await py("def _h(): pass\n_h.__name__", { cell: "c5", mangle: true, above: [] });
  const pm = await py("match [1, 2, 3]:\n    case [_first, *_rest]:\n        pass\n_first, _rest", { cell: "c8", mangle: true, above: [] });
  const pm2 = await py("_first", { cell: "c9", mangle: true, above: [] });
  check(J(pm.disp) === J(["(1, [2, 3])"]) && /NameError: name '_first' is not defined/.test(pm2.out), "Python: names a match pattern binds are private too", [pm, pm2]);
  // (only the module's names: a parameter, a keyword argument, a class's attribute and a function's local stay as written)
  const kw = await py("def f(_x=0, **kw):\n    return _x\nf(_x=42)", { cell: "c11", mangle: true, above: [] });
  const ca = await py("class Limits:\n    _default = 42\ngetattr(Limits, '_default', 0)", { cell: "c12", mangle: true, above: [] });
  const gl = await py("_g = 5\ndef h():\n    _loc = 1\n    return _g + _loc\nh()", { cell: "c13", mangle: true, above: [] });
  check(J(kw.disp) === J(["42"]) && J(ca.disp) === J(["42"]) && J(gl.disp) === J(["6"]), "Python: only the module's private names are the cell's (parameters, keyword arguments, class attributes and locals as written)", [kw, ca, gl]);
  // (a class's own names in its annotations, read when they are evaluated: the class's namespace, else the module's)
  const an = await py("from dataclasses import dataclass, fields\nfrom typing import TYPE_CHECKING\n_kind = str\n@dataclass\nclass C:\n    if TYPE_CHECKING: _kind = int\n    x: _kind\nclass D:\n    _kind = int\n    y: _kind\n(fields(C)[0].type is str, D.__annotations__['y'] is int)", { cell: "c14", mangle: true, above: [] });
  check(J(an.disp) === J(["(True, True)"]), "Python: a class's names in its annotations, read when evaluated (the class's if bound there, else the module's)", an);
  // (widgets: Sagebrush's own, drawn by the page; a move runs the function again and reports the globals it changed)
  const wi = await py("from ipywidgets import interact, IntSlider\n@interact(n=(1, 10))\ndef sq(n=3):\n    print('square', n * n)\nt = IntSlider(2, 0, 10)\nt");
  const ids = (wi.interacts ?? []).map((s) => s.id);
  const initial = await ev("areas");
  const mv = await ev(`move(${J(ids[0])}, { n: 7 })`);
  const mt = await ev(`move(${J(ids[1])}, { _w0: 8 })`);
  const tv = await py("t.value");
  check(ids.length === 2 && ids.every((x) => /^f\d+$/.test(x)) && /square 9/.test(initial[ids[0]]?.out), "Python: widgets drawn (an @interact and a slider), their ids the fallback's", { ids, wi });
  check(/square 49/.test((await ev("areas"))[ids[0]]?.out) && J(mt.info?.names) === J(["t"]) && J(tv.disp) === J(["8"]), "Python: a move runs the function again, sets the widget's value, and reports the global that holds it", { mv, mt, tv });
  // A move queued between two cells must see the first save and finish its own save before the next snapshot.
  await py("from pathlib import Path\nt.observe(lambda c: Path('moved.txt').write_text(Path('start.txt').read_text() + str(c['new'])), names='value')");
  const [, movedFile, readBack] = await ev(`Promise.all([exec("cpython", "Path('start.txt').write_text('value=')"), move(${J(ids[1])}, { _w0: 6 }), exec("cpython", "Path('moved.txt').read_text()")])`);
  check(movedFile.info?.names?.includes("t") && movedFile.info.files?.writes.includes("/lesson/moved.txt") && readBack.disp[0] === "'value=6'", "Python: widget callbacks share the project save queue and report changed names", { movedFile, readBack });
  const se = await py("1/0", { cell: "c10", mangle: true, above: [], scoped: { "": "x" } });
  check(se.out.length < 400 && /ZeroDivisionError/.test(se.out), "Python: an empty scoped name changes nothing", se);
  check(J(p1.disp) === J(["1"]) && /NameError: name '_tmp' is not defined\n$/.test(p2.out) && J(p3.disp) === J(["'_h'"]), "Python: a cell's private names are its own, shown as written (and no other cell's spelling suggested)", [p1, p2, p3]);
  // (above, nearest first: c4 raised (showed nothing), c3 showed 1)
  const o1 = await py("_ * 10", { cell: "c6", mangle: true, above: ["c4", "c3"] });
  await py("2 + 3");
  const o2 = await py("_ * 2");
  check(J(o1.disp) === J(["10"]), "Python: _ is the value shown by the nearest cell above that showed one", o1);
  check(J(o2.disp) === J(["10"]), "Python: outside the reactive notebook, _ is the last value shown", o2);
  const sc = await py("def fʹ2(): pass\nfʹ2.__name__", { cell: "c7", mangle: true, above: [], scoped: { "fʹ2": "f" } });
  check(J(sc.disp) === J(["'f'"]), "Python: page-order scoping's names shown as written", sc);
  // Exercise IPython syntax before the first import of the plotting stack.
  const inline = await py("%matplotlib inline\nimport matplotlib.pyplot as plt\nplt.plot([1, 4])\nplt.show()");
  check(J(inline.disp) === J(["PNG"]) && !inline.info?.error, "Python: %matplotlib inline with a plot", inline);
  check(inline.out === "", "Python: plt.show() is quiet", inline);
  const warning = await py("import warnings\nwarnings.warn('keep this warning', UserWarning)");
  check(warning.out.includes("UserWarning: keep this warning"), "Python: unrelated UserWarnings still reach stderr", warning);
  const similar = await py("import warnings; warnings.warn('FigureCanvasAgg is non-interactive but I still need this', UserWarning)");
  check(similar.out.includes("UserWarning: FigureCanvasAgg is non-interactive but I still need this"), "Python: preserve a warning sharing the Agg prefix", similar);
  const auto = await py("%load_ext autoreload\n%reload_ext autoreload\n%autoreload 2\n%matplotlib\n17");
  check(J(auto.disp) === J(["17"]), "Python: autoreload magics and bare %matplotlib", auto);
  const help = await py("len?"), more = await py("len??");
  check([help, more].every((r) => r.out.includes("Signature: len(obj, /)") && r.out.includes("Return the number of items in a container.") && !r.info?.error), "Python: IPython help and detailed help", [help, more]);
  const getter = await py("events=[]\nclass A:\n    @property\n    def value(self):\n        \"\"\"Inspect the value.\"\"\"\n        events.append(42)\n        return 42\na=A()\na.value?");
  const events = await py("events");
  check(getter.out.includes("Type: property") && getter.out.includes("Inspect the value.") && events.disp[0] === "[]", "Python: property help leaves the getter untouched", [getter, events]);
  const privateHelp = await py("_helper=len\n_helper?", { cell: "help", mangle: true, above: [] });
  check(privateHelp.out.includes("Return the number of items in a container.") && !privateHelp.info?.error, "Python: help resolves a cell-private name", privateHelp);
  const notFound = await py("x_undefined?");
  check(notFound.out === "Object `x_undefined` not found.\n" && notFound.info?.error === false, "Python: missing help target succeeds with a message", notFound);
  const unknown = await py("%made_up 3"), block = await py("%%made_up\npass");
  check([unknown, block].every((r) => r.info?.error && /magic %%?made_up isn't available in this runtime/.test(r.out)), "Python: unsupported magics name the magic", [unknown, block]);
  const shell = await py("ip = get_ipython()\nip.run_line_magic('matplotlib', 'inline')\nip.run_cell_magic('matplotlib', 'inline', 'answer = 42')\nip.user_ns is globals(), answer");
  check(J(shell.disp) === J(["(True, 42)"]), "Python: get_ipython and the cell namespace", shell);
  await ev('window.prompts = []; window.confirm = (msg) => { prompts.push(msg); return false; }; true');
  const denied = await py("!pip install snowballstemmer"), deniedMagic = await py("%pip install snowballstemmer");
  check([denied, deniedMagic].every((r) => r.info?.error && /confirm the Python install/.test(r.out) && !r.out.includes("SyntaxError")) && await ev('requests.length === 0 && prompts.length === 2 && prompts.every(m => m.includes("unreviewed code") && m.includes("snowballstemmer"))'), "Python: pip needs explicit approval and warns", [denied, deniedMagic]);
  const conditional = await py("if True:\n    !pip install snowballstemmer\nprint('done')");
  check(conditional.info?.error && conditional.out.includes("confirm the Python install") && !conditional.out.includes("done") && await ev("prompts.length === 3 && requests.length === 0"), "Python: conditional pip waits for the existing consent decision", conditional);
  await ev("window.confirm = () => true; true");
  const allowed = await py("!pip install snowballstemmer==3.2.1\nimport snowballstemmer\nsnowballstemmer.stemmer('english').stemWord('playing')");
  check(J(allowed.disp) === J(["'play'"]) && !allowed.info?.error && await ev('requests.some(u => u.endsWith(".whl"))'), "Python: confirmed pip install through micropip", allowed);
  await ev("window.confirm = () => false; requests.length = 0");
  const again = await py("%pip install snowballstemmer");
  check(again.info?.error && again.out.includes("confirm the Python install") && await ev("requests.length === 0"), "Python: consent ends with the install", again);
  await ev("delete window.confirm");
  const absent = await py("import missing_course_package");
  check(absent.info?.error && absent.out.endsWith("ModuleNotFoundError: No module named 'missing_course_package'\n") && await ev("requests.length === 0"), "Python: an unknown import never asks for a free-form install", absent);
  // Write the helper in the runtime workspace. Only the second cell imports it.
  const write = await py("from pathlib import Path\nimport sys\nassert 'scipy' not in sys.modules\nevents = []\nPath('course_helper.py').write_text('import scipy.special as sp\\ndef count(n):\\n    return int(sp.factorial(n))\\n')");
  const indirect = await py("events.append(1)\nimport course_helper\nevents, course_helper.count(5)");
  check(!write.info?.error && J(indirect.disp) === J(["([1], 120)"]), "Python: a workspace module imports SciPy without replaying the cell", [write, indirect]);
  const detailed = await py("course_helper.count??");
  check(detailed.out.includes("Source: def count(n):") && detailed.out.includes("return int(sp.factorial(n))"), "Python: detailed help includes workspace source", detailed);
  const shim = await py("import numba\nfrom numba import njit, jit, prange, vectorize\nfrom numba.typed import List, Dict\n@njit\ndef squares(n):\n    s = 0\n    for i in prange(n): s += i*i\n    return s\n@vectorize(['int64(int64)'])\ndef twice(i): return i*2\nd = Dict()\nd['a'] = jit()(squares)(5)\n'compatibility shim' in numba.__doc__, d, twice(List([2,3])).tolist()");
  check(J(shim.disp) === J(["(True, {'a': 30}, [4, 6])"]), "Python: numba compatibility shim, njit loop, typed containers and vectorize", shim);
  check((shim.out.match(/no JIT compilation/g) ?? []).length === 1, "Python: the numba shim says once, on import, that it doesn't compile", shim.out);
  const numbaAgain = await py("import numba\nfrom numba import njit\n@njit\ndef one(): return 1\none()");
  check(!numbaAgain.out.includes("no JIT compilation") && J(numbaAgain.disp) === J(["1"]), "Python: …and says nothing on a later import or call", numbaAgain);
  const reload = await py("import numba, importlib\nimportlib.reload(numba)");
  check(reload.info?.error === false && !reload.out.includes("no JIT compilation"), "Python: explicit reload does not repeat the numba notice", reload);
  const half = await py("@vectorize(['float64(int64)'])\ndef half(x): return 0 if x == 0 else x/2\nhalf([0,1,2]).tolist()");
  check(half.disp[0] === "[0.0, 0.5, 1.0]", "Python: vectorize honors the declared output even after an integer zero", half);
  const empty = await py("import numpy as np\ny = half(np.array([], dtype=np.int64))\ny.dtype.name, y.tolist()");
  check(empty.disp[0] === "('float64', [])", "Python: vectorize knows the dtype of an empty result", empty);
  const cast = await py("@vectorize(['float64(float64)'])\ndef increment(x): return x + 1\nincrement(np.array([2**53 + 1], dtype=np.int64)).tolist()");
  check(cast.disp[0] === "[9007199254740992.0]", "Python: vectorize casts inputs before calling the function", cast);
  const unsafeCast = await py("half([1.5])");
  check(unsafeCast.info?.error && unsafeCast.out.includes("TypeError:"), "Python: vectorize refuses unsafe input casts", unsafeCast);
  const npMasked = await py("import io\n@vectorize(['float64(float64)'])\ndef dbl(x): return 2*x\nm = dbl(np.ma.masked_equal([1., -999., 3.], -999.))\ng = dbl(np.genfromtxt(io.StringIO('1,\\n3,4'), delimiter=',', usemask=True))\n(m.tolist(), float(m.mean()), g.tolist(), float(g.sum()))");
  check(npMasked.disp[0] === "([2.0, None, 6.0], 4.0, [[2.0, None], [6.0, 8.0]], 16.0)", "Python: vectorize keeps NumPy masks (masked_equal and genfromtxt usemask), the missing element and the aggregate as Numba's", npMasked);
  const overload = await py("from numba import float64, int64\n@vectorize([float64(float64), int64(int64)])\ndef identity(x): return x\nidentity([1]).dtype.name, half(1).item()");
  check(overload.disp[0] === "('float64', 0.5)", "Python: vectorize selects the first safe signature and handles scalars", overload);
  check(await ev('!requests.some(u => u.endsWith(".whl"))'), "Python: neither plotting wheel loads before import");
  await ev("window.corrupt = true");
  const corrupt = await py("import seaborn");
  check(corrupt.info?.error && corrupt.out.includes("failed its SHA-256 check"), "Python: changed wheel bytes are refused before unpacking", corrupt);
  await ev("window.corrupt = false");
  const sns = await py("import seaborn as sns\nsns.histplot([1, 1, 2, 3], bins=3)\nsns.__version__");
  check(J(sns.disp) === J(["'0.13.2'", "PNG"]), "Python: seaborn histogram", sns);
  const px = await py("import plotly.express as px\nimport plotly\nfig = px.scatter(x=[1, 2], y=[4, 3])\nplotly.__version__, type(fig).__name__, fig.data[0].type, fig.data[0].y.tolist()");
  check(J(px.disp) === J(["('7.2.0', 'Figure', 'scatter', [4, 3])"]), "Python: Plotly Express scatter figure", px);
  const input = await py("input('Name? ')");
  check(input.info?.error && /RuntimeError: input\(\) is unavailable.*no stdin channel/.test(input.out), "Python: input explains the missing stdin channel", input);
  const np = await py("import numpy as np\nimport matplotlib.pyplot as plt\nplt.plot(np.arange(4))\nint(np.arange(4).sum())");
  check(J(np.disp) === J(["6", "PNG"]) && !np.info?.error, "Python: NumPy, and a matplotlib figure as PNG", np);
  const imported = await py("from IPython import get_ipython; get_ipython().user_ns is globals()");
  const afterImport = await py("%matplotlib inline");
  check(imported.disp[0] === "True" && !afterImport.info?.error, "Python: imported shell accessor shares the cell namespace", [imported, afterImport]);
  await py("kept = 7");
  const loop = ev('(async () => { const a = exec("cpython", "n = 0\\nwhile True:\\n    n += 1"), b = exec("cpython", "print(\\"queued\\")"); await new Promise((r) => setTimeout(r, 1500)); K.interrupt(); return [await a, await b]; })()');
  const [l1, l2] = await loop;
  const kept = await py("kept, n > 0");
  check(l1.info?.interrupted === true && /KeyboardInterrupt/.test(l1.out) && l2.info?.interrupted === true && l2.out === "" && J(kept.disp) === J(["(7, True)"]), "Python: Stop raises KeyboardInterrupt, the queued run skipped, every variable kept", [l1, l2, kept]);
  // The notebook cancels a dirty interact on interrupted:true. Check the worker's flag
  // separately from the page's pending change (test-widgets.mjs).
  const spin = await py("history=[]\n@interact(n=(1,10))\ndef spin(n=1):\n    history.append(n)\n    print(n)\n    while n == 2: pass");
  const spinId = spin.interacts?.[0]?.id;
  const stopped = await ev(`(async () => {
    const pending = move(${J(spinId)}, { n: 2 });
    for (let i = 0; i < 100 && !areas[${J(spinId)}]?.out.includes("2"); i++) await new Promise(r => setTimeout(r, 30));
    K.interrupt();
    return pending;
  })()`);
  const history = await py("history");
  check(stopped.info?.interrupted === true && !stopped.info.error && J(history.disp) === '["[1, 2]"]', "CPython 5: interrupted interact keeps history and reports Stop", { stopped, history });
  const slp = await ev('(async () => { const a = exec("cpython", "import time\\ntime.sleep(60)"); await new Promise((r) => setTimeout(r, 1500)); K.interrupt(); return await a; })()');
  const fresh = await py("'kept' in globals()");
  check(typeof slp.stopped === "string" && J(fresh.disp) === J(["False"]), "Python: a run Stop can't interrupt (time.sleep) is restarted 2 s later, the runtime fresh", [slp, fresh]);

  // The old first id (ids[0]) and this slider both have runtime id 1.
  const newSlider = await py("from ipywidgets import IntSlider\nfresh_slider=IntSlider(3)\nfresh_slider");
  const gone = await ev(`move(${J(ids[0])}, { _w0: 8 })`);
  const current = await py("fresh_slider.value");
  check(newSlider.interacts?.length === 1 && newSlider.interacts[0].id !== ids[0] && /gone/.test(gone.out) && J(current.disp) === '["3"]', "CPython 6: stale move says gone, restarted slider stays at 3", { gone, current });

  await ev('store.create("/lesson/pkg/__init__.py", { content: "import scipy.special as sp; count=sp.factorial(5)" }).then(() => true)');
  const pkg = await py("import pkg; pkg.count");
  check(["120.0", "np.float64(120.0)"].includes(pkg.disp[0]), "Python: preload a workspace package initializer dependency", pkg);
  // (#17618: a package whose __init__ changed runs again, and its modules with it: each is an attribute of the new one)
  await py("from pathlib import Path; Path('demo17618').mkdir(); Path('demo17618/__init__.py').write_text('version = 1'); Path('demo17618/util.py').write_text('value = 43')");
  const packageRuns = [];
  for (const v of [1, 2]) {
    if (v === 2) await py("Path('demo17618/__init__.py').write_text('version = 2')");
    packageRuns.push((await py("import demo17618.util; demo17618.version, demo17618.util.value")).disp[0]);
  }
  check(J(packageRuns) === J(["(1, 43)", "(2, 43)"]), "Python: a package runs again after its __init__ changes, its modules with it", packageRuns);
  // ---- R (GNU R)
  const r1 = await R('print(1)\ncat("two\\n")\nstop("three")');
  check(r1.info?.error === true && r1.out === "[1] 1\ntwo\n[err]Error: three\n", "R: output before an error kept, the error failing the run", r1);
  await R("my_long_name <- 1; obj <- list(field = 1); calls <- 0; side <- function() { calls <<- calls + 1; obj }");
  await tab("gnur", "my_lo", "my_long_name");
  await tab("gnur", "seq_al", "seq_along");
  await tab("gnur", "stats::rno", "stats::rnorm");
  await tab("gnur", "obj$", "obj$field");
  const arg = await ask("gnur", "x <- rnorm(4, me");
  check(arg.prefix === "me" && arg.matches?.includes("mean="), "R: function argument completion", arg);
  await R(`custom <- function(unique_arg) NULL
makeActiveBinding("active_fn", function() { calls <<- calls + 1; custom }, globalenv())
delayedAssign("lazy_fn", { calls <<- calls + 1; custom })
path_before <- search()`);
  await tab("gnur", "custom(unique_ar", "custom(unique_arg=");
  await ask("gnur", "active_fn(unique_ar");
  await ask("gnur", "lazy_fn(unique_ar");
  check((await R("calls == 0 && identical(search(), path_before)")).out === "[1] TRUE\n", "R: argument lookup leaves active and delayed bindings and the search path alone");
  await R("calls <- 0");
  const unsafe = await ask("gnur", "side()$fi");
  check(unsafe.matches?.length === 0 && (await R("calls")).out === "[1] 0\n", "R: a call before $ is not run", unsafe);
  // (a $ method that loops: completion stops it within R's 1 s limit, answers nothing, and R stays usable)
  await R('slow <- structure(list(a = 1), class = "slowc")\n.DollarNames.slowc <- function(x, pattern) { repeat {} }');
  const t0 = Date.now(), loopy = await ask("gnur", "slow$");
  const after = await R("1 + 1");
  check(loopy.matches === undefined && Date.now() - t0 < 2500 && after.out === "[1] 2\n" && !after.info?.error, "R: a looping .DollarNames method is stopped by the 1 s bound (unavailable) and R stays usable", { loopy, ms: Date.now() - t0, after });
  await tab("gnur", "slow$", "slow$    ");
  // (the reviews of 2f445331 and 0e78b7c3)
  await R('y <- 42; busy <- structure(list(field = 1), class = "busy")\n.DollarNames.busy <- function(x, pattern = "") { try(Sys.sleep(1.5), silent = TRUE); repeat {} }');
  const tc = Date.now(), caught = await ask("gnur", "busy$"), yRun = await within("gnur", "y", 6000);
  check(caught.matches === undefined && yRun.out === "[1] 42\n" && Date.now() - tc < 5000, "R: a method that catches the bound (try) and keeps looping is still stopped; the next run finishes", { caught, yRun, ms: Date.now() - tc });
  if (yRun.late) await ev("K.interrupt()");
  await R('oops <- structure(list(field = 1), class = "oops")\n.DollarNames.oops <- function(x, pattern = "") stop("oops")');
  await tab("gnur", "oops$f", "oops$f    ");
  await R("setTimeLimit(elapsed = 0.4); unique_testvar <- 123");
  await tab("gnur", "unique_testv", "unique_testvar");
  const lim = await R("Sys.sleep(0.9); 42");
  await R("setTimeLimit(elapsed = Inf)");
  check(/reached elapsed time limit/.test(lim.out) && lim.info?.error === true, "R: Tab leaves the person's own time limit as it was", lim);
  await R('v <- 1; delayedAssign("lazy", list(field = v))\nact_calls <- 0; makeActiveBinding("act", function() { act_calls <<- act_calls + 1; list(field = 1) }, globalenv())');
  await tab("gnur", "lazy$fi", "lazy$fi");
  await ask("gnur", "act$fi");
  const lz = await R("v <- 2; lazy$field"), ac = await R("act_calls");
  check(lz.out === "[1] 2\n" && ac.out === "[1] 0\n", "R: completing $ never forces a delayed assignment or calls an active binding (lazy$fi, act$fi)", [lz, ac]);
  await R("f7 <- function(x, unique_arg = 1) x");
  const named = await ask("gnur", "f7(x=unique_ar");
  check(Array.isArray(named.matches) && !named.matches.includes("unique_arg="), "R: f7(x=unique_ar is a value, not an argument name", named);
  await tab("gnur", "f7(c(1), unique_ar", "f7(c(1), unique_arg=");
  const nested = [await ask("gnur", "rnorm(length(y), me"), await ask("gnur", "rnorm(sqrt(4), me"), await ask("gnur", "mean(c(1,2), tr")];
  check(nested[0].matches?.includes("mean=") && nested[1].matches?.includes("mean=") && nested[2].matches?.includes("trim="), "R: argument names after nested calls (rnorm(length(y), me, rnorm(sqrt(4), me, mean(c(1,2), tr)", nested);
  await R('qcalls <- 0; qx <- structure(list(field = 1), class = "slowq")\n.DollarNames.slowq <- function(x, pattern = "") { qcalls <<- qcalls + 1; Sys.sleep(1.3); "field" }');
  const qr = await ev(`(async () => {
    const t0 = Date.now(), a = K.ask({ complete: "qx$" }, "gnur", {});
    await new Promise((r) => setTimeout(r, 100));
    const t1 = Date.now(), b = await K.ask({ complete: "qx$" }, "gnur", {}), bMs = Date.now() - t1;
    await a;
    const r = await exec("gnur", "qcalls");
    return { b, bMs, r, ms: Date.now() - t0 };
  })()`);
  check(J(qr.b) === "{}" && qr.bMs < 300 && qr.r.out === "[1] 1\n" && qr.ms < 2500, "R: a second question while one runs is declined at once: one lookup, and the next run isn't held up", qr);
  // (completing changes nothing in the session, whatever its path: a match, an error, a timeout in Sys.sleep, one in
  //  repeat {}, one that try() catches: every global (i, .Random.seed), options() and the search path as they were)
  await R(`i <- c(2, 4); set.seed(7); sess_mode <- "ok"
sess <- structure(list(field = 1), class = "sess")
.DollarNames.sess <- function(x, pattern = "") switch(sess_mode, ok = "field", err = stop("e"), sleep = { Sys.sleep(3); "field" }, loop = repeat {}, tried = { try(Sys.sleep(1.5), silent = TRUE); repeat {} })
sess_state <- function() {
  e <- globalenv()
  n <- sort(ls(e, all.names = TRUE))
  n <- n[!vapply(n, bindingIsActive, NA, e) & n != ".sess_snap"]
  list(n, mget(n, envir = e), options(), search())
}
invisible(sess_state())`);
  const sessKept = [];
  for (const path of ["ok", "err", "sleep", "loop", "tried"]) {
    await R(`sess_mode <- "${path}"; .sess_snap <- sess_state()`);
    await ask("gnur", "sess$f");
    const same = await within("gnur", "c(identical(sess_state(), .sess_snap), identical(i, c(2, 4)), identical((11:15)[i], c(12L, 14L)))", 8000);
    sessKept.push([path, same.out ?? same]);
    if (same.late) await ev("K.interrupt()");
  }
  check(sessKept.every(([, out]) => out === "[1] TRUE TRUE TRUE\n"), "R: completing (a match, an error, a timeout in Sys.sleep or repeat {}, one try() catches) leaves the session as it was: i, .Random.seed, every global, options(), search()", sessKept);
  await R('for (i in 1:501) assign(paste0("many_", i), i)');
  check((await ask("gnur", "many_")).matches?.length === 500, "R: at most 500 names");
  const r2 = await R('f <- function(v) stop("bad v")\nf(1)');
  check(r2.out === "[err]Error in f(1): bad v\n", "R: an error in a function says its call", r2);
  const r3 = await R('message("informational"); 42L');
  check(r3.info?.error === false && r3.out === "[err]informational\n[1] 42\n", "R: a message isn't an error", r3);
  const r4 = await R('warning("careful"); 1');
  check(r4.out === "[err]Warning message: careful\n[1] 1\n" && !r4.info?.error, "R: a warning as R says it", r4);
  const r5 = await R("y <- 5\nplot(1:3)");
  check(J(r5.disp) === J(["PNG"]), "R: a base plot as PNG", r5);
  const repos = await R('identical(getOption("repos"), c(CRAN = "https://repo.r-wasm.org/")) && identical(getOption("webr_pkg_repos"), "https://repo.r-wasm.org/")');
  check(repos.out === "[1] TRUE\n", "R: both repository options name only the webR binary repository", repos);
  // The attached loaders have base's signatures. Namespace lookup stays in base.
  // Stock webR 0.6.1 loading, including nonstandard evaluation and invisible results.
  for (const [code, expected] of [
    ["identical(formals(library), formals(base::library)) && identical(formals(require), formals(base::require)) && identical(requireNamespace, base::requireNamespace)", "[1] TRUE\n"],
    ['do.call(function() warning("careful"), list())', "[err]Warning message: careful\n"],
    ['stats <- "splines"; library(stats, character.only=TRUE); print("package:splines" %in% search())', "[1] TRUE\n"],
    ['stats <- "grid"; print(require(stats, character.only=TRUE, quietly=TRUE)); print("package:grid" %in% search())', "[1] TRUE\n[1] TRUE\n"],
    ["local({ f <- function(...) library(...); f(stats, logical.return=TRUE) })", "[1] TRUE\n"],
    ["identical(withVisible(library())$visible, withVisible(base::library())$visible)", "[1] TRUE\n"],
    ["is.matrix(library()$results)", "[1] TRUE\n"],
    ['class(library(help="stats"))', '[1] "packageInfo"\n'],
    ['library(package="stats", logical.return=TRUE)', "[1] TRUE\n"],
    ['print(require(package="stats", quietly=TRUE))', "[1] TRUE\n"],
    ["library(stats, verbose=TRUE, logical.return=TRUE)", "[err]Warning message in library(stats, verbose = TRUE, logical.return = TRUE): package ‘stats’ already present in search()\n[1] TRUE\n"],
    ['if (!requireNamespace("sagebrushNoSuchPkg", quietly=TRUE)) print("fallback")', '[1] "fallback"\n'],
    ['print(requireNamespace("sagebrushNoSuchPkg", quietly=TRUE))', "[1] FALSE\n"],
    ["print(require(sagebrushNoSuchPkg, quietly=TRUE))", "[1] FALSE\n"],
    ["library(sagebrushNoSuchPkg, logical.return=TRUE)", "[err]Warning message in library(sagebrushNoSuchPkg, logical.return = TRUE): there is no package called ‘sagebrushNoSuchPkg’\n[1] FALSE\n"],
    ['tryCatch({library(sagebrushNoSuchPkg); "loaded"}, error=function(e) "caught")', '[1] "caught"\n'],
  ]) {
    const result = await R(code);
    check(result.info?.error === false && result.out === expected, "R: " + code, { error: result.info?.error, length: result.out.length });
  }
  const missing = await R("m <- 0; library(sagebrushNoSuchPkg); m <- 1; print(m)");
  const m = await R("m");
  check(missing.info?.error === true && missing.out === "[err]Error in library(sagebrushNoSuchPkg): there is no package called ‘sagebrushNoSuchPkg’\n" && m.out === "[1] 0\n",
    "R: missing library stops the cell before the assignment", [missing, m]);

  const installGlue = async (code) => {
    const before = await R('length(find.package("glue", quiet = TRUE))');
    const install = await R(code);
    const glue = await R('library(glue); glue("a{1+1}")');
    check(before.out === "[1] 0\n" && install.info?.error === false && glue.out === "a2\n", "R: " + code + " installs glue in a fresh library", [before, install, glue]);
  };
  await installGlue('install.packages("glue")');
  const dplyr = await R('install.packages("dplyr", dependencies=TRUE); library(dplyr)');
  const total = await R("data.frame(x = 1:3) |> mutate(y = x * 2) |> summarise(total = sum(y))");
  check(dplyr.info?.error === false && total.out === "  total\n1    12\n", "R: install dplyr with dependencies, mutate and summarise", [dplyr, total]);

  for (const code of [
    'lapply("sagebrushNoSuchPkg", install.packages)',
    'inst <- install.packages; inst("sagebrushNoSuchPkg")',
    'suppressWarnings(install.packages("sagebrushNoSuchPkg"))',
    'install.packages(c("glue", "sagebrushNoSuchPkg"))',
  ]) {
    const [failed, next] = await ev(`Promise.all([exec("gnur", ${J(code + "; print(88)")}, {stopGroup: "install"}), exec("gnur", "print(99)", {stopGroup: "install"})])`);
    check(failed.info?.error === true && failed.out === "[err]Error: Requested package sagebrushNoSuchPkg not found in webR binary repo.\n" && next.skipped && next.out === "",
      "R: Run all stops inside the cell and skips the next after " + code, [failed, next]);
  }
  const caughtInstall = await R('tryCatch({install.packages("sagebrushNoSuchPkg"); "installed"}, error=function(e) "caught")');
  check(caughtInstall.info?.error === false && caughtInstall.out === '[1] "caught"\n', "R: tryCatch handles a failed install", caughtInstall);
  const ordinary = await R('warning(simpleWarning("Requested package example not found in webR binary repo.", quote(install.packages("example"))))');
  check(ordinary.info?.error === false, "R: the same text outside the installer is still just a warning", ordinary);
  const baseMissing = await R("base::library(sagebrushNoSuchPkg)");
  check(baseMissing.info?.error === true && baseMissing.out === "[err]Error in base::library(sagebrushNoSuchPkg): there is no package called ‘sagebrushNoSuchPkg’\n", "R: explicit base::library keeps R's own missing-package error", baseMissing);

  const networkMessage = host => `network access to other sites is off in the browser fallback (${host}); run in desktop R or upload the file`;
  const packages = await R(`pkgs <- c("curl", "httr", "jsonlite", "data.table", "readr", "vroom")
    install.packages(pkgs)
    stopifnot(all(vapply(pkgs, requireNamespace, logical(1), quietly=TRUE)))`);
  check(packages.info?.error === false, "R: install and load URL readers from the allowed repository", packages);
  const localRead = await R(`writeLines(c("v", "42"), "local.csv")
    read.csv("local.csv")$v + read.csv(paste0("file://", normalizePath("local.csv")))$v`);
  check(localRead.out === "[1] 84\n", "R: a local file and its file URL", localRead);
  const allowedRead = await R('length(readLines("https://REPO.R-WASM.ORG:443/", n=1, warn=FALSE))');
  check(allowedRead.out === "[1] 1\n", "R: a repository URL with an explicit default port", allowedRead);

  // Count actual XHR opens (including allowed requests) in this worker until Stop.
  const watch = await R(`invisible(webr::eval_js("self.opens = 0;
    const open = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (...args) {
      self.opens++;
      return open.apply(this, args);
    };
    true"))`);
  check(watch.info?.error === false, "R: watching worker requests", watch);

  // Stock webR 0.6.1, including the conditions seen by R handlers. A URL in an
  // argument does not imply a request, and a failed transfer need not throw.
  const u = "https://blocked.invalid/x.csv";
  const row = async (code, expected, opens = 0) => {
    const result = await R(`local({
      u <- "${u}"; U <- sub("https", "HTTPS", u)
      a <- "https://repo.r-wasm.org/"; f <- paste0("file://", normalizePath("local.csv"))
      describe <- function(e) paste(paste(class(e), collapse="/"), is.null(conditionCall(e)), conditionMessage(e))
      before <- webr::eval_js("self.opens")
      value <- tryCatch({ ${code} }, error=describe)
      cat(value, "XHR", webr::eval_js("self.opens") - before)
    })`);
    check(result.info?.error === false && result.out === `${expected} XHR ${opens}\n`, "R: " + code, result);
  };
  await row(`x <- curl::multi_download(c(f,u), c("y.txt","z.txt"), timeout_ms=100, progress=FALSE)
    c(x$success, file.exists("y.txt"), identical(readLines("y.txt"), readLines("local.csv")))`, "TRUE FALSE TRUE TRUE");
  await row(`failed <- FALSE; curl::curl_fetch_multi(u, fail=function(e) failed <<- TRUE)
    curl::multi_run(); failed`, "TRUE");
  await row('length(readLines(url(a, method=c("default","internal","libcurl","wininet")), n=1, warn=FALSE))', "1", 1);
  await row('con <- file(a, method=c("default","xhr")); c(isOpen(con), length(readLines(con,n=1,warn=FALSE)))', "0 1", 1);
  await row('s <- ""; download.file({s<-paste0(s,"U");a}, {s<-paste0(s,"D");tempfile()}, quiet=TRUE); s', "DU", 1);
  for (const code of ['file("missing.txt","r")', 'readLines("missing.txt")', 'read.csv("missing.txt")'])
    await row(`tryCatch(${code}, warning=describe)`, "simpleWarning/warning/condition FALSE cannot open file 'missing.txt': No such file or directory");
  for (const [code, arg] of [["download.file(u)", "destfile"], ["url()", "description"]])
    await row(code, `getvarError/missingArgError/error/condition FALSE argument "${arg}" is missing, with no default`);
  for (const arg of ["repos=U", "contriburl=U", "repos=u"])
    await row(`suppressWarnings(nrow(available.packages(${arg})))`, "0", 3);
  for (const code of ["url(u)", "base::file(u)"]) await row(`isOpen(${code})`, "FALSE");
  const simple = "simpleError/error/condition FALSE ";
  const connection = simple + `cannot open the connection to '${u}'. See the Javascript console for further information`;
  for (const code of [
    "readLines(url(u,method=NULL))", 'readLines(file(u,open=c(mode="")))', 'url(u, "r")', 'file(u, "r")',
    "readLines(u)", "readLines(url(u))", 'readBin(u, "raw")', "read.csv(u)", "utils::read.csv2(u)",
    "utils::read.table(u)", "utils::read.delim(u)", "utils::read.fwf(u, 1:2)", "utils::read.DIF(u)",
    "utils::read.delim2(u)", "readChar(u, 1)", "dget(u)", "scan(u)", "source(u)", "load(url(u))",
    "readRDS(url(u))", 'file(u, "r", method="xhr")', 'readLines(gzcon(url(u, "rb")))',
    "jsonlite::fromJSON(u)", "jsonlite::read_json(u)",
  ]) await row(code, connection, 1);
  const download = (url) => simple + `download from '${url}' failed`;
  for (const [code, url] of [
    ['download.file(paste0(" ",u), tempfile(), quiet=TRUE)', " " + u],
    ['local({old <- options(download.file.method="libcurl"); on.exit(options(old)); download.file(u, tempfile(), method=NULL, quiet=TRUE)})', u],
    ['utils::download.file(u, tempfile(), "auto", quiet=TRUE)', u],
    ['download.file(u, tempfile(), method="xhr", quiet=TRUE)', u],
    ["download.file(toupper(u), tempfile(), quiet=TRUE)", u.toUpperCase()],
    ["data.table::fread(u)", u],
  ]) await row(`suppressWarnings(${code})`, download(url), 1);
  await row('tryCatch(curl::curl_fetch_memory(u,handle=curl::new_handle(timeout_ms=100)), error=function(e) paste(paste(class(e),collapse="/"),is.null(conditionCall(e))))',
    "curl_error_operation_timedout/curl_error/error/condition FALSE");
  await row(`w <- ""; n <- withCallingHandlers(nrow(available.packages(repos=u, method="libcurl")),
    warning=function(e) {w <<- describe(e); invokeRestart("muffleWarning")}); c(n,w)`,
    `0 simpleWarning/warning/condition TRUE unable to access index for repository ${u}/src/contrib:\n  download.file(method = "libcurl") is not supported on this platform`);
  await row('readLines(url("HTTP://blocked.invalid/x"))', simple + "URL scheme unsupported by this method");
  await row('tryCatch(file("HTTP://blocked.invalid/x","r"), warning=describe)',
    "simpleWarning/warning/condition FALSE cannot open file 'HTTP://blocked.invalid/x': No such file or directory");

  // Only the displayed error changes. Keep download.file's original warning.
  for (const [code, host] of [
    ['readLines("http://Other.INVALID:80/a?b")', "other.invalid"],
    ['read.csv("https://repo.r-wasm.org.invalid/x")', "repo.r-wasm.org.invalid"],
    ['readLines(url("https://repo.r-wasm.org:8443/x"))', "repo.r-wasm.org:8443"],
    [`readLines(url("${u}",method=NULL))`, "blocked.invalid"],
    [`readLines(file("${u}",open=c(mode="")))`, "blocked.invalid"],
  ]) {
    const result = await R(code);
    check(result.info?.error === true && result.out === "[err]Error: " + networkMessage(host) + "\n", "R: explain " + code, result);
  }
  const upper = " HTTP://blocked.invalid/x";
  const downloaded = await R(`download.file("${upper}", tempfile(), quiet=TRUE)`);
  check(downloaded.info?.error === true && downloaded.out ===
    `[err]Warning message in download.file("${upper}", tempfile(), quiet = TRUE): URL ${upper}: Download failed. See the Javascript console for further information\n[err]Error: ${networkMessage("blocked.invalid")}\n`,
    "R: explain a refused download after the warning", downloaded);
  const index = u + "/PACKAGES.rds";
  const imitation = `URL ${index}: Download failed. See the Javascript console for further information`;
  const fake = await R(`tryCatch(readLines("${index}"), error=function(e) NULL)
    stop(errorCondition("${imitation}", class="otherError"))`);
  check(fake.info?.error === true && fake.out === "NULL\n[err]Error: " + imitation + "\n", "R: another error class after a refused read", fake);
  const unrelated = await R(`stop("${imitation}", call.=FALSE)`);
  check(unrelated.info?.error === true && unrelated.out === "[err]Error: " + imitation + "\n", "R: earlier requests cannot relabel a later error", unrelated);
  const unsupported = await R('tryCatch(download.file("https://blocked.invalid/", tempfile(), method="libcurl"), error=function(e) cat(conditionMessage(e)))');
  check(unsupported.out === 'download.file(method = "libcurl") is not supported on this platform\n', "R: unsupported download method retains its own diagnostic", unsupported);
  const blocked = await R('install.packages("digest", repos = "https://blocked.invalid/")');
  check(blocked.info?.error === true && blocked.out === "[err]Error: " + networkMessage("blocked.invalid") + "\n", "R: a blocked repository fails the cell visibly", blocked);
  const [failedRead, skippedRead] = await ev(`Promise.all([exec("gnur", 'read.csv("https://blocked.invalid/x.csv"); print(88)', {stopGroup:"network"}), exec("gnur", "print(99)", {stopGroup:"network"})])`);
  check(failedRead.info?.error === true && failedRead.out === "[err]Error: " + networkMessage("blocked.invalid") + "\n" && skippedRead.skipped,
    "R: a blocked read stops Run all with one line", [failedRead, skippedRead]);
  const blockedCaught = await R('tryCatch({suppressWarnings(install.packages("digest", repos="https://blocked.invalid/")); "installed"}, error=function(e) "caught")');
  check(blockedCaught.info?.error === false && blockedCaught.out === '[1] "caught"\n', "R: an inaccessible repository raises a catchable error even with warnings suppressed", blockedCaught);

  // A long session can fill Resource Timing. Give the next XHR no room in
  // the buffer, even in a fresh worker. Stop below replaces this worker.
  const full = await R(`invisible(webr::eval_js("performance.setResourceTimingBufferSize(0); true"))
    readLines("${index}")`);
  check(full.info?.error === true && full.out === "[err]Error: " + networkMessage(new URL(index).host) + "\n",
    "R: explain a refusal even with a full resource timing buffer", full);
  const stale = await R(`tryCatch(readLines("${u}"), error=function(e) NULL)
    stop("${imitation}", call.=FALSE)`);
  check(stale.info?.error === true && stale.out === "NULL\n[err]Error: " + imitation + "\n",
    "R: neither the earlier refusal nor a different URL in this cell matches", stale);

  // Ask the sandboxed frame itself. A DNS or CORS failure wouldn't prove the policy refused the fetch.
  const frame = (await send("Target.getTargets")).targetInfos.find(t => t.type === "iframe" && t.url.endsWith("/fallback/"));
  const { sessionId } = await send("Target.attachToTarget", { targetId: frame.targetId, flatten: true });
  const refused = await send("Runtime.evaluate", { awaitPromise: true, returnByValue: true, expression: `new Promise(resolve => {
    document.addEventListener("securitypolicyviolation", e => resolve([e.effectiveDirective, e.blockedURI]), { once: true });
    fetch("https://blocked.invalid/").catch(() => {});
    setTimeout(() => resolve(null), 3000);
  })` }, 5000, sessionId);
  check(J(refused.result?.value) === J(["connect-src", "https://blocked.invalid/"]), "fallback: connect-src refuses another HTTPS origin", refused);

  // (Stop during a short R call: restarted at once, so the call never finishes and sets nothing)
  const rs = await ev('(async () => { const a = exec("gnur", "Sys.sleep(1); x80 <- 80L; x80"); await new Promise((r) => setTimeout(r, 300)); K.interrupt(); return await a; })()');
  await new Promise((r) => setTimeout(r, 1500));
  const rs2 = await R("exists(\"x80\")");
  check(typeof rs.stopped === "string" && rs2.out === "[1] FALSE\n", "R: Stop during a short call restarts R at once: the call never finishes", [rs, rs2]);
  await installGlue('install.packages(pkgs="glue", repos="https://repo.r-wasm.org/", dependencies=TRUE)');
  const ri = await ev('(async () => { const a = exec("gnur", "repeat { }"); await new Promise((r) => setTimeout(r, 1500)); K.interrupt(); return await a; })()');
  const ry = await R("y * 2");
  check(typeof ri.stopped === "string" && /object 'y' not found/.test(ry.out), "R: Stop restarts R (webR 0.6.1 can't evaluate again after an interrupt), the runtime fresh", [ri, ry]);
  check(!(await ev("listing()")).includes("/lesson/Rplots.pdf"), "displaying a plot does not create a project PDF");
  // (#18826: a WebAssembly trap in a package's compiled code, which webR 0.6.1 can't go on from: there xml2's parser,
  //  once systemfonts' namespace is loaded, traps with "memory access out of bounds" within a thousand parses)
  await ev("window.restarts = 0; K.on('restart', () => restarts++); 0");
  const depth = "f18826 <- function() sys.nframe(); f18826()";
  const trapSetup = await R('install.packages(c("xml2", "systemfonts")); kept18826 <- 1L'), depthBefore = await R(depth);
  const [trap, behind] = await ev(`Promise.race([Promise.all([exec("gnur", ${J('loadNamespace("systemfonts"); for (i in 1:1000) d <- xml2::read_xml("<a>b</a>"); "survived"')}), exec("gnur", "kept18826 <- 2L")]), new Promise((r) => setTimeout(() => r([{ late: true }, { late: true }]), 120000))])`);
  const restarted = await ev("restarts");
  const afterTrap = await within("gnur", `print(exists("kept18826")); print("systemfonts" %in% loadedNamespaces()); ${depth}`, 120000);
  check(trapSetup.info?.error === false && trap.stopped === "R (webR) stopped with an error: memory access out of bounds. The R session was restarted; run the cells again.\n" &&
    behind.stopped === "Stopped: the runtime restarted after an error in an earlier cell" && behind.out === "" && restarted === 1 && afterTrap.info?.error === false && afterTrap.out === "[1] FALSE\n[1] FALSE\n" + depthBefore.out,
    "R: a WebAssembly trap says so, restarts R and stops the run behind it; the next cell runs on a fresh session", [trapSetup, depthBefore, trap, behind, restarted, afterTrap]);
  // (an R error with a trap's message, or class, raised in the run or thrown out of it, as webR's own error (a
  //  condition whose message can't be made a string as the frame says it): an ordinary error, R's session kept)
  const restartsBefore = await ev("restarts");
  const trapText = await R('kept18826 <- 3L; stop("memory access out of bounds")');
  const thrown = await R('as.character.m18826 <- function(x, ...) stop("memory access out of bounds"); stop(structure(class = c("RuntimeError", "error", "condition"), list(message = structure(list(), class = "m18826"), call = NULL)))');
  const keptR = await R("kept18826");
  check(trapText.info?.error === true && trapText.out === "[err]Error: memory access out of bounds\n" && thrown.info?.error === true && /^\[err\]Error in `as\.character\.m18826\(.*\)`: memory access out of bounds\n$/.test(thrown.out) &&
    trapText.stopped === undefined && thrown.stopped === undefined && keptR.out === "[1] 3\n" && (await ev("restarts")) === restartsBefore,
    "R: an R error with a trap's message or class is an ordinary error: the cell fails, R keeps its session", [trapText, thrown, keptR]);
  // ---- The notebook folder, with a real workspace and both real interpreters.
  const shadow = await R('length <- function(path) max(0L, base::length(path)-1L); writeLines("done","r.txt"); file.exists("r.txt")');
  const persists = await R('rm(length); file.exists("r.txt")');
  check(shadow.out === "[1] TRUE\n" && shadow.info?.files?.writes.includes("/lesson/r.txt") && persists.out === "[1] TRUE\n",
    "R: shadowing length cannot hide a write", [shadow, persists]);
  const masked = await R(`
    length <- list.files <- file.exists <- paste <- names <- file.info <- conditionMessage <- function(...) stop("masked")
    rm <- ls <- intersect <- function(...) stop("masked")
    obsolete <- 1L
    writeLines("saved", "masked.txt")
    message("ok")`);
  const unmasked = await R(`
    base::rm(length, list.files, file.exists, paste, names, file.info, conditionMessage, rm, ls, intersect)
    stopifnot(!exists("obsolete"))
    readLines("masked.txt")`, { forget: ["obsolete"] });
  check(masked.out === "[err]ok\n" && masked.info?.files?.writes.includes("/lesson/masked.txt") && unmasked.out === '[1] "saved"\n',
    "R: bridge helpers use base functions even when several are masked", [masked, unmasked]);

  for (const [run, code, expected] of [
    [py, 'from pathlib import Path; Path("r.txt").write_text("python"); Path(".cache").write_text("cache")', "python"],
    [R, 'writeLines("test","r.txt"); writeLines("cache",".cache")', "test\n"],
  ]) {
    const result = await run(code);
    check(!result.info?.error && J(result.info?.files?.writes) === J(["/lesson/r.txt"]) && await ev('text("/lesson/r.txt")') === expected &&
      !await ev('store.stat("/lesson/.cache").then(Boolean)'), "hidden output skipped alongside " + expected.trim(), result);
  }
  await ev('store.create("/lesson/time:12.csv", { content: "ignored" }).then(() => true)');
  const colonPy = await py("1+1"), colonR = await R("1+1");
  check(colonPy.disp[0] === "2" && colonR.out === "[1] 2\n" && [colonPy, colonR].every(r => !r.info.files.reads.includes("/lesson/time:12.csv")),
    "an unrelated colon name is skipped in both snapshots", [colonPy, colonR]);
  await ev('store.remove("/lesson/time:12.csv").then(() => true)');

  const created = await py('from pathlib import Path; Path("util.py").write_text("v=1"); import util; util.v=25; saved_util=util');
  const state = await py("import util; util.v");
  check(created.info?.files?.writes.includes("/lesson/util.py") && state.disp[0] === "25", "a module created and imported in one cell retains state", [created, state]);
  await ev('store.create("/lesson/sub/helper.py", { content: "answer=43" }).then(() => true)');
  const first = await py("from sub import helper; helper.answer");
  await ev('store.write("/lesson/sub/helper.py", "answer=67").then(() => true)');
  const second = await py("from sub import helper; helper.answer");
  check(first.disp[0] === "43" && second.disp[0] === "67", "from a namespace package imports the changed child", [first, second]);
  const same = await py("import util; util is saved_util");
  check(same.disp[0] === "True", "editing another source preserves the unchanged module object", same);
  await py('Path("util.py").write_text("v=9")');
  const rewritten = await py("import util; util.v");
  check(rewritten.disp[0] === "9", "a cell rewriting an imported source invalidates it on the next run", rewritten);

  const seed = await ev(`(async () => {
    await store.create("/outside.csv", { content: "x\\n404\\n" });
    for (const [name, content] of [["data.csv", "x\\n23\\n"], ["sub/x.csv", "x\\n31\\n"], ["helper.py", "answer = 43"], ["helper.R", "answer <- 47L\\n"]])
      await store.create("/lesson/" + name, { content });
    return listing();
  })()`);
  const pc = await py("import csv\nint(next(csv.DictReader(open('data.csv')))['x'])");
  const rc = await R('read.csv("data.csv")$x');
  check(pc.disp[0] === "23" && rc.out === "[1] 23\n" && pc.info?.files?.reads.includes("/lesson/data.csv") && rc.info?.files?.reads.includes("/lesson/data.csv"), "CSV beside the notebook is a read in both languages", [pc, rc, seed]);
  const ph = await py("import helper\nhelper.answer"), rh = await R('source("helper.R"); answer');
  check(ph.disp[0] === "43" && rh.out === "[1] 47\n", "import and source beside the notebook", [ph, rh]);
  await py("helper.answer += 1");
  const helperAgain = await py("import helper\nhelper.answer");
  check(helperAgain.disp[0] === "44", "an unchanged helper retains module state", helperAgain);
  const sub = await py("import pandas as pd\nint(pd.read_csv('sub/x.csv').x[0])"), rsu = await R('read.csv("sub/x.csv")$x');
  check(sub.disp[0] === "31" && rsu.out === "[1] 31\n", "CSV in a subfolder", [sub, rsu]);
  const pw = await py("pd.DataFrame({'y':[53]}).to_csv('out.csv',index=False)\nimport matplotlib.pyplot as plt\nplt.plot([1,2])\nplt.savefig('fig.png')");
  const rw = await R('write.csv(data.frame(z=59L), "r.csv", row.names=FALSE)');
  check(!pw.info?.error && pw.info?.files?.writes.includes("/lesson/out.csv") && pw.info.files.writes.includes("/lesson/fig.png") && rw.info?.files?.writes.includes("/lesson/r.csv"), "Python writes CSV and PNG, R writes CSV", [pw, rw]);
  const crossR = await R('read.csv("out.csv")$y'), crossP = await py("int(pd.read_csv('r.csv').z[0])");
  check(crossR.out === "[1] 53\n" && crossP.disp[0] === "59", "R reads Python's CSV and Python reads R's", [crossR, crossP]);
  const queued = await ev(`Promise.all([exec("cpython", "import time\\ntime.sleep(0.1)\\nwith open('sub/new.csv', 'w') as f: f.write('v\\\\n103\\\\n')"), exec("gnur", 'read.csv("sub/new.csv")$v')])`);
  check(queued[1].out === "[1] 103\n", "a queued R run waits for Python's save", queued);
  const overwrite = await R('write.csv(data.frame(x=61L), "data.csv", row.names=FALSE)');
  check(!overwrite.info?.error && await ev('text("/lesson/data.csv")') === '"x"\n61\n', "overwrite an existing file", overwrite);
  await ev(`Promise.all([store.write("/lesson/helper.py", "answer = 67"), store.write("/lesson/data.csv", "x\\n71\\n")]).then(() => true)`);
  const edited = await py("import helper\nhelper.answer, int(pd.read_csv('data.csv').x[0])"), er = await R('read.csv("data.csv")$x');
  check(edited.disp[0] === "(67, 71)" && er.out === "[1] 71\n", "same-size external edits are visible on rerun, including imports", [edited, er]);
  for (const path of ["../outside.csv", "/outside.csv"]) {
    const pp = await py(`open('${path}').read()`), rr = await R(`read.csv("${path}")`);
    const refused = await ev(`refused(${J(path)})`);
    check(pp.info?.error && /FileNotFoundError/.test(pp.out) && rr.info?.error && refused && await ev('text("/outside.csv")') === "x\n404\n", `${path} refused on read and write`, [pp, rr, refused]);
  }
  const link = await py("import os\nos.symlink('/tmp', 'link')");
  check(link.info?.error && /symbolic link/.test(link.out), "a runtime symlink is refused", link);
  await ev("window.writable = false");
  const writeDenied = await py("with open('data.csv', 'w') as f: f.write('oops')");
  await ev("window.writable = true");
  check(writeDenied.info?.error && /Permissions/.test(writeDenied.out) && await ev('text("/lesson/data.csv")') === "x\n71\n", "permission still required for overwrites", writeDenied);
  const rlink = await R('invisible(file.symlink("/tmp", "rlink"))');
  check(rlink.info?.error && /symbolic link/.test(rlink.out), "R links are refused before descending", rlink);
  const race = await ev(`(async () => {
    const snap = await filesForTest();
    await store.write("/lesson/data.csv", "x\\n73\\n");
    try { await snap.save([["data.csv", new Uint8Array()]]); } catch (e) { return e.code; }
  })()`);
  check(race === "conflict" && await ev('text("/lesson/data.csv")') === "x\n73\n", "an edit during a run wins over a stale overwrite", race);

  // Same kernel and port, now over the project's FileSync contract. Listing
  // metadata alone must suffice to refuse an oversized file.
  await ev(`(() => {
    project.put("lesson/sub/data.csv", "x\\n79\\n");
    project.put("private.csv", "x\\n0\\n");
    project.put("lesson/link", "hidden");
    const list = project.list.bind(project);
    project.list = async (p) => (await list(p)).map(e => ({ ...e, isSymlink: e.name === "link" }));
    window.inProject = true;
  })()`);
  const projectRun = await py("import os\nopen('shared.csv','w').write('y\\n83\\n')\nos.path.exists('link'), os.path.exists('../private.csv'), open('sub/data.csv').read().splitlines()[1]");
  const projectR = await R('v <- read.csv("shared.csv")$y; write.csv(data.frame(y=v+6L), "shared.csv", row.names=FALSE); v');
  const back = await py("open('shared.csv').read().splitlines()[1]");
  check(projectRun.disp[0] === "(False, False, '79')" && projectR.out === "[1] 83\n" && back.disp[0] === "'89'" &&
    await ev("project.calls.create === 1 && project.calls.writeIfUnchanged === 1"), "project service scopes the folder, omits links and uses exclusive create then checked overwrite", [projectRun, projectR, back]);
  await ev('project.put("Trash/gone.txt", "gone"); window.rootBook = true');
  const rootPy = await py("1+1"), rootR = await R("1+1");
  check(rootPy.disp[0] === "2" && rootR.out === "[1] 2\n" && [rootPy, rootR].every(r => r.info.files.reads.includes("/private.csv") && !r.info.files.reads.includes("/Trash/gone.txt")),
    "a connected root notebook skips Trash before validation", [rootPy, rootR]);
  await ev('window.rootBook = false; project.put("lesson/r.txt", "done")');
  // Select a remote interpreter through the page's router. Only the local
  // interpreter has the notebook's bound file store.
  await ev('store.write("/lesson/r.txt", "done").then(() => select(true))');
  for (const connected of [false, true]) {
    await ev(`window.inProject = ${connected}`);
    const read = (name) => ev(connected ? `new TextDecoder().decode(project.get("lesson/" + ${J(name)}))` : `text("/lesson/" + ${J(name)}).catch(() => null)`);
    const where = connected ? "project" : "workspace";
    const remotePy = await py('open("r.txt").read()'), savedPy = await py('open("remote.txt","w").write("42")');
    const remoteR = await R('readLines("r.txt", warn=FALSE)'), savedR = await R('writeLines("42","remote-r.txt"); file.exists("remote-r.txt")');
    check(remotePy.disp[0] === "'done'" && savedPy.disp[0] === "2" && await read("remote.txt") === "42",
      `remote selected: fallback Python reads and saves ${where} files`, [remotePy, savedPy]);
    check(remoteR.out === '[1] "done"\n' && savedR.out === "[1] TRUE\n" && await read("remote-r.txt") === "42\n",
      `remote selected: fallback R reads and saves ${where} files`, [remoteR, savedR]);
  }
  // Reject in the worker, outside Python's promise handling. Only Pyodide's
  // fatal marker should end a pending run.
  const pyOrdinary = await py(`import asyncio, js
def reject(err):
    js.setTimeout(js.Promise.reject.bind(js.Promise, err), 0)
reject(js.Error.new('ordinary rejection'))
await asyncio.sleep(0.1)
42`);
  check(pyOrdinary.disp[0] === "42", "Python: an ordinary rejected promise leaves the runtime usable", pyOrdinary);
  const fatal = await within("cpython", `err = js.Error.new('runtime failed')
err.js_error.pyodide_fatal_error = True
reject(err)
await asyncio.Future()`, 5000);
  check(fatal.info?.error && fatal.out.includes("runtime failed"), "Python: a fatal runtime rejection ends a pending run", fatal);
  await ev("select(false)");
  await ev(`(() => {
    const list = project.list;
    project.list = async (p) => [{ name: "large.csv", size: 64 * 2 ** 20 + 1, isDir: false }, ...await list(p)];
    window.reads = project.calls.read;
  })()`);
  const big = await py("open('large.csv')"), bigR = await R('read.csv("large.csv")');
  check([big, bigR].every(r => r.info?.error && /large.csv.*64 MiB/.test(r.out)) && await ev("reads === project.calls.read"), "oversized file refused before copying it into either runtime", [big, bigR]);
  await ev("window.ready = false");
  await send("Page.reload");
  for (let i = 0; i < 200 && !(await ev("window.ready === true", 5000).catch(() => false)); i++) await sleep(50);
  const saved = await ev(`(async () => [await listing(), await text("/lesson/out.csv").catch(() => null), await text("/lesson/r.csv").catch(() => null), await store.read("/lesson/fig.png").then(r => [...r.content.slice(0, 8)], () => null)])()`);
  check(["out.csv", "fig.png", "r.csv"].every((n) => saved[0].includes("/lesson/" + n)) && saved[1] === "y\n53\n" && saved[2] === '"z"\n59\n' && J(saved[3]) === J([137,80,78,71,13,10,26,10]), "after page reload: listing, both CSV bodies and the PNG signature", saved);

  // Count webR's requests in the worker itself, including requests served from browser cache.
  // For failure cases redirect just the chosen downloads to the origin blocked by CSP above.
  const freshR = async (block = "") => {
    await ev("K.restart()");
    const setup = await R(`invisible(webr::eval_js('
      globalThis.downloads = [];
      globalThis.blockDownload = "${block}";
      const open = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function(method, url, ...args) {
        if (url.startsWith("https://repo.r-wasm.org/")) {
          downloads.push(url);
          if (blockDownload && url.includes(blockDownload)) url = "https://blocked.invalid/";
        }
        return open.call(this, method, url, ...args);
      }; 0'))`);
    if (setup.info?.error !== false) throw new Error("cannot monitor R downloads");
  };
  const requests = async (part = "") => (await R(`webr::eval_js('downloads.filter(u => u.includes("${part}")).length')`)).out;
  const note = "[err]Downloading webR package: glue\n";
  const rAbsent = "[err]Error in library(glue): there is no package called ‘glue’\n";
  await freshR();
  // Stock webR 0.6.1 (GNU R 4.6.0), before any repository lookup. Exact output
  // pins the number and attribution of warnings as well as the return values.
  for (const [code, out] of [
    ['print(require(stats, lib.loc=stop("lib"), quietly=TRUE))', "[1] TRUE\n"],
    ['print(require(grid, lib.loc=stop("lib"), quietly=TRUE))', "[1] FALSE\n"],
    ["print(require(glue, lib.loc=NULL, quietly=TRUE))", "[1] FALSE\n"],
    ["library(digest, lib.loc=NULL, logical.return=TRUE)", "[err]Warning message in library(digest, lib.loc = NULL, logical.return = TRUE): there is no package called ‘digest’\n[1] FALSE\n"],
    ['library(crayon, character.only="FALSE")', "[err]Error in !character.only: invalid argument type\n"],
    ['print(requireNamespace("crayon", quietly=TRUE))', "[1] FALSE\n"],
    ['print(require(crayon, character.only="FALSE", quietly=TRUE))', "[err]Error in !character.only: invalid argument type\n"],
    ['library(help=stats, character.only="FALSE")', "[err]Error in !character.only: invalid argument type\n"],
    ['library(stats, character.only=quote(message("no")), logical.return=TRUE)', "[err]Error in !character.only: invalid argument type\n"],
    ['local({ n <- 0; tryCatch(library(glue, character.only={n <- n+1; "FALSE"}), error=conditionMessage); print(n) })', "[1] 1\n"],
    ["tryCatch(library(crayon, character.only=NA), error=conditionMessage)", '[1] "missing value where TRUE/FALSE needed"\n'],
    ["tryCatch(library(crayon, character.only=c(FALSE,FALSE)), error=conditionMessage)", '[1] "the condition has length > 1"\n'],
    ["tryCatch(library(crayon, character.only=0), error=conditionMessage)", '[1] "there is no package called ‘crayon’"\n'],
    ['tryCatch(library("crayon", character.only=1), error=conditionMessage)', '[1] "there is no package called ‘crayon’"\n'],
    ["options(warnPartialMatchArgs=TRUE); print(require(stats, quiet=TRUE))", "[err]Warning message in require(stats, quiet = TRUE): partial argument match of 'quiet' to 'quietly'\n[1] TRUE\n"],
    ['library("stats", logical.r=TRUE)', "[err]Warning message in library(\"stats\", logical.r = TRUE): partial argument match of 'logical.r' to 'logical.return'\n[1] TRUE\n"],
    ["local({ f <- function(...) library(...); f(stats, logical.r=TRUE, lib.loc=NULL) })", "[err]Warning message in library(...): partial argument match of 'logical.r' to 'logical.return'\n[1] TRUE\n"],
    ["local({ f <- function(...) library(..., lib.loc=NULL, character.only={FALSE}, logical.return=TRUE); f(stats) })", "[1] TRUE\n"],
    ["getOption('warnPartialMatchArgs'); options(warnPartialMatchArgs=FALSE)", "[1] TRUE\n"],
    ["local({ f <- function(...) library(...); f(stats, lib.loc=NULL, logical.return=TRUE) })", "[1] TRUE\n"],
    ["local({ f <- function(...) class(library(...)); f(help=stats) })", '[1] "packageInfo"\n'],
    ['local({ x <- "stats"; f <- function(...) { x <- "zzz"; library(..., lib.loc=NULL, character.only=TRUE, logical.return=TRUE) }; f(x) })', "[1] TRUE\n"],
    ['library(glue, include.only="x", exclude="x", character.only=stop("c"))', "[err]Error: only one of 'include.only' and 'exclude' can be used\n"],
    ['library(stats, lib.loc=stop("lib"), character.only=stop("c"))', '[err]Error in library(stats, lib.loc = stop("lib"), character.only = stop("c")): lib\n'],
    ['library(glue, verbose=stop("v"))', '[err]Error in library(glue, verbose = stop("v")): v\n'],
    ['library(glue, verbose="FALSE")', "[err]Error in verbose && quietly: invalid 'x' type in 'x && y'\n"],
    ['library(stats, verbose=TRUE, quietly=stop("q"), character.only=stop("c"))', '[err]Error in library(stats, verbose = TRUE, quietly = stop("q"), character.only = stop("c")): q\n'],
    ['library(glue, logical.return=stop("r"))', '[err]Error in library(glue, logical.return = stop("r")): r\n'],
    ['library(glue, logical.return="FALSE")', "[err]Error in !logical.return: invalid argument type\n"],
    ['library(glue, logical.return=TRUE, quietly=stop("q"))', '[err]Error in library(glue, logical.return = TRUE, quietly = stop("q")): q\n'],
    ['print(require(glue, quietly=stop("q")))', '[err]Error in require(glue, quietly = stop("q")): q\n'],
    ['print(require(glue, quietly="FALSE"))', "[err]Error in !quietly: invalid argument type\n"],
    ['print(require(stats, quietly=stop("q")))', "[1] TRUE\n"],
    ['library(stats, quietly=stop("q"), pos=stop("p"), warn.conflicts=stop("w"), include.only=stop("i"), mask.ok=stop("m"), attach.required=stop("a"), help=stop("h"), logical.return=TRUE)', "[1] TRUE\n"],
    ['library(stats, exclude=stop("e"), logical.return=TRUE)', "[1] TRUE\n"],
    ['library(stop("p"), character.only=TRUE)', '[err]Error in library(stop("p"), character.only = TRUE): p\n'],
    ['print(require(stop("p"), character.only=TRUE))', '[err]Error in paste0("package:", package): p\n'],
  ]) {
    const result = await R(code);
    const count = await requests();
    check(result.info?.error === out.startsWith("[err]Error") && result.out === out && count === "[1] 0\n",
      "R: no download for " + code, [result, count]);
  }
  const namespaces = await R(`print(requireNamespace("glue", quietly=TRUE))
    missingPkg <- function(e) inherits(e, "packageNotFoundError")
    print(tryCatch(loadNamespace("glue"), error=missingPkg))
    print(tryCatch(eval(quote(glue::glue("x")), asNamespace("stats")), error=missingPkg))
    length(find.package("glue", quiet=TRUE))`);
  check(namespaces.out === "[1] FALSE\n[1] TRUE\n[1] TRUE\n[1] 0\n" && await requests() === "[1] 0\n",
    "R: namespace probes neither install nor fetch", namespaces);
  const local = await R(`library(splines); library(splines); print(require(stats))
    print(require("bad-name", quietly=TRUE))
    print(tryCatch(library("bad."), error=missingPkg))
    print(require(glue, lib.loc=tempdir(), quietly=TRUE))
    print(tryCatch(library(glue, lib.loc=tempdir()), error=missingPkg))`);
  check(local.out === "[1] TRUE\n[1] FALSE\n[1] TRUE\n[1] FALSE\n[1] TRUE\n" && await requests() === "[1] 0\n",
    "R: installed, attached, invalid names and explicit search paths never fetch", local);

  const stock = await R("print(base::require(sagebrushNoSuchPkg))");
  const unavailable = await R("print(require(sagebrushNoSuchPkg))");
  const caughtLoad = await R(`tryCatch(library(sagebrushNoSuchPkg), error=function(e)
    identical(class(e), c("packageNotFoundError", "error", "condition")) &&
    identical(conditionCall(e), quote(library(sagebrushNoSuchPkg))))`);
  check(unavailable.info?.error === false && unavailable.out === stock.out && stock.out.includes("Warning message in library(") &&
    stock.out.endsWith("there is no package called ‘sagebrushNoSuchPkg’\n[1] FALSE\n") && caughtLoad.out === "[1] TRUE\n" &&
    await requests() === "[1] 1\n", "R: unavailable package keeps require's warning and library's condition and call", [unavailable, caughtLoad]);

  const rAuto = await R('library(glue); glue("a{1+1}")');
  check(rAuto.info?.error === false && rAuto.out === note + "a2\n", "R: library downloads glue once and attaches it", rAuto);
  const repeated = await R("library(glue); print(require(glue))");
  check(repeated.out === "[1] TRUE\n" && await requests() === "[1] 2\n", "R: repeated loads fetch nothing", repeated);
  const fromLibrary = await R('"glue"::"glue"("a{2}")');
  check(fromLibrary.out === "a2\n" && await requests() === "[1] 2\n", "R: :: reuses a library install", fromLibrary);
  const deps = await R('library(dplyr, warn.conflicts=FALSE); summarise(mutate(data.frame(x=1:3), y=x*2), total=sum(y))');
  const notes = [...deps.out.matchAll(/^\[err\]Downloading webR package: (.+)$/gm)].map(m => m[1]);
  check(deps.info?.error === false && deps.out.endsWith("  total\n1    12\n") && notes.includes("dplyr") && notes.includes("tibble") &&
    !notes.includes("glue") && new Set(notes).size === notes.length && await requests(".tgz") === `[1] ${notes.length + 1}\n` &&
    await requests("PACKAGES") === "[1] 1\n", "R: dplyr with dependencies, one note per download and one index per session", deps);

  await freshR();
  const required = await R("print(require(glue))");
  check(required.out === note + "[err]Loading required package: glue\n[1] TRUE\n" && await requests("PACKAGES") === "[1] 1\n",
    "R: Restart fetches the index again and require installs glue", required);
  const quiet = await R('x <- "jsonlite"; print(require(x, character.only=TRUE, quietly=TRUE))');
  check(quiet.out === "[err]Downloading webR package: jsonlite\n[1] TRUE\n", "R: quietly suppresses startup but keeps the download note", quiet);
  const inside = await R(`n <- 0
    f <- function(x) suppressPackageStartupMessages(library(x, character.only=TRUE, pos=3, include.only="red"))
    f({n <- n+1; "crayon"})
    print(n == 1 && search()[3] == "package:crayon" && identical(ls("package:crayon"), "red"))
    invisible(lapply("digest", library, character.only=TRUE, exclude="digest"))
    print("package:digest" %in% search() && !("digest" %in% ls("package:digest")))`);
  check(inside.out === "[err]Downloading webR package: crayon\n[1] TRUE\n[err]Downloading webR package: digest\n[1] TRUE\n",
    "R: functions, startup suppression, position, selection and lapply preserve loading semantics", inside);

  for (const block of ["PACKAGES", ".tgz"]) {
    await freshR(block);
    const expectedNote = block === ".tgz" ? note : "";
    const failed = await R("library(glue)");
    const warning = await R("print(require(glue))");
    const reference = await R("print(base::require(glue))");
    check(failed.info?.error === true && failed.out === expectedNote + rAbsent && warning.info?.error === false &&
      warning.out === reference.out && reference.out.endsWith("[1] FALSE\n") && await requests("PACKAGES") === "[1] 1\n",
      "R: stock missing-package results with blocked " + block, [failed, warning]);
  }

  // Stock webR 0.6.1. Exercise the primitives themselves, including a cold
  // installed namespace. Loaders and lookups in package code stay stock.
  const nsAbsent = pkg => "[err]Error in loadNamespace(x): there is no package called ‘" + pkg + "’\n";
  // Stock webR 0.6.1 captures uncaught errors without saving a traceback.
  // Count live frames in a calling handler too, before the stack unwinds.
  // Define the probe ahead of time so a later call to it cannot trigger
  // prepare() and inadvertently remove bindings left by a failed lookup.
  const defineProbe = `stockOperators <- function()
    identical(get("::"), base::"::") && identical(get(":::"), base::":::") &&
    !any(c("::", ":::") %in% ls("sagebrush:install"))`;
  const exportMessage = "'print.htest' is not an exported object from 'namespace:stats'";
  for (const [expr, block, pkg] of [
    ["sagebrushNoSuchPkg::f()", "", "sagebrushNoSuchPkg"],
    ['glue::glue("x")', ".tgz", "glue"],
    ['glue:::glue("x")', "PACKAGES", "glue"],
    ['if(FALSE) glue::glue("unused"); stats::print.htest(1)', "", null],
  ]) {
    await freshR(block);
    await R(defineProbe);
    const failure = await R(`invisible(withCallingHandlers({
      depth <- sys.nframe()
      ${expr}
    }, error=function(e) cat(sys.nframe()-depth, deparse(conditionCall(e)),
      paste(class(e), collapse="/"), conditionMessage(e), "\\n")))`);
    const trace = await R("invisible(traceback())");
    const expected = pkg
      ? `7 loadNamespace(x) packageNotFoundError/error/condition there is no package called ‘${pkg}’ \n` + nsAbsent(pkg)
      : `3 NULL simpleError/error/condition ${exportMessage} \n[err]Error: ${exportMessage}\n`;
    check(failure.info?.error === true && failure.out === (block === ".tgz" ? note : "") + expected &&
      trace.out === "No traceback available \n", "R: stock condition, stack and traceback for " + expr, [failure, trace]);
    if (pkg) {
      const clean = await R("stockOperators()");
      check(clean.out === "[1] TRUE\n", "R: both operator bindings removed after " + (block || expr), clean);
    }
  }
  // The missing export left an unused, still installable reference.
  const pendingOperators = await R('!is.primitive(get("::")) && "sagebrush:install" %in% search()');
  check(pendingOperators.out === "[1] TRUE\n", "R: a pending reference exposes the notebook wrapper", pendingOperators);
  const installedOnly = await R("stats::median(1:3) == 2 && stockOperators()");
  check(installedOnly.out === "[1] TRUE\n", "R: both bindings absent in an installed-only cell", installedOnly);
  const afterInstall = await R('invisible(glue::glue("x")); stockOperators()');
  check(afterInstall.out === note + "[1] TRUE\n", "R: both bindings removed as soon as the install succeeds", afterInstall);
  for (const install of ['install.packages("glue")', "library(glue)"]) {
    await freshR();
    const settled = await R(`${defineProbe}
      delayedAssign("later", glue::glue("x"))
      ${install}
      stockOperators()`);
    check(settled.out === note + "[1] TRUE\n", "R: deferred lookup settled by " + install, settled);
  }
  // A failed explicit install settles the deferred lookup too. Keep the
  // installer's diagnostic, then the stock webR 0.6.1 error from f().
  await freshR(".tgz");
  await R('f <- function() cat(glue::glue("hi"))');
  const failedInstall = await R('install.packages("glue")');
  // Literal namespace operators would trigger preparation and mask late cleanup.
  const primitives = 'c(is.primitive(get(strrep(":", 2))), is.primitive(get(strrep(":", 3))))';
  const afterFailure = await R(primitives);
  const noRetry = await R("f()");
  const binaryUrl = await R(`cat(webr::eval_js('downloads.find(u => u.includes(".tgz"))'))`);
  check(failedInstall.info?.error === true && failedInstall.out === note +
    `[err]Error: URL ${binaryUrl.out.trim()}: Download failed. See the Javascript console for further information\n` &&
    afterFailure.out === "[1] TRUE TRUE\n" && noRetry.info?.error === true && noRetry.out === nsAbsent("glue") &&
    await requests(".tgz") === "[1] 1\n",
    "R: failed explicit install restores both primitives without an automatic retry", [failedInstall, afterFailure, noRetry]);
  await R(`invisible(webr::eval_js('globalThis.blockDownload = ""; 0'))`);
  const retryInstall = await R('install.packages("glue")');
  const afterRetry = await R("f()");
  check(retryInstall.info?.error === false && retryInstall.out === note && afterRetry.info?.error === false && afterRetry.out === "hi\n" &&
    await requests(".tgz") === "[1] 2\n",
    "R: an explicit retry still installs the package", [retryInstall, afterRetry]);

  await freshR(".tgz");
  // Both names are pending, but only the dependency reaches the network.
  await R('g <- function() evaluate::evaluate("1"); h <- function() knitr::knit()');
  const failedDependency = await R('install.packages("knitr")');
  const afterDependency = await R(primitives);
  const missingDependency = await R("invisible(g())");
  check(failedDependency.info?.error === true && failedDependency.out.startsWith("[err]Downloading webR package: evaluate\n") &&
    afterDependency.out === "[1] TRUE TRUE\n" && missingDependency.out === nsAbsent("evaluate") &&
    await requests(".tgz") === "[1] 1\n",
    "R: an explicit install counts its failed dependency too", [failedDependency, afterDependency, missingDependency]);

  // Stock webR 0.6.1: unblocking the network does not make g() retry evaluate.
  // Keep the explicit installer's diagnostic even when there is no progress note.
  for (const [install, error] of [
    ['install.packages("knitr", quiet=TRUE)'],
    ['suppressMessages(install.packages("knitr"))'],
    ["suppressMessages(h())", nsAbsent("knitr")],
  ]) {
    await freshR(".tgz");
    await R('g <- function() invisible(evaluate::evaluate("1")); h <- function() knitr::knit()');
    const failed = await R(install);
    const after = await R(primitives);
    await R(`invisible(webr::eval_js('globalThis.blockDownload = ""; 0'))`);
    const later = await R('g(); cat("ok")');
    const url = await R(`cat(webr::eval_js('downloads.find(u => u.includes(".tgz"))'))`);
    const expected = error ??
      `[err]Error: URL ${url.out.trim()}: Download failed. See the Javascript console for further information\n`;
    check(failed.info?.error === true && failed.out === expected && url.out.includes("/evaluate_") &&
      after.out === "[1] TRUE TRUE\n" && later.info?.error === true && later.out === nsAbsent("evaluate") &&
      await requests(".tgz") === "[1] 1\n",
      "R: no dependency retry after " + install, [failed, after, later, url]);
  }

  await freshR();
  const quietInstall = await R('install.packages("knitr", quiet=TRUE)');
  const installed = await R('length(find.package("knitr", quiet=TRUE))');
  check(quietInstall.info?.error === false && quietInstall.out === "" && installed.out === "[1] 1\n",
    "R: a successful quiet install with dependencies stays silent", [quietInstall, installed]);
  const beforeRemoval = await requests(".tgz");
  const removed = await R('remove.packages("knitr", lib=.libPaths()[1])');
  const afterRemoval = await R("invisible(knitr::knit())");
  check(removed.info?.error === false && afterRemoval.info?.error === true && afterRemoval.out === nsAbsent("knitr") &&
    await requests(".tgz") === beforeRemoval,
    "R: no automatic reinstall after removing a quietly installed package", [removed, afterRemoval]);

  // Stock webR 0.6.1 requests the values, including factor labels and list elements.
  for (const [input, pkg] of [
    ['factor("glue")', "glue"],
    ['list("crayon")', "crayon"],
    ['c(a = "glue")', "glue"],
  ]) {
    await freshR(".tgz");
    await R(`f <- function() ${pkg}:::${pkg}("x")`);
    const failed = await R(`install.packages(${input})`);
    const after = await R(primitives);
    const later = await R("f()");
    check(failed.info?.error === true && failed.out.startsWith(`[err]Downloading webR package: ${pkg}\n`) &&
      after.out === "[1] TRUE TRUE\n" && later.info?.error === true && later.out === nsAbsent(pkg) &&
      await requests(".tgz") === "[1] 1\n",
      "R: failed explicit install counts " + input, [failed, after, later]);
  }

  // A nested list is rejected before any attempt. The lookup can still install.
  await freshR(".tgz");
  await R('f <- function() glue:::glue("x")');
  const rejected = await R('tryCatch(install.packages(list(list("glue"))), error=conditionMessage)');
  const stillPending = await R(primitives);
  const automatic = await R("f()");
  check(rejected.out === `[1] "invalid subscript type 'list'"\n` && stillPending.out === "[1] FALSE FALSE\n" &&
    automatic.out === note + nsAbsent("glue") && await requests(".tgz") === "[1] 1\n",
    "R: rejected package input leaves the automatic attempt available", [rejected, stillPending, automatic]);

  await freshR();
  const missingInternal = "[err]Error: object 'noSuchInternal' not found\n";
  for (const prefix of [note, ""]) {
    const result = await R("glue:::noSuchInternal");
    check(result.info?.error === true && result.out === prefix + missingInternal && await requests() === "[1] 2\n",
      "R: stock missing internal error on " + (prefix ? "first" : "later") + " lookup", result);
  }
  await freshR();
  await R('if (FALSE) glue::glue("unused")');
  for (const op of ["::", ":::"]) {
    const expr = "`" + op + "`(glue)";
    const arity = await R(`tryCatch(${expr}, error=function(e)
      identical(conditionCall(e), quote(${expr})) &&
      identical(conditionMessage(e), "1 argument passed to '${op}' which requires 2"))`);
    check(arity.out === "[1] TRUE\n" && await requests() === "[1] 0\n",
      "R: pending operator preserves conditionCall for " + expr, arity);
  }
  for (const install of ["library(glue)", "require(glue)", 'install.packages("glue")']) {
    await freshR();
    // Check before another cell's preparation could clean up the bindings.
    const route = await R(`${install}; glue::glue("hi")
      c(is.primitive(get("::")), is.primitive(get(":::")))
      intersect(c("::", ":::"), conflicts())`);
    const loading = install === "require(glue)" ? "[err]Loading required package: glue\n" : "";
    check(route.info?.error === false && route.out === note + loading + "hi\n[1] TRUE TRUE\ncharacter(0)\n",
      "R: both primitives and no operator conflicts after " + install, route);
  }
  await freshR();
  const deferred = await R('f <- function() cat(glue::glue("hi"))');
  const median = await R("stats::median(1:3)");
  const syntax = await R("stats::");
  const resumed = await R("f()");
  check(deferred.info?.error === false && deferred.out === "" && median.out === "[1] 2\n" &&
    syntax.info?.error === true && syntax.out === "[err]Error in parse(text = expr): <text>:2:0: unexpected end of line\n1: stats::\n   ^\n" &&
    resumed.out === note + "hi\n" && await requests() === "[1] 2\n",
    "R: a syntax error preserves a paused lookup across cells", [deferred, median, syntax, resumed]);

  await freshR();
  await R("options(keep.parse.data = FALSE)");
  const noData = await R('cat(glue::glue("hi"))');
  const option = await R('getOption("keep.parse.data")');
  check(noData.out === note + "hi\n" && option.out === "[1] FALSE\n" && await requests() === "[1] 2\n",
    "R: preparation gets tokens without changing keep.parse.data", [noData, option]);

  await freshR();
  const literal = await R('x <- 1.1L; cat(glue::glue("hi"))');
  const literalWarning = "[err]Warning message in parse(text = expr): integer literal 1.1L contains decimal; using numeric value\n";
  check(literal.out === literalWarning + note + "hi\n" && await requests() === "[1] 2\n",
    "R: a parse warning appears once and still allows a forced lookup", literal);

  await freshR();
  // Each expression runs first inside a namespace, with an unused copy in
  // the notebook, then in a fresh session as a notebook expression.
  const forwarded = [
    ["palmerpenguins::penguins |> stats::na.omit() |> nrow()", "palmerpenguins", "[1] 333\n"],
    ["x <- glue::glue('hi') |> toupper(); x", "glue", "HI\n"],
    ["invisible(methods::show(as.character(glue::glue('hi'))))", "glue", '[1] "hi"\n',
      "[err]Error: error in evaluating the argument 'object' in selecting a method for function 'show': there is no package called ‘glue’\n"],
    ["cat(glue::glue('hi'))", "glue", "hi\n"],
    ["nrow(subset(palmerpenguins::penguins, species == 'Adelie'))", "palmerpenguins", "[1] 152\n"],
    ["do.call(R6::is.R6, list(1))", "R6", "[1] FALSE\n"],
    ["Map(function(x) magrittr::add(x, 1), 1)[[1]]", "magrittr", "[1] 2\n"],
    ["mapply(magrittr::add, 1, 2)", "magrittr", "[1] 3\n"],
    ["Reduce(magrittr::add, 1:3)", "magrittr", "[1] 6\n"],
    ["Filter(function(x) magrittr::is_greater_than(x, 1), 1:2)", "magrittr", "[1] 2\n"],
    ["data.frame(label = glue::glue('hi'))", "glue", "  label\n1    hi\n"],
    ["unname(sapply(c('hi', 'bye'), glue::glue))", "glue", "[1] \"hi\"  \"bye\"\n"],
    ["lapply('hi', glue:::glue)[[1]]", "glue", "hi\n"],
    ["Map(glue::glue, 'hi')[[1]]", "glue", "hi\n"],
  ];
  for (const [code, pkg, , expected = nsAbsent(pkg)] of forwarded) {
    const result = await R(`f <- function(x) { ${code} }; environment(f) <- asNamespace("stats"); f(if(FALSE) { ${code} })`);
    check(result.info?.error === true && result.out === expected && await requests() === "[1] 0\n",
      "R: no install from namespace code for " + code, result);
  }
  for (const [code, pkg, out] of forwarded) {
    await freshR();
    const result = await R(code);
    check(result.info?.error === false && result.out === `[err]Downloading webR package: ${pkg}\n` + out &&
      await requests("PACKAGES") === "[1] 1\n" && await requests(".tgz") === "[1] 1\n" && await requests() === "[1] 2\n",
      "R: notebook lookup installs once for " + code, result);
  }
  await freshR();
  const borrowed = await R(`if(FALSE) glue::glue("hi")
    f <- function(op) op(glue, glue)("hi")
    environment(f) <- asNamespace("stats")
    f(get("::"))`);
  check(borrowed.out === nsAbsent("glue") && await requests() === "[1] 0\n",
    "R: a namespace calling the notebook operator still cannot install", borrowed);
  // Same function, call and argument. Stack shape alone cannot tell which lookup ran.
  const ownLookup = await R(`f <- function(x) if (getOption("use.x")) x else glue::glue("hi")
    environment(f) <- asNamespace("stats")
    options(use.x=FALSE)
    f(glue::glue("hi"))`);
  check(ownLookup.out === nsAbsent("glue") && await requests() === "[1] 0\n",
    "R: an unused identical argument cannot authorize a package lookup", ownLookup);
  const argument = await R('options(use.x=TRUE); f(glue::glue("hi"))');
  check(argument.out === note + "hi\n" && await requests() === "[1] 2\n",
    "R: the same namespace function can force a notebook argument", argument);
  await freshR();
  // A deferred argument can outlive the cell that created it.
  await R(`delayedAssign("later", glue:::glue("hi"))
    f <- function(x) force(x); environment(f) <- asNamespace("stats")`);
  const intervening = await R('is.primitive(get("::")) && stats::median(1:3) == 2');
  check(intervening.out === "[1] TRUE\n" && await requests() === "[1] 0\n",
    "R: a delayed lookup leaves an installed-only cell on the primitive path", intervening);
  const delayed = await R("f(later)");
  const restored = await R('is.primitive(get(paste0(":", ":"))) && is.primitive(get(strrep(":", 3)))');
  check(delayed.out === note + "hi\n" && await requests() === "[1] 2\n",
    "R: a notebook promise can be forced in a later cell", delayed);
  check(restored.out === "[1] TRUE\n" && await requests() === "[1] 2\n",
    "R: the last pending lookup restores both primitives", restored);
  await freshR();
  const hot = await R('is.primitive(get("::")) && is.primitive(get(":::")) && stats::median(1:3) == 2');
  check(hot.out === "[1] TRUE\n" && await requests() === "[1] 0\n",
    "R: loaded namespaces keep the primitive operators", hot);
  // A namespace lookup in a function body stays there even when an unused
  // notebook argument names the same package. Check both the printed error
  // and the condition available to handlers in stock webR 0.6.1.
  const deepHead = expr => `s <- paste(rep("1",120),collapse="+"); eval(parse(text=paste0("utils::head(${expr}, n=",s,")")))`;
  for (const [code, pkg, count] of [
    ['f <- function(x) glue::glue("package"); environment(f) <- asNamespace("stats"); f(if(FALSE) glue::glue("unused"))', "glue", 0],
    ['eval(quote(glue::glue("hi")), asNamespace("base"))', "glue", 0],
    ['evalq(glue::glue("hi"), new.env(parent=baseenv()))', "glue", 0],
    ['evalq(glue:::glue("hi"), new.env(parent=asNamespace("base")))', "glue", 0],
    ['f <- function(...) print(glue:::glue("package")); environment(f) <- asNamespace("base"); f(glue:::glue("unused"))', "glue", 0],
    ['g <- function(x) x; evalq(g(glue::glue("package")), asNamespace("base"))', "glue", 0],
    [deepHead("sagebrushNoSuchPkg::f()"), "sagebrushNoSuchPkg", 1],
  ]) {
    const result = await R(code);
    const caught = await R(`tryCatch({${code}}, error=function(e) cat(class(e)[1L], conditionMessage(e)))`);
    check(result.info?.error === true && result.out === nsAbsent(pkg) &&
      caught.out === `packageNotFoundError there is no package called ‘${pkg}’\n` &&
      await requests("PACKAGES") === `[1] ${count}\n` && await requests() === `[1] ${count}\n`,
      "R: stock missing namespace and only expected index requests for " + code, [result, caught]);
  }
  for (const code of [
    deepHead("glue::glue('hi')"),
    'f <- function(x) utils::head(x); f(glue::glue("hi"))',
    'f <- function(...) utils::head(...); f(glue:::glue("hi"))',
  ]) {
    await freshR();
    const result = await R(code);
    check(result.info?.error === false && result.out === note + "hi\n" &&
      await requests("PACKAGES") === "[1] 1\n" && await requests(".tgz") === "[1] 1\n" && await requests() === "[1] 2\n",
      "R: notebook argument installs once for " + code, result);
  }
  await freshR();
  for (const [code, out] of [
    ['identical("stats"::"median", stats::median) && base::sum(1:3) == 6 && is.function(stats:::print.htest) && is.function(splines::bs)', "[1] TRUE\n"],
    ["stats::print.htest(1)", "[err]Error: 'print.htest' is not an exported object from 'namespace:stats'\n"],
    ["identical(lapply(list(1:3), function(x) stats::median(x)), list(2L))", "[1] TRUE\n"],
    ['is.function(utils::getAnywhere("median")$objs[[1L]]) && get("::")(stats, median)(1:3) == 2 && match.fun("::")("base", "sum")(1:3) == 6', "[1] TRUE\n"],
    ['identical(get("::", asNamespace("stats")), get("::", baseenv())) && identical(get(":::", asNamespace("stats")), get(":::", baseenv()))', "[1] TRUE\n"],
    ['"bad-name"::f()', nsAbsent("bad-name")],
    ['f <- function() glue::glue("x"); environment(f) <- asNamespace("stats"); f()', nsAbsent("glue")],
    ['x <- "glue"; loadNamespace(x)', nsAbsent("glue")],
    ['getExportedValue("glue", "glue")("x")', nsAbsent("glue")],
    ['print(requireNamespace("glue", quietly=TRUE)); print("glue" %in% rownames(installed.packages())); system.file(package="glue")', '[1] FALSE\n[1] FALSE\n[1] ""\n'],
  ]) {
    const result = await R(code);
    check(result.info?.error === out.startsWith("[err]Error") && result.out === out && await requests() === "[1] 0\n",
      "R: stock lookup, no fetch for " + code, result);
  }
  const notListed = await R("sagebrushNoSuchPkg::f()");
  check(notListed.info?.error === true && notListed.out === nsAbsent("sagebrushNoSuchPkg") &&
    await requests("PACKAGES") === "[1] 1\n" && await requests() === "[1] 1\n", "R: :: absent from index, stock error and no binary", notListed);

  const exported = await R('f <- function(x) glue::glue("a{x}"); f(2)');
  const secondLookup = await R('glue::glue("b"); library(glue); print(require(glue, quietly=TRUE))');
  check(exported.out === note + "a2\n" && secondLookup.out === "b\n[1] TRUE\n" && await requests() === "[1] 2\n",
    "R: :: in a function installs once across ::, library and require", [exported, secondLookup]);
  const internal = await R('all(unlist(lapply(1:2, function(i) is.function(crayon:::red))))');
  check(internal.out === "[err]Downloading webR package: crayon\n[1] TRUE\n" && await requests() === "[1] 3\n",
    "R: ::: in lapply installs once and shares the index", internal);
  const forced = await R('utils::capture.output("digest"::"digest"(1)) |> length()');
  check(forced.out === "[err]Downloading webR package: digest\n[1] 1\n" && await requests() === "[1] 4\n",
    "R: package forcing a notebook argument with a quoted namespace", forced);
  const setup = await R('knitr::opts_chunk$set(echo = TRUE); isTRUE(knitr::opts_chunk$get("echo")) && !"package:knitr" %in% search()');
  const downloads = [...setup.out.matchAll(/^\[err\]Downloading webR package: (.+)$/gm)].map(m => m[1]);
  check(setup.info?.error === false && setup.out.endsWith("[1] TRUE\n") && downloads.includes("knitr") &&
    new Set(downloads).size === downloads.length && await requests() === `[1] ${4 + downloads.length}\n`,
    "R: knitr setup chunk without library, one note per download", setup);

  for (const block of ["PACKAGES", ".tgz"]) {
    await freshR(block);
    const first = await R('glue::glue("x")');
    const second = await R(`missingPkg <- function(e)
      identical(class(e), c("packageNotFoundError", "error", "condition")) &&
      identical(conditionCall(e), quote(loadNamespace(x))) &&
      identical(conditionMessage(e), "there is no package called ‘glue’")
      print(tryCatch(glue::glue("x"), error=missingPkg))
      print(tryCatch(glue:::glue("x"), error=missingPkg))
      print(tryCatch(library(glue), error=function(e) inherits(e, "packageNotFoundError")))`);
    check(first.info?.error === true && first.out === (block === ".tgz" ? note : "") + nsAbsent("glue") &&
      second.out === "[1] TRUE\n[1] TRUE\n[1] TRUE\n" && await requests() === (block === ".tgz" ? "[1] 2\n" : "[1] 1\n"),
      "R: :: stock condition and no retry across loaders with blocked " + block, [first, second]);
  }
  const dependency = await R("knitr::opts_chunk$set(echo = TRUE)");
  const retry = await R("evaluate::evaluate('1')");
  check(dependency.out === "[err]Downloading webR package: evaluate\n" + nsAbsent("knitr") && retry.out === nsAbsent("evaluate") &&
    await requests() === "[1] 3\n", "R: failed dependency is not downloaded again by ::", [dependency, retry]);

  await freshR(".tgz");
  const directFailure = await R("evaluate:::evaluate('1')");
  const asDependency = await R("knitr::opts_chunk$set(echo = TRUE)");
  check(directFailure.out === "[err]Downloading webR package: evaluate\n" + nsAbsent("evaluate") &&
    asDependency.out === nsAbsent("knitr") && await requests() === "[1] 2\n",
    "R: failed ::: download is not retried as a dependency", [directFailure, asDependency]);

  // Fresh R sessions over the persisted workspace. Don't let a previous installation
  // or a loaded namespace satisfy a later check.
  for (const type of ["binary", "both"]) {
    await ev("K.restart()");
    await installGlue(`install.packages("glue", type="${type}")`);
  }
  const reinstall = await R('install.packages("glue", lib=tempdir()); length(find.package("glue", lib.loc=tempdir(), quiet=TRUE))');
  check(reinstall.info?.error === false && reinstall.out.startsWith("[err]Warning message: webR did not install glue in ") && reinstall.out.endsWith("\n[1] 0\n"),
    "R: webR skips a second library, with a warning", reinstall);

  const listed = await R('"install.packages" %in% ls()');
  const cleared = await R('rm(list=ls()); install.packages("crayon")');
  const crayon = await R('print(requireNamespace("crayon", quietly=TRUE))');
  check(listed.out === "[1] FALSE\n" && cleared.info?.error === false && crayon.out === "[1] TRUE\n",
    "R: the installer stays out of ls() and survives clearing the workspace", [listed, cleared, crayon]);

  for (const [dir, code, load] of [
    ["lib", 'dir.create("lib"); install.packages("glue", lib="lib")', 'library(glue, lib.loc="lib")'],
    ["other", 'dir.create("other"); .libPaths("other"); install.packages("glue")', "library(glue)"],
  ]) {
    await ev("K.restart()");
    const install = await R(code);
    const two = await R("1+1"), answer = await R("print(42)");
    const save = await R(`writeLines("${dir}", "note.txt")`);
    const loaded = await R(`${load}; glue("a{1+1}")`);
    const description = `/lesson/${dir}/glue/DESCRIPTION`;
    check([install, two, answer, save, loaded].every(r => r.info?.error === false) &&
      install.info.files.writes.includes(description) && two.out === "[1] 2\n" && answer.out === "[1] 42\n" &&
      save.info.files.writes.includes("/lesson/note.txt") && loaded.info.files.reads.includes(description) && loaded.out === "a2\n",
      "R: later cells run and load the saved package after " + code, [install, two, answer, save, loaded]);
  }
  }
}
try {
  await run();
} catch (e) {
  check(false, "the run threw: " + String(e?.stack ?? e).slice(0, 600));
} finally {
  ws?.close();
  if (chrome) try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server?.kill();
  await sleep(100);
  rmSync(site, { recursive: true, force: true });
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
if (fails.length || checks) console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  ") : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : process.exitCode ?? 0);
