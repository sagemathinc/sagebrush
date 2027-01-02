// What an entry of a folder has that neither a stat nor a saved copy says: access lists, tags and other attributes, and a Mac's locks
// (away-look.ts `extras`). Asked of the system itself, through Bun's FFI, by names alone. Where it can't be asked, or its answer isn't understood, null:
// not known, which stops a folder from being put away, since what is missed here would be gone from the person's disk without a word.
//   - A Mac: attributes by listxattr; locks and marks by the flags in lstat's answer, which is compared with what node says of the same file each
//     time, so a wrong idea of its layout can't pass; access lists aren't asked about yet, so `extras` says null there. Each flag and name counts, but for the few listed here.
//   - A Mac's "downloaded" mark is no reason to stop for a caller that keeps it with the copy and sets it again (`marks`, `setMark`), and says so.
//   - A file whose contents are only in iCloud has a name of its own (`cloudOnly`). Reading it, or listing such a folder, would fetch it: that isn't done here.
import { execFile } from "node:child_process";
import { lstatSync, readdirSync, statfsSync, type BigIntStats, type BigIntStatsFs } from "node:fs";
import { join } from "node:path";

/** Not the person's, and set again by the system itself wherever the file lies: SELinux's label; which program made a file on a Mac. */
const SYSTEM = new Set(["security.selinux", "com.apple.provenance"]);
export const DOWNLOADED = "com.apple.quarantine";
/** UF_COMPRESSED: how the disk keeps the contents, which read the same. SF_DATALESS: they aren't on this disk. */
const COMPRESSED = 0x20, DATALESS = 0x40000000;
/** The flags whose meaning is known, none of which says that contents are elsewhere (chflags(2), stat(2)): nodump, immutable, append-only, opaque,
 *  compressed, tracked, hidden; the system's archived, immutable, append-only. */
const KNOWN = 0x1 | 0x2 | 0x4 | 0x8 | COMPRESSED | 0x40 | 0x8000 | 0x10000 | 0x20000 | 0x40000;

/** What the system says of one entry, never of what a link leads to; null: it can't be told. */
export type System = {
  names: (path: string) => string[] | null;
  /** a Mac's flags of a file; elsewhere 0 */
  flags: (path: string, st: BigIntStats) => number | null;
  /** whether it has an access list that isn't among the names */
  list: (path: string) => boolean | null;
  get: (path: string, name: string) => Uint8Array | null;
  set: (path: string, name: string, value: Uint8Array) => boolean;
};

const MOST = 65536;
const words = (b: Buffer, n: number) => b.toString("latin1", 0, n).split("\0").filter(Boolean);
const text = (s: string) => Buffer.from(`${s}\0`);

function linux(ffi: any): System | null {
  const { dlopen, FFIType: T, read } = ffi, ENODATA = 61, EOPNOTSUPP = 95;
  let lib: any = null;
  for (const name of ["libc.so.6", "libc.so", "libc.musl-x86_64.so.1", "libc.musl-aarch64.so.1"]) try {
    lib = dlopen(name, { llistxattr: { args: [T.ptr, T.ptr, T.u64], returns: T.i64 }, __errno_location: { args: [], returns: T.ptr } }); break;
  } catch {}
  if (!lib) return null;
  // (the system gives at most 64 KB of names for one file)
  const s = lib.symbols, b = Buffer.alloc(MOST);
  return {
    names: (path) => {
      const p = text(path), n = Number(s.llistxattr(p, b, b.length));
      if (n >= 0) return words(b, n);
      const e = read.i32(s.__errno_location(), 0);
      return e === ENODATA || e === EOPNOTSUPP ? [] : null;
    },
    flags: () => 0, list: () => false, get: () => null, set: () => false,
  };
}

