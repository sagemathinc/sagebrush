// A volume's index files, written again as few (host/docs/drive.md): each step of a save adds one, HEAD lists them all,
// and a reader fetches each. The core (cloud-core/) reads and writes repositories but has no call for this, so the two
// pieces of the format it takes are here, with node:crypto: opening the key file, and the sealed box every file is in
// (AES-256-CTR with Poly1305-AES over the ciphertext, a random 16-byte nonce before it). The result is checked by the
// core before HEAD names it.
//   the format: restic's design document, "Keys, Encryption and MAC" and "Indexing" (repository version 2)
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { zstdDecompressSync } from "node:zlib";

const P = (1n << 130n) - 5n, CLAMP = 0x0ffffffc0ffffffc0ffffffc0fffffffn;
const le = (b: Uint8Array) => { let n = 0n; for (let i = b.length - 1; i >= 0; i--) n = (n << 8n) | BigInt(b[i]); return n; };

/** Poly1305 of `m` under the one-time key (r, s). In 26-bit limbs: an index of a big folder is tens of megabytes. */
export function poly1305(m: Uint8Array, r16: Uint8Array, s16: Uint8Array): Uint8Array {
  const r = le(r16) & CLAMP, limb = (n: bigint, i: number) => Number((n >> BigInt(26 * i)) & 0x3ffffffn);
  const [r0, r1, r2, r3, r4] = [0, 1, 2, 3, 4].map((i) => limb(r, i));
  const s1 = r1 * 5, s2 = r2 * 5, s3 = r3 * 5, s4 = r4 * 5;
  let h0 = 0, h1 = 0, h2 = 0, h3 = 0, h4 = 0;
  const last = new Uint8Array(16);
  for (let at = 0; at < m.length; at += 16) {
    let b = m, o = at, hi = 1 << 24;
    if (at + 16 > m.length) { last.fill(0); last.set(m.subarray(at)); last[m.length - at] = 1; b = last; o = 0; hi = 0; }
    const t0 = b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24), t1 = b[o + 4] | (b[o + 5] << 8) | (b[o + 6] << 16) | (b[o + 7] << 24);
    const t2 = b[o + 8] | (b[o + 9] << 8) | (b[o + 10] << 16) | (b[o + 11] << 24), t3 = b[o + 12] | (b[o + 13] << 8) | (b[o + 14] << 16) | (b[o + 15] << 24);
    h0 += t0 & 0x3ffffff; h1 += ((t0 >>> 26) | (t1 << 6)) & 0x3ffffff; h2 += ((t1 >>> 20) | (t2 << 12)) & 0x3ffffff;
    h3 += ((t2 >>> 14) | (t3 << 18)) & 0x3ffffff; h4 += (t3 >>> 8) | hi;
    // (each product is under 2^56, and five of them are added: past 2^53, so the carry is taken in two halves)
    const mul = (a: number[], c: number[]) => { let lo = 0, up = 0; for (let i = 0; i < 5; i++) { const x = a[i] * (c[i] & 0x1fff), y = a[i] * (c[i] >>> 13); lo += x; up += y; } return [lo, up]; };
    const h = [h0, h1, h2, h3, h4];
    const d = [mul(h, [r0, s4, s3, s2, s1]), mul(h, [r1, r0, s4, s3, s2]), mul(h, [r2, r1, r0, s4, s3]), mul(h, [r3, r2, r1, r0, s4]), mul(h, [r4, r3, r2, r1, r0])];
    let carry = 0; const out = [0, 0, 0, 0, 0];
    for (let i = 0; i < 5; i++) {
      // d = lo + up * 2^13, as (value mod 2^26, the rest)
      const lo = d[i][0] + (d[i][1] % 0x2000) * 0x2000 + carry;
      out[i] = lo % 0x4000000;
      carry = Math.floor(lo / 0x4000000) + Math.floor(d[i][1] / 0x2000);
    }
    const c = out[0] + carry * 5;
    h0 = c % 0x4000000; h1 = out[1] + Math.floor(c / 0x4000000); h2 = out[2]; h3 = out[3]; h4 = out[4];
  }
  let n = (BigInt(h0) + (BigInt(h1) << 26n) + (BigInt(h2) << 52n) + (BigInt(h3) << 78n) + (BigInt(h4) << 104n)) % P;
  n = (n + le(s16)) & ((1n << 128n) - 1n);
  const tag = new Uint8Array(16);
  for (let i = 0; i < 16; i++) { tag[i] = Number(n & 255n); n >>= 8n; }
  return tag;
}

