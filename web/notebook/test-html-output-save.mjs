// ci: web-runner order=407 runner=bun chrome
// HTML output (IPython.display.HTML, a table) from a cell run, in headless Chromium: through the real WorkerKernel (a
// stand-in worker publishing the display) into the real notebook component over the real journal store. The output is
// shown, and once saved it is kept: the snapshot, the saved record, the .ipynb export and a reload each hold it as
// display_data with its text/html and text/plain (Codex B21 F1: saveOutputs had no case for HTML output, so it was
// saved as no outputs at all).
//   CHROME=google-chrome bun web/notebook/test-html-output-save.mjs
import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname, web = join(here, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const site = mkdtempSync(join(tmpdir(), "sb-htmlsave-site-")), profile = mkdtempSync(join(tmpdir(), "sb-htmlsave-chrome-"));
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
  copyFileSync(join(here, "test-html-output-save.page.js"), join(site, "page.js"));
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
  const r = await ev("window.run()", 120000);
  for (const [i, b] of (r?.html ?? []).entries()) {
    const want = J([{ output_type: "display_data", data: b, metadata: {} }]);
    check(r.shown[i].length > 0, `HTML ${i}: shown when the cell ran`, r.shown[i]);
    for (const k of ["snapshot", "saved", "exported", "reloaded"]) check(J(r[k][i]) === want, `HTML ${i}: the ${k} outputs hold it, display_data with its text/html and text/plain`, { want: JSON.parse(want), got: r[k][i] });
  }
  check(r?.html?.length === 2, "two HTML outputs run and checked", r);
  // (the page's mark of a host's output: on its own key, a kernel's own metadata kept as it came (Codex on #3541: a
  //  non-object "sagebrush" value was replaced); isolated when drawn, and when loaded again with this browser's interpreter)
  const md = { sagebrush: "run-42", tags: ["review"], "sagebrush.host": true };
  check(J(r?.fromRemote?.md) === J(md) && r.fromRemote.inline === 0 && r.fromRemote.hosts === 1 && !r.fromRemote.mark, "a remote kernel's output: isolated, saved with its own metadata as it came and the page's mark on its own key", r?.fromRemote);
  check(J(r?.reloaded2?.md) === J(md) && r.reloaded2.inline === 0 && r.reloaded2.hosts === 1 && !r.reloaded2.mark, "loaded again with this browser's interpreter: still isolated, its metadata unchanged", r?.reloaded2);
  // (a kernel's own "sagebrush.host" value (Codex on #3541): never overwritten, and its presence alone isolates)
  const own = { "sagebrush.host": "batch-a", tags: ["review"] };
  check(J(r?.ownKey?.md) === J(own) && r.ownKey.inline === 0 && r.ownKey.hosts === 1, "a kernel's own \"sagebrush.host\" value: saved as it came, the output isolated", r?.ownKey);
  check(J(r?.ownKeyLocal?.md) === J(own) && r.ownKeyLocal.inline === 0 && r.ownKeyLocal.hosts === 1 && !r.ownKeyLocal.mark, "loaded again with this browser's interpreter: the key's presence alone keeps it isolated, unchanged", r?.ownKeyLocal);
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
