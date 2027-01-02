// The host's copies of its programs' own records, packed once their conversations are quiet (record-packed.ts has the form, and
// reads them). A copy is made plain at each turn's end, as ever; here it's packed later, in the background, one at a time:
//   - the packed one is written beside it, onto the disk, read back from there and compared byte for byte with the plain one;
//   - only then it gets its name, and only then the plain one goes, if nothing wrote it meanwhile. Whatever ends in the middle,
//     one of the two is there whole.
//   - pieces that are as they were in the packed copy before are taken over, not packed again; a record that was rewritten
//     (summed up, or gone back) simply has other pieces.
// It holds one piece at a time, lets everything else of the host run between two, and rests longer than it worked.

import { createHash } from "node:crypto";
import { closeSync, fstatSync, fsyncSync, futimesSync, lstatSync, openSync, readSync, renameSync, rmSync, type Stats, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { zstdCompress } from "node:zlib";
import { END, END_MAGIC, HEAD, HEAD_MAGIC, PACKED, PIECE, pieces, unpacked } from "./record-packed.ts";

const compress = promisify(zstdCompress), breath = () => new Promise<void>((r) => setImmediate(r));
/** a copy smaller than this stays as it is: a block or two of the disk */
export const SMALL = 64 << 10;
const same = (a: Stats, b: Stats) => a.ino === b.ino && a.dev === b.dev && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
const look = (f: string) => { try { const s = lstatSync(f); return s.isFile() ? s : null; } catch { return null; } };
const fill = (fd: number, b: Buffer, at: number) => { let n = 0; while (n < b.length) { const k = readSync(fd, b, n, b.length - n, at + n); if (!k) break; n += k; } return b.subarray(0, n); };
const put = (fd: number, b: Buffer) => { for (let n = 0; n < b.length;) n += writeSync(fd, b, n); };

/** …what became of one: packed (its two sizes, and how many pieces were taken over), or left plain: it changed meanwhile, or `stop` said so. */
export type Packing = { was: number; is: number; kept: number } | "changed" | "stopped";

/** Packs one plain copy. Throws when it can't (the disk is full, it can't be read back right): the plain one is there as before. */
export async function packRecord(plain: string, stop: () => boolean = () => false): Promise<Packing> {
  const to = plain + PACKED, part = `${to}.part`, src = openSync(plain, "r");
  let out: number | null = null, done = false;
  try {
    const s = fstatSync(src), had = look(to) ? pieces(to) : [], old = had.length ? openSync(to, "r") : null;
    let kept = 0, is = 0;
    rmSync(part, { force: true });
    out = openSync(part, "wx", 0o600);
    try {
      const b = Buffer.allocUnsafe(Math.min(PIECE, s.size));
      for (let at = 0, i = 0; at < s.size; i++) {
        const raw = fill(src, b.subarray(0, Math.min(PIECE, s.size - at)), at);
        if (!raw.length) return "changed";
        const sum = createHash("sha256").update(raw).digest(), h = had[i];
        let box: Buffer;
        if (h && h.n === raw.length && h.sum.equals(sum)) { box = fill(old!, Buffer.allocUnsafe(h.packed), h.at); kept++; } else box = await compress(raw);
        const head = Buffer.alloc(16);
        head.writeUInt32LE(HEAD_MAGIC, 0); head.writeUInt32LE(HEAD - 8, 4); head.writeUInt32LE(box.length, 8); head.writeUInt32LE(raw.length, 12);
        put(out, head); put(out, sum); put(out, box);
        at += raw.length; is += HEAD + box.length;
        await breath();
        if (stop()) return "stopped";
      }
    } finally { if (old !== null) closeSync(old); }
    const end = Buffer.alloc(END);
    end.writeUInt32LE(END_MAGIC, 0); end.writeUInt32LE(8, 4); end.writeBigUInt64LE(BigInt(s.size), 8);
    put(out, end);
    futimesSync(out, s.atimeMs / 1000, s.mtimeMs / 1000);
    fsyncSync(out);
    // (read back as a reader will, and held against the plain one itself, not against what was read of it before)
    let at = 0;
    for (const b of unpacked(part)) {
      if (!fill(src, Buffer.allocUnsafe(b.length), at).equals(b)) { if (look(plain) && same(s, fstatSync(src))) throw new Error("what was written isn't what was read"); return "changed"; }
      at += b.length;
      await breath();
      if (stop()) return "stopped";
    }
    const now = look(plain);
    if (at !== s.size || !now || !same(now, s)) return "changed";
    // (from here to the plain one's end nothing else of the host runs)
    renameSync(part, to);
    done = true;
    try { const d = openSync(dirname(to), "r"); try { fsyncSync(d); } finally { closeSync(d); } } catch (e) { if (process.platform !== "win32") throw e; }
    const last = look(plain);
    if (last && same(last, s)) rmSync(plain);
    return { was: s.size, is: is + END, kept };
  } finally { closeSync(src); if (out !== null) closeSync(out); if (!done) rmSync(part, { force: true }); }
}

export const PACK_TIMES = { /** a conversation's copy is left plain this long after it was last made */ quiet: 10 * 60_000, /** between two rounds */ every: 10 * 60_000, /** the first, after a start */ first: 5 * 60_000, /** after one copy: at least this, and three times what it took */ rest: 1000, /** (bytes) */ small: SMALL };
export type PackerOptions = {
  /** each conversation's folder for its program's records, those that run now left out */ folders: () => string[]; names: string[];
  /** nothing now: everything here is stopped */ off: () => boolean; log: (s: string) => void; now?: () => number; times?: Partial<typeof PACK_TIMES>;
};
/** Packs, round after round, what is quiet. `round` is one at once (tests). */
export function openPacker(o: PackerOptions) {
  const t = { ...PACK_TIMES, ...o.times }, now = o.now ?? Date.now, said = new Set<string>();
  const waits = new Set<() => void>();
  let ended = false;
  const stop = () => ended || o.off();
  const wait = (ms: number) => new Promise<void>((r) => { const end = () => { clearTimeout(clock); waits.delete(end); r(); }, clock = setTimeout(end, ms); clock.unref?.(); waits.add(end); });
  const round = async () => {
    const sum = { copies: 0, was: 0, is: 0 };
    for (const d of o.folders()) for (const name of o.names) {
      if (stop()) return sum;
      const f = join(d, name), s = look(f);
      // (by when it was put there, too: its own time is the program's)
      if (!s || s.size < t.small || now() - Math.max(s.mtimeMs, s.ctimeMs) < t.quiet) continue;
      const began = performance.now();
      try {
        const r = await packRecord(f, stop);
        if (typeof r === "object") { sum.copies++; sum.was += r.was; sum.is += r.is; said.delete(f); }
      } catch (e) { if (!said.has(f)) { said.add(f); o.log(`[records] a copy stays as it is: ${(e as Error).message}`); } }
      if (!stop()) await wait(Math.max(t.rest, 3 * (performance.now() - began)));
    }
    if (sum.copies) o.log(`[records] ${sum.copies} ${sum.copies === 1 ? "copy" : "copies"} packed: ${sum.was} bytes are ${sum.is} now`);
    return sum;
  };
  const go = (async () => { await wait(t.first); while (!ended) { try { await round(); } catch (e) { o.log(`[records] ${(e as Error).message}`); } if (!ended) await wait(t.every); } })();
  return { round, stop: () => { ended = true; for (const end of [...waits]) end(); return go; } };
}
