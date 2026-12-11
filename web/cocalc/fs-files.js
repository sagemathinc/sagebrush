// S2's real connection to a project's files: session.js's `connect` seam ({host, token: () => string, caps: () => {write},
// projectId} -> the page contract's file methods, each answering the contract's reply shape or throwing a wire refusal,
// plus close()) over CoCalc's EXISTING fs API (plan v3.26 section 2.6, Dec 11 2026), behind the host's locked-down
// wrapper for page callers. Nothing here touches CoCalc's TimeTravel or notebook syncdoc.
//
// The transport is injected: `connectWire({address, token})` -> a wire with close(), and `fsCalls(wire, projectId)` ->
// the page's fs calls on the subject `fs.project-<id>` (web/cocalc/conat-wire.js, built separately). web/cocalc/connect.js
// swaps to `makeConnect({connectWire, fsCalls})` once that module lands.
//
// The fs calls a page may make (CoCalc's page fs wire spec v1, Dec 11 2026); everything else is refused EACCES:
//   readFile(path) -> Uint8Array
//   stat(path) / lstat(path) -> {size, mtimeMs (a float), ino, mode}; the type from (mode & 0o170000): 0o040000 a
//     folder, 0o100000 a file, 0o120000 a symlink
//   readdir(path, {withFileTypes: true}) -> [{name, parentPath, path, type}], type libuv's: 1 file, 2 folder, 3 link
//   exists(path) -> boolean
//   writeFile(path, {data, sha256}) -> null: the compare-and-swap, ETAG_MISMATCH if the file changed or is missing
//   writeFile(path, {data, create: true}) -> null: an exclusive create, EEXIST if the path exists
//   move(from, to, {overwrite: false}) (EEXIST if `to` exists); mkdir(path, {recursive: true}); unlink(path) (a file,
//     only under the trash); rm(path, {recursive: true}) (a folder, only under the trash, never the trash itself)
//   withTimeout(ms) (optional) -> the same calls with the client's own per-call timeout
// Errors: ENOENT, EEXIST, ETAG_MISMATCH, EACCES, EDQUOT/ENOSPC, 429 with retry_after_ms (admission: the call did not
// run), READ_ONLY (a write call on a token without the write cap, refused before touching anything), TOKEN_EXPIRED,
// PLACEMENT_STALE, EXAM_MODE. There's no size cap: the wire chunks; the quota is the limit.
//
// How each page call maps:
//   read          stat, readFile, stat again; a file that changed while being read is read once more, else refused
//                 (OFFLINE, reason CHANGING_UNDER_READ); version = size-mtimeMs-ino (opaque); sha256 computed here.
//   versions      stat per path, 8 at a time, input order kept; ENOENT -> {path, missing: true}; mtime_ns and ino as
//                 decimal strings (mtime_ns from the float mtimeMs without going through a float above 2^53).
//   writeIfUnchanged  writeFile(path, {data, sha256: base}); ETAG_MISMATCH -> {ok: false, conflict: {version: the
//                 file's now, or null if gone, sha256: null}}; ok -> {ok: true, version (stat after), sha256 (computed)}.
//   create        writeFile(path, {data, create: true}). An EEXIST may be this page's own earlier attempt whose answer
//                 was lost: the file there is read, and if its sha256 is ours, that is success.
//   list          readdir withFileTypes, then stat (lstat for a link) per entry, 8 at a time, for size and version; dot
//                 entries are hidden outside .local/share/sagebrush/; an entry gone between the two is left out.
//   rename/trash  with ifVersion: stat first (ENOENT or another version -> {ok: false, conflict: {version | null}}), then
//                 move overwrite:false. The check and the move are two calls: a change between them is not caught here
//                 (the host's CAS covers saves; rename and trash are rare, person-driven acts). A folder is never moved
//                 into itself (refused here, EACCES, before anything is sent). trash: mkdir the trash folder, then move
//                 to a fresh name there (never over an earlier entry: EEXIST picks another name, at most 5 tries).
//   mkdir         mkdir recursive. unlink: lstat, then rm recursive for a folder, unlink for a file (the host allows
//                 both only under the trash).
//
// Refusals: the wire has no "sent" flag, so the adapter decides. A code that is the host's own answer (ENOENT, EEXIST,
// EACCES, EDQUOT, ENOSPC, TOKEN_EXPIRED, PLACEMENT_STALE, EXAM_MODE, ...) is definite: sent true. 429 (admission) and
// READ_ONLY are refusals before anything ran: sent false (a 429 is safe to retry after retry_after_ms). Anything else (a timeout, a dropped connection, an
// unknown error) is indeterminate: during or after a step that changes the disk it is UNKNOWN_OUTCOME (sent true: it may
// have acted, so the caller re-checks before sending again; a CAS write is safe to retry after the check); before any
// such step it is OFFLINE, sent false. A write while the session's caps say read-only is refused READ_ONLY at once.
//
// session.js owns renewing and retrying (one 30 s deadline over each call, a renew and one retry on TOKEN_EXPIRED or
// PLACEMENT_STALE, a reconnect to the renewed host). One wire per token: a renew that keeps the host changes the token
// without a reconnect, so each call checks the token first; a new token gets a new wire, and the old one is closed
// (once) only when its calls in flight have settled. After close(), calls refuse OFFLINE, sent false.

