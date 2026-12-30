// ci: web-sync.2 order=57 chrome solo
// Files kept once used, not in the offline download (web/sw.js ONCE, web/build.ts KEPT_ONCE): the Files panel's PDF
// preview, Plotly and networkx, in the notebook page.  Never used, then offline: each says what is missing and that it
// needs a connection once.  Used once, then offline: each works.  A new version of the site keeps what hasn't changed; a
// damaged kept copy is never used; the least recently used goes first, but nothing used in the last 10 minutes; with
// little room a file is used and not kept.  A file read while another downloads stays, a stalled request holds no
// download, what an older build kept stays until it is moved, "keep everything downloaded" fetches what a new version
// changed, and what a first visit showed before the service worker was there is kept.  The Agents page and the whiteboard, kept by a rule of their own (PAGES), open
// offline beside them, no file of theirs in this store.  A person's files and the optional packages' cache stay as they
// were.
//
//   bun web/build.ts && node web/test-kept-once.mjs [--fault NAME]      (CHROME=... for the browser)
//
// --fault serves the site with one of FAULTS planted: the run must then fail (exit 1).
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort, freePort } from "./test-port.mjs";

const J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const here = new URL(".", import.meta.url).pathname, DIST = process.env.SB_DIST ?? join(here, "dist");
const t0 = Date.now();
let failures = 0;
const ok = (c, what) => { console.log(`${c ? "ok   " : "FAIL "}${what} [${Math.round((Date.now() - t0) / 1000)} s]`); if (!c) failures++; };
const sha = (b) => createHash("sha256").update(b).digest("hex");

// (each fault: the file it changes, and how; a file the service worker checks gets its new digest there too)
const FAULTS = {
  "never-kept": ["sw.js", "const onceFit = (r) => ", "const onceFit = (r) => false && "],
  "kept-per-version": ["sw.js", 'cache: "sb-once-v1"', 'cache: "sb-once-v1" + VERSION'],
  "damaged-used": ["sw.js", "!== w.sha256) bytes = null;", '=== "") bytes = null;'],
  "newest-first": ["sw.js", "sort((a, b) => a.used - b.used)", "sort((a, b) => b.used - a.used)"],
  "no-ten-minutes": ["sw.js", "|| r.used > now - S.hold", ""],
  "use-queued": ["sw.js", "ev.waitUntil(onceUsed(p).catch(() => {}))", "ev.waitUntil(storeSerial(ONCE, () => onceUsed(p)).catch(() => {}))"],
  "keep-queued": ["sw.js", "oncePaths.has(p) ? onceFetch(p) : offlineSerial(", "oncePaths.has(p) ? offlineSerial(() => onceFetch(p)) : offlineSerial("],
  "no-renew": ["sw.js", "onceRenew().catch(() => {});", ""],
  "carry-deletes": ["sw.js", "if (await cache.match(k)) continue;", ""],
  "no-reserve": ["sw.js", "quota - usage - bytes.byteLength < reserve", "false"],
  "no-carry": ["sw.js", "if (oncePaths.has(p) && !(await onceKeep(", "if (oncePaths.has(p) && false && !(await onceKeep("],
  // (the kept-once files not the build's list but all that SHELL and LAZY leave over: PAGES' files among them)
  "left-over": ["sw.js", "new Set(KEPT_ONCE.map((p) => new URL(p, scope).pathname))", "new Set([...wanted.keys()].filter((p) => !shellPaths.has(p)))"],
  "first-visit": ["sw.js", "(oncePaths.has(p) ? onceFetch(p) : ", "(oncePaths.has(p) ? Promise.resolve() : "],
  "old-words-import": ["sagebrush-worker.js", "keptOnce:[", "keptOnce:[],x:["],
  // (in the page itself: its script's hash is in the page)
  "renderers-untold": ["page", 'const post = ServiceWorker.prototype.postMessage; ServiceWorker.prototype.postMessage = function (m, ...a) { if (!/^sagebrush-/.test(m?.keep?.[0])) return post.call(this, m, ...a); }'],
  "old-words-page": ["page", 'Object.defineProperty(Navigator.prototype, "onLine", { get: () => true })'],
};
const fault = process.argv.includes("--fault") ? process.argv[process.argv.indexOf("--fault") + 1] : null;
if (fault !== null && !Object.hasOwn(FAULTS, fault)) throw new Error(`--fault: one of ${Object.keys(FAULTS).join(", ")}`);