/** Where lstat's answer on a Mac has what is looked at (stat(2), struct stat64). */
export const STAT = { bytes: 144, mode: 4, ino: 8, size: 96, blocks: 104, blksize: 112, flags: 116 };
/** The flags in it, if it is the answer for this very file: what stands right before them has to agree too. */
export function flagsIn(b: Buffer, st: BigIntStats): number | null {
  return b.readBigUInt64LE(STAT.ino) === BigInt.asUintN(64, st.ino) && BigInt(b.readUInt16LE(STAT.mode)) === st.mode && b.readBigInt64LE(STAT.size) === st.size
    && b.readBigInt64LE(STAT.blocks) === st.blocks && BigInt(b.readInt32LE(STAT.blksize)) === st.blksize ? b.readUInt32LE(STAT.flags) : null;
}
function mac(ffi: any): System | null {
  const { dlopen, FFIType: T, read } = ffi, ENOTSUP = 45, EOPNOTSUPP = 102, NOFOLLOW = 1;
  // (on an Intel Mac the plain name is the call from before inode numbers had 64 bits)
  const lstat = process.arch === "x64" ? "lstat$INODE64" : "lstat";
  const s = dlopen("/usr/lib/libSystem.B.dylib", {
    listxattr: { args: [T.ptr, T.ptr, T.u64, T.i32], returns: T.i64 }, getxattr: { args: [T.ptr, T.ptr, T.ptr, T.u64, T.u32, T.i32], returns: T.i64 },
    setxattr: { args: [T.ptr, T.ptr, T.ptr, T.u64, T.u32, T.i32], returns: T.i32 }, [lstat]: { args: [T.ptr, T.ptr], returns: T.i32 },
    __error: { args: [], returns: T.ptr },
  }).symbols;
  const b = Buffer.alloc(MOST), why = () => read.i32(s.__error(), 0), none = (e: number) => e === ENOTSUP || e === EOPNOTSUPP;
  return {
    // (more names than fit: not known)
    names: (path) => { const p = text(path), n = Number(s.listxattr(p, b, b.length, NOFOLLOW)); return n >= 0 ? words(b, n) : none(why()) ? [] : null; },
    flags: (path, st) => { const p = text(path); b.fill(0, 0, STAT.bytes); return s[lstat](p, b) === 0 ? flagsIn(b, st) : null; },
    // (not asked yet, so not known: a Mac puts no folder away until it is)
    list: () => null,
    get: (path, name) => { const p = text(path), k = text(name), n = Number(s.getxattr(p, k, b, b.length, 0, NOFOLLOW)); return n >= 0 ? Uint8Array.from(b.subarray(0, n)) : null; },
    set: (path, name, value) => { const p = text(path), k = text(name), v = Buffer.from(value); return v.length > 0 && s.setxattr(p, k, v, v.length, 0, NOFOLLOW) === 0; },
  };
}
let known: System | null | undefined;
function load(): System | null {
  if (known !== undefined) return known;
  known = null;
  if (typeof (globalThis as any).Bun === "undefined") return null;
  try { known = process.platform === "linux" ? linux(require("bun:ffi")) : process.platform === "darwin" ? mac(require("bun:ffi")) : null; } catch { known = null; }
  return known;
}

export type ExtrasOptions = { signal?: AbortSignal; /** tests: in place of this computer's own */ system?: System | null };
type Entry = { path: string; at: string; st: BigIntStats; flags: number };
/** Every entry, the folder itself first ("."), to `each` until it says "enough"; false where something can't be told. `strict`: also what can't
 *  be listed or named, which elsewhere stops the folder by itself (away-look.ts). A folder that is only in iCloud isn't listed. */
async function every(root: string, s: System, o: ExtrasOptions & { strict?: boolean }, each: (e: Entry) => "enough" | false | void): Promise<boolean> {
  let since = Date.now();
  const one = (path: string): Entry | null => {
    const at = join(root, path);
    try {
      const st = lstatSync(at, { bigint: true }), flags = s.flags(at, st);
      return flags === null ? null : { path: path || ".", at, st, flags };
    } catch { return null; }
  };
  const top = one(""), stack: string[] = [];
  if (!top) return false;
  const first = each(top);
  if (first !== undefined) return first === "enough";
  if (!(top.flags & DATALESS)) stack.push("");
  while (stack.length) {
    const d = stack.pop()!;
    let names: string[];
    try { names = readdirSync(join(root, d)).sort(); } catch { if (o.strict) return false; continue; }
    for (const name of names) {
      if (Date.now() - since > 20) { await new Promise<void>((r) => setImmediate(r)); since = Date.now(); if (o.signal?.aborted) throw new Error("stopped"); }
      if (name.includes("\ufffd")) { if (o.strict) return false; continue; }
      const path = d ? `${d}/${name}` : name, e = one(path);
      if (!e) return false;
      const r = each(e);
      if (r !== undefined) return r === "enough";
      if (e.st.isDirectory() && !(e.flags & DATALESS)) stack.push(path);
    }
  }
  return true;
}

