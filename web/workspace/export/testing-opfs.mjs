// A stand-in for the Origin Private File System, for the export's unit rows (test-export-unit.mjs; not shipped). It
// keeps its files in a real directory, so the page side and a real bun Worker (the export's own worker.ts) see the same
// files, as two threads of one origin do. It fails as Chromium does where the export depends on it:
//   - a write past the quota throws a DOMException named QuotaExceededError, and writes nothing (partway through an
//     export: the quota is checked at each write, against what the directory holds then). Space is counted as Chromium
//     reserves it, in whole 1 MiB chunks per file (a 60-byte write into an empty file needs 1 MiB free);
//   - a sync handle has one cursor, read and write without `at` go on from it, and `at` moves it;
//   - a sync handle that was closed refuses every call with an InvalidStateError DOMException;
//   - a second sync handle on a file that has one throws NoModificationAllowedError;
//   - getFileHandle / getDirectoryHandle / removeEntry of a missing name throw NotFoundError;
//   - removeEntry of a directory that isn't empty, without { recursive: true }, throws InvalidModificationError;
//   - getFile()'s File reads the file when it is read, so a read after its entry is removed throws NotFoundError.
// What it doesn't model is said in the rows that rely on it; the real OPFS rows stay in Chromium.
import { closeSync, existsSync, fstatSync, ftruncateSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";

const dom = (name, message) => new DOMException(message, name);
/** Chromium's own class for it (a DOMException subclass named QuotaExceededError, with quota and requested). */
class QuotaExceededError extends DOMException {
  constructor(message, { quota = null, requested = null } = {}) { super(message, "QuotaExceededError"); this.quota = quota; this.requested = requested; }
}

const CHUNK = 2 ** 20;
const reserved = (size) => Math.ceil(size / CHUNK) * CHUNK;
/** The space the directory takes as Chromium reserves it: each file's size rounded up to whole 1 MiB chunks. */
function usage(root) {
  let n = 0;
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else n += reserved(statSync(p).size); } };
  if (existsSync(root)) walk(root);
  return n;
}

/** Installs navigator.storage (getDirectory, estimate) over `root`, with `quota` bytes, and a minimal navigator.locks
 *  (one thread's: request with ifAvailable). Returns { usage(), setQuota(n) }. */
