// ci: web-runner order=621 runner=bun chrome
// A notebook's files that are still being saved as the page goes (web/notebook/page-kernel.ts Shared), in headless Chrome:
// meanwhile the page asks before it goes, and the notebook whose files they are is told. The queue and the workspace are the
// page's own, Python a stand-in that sends what a cell does. The same on the built page, with Python:
// web/agents/test-agents-notebook-files.mjs.
//   CHROME=google-chrome bun web/notebook/test-files-saving.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const web = new URL("..", import.meta.url).pathname, J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const site = mkdtempSync(join(tmpdir(), "sb-files-saving-")), prof = mkdtempSync(join(tmpdir(), "sb-files-saving-chrome-"));
let failures = 0, n = 0;
const ok = (id, c, msg, detail) => { n++; if (!c) failures++; console.log(`${c ? "ok  " : "FAIL"} ${id}: ${msg}${!c && detail !== undefined ? "  " + J(detail).slice(0, 900) : ""}`); };

// ---- the page: one notebook's queue on the real workspace; `hold`: no save is made till it is let go
const src = readFileSync(join(web, "notebook/page-kernel.ts"), "utf8"), body = src.slice(src.indexOf("type Interp = {"), src.indexOf("\n}\n", src.indexOf("class Shared {")) + 3);
writeFileSync(join(site, "shared.ts"), `import { normPath, parentOf, TRASH, within } from ${J(join(web, "workspace/paths.ts"))}; import { covers } from ${J(join(web, "notebook/confine.js"))};
type Files = any; type Tree = any; type Made = any; const SCRATCH = /^\\/(tmp|\\$pyjs)(\\/|$)/, QUEUE_MAX = 256 * 2 ** 20, CHANGES_MAX = 10000, BUSY_MS = 600000;\n${body}\nexport { Shared };`);
writeFileSync(join(site, "entry.ts"), `import { Shared } from "./shared.ts"; import { Workspace } from ${J(join(web, "workspace/index.ts"))};
const w = window as any, enc = (t) => new TextEncoder().encode(t);
let go = () => {}, held = Promise.resolve(), after = Infinity, begun = 0;
const ws = await Workspace.open("files-saving");
const files = new Proxy(ws, { get(t, k) { const v = (t as any)[k]; if (typeof v !== "function") return v; const f = v.bind(t); return !["mkdir", "putFile", "remove", "rename", "create", "write"].includes(String(k)) ? f : async (...a) => { if (begun++ >= after) await held; return f(...a); }; } });
const shared = new Shared(files as any), has = { all: true, given: [], made: new Map(), lacks: new Set() };
w.said = []; w.busy = { nb1: [], nb2: [] };
const its = Object.fromEntries(["nb1", "nb2"].map((nb) => { const k = { post() {}, has: () => has, sees: () => true, changed() {}, touched() {}, saving: (on) => w.busy[nb].at(-1) === on || w.busy[nb].push(on) }; shared.interps.add(k as any); return [nb, k]; }));
/** What a cell of \`nb\` does, [path, text] each a file written; \`upTo\`: so many of all changes are saved, then none till \`letGo\`. */
w.cell = (nb, did, upTo = Infinity) => { after = begun + upTo; held = new Promise((r) => { go = r; }); const o = { has, may: () => true, from: its[nb], reach: () => true, refused() { w.said.push("refused"); }, unread(p) { w.said.push("unread " + p); }, say: (t) => w.said.push(t) };
  for (const [path, x] of did) shared.keep({ changes: [{ path, data: enc(x) }] } as any, o as any); };
w.letGo = () => { after = Infinity; go(); return shared.settled(); };
w.idle = () => shared.settled().then(() => true);
w.there = async (ps) => { const l = []; for (const p of ps) if (await ws.stat(p)) l.push(p); return l; };
w.begun = () => begun;
w.ready = true;`);
const built = await Bun.build({ entrypoints: [join(site, "entry.ts")], outdir: site, naming: "all.js", target: "browser", format: "esm" });
if (!built.success) { console.log(built.logs.map(String).join("\n").slice(0, 2000)); process.exit(2); }
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (q) => new URL(q.url).pathname === "/all.js" ? new Response(Bun.file(join(site, "all.js")), { headers: { "content-type": "text/javascript" } }) : new Response('<!doctype html><button id="b">b</button><script type="module" src="/all.js"></script>', { headers: { "content-type": "text/html" } }) });

