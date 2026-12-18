// ci: none (network: downloads Pyodide 314.0.8 and webR 0.6.1 from their CDNs; run nightly by agents-ui's real-runtime row)
// The fallback runtimes themselves, through the real page (web/fallback/index.html, as built, with its CSP and the
// site's COOP/COEP) and the real kernel (web/notebook/fallback-kernel.js), in headless Chromium:
//  - Python (CPython): a partial line stays in its own run; an error fails the run, its traceback from the cell on;
//    the person's globals can rebind repr, globals or __sb_v; a cell's private names (_x) are its own and shown as
//    written; _, __ and ___ follow the cells above (and, outside the reactive notebook, the last values shown);
//    page-order scoping's names shown as written; NumPy and a matplotlib figure; Stop: KeyboardInterrupt with every
//    variable kept, the queued run skipped; a run that can't be interrupted (time.sleep) restarted.
//  - R (GNU R): output before an error kept, the error failing the run; a message isn't an error; a warning as R says
//    it; a base plot as PNG; Stop restarts R (webR 0.6.1 can't evaluate again after its interrupt).
// Needs a built site (bun web/build.ts).  CHROME=google-chrome bun web/fallback/test-fallback-runtimes.mjs
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname, web = join(here, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const dist = join(web, "dist");
if (!existsSync(join(dist, "fallback", "index.html"))) { console.log("FAIL: no built site (bun web/build.ts first)"); process.exit(1); }
const site = mkdtempSync(join(tmpdir(), "sb-fbrt-site-")), profile = mkdtempSync(join(tmpdir(), "sb-fbrt-chrome-"));
let server, chrome, ws, checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what + (detail === undefined ? "" : " " + J(detail).slice(0, 500))); };
try {
  // (the built page and its headers, as the site serves them, and a harness page beside it)
  cpSync(join(dist, "fallback"), join(site, "fallback"), { recursive: true });
  cpSync(join(dist, "_headers"), join(site, "_headers"));
  const built = await Bun.build({ entrypoints: [join(web, "notebook", "fallback-kernel.js")], outdir: site, naming: "kernel.js", target: "browser", format: "esm" });
  if (!built.success) throw new Error(String(built.logs));
  writeFileSync(join(site, "harness.js"), `
import { FallbackKernel } from "/kernel.js";
window.K = new FallbackKernel({ src: "/fallback/" });
window.exec = (mode, code, o = {}) => new Promise((res) => {
  const r = { out: "", disp: [] };
  K.execute(code, { mode, ...o }, { start() {}, out(t, e) { r.out += (e ? "[err]" : "") + t; }, display(b) { r.disp.push(b["text/plain"] ?? (b["image/png"] ? "PNG" : "?")); }, interact(spec) { (r.interacts ??= []).push(spec); }, clear() {}, done(ms, info) { r.info = info; res(r); }, stopped(m) { r.stopped = m; res(r); } });
});
// (a control moved: the interact's function run again; its own output area stood in by a buffer)
window.areas = {};
K.targetSink = (t) => { const a = (areas[t] ??= { out: "" }); return { out(x) { a.out += x; }, display() {}, interact() {}, clear() { a.out = ""; } }; };
window.move = (iid, values) => new Promise((res) => {
  const r = { out: "" };
  K.interact(iid, values, { start() {}, out(t) { r.out += t; }, display() {}, interact() {}, clear() {}, done(ms, info) { r.info = info; res(r); }, stopped(m) { r.stopped = m; res(r); } });
});
window.ready = true;
`);
  writeFileSync(join(site, "index.html"), '<!doctype html><meta charset="utf-8"><script type="module" src="/harness.js"></script>');
  // (web/serve.py: the site's headers, COOP/COEP included, so the frame is cross-origin isolated as on the site)
  server = spawn("python3", [join(web, "serve.py"), "0"], { env: { ...process.env, SB_DIST: site }, stdio: ["ignore", "pipe", "ignore"] });
  const port = await new Promise((ok, no) => { server.stdout.once("data", (d) => ok(String(d).trim())); setTimeout(() => no(new Error("no server")), 10000); });
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
  let dport;
  for (let i = 0; i < 200 && !dport; i++) { try { dport = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]; } catch { await sleep(50); } }
  if (!dport) throw new Error("no DevTools port");
  const targets = await (await fetch(`http://127.0.0.1:${dport}/json`, { signal: AbortSignal.timeout(5000) })).json();
  ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let n = 0;
  const pending = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) pending.get(m.id)?.(m); };
  const send = (method, params = {}, ms = 15000) => new Promise((ok, no) => {
    const id = ++n, t = setTimeout(() => { pending.delete(id); no(new Error("CDP timeout " + method)); }, ms);
    pending.set(id, (m) => { clearTimeout(t); pending.delete(id); ok(m.result ?? m.error); });
    ws.send(J({ id, method, params }));
  });
  const ev = async (expression, ms = 300000) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, ms); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  // (localhost: a secure context, as the site is)
  await send("Page.navigate", { url: `http://localhost:${port}/` });
  for (let i = 0; i < 200 && !(await ev("window.ready === true", 5000).catch(() => false)); i++) await sleep(50);
  const py = (code, o) => ev(`exec("cpython", ${J(code)}, ${J(o ?? {})})`);
  const R = (code, o) => ev(`exec("gnur", ${J(code)}, ${J(o ?? {})})`);

  // ---- Python (CPython)
  const a = await py('print("prefix", end="")'), b = await py('print("suffix")');
  check(a.out === "prefix" && b.out === "suffix\n", "Python: a partial line stays in its own run", [a, b]);
  const e = await py('x = 2\nraise ValueError("boom")');
  check(e.info?.error === true && /^\[err\]Traceback \(most recent call last\):\n  File "<cell>", line 2/.test(e.out) && !/_pyodide|_base\.py/.test(e.out), "Python: an error fails the run, its traceback from the cell on", e);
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
  const mv = await ev(`move(${J(ids[0])}, { n: 7 })`);
  const mt = await ev(`move(${J(ids[1])}, { _w0: 8 })`);
  const tv = await py("t.value");
  check(ids.length === 2 && ids.every((x) => /^f\d+$/.test(x)) && /square 9/.test(wi.out + JSON.stringify(await ev("areas"))), "Python: widgets drawn (an @interact and a slider), their ids the fallback's", { ids, wi });
  check(/square 49/.test(mv.out + JSON.stringify(await ev("areas"))) && J(mt.info?.names) === J(["t"]) && J(tv.disp) === J(["8"]), "Python: a move runs the function again, sets the widget's value, and reports the global that holds it", { mv, mt, tv });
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
  const np = await py("import numpy as np\nimport matplotlib.pyplot as plt\nplt.plot(np.arange(4))\nint(np.arange(4).sum())");
  check(J(np.disp) === J(["6", "PNG"]) && !np.info?.error, "Python: NumPy, and a matplotlib figure as PNG", np);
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
  const again = await py("from ipywidgets import IntSlider\nfresh_slider=IntSlider(3)\nfresh_slider");
  const gone = await ev(`move(${J(ids[0])}, { _w0: 8 })`);
  const current = await py("fresh_slider.value");
  check(again.interacts?.length === 1 && again.interacts[0].id !== ids[0] && /gone/.test(gone.out) && J(current.disp) === '["3"]', "CPython 6: stale move says gone, restarted slider stays at 3", { gone, current });

  // ---- R (GNU R)
  const r1 = await R('print(1)\ncat("two\\n")\nstop("three")');
  check(r1.info?.error === true && r1.out === "[1] 1\ntwo\n[err]Error: three\n", "R: output before an error kept, the error failing the run", r1);
  const r2 = await R('f <- function(v) stop("bad v")\nf(1)');
  check(r2.out === "[err]Error in f(1): bad v\n", "R: an error in a function says its call", r2);
  const r3 = await R('message("informational"); 42L');
  check(r3.info?.error === false && r3.out === "[err]informational\n[1] 42\n", "R: a message isn't an error", r3);
  const r4 = await R('warning("careful"); 1');
  check(r4.out === "[err]Warning message: careful\n[1] 1\n" && !r4.info?.error, "R: a warning as R says it", r4);
  const r5 = await R("y <- 5\nplot(1:3)");
  check(J(r5.disp) === J(["PNG"]), "R: a base plot as PNG", r5);
  // (Stop during a short R call: restarted at once, so the call never finishes and sets nothing)
  const rs = await ev('(async () => { const a = exec("gnur", "Sys.sleep(1); x80 <- 80L; x80"); await new Promise((r) => setTimeout(r, 300)); K.interrupt(); return await a; })()');
  await new Promise((r) => setTimeout(r, 1500));
  const rs2 = await R("exists(\"x80\")");
  check(typeof rs.stopped === "string" && rs2.out === "[1] FALSE\n", "R: Stop during a short call restarts R at once: the call never finishes", [rs, rs2]);
  const ri = await ev('(async () => { const a = exec("gnur", "repeat { }"); await new Promise((r) => setTimeout(r, 1500)); K.interrupt(); return await a; })()');
  const ry = await R("y * 2");
  check(typeof ri.stopped === "string" && /object 'y' not found/.test(ry.out), "R: Stop restarts R (webR 0.6.1 can't evaluate again after an interrupt), the runtime fresh", [ri, ry]);
} catch (e) {
  check(false, "the run threw: " + String(e?.stack ?? e).slice(0, 600));
} finally {
  ws?.close();
  if (chrome) try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server?.kill();
  await sleep(100);
  rmSync(site, { recursive: true, force: true });
  rmSync(profile, { recursive: true, force: true });
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  ") : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
