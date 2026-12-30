// ci: web-runner order=408 runner=bun chrome
// Rich output from a cell run keeps every MIME type in its display and the display's metadata, in headless Chromium:
// through the real WorkerKernel (a stand-in worker) into the real notebook component over the real journal store. An
// SVG, a PNG (with its display size), Markdown, LaTeX, HTML and a JSON-only display, each with an extra +json MIME type
// and custom metadata: the snapshot, the saved record, the .ipynb export and a reload each hold every one as
// display_data with its whole bundle (a JSON MIME type's text as its JSON) and its metadata as given (Codex, #2561's
// follow-up: a drawn output kept only what its element showed, and no metadata but a picture's size).
//   CHROME=google-chrome bun web/notebook/test-rich-output-fidelity.mjs
import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHROME_START_MS, devtoolsPort } from "../test-port.mjs";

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
  copyFileSync(join(here, "test-rich-output-fidelity.page.js"), join(site, "page.js"));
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
  const port = await devtoolsPort(profile, CHROME_START_MS, { child: chrome });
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
  for (const [name, same] of Object.entries(r.marks)) check(same, `${name}: same result across file formats, different when its contents change`);
  const KINDS = ["SVG", "PNG", "Markdown", "LaTeX", "HTML", "JSON only"];
  const decoded = (b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, /(^application\/json$|\+json$)/.test(k) && typeof v === "string" ? JSON.parse(v) : v]));
  for (const [i, [b, md]] of (r?.html ?? []).entries()) {
    const want = J([{ output_type: "display_data", data: decoded(b), metadata: md }]);
    check(r.shown[i].length > 0, `${KINDS[i]}: shown when the cell ran`, r.shown[i]);
    for (const k of ["snapshot", "saved", "exported", "reloaded"]) check(canon(r[k][i]) === canon(JSON.parse(want)), `${KINDS[i]}: the ${k} outputs hold every MIME type and the metadata as given`, { want: JSON.parse(want), got: r[k][i] });
  }
  check(r?.html?.length === 6, "six rich outputs run and checked", r);
  const s = await ev("window.runScenes()", 120000);
  const SCENE = "application/vnd.sagebrush.scene3d+json";
  const small = JSON.parse(s?.scenes?.[0]?.[SCENE] ?? "null");
  check(s?.ranMounts === 2, "3D: both scenes shown in the viewer when their cells ran", s?.ranMounts);
  for (const k of ["snapshot", "saved", "exported", "reopened", "rebuilt"]) {
    const [a, b] = [s?.[k]?.[0]?.[0]?.data ?? {}, s?.[k]?.[1]?.[0]?.data ?? {}];
    check(J(a[SCENE]) === J(small) && !!a["image/svg+xml"], `3D: a small scene kept, as its JSON, with its picture (${k})`, a[SCENE]);
    check(!(SCENE in b) && !!b["image/svg+xml"], `3D: a scene over 8 MB left out, its picture kept (${k})`, Object.keys(b));
  }
  check(s?.reloadMounts === 1, "3D: opened again, the small scene shown in the viewer (the big one, left out, not)", s?.reloadMounts);
  check(errors.length === 0, "no page errors", errors);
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
