// A cocalc.ai project's files, as Sagebrush reaches them: the project's file-sync service (the Jan 4 plan, 2.6), the
// page token's only subject.  These seven calls are all there is: no general file API, no watchers.  The page's
// session (which holds the token) provides a client of this shape; FakeFileSync is an in-memory one for tests.
//
// Paths are the project's, relative to its home folder, "/"-separated, with no leading "/" ("data/x.csv"; "" is the
// top, for list).  A version is opaque: it changes whenever the
// file does.  The service writes only by compare-and-swap on the content's SHA-256 (writeIfUnchanged) or by exclusive
// create, and deletes by moving into Trash.

/** One entry of a folder listing. */
export interface ListEntry {
  name: string;
  isDir: boolean;
  size: number;
  version: string;
}
/** A file's bytes, with the version and SHA-256 they are. */
export interface ReadResult {
  bytes: Uint8Array;
  version: string;
  sha256: string;
}
/** What a write made. */
export interface Written {
  version: string;
  sha256: string;
}
/** A file's cheap version (stat only, no hashing), or that it is missing. */
export type Stamp = { path: string; size: number; mtime_ns: number; ino: number } | { path: string; missing: true };

export interface FileSync {
  list(dir: string): Promise<ListEntry[]>;
  versions(paths: string[]): Promise<Stamp[]>;
  read(path: string): Promise<ReadResult>;
  /** the file's new content, only if its content is still `baseSha`'s; else CONFLICT (never retried by the client) */
  writeIfUnchanged(path: string, bytes: Uint8Array, baseSha: string): Promise<Written>;
  /** a new file, only if nothing is at `path` (no parent folders made); else EEXIST */
  create(path: string, bytes: Uint8Array): Promise<Written>;
  /** with `ifVersion`: only if `from` is still a regular file of that version, checked with the move under the path's
   * lock; else CONFLICT, its version the current one (null: missing, or not a regular file) */
  rename(from: string, to: string, opts?: { ifVersion?: string }): Promise<void>;
  /** a move into the project's Sagebrush Trash; `ifVersion` as rename's */
  trash(path: string, opts?: { ifVersion?: string }): Promise<{ trashedAs: string }>;
  /** a new folder, its parents too; one that is there is fine (asked of the service; until it is there, Python's
   * mkdir is refused) */
  mkdir?(path: string): Promise<void>;
}

/** The session's errors are plain objects with a code (the client throws them as they are, so they are matched by
 * `code`, never by class): OFFLINE, AUTH_LAPSED, PROJECT_MOVING (retryMs), PROJECT_NOT_RESIDENT, ARCHIVED,
 * RATE_LIMITED (retryMs), DISK_FULL, NOT_FOUND, EEXIST, CONFLICT (with the current version), TOO_LARGE. */
export type FileSyncFailure = { code: string; message?: string; retryMs?: number; version?: string };
export const failureCode = (e: unknown): string | null => (e && typeof e === "object" && typeof (e as any).code === "string" ? (e as any).code : null);
/** One of those errors, as the in-memory service throws them. */
export class FileSyncError extends Error {
  constructor(readonly code: string, message: string, readonly version?: string | null) {
    super(message);
  }
}

export const MAX_VERSIONS = 64;

// ------------------------------------------------------------------ an in-memory service (tests)

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
export async function sha256Of(b: Uint8Array): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", b as BufferSource));
}
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const parentOf = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";
// (a project-relative path as this service keeps it, absolute; "" is the top.  The tests' own helpers (put, addFolder,
// get) take either form)
const norm = (p: string, tests = false) => {
  if (tests && p.startsWith("/")) p = p.slice(1);
  if (typeof p !== "string" || p.startsWith("/") || p.endsWith("/") || p.split("/").some((s) => s === "." || s === "..") || (p !== "" && p.split("/").some((s) => s === ""))) throw new FileSyncError("BAD_PATH", `${p}: not a project path`);
  return "/" + p;
};

