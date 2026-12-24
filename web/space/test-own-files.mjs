// ci: web-browser/space order=50 chrome
// Your own files in the 3D view, end to end in headless Chromium against the built site, reached by DEV's name (the
// browser maps DEV's and PROD's names to this machine), where its hooks are offered: a folder made in the workspace (two Python files, one importing the other; a Sage file
// in a subfolder; a notebook; two JavaScript files), the file browser's ⋯ on it, Open in 3D. The view shows the folder
// as a room (its files, the subfolder, the import as an arrow); a Python file is entered (its text read from the
// workspace through the page), a JavaScript file and its import, and the notebook (its cells, linked by the names that
// flow between them, with their outputs). What the page reads for the view: only the folder's files, by their paths
// exactly as listed, and within an opening's totals (files and bytes). Close. A notebook's own ⋯ Open in 3D: its room
// entered at once, Back out to its folder. Then where it is offered: every host of the site (web/build.ts SPACE_HOSTS
// is "*"), and never in the desktop app or the CLI's notebook page.
//   (after a site build: bun web/build.ts)   node web/space/test-own-files.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startChrome } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 300) : "")); if (!c) failures++; };
const port = 8600 + Math.floor(Math.random() * 90);
const server = spawn("python3", [join(here, "..", "serve.py"), String(port)], { stdio: "ignore" });
// (the hosts the gate is tried on, all this server: DEV's, PROD's, and two names that only look like DEV's)
const HOSTS = ["dev.sagebrush.space", "sagebrush.space", "xdev.sagebrush.space", "dev.sagebrush.space.example.test", "xsagebrush.space", "sagebrush.space.example.test", "www.sagebrush.space"];
const profile = mkdtempSync(join(tmpdir(), "space-own-"));
let chrome;
process.on("exit", () => { chrome?.kill("SIGKILL"); server.kill("SIGKILL"); });
// (Chrome's start, shared: up to 60 s for its DevTools port, one retry, and a failure that says why: web/test-port.mjs)
const { port: cdpPort } = await startChrome(profile, () => (chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
  `--host-resolver-rules=${HOSTS.map((h) => `MAP ${h} 127.0.0.1`).join(", ")}`, `--unsafely-treat-insecure-origin-as-secure=${HOSTS.map((h) => `http://${h}:${port}`).join(",")}`,
  "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1400,900", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] })));
const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0;
const pending = new Map(), errors = [], contexts = [];
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === "Runtime.executionContextCreated") contexts.push(m.params.context);
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description?.slice(0, 300) ?? m.params.exceptionDetails.text);
});
const send = (method, params = {}, ms = 30000) => Promise.race([new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); }), sleep(ms).then(() => ({ timeout: method }))]);
const ev = async (expr, ms) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }, ms); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result?.result?.value; };
const until = async (expr, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; ) { if (await ev(expr, 5000).catch(() => false)) return true; await sleep(150); } return false; };
const F = `document.querySelector('iframe[src*="/space/"]')?.contentWindow`;
// (in the view's own frame: as the viewer itself would post)
const inFrame = async (expr, ms = 60000) => {
  const ctx = contexts.filter((c) => c.auxData?.isDefault && /\/space\//.test(c.origin + " " + (c.name ?? "")) || (c.auxData?.isDefault && c.auxData?.frameId && c.auxData.frameId !== contexts[0]?.auxData?.frameId)).at(-1);
  const r = await send("Runtime.evaluate", { contextId: ctx?.id, awaitPromise: true, returnByValue: true, expression: expr }, ms);
  return r.result?.result?.value;
};
// (Back out of every room, one at a time: each leave's space loaded before the next)
const leaveAll = async () => { for (let k = 0; k < 6 && (await ev(`${F}.space3d.room`)) !== null; k++) { await ev(`${F}.space3d.leave()`); await sleep(400); } return until(`${F}.space3d.room === null`, 5000); };
const askFromFrame = (path, rid) => inFrame(`new Promise((res) => { const h = (e) => { if (e.data?.sagebrush === "space-file" && e.data.id === ${rid}) { removeEventListener("message", h); res(e.data.error ?? "read"); } };
  addEventListener("message", h); window.parent.postMessage({ sagebrush: "space-read", version: 1, id: ${rid}, path: ${JSON.stringify(path)} }, location.origin);
  setTimeout(() => res("no answer"), 5000); })`);

setTimeout(() => { console.log("FAIL the suite didn't end in 300 s"); process.exit(1); }, 300_000).unref();
await send("Runtime.enable");
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: `http://dev.sagebrush.space:${port}/` });
ok(await until(`location.hostname === "dev.sagebrush.space" && !!window.sagebrush?.workspace`, 30000), "the notebook page has its workspace, on DEV's name");

// ---- the folder
const NB = { mode: "python", cells: [
  { id: "t1", type: "markdown", code: "# A small notebook\nTwo numbers and their product." },
  { id: "c1", code: "x = 2\ny = 3", outputs: [] },
  { id: "c2", code: "z = x * y\nprint(z)", outputs: [{ output_type: "stream", name: "stdout", text: "6\n" }] },
  { id: "c3", code: "import math\nprint(math.pi)", outputs: [] },
] };
const JSC = "import { helper } from \"./d.js\";\n\nexport function main() {\n  return helper(2) + new Box().open();\n}\n\nclass Box {\n  open() {\n    return this.peek();\n  }\n  peek() {\n    return 1;\n  }\n}\n";
const seeded = await ev(`(async () => {
  const w = window.sagebrush.workspace;
  await w.mkdir("/proj/sub");
  await w.create("/My sketch.space.json", { content: JSON.stringify({ format: "sagebrush-space", version: 1, nodes: [] }) });
  await w.create("/proj/b.py", { content: "def f(x):\\n    \\"\\"\\"One more than x.\\"\\"\\"\\n    return x + 1\\n" });
  await w.create("/proj/a.py", { content: "from b import f\\n\\n\\ndef g():\\n    return f(2)\\n\\n\\nprint(g())\\n" });
  await w.create("/proj/sub/c.sage", { content: "R.<t> = QQ[]\\nprint(t^2 + 1)\\n" });
  await w.create("/proj/demo.ipynb", { content: ${JSON.stringify(NB)}, mode: "python" });
  await w.create("/outside.py", { content: "secret = 1\\n" });
  await w.create("/proj/c.js", { content: ${JSON.stringify(JSC)} });
  await w.create("/proj/d.js", { content: ${JSON.stringify("/** One more than x. */\nexport function helper(x) {\n  return x + 1;\n}\n")} });
  // (a large file, 4 MiB less a little: read whole, 16 of them pass the opening's 64 MiB, the 17th doesn't)
  await w.create("/proj/big.txt", { content: "x".repeat((4 << 20) - 1000) });
  return (await w.list("/proj", { recursive: true })).map((e) => e.path).sort();
})()`, 60000);
ok(Array.isArray(seeded) && seeded.includes("/proj/demo.ipynb") && seeded.includes("/proj/sub/c.sage"), "the folder is made", seeded);

