// The cases of web/workspace/test-disk-mirror.mjs (the desktop app's workspace on disk, disk-mirror.ts), run in
// the page, against a disk in memory with disk.rs's verbs and their checks: every write a new modification time and
// its SHA-256; a change refused (CONFLICT) when the file isn't what the page expects; a missing source an error.
// A test can hold a file's writes (as a slow disk or an IPC call in flight) and make them fail.
import * as W from "./ws.js";

const results = [];
const check = (ok, what) => results.push([!!ok, what]);
const enc = (s) => new TextEncoder().encode(s), dec = (b) => new TextDecoder().decode(b);
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
let n = 0;
// (a workspace of its own, as a launch's: another database, as another origin's)
const launch = async () => { n++; localStorage.clear(); return W.Workspace.open({ name: `ws-disk-${n}-${Math.random().toString(36).slice(2, 8)}`, mainName: `main-disk-${n}` }); };
const fast = (ms) => tick(Math.min(ms, 5));

/** disk_fs.rs components() and windows_alias(), as the app's disk enforces them on every verb: a path with a name
 * the disk refuses is an error (never a CONFLICT), so these tests see what the app would. */
const DEVICE = (c) => {
  const stem = [...c.split(".")[0].replace(/ +$/, "")].map((ch) => (ch < "\x80" ? ch.toUpperCase() : ch)), head = stem.slice(0, 3).join("");
  return stem.length === 3 ? ["CON", "PRN", "AUX", "NUL"].includes(head) : stem.length === 4 && ["COM", "LPT"].includes(head) && /[1-9\u00b9\u00b2\u00b3]/.test(stem[3]);
};
function diskRule(p) {
  if (!p.startsWith("/")) throw new Error(`${JSON.stringify(p)}: not a workspace path`);
  if (p === "/") return;
  for (const c of p.slice(1).split("/")) {
    if (!c || c === "." || c === ".." || /[\\\0:\x00-\x1f]/.test(c) || enc(c).length > 255) throw new Error(`${JSON.stringify(p)}: not a workspace path`);
    if (/[. ]$/.test(c) || DEVICE(c)) throw new Error(`${JSON.stringify(p)}: ${JSON.stringify(c)} isn't a name Windows keeps as written`);
  }
}

/** A disk in memory: files (bytes, mtime, sha256) and folders, by disk path, with disk.rs's name rule. */
function memDisk() {
  const files = new Map(), dirs = new Set(["/"]), held = new Map(), fail = new Map(), writes = new Map();
  let clock = 1000;
  const parentOf = (p) => p.slice(0, Math.max(1, p.lastIndexOf("/")));
  const mk = (p) => { while (p !== "/" && !dirs.has(p)) { dirs.add(p); p = parentOf(p); } };
  const st = (p) => (files.has(p) ? { path: p, dir: false, size: files.get(p).bytes.length, mtime: files.get(p).mtime, sha256: files.get(p).sha } : dirs.has(p) ? { path: p, dir: true, size: 0, mtime: 0 } : null);
  const holds = (x, p) => { const s = st(p); return x === "any" ? true : x === "absent" ? !s : !!s && !s.dir && s.size === x.size && s.mtime === x.mtime && s.sha256 === x.sha256; };
  const put = async (p, b, mtime) => files.set(p, { bytes: b.slice(), mtime, sha: await W.sha256Hex(b) });
  const disk = {
    files, dirs, writes,
    async list() { return [...[...dirs].filter((d) => d !== "/").map(st), ...[...files.keys()].map(st)]; },
    async stat(p) { diskRule(p); return st(p); },
    async read(p) { diskRule(p); if (!files.has(p)) throw new Error("no " + p); return files.get(p).bytes.slice(); },
    async write(p, b, expect) {
      diskRule(p);
      if (held.has(p)) await held.get(p).promise;
      const f = fail.get(p);
      if (f && f.n !== 0) { f.n--; throw new Error("disk full"); }
      if (!holds(expect, p)) throw new Error(W.CONFLICT);
      writes.set(p, (writes.get(p) ?? 0) + 1);
      mk(parentOf(p));
      await put(p, b, ++clock);
      return st(p);
    },
    async mkdir(p) { diskRule(p); mk(p); },
    async rename(a, b, expect) {
      diskRule(a);
      diskRule(b);
      if (!files.has(a) && !dirs.has(a)) { if (expect === "any") throw new Error("no " + a); throw new Error(W.CONFLICT); }
      if (!holds(expect, a) || st(b)) throw new Error(W.CONFLICT);
      mk(parentOf(b));
      if (files.has(a)) { files.set(b, { ...files.get(a) }); files.delete(a); return; }
      for (const k of [...files.keys()]) if (k.startsWith(a + "/")) { files.set(b + k.slice(a.length), files.get(k)); files.delete(k); }
      for (const d of [...dirs]) if (d === a || d.startsWith(a + "/")) { dirs.delete(d); dirs.add(b + d.slice(a.length)); }
    },
    async remove(p, expect) {
      diskRule(p);
      if (!holds(expect, p)) throw new Error(W.CONFLICT);
      files.delete(p); for (const k of [...files.keys()]) if (k.startsWith(p + "/")) files.delete(k); for (const d of [...dirs]) if (d === p || d.startsWith(p + "/")) dirs.delete(d);
    },
    /** another program's write: a new mtime, unless `keepTime` (an edit keeping size and time) */
    async external(p, text, keepTime = false) { mk(parentOf(p)); await put(p, enc(text), keepTime && files.has(p) ? files.get(p).mtime : ++clock); },
    /** the writes of `p` held until release() */
    hold(p) { let release; const promise = new Promise((r) => (release = r)); held.set(p, { promise }); return () => { held.delete(p); release(); }; },
    /** the next `k` writes of `p` failing (-1: all of them) */
    failing(p, k) { fail.set(p, { n: k }); },
  };
  return disk;
}
const NB = (src) => ({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, cells: [{ cell_type: "code", source: src, metadata: {}, outputs: [], execution_count: null, id: "c1" }] });
const nbSource = (text) => JSON.parse(text).cells.map((c) => (Array.isArray(c.source) ? c.source.join("") : c.source)).join("\n");
const text = (disk, p) => (disk.files.has(p) ? dec(disk.files.get(p).bytes) : undefined);
// (a drain given 5 s is one that must finish: one that gives up is a failure of its own, with what it waited for)
const drainOf = W.DiskMirror.prototype.drain;
W.DiskMirror.prototype.drain = async function (ms) {
  const done = await drainOf.call(this, ms);
  if (!done && ms === 5000) results.push([false, `a drain gave up after 5 s: ${this.pending} waiting, failing ${JSON.stringify(this.failing && [this.failing[0], String(this.failing[1]?.message ?? this.failing[1])])}`]);
  return done;
};
const mirror = (ws, disk, known = new Map(), on = {}) => new W.DiskMirror(ws, disk, known, on, fast).start();

