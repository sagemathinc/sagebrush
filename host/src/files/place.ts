// This host's files, for the person's clients (the fs.* verbs, verbs/fs.ts) and the host's agents (the file tools,
// tools/file-tools.ts). The host runs as the person's own OS user, with the rights of their ssh session, so its files are
// that user's whole filesystem, as that user sees it. One part is never reachable: the host's own folder (its keys,
// devices, admin token and conversations), whose secrets would let a reader become the host.
//   - Paths are absolute and normalised (address.ts's normPath); a control character, a relative path or one going
//     above the root is refused before anything is touched.
//   - The host's folder is refused by its REAL path, for every operation: reading, listing, stat, writing, watching,
//     and a search never descends into it. A link leading into it is refused the same way, whatever its name; so is a
//     move or copy out of it, or onto anything inside it.
//   - Nothing is ever overwritten by a move, a copy, a restore or a create; a write replaces a file only atomically (a
//     temporary file beside it, renamed over it), and with an etag only over the version that was read.
//   - The root, the home folder and the folder holding the host's are never moved or trashed.
//   - The Trash is <host folder>/trash: what's trashed is moved there whole, with its original path beside it, and is
//     only reached through trash, trashList and restore.
// Races: the checks are on real paths at the moment of the call. Another process of the same OS user swapping a
// folder for a link between the check and the open could still redirect one call; that process already has the same
// rights as the host, so the rule protects the host's secrets from a client's or an agent's request, not from the
// user's own processes (which could equally make a hard link to a host file, or read it directly).
import { closeSync, copyFileSync, cpSync, existsSync, fstatSync, linkSync, lstatSync, mkdirSync, openSync, opendirSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync, chmodSync, constants as FS, type Stats } from "node:fs";
import { opendir } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { normPath } from "../address.ts";

export type Reason = "not_found" | "exists" | "conflict" | "not_a_folder" | "is_a_folder" | "not_empty" | "denied" | "too_large" | "refused";
/** A file operation refused or failed, plainly: `reason` for a client to act on, the message for a person. */
export class FsError extends Error { constructor(msg: string, readonly reason: Reason = "refused") { super(msg); } }

export type Kind = "file" | "dir" | "link";
export type Entry = { name: string; kind: Kind; target?: "file" | "dir"; size: number; mtime: number };
export type TrashItem = { id: string; path: string; time: number; kind: Kind; size: number };

export const LIST_MAX = 5000, PAGE_DEFAULT = 500, READ_MAX = 16 << 20, WRITE_MAX = 64 << 20, SEARCH_MAX = 200, SEARCH_DEPTH = 8;
const KEEP_MS = 5 * 60_000, KEEP_MAX = 16;
const SKIP = new Set(["node_modules", ".git"]);