// ---- the file browser: the folder's ⋯, Open in 3D
const menuOf = async (sel) => ev(`(async () => {
  const b = ${sel};
  if (!b) return null;
  b.click();
  await new Promise((r) => setTimeout(r, 300));
  const items = [...document.querySelectorAll(".sbfmenu button")].map((x) => x.textContent.trim());
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  return items;
})()`);
const showFiles = async () => {
  await until(`!!document.querySelector("#wsfilesbtn") && !document.querySelector("#wsfilesbtn").hidden`, 30000);
  if (await ev(`document.querySelector('#wssidebar').hidden`)) await ev(`document.querySelector("#wsfilesbtn").click(), true`);
};
await showFiles();
await until(`!!document.querySelector('#wssidebar .frow[data-path="/proj"]')`, 10000);
const FOLDER_MORE = `[...(document.querySelector('#wssidebar .frow[data-path="/proj"]')?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === "⋯")`;
const SPACE_MORE = FOLDER_MORE.replace("/proj", "/My sketch.space.json");
ok((await menuOf(SPACE_MORE))?.includes("Open in 3D"), "a space file can be opened in 3D from its menu");
const ALL_MORE = `[...document.querySelectorAll('#wssidebar button')].find((b) => b.textContent.trim() === "⋯" && b.title.startsWith("Trash"))`;
ok((await menuOf(FOLDER_MORE))?.includes("Open in 3D"), "on DEV, a folder's ⋯ has Open in 3D");
ok((await menuOf(ALL_MORE))?.includes("Open all files in 3D"), "and the files' ⋯ has Open all files in 3D");
ok(!(await ev(`performance.getEntriesByType("resource").some((r) => r.name.includes("sagebrush-space3d"))`)), "the 3D view's chunk isn't fetched before one is chosen");
const opened = await ev(`(async () => {
  ${FOLDER_MORE}.click();
  await new Promise((r) => setTimeout(r, 300));
  const item = [...document.querySelectorAll(".sbfmenu button")].find((b) => b.textContent.trim() === "Open in 3D");
  if (!item) return "no item";
  item.click();
  return "clicked";
})()`);
ok(opened === "clicked", "Open in 3D is chosen", opened);
ok(await until(`(${F})?.space3d?.space?.nodes?.length >= 4`, 30000), "the view shows the folder");
ok(await ev(`performance.getEntriesByType("resource").some((r) => r.name.endsWith("/sagebrush-space3d.js"))`), "its chunk is fetched now");
const top = await ev(`(() => { const W = ${F}.space3d; return { ids: W.space.nodes.map((n) => n.id).sort(), edges: W.space.edges.map((e) => e.from + ">" + e.to) }; })()`);
ok(["d:sub", "p:a.py", "p:b.py", "p:demo.ipynb"].every((x) => top.ids.includes(x)) && !top.ids.some((x) => x.includes("outside")), "its files, its subfolder and its notebook, nothing from outside it", top.ids);
ok(top.edges.includes("p:a.py>p:b.py"), "a.py's import of b is an arrow", top.edges);

// ---- a Python file: entered, its text read from the workspace through the page
ok(await ev(`${F}.space3d.enter('p:a.py')`), "a.py is entered");
const fileRoom = await ev(`(() => { const W = ${F}.space3d; return { room: W.room, ids: W.space.nodes.map((n) => n.id), edges: W.space.edges.map((e) => e.from + ">" + e.to) }; })()`);
ok(fileRoom.room === "proj › a.py" && fileRoom.ids.includes("f:g") && fileRoom.ids.includes("m:b"), "its room: g, the import of b", fileRoom);
ok(await ev(`${F}.space3d.enter('m:b')`) && await until(`${F}.space3d.room === 'proj › a.py › b.py' && ${F}.space3d.selection?.id === 'f:f'`, 8000), "the import leads through to b.py, at f", await ev(`${F}.space3d.room`));
ok((await ev(`${F}.space3d.space.nodes.find((n) => n.id === 'f:f')?.summary`)) === "One more than x.", "f's docstring is its summary");
ok(await leaveAll(), "and Back out to the folder");

// ---- JavaScript: the file's room, the import through to d.js
ok(await ev(`${F}.space3d.enter('p:c.js')`), "a JavaScript file is entered");
const js = await ev(`(() => { const W = ${F}.space3d; return { ids: W.space.nodes.map((n) => n.id).sort(), edges: W.space.edges.map((e) => e.from + ">" + e.to) }; })()`);
ok(js.ids.includes("m:./d.js") && js.edges.includes("f:main>m:./d.js") && js.edges.includes("f:main>c:Box"), "its room: main calls the import and the class", js);
ok(await ev(`${F}.space3d.enter('m:./d.js')`) && await until(`${F}.space3d.room === 'proj › c.js › d.js'`, 8000), "the import leads through to d.js", await ev(`${F}.space3d.room`));
await leaveAll();

// ---- the notebook: its cells and what flows between them
ok(await ev(`${F}.space3d.enter('p:demo.ipynb')`), "the notebook is entered", await ev(`${F}.document.querySelector('[data-c="status"]')?.textContent`));
const nb = await ev(`(() => { const W = ${F}.space3d; return { room: W.room, nodes: W.space.nodes.map((n) => [n.id, n.kind, n.output ?? null]), edges: W.space.edges.map((e) => e.from + ">" + e.to + ":" + (e.vars ?? [e.kind]).join(",")) }; })()`);
ok(nb.room === "proj › demo.ipynb", "its room", nb.room);
ok(nb.edges.includes("cell:c1>cell:c2:x,y"), "the cell defining x and y leads to the cell that reads them", nb.edges);
ok(nb.nodes.some(([i, , o]) => i === "cell:c2" && o === "6"), "a cell's output, as the notebook showed it", nb.nodes);
ok(nb.edges.includes("cell:t1>cell:c1:explains"), "the text cell stands by the cell after it", nb.edges);
await leaveAll();

// ---- what the page reads for the view: only the folder's files, by their paths exactly as listed
ok(/not a file of this folder/.test(await askFromFrame("../outside.py", 9001)), "a file outside the folder is refused");
for (const [p, n] of [["./a.py", 9002], ["sub/../a.py", 9003], ["/proj/a.py", 9004], ["a.py ", 9005], ["A.py", 9006], ["a.py/", 9007], ["x".repeat(5000), 9008]])
  ok(/not a file of this folder/.test(await askFromFrame(p, n)), `another spelling of a path isn't looked up: ${JSON.stringify(p.slice(0, 20))}`);
