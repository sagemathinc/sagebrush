// A stand-in for this browser's files, the file tools' own save over it, and the file system Linux has at /cloud
// (linux-cloud.ts) over both: for test-om-linux-cloud.mjs and test-om-linux-cloud-random.mjs.
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };
const { LinuxCloud } = await import("./linux-cloud.ts");
const { MY_FILES_AT } = await import("../../workspace/cloud-at.ts");
const { fileTools } = await import("./file-tools.ts");

export const enc = new TextEncoder(), dec = new TextDecoder(), J = JSON.stringify;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
export const M = MY_FILES_AT, SETTLE = 40;

/** This browser's files: a write on a sha, a removal or a renaming on one too (each at once, as the real ones); `by`: each change. */
export function files(start) {
  const f = new Map(Object.entries(start).map(([p, t]) => [p, { bytes: typeof t === "string" ? enc.encode(t) : t, v: 1 }])), dirs = new Set(), subs = new Set();
  let gen = 1;
  const tell = () => { for (const s of subs) s(); };
  const match = async (p, e) => { const x = f.get(p), v = x?.v; if (!x || (e?.sha256 && e.sha256 !== await sha(x.bytes)) || f.get(p) !== x || x.v !== v) throw Object.assign(new Error("changed"), { code: "changed" }); return x; };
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
      const v = x.v, now = await sha(x.bytes); if (now !== base || f.get(p) !== x || x.v !== v) return { conflict: true, current: { version: String(x.v), sha256: now } };
      x.bytes = bytes.slice(); x.v = ++gen; L.by.push(`write ${p} ${by?.author?.actor}`); tell();
      return { ok: true, version: String(x.v), sha256: await sha(bytes) };
    },
    async create(p, bytes, by) { if (f.has(p)) throw Object.assign(new Error(`${p} exists`), { code: "exists" }); f.set(p, { bytes: bytes.slice(), v: ++gen }); L.by.push(`create ${p} ${by?.author?.actor}`); tell(); return { path: p, kind: "file", size: bytes.length, mtime_ms: gen * 1000, version: String(gen) }; },
    async rename(a, b, e) { const x = await match(a, e); if (f.has(b)) throw new Error("exists"); f.delete(a); f.set(b, x); L.by.push(`rename ${a} ${b}`); tell(); },
    async trash(p, e) { if (dirs.delete(p)) { L.by.push(`trash ${p}`); return tell(); } await match(p, e); f.delete(p); L.by.push(`trash ${p}`); tell(); },
    async mkdir(p) { dirs.add(p); L.by.push(`mkdir ${p}`); tell(); },
    async unlink() { throw new Error("never"); },
    theirs(p, t) { const x = f.get(p) ?? {}; x.bytes = enc.encode(t); x.v = ++gen; f.set(p, x); tell(); },
    theirMove(a, b) { const x = f.get(a); f.delete(a); if (b) f.set(b, x); tell(); }, all: () => [...f].map(([p, x]) => [p, dec.decode(x.bytes)]),
    now: (p) => (f.has(p) ? dec.decode(f.get(p).bytes) : null),
    took: () => L.by.splice(0),
  };
  return L;
}
export const START = { "/notes.md": "# Notes\n", "/data/x.csv": "a,b\n", "/old.txt": "old\n", "/log.txt": "one\n", "/n.ipynb": J({ cells: [] }), "/Cloud/v1/m.txt": "mounted\n", "/Trash/gone.txt": "gone\n", "/shut/s.txt": "shut\n" };
export const saver = (B, actor = "agent:a", may = () => "write") => { const FT = fileTools({ locations: () => [B], author: () => ({ kind: "agent", actor, label: actor, place: "this browser", person: null }), may }); return (p, b, base) => FT.save(`browser:${p}`, b, base); };
/** A mounted file system over `B`, and its operations by name: the value or bytes answered, or the error's code. */
export function open(B, over = {}) {
  const told = [], c = new LinuxCloud({ location: () => B, may: () => "write", closed: () => "off", folder: null, save: saver(B), ...over }, (t) => told.push(t), SETTLE);
  const op = async (name, args, body) => { const r = await c.serve(name, args, body); return "code" in r ? r.code : "bytes" in r ? dec.decode(r.bytes) : r.value; };
  const put = async (p, t) => { const { h } = await op("create", { path: M + p }); await op("write", { h, pos: 0 }, enc.encode(t)); await op("close", { h }); };
  const cat = async (p) => { const o = await op("open", { path: M + p, write: false, trunc: false }); if (typeof o === "string") return o; const t = await op("read", { h: o.h, pos: 0, max: 1 << 20 }); await op("close", { h: o.h }); return t; };
  return { c, op, put, cat, told };
}
