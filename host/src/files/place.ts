// This host's files, for the person's clients (the fs.* verbs, verbs/fs.ts) and the host's MCP file tools
// (tools/file-tools.ts). The host runs as the person's own OS user, with the rights of their ssh session, so its files
// are that user's whole filesystem, as that user sees it. One part is never reachable through here: the host's own
// folder (its keys, devices, admin token and conversations), whose secrets would let a reader act as the host.
//   - Paths are absolute and normalised (address.ts's normPath); a control character, a relative path or one going
//     above the root is refused before anything is touched.
//   - The host's folder is refused for every operation (reading, listing, stat, writing, watching, searching) by its
//     path as configured, by its real path when the host started, and by its real path now; a path is refused if its
//     real path is inside any of them. A link leading into it is refused the same way, whatever its name. A path
//     that exists but whose real path can't be resolved is refused, never taken as written.
//   - Nothing is ever overwritten by a move, a copy, a restore or a create; a write replaces a file only atomically (a
//     temporary file beside it, renamed over it), and with an etag only over the version that was read. A move or a
//     trash across disks is refused (copy, then trash the original), so nothing is ever half moved.
//   - The root, the home folder and any folder holding the host's (as configured or as real) are never moved or
//     trashed.
//   - The Trash is <host folder>/trash: what's trashed is moved there whole, with its original path recorded first,
//     and is only reached through trash, trashList and restore.
//   - Work over many files (a copy, a search, a listing) is bounded in entries, bytes and time, and yields to the
//     host's other work as it goes.
// What this protects: the host's secrets from a client's request or an MCP file tool's call. A check and the
// operation it guards run in one synchronous step, so another request can't change the path in between. It does NOT
// protect against the person's own processes, which run as the same user: Claude Code, Codex and their shells among
// them (their own file tools and commands aren't these). Isolation profiles (separate users, containers) are what keep
// agents out of the host's folder.
import { closeSync, existsSync, fchmodSync, fsyncSync, rmdirSync, fstatSync, writeSync, linkSync, lstatSync, mkdirSync, openSync, opendirSync, readFileSync, readSync, readdirSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync, chmodSync, constants as FS, type Stats } from "node:fs";
import { cp, lstat, readdir } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { folderExpect, type FolderExpect, type FolderRow } from "../../../web/workspace/folder-expect.ts";
import { startedAt } from "../kernels/started.ts";
import { forThePerson, inOwnRoom, writeFileAtomic } from "../state-file.ts";
import { normPath } from "../address.ts";
import { letGo, readLease, renameNoReplace } from "./noreplace.ts";

export type Reason = "not_found" | "exists" | "conflict" | "not_a_folder" | "is_a_folder" | "not_empty" | "denied" | "too_large" | "refused";
/** A file operation refused or failed, plainly: `reason` for a client to act on, the message for a person. */
export class FsError extends Error { constructor(msg: string, readonly reason: Reason = "refused") { super(msg); } }

export type Kind = "file" | "dir" | "link";
export type Entry = { name: string; kind: Kind; target?: "file" | "dir"; linkVersion?: string; size: number; mtime: number; etag?: string };
export type TrashItem = { id: string; path: string; time: number; kind: Kind; size: number };

export const LIST_MAX = 5000, PAGE_DEFAULT = 500, PAGE_NAMES_MAX = 200_000, READ_MAX = 16 << 20, WRITE_MAX = 64 << 20, SEARCH_MAX = 200, SEARCH_DEPTH = 8, SEARCH_FOLDERS_MAX = 20_000;
export const COPY_ENTRIES_MAX = 50_000, COPY_BYTES_MAX = 4 * 1024 ** 3, COUNT_ENTRIES_MAX = 20_000;
const KEEP_MS = 5 * 60_000, KEEP_MAX = 16;
/** A guarded write compares the version it replaces by its bytes' digest up to this size (by its stat above it). */
export const DIGEST_MAX = 256 << 20;
const SKIP = new Set(["node_modules", ".git"]);
const NO_HARD_LINKS = ["EPERM", "ENOTSUP", "EOPNOTSUPP", "EMLINK", "ENOSYS"];
/** tests only: as if this disk had no hard links */
let noHardLinks = false;
/** Tests only: do without hard links (as on a disk that has none). */
export function withoutHardLinks(on: boolean) { noHardLinks = on; }

/** A file's version: its inode, size, and both times (the change time moves with any write, even one that puts the
 *  modification time back), so a change in place is never taken for the version that was read. */
export const etagOf = (st: Stats) => `${st.ino}-${st.size}-${st.mtimeMs}-${st.ctimeMs}`;
/** A private name beside `dir`'s entries for work in progress: short (any file name fits the 255-byte limit), and a
 *  dot file (left out of listings). */
const scratchName = (dir: string, kind: string) => join(dir, `.sb-${randomBytes(6).toString("hex")}.${kind}`);
const ASIDE = /^\.sb-[0-9a-f]{12}\.moving$/;
/** `s` cut to at most `n` bytes of UTF-8, never in the middle of a character. */
export function bytesCut(s: string, n: number): string {
  let out = "", used = 0;
  for (const ch of s) { const b = Buffer.byteLength(ch); if (used + b > n) break; out += ch; used += b; }
  return out;
}
/** A test's hook into the steps where another process could act: called with the step's name. */
export type Race = (step: string) => void;
const kindOf = (st: Stats): Kind => (st.isSymbolicLink() ? "link" : st.isDirectory() ? "dir" : "file");
/** File systems where case doesn't tell names apart (macOS's and Windows' usual ones): compared without case there. */
const FOLD = process.platform === "darwin" || process.platform === "win32";
const fold = (p: string) => (FOLD ? p.toLowerCase() : p);
export const under = (p: string, root: string) => { const a = fold(p), r = fold(root); return a === r || a.startsWith(r === "/" ? "/" : r + "/"); };
const tick = () => new Promise<void>((r) => setImmediate(r));
/** An OS error as an FsError: its reason, and words a person reads (never the OS's own message: it may name paths). */
export function fsError(e: unknown): FsError {
  if (e instanceof FsError) return e;
  const code = (e as any)?.code;
  const map: Record<string, [Reason, string]> = {
    ENOENT: ["not_found", "no such file or folder"], EACCES: ["denied", "permission denied"], EPERM: ["denied", "permission denied"],
    ENOTDIR: ["not_a_folder", "not a folder"], EISDIR: ["is_a_folder", "it's a folder"], EEXIST: ["exists", "it already exists"],
    ENOTEMPTY: ["not_empty", "the folder isn't empty"], ELOOP: ["refused", "too many links in the path"], ENAMETOOLONG: ["refused", "the name is too long"],
    EXDEV: ["refused", "it's on another disk"], ENOSPC: ["refused", "the disk is full"], EDQUOT: ["refused", "your share of the disk is full"], EROFS: ["denied", "the disk is read-only"],
    EBUSY: ["refused", "it's in use"], EMFILE: ["refused", "too many files are open"],
  };
  const m = typeof code === "string" ? map[code] : undefined;
  // (the system's own code, for callers that go by it; nothing else of its error, which may name a path)
  return Object.assign(m ? new FsError(m[1], m[0]) : new FsError(typeof code === "string" && /^E[A-Z]{2,15}$/.test(code) ? `the operation failed (${code})` : "the operation failed", "refused"), { cause: { code } });
}

/** The disk's own failures (no room, a quota, an error of its own, read only), and this process's number of open files:
 *  whatever comes next would meet the same. The code, also of an error that fsError has put into words; else null. */
export function diskFailure(e: unknown): string | null {
  const x = e as { code?: unknown; cause?: { code?: unknown } } | null, c = String(x?.code ?? x?.cause?.code ?? "");
  return ["ENOSPC", "EDQUOT", "EIO", "EROFS", "EMFILE", "ENFILE"].includes(c) ? c : null;
}
/** A folder's names written out to the disk. Thrown: the disk's own failures; not that a file system, or Windows, has no
 *  such call for a folder. (`before`: tests only, it may throw as the disk would) */
export function settleFolder(dir: string, before?: (dir: string) => void): void {
  try { before?.(dir); const fd = openSync(dir, "r"); try { fsyncSync(fd); } finally { closeSync(fd); } } catch (e) { if (diskFailure(e)) throw e; }
}

