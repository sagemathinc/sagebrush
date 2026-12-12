// ci: none (network: downloads xeus-octave's files from its project's JupyterLite site; spike, Dec 12 2026)
// GNU Octave (xeus-octave), the "MATLAB (GNU Octave)" fallback runtime, through the real page (web/fallback/index.html,
// as built, with its CSP and the site's COOP/COEP) and the real kernel (web/notebook/fallback-kernel.js), in headless
// Chromium: text output, a value shown, an error failing the run, a plot (Plotly JSON), input(), Stop; and what it
// costs: the bytes over the wire (CDP's Network events, every frame and worker) and the cold and warm start times.
// Needs a built site (bun web/build.ts).  CHROME=google-chrome bun web/fallback/test-fallback-octave.mjs
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLOTLY, figureJSON } from "../plotly/figure.mjs";

const here = new URL(".", import.meta.url).pathname, web = join(here, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const dist = join(web, "dist");
if (!existsSync(join(dist, "fallback", "index.html"))) { console.log("FAIL: no built site (bun web/build.ts first)"); process.exit(1); }
const site = mkdtempSync(join(tmpdir(), "sb-fboct-site-")), profile = mkdtempSync(join(tmpdir(), "sb-fboct-chrome-"));
let server, chrome, ws, checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; console.log((ok ? "ok   " : "FAIL ") + what + (ok || detail === undefined ? "" : "\n     " + J(detail).slice(0, 1500))); if (!ok) fails.push(what); };
const note = (what) => console.log("     " + what);
try {
  cpSync(join(dist, "fallback"), join(site, "fallback"), { recursive: true });
  cpSync(join(dist, "_headers"), join(site, "_headers"));
  // (SB_SRC=1: the page as it is in web/fallback, its inline script's hash put in the built policy, so a change is
  //  tried without a whole build; SB_DEBUG=1: every message the kernel publishes, said as the runtime loads)
  if (process.env.SB_SRC || process.env.SB_DEBUG) {
    const hash = (h) => `'sha256-${createHash("sha256").update(/<script>([\s\S]*?)<\/script>/.exec(h)[1]).digest("base64")}'`;
    let page = readFileSync(join(here, "index.html"), "utf8");
    if (process.env.SB_DEBUG) page = page.replace("    const post = postMessage.bind(self);\n", "    self.SB_DEBUG = 1;\n    const post = postMessage.bind(self);\n");
    const old = hash(readFileSync(join(dist, "fallback", "index.html"), "utf8"));
    writeFileSync(join(site, "fallback", "index.html"), page);
    writeFileSync(join(site, "_headers"), readFileSync(join(dist, "_headers"), "utf8").replaceAll(old, hash(page)));
  }
  const built = await Bun.build({ entrypoints: [join(web, "notebook", "fallback-kernel.js")], outdir: site, naming: "kernel.js", target: "browser", format: "esm" });
  if (!built.success) throw new Error(String(built.logs));
  writeFileSync(join(site, "harness.js"), `
import { FallbackKernel } from "/kernel.js";
window.K = new FallbackKernel({ src: "/fallback/", silentMs: 600000 });
window.log = [];
K.on("status", (s) => log.push([Math.round(performance.now()), s]));
K.on("ready", (rt, ms) => (window.readyMs = ms));
window.exec = (mode, code, o = {}) => new Promise((res) => {
  const r = { out: "", disp: [], t0: performance.now() };
  K.execute(code, { mode, ...o }, { start() {}, input(prompt, reply) { r.asked = prompt; setTimeout(() => reply(window.answer ?? null), 50); }, out(t, e) { r.out += (e ? "[err]" : "") + t; }, display(b) { r.disp.push(b); }, done(ms, info) { r.ms = ms; r.wall = Math.round(performance.now() - r.t0); r.info = info; res(r); }, stopped(m) { r.stopped = m; res(r); } });
});
window.ready = true;
`);
  writeFileSync(join(site, "index.html"), '<!doctype html><meta charset="utf-8"><script type="module" src="/harness.js"></script>');
  server = spawn("python3", [join(web, "serve.py"), "0"], { env: { ...process.env, SB_DIST: site }, stdio: ["ignore", "pipe", "ignore"] });
  const port = await new Promise((ok, no) => { server.stdout.once("data", (d) => ok(String(d).trim())); setTimeout(() => no(new Error("no server")), 10000); });
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless=new", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
  let dport;
  for (let i = 0; i < 400 && !dport; i++) { try { dport = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]; } catch { await sleep(50); } }
  if (!dport) throw new Error("no DevTools port");
  const targets = await (await fetch(`http://127.0.0.1:${dport}/json`, { signal: AbortSignal.timeout(5000) })).json();
  ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let n = 0;
  const pending = new Map();
  // (bytes over the wire, per request: every target's, the sandboxed frame's and its workers' included)
  const wire = new Map(), urls = new Map(), console_ = [];
  const send = (method, params = {}, ms = 15000, sessionId) => new Promise((ok, no) => {
    const id = ++n, t = setTimeout(() => { pending.delete(id); no(new Error("CDP timeout " + method)); }, ms);
    pending.set(id, (m) => { clearTimeout(t); pending.delete(id); ok(m.result ?? m.error); });
    ws.send(J({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) return pending.get(m.id)?.(m);
    const k = (m.sessionId ?? "") + ":" + (m.params?.requestId ?? "");
    if (m.method === "Network.requestWillBeSent") urls.set(k, m.params.request.url);
    else if (m.method === "Network.loadingFinished") wire.set(k, m.params.encodedDataLength);
    else if (m.method === "Target.attachedToTarget") {
      const s = m.params.sessionId;
      send("Network.enable", {}, 15000, s).catch(() => {});
      send("Runtime.enable", {}, 15000, s).catch(() => {});
      send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, 15000, s).catch(() => {});
      send("Runtime.runIfWaitingForDebugger", {}, 15000, s).catch(() => {});
    } else if (m.method === "Runtime.consoleAPICalled" || m.method === "Runtime.exceptionThrown") console_.push(J(m.params).slice(0, 300));
  };
  const ev = async (expression, ms = 900000) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, ms); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  await send("Network.enable");
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  await send("Page.navigate", { url: `http://localhost:${port}/` });
  for (let i = 0; i < 400 && !(await ev("window.ready === true", 5000).catch(() => false)); i++) await sleep(50);
  // (what a run printed and showed, as text: a value Octave shows is a display, text/plain and text/html)
  const oct = async (code, o) => { const r = await ev(`exec("octave", ${J(code)}, ${J(o ?? {})})`); r.text = r.out + r.disp.map((b) => b["text/plain"] ?? "").join(""); return r; };
  const bytes = () => { let total = 0; const per = []; for (const [k, b] of wire) { const u = urls.get(k) ?? "?"; if (!/^https?:\/\/localhost/.test(u)) { total += b; per.push([u.replace(/^.*xeus-octave-wasm-host\//, ""), b]); } } return { total, per }; };

  // ---- cold: a fresh profile, nothing cached
  const t0 = Date.now();
  const first = await oct("disp(1 + 1)");
  const cold = { readyMs: await ev("window.readyMs"), firstRunWall: Date.now() - t0, wire: bytes() };
  check(first.out === "2\n" && !first.info?.error, "Octave: starts, disp(1 + 1) prints 2", { first, log: await ev("log"), console: console_.slice(-10) });
  note(`cold: ready in ${cold.readyMs} ms (frame's t0 to kernel started), first cell done ${cold.firstRunWall} ms after it was run; ${(cold.wire.total / 2 ** 20).toFixed(1)} MB over the wire`);
  for (const [u, b] of cold.wire.per.sort((a, b) => b[1] - a[1])) note(`  ${(b / 2 ** 20).toFixed(2)} MB  ${u}`);
  note("status: " + (await ev("log.map(([t, s]) => t + ' ' + s).join(' | ')")).slice(0, 3000));

  // ---- what runs
  const v = await oct("x = [1 2; 3 4]\ny = x \\ [5; 6];\nprintf('%.4f\\n', y)");
  check(/x =/.test(v.text) && v.disp[0]?.["text/html"] && /-4\.0000\n4\.5000\n/.test(v.out) && !v.info?.error, "Octave: a matrix shown (text/plain and text/html), a solve, printf", v);
  // (the reactive notebook's cell-private names, k\u02b92: run as Octave identifiers, shown as written)
  const sc = await oct("for k\u02b92 = 1:3, end, k\u02b92");
  check(/^k = 3\s*$/.test(sc.text.trim()) && !sc.error, "Octave: a cell-private name (k\u02b92) runs, and prints as k", sc);
  const st = await oct("s = 0; for k = 1:1e6, s = s + k; end, s");
  check(/s = 5\.0000e\+11/.test(st.text), "Octave: a loop of a million steps", st);
  note(`loop of 1e6 steps: ${st.ms} ms`);
  const lin = await oct("A = rand(300); tic; B = A * A; [L, U, P] = lu(A); e = eig(A); t = toc; printf('%d\\n', size(B, 1))");
  check(/300\n/.test(lin.out) && !lin.info?.error, "Octave: 300x300 product, LU, eig", lin);
  note(`300x300 product + LU + eig: ${lin.ms} ms`);
  const er = await oct("disp('before')\nerror('my:id', 'boom %d', 3)\ndisp('after')");
  check(er.info?.error === true && /before/.test(er.out) && /boom 3/.test(er.out) && !/after/.test(er.out), "Octave: output before an error kept, the error failing the run", er);
  const und = await oct("undefined_thing + 1");
  check(und.info?.error === true && /undefined/.test(und.out), "Octave: an undefined name is an error", und);
  const kept = await oct("x(2, 1)");
  check(/ans = 3/.test(kept.text), "Octave: variables kept across runs", kept);
  const fn = await oct("function r = sq(v)\n  r = v .^ 2;\nend\ndisp(sq(3))");
  check(/9/.test(fn.out) && !fn.info?.error, "Octave: a function defined in a cell", fn);
  const ver = await oct("disp(version())\npkg list");
  note(`version: ${J(ver.out).slice(0, 400)}`);
  const plt = await oct("t = linspace(0, 2*pi, 50);\nplot(t, sin(t));\ntitle('sine')");
  const kinds = plt.disp.map((b) => Object.keys(b).join("+"));
  check(plt.disp.some((b) => b["application/vnd.plotly.v1+json"]), "Octave: a plot comes out as Plotly JSON", { kinds, out: plt.out, info: plt.info });
  // (the notebook's own Plotly check, web/plotly/figure.mjs: what Octave draws is accepted as it is)
  const accepted = (r) => r.disp.filter((b) => b[PLOTLY]).map((b) => { try { figureJSON(b[PLOTLY]); return "ok"; } catch (e) { return String(e.message); } });
  check(J(accepted(plt)) === J(["ok"]), "Octave: the plot passes the notebook's Plotly check", accepted(plt));
  const more = await oct("figure; [X, Y] = meshgrid(-2:0.2:2); surf(X, Y, X .* exp(-X.^2 - Y.^2));\nfigure; bar([3 1 4 1 5]);\nfigure; subplot(2, 1, 1); plot(1:3); subplot(2, 1, 2); plot(3:-1:1); legend('down')");
  note(`surf, bar, subplot+legend: ${more.disp.length} displays, traces ${J(more.disp.map((b) => (b[PLOTLY]?.data ?? []).map((t) => t.type)))}, check ${J(accepted(more))}, ${J(more.out).slice(0, 300)}`);
  note(`plot bundle kinds: ${J(kinds)}; ${plt.disp.length ? J(plt.disp[0]).slice(0, 300) : ""}`);
  await ev("window.answer = '6 * 7'");
  const inp = await oct("v = input('number? ')");
  check(inp.asked === "number? " && /v = 42/.test(inp.text) && !inp.info?.error, "Octave: input() asks the cell's field and gets its answer", inp);
  await ev("window.answer = null");
  const inp2 = await oct("w = input('again? ')");
  // (xeus-octave reads an input_reply's value and not its status: no answer is an empty one)
  check(inp2.asked === "again? " && /w = \[\]\(0x0\)/.test(inp2.text), "Octave: input() with no answer (Stop, a page that can't ask) gets an empty answer", inp2);
  const html = await oct("disp(pi)\nfprintf(2, 'to stderr\\n')");
  check(/3\.1416/.test(html.out) && /\[err\]to stderr/.test(html.out), "Octave: stdout and stderr", html);
  const fg = await oct("forget_me = 1;", { forget: [] });
  const fg1 = await oct("exist('forget_me')");
  await ev(`exec("octave", "", { forget: ["forget_me"] })`);
  const fg2 = await oct("exist('forget_me')");
  check(/ans = 0/.test(fg2.text) && /ans = 1/.test(fg1.text), "Octave: forget clears a name", [fg, fg2]);

  // ---- Stop: a run going can't be interrupted, so Octave restarts (its variables gone)
  await oct("keepme = 5;");
  const loop = await ev('(async () => { const a = exec("octave", "while true, end"); await new Promise((r) => setTimeout(r, 1500)); const s = performance.now(); K.interrupt(); const r = await a; r.stopMs = Math.round(performance.now() - s); return r; })()');
  check(typeof loop.stopped === "string", "Octave: Stop of a loop that never ends restarts Octave", loop);

  // ---- warm: a new frame (the restart), the browser's cache as the first load left it
  const w0 = wire.size;
  const t1 = Date.now();
  await ev("window.readyMs = null");
  const after = await oct("exist('keepme')");
  const warm = { readyMs: await ev("window.readyMs"), firstRunWall: Date.now() - t1 };
  let warmBytes = 0, warmCached = 0, i = 0;
  for (const [k, b] of wire) if (i++ >= w0 && !/localhost/.test(urls.get(k) ?? "")) { warmBytes += b; if (b < 2000) warmCached++; }
  check(/ans = 0/.test(after.text), "Octave: after Stop, the runtime fresh (keepme gone)", after);
  note(`warm (restart, same browser): ready in ${warm.readyMs} ms, first cell ${warm.firstRunWall} ms; ${(warmBytes / 2 ** 20).toFixed(1)} MB over the wire (${warmCached} responses under 2 kB)`);
  if (process.env.SB_DEBUG) for (const [t, x] of await ev("log")) if (/raw /.test(x)) note(`${t} ${x.slice(0, 1200)}`);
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