export const etagOf = (st: Stats) => `${st.mtimeMs}-${st.size}-${st.ino}`;
const kindOf = (st: Stats): Kind => (st.isSymbolicLink() ? "link" : st.isDirectory() ? "dir" : "file");
const under = (p: string, root: string) => p === root || p.startsWith(root === "/" ? "/" : root + "/");
/** An OS error as an FsError: its reason, and words a person reads. */
export function fsError(e: unknown): FsError {
  if (e instanceof FsError) return e;
  const code = (e as any)?.code;
  const map: Record<string, [Reason, string]> = {
    ENOENT: ["not_found", "no such file or folder"], EACCES: ["denied", "permission denied"], EPERM: ["denied", "permission denied"],
    ENOTDIR: ["not_a_folder", "not a folder"], EISDIR: ["is_a_folder", "it's a folder"], EEXIST: ["exists", "it already exists"],
    ENOTEMPTY: ["not_empty", "the folder isn't empty"], ELOOP: ["refused", "too many links in the path"], ENAMETOOLONG: ["refused", "the name is too long"],
    EXDEV: ["refused", "it's on another device"], ENOSPC: ["refused", "the disk is full"], EROFS: ["denied", "the disk is read-only"],
  };
  const m = typeof code === "string" ? map[code] : undefined;
  if (m) return new FsError(m[1], m[0]);
  let msg = "the operation failed"; try { msg = String((e as any)?.message ?? e).split(/\r\n|\n|\r/)[0].slice(0, 200); } catch {}
  return new FsError(msg, "refused");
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
/** The real path of `abs`, whether it exists or not: its deepest existing folder's real path, and the rest. With
 *  `entry`, the last component itself isn't followed (a link is itself, not where it leads). */
export function realish(abs: string, entry = false): string {
  if (entry && abs !== "/") return join(realish(dirname(abs)), basename(abs));
  let at = abs; const rest: string[] = [];
  for (;;) {
    try { const r = realpathSync(at); return rest.length ? join(r, ...rest.reverse()) : r; }
    catch { if (at === "/") return abs; rest.push(basename(at)); at = dirname(at); }
  }
}

/** The Files tree's name order: case aside, digit runs compared as numbers, punctuation before digits before letters;
 *  names equal so ordered by code units. The page's copy (web/workspace/name-order.ts) is the same function. */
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

type Kept = { names: string[]; kinds: Uint8Array; version: string; mtime: number; ctime: number; at: number; used: number };
let seq = 0;

export type PlaceOptions = {
  /** the person's home folder (the Files tree starts there; "~/" addresses are under it) */
  home: string;
  /** the host's own folder: never reachable through here (its trash/ is the Trash) */
  dir: string;
};

export class Place {
  readonly home: string;
  readonly dir: string;
  readonly trashDir: string;
  private kept = new Map<string, Kept>();
  constructor(o: PlaceOptions) {
    const h = normPath(o.home), d = normPath(o.dir);
    if (!h || !d) throw new Error("the home folder and the host's folder must be absolute paths");
    this.home = h; this.dir = d;
    this.trashDir = join(d, "trash");
  }
  /** The host's folder's real path, now (it may be made, or moved behind a link, after the host starts). */
  private realDir() { return realish(this.dir); }

  // ---- the rule
  /** `abs` checked: refused if its real path (the entry itself, with `entry`) is in the host's folder. Its real path. */
  private reach(abs: string, entry = false): string {
    const r = realish(abs, entry), d = this.realDir();
    if (under(r, d) || under(realish(abs), d)) throw new FsError(`${abs} is this host's own folder: it isn't reachable through Files or an agent's tools`, "denied");
    return r;
  }
  /** Why `abs` can't be moved away or trashed: the root, the home folder, or a folder holding the host's. */
  private movable(abs: string) {
    if (abs === "/") throw new FsError("not the whole filesystem", "refused");
    const r = this.reach(abs, true), d = this.realDir();
    if (abs === this.home || r === realish(this.home)) throw new FsError("not the home folder itself", "refused");
    if (under(d, r)) throw new FsError(`not ${abs}: this host's own folder is inside it`, "refused");
    return r;
  }
  /** Whether `abs` may be reached (for a caller deciding without throwing): null, or why not. */
  whyNot(abs: string): string | null { try { this.reach(absOf(abs)); return null; } catch (e) { return fsError(e).message; } }

  // ---- reading
  stat(p: unknown) {
    const abs = absOf(p);
    this.reach(abs, true); this.reach(abs);
    try {
      const l = lstatSync(abs);
      let st = l, target: "file" | "dir" | undefined;
      if (l.isSymbolicLink()) { try { st = statSync(abs); target = st.isDirectory() ? "dir" : "file"; } catch { st = l; } }
      return { path: abs, kind: kindOf(l), ...(target ? { target } : {}), size: st.size, mtime: st.mtimeMs, etag: etagOf(st) };
    } catch (e) { throw fsError(e); }
  }
  private entryOf(dir: string, name: string): Entry | null {
    const f = join(dir, name);
    try {
      const l = lstatSync(f);
      if (l.isSymbolicLink()) {
        let s: Stats | null = null; try { s = statSync(f); } catch {}
        return { name, kind: "link", ...(s ? { target: s.isDirectory() ? "dir" as const : "file" as const } : {}), size: (s ?? l).size, mtime: (s ?? l).mtimeMs };
      }
      return { name, kind: l.isDirectory() ? "dir" : "file", size: l.size, mtime: l.mtimeMs };
    } catch { return null; }
  }
  /** A folder's entries, folders first then names (the tree's order), at most LIST_MAX; the host's folder never one. */
  list(p: unknown) {
    const abs = absOf(p);
    const real = this.reach(abs);
    const d = this.realDir();
    let st: Stats; try { st = statSync(abs); } catch (e) { throw fsError(e); }
    if (!st.isDirectory()) throw new FsError("not a folder", "not_a_folder");
    const names: string[] = [];
    let truncated = false;
    try {
      const h = opendirSync(abs);
      try { for (let e; (e = h.readSync()); ) { if (names.length >= LIST_MAX) { truncated = true; break; } names.push(e.name); } } finally { h.closeSync(); }
    } catch (e) { throw fsError(e); }
    const entries = names.filter((n) => !under(join(real, n), d)).map((n) => this.entryOf(abs, n)).filter((e): e is Entry => !!e);
    const isDir = (e: Entry) => e.kind === "dir" || e.target === "dir";
    entries.sort((a, b) => Number(isDir(b)) - Number(isDir(a)) || natCmp(a.name, b.name));
    return { path: abs, entries, ...(truncated ? { truncated: true } : {}) };
  }
  /** A page of a folder, in the tree's order: every page of one listing (one `version`) is a slice of the same order.
   *  The names are read once and kept while the folder's mtime and ctime are the same (5 minutes at most); only the
   *  slice asked for is stat'ed. `find`: where each of these names is in the order. */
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
    return { path: abs, entries, offset, total, version: k.version, ...(found ? { found } : {}) };
  }
  private order(abs: string, real: string, st: Stats, hidden: boolean): Kept {
    const key = `${hidden ? 1 : 0}${abs}`;
    const k = this.kept.get(key);
    if (k && k.mtime === st.mtimeMs && k.ctime === st.ctimeMs && Date.now() - k.at < KEEP_MS) { k.used = Date.now(); return k; }
    const d = this.realDir();
    const dirs: string[] = [], files: string[] = [], kind = new Map<string, number>();
    let ents; try { ents = readdirSync(abs, { withFileTypes: true }); } catch (e) { throw fsError(e); }
    for (const de of ents) {
      const name = String(de.name);
      if (!hidden && name.startsWith(".")) continue;
      if (under(join(real, name), d)) continue;
      let t = de.isDirectory() ? 1 : de.isSymbolicLink() ? 2 : 0;
      let isDir = t === 1;
      if (t === 2) { try { isDir = statSync(join(abs, name)).isDirectory(); } catch {} }
      (isDir ? dirs : files).push(name);
      kind.set(name, t);
    }
    dirs.sort(natCmp); files.sort(natCmp);
    const names = dirs.concat(files);
    const kinds = new Uint8Array(names.length);
    for (let i = 0; i < names.length; i++) kinds[i] = kind.get(names[i])!;
    const out: Kept = { names, kinds, version: `${Math.round(st.mtimeMs)}-${names.length}-${++seq}`, mtime: st.mtimeMs, ctime: st.ctimeMs, at: Date.now(), used: Date.now() };
    this.kept.set(key, out);
    for (const [kk, v] of this.kept) if (Date.now() - v.at > KEEP_MS) this.kept.delete(kk);
    while (this.kept.size > KEEP_MAX) { let old: string | null = null, t = Infinity; for (const [kk, v] of this.kept) if (v.used < t) { t = v.used; old = kk; } if (old === null) break; this.kept.delete(old); }
    return out;
  }
  /** Bytes of a file: from `offset`, at most `length` (READ_MAX at most); `more` if there's more after. */
  read(p: unknown, offset?: unknown, length?: unknown) {
    const abs = absOf(p);
    this.reach(abs, true); this.reach(abs);
    let fd: number;
    // (opened first, then checked: the size and kind are the open file's, not a path's that may change meanwhile)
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
    this.reach(abs, true); this.reach(abs);
    let cur: Stats | null = null;
    try { cur = statSync(abs); } catch (e: any) { if (e?.code !== "ENOENT" && e?.code !== "ENOTDIR") throw fsError(e); }
    let lexists = !!cur; if (!cur) { try { lstatSync(abs); lexists = true; } catch {} }
    if (o.create && lexists) throw new FsError(`${abs} already exists`, "exists");
    if (typeof o.etag === "string" && (!cur || etagOf(cur) !== o.etag)) return { conflict: true, etag: cur ? etagOf(cur) : null };
    if (cur && !cur.isFile()) throw new FsError(cur.isDirectory() ? "it's a folder" : "not a file", cur.isDirectory() ? "is_a_folder" : "refused");
    // (a dangling link, without create: refused, never written through to wherever it points)
    if (!cur && lexists) throw new FsError(`${abs} is a link to nothing: it isn't written through`, "refused");
    if (cur) { try { abs = realpathSync(abs); } catch (e) { throw fsError(e); } this.reach(abs); }
    const parent = dirname(abs);
    if (o.parents) { this.reach(parent); try { mkdirSync(parent, { recursive: true }); } catch (e) { throw fsError(e); } }
    else if (!existsSync(parent)) throw new FsError(`no folder ${parent}`, "not_found");
    const tmp = join(parent, `.${basename(abs).slice(0, 100)}.sb-${randomBytes(4).toString("hex")}.tmp`);
    try {
      writeFileSync(tmp, data, { flag: "wx", mode: cur ? cur.mode & 0o7777 : 0o666 });
      if (cur) { try { chmodSync(tmp, cur.mode & 0o7777); } catch {} }
      // (create: a hard link fails if the name was taken meanwhile; otherwise a rename over the file. A file system
      //  without hard links: the new file opened exclusively instead, never over anything)
      if (o.create || !cur) {
        try { linkSync(tmp, abs); }
        catch (e: any) {
          if (!["EPERM", "ENOTSUP", "EOPNOTSUPP", "EMLINK", "ENOSYS"].includes(e?.code)) throw e;
          writeFileSync(abs, data, { flag: "wx", mode: 0o666 });
        }
        unlinkSync(tmp);
      }
      else {
        // (the version read is the one replaced: checked again just before the rename)
        if (typeof o.etag === "string") { let now: Stats | null = null; try { now = statSync(abs); } catch {} if (!now || etagOf(now) !== o.etag) { try { unlinkSync(tmp); } catch {} return { conflict: true, etag: now ? etagOf(now) : null }; } }
        renameSync(tmp, abs);
      }
    } catch (e: any) {
      try { unlinkSync(tmp); } catch {}
      if (e?.code === "EEXIST") throw new FsError(`${abs} already exists`, "exists");
      throw fsError(e);
    }
    return { etag: etagOf(statSync(abs)), created: !cur };
  }
  mkdir(p: unknown) {
    const abs = absOf(p);
    this.reach(abs, true); this.reach(abs);
    try { if (!statSync(abs).isDirectory()) throw new FsError(`${abs} is a file`, "exists"); return { path: abs, existed: true }; }
    catch (e: any) { if (e instanceof FsError) throw e; if (e?.code !== "ENOENT") throw fsError(e); }
    try { mkdirSync(abs, { recursive: true }); } catch (e) { throw fsError(e); }
    return { path: abs, existed: false };
  }
  private refuseTaken(to: string) { let taken = false; try { lstatSync(to); taken = true; } catch {} if (taken) throw new FsError(`${to} already exists; nothing is overwritten`, "exists"); }
  private refuseInside(from: string, to: string) { const rf = realish(from, true), rt = realish(to); if (under(rt, rf)) throw new FsError(`${to} is inside ${from}`, "refused"); }
  /** A move within this computer; never over anything. */
  rename(f: unknown, t: unknown) {
    const from = absOf(f), to = absOf(t);
    try { lstatSync(from); } catch (e) { throw fsError(e); }
    this.movable(from); this.reach(to, true); this.reach(dirname(to));
    this.refuseTaken(to); this.refuseInside(from, to);
    if (!existsSync(dirname(to))) throw new FsError(`no folder ${dirname(to)}`, "not_found");
    moveAcross(from, to);
    return { from, to };
  }
  /** A copy within this computer, recursive, links copied as links; never over anything. Its count. */
  copy(f: unknown, t: unknown) {
    const from = absOf(f), to = absOf(t);
    try { lstatSync(from); } catch (e) { throw fsError(e); }
    this.reach(from, true); this.reach(from); this.reach(to, true); this.reach(dirname(to));
    // (nothing of the host's folder inside what's copied either)
    const rf = realish(from), d = this.realDir();
    if (under(d, rf)) throw new FsError(`not ${from}: this host's own folder is inside it`, "refused");
    this.refuseTaken(to); this.refuseInside(from, to);
    if (!existsSync(dirname(to))) throw new FsError(`no folder ${dirname(to)}`, "not_found");
    const n = countOf(from);
    try { cpSync(from, to, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true, preserveTimestamps: true }); }
    catch (e) { throw fsError(e); }
    return { from, to, ...n };
  }

  // ---- the Trash: <host folder>/trash/<id>, its original path in <host folder>/trash/.meta/<id>.json
  trash(p: unknown): TrashItem {
    const abs = absOf(p);
    let l: Stats; try { l = lstatSync(abs); } catch (e) { throw fsError(e); }
    this.movable(abs);
    mkdirSync(join(this.trashDir, ".meta"), { recursive: true, mode: 0o700 });
    const base = basename(abs).replace(/[\u0000-\u001f]/g, "").slice(0, 180) || "item";
    let id = `${Date.now()}-${base}`;
    for (let i = 2; existsSync(join(this.trashDir, id)) || existsSync(join(this.trashDir, ".meta", id + ".json")); i++) id = `${Date.now()}-${i}-${base}`;
    const item: TrashItem = { id, path: abs, time: Date.now(), kind: kindOf(l), size: l.isDirectory() ? countOf(abs).bytes : l.size };
    // (the record first, written whole; the item moved; a move that fails takes the record back)
    const meta = join(this.trashDir, ".meta", id + ".json"), tmp = `${meta}.${process.pid}.part`;
    writeFileSync(tmp, JSON.stringify(item), { mode: 0o600 });
    renameSync(tmp, meta);
    try { moveAcross(abs, join(this.trashDir, id)); } catch (e) { try { unlinkSync(meta); } catch {} throw fsError(e); }
    return item;
  }
  trashList(): TrashItem[] {
    let names: string[] = []; try { names = readdirSync(join(this.trashDir, ".meta")); } catch {}
    return names.filter((n) => n.endsWith(".json")).flatMap((n) => {
      try {
        const it = JSON.parse(readFileSync(join(this.trashDir, ".meta", n), "utf8"));
        return it && typeof it.id === "string" && `${it.id}.json` === n && typeof it.path === "string" && existsSync(join(this.trashDir, it.id)) ? [it as TrashItem] : [];
      } catch { return []; }
    }).sort((a, b) => b.time - a.time);
  }
  /** An item back where it was; if something is there now, beside it as "NAME (restored)". Never over anything. */
  restore(id: unknown) {
    if (typeof id !== "string" || !id || id.length > 300 || id.includes("/") || id.startsWith(".") || /[\u0000-\u001f]/.test(id)) throw new FsError("which item of the Trash?");
    const metaF = join(this.trashDir, ".meta", id + ".json");
    let item: TrashItem; try { item = JSON.parse(readFileSync(metaF, "utf8")); } catch { throw new FsError(`nothing in the Trash is ${id}`, "not_found"); }
    if (!existsSync(join(this.trashDir, id))) throw new FsError(`nothing in the Trash is ${id}`, "not_found");
    const orig = absOf(item.path);
    const m = /^(.*?)(\.[^./]{1,12})?$/.exec(basename(orig))!;
    const taken = (x: string) => { try { lstatSync(x); return true; } catch { return false; } };
    let to = orig;
    for (let i = 1; taken(to); i++) to = join(dirname(orig), `${m[1]} (restored${i > 1 ? " " + i : ""})${m[2] ?? ""}`);
    this.reach(to, true); this.reach(dirname(to));
    try { mkdirSync(dirname(to), { recursive: true }); } catch (e) { throw fsError(e); }
    moveAcross(join(this.trashDir, id), to);
    try { unlinkSync(metaF); } catch {}
    return { id, path: to, ...(to !== orig ? { was: orig } : {}) };
  }

  // ---- search: names under a folder (all the words, any case), shallow first; never into the host's folder
  async search(query: unknown, p?: unknown, o: { max?: number; depth?: number; ms?: number } = {}) {
    const root = p === undefined || p === null || p === "" ? this.home : absOf(p);
    this.reach(root);
    const terms = String(query ?? "").toLowerCase().split(/\s+/).filter(Boolean).slice(0, 10);
    if (!terms.length) throw new FsError("search for what?");
    const max = o.max ?? SEARCH_MAX, depth = o.depth ?? SEARCH_DEPTH, until = Date.now() + (o.ms ?? 5000);
    const d = this.realDir();
    const results: { path: string; kind: Kind }[] = [];
    let level = [root], truncated = false;
    for (let lv = 0; lv <= depth && level.length && results.length < max; lv++) {
      const next: string[] = [];
      for (const dir of level) {
        if (Date.now() > until) { truncated = true; break; }
        let h; try { h = await opendir(dir); } catch { continue; }
        // (the folder's real path once; an entry is the host's folder if its real path is)
        const rdir = realish(dir);
        if (under(rdir, d)) { try { await h.close(); } catch {} continue; }
        try {
          for await (const e of h) {
            const name = e.name, f = dir === "/" ? "/" + name : dir + "/" + name;
            if (under(join(rdir, name), d)) continue;
            const kind: Kind = e.isSymbolicLink() ? "link" : e.isDirectory() ? "dir" : "file";
            if (terms.every((t) => name.toLowerCase().includes(t))) { results.push({ path: f, kind }); if (results.length >= max) { truncated = true; break; } }
            if (kind === "dir" && !SKIP.has(name) && !(dir === "/" && (name === "proc" || name === "sys" || name === "dev"))) next.push(f);
          }
        } catch {}
        if (results.length >= max) break;
      }
      level = next;
    }
    return { path: root, results, ...(truncated ? { truncated: true } : {}) };
  }
}