export class RepoKey {
  private constructor(private enc: Buffer, private k: Buffer, private r: Buffer) {}

  /** The repository's key, from its key file and the password. */
  static open(keyFile: Uint8Array, password: string): RepoKey {
    const f = JSON.parse(Buffer.from(keyFile).toString("utf8")) as { kdf: string; N: number; r: number; p: number; salt: string; data: string };
    if (f.kdf !== "scrypt" || !(f.N <= 1 << 20) || !(f.r <= 16) || !(f.p <= 4)) throw new Error("a key file of another kind");
    const user = scryptSync(password, Buffer.from(f.salt, "base64"), 64, { N: f.N, r: f.r, p: f.p, maxmem: 256 * f.N * f.r });
    const m = JSON.parse(new RepoKey(user.subarray(0, 32), user.subarray(32, 48), user.subarray(48)).unseal(Buffer.from(f.data, "base64")).toString("utf8")) as { encrypt: string; mac: { k: string; r: string } };
    const [e, k, r] = [m.encrypt, m.mac.k, m.mac.r].map((s) => Buffer.from(s, "base64"));
    if (e.length !== 32 || k.length !== 16 || r.length !== 16) throw new Error("a key file of another kind");
    return new RepoKey(e, k, r);
  }
  private tag(nonce: Uint8Array, sealed: Uint8Array) {
    const aes = createCipheriv("aes-128-ecb", this.k, null).setAutoPadding(false);
    return poly1305(sealed, this.r, Buffer.concat([aes.update(nonce), aes.final()]));
  }
  seal(plain: Uint8Array): Uint8Array {
    const nonce = randomBytes(16), c = createCipheriv("aes-256-ctr", this.enc, nonce), sealed = Buffer.concat([c.update(plain), c.final()]);
    return Buffer.concat([nonce, sealed, this.tag(nonce, sealed)]);
  }
  unseal(box: Uint8Array): Buffer {
    if (box.length < 32) throw new Error("not a sealed file");
    const nonce = box.subarray(0, 16), sealed = box.subarray(16, -16);
    if (!timingSafeEqual(this.tag(nonce, sealed), box.subarray(-16))) throw new Error("a sealed file that was changed, or has another key");
    const d = createDecipheriv("aes-256-ctr", this.enc, nonce);
    return Buffer.concat([d.update(sealed), d.final()]);
  }
}

type Pack = { id: string; blobs: unknown[] };
/** The packs of these index files, written as few index files (at most `max` bytes of JSON each, a pack never split):
 *  each file's bytes and its id. */
export function mergeIndexes(key: RepoKey, files: Uint8Array[], max = 8 << 20): { id: string; bytes: Uint8Array }[] {
  const packs = new Map<string, string>();
  for (const f of files) {
    const plain = key.unseal(f);
    const text = plain[0] === 2 ? zstdDecompressSync(plain.subarray(1)) : plain;
    for (const p of (JSON.parse(text.toString("utf8")) as { packs: Pack[] }).packs) packs.set(p.id, JSON.stringify(p));
  }
  const out: { id: string; bytes: Uint8Array }[] = [];
  let part: string[] = [], size = 0;
  const flush = () => { if (!part.length) return; const bytes = key.seal(Buffer.from(`{"packs":[${part.join(",")}]}`)); out.push({ id: createHash("sha256").update(bytes).digest("hex"), bytes }); part = []; size = 0; };
  for (const p of packs.values()) { if (size + p.length > max) flush(); part.push(p); size += p.length + 1; }
  flush();
  return out;
}