/** A path from a client or an agent: absolute and normalised, or FsError. */
export function absOf(p: unknown): string {
  if (typeof p !== "string" || !p) throw new FsError("give an absolute path");
  if (/[\u0000-\u001f\u007f-\u009f]/.test(p)) throw new FsError("a path can't have control characters");
  if (!p.startsWith("/")) throw new FsError(`"${p.slice(0, 200)}" isn't an absolute path`);
  const n = normPath(p);
  if (n === null) throw new FsError("that path goes above the root, or is too long");
  return n;
}
const exists = (p: string) => { try { lstatSync(p); return true; } catch { return false; } };
/** The real path of `abs`, whether it exists or not: its deepest existing folder's real path, and the rest. With
 *  `entry`, the last component itself isn't followed (a link is itself, not where it leads). A link that leads
 *  nowhere is followed by what it says (so a link to "<host folder>/x (deleted)" is still the host's); a path that
 *  exists but can't be resolved otherwise (a loop, a folder it can't search) is refused, never taken as written. */
export function realish(abs: string, entry = false, depth = 0): string {
  if (entry && abs !== "/") return join(realish(dirname(abs), false, depth), basename(abs));
  if (depth > 40) throw new FsError(`${abs}: too many links in the path`, "denied");
  let at = abs; const rest: string[] = [];
  for (;;) {
    try { const r = realpathSync(at); return rest.length ? join(r, ...rest.reverse()) : r; }
    catch {
      let l: Stats | null = null; try { l = lstatSync(at); } catch {}
      if (l) {
        if (!l.isSymbolicLink()) throw new FsError(`${abs} can't be resolved to a real path`, "denied");
        let t: string; try { t = readlinkSync(at); } catch { throw new FsError(`${abs} can't be resolved to a real path`, "denied"); }
        const next = normPath(t.startsWith("/") ? t : join(dirname(at), t));
        if (next === null) throw new FsError(`${abs} can't be resolved to a real path`, "denied");
        return realish(rest.length ? join(next, ...rest.reverse()) : next, false, depth + 1);
      }
      if (at === "/") return abs;
      rest.push(basename(at)); at = dirname(at);
    }
  }
}

export function natCmp(a: string, b: string): number {
  const n = a.length, m = b.length;
  let i = 0, j = 0;
  while (i < n && j < m) {
    let x = a.charCodeAt(i), y = b.charCodeAt(j);
    if (x >= 48 && x <= 57 && y >= 48 && y <= 57) {
      while (i < n && a.charCodeAt(i) === 48) i++;
      while (j < m && b.charCodeAt(j) === 48) j++;
      const si = i, sj = j;
      while (i < n && a.charCodeAt(i) >= 48 && a.charCodeAt(i) <= 57) i++;
      while (j < m && b.charCodeAt(j) >= 48 && b.charCodeAt(j) <= 57) j++;
      if (i - si !== j - sj) return i - si - (j - sj);
      for (let t = 0; t < i - si; t++) { const d = a.charCodeAt(si + t) - b.charCodeAt(sj + t); if (d) return d; }
      continue;
    }
    if (x >= 65 && x <= 90) x += 32; else if (x < 128 && !(x >= 48 && x <= 57) && !(x >= 97 && x <= 122)) x -= 128;
    if (y >= 65 && y <= 90) y += 32; else if (y < 128 && !(y >= 48 && y <= 57) && !(y >= 97 && y <= 122)) y -= 128;
    if (x !== y) return x - y;
    i++; j++;
  }
  if (n - i !== m - j) return n - i - (m - j);
  return a < b ? -1 : a > b ? 1 : 0;
}

type Kept = { names: string[]; kinds: Uint8Array; version: string; mtime: number; ctime: number; at: number; used: number; truncated: boolean };
let seq = 0;

/** Every entry, including hidden files, empty folders and links. Never follow a link from inside
 *  the Trash. A failed read fails the comparison. Yield even for a single large folder. */
async function folderInTrash(root: string, signal?: AbortSignal): Promise<FolderExpect> {
  const rows: FolderRow[] = [], todo = [""];
  while (todo.length) {
    signal?.throwIfAborted();
    const path = todo.pop()!, dir = join(root, path);
    for (const name of await readdir(dir)) {
      const rel = path ? path + "/" + name : name;
      const st = lstatSync(join(dir, name));
      if (st.isDirectory()) { rows.push([rel, -1, ""]); todo.push(rel); }
      else rows.push([rel, st.isSymbolicLink() ? -2 : st.size, etagOf(st)]);
      if (rows.length % 128 === 0) { await tick(); signal?.throwIfAborted(); }
    }
  }
  return folderExpect(rows);
}

/** Which folder it is, and which one it's in. */
function moveIdentity(path: string, folder: Stats): string {
  const parent = statSync(dirname(path));
  return JSON.stringify([parent.dev, parent.ino, folder.dev, folder.ino]);
}

/** The process checking a move, distinguished from a later one with the same number. */
function stillChecking(marker: string): boolean {
  const text = readFileSync(marker, "utf8");
  let by;
  try { by = JSON.parse(text); } catch { return false; }
  const { pid, started } = by ?? {};
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  const now = startedAt(pid);
  if (now !== null) return !started || now === started;
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code !== "ESRCH"; }
}

export type PlaceOptions = {
  /** the person's home folder (the Files tree starts there; "~/" addresses are under it) */
  home: string;
  /** the host's own folder: never reachable through here (its trash/ is the Trash) */
  dir: string;
  /** a copy's bounds (default COPY_ENTRIES_MAX entries, COPY_BYTES_MAX bytes) */
  copyMax?: { entries: number; bytes: number };
  /** tests only: called at the steps where another process could act (Race) */
  race?: Race;
};

export class Place {
  readonly home: string;
  readonly dir: string;
  readonly trashDir: string;
  /** the host's folder's real path when the host started (kept: moving a link's parent later doesn't change it) */
  private dirAtStart: string;
  private kept = new Map<string, Kept>();
  private copyMax: { entries: number; bytes: number };
  private race: Race;
  constructor(o: PlaceOptions) {
    this.race = o.race ?? (() => {});
    this.copyMax = o.copyMax ?? { entries: COPY_ENTRIES_MAX, bytes: COPY_BYTES_MAX };
    const h = normPath(o.home), d = normPath(o.dir);
    if (!h || !d) throw new Error("the home folder and Sagebrush's folder must be absolute paths");
    this.home = h; this.dir = d;
    this.trashDir = join(d, "trash");
    this.dirAtStart = realish(d);
  }
  /** The home folder's real path now (its own, where that can't be told). */
  homeReal(): string { try { return realish(this.home); } catch { return this.home; } }
  /** The host's folder: as configured, as it was when the host started, and its real path now. */
  private roots(): string[] {
    let now = this.dirAtStart; try { now = realish(this.dir); } catch {}
    return [...new Set([this.dir, this.dirAtStart, now])];
  }
  private inRoots(p: string) { return this.roots().some((r) => under(p, r)); }

  // ---- the rule
  /** `abs` checked: refused if it, or its real path (the entry itself, with `entry`), is in the host's folder. Its
   *  real path. */
  private reach(abs: string, entry = false): string {
    const r = realish(abs, entry);
    if (this.inRoots(abs) || this.inRoots(r) || (!entry && this.inRoots(realish(abs, true)))) throw new FsError(`${abs} is Sagebrush's own folder: it isn't reachable through Files or an agent's file tools`, "denied");
    return r;
  }
  /** Why `abs` can't be moved away or trashed: the root, the home folder, or a folder holding the host's (as
   *  configured or as real). */
  private movable(abs: string) {
    if (abs === "/") throw new FsError("not the whole filesystem", "refused");
    const r = this.reach(abs, true);
    if (abs === this.home || r === realish(this.home)) throw new FsError("not the home folder itself", "refused");
    if (this.roots().some((d) => under(d, r) || under(d, abs))) throw new FsError(`not ${abs}: Sagebrush's own folder is inside it`, "refused");
    return r;
  }
  /** Whether `abs` may be reached (for a caller deciding without throwing): null, or why not. */
  whyNot(abs: string): string | null { try { this.reach(absOf(abs)); return null; } catch (e) { return fsError(e).message; } }

