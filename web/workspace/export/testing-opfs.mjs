// A stand-in for the Origin Private File System, for the export's unit rows (test-export-unit.mjs; not shipped). It
// keeps its files in a real directory, so the page side and a real bun Worker (the export's own worker.ts) see the same
// files, as two threads of one origin do. Which files have an open sync handle, and what each has reserved, is kept
// there too (a hidden folder of marker files, created atomically), so every thread sees it. Measured against Chromium
// 149 and 157 (Dec 14-15 2026, a dedicated worker, CDP quota overrides), it behaves as Chromium does where the export
// depends on it, and a unit row pins each:
//   - a write or truncate past the quota throws QuotaExceededError (Chromium's DOMException subclass, installed as the
//     global QuotaExceededError where the runtime has none; its quota and requested null, as Chromium's) and writes
//     nothing;
//   - space is counted as Chromium reserves it. A file with an open sync handle holds a reservation that only grows
//     while the handle is open: opening reserves nothing beyond the file's size; growing past the reservation reserves
//     1 MiB, then doubles (2, 4, 8 ... MiB) up to 128 MiB, then grows in 128 MiB steps (256 MiB + 256 KiB holds 384
//     MiB); truncating releases nothing until close. A file with no open handle counts its size (Chromium adds about
//     150 B of metadata per file: not modelled);
//   - a sync handle has one cursor: read and write without `at` go on from it, and `at` moves it;
//   - a sync handle that was closed refuses every call with InvalidStateError; a second close() does nothing;
//   - a second sync handle on a file that has one, from any thread and however close in time, or removeEntry of it,
//     throws NoModificationAllowedError; a handle whose thread ended (a Worker terminated without closing it) is
//     released, as Chromium releases it, once that thread's heartbeat is STALE_MS old. The heartbeat is a timer and every
//     call on the thread's handles, so a thread working on its handle synchronously keeps it; one blocked over STALE_MS
//     in other synchronous work, touching none of its handles, would lose it (Chromium's wouldn't: not modelled);
//   - getFileHandle / getDirectoryHandle / removeEntry of a missing name throw NotFoundError; the wrong kind throws
//     TypeMismatchError;
//   - removeEntry of a directory that isn't empty, without { recursive: true }, throws InvalidModificationError;
//   - getFile()'s File keeps the size it had then and reads the file when it (or a slice of it) is read: once the file
//     is removed, a read throws NotFoundError; once it is changed, NotReadableError. A slice keeps its content type. Put
//     into a new Blob, a File (or slice) gives the bytes it had at getFile() (the runtime's Blob copies them from the
//     File itself, with no read to refuse: a change after getFile() then isn't refused, as Chromium would; not modelled).
// What it doesn't model is said in the rows that rely on it; the real OPFS rows stay in Chromium.
import { closeSync, existsSync, fstatSync, ftruncateSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, utimesSync, writeFileSync, writeSync } from "node:fs";
import { join, relative } from "node:path";
import { threadId } from "node:worker_threads";

const dom = (name, message) => new DOMException(message, name);
/** Chromium's class for it: a DOMException subclass named QuotaExceededError, with quota and requested. */
const QuotaExceededError = globalThis.QuotaExceededError ?? class QuotaExceededError extends DOMException {
  constructor(message, { quota = null, requested = null } = {}) { super(message, "QuotaExceededError"); this.quota = quota; this.requested = requested; }
};
if (!globalThis.QuotaExceededError) Object.defineProperty(globalThis, "QuotaExceededError", { value: QuotaExceededError, configurable: true, writable: true });