/** The entries that have any, by their paths ("." the folder itself), at most `most` of them; null where it can't be told of one.
 *  `marksKept`: the caller keeps the "downloaded" marks itself, so they don't count. */
export async function extras(root: string, o: ExtrasOptions & { most?: number; marksKept?: boolean } = {}): Promise<string[] | null> {
  const s = o.system === undefined ? load() : o.system, out: string[] = [], most = o.most ?? 1000;
  if (!s) return null;
  return (await every(root, s, o, (e) => {
    // (one that isn't on this disk counts by that alone; asking more of it might fetch it)
    const away = (e.flags & DATALESS) !== 0, names = away ? [] : s.names(e.at), list = away ? false : s.list(e.at);
    if (names === null || list === null) return false;
    // (gone while it was asked: "no list" was said of nothing)
    try { if (lstatSync(e.at, { bigint: true }).ino !== e.st.ino) return false; } catch { return false; }
    if (list || (e.flags & ~COMPRESSED) !== 0 || names.some((n) => !SYSTEM.has(n) && !(o.marksKept && n === DOWNLOADED))) out.push(e.path);
    if (out.length >= most) return "enough";
  })) ? out : null;
}
/** The entries whose contents are only in iCloud: they have to be downloaded before the folder can be read. Null where it can't be told, as
 *  with a flag that isn't known here. */
export async function cloudOnly(root: string, o: ExtrasOptions = {}): Promise<string[] | null> {
  const s = o.system === undefined ? load() : o.system, out: string[] = [];
  if (!s) return null;
  return (await every(root, s, { ...o, strict: true }, (e) => {
    if (e.flags & DATALESS) out.push(e.path);
    else if (e.flags & ~KNOWN) return false;
  })) ? out : null;
}
/** A Mac's "downloaded" marks, their bytes as hex; null where it can't be told of one entry, or one's mark can't be read,
 *  and where something is only in iCloud, or may be: what is in such a folder isn't seen here. */
export async function marks(root: string, o: ExtrasOptions = {}): Promise<{ path: string; value: string }[] | null> {
  const s = o.system === undefined ? load() : o.system, out: { path: string; value: string }[] = [];
  if (!s) return null;
  return (await every(root, s, { ...o, strict: true }, (e) => {
    const names = e.flags & ~KNOWN ? null : s.names(e.at);
    if (names === null) return false;
    if (!names.includes(DOWNLOADED)) return;
    const v = s.get(e.at, DOWNLOADED);
    if (!v?.length) return false;
    out.push({ path: e.path, value: Buffer.from(v).toString("hex") });
  })) ? out : null;
}
/** One entry's flags, as the system says; null: it can't be told. */
export function flagsOf(path: string, o: { system?: System | null } = {}): number | null {
  const s = o.system === undefined ? load() : o.system;
  try { return s ? s.flags(path, lstatSync(path, { bigint: true })) : null; } catch { return null; }
}
/** Sets that mark (`value` as `marks` gave it); true only if it's there afterwards, just so. */
export function setMark(path: string, value: string, o: { system?: System | null } = {}): boolean {
  const s = o.system === undefined ? load() : o.system;
  if (!s || !/^([0-9a-f]{2})+$/.test(value)) return false;
  s.set(path, DOWNLOADED, Buffer.from(value, "hex"));
  const now = s.get(path, DOWNLOADED);
  return !!now && Buffer.from(now).toString("hex") === value;
}