export async function run() {
  try { await cases(); } catch (e) { results.push([false, "threw: " + (e?.stack ?? e)]); }
  return results;
}
async function cases() {
  // ---- 1. a launch makes things; every change reaches the disk
  {
    const disk = memDisk(), ws = await launch();
    const m = mirror(ws, disk);
    await ws.create("/n/first.ipynb", { content: NB("x = 6 * 7") });
    await ws.create("/b.board.json");
    await ws.create("/d/data.csv", { content: enc("a,b\n1,2\n") });
    await ws.mkdir("/empty");
    await m.drain(5000);
    check(nbSource(text(disk, "/n/first.ipynb") ?? "{\"cells\":[]}") === "x = 6 * 7", "a notebook made: its .ipynb on disk");
    check(text(disk, "/b.board.json") === dec(await W.fileBytes(ws, "/b.board.json")), "a board made: its file on disk, as Download writes it");
    check(text(disk, "/d/data.csv") === "a,b\n1,2\n", "a data file made: its bytes on disk");
    check(disk.dirs.has("/empty"), "a folder made: on disk");
    await ws.rename("/d/data.csv", "/d/renamed.csv");
    await m.drain(5000);
    check(!disk.files.has("/d/data.csv") && disk.files.has("/d/renamed.csv"), "a rename: moved on disk");
    const t = await ws.remove("/d/renamed.csv");
    await m.drain(5000);
    check(!disk.files.has("/d/renamed.csv") && disk.files.has(W.toDisk(t.path)), "to Trash: moved to .Trash on disk (" + W.toDisk(t.path) + ")");
    await ws.restore(t.path);
    await m.drain(5000);
    check(disk.files.has("/d/renamed.csv") && ![...disk.files.keys()].some((k) => k.startsWith("/.Trash/")), "restored: back from .Trash on disk");
    const t2 = await ws.remove("/d/renamed.csv");
    await ws.emptyTrash([t2.path]);
    await m.drain(5000);
    check(![...disk.files.keys()].some((k) => k.startsWith("/.Trash/")) && !disk.files.has("/d/renamed.csv"), "Trash emptied: gone from disk");
    const e = await ws.stat("/n/first.ipynb");
    await ws.write("/n/first.ipynb", NB("x = 7 * 6"));
    m.docSaved(e.ref);
    await m.drain(5000);
    check(nbSource(text(disk, "/n/first.ipynb")) === "x = 7 * 6", "a notebook's save: its file written");
    m.close();

    // ---- 2. the next launch (another origin: an empty workspace) finds the same files
    const ws2 = await launch();
    check((await ws2.list("/", { recursive: true })).length === 0, "the next launch's workspace starts empty (another origin's)");
    const r = await W.importDisk(ws2, disk);
    const paths = (await ws2.list("/", { recursive: true })).filter((e) => !e.path.startsWith("/Trash")).map((e) => e.path).sort();
    check(JSON.stringify(paths) === JSON.stringify(["/b.board.json", "/d", "/empty", "/n", "/n/first.ipynb"]), "imported: the same tree " + JSON.stringify(paths));
    check(nbSource(W.notebookFileText((await ws2.read("/n/first.ipynb")).content)) === "x = 7 * 6", "imported: the notebook as last saved");
    check(r.skipped.length === 0 && r.files === 2 && [...r.known.values()].every((s) => /^[0-9a-f]{64}$/.test(s.sha256)), `the import's report: ${r.files} files, nothing skipped, each file's SHA-256 kept`);

    // ---- 3. another program's changes between launches: imported
    await disk.external("/n/first.ipynb", JSON.stringify(NB("edited = 'in an editor'")));
    await disk.external("/new.txt", "made in Finder");
    const ws3 = await launch();
    const r3 = await W.importDisk(ws3, disk);
    check(nbSource(W.notebookFileText((await ws3.read("/n/first.ipynb")).content)) === "edited = 'in an editor'", "an edit made outside between launches: imported");
    check(dec((await ws3.read("/new.txt")).content) === "made in Finder", "a file made outside between launches: imported");
    // (NaN in it, as Python's json writes it (#2891): read, and written back when the workspace saves it)
    {
      const nan = JSON.stringify(NB("a = 1")).replace('"metadata":{}', '"metadata":{"k":NaN}');
      await disk.external("/nan.ipynb", nan);
      const wn = await launch(), rn = await W.importDisk(wn, disk), mn = mirror(wn, disk, rn.known), had = (await wn.read("/nan.ipynb").catch(() => null))?.content;
      check(rn.skipped.length === 0 && had?.cells?.[0]?.code === "a = 1", "a notebook with NaN in it: imported " + JSON.stringify(rn.skipped));
      if (had) { await wn.write("/nan.ipynb", { ...had, cells: [{ ...had.cells[0], code: "a = 2" }] }); await mn.drain(5000); }
      const now = text(disk, "/nan.ipynb");
      check(/"k": NaN/.test(now) && /a = 2/.test(now) && !/numbers/.test(now), "...and saved with it: " + now);
      mn.close();
      disk.files.delete("/nan.ipynb");
      // (an nbformat 3 notebook, its cells in worksheets: all of them, never an empty one saved over it)
      for (const [name, png] of [["old3", "NaN"], ["plain3", "1"]]) {
        const at = `/${name}.ipynb`, code = (input) => ({ cell_type: "code", language: "python", input, metadata: {}, outputs: [{ output_type: "display_data", metadata: { png: { m: 7 } }, text: ["t"] }] });
        await disk.external(at, JSON.stringify({ nbformat: 3, nbformat_minor: 0, metadata: { name: "" }, worksheets: [{ cells: [code("a = 1")] }, { cells: [code("b = 1")] }] }).replaceAll('"m":7', `"m":${png}`));
        const w3 = await launch(), r3 = await W.importDisk(w3, disk), m3 = mirror(w3, disk, r3.known), was = (await w3.read(at).catch(() => null))?.content;
        check(was?.cells?.length === 2, `nbformat 3 (${name}): every worksheet's cells imported ` + JSON.stringify([r3.skipped, was]).slice(0, 300));
        if (was) { await w3.write(at, { ...was, cells: was.cells.map((c, i) => (i ? c : { ...c, code: "a = 2" })) }); await m3.drain(5000); }
        const saved = text(disk, at);
        check(/a = 2/.test(saved) && /b = 1/.test(saved) && saved.split(`"m": ${png}`).length === 3 && /"image\/png": \{/.test(saved) && !/worksheets|numbers/.test(saved), `...and saved with them (${name}): ` + saved.slice(0, 600));
        m3.close();
        disk.files.delete(at);
      }
    }

    // ---- 4. another program's change during a launch: never written over; Sagebrush's version beside it, at a free name
    let said = [];
    const m3 = mirror(ws3, disk, r3.known, { conflict: (p, kept) => said.push([p, kept]) });
    await disk.external("/new.txt", "changed in an editor meanwhile");
    await disk.external("/new (from Sagebrush).txt", "a file of the person's, with that name");
    await ws3.write("/new.txt", enc("written in Sagebrush"));
    await m3.drain(5000);
    check(text(disk, "/new.txt") === "changed in an editor meanwhile", "the other program's change kept");
    check(text(disk, "/new (from Sagebrush).txt") === "a file of the person's, with that name", "a file already named \"… (from Sagebrush)\": never written over");
    check(text(disk, "/new (from Sagebrush 2).txt") === "written in Sagebrush", "Sagebrush's version beside it, at the next free name");
    check(said.length === 1 && said[0][0] === "/new.txt" && said[0][1] === "/new (from Sagebrush 2).txt", "and the person told: " + JSON.stringify(said));
    await ws3.write("/new.txt", enc("written again"));
    await m3.drain(5000);
    check(text(disk, "/new (from Sagebrush 2).txt") === "written again" && text(disk, "/new.txt") === "changed in an editor meanwhile", "its later saves go to that copy too");
    // (the control: unchanged outside since the import: written over)
    await ws3.write("/n/first.ipynb", NB("mine"));
    await m3.drain(5000);
    check(nbSource(text(disk, "/n/first.ipynb")) === "mine", "a file unchanged outside since the import: written over (the control)");
    // (an edit keeping size and time: seen by its SHA-256)
    await disk.external("/n/first.ipynb", text(disk, "/n/first.ipynb").replace("mine", "MINE"), true);
    said = [];
    await ws3.write("/n/first.ipynb", NB("ours"));
    await m3.drain(5000);
    check(nbSource(text(disk, "/n/first.ipynb")) === "MINE" && said.length === 1, "an edit outside keeping size and time: seen (by its SHA-256), not written over");
    m3.close();
  }

  // ---- 4b. another workspace's changes on the same channel: not this mirror's; the same workspace's (another page's) are
  {
    const name = "ws-disk-same-" + Math.random().toString(36).slice(2, 8), open = () => W.Workspace.open({ name, mainName: name + "-main" });
    const mine = await open(), disk = memDisk(), said = [], m = mirror(mine, disk, new Map(), { error: (p) => said.push(p), skipped: (p) => said.push(p), conflict: (p) => said.push(p) });
    await mine.create("/both.txt", { content: enc("mine") });
    const other = await launch(), page2 = await open();
    // (a listener made after them all, so it hears each message after they did: nothing waits for a fixed time)
    const last = new BroadcastChannel("sagebrush-workspace");
    const heard = (path) => new Promise((r) => { last.addEventListener("message", function f(ev) { if (ev.data?.ops?.some((o) => o.path === path)) { last.removeEventListener("message", f); r(); } }); });
    let h = heard("/theirs.txt");
    await other.create("/theirs.txt", { content: enc("theirs") });
    await h;
    await other.create("/both.txt", { content: enc("theirs") });
    h = heard("/both.txt");
    await other.remove("/both.txt");
    await h;
    await mine.write("/both.txt", enc("mine again"));
    await m.drain(5000);
    check(said.length === 0, "another workspace's new file: no task of this mirror's, nothing failing or said " + JSON.stringify(said));
    check(text(disk, "/both.txt") === "mine again" && disk.files.size === 1, "another workspace's file made and removed at the same path: this one's stays, and its next save is on disk " + JSON.stringify([...disk.files.keys()]));
    h = heard("/page2.txt");
    await page2.create("/page2.txt", { content: enc("from another page") });
    await h;
    await m.drain(5000);
    check(text(disk, "/page2.txt") === "from another page", "(the control) the same workspace changed by another page: on disk");
    // (a page of the version before, which doesn't say its workspace: heard as before)
    const raw = new BroadcastChannel("sagebrush-workspace");
    disk.files.delete("/page2.txt");
    m.known.delete("/page2.txt");
    h = heard("/page2.txt");
    raw.postMessage({ from: "old", ops: [{ op: "write", path: "/page2.txt", kind: "file" }] });
    await h;
    await m.drain(5000);
    check(text(disk, "/page2.txt") === "from another page", "(the control) a page that doesn't name its workspace: heard");
    raw.close(); last.close(); m.close();
  }

  // ---- 4c. a write whose file isn't in the workspace any more: left out and said, the saves after it on disk
  for (const back of [false, true]) {
    const ws = await launch(), disk = memDisk(), left = [], failed = [];
    await ws.create("/gone.txt", { content: enc("here") });
    let away = back ? 3 : Infinity, reads = 0, hold = null;
    // (`back`: not there for the first reads, as while a move is told, then there)
    const seen = new Proxy(ws, { get: (o, k) => (k === "stat" ? async (p) => (p === "/gone.txt" && away > 0 ? null : o.stat(p)) : k === "read" ? async (p) => { if (p === "/gone.txt") { reads++; if (away-- > 0) throw Object.assign(new Error("/gone.txt isn't in this workspace"), { code: "missing" }); } return o.read(p); } : typeof o[k] === "function" ? o[k].bind(o) : o[k]) });
    const m = new W.DiskMirror(seen, disk, new Map(), { gone: (l) => left.push([...l].map(([p, e]) => [p, e.message])), error: (p, e) => failed.push(e === null ? null : p) }, async (ms) => { await hold; await fast(ms); }).start();
    await ws.write("/gone.txt", enc("here again"));
    await ws.create("/after.txt", { content: enc("after") });
    await m.drain(5000);
    check(text(disk, "/after.txt") === "after" && m.failing === null && failed.at(-1) === null, `${back ? "(the control) a file away for a moment" : "a file gone"}: the save after it on disk, no failure left`);
    if (back) check(text(disk, "/gone.txt") === "here again" && left.length === 0, "(the control) a file away for a moment: written once it is there, nothing left out");
    else check(!disk.files.has("/gone.txt") && left.length === 1 && left[0].length === 1 && left[0][0][0] === "/gone.txt" && reads === 4, "a file gone: tried again three times, then left out and said, once " + JSON.stringify([left, reads]));
    if (!back) {
      // (left out while a quit or a page left waits: named there, each time, until it is saved)
      // (the retries held until the quit waits, so the file is always left out during it)
      let go;
      hold = new Promise((r) => (go = r));
      away = Infinity;
      await ws.write("/gone.txt", enc("and again"));
      const quitting = W.keepAll(m, undefined, 5000);
      go();
      const quit = await quitting, again = await W.keepAll(m, undefined, 5000);
      check(quit.count === 1 && quit.not.length === 1 && quit.not[0].startsWith("/gone.txt: "), "a file gone while a quit waits: the quit names it " + JSON.stringify(quit));
      check(again.count === 1 && again.not.length === 1, "...and names it again while it is unsaved " + JSON.stringify(again));
      away = 0;
      await ws.write("/gone.txt", enc("back"));
      await m.drain(5000);
      check(text(disk, "/gone.txt") === "back" && m.left.size === 0 && left.at(-1).length === 0, "a file gone, there again and saved: on disk, and no longer named");
    }
    m.close();
  }

  // ---- 4d. only the workspace saying that a file isn't there leaves its write out: a read failing for another reason, a
  // file there without its contents, or a question that can't be answered is tried again until it is written
  for (const [why, code, stat] of [["storage failing", "storage", null], ["there, its contents not", "missing", null], ["not found, and whether it is there unknown", "missing", "fails"]]) {
    const ws = await launch(), disk = memDisk(), left = [];
    await ws.create("/kept.txt", { content: enc("before") });
    let bad = 12, reads = 0;
    const seen = new Proxy(ws, { get: (o, k) => (k === "stat" && stat ? async (p) => { if (p === "/kept.txt" && bad > 0) throw new Error("the storage doesn't answer"); return o.stat(p); } : k === "read" ? async (p) => { if (p === "/kept.txt") { reads++; if (bad-- > 0) throw Object.assign(new Error("not read"), { code }); } return o.read(p); } : typeof o[k] === "function" ? o[k].bind(o) : o[k]) });
    const m = mirror(seen, disk, new Map(), { gone: (l) => left.push([...l]) });
    await ws.write("/kept.txt", enc("after"));
    await m.drain(5000);
    check(text(disk, "/kept.txt") === "after" && left.length === 0 && reads === 13, `a read failing twelve times (${why}): never left out, written once it is read ` + JSON.stringify([left, reads]));
    m.close();
  }

  // ---- 4e. a change left out is unsaved until it is saved or dismissed: a quit's Wait asks again, a notebook's queued save
  // that finds nothing doesn't clear it, a page change refused hides no other line, and its retries have their own waits
  {
    const buttons = () => [...document.querySelectorAll("#sb-quitting button")];
    const asked = async () => { for (let i = 0; i < 500 && !buttons().length; i++) await tick(10); return document.querySelector("#sb-quitting")?.textContent ?? ""; };
    // (`ws` with the reads of the paths in `slow` held until go(): the file forgotten meanwhile, so each read finds none)
    const slowly = (ws) => {
      const slow = new Set();
      let go, gate, held = 0;
      const arm = () => { gate = new Promise((r) => (go = r)); };
      arm();
      return { slow, arm, go: () => go(), held: () => held, ws: new Proxy(ws, { get: (o, k) => (k === "read" ? async (p) => { if (slow.has(p)) { held++; await gate; } return o.read(p); } : typeof o[k] === "function" ? o[k].bind(o) : o[k]) }) };
    };
    for (const both of [true, false]) {
      // (`both`: the workspace's write and the notebook's save, two tasks; else the save alone)
      const what = both ? "a notebook forgotten before its save is read, its second save queued" : "a notebook forgotten before its only save is read";
      const ws = await launch(), disk = memDisk(), s = slowly(ws), m = mirror(s.ws, disk), calls = [], listeners = new Map();
      const entry = await ws.create("/draft.ipynb", { content: NB("old") });
      await m.drain(5000);
      s.slow.add("/draft.ipynb");
      if (both) await ws.write("/draft.ipynb", NB("new"));
      m.docSaved(entry.ref);
      // (docSaved's own read begun before the notebook goes: the read is counted as it reaches the gate)
      for (let i = 0; i < 500 && s.held() < (both ? 2 : 1); i++) await tick(1);
      await ws.forget("/draft.ipynb");
      await ws.create("/later.txt", { content: enc("later") });
      W.drainOnQuit({ mirror: () => m, invoke: async (c) => { calls.push(c); }, listen: (ev, f) => listeners.set(ev, f), freeze: () => {}, timeoutMs: 5000 });
      const done = listeners.get("sb-quit")();
      s.go();
      const first = await asked();
      check(/Not saved yet \(1\): \/draft\.ipynb: /.test(first) && text(disk, "/later.txt") === "later", what + ": the quit names it, the file after it on disk (" + first.slice(0, 120) + ")");
      check(m.left.has("/draft.ipynb") && nbSource(text(disk, "/draft.ipynb")) === "old", "...a save that found nothing doesn't count as saved");
      const wait = buttons().find((b) => b.textContent === "Wait");
      wait?.click();
      // (the question answered is taken away first: the next one is another)
      for (let i = 0; i < 500 && wait?.isConnected; i++) await tick(1);
      const second = await asked();
      check(/Not saved yet \(1\): \/draft\.ipynb: /.test(second) && !calls.includes("app_quit_now"), "...Wait: asked again, not quit (" + second.slice(0, 120) + ")");
      buttons().find((b) => b.textContent.startsWith("Quit and lose 1 "))?.click();
      await Promise.race([done, tick(5000)]);
      check(calls.at(-1) === "app_quit_now", "...quit only when the person chooses to lose it");
      document.getElementById("sb-quitting")?.remove();
      m.close();
    }
    {
      // (four storage errors, then the file gone: its waits are 1, 2 and 5 s, not the ones the errors had reached)
      const ws = await launch(), disk = memDisk(), waits = [];
      await ws.create("/w.txt", { content: enc("w") });
      let reads = 0;
      const seen = new Proxy(ws, { get: (o, k) => (k === "stat" ? async () => undefined : k === "read" ? async () => { throw Object.assign(new Error("not read"), { code: ++reads <= 4 ? "storage" : "missing" }); } : typeof o[k] === "function" ? o[k].bind(o) : o[k]) });
      const m = new W.DiskMirror(seen, disk, new Map(), {}, async (ms) => { waits.push(ms); await tick(); }).start();
      await ws.write("/w.txt", enc("w2"));
      await m.drain(5000);
      check(waits.join() === "1000,2000,5000,10000,1000,2000,5000" && m.left.size === 1, "a file gone after other failures: its own three waits " + waits.join());
      m.close();
    }
    {
      // (the app's own page, diskWorkspace: its banner, a page change refused, and Dismiss)
      const wsX = await launch(), s = slowly(wsX), files = new Map();
      sessionStorage.clear();
      const invoke = async (cmd, args, opts) => {
        if (cmd === "disk_list") return [];
        if (cmd === "disk_stat") return null;
        if (cmd === "disk_write") { const p = decodeURIComponent(opts.headers["Sagebrush-Path"]); files.set(p, dec(args)); return { path: p, dir: false, size: args.length, mtime: 1, sha256: await W.sha256Hex(args) }; }
      };
      const m = await W.diskWorkspace(s.ws, invoke, () => {});
      m.sleep = fast;
      const gone = async (p) => { s.slow.add(p); await wsX.create(p, { content: enc("x") }); await wsX.forget(p); };
      const said = () => document.getElementById("sb-disk-banner")?.textContent ?? "", rows = () => [...document.querySelectorAll("#sb-disk-banner [data-kind=gone] button")];
      for (const p of ["/g1.txt", "/g2.txt", "/g3.txt", "/g4.txt"]) await gone(p);
      s.go();
      await m.drain(5000);
      check(["/g1.txt", "/g2.txt", "/g3.txt", "/g4.txt"].every((p) => said().includes(p)), "four files gone: the banner names each (" + said().slice(0, 200) + ")");
      const stay = await W.beforeLeave(m, undefined, 5000);
      check(!stay && /this page stays open/.test(said()) && rows().length === 1, "a page change with them unsaved: refused, their own line and its Dismiss still there");
      rows()[0]?.click();
      check(m.left.size === 0 && said() === "", "...dismissed: both lines gone (" + said().slice(0, 120) + ")");
      // (and saved after all, not dismissed: both lines gone too)
      s.arm();
      await gone("/g5.txt");
      s.go();
      await m.drain(5000);
      const named = !(await W.beforeLeave(m, undefined, 5000)) && said().includes("/g5.txt");
      await wsX.create("/g5.txt", { content: enc("again") });
      await m.drain(5000);
      check(named && files.get("/g5.txt") === "again" && said() === "", "...left out, a page change refused, then saved after all: no line left (" + said().slice(0, 120) + ")");
      check(await W.beforeLeave(m, undefined, 5000), "...and the page change goes through");
      m.close();
      sessionStorage.clear();
    }
  }

  // ---- 4f. a file renamed again or deleted while its tasks wait: written where it went, or left out and said; never
  // dropped without a word, never tried again without end
  {
    // (`ws` with the answers of `verb` about what `on` names held until go(), or failing the first `bad` times)
    const over = (ws, verbs) => new Proxy(ws, { get: (o, k) => (verbs[k] ? (...a) => verbs[k](o, ...a) : typeof o[k] === "function" ? o[k].bind(o) : o[k]) });
    const gate = () => { let go; const p = new Promise((r) => (go = r)); return [p, go]; };
    for (const told of ["before", "after"]) {
      // (a notebook deleted before its save has looked up its path; the deletion told before the lookup's answer, or, as
      // from another page, after that save has ended)
      const ws = await launch(), disk = memDisk(), [held, go] = gate(), [late, tell] = gate(), left = [];
      const e = await ws.create("/n.ipynb", { content: NB("old") });
      const seen = over(ws, { pathOf: async (o, ...a) => { await held; return o.pathOf(...a); }, watch: (o, f) => o.watch(async (c) => { if (told === "after" && c.ops.some((x) => x.op === "forget")) await late; f(c); }) });
      const m = mirror(seen, disk, new Map(), { gone: (l) => left.push([...l.keys()].join()) });
      m.docSaved(e.ref);
      await ws.forget("/n.ipynb");
      go();
      await m.drain(5000);
      if (told === "after") { check(m.left.size === 0, "(the control) the deletion not told yet: nothing known of it"); tell(); }
      for (let i = 0; i < 500 && !m.left.size; i++) await tick(1);
      const r = await W.keepAll(m, undefined, 5000);
      check(r.count === 1 && r.not[0]?.startsWith("/n.ipynb: ") && left.join() === "/n.ipynb", `a notebook deleted before its save looked up its path (told ${told} the answer): left out, said, unsaved ` + JSON.stringify([r, left]));
      m.close();
    }
    {
      // (the controls: a notebook that was never in the workspace; one emptied from Trash on purpose)
      const ws = await launch(), disk = memDisk(), m = mirror(ws, disk);
      const e = await ws.create("/t.ipynb", { content: NB("t") });
      await m.drain(5000);
      await ws.remove("/t.ipynb");
      await ws.emptyTrash();
      m.docSaved(e.ref);
      m.docSaved("never-here");
      await m.drain(5000);
      check(m.left.size === 0, "(the controls) a notebook never in the workspace, one emptied from Trash: nothing said " + JSON.stringify([...m.left.keys()]));
      m.close();
    }
    {
      // (another file made at a forgotten notebook's path before its save is read: that file's own saves are kept, no line)
      const ws = await launch(), disk = memDisk(), [held, go] = gate();
      const e = await ws.create("/r.ipynb", { content: NB("one") });
      let reads = 0, first = true;
      const m = mirror(over(ws, { read: async (o, p) => { reads++; if (p === "/r.ipynb" && first) { first = false; await held; throw Object.assign(new Error("not read"), { code: "storage" }); } return o.read(p); } }), disk);
      m.docSaved(e.ref);
      for (let i = 0; i < 500 && !reads; i++) await tick(1);
      await ws.forget("/r.ipynb");
      await ws.create("/r.ipynb", { content: NB("another") });
      go();
      await m.drain(5000);
      check(m.left.size === 0 && nbSource(text(disk, "/r.ipynb")) === "another", "another file at a forgotten notebook's path: on disk, and no line for the old one " + JSON.stringify([...m.left.keys()]));
      m.close();
    }
    {
      // (the same, the other file made before the save looks up its path)
      const ws = await launch(), disk = memDisk(), waits = [], [held, go] = gate();
      const e = await ws.create("/r.ipynb", { content: NB("one") });
      const m = new W.DiskMirror(over(ws, { pathOf: async (o, ...a) => { await held; return o.pathOf(...a); } }), disk, new Map(), {}, async (ms) => { waits.push(ms); await tick(); }).start();
      m.docSaved(e.ref);
      await ws.forget("/r.ipynb");
      await ws.create("/r.ipynb", { content: NB("another") });
      go();
      await m.drain(5000);
      check(m.left.size === 0 && !waits.length && nbSource(text(disk, "/r.ipynb")) === "another", "another file at a forgotten notebook's path before its save looks: on disk, nothing waited for " + JSON.stringify([[...m.left.keys()], waits]));
      m.close();
    }
    // (a file changed outside, then renamed twice, or renamed with the folder it went to, or deleted, before the first
    // rename reaches the disk)
    for (const [what, then, end] of [
      ["renamed twice", async (ws) => { await ws.rename("/b.txt", "/c.txt"); }, "/c.txt"],
      ["renamed three times", async (ws) => { await ws.rename("/b.txt", "/c.txt"); await ws.rename("/c.txt", "/d.txt"); }, "/d.txt"],
      ["moved into a folder, that renamed", async (ws) => { await ws.mkdir("/F"); await ws.rename("/b.txt", "/F/b.txt"); await ws.rename("/F", "/G"); }, "/G/b.txt"],
      ["renamed, then deleted for good", async (ws) => { await ws.remove("/b.txt"); await ws.emptyTrash(); }, null],
    ]) {
      const ws = await launch(), disk = memDisk(), told = [], m = mirror(ws, disk, new Map(), { conflict: (p, kept) => told.push([p, kept]) });
      await ws.create("/a.txt", { content: enc("ours") });
      await ws.create("/block.txt", { content: enc("1") });
      await m.drain(5000);
      await disk.external("/a.txt", "theirs, outside");
      const release = disk.hold("/block.txt");
      await ws.write("/block.txt", enc("2"));
      await ws.rename("/a.txt", "/b.txt");
      await then(ws);
      await ws.create("/after.txt", { content: enc("after") });
      release();
      const done = await m.drain(5000), ours = [...disk.files.keys()].filter((p) => text(disk, p) === "ours");
      check(done && ours.join() === (end ?? "") && text(disk, "/a.txt") === "theirs, outside" && text(disk, "/after.txt") === "after" && m.left.size === 0, `a file changed outside, then ${what} at once: over, ours ${end ? "at " + end : "nowhere"}, theirs left alone ` + JSON.stringify([done, ours, [...m.left.keys()]]));
      check(told.length === 1 && told[0][0] === "/a.txt" && told[0][1] === (end ?? "/a.txt"), "...and the person told once, " + (end ? "the name it ends at " : "it wasn't changed ") + JSON.stringify(told));
      m.close();
    }
    {
      // (renamed after an outside change, and forgotten: left out as a write is, the saves after it on disk)
      const ws = await launch(), disk = memDisk(), m = mirror(ws, disk);
      await ws.create("/a.txt", { content: enc("ours") });
      await ws.create("/block.txt", { content: enc("1") });
      await m.drain(5000);
      await disk.external("/a.txt", "theirs, outside");
      const release = disk.hold("/block.txt");
      await ws.write("/block.txt", enc("2"));
      await ws.rename("/a.txt", "/b.txt");
      await ws.forget("/b.txt");
      await ws.create("/after.txt", { content: enc("after") });
      release();
      check(await m.drain(5000) && [...m.left.keys()].join() === "/b.txt" && text(disk, "/after.txt") === "after", "...renamed and forgotten: left out and said, the save after it on disk " + JSON.stringify([...m.left.keys()]));
      m.close();
    }
    for (const folder of [false, true]) {
      // (a save whose first read fails, its file renamed before the next: the last contents are what the new name has)
      const ws = await launch(), disk = memDisk(), [held, go] = gate();
      if (folder) await ws.mkdir("/F");
      const at = folder ? "/F/s.txt" : "/s.txt", to = folder ? "/G/s.txt" : "/s2.txt";
      let armed = false;
      const m = mirror(over(ws, { read: async (o, p) => { if (armed && p === at) { armed = false; await held; throw Object.assign(new Error("not read"), { code: "storage" }); } return o.read(p); } }), disk);
      await ws.create(at, { content: enc("before") });
      await m.drain(5000);
      armed = true;
      await ws.write(at, enc("last"));
      if (folder) await ws.rename("/F", "/G"); else await ws.rename(at, to);
      go();
      await m.drain(5000);
      check(text(disk, to) === "last" && !disk.files.has(at) && m.left.size === 0, `a save not read before its ${folder ? "folder" : "file"} was renamed: the last contents on disk under the new name (${text(disk, to)})`);
      m.close();
    }
    {
      // (one missing notebook, two tasks: its waits once, the file after it on disk after them)
      const ws = await launch(), disk = memDisk(), waits = [], [held, go] = gate();
      const e = await ws.create("/two.ipynb", { content: NB("old") });
      let reads = 0;
      const m = new W.DiskMirror(over(ws, { read: async (o, p) => { if (p === "/two.ipynb") { reads++; await held; } return o.read(p); } }), disk, new Map(), {}, async (ms) => { waits.push(ms); await tick(); }).start();
      await ws.create("/block.txt", { content: enc("1") });
      await m.drain(5000);
      const release = disk.hold("/block.txt");
      await ws.write("/block.txt", enc("2"));
      await ws.write("/two.ipynb", NB("new"));
      m.docSaved(e.ref);
      for (let i = 0; i < 500 && reads < 2; i++) await tick(1);
      await ws.forget("/two.ipynb");
      await ws.create("/later.txt", { content: enc("later") });
      const queued = m.pending;
      go();
      release();
      await m.drain(5000);
      check(queued === 4 && waits.join() === "1000,2000,5000" && m.left.size === 1 && text(disk, "/later.txt") === "later", "a missing notebook queued twice: one set of waits " + JSON.stringify([queued, waits]));
      m.close();
    }
    for (const twin of [false, true]) {
      // (a new save has tries of its own: made while the one before it is in its third wait, queued after it, or (`twin`)
      // put in the place of a second save that waited with it)
      const ws = await launch(), disk = memDisk(), waits = [], p = twin ? "/c.ipynb" : "/c.txt", body = (v) => (twin ? NB(v) : enc(v)), [held, go] = gate();
      const e = await ws.create(p, { content: body("c0") });
      let away = Infinity, queued = null, reads = 0;
      const seen = over(ws, { stat: async (o, q) => (q === p && away > 0 ? null : o.stat(q)), read: async (o, q) => { if (q === p) { reads++; await held; if (away > 0) { away--; throw Object.assign(new Error("not here"), { code: "missing" }); } } return o.read(q); } });
      const m = new W.DiskMirror(seen, disk, new Map(), {}, async (ms) => {
        waits.push(ms);
        // (then missed by the first save's last try, and by the new save's own first two)
        if (waits.length === 3) { const n = m.pending; await ws.write(p, body("c2")); await tick(5); away = 2; queued = [n, m.pending]; }
        await tick();
      }).start();
      await ws.write(p, body("c1"));
      if (twin) m.docSaved(e.ref);
      for (let i = 0; i < 500 && reads < (twin ? 2 : 1); i++) await tick(1);
      go();
      await m.drain(5000);
      const now = text(disk, p);
      check((twin ? nbSource(now ?? '{"cells":[]}') : now) === "c2" && m.left.size === 0 && waits.length > 3 && queued.join() === (twin ? "2,2" : "1,2"), `a file missed three times, then saved again${twin ? " in a waiting save's place" : ""}: that save's tries its own, on disk ` + JSON.stringify([waits, queued, [...m.left.keys()]]));
      m.close();
    }
    {
      // (the app's page: its banner's line of a page change refused says what is still not kept, no more and no less)
      const ws = await launch(), files = new Map(), [held, go] = gate(), [held3, go3] = gate();
      sessionStorage.clear();
      let full = false;
      const invoke = async (cmd, args, opts) => {
        if (cmd === "disk_list") return [];
        if (cmd === "disk_stat") return null;
        if (cmd === "disk_write") { const p = decodeURIComponent(opts.headers["Sagebrush-Path"]); if (full) throw new Error("disk full"); files.set(p, dec(args)); return { path: p, dir: false, size: args.length, mtime: 1, sha256: await W.sha256Hex(args) }; }
      };
      const slow = new Map([["/g1.txt", held], ["/g2.txt", held], ["/g3.txt", held3]]);
      const m = await W.diskWorkspace(over(ws, { read: async (o, p) => { await slow.get(p); return o.read(p); } }), invoke, () => {});
      m.sleep = fast;
      const line = (k) => document.querySelector(`#sb-disk-banner [data-kind=${k}]`), said = (k) => line(k)?.textContent ?? "";
      for (const p of ["/g1.txt", "/g2.txt"]) { await ws.create(p, { content: enc("x") }); await ws.forget(p); }
      go();
      await m.drain(5000);
      const editor = async () => { throw new Error("the editor's own failure"); };
      check(!(await W.beforeLeave(m, editor, 5000)) && /\(3\)/.test(said("leave")) && /g1.*g2/.test(said("leave")), "a page change refused for the editor and two files: all three said (" + said("leave").slice(0, 160) + ")");
      await ws.create("/g1.txt", { content: enc("again") });
      await m.drain(5000);
      check(files.get("/g1.txt") === "again" && /\(2\)/.test(said("leave")) && !said("leave").includes("/g1.txt") && said("leave").includes("/g2.txt"), "...one saved after all: that line names the other, not it (" + said("leave").slice(0, 160) + ")");
      line("gone")?.querySelector("button")?.click();
      check(!line("gone") && /\(1\)/.test(said("leave")) && /the editor's own failure/.test(said("leave")) && !said("leave").includes("/g2.txt"), "...the files dismissed: the editor's failure still said (" + said("leave").slice(0, 160) + ")");
      line("leave")?.querySelector("button")?.click();
      await ws.create("/g3.txt", { content: enc("x") });
      await ws.forget("/g3.txt");
      go3();
      await m.drain(5000);
      check(m.left.size === 1 && !line("leave"), "...its own line dismissed: a later file left out doesn't bring it back");
      m.dismissLeft();
      // (a failing disk: refused, then the disk works again)
      full = true;
      await ws.create("/f.txt", { content: enc("f") });
      check(!(await W.beforeLeave(m, undefined, 200)) && /disk full/.test(said("leave")), "a page change while the disk fails: refused (" + said("leave").slice(0, 160) + ")");
      full = false;
      await m.drain(5000);
      check(files.get("/f.txt") === "f" && !line("leave") && !line("error"), "...the disk working again: neither line left (" + (document.getElementById("sb-disk-banner")?.textContent ?? "") + ")");
      check(await W.beforeLeave(m, undefined, 5000), "...and the page change goes through");
      m.close();
      sessionStorage.clear();
    }
  }

  // ---- 4g. a file followed by what happened to it, not by its name: a name used again, a deletion told late, a save made
  // later, each its own
  {
    const over = (ws, verbs) => new Proxy(ws, { get: (o, k) => (verbs[k] ? (...a) => verbs[k](o, ...a) : typeof o[k] === "function" ? o[k].bind(o) : o[k]) });
    const gate = () => { let go; const p = new Promise((r) => (go = r)); return [p, go]; };
    const missing = () => Object.assign(new Error("not here"), { code: "missing" }), until = async (f) => { for (let i = 0; i < 500 && !f(); i++) await tick(1); };
    const all = (disk) => JSON.stringify([...disk.files.keys()].sort().map((p) => [p, p.endsWith(".ipynb") ? nbSource(text(disk, p)) : text(disk, p)]));
    // (/a.txt "ours", changed outside, then `then` done before any of it reaches the disk)
    const outside = async (then, sleep = fast) => {
      const ws = await launch(), disk = memDisk(), told = [], m = new W.DiskMirror(ws, disk, new Map(), { conflict: (p, kept) => told.push([p, kept]) }, sleep).start();
      await ws.create("/a.txt", { content: enc("ours") });
      await ws.create("/block.txt", { content: enc("1") });
      await m.drain(5000);
      await disk.external("/a.txt", "theirs, outside");
      const release = disk.hold("/block.txt");
      await ws.write("/block.txt", enc("1"));
      await then(ws);
      release();
      await m.drain(5000);
      return { ws, disk, told, m };
    };
    {
      const { disk, told, m } = await outside(async (ws) => { await ws.rename("/a.txt", "/b.txt"); await ws.rename("/b.txt", "/c.txt"); await ws.create("/b.txt", { content: enc("new") }); });
      check(all(disk) === JSON.stringify([["/a.txt", "theirs, outside"], ["/b.txt", "new"], ["/block.txt", "1"], ["/c.txt", "ours"]]) && told.join() === "/a.txt,/c.txt", "changed outside, renamed twice, the first new name used again: each file its own contents " + all(disk) + JSON.stringify(told));
      m.close();
    }
    {
      const { disk, told, m } = await outside(async (ws) => { await ws.rename("/a.txt", "/b.txt"); await ws.rename("/b.txt", "/a.txt"); });
      check(all(disk) === JSON.stringify([["/a (from Sagebrush).txt", "ours"], ["/a.txt", "theirs, outside"], ["/block.txt", "1"]]) && JSON.stringify(told) === '[["/a.txt","/a (from Sagebrush).txt"]]', "changed outside, renamed and renamed back: one copy of ours beside theirs, told once by its name " + all(disk) + JSON.stringify(told));
      m.close();
    }
    {
      const { disk, told, m } = await outside(async (ws) => { await ws.rename("/a.txt", "/b.txt"); const t = await ws.remove("/b.txt"); await ws.emptyTrash([t.path]); });
      check(all(disk) === JSON.stringify([["/a.txt", "theirs, outside"], ["/block.txt", "1"]]) && JSON.stringify(told) === '[["/a.txt","/a.txt"]]', "changed outside, renamed, deleted for good: told once, of the file that changed " + all(disk) + JSON.stringify(told));
      m.close();
    }
    {
      const long = "/" + "\u754c".repeat(100) + ".txt";
      const { disk, told, m } = await outside(async (ws) => { await ws.rename("/a.txt", "/b.txt"); await ws.rename("/b.txt", long); });
      const at = [...disk.files.keys()].find((k) => text(disk, k) === "ours");
      check(told.length === 1 && told[0][0] === "/a.txt" && told[0][1] === at && / \(long name\)/.test(at) && disk.files.size === 3, "changed outside, renamed, then to a name too long for the disk: told by the name it has there " + JSON.stringify(told.map((x) => x.map((y) => y.slice(-20)))));
      m.close();
    }
    {
      const waits = [];
      const { ws, disk, m } = await outside(async (ws) => { await ws.rename("/a.txt", "/b.txt"); await ws.rename("/b.txt", "/c.txt"); await ws.forget("/c.txt"); }, async (ms) => { waits.push(ms); await tick(); });
      check([...m.left.keys()].join() === "/c.txt" && waits.join() === "1000,2000,5000" && m.spent.size === 0, "changed outside, renamed twice, then gone: one file left out, by its last name, one set of waits " + JSON.stringify([[...m.left.keys()], waits]));
      await ws.create("/c.txt", { content: enc("again") });
      await m.drain(5000);
      check(m.left.size === 0 && text(disk, "/c.txt") === "again", "...made and saved again: nothing left out any more " + JSON.stringify([...m.left.keys()]));
      m.close();
    }
    {
      // (the folder it is in then can't move: its name is another program's folder on disk)
      const ws = await launch(), disk = memDisk(), told = [], m = mirror(ws, disk, new Map(), { conflict: (p, kept) => told.push([p, kept]) });
      await ws.mkdir("/F");
      await ws.create("/F/a.txt", { content: enc("ours") });
      await m.drain(5000);
      await disk.external("/F/a.txt", "theirs, outside");
      await disk.external("/G/x.txt", "another program's");
      const release = disk.hold("/block.txt");
      await ws.create("/block.txt", { content: enc("1") });
      await ws.rename("/F/a.txt", "/F/b.txt");
      await ws.rename("/F", "/G");
      release();
      await m.drain(5000);
      check(text(disk, "/F/b.txt") === "ours" && told.some((x) => x.join() === "/F/a.txt,/F/b.txt"), "changed outside, renamed, its folder then not moved: told by the name it has " + all(disk) + JSON.stringify(told));
      m.close();
    }
    for (const how of ["Trash", "renamed", "folder"]) {
      // (a new file whose first read fails, moved, and another made at its name before the next read)
      const ws = await launch(), disk = memDisk(), [held, go] = gate(), told = [], p = how === "folder" ? "/F/a.txt" : "/a.txt";
      let first = true;
      if (how === "folder") await ws.mkdir("/F");
      const m = mirror(over(ws, { read: async (o, q) => { if (q === p && first) { first = false; await held; throw Object.assign(new Error("not read"), { code: "storage" }); } return o.read(q); } }), disk, new Map(), { conflict: (a, b) => told.push([a, b]) });
      await ws.create(p, { content: enc("one") });
      let t, to = "/b.txt";
      if (how === "Trash") t = await ws.remove(p);
      else if (how === "folder") { await ws.rename("/F", "/G"); to = "/G/a.txt"; await ws.mkdir("/F"); } else await ws.rename(p, to);
      await ws.create(p, { content: enc("two") });
      if (t) to = (await ws.restore(t.path)).path;
      go();
      await m.drain(5000);
      check(text(disk, to) === "one" && text(disk, p) === "two" && disk.files.size === 2 && told.length === 0, `a file not read before it was moved (${how}) and its name used again: both files' own contents ` + all(disk) + JSON.stringify(told));
      m.close();
    }
    for (const how of ["renamed", "deleted for good"]) {
      // (its read answered only after that: not there any more, and no trouble to tell of)
      const ws = await launch(), disk = memDisk(), waits = [], failed = [], [held, go] = gate();
      const m = new W.DiskMirror(over(ws, { read: async (o, p) => { if (p === "/a.txt") await held; return o.read(p); } }), disk, new Map(), { error: (p, e) => e && failed.push(p) }, async (ms) => { waits.push(ms); await tick(); }).start();
      await ws.create("/a.txt", { content: enc("ours") });
      if (how === "renamed") await ws.rename("/a.txt", "/b.txt"); else { const t = await ws.remove("/a.txt"); await ws.emptyTrash([t.path]); }
      go();
      await m.drain(5000);
      check(all(disk) === (how === "renamed" ? '[["/b.txt","ours"]]' : "[]") && !waits.length && !failed.length && m.left.size === 0, `a file ${how} before it was read: no failure said, nothing waited for ` + JSON.stringify([all(disk), waits, failed]));
      m.close();
    }
    for (const what of ["a quit at once", "an earlier save still being written", "the workspace not answering at first"]) {
      // (a notebook's save that found no path, then the deletion told, as from another page)
      const ws = await launch(), disk = memDisk(), [held, go] = gate();
      let hear, looked = false, bad = 0;
      const e = await ws.create("/n.ipynb", { content: NB("old") });
      const m = mirror(over(ws, {
        pathOf: async (o, ...a) => { await held; const r = await o.pathOf(...a); looked = true; return r; },
        stat: async (o, p) => { if (p === "/n.ipynb" && bad-- > 0) throw new Error("the storage doesn't answer"); return o.stat(p); },
        watch: (o, f) => o.watch((c) => { if (c.ops.some((x) => x.op === "forget")) hear = () => f(c); else f(c); }),
      }), disk);
      let release = () => {};
      if (what.startsWith("an earlier")) { release = disk.hold("/n.ipynb"); await ws.write("/n.ipynb", NB("older")); await tick(20); }
      m.docSaved(e.ref);
      await ws.forget("/n.ipynb");
      go();
      await until(() => looked && hear && (what.startsWith("an earlier") || !m.pending));
      await tick(5);
      if (what.startsWith("the workspace")) bad = 2;
      hear();
      const quit = W.keepAll(m, undefined, 5000);
      release();
      const r = await quit;
      check(r.count === 1 && r.not[0]?.startsWith("/n.ipynb: ") && m.left.size === 1, `a notebook's deletion told after its save, ${what}: unsaved, and said ` + JSON.stringify([r, all(disk)]));
      m.close();
    }
    {
      // (two missing saves, another file's between them; the second one, its tries spent by the first, made a new save)
      const ws = await launch(), disk = memDisk(), [held, go] = gate();
      let away = Infinity, there = false;
      const m = new W.DiskMirror(over(ws, { stat: async (o, p) => (p === "/c.txt" && !there ? null : o.stat(p)), read: async (o, p) => { if (p === "/c.txt") { await held; if (away-- > 0) throw missing(); } return o.read(p); } }), disk, new Map(), {}, async () => { if (away <= 0) there = true; await tick(); }).start();
      await ws.create("/c.txt", { content: enc("one") });
      const release = disk.hold("/block.txt");
      await ws.create("/block.txt", { content: enc("1") });
      await ws.write("/c.txt", enc("one again"));
      go();
      await until(() => m.left.size);
      const queued = m.pending;
      away = 1;
      await ws.write("/c.txt", enc("two"));
      const merged = m.pending;
      release();
      await m.drain(5000);
      check(queued === 2 && merged === 2 && text(disk, "/c.txt") === "two" && m.left.size === 0, "a save in the place of one whose tries were spent: tries of its own, on disk " + JSON.stringify([queued, merged, all(disk), [...m.left.keys()]]));
      m.close();
    }
    {
      // (a missing notebook's write and its save, whose path is looked up only once the tries have begun)
      const ws = await launch(), disk = memDisk(), waits = [], [held, go] = gate(), [slow, read] = gate();
      const e = await ws.create("/two.ipynb", { content: NB("old") });
      let looked = false;
      const m = new W.DiskMirror(over(ws, { pathOf: async (o, ...a) => { await held; const r = await o.pathOf(...a); looked = true; return r; }, read: async (o, p) => { if (p === "/two.ipynb") await slow; return o.read(p); } }), disk, new Map(), {}, async (ms) => { waits.push(ms); go(); await until(() => looked); await tick(5); }).start();
      await ws.write("/two.ipynb", NB("new"));
      m.docSaved(e.ref);
      await ws.forget("/two.ipynb");
      await ws.create("/later.txt", { content: enc("later") });
      read();
      await m.drain(5000);
      check(waits.join() === "1000,2000,5000" && [...m.left.keys()].join() === "/two.ipynb" && text(disk, "/later.txt") === "later", "a missing notebook queued twice, the second's path not known yet: one set of waits " + JSON.stringify([waits, [...m.left.keys()]]));
      m.close();
    }
    {
      // (a notebook's save not read at first, the notebook renamed before it is)
      const ws = await launch(), disk = memDisk(), told = [], [held, go] = gate();
      const e = await ws.create("/a.ipynb", { content: NB("old") });
      let armed = false;
      const m = mirror(over(ws, { read: async (o, p) => { if (armed && p === "/a.ipynb") { armed = false; await held; throw Object.assign(new Error("not read"), { code: "storage" }); } return o.read(p); } }), disk, new Map(), { conflict: (a, b) => told.push([a, b]) });
      m.docSaved(e.ref);
      await m.drain(5000);
      const m2 = nbSource(text(disk, "/a.ipynb"));
      armed = true;
      m.docSaved(e.ref);
      await until(() => !armed);
      await ws.rename("/a.ipynb", "/b.ipynb");
      go();
      await m.drain(5000);
      check(m2 === "old" && all(disk) === '[["/b.ipynb","old"]]' && told.length === 0, "a notebook's save not read before it was renamed: one file, under the new name, no conflict said " + all(disk) + JSON.stringify(told));
      m.close();
    }
    for (const when of ["before", "while it is copied"]) {
      // (such a folder renamed once, a file of it moved out and another made at its name)
      const long = "/" + "\u754c".repeat(100), ws = await launch(), disk = memDisk(), [held, go] = gate();
      let armed = false;
      await ws.mkdir(long);
      await ws.create(long + "/a.txt", { content: enc("A") });
      const m = mirror(over(ws, { read: async (o, p) => { if (armed && p === "/F/a.txt") { armed = false; await held; } return o.read(p); } }), disk), release = disk.hold("/block.txt");
      await ws.create("/block.txt", { content: enc("1") });
      if (when !== "before") armed = true;
      await ws.rename(long, "/F");
      if (when !== "before") { release(); await until(() => !armed); }
      await ws.rename("/F/a.txt", "/a.txt");
      await ws.create("/F/a.txt", { content: enc("B") });
      go();
      release();
      await m.drain(5000);
      check(all(disk) === '[["/F/a.txt","B"],["/a.txt","A"],["/block.txt","1"]]' && [...m.left.keys()].join() === (when === "before" ? "/F" : ""), `a folder never on disk, renamed, a file of it moved out ${when} and another made: each its own contents ` + all(disk) + JSON.stringify([...m.left.keys()]));
      m.close();
    }
    {
      // (a folder whose name the disk can't keep, never on it, renamed twice at once: what is in it left out and said, and
      // never another file's contents: `moved`, a file of it moved out and another made at its name)
      const long = "/" + "\u754c".repeat(100);
      for (const moved of [false, true]) {
        const ws = await launch(), disk = memDisk();
        await ws.mkdir(long);
        await ws.create(long + "/a.txt", { content: enc("A") });
        const m = mirror(ws, disk), release = disk.hold("/block.txt");
        await ws.create("/block.txt", { content: enc("1") });
        await ws.rename(long, "/F");
        await ws.rename("/F", "/G");
        if (moved) { await ws.rename("/G/a.txt", "/a.txt"); await ws.create("/G/a.txt", { content: enc("B") }); }
        release();
        await m.drain(5000);
        check(all(disk) === (moved ? '[["/G/a.txt","B"],["/a.txt","A"],["/block.txt","1"]]' : '[["/block.txt","1"]]') && [...m.left.keys()].join() === "/G", `a folder never on disk, renamed twice at once${moved ? ", its file moved out and another made" : ""}: said, no file with another's contents ` + all(disk) + JSON.stringify([...m.left.keys()]));
        m.close();
      }
    }
    for (const [fail, late] of [[false, false], [true, false], [false, true]]) {
      // (a notebook's path looked up, the answer late (`late`: from after the renames): the notebook renamed and another
      // given its name meanwhile)
      const ws = await launch(), disk = memDisk(), told = [], [held, go] = gate();
      const e = await ws.create("/a.ipynb", { content: NB("old") });
      await ws.create("/c.ipynb", { content: NB("other") });
      let armed = false, bad = 0;
      const m = mirror(over(ws, { pathOf: async (o, ...a) => { const r = await o.pathOf(...a); if (armed) { armed = false; await held; return late ? o.pathOf(...a) : r; } return r; }, read: async (o, p) => { if (bad-- > 0) throw Object.assign(new Error("not read"), { code: "storage" }); return o.read(p); } }), disk, new Map(), { conflict: (a, b) => told.push([a, b]) });
      m.docSaved(e.ref);
      m.docSaved((await ws.stat("/c.ipynb")).ref);
      await m.drain(5000);
      m.close();
      await ws.write("/a.ipynb", NB("last"));
      m.start();
      armed = true;
      m.docSaved(e.ref);
      await until(() => !armed);
      await ws.rename("/a.ipynb", "/b.ipynb");
      await ws.rename("/c.ipynb", "/a.ipynb");
      if (fail) bad = 1;
      go();
      await m.drain(5000);
      check(all(disk) === '[["/a.ipynb","other"],["/b.ipynb","last"]]' && told.length === 0 && m.left.size === 0, `a notebook's path answered late, its name another's by then${fail ? ", the first read failing" : late ? ", the answer its new one" : ""}: each its own contents ` + all(disk) + JSON.stringify(told));
      m.close();
    }
    {
      // (a save merged into a waiting one, its read answered only after the file was renamed and its name used again)
      const ws = await launch(), disk = memDisk(), waits = [], [held, go] = gate();
      let armed = false;
      const m = new W.DiskMirror(over(ws, { read: async (o, p) => { if (armed && p === "/a.txt") { armed = false; await held; } return o.read(p); } }), disk, new Map(), {}, async (ms) => { waits.push(ms); await tick(); }).start(), release = disk.hold("/block.txt");
      await ws.create("/block.txt", { content: enc("1") });
      await ws.create("/a.txt", { content: enc("one") });
      armed = true;
      await ws.write("/a.txt", enc("last"));
      const queued = m.pending;
      await ws.rename("/a.txt", "/b.txt");
      await ws.create("/a.txt", { content: enc("two") });
      go();
      release();
      await m.drain(5000);
      check(queued === 2 && all(disk) === '[["/a.txt","two"],["/b.txt","last"],["/block.txt","1"]]' && !waits.length, "a merged save read late, its file's name used again: each its own contents " + all(disk) + JSON.stringify([queued, waits]));
      m.close();
    }
    for (const how of ["renamed", "its folder renamed", "emptied from Trash"]) {
      // (a notebook's save, its path known, its read answered only after that: no failure said, nothing waited for)
      const ws = await launch(), disk = memDisk(), waits = [], failed = [], [held, go] = gate();
      await ws.mkdir("/F");
      const e = await ws.create("/F/a.ipynb", { content: NB("v") });
      let reads = 0;
      const m = new W.DiskMirror(over(ws, { read: async (o, p) => { if (!reads++) await held; return o.read(p); } }), disk, new Map(), { error: (p, x) => x && failed.push(p) }, async (ms) => { waits.push(ms); await tick(); }).start();
      m.docSaved(e.ref);
      await until(() => reads);
      if (how === "renamed") await ws.rename("/F/a.ipynb", "/F/b.ipynb"); else if (how === "its folder renamed") await ws.rename("/F", "/G"); else { const t = await ws.remove("/F/a.ipynb"); await ws.emptyTrash([t.path]); }
      go();
      await m.drain(5000);
      const at = how === "renamed" ? "/F/b.ipynb" : how === "its folder renamed" ? "/G/a.ipynb" : null;
      check(all(disk) === (at ? JSON.stringify([[at, "v"]]) : "[]") && !waits.length && !failed.length && m.left.size === 0, `a notebook ${how} while its save was read: no failure said, nothing waited for ` + JSON.stringify([all(disk), waits, failed]));
      m.close();
    }
    {
      const { disk, told, m } = await outside(async (ws) => { await ws.write("/a.txt", enc("updated")); await ws.rename("/a.txt", "/b.txt"); await ws.rename("/b.txt", "/a.txt"); });
      check(text(disk, told[0]?.[1]) === "updated" && told.length === 1 && told[0][0] === "/a.txt" && disk.files.size === 3, "changed outside, saved, renamed and renamed back: told once, by the copy's name " + all(disk) + JSON.stringify(told));
      m.close();
    }
    {
      // (a file told of under a copy's name, that name free again, then another file's conflict given it)
      const { ws, disk, told, m } = await outside(async (ws) => { await ws.rename("/a.txt", "/b (from Sagebrush).txt"); });
      await ws.rename("/b (from Sagebrush).txt", "/c.txt");
      await m.drain(5000);
      await disk.external("/b.txt", "theirs too");
      await ws.create("/b.txt", { content: enc("mine") });
      await m.drain(5000);
      check(text(disk, "/b (from Sagebrush).txt") === "mine" && told.length === 2 && told[1].join() === "/b.txt,/b (from Sagebrush).txt", "a conflict's copy at a name told of before: told " + JSON.stringify(told));
      check(m.spent.size === 0 && m.owed.size === 0, "nothing kept of tries or conflicts once all is done");
      m.close();
    }
    {
      // (the same, the first file told of as a conflict's copy itself, then renamed)
      const { ws, disk, told, m } = await outside(async (ws) => { await ws.write("/a.txt", enc("first")); });
      await ws.rename("/a.txt", "/c.txt");
      await m.drain(5000);
      await ws.create("/a.txt", { content: enc("second") });
      await m.drain(5000);
      const copy = "/a.txt,/a (from Sagebrush).txt";
      check(text(disk, "/c.txt") === "first" && text(disk, "/a (from Sagebrush).txt") === "second" && told.map(String).join(";") === copy + ";" + copy, "a second copy at a name a copy had: told as well " + all(disk) + JSON.stringify(told));
      m.close();
    }
    for (const when of ["before", "between", "after", "after a failed lookup, before", "deleted there, between", "no rename, before"]) {
      // (a notebook saved here and in another window, whose changes are read (pull) while the save's path isn't known: its
      // lookup answered late, a file renamed meanwhile, so looked up again; read before that second lookup, while it is
      // held, or behind it)
      const ws = await launch(), disk = memDisk(), told = [], pulls = [], gates = [gate(), gate(), gate()], failed = when.includes("failed"), del = when.includes("deleted");
      const e = await ws.create("/a.ipynb", { content: NB("old") });
      await ws.create("/x.txt", { content: enc("x") });
      await ws.create("/y.txt", { content: enc("y") });
      let looks = -99;
      const m = mirror(over(ws, { pathOf: async (o, ...a) => { const n = looks++; await gates[n]?.[0]; if (failed && n === 1) throw Object.assign(new Error("not read"), { code: "storage" }); return o.pathOf(...a); } }), disk, new Map(), { conflict: (a, b) => told.push([a, b]), pulled: (i, g) => { pulls.push([i, g]); if (when.endsWith("between")) gates[1][1](); } });
      m.docSaved(e.ref);
      for (const p of ["/x.txt", "/y.txt"]) await ws.write(p, await W.fileBytes(ws, p));
      await m.drain(5000);
      if (del) await disk.remove("/a.ipynb", "any"); else await disk.external("/a.ipynb", JSON.stringify(NB("theirs")));
      await disk.external("/y.txt", "theirs");
      m.close();
      await ws.write("/a.ipynb", NB("last"));
      m.start();
      looks = 0;
      m.docSaved(e.ref);
      if (when !== "after") m.pull();
      if (!when.startsWith("no")) await ws.rename("/x.txt", "/z.txt");
      if (!when.endsWith("between")) gates[1][1]();
      gates[2][1]();
      gates[0][1]();
      if (when === "after") { await until(() => looks === 2); m.pull(); m.pull(); }
      await m.drain(5000);
      const x = when.startsWith("no") ? "/x.txt" : "/z.txt", ours = [...disk.files.keys()].filter((p) => p.endsWith(".ipynb") && nbSource(text(disk, p)) === "last");
      check(ours.length === 1 && nbSource(text(disk, "/a.ipynb") ?? '{"cells":[]}') === (del ? "last" : "theirs") && text(disk, x) === "x" && nbSource(dec(await W.fileBytes(ws, "/a.ipynb"))) === "last" && dec(await W.fileBytes(ws, "/y.txt")) === "theirs" && told.length === (del ? 0 : 1) && pulls.length <= 2 && pulls.filter((x) => x[0].join() === "/y.txt").length === 1 && m.pending === 0, `another window's changes read while a save's path isn't known (${when}): the save kept, theirs too, the rest read once ` + all(disk) + JSON.stringify([told, pulls]));
      m.close();
    }
    {
      // (a file saved here while another window's version of it is read)
      const ws = await launch(), disk = memDisk(), told = [], [held, go] = gate();
      await ws.create("/a.txt", { content: enc("old") });
      let reading = false;
      const read = disk.read, m = mirror(ws, disk, new Map(), { conflict: (a, b) => told.push([a, b]) });
      await ws.write("/a.txt", enc("one"));
      await m.drain(5000);
      await disk.external("/a.txt", "theirs");
      disk.read = async (p) => { const b = await read(p); reading = true; await held; return b; };
      m.pull();
      await until(() => reading);
      await ws.write("/a.txt", enc("last"));
      go();
      await m.drain(5000);
      check(all(disk) === '[["/a (from Sagebrush).txt","last"],["/a.txt","theirs"]]' && dec(await W.fileBytes(ws, "/a.txt")) === "last" && told.length === 1, "a file saved while another window's version is read: both kept " + all(disk) + JSON.stringify(told));
      m.close();
    }
    for (const [name, what] of [["a.txt", "saved before"], ["a.txt", "saved after"], ["a.ipynb", "saved before"], ["a.ipynb", "saved before, said after"], ["a.txt", "made before"], ["a.txt", "deleted there, saved before"]]) {
      // (a file saved here in the moment another window's change of it is made in the workspace: right before that
      // change or right after it; `said after`, a notebook page's save, known here only by its docSaved)
      const p = "/" + name, nb = name.endsWith("ipynb"), as = (t) => (nb ? NB(t) : enc(t)), says = async (w) => { if (!(await w.stat(p))) return "nothing"; const t = dec(await W.fileBytes(w, p)); return nb ? nbSource(t) : t; };
      const ws = await launch(), disk = memDisk(), told = [], pulls = [], made = what.startsWith("made"), late = what.endsWith("said after");
      let armed = false, silent = false;
      const save = async (o) => { armed = false; silent = late; if (made) await o.create(p, { content: as("last") }); else await o.write(p, as("last")); silent = false; };
      const race = (verb) => async (o, ...a) => {
        if (!armed || a[0] !== p) return o[verb](...a);
        if (what !== "saved after") await save(o);
        const out = o[verb](...a);
        if (what !== "saved after") return out;
        await out;
        await save(o);
        return out;
      };
      const m = mirror(over(ws, { write: race("write"), create: race("create"), forget: race("forget"), watch: (o, f) => o.watch((c) => { if (!silent) f(c); }) }), disk, new Map(), { conflict: (a, b) => told.push([a, b]), pulled: (...x) => { pulls.push(x); if (late && pulls.length === 1) m.docSaved(e.ref); } });
      const e = made ? null : await ws.create(p, { content: as("old") });
      if (nb) m.docSaved(e.ref);
      await m.drain(5000);
      if (what.startsWith("deleted")) await disk.remove(p, "any"); else await disk.external(p, nb ? JSON.stringify(NB("theirs")) : "theirs");
      await disk.external("/other.txt", "o");
      armed = true;
      m.pull();
      await m.drain(5000);
      const both = !what.startsWith("deleted") && what !== "saved after", copy = "/a (from Sagebrush)" + name.slice(1);
      check(!armed && (await says(ws)) === "last" && all(disk) === JSON.stringify([...(both ? [[copy, "last"]] : []), [p, both ? "theirs" : "last"], ["/other.txt", "o"]]) && told.length === (both ? 1 : 0) && pulls.every((x) => !x[2].length && !x[1].length) && !!(await ws.stat("/other.txt")), `${name} ${what} another window's change of it is made here: the save kept ` + all(disk) + JSON.stringify([told, pulls]));
      m.close();
    }
    // (a notebook page's own save of the notebook at `p`: its record alone, nothing told of it here)
    const pageSave = async (ws, p, f) => { const { entry, content } = await ws.read(p), out = await new W.IdbStore(ws.main, entry.ref).save(f(content)); if (!out?.rev) throw new Error("not saved: " + JSON.stringify(out)); };
    const edited = (src) => (c) => ({ ...c, cells: c.cells.map((x) => ({ ...x, code: src })) }), titled = (name) => (c) => ({ ...c, name });
    for (const from of ["made here", "from the disk", "read again", "read by a later page"]) for (const moved of ["", "renamed", "in a folder renamed", "renamed while open", "titled, then renamed", "renamed twice"]) for (const there of ["changed", "deleted"]) for (const saved of [true, false, ...(["", "renamed while open"].includes(moved) ? ["title, said before", "title, said during"] : [])]) {
      // (a notebook page's save in the workspace right before another window's change of the notebook is read, its word to
      // this page only once all is done; the controls: not saved here, or its title only,
      // that save told right before or in that moment: the other window's change comes in, nothing told.
      // `while open`: its title left to its page, which saves it with the edit; `titled`: the new title saved first, its
      // word on its way too)
      const ws = await launch(), disk = memDisk(), told = [], left = [], p0 = "/D/a.ipynb", folder = moved.startsWith("in a"), p = folder ? "/E/a.ipynb" : moved ? "/D/b.ipynb" : p0;
      const opened = moved === "renamed while open" || moved.startsWith("titled"), title = typeof saved === "string";
      let known = new Map(), armed = false;
      if (from.endsWith("page")) {
        const m0 = mirror(ws, disk);
        await ws.create(p0, { content: NB("old") });
        await m0.drain(5000);
        m0.close();
        await disk.external(p0, JSON.stringify(NB("newer")));
        ({ known } = await W.reconcileDisk(ws, disk, m0.state()));
      } else if (from !== "made here") { await disk.external(p0, JSON.stringify(NB("old"))); ({ known } = await W.importDisk(ws, disk)); }
      const save = async () => { armed = false; await pageSave(ws, p, title ? titled("new") : opened ? (c) => titled("b")(edited("last")(c)) : edited("last")); if (title) m.docSaved(ref); };
      const at = (verb) => async (o, ...a) => { if (armed && a[0] === p) await save(); return o[verb](...a); };
      const m = mirror(over(ws, { write: at("write"), forget: at("forget") }), disk, known, { conflict: (a, b) => told.push([a, b]), gone: (l) => left.push(...l.keys()) });
      if (from === "made here") await ws.create(p0, { content: NB("old") });
      const { ref } = await ws.stat(p0);
      await m.drain(5000);
      if (from === "read again") { await disk.external(p0, JSON.stringify(NB("newer"))); m.pull(); await m.drain(5000); }
      if (moved.startsWith("titled")) await pageSave(ws, p0, titled("b"));
      if (moved === "renamed twice") await ws.rename(p0, "/D/c.ipynb");
      if (moved) await ws.rename(...(folder ? ["/D", "/E"] : [moved.endsWith("twice") ? "/D/c.ipynb" : p0, p]), { retitle: moved !== "renamed while open" });
      await m.drain(5000);
      if (there === "deleted") await disk.remove(p, "any"); else await disk.external(p, JSON.stringify(NB("theirs")));
      armed = !!saved;
      if (saved === "title, said before") await save();
      m.pull();
      await m.drain(5000);
      if (saved === true) m.docSaved(ref);
      await m.drain(5000);
      const here = (await ws.stat(p)) ? nbSource(dec(await W.fileBytes(ws, p))) : "nothing", copy = p.replace(".ipynb", " (from Sagebrush).ipynb"), both = saved === true && there === "changed";
      const want = saved !== true ? (there === "deleted" ? [] : [[p, "theirs"]]) : both ? [[copy, "last"], [p, "theirs"]] : [[p, "last"]];
      check(!armed && here === (saved === true ? "last" : there === "deleted" ? "nothing" : "theirs") && all(disk) === JSON.stringify(want) && told.length === (both ? 1 : 0) && !left.length, `a notebook ${from}${moved && ", " + moved}, ${there} in another window, ${saved === true ? "saved here, said only later: the save kept" : (saved || "not saved here") + ": that comes in"} ` + here + all(disk) + JSON.stringify([told, left]));
      m.close();
    }
    for (const there of ["changed", "deleted"]) for (const what of ["saved", "titled", "titled, bare"]) {
      // (a notebook's save, or its new title's, its word late, right after another window's change came in; then that window's next change.
      // `bare`: a Sage notebook, its file from there without a kernel's name, a cell without an id, two with the same)
      const ws = await launch(), disk = memDisk(), told = [], p = "/a.ipynb";
      let armed = false;
      const m = mirror(over(ws, { write: async (o, ...a) => { const out = await o.write(...a); if (armed) { armed = false; await pageSave(ws, p, what === "saved" ? edited("last") : titled("b")); } return out; } }), disk, new Map(), { conflict: (a, b) => told.push([a, b]) });
      const { ref } = await ws.create(p, { content: what.endsWith("bare") ? { ...NB("old"), metadata: { kernelspec: { name: "sagemath", display_name: "SageMath", language: "sage" } } } : NB("old") });
      await m.drain(5000);
      await disk.external(p, JSON.stringify(what.endsWith("bare") ? { ...NB("theirs"), metadata: {}, cells: [...NB("theirs").cells.map(({ id, ...c }) => c), ...NB("x").cells, ...NB("y").cells] } : NB("theirs")));
      armed = true;
      m.pull();
      await m.drain(5000);
      if (there === "deleted") await disk.remove(p, "any"); else await disk.external(p, JSON.stringify(NB("theirs again")));
      m.pull();
      await m.drain(5000);
      m.docSaved(ref);
      await m.drain(5000);
      const kept = what === "saved", want = kept ? (there === "deleted" ? [[p, "last"]] : [["/a (from Sagebrush).ipynb", "last"], [p, "theirs again"]]) : there === "deleted" ? [] : [[p, "theirs again"]];
      const here = (await ws.stat(p)) ? nbSource(dec(await W.fileBytes(ws, p))) : "nothing";
      check(!armed && here === (kept ? "last" : there === "deleted" ? "nothing" : "theirs again") && all(disk) === JSON.stringify(want) && told.length === (kept && there === "changed" ? 1 : 0), `a notebook ${what} right after another window's change came in, then ${there} there again: ${kept ? "the save kept" : "that comes in"} ` + here + all(disk) + JSON.stringify(told));
      m.close();
    }
    for (const there of ["changed", "deleted"]) for (const fails of [1, 2, "all", "1, saved then"]) {
      if (there === "deleted" && fails === "1, saved then") continue;
      // (another window's change of a notebook saved here, the save's word late, as the workspace can't be read, once or
      // each time: never taken for a notebook without a save; read all the time, the change is left and said)
      const ws = await launch(), disk = memDisk(), told = [], skipped = [], p = "/a.ipynb";
      let reads = NaN;
      const m = mirror(over(ws, { read: async (o, q) => { if (q === p && (++reads === parseInt(fails) || (fails === "all" && reads))) throw Object.assign(new Error("not read"), { code: "storage" }); return o.read(q); } }), disk, new Map(), { conflict: (a, b) => told.push([a, b]), pulled: (i, g, s) => skipped.push(...s) });
      const { ref } = await ws.create(p, { content: NB("old") });
      await m.drain(5000);
      if (there === "deleted") await disk.remove(p, "any"); else await disk.external(p, JSON.stringify(NB("theirs")));
      const late = String(fails).endsWith("then"), read = disk.read;
      if (!late) await pageSave(ws, p, edited("last"));
      else disk.read = async (q) => { disk.read = read; await pageSave(ws, p, edited("last")); return read(q); };
      reads = 0;
      m.pull();
      await m.drain(5000);
      const seen = reads;
      reads = NaN;
      m.docSaved(ref);
      await m.drain(5000);
      const want = there === "deleted" ? [[p, "last"]] : [["/a (from Sagebrush).ipynb", "last"], [p, "theirs"]];
      check(seen >= (fails === 1 ? 2 : 1) && (await W.fileBytes(ws, p).then((b) => nbSource(dec(b)), () => "")) === "last" && all(disk) === JSON.stringify(want) && told.length === want.length - 1 && skipped.length === (fails === "all" ? 1 : 0), `a notebook saved here, ${there} in another window, the workspace not read (${fails}): the save kept ` + all(disk) + JSON.stringify([told, skipped, seen]));
      m.close();
    }
    {
      // (a notebook with a conflict's copy, saved as it once was in the file itself: the copy has that)
      const ws = await launch(), disk = memDisk(), m = mirror(ws, disk), p = "/a.ipynb", { ref } = await ws.create(p, { content: NB("old") });
      await m.drain(5000);
      await disk.external(p, JSON.stringify(NB("theirs")));
      for (const t of ["last", "old"]) { await pageSave(ws, p, edited(t)); m.docSaved(ref); await m.drain(5000); }
      check(all(disk) === '[["/a (from Sagebrush).ipynb","old"],["/a.ipynb","theirs"]]', "a notebook with a conflict's copy, saved as it was before: in the copy " + all(disk));
      m.close();
    }
    for (const ext of [".txt", ".ipynb"]) {
      // (a conflict's copy never takes the name of a file the workspace still has, gone from the disk only: deleted here
      // later, that would take the copy with it)
      const ws = await launch(), disk = memDisk(), m = mirror(ws, disk), as = (t) => (ext === ".txt" ? enc(t) : NB(t)), b = "/b" + ext, other = "/b (from Sagebrush)" + ext;
      const e = await ws.create(b, { content: as("old") });
      await ws.create(other, { content: as("other") });
      await m.drain(5000);
      await disk.remove(other, "any");
      await disk.external(b, ext === ".txt" ? "theirs" : JSON.stringify(NB("theirs")));
      await ws.write(b, as("last"));
      if (ext !== ".txt") m.docSaved(e.ref);
      await m.drain(5000);
      const t = await ws.remove(other);
      await ws.emptyTrash([t.path]);
      await m.drain(5000);
      check(all(disk) === JSON.stringify([["/b (from Sagebrush 2)" + ext, "last"], [b, "theirs"]]), `a conflict's copy (${ext}) beside a file gone from the disk only, that one then deleted here: the copy stays ` + all(disk));
      m.close();
    }
    for (const name of ["\u754c".repeat(78) + ".ipynb", "\u754c".repeat(83) + ".txt", "a." + "\u754c".repeat(83)]) {
      // (a name that has no room for "(from Sagebrush)")
      const ws = await launch(), disk = memDisk(), told = [], left = [], m = mirror(ws, disk, new Map(), { conflict: (a, b) => told.push([a, b]), skipped: (...x) => left.push(x) }), p = "/" + name, nb = name.endsWith("ipynb"), as = (t) => (nb ? NB(t) : enc(t));
      const e = await ws.create(p, { content: as("old") });
      await m.drain(5000);
      await disk.external(p, nb ? JSON.stringify(NB("theirs")) : "theirs");
      await ws.write(p, as("last"));
      if (nb) m.docSaved(e.ref);
      await m.drain(5000);
      const is = Object.fromEntries(JSON.parse(all(disk))), copy = told[0]?.[1];
      check(told.length === 1 && !left.length && Object.keys(is).length === 2 && is[p] === "theirs" && is[copy] === "last" && copy.includes(" (from Sagebrush)") && (!nb || copy.endsWith(".ipynb")), `a conflict's copy of a file with a name of ${enc(name).length} bytes: written, its name cut to fit (${copy && enc(copy).length - 1} bytes) ` + JSON.stringify(left));
      m.close();
    }
    {
      // (another window's deletion read while a notebook's save hasn't found its path: refused then, done at the next read)
      const ws = await launch(), disk = memDisk(), [held, go] = gate(), pulls = [];
      let armed = false, slow = false;
      const m = mirror(over(ws, {
        pathOf: async (o, ...a) => { if (slow) await held; return o.pathOf(...a); },
        forget: async (o, ...a) => { if (armed) { armed = false; slow = true; await o.write("/b.ipynb", NB("last")); m.docSaved(b.ref); } const out = await o.forget(...a); if (slow) { slow = false; go(); } return out; },
      }), disk, new Map(), { pulled: (...x) => pulls.push(x) });
      await ws.create("/a.txt", { content: enc("a") });
      const b = await ws.create("/b.ipynb", { content: NB("old") });
      await m.drain(5000);
      await disk.remove("/a.txt", "any");
      armed = true;
      m.pull();
      await m.drain(5000);
      m.pull();
      await m.drain(5000);
      check(!armed && !(await ws.stat("/a.txt")) && all(disk) === '[["/b.ipynb","last"]]', "another window's deletion, refused while a notebook's save hasn't found its path: done at the next read " + all(disk) + JSON.stringify(pulls));
      m.close();
    }
    for (const what of ["saved", "renamed"]) {
      // (a file whose disk name is read as it is, deleted in another window; here saved, or renamed, right before that is done)
      const name = what === "saved" ? "/x%20y.txt" : "/a.txt", ws = await launch(), disk = memDisk(), told = [];
      await disk.external(name, "old");
      const { known, alias, ...r } = await W.importDisk(ws, disk), p = (await ws.list("/")).find((e) => e.kind === "file").path;
      let armed = true;
      const m = new W.DiskMirror(over(ws, { forget: async (o, ...a) => { if (armed) { armed = false; if (what === "saved") await o.write(p, enc("last")); else await o.rename(p, "/moved.txt"); } return o.forget(...a); } }), disk, known, { conflict: (a, b) => told.push([a, b]) }, fast, [], alias).start();
      await disk.remove(name, "any");
      m.pull();
      await m.drain(5000);
      const done = what === "saved" ? all(disk) === JSON.stringify([[name, "last"]]) && !told.length : all(disk) === '[["/moved.txt","old"]]' && told.length === 1;
      check(!armed && done, `${name} deleted in another window, ${what} here right before that is done: ${what === "saved" ? "made again at its own name" : "kept at its new name, and told"} ` + p + all(disk) + JSON.stringify(told));
      m.close();
    }
    for (const what of ["deleted", "renamed", "changed"]) {
      // (a conflict's copy itself deleted, renamed or changed by another program, then the file saved here again)
      const ws = await launch(), disk = memDisk(), told = [], copy = "/a (from Sagebrush).txt", m = mirror(ws, disk, new Map(), { conflict: (a, b) => told.push([a, b]) });
      await ws.create("/a.txt", { content: enc("old") });
      await m.drain(5000);
      await disk.external("/a.txt", "theirs");
      await ws.write("/a.txt", enc("ours"));
      await m.drain(5000);
      if (what === "deleted") await disk.remove(copy, "any"); else if (what === "renamed") await disk.rename(copy, "/mine.txt", "any"); else await disk.external(copy, "theirs too");
      await ws.write("/a.txt", enc("ours again"));
      await ws.create("/b.txt", { content: enc("b") });
      const done = await m.drain(3000);
      const want = [...(what === "changed" ? [["/a (from Sagebrush 2).txt", "ours again"], [copy, "theirs too"]] : [[copy, "ours again"]]), ["/a.txt", "theirs"], ["/b.txt", "b"], ...(what === "renamed" ? [["/mine.txt", "ours"]] : [])];
      check(done && all(disk) === JSON.stringify(want) && told.length === (what === "changed" ? 2 : 1), `a conflict's copy ${what} by another program, then the file saved: on disk, and what comes after it too ` + all(disk) + JSON.stringify(told));
      m.close();
    }
    {
      // (a name for a copy this page knew a file at, gone from the disk since: a new file there)
      const ws = await launch(), disk = memDisk(), copy = "/a (from Sagebrush).txt", m = mirror(ws, disk);
      await ws.create("/a.txt", { content: enc("old") });
      await ws.create(copy, { content: enc("a file of that name") });
      await m.drain(5000);
      await disk.remove(copy, "any");
      await disk.external("/a.txt", "theirs");
      await ws.write("/a.txt", enc("ours"));
      await ws.create("/b.txt", { content: enc("b") });
      const done = await m.drain(3000);
      check(done && all(disk) === JSON.stringify([["/a (from Sagebrush 2).txt", "ours"], ["/a.txt", "theirs"], ["/b.txt", "b"]]), "a copy, its name one this page knew another file at, gone since: written beside that name " + all(disk));
      m.close();
    }
    {
      // (a change that can't ever be made here, a file where another window has a folder: said, not tried without end)
      const ws = await launch(), disk = memDisk(), pulls = [];
      await ws.create("/d", { content: enc("a file") });
      const m = mirror(ws, disk, new Map(), { pulled: (...x) => pulls.push(x) });
      await disk.external("/d/x.txt", "x");
      m.pull();
      const done = await m.drain(5000);
      check(done && pulls.length <= 5 && pulls.at(-1)[2][0]?.[0] === "/d/x.txt", "a file of another window's that can't be made here: said, the disk read a few times at most " + JSON.stringify(pulls));
      m.close();
    }
    {
      // (a conflict's copy in a folder then renamed: this window's version stays here, its writes go to the copy, told once)
      const ws = await launch(), disk = memDisk(), told = [], m = mirror(ws, disk, new Map(), { conflict: (a, b) => told.push([a, b]) });
      await ws.create("/F/a.txt", { content: enc("old") });
      await m.drain(5000);
      await disk.external("/F/a.txt", "theirs");
      await ws.write("/F/a.txt", enc("ours"));
      await m.drain(5000);
      await ws.rename("/F", "/G");
      await m.drain(5000);
      await disk.external("/G/a.txt", "theirs again");
      m.pull();
      await m.drain(5000);
      const here = dec(await W.fileBytes(ws, "/G/a.txt"));
      await ws.write("/G/a.txt", enc("ours again"));
      await m.drain(5000);
      check(here === "ours" && all(disk) === '[["/G/a (from Sagebrush).txt","ours again"],["/G/a.txt","theirs again"]]' && told.length === 1 && !(await ws.stat("/G/a (from Sagebrush).txt")), "a conflict's copy in a folder renamed: still the copy, this window's version kept here " + here + all(disk) + JSON.stringify(told));
      m.close();
    }
    {
      // (a file left out by the name its folder's rename gives it, which another file only has for a while: that one's
      // save doesn't clear the line)
      const ws = await launch(), disk = memDisk(), release = disk.hold("/block.txt");
      const m = mirror(over(ws, { read: async (o, p) => { if (p === "/D/x.txt") throw missing(); return o.read(p); } }), disk);
      await ws.create("/block.txt", { content: enc("1") });
      await ws.create("/D/x.txt", { content: enc("lost") });
      await ws.create("/E/x.txt", { content: enc("other") });
      await ws.rename("/E", "/H");
      await ws.rename("/D", "/E");
      await ws.forget("/E/x.txt");
      release();
      await m.drain(5000);
      check([...m.left.keys()].join() === "/E/x.txt" && text(disk, "/H/x.txt") === "other", "a file left out by a name another one had: its line stays " + all(disk) + JSON.stringify([...m.left.keys()]));
      m.close();
    }
    {
      // (a file saved here, the save in the workspace but its word to this page only on its way when a refresh looks at it)
      const ws = await launch(), disk = memDisk(), told = [], late = [];
      await ws.create("/a.txt", { content: enc("old") });
      let armed = false, hear;
      const word = () => { armed = false; for (const c of late.splice(0)) hear(c); };
      const m = mirror(over(ws, {
        watch: (o, f) => { hear = f; return o.watch((c) => (armed ? late.push(c) : f(c))); },
        read: async (o, p) => { if (armed && p === "/a.txt" && !late.length) await o.write(p, enc("last")); return o.read(p); },
        write: async (o, p, c, opts) => (armed && opts ? o.write(p, c, { ...opts, admit: (x) => { word(); opts.admit?.(x); } }) : o.write(p, c, opts)),
      }), disk, new Map(), { conflict: (a, b) => told.push([a, b]) });
      await ws.write("/a.txt", enc("one"));
      await m.drain(5000);
      await disk.external("/a.txt", "theirs");
      armed = true;
      m.pull();
      await m.drain(5000);
      check(all(disk) === '[["/a (from Sagebrush).txt","last"],["/a.txt","theirs"]]' && dec(await W.fileBytes(ws, "/a.txt")) === "last" && told.length === 1, "a file saved here, its word on its way as a refresh looks: both kept " + all(disk) + JSON.stringify(told));
      m.close();
    }
    {
      // (a file moved out of a folder never on disk: no other program changed anything)
      const long = "/" + "\u754c".repeat(100), ws = await launch(), disk = memDisk(), told = [];
      await ws.mkdir(long);
      await ws.create(long + "/a.txt", { content: enc("A") });
      const m = mirror(ws, disk, new Map(), { conflict: (a, b) => told.push([a, b]) }), release = disk.hold("/block.txt");
      await ws.create("/block.txt", { content: enc("1") });
      await ws.rename(long, "/G");
      await ws.rename("/G/a.txt", "/a.txt");
      release();
      await m.drain(5000);
      check(text(disk, "/a.txt") === "A" && !told.length, "a file moved out of a folder never on disk: no conflict told " + all(disk) + JSON.stringify(told));
      m.close();
    }
    {
      // (the app's page: a page change refused with two writes waiting, one of them then left out: still two, then one)
      const ws = await launch(), [held, go] = gate(), [full, free] = gate();
      sessionStorage.clear();
      const invoke = async (cmd, args, opts) => {
        if (cmd === "disk_list") return [];
        if (cmd === "disk_stat") return null;
        if (cmd === "disk_write") { const p = decodeURIComponent(opts.headers["Sagebrush-Path"]); await full; return { path: p, dir: false, size: args.length, mtime: 1, sha256: await W.sha256Hex(args) }; }
      };
      const m = await W.diskWorkspace(over(ws, { read: async (o, p) => { if (p === "/g.txt") await held; return o.read(p); } }), invoke, () => {});
      m.sleep = fast;
      const said = () => document.querySelector("#sb-disk-banner [data-kind=leave]")?.textContent ?? "";
      await ws.create("/g.txt", { content: enc("x") });
      await ws.forget("/g.txt");
      await ws.create("/h.txt", { content: enc("h") });
      const stay = await W.beforeLeave(m, undefined, 100), one = said();
      go();
      await until(() => m.left.size);
      await tick(5);
      const two = said(), { count } = await W.keepAll(m, undefined, 50);
      free();
      await m.drain(5000);
      check(!stay && /\(2\)/.test(one) && count === 2 && /\(2\)/.test(two) && /1 change to files/.test(two) && /\(1\)/.test(said()) && !/to files/.test(said()), "a page change refused with two writes waiting, one then left out, the other then saved: 2, 2, 1 " + JSON.stringify([one, two, said()].map((x) => x.slice(0, 110))));
      m.dismissLeft();
      m.close();
      sessionStorage.clear();
    }
  }

  // ---- 5. order: a write still waiting (an IPC call in flight), then a create and a rename: the file is there
  {
    for (const rename of [true, false]) {
      const disk = memDisk(), ws = await launch(), m = mirror(ws, disk);
      await ws.create("/block.txt", { content: enc("first") });
      const release = disk.hold("/block.txt");
      await tick(10);
      await ws.create("/new.txt", { content: enc("valuable") });
      if (rename) await ws.rename("/new.txt", "/renamed.txt");
      release();
      await m.drain(5000);
      const at = rename ? "/renamed.txt" : "/new.txt";
      check(text(disk, at) === "valuable" && (!rename || !disk.files.has("/new.txt")), `a create ${rename ? "and a rename" : "(the control: no rename)"} behind a write in flight: ${at} on disk, as made`);
      m.close();
    }
  }

  // ---- 6. a burst: many saves of one file while the disk is slow: written once or a few times, the last contents
  {
    const disk = memDisk(), ws = await launch(), m = mirror(ws, disk);
    await ws.create("/x.txt", { content: enc("v0") });
    await m.drain(5000);
    const release = disk.hold("/x.txt");
    for (let i = 1; i <= 25; i++) await ws.write("/x.txt", enc("v" + i));
    await tick(10);
    const waiting = m.pending;
    release();
    check(await m.drain(5000), "the burst: all on disk");
    const w = disk.writes.get("/x.txt");
    check(text(disk, "/x.txt") === "v25" && w <= 4, `25 saves while the disk was slow: written ${w} times, the last contents (${waiting} waiting at most)`);
    // (and with failures: tried again, in order, the last contents)
    let errors = [];
    m.on.error = (p, e) => errors.push([p, e === null ? null : String(e.message ?? e)]);
    disk.failing("/x.txt", 2);
    for (let i = 26; i <= 40; i++) await ws.write("/x.txt", enc("v" + i));
    await ws.rename("/x.txt", "/y.txt");
    check(await m.drain(10000), "a burst with failures: all on disk in the end");
    check(text(disk, "/y.txt") === "v40" && !disk.files.has("/x.txt"), "the failed write tried again, before the rename after it: /y.txt has the last contents");
    check(errors.length >= 2 && errors[0][0] === "/x.txt" && /disk full/.test(errors[0][1]) && errors.at(-1)[1] === null, "the failure said, by its file, then said over: " + JSON.stringify(errors.slice(0, 3)));
    m.close();
  }

  // ---- 7. a failure that lasts: drain says no (a quit then asks); the failure on the banner, by its file
  {
    const disk = memDisk(), ws = await launch();
    const banner = W.diskBanner();
    const m = mirror(ws, disk, new Map(), { error: (p, e) => banner.set("error", e === null ? null : `Couldn't save ${p} to disk: ${e.message}`) });
    disk.failing("/p.txt", -1);
    await ws.create("/p.txt", { content: enc("kept?") });
    check(!(await m.drain(300)) && m.pending === 1 && m.failing?.[0] === "/p.txt", "a write that keeps failing: still waiting, not taken for done");
    check(/Couldn't save \/p\.txt to disk: disk full/.test(document.getElementById("sb-disk-banner")?.textContent ?? ""), "the banner names the file and why");
    disk.failing("/p.txt", 0);
    check(await m.drain(5000) && text(disk, "/p.txt") === "kept?" && !document.getElementById("sb-disk-banner").textContent, "the disk back: written, the banner gone");
    m.close();
  }

  // ---- 8. a quit: waits for the disk; the editor's save first; a lasting failure asks; the controls
  const quit = async (opts) => {
    const calls = [], listeners = new Map();
    W.drainOnQuit({ mirror: () => opts.m, invoke: async (c) => { calls.push(c); }, listen: (ev, f) => listeners.set(ev, f), freeze: () => calls.push("freeze"), flushEditor: opts.flushEditor, timeoutMs: opts.timeoutMs ?? 5000 });
    const done = listeners.get("sb-quit")();
    return { calls, done };
  };
  {
    const disk = memDisk(), ws = await launch(), m = mirror(ws, disk);
    await ws.create("/q.txt", { content: enc("one") });
    await m.drain(5000);
    const release = disk.hold("/q.txt");
    await ws.write("/q.txt", enc("two"));
    const { calls, done } = await quit({ m });
    await tick(50);
    check(calls.includes("app_quit_hold") && calls.includes("freeze") && !calls.includes("app_quit_now"), "a quit with a write in flight: held, edits stopped, not quit yet");
    release();
    await done;
    check(calls.at(-1) === "app_quit_now" && text(disk, "/q.txt") === "two", "...then quit, once it was on disk");
    document.getElementById("sb-quitting")?.remove();
    m.close();
  }
  {
    // (closing one window, #1541: "sb-close" names it; another window's close changes nothing here; this one's drains,
    // then says it is done, as a quit does)
    const disk = memDisk(), ws = await launch(), m = mirror(ws, disk);
    await ws.create("/c.txt", { content: enc("one") });
    await m.drain(5000);
    const calls = [], listeners = new Map();
    W.drainOnQuit({ mirror: () => m, invoke: async (c) => { calls.push(c); }, listen: (ev, f) => listeners.set(ev, f), freeze: () => calls.push("freeze"), timeoutMs: 5000, label: "doc-1" });
    const other = listeners.get("sb-close")({ payload: { label: "doc-2" } });
    await tick(20);
    check(other === undefined && calls.length === 0, "another window's close: nothing here (" + calls.join() + ")");
    const release = disk.hold("/c.txt");
    await ws.write("/c.txt", enc("two"));
    const done = listeners.get("sb-close")({ payload: { label: "doc-1" } });
    await tick(50);
    check(calls.includes("app_quit_hold") && calls.includes("freeze") && !calls.includes("app_quit_now"), "this window's close with a write in flight: held, edits stopped, not gone yet");
    release();
    await done;
    check(calls.at(-1) === "app_quit_now" && text(disk, "/c.txt") === "two", "...then done, once it was on disk");
    document.getElementById("sb-quitting")?.remove();
    m.close();
  }
  {
    // (the control: quit at once, without draining: the change isn't on disk)
    const disk = memDisk(), ws = await launch(), m = mirror(ws, disk);
    await ws.create("/q.txt", { content: enc("one") });
    await m.drain(5000);
    const release = disk.hold("/q.txt");
    await ws.write("/q.txt", enc("two"));
    m.close();
    check(text(disk, "/q.txt") === "one", "the control: a quit without the drain loses the change in flight");
    release();
  }
  for (const flush of [true, false]) {
    // (a notebook's save the editor hasn't made yet: made by the quit's flush, then on disk; the control: not flushed)
    const disk = memDisk(), ws = await launch(), m = mirror(ws, disk);
    await ws.create("/nb.ipynb", { content: NB("a = 1") });
    await m.drain(5000);
    const e = await ws.stat("/nb.ipynb");
    const pendingSave = async () => { await ws.write("/nb.ipynb", NB("a = 2")); m.docSaved(e.ref); };
    const { calls, done } = await quit({ m, flushEditor: flush ? pendingSave : undefined });
    await done;
    check(calls.at(-1) === "app_quit_now" && (flush ? nbSource(text(disk, "/nb.ipynb")) === "a = 2" : nbSource(text(disk, "/nb.ipynb")) === "a = 1"), flush ? "a quit with the notebook's save pending: the save made first, then on disk, then quit" : "the control: without the editor's flush, the pending save isn't on disk at the quit");
    document.getElementById("sb-quitting")?.remove();
    m.close();
  }
  {
    // (a failure that lasts: the person chooses; nothing quits by itself)
    const disk = memDisk(), ws = await launch(), m = mirror(ws, disk);
    disk.failing("/z.txt", -1);
    await ws.create("/z.txt", { content: enc("z") });
    const { calls, done } = await quit({ m, timeoutMs: 200 });
    await tick(400);
    const buttons = [...document.querySelectorAll("#sb-quitting button")].map((b) => b.textContent);
    check(!calls.includes("app_quit_now") && buttons.includes("Wait") && buttons.some((t) => /^Quit and lose 1 unsaved item$/.test(t)), "a quit with a write that keeps failing: not quit, the person asked: " + JSON.stringify(buttons));
    [...document.querySelectorAll("#sb-quitting button")].find((b) => b.textContent.startsWith("Quit and lose")).click();
    await done;
    check(calls.at(-1) === "app_quit_now", "...and quit only when they choose to");
    document.getElementById("sb-quitting")?.remove();
    m.close();
  }

  // ---- 8b. a quit's whole sequence under its deadline: the editor's save or the settings held, or failing: the person
  // asks, each counted; a page left the same way stays
  for (const [what, editor, settings, grants] of [
    ["the editor's save held", () => new Promise(() => {}), null],
    ["the editor's save failing", () => Promise.reject(new Error("the notebook's store refused it")), null],
    ["the settings held", null, () => new Promise(() => {})],
    ["the settings failing", null, () => Promise.reject(new Error("settings disk full"))],
    // (the file permissions, grants.json: grants-file.ts keepGrants's flush, held unfinished or failing)
    ["the file permissions held", null, null, () => new Promise(() => {})],
    ["the file permissions failing", null, null, () => Promise.reject(new Error("grants.json: disk full"))],
  ]) {
    const disk = memDisk(), ws = await launch(), m = mirror(ws, disk);
    const was = window.__sbSettingsFlush, wasGrants = window.__sbGrantsFlush;
    window.__sbSettingsFlush = settings ?? (async () => {});
    window.__sbGrantsFlush = grants ?? (async () => {});
    const { calls, done } = await quit({ m, flushEditor: editor ?? undefined, timeoutMs: 200 });
    await tick(500);
    const box = document.querySelector("#sb-quitting")?.textContent ?? "";
    const buttons = [...document.querySelectorAll("#sb-quitting button")].map((b) => b.textContent);
    check(!calls.includes("app_quit_now") && /Not saved yet \(1\)/.test(box) && buttons.includes("Quit and lose 1 unsaved item"), `a quit with ${what}: within the deadline, the person asked, 1 unsaved item named (${box.slice(0, 120)})`);
    [...document.querySelectorAll("#sb-quitting button")].find((b) => b.textContent.startsWith("Quit and lose"))?.click();
    await done;
    document.getElementById("sb-quitting")?.remove();
    const left = await W.beforeLeave(m, editor ?? undefined, 200);
    check(!left && /Not saved yet/.test(document.getElementById("sb-disk-banner")?.textContent ?? ""), `leaving the page with ${what}: refused, said on the banner`);
    if (grants) check(/the file permissions: /.test(box), `...the quit names the file permissions: ${box.slice(0, 160)}`);
    W.diskBanner().set("leave", null);
    window.__sbSettingsFlush = was;
    window.__sbGrantsFlush = wasGrants;
    m.close();
  }

  // ---- 8b2. N counts every unsaved item: 20 changes waiting and the editor's save failing: 21
  {
    const disk = memDisk(), ws = await launch(), m = mirror(ws, disk);
    disk.failing("/f0.txt", -1);
    for (let i = 0; i < 20; i++) await ws.create(`/f${i}.txt`, { content: enc("x" + i) });
    const { calls, done } = await quit({ m, flushEditor: () => Promise.reject(new Error("refused")), timeoutMs: 200 });
    await tick(500);
    const box = document.querySelector("#sb-quitting")?.textContent ?? "";
    const buttons = [...document.querySelectorAll("#sb-quitting button")].map((b) => b.textContent);
    check(/Not saved yet \(21\)/.test(box) && buttons.includes("Quit and lose 21 unsaved items"), `20 changes waiting and the editor's save failing: 21 unsaved items said (${box.slice(0, 90)}; ${JSON.stringify(buttons)})`);
    [...document.querySelectorAll("#sb-quitting button")].find((b) => b.textContent.startsWith("Quit and lose"))?.click();
    await done;
    document.getElementById("sb-quitting")?.remove();
    m.close();
  }

  // ---- 8c. a capture that fails: not taken for done; said, tried again, then written
  {
    const disk = memDisk(), ws = await launch();
    let errors = [];
    const m = mirror(ws, disk, new Map(), { error: (p, e) => errors.push([p, e === null ? null : String(e.message ?? e)]) });
    const read = ws.read.bind(ws);
    let refuse = true;
    ws.read = (p, ...a) => (refuse && p === "/capture.txt" ? Promise.reject(new Error("the store refused the read")) : read(p, ...a));
    await ws.create("/capture.txt", { content: enc("valuable") });
    check(!(await m.drain(300)) && m.pending === 1 && errors.some(([p, e]) => p === "/capture.txt" && /refused the read/.test(e)), "a file whose contents can't be read: still waiting, its failure said: " + JSON.stringify(errors.slice(0, 2)));
    refuse = false;
    check((await m.drain(5000)) && text(disk, "/capture.txt") === "valuable", "...then read again and written");
    ws.read = read;
    m.close();
  }

  // ---- 8c2. a disk write that fails once, then the file renamed: the contents read are kept, written where it went
  for (const rename of [true, false]) {
    const disk = memDisk(), ws = await launch(), m = mirror(ws, disk);
    await ws.create("/retry.txt", { content: enc("original") });
    await m.drain(5000);
    disk.failing("/retry.txt", 1);
    await ws.write("/retry.txt", enc("valuable latest"));
    for (let i = 0; i < 100 && !m.failing; i++) await tick(5);
    if (rename) await ws.rename("/retry.txt", "/moved.txt");
    await m.drain(5000);
    const at = rename ? "/moved.txt" : "/retry.txt";
    check(text(disk, at) === "valuable latest" && (!rename || !disk.files.has("/retry.txt")), `a write failing once, then ${rename ? "a rename" : "(the control) no rename"}: ${at} has the latest contents (${JSON.stringify(text(disk, at))})`);
    m.close();
  }

  // ---- 8d. drains that time out again and again while a write keeps failing: nothing kept per wait
  {
    const disk = memDisk(), ws = await launch(), m = mirror(ws, disk);
    disk.failing("/r.txt", -1);
    await ws.create("/r.txt", { content: enc("r") });
    for (let i = 0; i < 20; i++) await m.drain(5);
    check(m.waiting === 0, `20 drains timing out: none left waiting (${m.waiting})`);
    disk.failing("/r.txt", 0);
    check(await m.drain(5000) && m.waiting === 0 && text(disk, "/r.txt") === "r", "the disk back: drained");
    m.close();
  }

  // ---- 8e. a conflict's copy doesn't outlive its file: removed or moved, a file made again at that path is itself
  for (const how of ["removed", "moved (onto a taken name)"]) {
    const disk = memDisk(), ws = await launch(), m = mirror(ws, disk);
    await ws.create("/a.txt", { content: enc("one") });
    await m.drain(5000);
    await disk.external("/a.txt", "changed outside");
    await ws.write("/a.txt", enc("two"));
    await m.drain(5000);
    if (how === "removed") { const t = await ws.remove("/a.txt"); await ws.emptyTrash([t.path]); }
    else { await disk.external("/b.txt", "taken"); await ws.rename("/a.txt", "/b.txt").catch(async () => { await ws.rename("/a.txt", "/c.txt"); }); }
    await m.drain(5000);
    const before = disk.writes.get("/a (from Sagebrush).txt") ?? 0;
    disk.files.delete("/a.txt");
    await ws.create("/a.txt", { content: enc("new") });
    await m.drain(5000);
    check(text(disk, "/a.txt") === "new" && (disk.writes.get("/a (from Sagebrush).txt") ?? 0) === before, `a conflict, the file ${how}, then a new /a.txt: written as /a.txt, not to the old copy`);
    m.close();
  }

  // ---- 8g. a later page of the launch (the notebook, then a board, then back): what the launch knows is kept, not
  // rebuilt from the disk; a file changed outside meanwhile is brought in (the disk wins), never blessed and written over
  for (const edited of [true, false]) {
    const disk = memDisk(), ws = await launch();
    await disk.external("/reload.txt", "original");
    const r = await W.importDisk(ws, disk);
    const m1 = mirror(ws, disk, r.known);
    await m1.drain(5000);
    const kept = m1.state();
    m1.close();
    if (edited) await disk.external("/reload.txt", "valuable external edit");
    const back = await W.reconcileDisk(ws, disk, kept);
    const m2 = mirror(ws, disk, back.known);
    const seen = dec((await ws.read("/reload.txt")).content);
    await ws.write("/reload.txt", enc("Sagebrush content"));
    await m2.drain(5000);
    const versions = edited ? await ws.versions?.("/reload.txt").catch(() => null) : null;
    if (edited) check(seen === "valuable external edit" && back.imported.includes("/reload.txt") && text(disk, "/reload.txt") === "Sagebrush content", `an edit outside between two pages of a launch: brought in on the next page (${JSON.stringify(seen)}), then written over only by a later save made on it${versions ? ` (${versions.length} versions kept)` : ""}`);
    else check(seen === "original" && back.imported.length === 0 && text(disk, "/reload.txt") === "Sagebrush content", "the control: unchanged outside, nothing brought in, the save written");
    // (and an edit outside after that page's start: kept, Sagebrush's version beside it)
    await disk.external("/reload.txt", "edited again outside");
    await ws.write("/reload.txt", enc("Sagebrush again"));
    await m2.drain(5000);
    check(text(disk, "/reload.txt") === "edited again outside" && text(disk, "/reload (from Sagebrush).txt") === "Sagebrush again", `${edited ? "" : "(control) "}an edit outside during the page: kept, Sagebrush's beside it`);
    m2.close();
  }

  // ---- 8h. what the launch knows, kept for its next page: one write at a time, of the latest (a stalled store keeps
  // no queue of snapshots), only when it changed, and waited for (a failure said) before a page is left
  {
    const disk = memDisk(), ws = await launch();
    for (let i = 0; i < 1000; i++) await disk.external(`/k/f${i}.txt`, "k" + i);
    const r = await W.importDisk(ws, disk);
    let release, writes = 0, snapshots = [];
    const held = new Promise((res) => (release = res));
    const saver = W.stateSaver(async (st) => { writes++; snapshots.push(st.known.length); if (writes === 1) await held; });
    const m = mirror(ws, disk, r.known, { state: (mm) => saver.dirty(() => mm.state()) });
    m.persist = () => saver.flush();
    saver.dirty(() => m.state());
    for (let i = 1; i <= 25; i++) await ws.write("/k/f0.txt", enc("v" + i));
    await m.drain(5000);
    const queued = writes;
    release();
    await saver.flush();
    check(queued === 1 && writes === 2 && snapshots.every((n) => n === 1000), `a held store, then 25 saves on 1000 known files: ${writes} snapshots written in all (1 held, then the latest)`);
    const quiet = writes;
    m.on.pending?.(3);
    await ws.write("/k/f1.txt", enc("w"));
    await m.drain(5000); await saver.flush();
    check(writes === quiet + 1, "a change of what is known: one write; the queue's moves alone write nothing");
    const failing = W.stateSaver(async () => { throw new Error("state store full"); });
    m.on.state = (mm) => failing.dirty(() => mm.state());
    m.persist = () => failing.flush();
    await ws.write("/k/f2.txt", enc("x"));
    const { not, count } = await W.keepAll(m, undefined, 2000);
    check(not.some((t) => /record of the files on disk: state store full/.test(t)) && count === 1, "the store failing: said before a page is left, counted (" + JSON.stringify(not) + ")");
    m.close();
  }

  // ---- 8h2. the record failing, then not: the quit's first deadline counts it (its own try failing too), Wait writes
  // it again, the quit completes with the latest state
  {
    const disk = memDisk(), ws = await launch();
    let attempts = 0, last = null;
    // (failing for the change's own write and for the quit's first try, then not)
    const saver = W.stateSaver(async (st) => { attempts++; if (attempts <= 2) throw new Error("state store busy"); last = st; });
    const m = mirror(ws, disk, new Map(), { state: (mm) => saver.dirty(() => mm.state()) });
    m.persist = () => saver.flush();
    await ws.create("/once.txt", { content: enc("1") });
    const { calls, done } = await quit({ m, timeoutMs: 300 });
    for (let i = 0; i < 100 && !document.querySelector("#sb-quitting button"); i++) await tick(20);
    const box = document.querySelector("#sb-quitting")?.textContent ?? "";
    check(/Not saved yet \(1\): the record of the files on disk: state store busy/.test(box) && !calls.includes("app_quit_now"), `the record failing once: the quit's first deadline counts it (${box.slice(0, 100)})`);
    const tries = attempts;
    [...document.querySelectorAll("#sb-quitting button")].find((b) => b.textContent === "Wait").click();
    await done;
    check(calls.at(-1) === "app_quit_now" && attempts === tries + 1 && last?.known.some(([p]) => p === "/once.txt"), `...Wait writes it again (${attempts} writes in all, none by itself meanwhile), and the quit completes with the latest state`);
    document.getElementById("sb-quitting")?.remove();
    m.close();
  }

  // ---- 8f. Empty Trash's question in the app says what it deletes
  check(W.emptyTrashQuestion(true) === "Delete everything in Trash for good, including files changed outside Sagebrush while they were in Trash? This can't be undone: their histories and old versions go too.", "Empty Trash's question in the app: everything in it, files changed outside Sagebrush included");

  // ---- 8i. names the disk refuses (disk_fs.rs components; Windows's own < > " | ? *): escaped on disk, read back as
  // they were, and never in the way of the changes after them; a name too long even escaped given a shortened disk name
  {
    const disk = memDisk(), ws = await launch(), skipped = [], named = [];
    const m = mirror(ws, disk, new Map(), { skipped: (p, e) => skipped.push([p, String(e?.message ?? e)]), named: (p, d) => named.push([p, d]) });
    const names = ["/Lecture 3: Groups.ipynb", "/aux.txt", "/COM1.csv", "/trailing.", "/a\\b.txt", "/100%25 done.csv", "/Why?.csv", "/sub: dir/x.csv"];
    await ws.create(names[0], { content: NB("g = 1") });
    for (const p of names.slice(1, -1)) await ws.create(p, { content: enc("data " + p) });
    await ws.mkdir("/sub: dir");
    await ws.create(names.at(-1), { content: enc("in a folder") });
    const long = "/" + "\u754c".repeat(100) + ".txt";
    await ws.create(long, { content: enc("too long for a disk") });
    await ws.create("/after.csv", { content: enc("after them") });
    check(await m.drain(5000), "names the disk refuses: the queue drains, nothing waits on them");
    check(text(disk, "/after.csv") === "after them", "a change after a refused name still reaches the disk");
    const want = ["/Lecture 3%3A Groups.ipynb", "/%61ux.txt", "/%43OM1.csv", "/trailing%2E", "/a%5Cb.txt", "/100%2525 done.csv", "/Why%3F.csv", "/sub%3A dir/x.csv"];
    check(want.every((d) => disk.files.has(d)), "escaped on disk: " + JSON.stringify([...disk.files.keys()].sort()));
    check(nbSource(text(disk, want[0])) === "g = 1", "\"Lecture 3: Groups\" written, escaped");
    const short = [...disk.files.keys()].find((k) => / \(long name\)\.txt$/.test(k));
    check(!!short && enc(short.slice(1)).length <= 255 && text(disk, short) === "too long for a disk" && named.length === 1 && named[0][0] === long && named[0][1] === short && !skipped.length, "a name over 255 bytes even escaped: written under a shortened name, and said " + JSON.stringify([short, named, skipped]));
    check(!m.failing, "nothing left failing at the head of the queue");
    // (renamed to one the disk can keep: its file moves there, nothing left behind, no conflict said)
    const conflicts = [];
    m.on.conflict = (a, b) => conflicts.push([a, b]);
    await ws.rename(long, "/short.txt");
    await m.drain(5000);
    check(text(disk, "/short.txt") === "too long for a disk" && !disk.files.has(short) && conflicts.length === 0, "the long name renamed to a short one: moved on disk, nothing left behind, no conflict said");
    // (a file renamed to a name too long: moved to a shortened disk name; a new file of its old name is another file)
    await ws.rename("/after.csv", long);
    await m.drain(5000);
    const short2 = [...disk.files.keys()].find((k) => / \(long name\)\.txt$/.test(k));
    check(!disk.files.has("/after.csv") && text(disk, short2) === "after them", "renamed to a name too long: moved on disk to a shortened name");
    await ws.write(long, enc("edited under the long name"));
    await ws.create("/after.csv", { content: enc("a new file of the old name") });
    await m.drain(5000);
    check(text(disk, short2) === "edited under the long name" && text(disk, "/after.csv") === "a new file of the old name" && conflicts.length === 0, "…its saves go there, and a new file of its old name is another file on disk");
    // (a new file whose own name is that shortened disk name: another file on disk, never written over it, nor over
    // another program's file at the next free-looking name)
    const [sb, se] = [short2.slice(0, short2.lastIndexOf(".")), short2.slice(short2.lastIndexOf("."))];
    await disk.external(`${sb} 2${se}`, "another program's");
    await ws.create(short2, { content: enc("named like the shortened one") });
    await m.drain(5000);
    check(text(disk, short2) === "edited under the long name" && text(disk, `${sb} 2${se}`) === "another program's" && text(disk, `${sb} 3${se}`) === "named like the shortened one", "a new file named as another's shortened disk name: written beside it at a free name, never over it nor another program's file");
    await ws.remove(short2);
    await m.drain(5000);
    await ws.rename(long, "/after2.csv");
    await m.drain(5000);
    check(text(disk, "/after2.csv") === "edited under the long name" && !disk.files.has(short2) && text(disk, "/after.csv") === "a new file of the old name", "…renamed again, it moves on disk, nothing left behind");
    m.close();
    // (the round trip: the next launch reads each name back exactly)
    const ws2 = await launch(), r = await W.importDisk(ws2, disk);
    const back = (await ws2.list("/", { recursive: true })).map((e) => e.path).filter((p) => !p.startsWith("/Trash")).sort();
    check(r.skipped.length === 0 && names.every((p) => back.includes(p)) && back.includes("/sub: dir"), "the next launch reads every escaped name back as it was: " + JSON.stringify(back));
    check(dec((await ws2.read("/a\\b.txt")).content) === "data /a\\b.txt", "…with its contents");
    // (a disk name another program made that only looks escaped: read as it is, and written back to itself)
    await disk.external("/report%20final.txt", "made outside");
    const ws3 = await launch(), r3 = await W.importDisk(ws3, disk);
    check(dec((await ws3.read("/report%20final.txt")).content) === "made outside", "a name that only looks escaped: read as it is");
    const m3 = new W.DiskMirror(ws3, disk, r3.known, {}, fast, [], r3.alias).start();
    await ws3.write("/report%20final.txt", enc("edited here"));
    await m3.drain(5000);
    check(text(disk, "/report%20final.txt") === "edited here" && !disk.files.has("/report%2520final.txt"), "…and written back to the same file, not beside it");
    await ws3.rename("/report%20final.txt", "/report final.txt");
    await m3.drain(5000);
    check(text(disk, "/report final.txt") === "edited here" && !disk.files.has("/report%20final.txt"), "…and renamed on disk with it");
    m3.close();
    // (two disk names read back as one workspace name: the escaping of "x%20y" and "x%20y" made outside: both
    // imported, the second at a free name, each written back to its own file)
    await disk.external("/x%2520y.txt", "escaped by Sagebrush");
    await disk.external("/x%20y.txt", "made outside");
    const ws4 = await launch(), r4 = await W.importDisk(ws4, disk);
    const xs = (await ws4.list("/")).map((e) => e.path).filter((p) => p.startsWith("/x%20y")).sort();
    check(r4.skipped.length === 0 && xs.length === 2, "two disk names read back as one: both imported " + JSON.stringify([xs, r4.skipped]));
    const m4 = new W.DiskMirror(ws4, disk, r4.known, {}, fast, [], r4.alias).start();
    for (const p of xs) await ws4.write(p, enc("edited " + dec((await ws4.read(p)).content)));
    await m4.drain(5000);
    check(text(disk, "/x%2520y.txt") === "edited escaped by Sagebrush" && text(disk, "/x%20y.txt") === "edited made outside" && ![...disk.files.keys()].some((k) => k.includes("from Sagebrush")), "…each written back to its own file, no conflict copy");
    m4.close();
    // (the codes themselves: every name round-trips; a name holding a code is escaped so it reads back as itself)
    const all = ["plain.txt", "a:b", "%", "%3A", "100%25", "CON", "con.txt", "Aux.tar.gz", "LPT\u00b9", "COM0", "CONSOLE", "CONIN$", "conout$.log", "x.", "x ", "\\", "caf\u00e9.txt", "%E9", "a?b<c>|\"*"];
    check(all.every((n) => W.decodeName(W.encodeName(n)).name === n && W.decodeName(W.encodeName(n)).exact), "every name reads back exactly as it was escaped");
    check(W.encodeName("plain.txt") === "plain.txt" && W.encodeName("COM0") === "COM0" && W.encodeName("CONSOLE") === "CONSOLE" && W.encodeName("%E9") === "%E9", "a name the disk keeps, holding no code, is its own disk name");
    let lone = false;
    try { W.encodeName("a\ud800b"); } catch (e) { lone = e instanceof W.NameError; }
    check(lone && !/[\ud800-\udfff]/.test(W.shortName("a\ud800b")), "a name that isn't valid Unicode: no escaping keeps it, and its shortened name is valid");
  }

  // ---- 8k. names that are the disk's own: a folder of the person's named .Trash is never the disk's Trash; a file
  // named like a conflict's copy is never written over it
  {
    const disk = memDisk(), ws = await launch(), m = mirror(ws, disk);
    await ws.mkdir("/.Trash");
    await ws.create("/.Trash/notes.txt", { content: enc("my own folder") });
    await ws.create("/notes.txt", { content: enc("to delete") });
    await ws.remove("/notes.txt");
    await m.drain(5000);
    check(text(disk, "/%2ETrash/notes.txt") === "my own folder" && text(disk, "/.Trash/notes.txt") === "to delete", "a folder named .Trash: escaped on disk, apart from the disk's Trash " + JSON.stringify([...disk.files.keys()]));
    m.close();
    const ws2 = await launch(), r2 = await W.importDisk(ws2, disk);
    check(dec((await ws2.read("/.Trash/notes.txt")).content) === "my own folder" && dec((await ws2.read("/Trash/notes.txt")).content) === "to delete" && r2.skipped.length === 0, "…the next launch: the folder in the files, the deleted file in Trash");
    await disk.external("/a.txt", "x");
    const m3ws = await launch(), r3 = await W.importDisk(m3ws, disk);
    const m3 = new W.DiskMirror(m3ws, disk, r3.known, {}, fast, [], r3.alias).start();
    await disk.external("/a.txt", "changed outside");
    await m3ws.write("/a.txt", enc("Sagebrush's"));
    await m3.drain(5000);
    check(text(disk, "/a (from Sagebrush).txt") === "Sagebrush's", "a conflict: Sagebrush's version beside the file");
    await m3ws.create("/a (from Sagebrush).txt", { content: enc("a file of that name") });
    await m3ws.write("/a.txt", enc("Sagebrush's again"));
    await m3.drain(5000);
    check(text(disk, "/a (from Sagebrush).txt") === "Sagebrush's again" && [...disk.files.values()].some((f) => dec(f.bytes) === "a file of that name"), "a file named like the conflict's copy: written beside it, never over it " + JSON.stringify([...disk.files.keys()]));
    m3.close();
  }

  // ---- 8j. Trash across launches: the disk's Trash imported into Trash; deleting a name used in an earlier launch's
  // Trash, then emptying Trash, deletes it for good (the next launch doesn't bring it back)
  {
    const disk = memDisk();
    const ws1 = await launch(), m1 = mirror(ws1, disk);
    await ws1.create("/a.txt", { content: enc("first") });
    await ws1.remove("/a.txt");
    await m1.drain(5000);
    m1.close();
    check(text(disk, "/.Trash/a.txt") === "first", "launch 1: a.txt in Trash on disk");
    const ws2 = await launch(), r2 = await W.importDisk(ws2, disk);
    check(r2.skipped.length === 0 && dec((await ws2.read("/Trash/a.txt")).content) === "first", "launch 2: the disk's Trash imported into Trash");
    const m2 = new W.DiskMirror(ws2, disk, r2.known, {}, fast, [], r2.alias).start();
    await ws2.create("/a.txt", { content: enc("second") });
    const t = await ws2.remove("/a.txt");
    await m2.drain(5000);
    check(!disk.files.has("/a.txt") && [...disk.files.keys()].filter((k) => k.startsWith("/.Trash/")).length === 2, "launch 2: a.txt deleted again: off the top of the disk, both in Trash " + JSON.stringify([...disk.files.keys()]) + " " + t.path);
    await ws2.emptyTrash();
    await m2.drain(5000);
    check(![...disk.files.keys()].some((k) => k === "/a.txt" || k.startsWith("/.Trash/")), "launch 2: Trash emptied: both gone from disk " + JSON.stringify([...disk.files.keys()]));
    m2.close();
    const ws3 = await launch(), r3 = await W.importDisk(ws3, disk);
    check(!(await ws3.stat("/a.txt")) && (await ws3.list("/Trash")).length === 0 && r3.files === 0, "launch 3: a.txt stays gone");
    // (a Trash name taken on disk that the workspace doesn't know of: the move goes to a free name, emptying Trash
    // deletes that one, and the other program's file is left)
    const m3 = new W.DiskMirror(ws3, disk, r3.known, {}, fast, [], r3.alias).start();
    await disk.external("/.Trash/b.txt", "someone else's");
    await ws3.create("/b.txt", { content: enc("mine") });
    await ws3.remove("/b.txt");
    await m3.drain(5000);
    check(!disk.files.has("/b.txt") && text(disk, "/.Trash/b 2.txt") === "mine" && text(disk, "/.Trash/b.txt") === "someone else's", "into Trash, its name taken on disk: moved to a free name, nothing left at the top " + JSON.stringify([...disk.files.keys()]));
    await ws3.emptyTrash();
    await m3.drain(5000);
    check(!disk.files.has("/.Trash/b 2.txt") && text(disk, "/.Trash/b.txt") === "someone else's", "…emptying Trash deletes that one, not the other program's");
    // (a Trash name that is another's disk path: b.txt went to "b 2.txt" on disk; then a file named "b 2.txt" deleted
    // too: it goes to a free name, never over the first)
    await ws3.create("/b.txt", { content: enc("first") });
    await ws3.remove("/b.txt");
    await ws3.create("/b 2.txt", { content: enc("second") });
    await ws3.remove("/b 2.txt");
    await m3.drain(5000);
    const inTrash = [...disk.files.keys()].filter((k) => k.startsWith("/.Trash/")).sort();
    check(inTrash.length === 3 && inTrash.map((k) => text(disk, k)).sort().join() === "first,second,someone else's", "a Trash name that is another's disk path: never written over " + JSON.stringify(inTrash));
    await ws3.emptyTrash();
    await m3.drain(5000);
    check(JSON.stringify([...disk.files.keys()].filter((k) => k.startsWith("/.Trash/"))) === JSON.stringify(["/.Trash/b.txt"]), "…emptying Trash deletes both, not the other program's");
    m3.close();
    // (a folder in the disk's Trash that only partly imports (a notebook that can't be read): put in Trash all the
    // same, never left at the top of the files; what didn't import reported)
    const disk2 = memDisk();
    await disk2.external("/.Trash/F/ok.txt", "fine");
    await disk2.external("/.Trash/F/bad.ipynb", "not JSON");
    const ws5 = await launch(), r5 = await W.importDisk(ws5, disk2);
    check(!(await ws5.stat("/F")) && !!(await ws5.stat("/Trash/F/ok.txt")) && r5.skipped.length === 1 && r5.skipped[0][0] === "/.Trash/F/bad.ipynb", "a Trash folder that partly imports: in Trash, not at the top " + JSON.stringify(r5.skipped));
  }

  // ---- 8l. two windows of the app (#1541): each its own workspace, of the same disk; one's changes read by the other
  // (pull, after the tasks before it), never written back, and that one's own later changes written as ever
  {
    const disk = memDisk(), snap = () => JSON.stringify([...disk.files].map(([k, v]) => [k, v.sha, v.mtime]).sort());
    await disk.external("/a.txt", "one");
    await disk.external("/n/nb.ipynb", JSON.stringify(NB("x = 1")));
    await disk.external("/gone.txt", "bye");
    await disk.external("/p.txt", "p0");
    // (each window's storage its own, as the app gives it (windows.rs): no channel between them, as there is between
    // two workspaces of this one test page)
    const alone = (w) => { w.channel?.close(); w.channel = null; return w; };
    const wa = alone(await launch()), ra = await W.importDisk(wa, disk), ma = mirror(wa, disk, ra.known);
    const wb = alone(await launch()), rb = await W.importDisk(wb, disk), pulled = [];
    const mb = mirror(wb, disk, rb.known, { pulled: (i, g, sk) => pulled.push([i, g, sk]) });
    await wa.write("/a.txt", enc("two"));
    await wa.create("/new/made.txt", { content: enc("new") });
    await wa.mkdir("/emptydir");
    const e = await wa.stat("/n/nb.ipynb");
    await wa.write("/n/nb.ipynb", NB("x = 2"));
    ma.docSaved(e.ref);
    await wa.rename("/gone.txt", "/moved.txt");
    await ma.drain(5000);
    const before = snap(), dirsBefore = [...disk.dirs].sort().join();
    // (the first read starts at once; of the calls while it runs, one more read)
    mb.pull();
    mb.pull();
    mb.pull();
    await mb.drain(5000);
    const bytes = async (w, p) => dec(await W.fileBytes(w, p));
    check((await bytes(wb, "/a.txt")) === "two", "two windows: another window's write read here");
    check((await bytes(wb, "/new/made.txt")) === "new" && (await wb.stat("/emptydir"))?.kind === "folder", "two windows: another window's new file and empty folder here");
    check(nbSource(await bytes(wb, "/n/nb.ipynb")) === "x = 2", "two windows: another window's notebook save read here");
    check(!(await wb.stat("/gone.txt")) && (await bytes(wb, "/moved.txt")) === "bye", "two windows: another window's rename: gone from its old path here, at its new one");
    check(snap() === before && [...disk.dirs].sort().join() === dirsBefore && mb.pending === 0, "two windows: what was read never written back to disk");
    check(pulled.length === 2 && pulled[0][2].length === 0 && pulled[0][1].join() === "/gone.txt" && pulled[1].every((x) => !x.length), "two windows: two reads for three calls (one more while one ran, finding nothing new), what went said (" + JSON.stringify(pulled) + ")");
    await wb.write("/a.txt", enc("three"));
    await mb.drain(5000);
    check(text(disk, "/a.txt") === "three" && ![...disk.files.keys()].some((k) => k.includes("from Sagebrush")), "two windows: this window's own later change written over the other's (it read it): no conflict");
    ma.pull();
    await ma.drain(5000);
    check((await bytes(wa, "/a.txt")) === "three" && ma.pending === 0, "two windows: and read back by the first");
    // (a file this window still waits to write when another changes it: left to that write, which finds the change and
    // goes beside it; the read after it leaves this window's version alone)
    const release = disk.hold("/p.txt");
    await wb.write("/p.txt", enc("pB"));
    await tick(20);
    await disk.external("/p.txt", "pA");
    mb.pull();
    release();
    await mb.drain(5000);
    check((await bytes(wb, "/p.txt")) === "pB" && text(disk, "/p.txt") === "pA" && text(disk, "/p (from Sagebrush).txt") === "pB", "two windows: a file this window was writing when another changed it: both kept, this window's version left here");
    ma.close();
    mb.close();
  }

  // ---- 9. what the import can't open: reported, left on disk
  {
    const disk = memDisk();
    await disk.external("/bad.ipynb", "not JSON");
    await disk.external("/good.txt", "fine");
    const ws = await launch(), r = await W.importDisk(ws, disk);
    check(r.files === 1 && r.skipped.length === 1 && r.skipped[0][0] === "/bad.ipynb" && disk.files.has("/bad.ipynb"), "a file the import can't open: reported (" + JSON.stringify(r.skipped) + "), left on disk");
  }

  // ---- 10. a large workspace's import, timed (an observation)
  {
    const disk = memDisk();
    const big = JSON.stringify(NB("y = 1\n".repeat(200)));
    for (let i = 0; i < 500; i++) await disk.external(`/nb/n${String(i).padStart(3, "0")}.ipynb`, big);
    const blob = new Uint8Array(1 << 20).fill(7);
    for (let i = 0; i < 200; i++) await disk.write(`/data/f${i}.bin`, blob, "any");
    const ws = await launch();
    const r = await W.importDisk(ws, disk);
    check(r.files === 700 && r.skipped.length === 0, `a large workspace imported: ${r.files} files, ${(r.bytes / 2 ** 20).toFixed(0)} MiB`);
    results.push([true, `OBS import of 500 notebooks and 200 MiB of files: ${r.ms} ms (this machine, headless Chromium, SHA-256s included; the app's IPC reads not included)`]);
  }
}

/** The board page's quit, as it is wired (web/board/page.ts: freeze makes the body inert), with a write that keeps
 * failing: once its question shows, what the harness needs to answer it with real input (test-disk-mirror.mjs). */
export async function boardQuit() {
  document.body.removeAttribute("inert");
  document.getElementById("sb-quitting")?.remove();
  const disk = memDisk(), ws = await launch(), m = mirror(ws, disk);
  disk.failing("/board-q.txt", -1);
  await ws.create("/board-q.txt", { content: enc("q") });
  const calls = [], listeners = new Map();
  W.drainOnQuit({ mirror: () => m, invoke: async (c) => { calls.push(c); }, listen: (ev, f) => listeners.set(ev, f), freeze: () => document.body.setAttribute("inert", ""), flushEditor: async () => {}, timeoutMs: 200 });
  const done = listeners.get("sb-quit")();
  for (let i = 0; i < 100 && !document.querySelector("#sb-quitting button"); i++) await tick(20);
  window.__bq = { calls, done, m };
  const rect = (t) => { const b = [...document.querySelectorAll("#sb-quitting button")].find((x) => x.textContent.startsWith(t)); const r = b?.getBoundingClientRect(); return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; };
  return { inert: document.body.hasAttribute("inert"), wait: rect("Wait"), quit: rect("Quit"), focused: document.activeElement?.textContent ?? null };
}