  // ---- reading
  stat(p: unknown) {
    const abs = absOf(p);
    this.reach(abs);
    try {
      const l = lstatSync(abs);
      let st = l, target: "file" | "dir" | undefined;
      if (l.isSymbolicLink()) { try { st = statSync(abs); target = st.isDirectory() ? "dir" : "file"; } catch { st = l; } }
      return { path: abs, kind: kindOf(l), ...(target ? { target } : {}), size: st.size, mtime: st.mtimeMs, etag: etagOf(st) };
    } catch (e) { throw fsError(e); }
  }
  /** An entry of a folder. A link whose target is the host's (or can't be resolved): only the link itself is told. */
  private entryOf(dir: string, name: string): Entry | null {
    const f = join(dir, name);
    try {
      const l = lstatSync(f);
      if (l.isSymbolicLink()) {
        let hidden = false; try { hidden = this.inRoots(realish(f)); } catch { hidden = true; }
        let s: Stats | null = null; if (!hidden) { try { s = statSync(f); } catch {} }
        return { name, kind: "link", linkVersion: etagOf(l), ...(s ? { target: s.isDirectory() ? "dir" as const : "file" as const, etag: etagOf(s) } : {}), size: s ? s.size : 0, mtime: s ? s.mtimeMs : l.mtimeMs };
      }
      return { name, kind: l.isDirectory() ? "dir" : "file", size: l.size, mtime: l.mtimeMs, etag: etagOf(l) };
    } catch { return null; }
  }
  /** A folder's entries, folders first then names (the tree's order), at most LIST_MAX; the host's folder never one. */
  list(p: unknown) {
    const abs = absOf(p);
    const real = this.reach(abs);
    let st: Stats; try { st = statSync(abs); } catch (e) { throw fsError(e); }
    if (!st.isDirectory()) throw new FsError("not a folder", "not_a_folder");
    const names: string[] = [];
    let truncated = false;
    try {
      const h = opendirSync(abs);
      try { for (let e; (e = h.readSync()); ) { if (names.length >= LIST_MAX) { truncated = true; break; } names.push(e.name); } } finally { h.closeSync(); }
    } catch (e) { throw fsError(e); }
    const entries = names.filter((n) => !this.inRoots(join(real, n)) && !this.inRoots(join(abs, n))).map((n) => this.entryOf(abs, n)).filter((e): e is Entry => !!e);
    const isDir = (e: Entry) => e.kind === "dir" || e.target === "dir";
    entries.sort((a, b) => Number(isDir(b)) - Number(isDir(a)) || natCmp(a.name, b.name));
    return { path: abs, entries, ...(truncated ? { truncated: true } : {}) };
  }
  /** A page of a folder, in the tree's order: every page of one listing (one `version`) is a slice of the same order.
   *  The names (at most PAGE_NAMES_MAX) are read once and kept while the folder's mtime and ctime are the same (5
   *  minutes at most); only the slice asked for is stat'ed. `find`: where each of these names is in the order. */
  page(p: unknown, o: { offset?: unknown; limit?: unknown; hidden?: unknown; find?: unknown }) {
    const abs = absOf(p);
    const real = this.reach(abs);
    let st: Stats; try { st = statSync(abs); } catch (e) { throw fsError(e); }
    if (!st.isDirectory()) throw new FsError("not a folder", "not_a_folder");
    const k = this.order(abs, real, st, o.hidden === true);
    const total = k.names.length;
    const offset = Number.isSafeInteger(o.offset) && (o.offset as number) > 0 ? Math.min(o.offset as number, total) : 0;
    const limit = Number.isSafeInteger(o.limit) && (o.limit as number) > 0 ? Math.min(o.limit as number, LIST_MAX) : PAGE_DEFAULT;
    const entries: Entry[] = [];
    for (let i = offset; i < Math.min(total, offset + limit); i++) {
      const name = k.names[i];
      // (one gone since the folder was read: as it was read, so the slice's indexes stay the order's)
      entries.push(this.entryOf(abs, name) ?? { name, kind: k.kinds[i] === 1 ? "dir" : k.kinds[i] === 2 ? "link" : "file", size: 0, mtime: 0 });
    }
    let found: Record<string, number> | undefined;
    if (Array.isArray(o.find) && o.find.length) {
      found = {};
      for (const n of o.find.slice(0, 50)) if (typeof n === "string") { const at = k.names.indexOf(n); if (at >= 0) found[n] = at; }
    }
    return { path: abs, entries, offset, total, version: k.version, ...(k.truncated ? { truncated: true } : {}), ...(found ? { found } : {}) };
  }
  private order(abs: string, real: string, st: Stats, hidden: boolean): Kept {
    const key = `${hidden ? 1 : 0}${abs}`;
    const k = this.kept.get(key);
    if (k && k.mtime === st.mtimeMs && k.ctime === st.ctimeMs && Date.now() - k.at < KEEP_MS) { k.used = Date.now(); return k; }
    const dirs: string[] = [], files: string[] = [], kind = new Map<string, number>();
    let truncated = false;
    try {
      const h = opendirSync(abs);
      try {
        for (let de; (de = h.readSync()); ) {
          if (dirs.length + files.length >= PAGE_NAMES_MAX) { truncated = true; break; }
          const name = String(de.name);
          if (!hidden && name.startsWith(".")) continue;
          if (this.inRoots(join(real, name)) || this.inRoots(join(abs, name))) continue;
          const t = de.isDirectory() ? 1 : de.isSymbolicLink() ? 2 : 0;
          let isDir = t === 1;
          if (t === 2) { try { isDir = statSync(join(abs, name)).isDirectory(); } catch {} }
          (isDir ? dirs : files).push(name);
          kind.set(name, t);
        }
      } finally { h.closeSync(); }
    } catch (e) { throw fsError(e); }
    dirs.sort(natCmp); files.sort(natCmp);
    const names = dirs.concat(files);
    const kinds = new Uint8Array(names.length);
    for (let i = 0; i < names.length; i++) kinds[i] = kind.get(names[i])!;
    const out: Kept = { names, kinds, version: `${Math.round(st.mtimeMs)}-${names.length}-${++seq}`, mtime: st.mtimeMs, ctime: st.ctimeMs, at: Date.now(), used: Date.now(), truncated };
    this.kept.set(key, out);
    for (const [kk, v] of this.kept) if (Date.now() - v.at > KEEP_MS) this.kept.delete(kk);
    while (this.kept.size > KEEP_MAX) { let old: string | null = null, t = Infinity; for (const [kk, v] of this.kept) if (v.used < t) { t = v.used; old = kk; } if (old === null) break; this.kept.delete(old); }
    return out;
  }
  /** Bytes of a file: from `offset`, at most `length` (READ_MAX at most); `more` if there's more after. */
  read(p: unknown, offset?: unknown, length?: unknown) {
    const abs = absOf(p);
    this.reach(abs);
    let fd: number;
    // (opened first, then checked: the size and kind are the open file's, not a path's that may change meanwhile;
    //  non-blocking, so a FIFO is refused at once)
    try { fd = openSync(abs, FS.O_RDONLY | (FS.O_NONBLOCK ?? 0)); } catch (e) { throw fsError(e); }
    try {
      let fst: Stats; try { fst = fstatSync(fd); } catch (e) { throw fsError(e); }
      if (fst.isDirectory()) throw new FsError("it's a folder", "is_a_folder");
      if (!fst.isFile()) throw new FsError("not a file", "refused");
      const off = Number.isSafeInteger(offset) && (offset as number) >= 0 ? (offset as number) : 0;
      const want = Number.isSafeInteger(length) && (length as number) >= 0 ? Math.min(length as number, READ_MAX) : READ_MAX;
      const n = Math.max(0, Math.min(want, fst.size - off));
      const buf = Buffer.alloc(n);
      let got = 0;
      try { while (got < n) { const k = readSync(fd, buf, got, n - got, off + got); if (!k) break; got += k; } } catch (e) { throw fsError(e); }
      const data = got < n ? buf.subarray(0, got) : buf;
      return { path: abs, data, offset: off, size: fst.size, mtime: fst.mtimeMs, etag: etagOf(fst), ...(off + got < fst.size ? { more: true } : {}) };
    } finally { try { closeSync(fd); } catch {} }
  }

