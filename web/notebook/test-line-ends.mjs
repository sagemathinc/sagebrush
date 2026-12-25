// ci: web-runner order=610 runner=bun chrome
// A notebook file's line ends (\r\n, \r): read as \n, which everything here has, and noted, so that a cell nobody changed is
// written back exactly (#2891). First the reader and the writers; then, in headless Chromium, the real notebook component
// over the workspace's own store and the journal's: opened, saved, merged with another copy's changes (written into the same
// store), edited by an agent. A textarea turns them into \n, which was saved.
//   CHROME=google-chrome bun web/notebook/test-line-ends.mjs
import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHROME_START_MS, devtoolsPort } from "../test-port.mjs";
import { fromFile, toIpynb } from "./ipynb.js";
import { fitCells, fromNbformat } from "./nbformat.js";
import { notebookSlices } from "../workspace/export/stream";
import { ipynbObject } from "../workspace/file-bytes";

const here = new URL(".", import.meta.url).pathname, web = join(here, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const site = mkdtempSync(join(tmpdir(), "sb-lines-site-")), profile = mkdtempSync(join(tmpdir(), "sb-lines-chrome-"));
let server, chrome, ws, checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + (detail === undefined ? "" : " " + J(detail).slice(0, 400))); };
// the reader and the writers
{
  const nb = (metadata, source, more = {}) => ({ cells: [{ cell_type: "code", id: "a", metadata, source, execution_count: null, outputs: [], ...more }], metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" }, language_info: { name: "python" } }, nbformat: 4, nbformat_minor: 5 });
  const open = (o) => fromFile("a.ipynb", J(o)), write = (d) => JSON.parse(toIpynb(d));
  const pace = () => ({ signal: new AbortController().signal, breathe: async () => {}, stopped: () => { throw new Error("cancelled"); } });
  const exported = async (d) => { let s = ""; const dec = new TextDecoder(); for await (const b of notebookSlices(d, ipynbObject, pace())) s += dec.decode(b, { stream: true }); return s; };
  // (whatever the metadata is, and beside a run time: kept, with no note left in the file)
  for (const md of [{}, { tags: ["x"] }, { sagebrush: {} }, { sagebrush: { ms: 5 } }, { z: 1, sagebrush: { x: 1, ms: 5 } }, { sagebrush: "x" }, { sagebrush: null }, { sagebrush: [1] }, { sagebrush: { source: 5, x: 1 } }, { sagebrush: { source: "vendor" } }, { sagebrush: { source: ["a\r\nb\rc"] } }, { sagebrush_source: "vendor" }, { sagebrush_source: ["a\nb"], z: 1 }, { sagebrush_source: [5] }, { sagebrush_source: null }]) {
    const o = nb(md, ["a\r\n", "b\rc"]), d = open(o), want = o;
    check(d.cells[0].code === "a\nb\nc" && J(write(d)) === J(want), `metadata ${J(md)}: read with \\n, written as it was`, write(d).cells[0]);
    check((await exported(d)) === toIpynb(d), `metadata ${J(md)}: the workspace's export the same`);
    check(J(write(open(write(d)))) === J(want), `metadata ${J(md)}: ...twice`);
    d.cells[0].code = "a\nb\nc2";
    check(J(write(d).cells[0]) === J({ ...want.cells[0], source: ["a\n", "b\n", "c2"] }), `metadata ${J(md)}: changed: \\n, and no note`, write(d).cells[0]);
    const kept = fitCells(d.cells);
    check((/a\\r/.test(J(md)) || !/a\\r/.test(J(kept))) && J(write({ ...d, cells: kept }).cells[0]) === J(write(d).cells[0]), `metadata ${J(md)}: ...and what is stored has no note, the rest as it was`, kept);
    // (something set beside the note since, "Run only by hand" say: written, with the line ends)
    const e = open(o), c = e.cells[0], sb = { ...(typeof md.sagebrush === "object" && !Array.isArray(md.sagebrush) ? md.sagebrush : {}), manual: true };
    c.metadata = { ...c.metadata, sagebrush: sb };
    check(J(write(e).cells[0].source) === J(o.cells[0].source) && J(write(e).cells[0].metadata.sagebrush) === J(sb), `metadata ${J(md)}: a setting made since is written`, write(e).cells[0]);
    // (the same metadata in a file with \n only: also as it was, read once or twice, and once the text changed)
    const p = nb(md, ["a\n", "b"]), q = open(p);
    check(J(write(q)) === J(p) && (await exported(q)) === toIpynb(q) && J(write(open(write(q)))) === J(p), `metadata ${J(md)}, \\n only: written as it was`, write(q).cells[0]);
    q.cells[0].code = "c";
    check(J(write({ ...q, cells: fitCells(q.cells) }).cells[0]) === J({ ...p.cells[0], source: ["c"] }), `metadata ${J(md)}, \\n only: changed, the metadata as it was`, write(q).cells[0]);
  }
  // (beside a note of numbers JSON doesn't keep (src/exact-json.ts), whatever the file has in `sagebrush`: both put back; the text changed, the numbers still)
  const plain = (t) => JSON.parse(t.replace(/\bNaN\b/g, '"nan"').replace(/\b9007199254740993\b/g, '"big"'));
  for (const sb of ["", ',"sagebrush":{}', ',"sagebrush":"x"', ',"sagebrush":null', ',"sagebrush":{"ms":5}', ',"sagebrush":{"x":1}']) {
    const t = J(nb({ at: 1 }, ["a\r\n", "b"])).replace('"at":1', `"k":NaN,"b":9007199254740993${sb}`), d = fromFile("a.ipynb", t), w = plain(toIpynb(d)).cells[0];
    check(d.cells[0].code === "a\nb" && J(w) === J(plain(t).cells[0]), `with numbers${sb}: both as they were`, w);
    d.cells[0].code = "a\nc";
    const cells = fitCells(d.cells), w2 = plain(toIpynb({ ...d, cells })).cells[0];
    check(!/a\\r/.test(J(cells)) && J(w2) === J({ ...plain(t).cells[0], source: ["a\n", "c"] }), `with numbers${sb}: the text changed, the numbers kept`, w2);
  }
  check(!/sagebrush/.test(J(open(nb({}, ["a\n", "b"])))), "a file with \\n only: no note");
  // (a note in a file, which an older page's export has: its text is not taken, nor kept; a value beside it is)
  for (const [note, left] of [[["a\r\nb"], {}], [["OLD\r\nb"], {}], [["OLD\r\nb", "vendor"], { sagebrush_source: "vendor" }], [[null, "vendor"], { sagebrush_source: "vendor" }]]) for (const src of [["a\n", "b"], ["a\r\n", "b"]]) {
    const own = write(open(nb({ sagebrush_source: note }, src))).cells[0];
    check(J(own) === J(nb(left, src).cells[0]), `a note ${J(note)} that came in a file isn't one`, own);
  }
  check(J(write(open(nb([1], ["a\r\n", "b"]))).cells[0].source) === J(["a\n", "b"]), "metadata that can't hold a note: \\n");
  // (nbformat 3; and the workspace's writes, an agent's say)
  const v3 = open({ nbformat: 3, nbformat_minor: 0, metadata: {}, worksheets: [{ cells: [{ cell_type: "code", input: ["a\r\n", "b"], metadata: {}, outputs: [] }, { cell_type: "heading", level: 2, source: ["t"], metadata: {} }] }] });
  check(v3.cells[0].code === "a\nb" && J(write(v3).cells[0].source) === J(["a\r\n", "b"]) && v3.cells[1].code === "## t", "nbformat 3", write(v3).cells);
  check(J(write({ mode: "python", ...fromNbformat(nb({}, "a\r\nb")) }).cells[0].source) === J(["a\r\n", "b"]), "written as nbformat into the workspace");
}
try {
  writeFileSync(join(site, "entry.js"), [
    `export * as W from ${J(join(web, "workspace/index.ts"))};`,
    `export * as N from ${J(join(web, "notebook/journal.js"))};`,
    `export * as H from ${J(join(web, "notebook/history.js"))};`,
    `export * as IP from ${J(join(web, "notebook/ipynb.js"))};`,
    `export * as M from ${J(join(web, "notebook/marimo.js"))};`,
    `export { createNotebook } from ${J(join(web, "notebook/notebook.js"))};`,
    `export { WorkerKernel } from ${J(join(web, "notebook/worker-kernel.js"))};`,
    // (the reactive notebook's analyzer, src/dataflow.ts, in the page: web/analyze-worker.ts's answer)
    `export { analyzeCell } from ${J(join(web, "../src/dataflow.ts"))};`,
    `export { analysisToWire } from ${J(join(web, "../src/analysis-wire.ts"))};`,
  ].join("\n"));
  const b = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm" });
  if (!b.success) throw new Error(String(b.logs));
  copyFileSync(join(here, "test-line-ends.page.js"), join(site, "page.js"));
  writeFileSync(join(site, "index.html"), '<!doctype html><script type="module" src="/page.js"></script>');
  const files = { "/": "index.html", "/all.js": "all.js", "/page.js": "page.js" };
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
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
  const r = await ev("window.run()", 60000);
  for (const [name, { want, got }] of Object.entries(r ?? {})) check(J(got) === J(want), name, { got, want });
  check(Object.keys(r ?? {}).length === 49, "every case run", Object.keys(r ?? {}));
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