export const TRASH = ".local/share/sagebrush/trash/";
export const ALLOWED_DOT = ".local/share/sagebrush/";
export const STAT_PARALLEL = 8;
const S_IFMT = 0o170000, S_IFDIR = 0o040000, S_IFLNK = 0o120000;
const UV_DIR = 2, UV_LINK = 3;
const WRITES = new Set(["writeIfUnchanged", "create", "rename", "trash", "mkdir", "unlink"]);
// (the host's own answers: definite, the request reached it and ran or was refused)
const DEFINITE = new Set(["ENOENT", "EEXIST", "EACCES", "EPERM", "EISDIR", "ENOTDIR", "ENOTEMPTY", "EINVAL", "EDQUOT", "ENOSPC",
  "EFBIG", "ETAG_MISMATCH", "TOKEN_EXPIRED", "PLACEMENT_STALE", "EXAM_MODE", "NOT_COLLABORATOR", "PROJECT_MOVING",
  "PROJECT_NOT_RESIDENT", 403, "403", 404, "404"]);
// (admission refusals: the call did not run)
const NOT_RUN = new Set([429, "429", "RATE_LIMITED", 503, "503", "READ_ONLY"]);

const fault = (code, message, extra = {}) => Object.assign(new Error(message ?? code), { code, ...extra });
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
/** The lowercase hex SHA-256 of bytes (WebCrypto). */
export const sha256Hex = async (bytes) => hex(await crypto.subtle.digest("SHA-256", bytes));
const asBytes = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b?.buffer ?? b ?? []));
/** mtime in whole nanoseconds, as a decimal string, from a float of milliseconds (never through a float above 2^53). */
export function mtimeNs(mtimeMs) {
  const ms = Math.floor(mtimeMs);
  return (BigInt(ms) * 1_000_000n + BigInt(Math.round((mtimeMs - ms) * 1e6))).toString();
}
const versionOf = (st) => `${st.size}-${st.mtimeMs}-${st.ino}`;
const isDirMode = (st) => (st.mode & S_IFMT) === S_IFDIR;
const isLinkMode = (st) => (st.mode & S_IFMT) === S_IFLNK;
const under = (p, base) => p === base || p.startsWith(`${base}/`);

/** fn over items, at most `n` at a time, results in input order. */
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