ok((await askFromFrame("a.py", 9010)) === "read", "the path as listed is read");
const fromPage = await ev(`new Promise((res) => { const w = ${F}; const h = (e) => { if (e.data?.sagebrush === "space-file" && e.data.id === 9011) { w.removeEventListener("message", h); res(e.data.error ?? "read"); } };
  w.addEventListener("message", h); window.postMessage({ sagebrush: "space-read", version: 1, id: 9011, path: "a.py" }, location.origin);
  setTimeout(() => res("no answer"), 3000); })`);
ok(fromPage === "no answer", "a read posted by anything but the view's frame isn't answered", fromPage);
// (and within an opening's totals: 64 MiB in all; the view has read a little so far, so the 16th large file is the last)
const bytes = await inFrame(`(async () => {
  const one = (rid) => new Promise((res) => { const h = (e) => { if (e.data?.sagebrush === "space-file" && e.data.id === rid) { removeEventListener("message", h); res(e.data.error ?? "read"); } };
    addEventListener("message", h); window.parent.postMessage({ sagebrush: "space-read", version: 1, id: rid, path: "big.txt" }, location.origin); });
  const out = [];
  for (let k = 0; k < 17; k++) out.push(await one(9100 + k));
  return out;
})()`, 120000);
ok(Array.isArray(bytes) && bytes.slice(0, 15).every((x) => x === "read") && bytes.at(-1)?.includes("too much read in this view"), "a view that has read 64 MiB is told so, and given nothing more", bytes?.map((x) => x.slice(0, 12)));
// (a new opening has totals of its own: closed, and opened again)
await ev(`[...document.querySelectorAll("button")].find((b) => b.textContent.includes("Close") && b.closest("[role=dialog]"))?.click(), true`);
await until(`!document.querySelector('iframe[src*="/space/"]')`, 3000);
await ev(`(async () => { ${FOLDER_MORE}.click(); await new Promise((r) => setTimeout(r, 300)); [...document.querySelectorAll(".sbfmenu button")].find((b) => b.textContent.trim() === "Open in 3D").click(); return 1; })()`);
ok(await until(`(${F})?.space3d?.space?.nodes?.length >= 4`, 30000), "opened again");
const many = await inFrame(`(async () => {
  const one = (rid) => new Promise((res) => { const h = (e) => { if (e.data?.sagebrush === "space-file" && e.data.id === rid) { removeEventListener("message", h); res(e.data.error ?? "read"); } };
    addEventListener("message", h); window.parent.postMessage({ sagebrush: "space-read", version: 1, id: rid, path: "b.py" }, location.origin); });
  const out = [];
  for (let b = 0; b < 2010; b += 50) out.push(...(await Promise.all(Array.from({ length: Math.min(50, 2010 - b) }, (_, k) => one(20000 + b + k)))));
  return { read: out.filter((x) => x === "read").length, refused: out.filter((x) => x.includes("too many files read")).length, last: out.at(-1) };
})()`, 120000);
ok(many?.read === 2000 && many.refused === 10 && /too many files read/.test(many.last), "a new opening reads 2,000 files, and is told so after that", many);

// ---- how the page reads for the view: one read at a time, each within what the opening has left, none after Close.
//      (The workspace's reads counted: its class's readUpTo and read, wrapped)
await ev(`(async () => {
  const m = await import(new URL("/sagebrush-space3d.js", location.href).href), n = (window.__reads = { calls: 0, now: 0, max: 0, paths: [], hows: [], copies: [] });
  m.SPACE3D_TESTING.reading = (p, d, how) => { if (d > 0) { n.calls++; n.now++; n.max = Math.max(n.max, n.now); n.paths.push(p); n.hows.push([p, how?.method ?? null, how?.cap ?? null]); } else n.now--; };
  m.SPACE3D_TESTING.copying = (p) => { n.copies.push(p); };
  return true;
})()`);
const reopen = async (folder = FOLDER_MORE) => {
  await ev(`[...document.querySelectorAll("button")].find((b) => b.textContent.includes("Close") && b.closest("[role=dialog]"))?.click(), true`);
  await until(`!document.querySelector('iframe[src*="/space/"]')`, 3000);
  await ev(`(async () => { ${folder}.click(); await new Promise((r) => setTimeout(r, 300)); [...document.querySelectorAll(".sbfmenu button")].find((b) => b.textContent.trim().startsWith("Open")).click(); return 1; })()`);
  return until(`(${F})?.space3d?.space?.nodes?.length >= 1 && !/reading the folder/.test([...document.querySelectorAll("[role=dialog] span")].map((x) => x.textContent).join())`, 60000);
};
const askMany = (path, n, base) => inFrame(`(async () => {
  const one = (rid) => new Promise((res) => { const h = (e) => { if (e.data?.sagebrush === "space-file" && e.data.id === rid) { removeEventListener("message", h); res(e.data.error ?? "read"); } };
    addEventListener("message", h); window.parent.postMessage({ sagebrush: "space-read", version: 1, id: rid, path: ${JSON.stringify(path)} }, location.origin); });
  return Promise.all(Array.from({ length: ${n} }, (_, k) => one(${base} + k)));
})()`, 120000);
ok(await reopen(), "opened again, for the reading rows");
await ev(`(window.__reads.calls = 0, window.__reads.max = 0, window.__reads.paths = [], true)`);
const burst = await askMany("b.py", 100, 30000);
const rd = await ev(`window.__reads`);
const told = burst.filter((x) => /too many files asked for at once/.test(x)).length;
ok(rd.calls > 0, "the counter sees the view's reads", rd.calls);
ok(rd.max === 1 && burst.filter((x) => x === "read").length + told === 100 && told > 0, "100 asked at once: read one at a time, those past the 64 waiting told to try again", { max: rd.max, told });
// (the opening's 64 MiB, reserved before each read: sixteen files of exactly 4 MiB, then the seventeenth isn't read at all)
await ev(`window.sagebrush.workspace.create("/proj/four.txt", { content: "x".repeat(4 << 20) }).then(() => true)`, 60000);
ok(await reopen(), "opened again, for the bytes row");
await ev(`(window.__reads.calls = 0, window.__reads.paths = [], true)`);
const sixteen = [];
for (let k = 0; k < 17; k++) sixteen.push((await askMany("four.txt", 1, 31000 + k))[0]);
const fourReads = await ev(`window.__reads.paths.filter((p) => p.endsWith("four.txt")).length`);
ok(sixteen.slice(0, 16).every((x) => x === "read") && /too much read in this view/.test(sixteen[16]) && fourReads === 16, "16 files of 4 MiB fill the opening's 64 MiB; the 17th is refused before it is read", { last: sixteen[16], fourReads });
// (Close with reads waiting: none of them is read after it)
ok(await reopen(), "opened again, for the Close row");
await ev(`(window.__reads.paths = [], true)`);
void inFrame(`(() => { for (let k = 0; k < 30; k++) window.parent.postMessage({ sagebrush: "space-read", version: 1, id: 32000 + k, path: "four.txt" }, location.origin); return true; })()`);
await until(`window.__reads.paths.filter((p) => p.endsWith("four.txt")).length >= 1`, 10000);
await ev(`[...document.querySelectorAll("button")].find((b) => b.textContent.includes("Close") && b.closest("[role=dialog]"))?.click(), true`);
const atClose = await ev(`window.__reads.paths.filter((p) => p.endsWith("four.txt")).length`);
await sleep(3000);
const afterClose = await ev(`window.__reads.paths.filter((p) => p.endsWith("four.txt")).length`);
ok(afterClose <= atClose + 1 && afterClose < 30, "Close with 30 reads waiting: no more of them are read", { atClose, afterClose });

