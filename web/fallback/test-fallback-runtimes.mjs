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
//    again after its interrupt).
// Needs a built site (bun web/build.ts).  CHROME=google-chrome bun web/fallback/test-fallback-runtimes.mjs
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
  K.execute(code, { mode, ...o }, { start() {}, out(t, e) { r.out += (e ? "[err]" : "") + t; }, display(b) { r.disp.push(b["text/plain"] ?? (b["image/png"] ? "PNG" : "?")); }, done(ms, info) { r.info = info; res(r); }, stopped(m) { r.stopped = m; res(r); } });
});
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
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) pending.get(m.id)?.(m); };
  const send = (method, params = {}, ms = 15000, sessionId) => new Promise((ok, no) => {
    const id = ++n, t = setTimeout(() => { pending.delete(id); no(new Error("CDP timeout " + method)); }, ms);
    pending.set(id, (m) => { clearTimeout(t); pending.delete(id); ok(m.result ?? m.error); });
    ws.send(J({ id, method, params, sessionId }));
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
  const slp = await ev('(async () => { const a = exec("cpython", "import time\\ntime.sleep(60)"); await new Promise((r) => setTimeout(r, 1500)); K.interrupt(); return await a; })()');
  const fresh = await py("'kept' in globals()");
  check(typeof slp.stopped === "string" && J(fresh.disp) === J(["False"]), "Python: a run Stop can't interrupt (time.sleep) is restarted 2 s later, the runtime fresh", [slp, fresh]);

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
  const repos = await R('identical(getOption("repos"), c(CRAN = "https://repo.r-wasm.org/")) && identical(getOption("webr_pkg_repos"), "https://repo.r-wasm.org/")');
  check(repos.out === "[1] TRUE\n", "R: both repository options name only the webR binary repository", repos);
  // Check before library(), which would itself try installing a missing package.
  const install = await R('install.packages("glue")');
  const installed = await R('length(find.package("glue", quiet = TRUE))');
  const glue = await R('library(glue); glue("a{1+1}")');
  check(install.info?.error === false && installed.out === "[1] 1\n" && glue.out === "a2\n", "R: install.packages installs glue, usable in the next cell", [install, installed, glue]);
  const dplyr = await R("library(dplyr)");
  const total = await R("data.frame(x = 1:3) |> mutate(y = x * 2) |> summarise(total = sum(y))");
  check(dplyr.info?.error === false && total.out === "  total\n1    12\n", "R: library installs dplyr and its dependencies, mutate and summarise", [dplyr, total]);
  const missing = await R("library(sagebrushNoSuchPkg)");
  check(missing.info?.error === true && missing.out === "[err]Warning message in webr::install(package): Requested package sagebrushNoSuchPkg not found in webR binary repo.\n", "R: webR's missing-package warning on stderr fails the cell", missing);
  const ordinary = await R('warning("Requested package example not found in webR binary repo.")');
  check(ordinary.info?.error === false, "R: the same text outside the installer is still just a warning", ordinary);
  const baseMissing = await R("base::library(sagebrushNoSuchPkg)");
  check(baseMissing.info?.error === true && baseMissing.out === "[err]Error in base::library(sagebrushNoSuchPkg): there is no package called ‘sagebrushNoSuchPkg’\n", "R: explicit base::library keeps R's own missing-package error", baseMissing);
  const blocked = await R('install.packages("digest", repos = "https://blocked.invalid/")');
  check(blocked.info?.error === true && /\[err\].*Download failed/.test(blocked.out), "R: a blocked repository fails the cell visibly", blocked);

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