/** A refusal as the wire object errors.js reads: {code, message, retry_after_ms, sent}. */
function wire(e, { mutated, write }) {
  const code = e?.code ?? e?.status;
  const message = typeof e?.message === "string" ? e.message : undefined;
  const retry = Number.isFinite(e?.retry_after_ms) ? { retry_after_ms: e.retry_after_ms } : {};
  if (typeof e?.sent === "boolean") return { code, message, ...retry, sent: e.sent }; // (decided already, here)
  if (NOT_RUN.has(code)) return { code, message, ...retry, sent: false };
  if (DEFINITE.has(code)) return { code, message, ...retry, sent: true };
  // (indeterminate: a timeout, a dropped connection, anything unknown)
  if (write && mutated) return { code: "UNKNOWN_OUTCOME", message: message ?? "no answer", sent: true };
  return { code: "OFFLINE", message: message ?? "no answer", sent: false };
}

/** The page contract's file methods over one fs-calls object. `step(fn)` marks a call that changes the disk. */
function filesOver(fs) {
  const statOrNull = async (p) => { try { return await fs.stat(p); } catch (e) { if (e?.code === "ENOENT") return null; throw e; } };
  const versionAt = async (p) => { const st = await statOrNull(p); return st ? versionOf(st) : null; };
  return {
    async read(p) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const before = await fs.stat(p);
        const bytes = asBytes(await fs.readFile(p));
        const after = await fs.stat(p);
        if (versionOf(before) === versionOf(after)) return { bytes, version: versionOf(after), sha256: await sha256Hex(bytes) };
      }
      throw fault("OFFLINE", "the file kept changing while it was read", { reason: "CHANGING_UNDER_READ", sent: false });
    },
    async versions(paths) {
      return pool(paths, STAT_PARALLEL, async (p) => {
        const st = await statOrNull(p);
        return st ? { path: p, size: st.size, mtime_ns: mtimeNs(st.mtimeMs), ino: String(st.ino), version: versionOf(st) } : { path: p, missing: true };
      });
    },
    async writeIfUnchanged(p, bytes, baseSha, step) {
      try { await step(() => fs.writeFile(p, { data: bytes, sha256: baseSha })); } catch (e) {
        if (e?.code !== "ETAG_MISMATCH") throw e;
        return { ok: false, conflict: { version: await versionAt(p), sha256: null } };
      }
      const st = await fs.stat(p);
      return { ok: true, version: versionOf(st), sha256: await sha256Hex(bytes) };
    },
    async create(p, bytes, step) {
      const mine = await sha256Hex(bytes);
      try { await step(() => fs.writeFile(p, { data: bytes, create: true })); } catch (e) {
        if (e?.code !== "EEXIST") throw e;
        // (perhaps this page's own earlier create, whose answer was lost: the same bytes there is success)
        let there = null;
        try { there = asBytes(await fs.readFile(p)); } catch { /* (gone or unreadable: it's EEXIST as answered) */ }
        if (!there || (await sha256Hex(there)) !== mine) throw e;
      }
      const st = await fs.stat(p);
      return { version: versionOf(st), sha256: mine };
    },
    async list(dir) {
      const pre = dir === "" ? "" : `${dir}/`;
      const shown = (name) => !name.startsWith(".") || pre.startsWith(ALLOWED_DOT);
      const ents = (await fs.readdir(dir === "" ? "." : dir, { withFileTypes: true })).filter((d) => shown(d.name));
      const rows = await pool(ents, STAT_PARALLEL, async (d) => {
        const link = d.type === UV_LINK;
        let st;
        try { st = link ? await fs.lstat(`${pre}${d.name}`) : await fs.stat(`${pre}${d.name}`); } catch (e) { if (e?.code === "ENOENT") return null; throw e; }
        const isDir = !link && (d.type === UV_DIR || isDirMode(st));
        return { name: d.name, isDir, isSymlink: link || isLinkMode(st), size: isDir ? 0 : st.size, version: versionOf(st) };
      });
      return { entries: rows.filter(Boolean) };
    },
    async rename(from, to, opts = {}, step) {
      if (to !== from && under(to, from)) throw fault("EACCES", "a folder can't move into itself", { sent: false });
      if (opts?.ifVersion !== undefined) {
        const v = await versionAt(from);
        if (v !== opts.ifVersion) return { ok: false, conflict: { version: v } };
      }
      await step(() => fs.move(from, to, { overwrite: false }));
      return { ok: true };
    },
    async trash(p, opts = {}, step) {
      if (opts?.ifVersion !== undefined) {
        const v = await versionAt(p);
        if (v !== opts.ifVersion) return { ok: false, conflict: { version: v } };
      }
      await step(() => fs.mkdir(TRASH.slice(0, -1), { recursive: true }));
      const base = p.split("/").pop();
      for (let i = 0; ; i++) {
        const as = `${TRASH}${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${base}`;
        try { await step(() => fs.move(p, as, { overwrite: false })); return { ok: true, trashed_as: as }; } catch (e) {
          if (e?.code !== "EEXIST" || i >= 4) throw e;
        }
      }
    },
    async mkdir(p, step) { await step(() => fs.mkdir(p, { recursive: true })); return {}; },
    async unlink(p, step) {
      const st = await fs.lstat(p);
      await step(() => (isDirMode(st) ? fs.rm(p, { recursive: true }) : fs.unlink(p)));
      return {};
    },
  };
}