// ---- the folder's scan, within its own bounds: a file read as it is now (its listed size understated: not read
//      whole), a notebook over 1 MiB (its length from its kind), a file's imports kept to 200
await ev(`(async () => {
  const w = window.sagebrush.workspace;
  await w.mkdir("/scan");
  await w.create("/scan/lines.txt", { content: "x\\n" });
  await w.create("/scan/big.ipynb", { content: { cells: [{ id: "a", code: "x = 1\\n" + "#".repeat(3 << 19) }] }, mode: "python" });
  await w.create("/scan/huge.ipynb", { content: { cells: [{ id: "a", code: "#".repeat(5 << 20) }] }, mode: "python" });
  await w.create("/scan/small.ipynb", { content: { cells: [{ id: "a", code: "x = 1\\ny = 2" }] }, mode: "python" });
  await w.create("/scan/many.py", { content: Array.from({ length: 300 }, (_, i) => "import m" + i).join("\\n") + "\\n" });
  // (lines.txt, listed at 2 bytes, is 2 MiB by the time the scan reads it; grow.txt, 5 MiB when the view asks for it)
  await w.create("/scan/grow.txt", { content: "x\\n" });
  const m = await import(new URL("/sagebrush-space3d.js", location.href).href), count = m.SPACE3D_TESTING.reading;
  m.SPACE3D_TESTING.reading = async (p, d, how) => {
    if (d > 0 && p === "/scan/lines.txt") await w.write(p, "x\\n".repeat(1 << 20));
    if (d > 0 && p === "/scan/grow.txt" && window.__grow) await w.write(p, "x".repeat(5 << 20));
    return count?.(p, d, how);
  };
  return true;
})()`, 60000);
await until(`!!document.querySelector('#wssidebar .frow[data-path="/scan"]')`, 10000);
const SCAN_MORE = `[...(document.querySelector('#wssidebar .frow[data-path="/scan"]')?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === "⋯")`;
ok(await reopen(SCAN_MORE), "the scan folder opens");
const tree = await ev(`(() => { const t = ${F}.space3d.space.tree ?? ${F}.space3d.space._tree; const f = Object.fromEntries((t?.files ?? []).map((x) => [x[0], x[1]])); return { f, imports: (t?.pyimports?.["many.py"] ?? []).length }; })()`);
ok(tree.f["lines.txt"] === 1, "a file listed at 2 bytes but 2 MiB when it is read isn't read whole: its length is its listed size's, not its 1,048,576 lines", tree.f["lines.txt"]);
const scanNb = await ev(`window.__reads.hows.filter((h) => h[0].endsWith(".ipynb"))`);
ok(tree.f["big.ipynb"] === 40 && tree.f["small.ipynb"] === 40 && scanNb.length === 0, "the scan reads no notebook: each keeps its kind's length", { lengths: [tree.f["big.ipynb"], tree.f["small.ipynb"]], scanNb });
ok(tree.imports === 200, "a file's imports: 200 kept of 300", tree.imports);
// (read-size probes, through the hook: how each read was made, and which notebooks were copied)
const hows = (p) => ev(`window.__reads.hows.filter((h) => h[0] === ${JSON.stringify(p)})`);
const lh = await hows("/scan/lines.txt");
ok(lh.length >= 1 && lh.every((h) => h[1] === "readUpTo" && h[2] === 1 << 20), "the scan read lines.txt with its bytes capped at 1 MiB (readUpTo), never whole", lh);
await ev(`(window.__reads.copies = [], true)`);
const hugeSaid = (await askMany("huge.ipynb", 1, 33000))[0];
ok(/this notebook exceeds the 3D view's limits/.test(hugeSaid) && !(await ev(`window.__reads.copies.includes("/scan/huge.ipynb")`)), "a notebook over 4 MiB, asked for, is refused before any of it is copied", hugeSaid);
ok((await askMany("small.ipynb", 1, 33002))[0] === "read" && (await ev(`window.__reads.copies.includes("/scan/small.ipynb")`)), "a small one is copied and sent (the probe sees copies)");
await ev(`(window.__reads.hows = [], window.__grow = true, true)`);
const grew = (await askMany("grow.txt", 1, 33003))[0];
await ev(`(window.__grow = false, true)`);
const gh = await hows("/scan/grow.txt");
ok(/too large to read here \(over 4\.0 MiB\)/.test(grew) && gh.length === 1 && gh[0][1] === "readUpTo" && gh[0][2] === 4 << 20, "a file grown to 5 MiB after the scan, asked for: read with its bytes capped at 4 MiB (readUpTo), refused, never read whole", { grew, gh });

// (a notebook is read only when entered: selected, its drawer doesn't fetch it)
await ev(`(window.__reads.hows = [], ${F}.space3d.select("p:small.ipynb"), true)`);
await sleep(1500);
ok((await ev(`window.__reads.hows.filter((h) => h[0].endsWith(".ipynb")).length`)) === 0 && (await ev(`${F}.space3d.selection?.id`)) === "p:small.ipynb", "a notebook selected isn't read: only entering it reads it");
// (one notebook read at a time in the page, across openings: two more openings of the folder each ask for a notebook;
//  the first is held at its read, and the second doesn't begin until it is done)
await ev(`(async () => {
  const m = await import(new URL("/sagebrush-space3d.js", location.href).href), prev = m.SPACE3D_TESTING.reading;
  const nb = (window.__nb = { now: 0, max: 0, starts: 0 });
  window.__nbGate = new Promise((r) => (window.__nbOpen = r));
  m.SPACE3D_TESTING.reading = async (p, d, how) => {
    if (p.endsWith(".ipynb")) { if (d > 0) { nb.starts++; nb.now++; nb.max = Math.max(nb.max, nb.now); await window.__nbGate; } else nb.now--; }
    return prev?.(p, d, how);
  };
  void m.openIn3D(window.sagebrush.workspace, "/scan");
  void m.openIn3D(window.sagebrush.workspace, "/scan");
  return true;
})()`);
ok(await until(`[...document.querySelectorAll('iframe[src*="/space/"]')].slice(-2).every((f) => f.contentWindow?.space3d?.space?.nodes?.length >= 1) && document.querySelectorAll('iframe[src*="/space/"]').length === 3`, 30000), "two more openings of the folder");
await ev(`(window.__nbAns = [], [...document.querySelectorAll('iframe[src*="/space/"]')].slice(-2).forEach((f) => f.contentWindow.addEventListener("message", (e) => { if (e.data?.sagebrush === "space-file" && (e.data.id === 34000 || e.data.id === 34001)) window.__nbAns.push(e.data.error ?? "read"); })), true)`);
// (each asks from its own frame, as the viewer would: in the two newest frames' own contexts)
const main = contexts[0]?.auxData?.frameId, frameCtx = [];
for (const c of [...contexts].reverse()) if (c.auxData?.isDefault && c.auxData.frameId !== main && !frameCtx.some((x) => x.auxData.frameId === c.auxData.frameId)) frameCtx.push(c);
for (const [i, c] of frameCtx.slice(0, 2).entries())
  await send("Runtime.evaluate", { contextId: c.id, expression: `(window.parent.postMessage({ sagebrush: "space-read", version: 1, id: ${34000 + i}, path: "small.ipynb" }, location.origin), true)`, returnByValue: true });
await sleep(1500);
const heldNb = await ev(`({ ...window.__nb })`);
await ev(`(window.__nbOpen(), true)`);
const answered = await until(`window.__nbAns.length === 2`, 15000);
const doneNb = await ev(`({ ...window.__nb, ans: window.__nbAns })`);
ok(answered && heldNb.starts === 1 && doneNb.starts === 2 && doneNb.max === 1 && doneNb.ans.length === 2 && doneNb.ans.every((x) => x === "read"), "two openings each asking for a notebook: one read at a time (the second waits for the first, held)", { heldNb, doneNb });
await ev(`([...document.querySelectorAll("[role=dialog]")].slice(-2).forEach((d) => [...d.querySelectorAll("button")].find((b) => b.textContent.includes("Close"))?.click()), true)`);

// ---- Close
await ev(`[...document.querySelectorAll("button")].find((b) => b.textContent.includes("Close") && b.closest("[role=dialog]"))?.click(), true`);
ok(await until(`!document.querySelector('iframe[src*="/space/"]')`, 3000), "Close takes the 3D view away");
ok(errors.length === 0, "no page errors", errors.slice(0, 3));

// ---- a notebook's own ⋯: Open in 3D enters its room at once, and Back leads out to its folder
await ev(`(() => { const r = document.querySelector('#wssidebar .frow[data-path="/proj/demo.ipynb"]'); if (!r) document.querySelector('#wssidebar .frow[data-path="/proj"] .chev')?.click(); return true; })()`);
ok(await until(`!!document.querySelector('#wssidebar .frow[data-path="/proj/demo.ipynb"]')`, 10000), "the notebook's row is shown");
const notebookMore = (folder) => `[...(document.querySelector('#wssidebar .frow[data-path="/${folder}/demo.ipynb"]')?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === "⋯")`;
const NB_MORE = notebookMore("proj");
ok((await menuOf(NB_MORE))?.includes("Open in 3D"), "a notebook's ⋯ has Open in 3D");
const openNotebook = (button) => ev(`(async () => {
  ${button}.click();
  await new Promise((r) => setTimeout(r, 300));
  const item = [...document.querySelectorAll(".sbfmenu button")].find((b) => b.textContent.trim() === "Open in 3D");
  if (!item) return "no item";
  item.click();
  return "clicked";
})()`);
const nbOpened = await openNotebook(NB_MORE);
ok(nbOpened === "clicked", "it is chosen", nbOpened);
ok(await until(`(${F})?.space3d?.room === "proj › demo.ipynb"`, 30000), "the notebook's room is entered at once", await ev(`[${F}?.space3d?.room, ${F}?.document.querySelector('[data-c="status"]')?.textContent]`));
const nb2 = await ev(`(() => { const W = ${F}.space3d; return { nodes: W.space.nodes.map((n) => [n.id, n.output ?? null]), edges: W.space.edges.map((e) => e.from + ">" + e.to + ":" + (e.vars ?? [e.kind]).join(",")) }; })()`);
ok(nb2.nodes.some(([i, o]) => i === "cell:c2" && o === "6") && nb2.edges.includes("cell:c1>cell:c2:x,y"), "its cells, laid out by what flows between them", nb2);
ok(await ev(`(document.querySelector("[role=dialog]")?.getAttribute("aria-label") ?? "").startsWith("demo.ipynb")`), "the overlay is named for the notebook");
ok(await leaveAll() && (await ev(`${F}.space3d.space.nodes.some((n) => n.id === "p:demo.ipynb") && ${F}.space3d.space.nodes.some((n) => n.id === "p:a.py")`)), "Back leads out to its folder");
await ev(`[...document.querySelectorAll("button")].find((b) => b.textContent.includes("Close") && b.closest("[role=dialog]"))?.click(), true`);
ok(await until(`!document.querySelector('iframe[src*="/space/"]')`, 3000), "and Close takes it away");
ok(errors.length === 0, "no page errors", errors.slice(0, 3));

// ---- open, close, reopen before the first frame. Back should show both objects even when the notebook read
//      finishes before the renderer has taken the camera to the folder's home view.
await ev(`(async () => {
  const w = window.sagebrush.workspace;
  await w.mkdir("/pair");
  await w.create("/pair/a.txt", { content: "a" });
  await w.create("/pair/demo.ipynb", { content: ${JSON.stringify(NB)}, mode: "python" });
})()`);
await until(`!!document.querySelector('#wssidebar .frow[data-path="/pair"]')`);
await ev(`document.querySelector('#wssidebar .frow[data-path="/pair"] .chev').click()`);
const PAIR_MORE = notebookMore("pair");
await until(`!!(${PAIR_MORE})`);
const openPair = () => openNotebook(PAIR_MORE);
const inPair = `(${F})?.space3d?.room === "pair › demo.ipynb"`;
const closePair = async () => {
  await ev(`[...document.querySelectorAll("[role=dialog] button")].find((b) => b.textContent.includes("Close")).click()`);
  return until(`!(${F})`, 3000);
};
await openPair();
ok(await until(inPair), "open the notebook");
ok(await closePair(), "close the notebook");
const { result: { identifier: hold } } = await send("Page.addScriptToEvaluateOnNewDocument", { source: `
  if (window !== top) {
    const raf = window.requestAnimationFrame, waiting = [];
    window.requestAnimationFrame = (f) => waiting.push(f);
    window.resumeFrames = () => { window.requestAnimationFrame = raf; for (const f of waiting) raf(f); };
  }` });
await openPair();
ok(await until(inPair) && await ev(`${F}.space3d.frames === 0`), "reopened before the first frame");
await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: hold });
await ev(`${F}.resumeFrames()`);
const clickBack = () => ev(`${F}.document.querySelector('[data-c="back"]').click()`);
await clickBack();
// (wait for a frame past the 900 ms flight)
await ev(`new Promise((r) => setTimeout(() => ${F}.requestAnimationFrame(() => r(true)), 1000))`);
const projected = await ev(`(() => {
  const w = ${F}.space3d;
  return w.objects.map((o) => o.position.clone().project(w.camera).toArray());
})()`);
ok(await ev(`${F}.space3d.room === null`) && projected.length === 2 && projected.every((p) => p.every((x) => Number.isFinite(x) && Math.abs(x) <= 1)), "Back puts both folder objects in the camera frustum", projected);
await closePair();

