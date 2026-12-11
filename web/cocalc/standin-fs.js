// A stand-in for the page's fs calls on CoCalc's existing fs API (plan v3.26 section 2.6; CoCalc's page fs wire spec v1,
// Dec 11 2026), in memory and at the fs-calls level only (no socket details): what web/cocalc/conat-wire.js's
// `connectWire` and `fsCalls(wire, projectId)` give the adapter (web/cocalc/fs-files.js), so the adapter and the
// page-contract suite (web/cocalc/project-files-contract.mjs) run before the transport lands.
//
//   const s = standinFs({ files: {path: string | Uint8Array}, readOnly: (token) => boolean })
//   const wire = s.connectWire({address, token}); const fs = s.fsCalls(wire, projectId)
//
// The calls (everything else, a plain writeFile among them, is refused EACCES): readFile(path) -> Uint8Array;
// stat/lstat(path) -> {size, mtimeMs (a sub-millisecond float), ino, mode} (the type in mode's S_IFMT bits);
// readdir(path, {withFileTypes: true}) -> [{name, parentPath, path, type}] (libuv: 1 file, 2 folder, 3 link; dot entries
// included, as fs gives them); exists(path); writeFile(path, {data, sha256}) (the CAS: ETAG_MISMATCH if the file changed
// or is missing); writeFile(path, {data, create: true}) (EEXIST if the path exists); move(from, to, {overwrite: false})
// (EEXIST if `to` exists; a folder into itself EINVAL); mkdir(path, {recursive: true}); unlink(path) (a file only, only
// under the trash: a folder is EISDIR); rm(path, {recursive: true}) (only strictly under the trash, never the trash
// itself: EACCES elsewhere). Answers are null where the spec says so.
// Paths are home-relative: no leading "/", no "", "." or ".." segment, no NUL or control characters; a dot segment only
// on the way to or under .local/share/sagebrush/ (EACCES otherwise); "." alone is the top. No size cap; the quota
// (s.quota(bytes)) answers EDQUOT. A write call (writeFile, move, mkdir, unlink, rm) on a read-only token is refused
// READ_ONLY before touching anything.
// Each call runs alone (one at a time), so the CAS is atomic.
//
// Its controls (not part of the surface): s.fail(code, {times, verbs, retry_after_ms}) refuses the next calls with that
// code; s.expire(token) -> TOKEN_EXPIRED; s.stale(address) -> PLACEMENT_STALE; s.hang({verbs, times}) leaves the next
// calls unanswered until their wire closes (then rejected with no code, as a dropped connection is); s.hold({verbs,
// times}) / s.release(); s.disconnect() / s.reconnect() (calls rejected with no code while down); s.calls ({verb, token,
// address, projectId, args}); s.timeouts (each withTimeout's ms); s.wires ({opts, closed, projects}); s.disk (path -> {bytes, mtimeMs, ino}); s.touch(path,
// bytes) as another writer.

export const ALLOWED_DOT = ".local/share/sagebrush/";
export const TRASH = ".local/share/sagebrush/trash/";
const WRITE_VERBS = new Set(["writeFile", "move", "mkdir", "unlink", "rm"]);
const S_IFDIR = 0o040000, S_IFREG = 0o100000;

export class FsError extends Error {
  constructor(code, message, extra = {}) { super(message ?? String(code)); this.code = code; Object.assign(this, extra); }
}