const chrome = spawn(process.env.CHROME ?? "google-chrome", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${prof}`, "about:blank"], { stdio: "ignore", detached: true });
try {
  const port = await devtoolsPort(prof, 60000, { child: chrome });
  /** A tab; `asked`: how often it asked before it went, and `leave` what the person answers. */
  const open = async () => {
    const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json(), s = new WebSocket(t.webSocketDebuggerUrl), P = new Map(); let id = 0;
    await new Promise((y) => (s.onopen = y));
    const T = { asked: 0, leave: false, loads: 0 };
    T.send = (method, params = {}) => new Promise((y) => { P.set(++id, y); s.send(J({ id, method, params })); });
    s.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { P.get(m.id)?.(m); P.delete(m.id); } else if (m.method === "Page.javascriptDialogOpening") { T.asked++; void T.send("Page.handleJavaScriptDialog", { accept: T.leave }); } else if (m.method === "Page.loadEventFired") T.loads++; };
    T.ev = async (x) => { const { result: r } = await T.send("Runtime.evaluate", { expression: x, awaitPromise: true, returnByValue: true }); if (!r || r.exceptionDetails) throw new Error(`${x.slice(0, 80)}: ${J(r?.exceptionDetails ?? null).slice(0, 500)}`); return r.result?.value; };
    T.until = async (x) => { for (let i = 0; i < 600; i++) { if (await T.ev(x).catch(() => false)) return true; await sleep(50); } throw new Error(`never: ${x}`); };
    await T.send("Page.enable");
    await T.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
    await T.until("window.ready === true");
    // (a page is asked about only once the person has done something in it)
    const press = async () => { for (const type of ["mousePressed", "mouseReleased"]) await T.send("Input.dispatchMouseEvent", { type, x: 15, y: 15, button: "left", clickCount: 1 }); };
    await press();
    /** Reloaded, the question answered as `leave` says. */
    T.reload = async (leave) => { T.leave = leave; const was = T.loads; await T.ev("window.ready = 1"); void T.send("Page.reload"); if (leave) { for (let i = 0; i < 600 && T.loads === was; i++) await sleep(50); await T.until("window.ready === true"); await press(); } else await sleep(700); };
    return T;
  };
  const ten = (at, t = "x") => Array.from({ length: 10 }, (_, i) => [`${at}${i}.txt`, `${t}${i}`]), names = (d) => d.map(([p]) => p);

  // ---- it asks, and the person stays
  const A = await open(), a = ten("/a");
  await A.ev(`(cell("nb1", ${J(a)}, 3), true)`); await A.until("begun() > 3");
  await A.reload(false);
  ok("FS-asks", A.asked === 1 && A.loads === 1, "left while files wait to be saved, the page asks, and stays if the person does", [A.asked, A.loads]);
  ok("FS-shown", J(await A.ev("busy")) === '{"nb1":[true],"nb2":[]}', "the notebook whose files they are is told that they're being saved, another isn't", await A.ev("busy"));
  await A.ev("letGo().then(() => true)");
  ok("FS-stayed", (await A.ev(`there(${J(names(a))})`)).length === 10 && J(await A.ev("busy")) === '{"nb1":[true,false],"nb2":[]}', "then all of them are saved, and it's told so", await A.ev("busy"));

  // ---- two notebooks' files: each is told once its own are saved, the page asks till all are
  const b = ten("/b"), c = ten("/c");
  await A.ev(`(cell("nb1", ${J(b)}, 12), cell("nb2", ${J(c)}, 12), true)`); await A.until("begun() > 22");
  A.asked = 0;
  await A.reload(false);
  ok("FS-two", A.asked === 1 && J(await A.ev("busy")) === '{"nb1":[true,false,true,false],"nb2":[true]}', "one notebook's files saved and another's not: only that one is saving, and the page still asks", [A.asked, await A.ev("busy")]);
  await A.ev("letGo().then(() => true)");
  ok("FS-two-saved", (await A.ev(`there(${J(names([...b, ...c]))})`)).length === 20 && J(await A.ev("busy.nb2")) === "[true,false]", "and then all are saved", await A.ev("busy"));

  // ---- a quiet end
  A.asked = 0;
  const said = await A.ev("said");
  await A.reload(true);
  ok("FS-quiet", A.asked === 0 && !said.length, "once all is saved it goes without a question", [A.asked, said]);
} catch (e) { failures++; console.log("FAIL FS-run: the run threw: " + String(e?.stack ?? e).slice(0, 900)); }
finally {
  server.stop(true);
  const ended = new Promise((r) => chrome.once("exit", r));
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  await Promise.race([ended, sleep(3000)]);
  for (const d of [site, prof]) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log(failures ? `files-saving: ${failures} of ${n} FAILED` : `files-saving: all ${n} passed`);
process.exit(failures ? 1 : 0);
