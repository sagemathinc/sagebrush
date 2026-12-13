// ci: web-runner order=411 runner=bun chrome
// A run's error and its value kept as Jupyter's error and execute_result (Codex B21 F6: both were saved as streams):
// cells run in headless Chromium through the real WorkerKernel (a stand-in worker sending the marked messages
// src/notebook-session.ts sends) into the real notebook component over the real journal store; the outputs checked in
// the snapshot, the saved row, the .ipynb export, a reload, a reopened notebook and outputs saved again from its page.
// The replay's output hash the same as for the same text unmarked.
//   CHROME=google-chrome bun web/notebook/test-error-result-save.mjs
import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname, web = join(here, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
// (keys in any order)
const sortedDeep = (v) => (Array.isArray(v) ? v.map(sortedDeep) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortedDeep(v[k])])) : v);
const canon = (v) => J(sortedDeep(v));
const site = mkdtempSync(join(tmpdir(), "sb-richsave-site-")), profile = mkdtempSync(join(tmpdir(), "sb-richsave-chrome-"));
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
  copyFileSync(join(here, "test-error-result-save.page.js"), join(site, "page.js"));
  // (standards mode, as the product page is: KaTeX doesn't typeset in quirks mode)
  writeFileSync(join(site, "index.html"), '<!doctype html><script type="module" src="/page.js"></script>');
  writeFileSync(join(site, "katex.css"), "");
  const files = { "/": "index.html", "/all.js": "all.js", "/page.js": "page.js", "/sagebrush-math.js": "sagebrush-math.js", "/katex/katex.min.css": "katex.css" };
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
    // (the 3D viewer: a stand-in that counts its mounts, and is given a scene only if it's an object read from JSON)
    if (new URL(req.url).pathname === "/sagebrush-viewer3d.js") return new Response("window.SagebrushViewer3d = { mount(fig, scene) { if (scene && typeof scene === 'object' && Array.isArray(scene.objects)) window.sceneMounts = (window.sceneMounts ?? 0) + 1; } };", { headers: { "content-type": "text/javascript" } });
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
  const TB = ["Traceback (most recent call last):", '  File "<cell>", line 1, in <module>', "ValueError: bad"];
  const want = [
    [{ output_type: "stream", name: "stdout", text: "p\n" }, { output_type: "error", ename: "ValueError", evalue: "bad", traceback: TB }],
    [{ output_type: "execute_result", execution_count: 2, data: { "text/plain": "2" }, metadata: {} }],
    [{ output_type: "display_data", data: { "text/plain": "shown", "text/html": "<i>shown</i>" }, metadata: {} }, { output_type: "execute_result", execution_count: 3, data: { "text/plain": "PLAIN", "text/html": "<b>value</b>" }, metadata: { "text/html": { isolated: true } } }],
    [{ output_type: "stream", name: "stdout", text: "p\n" }, { output_type: "execute_result", execution_count: 4, data: { "text/plain": "1" }, metadata: {} }, { output_type: "execute_result", execution_count: 4, data: { "text/plain": "2" }, metadata: {} }, { output_type: "stream", name: "stdout", text: "q\n" }],
    [{ output_type: "stream", name: "stdout", text: "p\n" }, { output_type: "execute_result", execution_count: 5, data: { "text/plain": "2" }, metadata: {} }],
  ];
  const canonOf = (v) => (Array.isArray(v) ? v.map(canonOf) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonOf(v[k])])) : v);
  const joined = (os) => os.map((o) => (o.output_type === "stream" && Array.isArray(o.text) ? { ...o, text: o.text.join("") } : o));
  // (the same, but that an error's or a value's text is in a <pre> of its own)
  const merged = (hs) => hs?.map((x) => x.replaceAll('</pre><pre class="txt">', ""));
  check(J(merged(r?.shown)) === J(merged(r?.shownPlain)), "shown on the page as the same text unmarked is", { marked: r?.shown, plain: r?.shownPlain });
  for (const k of ["snapshot", "saved", "exported", "reloaded", "reopened", "rebuilt"])
    for (let i = 0; i < want.length; i++) check(J(canonOf(joined(r?.[k]?.[i] ?? []))) === J(canonOf(want[i])), `cell ${i + 1}: the ${k} outputs, Jupyter's kinds and fields`, { want: want[i], got: r?.[k]?.[i] });
  check(r?.hashes?.length === 5 && r.hashes.every((h, i) => h === r.plainHashes[i]), "the replay's output hash of each run the same as unmarked", { marked: r?.hashes, plain: r?.plainHashes });
  check(r?.old?.length === 5 && r.old.every((h, i) => h === r.plainOld[i]), "…and its old hash (outOld) the same as the messages cut as before the marks", { marked: r?.old, plain: r?.plainOld });
  check(J(r?.coloured?.got) === J([r?.coloured?.want]), "a coloured traceback, loaded and saved again from the page: as loaded, its colour codes kept", r?.coloured);
  check(!/\x1b/.test(r?.coloured?.shown ?? "\x1b") && /ValueError: bad/.test(r?.coloured?.shown ?? ""), "…and shown without them", r?.coloured?.shown);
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