const MiB = 2 ** 20, STEP = 128 * MiB;
/** Web IDL's [Clamp] long long conversion: NaN to 0, rounded half to even, clamped to the safe integers. */
const clampLong = (v) => {
  const x = Number(v);
  if (Number.isNaN(x)) return 0;
  const c = Math.min(Number.MAX_SAFE_INTEGER, Math.max(-Number.MAX_SAFE_INTEGER, x)), f = Math.floor(c), d = c - f;
  return d > 0.5 || (d === 0.5 && f % 2 !== 0) ? f + 1 : f;
};
/** What Chromium reserves for an open file growing to `size` bytes: 1 MiB, then doubling up to 128 MiB, then 128 MiB steps. */
export const reservationFor = (size) => (size <= MiB ? MiB : size <= STEP ? 2 ** Math.ceil(Math.log2(size)) : Math.ceil(size / STEP) * STEP);
const HIDDEN = ".sb-opfs"; // (the stand-in's own bookkeeping: never listed, never counted)
const BEAT_MS = 40, STALE_MS = 200;
let installed = null; // (this thread's current install: a new one stops the last one's heartbeat)
const notFound = () => dom("NotFoundError", "A requested file or directory could not be found at the time an operation was processed.");

/** Installs navigator.storage (getDirectory, estimate) over `root`, with `quota` bytes, and a minimal navigator.locks
 *  (one thread's: request with ifAvailable). Returns { usage(), setQuota(n) }. */
