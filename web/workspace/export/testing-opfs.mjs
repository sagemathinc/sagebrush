// A stand-in for the Origin Private File System, for the export's unit rows (test-export-unit.mjs; not shipped). It
// keeps its files in a real directory, so the page side and a real bun Worker (the export's own worker.ts) see the same
// files, as two threads of one origin do; which files have an open sync handle is kept there too (marker files in a
// hidden folder), so both threads see it. Measured against Chromium 149 and 157 (Dec 14 2026, CDP quota
// overrides), it behaves as Chromium does where the export depends on it, and a unit row pins each:
//   - a write or truncate past the quota throws QuotaExceededError (Chromium's DOMException subclass, installed as the
//     global QuotaExceededError where the runtime has none) and writes nothing;
//   - space is counted as Chromium reserves it: a file with an open sync handle reserves 1 MiB, then 2 MiB, then the
//     next power of two (4 MiB, 8 MiB, ...) as it grows (a 60-byte write into an empty file needs 1 MiB free); a file
//     with no open handle counts its size (Chromium adds about 150 B of metadata per file: not modelled);
//   - a sync handle has one cursor: read and write without `at` go on from it, and `at` moves it;
//   - a sync handle that was closed refuses every call with InvalidStateError; a second close() does nothing;
//   - a second sync handle on a file that has one (in either thread), or removeEntry of it, throws
//     NoModificationAllowedError;
//   - getFileHandle / getDirectoryHandle / removeEntry of a missing name throw NotFoundError; the wrong kind throws
//     TypeMismatchError;
//   - removeEntry of a directory that isn't empty, without { recursive: true }, throws InvalidModificationError;
//   - getFile()'s File keeps the size it had then and reads the file when it is read: once the file is changed or
//     removed, a read throws NotReadableError.
// What it doesn't model is said in the rows that rely on it; the real OPFS rows stay in Chromium.
import { closeSync, existsSync, fstatSync, ftruncateSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { join, relative } from "node:path";

const dom = (name, message) => new DOMException(message, name);
/** Chromium's class for it: a DOMException subclass named QuotaExceededError, with quota and requested. */
const QuotaExceededError = globalThis.QuotaExceededError ?? class QuotaExceededError extends DOMException {
  constructor(message, { quota = null, requested = null } = {}) { super(message, "QuotaExceededError"); this.quota = quota; this.requested = requested; }
};
if (!globalThis.QuotaExceededError) Object.defineProperty(globalThis, "QuotaExceededError", { value: QuotaExceededError, configurable: true, writable: true });

const MiB = 2 ** 20;
/** What Chromium reserves for a file with an open sync handle, at `size` bytes: 1 MiB, 2 MiB, then doubling. */
export const reservedOpen = (size) => (size === 0 ? 0 : size <= MiB ? MiB : size <= 2 * MiB ? 2 * MiB : 2 ** Math.ceil(Math.log2(size)));
const OPEN = ".sb-opfs-open"; // (the hidden folder of open-handle markers: never listed, never counted)

/** Installs navigator.storage (getDirectory, estimate) over `root`, with `quota` bytes, and a minimal navigator.locks
 *  (one thread's: request with ifAvailable). Returns { usage(), setQuota(n) }. */
export function installOpfs(root, { quota = 2 ** 40 } = {}) {
  mkdirSync(join(root, OPEN), { recursive: true });
  const state = { quota };
  const marker = (p) => join(root, OPEN, encodeURIComponent(relative(root, p)));
  const isOpen = (p) => existsSync(marker(p));
  /** The space the directory takes as Chromium counts it (see the head of this file). */
  const usage = () => {
    let n = 0;
    const walk = (d) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name);
        if (e.isDirectory()) { if (!(d === root && e.name === OPEN)) walk(p); } else { const s = statSync(p).size; n += isOpen(p) ? reservedOpen(s) : s; }
      }
    };
    walk(root);
    return n;
  };
  /** Room for an open file to go from `from` to `to` bytes, or QuotaExceededError. */
  const room = (from, to) => {
    const grow = reservedOpen(to) - reservedOpen(from);
    if (grow > 0 && usage() + grow > state.quota) throw new QuotaExceededError("The quota has been exceeded.", { quota: state.quota, requested: grow });
  };

  class SyncHandle {
    #fd; #path; #closed = false; #at = 0;
    constructor(path) { this.#path = path; this.#fd = openSync(path, "r+"); }
    #live() { if (this.#closed) throw dom("InvalidStateError", "The access handle was closed."); }
    #view(v) { return v instanceof Uint8Array ? v : new Uint8Array(v.buffer ?? v, v.byteOffset ?? 0, v.byteLength); }
    read(view, opts = {}) {
      this.#live();
      const b = this.#view(view), at = opts.at ?? this.#at, n = readSync(this.#fd, b, 0, b.byteLength, at);
      this.#at = at + n;
      return n;
    }
    write(view, opts = {}) {
      this.#live();
      const b = this.#view(view), at = opts.at ?? this.#at, size = fstatSync(this.#fd).size;
      room(size, Math.max(size, at + b.byteLength));
      const n = writeSync(this.#fd, b, 0, b.byteLength, at);
      this.#at = at + n;
      return n;
    }
    truncate(n) {
      this.#live();
      room(fstatSync(this.#fd).size, n);
      ftruncateSync(this.#fd, n);
      if (this.#at > n) this.#at = n;
    }
    getSize() { this.#live(); return fstatSync(this.#fd).size; }
    flush() { this.#live(); }
    close() { if (this.#closed) return; this.#closed = true; closeSync(this.#fd); rmSync(marker(this.#path), { force: true }); }
  }

  class FileHandle {
    kind = "file";
    constructor(path, name) { this.path = path; this.name = name; }
    async createSyncAccessHandle() {
      if (!existsSync(this.path)) throw dom("NotFoundError", "A requested file or directory could not be found.");
      if (isOpen(this.path)) throw dom("NoModificationAllowedError", "Access Handles cannot be created if there is another open Access Handle.");
      writeFileSync(marker(this.path), "");
      try { return new SyncHandle(this.path); } catch (e) { rmSync(marker(this.path), { force: true }); throw e; }
    }
    async getFile() {
      if (!existsSync(this.path)) throw dom("NotFoundError", "A requested file or directory could not be found.");
      return new SnapshotFile(this.path, this.name);
    }
  }

  /** getFile()'s File, as Chromium's: its size as it was then; read when it is read, refused once the file changed. */
  class SnapshotFile extends File {
    #path; #size; #mtime;
    constructor(path, name) { super([], name, { type: "" }); const s = statSync(path); this.#path = path; this.#size = s.size; this.#mtime = s.mtimeMs; }
    #bytes() {
      const s = existsSync(this.#path) ? statSync(this.#path) : null;
      if (!s || s.size !== this.#size || s.mtimeMs !== this.#mtime) throw dom("NotReadableError", "The requested file could not be read, typically due to permission problems that have occurred after a reference to a file was acquired.");
      return readFileSync(this.#path);
    }
    get size() { return this.#size; }
    async arrayBuffer() { const b = this.#bytes(); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
    async bytes() { return new Uint8Array(await this.arrayBuffer()); }
    async text() { return this.#bytes().toString("utf8"); }
    slice(...a) { return new Blob([this.#bytes()]).slice(...a); }
    stream() { const f = this; return new ReadableStream({ start(c) { try { c.enqueue(new Uint8Array(f.#bytes())); c.close(); } catch (e) { c.error(e); } } }); }
  }

  class DirHandle {
    kind = "directory";
    constructor(path, name) { this.path = path; this.name = name; }
    #child(name) { if (this.path === root && name === OPEN) throw dom("NotFoundError", "A requested file or directory could not be found."); return join(this.path, name); }
    async getDirectoryHandle(name, { create = false } = {}) {
      const p = this.#child(name);
      if (!existsSync(p)) { if (!create) throw dom("NotFoundError", "A requested file or directory could not be found."); mkdirSync(p); }
      else if (!statSync(p).isDirectory()) throw dom("TypeMismatchError", "The path supplied exists, but was not an entry of requested type.");
      return new DirHandle(p, name);
    }
    async getFileHandle(name, { create = false } = {}) {
      const p = this.#child(name);
      if (!existsSync(p)) { if (!create) throw dom("NotFoundError", "A requested file or directory could not be found."); closeSync(openSync(p, "w")); }
      else if (statSync(p).isDirectory()) throw dom("TypeMismatchError", "The path supplied exists, but was not an entry of requested type.");
      return new FileHandle(p, name);
    }
    async removeEntry(name, { recursive = false } = {}) {
      const p = this.#child(name);
      if (!existsSync(p)) throw dom("NotFoundError", "A requested file or directory could not be found.");
      if (isOpen(p)) throw dom("NoModificationAllowedError", "The file is open.");
      if (statSync(p).isDirectory()) {
        if (!recursive && readdirSync(p).length) throw dom("InvalidModificationError", "The object can not be modified in this way.");
        const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const q = join(d, e.name); if (e.isDirectory()) walk(q); else if (isOpen(q)) throw dom("NoModificationAllowedError", "A file in it is open."); } };
        walk(p);
      }
      rmSync(p, { recursive: true, force: true });
    }
    async *entries() {
      for (const e of readdirSync(this.path, { withFileTypes: true })) {
        if (this.path === root && e.name === OPEN) continue;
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
  return { usage, setQuota: (n) => { state.quota = n; } };
}