  // ---- writing
  /** Bytes to a file, atomically (a temporary file beside it, renamed over it). With `etag`: only if the file is still
   *  that version, else {conflict, etag}. With `create`: only if there's no such entry (a link to the name in between
   *  fails too). A link to a file: its target is written. `parents`: missing folders made. */
  write(p: unknown, data: Uint8Array, o: { etag?: string; create?: boolean; parents?: boolean } = {}): { etag: string; created: boolean } | { conflict: true; etag: string | null } {
    if (data.length > WRITE_MAX) throw new FsError(`at most ${WRITE_MAX >> 20} MB at once`, "too_large");
    let abs = absOf(p);
    this.reach(abs);
    let cur: Stats | null = null;
    try { cur = statSync(abs); } catch (e: any) { if (e?.code !== "ENOENT" && e?.code !== "ENOTDIR") throw fsError(e); }
    const lexists = !!cur || exists(abs);
    if (o.create && lexists) throw new FsError(`${abs} already exists`, "exists");
    if (typeof o.etag === "string" && (!cur || etagOf(cur) !== o.etag)) return { conflict: true, etag: cur ? etagOf(cur) : null };
    if (cur && !cur.isFile()) throw new FsError(cur.isDirectory() ? "it's a folder" : "not a file", cur.isDirectory() ? "is_a_folder" : "refused");
    // (a dangling link, without create: refused, never written through to wherever it points)
    if (!cur && lexists) throw new FsError(`${abs} is a link to nothing: it isn't written through`, "refused");
    if (cur) { try { abs = realpathSync(abs); } catch (e) { throw fsError(e); } this.reach(abs); }
    const parent = dirname(abs);
    if (o.parents) { this.reach(parent); try { mkdirSync(parent, { recursive: true }); } catch (e) { throw fsError(e); } }
    else if (!existsSync(parent)) throw new FsError(`no folder ${parent}`, "not_found");
    let tmp = scratchName(parent, "tmp");
    const mode = cur ? cur.mode & 0o7777 : 0o666;
    // (ours: written through a descriptor kept open to the end, so the etag answered is always the fstat of our own
    //  file, never a stat of the path afterwards, which another writer's save may name by then)
    let mine = -1;
    const writeAll = (fd: number) => { for (let off = 0; off < data.length; ) off += writeSync(fd, data, off, data.length - off); };
    /** `tmp` (ours, whole) to `abs`, never over anything, and never written at the name: a hard link (fails if the
     *  name is taken, however late); without hard links, a rename in one step that never replaces; with neither,
     *  refused (nothing written: on such a disk ours could only be written where another's save may already be).
     *  False if the name is taken. */
    let method: "link" | "rename" | null = null;
    const place = (): boolean => {
      try {
        if (method === "link") { linkSync(tmp, abs); return true; }
        if (method === "rename" && renameNoReplace(tmp, abs)) return true;
      } catch (e: any) { if (e?.code === "EEXIST") return false; throw e; }
      throw new FsError(`${abs} can't be written here without risking another program's save to it (this disk has neither hard links nor a rename that never replaces); nothing was written`, "refused");
    };
    /** Our temporary name removed, only if it's still ours (a hard link to ours, or ours not placed): never anything
     *  else that might be there. Gone already (renamed into place): nothing to do. */
    const dropTmp = () => { try { const t = lstatSync(tmp); if (mineId && t.ino === mineId.ino && t.dev === mineId.dev) unlinkSync(tmp); } catch {} };
    let held: string | null = null, placed: Stats | null = null, before: Stats | null = null, mineId: Stats | null = null;
    /** The answer once ours is in: success, with our own file's etag (the fstat of our descriptor, never a stat of the
     *  path), only if the name still holds our file, byte for byte ours and unchanged while that's read. Else the name
     *  holds another's save (a new file there, or written into ours): it's kept there, and the answer is a conflict
     *  with its etag (a new file: exists). */
    const result = (): { etag: string; created: boolean } | { conflict: true; etag: string | null } => {
      const e1 = fstatSync(mine);
      let ours = false; try { ours = sameBytes(mine, data); } catch {}
      const e2 = fstatSync(mine);
      let at: Stats | null = null; try { at = lstatSync(abs); } catch {}
      if (ours && etagOf(e1) === etagOf(e2) && at && at.ino === e2.ino && at.dev === e2.dev) return { etag: etagOf(e2), created: !cur };
      if (o.create) throw new FsError(`${abs} was saved by another at the same moment; theirs is kept there`, "exists");
      return { conflict: true, etag: at ? etagOf(at) : null };
    };
    try {
    try {
      mine = openSync(tmp, "wx+", mode);
      mineId = fstatSync(mine);
      writeAll(mine);
      if (cur) { try { fchmodSync(mine, mode); } catch {} }
      before = fstatSync(mine);
      this.race("write:staged");
      // (from here ours is only read: a descriptor of ours open for writing would keep ours from being proven (no read
      //  lease while a writer has it open))
      { const ro = openSync(tmp, FS.O_RDONLY | (FS.O_NOFOLLOW ?? 0)); if (fstatSync(ro).ino !== before.ino) { closeSync(ro); throw new FsError("our temporary file was replaced", "refused"); } closeSync(mine); mine = ro; }
      // (how ours can be put at the name without ever being written there, found before anything is touched: a hard
      //  link, else a rename in one step that never replaces; this disk having neither, refused now, the file as it was)
      if (o.create || !cur || typeof o.etag === "string") {
        method = placeMethod(parent, tmp);
        if (method === null) throw new FsError(`${abs} can't be written here without risking another program's save to it (this disk has neither hard links nor a rename that never replaces); nothing was written`, "refused");
      }
      if (o.create || !cur) {
        if (!place()) throw new FsError(`${abs} already exists`, "exists");
        this.race("write:linked");
        dropTmp();
      } else if (typeof o.etag === "string") {
        // (only over the version read, and nothing ever removed on a guess:
        //  - the version is checked by its etag (inode, size, both times), and its bytes' digest taken between two such
        //    checks;
        //  - it's taken aside under a private name in one step (so a save to the name afterwards is a new file there),
        //    and compared there by inode, size, modification time and digest (taking it aside moves its change time);
        //    anything else is a conflict, and it's renamed back;
        //  - ours goes in without replacing anything (a write after ours wins, and ours says conflict);
        //  - the version taken aside is removed only if it's proven to be the version read after it's gone (it's
        //    opened, unlinked, then read through the descriptor: a save that landed while it still had a name is seen).
        //    Saved to meanwhile: its bytes now come back at the name, ours is taken back (the same way: removed only if
        //    proven byte for byte ours; a save to ours comes back at the name too), and ours says conflict; whatever
        //    can't go back at the name is kept beside it as "NAME (kept)".
        //  For that moment the name is absent)
        this.race("write:before-capture");
        const v = versionOf(abs, o.etag);
        if (!v.ok) { dropTmp(); return { conflict: true, etag: v.etag }; }
        const pre = v.st, digest = v.digest;
        if (digest === null) { dropTmp(); throw new FsError(pre.size > DIGEST_MAX ? `${abs} is over ${DIGEST_MAX >> 20} MB: its version can't be checked, so it isn't replaced (write it whole without an etag)` : `${abs} can't be read, so its version can't be checked; it isn't replaced`, pre.size > DIGEST_MAX ? "too_large" : "denied"); }
        const now = () => { try { return etagOf(statSync(abs)); } catch { return null; } };
        this.race("write:checked");
        held = scratchName(parent, "held");
        try { renameSync(abs, held); } catch (e: any) { held = null; if (e?.code === "ENOENT") { dropTmp(); return { conflict: true, etag: null }; } throw e; }
        const h = lstatSync(held);
        if (h.ino !== pre.ino || h.dev !== pre.dev || h.size !== pre.size || h.mtimeMs !== pre.mtimeMs || digestOf(held, h.size) !== digest) {
          putBack(held, abs); held = null;
          dropTmp();
          return { conflict: true, etag: now() };
        }
        const asRead = (fd: number) => fstatSync(fd).size === pre.size && digestFd(fd) === digest;
        this.race("write:after-capture");
        if (!place()) {
          // (a new file at the name meanwhile: ours not written; the version taken aside removed if it's still the
          //  version read, else kept beside the new one)
          dropTmp();
          const f = proveAndDrop(held, asRead, this.race, "drop:opened"); held = null;
          if (!f.dropped) putBack(f.at, abs);
          return { conflict: true, etag: now() };
        }
        this.race("write:linked");
        // (ours under one name only, so its change time (in the etag answered) moves no more)
        dropTmp();
        placed = fstatSync(mine);
        this.race("write:placed");
        const f = proveAndDrop(held, asRead, this.race, "drop:opened");
        if (!f.dropped) {
          // (changed, or it can't be proven (someone has it open for writing): both kept, a conflict)
          const theirs = f.at, ours = placed; held = null; placed = null;
          try { closeSync(mine); } catch {} mine = -1;
          settle(abs, theirs, ours, data, this.race);
          return { conflict: true, etag: now() };
        }
        held = null;
        this.race("drop:done");
        // (the etag answered is ours, as it went in: a save through the name since then is another version, and a
        //  write with this etag over it is a conflict)
        placed = null;
      } else {
        // (no version given: a plain atomic replace)
        renameSync(tmp, abs);
        this.race("write:linked");
      }
    } catch (e: any) {
      // (an unexpected failure with the version taken aside: ours taken back if it went in (removed only if proven
      //  ours), and it renamed back (beside, as "NAME (kept)", if the name is taken))
      // (if the version taken aside is gone (a save to it at the last moment that couldn't be kept), ours stays at the
      //  name: the name is never left empty by a failure)
      if (held && exists(held)) { if (mine >= 0) { try { closeSync(mine); } catch {} mine = -1; } try { settle(abs, held, placed, data, this.race); } catch {} }
      // (only our temporary name: nothing at the name is ever removed by a failure)
      dropTmp();
      if (e instanceof FsError) throw e;
      if (e?.code === "EEXIST") throw new FsError(`${abs} already exists`, "exists");
      throw fsError(e);
    }
    return result();
    } finally { if (mine >= 0) { try { closeSync(mine); } catch {} } }
  }
  mkdir(p: unknown) {
    const abs = absOf(p);
    this.reach(abs);
    try { if (!statSync(abs).isDirectory()) throw new FsError(`${abs} is a file`, "exists"); return { path: abs, existed: true }; }
    catch (e: any) { if (e instanceof FsError) throw e; if (e?.code !== "ENOENT") throw fsError(e); }
    this.race("mkdir:looked");
    // (it says the first folder it made: none, and somebody else made this one since the look)
    try { return { path: abs, existed: mkdirSync(abs, { recursive: true }) === undefined }; } catch (e) { throw fsError(e); }
  }
  private refuseTaken(to: string) { if (exists(to)) throw new FsError(`${to} already exists; nothing is overwritten`, "exists"); }
  private refuseInside(from: string, to: string) { const rf = realish(from, true), rt = realish(to); if (under(rt, rf) || under(to, from)) throw new FsError(`${to} is inside ${from}`, "refused"); }
  /** A move on one disk; never over anything. Across disks it's refused: copy, then trash the original. */
  rename(f: unknown, t: unknown) {
    const from = absOf(f), to = absOf(t);
    if (!exists(from)) throw new FsError("no such file or folder", "not_found");
    this.movable(from); this.reach(to, true); this.reach(dirname(to));
    this.refuseTaken(to); this.refuseInside(from, to);
    if (!existsSync(dirname(to))) throw new FsError(`no folder ${dirname(to)}`, "not_found");
    moveNoReplace(from, to, this.race);
    return { from, to };
  }
  /** A copy on this computer, recursive, links copied as links; never over anything. Bounded (COPY_ENTRIES_MAX,
   *  COPY_BYTES_MAX), counted before anything is copied, and asynchronous: the host's other work goes on. */
  async copy(f: unknown, t: unknown) {
    const from = absOf(f), to = absOf(t);
    if (!exists(from)) throw new FsError("no such file or folder", "not_found");
    this.reach(from); this.reach(to, true); this.reach(dirname(to));
    // (nothing of the host's folder inside what's copied either)
    const rf = realish(from);
    if (this.roots().some((d) => under(d, rf) || under(d, from))) throw new FsError(`not ${from}: Sagebrush's own folder is inside it`, "refused");
    this.refuseTaken(to); this.refuseInside(from, to);
    if (!existsSync(dirname(to))) throw new FsError(`no folder ${dirname(to)}`, "not_found");
    // (a link is copied as a link, its text byte for byte (dangling or not), never as what it leads to)
    let lf: Stats; try { lf = lstatSync(from); } catch (e) { throw fsError(e); }
    if (lf.isSymbolicLink()) {
      const part = scratchName(dirname(to), "part");
      try {
        symlinkSync(readlinkSync(from, { encoding: "buffer" }), part);
        this.reach(to, true); this.reach(dirname(to));
        this.race("copy:before-place");
        moveNoReplace(part, to, this.race);
      } catch (e) { try { if (exists(part)) unlinkSync(part); } catch {} throw fsError(e); }
      return { from, to, files: 1, dirs: 0, bytes: 0 };
    }
    // (what's copied is the real path checked, by identity: if that path is something else by the end (a folder
    //  swapped meanwhile), the copy is removed and refused. Inside it, links are copied as links, never followed)
    const id0 = lstatSync(rf);
    const n = await countAsync(rf, this.copyMax);
    if (n.over) throw new FsError(`${from} is too big to copy here (more than ${this.copyMax.entries} entries or ${Math.round(this.copyMax.bytes / 1024 ** 2)} MB)`, "too_large");
    const part = scratchName(dirname(to), "part");
    const same = () => { try { const a = lstatSync(rf); return a.ino === id0.ino && a.dev === id0.dev && realish(from) === rf; } catch { return false; } };
    try {
      if (!same()) throw new FsError(`${from} changed while it was being copied; nothing was copied`, "conflict");
      await cp(rf, part, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true, preserveTimestamps: true });
      if (!same()) throw new FsError(`${from} changed while it was being copied; nothing was copied`, "conflict");
      this.reach(to, true); this.reach(dirname(to));
      this.race("copy:before-place");
      moveNoReplace(part, to, this.race);
    } catch (e) { try { rmSync(part, { recursive: true, force: true }); } catch {} throw fsError(e); }
    return { from, to, files: n.files, dirs: n.dirs, bytes: n.bytes };
  }

  // ---- the Trash: <host folder>/trash/<id>, its original path in <host folder>/trash/.meta/<id>.json
  // (the folders being compared now: neither listed nor restored till that's done)
  private checking = new Set<string>();
  /** A folder being checked, put back where it was: only there, and never over anything. */
  private putBack(item: TrashItem, marker: string) {
    const abs = absOf(item.path), held = join(this.trashDir, item.id);
    this.reach(abs, true);
    this.reach(dirname(abs));
    const original = lstatSync(held);
    if (!original.isDirectory() || JSON.parse(readFileSync(marker, "utf8")).identity !== moveIdentity(abs, original)) throw new FsError("the folder or its parent changed");
    moveNoReplace(held, abs, this.race, original);
    try { unlinkSync(join(this.trashDir, ".meta", item.id + ".json")); } catch {}
  }
  /** A link to a folder whose move ended while it was at its private name (the marker says which): back at its own, or, if
   *  that's taken, in the Trash. */
  private linkBack(id: string, meta: string, marker: string, log: (message: string) => void) {
    const { aside } = JSON.parse(readFileSync(marker, "utf8"));
    if (typeof aside !== "string" || !exists(aside)) return;
    const item: TrashItem = JSON.parse(readFileSync(meta, "utf8")), abs = absOf(item.path), held = join(this.trashDir, id);
    if (item.id !== id || !lstatSync(aside).isSymbolicLink() || dirname(aside) !== dirname(abs) || !ASIDE.test(basename(aside))) throw new FsError("not the link that was moved");
    this.reach(dirname(abs));
    // (each in one step, so an end here leaves it where the next start looks)
    if (!exists(abs)) { putBack(aside, abs); log(`[files] move interrupted, put ${item.path} back`); }
    else if (!exists(held)) { putBack(aside, held); log(`[files] move interrupted, ${item.path} is in Trash (${id})`); }
    else unlinkSync(aside); // (it was made again in the Trash)
  }
  /** At the host's start, before Files can be used: the folders whose check has no end are put back, and links to folders.
   *  A marker with no folder beside it has nothing to undo. */
  recoverTrash(log: (message: string) => void) {
    const dir = join(this.trashDir, ".meta");
    let names: string[];
    try { names = readdirSync(dir); } catch (e) {
      if (fsError(e).reason !== "not_found") log("[files] couldn't check the Trash for interrupted moves");
      return;
    }
    for (const name of names) {
      if (!name.endsWith(".checking")) continue;
      const id = name.slice(0, -".checking".length), held = join(this.trashDir, id);
      if (!/^\d+-/.test(id) || this.checking.has(id)) continue;
      const meta = join(dir, id + ".json"), marker = join(dir, name);
      try { if (stillChecking(marker)) continue; } catch {
        if (exists(marker)) log(`[files] couldn't check the move of ${id}`);
        continue;
      }
      try {
        this.linkBack(id, meta, marker, log);
        try { lstatSync(held); } catch (e) {
          if (fsError(e).reason !== "not_found") throw e;
          try { unlinkSync(meta); } catch {}
          continue;
        }
        const item: TrashItem = JSON.parse(readFileSync(meta, "utf8"));
        // (a link has no check: in the Trash, its move was done)
        if (item.id === id && item.kind === "link") continue;
        if (item.id !== id || item.kind !== "dir") throw new FsError("not a moved folder");
        this.putBack(item, marker);
        log(`[files] move interrupted, put ${item.path} back`);
      } catch {
        log(`[files] move interrupted, couldn't put the folder back. Find the original in Trash (${id}).`);
      } finally { try { unlinkSync(marker); } catch {} }
    }
  }
  /** To the Trash, whole: on the Trash's disk only (another disk's files are refused, never half moved). */
  async trash(p: unknown, expect?: FolderExpect, signal?: AbortSignal, /** the person does it, not an agent */ person = false): Promise<TrashItem> {
    const abs = absOf(p), noted = <T>(f: () => T) => (person ? forThePerson(f) : f());
    let l: Stats; try { l = lstatSync(abs); } catch (e) { throw fsError(e); }
    this.movable(abs);
    try {
      if (noted(() => inOwnRoom(this.trashDir, () => mkdirSync(join(this.trashDir, ".meta"), { recursive: true, mode: 0o700 })))) {
        settleFolder(this.trashDir);
        settleFolder(this.dir);
      }
    } catch (e) { throw fsError(e); }
    if (l.dev !== statSync(this.trashDir).dev) throw new FsError(`${abs} is on another disk than the Trash: it isn't trashed (move it to the same disk first, or remove it yourself)`, "refused");
    // A folder reached through a link at its root stays where it is. Only the link goes to Trash.
    const check = expect && l.isDirectory(), link = expect && l.isSymbolicLink();
    const size = l.isDirectory() ? await countAsync(abs, { entries: COUNT_ENTRIES_MAX, bytes: Infinity }).then((c) => (c.over ? -1 : c.bytes)) : l.size;
    this.race("trash:counted");
    // (checked again after the count, in the same step as the move: the same entry still (by its identity), so
    //  something put at its name meanwhile is never trashed in its place)
    this.movable(abs);
    let l2: Stats | null = null; try { l2 = lstatSync(abs); } catch {}
    if (!l2 || l2.ino !== l.ino || l2.dev !== l.dev || kindOf(l2) !== kindOf(l)) throw new FsError(`${abs} was moved or replaced while it was being trashed; nothing was trashed`, "conflict");
    if (expect && signal?.aborted) throw new FsError("move cancelled before anything was trashed", "conflict");
    if (expect && !check && (!l.isSymbolicLink() || this.stat(abs).target !== "dir")) throw new FsError(`${abs} isn't a folder now. Nothing was trashed.`, "conflict");
    const base = bytesCut(basename(abs).replace(/[\u0000-\u001f]/g, ""), 150) || "item";
    let id = check ? `${Date.now()}-${randomBytes(8).toString("hex")}-${base}` : `${Date.now()}-${base}`;
    for (let i = 2; exists(join(this.trashDir, id)) || exists(join(this.trashDir, ".meta", id + ".json")); i++) id = `${Date.now()}-${i}-${base}`;
    const item: TrashItem = { id, path: abs, time: Date.now(), kind: kindOf(l), size };
    // (the record first, written whole; the item moved; a move that fails takes the record back)
    const meta = join(this.trashDir, ".meta", id + ".json");
    if (!check && !link) {
      const tmp = `${meta}.${process.pid}.part`;
      try { noted(() => inOwnRoom(tmp, () => writeFileSync(tmp, JSON.stringify(item), { mode: 0o600 }))); }
      catch (e) { try { unlinkSync(tmp); } catch {} throw fsError(e); }
      renameSync(tmp, meta);
    }
    const marker = join(this.trashDir, ".meta", id + ".checking"), held = join(this.trashDir, id);
    try {
      // (a link is taken aside under a private name on its way: the marker has it)
      const aside = link ? scratchName(dirname(abs), "moving") : undefined;
      if (check || link) {
        const by = { pid: process.pid, started: startedAt(process.pid), identity: moveIdentity(abs, l), aside };
        noted(() => writeFileAtomic(meta, JSON.stringify(item), settleFolder));
        noted(() => writeFileAtomic(marker, JSON.stringify(by), dir => settleFolder(dir, () => this.race("trash:sync"))));
      }
      moveNoReplace(abs, held, this.race, { dev: l.dev, ino: l.ino }, aside);
      if (link) try { unlinkSync(marker); } catch {}
    } catch (e) {
      if (check || link) try { unlinkSync(marker); } catch {}
      try { unlinkSync(meta); } catch {}
      throw fsError(e);
    }
    if (check) {
      this.checking.add(id);
      try {
        // (compared here, where nothing finds it by its old path)
        this.race("trash:checking");
        const actual = await folderInTrash(held, signal);
        if (signal?.aborted || actual.files !== expect.files || actual.sum !== expect.sum) throw new FsError("the folder changed");
        unlinkSync(marker);
      } catch {
        try {
          this.putBack(item, marker);
        } catch {
          throw new FsError(`The folder couldn't be verified or put back. Find the original in Trash (${id}).`, "conflict");
        } finally { try { unlinkSync(marker); } catch {} }
        throw new FsError("The folder changed or couldn't be verified. The original was put back.", "conflict");
      } finally { this.checking.delete(id); }
    }
    return item;
  }
  /** A file as it was, put in the Trash before an agent changes it: `data`, called `name`, which a restore puts beside
   *  `p` (in the home folder, if `p` is on another disk). `p` itself isn't touched. */
  keep(p: unknown, name: string, data: Uint8Array): TrashItem {
    const real = this.reach(absOf(p)), base = bytesCut(name.replace(/[\u0000-\u001f/]/g, ""), 150) || "item";
    try {
      mkdirSync(join(this.trashDir, ".meta"), { recursive: true, mode: 0o700 });
      const dir = statSync(dirname(real)).dev === statSync(this.trashDir).dev ? dirname(real) : this.home, now = Date.now();
      let id = `${now}-${base}`;
      for (let i = 2; exists(join(this.trashDir, id)) || exists(join(this.trashDir, ".meta", id + ".json")); i++) id = `${now}-${i}-${base}`;
      const item: TrashItem = { id, path: join(dir, base), time: now, kind: "file", size: data.length }, meta = join(this.trashDir, ".meta", id + ".json"), tmp = `${meta}.${process.pid}.part`;
      // (the file whole before its record: what the Trash lists is there)
      try { writeFileSync(join(this.trashDir, id), data, { mode: 0o600, flag: "wx" }); writeFileSync(tmp, JSON.stringify(item), { mode: 0o600 }); renameSync(tmp, meta); }
      catch (e) { for (const f of [tmp, join(this.trashDir, id)]) try { unlinkSync(f); } catch {} throw e; }
      return item;
    } catch (e) { throw fsError(e); }
  }
  trashList(): TrashItem[] {
    let names: string[] = []; try { names = readdirSync(join(this.trashDir, ".meta")); } catch {}
    const records = new Set(names.filter(n => n.endsWith(".checking")));
    return names.filter((n) => n.endsWith(".json")).flatMap((n) => {
      try {
        const it = JSON.parse(readFileSync(join(this.trashDir, ".meta", n), "utf8"));
        return it && typeof it.id === "string" && !records.has(it.id + ".checking") && `${it.id}.json` === n && typeof it.path === "string" && exists(join(this.trashDir, it.id)) ? [it as TrashItem] : [];
      } catch { return []; }
    }).sort((a, b) => b.time - a.time);
  }
  /** An item back where it was, exactly (a link as the same link); if something is there now, beside it as "NAME
   *  (restored)". Never over anything. */
  restore(id: unknown) {
    if (typeof id !== "string" || !id || id.length > 300 || id.includes("/") || id.startsWith(".") || /[\u0000-\u001f]/.test(id)) throw new FsError("which item of the Trash?");
    if (this.checking.has(id) || exists(join(this.trashDir, ".meta", id + ".checking"))) throw new FsError("that folder is still being checked", "conflict");
    const metaF = join(this.trashDir, ".meta", id + ".json");
    let item: TrashItem; try { item = JSON.parse(readFileSync(metaF, "utf8")); } catch { throw new FsError(`nothing in the Trash is ${id}`, "not_found"); }
    if (!exists(join(this.trashDir, id))) throw new FsError(`nothing in the Trash is ${id}`, "not_found");
    const orig = absOf(item.path);
    const m = /^(.*?)(\.[^./]{1,12})?$/.exec(basename(orig))!;
    let to = orig;
    // (the name beside: its stem cut, by bytes, so the whole fits a file name's 255 bytes)
    for (let i = 1; exists(to); i++) { const tail = ` (restored${i > 1 ? " " + i : ""})${m[2] ?? ""}`; to = join(dirname(orig), bytesCut(m[1], 255 - Buffer.byteLength(tail)) + tail); }
    this.reach(to, true); this.reach(dirname(to));
    try { mkdirSync(dirname(to), { recursive: true }); } catch (e) { throw fsError(e); }
    moveNoReplace(join(this.trashDir, id), to, this.race);
    try { unlinkSync(metaF); } catch {}
    return { id, path: to, ...(to !== orig ? { was: orig } : {}) };
  }

  // ---- search: names under a folder (all the words, any case), shallow first; never into the host's folder
  async search(query: unknown, p?: unknown, o: { max?: number; depth?: number; ms?: number } = {}) {
    const root = p === undefined || p === null || p === "" ? this.home : absOf(p);
    this.reach(root);
    const terms = String(query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) throw new FsError("search for what?");
    if (terms.length > 10) throw new FsError("at most 10 words in a search", "refused");
    const max = o.max ?? SEARCH_MAX, depth = o.depth ?? SEARCH_DEPTH, until = Date.now() + (o.ms ?? 5000);
    const results: { path: string; kind: Kind }[] = [];
    let level = [root], truncated = false;
    for (let lv = 0; lv <= depth && level.length && results.length < max && !truncated; lv++) {
      const next: string[] = [];
      for (const dir of level) {
        if (Date.now() > until) { truncated = true; break; }
        // (each folder checked and read in one synchronous step: no request can swap it in between; the host's other
        //  work runs between folders)
        await tick();
        let rdir: string, ents;
        try { rdir = realish(dir); if (this.inRoots(rdir) || this.inRoots(dir)) continue; ents = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
        for (const e of ents) {
          const name = String(e.name), f = dir === "/" ? "/" + name : dir + "/" + name;
          if (this.inRoots(join(rdir, name)) || this.inRoots(f)) continue;
          const kind: Kind = e.isSymbolicLink() ? "link" : e.isDirectory() ? "dir" : "file";
          if (terms.every((t) => name.toLowerCase().includes(t))) { results.push({ path: f, kind }); if (results.length >= max) { truncated = true; break; } }
          if (kind === "dir" && !SKIP.has(name) && !(dir === "/" && (name === "proc" || name === "sys" || name === "dev"))) {
            if (next.length >= SEARCH_FOLDERS_MAX) truncated = true; else next.push(f);
          }
        }
        if (results.length >= max || Date.now() > until) { truncated = true; break; }
      }
      level = next;
    }
    return { path: root, results, ...(truncated ? { truncated: true } : {}) };
  }
}