export function installOpfs(root, { quota = 2 ** 40 } = {}) {
  const opens = join(root, HIDDEN, "open"), beats = join(root, HIDDEN, "threads");
  mkdirSync(opens, { recursive: true });
  mkdirSync(beats, { recursive: true });
  const state = { quota };
  // (this thread's heartbeat: a file touched every BEAT_MS; a marker whose owner's file is older than STALE_MS belongs to
  // a thread that is gone, and is released)
  const owner = `${process.pid}.${threadId}.${Math.random().toString(36).slice(2, 10)}`, beat = join(beats, owner);
  writeFileSync(beat, "");
  const touch = () => { try { const t = new Date(); utimesSync(beat, t, t); } catch {} };
  installed?.stop();
  const timer = setInterval(touch, BEAT_MS);
  timer.unref?.();
  const alive = (who) => { try { return Date.now() - statSync(join(beats, who)).mtimeMs < STALE_MS; } catch { return false; } };

  const markerPath = (p) => join(opens, encodeURIComponent(relative(root, p)));
  /** The live marker of `p` ({ owner, reserved }), or null; a dead thread's marker is removed. */
  const marker = (p) => {
    const m = markerPath(p);
    let rec;
    try { rec = JSON.parse(readFileSync(m, "utf8")); } catch { return null; }
    if (rec.owner === owner || alive(rec.owner)) return rec;
    rmSync(m, { force: true });
    return null;
  };
  /** The space the directory takes as Chromium counts it (see the head of this file). */
  const usage = () => {
    let n = 0;
    const walk = (d) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name);
        if (e.isDirectory()) { if (!(d === root && e.name === HIDDEN)) walk(p); continue; }
        const s = statSync(p).size, m = marker(p);
        n += m ? Math.max(m.reserved, s) : s;
      }
    };
    walk(root);
    return n;
  };

  class SyncHandle {
    #fd; #path; #closed = false; #at = 0; #reserved;
    constructor(path, fd, reserved) { this.#path = path; this.#fd = fd; this.#reserved = reserved; }
    // (every call on a live handle also refreshes this thread's heartbeat: a thread busy with its own handle, however long
    // its synchronous work runs, is never taken for gone)
    #live() { if (this.#closed) throw dom("InvalidStateError", "The access handle was closed."); touch(); }
    #view(v) { return v instanceof Uint8Array ? v : new Uint8Array(v.buffer ?? v, v.byteOffset ?? 0, v.byteLength); }
    /** Room for the file to reach `size` bytes: its reservation grows (never shrinks while open), or QuotaExceededError. */
    #room(size) {
      if (size <= this.#reserved) return;
      const next = reservationFor(size);
      if (usage() + (next - this.#reserved) > state.quota) throw new QuotaExceededError("The quota has been exceeded.");
      this.#reserved = next;
      writeFileSync(markerPath(this.#path), JSON.stringify({ owner, reserved: next }));
    }
    read(view, opts = {}) {
      this.#live();
      const b = this.#view(view), at = opts.at ?? this.#at, n = readSync(this.#fd, b, 0, b.byteLength, at);
      this.#at = at + n;
      return n;
    }
    write(view, opts = {}) {
      this.#live();
      const b = this.#view(view), at = opts.at ?? this.#at;
      this.#room(Math.max(fstatSync(this.#fd).size, at + b.byteLength));
      const n = writeSync(this.#fd, b, 0, b.byteLength, at);
      this.#at = at + n;
      return n;
    }
    truncate(n) {
      this.#live();
      this.#room(n);
      ftruncateSync(this.#fd, n);
      if (this.#at > n) this.#at = n;
    }
    getSize() { this.#live(); return fstatSync(this.#fd).size; }
    flush() { this.#live(); }
    close() { if (this.#closed) return; this.#closed = true; closeSync(this.#fd); rmSync(markerPath(this.#path), { force: true }); }
  }

  class FileHandle {
    kind = "file";
    constructor(path, name) { this.path = path; this.name = name; }
    async createSyncAccessHandle() {
      if (!existsSync(this.path)) throw notFound();
      marker(this.path); // (a dead thread's marker released first)
      // (the marker created atomically, O_EXCL: of two threads asking at once, exactly one gets the handle)
      let m;
      try { m = openSync(markerPath(this.path), "wx"); } catch (e) {
        if (e?.code === "EEXIST") throw dom("NoModificationAllowedError", "Access Handles cannot be created if there is another open Access Handle or Writable stream associated with the same file.");
        throw e;
      }
      try {
        const fd = openSync(this.path, "r+"), size = fstatSync(fd).size;
        writeSync(m, JSON.stringify({ owner, reserved: size }));
        return new SyncHandle(this.path, fd, size);
      } catch (e) { rmSync(markerPath(this.path), { force: true }); throw e; } finally { closeSync(m); }
    }
    async getFile() {
      if (!existsSync(this.path)) throw notFound();
      const s = statSync(this.path);
      return new SnapshotFile(this.path, this.name, s.size, s.mtimeMs, 0, s.size);
    }
  }

  /** The bytes [from, to) of `path` as it was at getFile(): NotFoundError once removed, NotReadableError once changed. */
  const snapshotBytes = (path, size, mtime, from, to) => {
    if (!existsSync(path)) throw notFound();
    const s = statSync(path);
    if (s.size !== size || s.mtimeMs !== mtime) throw dom("NotReadableError", "The requested file could not be read, typically due to permission problems that have occurred after a reference to a file was acquired.");
    return readFileSync(path).subarray(from, to);
  };
  /** The bytes [from, to) as the File holds them, for a Blob it is put into: empty once the file changed or is gone (a
   *  slice taken then, as Chromium's, fails only when it is read). */
  const heldBytes = (path, size, mtime, from, to) => { try { return snapshotBytes(path, size, mtime, from, to); } catch { return new Uint8Array(0); } };
  /** getFile()'s File (or a slice of it), as Chromium's: its size as it was then; read only when it is read. */
  class SnapshotFile extends File {
    #path; #size; #mtime; #from; #to;
    // (the File's own bytes, as they were at getFile(): what the runtime's Blob constructor copies when it is put into a
    // Blob; its reads below go to the file, refused once it changed or was removed)
    #type;
    constructor(path, name, size, mtime, from, to, type = "") { super([heldBytes(path, size, mtime, from, to)], name, { type: "" }); this.#path = path; this.#size = size; this.#mtime = mtime; this.#from = from; this.#to = to; this.#type = type; }
    // (the type as given, as Chromium's, reported here; the File's own is empty, so a Blob made of it has type "", as
    // Chromium's has; bun's File would add ";charset=utf-8" to a text type)
    get type() { return this.#type; }
    #bytes() { return snapshotBytes(this.#path, this.#size, this.#mtime, this.#from, this.#to); }
    get size() { return this.#to - this.#from; }
    async arrayBuffer() { const b = this.#bytes(); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
    async bytes() { return new Uint8Array(await this.arrayBuffer()); }
    async text() { return Buffer.from(this.#bytes()).toString("utf8"); }
    slice(start = 0, end = this.size, contentType = "") {
      // (offsets as Web IDL's [Clamp] long long converts them: rounded half to even; the type kept only if it is all
      // printable ASCII, else "", lowercased: as the File API and Chromium do)
      const n = this.size, at = (v) => { const k = clampLong(v); return Math.max(0, Math.min(n, k < 0 ? n + k : k)); };
      const a = at(start), b = Math.max(a, at(end));
      const t = String(contentType);
      return new SnapshotFile(this.#path, this.name, this.#size, this.#mtime, this.#from + a, this.#from + b, /^[\x20-\x7e]*$/.test(t) ? t.toLowerCase() : "");
    }
    stream() { const f = this; return new ReadableStream({ start(c) { try { c.enqueue(new Uint8Array(f.#bytes())); c.close(); } catch (e) { c.error(e); } } }); }
  }

  class DirHandle {
    kind = "directory";
    constructor(path, name) { this.path = path; this.name = name; }
    #child(name) { if (this.path === root && name === HIDDEN) throw notFound(); return join(this.path, name); }
    async getDirectoryHandle(name, { create = false } = {}) {
      const p = this.#child(name);
      if (!existsSync(p)) { if (!create) throw notFound(); mkdirSync(p); }
      else if (!statSync(p).isDirectory()) throw dom("TypeMismatchError", "The path supplied exists, but was not an entry of requested type.");
      return new DirHandle(p, name);
    }
    async getFileHandle(name, { create = false } = {}) {
      const p = this.#child(name);
      if (!existsSync(p)) { if (!create) throw notFound(); closeSync(openSync(p, "w")); }
      else if (statSync(p).isDirectory()) throw dom("TypeMismatchError", "The path supplied exists, but was not an entry of requested type.");
      return new FileHandle(p, name);
    }
    async removeEntry(name, { recursive = false } = {}) {
      const p = this.#child(name);
      if (!existsSync(p)) throw notFound();
      if (statSync(p).isDirectory()) {
        if (!recursive && readdirSync(p).length) throw dom("InvalidModificationError", "The object can not be modified in this way.");
        const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const q = join(d, e.name); if (e.isDirectory()) walk(q); else if (marker(q)) throw dom("NoModificationAllowedError", "A file in it is open."); } };
        walk(p);
      } else if (marker(p)) throw dom("NoModificationAllowedError", "The file is open.");
      rmSync(p, { recursive: true, force: true });
    }
    async *entries() {
      for (const e of readdirSync(this.path, { withFileTypes: true })) {
        if (this.path === root && e.name === HIDDEN) continue;
        yield [e.name, e.isDirectory() ? new DirHandle(join(this.path, e.name), e.name) : new FileHandle(join(this.path, e.name), e.name)];
      }
    }
    keys() { const it = this.entries(); return (async function* () { for await (const [k] of it) yield k; })(); }
  }

  const held = new Set();
  const locks = {
    async request(name, opts, f) {
      if (typeof opts === "function") { f = opts; opts = {}; }
      if (held.has(name)) { if (opts?.ifAvailable) return f(null); throw new Error("testing-opfs: lock contention isn't modelled; the two-tab lock rows stay in Chromium"); }
      held.add(name);
      try { return await f({ name, mode: "exclusive" }); } finally { held.delete(name); }
    },
  };
  const storage = {
    async getDirectory() { return new DirHandle(root, ""); },
    async estimate() { return { quota: state.quota, usage: usage() }; },
  };
  const nav = globalThis.navigator ?? {};
  Object.defineProperty(nav, "storage", { value: storage, configurable: true });
  Object.defineProperty(nav, "locks", { value: locks, configurable: true });
  if (!globalThis.navigator) Object.defineProperty(globalThis, "navigator", { value: nav, configurable: true });
  installed = { usage, setQuota: (n) => { state.quota = n; }, stop: () => clearInterval(timer) };
  return installed;
}