// ---- hold one text read until the notebook is requested, then hold the notebook until the lengths pass arrives.
await ev(`(async () => {
  const w = window.sagebrush.workspace;
  await w.mkdir("/pair/sub");
  for (let i = 0; i < 101; i++) await w.create("/pair/sub/" + i + ".txt", { content: "a\\nb" });
  const scan = new Promise((r) => window.__finishScan = r);
  window.__starts = 0;
  const { SPACE3D_TESTING } = await import("/sagebrush-space3d.js");
  SPACE3D_TESTING.reading = async (p, d) => {
    if (d < 0) return;
    if (p === "/pair/a.txt") await scan;
    if (p === "/pair/demo.ipynb") {
      if (++window.__starts > 1) return;
      await new Promise((resolve) => {
        ${F}.addEventListener("message", (e) => {
          if (e.data?.sagebrush === "space-load") { window.__refresh = e.data; resolve(); }
        });
        window.__finishScan();
      });
    }
  };
})()`, 60000);
await openPair();
ok(await until(`!!window.__refresh`) && await until(inPair, 5000), "the lengths pass during entry still opens the notebook");
// (another send once inside must leave the very same room in place)
ok(await ev(`new Promise((r) => {
  const f = ${F}, room = f.space3d.space;
  f.addEventListener("message", () => r(f.space3d.space === room && window.__starts === 1), { once: true });
  f.postMessage(window.__refresh, location.origin);
})`), "a further refresh keeps the notebook entered exactly once");
await clickBack();
ok(await until(`${F}.space3d.room === null && ${F}.space3d.space.nodes.some(n => n.id === "d:sub" && n.lines === 202)`, 3000), "one Back returns to the refreshed folder");
await ev(`${F}.postMessage(window.__refresh, location.origin)`);
await sleep(400);
ok(await ev(`${F}.space3d.room === null && window.__starts === 1`), "a later refresh does not enter the notebook again");
await closePair();

