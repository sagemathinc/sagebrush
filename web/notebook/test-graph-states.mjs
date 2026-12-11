// ci: web-runner order=409 runner=bun chrome
// graph()'s states (the notebook_graph agent tool) without the reactive scheduler, in headless Chromium through the
// real notebook component and the real WorkerKernel (a stand-in worker): an R notebook (never reactive) and a Python
// notebook with the reactive notebook off. A cell never run is "not run" (#4169: it was "ok", the prompt [ ]), and
// a cell whose output was loaded from a file, not computed by this interpreter, too (on the full page, staleOnLoad, it
// is "stale", as its cell is marked); one that ran is "ok", one that raised "failed", one stopped "interrupted", as the
// reactive notebook's scheduler reports them, also after switching to another notebook and back (#8719 review); a
// cell emptied and run (nothing sent, prompt [ ]) is "not run".
//   CHROME=google-chrome bun web/notebook/test-graph-states.mjs
import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname, web = join(here, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const site = mkdtempSync(join(tmpdir(), "sb-graph-site-")), profile = mkdtempSync(join(tmpdir(), "sb-graph-chrome-"));
let server, chrome, ws, checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + (detail === undefined ? "" : " " + J(detail).slice(0, 400))); };
try {
  writeFileSync(join(site, "entry.js"), [
    `export { createNotebook } from ${J(join(web, "notebook/notebook.js"))};`,
    `export { WorkerKernel } from ${J(join(web, "notebook/worker-kernel.js"))};`,
  ].join("\n"));
  const b = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm" });
  if (!b.success) throw new Error(String(b.logs));
  copyFileSync(join(here, "test-graph-states.page.js"), join(site, "page.js"));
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
  for (const name of ["r", "python"]) {
    const g = r?.[name];
    check(g?.reactiveOn === false, `${name}: the reactive notebook is off`, g);
    check(J(g?.fresh) === J(["not run", "not run", "not run", "not run", "not run"]), `${name}: before any run every cell is "not run", the one with a loaded output too`, g);
    check(J(g?.prompts) === J(["[ ]", "[ ]", "[ ]", "[ ]", "[5]"]), `${name}: …its prompts [ ], the loaded output's [5]`, g?.prompts);
    check(J(g?.ran) === J(["ok", "failed", "interrupted", "not run", "not run"]), `${name}: run: ok, raised failed, stopped interrupted; a blank cell runs nothing, the unrun cell still not run`, g?.ran);
    check(g?.rerun === "ok", `${name}: the raised cell edited and run again: ok`, g?.rerun);
    check(J(g?.back) === J(g?.ran), `${name}: switched to another notebook and back: the same states (failed and interrupted kept)`, { before: g?.ran, after: g?.back });
    check(g?.late === "failed", `${name}: a run that raised while another notebook was shown: failed on return`, g?.late);
    check(J(g?.blank) === J(["not run", "[ ]"]), `${name}: a cell that ran, emptied and run again (nothing sent): not run, its prompt [ ]`, g?.blank);
  }
  check(J(r?.staleOnLoad) === J(["not run", "stale"]), "staleOnLoad (the full page): a loaded output is stale, as its cell is marked; a cell without one not run", r?.staleOnLoad);
  check(J(r?.staleRun) === J(["not run", "ok"]), "…and once run, ok", r?.staleRun);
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