/** Files, folders and bytes under a path (links counted, not followed), asynchronously; `over` once a cap is passed
 *  (the count stops there). */
export async function countAsync(abs: string, cap: { entries: number; bytes: number }): Promise<{ files: number; dirs: number; bytes: number; over: boolean }> {
  const n = { files: 0, dirs: 0, bytes: 0, over: false };
  const stack: [string, number][] = [[abs, 0]];
  while (stack.length) {
    const [p, depth] = stack.pop()!;
    let l; try { l = await lstat(p); } catch { continue; }
    if (l.isDirectory()) {
      n.dirs++;
      if (depth > 64) continue;
      let ds: string[] = []; try { ds = await readdir(p); } catch {}
      for (const d of ds) stack.push([join(p, d), depth + 1]);
    } else { n.files++; n.bytes += l.size; }
    if (n.files + n.dirs > cap.entries || n.bytes > cap.bytes) { n.over = true; break; }
  }
  return n;
}

/** `held` (a file or link taken aside) back to `name` without replacing anything: if something is at `name` now, it
 *  stays, and `held` is kept beside it as "NAME (kept N)". */
/** How a file can be put at a new name in `dir` (on its disk) without being written there and without replacing
 *  anything: "link" (hard links), "rename" (a rename in one step that never replaces), or null (neither: such a move
 *  or write is refused before anything is touched). Found with private probe names, removed only if still ours. */