let SW = readFileSync(join(DIST, "sw.js"), "utf8");
const literal = (name) => JSON.parse(new RegExp(`^const ${name} = (.*);$`, "m").exec(SW)[1]);
const DIGESTS = literal("DIGESTS"), LAZY = literal("LAZY"), SHELL = literal("SHELL"), VERSION = /^const VERSION = "([0-9a-f]{16})";$/m.exec(SW)[1];
const ONCE = literal("KEPT_ONCE"), PAGE_FILES = [...new Set([...Object.entries(literal("PAGES")).flatMap(([p, files]) => [...files, p]), ...Object.values(literal("EXTRAS")).flat()])];
const the = (re) => { const l = ONCE.filter((p) => re.test(p)); if (l.length !== 1) throw new Error(`not one file ${re} kept once used: ${ONCE}`); return l[0]; };
const NETWORKX = the(/^lib\/pkg-pypi-networkx\.src\./), PLOTLY_PY = the(/^lib\/mod-plotly\.src\./), PLOTLY = the(/^sagebrush-plotly\.js$/), PDF = the(/^sagebrush-pdf\.js$/), PDF_WORKER = the(/^sagebrush-pdf-worker\.js$/);
const CMAPS = the(/^sagebrush-pdf-cmaps\.bin$/), JPX = the(/^sagebrush-pdf-openjpeg\.wasm$/), JBIG2 = the(/^sagebrush-pdf-jbig2\.wasm$/);
const digest = (p) => DIGESTS[p].sha256;

const tmp = mkdtempSync(join(tmpdir(), "sb-kept-once-")), overridesFile = join(tmp, "overrides.json"), logFile = join(tmp, "requests.log");
const overrides = {};
const serveInstead = (path, body) => { const file = join(tmp, sha(path).slice(0, 12)); writeFileSync(file, body); overrides["/" + path] = { file }; writeFileSync(overridesFile, J(overrides)); };
// (`text` served as the build's file `name`, and the service worker given its digest)
const change = (name, text) => {
  const d = DIGESTS[name], was = `${J(name)}:{"sha256":"${d.sha256}","size":${d.size}}`;
  if (SW.split(was).length !== 2) throw new Error(`sw.js: ${name}'s digest isn't there once`);
  DIGESTS[name] = { sha256: sha(text), size: Buffer.byteLength(text) };
  SW = SW.replace(was, `${J(name)}:${J(DIGESTS[name])}`);
  serveInstead([...SHELL, ...LAZY].find((p) => p.split("?")[0] === name) ?? name, text);
};
writeFileSync(overridesFile, "{}");
writeFileSync(logFile, "");
if (fault && FAULTS[fault][0] !== "page") {
  const [file, a, b] = FAULTS[fault], text = file === "sw.js" ? SW : readFileSync(join(DIST, file), "utf8");
  if (!text.includes(a)) throw new Error(`--fault ${fault}: its place in ${file} isn't there`);
  if (file === "sw.js") SW = text.replace(a, () => b); else change(file, text.replaceAll(a, () => b));
}
serveInstead("sw.js", SW);
const requests = () => readFileSync(logFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).path.slice(1));

