// ci: web-runner order=409 runner=bun chrome
// Blank cells (empty, or only whitespace) run in headless Chromium through the real notebook component (createNotebook)
// and the real WorkerKernel (a stand-in worker): as in Jupyter, a blank cell runs nothing and gets no execution count, so
// the cells after it are numbered as if it weren't there (Codex B21 F9: 1+1, a blank, an empty cell, print were [1] [2]
// [3] [4], Jupyter's 1, none, none, 2); its old output is cleared; Run all the same; a cell of a comment still counts.
// In the reactive notebook a blank cell is still run: its run is what forgets the names it defined.  Each run is sent
// with the count it will show (a cell's syntax error says it, Cell In[N], as IPython's).
//   CHROME=google-chrome bun web/notebook/test-blank-cells.mjs
import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname, web = join(here, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const site = mkdtempSync(join(tmpdir(), "sb-blank-site-")), profile = mkdtempSync(join(tmpdir(), "sb-blank-chrome-"));
let server, chrome, ws, checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + (detail === undefined ? "" : " " + J(detail).slice(0, 400))); };
try {
  writeFileSync(join(site, "entry.js"), [
    `export * as W from ${J(join(web, "workspace/index.ts"))};`,
    `export * as N from ${J(join(web, "notebook/journal.js"))};`,
    `export * as H from ${J(join(web, "notebook/history.js"))};`,
    `export * as IP from ${J(join(web, "notebook/ipynb.js"))};`,
    `export { createNotebook } from ${J(join(web, "notebook/notebook.js"))};`,
    `export { WorkerKernel } from ${J(join(web, "notebook/worker-kernel.js"))};`,
    // (the reactive notebook's analyzer, src/dataflow.ts, in the page: web/analyze-worker.ts's answer)
    `export { analyzeCell } from ${J(join(web, "../src/dataflow.ts"))};`,
    `export { analysisToWire } from ${J(join(web, "../src/analysis-wire.ts"))};`,
  ].join("\n"));
  const b = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm" });
  if (!b.success) throw new Error(String(b.logs));
  copyFileSync(join(here, "test-blank-cells.page.js"), join(site, "page.js"));
  writeFileSync(join(site, "index.html"), '<!doctype html><script type="module" src="/page.js"></script>');
  const files = { "/": "index.html", "/all.js": "all.js", "/page.js": "page.js" };
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
    const f = files[new URL(req.url).pathname];
    return f ? new Response(Bun.file(join(site, f)), { headers: { "content-type": f.endsWith(".html") ? "text/html" : f.endsWith(".css") ? "text/css" : "text/javascript" } }) : new Response(null, { status: 404 });
  } });
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
  let port;
  for (let i = 0; i < 200 && !port; i++) { try { port = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]; } catch { await sleep(50); } }
  if (!port) throw new Error("no DevTools port");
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
  const r = await ev("window.run()", 60000);
  const want = ["[1]", "[ ]", "[ ]", "[2]", "[3]"];
  check(J(r?.shown) === J(want), "run one by one: the counts shown are Jupyter's (the blanks none, the cells after numbered on)", { want, got: r?.shown });
  check(J(r?.saved?.map((n) => (n == null ? null : Number(n)))) === J([1, null, null, 2, 3]), "…and saved so (the blanks' execution count none)", r?.saved);
  check(J(r?.sent) === J(["1+1", "print('COUNT')", "# only a comment"]), "…and only the cells with code sent to the kernel (a comment's cell is code)", r?.sent);
  check(r?.blankOut === "" && r?.blankSaved === "[]", "a blank cell that had output: run, its output cleared", { shown: r?.blankOut, saved: r?.blankSaved });
  // (the engine forgets the names a cell no longer defines first (host.forget), then runs the cell as it plans it:
  //  a blank one too, with what it says to forget and scope, not skipped by the notebook)
  check(r?.reactive?.[0]?.code === "" && J(r.reactive[0].forget) === J(["x"]), "the reactive notebook: a cell that defined x, cleared to blank and run: x forgotten", { r: r?.reactive, all: r?.rall });
  check(r?.reactive?.filter((m) => !m.code.trim()).length === 2, "…and the blank cell's own run sent as the engine planned it, not skipped", r?.reactive);
  check(J(r?.allShown) === J(["[4]", "[ ]", "[ ]", "[5]", "[6]"]), "Run all: the blanks no count, the others numbered on", r?.allShown);
  // (each run sent with the number it shows, a syntax error's Cell In[N]: Run all's three queued at once too)
  check(J(r?.counts) === J([1, 2, 3, 4, 5, 6]), "each run sent with the count it shows, In[N], queued runs too", r?.counts);
  check(J(r?.deleted) === J({ counts: [1, 2], ids: ["b"], shown: ["[2]"] }), "a cell deleted while it runs: its run counts, and the run queued behind it shows the count it was sent with", r?.deleted);
  check(errors.length === 0, "no page errors", errors);
} catch (e) {
  check(false, "the run threw: " + String(e?.stack ?? e).slice(0, 600));
} finally {
  ws?.close();
  if (chrome) try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server?.stop(true);
  await sleep(100);
  rmSync(site, { recursive: true, force: true });
  rmSync(profile, { recursive: true, force: true });
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  ") : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