function placeMethod(dir: string, file: string, race: Race = () => {}): "link" | "rename" | null {
  const f = lstatSync(file);
  if (!noHardLinks) {
    const probe = scratchName(dir, "probe");
    try { linkSync(file, probe); try { const t = lstatSync(probe); if (t.ino === f.ino && t.dev === f.dev) unlinkSync(probe); } catch {} return "link"; }
    catch (e: any) { if (!NO_HARD_LINKS.includes(e?.code) && e?.code !== "EXDEV") throw e; }
  }
  const a = scratchName(dir, "probe"), b = scratchName(dir, "probe");
  let id: Stats;
  // (a disk that fails says nothing of what it can do)
  try { race("probe:make"); writeFileSync(a, "", { flag: "wx" }); id = lstatSync(a); } catch (e) { if (diskFailure(e)) { try { unlinkSync(a); } catch {} throw e; } return null; }
  let ok = false, failed: unknown = null;
  try { race("probe:rename"); ok = renameNoReplace(a, b); } catch (e) { if (diskFailure(e)) failed = e; }
  for (const n of [a, b]) { try { const t = lstatSync(n); if (t.ino === id.ino && t.dev === id.dev) unlinkSync(n); } catch {} }
  if (failed) throw failed;
  return ok ? "rename" : null;
}
function putBack(held: string, name: string) {
  const l = lstatSync(held);
  // (each try never replaces anything: a rename in one step that never replaces; else a hard link (a link: made
  //  again from its text), then the private name removed; with neither, refused, and it stays at its private name)
  const tryAt = (to: string): boolean => {
    try { if (renameNoReplace(held, to)) return true; } catch (e: any) { if (e?.code === "EEXIST") return false; throw e; }
    if (l.isSymbolicLink()) { try { symlinkSync(readlinkSync(held, { encoding: "buffer" }), to); } catch (e: any) { if (e?.code === "EEXIST") return false; throw e; } unlinkSync(held); return true; }
    if (!noHardLinks) { try { linkSync(held, to); unlinkSync(held); return true; } catch (e: any) { if (e?.code === "EEXIST") return false; if (!NO_HARD_LINKS.includes(e?.code)) throw e; } }
    throw new FsError(`it couldn't be put back at ${basename(to)} without risking another file there (this disk has neither hard links nor a rename that never replaces); it's kept as ${basename(held)} beside it`, "refused");
  };
  if (tryAt(name)) return;
  const m = /^(.*?)(\.[^./]{1,12})?$/.exec(basename(name))!;
  for (let i = 1; i < 1000; i++) { const tail = ` (kept${i > 1 ? " " + i : ""})${m[2] ?? ""}`; if (tryAt(join(dirname(name), bytesCut(m[1], 255 - Buffer.byteLength(tail)) + tail))) return; }
}

