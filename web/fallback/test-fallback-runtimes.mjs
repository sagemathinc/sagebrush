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
// Add --octave to run only the self-hosted GNU Octave suite (see web/vendor/octave/README.md).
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
try {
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
    cpSync(join(dist, "sagebrush-analyze.js"), join(site, "sagebrush-analyze.js"));
  }
  cpSync(join(dist, "_headers"), join(site, "_headers"));
  writeFileSync(join(site, "entry.js"), `
export { FallbackKernel } from ${J(join(web, "notebook", "fallback-kernel.js"))};
export { createNotebook } from ${J(join(web, "notebook", "notebook.js"))};
`);
  const built = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "kernel.js", target: "browser", format: "esm" });
  if (!built.success) throw new Error(String(built.logs));
  writeFileSync(join(site, "harness.js"), `
import { createNotebook, FallbackKernel } from "/kernel.js";
window.K = new FallbackKernel({ src: "/fallback/" });
window.exec = (mode, code, o = {}) => new Promise((res) => {
  const r = { out: "", disp: [] };
  K.execute(code, { mode, ...o }, { start() {}, input(prompt, reply) { r.prompt = prompt; reply(window.answer ?? null); }, out(t, e) { r.out += (e ? "[err]" : "") + t; }, display(b) { r.disp.push(mode === "octave" ? b : b["text/plain"] ?? (b["image/png"] ? "PNG" : "?")); }, done(ms, info) { r.info = info; res(r); }, stopped(m) { r.stopped = m; res(r); } });
});
const nb = createNotebook(document.body.appendChild(document.createElement("div")), { kernel: K, reactive: false });
const ask = K.ask.bind(K);
K.ask = (...args) => window.answered = ask(...args);
window.prepare = (mode, text) => {
  nb.load({ mode, cells: [{ code: text }] });
  window.editor = nb.cells()[0].ta;
  editor.focus();
  editor.setSelectionRange(text.length, text.length);
  window.answered = Promise.resolve();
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
  const send = (method, params = {}, ms = 15000) => new Promise((ok, no) => {
    const id = ++n, t = setTimeout(() => { pending.delete(id); no(new Error("CDP timeout " + method)); }, ms);
    pending.set(id, (m) => { clearTimeout(t); pending.delete(id); ok(m.result ?? m.error); });
    ws.send(J({ id, method, params }));
  });
  const ev = async (expression, ms = 300000) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, ms); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  // (localhost: a secure context, as the site is)
  if (octave) await send("Network.enable");
  await send("Page.navigate", { url: `http://localhost:${port}/` });
  for (let i = 0; i < 200 && !(await ev("window.ready === true", 5000).catch(() => false)); i++) await sleep(50);
  const py = (code, o) => ev(`exec("cpython", ${J(code)}, ${J(o ?? {})})`);
  const R = (code, o) => ev(`exec("gnur", ${J(code)}, ${J(o ?? {})})`);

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
  // ---- Python (CPython)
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
  // (a lookup too long to finish in 1 s, a 3000-deep class chain walked 1500 times: interrupted, answered
  //  unavailable, and the next run not held up)
  await py("B = type('B0', (), {})\nfor i in range(3000): B = type('B', (B,), {})\ndeep = B()\ndeep.s = deep");
  const tz = Date.now(), huge = await ask("cpython", "deep" + ".s".repeat(1500) + ".x"), hugeMs = Date.now() - tz;
  const afterHuge = await within("cpython", "1 + 1", 30000), allMs = Date.now() - tz;
  await py("del B, deep");
  // (completing changes nothing in the session, whatever its path (a match, a refused receiver, nothing past a hook,
  //  interrupted by the bound): every global, the same object, _ and sys.modules' names as they were)
  await py(`import sys as sys_snap
def __snap():
    g = globals()
    return ({k: g[k] for k in g if k != "__snapped"}, set(sys_snap.modules), g.get("_"), g.get("__"))
B = type('B0', (), {})
for k in range(3000): B = type('B', (B,), {})
deep = B()
deep.s = deep
__snapped = __snap()`);
  for (const line of ["math.sq", "my_l", "c.child.upp", "pobj.name.fg", "_.up", "deep" + ".s".repeat(1500) + ".x"]) await ask("cpython", line);
  const pySame = await py("(lambda s: (s[0].keys() == __snapped[0].keys() and all(s[0][k] is __snapped[0][k] for k in s[0]), s[1] == __snapped[1], s[2] is __snapped[2], s[3] is __snapped[3]))(__snap())");
  check(J(pySame.disp) === J(["(True, True, True, True)"]), "Python: completing (a match, a refused receiver, one interrupted by the bound) leaves every global, _ and sys.modules as they were", pySame);
  await py("del B, deep");
  // (interrupted from 1 s on, as Pyodide next checks its interrupt buffer: within the kernel's 2 s deadline; unbounded,
  //  this lookup takes over 30 s)
  check(huge.matches === undefined && hugeMs < 2100 && allMs < 3000 && J(afterHuge.disp) === J(["2"]), "Python: completion is bounded (KeyboardInterrupt from 1 s on): unavailable, and the next run isn't held up", { huge, hugeMs, allMs, afterHuge });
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
  // (Stop during a short R call: restarted at once, so the call never finishes and sets nothing)
  const rs = await ev('(async () => { const a = exec("gnur", "Sys.sleep(1); x80 <- 80L; x80"); await new Promise((r) => setTimeout(r, 300)); K.interrupt(); return await a; })()');
  await new Promise((r) => setTimeout(r, 1500));
  const rs2 = await R("exists(\"x80\")");
  check(typeof rs.stopped === "string" && rs2.out === "[1] FALSE\n", "R: Stop during a short call restarts R at once: the call never finishes", [rs, rs2]);
  const ri = await ev('(async () => { const a = exec("gnur", "repeat { }"); await new Promise((r) => setTimeout(r, 1500)); K.interrupt(); return await a; })()');
  const ry = await R("y * 2");
  check(typeof ri.stopped === "string" && /object 'y' not found/.test(ry.out), "R: Stop restarts R (webR 0.6.1 can't evaluate again after an interrupt), the runtime fresh", [ri, ry]);
  }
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
