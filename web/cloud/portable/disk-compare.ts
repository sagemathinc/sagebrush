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
// Some file systems take O_DIRECT and still answer from a cache.  So only ext4 and XFS are believed, and there too the
// direct read counts only if the kernel's own count of what this thread read from storage (/proc/thread-self/io
// read_bytes) grew by the bytes (it doesn't with ext4's data=journal): by the small file's, and by each file's.  Bytes
// that are zero in both reads needn't be counted: a hole, or space given to a file and never written, is on no disk.  Where any of this isn't possible the
// answer is "can't tell", never "fine".
import { ptr } from "bun:ffi";
import { closeSync, constants, existsSync, fstatSync, fsyncSync, lstatSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync, statfsSync, writeSync } from "node:fs";
import { join } from "node:path";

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
  /** tests only: the bytes this thread has read from storage */
  counted?(): number | null;
  /** tests only: the file system's type, as statfs gives it */
  fsType?(file: string): number;
  /** tests only: after a file's fsync, before it is compared */
  between?(file: string): void;
}

const CHUNK = 4 << 20;
const PAGE = 4096;
const PROBE = 1 << 16;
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
const KNOWN = new Set([0xef53, 0x58465342]);

/** Every file under `dir` that `take` picks, by name and its newest time; every folder to `folder`; links aren't followed */
function* filesUnder(dir: string, folder: (dir: string) => void, take: (name: string, changedMs: number) => boolean): Generator<string> {
  if (!existsSync(dir)) return;
  folder(dir);
  for (const n of readdirSync(dir).sort()) {
    const f = join(dir, n);
    const st = lstatSync(f);
    if (st.isDirectory()) yield* filesUnder(f, folder, take);
    else if (st.isFile() && take(n, Math.max(st.ctimeMs, st.mtimeMs))) yield f;
  }
}

/** When a record was armed: the clock's time, and how long the machine had been up (s) */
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
  for (const b of buckets) for (const f of filesUnder(b, folder, (n, c) => database(n) || (!n.endsWith("-shm") && c >= since))) files.add(f);
  return { files: [...files], folders: [...folders], roots: [...dirs, ...buckets].filter((d) => existsSync(d)) };
}

/** Why a direct read of `f`, just written and made durable, didn't reach the disk; or null */
function tryDirect(f: string, counted: () => number | null): string | null {
  const fd = openSync(f, constants.O_RDONLY | constants.O_DIRECT);
  try {
    const into = aligned(PROBE), from = counted(), n = readSync(fd, into, 0, PROBE, 0), to = counted();
    if (from === null || to === null) return "this system doesn't say what was read from its disk";
    return n === PROBE && to - from >= PROBE ? null : "this file system answers a direct read from its cache";
  } finally {
    closeSync(fd);
  }
}

/** A small file written, made durable, read from the disk, renamed and removed in `dir`: what fails there, or null */
function tryWrite(dir: string, counted: () => number | null): string | null {
  const a = join(dir, ".disk-probe.tmp"), b = join(dir, ".disk-probe");
  const folder = () => {
    const d = openSync(dir, "r");
    try { fsyncSync(d); } finally { closeSync(d); }
  };
  try {
    const fd = openSync(a, "w", 0o600);
    try {
      writeSync(fd, new Uint8Array(PROBE).fill(0x5b));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    const direct = tryDirect(a, counted);
    renameSync(a, b);
    folder();
    rmSync(b);
    folder();
    return direct;
  } catch (e) {
    for (const f of [a, b]) try { rmSync(f, { force: true }); } catch {}
    return (e as Error).message;
  }
}

const gb = (n: number) => (n / 1e9).toFixed(1);

/** The bytes of `fd`'s sectors that aren't all zero */
function notZero(fd: number, size: number, into: Uint8Array): number {
  const zero = new Uint8Array(512);
  let n = 0;
  for (let at = 0; at < size; ) {
    const k = readSync(fd, into, 0, Math.min(CHUNK, size - at), at);
    if (k <= 0) break;
    for (let i = 0; i < k; i += 512) if (Buffer.compare(into.subarray(i, Math.min(i + 512, k)), zero.subarray(0, Math.min(512, k - i))) !== 0) n += 512;
    at += k;
  }
  return n;
}

/** Whether the disk holds what the kernel's cache says, for each of `what`'s files */
export function compareWithDisk(what: ToCompare, say: (line: string) => void = () => {}, seams: CompareSeams = {}): Compared {
  const { files } = what;
  const r: Compared = { lost: [], cannot: null, files: 0, bytes: 0 };
  const sync = (path: string): string | null => {
    const fd = openSync(path, "r");
    try {
      if (seams.fsync) seams.fsync(fd, path);
      else fsyncSync(fd);
      return null;
    } catch (e) {
      return (e as Error).message;
    } finally {
      closeSync(fd);
    }
  };
  const counted = seams.counted ?? countedBytes;
  const cached = new Uint8Array(CHUNK), disk = aligned(CHUNK);
  let total = 0, told = Date.now();
  try {
    for (const f of files) total += lstatSync(f).size;
    for (const d of what.roots) {
      const bad = tryWrite(d, counted);
      if (bad) return (r.cannot = `a file written in ${d} to try: ${bad}`), r;
    }
    // (all of them first: a write of one can hold back another's)
    for (const p of new Set([...files, ...what.folders])) {
      const bad = sync(p);
      if (bad) r.lost.push(`${p}: ${bad}`);
    }
    if (r.lost.length) return r;
    for (const f of files) {
      seams.between?.(f);
      const a = openSync(f, "r");
      let b = -1;
      try {
        const before = fstatSync(a, { bigint: true });
        const size = Number(before.size);
        // (its blocks, but no more than its bytes: holes, as the page SQLite never writes at 1 GiB, are read from nowhere)
        const stored = Math.min(Math.ceil(size / 512) * 512, Number(before.blocks) * 512);
        const type = seams.fsType ? seams.fsType(f) : Number(statfsSync(f).type);
        if (!KNOWN.has(type)) return (r.cannot = `${f} is on a file system that isn't ext4 or XFS (type 0x${type.toString(16)})`), r;
        if (size > 0 && stored === 0) return (r.cannot = `${f} has no blocks of its own on this file system`), r;
        try {
          b = openSync(f, constants.O_RDONLY | constants.O_DIRECT);
        } catch (e) {
          return (r.cannot = `this file system can't be read past its cache (${(e as Error).message})`), r;
        }
        const from = counted();
        let same = true;
        for (let at = 0; at < size && same; at += CHUNK) {
          const want = Math.min(CHUNK, size - at);
          let n: number;
          try {
            n = seams.direct ? seams.direct(b, disk, at, f) : readSync(b, disk, 0, CHUNK, at);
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
          }
          r.bytes += want;
          if (Date.now() - told >= 10_000) {
            told = Date.now();
            say(`Comparing with the disk: ${gb(r.bytes)} of ${gb(total)} GB. Please wait; a reboot would only start this over.`);
          }
        }
        if (!same) continue;
        const after = fstatSync(a, { bigint: true });
        if (after.size !== before.size || after.ctimeNs !== before.ctimeNs) return (r.cannot = `${f} changed while it was being read: another program is writing it`), r;
        const to = counted();
        if (from === null || to === null) return (r.cannot = "this system doesn't say what was read from its disk"), r;
        if (to - from < stored && to - from < notZero(a, size, cached)) return (r.cannot = `the disk was asked for ${stored} bytes of ${f} and ${to - from} were read from it: the file system answered from its cache`), r;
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
