// dnrm2 as NumPy's OpenBLAS computes it, used by the eigenvalue code of geev.ts and numpy_linalg.ts.

// Positive numbers m 2^e of 64 bits, the x87 registers' format; p 2^e rounded to it, to nearest even
type Ext = [bigint, number] | null;
function ext(p: bigint, e: number): Ext {
  const s = p.toString(2).length - 64;
  if (s <= 0) return [p << BigInt(-s), e + s];
  const m = roundShift(p, s);
  return m >> 64n ? [m >> 1n, e + s + 1] : [m, e + s];
}
// p / 2^s, to nearest even
function roundShift(p: bigint, s: number): bigint {
  const b = BigInt(s), m = p >> b, rest = p - (m << b), mid = 1n << (b - 1n);
  return rest > mid || (rest === mid && m & 1n) ? m + 1n : m;
}
function extAdd(a: Ext, b: Ext): Ext {
  if (!a) return b;
  if (!b) return a;
  if (a[1] < b[1]) [a, b] = [b, a];
  // (past 130 places the smaller is below the rounding, and a bit stands for it)
  const d = a[1] - b[1];
  return d > 130 ? ext((a[0] << 130n) + 1n, a[1] - 130) : ext((a[0] << BigInt(d)) + b[0], b[1]);
}
const bits = new DataView(new ArrayBuffer(8));
function extSquare(x: number): Ext {
  bits.setFloat64(0, x);
  const b = bits.getBigUint64(0), t = Number((b >> 52n) & 2047n), f = b & 0xfffffffffffffn, m = t ? f | (1n << 52n) : f;
  return m ? ext(m * m, 2 * (Math.max(t, 1) - 1075)) : null;
}
// The square root, rounded to 64 bits and that to a double
function extSqrt([m, e]: [bigint, number]): number {
  const s = 63 + (Math.abs(e - 63) % 2), n = m << BigInt(s);
  let q = BigInt(Math.floor(Math.sqrt(Number(n)))), last = -1n;
  while (q !== last && q !== last + 1n) {
    last = q;
    q = (q + n / q) >> 1n;
  }
  while (q * q > n) q--;
  while ((q + 1n) * (q + 1n) <= n) q++;
  const r = ext(n - q * q > q ? q + 1n : q, (e - s) / 2)!;
  const sh = Math.max(11, -1074 - r[1]);
  if (sh > 64) return 0;
  const k = r[1] + sh, h = Math.trunc(k / 2);
  return Number(roundShift(r[0], sh)) * 2 ** h * 2 ** (k - h);
}

// (Dekker: the rounding error of p = v v, exactly)
function squareError(v: number, p: number): number {
  const t = 134217729 * v, h = t - (t - v), l = v - h;
  return h * h - p + 2 * h * l + l * l;
}

// dnrm2 of x[o + i st], i < n, to the bit as NumPy's OpenBLAS computes it on x86-64, in the 80-bit registers: the
// squares and their sums rounded to 64 bits, summed in fours. A last bit here can decide which eigenvalue deflates
// first. The double-double sum is the answer where it shows how the extended result rounds, as in the Rust.
export function nrm2x87(x: Float64Array, o: number, n: number, st: number): number {
  let hi = 0, lo = 0;
  for (let i = 0, p = o; i < n; i++, p += st) {
    const v = x[p], q = v * v, s = hi + q, b = s - hi;
    lo += hi - (s - b) + (q - b) + squareError(v, q);
    hi = s;
  }
  const s = hi + lo;
  if (s > 1e-240 && s < 1e280) {
    const r = Math.sqrt(s), p = r * r;
    const d = (s - p - squareError(r, p) + (lo - (s - hi))) / (2 * r), b = r * (n * 0.125 + 5) * 2 ** -64;
    if (r + (d - b) === r + (d + b)) return r + d;
  }
  const w: Ext[] = [null, null, null, null], whole = n - (n % 8);
  for (let i = 0; i < n; i++) {
    const k = i < whole ? i % 4 : 0;
    w[k] = extAdd(w[k], extSquare(x[o + i * st]));
  }
  const a = extAdd(extAdd(extAdd(w[0], w[2]), w[1]), w[3]);
  return a ? extSqrt(a) : 0;
}
