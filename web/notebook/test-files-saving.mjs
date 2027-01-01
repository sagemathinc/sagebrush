// ci: web-runner order=621 runner=bun chrome
// A notebook's files that are still being saved as the page goes (web/notebook/page-kernel.ts Shared, saving-mark.ts), in
// headless Chrome: meanwhile the page asks before it goes, and the notebook whose files they are is told; and what isn't
// confirmed as saved is said at the next opening. The queue, the note and the workspace are the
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
writeFileSync(join(site, "shared.ts"), `import { normPath, parentOf, TRASH, within } from ${J(join(web, "workspace/paths.ts"))}; import { covers } from ${J(join(web, "notebook/confine.js"))}; import type { SavingNote } from ${J(join(web, "notebook/saving-mark.ts"))};
type Files = any; type Tree = any; type Made = any; const SCRATCH = /^\\/(tmp|\\$pyjs)(\\/|$)/, QUEUE_MAX = 256 * 2 ** 20, CHANGES_MAX = 10000, BUSY_MS = 600000;\n${body}\nexport { Shared };`);
writeFileSync(join(site, "entry.ts"), `import { Shared } from "./shared.ts"; import { Workspace } from ${J(join(web, "workspace/index.ts"))}; import { forget, forgetFilesOf, linesOf, missed, SavingNote } from ${J(join(web, "notebook/saving-mark.ts"))};
const w = window as any, enc = (t) => new TextEncoder().encode(t);
let go = () => {}, held = Promise.resolve(), after = Infinity, begun = 0;
let sets = 0, refuse = "";
const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (String(k).startsWith("sagebrush-files-saving:")) { sets++; if (w.full?.(this)) throw new DOMException("full", "QuotaExceededError"); } return set.call(this, k, v); };
const ws = await Workspace.open("files-saving");
const files = new Proxy(ws, { get(t, k) { const v = (t as any)[k]; if (typeof v !== "function") return v; const f = v.bind(t); return !["mkdir", "putFile", "remove", "rename", "create", "write"].includes(String(k)) ? f : async (...a) => { if (begun++ >= after) await held; if (refuse && a[0] === refuse) throw new Error("no room"); return f(...a); }; } });
const shared = new Shared(files as any), has = { all: true, given: [], made: new Map(), lacks: new Set() };
w.said = []; w.busy = { nb1: [], nb2: [], console: [] };
const its = Object.fromEntries(["nb1", "nb2", "console"].map((nb) => { const k = { post() {}, has: () => has, sees: () => true, changed() {}, touched() {}, saving: (on) => w.busy[nb].at(-1) === on || w.busy[nb].push(on) }; shared.interps.add(k as any); return [nb, k]; }));
// (the notes: one for each notebook's opening; \`account\`: whose files they are)
w.running = true; w.gos = []; w.account = "ada"; w.workspace = "w1"; const whose = () => ({ of: w.account, workspace: w.workspace });
const notes = new Map(), noteOf = (ref) => notes.get(ref) ?? notes.set(ref, new SavingNote(ref, whose)).get(ref);
/** What a cell of \`nb\` does: [path, text] a file written, [path, null] deleted, [path] a folder made, [path, false] deleted, [from, to, "to"] a folder renamed; \`upTo\`: so many of all changes are saved, then none till \`letGo\`. */
w.cell = (nb, did, upTo = Infinity, cell = null, ref = nb) => { after = begun + upTo; held = new Promise((r) => { w.gos.push(go = r); }); const o = { has, may: () => w.running, from: its[nb], reach: () => true, refused() { w.said.push("refused"); }, unread(p) { w.said.push("unread " + p); }, say: (t) => w.said.push(t), note: noteOf(ref), run: cell };
  for (const [p, x, to] of did) shared.keep((to ? { changes: [], rename: { from: p, to: x, dirs: [""] } } : x === undefined || x === false ? { changes: [], folder: { path: p, present: x === undefined } } : { changes: [{ path: p, data: x === null ? null : enc(x) }] }) as any, o as any); };
w.missed = async (ref) => (await missed(ref, whose(), noteOf(ref).saved)).map((m) => ({ cell: m.cell, paths: [...m.paths.keys()], more: m.more, lines: linesOf(m) }));
w.forget = async (ref, cell) => { for (const m of await missed(ref, whose())) if (m.cell === cell) forget(m); };
w.end = (ref) => { noteOf(ref).end(); notes.delete(ref); }; w.refuse = (p) => { refuse = p; }; w.forgetFilesOf = forgetFilesOf; w.sets = () => sets;
w.notes = () => [localStorage, sessionStorage].flatMap((s) => Object.keys(s).filter((x) => x.startsWith("sagebrush-files-saving:")).map((x) => s.getItem(x)));
w.put = (p, t) => ws.putFile(p, enc(t), {}).then(() => true); w.mk = (p) => ws.mkdir(p).then(() => true);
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
    /** Ended by the system: no question, no goodbye. */
    T.kill = async () => { void T.send("Page.crash"); await sleep(500); await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`); };
    return T;
  };
  const ten = (at, t = "x") => Array.from({ length: 10 }, (_, i) => [`${at}${i}.txt`, `${t}${i}`]), names = (d) => d.map(([p]) => p);

  // ---- it asks, and the person stays
  const A = await open(), a = ten("/a");
  await A.ev(`(cell("nb1", ${J(a)}, 3), true)`); await A.until("begun() > 3");
  await A.reload(false);
  ok("FS-asks", A.asked === 1 && A.loads === 1, "left while files wait to be saved, the page asks, and stays if the person does", [A.asked, A.loads]);
  ok("FS-shown", J(await A.ev("busy")) === '{"nb1":[true],"nb2":[],"console":[]}', "the notebook whose files they are is told that they're being saved, another isn't", await A.ev("busy"));
  await A.ev("letGo().then(() => true)");
  ok("FS-stayed", (await A.ev(`there(${J(names(a))})`)).length === 10 && J(await A.ev("busy")) === '{"nb1":[true,false],"nb2":[],"console":[]}', "then all of them are saved, and it's told so", await A.ev("busy"));

  // ---- two notebooks' files: each is told once its own are saved, the page asks till all are
  const b = ten("/b"), c = ten("/c");
  await A.ev(`(cell("nb1", ${J(b)}, 12), cell("nb2", ${J(c)}, 12), true)`); await A.until("begun() > 22");
  A.asked = 0;
  await A.reload(false);
  ok("FS-two", A.asked === 1 && J(await A.ev("busy")) === '{"nb1":[true,false,true,false],"nb2":[true],"console":[]}', "one notebook's files saved and another's not: only that one is saving, and the page still asks", [A.asked, await A.ev("busy")]);
  await A.ev("letGo().then(() => true)");
  ok("FS-two-saved", (await A.ev(`there(${J(names([...b, ...c]))})`)).length === 20 && J(await A.ev("busy.nb2")) === "[true,false]", "and then all are saved", await A.ev("busy"));

  // ---- a quiet end
  A.asked = 0;
  const said = await A.ev("said");
  await A.reload(true);
  ok("FS-quiet", A.asked === 0 && !said.length, "once all is saved it goes without a question", [A.asked, said]);
  ok("FS-none", !(await A.ev('missed("nb1")')).length && !(await A.ev("notes()")).length, "and the next opening says nothing", await A.ev("notes()"));

  // ---- a reload all the same: what isn't confirmed is said, with its cell, and goes only as it is saved, or is read
  const cell = (T, nb, id, did, upTo, ref = nb) => T.ev(`(cell(${J(nb)}, ${J(did)}, ${upTo ?? "Infinity"}, ${J(id)}, ${J(ref)}), true)`), missed = (T, ref) => T.ev(`missed(${J(ref)})`);
  const d = ten("/d");
  await cell(A, "nb1", "c1", d, 4); await A.until("begun() > 4"); await sleep(150);
  await A.reload(true);
  const lost = names(d).slice(4), m1 = await missed(A, "nb1");
  ok("FS-reload", m1.length === 1 && m1[0].cell === "c1" && J(m1[0].paths) === J(lost) && J(m1[0].lines) === J([`6 files that Python wrote may not be saved here: ${lost.slice(0, 3).join(", ")} and 3 more. Run the cell again to write them again.`]), "reloaded with four of ten saved, the six are said, with their cell", m1);
  ok("FS-other", !(await missed(A, "nb2")).length, "and another notebook says nothing of them");
  await A.ev(`put("/d4.txt", "x4")`);
  ok("FS-not-by-looking", (await missed(A, "nb1"))[0].paths.length === 6, "a file there that looks the same, and that no cell has saved since: still said");
  await cell(A, "nb1", "c1", d.slice(0, 8)); await A.ev("idle()");
  const m2 = await missed(A, "nb1");
  ok("FS-again", m2.length === 1 && J(m2[0].paths) === '["/d8.txt","/d9.txt"]', "the cell run again: only what it didn't save then is said still", m2);

  // ---- each cell, notebook and tab by itself: read, only what was shown goes
  await cell(A, "nb1", "c2", ten("/e"), 2); await cell(A, "nb1", "c2b", [["/e2.bin", "x"]], 0); await A.until("begun() > 2"); await sleep(150);
  await A.reload(true);
  await A.ev(`forget("nb1", "c2")`);
  const m3 = await missed(A, "nb1");
  ok("FS-read", J(m3.map((m) => [m.cell, m.paths.length])) === '[["c1",2],["c2b",1]]', "one cell's read by the person: another's are said still, of the same page and of an earlier one", m3);
  await A.ev(`forget("nb1", "c2b")`);
  const shown = await A.ev(`(async () => { window.was = await missed("nb1"); return was.length; })()`), B = await open();
  await cell(B, "nb1", "c1", ten("/d", "later"), 3); await B.until("begun() > 3"); await sleep(200);
  const [hidden, its] = [await A.ev("document.hidden"), (await missed(A, "nb1"))[0].paths.length];
  ok("FS-tabs", shown === 1 && hidden && its === 2, "what another tab is saving isn't said as missing", [shown, hidden, its]);
  // (this tab, not in view, saves the same path before that one is gone: the other's note is the newer)
  await cell(A, "nb1", "c1", [["/d9.txt", "mine"]], 0);
  const waits = (await A.ev("notes()")).map((x) => JSON.parse(x)).filter((x) => x.cells.some((c) => c[1].length === 1 && c[1][0][0] === "/d9.txt")).length;
  await A.ev("letGo().then(() => true)");
  await sleep(50); await cell(B, "nb1", "c1", [["/d9.txt", "latest"]], 0); await sleep(200);
  await B.kill();
  for (let i = 0; i < 40 && (await missed(A, "nb1"))[0]?.paths.length < 7; i++) await sleep(50);
  const m4 = (await missed(A, "nb1"))[0];
  ok("FS-tabs-gone", waits === 1 && ["/d3.txt", "/d8.txt", "/d9.txt"].every((p) => m4.paths.includes(p)), "once that tab is gone it is, also what this one had saved before that", [waits, m4]);
  await A.ev(`forget("nb1", "c1")`);
  ok("FS-read-all", !(await A.ev("notes()")).length, "all read: no note is left", await A.ev("notes()"));

  // ---- ended by the system: a large file changed in its middle, one deleted, folders
  const big = "a".repeat(300_000), mid = big.slice(0, 150_000) + "b" + big.slice(150_001);
  await A.ev(`(async () => { await put("/big.txt", "a".repeat(300000)); await put("/gone.txt", "g"); await mk("/dir"); await put("/dir/in.txt", "i"); await mk("/res"); })()`);
  const C = await open();
  await cell(C, "nb1", "c3", [["/first.txt", "1"], ["/big.txt", mid], ["/gone.txt", null], ["/dir/in.txt", null], ["/dir", false], ["/made"], ["/made/f.txt", "f"], ["/res", "/res2", "to"]], 1); await C.until("begun() > 1"); await sleep(200);
  C.asked = 0; await C.kill();
  for (let i = 0; i < 40 && !(await missed(A, "nb1")).length; i++) await sleep(50);
  const m5 = (await missed(A, "nb1"))[0];
  ok("FS-killed", C.asked === 0 && J(m5?.lines) === J(["2 files that Python wrote may not be saved here: /big.txt, /made/f.txt. Run the cell again to write them again.", "1 folder that Python made may not be saved here: /res2. Run the cell again to make it again.", "/gone.txt, /dir, /res may still be here, though Python deleted them."]), "a tab ended by the system: what wasn't written, also over a file of the same size, and what may be there still", m5);
  await A.ev(`forget("nb1", "c3")`);

  // ---- the account whose files they are
  const Dd = await open();
  await cell(Dd, "nb1", "c4", ten("/f"), 1, "nb1"); await cell(Dd, "nb1", null, ten("/g"), 1, "console"); await sleep(200);
  await Dd.kill(); await sleep(300);
  await A.ev(`(window.account = "bob", true)`);
  const bob = [await missed(A, "nb1"), await missed(A, "console")];
  await A.ev(`(async () => { await forget("nb1", "c4"); await forget("console", null); })()`);
  await A.ev(`(window.account = "ada", true)`);
  const ada = [await missed(A, "nb1"), await missed(A, "console")];
  ok("FS-account", J(bob) === "[[],[]]" && ada[0][0]?.paths.length >= 8 && ada[1][0]?.paths.length === 10 && ada[1][0].cell === null, "a notebook's note and the Console's: nothing of them is said or taken away with another account's files open; with its own again both are said", [bob, ada]);
  await A.ev(`(window.forgetFilesOf({ of: "bob", workspace: "w1" }), true)`);
  const kept = (await A.ev("notes()")).length;
  await A.ev(`(window.forgetFilesOf({ of: "ada", workspace: "w1" }), true)`);
  ok("FS-deleted", kept === 2 && !(await A.ev("notes()")).length, "this browser's copies of an account's files deleted: its notes go too, and no other's", kept);

  // ---- a workspace that is gone; files that were nobody's yet
  const E = await open();
  await E.ev(`(window.account = "", true)`);
  await cell(E, "console", null, ten("/w"), 1); await sleep(200);
  await E.kill(); await sleep(300);
  const nobodys = await missed(A, "console");
  ok("FS-nobodys", nobodys[0]?.paths.length === 9, "files that were nobody's, and are the account's by now: said", nobodys);
  await A.ev(`(window.workspace = "w2", true)`);
  const anew = [await missed(A, "console"), (await A.ev("notes()")).length];
  ok("FS-reset", J(anew) === "[[],0]", "the workspace reset, the Console opened: nothing of the old one's is said, and its note is gone", anew);
  await A.ev(`(window.workspace = "w1", true)`);

  // ---- a save that is refused stays noted; closed and opened again in the same page it is said
  await A.ev(`(refuse("/h1.txt"), true)`);
  await cell(A, "nb1", "c5", ten("/h"), 3); await A.until("begun() > 3");
  await A.ev(`(end("nb1"), true)`);
  const during = await missed(A, "nb1");
  await A.ev("letGo().then(() => true)"); await A.ev(`(refuse(""), true)`);
  const m6 = await missed(A, "nb1");
  ok("FS-refused", !during.length && J(m6.map((m) => m.paths)) === '[["/h1.txt"]]', "its notebook closed meanwhile: the others are saved and not noted any more, the one that couldn't be is", [during, m6]);
  await cell(A, "nb1", "c5", [["/h1.txt", "x1"]]); await A.ev("idle()");
  ok("FS-refused-saved", !(await missed(A, "nb1")).length && !(await A.ev("notes()")).length, "saved by the next run, it isn't said any more", await A.ev("notes()"));

  // ---- its Python stopped while files wait: they aren't saved, and a note of before isn't taken for one that is
  await cell(A, "nb1", "c5", [["/s2.txt", "before"]], 0); await sleep(150);
  await A.reload(true);
  await cell(A, "nb1", "c5", [["/s1.txt", "1"], ["/s2.txt", "2"], ["/s3.txt", "3"]], 1); await A.until("begun() > 1"); await sleep(150);
  await A.ev(`(window.running = false, letGo().then(() => true))`);
  const thereS = await A.ev(`there(["/s1.txt", "/s2.txt", "/s3.txt"])`), m6a = await missed(A, "nb1");
  await A.reload(true);
  const m6b = await missed(A, "nb1");
  ok("FS-stopped", J(thereS) === '["/s1.txt"]' && J(m6a[0]?.paths) === '["/s2.txt"]' && J(m6b[0]?.paths.sort()) === '["/s2.txt","/s3.txt"]', "stopped, or let go of by the page, with one of three written: the other two are said, and so was the note of before", [thereS, m6a, m6b]);
  await A.ev(`forget("nb1", "c5")`);

  // ---- two cells right after each other: each is noted before its first file is saved
  const atOnce = await A.ev(`(() => { cell("nb1", [["/t1.txt", "1"]], 0, "c5"); cell("nb1", [["/t2.txt", "2"]], 0, "c5b"); return notes().flatMap((x) => JSON.parse(x).cells.map((c) => c[0])); })()`);
  await A.ev("letGo().then(() => true)");
  ok("FS-at-once", J(atOnce) === '["c5","c5b"]' && !(await A.ev("notes()")).length, "a cell is noted at once, also while another's files wait", atOnce);

  // ---- a file written again while it is being saved: the first is saved, the second waits
  const n00 = await A.ev("begun()");
  await cell(A, "nb1", "c5", [["/u.txt", "one"]], 0); await A.until(`begun() > ${n00}`);
  const n0 = await A.ev("begun()");
  await cell(A, "nb1", "c5", [["/u.txt", "two"]], 0);
  await A.ev("(gos.at(-2)(), true)"); await A.until(`begun() > ${n0}`); await sleep(150);
  const twice = (await A.ev("notes()")).flatMap((x) => JSON.parse(x).cells.flatMap((c) => c[1].map((p) => p[0])));
  await A.ev("letGo().then(() => true)");
  ok("FS-twice", J(twice) === '["/u.txt"]' && !(await A.ev("notes()")).length, "written again while it is being saved: noted until the second is saved", twice);

  // ---- this browser's copies deleted while a page still has changes that can't be saved any more
  await cell(A, "nb1", "c5", [["/z1.txt", "1"], ["/z2.txt", "2"], ["/z3.txt", "3"]], 1); await A.until(`begun() > ${await A.ev("begun()")} || there(["/z1.txt"]).then((l) => l.length)`); await sleep(150);
  const had = (await A.ev("notes()")).length;
  await A.ev(`(window.forgetFilesOf({ of: "ada", workspace: "w1" }), true)`);
  const none = (await A.ev("notes()")).length;
  await A.ev(`(window.running = false, letGo().then(() => true))`); await sleep(150);
  const back = await A.ev("notes()");
  await A.ev(`(window.running = true, end("nb1"), true)`);
  ok("FS-forgotten", had === 1 && none === 0 && !back.length, "the copies deleted while changes wait: no note of them is written again", [had, none, back]);

  // ---- a page that isn't in view, whose timers are held back: what comes after the first is noted all the same
  const woken = await A.ev(`(async () => {
    const was = performance.now, timer = setTimeout; let t = 0;
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); performance.now = () => t; window.setTimeout = () => 0;
    const named = () => notes().flatMap((x) => JSON.parse(x).cells.flatMap((c) => c[1].map((p) => p[0])));
    cell("nb1", [["/v1.txt", "1"]], 0, "c5"); cell("nb1", [["/v2.txt", "2"]], 0, "c5");
    const first = named(); t = 6;
    for (let i = 0; i < 20; i++) { const c = new MessageChannel(); await new Promise((r) => { c.port1.onmessage = r; c.port2.postMessage(0); }); c.port1.close(); }
    const then = named();
    delete document.hidden; performance.now = was; window.setTimeout = timer;
    await letGo(); return [first, then];
  })()`);
  ok("FS-hidden", J(woken) === '[["/v1.txt"],["/v1.txt","/v2.txt"]]', "in a page that isn't in view, without its timers", woken);

  // ---- no room for the note
  await A.ev("(window.full = (s) => s === localStorage, true)");
  await cell(A, "nb1", "c6", ten("/i"), 2); await A.until("begun() > 2"); await sleep(150);
  await A.reload(true);
  const m7 = (await missed(A, "nb1"))[0];
  ok("FS-full", m7?.paths.length === 8, "with the storage full, the tab's own takes the note", m7);
  await A.ev(`forget("nb1", "c6")`);
  await A.ev("(window.full = () => true, true)");
  await cell(A, "nb1", "c7", ten("/j"), 2); await A.until("begun() > 2");
  A.asked = 0; await A.reload(false); await A.ev("letGo().then(() => true)");
  ok("FS-no-room", A.asked === 1 && (await A.ev(`there(${J(names(ten("/j")))})`)).length === 10, "with no room at all it still asks, and the files are saved as always", A.asked);

  // ---- many: the note isn't written for each; past a thousand names it says how many more, until that is read
  await A.reload(true);
  const [ms, sets] = await A.ev(`(async () => { const t = performance.now(), s = sets(); cell("nb1", Array.from({ length: 300 }, (_, i) => ["/m" + i + ".txt", "x"])); await idle(); return [performance.now() - t, sets() - s]; })()`);
  ok("FS-many", sets >= 1 && sets <= ms / 5 + 2, `three hundred files: the note is written from time to time (${sets} times in ${Math.round(ms)} ms)`, [ms, sets]);
  await A.ev(`(cell("nb1", Array.from({ length: 1001 }, (_, i) => ["/n" + i + ".txt", "x"]), 0, "c9"), true)`); await sleep(200);
  await A.reload(true);
  const m8 = (await missed(A, "nb1"))[0];
  ok("FS-more", m8?.paths.length === 1000 && m8.more === 1 && m8.lines[0].startsWith("1,001 files that Python wrote may not be saved here: /n0.txt, /n1.txt, /n2.txt and 998 more."), "of a thousand and one a thousand are named, and all are counted", m8?.lines);
  await A.ev(`(cell("nb1", Array.from({ length: 1000 }, (_, i) => ["/n" + i + ".txt", "x"]), Infinity, "c9"), idle())`);
  const m9 = await missed(A, "nb1");
  ok("FS-more-stays", J(m9[0]?.lines) === J(["1 file that Python wrote may not be saved here. Run the cell again to write it again."]), "the thousand saved: the one without a name is said still", m9);
  await A.ev(`forget("nb1", "c9")`);
  ok("FS-silent", !(await A.ev("notes()")).length && !(await A.ev("said")).length, "read, nothing is left; and the queue itself reported nothing", [await A.ev("notes()"), await A.ev("said")]);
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
