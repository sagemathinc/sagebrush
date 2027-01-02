// The host's copy of a program's own record of a conversation, packed: `<name>.zst` beside where the plain one was. Any
// zstd reads the file. It's made of pieces, each on its own, so that reading and checking it takes one piece's memory however
// long the conversation is, and so that a later copy can take over the pieces that haven't changed:
//
//   for each piece of the record, in order:
//     a skippable frame:  50 2a 4d 18 | 28 00 00 00 | packed length u32 | length u32 | sha256 of the piece (32 bytes)
//     a zstd frame:       the piece
//   at the end:
//     a skippable frame:  5f 2a 4d 18 | 08 00 00 00 | the record's whole length u64
//
// (all little-endian.) Without the end, with anything after it, or with a piece that isn't what its sum says, the whole file
// counts as not there: it's never half of a conversation.

import { settled } from "./record-add.ts";
import { createHash } from "node:crypto";
import { closeSync, fstatSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { zstdDecompressSync } from "node:zlib";

export const PACKED = ".zst";
export const PIECE = 8 << 20;
export const HEAD = 48, END = 16, HEAD_MAGIC = 0x184d2a50, END_MAGIC = 0x184d2a5f;
// (what zstd makes at most of a piece it can't make smaller)
const packedMost = (n: number) => n + (n >> 7) + 1024;

export class BadRecord extends Error {}
export const isPacked = (file: string) => file.endsWith(PACKED);
/** The name the record has unpacked: what's noted beside a copy is noted by that. */
export const plainName = (file: string) => (isPacked(file) ? file.slice(0, -PACKED.length) : file);

/** The copy there is under this name, plain or packed; of two, the one of the newer record (the plain one if they're of the
 *  same: nothing has to be unpacked). Null: none. */
export function recordCopy(plain: string): string | null {
  const at = (f: string) => { try { if (!settled(f)) return null; const s = statSync(f); return s.isFile() ? s.mtimeMs : null; } catch { return null; } };
  const a = at(plain), b = at(plain + PACKED);
  return a === null && b === null ? null : b !== null && (a === null || b > a) ? plain + PACKED : plain;
}

/** Where a packed copy's pieces are, by their heads alone: none of a file that hasn't the form to its end. (What's in them isn't looked at.) */
export function pieces(file: string): { at: number; packed: number; n: number; sum: Buffer }[] {
  const fd = openSync(file, "r");
  try {
    const size = fstatSync(fd).size, h = Buffer.alloc(HEAD), out: { at: number; packed: number; n: number; sum: Buffer }[] = [];
    for (let at = 0; ;) {
      const k = readSync(fd, h, 0, HEAD, at);
      if (k === END && at + END === size && h.readUInt32LE(0) === END_MAGIC) return out;
      if (k < HEAD || h.readUInt32LE(0) !== HEAD_MAGIC) return [];
      const packed = h.readUInt32LE(8);
      if (at + HEAD + packed > size) return [];
      out.push({ at: at + HEAD, packed, n: h.readUInt32LE(12), sum: Buffer.from(h.subarray(16)) });
      at += HEAD + packed;
    }
  } finally { closeSync(fd); }
}

/** A packed copy's record, piece by piece, each checked. Throws BadRecord where it isn't whole: what came before it mustn't be used. */
export function* unpacked(file: string): Generator<Buffer> {
  const fd = openSync(file, "r");
  try {
    const size = fstatSync(fd).size;
    const bad = (why: string) => new BadRecord(`a packed copy isn't whole (${why})`);
    const read = (at: number, n: number) => {
      const b = Buffer.allocUnsafe(n);
      for (let got = 0; got < n;) { const k = readSync(fd, b, got, n - got, at + got); if (!k) throw bad("it ends too early"); got += k; }
      return b;
    };
    let at = 0, whole = 0;
    for (;;) {
      if (at + END > size) throw bad("it has no end");
      const h = read(at, END), magic = h.readUInt32LE(0);
      if (magic === END_MAGIC) {
        if (h.readUInt32LE(4) !== 8 || h.readBigUInt64LE(8) !== BigInt(whole)) throw bad("its length");
        if (at + END !== size) throw bad("something after its end");
        return;
      }
      if (magic !== HEAD_MAGIC || h.readUInt32LE(4) !== HEAD - 8) throw bad("its form");
      const packed = h.readUInt32LE(8), n = h.readUInt32LE(12);
      if (!n || n > PIECE || !packed || packed > packedMost(n) || at + HEAD + packed > size) throw bad("a piece's length");
      const sum = read(at + END, HEAD - END), box = read(at + HEAD, packed);
      let b: Buffer;
      try { b = zstdDecompressSync(box, { maxOutputLength: n }); } catch { throw bad("a piece"); }
      if (b.length !== n || !createHash("sha256").update(b).digest().equals(sum)) throw bad("a piece's sum");
      yield b;
      at += HEAD + packed; whole += n;
    }
  } finally { closeSync(fd); }
}

/** A copy's whole text, plain or packed; null when there's none, or a packed one that isn't whole. */
export function recordText(plain: string): string | null {
  const f = recordCopy(plain);
  if (f === null) return null;
  if (!isPacked(f)) return readFileSync(f, "utf8");
  try { return Buffer.concat([...unpacked(f)]).toString("utf8"); } catch (e) { if (e instanceof BadRecord) return null; throw e; }
}