// ---- the folder's refresh arriving just after Back: the camera still gets to the view of everything
await openPair();
ok(await until(inPair), "the notebook opened again");
const seen = `(() => { const c = ${F}.space3d.camera.position; return [c.x, c.y, c.z]; })()`;
// (the camera's flight, 0.9 s, is over once it stands still from frame to frame: on a slow machine a frame can take
//  longer than any wait set beforehand)
const landed = () => ev(`new Promise((r) => {
  const f = ${F}, t = f.performance.now();
  let last = "", still = 0;
  const step = () => {
    const at = f.space3d.camera.position.toArray().join();
    // (from 1.2 s on: a blink's first half stands still as well)
    still = at === last && f.performance.now() - t > 1200 ? still + 1 : 0;
    last = at;
    if (still >= 5) r(true); else f.requestAnimationFrame(step);
  };
  step();
})`, 60000);
await landed();
const inside = await ev(seen);
await ev(`(${F}.document.querySelector('[data-c="back"]').click(), new Promise((r) => setTimeout(() => { ${F}.postMessage(window.__refresh, location.origin); r(1); }, 60)))`);
await landed();
const arrived = await ev(seen);
await ev(`${F}.document.querySelector('[data-c="home"]').click()`);
await landed();
const all = await ev(seen);
ok(await ev(`${F}.space3d.room === null`) && arrived.every((x, k) => Math.abs(x - all[k]) < 0.01) && all.some((x, k) => Math.abs(x - inside[k]) > 0.5),
  "Back, then the folder written again on the way: it ends at the view of everything", { inside, arrived, all });
await closePair();
// (walking, Back is a blink that is there from its middle on: a refresh with 40 more in the folder, in the blink's
//  second half and once it is over. The frames go by a clock of the test's own, 50 ms each, and stand still until the
//  refresh, sent once, is there: a slow machine can take longer than the blink. The page's own refresh of the folder,
//  which comes once its 101 small files are read and would take the 40 away again, waits for one of them until Close)
await ev(`localStorage.setItem("space3d:move", "walk")`);
const backAndMore = async (over) => {
  await ev(`(async () => {
    const { SPACE3D_TESTING } = await import("/sagebrush-space3d.js"), was = SPACE3D_TESTING.reading;
    const closed = new Promise((r) => window.__closed = () => { SPACE3D_TESTING.reading = was; r(); });
    SPACE3D_TESTING.reading = async (p, d) => { if (d >= 0 && p === "/pair/a.txt") await closed; };
  })()`);
  await openPair();
  ok(await until(inPair), "the notebook opened once more");
  await landed();
  const sent = await ev(`new Promise((r) => {
    const f = ${F}, raf = f.requestAnimationFrame, held = [];
    const m = structuredClone(window.__refresh), one = m.space.nodes[0];
    m.space.nodes.push(...Array.from({ length: 40 }, (_, k) => ({ ...one, id: "more" + k, title: "more" + k })));
    const fade = f.document.querySelector('[data-c="fade"]');
    let clock = f.performance.now(), frame = 0, hold = false, done = false, dark = 0, last = 0;
    f.performance.now = () => clock;
    const applied = () => {
      if (!f.space3d.space.nodes.some((n) => n.id === "more0")) return setTimeout(applied, 20);
      hold = false;
      done = true;
      f.requestAnimationFrame = raf;
      delete f.performance.now;
      for (const g of held) f.requestAnimationFrame(g);
      r(true);
    };
    f.requestAnimationFrame = (g) => raf.call(f, (t) => {
      if (done) return g(t);
      if (hold) return void held.push(g);
      // (one step for all that is asked for in one frame)
      if (t !== frame) { frame = t; clock += 50; }
      g(clock);
      if (hold) return;
      // (the fade tells how far the blink is: darkest at its middle, gone at its end)
      const now = +fade.style.opacity;
      dark = Math.max(dark, now);
      const there = dark > 0.85 && (${over} ? now === 0 : now < last);
      last = now;
      if (!there) return;
      hold = true;
      f.postMessage(m, location.origin);
      applied();
    });
    // (two frames on: one asked for before still goes by the page's clock, and could be past the whole blink)
    raf.call(f, () => raf.call(f, () => f.document.querySelector('[data-c="back"]').click()));
    setTimeout(() => r(false), 50000);
  })`, 60000);
  await landed();
  const late = await ev(seen);
  await ev(`${F}.document.querySelector('[data-c="home"]').click()`);
  await landed();
  const more = await ev(seen), nodes = await ev(`${F}.space3d.space.nodes.length`);
  await closePair();
  await ev(`window.__closed()`);
  return { sent, late, more, all, nodes };
};
const same = (a, b) => a.every((x, k) => Math.abs(x - b[k]) < 0.01);
const during = await backAndMore(false);
ok(during.sent && during.nodes === 43 && same(during.late, during.more) && !same(during.more, all), "...also when it comes in the second half of the way", during);
// (someone who has arrived is standing there: the folder written again leaves them where they are, and Home goes to all)
const after = await backAndMore(true);
ok(after.sent && after.nodes === 43 && same(after.late, all) && same(after.more, during.more), "...and once arrived, a refresh leaves you where you stand", after);