type Fate = { dropped: true } | { dropped: false; at: string; changed: boolean };
/** `path` (a private name: nothing writes to it by that name) removed only if `same` proves its bytes, and nothing
 *  copied then removed. It's opened without following a link (anything but a regular file is kept). Where a read
 *  lease can be had (readLease), it's taken first: someone with the file open for writing means it can't be proven
 *  (kept, changed: false); granted, no one can write to it until it's proven and unlinked. Where it can't (another
 *  system, a file this user doesn't own), best effort: proven, unlinked, proven once more through the descriptor; a
 *  write landing in between is written back as a new private file if the disk allows, else an explicit error. Kept:
 *  where it is now (`at`, renamed back by the caller), and whether its bytes changed. */
function proveAndDrop(path: string, same: (fd: number) => boolean, race: Race, step: string): Fate {
  let fd: number;
  try { fd = openSync(path, FS.O_RDONLY | (FS.O_NONBLOCK ?? 0) | (FS.O_NOFOLLOW ?? 0)); } catch { return { dropped: false, at: path, changed: false }; }
  try {
    let st: Stats; try { st = fstatSync(fd); } catch { return { dropped: false, at: path, changed: false }; }
    if (!st.isFile()) return { dropped: false, at: path, changed: false };
    const lease = readLease(fd);
    if (lease === "busy") return { dropped: false, at: path, changed: false };
    try {
      let ok = false; try { ok = same(fd); } catch {}
      if (!ok) return { dropped: false, at: path, changed: true };
      race(step);
      unlinkSync(path);
      if (lease === "granted") return { dropped: true };
    } finally { if (lease === "granted") letGo(fd); }
    let still = false; try { still = same(fd); } catch {}
    if (still) return { dropped: true };
    try { return { dropped: false, at: remake(fd, dirname(path)), changed: true }; }
    catch (e) { throw new FsError(`a save made through an open file at the moment ${basename(path)} was replaced couldn't be kept (${fsError(e).message})`, "refused"); }
  } finally { try { closeSync(fd); } catch {} }
}
/** The open file's bytes as a new private file in `dir` (its mode kept): its name. A copy that can't be made whole is
 *  removed (it's ours, private), and the failure thrown. */
function remake(fd: number, dir: string): string {
  const st = fstatSync(fd), to = scratchName(dir, "back");
  const out = openSync(to, "wx", st.mode & 0o7777), id = fstatSync(out);
  try {
    const buf = Buffer.alloc(1 << 20);
    for (let off = 0; ; ) { const k = readSync(fd, buf, 0, buf.length, off); if (!k) break; for (let w = 0; w < k; ) w += writeSync(out, buf, w, k - w, off + w); off += k; }
    try { fchmodSync(out, st.mode & 0o7777); } catch {}
  } catch (e) { try { closeSync(out); } catch {} try { const t = lstatSync(to); if (t.ino === id.ino && t.dev === id.dev) unlinkSync(to); } catch {} throw e; }
  closeSync(out);
  return to;
}
/** A conflict once ours is in, by renames only: what's at the name taken aside in one step. A save through the name
 *  (a new file there, or ours changed in place) keeps the name, and `theirs` (the version taken aside, changed or
 *  unproven) goes beside it as "NAME (kept)". Else ours is removed if it's proven byte for byte ours (proveAndDrop),
 *  `theirs` goes back at the name, and ours, if it can't be proven, beside it as "NAME (kept)". `theirs` is put back
 *  whatever happens to ours; a failure taking ours back is thrown after. */
