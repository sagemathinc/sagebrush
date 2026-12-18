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
// Set NO_JSPI=1 to exercise browsers without WebAssembly stack switching.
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
  if (process.env.NO_JSPI) {
    // Hide the browser API before Pyodide starts, updating only the inline
    // script hash in this temporary site's policy.
    const { scriptHashes } = await import("../csp.ts");
    const file = join(site, "fallback", "index.html"), headers = join(site, "_headers");
    const src = readFileSync(file, "utf8");
    const patched = src.replace("function pyWorker(PIN, PY_HELPER, withFiles) {", "$& delete WebAssembly.Suspending; delete WebAssembly.promising;");
    writeFileSync(file, patched);
    writeFileSync(headers, readFileSync(headers, "utf8").replace(scriptHashes(src)[0], scriptHashes(patched)[0]));
  }
  writeFileSync(join(site, "entry.js"), [
    `export { routeNotebookKernel } from ${J(join(web, "notebook/fallback-kernel.js"))};`,
    `export { fallbackFiles } from ${J(join(web, "notebook/fallback-files.js"))};`,
    `export { Workspace } from ${J(join(web, "workspace/api.ts"))};`,
    `export { FakeFileSync } from ${J(join(web, "project/file-sync.ts"))};`,
  ].join("\n"));
  const built = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "kernel.js", target: "browser", format: "esm" });
  if (!built.success) throw new Error(String(built.logs));
  writeFileSync(join(site, "harness.js"), `
import { routeNotebookKernel, fallbackFiles, Workspace, FakeFileSync } from "/kernel.js";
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
const local = {}, stores = new WeakMap([[local, files]]);
const remote = {};
window.select = (useRemote) => { window.K = routeNotebookKernel(useRemote ? remote : local, local, stores); };
select(false);
window.exec = (mode, code, o = {}) => new Promise((res) => {
  const r = { out: "", disp: [] };
  K.execute(code, { mode, ...o }, { start() {}, out(t, e) { r.out += (e ? "[err]" : "") + t; }, display(b) { r.disp.push(b["text/plain"] ?? (b["image/png"] ? "PNG" : "?")); }, done(ms, info) { r.info = info; res(r); }, stopped(m) { r.stopped = m; res(r); } });
});
// Observe package traffic at the notebook boundary, without changing the runtime's CSP.
window.requests = [];
const direct = window.fetch;
window.fetch = (url, options) => {
  requests.push(String(url));
  return window.corrupt && String(url).endsWith(".whl") ? new Response("changed wheel") : direct(url, options);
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
  if (process.env.NO_JSPI) {
    const sync = await py("from pyodide.ffi import can_run_sync; can_run_sync()");
    check(sync.disp[0] === "False", "Python: stack switching is unavailable", sync);
  }
  const a = await py('print("prefix", end="")'), b = await py('print("suffix")');
  check(a.out === "prefix" && b.out === "suffix\n", "Python: a partial line stays in its own run", [a, b]);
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
  const write = await py("from pathlib import Path\nimport sys\nassert 'scipy' not in sys.modules\nPath('course_helper.py').write_text('import scipy.special as sp\\ndef count(n):\\n    return int(sp.factorial(n))\\n')");
  const indirect = await py("events = []\nevents.append(1)\nimport course_helper\nevents, course_helper.count(5)");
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
  const unsafe = await py("half([1.5])");
  check(unsafe.info?.error && unsafe.out.includes("TypeError:"), "Python: vectorize refuses unsafe input casts", unsafe);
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
  const slp = await ev('(async () => { const a = exec("cpython", "import time\\ntime.sleep(60)"); await new Promise((r) => setTimeout(r, 1500)); K.interrupt(); return await a; })()');
  const fresh = await py("'kept' in globals()");
  check(typeof slp.stopped === "string" && J(fresh.disp) === J(["False"]), "Python: a run Stop can't interrupt (time.sleep) is restarted 2 s later, the runtime fresh", [slp, fresh]);

  await ev('store.create("/lesson/pkg/__init__.py", { content: "import scipy.special as sp; count=sp.factorial(5)" }).then(() => true)');
  const pkg = await py("import pkg; pkg.count");
  check(["120.0", "np.float64(120.0)"].includes(pkg.disp[0]), "Python: preload a workspace package initializer dependency", pkg);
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
  check(!(await ev("listing()")).includes("/lesson/Rplots.pdf"), "displaying a plot does not create a project PDF");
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