// ---- a notebook with more output than a text of a space may have: Back leads out all the same; one too long to enter
//      says so, also when the folder's refresh comes while it is read
await ev(`(async () => {
  const w = window.sagebrush.workspace, big = (id) => ({ id, code: "1", outputs: [{ output_type: "stream", name: "stdout", text: "x".repeat(1100000) }] });
  await w.remove("/pair/demo.ipynb");
  await w.create("/pair/demo.ipynb", { content: { mode: "python", cells: [big("a"), big("b")] }, mode: "python" });
})()`, 60000);
await until(`!!(${PAIR_MORE})`);
await openPair();
ok(await until(inPair, 10000), "a notebook with 2.2 MB of output opened");
await clickBack();
ok(await until(`${F}.space3d.room === null`, 3000), "...and Back leads out", await ev(`${F}.document.querySelector('[data-c="status"]').textContent`));
ok(await ev(`!${F}.space3d.space.nodes.some((n) => (n.text ?? "").length > 1000000)`), "...the folder's objects have their short texts again");
await closePair();
await ev(`(async () => {
  const w = window.sagebrush.workspace;
  await w.remove("/pair/demo.ipynb");
  await w.create("/pair/demo.ipynb", { content: { mode: "python", cells: [{ id: "a", code: "#".repeat(1048577) }] }, mode: "python" });
  const { SPACE3D_TESTING } = await import("/sagebrush-space3d.js");
  window.__refresh = null; window.__starts = 0;
  const scan = new Promise((r) => window.__finishScan = r);
  SPACE3D_TESTING.reading = async (p, d) => {
    if (d < 0) return;
    if (p === "/pair/a.txt") await scan;
    if (p === "/pair/demo.ipynb" && ++window.__starts === 1) await new Promise((resolve) => {
      ${F}.addEventListener("message", (e) => { if (e.data?.sagebrush === "space-load") { window.__refresh = e.data; resolve(); } });
      window.__finishScan();
    });
  };
})()`, 60000);
await until(`!!(${PAIR_MORE})`);
await openPair();
const said = `${F}.document.querySelector('[data-c="status"]').textContent`;
ok(await until(`!!window.__refresh && /too long to enter/.test(${said})`, 10000), "a notebook too long to enter says so", await ev(said));
await sleep(1000);
ok(await ev(`/too long to enter/.test(${said}) && ${F}.space3d.space.nodes.some(n => n.id === "d:sub" && n.lines === 202)`), "...and still does once the folder's refresh is shown", await ev(said));
await ev(`${F}.postMessage(window.__refresh, location.origin)`);
await sleep(500);
ok(await ev(`/too long to enter/.test(${said})`), "...and after another refresh, later", await ev(said));
// (the same entered from the folder by hand; and a file's whole text, read to enter it, is searched after Back)
await ev(`window.sagebrush.workspace.create("/pair/other.ipynb", { content: { mode: "python", cells: [{ id: "a", code: "#".repeat(1048577) }] }, mode: "python" })`, 60000);
await ev(`window.sagebrush.workspace.create("/pair/flower.js", { content: "// example\\n".repeat(9000) + "function bloomflower() { return 42; }\\n" })`);
// (files read for the first time below, while the folder is written again)
for (const p of ["held.js", "held2.js"]) await ev(`window.sagebrush.workspace.create("/pair/${p}", { content: "function held() { return 1; }\\n" })`);
await ev(`window.sagebrush.workspace.create("/pair/deep/long.ipynb", { content: { mode: "python", cells: [{ id: "a", code: "#".repeat(1048577) }] }, mode: "python" })`, 60000);
await closePair();
await openPair();
ok(await until(`/too long to enter/.test(${said}) && ${F}.space3d.space.nodes.some((n) => n.path === "flower.js")`, 10000), "the folder with a script", await ev(said));
const idOf = (path) => `${F}.space3d.space.nodes.find((n) => n.path === "${path}").id`;
await ev(`(${F}.document.querySelector('[data-c="status"]').replaceChildren(), ${F}.space3d.enter(${idOf("other.ipynb")}).then(() => 1))`);
ok(await ev(`/other.*too long to enter/.test(${said})`), "a notebook too long, entered by hand, says so", await ev(said));
await ev(`${F}.postMessage(window.__refresh, location.origin)`);
await sleep(500);
ok(await ev(`/other.*too long to enter/.test(${said})`), "...and still does after a refresh", await ev(said));
await closePair();
await openPair();
await until(`/too long to enter/.test(${said})`, 10000);
ok(await ev(`!${F}.space3d.space.nodes.find((n) => n.path === "flower.js").text?.includes("bloomflower")`), "the folder has only the start of a long script");
ok(await ev(`${F}.space3d.enter(${idOf("flower.js")})`), "the script entered", await ev(said));
await clickBack();
await until(`${F}.space3d.room === null`, 3000);
const results = `${F}.document.querySelector('[data-c="results"]').textContent`;
await ev(`(() => { const q = ${F}.document.querySelector('[data-c="q"]'); q.value = "bloomflower"; q.dispatchEvent(new (${F}.Event)("input", { bubbles: true })); })()`);
ok(await ev(`/flower\\.js/.test(${results}) && /function bloomflower/.test(${results})`), "after Back, search finds a word far into it", await ev(results));
// (the folder written again in the middle of an entry, with one more file: the entry goes on, and the folder is there after
//  it. The file's reading is held until the refresh has reached the page)
ok(await until(`${F}.space3d.room === null && ${F}.space3d.space.nodes.some((n) => n.id === "d:sub" && n.lines === 202)`), "the folder, its files read");
await ev(`(async () => {
  const { SPACE3D_TESTING } = await import("/sagebrush-space3d.js");
  SPACE3D_TESTING.reading = async (p, d) => { if (d > 0 && p === window.__hold?.path) { window.__hold.reached(); await window.__hold.over; } };
  window.__holding = (path) => {
    const h = window.__hold = { path };
    h.read = new Promise((r) => h.reached = r);
    h.over = new Promise((r) => h.release = r);
    return h;
  };
  // (what the view does with a message is over when this resolves)
  window.__tell = (m) => new Promise((r) => {
    ${F}.addEventListener("message", () => setTimeout(r), { once: true });
    ${F}.postMessage(m, location.origin);
  });
})()`);
const enterMeanwhile = (path, more) => ev(`(async () => {
  const f = ${F}, before = f.space3d.space, m = structuredClone(window.__refresh), hold = window.__holding("/pair/${path}");
  for (const p of ["flower.js", "other.ipynb", "held.js", "held2.js", "deep/long.ipynb", "${more}"]) m.space.tree.files.push([p, 3, p.endsWith(".ipynb") ? "notebook" : "file"]);
  const entry = f.space3d.enter(${idOf(path)});
  await hold.read;
  await window.__tell(m);
  const waits = f.space3d.space === before;
  hold.release();
  return { waits, entered: await entry, room: f.space3d.room, more: f.space3d.space.nodes.some((n) => n.path === "${more}"), said: ${said} };
})()`);
const mid = await enterMeanwhile("held.js", "new1.js");
ok(mid.waits && mid.entered && /held\.js$/.test(mid.room ?? "") && !mid.more, "a folder written again while a script is entered: the script is entered all the same", mid);
await clickBack();
ok(await until(`${F}.space3d.room === null && ${F}.space3d.space.nodes.some((n) => n.path === "new1.js")`, 5000), "...and Back leads out to the folder as written again");
const refusedMid = await enterMeanwhile("other.ipynb", "new2.js");
ok(refusedMid.waits && !refusedMid.entered && refusedMid.room === null && refusedMid.more && /other.*too long to enter/.test(refusedMid.said), "...and one refused says why, with the folder as written again shown", refusedMid);
ok(await ev(`${F}.space3d.enter("d:deep")`), "a subfolder entered", await ev(said));
const refusedDeep = await enterMeanwhile("deep/long.ipynb", "new3.js");
ok(refusedDeep.waits && !refusedDeep.entered && /deep\/$/.test(refusedDeep.room ?? "") && /long.*too long to enter/.test(refusedDeep.said), "...and one refused in a subfolder says why as well", refusedDeep);
await clickBack();
ok(await until(`${F}.space3d.room === null && ${F}.space3d.space.nodes.some((n) => n.path === "new3.js")`, 5000), "...with Back to the folder as written again");
// (another space, shown and written again while the first one's file is still read, then edited: its refresh waits for
//  nothing of the first, and the edit is still there once that file is read)
const edited = await ev(`(async () => {
  const f = ${F}, W = f.space3d, part = (n) => f.document.querySelector('[data-c="' + n + '"]'), hold = window.__holding("/pair/held2.js");
  const other = (title) => ({ sagebrush: "space-load", version: 1, name: "another space", space: { format: "sagebrush-space", version: 1, title, nodes: [{ id: "a", title: "One", kind: "note", text: "Initial", position2d: [0, 0] }], edges: [] } });
  const entry = W.enter(${idOf("held2.js")});
  await hold.read;
  await window.__tell(other("Before"));
  await window.__tell(other("After"));
  const title = W.space.title;
  for (const n of ["edit", "add", "note"]) part(n).click();
  const made = W.unsaved && W.space.nodes.length === 2;
  hold.release();
  const entered = await entry;
  await new Promise((r) => setTimeout(r, 300));
  return { made, entered, unsaved: W.unsaved, nodes: W.space.nodes.length, title, room: W.room };
})()`);
ok(edited.made && !edited.entered && edited.unsaved && edited.nodes === 2 && edited.title === "After" && edited.room === null,
  "another space, written again and edited while a file of the first is read, keeps the edit", edited);