/** Files, folders and bytes under a path (links counted, not followed). */
export function countOf(abs: string): { files: number; dirs: number; bytes: number } {
  const n = { files: 0, dirs: 0, bytes: 0 };
  const walk = (p: string, depth: number) => {
    let l: Stats; try { l = lstatSync(p); } catch { return; }
    if (l.isDirectory()) { n.dirs++; if (depth > 64) return; let ds: string[] = []; try { ds = readdirSync(p); } catch {} for (const d of ds) walk(join(p, d), depth + 1); }
    else { n.files++; n.bytes += l.size; }
  };
  walk(abs, 0);
  return n;
}
/** A move that never replaces anything; across devices, a copy, then the original removed only once the copy is
 *  whole. A file or a link is moved by a hard link to the new name (which fails if the name is taken, however late)
 *  and the old name removed; a folder by a rename, after checking the name is free (a rename never replaces a folder
 *  that isn't empty, and refuses a file). */
export function moveAcross(from: string, to: string) {
  let l: Stats; try { l = lstatSync(from); } catch (e) { throw fsError(e); }
  const exists = () => new FsError(`${to} already exists; nothing is overwritten`, "exists");
  if (!l.isDirectory()) {
    try { linkSync(from, to); unlinkSync(from); return; }
    catch (e: any) {
      if (e?.code === "EEXIST") throw exists();
      // (no hard links on this file system, or another device: a copy, made exclusively, below)
      if (!["EXDEV", "EPERM", "ENOTSUP", "EOPNOTSUPP", "EMLINK", "ENOSYS"].includes(e?.code)) throw fsError(e);
    }
    if (l.isSymbolicLink()) {
      let taken = false; try { lstatSync(to); taken = true; } catch {}
      if (taken) throw exists();
      try { renameSync(from, to); return; } catch (e: any) { if (e?.code !== "EXDEV") throw fsError(e); }
    }
  } else {
    let taken = false; try { lstatSync(to); taken = true; } catch {}
    if (taken) throw exists();
    try { renameSync(from, to); return; }
    catch (e: any) { if (e?.code === "ENOTEMPTY" || e?.code === "EEXIST") throw exists(); if (e?.code !== "EXDEV") throw fsError(e); }
  }
  const part = `${to}.sb-${randomBytes(4).toString("hex")}.part`;
  try {
    if (l.isFile()) copyFileSync(from, part, FS.COPYFILE_EXCL);
    else cpSync(from, part, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true, preserveTimestamps: true });
    if (l.isDirectory()) { let taken = false; try { lstatSync(to); taken = true; } catch {} if (taken) throw exists(); renameSync(part, to); }
    else { try { linkSync(part, to); } catch (e: any) { if (e?.code === "EEXIST") throw exists(); renameSync(part, to); } try { unlinkSync(part); } catch {} }
  } catch (e) { try { rmSync(part, { recursive: true, force: true }); } catch {} throw fsError(e); }
  rmSync(from, { recursive: true, force: true });
}
