// ci: web-runner order=616 runner=bun
// My files at /cloud in Claude's and Codex's Linux: om/linux-cloud.ts (the operations of the mounted file system) and
// page/linux-cloud.ts (who is at work, and what they may), over a stand-in for this browser's files and the file tools'
// own save. Checks:
// - a file read, listed and measured; a file read again once it changed; a notebook as its .ipynb, read only;
// - saved when its last writer closed it (once, however many writes), at fsync, before a tool answers, at the turn's end;
//   what a stopped turn was still writing isn't;
// - a file changed meanwhile, also between a program's reading and its writing of it, is never written over: what the program wrote is saved beside it, and the person told;
// - only what the agent made is removed (to the Trash) or renamed; a file written beside and renamed over the old one;
// - within what every chat at work may do; both agents at work: nothing written; each change by the agent that made it.
//   bun web/agents/om/test-om-linux-cloud.mjs
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };
const { LinuxCloud } = await import("./linux-cloud.ts");
const { linuxCloudSide } = await import("../page/linux-cloud.ts");
const { CLOUD_ROOT, MY_FILES_AT } = await import("../../workspace/cloud-at.ts");
const { fileTools } = await import("./file-tools.ts");
const { PAGE_READ_MAX } = await import("./read-format.ts");

let fails = 0, checks = 0;
const ok = (c, what, detail) => { checks++; if (!c) { fails++; console.log("FAIL " + what + (detail !== undefined ? "  " + JSON.stringify(detail)?.slice(0, 900) : "")); } else console.log("ok   " + what); };
const enc = new TextEncoder(), dec = new TextDecoder(), J = JSON.stringify;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
const M = MY_FILES_AT, SETTLE = 40;