const port = await freePort();
let url = `http://127.0.0.1:${port}/`;
let server;
const serve = async () => {
  server = spawn("python3", [join(here, "serve.py"), String(port)], { stdio: "ignore", env: { ...process.env, SB_DIST: DIST, SB_SERVE_OVERRIDES: overridesFile, SB_SERVE_LOG: logFile } });
  for (let i = 0; i < 100; i++) { if (await fetch(url + "manifest.webmanifest").then((r) => r.ok, () => false)) return; await sleep(100); }
  throw new Error("the server didn't start");
};
await serve();
const profile = mkdtempSync(join(tmpdir(), "sb-kept-once-p-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", "--window-size=1280,800", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const cleanup = () => { chrome.kill(); server.kill(); };
process.on("uncaughtException", (e) => { console.log("FAIL " + (e?.stack ?? e)); cleanup(); process.exit(1); });
setTimeout(() => { console.log("FAIL the run did not finish in 10 min (a hang)"); cleanup(); process.exit(1); }, 10 * 60000).unref();
const cdp = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${cdp}/json`)).json(); break; } catch { await sleep(100); } }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0, down = false;
const waiting = new Map(), sessions = new Set();
const send = (method, params = {}, sessionId) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(J({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
const network = (s) => send("Network.emulateNetworkConditions", { offline: down, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }, s);
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? { error: m.error }), waiting.delete(m.id));
  // (a worker, the interpreter's say: offline from its start when the page is)
  if (m.method === "Target.attachedToTarget") {
    const s = m.params.sessionId;
    sessions.add(s);
    // (none awaited: one that waits answers only once it runs)
    if (m.params.targetInfo.type === "worker") (void send("Network.enable", {}, s), void network(s));
    void send("Runtime.runIfWaitingForDebugger", {}, s);
  }
  if (m.method === "Target.detachedFromTarget") sessions.delete(m.params.sessionId);
};
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(`${expression.slice(0, 200)}: ${J(r.exceptionDetails).slice(0, 800)}`); return r.result?.value; };
const until = async (f, ms = 30000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) if (await (typeof f === "string" ? ev(f).catch(() => false) : f())) return true; return false; };
const reload = async () => { await send("Page.navigate", { url: "about:blank" }); await send("Page.navigate", { url }); if (!(await until("!!window.sagebrush?.notebook?.cells && document.querySelector('#status')?.textContent.startsWith('ready')", 90000))) throw new Error("the page didn't start"); };
// (offline: the server gone, as a service worker's fetches don't follow the page's emulation, and navigator.onLine false)
const offline = async (v) => {
  down = v;
  if (v) { server.kill(); await until(() => fetch(url).then(() => false, () => true)); } else await serve();
  await send("Network.clearBrowserCache");
  for (const s of [undefined, ...sessions]) await network(s);
};

// ---- what the page does with each of the three
const run = async (code) => {
  await ev(`sagebrush.notebook.load({ mode: "python", cells: [{ id: "c", code: ${J(code)}, outputs: [] }] }); sagebrush.notebook.runAll().then(() => 1, () => 1)`);
  return ev("sagebrush.notebook.cells()[0].out.textContent");
};
const networkx = () => run("import networkx as nx\nprint('nodes', nx.path_graph(5).number_of_nodes())");
const figure = async () => {
  await ev(`sagebrush.notebook.load({ mode: "python", cells: [{ id: "p", code: "", n: "1", outputs: [{ output_type: "execute_result", execution_count: 1, metadata: {}, data: { "application/vnd.plotly.v1+json": { data: [{ type: "scatter", x: [0, 1, 2], y: [1, 3, 2] }] } } }] }] })`);
  const el = `sagebrush.notebook.root.querySelector("sb-plotly-output")`;
  await until(`!!${el}?.ready`);
  return ev(`${el}.ready.then(() => ${el}.querySelector(".sb-plotly-live") ? "drawn" : "nothing", () => ${el}.textContent)`);
};
const pdfOf = (objs) => {
  let out = "%PDF-1.4\n";
  const at = objs.map((o, i) => { const k = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return k; }), xref = out.length;
  return out + `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + at.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("") + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
};
const page = (content, resources = "<< >>", more = []) => pdfOf(["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Resources ${resources} /Contents 4 0 R >>`, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, ...more]);
const PLAIN = page("1 0 0 rg 20 20 100 50 re f");
// (text in a CJK font that isn't embedded: only PDF.js's CMaps, a file of their own, say what its codes are)
const CJK = page("BT /F1 48 Tf 10 30 Td <65E5672C8A9E> Tj ET", "<< /Font << /F1 5 0 R >> >>", [
  "<< /Type /Font /Subtype /Type0 /BaseFont /HeiseiMin-W3 /Encoding /UniJIS-UCS2-H /DescendantFonts [6 0 R] >>",
  "<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HeiseiMin-W3 /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /FontDescriptor 7 0 R /DW 1000 >>",
  "<< /Type /FontDescriptor /FontName /HeiseiMin-W3 /Flags 6 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>"]);
const PANEL = "document.querySelector('.sbfprev')";
const showPdf = async (name) => {
  await ev(`(document.querySelector(".sbfprev .ph .x")?.click(), 1)`);
  await until(`document.querySelector("#wsfilesbtn")?.hidden === false`);
  await ev(`(document.querySelector("#wssidebar").hidden && document.querySelector("#wsfilesbtn").click(), 1)`);
  const row = `#wssidebar .frow[data-path=${J("/" + name)}]`;
  if (!(await until(`!!document.querySelector(${J(row)})`))) throw new Error("no row for " + name);
  await ev(`(document.querySelector(${J(row)}).click(), 1)`);
  await until(`${PANEL}?.querySelector(".sbpdf")?.dataset.page === "1" || /can.t be shown|isn.t on this device/.test(${PANEL}?.textContent ?? "")`, 30000);
  return ev(`(${PANEL}?.querySelector(".sbpdf")?.dataset.page === "1" ? "drawn " : "") + ${PANEL}?.textContent`);
};

// ---- the browser's stores
// (at a moment when nothing is pending, the ledger's rows and the cache's entries, {path or digest: row})
const kept = async () => {
  let s;
  await until(async () => {
    s = await ev(`(async () => {
      const rows = await new Promise((ok, no) => { const r = indexedDB.open("sb-once-ledger", 2); r.onupgradeneeded = () => r.result.createObjectStore("e", { keyPath: "digest" }); r.onerror = () => no(r.error); r.onsuccess = () => { const q = r.result.transaction("e").objectStore("e").getAll(); q.onsuccess = () => (r.result.close(), ok(q.result)); }; });
      return { rows, keys: (await (await caches.open("sb-once-v1")).keys()).map((k) => /([0-9a-f]{64})\\.json$/.exec(k.url)[1]) };
    })()`);
    return s.rows.every((r) => r.state === "kept") && J(s.rows.map((r) => r.digest).sort()) === J(s.keys.sort());
  }, 10000);
  return new Map(s.rows.map((r) => [ONCE.find((p) => digest(p) === r.digest) ?? r.digest, r]));
};
const has = async (...ps) => until(async () => { const k = await kept(); return ps.every((p) => k.has(p)); }, 20000);
// (rows and entries of the test's own: [{ digest, bytes, used }], the entry's body two bytes; or a row's `used` changed)
const seed = (rows, store = "sb-once", dir = "kept") => ev(`(async () => {
  const c = await caches.open(${J(store)} + "-v1"), rows = ${J(rows)};
  for (const r of rows) await c.put(new URL(${J(dir + "/")} + r.digest + ".json", location.href).href, new Response("{}"));
  await new Promise((ok, no) => { const o = indexedDB.open(${J(store)} + "-ledger", 2); o.onupgradeneeded = () => o.result.createObjectStore("e", { keyPath: "digest" }); o.onsuccess = () => { const t = o.result.transaction("e", "readwrite"); for (const r of rows) t.objectStore("e").put({ pin: 0, state: "kept", ...r }); t.oncomplete = () => (o.result.close(), ok()); t.onerror = () => no(t.error); }; });
  return 1;
})()`);
const used = async (ago) => { const k = await kept(); return ev(`new Promise((ok) => { const o = indexedDB.open("sb-once-ledger", 2); o.onsuccess = () => { const t = o.result.transaction("e", "readwrite"); for (const r of ${J([...k].map(([p, r]) => ({ ...r, used: Date.now() - (ago[p] ?? 60) * 1000 })))}) t.objectStore("e").put(r); t.oncomplete = () => (o.result.close(), ok(1)); }; })`); };
const drop = (digests) => ev(`(async () => { const c = await caches.open("sb-once-v1"); for (const k of await c.keys()) if (${J(digests)}.some((d) => k.url.includes(d))) await c.delete(k); await new Promise((ok) => { const o = indexedDB.open("sb-once-ledger", 2); o.onsuccess = () => { const t = o.result.transaction("e", "readwrite"); for (const d of ${J(digests)}) t.objectStore("e").delete(d); t.oncomplete = () => (o.result.close(), ok()); }; }); return 1; })()`);
const damage = (p) => ev(`caches.open("sb-once-v1").then((c) => c.put(new URL("kept/${digest(p)}.json", location.href).href, new Response(new Uint8Array(${DIGESTS[p].size})))).then(() => 1)`);
// (the file as the page gets it: its SHA-256, or what went wrong)
const get = (p) => ev(`fetch(${J(p)}).then(async (r) => r.ok ? [...new Uint8Array(await crypto.subtle.digest("SHA-256", await r.arrayBuffer()))].map((b) => b.toString(16).padStart(2, "0")).join("") : "status " + r.status, () => "failed")`);
let deploys = 0;
// (`left`: an older build's cache stays, with what couldn't be moved)
const deploy = async (edit = (t) => t, left = false) => {
  serveInstead("sw.js", edit(SW).replace(`const VERSION = "${VERSION}";`, `const VERSION = "${(++deploys).toString(16).padStart(4, "0") + VERSION.slice(4)}";`));
  await send("Network.clearBrowserCache");
  const on = await ev(`new Promise((ok) => { setTimeout(() => ok(false), 60000); navigator.serviceWorker.addEventListener("controllerchange", () => ok(true), { once: true }); navigator.serviceWorker.getRegistration().then((r) => r.update()); })`);
  const v = (deploys).toString(16).padStart(4, "0");
  return on && (await until(`caches.keys().then((ks) => (${left} || ks.filter((k) => k.startsWith("sagebrush-")).length === 1) && ks.some((k) => k.startsWith("sagebrush-${v}")))`, 60000));
};

await send("Page.enable");
if (fault && FAULTS[fault][0] === "page") await send("Page.addScriptToEvaluateOnNewDocument", { source: FAULTS[fault][1] });
await send("Network.enable");
await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
await reload();
ok(await until("navigator.serviceWorker.controller !== null"), "the service worker controls the page");
await reload();
const mine = { "plain.pdf": PLAIN, "cjk.pdf": CJK, "notes.txt": "my notes" };
await ev(`(async () => { for (const [f, t] of Object.entries(${J(mine)})) await sagebrush.workspace.create("/" + f, { content: t }); return 1; })()`);
const pkgText = "{}", pkgRow = { digest: sha(pkgText), bytes: 2, used: Date.now() - 86400e3 };
await seed([pkgRow], "sb-pkg", "pkg");
ok((await run("import json, random, math, itertools\nprint(2 + 3)")).trim() === "5" && (await kept()).size === 0, "an ordinary cell runs, and nothing is kept once used yet");
ok(![...LAZY, ...SHELL, ...PAGE_FILES].some((p) => ONCE.includes(p)) && !requests().some((p) => ONCE.includes(p)), `the ${ONCE.length} files are in no other list, and none was fetched`);
ok(J(Object.keys(DIGESTS).sort()) === J([...new Set([...SHELL, ...LAZY, ...ONCE, ...PAGE_FILES].map((p) => p.split("?")[0]))].sort()), "the lists together are all the files with a digest");

// ---- never used, offline: what is missing, and that it needs a connection once
const SAYS = (what) => `${what} isn't on this device, and this device is offline. It needs a connection once`;
const three = async () => ({ networkx: await networkx(), plotly: await figure(), pdf: await showPdf("plain.pdf") });
await offline(true);
await reload();
let r = await three();
ok(r.networkx.includes(SAYS("The Python package networkx")) && !/Storage/.test(r.networkx), "never used, offline: import networkx says so: " + J(r.networkx.slice(-260)));
ok(r.plotly.includes(SAYS("Plotly")), "never used, offline: a Plotly figure says so: " + J(r.plotly));
ok(r.pdf.includes(SAYS("The PDF preview")), "never used, offline: a PDF in Files says so: " + J(r.pdf));
r = await run("import plotly");
ok(r.includes(SAYS("The Python package plotly")), "never used, offline: import plotly says so: " + J(r.slice(-220)));

// ---- used once, then offline: works
await offline(false);
await reload();
r = await three();
ok(/nodes 5/.test(r.networkx) && r.plotly === "drawn" && /^drawn /.test(r.pdf), "online, all three work: " + J(r));
await run("import plotly");
ok(await has(NETWORKX, PLOTLY_PY, PLOTLY, PDF, PDF_WORKER), "...and their files are kept: " + J([...(await kept()).keys()]));
await offline(true);
await reload();
r = await three();
ok(/nodes 5/.test(r.networkx) && r.plotly === "drawn" && /^drawn Page|^drawn /.test(r.pdf) && !/isn't on this device/.test(r.pdf), "used once, then offline: all three work: " + J(r));
r = await showPdf("cjk.pdf");
ok(/^drawn /.test(r) && r.includes("Some text or pictures may be missing here. " + SAYS("A part of the PDF preview")), "offline, a PDF that needs a part never used says so: " + J(r));

// ---- a new version of the site: kept while unchanged, and never an old file for a changed one
await offline(false);
await reload();
const before = await kept();
ok(await deploy(), "(a new version of the site is on)");
let mark = requests().length;
ok((await get(NETWORKX)) === digest(NETWORKX) && !requests().slice(mark).includes(NETWORKX), "a new version: networkx still comes from the kept copy, without a request");
{
  const after = await kept();
  ok(before.size === 5 && [...before.keys()].every((p) => after.has(p)), "a new version: every unchanged file is still kept: " + J([...after.keys()]));
}
const oldPlotly = digest(PLOTLY);
change(PLOTLY, readFileSync(join(DIST, PLOTLY), "utf8") + "\n// a later version\n");
ok(await deploy(), "(a version with another Plotly is on)");
await offline(true);
r = await get(PLOTLY);
ok(r === "failed" && (await get(PDF)) === digest(PDF), `a changed file's old copy isn't served offline (${r}), an unchanged one is`);
await offline(false);
ok((await get(PLOTLY)) === digest(PLOTLY) && digest(PLOTLY) !== oldPlotly && (await has(PLOTLY)), "...online its new version is fetched and kept");

// ---- a damaged copy: never used, fetched again
await damage(NETWORKX);
mark = requests().length;
ok((await get(NETWORKX)) === digest(NETWORKX) && requests().slice(mark).includes(NETWORKX), "a damaged kept copy isn't used: the file is fetched again");
await kept();
mark = requests().length;
ok((await has(NETWORKX)) && (await until(async () => (await get(NETWORKX)) === digest(NETWORKX) && !requests().slice(mark).includes(NETWORKX), 3000)), "...and kept again");
await damage(NETWORKX);
await damage(PDF);
await offline(true);
r = [await get(NETWORKX), await get(PDF)];
ok(r[0] === "failed" && r[1] === "failed", "offline, a damaged copy isn't served, whether its name has a hash or not: " + J(r));
await offline(false);
for (const p of [NETWORKX, PDF]) await get(p);
ok(await has(NETWORKX, PDF), "(both kept again)");

// ---- the limits: 300 files, the least recently used first, none used in the last 10 minutes
const filler = (i) => sha("filler " + i), H = 3600;
{
  const k = (await kept()).size;
  await seed(Array.from({ length: 300 - k }, (_, i) => ({ digest: filler(i), bytes: 2, used: 0 })));
  await used({ [filler(0)]: 3 * H, [NETWORKX]: 2 * H, [filler(1)]: H });
  await get(JBIG2);
  await has(JBIG2);
  let s = await kept();
  ok(s.size === 300 && s.has(JBIG2) && !s.has(filler(0)) && s.has(NETWORKX) && s.has(filler(1)), `at 300 files, one more: the least recently used alone goes (${s.size})`);
  await get(NETWORKX);
  await until(async () => (await kept()).get(NETWORKX)?.used > Date.now() - 60000, 5000);
  await get(JPX);
  await has(JPX);
  s = await kept();
  ok(s.size === 300 && s.has(JPX) && s.has(NETWORKX) && !s.has(filler(1)), "...a use counts: networkx, used again just now, stays, and the next oldest goes");
  await used({ [filler(2)]: 9 * 60 });
  const same = [...(await kept()).keys()].sort();
  ok((await get(CMAPS)) === digest(CMAPS), "every kept file used in the last 10 minutes: another is served");
  await sleep(1500);
  ok(J([...(await kept()).keys()].sort()) === J(same), "...but not kept, and none of them goes");
  await drop(Array.from({ length: 300 }, (_, i) => filler(i)));
  // (the bytes: 64 MiB together, one old row that says it has nearly all of it)
  await seed([{ digest: filler(0), bytes: 63 * 2 ** 20, used: Date.now() - H * 1000 }]);
  await get(CMAPS);
  await has(CMAPS);
  s = await kept();
  ok(s.has(CMAPS) && !s.has(filler(0)) && [...s.values()].reduce((t, x) => t + x.bytes, 0) <= 64 * 2 ** 20, "over 64 MiB together: the least recently used goes");
}

// ---- little room: used, not kept (the estimate given to the service worker by a build of the test's own, as Chrome's
// says usage + 10 GiB whatever there is: 2 GiB, all but the documents' 512 MiB and networkx's bytes, or one byte less)
for (const less of [1, 0]) {
  const quota = 2 * 2 ** 30, estimate = { quota, usage: quota - 512 * 2 ** 20 - DIGESTS[NETWORKX].size + less };
  await drop([digest(NETWORKX)]);
  ok(await deploy((t) => t.replace("estimateFn = () => navigator.storage?.estimate?.()", `estimateFn = async () => (${J(estimate)})`)), "(a build with little room is on)");
  ok((await get(NETWORKX)) === digest(NETWORKX), "networkx is served");
  if (!less) ok(await has(NETWORKX), "...and kept, with exactly the room it and the documents' reserve need");
  else (await sleep(1500), ok(!(await kept()).has(NETWORKX), "...and not kept, with a byte less room than that"));
}
await drop([digest(NETWORKX)]);
ok(await deploy(), "(a build with the browser's own estimate is on)");

// ---- a file being downloaded, another read meanwhile: at 300 files that one stays, and one not used for an hour goes
// (the answer of `path` held, its headers or the second half of its body, until the function returned is called)
const holding = (path, hold) => {
  const until = join(tmp, "go-" + Math.random().toString(36).slice(2)), was = overrides["/" + path];
  if (!was) serveInstead(path, readFileSync(join(DIST, path)));
  overrides["/" + path] = { ...overrides["/" + path], hold, until };
  writeFileSync(overridesFile, J(overrides));
  return () => { writeFileSync(until, ""); if (was) overrides["/" + path] = was; else delete overrides["/" + path]; writeFileSync(overridesFile, J(overrides)); };
};
{
  await get(NETWORKX);
  await has(NETWORKX);
  await drop([digest(JBIG2)]);
  const k = await kept();
  await seed(Array.from({ length: 300 - k.size }, (_, i) => ({ digest: filler(i), bytes: 2, used: 0 })));
  await used({ [NETWORKX]: 2 * H, [filler(1)]: H });
  await send("Network.clearBrowserCache");
  const go = holding(JBIG2, "body");
  await ev(`(window.__slow = fetch(${J(JBIG2)}).then((r) => r.arrayBuffer()).then(() => 1), 1)`);
  await sleep(1500);
  const read = await get(NETWORKX);
  await sleep(500);
  go();
  await ev("window.__slow");
  ok(read === digest(NETWORKX) && (await has(JBIG2)), "networkx is read while another file downloads, and that one is kept");
  const s = await kept();
  ok(s.has(NETWORKX) && !s.has(filler(1)) && s.size === 300, "...at 300 files: the one not used for an hour went, not networkx");
  await drop(Array.from({ length: 300 }, (_, i) => filler(i)));
}

// ---- a page the service worker didn't control at first tells it the chunks it fetched (worker-kernel.js keepChunk)
await ev(`(navigator.serviceWorker.controller.postMessage({ keep: [${J(NETWORKX)}, ${J(LAZY.find((p) => /^lib\/core\.src\./.test(p)))}] }), 1)`);
ok(await has(NETWORKX), "a first visit's networkx, told by the page, is kept");
// (what the page asks of the service worker's offline part, and its last answer within `ms`: null, none)
const offlineAsk = (m, ms = 30000) => ev(`caches.keys().then((ks) => new Promise((done) => { const c = new MessageChannel(); setTimeout(() => done(null), ${ms}); c.port1.onmessage = (e) => { if (!(e.data.filesTotal && !("failed" in e.data)) && !("bytesDone" in e.data && !("failed" in e.data))) done(e.data); }; navigator.serviceWorker.controller.postMessage({ ...${J(m)}, build: ks.find((k) => k.startsWith("sagebrush-")).slice(10) }, [c.port2]); }))`);
{
  await drop([digest(NETWORKX)]);
  await send("Network.clearBrowserCache");
  const go = holding(NETWORKX, "headers");
  await ev(`(navigator.serviceWorker.controller.postMessage({ keep: [${J(NETWORKX)}] }), 1)`);
  await sleep(1000);
  const t = Date.now(), a = await offlineAsk({ offline: "fetch", items: ["docs"] }, 25000);
  ok(a?.done === true, `...a request for it that stalls holds no download: the documentation's took ${Date.now() - t} ms: ` + J(a));
  go();
  ok(await has(NETWORKX), "...and it is kept once it comes");
}

// ---- what an older build kept with the offline download (Plotly and the PDF preview were in it) is kept so from now on
{
  await drop([PLOTLY, PDF].map(digest));
  await ev(`(async () => { const c = await caches.open("sagebrush-0ld0000000000000"); for (const p of ${J([PLOTLY, PDF])}) await c.put(new URL(p, location.href).href, await fetch(p, { cache: "no-store", headers: { "x-sb-preload": "1" } })); return 1; })()`);
  await kept();
  await drop([PLOTLY, PDF].map(digest));
  mark = requests().length;
  ok(await deploy(), "(the next version is on)");
  ok((await has(PLOTLY, PDF)) && !requests().slice(mark).some((p) => p === PLOTLY || p === PDF), "an older build's kept Plotly and PDF preview are carried over, without a request");
}
// (an older build's cache with `files`, {name: text or null, as served}, as "download all" left them there)
const older = (files) => ev(`(async () => { const c = await caches.open("sagebrush-0ld0000000000001"); for (const [p, t] of Object.entries(${J(files)})) await c.put(new URL(p, location.href).href, t === null ? await fetch(p, { cache: "no-store", headers: { "x-sb-preload": "1" } }) : new Response(t)); return 1; })()`);
// ...with no room for them now: they stay where they are, and work
{
  const quota = 2 * 2 ** 30, full = (t) => t.replace("estimateFn = () => navigator.storage?.estimate?.()", `estimateFn = async () => (${J({ quota, usage: quota - 512 * 2 ** 20 })})`);
  await older({ [PLOTLY]: null });
  await drop([digest(PLOTLY)]);
  ok(await deploy(full, true), "(a version with no room is on)");
  await sleep(3000);
  ok(!(await kept()).has(PLOTLY), "no room: an older build's Plotly isn't moved");
  await offline(true);
  await reload();
  r = await figure();
  ok(r === "drawn", "...and still works offline: " + J(r));
  await offline(false);
  await reload();
  ok((await deploy()) && (await has(PLOTLY)), "...with room again, the next version moves it");
}

// ---- "keep everything downloaded": a new version fetches those that were here and have changed, and only those
{
  const later = (p, n) => change(p, readFileSync(join(DIST, p), "utf8") + `\n// a later version ${n}\n`);
  await drop([JPX, JBIG2, CMAPS].map(digest));
  for (const p of [PDF, PDF_WORKER]) await get(p);
  await has(PDF, PDF_WORKER);
  later(PDF, 1);
  ok((await deploy()) && !(await until(async () => (await kept()).has(PDF), 5000)), "a changed PDF preview isn't fetched by a new version alone");
  ok((await offlineAsk({ offline: "keep", mode: "all" }))?.ok === true, `("keep everything downloaded" is on)`);
  later(PDF, 2);
  ok((await deploy()) && (await until(async () => (await kept()).has(PDF), 60000)), "...with that on it is, though not used since");
  // (and those an older build had with the offline download: one with another's bytes, one under another hash)
  await drop([PDF_WORKER, PLOTLY_PY].map(digest));
  await older({ [PDF_WORKER]: "// an older worker", [PLOTLY_PY.replace(/[0-9a-f]{16}/, "0123456789abcdef")]: "{}" });
  ok((await deploy()) && (await until(async () => { const k = await kept(); return k.has(PDF_WORKER) && k.has(PLOTLY_PY); }, 60000)), "...and those that an older build's offline download had, changed since");
  await sleep(2000);
  const all = await kept();
  ok(![JPX, JBIG2, CMAPS].some((p) => all.has(p)), "...but none that was never here");
  await offline(true);
  await reload();
  r = await showPdf("plain.pdf");
  ok(/^drawn /.test(r), "...offline, a PDF is shown: " + J(r));
  await offline(false);
  await reload();
  ok((await offlineAsk({ offline: "keep", mode: "off" }))?.ok === true, "(and off again)");
}

// ---- the site's other pages that work offline (PAGES): opened once, then offline, both open, none of their files here
{
  const PAGES = { "agents/": `!!document.querySelector("#editor .mb") && document.body.classList.contains("ui-next")`, "board/": `!!document.querySelector("canvas, svg, .board, #board")` };
  // (from /agents/ straight to /board/: by way of about:blank the browser now and then never sends the request)
  const open = async (p) => { if (p === "agents/") await send("Page.navigate", { url: "about:blank" }); await send("Page.navigate", { url: url + p + (p === "agents/" ? "?ui=next" : "") }); return until(`location.pathname === ${J("/" + p)} && document.readyState === "complete" && (${PAGES[p]})`, 30000); };
  const theirs = PAGE_FILES.map(digest);
  for (const p of Object.keys(PAGES)) ok((await open(p)) && (await until(`(async () => { for (const k of await caches.keys()) if (k.startsWith("sagebrush-") && (await (await caches.open(k)).match(${J("/" + p)}))) return true; return false; })()`, 60000)), `/${p} opens online, and is kept`);
  await offline(true);
  for (const p of Object.keys(PAGES)) ok(await open(p), `/${p} opens offline: ` + J(await ev("document.body?.innerText.slice(0, 80)")));
  await offline(false);
  await reload();
  const wrong = [...(await kept()).values()].filter((x) => theirs.includes(x.digest)).map((x) => PAGE_FILES.find((p) => digest(p) === x.digest));
  ok(wrong.length === 0, "none of the two pages' files is among the files kept once used: " + J(wrong));
}

// ---- nothing of a person's, and nothing of the package cache, went
{
  const now = await ev(`(async () => { const o = {}; for (const f of ${J(Object.keys(mine))}) o[f] = new TextDecoder().decode((await sagebrush.workspace.read("/" + f)).content ?? await sagebrush.workspace.read("/" + f)); return o; })()`);
  ok(J(now) === J(mine), "the person's files are as they were: " + J(Object.fromEntries(Object.entries(now).map(([k, v]) => [k, v.length]))));
  // (the page's own package set may be there beside the row put there at first)
  const pkg = await ev(`(async () => ({ there: !!(await (await caches.open("sb-pkg-v1")).match("pkg/${pkgRow.digest}.json")), rows: await new Promise((ok) => { const o = indexedDB.open("sb-pkg-ledger", 2); o.onsuccess = () => { const q = o.result.transaction("e").objectStore("e").getAll(); q.onsuccess = () => (o.result.close(), ok(q.result)); }; }) }))()`);
  const row = pkg.rows.find((x) => x.digest === pkgRow.digest);
  ok(pkg.there && row?.state === "kept" && row.used === pkgRow.used && !pkg.rows.some((x) => ONCE.some((p) => digest(p) === x.digest)), "the optional packages' cache and ledger are untouched: " + J(pkg));
}

// ---- a first visit (another origin): a PDF and a figure shown before the service worker is there, then offline
{
  url = `http://localhost:${port}/`;
  const { identifier } = await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { let go; const gate = new Promise((r) => (go = r)); window.__releaseSW = () => go(); const reg = ServiceWorkerContainer.prototype.register; ServiceWorkerContainer.prototype.register = function (...a) { return gate.then(() => reg.apply(this, a)); }; })()` });
  await reload();
  await ev(`(async () => { for (const [f, t] of Object.entries(${J(mine)})) await sagebrush.workspace.create("/" + f, { content: t }); return 1; })()`);
  r = [await figure(), await showPdf("plain.pdf"), await showPdf("cjk.pdf"), await ev("navigator.serviceWorker.controller === null")];
  ok(r[0] === "drawn" && /^drawn /.test(r[1]) && /^drawn /.test(r[2]) && r[3], "a first visit, no service worker yet: a figure and two PDFs are shown");
  await ev("(window.__releaseSW(), 1)");
  ok(await until("navigator.serviceWorker.controller !== null", 60000), "(the service worker is there)");
  ok(await has(PLOTLY, PDF, PDF_WORKER, CMAPS), "...then what showed them is kept: " + J([...(await kept()).keys()]));
  await send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  await offline(true);
  await reload();
  r = [await figure(), await showPdf("plain.pdf"), await showPdf("cjk.pdf")];
  ok(r[0] === "drawn" && /^drawn /.test(r[1]) && /^drawn /.test(r[2]) && !/may be missing/.test(r[2]), "...and offline they are shown again: " + J(r));
}
cleanup();
console.log(failures ? `${failures} failure(s)` : "all ok");
process.exit(failures ? 1 : 0);
