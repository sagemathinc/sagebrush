// ci: web-runner order=615 runner=bun
// ci: web-runner order=615 env=FRAME=1 runner=bun
// My files at /cloud in an open model's Python (om/py-cloud.ts, py-tools.ts, the shim's mediate() with roots, web/shims/fs.ts,
// on the file channel, web/file-relay.ts): runPython with a worker thread that has the browser's own file shim and speaks
// web/worker.ts's messages (its runs are JavaScript over the shim), and this thread answering as the page does, over a
// stand-in for this browser's files and the file tools' own save. Checks:
// - a file by its path below /cloud and by its address, listings, stats; the rest of the disk stays the worker's own;
// - within what the chat may do, asked at each operation: off, read only, a folder that's off, the Trash, a mounted volume;
// - writes saved once a file when the run ends, over the version it had only; what was there is never removed or renamed;
// - notebooks as their .ipynb, read only; the sizes; the chat's own folder not reached this way;
// - a request with no run on is answered; off for the next run, nothing is read; what the model is told.
//   bun web/agents/om/test-om-py-cloud.mjs
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };
const { hintFor, PY_TOOLS, PY_TOOLS_LEAN, runPython, setPythonWorker, withCloud } = await import("./py-tools.ts");
const { KEPT_MAX, PyCloud, PY_READ_MAX, READ_KEPT } = await import("./py-cloud.ts");
const { CLOUD_ROOT, MY_FILES_AT } = await import("../../workspace/cloud-at.ts");
const { fileTools } = await import("./file-tools.ts");
const { PAGE_READ_MAX } = await import("./read-format.ts");
const { RELAY_HEADER, RELAY_STATUS, writeAnswer } = await import("../../file-relay.ts");

let fails = 0, checks = 0;
const ok = (c, what, detail) => { checks++; if (!c) { fails++; console.log("FAIL " + what + (detail !== undefined ? "  " + JSON.stringify(detail)?.slice(0, 900) : "")); } else console.log("ok   " + what); };
const enc = new TextEncoder(), dec = new TextDecoder();
const sha = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");

// ---- the worker: the shim, its messages web/worker.ts's; a run's code is JavaScript, `fs` the shim, print() its output
const dir = mkdtempSync(join(tmpdir(), "py-cloud-")), here = new URL(".", import.meta.url).pathname;
const wfile = join(dir, "worker.mjs");
writeFileSync(wfile, `
const early = [];
self.onmessage = (ev) => early.push(ev); // (until the shim is loaded)
const fs = await import(${JSON.stringify(join(here, "..", "..", "shims", "fs.ts"))});
const { relayChannel } = await import(${JSON.stringify(join(here, "..", "..", "file-relay.ts"))});
const intr = new Int32Array(new SharedArrayBuffer(8));
let on = false, asked = [], keep = {};
const chan = relayChannel((m) => { if (m.fileReq) asked.push(m.fileReq.op); postMessage(m); }, intr);
self.onmessage = async (ev) => {
  const m = ev.data;
  if (m.init) return postMessage({ ready: true, version: "shim", interrupt: intr.buffer });
  if (m.liveRoots) { if (!on) fs.mediate(chan, () => { throw new Error("KeyboardInterrupt"); }, m.liveRoots, m.livePlaces); on = true; return postMessage({ liveRootsOn: true }); }
  if (m.startDir !== undefined) return fs.startIn(m.startDir);
  if (m.id === undefined || typeof m.code !== "string") return;
  postMessage({ id: m.id, start: true });
  let error = false;
  if (m.code !== "pass") {
    asked = [];
    const print = (x) => postMessage({ id: m.id, stream: "stdout", text: (typeof x === "string" ? x : JSON.stringify(x)) + "\\n" });
    const why = (f) => { try { return f() ?? "done"; } catch (e) { return (e.code ?? e.name) + ": " + e.message; } };
    const read = (p) => fs.readFileSync(p, "utf8");
    try { await new Function("fs", "print", "why", "read", "asked", "keep", "post", "return (async () => {" + m.code + "\\n})()")(fs, print, why, read, asked, keep, postMessage); }
    catch (e) { error = true; postMessage({ id: m.id, stream: "stderr", text: String(e?.stack ?? e) + "\\n" }); }
  }
  postMessage({ id: m.id, done: true, ms: 1, ...(error ? { error: true } : {}) });
};
for (const ev of early.splice(0)) self.onmessage(ev);
`);
let worker = null, workers = 0;
// (FRAME=1: behind a stand-in for the runner's frame, which keeps a request's buffer and gives it the page's answer by
// message, web/runner/index.html)
const framed = (w) => {
  let req = null, n = 0;
  const f = { onmessage: null, onerror: null, terminate: () => w.terminate(), postMessage(d) { if (d?.fileAns === undefined) return w.postMessage(d); if (req?.id === d.fileAns) { const { buffer } = req; req = null; d = structuredClone(d); answered++; writeAnswer(buffer, d.status, d.bytes); } } };
  w.onmessage = ({ data: d }) => { if (d.fileReq) { req = { id: ++n, buffer: d.buffer }; d = { ...d, buffer: null, fileId: req.id }; } f.onmessage?.({ data: d }); };
  w.onerror = (e) => f.onerror?.(e);
  return f;
};
let answered = 0;
setPythonWorker(() => { workers++; worker = new Worker(wfile); return process.env.FRAME ? framed(worker) : worker; });