async function sha256Hex(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** An in-memory project behind the fs surface. o: { files, readOnly (token -> boolean), setTimer, clearTimer } (the
 *  timers for withTimeout(ms); default setTimeout/clearTimeout). */
export function standinFs(o = {}) {
  const enc = new TextEncoder();
  const readOnly = o.readOnly ?? ((t) => typeof t === "string" && t.startsWith("ro"));
  const disk = new Map(); // path -> {bytes, mtimeMs, ino}
  const folders = new Map([["", { mtimeMs: 1, ino: 1 }]]);
  let ino = 1000, tick = 0, quota = Infinity;
  const stampMs = () => Date.now() + (tick += 1) / 1000; // (a sub-millisecond float, as Stats.mtimeMs is)
  const parentOf = (p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
  const addFolder = (p) => { if (!folders.has(p)) folders.set(p, { mtimeMs: stampMs(), ino: ++ino }); };
  const addParents = (p) => { const chain = []; for (let q = parentOf(p); q !== "" && !folders.has(q); q = parentOf(q)) chain.unshift(q); chain.forEach(addFolder); };
  const used = () => [...disk.values()].reduce((n, f) => n + f.bytes.length, 0);
  const put = (p, bytes, keepIno) => { const f = { bytes, mtimeMs: stampMs(), ino: keepIno ?? ++ino }; disk.set(p, f); return f; };
  for (const [p, v] of Object.entries(o.files ?? {})) { addParents(p); put(p, typeof v === "string" ? enc.encode(v) : v); }

  const setTimer = o.setTimer ?? ((f, ms) => setTimeout(f, ms));
  const clearTimer = o.clearTimer ?? ((t) => clearTimeout(t));
  const s = { calls: [], wires: [], disk, timeouts: [] };
  let chain = Promise.resolve();
  const serial = (fn) => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };
  let failing = null, hanging = null, holding = null, down = false;
  const expired = new Set(), staleUrls = new Set(), held = [];
  s.fail = (code, { times = 1, verbs, retry_after_ms } = {}) => { failing = { code, times, verbs, retry_after_ms }; };
  s.expire = (token) => expired.add(token);
  s.stale = (url) => staleUrls.add(url);
  s.hang = ({ times = 1, verbs } = {}) => { hanging = { times, verbs }; };
  s.hold = ({ times = 1, verbs } = {}) => { holding = { times, verbs }; };
  s.release = () => { for (const r of held.splice(0)) r(); };
  s.disconnect = () => { down = true; };
  s.reconnect = () => { down = false; };
  s.quota = (bytes) => { quota = bytes; };
  s.touch = (p, bytes) => { addParents(p); const f = disk.get(p); put(p, typeof bytes === "string" ? enc.encode(bytes) : bytes, f?.ino); };
  const take = (rule, verb) => {
    if (!rule || rule.times <= 0 || (rule.verbs && !rule.verbs.includes(verb))) return false;
    rule.times--;
    return true;
  };

  const E = (code, message) => new FsError(code, message);
  const norm = (p, { top = false } = {}) => {
    if (typeof p !== "string" || p.length > 4096 || /[\x00-\x1f\x7f]/.test(p)) throw E("EACCES", "a malformed path");
    if (top && (p === "." || p === "")) return "";
    if (p === "" || p.startsWith("/") || p.endsWith("/")) throw E("EACCES", "a malformed path");
    const segs = p.split("/");
    if (segs.some((x) => x === "" || x === "." || x === "..")) throw E("EACCES", "a malformed path");
    if (segs.some((x) => x.startsWith(".")) && !`${p}/`.startsWith(ALLOWED_DOT) && !ALLOWED_DOT.startsWith(`${p}/`)) throw E("EACCES", "a dot path");
    return p;
  };
  const under = (p, base) => p === base || p.startsWith(`${base}/`);
  const exists = (p) => disk.has(p) || folders.has(p);
  const stats = (rec, dir) => ({ size: dir ? 0 : rec.bytes.length, mtimeMs: rec.mtimeMs, ino: rec.ino, mode: (dir ? S_IFDIR : S_IFREG) | 0o644 });
  const statOf = (p) => {
    if (disk.has(p)) return stats(disk.get(p), false);
    if (folders.has(p)) return stats(folders.get(p), true);
    throw E("ENOENT", "no such file or folder");
  };
  const touchFolder = (p) => { const f = folders.get(p); if (f) f.mtimeMs = stampMs(); };
  const checkQuota = (extra) => { if (used() + extra > quota) throw E("EDQUOT", "the project's disk quota is full"); };

  const surface = {
    async readFile(p) {
      p = norm(p);
      if (folders.has(p)) throw E("EISDIR", "a folder");
      const f = disk.get(p);
      if (!f) throw E("ENOENT", "no such file");
      return f.bytes.slice();
    },
    async writeFile(p, opts = {}) {
      p = norm(p);
      const data = opts?.data;
      if (!(data instanceof Uint8Array)) throw E("EACCES", "writeFile needs {data: Uint8Array}");
      if (opts.create === true) {
        if (exists(p)) throw E("EEXIST", "it exists");
        if (!folders.has(parentOf(p))) throw E("ENOENT", "no such folder");
        checkQuota(data.length);
        put(p, Uint8Array.from(data));
        touchFolder(parentOf(p));
        return null;
      }
      if (typeof opts.sha256 !== "string") throw E("EACCES", "a page may only write with sha256 (CAS) or create");
      const f = disk.get(p);
      if (!f || (await sha256Hex(f.bytes)) !== opts.sha256) throw E("ETAG_MISMATCH", "the file changed");
      checkQuota(data.length - f.bytes.length);
      put(p, Uint8Array.from(data), f.ino);
      return null;
    },
    async stat(p) { return statOf(norm(p, { top: true })); },
    async lstat(p) { return statOf(norm(p, { top: true })); },
    async readdir(p, opts = {}) {
      p = norm(p, { top: true });
      if (!folders.has(p)) throw E(disk.has(p) ? "ENOTDIR" : "ENOENT", "no such folder");
      const pre = p === "" ? "" : `${p}/`;
      const names = [];
      for (const q of folders.keys()) if (q !== "" && parentOf(q) === p) names.push([q.slice(pre.length), true]);
      for (const q of disk.keys()) if (parentOf(q) === p) names.push([q.slice(pre.length), false]);
      if (!opts.withFileTypes) return names.map(([n]) => n);
      return names.map(([name, dir]) => ({ name, parentPath: p, path: p, type: dir ? 2 : 1 }));
    },
    async move(from, to, opts = {}) {
      from = norm(from); to = norm(to);
      if (opts?.overwrite !== false) throw E("EACCES", "a page may only move without overwriting");
      if (!exists(from)) throw E("ENOENT", "no such file");
      if (to !== from && under(to, from)) throw E("EINVAL", "a folder can't move into itself");
      if (exists(to)) throw E("EEXIST", "the target exists");
      if (!folders.has(parentOf(to))) throw E("ENOENT", "no such folder");
      for (const [q, f] of [...disk]) if (under(q, from)) { disk.delete(q); disk.set(to + q.slice(from.length), f); }
      for (const [q, f] of [...folders]) if (q !== "" && under(q, from)) { folders.delete(q); folders.set(to + q.slice(from.length), f); }
      touchFolder(parentOf(from)); touchFolder(parentOf(to));
      return null;
    },
    async mkdir(p, opts = {}) {
      p = norm(p);
      if (disk.has(p)) throw E("EEXIST", "a file is there");
      for (let q = p; q !== "" && !folders.has(q); q = parentOf(q)) if (disk.has(q)) throw E("EEXIST", "a file is on the way");
      if (!opts?.recursive && !folders.has(parentOf(p))) throw E("ENOENT", "no such folder");
      addParents(p); addFolder(p);
      return null;
    },
    async unlink(p) {
      p = norm(p);
      if (!`${p}/`.startsWith(TRASH) || p === TRASH.slice(0, -1)) throw E("EACCES", "unlink is only under the trash");
      if (folders.has(p)) throw E("EISDIR", "a folder: rm recursive");
      if (!disk.has(p)) throw E("ENOENT", "no such file");
      disk.delete(p);
      return null;
    },
    async rm(p, opts = {}) {
      p = norm(p);
      // (only strictly under the trash, never the trash itself; EACCES anywhere else)
      if (!p.startsWith(TRASH) || p === TRASH.slice(0, -1)) throw E("EACCES", "rm is only under the trash");
      if (opts?.recursive !== true) throw E("EACCES", "rm only recursive");
      if (!exists(p)) throw E("ENOENT", "no such file or folder");
      for (const q of [...disk.keys()]) if (under(q, p)) disk.delete(q);
      for (const q of [...folders.keys()]) if (q !== "" && under(q, p)) folders.delete(q);
      return null;
    },
    async exists(p) { return exists(norm(p, { top: true })); },
    async listing() { throw E("EACCES", "not allowed for a page"); },
    async watch() { throw E("EACCES", "not allowed for a page"); },
    async cp() { throw E("EACCES", "not allowed for a page"); },
  };

  s.connectWire = (opts) => {
    const rec = { opts, closed: false, pending: new Set(), projects: [] };
    s.wires.push(rec);
    rec.wire = { close() { if (rec.closed) return; rec.closed = true; for (const cut of [...rec.pending]) cut(new Error("the connection closed")); } };
    return rec.wire;
  };
  s.fsCalls = (w, projectId) => {
    const rec = s.wires.find((r) => r.wire === w);
    if (!rec) throw new Error("not a stand-in wire");
    rec.projects.push(projectId);
    const fs = {};
    for (const verb of Object.keys(surface)) {
      fs[verb] = (...args) => new Promise((resolve, reject) => {
        if (rec.closed || down) return reject(new Error(rec.closed ? "the connection is closed" : "not connected"));
        const token = rec.opts.token;
        s.calls.push({ verb, token, address: rec.opts.address, projectId, args });
        let done = false;
        const settle = (f) => (x) => { if (done) return; done = true; rec.pending.delete(cut); f(x); };
        const cut = settle(reject);
        rec.pending.add(cut);
        const answer = async () => {
          if (expired.has(token)) throw E("TOKEN_EXPIRED", "the page token expired");
          if (staleUrls.has(rec.opts.address)) throw E("PLACEMENT_STALE", "the project moved");
          if (take(failing, verb)) throw new FsError(failing.code, "refused", failing.retry_after_ms !== undefined ? { retry_after_ms: failing.retry_after_ms } : {});
          if (WRITE_VERBS.has(verb) && readOnly(token)) throw E("READ_ONLY", "a read-only token");
          return surface[verb](...args);
        };
        if (take(hanging, verb)) return; // (never answered: cut off only when its wire closes)
        const go = () => serial(answer).then(settle(resolve), settle(reject));
        if (take(holding, verb)) held.push(go); else go();
      });
    }
    // (the client's own per-call timeout: a call not answered within ms is rejected with no code, as a timeout is)
    fs.withTimeout = (ms) => {
      s.timeouts.push(ms);
      const view = {};
      for (const verb of Object.keys(surface)) view[verb] = (...args) => {
        let t;
        const timeout = new Promise((_, rej) => { t = setTimer(() => rej(new Error("timed out")), ms); });
        return Promise.race([fs[verb](...args), timeout]).finally(() => clearTimer(t));
      };
      return view;
    };
    return fs;
  };
  return s;
}
