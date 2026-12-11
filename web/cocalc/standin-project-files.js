// A stand-in for CoCalc's files client, connectProjectFiles (contract v1.5, Dec 10 2026: @cocalc/conat
// conat/files/sagebrush-client.ts), in memory: one project's files behind the client's interface, so the adapter
// (web/cocalc/conat-files.js) and the conformance suite (web/cocalc/project-files-contract.mjs) run before the real
// client is pinned. It answers as the facade does by the contract's words; where the contract is silent it says so.
//
//   const s = standinProjectFiles({ files: {path: string | Uint8Array}, caps: (token) => ({write}) })
//   s.connectProjectFiles({connect_url, project_id, token, onTokenNeeded?, onStatus?, timeout_ms?}) -> ProjectFiles
//
// The facade's rules it keeps: paths are project-relative, "/"-separated, with no leading or trailing "/" and no
// empty, "." or ".." segment; a segment starting with "." is refused EACCES unless the path is on the way to, or under,
// ALLOWED_DOT; unlink only under TRASH (EACCES elsewhere); versions takes any number of paths (the client batches by 64); mtime_ns and ino are decimal
// strings; sha256 is lowercase hex; a write while caps().write is false is refused READ_ONLY at once, never sent. Each
// call runs alone (one at a time, as the facade's compare-and-set is atomic), so two writes from one base never both
// succeed; a write over FILE_MAX (7 MiB) is TOO_LARGE before sending, a read of one TOO_LARGE; a folder over LIST_MAX entries lists TOO_LARGE; a listing omits dot entries outside ALLOWED_DOT (the root's included); a
// folder never moves into itself (EACCES); a trash name never replaces an earlier one.
//
// Its controls (not part of the contract): s.fail(code, {times, verbs, retry_after_ms}) refuses the next calls (sent
// true); s.expire(token) refuses that token's calls TOKEN_EXPIRED; s.stale(connect_url) refuses PLACEMENT_STALE on that
// host; s.hang({verbs, times}) leaves the next calls unanswered (UNKNOWN_OUTCOME, sent true, at timeout_ms);
// s.hold({verbs, times}) holds the next calls until s.release(); s.disconnect() / s.reconnect() (calls refused OFFLINE,
// sent false, while down); s.protocol = "other" makes every call PROTOCOL_MISMATCH; s.calls ({verb, token,
// connect_url, args}); s.clients ({opts, closed}); s.disk (path -> {bytes, mtime_ns, ino}) and s.touch(path, bytes) as
// another writer.

export const SAGEBRUSH_FILES_PROTOCOL = "sagebrush-files-v1";
export const ALLOWED_DOT = ".local/share/sagebrush/";
export const TRASH = ".local/share/sagebrush/trash/";
export const VERSIONS_MAX = 64;
export const FILE_MAX = 7 * 1024 * 1024; // (v1.5.3: MAX_FILE_BYTES, one conat message carries at most 8 MB; a larger write
//  is refused in the client before sending (TOO_LARGE, sent false), a larger read answered TOO_LARGE (sent true))
export const LIST_MAX = 10_000; // (v1.5.3: a folder with more entries lists as TOO_LARGE)
const WRITES = new Set(["writeIfUnchanged", "create", "rename", "trash", "mkdir", "unlink"]);

export class FilesError extends Error {
  constructor(code, { message, retry_after_ms, sent = true } = {}) {
    super(message ?? code);
    this.code = code;
    this.sent = sent;
    if (retry_after_ms !== undefined) this.retry_after_ms = retry_after_ms;
  }
}

