// A stand-in for the Origin Private File System, for the export's unit rows (test-export-unit.mjs; not shipped). It
// keeps its files in a real directory, so the page side and a real bun Worker (the export's own worker.ts) see the same
// files, as two threads of one origin do. It fails as Chromium does where the export depends on it:
//   - a write past the quota throws a DOMException named QuotaExceededError, and writes nothing (partway through an
//     export: the quota is checked at each write, against what the directory holds then);
//   - a sync handle that was closed refuses every call with an InvalidStateError DOMException;
//   - a second sync handle on a file that has one throws NoModificationAllowedError;
//   - getFileHandle / getDirectoryHandle / removeEntry of a missing name throw NotFoundError.
// What it doesn't model is said in the rows that rely on it; the real OPFS rows stay in Chromium.
import { closeSync, existsSync, fstatSync, ftruncateSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";

const dom = (name, message) => new DOMException(message, name);

function usage(root) {
  let n = 0;
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else n += statSync(p).size; } };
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
    #fd; #path; #closed = false;
    constructor(path) { this.#path = path; this.#fd = openSync(path, "r+"); }
    #live() { if (this.#closed) throw dom("InvalidStateError", "The access handle was closed."); }
    read(view, opts = {}) {
      this.#live();
      const b = view instanceof Uint8Array ? view : new Uint8Array(view.buffer ?? view, view.byteOffset ?? 0, view.byteLength);
      return readSync(this.#fd, b, 0, b.byteLength, opts.at ?? 0);
    }
    write(view, opts = {}) {
      this.#live();
      const b = view instanceof Uint8Array ? view : new Uint8Array(view.buffer ?? view, view.byteOffset ?? 0, view.byteLength);
      const at = opts.at ?? 0, size = fstatSync(this.#fd).size, grow = Math.max(0, at + b.byteLength - size);
      if (grow > 0 && usage(root) + grow > state.quota) throw dom("QuotaExceededError", "The quota has been exceeded.");
      return writeSync(this.#fd, b, 0, b.byteLength, at);
    }
    truncate(n) {
      this.#live();
      const size = fstatSync(this.#fd).size;
      if (n > size && usage(root) + (n - size) > state.quota) throw dom("QuotaExceededError", "The quota has been exceeded.");
      ftruncateSync(this.#fd, n);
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
      return new File([readFileSync(this.path)], this.name);
    }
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
    async removeEntry(name) {
      const p = join(this.path, name);
      if (!existsSync(p)) throw dom("NotFoundError", "A requested file or directory could not be found.");
      if (open.has(p)) throw dom("NoModificationAllowedError", "The file is open.");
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