/**
 * The service in memory: files are path -> bytes; a folder exists while it holds something or was made by `mkdir`
 * (tests), as on a disk.  `calls` counts each call by name, so tests can show what a read or a listing cost.
 */
export class FakeFileSync implements FileSync {
  private files = new Map<string, { bytes: Uint8Array; n: number; ino: number }>();
  private dirs = new Set<string>(["/"]);
  private n = 0;
  private ino = 0;
  readonly calls: Record<string, number> = {};
  readonly trashed: string[] = [];

  private count(op: string) {
    this.calls[op] = (this.calls[op] ?? 0) + 1;
  }
  private isDir(p: string) {
    if (this.dirs.has(p)) return true;
    const pre = p === "/" ? "/" : p + "/";
    for (const k of this.files.keys()) if (k.startsWith(pre)) return true;
    return false;
  }
  private ensureParents(p: string) {
    for (let d = parentOf(p); d !== "/"; d = parentOf(d)) {
      if (this.files.has(d)) throw new FileSyncError("NOT_FOUND", `${d}: not a folder`);
      this.dirs.add(d);
    }
  }
  /** (tests) a file put as if by someone else: a new version */
  put(path: string, content: Uint8Array | string) {
    const p = norm(path, true);
    this.ensureParents(p);
    const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
    const old = this.files.get(p);
    this.files.set(p, { bytes, n: ++this.n, ino: old?.ino ?? ++this.ino });
  }
  /** (tests) an empty folder, as if made elsewhere (the service's own mkdir is `withMkdir`'s) */
  addFolder(path: string) {
    const p = norm(path, true);
    this.ensureParents(p + "/x");
    this.dirs.add(p);
  }
  /** (tests) a file's bytes now, or undefined */
  get(path: string): Uint8Array | undefined {
    return this.files.get(norm(path, true))?.bytes;
  }