async function sha256Hex(bytes) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** An in-memory project behind connectProjectFiles. o: { files, caps (token -> {write}), setTimer (default setTimeout) }. */
export function standinProjectFiles(o = {}) {
  const enc = new TextEncoder();
  const caps = o.caps ?? (() => ({ write: true }));
  const setTimer = o.setTimer ?? ((f, ms) => setTimeout(f, ms));
  const disk = new Map(); // path -> {bytes, mtime_ns: bigint, ino: bigint}
  const folders = new Map([["", 0]]); // path -> folder id (its version)
  let ino = 1000n, tick = 0n, folderN = 0, trashN = 0;
  const stamp = () => BigInt(Date.now()) * 1_000_000n + (tick += 1n);
  const versionOf = (f) => `${f.bytes.length}-${f.mtime_ns}-${f.ino}`;
  const parentOf = (p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
  const addFolder = (p) => { if (!folders.has(p)) folders.set(p, ++folderN); };
  const addParents = (p) => { for (let q = parentOf(p); q !== "" && !folders.has(q); q = parentOf(q)) addFolder(q); };
  const put = (p, bytes, keep) => { const f = { bytes, mtime_ns: stamp(), ino: keep ?? (ino += 1n) }; disk.set(p, f); return f; };
  for (const [p, v] of Object.entries(o.files ?? {})) { addParents(p); put(p, typeof v === "string" ? enc.encode(v) : v); }

  const s = { calls: [], clients: [], disk, protocol: SAGEBRUSH_FILES_PROTOCOL };
  // (one call at a time, as the facade applies each atomically: a check and its write are never split by another call)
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
  s.touch = (p, bytes) => { addParents(p); const f = disk.get(p); put(p, typeof bytes === "string" ? enc.encode(bytes) : bytes, f?.ino); };
  const take = (rule, verb) => {
    if (!rule || rule.times <= 0 || (rule.verbs && !rule.verbs.includes(verb))) return false;
    rule.times--;
    return true;
  };

  const E = (code, message) => new FilesError(code, { message });
  const check = (p, { dir = false } = {}) => {
    if (typeof p !== "string" || p.length > 4096 || p.includes("\0")) throw E("EACCES", "a malformed path");
    if (dir && p === "") return;
    if (p.startsWith("/") || p.endsWith("/")) throw E("EACCES", "a malformed path");
    const segs = p.split("/");
    if (segs.some((x) => x === "" || x === "." || x === "..")) throw E("EACCES", "a malformed path");
    if (segs.some((x) => x.startsWith(".")) && !`${p}/`.startsWith(ALLOWED_DOT) && !ALLOWED_DOT.startsWith(`${p}/`)) throw E("EACCES", "a dot path");
  };
  const under = (p, base) => p === base || p.startsWith(`${base}/`);
  const exists = (p) => disk.has(p) || folders.has(p);
  const versionAt = (p) => (disk.has(p) ? versionOf(disk.get(p)) : folders.has(p) ? `dir-${folders.get(p)}` : null);
  const move = (from, to) => {
    for (const [p, f] of [...disk]) if (under(p, from)) { disk.delete(p); disk.set(to + p.slice(from.length), f); }
    for (const [p, id] of [...folders]) if (p !== "" && under(p, from)) { folders.delete(p); folders.set(to + p.slice(from.length), id); }
  };

  const verbs = {
    async list(dir) {
      check(dir, { dir: true });
      if (!folders.has(dir)) throw E("ENOENT", "no such folder");
      const pre = dir === "" ? "" : `${dir}/`, entries = [];
      // (a dot entry is listed only inside ALLOWED_DOT, never at the root or elsewhere)
      const shown = (name) => !name.startsWith(".") || `${pre}`.startsWith(ALLOWED_DOT);
      for (const [p, id] of folders) if (p !== "" && parentOf(p) === dir && shown(p.slice(pre.length))) entries.push({ name: p.slice(pre.length), isDir: true, isSymlink: false, size: 0, version: `dir-${id}` });
      for (const [p, f] of disk) if (parentOf(p) === dir && shown(p.slice(pre.length))) entries.push({ name: p.slice(pre.length), isDir: false, isSymlink: false, size: f.bytes.length, version: versionOf(f) });
      if (entries.length > LIST_MAX) throw E("TOO_LARGE", "too many entries to list");
      return { entries };
    },
    async versions(paths) {
      // (v1.5.1: the client splits more than 64 paths into calls of 64 itself and answers one array in input order;
      //  the stand-in has no wire, so it answers them all at once)
      if (!Array.isArray(paths)) throw E("EACCES", "paths must be an array");
      return paths.map((p) => {
        check(p);
        const f = disk.get(p);
        return f ? { path: p, size: f.bytes.length, mtime_ns: String(f.mtime_ns), ino: String(f.ino), version: versionOf(f) } : { path: p, missing: true };
      });
    },
    async read(p) {
      check(p);
      const f = disk.get(p);
      if (!f) throw E("ENOENT", "no such file");
      if (f.bytes.length > FILE_MAX) throw E("TOO_LARGE", "over the per-file cap");
      return { bytes: f.bytes.slice(), version: versionOf(f), sha256: await sha256Hex(f.bytes) };
    },
    async writeIfUnchanged(p, bytes, baseSha) {
      check(p);
      const f = disk.get(p);
      if (!f) return { ok: false, conflict: { version: null, sha256: null } };
      const now = await sha256Hex(f.bytes);
      if (now !== baseSha) return { ok: false, conflict: { version: versionOf(f), sha256: now } };
      const g = put(p, bytes.slice(), f.ino);
      return { ok: true, version: versionOf(g), sha256: await sha256Hex(g.bytes) };
    },
    async create(p, bytes) {
      check(p);
      if (exists(p)) throw E("EEXIST", "it exists");
      if (!folders.has(parentOf(p))) throw E("ENOENT", "no such folder");
      const g = put(p, bytes.slice());
      return { version: versionOf(g), sha256: await sha256Hex(g.bytes) };
    },
    async rename(from, to, opts = {}) {
      check(from); check(to);
      // (a conditional call on a gone source is a conflict with no version, as the source isn't at that version)
      if (opts.ifVersion !== undefined && versionAt(from) !== opts.ifVersion) return { ok: false, conflict: { version: versionAt(from) } };
      if (!exists(from)) throw E("ENOENT", "no such file");
      if (to !== from && under(to, from)) throw E("EACCES", "a folder can't move into itself");
      if (exists(to)) throw E("EEXIST", "the target exists");
      if (!folders.has(parentOf(to))) throw E("ENOENT", "no such folder");
      move(from, to);
      return { ok: true };
    },
    async trash(p, opts = {}) {
      check(p);
      if (opts.ifVersion !== undefined && versionAt(p) !== opts.ifVersion) return { ok: false, conflict: { version: versionAt(p) } };
      if (!exists(p)) throw E("ENOENT", "no such file");
      for (const q of [".local", ".local/share", ".local/share/sagebrush", TRASH.slice(0, -1)]) addFolder(q);
      // (never onto an earlier trash entry: the next free name)
      let as;
      do as = `${TRASH}${++trashN}-${p.split("/").pop()}`; while (exists(as));
      move(p, as);
      return { ok: true, trashed_as: as };
    },
    async mkdir(p) {
      check(p);
      if (disk.has(p)) throw E("EEXIST", "a file is there");
      for (let q = p; q !== "" && !folders.has(q); q = parentOf(q)) if (disk.has(q)) throw E("EEXIST", "a file is on the way");
      addParents(p); addFolder(p);
      return {};
    },
    async unlink(p) {
      check(p);
      if (!`${p}/`.startsWith(TRASH) || p === TRASH.slice(0, -1)) throw E("EACCES", "unlink is only under the trash");
      if (!exists(p)) throw E("ENOENT", "no such file");
      for (const q of [...disk.keys()]) if (under(q, p)) disk.delete(q);
      for (const q of [...folders.keys()]) if (q !== "" && under(q, p)) folders.delete(q);
      return {};
    },
  };

  s.connectProjectFiles = (opts) => {
    const timeout = opts.timeout_ms ?? 20_000;
    const rec = { opts, closed: false, pending: new Set() };
    s.clients.push(rec);
    const files = {
      caps: () => ({ write: !!caps(opts.token).write }),
      close() {
        if (rec.closed) return;
        rec.closed = true;
        // (every call in flight is cut off: it may have acted)
        for (const p of [...rec.pending]) p(new FilesError("UNKNOWN_OUTCOME", { message: "closed while in flight" }));
      },
    };
    for (const verb of Object.keys(verbs)) {
      files[verb] = (...args) => new Promise((resolve, reject) => {
        // (not sent: the client closed, the connection down, or a write on a read-only token)
        if (rec.closed) return reject(new FilesError("OFFLINE", { message: "closed", sent: false }));
        if (down) return reject(new FilesError("OFFLINE", { message: "not connected", sent: false }));
        if (WRITES.has(verb) && !files.caps().write) return reject(new FilesError("READ_ONLY", { message: "read-only", sent: false }));
        // (v1.5.3: a write over the per-file cap is refused in the client, before sending)
        const body = verb === "create" ? args[1] : verb === "writeIfUnchanged" ? args[1] : null;
        if (body && body.length > FILE_MAX) return reject(new FilesError("TOO_LARGE", { message: "over the per-file cap", sent: false }));
        s.calls.push({ verb, token: opts.token, connect_url: opts.connect_url, args });
        let done = false;
        const settle = (f) => (x) => { if (done) return; done = true; rec.pending.delete(cut); f(x); };
        const cut = settle(reject);
        rec.pending.add(cut);
        const answer = async () => {
          if (s.protocol !== SAGEBRUSH_FILES_PROTOCOL) throw new FilesError("PROTOCOL_MISMATCH");
          if (expired.has(opts.token)) throw new FilesError("TOKEN_EXPIRED");
          if (staleUrls.has(opts.connect_url)) throw new FilesError("PLACEMENT_STALE");
          if (take(failing, verb)) throw new FilesError(failing.code, { retry_after_ms: failing.retry_after_ms });
          return verbs[verb](...args);
        };
        if (take(hanging, verb)) { setTimer(() => cut(new FilesError("UNKNOWN_OUTCOME", { message: "no answer in time" })), timeout); return; }
        const go = () => serial(answer).then(settle(resolve), (e) => settle(reject)(e instanceof FilesError ? e : new FilesError("ENOENT", { message: String(e?.message ?? e) })));
        if (take(holding, verb)) held.push(go); else go();
      });
    }
    return files;
  };
  return s;
}