// ---- a stand-in for this browser's location: files by path, writes on a sha, each change's author recorded
function browserLoc(files = {}) {
  const f = new Map(Object.entries(files).map(([p, t]) => [p, { bytes: typeof t === "string" ? enc.encode(t) : t, v: 1 }]));
  let gen = 1;
  const L = {
    id: "browser", label: "This browser", kind: "browser", caps: { history: true, restore: true }, place: { name: "browser" }, by: [], beforeWrite: null,
    writable: () => true, status: () => "online", onChange: () => () => {},
    async list(dir) { const pre = dir === "/" ? "/" : dir.replace(/\/$/, "") + "/"; const seen = new Map(); for (const [p, x] of f) if (p.startsWith(pre)) { const rest = p.slice(pre.length), i = rest.indexOf("/"); if (i < 0) seen.set(p, { path: p, kind: "file", size: x.bytes.length, mtime_ms: 0, version: String(x.v) }); else seen.set(pre + rest.slice(0, i), { path: pre + rest.slice(0, i), kind: "folder", size: 0, mtime_ms: 0, version: "d" }); } return [...seen.values()]; },
    async read(p) { const x = f.get(p); if (!x) throw Object.assign(new Error("missing"), { code: "missing" }); return { bytes: x.bytes.slice(), version: String(x.v), sha256: await sha(x.bytes) }; },
    async versions(ps) { return ps.map((p) => (f.has(p) ? { path: p, version: String(f.get(p).v) } : { path: p, missing: true })); },
    async writeIfUnchanged(p, bytes, base, by) {
      if (L.beforeWrite) { const b = L.beforeWrite; L.beforeWrite = null; await b(); }
      const x = f.get(p);
      if (!x) return { missing: true };
      const now = await sha(x.bytes);
      if (now !== base) return { conflict: true, current: { version: String(x.v), sha256: now } };
      x.bytes = bytes.slice(); x.v = ++gen; L.by.push({ op: "write", path: p, author: by?.author });
      return { ok: true, version: String(x.v), sha256: await sha(bytes) };
    },
    async create(p, bytes, by) { if (f.has(p)) throw Object.assign(new Error(`${p} exists`), { code: "exists" }); f.set(p, { bytes: bytes.slice(), v: ++gen }); L.by.push({ op: "create", path: p, author: by?.author }); return { path: p, kind: "file", size: bytes.length, mtime_ms: 0, version: String(gen) }; },
    async rename() { throw new Error("no"); }, async trash() { throw new Error("no"); }, async mkdir() { throw new Error("no"); }, async unlink() {},
    theirs(p, t) { const x = f.get(p); if (x) { x.bytes = enc.encode(t); x.v = ++gen; } else f.set(p, { bytes: enc.encode(t), v: ++gen }); },
    bytes: (p) => f.get(p)?.bytes ?? null,
    now: (p) => (f.has(p) ? dec.decode(f.get(p).bytes) : null),
  };
  return L;
}
const AUTHOR = { kind: "agent", actor: "agent:test", label: "Test model", place: "this browser", person: null };
const NB = JSON.stringify({ cells: [{ type: "code", code: "1+1" }] }), IPYNB = JSON.stringify({ nbformat: 4, cells: [{ cell_type: "code", source: ["1+1"] }] });
const B = browserLoc({
  "/notes.md": "# Notes\n", "/data/x.csv": "a,b\n1,2\n", "/data/deep/y.txt": "deep\n", "/old.txt": "old\n", "/log.txt": "one\n", "/shut/s.txt": "shut\n",
  "/n.ipynb": NB, "/Trash/gone.txt": "gone\n", "/Cloud/v1/m.txt": "mounted\n", "/Agents/c 1/mine.txt": "own\n", "/Agents/d 2/theirs.txt": "another chat's\n",
  "/long.txt": "x".repeat(PAGE_READ_MAX - 10),
});
B.reads = [];
{ const read = B.read; B.read = async (p) => { B.reads.push(p); return read(p); }; }
B.readOut = async (p) => ({ bytes: p.endsWith(".ipynb") ? enc.encode(IPYNB) : (await B.read(p)).bytes, missing: 0 });
{ const list = B.list; B.list = async (d) => (await list(d)).filter((e) => e.path !== "/Trash").concat(d === "/" ? [{ path: "/huge.bin", kind: "file", size: PY_READ_MAX + 1, mtime_ms: 0, version: "1" }] : []); }
// (what the chat may do, as the person changes it: a level for all, and for folders)
let level = "write", on = true, shut = {};
const may = (loc, p) => { for (const [d, l] of Object.entries(shut)) if (p === d || p.startsWith(d + "/")) return l; return level; };
const FT = fileTools({ locations: () => (level === "off" ? [] : [B]), author: () => AUTHOR, may });
const folder = {
  path: "/Agents/c 1", address: "browser:/Agents/c 1/", async files() { return []; },
  save: (p, bytes, base, signal) => FT.save(`browser:${p}`, bytes, base, signal),
  cloud: () => (!on ? null : last = new PyCloud({ location: () => (level === "off" ? null : B), may, closed: () => "My files is off for this chat. Ask the person.", folder: "/Agents/c 1", save: (p, bytes, base, signal) => FT.save(`browser:${p}`, bytes, base, signal) })),
};
let last = null;
const run = async (code, signal = new AbortController().signal, ms) => { const r = await runPython(folder, code, signal, ms); return { ...r, lines: r.text.split("\n") }; };
const M = MY_FILES_AT;