  async list(dir: string): Promise<ListEntry[]> {
    this.count("list");
    const d = norm(dir);
    if (this.files.has(d)) throw new FileSyncError("NOT_FOUND", `${d}: not a folder`);
    if (!this.isDir(d)) throw new FileSyncError("NOT_FOUND", `${d}: no such folder`);
    const pre = d === "/" ? "/" : d + "/";
    const out = new Map<string, ListEntry>();
    for (const [k, f] of this.files) {
      if (!k.startsWith(pre)) continue;
      const rest = k.slice(pre.length);
      const name = rest.split("/")[0];
      if (rest.includes("/")) out.set(name, { name, isDir: true, size: 0, version: "d" });
      else out.set(name, { name, isDir: false, size: f.bytes.length, version: `v${f.n}` });
    }
    for (const k of this.dirs) {
      if (k !== d && k.startsWith(pre) && !k.slice(pre.length).includes("/")) out.set(k.slice(pre.length), { name: k.slice(pre.length), isDir: true, size: 0, version: "d" });
    }
    return [...out.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
  }
  async versions(paths: string[]): Promise<Stamp[]> {
    this.count("versions");
    if (paths.length > MAX_VERSIONS) throw new FileSyncError("EINVAL", `at most ${MAX_VERSIONS} paths`);
    return paths.map((path) => {
      const f = this.files.get(norm(path));
      return f ? { path, size: f.bytes.length, mtime_ns: f.n, ino: f.ino } : { path, missing: true as const };
    });
  }
  async read(path: string): Promise<ReadResult> {
    this.count("read");
    const p = norm(path);
    const f = this.files.get(p);
    if (!f) throw new FileSyncError("NOT_FOUND", `${p}: ${this.isDir(p) ? "a folder, not a file" : "no such file"}`);
    return { bytes: f.bytes.slice(), version: `v${f.n}`, sha256: await sha256Of(f.bytes) };
  }
  async writeIfUnchanged(path: string, bytes: Uint8Array, baseSha: string): Promise<Written> {
    this.count("writeIfUnchanged");
    const p = norm(path);
    // (the hash awaits, and meanwhile the file may be replaced or edited in place: the compare and the swap are done
    // together on the content of now, hashed again whenever it is no longer the snapshot that was hashed)
    for (;;) {
      const f = this.files.get(p);
      if (!f) throw new FileSyncError("CONFLICT", `${p}: changed elsewhere`, undefined);
      const snap = f.bytes.slice();
      const sha = await sha256Of(snap);
      const now = this.files.get(p);
      if (now && !sameBytes(now.bytes, snap)) continue;
      if (!now || sha !== baseSha) throw new FileSyncError("CONFLICT", `${p}: changed elsewhere`, now ? `v${now.n}` : undefined);
      this.files.set(p, { bytes: bytes.slice(), n: ++this.n, ino: now.ino });
      break;
    }
    return { version: `v${this.n}`, sha256: await sha256Of(bytes) };
  }
  async create(path: string, bytes: Uint8Array): Promise<Written> {
    this.count("create");
    const p = norm(path);
    if (this.files.has(p) || this.isDir(p)) throw new FileSyncError("EEXIST", `${p}: already exists`);
    if (!this.isDir(parentOf(p))) throw new FileSyncError("NOT_FOUND", `${parentOf(p)}: no such folder (no parent folders are made)`);
    this.files.set(p, { bytes: bytes.slice(), n: ++this.n, ino: ++this.ino });
    return { version: `v${this.n}`, sha256: await sha256Of(bytes) };
  }
  // (ifVersion: the source a regular file of that version, else CONFLICT with its version or null)
  private ifVersion(p: string, opts?: { ifVersion?: string }) {
    if (opts?.ifVersion === undefined) return;
    const f = this.files.get(p);
    if (!f || `v${f.n}` !== opts.ifVersion) throw new FileSyncError("CONFLICT", `${p}: not that version`, f ? `v${f.n}` : null);
  }
  async rename(from: string, to: string, opts?: { ifVersion?: string }): Promise<void> {
    this.count("rename");
    const a = norm(from), b = norm(to);
    this.ifVersion(a, opts);
    const f = this.files.get(a);
    if (!f) throw new FileSyncError("NOT_FOUND", `${a}: ${this.isDir(a) ? "folders are not renamed here" : "no such file"}`);
    if (this.files.has(b) || this.isDir(b)) throw new FileSyncError("EEXIST", `${b}: already exists`);
    if (!this.isDir(parentOf(b))) throw new FileSyncError("NOT_FOUND", `${parentOf(b)}: no such folder`);
    this.files.delete(a);
    this.files.set(b, { ...f, n: ++this.n });
  }
  async trash(path: string, opts?: { ifVersion?: string }): Promise<{ trashedAs: string }> {
    this.count("trash");
    const p = norm(path);
    this.ifVersion(p, opts);
    const trashedAs = `.local/share/sagebrush/trash${p}`;
    if (this.files.delete(p)) {
      this.trashed.push(p);
      return { trashedAs };
    }
    if (!this.isDir(p)) throw new FileSyncError("NOT_FOUND", `${p}: no such file`);
    const pre = p + "/";
    for (const k of [...this.files.keys()]) if (k.startsWith(pre)) this.files.delete(k);
    for (const k of [...this.dirs]) if (k === p || k.startsWith(pre)) this.dirs.delete(k);
    this.trashed.push(p);
    return { trashedAs };
  }
  /** (tests) the service with mkdir (asked of the facade): recursive; a folder that is there is fine */
  withMkdir(): this {
    (this as FileSync).mkdir = async (path: string) => {
      this.count("mkdir");
      const p = norm(path);
      if (this.files.has(p)) throw new FileSyncError("EEXIST", `${p}: a file`);
      this.ensureParents(p + "/x");
      this.dirs.add(p);
    };
    return this;
  }
}