/** This browser's files: a write on a sha, a removal or a renaming on one too; `by`: each change. */
function files(start) {
  const f = new Map(Object.entries(start).map(([p, t]) => [p, { bytes: typeof t === "string" ? enc.encode(t) : t, v: 1 }])), dirs = new Set(), subs = new Set();
  let gen = 1;
  const tell = () => { for (const s of subs) s(); };
  const match = async (p, e) => { const x = f.get(p); if (!x || (e?.sha256 && e.sha256 !== await sha(x.bytes))) throw Object.assign(new Error("changed"), { code: "changed" }); return x; };
  const L = {
    id: "browser", label: "This browser", kind: "browser", caps: { history: true, restore: true }, place: { name: "browser" }, by: [], reads: [], before: null,
    writable: () => true, status: () => "online", onChange: (g) => { subs.add(g); return () => subs.delete(g); }, subs,
    async list(d) {
      const pre = d === "/" ? "/" : d + "/", seen = new Map();
      for (const p of dirs) if (p.startsWith(pre) && !p.slice(pre.length).includes("/")) seen.set(p, { path: p, kind: "folder", size: 0, mtime_ms: 5, version: "d" });
      for (const [p, x] of f) if (p.startsWith(pre)) { const rest = p.slice(pre.length), i = rest.indexOf("/"); if (i < 0) seen.set(p, { path: p, kind: "file", size: x.bytes.length, mtime_ms: x.v * 1000, version: String(x.v) }); else seen.set(pre + rest.slice(0, i), { path: pre + rest.slice(0, i), kind: "folder", size: 0, mtime_ms: 5, version: "d" }); }
      return [...seen.values()];
    },
    async read(p) { L.reads.push(p); const x = f.get(p); if (!x) throw Object.assign(new Error("missing"), { code: "missing" }); return { bytes: x.bytes.slice(), version: String(x.v), sha256: await sha(x.bytes) }; },
    async readOut(p) { return { bytes: enc.encode(`{"ipynb of":${J(p)}}`), missing: 0 }; },
    async versions(ps) { return ps.map((p) => (f.has(p) ? { path: p, version: String(f.get(p).v) } : { path: p, missing: true })); },
    async writeIfUnchanged(p, bytes, base, by) {
      if (L.before) { const b = L.before; L.before = null; await b(); }
      const x = f.get(p); if (!x) return { missing: true };
      const now = await sha(x.bytes); if (now !== base) return { conflict: true, current: { version: String(x.v), sha256: now } };
      x.bytes = bytes.slice(); x.v = ++gen; L.by.push(`write ${p} ${by?.author?.actor}`); tell();
      return { ok: true, version: String(x.v), sha256: await sha(bytes) };
    },
    async create(p, bytes, by) { if (f.has(p)) throw Object.assign(new Error(`${p} exists`), { code: "exists" }); f.set(p, { bytes: bytes.slice(), v: ++gen }); L.by.push(`create ${p} ${by?.author?.actor}`); tell(); return { path: p, kind: "file", size: bytes.length, mtime_ms: gen * 1000, version: String(gen) }; },
    async rename(a, b, e) { const x = await match(a, e); if (f.has(b)) throw new Error("exists"); f.delete(a); f.set(b, x); L.by.push(`rename ${a} ${b}`); tell(); },
    async trash(p, e) { if (dirs.delete(p)) { L.by.push(`trash ${p}`); return tell(); } await match(p, e); f.delete(p); L.by.push(`trash ${p}`); tell(); },
    async mkdir(p) { dirs.add(p); L.by.push(`mkdir ${p}`); tell(); },
    async unlink() { throw new Error("never"); },
    theirs(p, t) { f.set(p, { bytes: enc.encode(t), v: ++gen }); tell(); },
    now: (p) => (f.has(p) ? dec.decode(f.get(p).bytes) : null),
    took: () => L.by.splice(0),
  };
  return L;
}
const START = { "/notes.md": "# Notes\n", "/data/x.csv": "a,b\n", "/old.txt": "old\n", "/log.txt": "one\n", "/n.ipynb": J({ cells: [] }), "/Cloud/v1/m.txt": "mounted\n", "/Trash/gone.txt": "gone\n", "/shut/s.txt": "shut\n" };
const saver = (B, actor = "agent:a", may = () => "write") => { const FT = fileTools({ locations: () => [B], author: () => ({ kind: "agent", actor, label: actor, place: "this browser", person: null }), may }); return (p, b, base) => FT.save(`browser:${p}`, b, base); };
/** A mounted file system over `B`, and its operations by name: the value or bytes answered, or the error's code. */
function open(B, over = {}) {
  const told = [], c = new LinuxCloud({ location: () => B, may: () => "write", closed: () => "off", folder: null, save: saver(B), ...over }, (t) => told.push(t), SETTLE);
  const op = async (name, args, body) => { const r = await c.serve(name, args, body); return "code" in r ? r.code : "bytes" in r ? dec.decode(r.bytes) : r.value; };
  const put = async (p, t) => { const { h } = await op("create", { path: M + p }); await op("write", { h, pos: 0 }, enc.encode(t)); await op("close", { h }); };
  const cat = async (p) => { const o = await op("open", { path: M + p, write: false, trunc: false }); if (typeof o === "string") return o; const t = await op("read", { h: o.h, pos: 0, max: 1 << 20 }); await op("close", { h: o.h }); return t; };
  return { c, op, put, cat, told };
}

