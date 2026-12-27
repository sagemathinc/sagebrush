// After a server was killed while writing, in the same boot: whether the disk holds what the kernel says it does.
//
// A killed process loses no write it had finished: the kernel still has it.  One case is different.  When writing a page
// back fails, the kernel tells the process once (its fsync fails) and then counts the page as written.  A process killed
// before it recorded that leaves a file whose cached bytes are newer than the disk's, and nothing says so: a new
// process's fsync succeeds, and an integrity check reads the cache.  A reboot empties the cache.  So, instead:
//
// 1. a small file is written, read back, renamed and removed in each data directory: a journal that has stopped, or a
//    file system gone read-only, shows here, and whether a direct read is one;
// 2. every file and every folder is fsynced (what is still to be written is written now; an error not yet told is told
//    now; a new name is in its folder, not in the file);
// 3. every file is read twice, through the cache and with O_DIRECT from the disk, and compared byte by byte.
//
// All before anything opens a database: opening one may copy its log into it.
//
// Equal everywhere: a check in this boot sees exactly what it would see after a reboot (cli.ts then runs it).
//
// Some file systems take O_DIRECT and still answer from a cache.  So only XFS and ext4 with a journal of its own are
// believed (without one, a failed write of a folder stops nothing, and the small file can't show it), and there too the
// direct read counts only if the kernel's own count of what this thread read from storage (/proc/thread-self/io
// read_bytes) grew by the bytes (it doesn't with ext4's data=journal), at each direct read by itself.  Bytes that are
// zero in both reads needn't be counted: a hole, or space given to a file and never written, is on no disk.
//
// Where any of this isn't possible the answer is "can't tell", never "fine".  An fsync that fails, any EIO of the small
// file's, or its bytes read back wrong, is a lost write, as in any other file.
import { ptr } from "bun:ffi";
import { randomBytes } from "node:crypto";
import { closeSync, constants, existsSync, fstatSync, fsyncSync, lstatSync, openSync, readFileSync, readSync, readdirSync, readlinkSync, renameSync, statSync, statfsSync, unlinkSync, writeSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { isDiskError } from "./disk-gate.ts";

export interface Compared {
  /** the files whose bytes on disk aren't the cache's, or whose fsync failed: a write was lost */
  lost: string[];
  /** why it can't be told here, or null */
  cannot: string | null;
  files: number;
  bytes: number;
}
export interface CompareSeams {
  /** tests only: reads a chunk from the disk in place of the O_DIRECT read */
  direct?(fd: number, into: Uint8Array, at: number, file: string): number;
  fsync?(fd: number, file: string): void;
  /** tests only: reads the small file back in place of the O_DIRECT read */
  probe?(fd: number, into: Uint8Array): number;
  /** tests only: writes the small file (the bytes written), and removes it */
  write?(fd: number, bytes: Uint8Array): number;
  remove?(file: string): void;
  /** tests only: whether a data directory is there */
  there?(dir: string): boolean;
  /** tests only: the bytes this thread has read from storage */
  counted?(): number | null;
  /** tests only: the file system's type, as statfs gives it */
  fsType?(file: string): number;
  /** tests only: whether an ext4's journal is there */
  journal?(file: string): boolean;
  /** tests only: after a file's fsync, before it is compared */
  between?(file: string): void;
}

const CHUNK = 4 << 20;
const PAGE = 4096;
const PROBE = 1 << 16;
const PROBE_BYTE = 0x5b;
/** A bucket's files changed up to this long before the record was armed are compared too */
const MARGIN_MS = 10 * 60_000;

/** `n` bytes at an address O_DIRECT takes */
function aligned(n: number): Uint8Array {
  const raw = new Uint8Array(n + PAGE);
  return raw.subarray((PAGE - (ptr(raw) % PAGE)) % PAGE).subarray(0, n);
}

function countedBytes(): number | null {
  try {
    const m = /^read_bytes: (\d+)$/m.exec(readFileSync("/proc/thread-self/io", "utf8"));
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
}

/** statfs's types: ext2/3/4 (one number), XFS */
const EXT4 = 0xef53, XFS = 0x58465342;
/** Whether the ext4 that holds `path` has a journal of its own: the kernel lists it by the device's name and the
 * journal's inode, 8 */
function ownJournal(path: string): boolean {
  const dev = Number(lstatSync(path).dev);
  // (Linux's numbers: 12 bits of major at 8, 20 bits of minor around them)
  const id = `${(dev >>> 8) & 0xfff}:${(dev & 0xff) | ((dev >>> 12) & 0xfff00)}`;
  try {
    return existsSync(`/proc/fs/jbd2/${basename(readlinkSync(`/sys/dev/block/${id}`))}-8`);
  } catch {
    return false;
  }
}

/** The small file's names in a data directory.  A server that starts has the first (it holds the site's lock); `check`,
 * which may run beside it, one of its own.  One left behind by a process that was killed is no file of the site's */
const PROBE_NAME = ".disk-probe";
export const isProbe = (n: string) => /^\.disk-probe(-[0-9a-f]{8})?(\.tmp)?$/.test(n);
const LEFT_MS = 10 * 60_000;

/** Whether `path` is there.  An error that doesn't say is thrown: existsSync takes a failing disk's for "no" */
const there = (path: string) => statSync(path, { throwIfNoEntry: false }) !== undefined;

/** Every file under `dir` that `take` picks, by name and its newest time; every folder to `folder`; links aren't followed */
function* filesUnder(dir: string, folder: (dir: string) => void, take: (name: string, changedMs: number) => boolean): Generator<string> {
  if (!there(dir)) return;
  folder(dir);
  for (const n of readdirSync(dir).sort()) {
    const f = join(dir, n);
    // (a `check` beside this one makes and removes its small file meanwhile; anything else that goes is an error)
    const st = lstatSync(f, { throwIfNoEntry: !isProbe(n) });
    if (!st) continue;
    if (st.isDirectory()) yield* filesUnder(f, folder, take);
    else if (st.isFile() && take(n, Math.max(st.ctimeMs, st.mtimeMs))) yield f;
  }
}

/** When a record was armed: the clock's time, and how long the machine had been up (s), absent once the clock was seen
 * earlier than that time (disk-gate.ts) */
export interface Armed {
  at: string;
  up?: number;
}
export interface ToCompare {
  files: string[];
  folders: string[];
  /** where a write is tried: each data directory (they may be on different mounts) */
  roots: string[];
}

/** How long the machine has been up (s), or null */
export function uptime(): number | null {
  try {
    const s = Number(readFileSync("/proc/uptime", "utf8").split(" ")[0]);
    return Number.isFinite(s) ? s : null;
  } catch {
    return null;
  }
}

/** The time from which a bucket's files are compared: the record's, with a margin; every file when the clock can't be
 * trusted (no time, or it ran less than the machine did since, so it was set back) */
export function compareSince(armed: Armed, now = Date.now(), up = uptime()): number {
  const at = Date.parse(armed.at);
  if (!Number.isFinite(at) || typeof armed.up !== "number" || up === null || up < armed.up) return -Infinity;
  return (now - at) / 1000 < up - armed.up - 30 ? -Infinity : at - MARGIN_MS;
}

/** Every database under `dirs` and `buckets` with its log, the buckets' files changed at or after `since`
 * (compareSince), and every folder */
export function filesToCompare(dirs: string[], buckets: string[], since: number): ToCompare {
  const database = (n: string) => /\.sqlite(-wal|-journal)?$/.test(n);
  const files = new Set<string>(), folders = new Set<string>();
  const folder = (d: string) => void folders.add(d);
  for (const d of dirs) for (const f of filesUnder(d, folder, database)) files.add(f);
  for (const b of buckets) for (const f of filesUnder(b, folder, (n, c) => database(n) || (!n.endsWith("-shm") && c >= since))) if (!(dirname(f) === b && isProbe(basename(f)))) files.add(f);
  return { files: [...files], folders: [...folders], roots: [...dirs, ...buckets].filter(there) };
}

/** A lost write, or why it can't be told (`disk`: the disk refuses the write, full or read-only: nothing is lost, and
 * the site can't be served there either); null: neither */
type Outcome = { lost: string } | { cannot: string; disk?: boolean } | null;
/** What a failed fsync throws */
class SyncFailed extends Error {}
function failed(e: unknown): NonNullable<Outcome> {
  const why = (e as Error).message;
  return e instanceof SyncFailed || (e as { code?: string }).code === "EIO" ? { lost: why } : { cannot: why, disk: isDiskError(e) || /^(EACCES|EPERM)$/.test(String((e as { code?: string }).code)) };
}
/** How much an outcome says of the disk: a lost write, then one that takes no write, then nothing known */
const weight = (o: NonNullable<Outcome>) => ("lost" in o ? 2 : o.disk ? 1 : 0);

/** Read `f`, just written and made durable, from the disk */
function tryDirect(f: string, seams: CompareSeams): Outcome {
  const counted = seams.counted ?? countedBytes;
  const fd = openSync(f, constants.O_RDONLY | constants.O_DIRECT);
  try {
    const into = aligned(PROBE), from = counted(), n = seams.probe ? seams.probe(fd, into) : readSync(fd, into, 0, PROBE, 0), to = counted();
    if (n !== PROBE || !into.every((x) => x === PROBE_BYTE)) return { lost: "the disk doesn't have what was written" };
    if (from === null || to === null) return { cannot: "this system doesn't say what was read from its disk" };
    return to - from >= PROBE ? null : { cannot: "this file system answers a direct read from its cache" };
  } finally {
    closeSync(fd);
  }
}

/** A small file written, made durable, read from the disk (`direct`), renamed and removed in `dir` */
function tryWrite(dir: string, name: string, seams: CompareSeams, readBack: boolean): Outcome {
  const a = join(dir, name + ".tmp"), b = join(dir, name);
  // (unlinkSync: Bun's rmSync names an I/O error EFAULT)
  const remove = (f: string) => (seams.remove ?? unlinkSync)(f);
  try {
    for (const n of readdirSync(dir)) {
      if (!isProbe(n)) continue;
      const f = join(dir, n), mine = n === name || n === name + ".tmp";
      if (!mine && !(n.startsWith(PROBE_NAME + "-") && (lstatSync(f, { throwIfNoEntry: false })?.mtimeMs ?? Infinity) < Date.now() - LEFT_MS)) continue;
      try { remove(f); } catch (e) { if ((e as { code?: string }).code !== "ENOENT") throw e; }
    }
    const fd = openSync(a, "wx", 0o600);
    try {
      const n = (seams.write ?? writeSync)(fd, new Uint8Array(PROBE).fill(PROBE_BYTE));
      // (a limit of this process's, or little space left: nothing is known of the disk)
      if (n !== PROBE) throw new Error(`only ${n} of its ${PROBE} bytes could be written`);
      // (before it is closed: a close that fails isn't told by Bun)
      sync(fd, a, seams);
    } finally {
      closeSync(fd);
    }
    const direct = readBack ? tryDirect(a, seams) : null;
    // (a lost write stays one, whatever its removal runs into)
    if (direct && "lost" in direct) {
      try { remove(a); } catch {}
      return direct;
    }
    renameSync(a, b);
    syncPath(dir, seams);
    remove(b);
    syncPath(dir, seams);
    return direct;
  } catch (e) {
    let bad = failed(e);
    // (an error in the clean-up is the disk's too, and may say more than what came before it)
    for (const f of [a, b]) {
      try {
        remove(f);
      } catch (x) {
        const more = failed(x);
        if ((x as { code?: string }).code !== "ENOENT" && weight(more) > weight(bad)) bad = more;
      }
    }
    return bad;
  }
}

function sync(fd: number, path: string, seams: CompareSeams): void {
  try {
    if (seams.fsync) seams.fsync(fd, path);
    else fsyncSync(fd);
  } catch (e) {
    throw new SyncFailed((e as Error).message);
  }
}

function syncPath(path: string, seams: CompareSeams): void {
  const fd = openSync(path, "r");
  try {
    sync(fd, path, seams);
  } finally {
    closeSync(fd);
  }
}

/** Why `path`'s file system isn't believed, or null */
function unknownDisk(path: string, seams: CompareSeams): string | null {
  const type = seams.fsType ? seams.fsType(path) : Number(statfsSync(path).type);
  if (type !== EXT4 && type !== XFS) return `${path} is on a file system that isn't ext4 or XFS (type 0x${type.toString(16)})`;
  if (type === EXT4 && !(seams.journal ?? ownJournal)(path)) return `${path} is on an ext4 whose own journal isn't found`;
  return null;
}

/** The small file tried in each of `roots`, on its own file system: what it shows (`check`, and before a comparison).
 * A lost write decides at once; else all of them are tried, for a disk that takes no write says more than a folder where
 * it can't be told.  With `some`, one that isn't there is passed over (a site not started yet) */
export function tryRoots(roots: string[], seams: CompareSeams = {}, name = `${PROBE_NAME}-${randomBytes(4).toString("hex")}`, some = false): Outcome {
  let cannot: { cannot: string; disk?: boolean } | null = null;
  for (const d of roots) {
    let bad: Outcome;
    try {
      if (some && !(seams.there ?? there)(d)) continue;
      // (where nothing can be compared, a disk that takes no write still can't be served from)
      const why = unknownDisk(d, seams);
      bad = tryWrite(d, name, seams, !why) ?? (why ? { cannot: why } : null);
      if (why && bad && "cannot" in bad && !bad.disk) {
        cannot ??= { cannot: why };
        continue;
      }
    } catch (e) {
      bad = failed(e);
    }
    const say = (why: string) => `a file written in ${d} to try: ${why}`;
    if (!bad) continue;
    if ("lost" in bad) return { lost: say(bad.lost) };
    if (!cannot || (bad.disk && !cannot.disk)) cannot = { ...bad, cannot: say(bad.cannot) };
  }
  return cannot;
}

const gb = (n: number) => (n / 1e9).toFixed(1);

/** The bytes of `data`'s sectors that aren't all zero */
function notZero(data: Uint8Array): number {
  const zero = new Uint8Array(512);
  let n = 0;
  for (let i = 0; i < data.length; i += 512) {
    const sector = data.subarray(i, i + 512);
    if (Buffer.compare(sector, zero.subarray(0, sector.length)) !== 0) n += sector.length;
  }
  return n;
}

/** Whether the disk holds what the kernel's cache says, for each of `what`'s files */
export function compareWithDisk(what: ToCompare, say: (line: string) => void = () => {}, seams: CompareSeams = {}): Compared {
  const { files } = what;
  const r: Compared = { lost: [], cannot: null, files: 0, bytes: 0 };
  const counted = seams.counted ?? countedBytes;
  const cached = new Uint8Array(CHUNK), disk = aligned(CHUNK);
  let total = 0, told = Date.now();
  const progress = (line: () => string) => {
    if (Date.now() - told < 10_000) return;
    told = Date.now();
    say(`${line()}. Please wait; a reboot would only start this over.`);
  };
  try {
    const bad = tryRoots(what.roots, seams, PROBE_NAME);
    if (bad) {
      if ("lost" in bad) r.lost.push(bad.lost);
      else r.cannot = bad.cannot;
      return r;
    }
    for (const f of files) total += lstatSync(f).size;
    // (all of them first: a write of one can hold back another's)
    const all = new Set([...files, ...what.folders]);
    let done = 0;
    for (const p of all) {
      try {
        syncPath(p, seams);
      } catch (e) {
        if (!(e instanceof SyncFailed)) throw e;
        r.lost.push(`${p}: ${e.message}`);
      }
      done++;
      progress(() => `Writing out what the system still holds: ${done} of ${all.size} files and folders`);
    }
    if (r.lost.length) return r;
    for (const f of files) {
      seams.between?.(f);
      const a = openSync(f, "r");
      let b = -1;
      try {
        const before = fstatSync(a, { bigint: true });
        const size = Number(before.size);
        const why = unknownDisk(f, seams);
        if (why) return (r.cannot = why), r;
        try {
          b = openSync(f, constants.O_RDONLY | constants.O_DIRECT);
        } catch (e) {
          return (r.cannot = `this file system can't be read past its cache (${(e as Error).message})`), r;
        }
        let same = true;
        for (let at = 0; at < size && same; at += CHUNK) {
          const want = Math.min(CHUNK, size - at);
          let n: number, from: number | null, to: number | null;
          try {
            from = counted();
            n = seams.direct ? seams.direct(b, disk, at, f) : readSync(b, disk, 0, CHUNK, at);
            to = counted();
          } catch (e) {
            const code = (e as { code?: string }).code;
            if (code === "EINVAL" || code === "ENOTSUP" || code === "EOPNOTSUPP") return (r.cannot = `this file system can't be read past its cache (${(e as Error).message})`), r;
            r.lost.push(`${f}: ${(e as Error).message}`);
            same = false;
            break;
          }
          let got = 0;
          while (got < want) {
            const k = readSync(a, cached, got, want - got, at + got);
            if (k <= 0) break;
            got += k;
          }
          if (n < want || got < want || Buffer.compare(disk.subarray(0, want), cached.subarray(0, want)) !== 0) {
            const now = fstatSync(a, { bigint: true });
            if (now.size !== before.size || now.ctimeNs !== before.ctimeNs) return (r.cannot = `${f} changed while it was being read: another program is writing it`), r;
            r.lost.push(`${f}: the disk doesn't have what was written`);
            same = false;
            break;
          }
          // (this read alone: a read through the cache may fetch more than it was asked for, and is counted too)
          if (from === null || to === null) return (r.cannot = "this system doesn't say what was read from its disk"), r;
          if (to - from < want && to - from < notZero(disk.subarray(0, want))) return (r.cannot = `the disk was asked for ${want} bytes of ${f} and ${to - from} were read from it: the file system answered from its cache`), r;
          r.bytes += want;
          progress(() => `Comparing with the disk: ${gb(r.bytes)} of ${gb(total)} GB`);
        }
        if (!same) continue;
        const after = fstatSync(a, { bigint: true });
        if (after.size !== before.size || after.ctimeNs !== before.ctimeNs) return (r.cannot = `${f} changed while it was being read: another program is writing it`), r;
        r.files++;
      } finally {
        closeSync(a);
        if (b >= 0) closeSync(b);
      }
    }
  } catch (e) {
    r.cannot = (e as Error).message;
  }
  return r;
}