/** Where statfs's answer on a Mac has what is looked at (the libc crate, struct statfs). */
export const STATFS = { bytes: 2168, bsize: 0, blocks: 8, flags: 64, kind: 72, on: 88, from: 1112 };
/** The kinds of disk that lie in the computer or are plugged into it. */
const OWN = new Set(["apfs", "hfs", "exfat", "msdos"]), LOCAL = 0x1000;
/** Whether that answer is of a drive on the network; null: it isn't this disk's answer, or of a kind that isn't known. */
export function networkIn(b: Buffer, st: Pick<BigIntStatsFs, "bsize" | "blocks">): boolean | null {
  const word = (at: number, end: number) => { const z = b.indexOf(0, at); return z < 0 || z >= end ? "" : b.toString("latin1", at, z); }, kind = word(STATFS.kind, STATFS.on);
  // (the kind stands right after the flags, and the place where the disk is mounted right after the kind: a wrong idea of the layout doesn't pass)
  if (BigInt(b.readUInt32LE(STATFS.bsize)) !== st.bsize || b.readBigUInt64LE(STATFS.blocks) !== st.blocks || !/^[a-z][\w.-]*$/i.test(kind) || !word(STATFS.on, STATFS.from).startsWith("/")) return null;
  return !(b.readUInt32LE(STATFS.flags) & LOCAL) ? true : OWN.has(kind) ? false : null;
}
let disk: ((path: string) => Buffer | null) | null | undefined;
/** A Mac: whether `path` lies on a drive on the network. Such a drive may keep access lists and attributes that this Mac isn't told of, so
 *  "none" isn't sure there. Null where it can't be told, and on every other system. */
export const network = (path: string): boolean | null => asked(path, networkIn);
/** The answer for the disk that `path` lies on, as `read` says it; null: none, or not on this system */
function asked(path: string, read: typeof networkIn): boolean | null {
  if (process.platform !== "darwin" || typeof (globalThis as any).Bun === "undefined") return null;
  try {
    if (disk === undefined) {
      disk = null;
      const { dlopen, FFIType: T } = require("bun:ffi"), statfs = process.arch === "x64" ? "statfs$INODE64" : "statfs";
      const s = dlopen("/usr/lib/libSystem.B.dylib", { [statfs]: { args: [T.ptr, T.ptr], returns: T.i32 } }).symbols;
      // (more room than the answer takes, should it be longer one day)
      disk = (p) => { const b = Buffer.alloc(2 * STATFS.bytes); return s[statfs](text(p), b) === 0 ? b : null; };
    }
    const b = disk?.(path);
    return b ? read(b, statfsSync(path, { bigint: true })) : null;
  } catch { return null; }
}
/** A disk for which the Mac is told to ignore who owns what, as it is at first for one that's plugged in (MNT_IGNORE_OWNERSHIP): everybody has all of it, whatever the mode says. The kinds of disk that keep no owners are the same */
const NO_OWNERS = 0x200000;
/** Whether the rights on that disk count; null: on a drive on the network they're the other computer's to say, or it can't be told */
export const ownersIn = (b: Buffer, st: Parameters<typeof networkIn>[1]): boolean | null => (networkIn(b, st) === false ? !(b.readUInt32LE(STATFS.flags) & NO_OWNERS) && !/^(exfat|msdos)\0/.test(b.toString("latin1", STATFS.kind, STATFS.on)) : null);

/** Whether a Mac's access list lets somebody in, from what `ls -lden` writes of the folder: a line with the mode, then one for each entry. Every `allow` counts, whoever it's for */
export function listLets(said: string): boolean | null {
  const [first, ...rest] = said.split("\n"), entries = rest.filter((l) => /^ *\d+: /.test(l)), sign = /^d[-rwxsStT]{9}([+@]?) /.exec(first)?.[1];
  if (sign === undefined || (sign === "+" && !entries.length) || !entries.every((l) => / (allow|deny) /.test(l))) return null;
  return entries.some((l) => / allow /.test(l));
}
/** Whether only this account can enter a folder of its own: true only where that's sure. false: others may. null: it can't be told.
 *  (On Linux an access list that came from the folder above is held down by the mode) */
export async function onlyOurs(folder: string, platform: string = process.platform, owners = (p: string) => asked(p, ownersIn), list = lsOf): Promise<boolean | null> {
  let s; try { s = lstatSync(folder); } catch { return null; }
  if (!s.isDirectory() || s.uid !== process.getuid?.()) return null;
  if (s.mode & 0o077) return false;
  if (platform === "linux") return true;
  if (platform !== "darwin") return null;
  const own = owners(folder); if (!own) return own;
  const said = await list(folder), lets = said === null ? null : listLets(said);
  return lets === null ? null : !lets;
}
const lsOf = (folder: string) => new Promise<string | null>((done) => { execFile("/bin/ls", ["-lden", folder], { env: { LC_ALL: "C" }, timeout: 5000, maxBuffer: 1 << 20 }, (e, out) => done(e ? null : out)); });