try {
  { // ---- looking and reading
    const B = files(START), { op, cat, c } = open(B);
    const ls = async (p) => { const l = await op("list", { path: p }); return Array.isArray(l) ? l.map((e) => e.name + (e.folder ? "/" : "")).sort().join() : l; };
    ok((await ls(CLOUD_ROOT)) === "My files/" && (await ls(M)) === "Cloud/,data/,log.txt,n.ipynb,notes.md,old.txt,shut/" && (await ls(M + "/Trash")) === "ENOENT", "/cloud has My files, and it what is in it, never the Trash", [await ls(CLOUD_ROOT), await ls(M), await ls(M + "/Trash")]);
    const s = await op("stat", { path: M + "/notes.md" });
    ok(s.kind === "file" && s.size === 8 && s.ro === false && (await op("stat", { path: M + "/no" })) === "ENOENT" && (await op("stat", { path: M })).kind === "folder", "a file's size; a name that isn't there", s);
    ok((await cat("/notes.md")) === "# Notes\n" && (await cat("/Cloud/v1/m.txt")) === "mounted\n", "a file read; one of a mounted volume too");
    const nb = await op("stat", { path: M + "/n.ipynb" }), text = await cat("/n.ipynb");
    ok(nb.ro && text === `{"ipynb of":"/n.ipynb"}` && nb.size === text.length && (await op("open", { path: M + "/n.ipynb", write: true, trunc: true })) === "EACCES", "a notebook is its .ipynb, with that size, and only read", [nb, text]);
    B.theirs("/notes.md", "# Later\n");
    c.fresh();
    ok((await cat("/notes.md")) === "# Later\n" && (await op("stat", { path: M + "/notes.md" })).mtime !== s.mtime, "read again once My files changed");
    ok((await op("read", { h: 999999, pos: 0, max: 1 })) === "ESTALE" && (await op("chmod", {})) === "EINVAL" && !B.took().length, "a file that isn't open, an operation there isn't: refused; and nothing was changed by reading");
  }
  { // ---- writing: when it is saved, and how often
    const B = files(START), { op, put, cat, c } = open(B);
    const { h } = await op("create", { path: M + "/new.txt" });
    for (let i = 0; i < 5; i++) await op("write", { h, pos: i * 2 }, enc.encode(i + "\n"));
    await sleep(SETTLE * 3);
    ok(B.now("/new.txt") === null && (await cat("/new.txt")) === "0\n1\n2\n3\n4\n", "a file being written isn't saved yet; the rest of Linux reads it as it is");
    await op("close", { h });
    await sleep(SETTLE * 4);
    ok(B.now("/new.txt") === "0\n1\n2\n3\n4\n" && J(B.took()) === J(["create /new.txt agent:a"]), "its writer closed it: saved, once", B.by);
    const a = await op("open", { path: M + "/log.txt", write: true, trunc: false });
    await op("write", { h: a.h, pos: 4 }, enc.encode("two\n"));
    ok((await op("sync", { h: a.h })) === null && B.now("/log.txt") === "one\ntwo\n", "fsync: saved before it answers", B.now("/log.txt"));
    await op("write", { h: a.h, pos: 8 }, enc.encode("three\n"));
    await op("close", { h: a.h });
    await c.flush();
    ok(B.now("/log.txt") === "one\ntwo\nthree\n" && J(B.took()) === J(["write /log.txt agent:a", "write /log.txt agent:a"]), "flush: what was closed is saved at once, over the version it saved before", B.now("/log.txt"));
    const same = await op("open", { path: M + "/notes.md", write: true, trunc: true });
    await op("write", { h: same.h, pos: 0 }, enc.encode("# Notes\n"));
    await op("close", { h: same.h });
    await c.flush();
    ok(!B.took().length, "written as it was: not saved again");
    await op("truncate", { path: M + "/log.txt", size: 3 });
    await c.flush();
    ok(B.now("/log.txt") === "one", "truncated by its name");
    B.took();
    ok((await op("write", { h: (await op("open", { path: M + "/old.txt", write: false, trunc: false })).h, pos: 0 }, enc.encode("x"))) === "EBADF", "opened to read: not written");
    const big = await op("create", { path: M + "/big.bin" });
    ok((await op("write", { h: big.h, pos: PAGE_READ_MAX }, enc.encode("x"))) === "EFBIG" && (await op("size", { h: big.h, size: 2 ** 40 })) === "EFBIG", "never larger than what is saved here");
    await op("close", { h: big.h });
    await c.flush(); B.took();
    await put("/a.txt", "a");
    await c.end(false);
    ok(B.now("/a.txt") === "a" && (await op("stat", { path: M + "/a.txt" })) === "EBADF", "the turn's end: what was closed is saved, and nothing more is answered");
  }
  { // ---- the turn's end with a file still being written
    for (const stopped of [false, true]) {
      const B = files(START), { op, c } = open(B);
      const { h } = await op("open", { path: M + "/old.txt", write: true, trunc: true });
      await op("write", { h, pos: 0 }, enc.encode("half"));
      await c.end(stopped);
      ok(B.now("/old.txt") === (stopped ? "old\n" : "half"), stopped ? "a turn stopped: a file it was still writing stays as it was" : "a turn that ended: a file still open is saved as it is", B.now("/old.txt"));
    }
  }
  { // ---- a turn stopped while another goes on: what is open to write may be cut in the middle
    const B = files(START), { op, put, c, told } = open(B);
    const half = await op("open", { path: M + "/old.txt", write: true, trunc: true });
    await op("write", { h: half.h, pos: 0 }, enc.encode("the first li"));
    const made = await op("create", { path: M + "/report.txt" });
    await op("write", { h: made.h, pos: 0 }, enc.encode("some"));
    const idle = await op("open", { path: M + "/data/x.csv", write: true, trunc: false });
    await put("/whole.txt", "all of it");
    c.stopping(true);
    const later = await op("open", { path: M + "/log.txt", write: true, trunc: true });
    await op("write", { h: later.h, pos: 0 }, enc.encode("l"));
    c.stopping(false);
    ok((await op("sync", { h: half.h })) === "ESTALE" && B.now("/old.txt") === "old\n", "open to write as a turn is stopped: its fsync doesn't save it over what is there");
    for (const { h } of [half, made, later, idle]) await op("close", { h });
    await c.flush();
    ok(B.now("/old.txt") === "old\n" && B.now("/old (from Linux).txt") === "the first li" && B.now("/log.txt") === "one\n" && B.now("/log (from Linux).txt") === "l", "…nor its end: the file is as it was, what was written is beside it; one opened before the turn's end likewise", (await B.list("/")).map((e) => e.path));
    ok(B.now("/report.txt") === "some" && B.now("/whole.txt") === "all of it", "one it was making is kept, and one it had finished");
    ok(told.length === 3 && told.filter((t) => /is as it was: a turn was stopped/.test(t)).length === 2 && told.some((t) => /^report\.txt may be unfinished/.test(t)), "the person is told of each", told);
    for (const p of ["/old.txt", "/data/x.csv"]) { const { h } = await op("open", { path: M + p, write: true, trunc: true }); await op("write", { h, pos: 0 }, enc.encode("new")); await op("close", { h }); }
    await c.flush();
    ok(B.now("/old.txt") === "new" && B.now("/data/x.csv") === "new", "opened after that: written as ever", [B.now("/old.txt"), B.now("/data/x.csv")]);
    // (written beside and being renamed over, still open)
    const t = await op("create", { path: M + "/n.tmp" });
    await op("write", { h: t.h, pos: 0 }, enc.encode("par"));
    c.stopping(true); c.stopping(false);
    await op("rename", { from: M + "/n.tmp", to: M + "/notes.md" });
    await op("close", { h: t.h }); await c.flush();
    ok(B.now("/notes.md") === "# Notes\n" && B.now("/notes (from Linux).md") === "par", "renamed while it is still being written: likewise under its new name", B.now("/notes.md"));
    const w = await op("create", { path: M + "/w.tmp" });
    await op("write", { h: w.h, pos: 0 }, enc.encode("# All\n"));
    c.stopping(true); c.stopping(false);
    await op("close", { h: w.h });
    await op("rename", { from: M + "/w.tmp", to: M + "/notes.md" });
    await c.flush();
    ok(B.now("/notes.md") === "# All\n", "closed, and then renamed over another: its program went on to the end, so that is saved", B.now("/notes.md"));
  }
  { // ---- changed by someone else meanwhile
    const B = files(START), { op, c, told } = open(B);
    const { h } = await op("open", { path: M + "/old.txt", write: true, trunc: true });
    await op("write", { h, pos: 0 }, enc.encode("the agent's"));
    B.theirs("/old.txt", "the person's");
    await op("close", { h });
    await c.flush();
    ok(B.now("/old.txt") === "the person's" && B.now("/old (from Linux).txt") === "the agent's" && told.length === 1 && /old\.txt was changed/.test(told[0]) && /old \(from Linux\)\.txt/.test(told[0]), "never over a version it hadn't: saved beside it, and the person is told", [B.now("/old.txt"), told]);
    const x = await op("create", { path: M + "/made.txt" });
    await op("write", { h: x.h, pos: 0 }, enc.encode("mine"));
    B.theirs("/made.txt", "theirs");
    const r = await op("sync", { h: x.h });
    await op("close", { h: x.h });
    await c.flush();
    ok(r === "ESTALE" && B.now("/made.txt") === "theirs" && B.now("/made (from Linux).txt") === "mine", "…nor over a file made at its name meanwhile; its fsync says so", [r, B.now("/made (from Linux).txt")]);
  }
  { // ---- changed since a program read it: what it makes of that isn't written over the change
    const B = files(START), { op, put, cat, c, told } = open(B);
    const over = async (p, t) => { const { h } = await op("open", { path: M + p, write: true, trunc: true }); await op("write", { h, pos: 0 }, enc.encode(t)); await op("close", { h }); await c.flush(); };
    const person = (p, t) => { B.theirs(p, t); c.fresh(); };
    await cat("/old.txt");
    person("/old.txt", "the person's");
    await over("/old.txt", "of the old one");
    ok(B.now("/old.txt") === "the person's" && B.now("/old (from Linux).txt") === "of the old one" && told.length === 1, "read, then changed by the person, then written: saved beside it", [B.now("/old.txt"), told]);
    await over("/old.txt", "of the old one, again");
    ok(B.now("/old.txt") === "the person's" && B.now("/old (from Linux).txt") === "of the old one, again" && B.now("/old (from Linux) 2.txt") === null && told.length === 1, "…and again: in that same file", (await B.list("/")).map((e) => e.path));
    await cat("/old.txt");
    await over("/old.txt", "of the person's");
    ok(B.now("/old.txt") === "of the person's", "…until it is read as it is now", B.now("/old.txt"));
    await cat("/notes.md");
    person("/notes.md", "# Mine\n");
    await put("/notes.tmp", "# Notes, edited\n");
    await op("rename", { from: M + "/notes.tmp", to: M + "/notes.md" });
    await c.flush();
    ok(B.now("/notes.md") === "# Mine\n" && B.now("/notes (from Linux).md") === "# Notes, edited\n", "…a file renamed over it likewise", B.now("/notes.md"));
    await put("/out.csv", "1"); await c.flush();
    person("/out.csv", "1, checked");
    await op("truncate", { path: M + "/out.csv", size: 0 });
    await over("/out.csv", "2");
    ok(B.now("/out.csv") === "1, checked" && B.now("/out (from Linux).csv") === "2", "…and one the agent made, which the person changed", B.now("/out.csv"));
    await cat("/data/x.csv");
    person("/data/x.csv", "a,b\n3,4\n");
    const e = await op("open", { path: M + "/data/x.csv", write: true, trunc: false });
    await op("size", { h: e.h, size: 0 }); await op("write", { h: e.h, pos: 0 }, enc.encode("a\n")); await op("close", { h: e.h }); await c.flush();
    ok(B.now("/data/x.csv") === "a,b\n3,4\n" && B.now("/data/x (from Linux).csv") === "a\n", "…and one emptied once it is open", B.now("/data/x.csv"));
    await cat("/log.txt");
    person("/log.txt", "one\nmine\n");
    const a = await op("open", { path: M + "/log.txt", write: true, trunc: false });
    await op("write", { h: a.h, pos: 9 }, enc.encode("two\n")); await op("close", { h: a.h }); await c.flush();
    ok(B.now("/log.txt") === "one\nmine\ntwo\n", "added to: what is there now is kept, and that is its next version", B.now("/log.txt"));
    const big = "x".repeat(10), r = (person("/two.txt", big), await op("open", { path: M + "/two.txt", write: false, trunc: false }));
    await op("read", { h: r.h, pos: 0, max: 5 });
    person("/two.txt", "y".repeat(10));
    ok((await op("read", { h: r.h, pos: 5, max: 5 })) === "yyyyy", "changed while it is read: the rest is what is there now");
    await over("/two.txt", "xxxxxyyyyy");
    ok(B.now("/two.txt") === "y".repeat(10), "…but what is made of the two isn't written over it", B.now("/two.txt"));
  }
  { // ---- what went beside a file: the version it came from, and never written over by another text
    const B = files({ "/notes.txt": "one\n" }), { c, op, put, cat, told } = open(B), over = async (t) => { await op("create", { path: `${M}/notes.txt.tmp` }).then(async ({ h }) => { await op("write", { h, pos: 0 }, enc.encode(t)); await op("close", { h }); }); return op("rename", { from: `${M}/notes.txt.tmp`, to: `${M}/notes.txt` }); };
    B.onChange(() => c.fresh());
    const add = async (t) => { const { h } = await op("open", { path: `${M}/notes.txt`, write: true, trunc: false }), { size } = await op("fstat", { h }); await op("write", { h, pos: size }, enc.encode(t)); await op("close", { h }); };
    await add("agent 1\n");
    const read = await cat("/notes.txt");
    B.theirs("/notes.txt", "one\nperson 1\n");
    await c.flush();
    ok(read === "one\nagent 1\n" && B.now("/notes (from Linux).txt") === read, "what a program wrote and another read is saved beside the person's change", B.now("/notes (from Linux).txt"));
    await over(read + "agent 2\n");
    await c.flush();
    ok(B.now("/notes.txt") === "one\nperson 1\n" && B.now("/notes (from Linux).txt") === "one\nagent 1\nagent 2\n", "a program's text kept beside the person's keeps the version it came from: what the other made of it goes there too", [B.now("/notes.txt"), B.now("/notes (from Linux).txt")]);
    const next = await cat("/notes.txt");
    B.theirs("/notes.txt", "one\nperson 1\nperson 2\n");
    await over(next + "agent 3\n");
    await c.flush();
    ok(B.now("/notes.txt") === "one\nperson 1\nperson 2\n" && B.now("/notes (from Linux).txt") === "one\nagent 1\nagent 2\n" && B.now("/notes (from Linux) (2).txt") === "one\nperson 1\nagent 3\n" && told.length === 2, "another text to be kept beside it: a file of its own, the first as it was", (await B.list("/")).map((e) => [e.path, B.now(e.path)]));

    // (closed by one program, open in another as it is saved)
    await cat("/notes.txt");
    await add("agent 4\n");
    const { h } = await op("open", { path: `${M}/notes.txt`, write: true, trunc: false });
    B.theirs("/notes.txt", "person 3\n");
    await c.flush();
    const { size } = await op("fstat", { h });
    await op("write", { h, pos: size }, enc.encode("agent 5\n"));
    await op("close", { h });
    await c.flush();
    ok(B.now("/notes.txt") === "person 3\n" && B.now("/notes (from Linux) (3).txt") === "one\nperson 1\nperson 2\nagent 4\nagent 5\n", "a program that has it open meanwhile writes on in the file beside it", (await B.list("/")).map((e) => [e.path, B.now(e.path)]));

    for (let i = 0; i < 25; i++) { const x = await op("open", { path: `${M}/notes.txt`, write: true, trunc: true }); await op("write", { h: x.h, pos: 0 }, enc.encode(`round ${i};`)); await op("close", { h: x.h }); await c.flush(); }
    const beside = (await B.list("/")).filter((e) => /from Linux/.test(e.path));
    ok(B.now("/notes.txt") === "person 3\n" && beside.length === 20 && beside.some((e) => B.now(e.path) === "round 24;") && beside.some((e) => /agent 1/.test(B.now(e.path))), "written over and over, never read again: twenty files at most, the last text in the last", beside.length);
  }
  { // ---- names
    const B = files(START), { op, put, c } = open(B);
    const r = [await op("remove", { path: M + "/old.txt" }), await op("rename", { from: M + "/old.txt", to: M + "/moved.txt" }), await op("remove", { path: M + "/data" })];
    ok(J(r) === J(["EACCES", "EACCES", "EACCES"]) && !B.took().length, "what was there before isn't removed or renamed", r);
    // (as an editor saves: written beside, then renamed over the old one)
    await put("/old.txt.tmp", "edited");
    ok((await op("rename", { from: M + "/old.txt.tmp", to: M + "/old.txt" })) === null, "a file of its own renamed over one that was there");
    await c.flush();
    ok(B.now("/old.txt") === "edited" && B.now("/old.txt.tmp") === null && J(B.took()) === J(["write /old.txt agent:a"]), "…is one new version of that one", B.by);
    await put("/m.txt", "m"); await c.flush();
    ok((await op("rename", { from: M + "/m.txt", to: M + "/m2.txt" })) === null && B.now("/m2.txt") === "m" && B.now("/m.txt") === null, "one it made and saved: renamed");
    ok((await op("remove", { path: M + "/m2.txt" })) === null && B.now("/m2.txt") === null && B.took().at(-1) === "trash /m2.txt", "…and removed, to the Trash");
    await put("/k.txt", "k"); await c.flush();
    B.theirs("/k.txt", "the person's now"); c.fresh();
    ok((await op("remove", { path: M + "/k.txt" })) === "EACCES" && B.now("/k.txt") === "the person's now", "one it made that the person changed since: not removed");
    B.took();
    ok((await op("mkdir", { path: M + "/dir" })) === null && (await op("mkdir", { path: M + "/dir" })) === "EEXIST" && (await op("mkdir", { path: M + "/no/dir" })) === "ENOENT", "a folder made; not twice, nor in one that isn't there");
    await put("/dir/f.txt", "f"); await c.flush();
    ok((await op("remove", { path: M + "/dir" })) === "ENOTEMPTY" && (await op("remove", { path: M + "/dir/f.txt" })) === null && (await op("remove", { path: M + "/dir" })) === null, "…removed once it is empty");
    ok((await op("create", { path: M + "/Cloud/v1/x.txt" })) === "EACCES" && (await op("create", { path: M + "/Trash/x.txt" })) === "ENOENT" && (await op("create", { path: CLOUD_ROOT + "/x.txt" })) === "EACCES" && (await op("create", { path: M + "/old.txt" })) === "EEXIST", "nothing made in a mounted volume, in the Trash or beside My files, nor over a file that is there");
  }
  { // ---- the page's side: who is at work, and what they may
    const B = files(START), level = {}, made = [], told = [];
    let on = true;
    const side = linuxCloudSide({
      on: () => on, mine: () => B, may: (chat, _l, p) => (p.startsWith("/shut") && chat === "one" ? "off" : level[chat] ?? "write"), how: () => "Ask.", told: (t) => told.push(t),
      save: (by, p, b, base) => saver(B, by.actor)(p, b, base), make: async (...a) => { const c = new LinuxCloud(...a); made.push(c); return c; },
    });
    const claude = { chat: "one", agent: "claude", actor: "agent:claude-in-browser" }, codex = { chat: "two", agent: "codex", actor: "agent:codex-in-browser" }, claude2 = { ...claude, chat: "three" };
    const op = async (who, name, args, body) => { const r = await side.op({ op: name, args, ...(body ? { body: enc.encode(body) } : {}) }, who); return "code" in r ? r.code : "bytes" in r ? dec.decode(r.bytes) : r.value; };
    const write = async (who, p, t) => { const o = await op(who, "create", { path: M + p }); if (typeof o === "string") return o; const w = await op(who, "write", { h: o.h, pos: 0 }, t); await op(who, "close", { h: o.h }); return w ?? "done"; };
    ok((await write([claude], "/c.txt", "c")) === "done", "an agent at work writes");
    ok((await op([claude, codex], "stat", { path: M + "/c.txt" })).ro && J(B.took()) === J(["create /c.txt agent:claude-in-browser"]), "another agent starts: what was written before is saved first, by the one that wrote it", B.by);
    ok((await write([claude, codex], "/d.txt", "d")) === "EACCES" && (await op([claude, codex], "stat", { path: M + "/notes.md" })).ro, "both agents at work: read, never written");
    side.ended(false, [codex]);
    ok(made.length === 1 && (await write([codex], "/d.txt", "d")) === "done", "one of them alone again: it writes");
    await side.flush();
    ok(J(B.took()) === J(["create /d.txt agent:codex-in-browser"]), "…credited to it", B.by);
    ok((await write([claude, claude2], "/e.txt", "e")) === "done", "two chats of one agent: written");
    await side.flush(); B.took();
    ok((await op([claude2], "stat", { path: M + "/shut/s.txt" })).size === 5 && (await op([claude, claude2], "stat", { path: M + "/shut/s.txt" })) === "ENOENT", "a folder off for one chat at work: there for neither");
    level.three = "read";
    ok((await write([claude, claude2], "/f.txt", "f")) === "EACCES" && (await write([claude], "/f.txt", "f")) === "done", "one of the chats only reads: nothing is written while it works");
    level.one = "write";
    const w = await op([claude], "open", { path: M + "/f.txt", write: true, trunc: false });
    level.one = "read";
    ok((await op([claude], "write", { h: w.h, pos: 0 }, "g")) === "EACCES" && (await op([claude], "size", { h: w.h, size: 0 })) === "EACCES", "turned to reading while a file is open to write: not written from then on");
    level.one = "write";
    level.three = "off";
    ok((await op([claude2], "stat", { path: M + "/notes.md" })) === "EACCES" && (await op([claude2], "list", { path: CLOUD_ROOT })).length === 0, "My files off for the chat: nothing is there");
    level.three = "write";
    const was = await op([claude], "stat", { path: M + "/notes.md" });
    B.theirs("/notes.md", "# New\n");
    await sleep(5);
    const n = await op([claude], "open", { path: M + "/notes.md", write: false, trunc: false });
    ok((await op([claude], "read", { h: n.h, pos: 0, max: 100 })) === "# New\n" && was.size === 8 && (await op([claude], "stat", { path: M + "/notes.md" })).size === 6, "changed by the person: measured and read as it is now");
    // (Stop for one of two chats: said to the one file system they share, also when that is made only then)
    const x = await op([claude, claude2], "open", { path: M + "/old.txt", write: true, trunc: true });
    await op([claude, claude2], "write", { h: x.h, pos: 0 }, "hal");
    side.stopping();
    await op([claude2], "close", { h: x.h });
    side.ended(true, [claude2], false);
    await side.flush();
    ok(B.now("/old.txt") === "old\n" && B.now("/old (from Linux).txt") === "hal", "one of two chats stopped in the middle of a file: it is as it was", B.now("/old.txt"));
    side.stopping(); side.stopping();
    side.ended(true, [], true);
    ok((await op([claude2], "stat", { path: M + "/old.txt" })).size === 4 && made.length === 1, "two stopped at once: the file system goes with the last");
    side.ended(false, [], false);
    await sleep(20);
    side.stopping();
    const y = await op([claude], "open", { path: M + "/log.txt", write: true, trunc: true });
    await op([claude], "write", { h: y.h, pos: 0 }, "h"); await op([claude], "close", { h: y.h }); await side.flush();
    side.ended(true, [claude], false);
    const again = async (t) => { const z = await op([claude], "open", { path: M + "/data/x.csv", write: true, trunc: true }); await op([claude], "write", { h: z.h, pos: 0 }, t); await op([claude], "close", { h: z.h }); await side.flush(); return B.now("/data/x.csv") === t; };
    ok(await again("1"), "…and once that turn is over, files are written as ever", B.now("/data/x.csv"));
    ok(made.length === 2 && B.now("/log.txt") === "one\n", "made while a turn is being stopped: it knows", [made.length, B.now("/log.txt")]);
    side.ended(false, [], false);
    await sleep(20);
    side.stopping(); side.ended(true, [], false);
    ok(await again("2"), "…also in the next turn, after the only one was stopped", B.now("/data/x.csv"));
    side.ended(false, [], false);
    await sleep(20);
    ok(B.subs.size === 0 && (await op([claude], "read", { h: n.h, pos: 0, max: 100 })) === "ESTALE" && made.length === 4, "the last turn over: let go of, and a file left open is no longer that one in the next", [B.subs.size, made.length]);
    on = false;
    ok((await op([claude], "stat", { path: M + "/notes.md" })) === "EACCES", "My files turned off, or another account's: nothing is there");
  }
} catch (e) { fails++; console.log("FAIL the run threw: " + String(e?.stack ?? e).slice(0, 700)); }
console.log(fails ? `${fails} of ${checks} FAILED` : `${checks}/${checks} passed`);
process.exit(fails ? 1 : 0);
