// ci: web-runner order=406 runner=bun chrome
// Saved notebooks opened in headless Chromium through the real notebook component (createNotebook) over the real journal
// store, with the real math module: once KaTeX has typeset an execute_result's LaTeX or Markdown math, with no edit and
// no run, the outputs are exactly what was saved (every MIME type, the metadata, the execution count, execute_result)
// in the snapshot, the saved record, the .ipynb export and a reload (Codex B06-p2 F1: typesetting changed the output's
// text, so the "unchanged since load" guard broke and autosave rebuilt the outputs from the page's partial bundles).
// A plain-Markdown control; text written into a loaded stream in place still counts as a change; and so does a loaded
// picture redrawn by a run (one output before and after, no text: only the guard's element check sees it).
//   CHROME=google-chrome bun web/notebook/test-typeset-keeps-outputs.mjs
import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname, web = join(here, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const site = mkdtempSync(join(tmpdir(), "sb-typeset-site-")), profile = mkdtempSync(join(tmpdir(), "sb-typeset-chrome-"));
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
  ].join("\n"));
  const b = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm" });
  if (!b.success) throw new Error(String(b.logs));
  // (the real math module, as the page loads it; its stylesheet served empty: CSS changes no text)
  const m = await Bun.build({ entrypoints: [join(web, "math.ts")], outdir: site, naming: "sagebrush-math.js", target: "browser", format: "esm" });
  if (!m.success) throw new Error(String(m.logs));
  copyFileSync(join(here, "test-typeset-keeps-outputs.page.js"), join(site, "page.js"));
  // (standards mode, as the product page is: KaTeX doesn't typeset in quirks mode)
  writeFileSync(join(site, "index.html"), '<!doctype html><script type="module" src="/page.js"></script>');
  writeFileSync(join(site, "katex.css"), "");
  const files = { "/": "index.html", "/all.js": "all.js", "/page.js": "page.js", "/sagebrush-math.js": "sagebrush-math.js", "/katex/katex.min.css": "katex.css" };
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
  const results = await ev("window.run()", 120000);
  check(Array.isArray(results) && results.length === 5, "three saved outputs opened, typeset and checked; the stream row; the rerun row", results);
  for (const r of results ?? []) {
    // (a loaded picture, the cell run again and a different one drawn: the same count of outputs and no text, so only
    //  the guard's element check sees the change; the new picture saved)
    if (r.rerun) {
      for (const k of ["snapshot", "saved", "reloaded"]) check(J(r[k]).includes("NEW") && !J(r[k]).includes("OLD"), `a loaded picture redrawn by a run: the ${k} outputs the new one`, r[k]);
      continue;
    }
    if (r.stream) {
      check(J(r.snapshot) !== J(r.original) && /written later/.test(J(r.snapshot)), `${r.what}: seen as a change (the snapshot has the text written)`, r.snapshot);
      continue;
    }
    if (r.math) check(r.typeset, `${r.what}: KaTeX typeset it`);
    for (const k of ["snapshot", "saved", "exported", "reloaded"]) check(J(r[k]) === J(r.original), `${r.what}: the ${k} outputs are the ones saved, exactly`, { want: r.original, got: r[k] });
  }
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