export function installOpfs(root, { quota = 2 ** 40 } = {}) {
  mkdirSync(root, { recursive: true });
  const open = new Set(); // (paths with a live sync handle, in this thread)
  const state = { quota };

  class SyncHandle {
    #fd; #path; #closed = false; #at = 0;
    constructor(path) { this.#path = path; this.#fd = openSync(path, "r+"); }
    #live() { if (this.#closed) throw dom("InvalidStateError", "The access handle was closed."); }
    read(view, opts = {}) {
      this.#live();
      const b = view instanceof Uint8Array ? view : new Uint8Array(view.buffer ?? view, view.byteOffset ?? 0, view.byteLength);
      const at = opts.at ?? this.#at, n = readSync(this.#fd, b, 0, b.byteLength, at);
      this.#at = at + n;
      return n;
    }
    write(view, opts = {}) {
      this.#live();
      const b = view instanceof Uint8Array ? view : new Uint8Array(view.buffer ?? view, view.byteOffset ?? 0, view.byteLength);
      const at = opts.at ?? this.#at, size = fstatSync(this.#fd).size, grow = reserved(Math.max(size, at + b.byteLength)) - reserved(size);
      if (grow > 0 && usage(root) + grow > state.quota) throw new QuotaExceededError("The quota has been exceeded.", { quota: state.quota });
      const n = writeSync(this.#fd, b, 0, b.byteLength, at);
      this.#at = at + n;
      return n;
    }
    truncate(n) {
      this.#live();
      const size = fstatSync(this.#fd).size;
      if (reserved(n) > reserved(size) && usage(root) + reserved(n) - reserved(size) > state.quota) throw new QuotaExceededError("The quota has been exceeded.", { quota: state.quota });
      ftruncateSync(this.#fd, n);
      if (this.#at > n) this.#at = n;
    }
    getSize() { this.#live(); return fstatSync(this.#fd).size; }
    flush() { this.#live(); }
    close() { if (this.#closed) return; this.#closed = true; closeSync(this.#fd); open.delete(this.#path); }
  }

  class FileHandle {
    kind = "file";
    constructor(path, name) { this.path = path; this.name = name; }
    async createSyncAccessHandle() {
      if (!existsSync(this.path)) throw dom("NotFoundError", "A requested file or directory could not be found.");
      if (open.has(this.path)) throw dom("NoModificationAllowedError", "Access Handles cannot be created if there is another open Access Handle.");
      open.add(this.path);
      try { return new SyncHandle(this.path); } catch (e) { open.delete(this.path); throw e; }
    }
    async getFile() {
      if (!existsSync(this.path)) throw dom("NotFoundError", "A requested file or directory could not be found.");
      return new LiveFile(this.path, this.name);
    }
  }

  /** A File that reads its file when it is read, as Chromium's: once the entry is removed, a read throws NotFoundError. */
  class LiveFile extends File {
    #path;
    constructor(path, name) { super([], name, { type: "" }); this.#path = path; }
    #bytes() {
      if (!existsSync(this.#path)) throw dom("NotFoundError", "A requested file or directory could not be found at the time an operation was processed.");
      return readFileSync(this.#path);
    }
    get size() { return existsSync(this.#path) ? statSync(this.#path).size : 0; }
    async arrayBuffer() { const b = this.#bytes(); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
    async bytes() { return new Uint8Array(await this.arrayBuffer()); }
    async text() { return this.#bytes().toString("utf8"); }
    slice(...a) { return new Blob([this.#bytes()]).slice(...a); }
    stream() { const f = this; return new ReadableStream({ start(c) { try { c.enqueue(new Uint8Array(f.#bytes())); c.close(); } catch (e) { c.error(e); } } }); }
  }

  class DirHandle {
    kind = "directory";
    constructor(path, name) { this.path = path; this.name = name; }
    async getDirectoryHandle(name, { create = false } = {}) {
      const p = join(this.path, name);
      if (!existsSync(p)) { if (!create) throw dom("NotFoundError", "A requested file or directory could not be found."); mkdirSync(p); }
      else if (!statSync(p).isDirectory()) throw dom("TypeMismatchError", "The path supplied exists, but was not an entry of requested type.");
      return new DirHandle(p, name);
    }
    async getFileHandle(name, { create = false } = {}) {
      const p = join(this.path, name);
      if (!existsSync(p)) { if (!create) throw dom("NotFoundError", "A requested file or directory could not be found."); closeSync(openSync(p, "w")); }
      else if (statSync(p).isDirectory()) throw dom("TypeMismatchError", "The path supplied exists, but was not an entry of requested type.");
      return new FileHandle(p, name);
    }
    async removeEntry(name, { recursive = false } = {}) {
      const p = join(this.path, name);
      if (!existsSync(p)) throw dom("NotFoundError", "A requested file or directory could not be found.");
      if (open.has(p)) throw dom("NoModificationAllowedError", "The file is open.");
      if (!recursive && statSync(p).isDirectory() && readdirSync(p).length) throw dom("InvalidModificationError", "The object can not be modified in this way.");
      rmSync(p, { recursive: true, force: true });
    }
    async *entries() {
      for (const e of readdirSync(this.path, { withFileTypes: true })) yield [e.name, e.isDirectory() ? new DirHandle(join(this.path, e.name), e.name) : new FileHandle(join(this.path, e.name), e.name)];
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
    async estimate() { return { quota: state.quota, usage: usage(root) }; },
  };
  const nav = globalThis.navigator ?? {};
  Object.defineProperty(nav, "storage", { value: storage, configurable: true });
  Object.defineProperty(nav, "locks", { value: locks, configurable: true });
  if (!globalThis.navigator) Object.defineProperty(globalThis, "navigator", { value: nav, configurable: true });
  return { usage: () => usage(root), setQuota: (n) => { state.quota = n; } };
}