await closePair();
ok(errors.length === 0, "no page errors", errors.slice(0, 3));

// ---- where it is offered: every host of the site (SPACE_HOSTS "*")
for (const [host, want] of [["dev.sagebrush.space", true], ["127.0.0.1", true], ["localhost", true], ["sagebrush.space", true], ["xdev.sagebrush.space", true], ["www.sagebrush.space", true]]) {
  // (a URL in mixed case reaches the page as its lowercase hostname, which is what is compared)
  await send("Page.navigate", { url: `http://${host}:${port}/` });
  await sleep(500);
  const ready = await until(`location.hostname === ${JSON.stringify(host.toLowerCase())} && !!window.sagebrush?.workspace`, 30000);
  await showFiles();
  const items = ready ? await menuOf(ALL_MORE) : null;
  ok(Array.isArray(items) && items.includes("Open all files in 3D") === want && items.includes("3D view examples") === want, `on ${host}: ${want ? "offered" : "not offered"}`, items);
  if (!want) ok(!(await ev(`performance.getEntriesByType("resource").some((r) => r.name.includes("sagebrush-space3d"))`)), `on ${host}: its chunk isn't fetched`);
  // (3D view examples opens /space/ in a new tab, with no opener)
  if (want) {
    const args = await ev(`(async () => {
      const calls = []; const real = window.open; window.open = (...a) => { calls.push(a); return null; };
      try {
        ${ALL_MORE}.click();
        await new Promise((r) => setTimeout(r, 300));
        [...document.querySelectorAll(".sbfmenu button")].find((b) => b.textContent.trim() === "3D view examples")?.click();
        return calls;
      } finally { window.open = real; }
    })()`);
    ok(JSON.stringify(args) === JSON.stringify([["/space/", "_blank", "noopener"]]), `on ${host}: 3D view examples opens /space/ in a new tab, no opener`, args);
  }
}
// ---- never in the desktop app (it ships no /space/): the page told it is the app, before its scripts run
const { result: { identifier: appScript } } = await send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__SB_DESKTOP_APP__ = true;" });
await send("Page.navigate", { url: `http://dev.sagebrush.space:${port}/` });
await sleep(500);
if (await until(`location.hostname === "dev.sagebrush.space" && !!window.sagebrush?.workspace`, 30000)) {
  await showFiles();
  const items = await menuOf(ALL_MORE);
  ok(Array.isArray(items) && !items.includes("Open all files in 3D") && !items.includes("3D view examples"), "in the desktop app: not offered", items);
} else ok(false, "in the desktop app: the page loads");
await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: appScript });
// ---- the CLI's notebook page (the marker set by the notebook server), with the same workspace
const { result: { identifier: localScript } } = await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__SAGEBRUSH_LOCAL__ = { path: "local.ipynb", name: "local.ipynb", dir: "" };` });
await send("Page.navigate", { url: `http://${HOSTS[0]}:${port}/` });
if (await until(`!!window.__SAGEBRUSH_LOCAL__ && !window.__SB_DESKTOP_APP__ && !!window.sagebrush?.workspace`, 30000)) {
  await showFiles();
  await until(`!!document.querySelector('#wssidebar .frow[data-path="/proj"]')`, 10000);
  const items = await menuOf(ALL_MORE), folder = await menuOf(FOLDER_MORE);
  ok(items?.includes("Storage…") && !items.includes("Open all files in 3D") && !items.includes("3D view examples"), "CLI Files menu has no 3D commands", items);
  ok(folder?.includes("Copy path name") && !folder.includes("Open in 3D"), "CLI folder menu has no Open in 3D", folder);
} else ok(false, "the CLI page loads");
await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: localScript });
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