// ---- reading
{
  const r = await run(`print(read("${M}/notes.md")); print(read("browser:/data/x.csv")); print(fs.readdirSync("${CLOUD_ROOT}")); print(fs.readdirSync("${M}").sort()); print(fs.readdirSync("${M}/data").sort());
    const s = fs.statSync("${M}/data/x.csv"); print([s.isFile(), s.size, fs.statSync("${M}/data").isDirectory(), fs.existsSync("${M}/none.txt"), fs.readdirSync("/").includes("${CLOUD_ROOT.slice(1)}")]);`);
  ok(!r.isError && r.lines[0] === "# Notes" && r.text.includes("\na,b\n1,2\n"), "a file of My files by its path below /cloud, and by its address", r.text);
  ok(r.text.includes('["My files"]') && r.text.includes('["Agents","Cloud","data","huge.bin","log.txt","long.txt","n.ipynb","notes.md","old.txt","shut"]') && r.text.includes('["deep","x.csv"]'), "/cloud lists My files, and each folder what is in it (never the Trash)", r.text);
  ok(r.text.includes("[true,8,true,false,true]"), "a file's size, a folder, a name that isn't there, /cloud in the disk's top folder", r.text);
  ok(!r.saved.length && !/saved/.test(r.text), "nothing is saved by a run that only read", r.text);
}
{
  B.reads.length = 0;
  const r = await run(`for (let i = 0; i < 5; i++) read("${M}/notes.md"); read("browser:/notes.md"); const n = asked.length; fs.mkdirSync("/w", { recursive: true }); fs.writeFileSync("/w/a.txt", "here"); fs.writeFileSync("/tmp/b.txt", "tmp"); print([read("/w/a.txt") + read("/tmp/b.txt"), asked.length - n]);
    fs.mount([["${M}/m.txt", { url: "http://127.0.0.1:1/x", sha256: "0".repeat(64), size: 1 }]]); print(fs.existsSync("${M}/m.txt")); print(why(() => fs.renameSync("/w/a.txt", "${M}/a.txt")));`);
  ok(B.reads.join() === "/notes.md", "a file read many times is fetched once a run", B.reads);
  ok(r.lines[0] === '["heretmp",0]' && r.lines[1] === "false" && /^EXDEV/.test(r.lines[2]), "the rest of the disk is Python's own: nothing asked of the page; nothing mounted below /cloud; no rename between the two", r.text);
  B.theirs("/notes.md", "# Later\n");
  ok((await run(`print(read("${M}/notes.md"))`)).lines[0] === "# Later", "the next run reads it as it is then");
}
{
  const r = await run(`print(read("${M}/n.ipynb")); print(fs.statSync("${M}/n.ipynb").size); print(why(() => fs.writeFileSync("${M}/n.ipynb", "{}"))); print(why(() => fs.writeFileSync("${M}/new.ipynb", "{}"))); print(why(() => read("${M}/huge.bin")));
    print(why(() => fs.writeFileSync("${M}/big.bin", new Uint8Array(${PAGE_READ_MAX + 1})))); print(why(() => fs.appendFileSync("${M}/long.txt", "12345678901"))); print(why(() => fs.appendFileSync("${M}/long.txt", "1234567890")));`);
  ok(r.lines[0] === IPYNB && r.lines[1] === String(IPYNB.length), "a notebook is its .ipynb, with that size", r.lines.slice(0, 2));
  ok(/^EACCES.*notebook isn't written this way/.test(r.lines[2]) && /^EACCES/.test(r.lines[3]) && B.now("/n.ipynb") === NB && !B.bytes("/new.ipynb"), "…and isn't written from Python, nor made", r.lines.slice(2, 4));
  ok(/^EFBIG.*67 MB.*at most 67 MB/.test(r.lines[4]) && !B.reads.includes("/huge.bin"), "a file over the size Python opens is refused before it's fetched", r.lines[4]);
  ok(/^EFBIG.*saved there/.test(r.lines[5]) && !B.bytes("/big.bin") && /^EFBIG/.test(r.lines[6]) && r.lines[7] === "done" && B.bytes("/long.txt").length === PAGE_READ_MAX, "a file grows to the size that's saved, never over it", r.lines.slice(5));
}

{
  const n = Math.floor(KEPT_MAX / 8e6);
  const r = await run(`fs.mkdirSync("${M}/many"); for (let i = 0; i <= ${n}; i++) print(why(() => fs.writeFileSync("${M}/many/" + i, new Uint8Array(8000000)))); for (let i = 0; i < ${n}; i++) fs.unlinkSync("${M}/many/" + i);`);
  ok(r.lines.slice(0, n).every((l) => l === "done") && /^ENOSPC/.test(r.lines[n]) && !B.bytes("/many/0"), "what one run writes there in all has an end", r.lines);
}

// ---- what the chat may do
{
  shut = { "/shut": "off", "/data": "read" };
  let r = await run(`print(why(() => read("${M}/shut/s.txt"))); print(fs.existsSync("${M}/shut")); print(fs.readdirSync("${M}").includes("shut")); print(read("${M}/data/x.csv").length); print(why(() => fs.writeFileSync("${M}/data/x.csv", "z"))); print(why(() => fs.writeFileSync("${M}/data/new.csv", "z"))); print(why(() => fs.mkdirSync("${M}/data/d")));`);
  ok(/^ENOENT/.test(r.lines[0]) && r.lines[1] === "false" && r.lines[2] === "false", "a folder that's off for the chat: as if it weren't there", r.lines);
  ok(r.lines[3] === "8" && r.lines.slice(4, 7).every((l) => /^EACCES.*may read files there, not change them/.test(l)) && B.now("/data/x.csv") === "a,b\n1,2\n" && !B.bytes("/data/new.csv"), "one it may only read: read, never written", r.lines);
  shut = {};
  r = await run(`print(why(() => read("${M}/Trash/gone.txt"))); print(why(() => fs.writeFileSync("${M}/Trash/t.txt", "x"))); print(why(() => fs.writeFileSync("${M}/Cloud/v1/m.txt", "x"))); print(why(() => fs.writeFileSync("${CLOUD_ROOT}/x.txt", "x"))); print(why(() => fs.writeFileSync("${CLOUD_ROOT}/Other/x.txt", "x"))); print(why(() => read("${M}/../..${CLOUD_ROOT}/Other/x.txt")));`);
  ok(/^ENOENT/.test(r.lines[0]) && r.lines.slice(1, 5).every((l) => /^E(NOENT|ACCES)/.test(l)) && /^ENOENT/.test(r.lines[5]) && B.now("/Cloud/v1/m.txt") === "mounted\n" && !r.saved.length, "the Trash isn't there; a mounted volume isn't changed; nothing is outside My files", r.lines);
  {
    // (a request as the worker posts it, its path as given)
    const c = folder.cloud(), n = B.reads.length, asked = [];
    for (const path of [`${M}/data/../shut/s.txt`, `${M}/../../etc/x`, `${M}/./notes.md`, `${M}//notes.md`, `${M}/notes.md`]) {
      const buffer = new SharedArrayBuffer(RELAY_HEADER + 4096), i32 = new Int32Array(buffer);
      await c.answer({ fileReq: { op: "stat", args: { path } }, buffer });
      const [, status, length] = i32, v = JSON.parse(dec.decode(new Uint8Array(buffer, RELAY_HEADER, length).slice()));
      asked.push(status === RELAY_STATUS.ERROR ? v.code : v.kind);
    }
    ok(asked.join() === "EACCES,EACCES,EACCES,EACCES,file" && B.reads.length === n, "a path that isn't a plain one is refused by the page too", asked);
  }
  r = await run(`print(why(() => read("${M}/Agents/c 1/mine.txt"))); print(why(() => fs.writeFileSync("${M}/Agents/c 1/n.txt", "x"))); print(read("${M}/Agents/d 2/theirs.txt"));`);
  ok(/^EACCES.*relative path there \("mine.txt"\)/.test(r.lines[0]) && /^EACCES.*working folder/.test(r.lines[1]) && r.lines[2] === "another chat's", "its own working folder is by relative path only", r.lines);
  // (changed by the person while the run goes on: from the next operation)
  const slow = B.read; B.read = async (p) => { const x = await slow(p); if (p === "/old.txt") level = "off"; return x; };
  r = await run(`print(read("${M}/old.txt")); print(why(() => read("${M}/notes.md"))); print(why(() => read("${M}/old.txt"))); print(fs.readdirSync("${CLOUD_ROOT}"));`);
  B.read = slow;
  ok(r.lines[1] === "EACCES: My files is off for this chat. Ask the person." || (r.lines.some((l) => /^EACCES.*off for this chat/.test(l)) && !r.text.includes("# Later")), "turned off while it runs: nothing more is read, and it says why", r.lines);
  level = "write";
  r = await run(`fs.writeFileSync("${M}/late.txt", "x"); post({ fileReq: { op: "nothing", args: {} }, buffer: new SharedArrayBuffer(1024), rid: 0 }); print("ok");`);
  ok(r.saved.join() === "browser:/late.txt", "a request that isn't one of the shim's changes nothing", r.text);
  level = "read";
  r = await run(`print(why(() => fs.writeFileSync("${M}/late.txt", "y")));`);
  ok(/^EACCES/.test(r.lines[0]) && B.now("/late.txt") === "x", "read only: a write refused as it's made", r.lines);
  level = "write";
}

// ---- writing
{
  B.by.length = 0;
  const r = await run(`for (let i = 0; i < 30; i++) fs.appendFileSync("${M}/log.txt", "line " + i + "\\n"); fs.writeFileSync("${M}/new.txt", "new"); fs.mkdirSync("${M}/out/a", { recursive: true }); fs.writeFileSync("${M}/out/a/r.txt", "r"); fs.writeFileSync("browser:/old.txt", "newer");
    fs.writeFileSync("${M}/t.tmp", "whole"); fs.renameSync("${M}/t.tmp", "${M}/data/x.csv"); fs.writeFileSync("${M}/gone.tmp", "x"); fs.unlinkSync("${M}/gone.tmp"); fs.writeFileSync("${M}/notes.md", read("${M}/notes.md"));
    print(read("${M}/log.txt").split("\\n").length); print([read("${M}/data/x.csv"), fs.existsSync("${M}/t.tmp"), fs.existsSync("${M}/gone.tmp"), fs.readdirSync("${M}/out"), fs.readdirSync("${M}").includes("new.txt")]);`);
  ok(!r.isError && r.lines[0] === "32" && r.lines[1] === '["whole",false,false,["a"],true]', "what a run wrote is there for the rest of it", r.text);
  ok(B.by.map((x) => `${x.op} ${x.path}`).sort().join() === "create /new.txt,create /out/a/r.txt,write /data/x.csv,write /log.txt,write /old.txt", "saved once a file, however many writes made it; one written as it was isn't saved again", B.by);
  ok(B.by.every((x) => x.author?.actor === "agent:test"), "…each with who it's by", B.by);
  ok(["log.txt", "new.txt", "out/a/r.txt", "old.txt", "data/x.csv"].every((f) => r.saved.includes(`browser:/${f}`)) && r.saved.length === 5 && /\[saved: /.test(r.text), "…and said, by address", r.saved);
  ok(B.now("/log.txt").startsWith("one\nline 0\n") && B.now("/old.txt") === "newer" && B.now("/data/x.csv") === "whole", "…with what it wrote", B.now("/log.txt").slice(0, 40));
}
{
  const r = await run(`fs.writeFileSync("${M}/one.txt", "1"); fs.mkdirSync("${M}/empty"); print(why(() => fs.rmdirSync("${M}/one.txt"))); print(why(() => fs.unlinkSync("${M}/empty"))); print([read("${M}/one.txt"), fs.existsSync("${M}/empty")]);
    print(why(() => fs.rmdirSync("${M}/old.txt"))); print(why(() => fs.unlinkSync("${M}/data"))); print(why(() => fs.unlinkSync("${M}/none"))); print(why(() => fs.rmdirSync("${M}/empty"))); print(why(() => fs.unlinkSync("${M}/one.txt"))); print([fs.existsSync("${M}/one.txt"), fs.existsSync("${M}/empty")]);`);
  ok(/^ENOTDIR/.test(r.lines[0]) && /^EISDIR/.test(r.lines[1]) && r.lines[2] === '["1",true]' && /^ENOTDIR/.test(r.lines[3]) && /^EISDIR/.test(r.lines[4]) && /^ENOENT/.test(r.lines[5]), "os.rmdir a file, os.unlink a folder: refused as Python does, and both are still there", r.lines);
  ok(r.lines[6] === "done" && r.lines[7] === "done" && r.lines[8] === "[false,false]" && !r.saved.length, "…each removed the right way", r.lines);
}
{
  let r = await run(`print(why(() => fs.unlinkSync("${M}/old.txt"))); print(why(() => fs.renameSync("${M}/old.txt", "${M}/moved.txt"))); print(why(() => fs.rmSync("${M}/data", { recursive: true }))); print(why(() => fs.rmdirSync("${M}/out"))); fs.writeFileSync("${M}/old.txt", "again"); print(why(() => fs.unlinkSync("${M}/old.txt"))); fs.mkdirSync("${M}/empty"); print(why(() => fs.writeFileSync("${M}/nowhere/x.txt", "x")));`);
  ok(r.lines.slice(0, 5).every((l) => /^EACCES/.test(l)) && B.now("/data/deep/y.txt") === "deep\n" && B.now("/old.txt") === "again" && !B.bytes("/moved.txt"), "what was there before the run is never removed or renamed, written by it or not", r.lines);
  ok(/^ENOENT/.test(r.lines[5]) && /not saved: \/cloud\/My files\/empty \(an empty folder isn't kept\)/.test(r.text), "no file in a folder that isn't there; an empty folder isn't kept, and it says so", r.text);
  // (changed by someone else between the run's read and its end)
  B.beforeWrite = () => B.theirs("/old.txt", "theirs");
  r = await run(`fs.writeFileSync("${M}/old.txt", "mine");`);
  ok(r.isError && !r.saved.length && B.now("/old.txt") === "theirs" && /not saved: browser:\/old\.txt \(it changed while Python ran/.test(r.text), "a file changed meanwhile isn't written over, and it says so", r.text);
  // (a name taken since)
  const create = B.create; B.create = async (p, ...a) => { if (p === "/fresh.txt") B.theirs(p, "theirs"); return create(p, ...a); };
  r = await run(`fs.writeFileSync("${M}/fresh.txt", "mine");`);
  B.create = create;
  ok(r.isError && B.now("/fresh.txt") === "theirs", "…nor a file made at that name meanwhile", r.text);
}
{
  // (a file left open: another run's is another file)
  const r = await run(`keep.fd = fs.openSync("${M}/long.txt", 0); const b = new Uint8Array(1000); print(fs.readSync(keep.fd, b));`);
  const q = await run(`const b = new Uint8Array(1000); print(why(() => fs.readSync(keep.fd, b))); fs.openSync("${M}/long.txt", 0); print(why(() => fs.readSync(keep.fd, b)));`);
  ok(r.lines[0] === "1000" && /^EBADF/.test(q.lines[0]) && /^EBADF/.test(q.lines[1]), "a file left open by an earlier run isn't read on, nor once this run opens the same file", [r.text, q.text]);
  // (an operation that comes once the run is over)
  const buffer = new SharedArrayBuffer(1 << 16);
  await last.answer({ fileReq: { op: "stat", args: { path: `${M}/notes.md` } }, buffer });
  const said = dec.decode(new Uint8Array(buffer).slice(16)).replace(/\0+$/, "");
  ok(/EBADF/.test(said) && /over/.test(said), "an operation that comes after its run is over: refused", said);
}
{
  // (closed to the chat while the run goes on, by the person: from the next operation on)
  const read = B.read;
  B.read = async (p) => { if (p === "/notes.md") shut = { ...shut, "/data": "off" }; return read(p); };
  const was = shut, r = await run(`fs.writeFileSync("${M}/data/w.txt", "x"); print(read("${M}/data/w.txt")); read("${M}/notes.md"); print(why(() => read("${M}/data/w.txt")));`);
  B.read = read; shut = was;
  ok(r.lines[0] === "x" && /^ENOENT/.test(r.lines[1]) && !B.bytes("/data/w.txt"), "a folder closed to the chat during a run: not even what the run wrote there is read, or saved", r.text);
}

// ---- no run on, Stop, and My files off between runs
{
  const n = workers;
  let r = await run(`setTimeout(() => { try { read("${M}/notes.md"); post({ late: "read" }); } catch (e) { post({ late: e.code }); } }, 300); print("ok");`);
  const late = await new Promise((res) => { const t = setTimeout(() => res("no answer"), 5000); worker.addEventListener("message", (e) => { if (e.data?.late) { clearTimeout(t); res(e.data.late); } }); });
  ok(late === "EACCES", "asked with no run on: answered, with nothing", late);
  on = false;
  r = await run(`print(why(() => read("${M}/notes.md"))); print(why(() => fs.writeFileSync("${M}/x.txt", "x")));`);
  ok(/^EACCES/.test(r.lines[0]) && /^EACCES/.test(r.lines[1]) && workers === n, "My files off for the next run: nothing read or written, in the same interpreter", r.lines);
  on = true;
  const ac = new AbortController(), read = B.read;
  B.read = async (p) => { if (p === "/notes.md") { setTimeout(() => ac.abort(), 20); await new Promise((x) => setTimeout(x, 400)); } return read(p); };
  B.by.length = 0;
  const t0 = Date.now();
  r = await run(`fs.writeFileSync("${M}/stopped.txt", "x"); read("${M}/notes.md"); print("went on");`, ac.signal);
  B.read = read;
  ok(r.isError && !r.text.includes("went on") && Date.now() - t0 < 3000 && !B.by.length && !B.bytes("/stopped.txt"), "Stop ends a run that waits for a file, and nothing it wrote is saved", r.text);
  // (one that hangs: its interpreter goes, and the next one has My files too)
  const w = workers;
  await run(`for (;;) {}`, undefined, 500);
  r = await run(`print(read("${M}/notes.md"));`);
  ok(workers > w && r.lines[0] === B.now("/notes.md").trim(), "an interpreter started anew asks for My files again", [workers - w, r.text]);
  // (out of time in the middle of writing a file: what was there stays whole; what the run made is kept)
  const whole = B.now("/notes.md");
  r = await run(`fs.writeFileSync("${M}/partly.txt", "new"); fs.writeFileSync("${M}/notes.md", "the first line of ma"); for (;;) {}`, undefined, 500);
  ok(r.isError && B.now("/notes.md") === whole && B.now("/partly.txt") === "new" && r.text.includes(`[not saved: ${M}/notes.md (the run was stopped`) && r.saved.join() === "browser:/partly.txt", "out of time while it writes a file: the file is as it was, and it says so", [r.text, B.now("/notes.md").slice(0, 60)]);
  // (its interpreter failing by itself in the middle, out of memory say: the same)
  r = await run(`fs.writeFileSync("${M}/notes.md", "the first li"); setTimeout(() => { throw new Error("out of memory"); }, 1); await new Promise(() => {});`, undefined, 20000);
  ok(r.isError && /interpreter failed/.test(r.text) && B.now("/notes.md") === whole && r.text.includes(`[not saved: ${M}/notes.md (the run was stopped`), "an interpreter that fails while it writes a file: likewise", r.text);
}

// ---- a chat without My files: its Python never asks for /cloud
{
  const none = { ...folder, path: "/Agents/e 3", address: "browser:/Agents/e 3/", cloud: () => null };
  const r = await runPython(none, `print(why(() => fs.readdirSync("${CLOUD_ROOT}"))); print(asked.length);`, new AbortController().signal);
  ok(/^ENOENT/.test(r.text.split("\n")[0]) && r.text.split("\n")[1] === "0", "where My files isn't on, /cloud isn't there, and nothing is asked of the page", r.text);
}

// ---- what a run reads is kept only so far: read again after that, and never as another version
{
  const big = {}, n = 6, each = Math.ceil(READ_KEPT / 4);
  for (let i = 0; i < n; i++) big[`/b${i}.bin`] = new Uint8Array(each).fill(i + 1);
  const L = browserLoc(big), c = new PyCloud({ location: () => L, may: () => "write", closed: () => "", folder: "/Agents/z", save: async () => ({ shown: "", ok: true }) });
  const reads = [], read = L.read;
  L.read = async (p) => { reads.push(p); return read(p); };
  const get = async (i) => { const path = `${M}/b${i}.bin`, s = await c["op"]("open", { path }, null); return (await c["op"]("read", { path, fid: s.fid, pos: 0, max: 4 }, null))[0]; };
  const seen = [];
  for (let i = 0; i < n; i++) seen.push(await get(i));
  const kept = [...c["got"].keys()].length;
  reads.length = 0;
  const again = [await get(n - 1), await get(0)];
  ok(seen.join() === "1,2,3,4,5,6" && kept === 4 && again.join() === "6,1" && reads.join() === "/b0.bin", "many large files read in one run: only so much of them is kept, the first read again when it's asked for", { seen, kept, again, reads });
  L.theirs("/b1.bin", "another");
  const other = await get(1).then((x) => `read ${x}`, (e) => e.code);
  ok(other === "ESTALE", "…and one that changed since isn't read as if it were the same", other);
}

// ---- what the model is told
{
  const doc = (l, c) => (c ? withCloud(l) : l).find((t) => t.name === "run_python").doc;
  ok(!doc(PY_TOOLS).includes(CLOUD_ROOT) && !doc(PY_TOOLS_LEAN).includes(CLOUD_ROOT) && /don't work inside Python/.test(doc(PY_TOOLS)), "where My files isn't on, /cloud isn't named");
  ok(doc(PY_TOOLS, true).includes(`open("${M}/data/x.csv")`) && !/don't work inside Python/.test(doc(PY_TOOLS, true)) && doc(PY_TOOLS_LEAN, true).includes(M), "where it is, how to open the person's files", doc(PY_TOOLS, true));
  const err = "FileNotFoundError: [Errno 2] No such file or directory: 'host:/x.csv'";
  ok(hintFor(err, "browser:/Agents/c 1/", true).includes(`below ${M}/`) && !hintFor(err, "browser:/Agents/c 1/").includes(CLOUD_ROOT), "…and an error's hint too");
}
ok(process.env.FRAME ? answered > 100 : answered === 0, `the answers came ${process.env.FRAME ? "through the frame" : "in the requests' own buffers"}`, answered);
setPythonWorker(null);
worker?.terminate();
rmSync(dir, { recursive: true, force: true });
console.log(fails ? `${fails} of ${checks} FAILED` : `${checks}/${checks} passed`);
process.exit(fails ? 1 : 0);