/** session.js's connect seam over the injected transport. deps: {connectWire ({address, token}) -> wire with close(),
 *  fsCalls (wire, projectId) -> the fs calls above}. */
export function makeConnect({ connectWire, fsCalls }) {
  return function connect({ host, token, caps = () => ({ write: true }), projectId }) {
    let closed = false;
    let current = null; // {wire, fs, token, inflight, retiring}
    // (closed once nothing is in flight on it: at once if idle, else when its last call settles)
    const retire = (c) => { if (c.inflight === 0) c.wire.close(); else c.retiring = true; };
    const wireFor = () => {
      const t = token();
      if (!current || current.token !== t) {
        // (the old wire retired once, even when making the new one throws and a later call tries again)
        const old = current;
        current = null;
        if (old) retire(old);
        const w = connectWire({ address: host.connect_url, token: t });
        current = { token: t, inflight: 0, retiring: false, wire: w, fs: fsCalls(w, projectId) };
      }
      return current;
    };
    const c = {
      close() {
        if (closed) return;
        closed = true;
        if (current) retire(current);
        current = null;
      },
    };
    // (each method's own arguments, padded, so `step` always lands last)
    const ARITY = { read: 1, versions: 1, writeIfUnchanged: 3, create: 2, list: 1, rename: 3, trash: 2, mkdir: 1, unlink: 1 };
    for (const [name, n] of Object.entries(ARITY)) {
      const write = WRITES.has(name);
      c[name] = async (...given) => {
        const args = Array.from({ length: n }, (_, i) => given[i]);
        // (session.js's per-call options after the method's own arguments: the client's own timeout)
        const timeoutMs = given[n]?.timeoutMs;
        if (closed) throw { code: "OFFLINE", message: "this connection is closed", sent: false };
        if (write && caps()?.write === false) throw { code: "READ_ONLY", message: "this session is read-only", sent: false };
        let k;
        try { k = wireFor(); } catch (e) { throw wire(e, { mutated: false, write }); }
        let mutated = false;
        const step = (fn) => { mutated = true; return fn(); };
        k.inflight++;
        const fs = Number.isFinite(timeoutMs) && typeof k.fs.withTimeout === "function" ? k.fs.withTimeout(timeoutMs) : k.fs;
        try { return await filesOver(fs)[name](...args, step); } catch (e) { throw wire(e, { mutated, write }); } finally {
          k.inflight--;
          if (k.retiring && k.inflight === 0) k.wire.close();
        }
      };
    }
    return c;
  };
}