function settle(abs: string, theirs: string, placed: Stats | null, data: Uint8Array, race: Race) {
  let aside: string | null = null, notOurs = false, mine: Fate | null = null, failed: unknown = null;
  if (placed) {
    aside = scratchName(dirname(abs), "ours");
    try { renameSync(abs, aside); } catch { aside = null; }
    if (aside) {
      try {
        const a = lstatSync(aside);
        if (a.ino !== placed.ino || a.dev !== placed.dev) notOurs = true;
        else mine = proveAndDrop(aside, (fd) => sameBytes(fd, data), race, "takeback:aside");
      } catch (e) { failed = e; if (exists(aside)) notOurs = true; }
    }
  }
  if (aside && (notOurs || (mine && !mine.dropped && mine.changed))) {
    putBack(notOurs ? aside : (mine as { at: string }).at, abs);
    putBack(theirs, abs);
  } else {
    putBack(theirs, abs);
    if (mine && !mine.dropped) putBack(mine.at, abs);
  }
  if (failed) throw failed;
}
/** Whether the open file's bytes are exactly `data`. */
function sameBytes(fd: number, data: Uint8Array): boolean {
  if (fstatSync(fd).size !== data.length) return false;
  const buf = Buffer.alloc(1 << 20);
  for (let off = 0; off < data.length; ) {
    const k = readSync(fd, buf, 0, Math.min(buf.length, data.length - off), off);
    if (!k) return false;
    if (Buffer.compare(buf.subarray(0, k), data.subarray(off, off + k)) !== 0) return false;
    off += k;
  }
  return readSync(fd, buf, 0, 1, data.length) === 0;
}
/** A file's bytes' digest (SHA-256), read through `path` (or null over DIGEST_MAX bytes, or unreadable). */
function digestOf(path: string, size: number): string | null {
  if (size > DIGEST_MAX) return null;
  let fd: number; try { fd = openSync(path, FS.O_RDONLY | (FS.O_NONBLOCK ?? 0)); } catch { return null; }
  try { return digestFd(fd); } catch { return null; } finally { try { closeSync(fd); } catch {} }
}
function digestFd(fd: number): string {
  const h = createHash("sha256"), buf = Buffer.alloc(1 << 20);
  for (let off = 0; ; ) { const k = readSync(fd, buf, 0, buf.length, off); if (!k) break; h.update(buf.subarray(0, k)); off += k; }
  return h.digest("hex");
}
/** The version at `abs` if it's `etag`: its stat and its bytes' digest, taken between two checks of the etag (so the
 *  digest is that version's), or null where it can't be read (over DIGEST_MAX bytes, or not readable). */
function versionOf(abs: string, etag: string): { ok: true; st: Stats; digest: string | null } | { ok: false; etag: string | null } {
  let st: Stats; try { st = statSync(abs); } catch { return { ok: false, etag: null }; }
  if (etagOf(st) !== etag) return { ok: false, etag: etagOf(st) };
  if (st.size > DIGEST_MAX) return { ok: true, st, digest: null };
  let fd: number; try { fd = openSync(abs, FS.O_RDONLY | (FS.O_NONBLOCK ?? 0)); } catch { return { ok: true, st, digest: null }; }
  try {
    const a = fstatSync(fd);
    if (a.ino !== st.ino || a.dev !== st.dev || etagOf(a) !== etag) return { ok: false, etag: etagOf(a) };
    const digest = digestFd(fd);
    const b = fstatSync(fd);
    if (etagOf(b) !== etag) return { ok: false, etag: etagOf(b) };
    return { ok: true, st, digest };
  } catch { return { ok: true, st, digest: null }; } finally { try { closeSync(fd); } catch {} }
}

/** A move on one disk that never replaces anything, and never loses a change made while it runs:
 *  - where the system has it (renameNoReplace), in one step that fails if the new name is taken;
 *  - a file or a link: first taken aside under a private name in its own folder (one atomic step: exactly that
 *    version is moved, and a save made to the old name afterwards is a new file there, untouched); then put at the new
 *    name without replacing anything (that one step, or a hard link, or for a link the same link made again, its text
 *    byte for byte), which fails if the name is taken, however late; then the private name removed. If the new name
 *    can't be made, or anything else fails, it's put back (never over a newer save);
 *  - a folder: in one step; else the new name reserved first by making it (fails if it's taken), then, if the
 *    reservation is still the one made and empty, the folder renamed onto it (a rename never replaces a folder that
 *    isn't empty); on any failure the reservation is removed, if it's still ours.
 *  `expect`: the identity what's at `from` must have (what was checked); something else there is a conflict.
 *  Across disks it's refused (EXDEV), a link too: nothing is copied, nothing removed. */
export function moveNoReplace(from: string, to: string, race: Race = () => {}, expect?: { dev: number; ino: number }, aside?: string) {
  let l: Stats; try { l = lstatSync(from); } catch (e) { throw fsError(e); }
  const taken = () => new FsError(`${to} already exists; nothing is overwritten`, "exists");
  const otherDisk = () => new FsError(`${to} is on another disk than ${from}: copy it, then trash the original`, "refused");
  const changed = () => new FsError(`${from} was replaced while it was being moved; nothing was moved`, "conflict");
  const isSelf = (st: Stats, id: { dev: number; ino: number }) => st.dev === id.dev && st.ino === id.ino;
  if (expect && !isSelf(l, expect)) throw changed();
  let toDev: number; try { toDev = statSync(dirname(to)).dev; } catch (e) { throw fsError(e); }
  if (toDev !== l.dev) throw otherDisk();
  if (l.isDirectory()) {
    race("move:before-reserve");
    try { if (renameNoReplace(from, to)) return; }
    catch (e: any) { if (e?.code === "EEXIST" || e?.code === "ENOTEMPTY") throw taken(); if (e?.code === "EXDEV") throw otherDisk(); throw fsError(e); }
    try { mkdirSync(to, { mode: 0o700 }); } catch (e: any) { if (e?.code === "EEXIST") throw taken(); throw fsError(e); }
    let r: Stats | null = null;
    try {
      r = lstatSync(to);
      race("move:reserved");
      // (the reservation still the one made, and empty: another folder put in its place is never replaced)
      const now = lstatSync(to);
      if (!isSelf(now, r) || !now.isDirectory() || readdirSync(to).length) { r = null; throw taken(); }
      if (!isSelf(lstatSync(from), l)) throw changed();
      renameSync(from, to);
    } catch (e: any) {
      try { if (r && isSelf(lstatSync(to), r)) rmdirSync(to); } catch {}
      if (e instanceof FsError) throw e;
      if (e?.code === "EXDEV") throw otherDisk();
      if (e?.code === "ENOTEMPTY" || e?.code === "EEXIST") throw taken();
      throw fsError(e);
    }
    return;
  }
  // (how it can be put at the new name without replacing anything, found before it's taken aside: neither, refused)
  let way: "link" | "rename" | null = "link";
  if (!l.isSymbolicLink()) { try { way = placeMethod(dirname(to), from, race); } catch (e) { throw fsError(e); } }
  if (way === null) throw new FsError(`${to} can't be made here without risking another file (this disk has neither hard links nor a rename that never replaces); nothing was moved`, "refused");
  const held = aside ?? scratchName(dirname(from), "moving");
  try { renameSync(from, held); } catch (e) { throw fsError(e); }
  try {
    race("move:captured");
    // (what was taken aside must be what was checked)
    if (!isSelf(lstatSync(held), l)) throw changed();
    if (!renameNoReplace(held, to)) {
      if (l.isSymbolicLink()) symlinkSync(readlinkSync(held, { encoding: "buffer" }), to);
      else {
        // (no hard links and no rename that never replaces: refused, it's put back; never a copy at the new name, which
        //  a failure would have to remove whatever is there by then)
        if (noHardLinks) throw new FsError(`${to} can't be made here without risking another file (this disk has neither hard links nor a rename that never replaces); nothing was moved`, "refused");
        try { linkSync(held, to); }
        catch (e: any) {
          if (!NO_HARD_LINKS.includes(e?.code)) throw e;
          throw new FsError(`${to} can't be made here without risking another file (this disk has neither hard links nor a rename that never replaces); nothing was moved`, "refused");
        }
      }
      try { unlinkSync(held); } catch {}
    }
  } catch (e: any) {
    try { if (exists(held)) putBack(held, from); } catch {}
    if (e instanceof FsError) throw e;
    if (e?.code === "EEXIST") throw taken();
    if (e?.code === "EXDEV") throw otherDisk();
    throw fsError(e);
  }
}
