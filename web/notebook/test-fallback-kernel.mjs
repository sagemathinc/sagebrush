// ci: web-runner order=412 runner=bun chrome
// The fallback runtimes' kernel (web/notebook/fallback-kernel.js) and its router, in headless Chromium through the real
// notebook component, with a stand-in runtime page (a MessagePort answering as web/fallback/index.html does; no
// Pyodide, no webR, no network): notebooks never share a runtime; an error fails its cell; a run's output stays in its
// cell; a remote interpreter doesn't take a fallback language's cells; the run's options (key, private names, cells
// above, scoped names) reach the runtime; a restart (history replay) restarts the runtime and makes outputs stale;
// Stop interrupts with variables kept, skips what was queued, restarts a run that doesn't stop, and ends a cell once;
// choosing the language starts its runtime; output is capped; R's stale marks survive switching notebooks; GNU R's Run
// all stops at a cell that fails; GNU Octave's files missing (one, or all, as in a build without it) said in the cell,
// with the other cells working, and found again after Restart once they are back.
// The runtimes themselves (Pyodide, webR, from their CDNs): web/fallback/test-fallback-runtimes.mjs.
//   CHROME=google-chrome bun web/notebook/test-fallback-kernel.mjs
import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname, web = join(here, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const site = mkdtempSync(join(tmpdir(), "sb-fallback-site-")), profile = mkdtempSync(join(tmpdir(), "sb-fallback-chrome-"));
let server, chrome, ws, checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + (detail === undefined ? "" : " " + J(detail).slice(0, 400))); };
try {
  writeFileSync(join(site, "entry.js"), [
    `export { createNotebook } from ${J(join(web, "notebook/notebook.js"))};`,
    `export const registerOctaveNames = () => import(${J(join(here, "octave-names.js"))});`,
    `export { FallbackKernel, routeFallback, fallbackOf, restartFallbacks } from ${J(join(web, "notebook/fallback-kernel.js"))};`,
  ].join("\n"));
  const b = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm" });
  if (!b.success) throw new Error(String(b.logs));
  copyFileSync(join(here, "test-fallback-kernel.page.js"), join(site, "page.js"));
  writeFileSync(join(site, "index.html"), '<!doctype html><script type="module" src="/page.js"></script>');
  const files = { "/": "index.html", "/all.js": "all.js", "/page.js": "page.js" };
  // (GNU Octave's files, for the kernel's own downloads: each one's answer set by the page's run)
  const octave = JSON.parse(readFileSync(join(web, "vendor/octave/manifest.json"), "utf8"));
  const first = Object.keys(octave.files)[0];
  let answer = () => "missing";
  const asked = [];
  const octaveFile = (path) => {
    const name = Object.keys(octave.files).find((k) => path === `/vendor/octave/${octave.version}/${octave.files[k].wire}.bin`);
    if (!name) return new Response(null, { status: 404 });
    asked.push(name);
    const how = answer(name), headers = { "content-type": "application/octet-stream", "cache-control": "public, max-age=31536000, immutable" };
    if (typeof how === "number") return new Response("busy", { status: how });
    if (how === "missing") return new Response("Not Found", { status: 404, headers });
    if (how === "home") return new Response("<!doctype html><title>home</title>", { headers: { ...headers, "content-type": "text/html" } });
    return new Response("other bytes", { headers });
  };
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
    const path = new URL(req.url).pathname;
    if (path.startsWith("/vendor/octave/")) return octaveFile(path);
    if (path === "/fallback/") return new Response("<!doctype html><title>runtime page</title>", { headers: { "content-type": "text/html" } });
    const f = files[path];
    return f ? new Response(Bun.file(join(site, f)), { headers: { "content-type": f.endsWith(".html") ? "text/html" : f.endsWith(".css") ? "text/css" : "text/javascript" } }) : new Response(null, { status: 404 });
  } });
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
  // (Chrome's port through devtoolsPort, which waits while the file is missing or empty, #13262)
  const port = await devtoolsPort(profile, undefined, { child: chrome });
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(5000) })).json();
  ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await Promise.race([new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }), sleep(5000).then(() => { throw new Error("DevTools socket timeout"); })]);
  let n = 0;
  const pending = new Map(), errors = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) pending.get(m.id)?.(m); if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? "exception"); };
  // (every CDP call with its own deadline)
  const send = (method, params = {}, ms = 15000) => new Promise((ok, no) => {
    const id = ++n, t = setTimeout(() => { pending.delete(id); no(new Error("CDP timeout " + method)); }, ms);
    pending.set(id, (m) => { clearTimeout(t); pending.delete(id); ok(m.result ?? m.error); });
    ws.send(J({ id, method, params }));
  });
  const ev = async (expression, ms = 15000) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, ms); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  await send("Runtime.enable");
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  for (let i = 0; i < 200 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(50);
  await ev("prepareTabs()");
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
  const cold = await ev("cold()");
  check(J(cold) === J(["my_lo    ", 0]), "Tab before a run indents without starting a runtime", cold);
  const tabs = await ev("tabs()");
  check(tabs.name === "first\nmy_long_name", "Tab sends only the current line and inserts its match", tabs);
  check(tabs.empty === "unknown", "a capable completer with no match leaves the input alone", tabs);
  check(tabs.error === "error    " && tabs.timeout === "timeout    " && tabs.rejected === "reject    ", "failed, timed out and rejected questions indent", tabs);
  check(tabs.changed === "changed", "a stale timeout never indents edited text", tabs);
  check(tabs.busy === "my_lo    " && J(tabs.lines.slice(0, 4)) === J(["my_lo", "unknown", "timeout", "error"]), "a busy runtime is never asked", tabs);
  check(tabs.pair === "pair", "a common prefix never ends in half a character (a surrogate pair kept whole)", J(tabs.pair));
  check(tabs.wide === "wide_", "Tab inserts the common prefix of every match, not only of those listed (500 at most)", tabs.wide);
  const tq = tabs.queue;
  check(J(tq.second) === "{}" && tq.secondMs < 50 && J(tq.third) === "{}" && J(tq.fourth?.matches) === J(["my_long_name"]) && tq.firstTab === "timeout    " && J(tabs.lines.slice(4)) === J(["timeout", "my_lo", "wide", "pair"]), "a question while another is in the runtime (past its deadline too) is declined at once, never queued", tq);
  check(tabs.context?.key === "c1" && tabs.context?.mangle === false && tabs.context?.above === null, "a question carries its cell's run options (key, mangle, above)", tabs.context);
  check(tabs.sage === "print", "Sage Tab still asks the inner interpreter", tabs);
  const r = await ev("window.run()", 240000);
  const missing = r.octaveMissing;
  check(missing.state === "failed" && /GNU Octave: renaming scoped identifiers is unavailable/.test(missing.out) && missing.forgetError,
    "Octave without the lexer: scoped code and a scoped forget alone fail clearly", missing);
  check(J(missing.sent) === J(["disp(1)"]), "Octave without the lexer: only the plain cell reaches the runtime", missing);
  check(r?.octave === "k__sb2__ = [1 2]'; # kʹ2\n%{\nkʹ2\n%}\ndisp('kʹ2'); disp(k__sb2__)", "Octave: only identifiers change across transpose, comments and strings", r?.octave);
  check(J(r.octaveScoped) === J({ k__sb2__: "k" }) && J(r.octaveForget) === J(["old__sb10__", "x"]),
    "Octave: scoped output and forgotten names use the same spelling", r);
  // GNU Octave's files: the kernel's own frame and downloads
  const label = "MATLAB (GNU Octave) couldn't start: ";
  // (`one`: only the first file is asked of the server; the page holds the others open, each a download that never ends,
  //  so a missing file is reported without waiting for them)
  const firstPath = `/vendor/octave/${octave.version}/${octave.files[first].wire}.bin`;
  const octaveRun = (how, one = true) => { answer = () => how; asked.length = 0; return ev(`octaveCells({}, ${one ? J(firstPath) : null})`); };
  const works = (o) => o.inner === "inner" && o.innerState === "ok" && o.cpython === "42" && o.cpythonState === "ok";
  const one = await octaveRun("missing");
  check(one.out === `${label}its runtime file ${first} is missing from this site (HTTP 404)` && one.state === "failed" && one.again === one.out, "Octave: one missing file is named in the cell, and in the next one run", one);
  check(works(one), "…the notebook's Python and Python (CPython) cells keep working", one);
  const restored = await octaveRun("wrong");
  check(restored.out === `${label}Octave SHA-256 mismatch: ${first}`, "…once the file is back, the browser's cached 404 is not believed (its bytes are read, and checked)", restored);
  const home = await octaveRun("home");
  check(home.out === `${label}its runtime file ${first} is missing from this site (HTTP 200)`, "Octave: a home page sent for a missing file is not a runtime file", home);
  const back = await octaveRun("wrong");
  const again = await octaveRun("missing");
  check(back.out === restored.out && again.out === one.out, "Octave: wrong bytes the browser kept are asked for again too", { back, again });
  await send("Network.clearBrowserCache");
  const unavailable = "GNU Octave isn't available in this build.";
  const none = await octaveRun("missing", false);
  check(none.out === unavailable && none.state === "failed" && none.again === unavailable, "Octave: no file there at all: not in this build", none);
  check(works(none), "…the other cells keep working", none);
  for (const status of [503, 429]) {
    await send("Network.clearBrowserCache");
    const busy = await octaveRun(status, false);
    check(/couldn't start: its runtime file \S+ couldn't be downloaded \(HTTP (503|429)\)\. Try Restart$/.test(busy.out) && busy.out.includes(String(status)) && works(busy), `Octave: HTTP ${status} for every file is a failed download, not a build without it`, busy);
  }
  await send("Network.clearBrowserCache");
  const gone = await octaveRun(410, false);
  check(gone.out === unavailable, "Octave: HTTP 410 for every file: not in this build", gone);
  answer = () => "wrong"; asked.length = 0;
  const off = await ev("octaveCells({ octave: false })");
  check(off.out === unavailable && off.state === "failed" && off.again === unavailable && off.frames === 0 && asked.length === 0, "Octave left out by the build: said at once, no frame and no download, chosen or run", { off, asked });
  check(works(off), "…the other cells keep working", off);
  const s = r?.separate;
  check(s?.a === "42" && /NameError/.test(s?.b) && s?.bState === "failed", "separate notebooks: one defines v, the other doesn't see it (NameError, failed)", s);
  check(s?.two === true && s?.same === true && s?.routerOfRouter === true && s?.inner === 0, "…each interpreter's router has its own fallback kernel, the same router for the same interpreter, a router never routed again; Sagebrush's interpreter asked nothing", s);
  check(s?.aAfterB === "42", "…restarting the other notebook's runtime leaves this one's variables", s);
  const e = r?.errors;
  check(e?.failed === "failed" && e?.ok === "ok" && /ValueError/.test(e?.text), "errors: a run that raises fails its cell (not only stderr); one that succeeds is ok", e);
  check(e?.r === "failed", "…in R (GNU R) too", e);
  check(J(e?.rMark) === "[true,true]" && J(e?.pyMark) === "[false,false]", "…GNU R's raised cell marked failed, its class and its metadata (sagebrush.failed); CPython's not so", e);
  check(J(e?.rStopped) === "[false,false]", "…a GNU R run that is interrupted isn't marked failed", e);
  const gr = r?.gnurRunAll;
  check(J(gr?.staleKept) === J(["1", true, "stale"]), "…and a skipped cell below cells that ran again keeps its output, marked stale", gr);
  const gq = r?.gnurQueued;
  check(gq?.lang === "7" && /NameError/.test(gq?.inB) && gq?.inA === "42" && gq?.edited === "2" && J(gq?.blankTyped) === J(["[ ]", "7"]), "GNU R's Run all runs what it queued: in R though the page switched to Python, in its own notebook's runtime though another notebook was opened, as written though edited meanwhile, a blank cell typed into meanwhile not run", gq);
  check(J(gr?.before) === J(["[2]1", "[3]1"]) && J(gr?.after) === J(gr?.before) && gr?.first === "failed", "GNU R's Run all stops at a cell that fails: the cells after it keep their outputs and counts", gr);
  const sr = r?.stopRemoving;
  check(J(sr?.first) === J(["forget w"]) && J(sr.waits) === J(["stale", "stale"]) && sr.next[0] === "forget w" && sr.next.includes("set v 2") && sr.next.includes("set u 5") && J(sr.left) === J(["ok", "ok"]) && sr.runtime === "cpython", "Stop while an edited cell's names are removed: no cell runs, all wait; the next Run all removes them first", sr);
  check(J(r?.streams) === J(["prefix", "suffix"]), "streams: a partial line stays in its own run's cell", r?.streams);
  const m = r?.remote;
  check(m?.out === "7" && J(m?.inner) === J([]) && m?.state === "ok", "routing: with a remote interpreter selected, a fallback language's cells run in the browser's runtime, never sent to the remote one", m);
  check(J(r?.options) === J([{ op: "forget", names: ["old"] }, { op: "run", key: "c1", mangle: true, above: ["c0"], scoped: { "fʹ2": "f" } }]), "options: the names to forget first, then the run with its cell's key, private names, the cells above and the scoped names", r?.options);
  const p = r?.replay;
  check(p?.before === "1" && p?.staleAfter === true && /NameError/.test(p?.after) && p?.innerRestarts === 1, "replay: the router's restart restarts the fallback runtime (its variables gone) and Sagebrush's, and the notebook marks the outputs stale", p);
  const t = r?.stop;
  check(t?.loop === "interrupted" && /KeyboardInterrupt/.test(t?.loopOut), "Stop: the run going is interrupted (KeyboardInterrupt), the cell interrupted", t);
  check(t?.kept === "3" && t?.innerInterrupts === 0 && t?.innerRestarts === 0, "…every variable kept; Sagebrush's idle interpreter neither interrupted nor restarted", t);
  check(t?.idleToInner === 1, "…with nothing of the fallback running, a Stop is Sagebrush's interpreter's", t);
  const u = r?.stuck;
  check(u?.stops === 1 && u?.dones === 0 && u?.closeSent === true && u?.closed === true, "a run that doesn't stop: stopped once, its runtime told to close and its page closed", u);
  check(u?.shownBefore === "1" && u?.staleAfter === true && /NameError/.test(u?.after), "…the notebook told: what the old runtime computed is stale; a new runtime after it (its variables gone)", u);
  const q = r?.silent;
  check(q?.state === "failed" && /didn't answer/.test(q?.out), "a page that never answers: its cell fails, saying so", q);
  check(q?.ends === 1, "…a Stop before that ends the cell once, never again when the wait runs out", q);
  check(r?.warm?.pages === 1 && r?.warm?.runtime === "webr" && r?.warm?.innerWarm === 1, "warm: choosing R (GNU R) starts webR's page before a cell runs; another language's warm is Sagebrush's", r?.warm);
  check(r?.cap?.notes === 1 && r?.cap?.length < 17 * 2 ** 20, "output: at most 16 MB of a run shown, then one note", r?.cap);
  const g = r?.rStale;
  check(g?.staleNow === true && g?.staleBack === true && g?.topFresh === true, "R: the cells below a rerun are stale, and still stale after switching notebooks and back", g);
  const rf = r?.restartFallbacks;
  check(J(rf?.inner) === J(["1", true]) && J(rf?.router) === J(["1", true]) && J(rf?.remote) === J(["1", true]) && rf?.none === true, "restartFallbacks: through the interpreter or its router (a remote interpreter's too) the fallback runtime restarts; with none made, nothing", rf);
  check(r?.rStop?.ms < 1000 && r?.rStop?.state === "stale" && r?.rStop?.staleAfter === true, "R: Stop restarts a run it can't interrupt at once (not after the 5 s wait), every output stale, the stopped one too", r?.rStop);
  const w = r?.widgets;
  check(w?.drawn === true && w?.area === true, "widgets: an interact drawn in its cell, its function's output in its own area", w);
  check(JSON.stringify(w?.moves) === JSON.stringify([{ iid: 1, values: { n: 7 } }]) && JSON.stringify(w?.info?.names) === JSON.stringify(["n_value"]), "…a move goes to the runtime that drew it (its own id), and the globals it changed are reported (names only)", w);
  check(JSON.stringify(w?.innerAsked) === JSON.stringify(["interact 1"]) && w?.innerDone === true, "…an interact of Sagebrush's own interpreter (unprefixed) stays its", w);
  check(/gone/.test(w?.gone ?? "") && w?.owns === true && JSON.stringify(w?.innerAsked) === JSON.stringify(["interact 1"]), "…after a restart, a move of an old interact is said to be gone, never sent (to either interpreter)", w);
  const reason = "R (webR) stopped with an error: unreachable. The R session was restarted; run the cells again.";
  const title = "The R session was restarted after an error. Run the cells you need again.";
  const stopped = "Stopped: the runtime restarted after an error in an earlier cell";
  check(J(r.ordinary) === J(["ValueError: boom", "", 0, "1"]), "R: ordinary failure leaves no restart tooltip and keeps variables", r.ordinary);
  check(J(r.trap.stopped) === J([[reason, title], [stopped, title]]) && r.trap.restarts === 1 && /NameError/.test(r.trap.fresh),
    "R: trap and queued cell explain the restart in their timing tooltips, with a fresh session afterwards", r.trap);
  check(J(r.lateTrap.stopped) === J([reason, stopped]) && r.lateTrap.restarts === 1 && /NameError/.test(r.lateTrap.fresh),
    "R: a trap after the Tab deadline is explained on the asking cell and stops the queue", r.lateTrap);
  check(J(r.remove) === J(["", "", reason, 1]), "R: a standalone removal reports a trap only on its surviving owner", r.remove);
  check(r.clearedState === "not run", "R: clearing outputs cannot make a cancelled registration look successful", r.clearedState);
  check(r.reactiveTrap[0] === reason && !r.reactiveTrap[1].length && /NameError/.test(r.reactiveTrap[2]),
    "R: a run trap cancels a directly queued reactive run, with a fresh session afterwards", r.reactiveTrap);
  check(r.otherDoc === "", "R: a completion trap never writes to another document with the same cell id", r.otherDoc);
  check(/did not stop when interrupted/.test(r.rStop.title), "R: a real Stop retains the interrupt explanation", r.rStop);

  check(errors.length === 0, "no page errors", errors);
  // The page's own wiring (web/index.html, which this suite doesn't load): checked in its source.
  const page = readFileSync(join(web, "index.html"), "utf8");
  check(page.includes('import "./notebook/octave-names.js"'), "the notebook page registers Octave renaming");
  const recompute = page.slice(page.indexOf("async function recompute("), page.indexOf("async function recompute(") + 1200);
  check(/restartFallbacks\(nb\.kernel\)/.test(recompute) && /restartFallbacks\(kernel\)/.test(recompute), "the page: a recomputed version restarts the fallback runtimes of the notebook's interpreter (a remote one too) and the page's", recompute.slice(0, 300));
  const router = readFileSync(join(here, "fallback-kernel.js"), "utf8");
  check(/nb\.setKernel = \(k, o\) => set\.call\(nb, routeNotebookKernel\(k, kernel, fallbackStores, OCTAVE_HERE\), o\)/.test(page) &&
    /routeFallback\(inner, \(\) => new FallbackKernel\(\{ files, octave \}\)\)/.test(router),
    "the page: each interpreter gets its own fallback kernel with the notebook's file store");
  check((page.match(/o\.kernel\.close\(\);\s*restartFallbacks\(o\.kernel\)/g) ?? []).length === 2, "the page: an interpreter closed (evicted, or all at once) ends its fallback runtimes too");
  check(/if \(isFallbackMode\(m\) \|\| FALLBACK_ON\) offerFallbacks\(m\);\s*else for \(const o of \[\.\.\.modeEl\.options\]\) if \(isFallbackMode\(o\.value\)\) o\.remove\(\);/.test(page), "the page: with the flag off, the options leave every notebook not using one");
} catch (e) {
  check(false, "the run threw: " + String(e?.stack ?? e).slice(0, 600));
} finally {
  ws?.close();
  if (chrome) try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server?.stop(true);
  await sleep(100);
  rmSync(site, { recursive: true, force: true });
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  ") : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
