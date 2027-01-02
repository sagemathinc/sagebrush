// A copy of an agent's record (a Claude Code transcript, a Codex rollout: lines that only ever grow) gets what is new, and isn't
// written whole again at the end of each turn: a long chat's has hundreds of megabytes.
//   - Only to a copy that is the record's beginning, byte for byte: all of it is compared the first time since this host
//     started, or where either is another file than last time; after that its first and its last piece (a change in the middle that
//     leaves the length as it was is seen once the host starts anew: nothing may be removed on the strength of this copy without
//     comparing all of it). Anything else is copied whole, as before.
//   - Only in the host's own folder (turn.ts keepRecord): what somebody else writes after an adding that was cut short would be
//     taken back with it.
//   - An adding that a crash or a full disk cut short counts for nothing: how long the copy was, and from when, is settled on disk
//     beside it first (x.adding), and goes once what was added is settled. Whoever looks for the copy (`settled`) finds
//     it as it was before.
import { closeSync, existsSync, fdatasyncSync, fstatSync, fsyncSync, ftruncateSync, openSync, readFileSync, readSync, rmSync, statSync, truncateSync, utimesSync, writeSync } from "node:fs";
import { dirname } from "node:path";

const PIECE = 1 << 20, END = 64 * 1024, NOTE = ".adding";
type Was = { size: number; mtime: number };
const isWas = (x: any): x is Was => !!x && Number.isSafeInteger(x.size) && x.size >= 0 && Number.isFinite(x.mtime);
/** which files were compared whole, by both their numbers, and how far */
const known = new Map<string, { from: string; to: string; size: number }>();

/** As old as the record. (Where a disk refuses that, the copy is good all the same) */
const dated = (file: string, atime: number, mtime: number) => { try { utimesSync(file, atime / 1000, mtime / 1000); } catch {} };

/** An adding that didn't end is taken back: the copy is as it was before it. False: that can't be done, so the copy isn't to be used. */
export function settled(file: string): boolean {
  const note = file + NOTE;
  if (!existsSync(note)) return true;
  try {
    if (existsSync(file)) {
      let was: unknown; try { was = JSON.parse(readFileSync(note, "utf8")); } catch { was = null; }
      // (a note that isn't whole: nothing was added yet)
      if (isWas(was)) { if (statSync(file).size < was.size) return false; truncateSync(file, was.size); dated(file, was.mtime, was.mtime); }
    }
    rmSync(note);
    return true;
  } catch { return false; }
}

const read = (fd: number, b: Buffer, at: number, n: number) => { for (let got = 0; got < n;) { const k = readSync(fd, b, got, n - got, at + got); if (!k) return false; got += k; } return true; };

/** What `from` has more than `to` is added to it. False: it has to be copied whole, and nothing was changed. */
export function addTo(from: string, to: string): boolean {
  if (!settled(to)) return false;
  let a = -1, b = -1, began: Was | null = null;
  const note = to + NOTE;
  try {
    try { a = openSync(from, "r"); b = openSync(to, "r+"); } catch { return false; }
    const A = fstatSync(a), B = fstatSync(b), ids = { from: `${A.dev}:${A.ino}`, to: `${B.dev}:${B.ino}` }, had = known.get(to);
    // (an empty one says nothing; a second name of the record itself isn't a copy)
    if (!A.isFile() || !B.isFile() || !B.size || B.size > A.size || ids.from === ids.to || B.nlink > 1) return false;
    const x = Buffer.allocUnsafe(Math.min(PIECE, Math.max(B.size, END))), y = Buffer.allocUnsafe(x.length);
    const same = (at: number, end: number) => { for (; at < end; at += x.length) { const n = Math.min(x.length, end - at); if (!read(a, x, at, n) || !read(b, y, at, n) || x.compare(y, 0, n, 0, n) !== 0) return false; } return true; };
    const before = had && had.from === ids.from && had.to === ids.to && had.size === B.size;
    if (!(before ? same(0, Math.min(END, B.size)) && same(Math.max(0, B.size - END), B.size) : same(0, B.size))) { known.delete(to); return false; }
    if (A.size > B.size) {
      const n = openSync(note, "w", 0o600);
      began = { size: B.size, mtime: B.mtimeMs };
      try { writeSync(n, JSON.stringify(began)); fsyncSync(n); } finally { closeSync(n); }
      // (its name too, or a power cut could leave what was added without it. Not every system can)
      try { const f = openSync(dirname(note), "r"); try { fsyncSync(f); } finally { closeSync(f); } } catch {}
      const piece = Buffer.allocUnsafe(Math.min(PIECE, A.size - B.size));
      // (as far as the record went as this began: what's written in it meanwhile comes the next time)
      for (let at = B.size; at < A.size; at += piece.length) { const k = Math.min(piece.length, A.size - at); if (!read(a, piece, at, k)) throw new Error("the record became shorter"); for (let w = 0; w < k;) w += writeSync(b, piece, w, k - w, at + w); }
      fdatasyncSync(b);
    }
    dated(to, A.atimeMs, A.mtimeMs);
    if (began) rmSync(note);
    known.set(to, { ...ids, size: A.size });
    return true;
  } catch (e) {
    known.delete(to);
    if (began && b >= 0) { try { ftruncateSync(b, began.size); } catch {} settled(to); }
    throw e;
  } finally { if (a >= 0) closeSync(a); if (b >= 0) closeSync(b); }
}
