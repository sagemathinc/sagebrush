// pocketfft's 1-D transforms, as NumPy 2.x runs them (numpy/fft/pocketfft/pocketfft_hdronly.h, NumPy 2.5.1;
// BSD 3-Clause, Copyright (C) 2010-2018 Max-Planck-Society, author Martin Reinecke: see NOTICE.md), ported
// operation by operation so that results agree with NumPy's bit for bit: the same factorizations and plan choice
// (FFTPACK passes, or Bluestein's algorithm where its cost model prefers it), the same twiddles, and every sum and
// product in the same order. Complex data is interleaved (re, im, re, im ...) in a Float64Array.
//
// Arithmetic goes through A (a + b), S (a - b) and M (a * b): in double precision they are plain IEEE operations;
// in single precision (NumPy's float32 loops) each result is rounded to float32 (exact: a double holds the float
// sum or product of two floats before that rounding); and when tracking, they also record the IEEE flags the
// operation raises (overflow, underflow, invalid), which NumPy's ufunc reports through np.errstate.
import * as CR from "./crmath";

export const FLAG_OVER = 1, FLAG_UNDER = 2, FLAG_INVALID = 4;

let SG = false; // single precision
let TR = false; // tracking the IEEE flags
let FL = 0; // the flags raised while tracking
let TINY = 2 ** -1022;
let SLOW = false; // single precision or tracking

/** The precision and flag tracking of the transforms that follow; the flags are cleared. */
export function setMode(single: boolean, track: boolean): void {
  SG = single;
  TR = track;
  FL = 0;
  TINY = single ? 2 ** -126 : 2 ** -1022;
  SLOW = single || track;
  K = single ? K32 : K64;
}
export function flags(): number {
  return FL;
}

function sumFlags(a: number, b: number, r: number): void {
  if (r !== r) {
    if (a === a && b === b) FL |= FLAG_INVALID;
  } else if ((r === Infinity || r === -Infinity) && Number.isFinite(a) && Number.isFinite(b)) FL |= FLAG_OVER;
}
// (x times 2^e in steps that stay in range: exact where the result is normal, or where it grows)
const scale = (x: number, e: number) => {
  for (; e > 600; e -= 600) x *= 2 ** 600;
  for (; e < -600; e += 600) x *= 2 ** -600;
  return x * 2 ** e;
};
function exponent(x: number): number {
  return Math.floor(Math.log2(Math.abs(x)));
}
// (a and b are finite and nonzero, r = a * b rounded, nonzero and at most the smallest normal: whether the product
// underflows, as x86 tells it: tiny, below the smallest normal once rounded to the double's precision at an unbounded
// exponent (tininess after rounding, so a product just below it that rounds up to it at that precision is not tiny),
// and inexact)
function underflowProduct(a: number, b: number, r: number): boolean {
  // scaled to [1, 2) (powers of two: exact), the product's high and low parts by Dekker's splitting
  let ea = exponent(a), eb = exponent(b);
  let as = scale(a, -ea), bs = scale(b, -eb);
  if (Math.abs(as) >= 2) (as /= 2), ea++;
  if (Math.abs(as) < 1) (as *= 2), ea--;
  if (Math.abs(bs) >= 2) (bs /= 2), eb++;
  if (Math.abs(bs) < 1) (bs *= 2), eb--;
  const hi = as * bs;
  const split = (x: number) => {
    const t = 134217729 * x;
    const h = t - (t - x);
    return [h, x - h];
  };
  const [ah, al] = split(as), [bh, bl] = split(bs);
  const lo = al * bl - (((hi - ah * bh) - al * bh) - ah * bl);
  // (hi: the product rounded at an unbounded exponent, scaled as the smallest normal is here, exactly)
  if (Math.abs(hi) >= scale(TINY, -(ea + eb))) return false;
  return lo !== 0 || scale(r, -(ea + eb)) !== hi;
}
// (single precision: p, the double product of two floats, is exact; its float rounding at an unbounded exponent, scaled
// by 2^200 into float's normal range, exactly)
function underflowSingle(p: number, r: number): boolean {
  return r !== p && Math.abs(Math.fround(p * 2 ** 200)) < 2 ** 74;
}
function productFlags(a: number, b: number, p: number, r: number): void {
  if (r !== r) {
    if (a === a && b === b) FL |= FLAG_INVALID;
    return;
  }
  if (!Number.isFinite(a) || !Number.isFinite(b)) return;
  if (r === Infinity || r === -Infinity) FL |= FLAG_OVER;
  else if (a !== 0 && b !== 0 && Math.abs(r) <= TINY) {
    // (the smallest normal itself too: a tiny product can round up to it)
    if (r === 0 || (SG ? underflowSingle(p, r) : underflowProduct(a, b, r))) FL |= FLAG_UNDER;
  }
}
// (kept small, so that the passes' many calls are inlined: the plain double operation unless SLOW)
function A(a: number, b: number): number {
  return SLOW ? slowA(a, b) : a + b;
}
function S(a: number, b: number): number {
  return SLOW ? slowS(a, b) : a - b;
}
function M(a: number, b: number): number {
  return SLOW ? slowM(a, b) : a * b;
}
function slowA(a: number, b: number): number {
  if (!TR) return Math.fround(a + b);
  let r = a + b;
  if (SG) r = Math.fround(r);
  sumFlags(a, b, r);
  return r;
}
// (a - b itself, not a + -b: a NaN b keeps its sign, as the hardware's subtraction leaves it)
function slowS(a: number, b: number): number {
  if (!TR) return Math.fround(a - b);
  let r = a - b;
  if (SG) r = Math.fround(r);
  sumFlags(a, b, r);
  return r;
}
function slowM(a: number, b: number): number {
  if (!TR) return Math.fround(a * b);
  const p = a * b;
  const r = SG ? Math.fround(p) : p;
  productFlags(a, b, p, r);
  return r;
}
const T = (x: number) => (SG ? Math.fround(x) : x);

// The constants of the hard-coded passes (pocketfft's long double literals, rounded to the transform's type:
// none of them rounds differently through long double)
interface Consts {
  s3: number; // sin(2 pi/3)
  r5: number[]; // cos(2 pi k/5), sin(2 pi k/5), k = 1, 2
  i5: number[];
  r7: number[];
  i7: number[];
  r11: number[];
  i11: number[];
  hsqt2: number;
  sqrt2: number;
}
const C64: Consts = {
  s3: 0.8660254037844386,
  r5: [0.30901699437494745, -0.8090169943749475],
  i5: [0.9510565162951535, 0.5877852522924731],
  r7: [0.6234898018587335, -0.2225209339563144, -0.9009688679024191],
  i7: [0.7818314824680298, 0.9749279121818236, 0.4338837391175581],
  r11: [0.8412535328311812, 0.41541501300188644, -0.14231483827328514, -0.6548607339452851, -0.9594929736144974],
  i11: [0.5406408174555976, 0.9096319953545183, 0.9898214418809327, 0.7557495743542583, 0.28173255684142967],
  hsqt2: 0.7071067811865476,
  sqrt2: 1.4142135623730951,
};
const f32 = (c: Consts): Consts => {
  const r: any = {};
  for (const [k, v] of Object.entries(c)) r[k] = Array.isArray(v) ? v.map(Math.fround) : Math.fround(v);
  return r;
};
const K64 = C64, K32 = f32(C64);
let K = K64;

// sincos_2pibyn: cos and sin of 2 pi k/n, from two tables of angles computed in double precision (the second's
// spaced by the first's length) and multiplied; the angle unit 2 pi/(8 n) rounded once from long double.
// (pocketfft calls the C library's cos and sin; these are correctly rounded, which glibc's are not always: a
// twiddle can differ from NumPy's in its last bit where glibc's result does)
const PI_L = 0xc90fdaa22168c235n; // pi in long double: PI_L * 2^-62
function angle(n: number): number {
  // 0.25L * pi / n: PI_L * 2^-64 / n rounded to a 64-bit significand, then to double
  const N = BigInt(n);
  let s = 0n;
  while ((PI_L << s) / N < 1n << 66n) s++;
  const q = (PI_L << s) / N, rem = (PI_L << s) % N;
  // q has 66 or more bits: round to 64 (to nearest, ties to even, with the remainder as sticky bits)
  const bits = q.toString(2).length, drop = BigInt(bits - 64);
  let m = q >> drop;
  const tail = q - (m << drop), half = 1n << (drop - 1n);
  if (tail > half || (tail === half && (rem !== 0n || (m & 1n) === 1n))) m++;
  let e = drop - 64n - s; // value = m * 2^e
  if (m === 1n << 64n) {
    m >>= 1n;
    e++;
  }
  // then to 53 bits (ties to even; the 64-bit value is exact)
  let d = m >> 11n;
  const t = m & 2047n;
  if (t > 1024n || (t === 1024n && (d & 1n) === 1n)) d++;
  return Number(d) * 2 ** Number(e + 11n);
}
function calc(x: number, n: number, ang: number): [number, number] {
  x *= 8;
  if (x < 4 * n) {
    if (x < 2 * n) {
      if (x < n) return [CR.cos(x * ang), CR.sin(x * ang)];
      return [CR.sin((2 * n - x) * ang), CR.cos((2 * n - x) * ang)];
    }
    x -= 2 * n;
    if (x < n) return [-CR.sin(x * ang), CR.cos(x * ang)];
    return [-CR.cos((2 * n - x) * ang), CR.sin((2 * n - x) * ang)];
  }
  x = 8 * n - x;
  if (x < 2 * n) {
    if (x < n) return [CR.cos(x * ang), -CR.sin(x * ang)];
    return [CR.sin((2 * n - x) * ang), -CR.cos((2 * n - x) * ang)];
  }
  x -= 2 * n;
  if (x < n) return [-CR.sin(x * ang), -CR.cos(x * ang)];
  return [-CR.cos((2 * n - x) * ang), -CR.sin((2 * n - x) * ang)];
}
class SinCos {
  n: number;
  mask: number;
  shift: number;
  v1: Float64Array;
  v2: Float64Array;
  r = 0;
  i = 0;
  constructor(n: number) {
    this.n = n;
    const ang = angle(n), nval = Math.floor((n + 2) / 2);
    let shift = 1;
    while (2 ** shift * 2 ** shift < nval) ++shift;
    this.shift = shift;
    const mask = (this.mask = 2 ** shift - 1);
    this.v1 = new Float64Array(2 * (mask + 1));
    this.v1[0] = 1;
    for (let i = 1; i <= mask; i++) [this.v1[2 * i], this.v1[2 * i + 1]] = calc(i, n, ang);
    const n2 = Math.floor((nval + mask) / (mask + 1));
    this.v2 = new Float64Array(2 * n2);
    this.v2[0] = 1;
    for (let i = 1; i < n2; i++) [this.v2[2 * i], this.v2[2 * i + 1]] = calc(i * (mask + 1), n, ang);
  }
  /** cos and sin of 2 pi idx/n, in the transform's type, to this.r and this.i */
  at(idx: number): this {
    let sign = 1;
    if (2 * idx > this.n) {
      idx = this.n - idx;
      sign = -1;
    }
    const a = 2 * (idx % (this.mask + 1)), b = 2 * Math.floor(idx / (this.mask + 1));
    const x1r = this.v1[a], x1i = this.v1[a + 1], x2r = this.v2[b], x2i = this.v2[b + 1];
    this.r = T(x1r * x2r - x1i * x2i);
    this.i = sign * T(x1r * x2i + x1i * x2r);
    return this;
  }
}

// pocketfft's planning helpers (util)
export function largestPrimeFactor(n: number): number {
  let res = 1;
  while (n % 2 === 0) {
    res = 2;
    n /= 2;
  }
  for (let x = 3; x * x <= n; x += 2) {
    while (n % x === 0) {
      res = x;
      n /= x;
    }
  }
  if (n > 1) res = n;
  return res;
}
export function costGuess(n: number): number {
  const lfp = 1.1, ni = n;
  let result = 0;
  while (n % 2 === 0) {
    result += 2;
    n /= 2;
  }
  for (let x = 3; x * x <= n; x += 2) {
    while (n % x === 0) {
      result += x <= 5 ? x : lfp * x;
      n /= x;
    }
  }
  if (n > 1) result += n <= 5 ? n : lfp * n;
  return result * ni;
}
/** the least product of 2, 3, 5, 7 and 11 at or above n */
export function goodSizeCmplx(n: number): number {
  if (n <= 12) return n;
  let bestfac = 2 * n;
  for (let f11 = 1; f11 < bestfac; f11 *= 11) {
    for (let f117 = f11; f117 < bestfac; f117 *= 7) {
      for (let f1175 = f117; f1175 < bestfac; f1175 *= 5) {
        let x = f1175;
        while (x < n) x *= 2;
        for (;;) {
          if (x < n) x *= 3;
          else if (x > n) {
            if (x < bestfac) bestfac = x;
            if (x % 2 === 1) break;
            x /= 2;
          } else return n;
        }
      }
    }
  }
  return bestfac;
}
/** Whether pocketfft transforms this length by Bluestein's algorithm (real: pocketfft_r's choice, else pocketfft_c's). */
export function usesBluestein(n: number, real: boolean): boolean {
  const tmp = n < 50 ? 0 : largestPrimeFactor(n);
  if (tmp * tmp <= n) return false;
  const comp1 = (real ? 0.5 : 1) * costGuess(n);
  const comp2 = 2 * costGuess(goodSizeCmplx(2 * n - 1)) * 1.5;
  return comp2 < comp1;
}

// ---- complex FFTPACK passes (cfftp) ----

interface CFactor {
  ip: number;
  tw: Float64Array; // (ip - 1) (ido - 1) complex twiddles
  walF: Float64Array | null; // for a pass past 11: its ip twiddles, conjugated (forward) and as they are
  walB: Float64Array | null;
}
export interface Cfftp {
  n: number;
  fact: CFactor[];
  bytes: number;
}

// res = special_mul<fwd>(v, w): v times w, or times conj(w) forward
let SR = 0, SI = 0;
function smul(vr: number, vi: number, wr: number, wi: number, fwd: boolean): void {
  if (fwd) {
    SR = A(M(vr, wr), M(vi, wi));
    SI = S(M(vi, wr), M(vr, wi));
  } else {
    SR = S(M(vr, wr), M(vi, wi));
    SI = A(M(vr, wi), M(vi, wr));
  }
}

// special_mul<fwd>(v, wa[w]) stored to d[o]
function smulTo(d: Float64Array, o: number, vr: number, vi: number, wa: Float64Array, w: number, fwd: boolean): void {
  const wr = wa[w], wi = wa[w + 1];
  if (fwd) {
    d[o] = A(M(vr, wr), M(vi, wi));
    d[o + 1] = S(M(vi, wr), M(vr, wi));
  } else {
    d[o] = S(M(vr, wr), M(vi, wi));
    d[o + 1] = A(M(vr, wi), M(vi, wr));
  }
}

function pass2(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, fwd: boolean): void {
  const CH = (a: number, b: number, c: number) => 2 * (a + ido * (b + l1 * c));
  const CC = (a: number, b: number, c: number) => 2 * (a + ido * (b + 2 * c));
  for (let k = 0; k < l1; k++) {
    let p = CC(0, 0, k), q = CC(0, 1, k);
    let o = CH(0, k, 0), u = CH(0, k, 1);
    ch[o] = A(cc[p], cc[q]);
    ch[o + 1] = A(cc[p + 1], cc[q + 1]);
    ch[u] = S(cc[p], cc[q]);
    ch[u + 1] = S(cc[p + 1], cc[q + 1]);
    for (let i = 1; i < ido; i++) {
      p = CC(i, 0, k);
      q = CC(i, 1, k);
      o = CH(i, k, 0);
      u = CH(i, k, 1);
      ch[o] = A(cc[p], cc[q]);
      ch[o + 1] = A(cc[p + 1], cc[q + 1]);
      const w = 2 * (i - 1);
      smul(S(cc[p], cc[q]), S(cc[p + 1], cc[q + 1]), wa[w], wa[w + 1], fwd);
      ch[u] = SR;
      ch[u + 1] = SI;
    }
  }
}

function pass3(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, fwd: boolean): void {
  const tw1r = -0.5, tw1i = (fwd ? -1 : 1) * K.s3;
  const CH = (a: number, b: number, c: number) => 2 * (a + ido * (b + l1 * c));
  const CC = (a: number, b: number, c: number) => 2 * (a + ido * (b + 3 * c));
  for (let k = 0; k < l1; k++) {
    for (let i = 0; i < ido; i++) {
      const p0 = CC(i, 0, k), p1 = CC(i, 1, k), p2 = CC(i, 2, k);
      const t0r = cc[p0], t0i = cc[p0 + 1];
      const t1r = A(cc[p1], cc[p2]), t1i = A(cc[p1 + 1], cc[p2 + 1]);
      const t2r = S(cc[p1], cc[p2]), t2i = S(cc[p1 + 1], cc[p2 + 1]);
      const o0 = CH(i, k, 0), o1 = CH(i, k, 1), o2 = CH(i, k, 2);
      ch[o0] = A(t0r, t1r);
      ch[o0 + 1] = A(t0i, t1i);
      const car = A(t0r, M(t1r, tw1r)), cai = A(t0i, M(t1i, tw1r));
      const cbr = M(-t2i, tw1i), cbi = M(t2r, tw1i);
      if (i === 0) {
        ch[o1] = A(car, cbr);
        ch[o1 + 1] = A(cai, cbi);
        ch[o2] = S(car, cbr);
        ch[o2 + 1] = S(cai, cbi);
      } else {
        let w = 2 * (i - 1);
        smul(A(car, cbr), A(cai, cbi), wa[w], wa[w + 1], fwd);
        ch[o1] = SR;
        ch[o1 + 1] = SI;
        w = 2 * (i - 1 + (ido - 1));
        smul(S(car, cbr), S(cai, cbi), wa[w], wa[w + 1], fwd);
        ch[o2] = SR;
        ch[o2 + 1] = SI;
      }
    }
  }
}

function pass4(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, fwd: boolean): void {
  const CH = (a: number, b: number, c: number) => 2 * (a + ido * (b + l1 * c));
  const CC = (a: number, b: number, c: number) => 2 * (a + ido * (b + 4 * c));
  for (let k = 0; k < l1; k++) {
    for (let i = 0; i < ido; i++) {
      const p0 = CC(i, 0, k), p1 = CC(i, 1, k), p2 = CC(i, 2, k), p3 = CC(i, 3, k);
      // PM(t2, t1, cc0, cc2); PM(t3, t4, cc1, cc3); ROTX90<fwd>(t4)
      const t2r = A(cc[p0], cc[p2]), t2i = A(cc[p0 + 1], cc[p2 + 1]);
      const t1r = S(cc[p0], cc[p2]), t1i = S(cc[p0 + 1], cc[p2 + 1]);
      const t3r = A(cc[p1], cc[p3]), t3i = A(cc[p1 + 1], cc[p3 + 1]);
      const ur = S(cc[p1], cc[p3]), ui = S(cc[p1 + 1], cc[p3 + 1]);
      const t4r = fwd ? ui : -ui, t4i = fwd ? -ur : ur;
      const o0 = CH(i, k, 0), o1 = CH(i, k, 1), o2 = CH(i, k, 2), o3 = CH(i, k, 3);
      if (i === 0) {
        ch[o0] = A(t2r, t3r);
        ch[o0 + 1] = A(t2i, t3i);
        ch[o2] = S(t2r, t3r);
        ch[o2 + 1] = S(t2i, t3i);
        ch[o1] = A(t1r, t4r);
        ch[o1 + 1] = A(t1i, t4i);
        ch[o3] = S(t1r, t4r);
        ch[o3 + 1] = S(t1i, t4i);
      } else {
        ch[o0] = A(t2r, t3r);
        ch[o0 + 1] = A(t2i, t3i);
        let w = 2 * (i - 1);
        smul(A(t1r, t4r), A(t1i, t4i), wa[w], wa[w + 1], fwd);
        ch[o1] = SR;
        ch[o1 + 1] = SI;
        w += 2 * (ido - 1);
        smul(S(t2r, t3r), S(t2i, t3i), wa[w], wa[w + 1], fwd);
        ch[o2] = SR;
        ch[o2 + 1] = SI;
        w += 2 * (ido - 1);
        smul(S(t1r, t4r), S(t1i, t4i), wa[w], wa[w + 1], fwd);
        ch[o3] = SR;
        ch[o3 + 1] = SI;
      }
    }
  }
}

function pass5(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, fwd: boolean): void {
  const sg = fwd ? -1 : 1;
  const tw1r = K.r5[0], tw1i = sg * K.i5[0], tw2r = K.r5[1], tw2i = sg * K.i5[1];
  const CH = (a: number, b: number, c: number) => 2 * (a + ido * (b + l1 * c));
  const CC = (a: number, b: number, c: number) => 2 * (a + ido * (b + 5 * c));
  for (let k = 0; k < l1; k++) {
    for (let i = 0; i < ido; i++) {
      const p0 = CC(i, 0, k), p1 = CC(i, 1, k), p2 = CC(i, 2, k), p3 = CC(i, 3, k), p4 = CC(i, 4, k);
      const t0r = cc[p0], t0i = cc[p0 + 1];
      const t1r = A(cc[p1], cc[p4]), t1i = A(cc[p1 + 1], cc[p4 + 1]);
      const t4r = S(cc[p1], cc[p4]), t4i = S(cc[p1 + 1], cc[p4 + 1]);
      const t2r = A(cc[p2], cc[p3]), t2i = A(cc[p2 + 1], cc[p3 + 1]);
      const t3r = S(cc[p2], cc[p3]), t3i = S(cc[p2 + 1], cc[p3 + 1]);
      const o0 = CH(i, k, 0);
      ch[o0] = A(A(t0r, t1r), t2r);
      ch[o0 + 1] = A(A(t0i, t1i), t2i);
      for (let s = 0; s < 2; s++) {
        // PARTSTEP5(1, 4, tw1r, tw2r, +tw1i, +tw2i) and (2, 3, tw2r, tw1r, +tw2i, -tw1i)
        const u1 = s === 0 ? 1 : 2, u2 = s === 0 ? 4 : 3;
        const twar = s === 0 ? tw1r : tw2r, twbr = s === 0 ? tw2r : tw1r;
        const twai = s === 0 ? tw1i : tw2i, twbi = s === 0 ? tw2i : tw1i;
        const car = A(A(t0r, M(twar, t1r)), M(twbr, t2r));
        const cai = A(A(t0i, M(twar, t1i)), M(twbr, t2i));
        let cbi: number, cbr: number;
        if (s === 0) {
          cbi = A(M(twai, t4r), M(twbi, t3r));
          cbr = -A(M(twai, t4i), M(twbi, t3i));
        } else {
          cbi = S(M(twai, t4r), M(twbi, t3r));
          cbr = -S(M(twai, t4i), M(twbi, t3i));
        }
        const a = CH(i, k, u1), b = CH(i, k, u2);
        if (i === 0) {
          ch[a] = A(car, cbr);
          ch[a + 1] = A(cai, cbi);
          ch[b] = S(car, cbr);
          ch[b + 1] = S(cai, cbi);
        } else {
          let w = 2 * (i - 1 + (u1 - 1) * (ido - 1));
          smul(A(car, cbr), A(cai, cbi), wa[w], wa[w + 1], fwd);
          ch[a] = SR;
          ch[a + 1] = SI;
          w = 2 * (i - 1 + (u2 - 1) * (ido - 1));
          smul(S(car, cbr), S(cai, cbi), wa[w], wa[w + 1], fwd);
          ch[b] = SR;
          ch[b + 1] = SI;
        }
      }
    }
  }
}

// pass7 and pass11: the sums and differences s_j, d_j of inputs j and ip - j; output u (and ip - u) from
// ca = c0 + x_1 s_1 + ... and cb = i (y_1 d_1 +- ...), x and y the cosines and sines of 2 pi u j/ip, accumulated in
// pocketfft's order, its signs of y from j u mod ip.
const oddScratch = new Float64Array(4 * 6);
function passOdd(ip: number, ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, fwd: boolean): void {
  const h = (ip - 1) / 2, sg = fwd ? -1 : 1;
  const cr = ip === 7 ? K.r7 : K.r11, ci = ip === 7 ? K.i7 : K.i11;
  const CH = (a: number, b: number, c: number) => 2 * (a + ido * (b + l1 * c));
  const CC = (a: number, b: number, c: number) => 2 * (a + ido * (b + ip * c));
  const sd = oddScratch; // s_j (re, im), d_j (re, im) at 4 (j - 1)
  for (let k = 0; k < l1; k++) {
    for (let i = 0; i < ido; i++) {
      const p0 = CC(i, 0, k);
      const c0r = cc[p0], c0i = cc[p0 + 1];
      for (let j = 1; j <= h; j++) {
        const pa = CC(i, j, k), pb = CC(i, ip - j, k);
        sd[4 * j - 4] = A(cc[pa], cc[pb]);
        sd[4 * j - 3] = A(cc[pa + 1], cc[pb + 1]);
        sd[4 * j - 2] = S(cc[pa], cc[pb]);
        sd[4 * j - 1] = S(cc[pa + 1], cc[pb + 1]);
      }
      let r0 = c0r, i0 = c0i;
      for (let j = 1; j <= h; j++) {
        r0 = A(r0, sd[4 * j - 4]);
        i0 = A(i0, sd[4 * j - 3]);
      }
      const o0 = CH(i, k, 0);
      ch[o0] = r0;
      ch[o0 + 1] = i0;
      for (let u = 1; u <= h; u++) {
        let car = c0r, cai = c0i, yr = 0, yi = 0;
        for (let j = 1; j <= h; j++) {
          const m = (u * j) % ip, idx = m <= h ? m : ip - m;
          const x = cr[idx - 1], y = sg * ci[idx - 1];
          car = A(car, M(sd[4 * j - 4], x));
          cai = A(cai, M(sd[4 * j - 3], x));
          const pr = M(y, sd[4 * j - 2]), pi = M(y, sd[4 * j - 1]);
          if (j === 1) {
            yr = pr;
            yi = pi;
          } else if (m <= h) {
            yr = A(yr, pr);
            yi = A(yi, pi);
          } else {
            yr = S(yr, pr);
            yi = S(yi, pi);
          }
        }
        const cbi = yr, cbr = -yi;
        const a = CH(i, k, u), b = CH(i, k, ip - u);
        const dar = A(car, cbr), dai = A(cai, cbi), dbr = S(car, cbr), dbi = S(cai, cbi);
        if (i === 0) {
          ch[a] = dar;
          ch[a + 1] = dai;
          ch[b] = dbr;
          ch[b + 1] = dbi;
        } else {
          let w = 2 * (i - 1 + (u - 1) * (ido - 1));
          smul(dar, dai, wa[w], wa[w + 1], fwd);
          ch[a] = SR;
          ch[a + 1] = SI;
          w = 2 * (i - 1 + (ip - u - 1) * (ido - 1));
          smul(dbr, dbi, wa[w], wa[w + 1], fwd);
          ch[b] = SR;
          ch[b + 1] = SI;
        }
      }
    }
  }
}

function pass8(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, fwd: boolean): void {
  const hsqt2 = K.hsqt2;
  const cs = 2 * ido, hs = 2 * ido * l1; // the strides of CC's second index and CH's third, in float64s
  for (let k = 0; k < l1; k++) {
    for (let i = 0; i < ido; i++) {
      const p = 2 * (i + ido * 8 * k), o = 2 * (i + ido * k);
      // PM(a1, a5, CC1, CC5); PM(a3, a7, CC3, CC7)
      let a1r = A(cc[p + cs], cc[p + 5 * cs]), a1i = A(cc[p + cs + 1], cc[p + 5 * cs + 1]);
      let a5r = S(cc[p + cs], cc[p + 5 * cs]), a5i = S(cc[p + cs + 1], cc[p + 5 * cs + 1]);
      let a3r = A(cc[p + 3 * cs], cc[p + 7 * cs]), a3i = A(cc[p + 3 * cs + 1], cc[p + 7 * cs + 1]);
      let a7r = S(cc[p + 3 * cs], cc[p + 7 * cs]), a7i = S(cc[p + 3 * cs + 1], cc[p + 7 * cs + 1]);
      let t: number;
      // ROTX90<fwd>(a7)
      t = fwd ? -a7r : a7r;
      a7r = fwd ? a7i : -a7i;
      a7i = t;
      // PMINPLACE(a1, a3)
      t = a1r;
      a1r = A(a1r, a3r);
      a3r = S(t, a3r);
      t = a1i;
      a1i = A(a1i, a3i);
      a3i = S(t, a3i);
      // ROTX90<fwd>(a3)
      t = fwd ? -a3r : a3r;
      a3r = fwd ? a3i : -a3i;
      a3i = t;
      // PMINPLACE(a5, a7)
      t = a5r;
      a5r = A(a5r, a7r);
      a7r = S(t, a7r);
      t = a5i;
      a5i = A(a5i, a7i);
      a7i = S(t, a7i);
      // ROTX45<fwd>(a5)
      t = a5r;
      if (fwd) {
        a5r = M(hsqt2, A(a5r, a5i));
        a5i = M(hsqt2, S(a5i, t));
      } else {
        a5r = M(hsqt2, S(a5r, a5i));
        a5i = M(hsqt2, A(a5i, t));
      }
      // ROTX135<fwd>(a7)
      t = a7r;
      if (fwd) {
        a7r = M(hsqt2, S(a7i, a7r));
        a7i = M(hsqt2, S(-t, a7i));
      } else {
        a7r = M(hsqt2, S(-a7r, a7i));
        a7i = M(hsqt2, S(t, a7i));
      }
      // PM(a0, a4, CC0, CC4); PM(a2, a6, CC2, CC6)
      let a0r = A(cc[p], cc[p + 4 * cs]), a0i = A(cc[p + 1], cc[p + 4 * cs + 1]);
      let a4r = S(cc[p], cc[p + 4 * cs]), a4i = S(cc[p + 1], cc[p + 4 * cs + 1]);
      let a2r = A(cc[p + 2 * cs], cc[p + 6 * cs]), a2i = A(cc[p + 2 * cs + 1], cc[p + 6 * cs + 1]);
      let a6r = S(cc[p + 2 * cs], cc[p + 6 * cs]), a6i = S(cc[p + 2 * cs + 1], cc[p + 6 * cs + 1]);
      if (i === 0) {
        // PM(CH0, CH4, a0 + a2, a1); PM(CH2, CH6, a0 - a2, a3)
        let xr = A(a0r, a2r), xi = A(a0i, a2i);
        ch[o] = A(xr, a1r);
        ch[o + 1] = A(xi, a1i);
        ch[o + 4 * hs] = S(xr, a1r);
        ch[o + 4 * hs + 1] = S(xi, a1i);
        xr = S(a0r, a2r);
        xi = S(a0i, a2i);
        ch[o + 2 * hs] = A(xr, a3r);
        ch[o + 2 * hs + 1] = A(xi, a3i);
        ch[o + 6 * hs] = S(xr, a3r);
        ch[o + 6 * hs + 1] = S(xi, a3i);
        // ROTX90<fwd>(a6); PM(CH1, CH5, a4 + a6, a5); PM(CH3, CH7, a4 - a6, a7)
        t = fwd ? -a6r : a6r;
        a6r = fwd ? a6i : -a6i;
        a6i = t;
        xr = A(a4r, a6r);
        xi = A(a4i, a6i);
        ch[o + hs] = A(xr, a5r);
        ch[o + hs + 1] = A(xi, a5i);
        ch[o + 5 * hs] = S(xr, a5r);
        ch[o + 5 * hs + 1] = S(xi, a5i);
        xr = S(a4r, a6r);
        xi = S(a4i, a6i);
        ch[o + 3 * hs] = A(xr, a7r);
        ch[o + 3 * hs + 1] = A(xi, a7i);
        ch[o + 7 * hs] = S(xr, a7r);
        ch[o + 7 * hs + 1] = S(xi, a7i);
      } else {
        const w = 2 * (i - 1), ws = 2 * (ido - 1); // WA(x, i) at w + x ws
        // PMINPLACE(a0, a2)
        t = a0r;
        a0r = A(a0r, a2r);
        a2r = S(t, a2r);
        t = a0i;
        a0i = A(a0i, a2i);
        a2i = S(t, a2i);
        ch[o] = A(a0r, a1r);
        ch[o + 1] = A(a0i, a1i);
        smulTo(ch, o + 4 * hs, S(a0r, a1r), S(a0i, a1i), wa, w + 3 * ws, fwd);
        smulTo(ch, o + 2 * hs, A(a2r, a3r), A(a2i, a3i), wa, w + ws, fwd);
        smulTo(ch, o + 6 * hs, S(a2r, a3r), S(a2i, a3i), wa, w + 5 * ws, fwd);
        // ROTX90<fwd>(a6); PMINPLACE(a4, a6)
        t = fwd ? -a6r : a6r;
        a6r = fwd ? a6i : -a6i;
        a6i = t;
        t = a4r;
        a4r = A(a4r, a6r);
        a6r = S(t, a6r);
        t = a4i;
        a4i = A(a4i, a6i);
        a6i = S(t, a6i);
        smulTo(ch, o + hs, A(a4r, a5r), A(a4i, a5i), wa, w, fwd);
        smulTo(ch, o + 5 * hs, S(a4r, a5r), S(a4i, a5i), wa, w + 4 * ws, fwd);
        smulTo(ch, o + 3 * hs, A(a6r, a7r), A(a6i, a7i), wa, w + 2 * ws, fwd);
        smulTo(ch, o + 7 * hs, S(a6r, a7r), S(a6i, a7i), wa, w + 6 * ws, fwd);
      }
    }
  }
}

// passg: a prime factor past 11; the result is left in cc
// (wal: the factor's twiddles csarr, conjugated forward: made with the plan)
function passg(ido: number, ip: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, wal: Float64Array, fwd: boolean): void {
  const cdim = ip, ipph = (ip + 1) / 2, idl1 = ido * l1;
  const CH = (a: number, b: number, c: number) => 2 * (a + ido * (b + l1 * c));
  const CC = (a: number, b: number, c: number) => 2 * (a + ido * (b + cdim * c));
  const CX = (a: number, b: number, c: number) => 2 * (a + ido * (b + l1 * c));
  const X2 = (a: number, b: number) => 2 * (a + idl1 * b);
  for (let k = 0; k < l1; k++) {
    for (let i = 0; i < ido; i++) {
      const o = CH(i, k, 0), p = CC(i, 0, k);
      ch[o] = cc[p];
      ch[o + 1] = cc[p + 1];
    }
  }
  for (let j = 1, jc = ip - 1; j < ipph; j++, jc--) {
    for (let k = 0; k < l1; k++) {
      for (let i = 0; i < ido; i++) {
        const a = CH(i, k, j), b = CH(i, k, jc), p = CC(i, j, k), q = CC(i, jc, k);
        ch[a] = A(cc[p], cc[q]);
        ch[a + 1] = A(cc[p + 1], cc[q + 1]);
        ch[b] = S(cc[p], cc[q]);
        ch[b + 1] = S(cc[p + 1], cc[q + 1]);
      }
    }
  }
  for (let k = 0; k < l1; k++) {
    for (let i = 0; i < ido; i++) {
      let o = CH(i, k, 0);
      let tr = ch[o], ti = ch[o + 1];
      for (let j = 1; j < ipph; j++) {
        o = CH(i, k, j);
        tr = A(tr, ch[o]);
        ti = A(ti, ch[o + 1]);
      }
      const x = CX(i, k, 0);
      cc[x] = tr;
      cc[x + 1] = ti;
    }
  }
  for (let l = 1, lc = ip - 1; l < ipph; l++, lc--) {
    const wlr = wal[2 * l], wli = wal[2 * l + 1], w2r = wal[4 * l], w2i = wal[4 * l + 1];
    for (let ik = 0; ik < idl1; ik++) {
      const h0 = X2(ik, 0), h1 = X2(ik, 1), h2 = X2(ik, 2), hm1 = X2(ik, ip - 1), hm2 = X2(ik, ip - 2);
      const xl = X2(ik, l), xc = X2(ik, lc);
      cc[xl] = A(A(ch[h0], M(wlr, ch[h1])), M(w2r, ch[h2]));
      cc[xl + 1] = A(A(ch[h0 + 1], M(wlr, ch[h1 + 1])), M(w2r, ch[h2 + 1]));
      cc[xc] = S(M(-wli, ch[hm1 + 1]), M(w2i, ch[hm2 + 1]));
      cc[xc + 1] = A(M(wli, ch[hm1]), M(w2i, ch[hm2]));
    }
    let iwal = 2 * l;
    let j = 3, jc = ip - 3;
    for (; j < ipph - 1; j += 2, jc -= 2) {
      iwal += l;
      if (iwal > ip) iwal -= ip;
      const xr = wal[2 * iwal], xi = wal[2 * iwal + 1];
      iwal += l;
      if (iwal > ip) iwal -= ip;
      const x2r = wal[2 * iwal], x2i = wal[2 * iwal + 1];
      for (let ik = 0; ik < idl1; ik++) {
        const hj = X2(ik, j), hj1 = X2(ik, j + 1), hc = X2(ik, jc), hc1 = X2(ik, jc - 1);
        const xl = X2(ik, l), xc = X2(ik, lc);
        cc[xl] = A(cc[xl], A(M(ch[hj], xr), M(ch[hj1], x2r)));
        cc[xl + 1] = A(cc[xl + 1], A(M(ch[hj + 1], xr), M(ch[hj1 + 1], x2r)));
        cc[xc] = S(cc[xc], A(M(ch[hc + 1], xi), M(ch[hc1 + 1], x2i)));
        cc[xc + 1] = A(cc[xc + 1], A(M(ch[hc], xi), M(ch[hc1], x2i)));
      }
    }
    for (; j < ipph; j++, jc--) {
      iwal += l;
      if (iwal > ip) iwal -= ip;
      const xr = wal[2 * iwal], xi = wal[2 * iwal + 1];
      for (let ik = 0; ik < idl1; ik++) {
        const hj = X2(ik, j), hc = X2(ik, jc);
        const xl = X2(ik, l), xc = X2(ik, lc);
        cc[xl] = A(cc[xl], M(ch[hj], xr));
        cc[xl + 1] = A(cc[xl + 1], M(ch[hj + 1], xr));
        cc[xc] = S(cc[xc], M(ch[hc + 1], xi));
        cc[xc + 1] = A(cc[xc + 1], M(ch[hc], xi));
      }
    }
  }
  // shuffling and twiddling
  if (ido === 1) {
    for (let j = 1, jc = ip - 1; j < ipph; j++, jc--) {
      for (let ik = 0; ik < idl1; ik++) {
        const a = X2(ik, j), b = X2(ik, jc);
        const t1r = cc[a], t1i = cc[a + 1], t2r = cc[b], t2i = cc[b + 1];
        cc[a] = A(t1r, t2r);
        cc[a + 1] = A(t1i, t2i);
        cc[b] = S(t1r, t2r);
        cc[b + 1] = S(t1i, t2i);
      }
    }
  } else {
    for (let j = 1, jc = ip - 1; j < ipph; j++, jc--) {
      for (let k = 0; k < l1; k++) {
        let a = CX(0, k, j), b = CX(0, k, jc);
        const t1r = cc[a], t1i = cc[a + 1], t2r = cc[b], t2i = cc[b + 1];
        cc[a] = A(t1r, t2r);
        cc[a + 1] = A(t1i, t2i);
        cc[b] = S(t1r, t2r);
        cc[b + 1] = S(t1i, t2i);
        for (let i = 1; i < ido; i++) {
          a = CX(i, k, j);
          b = CX(i, k, jc);
          const x1r = A(cc[a], cc[b]), x1i = A(cc[a + 1], cc[b + 1]);
          const x2r = S(cc[a], cc[b]), x2i = S(cc[a + 1], cc[b + 1]);
          let w = 2 * ((j - 1) * (ido - 1) + i - 1);
          smul(x1r, x1i, wa[w], wa[w + 1], fwd);
          cc[a] = SR;
          cc[a + 1] = SI;
          w = 2 * ((jc - 1) * (ido - 1) + i - 1);
          smul(x2r, x2i, wa[w], wa[w + 1], fwd);
          cc[b] = SR;
          cc[b + 1] = SI;
        }
      }
    }
  }
}

export function makeCfftp(n: number): Cfftp {
  const fact = factors(n, false);
  const tw = new SinCos(n);
  const out: CFactor[] = [];
  let l1 = 1, bytes = tw.v1.byteLength + tw.v2.byteLength;
  for (const ip of fact) {
    const ido = n / (l1 * ip);
    const t = new Float64Array(2 * (ip - 1) * (ido - 1));
    for (let j = 1; j < ip; j++) {
      for (let i = 1; i < ido; i++) {
        tw.at(j * l1 * i);
        const x = 2 * ((j - 1) * (ido - 1) + i - 1);
        t[x] = tw.r;
        t[x + 1] = tw.i;
      }
    }
    let wf: Float64Array | null = null, wb: Float64Array | null = null;
    if (ip > 11) {
      wf = new Float64Array(2 * ip);
      wb = new Float64Array(2 * ip);
      wf[0] = wb[0] = 1;
      for (let j = 1; j < ip; j++) {
        tw.at(j * l1 * ido);
        wf[2 * j] = wb[2 * j] = tw.r;
        wf[2 * j + 1] = -tw.i;
        wb[2 * j + 1] = tw.i;
      }
    }
    out.push({ ip, tw: t, walF: wf, walB: wb });
    bytes += t.byteLength + (wf ? 2 * wf.byteLength : 0);
    l1 *= ip;
  }
  return { n, fact: out, bytes };
}

/** c (n complex, interleaved) transformed in place, times fct; ch is scratch of 2 n. */
export function execCfftp(p: Cfftp, c: Float64Array, ch: Float64Array, fct: number, fwd: boolean): void {
  const n = p.n;
  if (n === 1) {
    c[0] = M(c[0], fct);
    c[1] = M(c[1], fct);
    return;
  }
  let l1 = 1;
  let p1 = c, p2 = ch;
  for (const f of p.fact) {
    const ip = f.ip, l2 = ip * l1, ido = n / l2;
    if (ip === 4) pass4(ido, l1, p1, p2, f.tw, fwd);
    else if (ip === 8) pass8(ido, l1, p1, p2, f.tw, fwd);
    else if (ip === 2) pass2(ido, l1, p1, p2, f.tw, fwd);
    else if (ip === 3) pass3(ido, l1, p1, p2, f.tw, fwd);
    else if (ip === 5) pass5(ido, l1, p1, p2, f.tw, fwd);
    else if (ip === 7 || ip === 11) passOdd(ip, ido, l1, p1, p2, f.tw, fwd);
    else {
      passg(ido, ip, l1, p1, p2, f.tw, fwd ? f.walF! : f.walB!, fwd);
      [p1, p2] = [p2, p1];
    }
    [p1, p2] = [p2, p1];
    l1 = l2;
  }
  if (p1 !== c) {
    if (fct !== 1) for (let i = 0; i < 2 * n; i++) c[i] = M(p1[i], fct);
    else c.set(p1.subarray(0, 2 * n));
  } else if (fct !== 1) for (let i = 0; i < 2 * n; i++) c[i] = M(c[i], fct);
}

// ---- real FFTPACK passes (rfftp) ----

interface RFactor {
  ip: number;
  tw: Float64Array | null;
  tws: Float64Array | null;
}
export interface Rfftp {
  n: number;
  fact: RFactor[];
  bytes: number;
}

// MULPM(a, b, c, d, e, f): a = c e + d f, b = c f - d e
let MA = 0, MB = 0;
function mulpm(c: number, d: number, e: number, f: number): void {
  MA = A(M(c, e), M(d, f));
  MB = S(M(c, f), M(d, e));
}

function radf2(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array | null): void {
  const CC = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  const CH = (a: number, b: number, c: number) => a + ido * (b + 2 * c);
  for (let k = 0; k < l1; k++) {
    const x = cc[CC(0, k, 0)], y = cc[CC(0, k, 1)];
    ch[CH(0, 0, k)] = A(x, y);
    ch[CH(ido - 1, 1, k)] = S(x, y);
  }
  if ((ido & 1) === 0) {
    for (let k = 0; k < l1; k++) {
      ch[CH(0, 1, k)] = -cc[CC(ido - 1, k, 1)];
      ch[CH(ido - 1, 0, k)] = cc[CC(ido - 1, k, 0)];
    }
  }
  if (ido <= 2) return;
  for (let k = 0; k < l1; k++) {
    for (let i = 2; i < ido; i += 2) {
      const ic = ido - i;
      mulpm(wa![i - 2], wa![i - 1], cc[CC(i - 1, k, 1)], cc[CC(i, k, 1)]);
      const tr2 = MA, ti2 = MB;
      const a = cc[CC(i - 1, k, 0)], b = cc[CC(i, k, 0)];
      ch[CH(i - 1, 0, k)] = A(a, tr2);
      ch[CH(ic - 1, 1, k)] = S(a, tr2);
      ch[CH(i, 0, k)] = A(ti2, b);
      ch[CH(ic, 1, k)] = S(ti2, b);
    }
  }
}

function radf3(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array | null): void {
  const taur = -0.5, taui = K.s3;
  const CC = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  const CH = (a: number, b: number, c: number) => a + ido * (b + 3 * c);
  const WA = (x: number, i: number) => wa![i + x * (ido - 1)];
  for (let k = 0; k < l1; k++) {
    const c0 = cc[CC(0, k, 0)], c1 = cc[CC(0, k, 1)], c2 = cc[CC(0, k, 2)];
    const cr2 = A(c1, c2);
    ch[CH(0, 0, k)] = A(c0, cr2);
    ch[CH(0, 2, k)] = M(taui, S(c2, c1));
    ch[CH(ido - 1, 1, k)] = A(c0, M(taur, cr2));
  }
  if (ido === 1) return;
  for (let k = 0; k < l1; k++) {
    for (let i = 2; i < ido; i += 2) {
      const ic = ido - i;
      mulpm(WA(0, i - 2), WA(0, i - 1), cc[CC(i - 1, k, 1)], cc[CC(i, k, 1)]);
      let dr2 = MA, di2 = MB;
      mulpm(WA(1, i - 2), WA(1, i - 1), cc[CC(i - 1, k, 2)], cc[CC(i, k, 2)]);
      let dr3 = MA, di3 = MB;
      // REARRANGE(dr2, di2, dr3, di3)
      const t1 = A(dr2, dr3), t2 = S(dr3, dr2), t3 = A(di2, di3), t4 = S(di2, di3);
      dr2 = t1;
      di2 = t3;
      dr3 = t4;
      di3 = t2;
      const a = cc[CC(i - 1, k, 0)], b = cc[CC(i, k, 0)];
      ch[CH(i - 1, 0, k)] = A(a, dr2);
      ch[CH(i, 0, k)] = A(b, di2);
      const tr2 = A(a, M(taur, dr2)), ti2 = A(b, M(taur, di2));
      const tr3 = M(taui, dr3), ti3 = M(taui, di3);
      ch[CH(i - 1, 2, k)] = A(tr2, tr3);
      ch[CH(ic - 1, 1, k)] = S(tr2, tr3);
      ch[CH(i, 2, k)] = A(ti3, ti2);
      ch[CH(ic, 1, k)] = S(ti3, ti2);
    }
  }
}

function radf4(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array | null): void {
  const hsqt2 = K.hsqt2;
  const CC = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  const CH = (a: number, b: number, c: number) => a + ido * (b + 4 * c);
  const WA = (x: number, i: number) => wa![i + x * (ido - 1)];
  for (let k = 0; k < l1; k++) {
    const c0 = cc[CC(0, k, 0)], c1 = cc[CC(0, k, 1)], c2 = cc[CC(0, k, 2)], c3 = cc[CC(0, k, 3)];
    const tr1 = A(c3, c1);
    ch[CH(0, 2, k)] = S(c3, c1);
    const tr2 = A(c0, c2);
    ch[CH(ido - 1, 1, k)] = S(c0, c2);
    ch[CH(0, 0, k)] = A(tr2, tr1);
    ch[CH(ido - 1, 3, k)] = S(tr2, tr1);
  }
  if ((ido & 1) === 0) {
    for (let k = 0; k < l1; k++) {
      const c0 = cc[CC(ido - 1, k, 0)], c1 = cc[CC(ido - 1, k, 1)], c2 = cc[CC(ido - 1, k, 2)], c3 = cc[CC(ido - 1, k, 3)];
      const ti1 = M(-hsqt2, A(c1, c3));
      const tr1 = M(hsqt2, S(c1, c3));
      ch[CH(ido - 1, 0, k)] = A(c0, tr1);
      ch[CH(ido - 1, 2, k)] = S(c0, tr1);
      ch[CH(0, 3, k)] = A(ti1, c2);
      ch[CH(0, 1, k)] = S(ti1, c2);
    }
  }
  if (ido <= 2) return;
  for (let k = 0; k < l1; k++) {
    for (let i = 2; i < ido; i += 2) {
      const ic = ido - i;
      mulpm(WA(0, i - 2), WA(0, i - 1), cc[CC(i - 1, k, 1)], cc[CC(i, k, 1)]);
      const cr2 = MA, ci2 = MB;
      mulpm(WA(1, i - 2), WA(1, i - 1), cc[CC(i - 1, k, 2)], cc[CC(i, k, 2)]);
      const cr3 = MA, ci3 = MB;
      mulpm(WA(2, i - 2), WA(2, i - 1), cc[CC(i - 1, k, 3)], cc[CC(i, k, 3)]);
      const cr4 = MA, ci4 = MB;
      const tr1 = A(cr4, cr2), tr4 = S(cr4, cr2);
      const ti1 = A(ci2, ci4), ti4 = S(ci2, ci4);
      const a = cc[CC(i - 1, k, 0)], b = cc[CC(i, k, 0)];
      const tr2 = A(a, cr3), tr3 = S(a, cr3);
      const ti2 = A(b, ci3), ti3 = S(b, ci3);
      ch[CH(i - 1, 0, k)] = A(tr2, tr1);
      ch[CH(ic - 1, 3, k)] = S(tr2, tr1);
      ch[CH(i, 0, k)] = A(ti1, ti2);
      ch[CH(ic, 3, k)] = S(ti1, ti2);
      ch[CH(i - 1, 2, k)] = A(tr3, ti4);
      ch[CH(ic - 1, 1, k)] = S(tr3, ti4);
      ch[CH(i, 2, k)] = A(tr4, ti3);
      ch[CH(ic, 1, k)] = S(tr4, ti3);
    }
  }
}

function radf5(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array | null): void {
  const tr11 = K.r5[0], ti11 = K.i5[0], tr12 = K.r5[1], ti12 = K.i5[1];
  const CC = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  const CH = (a: number, b: number, c: number) => a + ido * (b + 5 * c);
  const WA = (x: number, i: number) => wa![i + x * (ido - 1)];
  for (let k = 0; k < l1; k++) {
    const c0 = cc[CC(0, k, 0)], c1 = cc[CC(0, k, 1)], c2 = cc[CC(0, k, 2)], c3 = cc[CC(0, k, 3)], c4 = cc[CC(0, k, 4)];
    const cr2 = A(c4, c1), ci5 = S(c4, c1);
    const cr3 = A(c3, c2), ci4 = S(c3, c2);
    ch[CH(0, 0, k)] = A(A(c0, cr2), cr3);
    ch[CH(ido - 1, 1, k)] = A(A(c0, M(tr11, cr2)), M(tr12, cr3));
    ch[CH(0, 2, k)] = A(M(ti11, ci5), M(ti12, ci4));
    ch[CH(ido - 1, 3, k)] = A(A(c0, M(tr12, cr2)), M(tr11, cr3));
    ch[CH(0, 4, k)] = S(M(ti12, ci5), M(ti11, ci4));
  }
  if (ido === 1) return;
  for (let k = 0; k < l1; k++) {
    for (let i = 2, ic = ido - 2; i < ido; i += 2, ic -= 2) {
      mulpm(WA(0, i - 2), WA(0, i - 1), cc[CC(i - 1, k, 1)], cc[CC(i, k, 1)]);
      let dr2 = MA, di2 = MB;
      mulpm(WA(1, i - 2), WA(1, i - 1), cc[CC(i - 1, k, 2)], cc[CC(i, k, 2)]);
      let dr3 = MA, di3 = MB;
      mulpm(WA(2, i - 2), WA(2, i - 1), cc[CC(i - 1, k, 3)], cc[CC(i, k, 3)]);
      let dr4 = MA, di4 = MB;
      mulpm(WA(3, i - 2), WA(3, i - 1), cc[CC(i - 1, k, 4)], cc[CC(i, k, 4)]);
      let dr5 = MA, di5 = MB;
      // REARRANGE(dr2, di2, dr5, di5); REARRANGE(dr3, di3, dr4, di4)
      let t1 = A(dr2, dr5), t2 = S(dr5, dr2), t3 = A(di2, di5), t4 = S(di2, di5);
      dr2 = t1;
      di2 = t3;
      dr5 = t4;
      di5 = t2;
      t1 = A(dr3, dr4);
      t2 = S(dr4, dr3);
      t3 = A(di3, di4);
      t4 = S(di3, di4);
      dr3 = t1;
      di3 = t3;
      dr4 = t4;
      di4 = t2;
      const a = cc[CC(i - 1, k, 0)], b = cc[CC(i, k, 0)];
      ch[CH(i - 1, 0, k)] = A(A(a, dr2), dr3);
      ch[CH(i, 0, k)] = A(A(b, di2), di3);
      const tr2 = A(A(a, M(tr11, dr2)), M(tr12, dr3));
      const ti2 = A(A(b, M(tr11, di2)), M(tr12, di3));
      const tr3 = A(A(a, M(tr12, dr2)), M(tr11, dr3));
      const ti3 = A(A(b, M(tr12, di2)), M(tr11, di3));
      const tr5 = A(M(ti11, dr5), M(ti12, dr4));
      const ti5 = A(M(ti11, di5), M(ti12, di4));
      const tr4 = S(M(ti12, dr5), M(ti11, dr4));
      const ti4 = S(M(ti12, di5), M(ti11, di4));
      ch[CH(i - 1, 2, k)] = A(tr2, tr5);
      ch[CH(ic - 1, 1, k)] = S(tr2, tr5);
      ch[CH(i, 2, k)] = A(ti5, ti2);
      ch[CH(ic, 1, k)] = S(ti5, ti2);
      ch[CH(i - 1, 4, k)] = A(tr3, tr4);
      ch[CH(ic - 1, 3, k)] = S(tr3, tr4);
      ch[CH(i, 4, k)] = A(ti4, ti3);
      ch[CH(ic, 3, k)] = S(ti4, ti3);
    }
  }
}

// radfg: a factor past 5; the result is left in cc
function radfg(ido: number, ip: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array | null, csarr: Float64Array): void {
  const cdim = ip, ipph = (ip + 1) / 2, idl1 = ido * l1;
  const CC = (a: number, b: number, c: number) => a + ido * (b + cdim * c);
  const CH = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  const C1 = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  const C2 = (a: number, b: number) => a + idl1 * b;
  const CH2 = (a: number, b: number) => a + idl1 * b;
  if (ido > 1) {
    for (let j = 1, jc = ip - 1; j < ipph; j++, jc--) {
      const is = (j - 1) * (ido - 1), is2 = (jc - 1) * (ido - 1);
      for (let k = 0; k < l1; k++) {
        let idij = is, idij2 = is2;
        for (let i = 1; i <= ido - 2; i += 2) {
          const t1 = cc[C1(i, k, j)], t2 = cc[C1(i + 1, k, j)], t3 = cc[C1(i, k, jc)], t4 = cc[C1(i + 1, k, jc)];
          const x1 = A(M(wa![idij], t1), M(wa![idij + 1], t2));
          const x2 = S(M(wa![idij], t2), M(wa![idij + 1], t1));
          const x3 = A(M(wa![idij2], t3), M(wa![idij2 + 1], t4));
          const x4 = S(M(wa![idij2], t4), M(wa![idij2 + 1], t3));
          cc[C1(i, k, j)] = A(x3, x1);
          cc[C1(i + 1, k, jc)] = S(x3, x1);
          cc[C1(i + 1, k, j)] = A(x2, x4);
          cc[C1(i, k, jc)] = S(x2, x4);
          idij += 2;
          idij2 += 2;
        }
      }
    }
  }
  for (let j = 1, jc = ip - 1; j < ipph; j++, jc--) {
    for (let k = 0; k < l1; k++) {
      // MPINPLACE(C1(0,k,jc), C1(0,k,j))
      const a = C1(0, k, jc), b = C1(0, k, j);
      const t = cc[a];
      cc[a] = S(cc[a], cc[b]);
      cc[b] = A(t, cc[b]);
    }
  }
  for (let l = 1, lc = ip - 1; l < ipph; l++, lc--) {
    for (let ik = 0; ik < idl1; ik++) {
      ch[CH2(ik, l)] = A(A(cc[C2(ik, 0)], M(csarr[2 * l], cc[C2(ik, 1)])), M(csarr[4 * l], cc[C2(ik, 2)]));
      ch[CH2(ik, lc)] = A(M(csarr[2 * l + 1], cc[C2(ik, ip - 1)]), M(csarr[4 * l + 1], cc[C2(ik, ip - 2)]));
    }
    let iang = 2 * l;
    let j = 3, jc = ip - 3;
    for (; j < ipph - 3; j += 4, jc -= 4) {
      iang += l;
      if (iang >= ip) iang -= ip;
      const ar1 = csarr[2 * iang], ai1 = csarr[2 * iang + 1];
      iang += l;
      if (iang >= ip) iang -= ip;
      const ar2 = csarr[2 * iang], ai2 = csarr[2 * iang + 1];
      iang += l;
      if (iang >= ip) iang -= ip;
      const ar3 = csarr[2 * iang], ai3 = csarr[2 * iang + 1];
      iang += l;
      if (iang >= ip) iang -= ip;
      const ar4 = csarr[2 * iang], ai4 = csarr[2 * iang + 1];
      for (let ik = 0; ik < idl1; ik++) {
        const x = CH2(ik, l), y = CH2(ik, lc);
        ch[x] = A(ch[x], A(A(A(M(ar1, cc[C2(ik, j)]), M(ar2, cc[C2(ik, j + 1)])), M(ar3, cc[C2(ik, j + 2)])), M(ar4, cc[C2(ik, j + 3)])));
        ch[y] = A(ch[y], A(A(A(M(ai1, cc[C2(ik, jc)]), M(ai2, cc[C2(ik, jc - 1)])), M(ai3, cc[C2(ik, jc - 2)])), M(ai4, cc[C2(ik, jc - 3)])));
      }
    }
    for (; j < ipph - 1; j += 2, jc -= 2) {
      iang += l;
      if (iang >= ip) iang -= ip;
      const ar1 = csarr[2 * iang], ai1 = csarr[2 * iang + 1];
      iang += l;
      if (iang >= ip) iang -= ip;
      const ar2 = csarr[2 * iang], ai2 = csarr[2 * iang + 1];
      for (let ik = 0; ik < idl1; ik++) {
        const x = CH2(ik, l), y = CH2(ik, lc);
        ch[x] = A(ch[x], A(M(ar1, cc[C2(ik, j)]), M(ar2, cc[C2(ik, j + 1)])));
        ch[y] = A(ch[y], A(M(ai1, cc[C2(ik, jc)]), M(ai2, cc[C2(ik, jc - 1)])));
      }
    }
    for (; j < ipph; j++, jc--) {
      iang += l;
      if (iang >= ip) iang -= ip;
      const ar = csarr[2 * iang], ai = csarr[2 * iang + 1];
      for (let ik = 0; ik < idl1; ik++) {
        const x = CH2(ik, l), y = CH2(ik, lc);
        ch[x] = A(ch[x], M(ar, cc[C2(ik, j)]));
        ch[y] = A(ch[y], M(ai, cc[C2(ik, jc)]));
      }
    }
  }
  for (let ik = 0; ik < idl1; ik++) ch[CH2(ik, 0)] = cc[C2(ik, 0)];
  for (let j = 1; j < ipph; j++) for (let ik = 0; ik < idl1; ik++) ch[CH2(ik, 0)] = A(ch[CH2(ik, 0)], cc[C2(ik, j)]);
  for (let k = 0; k < l1; k++) for (let i = 0; i < ido; i++) cc[CC(i, 0, k)] = ch[CH(i, k, 0)];
  for (let j = 1, jc = ip - 1; j < ipph; j++, jc--) {
    const j2 = 2 * j - 1;
    for (let k = 0; k < l1; k++) {
      cc[CC(ido - 1, j2, k)] = ch[CH(0, k, j)];
      cc[CC(0, j2 + 1, k)] = ch[CH(0, k, jc)];
    }
  }
  if (ido === 1) return;
  for (let j = 1, jc = ip - 1; j < ipph; j++, jc--) {
    const j2 = 2 * j - 1;
    for (let k = 0; k < l1; k++) {
      for (let i = 1, ic = ido - i - 2; i <= ido - 2; i += 2, ic -= 2) {
        cc[CC(i, j2 + 1, k)] = A(ch[CH(i, k, j)], ch[CH(i, k, jc)]);
        cc[CC(ic, j2, k)] = S(ch[CH(i, k, j)], ch[CH(i, k, jc)]);
        cc[CC(i + 1, j2 + 1, k)] = A(ch[CH(i + 1, k, j)], ch[CH(i + 1, k, jc)]);
        cc[CC(ic + 1, j2, k)] = S(ch[CH(i + 1, k, jc)], ch[CH(i + 1, k, j)]);
      }
    }
  }
}

function radb2(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array | null): void {
  const CC = (a: number, b: number, c: number) => a + ido * (b + 2 * c);
  const CH = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  for (let k = 0; k < l1; k++) {
    const x = cc[CC(0, 0, k)], y = cc[CC(ido - 1, 1, k)];
    ch[CH(0, k, 0)] = A(x, y);
    ch[CH(0, k, 1)] = S(x, y);
  }
  if ((ido & 1) === 0) {
    for (let k = 0; k < l1; k++) {
      ch[CH(ido - 1, k, 0)] = M(2, cc[CC(ido - 1, 0, k)]);
      ch[CH(ido - 1, k, 1)] = M(-2, cc[CC(0, 1, k)]);
    }
  }
  if (ido <= 2) return;
  for (let k = 0; k < l1; k++) {
    for (let i = 2; i < ido; i += 2) {
      const ic = ido - i;
      const a = cc[CC(i - 1, 0, k)], b = cc[CC(ic - 1, 1, k)];
      ch[CH(i - 1, k, 0)] = A(a, b);
      const tr2 = S(a, b);
      const c = cc[CC(i, 0, k)], d = cc[CC(ic, 1, k)];
      const ti2 = A(c, d);
      ch[CH(i, k, 0)] = S(c, d);
      mulpm(wa![i - 2], wa![i - 1], ti2, tr2);
      ch[CH(i, k, 1)] = MA;
      ch[CH(i - 1, k, 1)] = MB;
    }
  }
}

function radb3(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array | null): void {
  const taur = -0.5, taui = K.s3;
  const CC = (a: number, b: number, c: number) => a + ido * (b + 3 * c);
  const CH = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  const WA = (x: number, i: number) => wa![i + x * (ido - 1)];
  for (let k = 0; k < l1; k++) {
    const tr2 = M(2, cc[CC(ido - 1, 1, k)]);
    const c0 = cc[CC(0, 0, k)];
    const cr2 = A(c0, M(taur, tr2));
    ch[CH(0, k, 0)] = A(c0, tr2);
    const ci3 = M(M(2, taui), cc[CC(0, 2, k)]);
    ch[CH(0, k, 2)] = A(cr2, ci3);
    ch[CH(0, k, 1)] = S(cr2, ci3);
  }
  if (ido === 1) return;
  for (let k = 0; k < l1; k++) {
    for (let i = 2, ic = ido - 2; i < ido; i += 2, ic -= 2) {
      const a = cc[CC(i - 1, 2, k)], b = cc[CC(ic - 1, 1, k)], c = cc[CC(i, 2, k)], d = cc[CC(ic, 1, k)];
      const tr2 = A(a, b), ti2 = S(c, d);
      const x = cc[CC(i - 1, 0, k)], y = cc[CC(i, 0, k)];
      const cr2 = A(x, M(taur, tr2)), ci2 = A(y, M(taur, ti2));
      ch[CH(i - 1, k, 0)] = A(x, tr2);
      ch[CH(i, k, 0)] = A(y, ti2);
      const cr3 = M(taui, S(a, b)), ci3 = M(taui, A(c, d));
      const dr3 = A(cr2, ci3), dr2 = S(cr2, ci3);
      const di2 = A(ci2, cr3), di3 = S(ci2, cr3);
      mulpm(WA(0, i - 2), WA(0, i - 1), di2, dr2);
      ch[CH(i, k, 1)] = MA;
      ch[CH(i - 1, k, 1)] = MB;
      mulpm(WA(1, i - 2), WA(1, i - 1), di3, dr3);
      ch[CH(i, k, 2)] = MA;
      ch[CH(i - 1, k, 2)] = MB;
    }
  }
}

function radb4(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array | null): void {
  const sqrt2 = K.sqrt2;
  const CC = (a: number, b: number, c: number) => a + ido * (b + 4 * c);
  const CH = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  const WA = (x: number, i: number) => wa![i + x * (ido - 1)];
  for (let k = 0; k < l1; k++) {
    const x = cc[CC(0, 0, k)], y = cc[CC(ido - 1, 3, k)];
    const tr2 = A(x, y), tr1 = S(x, y);
    const tr3 = M(2, cc[CC(ido - 1, 1, k)]);
    const tr4 = M(2, cc[CC(0, 2, k)]);
    ch[CH(0, k, 0)] = A(tr2, tr3);
    ch[CH(0, k, 2)] = S(tr2, tr3);
    ch[CH(0, k, 3)] = A(tr1, tr4);
    ch[CH(0, k, 1)] = S(tr1, tr4);
  }
  if ((ido & 1) === 0) {
    for (let k = 0; k < l1; k++) {
      const a = cc[CC(0, 3, k)], b = cc[CC(0, 1, k)];
      const ti1 = A(a, b), ti2 = S(a, b);
      const c = cc[CC(ido - 1, 0, k)], d = cc[CC(ido - 1, 2, k)];
      const tr2 = A(c, d), tr1 = S(c, d);
      ch[CH(ido - 1, k, 0)] = A(tr2, tr2);
      ch[CH(ido - 1, k, 1)] = M(sqrt2, S(tr1, ti1));
      ch[CH(ido - 1, k, 2)] = A(ti2, ti2);
      ch[CH(ido - 1, k, 3)] = M(-sqrt2, A(tr1, ti1));
    }
  }
  if (ido <= 2) return;
  for (let k = 0; k < l1; k++) {
    for (let i = 2; i < ido; i += 2) {
      const ic = ido - i;
      let a = cc[CC(i - 1, 0, k)], b = cc[CC(ic - 1, 3, k)];
      const tr2 = A(a, b), tr1 = S(a, b);
      a = cc[CC(i, 0, k)];
      b = cc[CC(ic, 3, k)];
      const ti1 = A(a, b), ti2 = S(a, b);
      a = cc[CC(i, 2, k)];
      b = cc[CC(ic, 1, k)];
      const tr4 = A(a, b), ti3 = S(a, b);
      a = cc[CC(i - 1, 2, k)];
      b = cc[CC(ic - 1, 1, k)];
      const tr3 = A(a, b), ti4 = S(a, b);
      ch[CH(i - 1, k, 0)] = A(tr2, tr3);
      const cr3 = S(tr2, tr3);
      ch[CH(i, k, 0)] = A(ti2, ti3);
      const ci3 = S(ti2, ti3);
      const cr4 = A(tr1, tr4), cr2 = S(tr1, tr4);
      const ci2 = A(ti1, ti4), ci4 = S(ti1, ti4);
      mulpm(WA(0, i - 2), WA(0, i - 1), ci2, cr2);
      ch[CH(i, k, 1)] = MA;
      ch[CH(i - 1, k, 1)] = MB;
      mulpm(WA(1, i - 2), WA(1, i - 1), ci3, cr3);
      ch[CH(i, k, 2)] = MA;
      ch[CH(i - 1, k, 2)] = MB;
      mulpm(WA(2, i - 2), WA(2, i - 1), ci4, cr4);
      ch[CH(i, k, 3)] = MA;
      ch[CH(i - 1, k, 3)] = MB;
    }
  }
}

function radb5(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array | null): void {
  const tr11 = K.r5[0], ti11 = K.i5[0], tr12 = K.r5[1], ti12 = K.i5[1];
  const CC = (a: number, b: number, c: number) => a + ido * (b + 5 * c);
  const CH = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  const WA = (x: number, i: number) => wa![i + x * (ido - 1)];
  for (let k = 0; k < l1; k++) {
    const ti5 = A(cc[CC(0, 2, k)], cc[CC(0, 2, k)]);
    const ti4 = A(cc[CC(0, 4, k)], cc[CC(0, 4, k)]);
    const tr2 = A(cc[CC(ido - 1, 1, k)], cc[CC(ido - 1, 1, k)]);
    const tr3 = A(cc[CC(ido - 1, 3, k)], cc[CC(ido - 1, 3, k)]);
    const c0 = cc[CC(0, 0, k)];
    ch[CH(0, k, 0)] = A(A(c0, tr2), tr3);
    const cr2 = A(A(c0, M(tr11, tr2)), M(tr12, tr3));
    const cr3 = A(A(c0, M(tr12, tr2)), M(tr11, tr3));
    mulpm(ti5, ti4, ti11, ti12);
    const ci5 = MA, ci4 = MB;
    ch[CH(0, k, 4)] = A(cr2, ci5);
    ch[CH(0, k, 1)] = S(cr2, ci5);
    ch[CH(0, k, 3)] = A(cr3, ci4);
    ch[CH(0, k, 2)] = S(cr3, ci4);
  }
  if (ido === 1) return;
  for (let k = 0; k < l1; k++) {
    for (let i = 2, ic = ido - 2; i < ido; i += 2, ic -= 2) {
      let a = cc[CC(i - 1, 2, k)], b = cc[CC(ic - 1, 1, k)];
      const tr2 = A(a, b), tr5 = S(a, b);
      a = cc[CC(i, 2, k)];
      b = cc[CC(ic, 1, k)];
      const ti5 = A(a, b), ti2 = S(a, b);
      a = cc[CC(i - 1, 4, k)];
      b = cc[CC(ic - 1, 3, k)];
      const tr3 = A(a, b), tr4 = S(a, b);
      a = cc[CC(i, 4, k)];
      b = cc[CC(ic, 3, k)];
      const ti4 = A(a, b), ti3 = S(a, b);
      const x = cc[CC(i - 1, 0, k)], y = cc[CC(i, 0, k)];
      ch[CH(i - 1, k, 0)] = A(A(x, tr2), tr3);
      ch[CH(i, k, 0)] = A(A(y, ti2), ti3);
      const cr2 = A(A(x, M(tr11, tr2)), M(tr12, tr3));
      const ci2 = A(A(y, M(tr11, ti2)), M(tr12, ti3));
      const cr3 = A(A(x, M(tr12, tr2)), M(tr11, tr3));
      const ci3 = A(A(y, M(tr12, ti2)), M(tr11, ti3));
      mulpm(tr5, tr4, ti11, ti12);
      const cr5 = MA, cr4 = MB;
      mulpm(ti5, ti4, ti11, ti12);
      const ci5 = MA, ci4 = MB;
      const dr4 = A(cr3, ci4), dr3 = S(cr3, ci4);
      const di3 = A(ci3, cr4), di4 = S(ci3, cr4);
      const dr5 = A(cr2, ci5), dr2 = S(cr2, ci5);
      const di2 = A(ci2, cr5), di5 = S(ci2, cr5);
      mulpm(WA(0, i - 2), WA(0, i - 1), di2, dr2);
      ch[CH(i, k, 1)] = MA;
      ch[CH(i - 1, k, 1)] = MB;
      mulpm(WA(1, i - 2), WA(1, i - 1), di3, dr3);
      ch[CH(i, k, 2)] = MA;
      ch[CH(i - 1, k, 2)] = MB;
      mulpm(WA(2, i - 2), WA(2, i - 1), di4, dr4);
      ch[CH(i, k, 3)] = MA;
      ch[CH(i - 1, k, 3)] = MB;
      mulpm(WA(3, i - 2), WA(3, i - 1), di5, dr5);
      ch[CH(i, k, 4)] = MA;
      ch[CH(i - 1, k, 4)] = MB;
    }
  }
}

// radbg: a factor past 5; the result is left in ch
function radbg(ido: number, ip: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array | null, csarr: Float64Array): void {
  const cdim = ip, ipph = (ip + 1) / 2, idl1 = ido * l1;
  const CC = (a: number, b: number, c: number) => a + ido * (b + cdim * c);
  const CH = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  const C1 = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  const C2 = (a: number, b: number) => a + idl1 * b;
  const CH2 = (a: number, b: number) => a + idl1 * b;
  for (let k = 0; k < l1; k++) for (let i = 0; i < ido; i++) ch[CH(i, k, 0)] = cc[CC(i, 0, k)];
  for (let j = 1, jc = ip - 1; j < ipph; j++, jc--) {
    const j2 = 2 * j - 1;
    for (let k = 0; k < l1; k++) {
      ch[CH(0, k, j)] = M(2, cc[CC(ido - 1, j2, k)]);
      ch[CH(0, k, jc)] = M(2, cc[CC(0, j2 + 1, k)]);
    }
  }
  if (ido !== 1) {
    for (let j = 1, jc = ip - 1; j < ipph; j++, jc--) {
      const j2 = 2 * j - 1;
      for (let k = 0; k < l1; k++) {
        for (let i = 1, ic = ido - i - 2; i <= ido - 2; i += 2, ic -= 2) {
          ch[CH(i, k, j)] = A(cc[CC(i, j2 + 1, k)], cc[CC(ic, j2, k)]);
          ch[CH(i, k, jc)] = S(cc[CC(i, j2 + 1, k)], cc[CC(ic, j2, k)]);
          ch[CH(i + 1, k, j)] = S(cc[CC(i + 1, j2 + 1, k)], cc[CC(ic + 1, j2, k)]);
          ch[CH(i + 1, k, jc)] = A(cc[CC(i + 1, j2 + 1, k)], cc[CC(ic + 1, j2, k)]);
        }
      }
    }
  }
  for (let l = 1, lc = ip - 1; l < ipph; l++, lc--) {
    for (let ik = 0; ik < idl1; ik++) {
      cc[C2(ik, l)] = A(A(ch[CH2(ik, 0)], M(csarr[2 * l], ch[CH2(ik, 1)])), M(csarr[4 * l], ch[CH2(ik, 2)]));
      cc[C2(ik, lc)] = A(M(csarr[2 * l + 1], ch[CH2(ik, ip - 1)]), M(csarr[4 * l + 1], ch[CH2(ik, ip - 2)]));
    }
    let iang = 2 * l;
    let j = 3, jc = ip - 3;
    for (; j < ipph - 3; j += 4, jc -= 4) {
      iang += l;
      if (iang > ip) iang -= ip;
      const ar1 = csarr[2 * iang], ai1 = csarr[2 * iang + 1];
      iang += l;
      if (iang > ip) iang -= ip;
      const ar2 = csarr[2 * iang], ai2 = csarr[2 * iang + 1];
      iang += l;
      if (iang > ip) iang -= ip;
      const ar3 = csarr[2 * iang], ai3 = csarr[2 * iang + 1];
      iang += l;
      if (iang > ip) iang -= ip;
      const ar4 = csarr[2 * iang], ai4 = csarr[2 * iang + 1];
      for (let ik = 0; ik < idl1; ik++) {
        const x = C2(ik, l), y = C2(ik, lc);
        cc[x] = A(cc[x], A(A(A(M(ar1, ch[CH2(ik, j)]), M(ar2, ch[CH2(ik, j + 1)])), M(ar3, ch[CH2(ik, j + 2)])), M(ar4, ch[CH2(ik, j + 3)])));
        cc[y] = A(cc[y], A(A(A(M(ai1, ch[CH2(ik, jc)]), M(ai2, ch[CH2(ik, jc - 1)])), M(ai3, ch[CH2(ik, jc - 2)])), M(ai4, ch[CH2(ik, jc - 3)])));
      }
    }
    for (; j < ipph - 1; j += 2, jc -= 2) {
      iang += l;
      if (iang > ip) iang -= ip;
      const ar1 = csarr[2 * iang], ai1 = csarr[2 * iang + 1];
      iang += l;
      if (iang > ip) iang -= ip;
      const ar2 = csarr[2 * iang], ai2 = csarr[2 * iang + 1];
      for (let ik = 0; ik < idl1; ik++) {
        const x = C2(ik, l), y = C2(ik, lc);
        cc[x] = A(cc[x], A(M(ar1, ch[CH2(ik, j)]), M(ar2, ch[CH2(ik, j + 1)])));
        cc[y] = A(cc[y], A(M(ai1, ch[CH2(ik, jc)]), M(ai2, ch[CH2(ik, jc - 1)])));
      }
    }
    for (; j < ipph; j++, jc--) {
      iang += l;
      if (iang > ip) iang -= ip;
      const war = csarr[2 * iang], wai = csarr[2 * iang + 1];
      for (let ik = 0; ik < idl1; ik++) {
        const x = C2(ik, l), y = C2(ik, lc);
        cc[x] = A(cc[x], M(war, ch[CH2(ik, j)]));
        cc[y] = A(cc[y], M(wai, ch[CH2(ik, jc)]));
      }
    }
  }
  for (let j = 1; j < ipph; j++) for (let ik = 0; ik < idl1; ik++) ch[CH2(ik, 0)] = A(ch[CH2(ik, 0)], ch[CH2(ik, j)]);
  for (let j = 1, jc = ip - 1; j < ipph; j++, jc--) {
    for (let k = 0; k < l1; k++) {
      const a = cc[C1(0, k, j)], b = cc[C1(0, k, jc)];
      ch[CH(0, k, jc)] = A(a, b);
      ch[CH(0, k, j)] = S(a, b);
    }
  }
  if (ido === 1) return;
  for (let j = 1, jc = ip - 1; j < ipph; j++, jc--) {
    for (let k = 0; k < l1; k++) {
      for (let i = 1; i <= ido - 2; i += 2) {
        ch[CH(i, k, j)] = S(cc[C1(i, k, j)], cc[C1(i + 1, k, jc)]);
        ch[CH(i, k, jc)] = A(cc[C1(i, k, j)], cc[C1(i + 1, k, jc)]);
        ch[CH(i + 1, k, j)] = A(cc[C1(i + 1, k, j)], cc[C1(i, k, jc)]);
        ch[CH(i + 1, k, jc)] = S(cc[C1(i + 1, k, j)], cc[C1(i, k, jc)]);
      }
    }
  }
  for (let j = 1; j < ip; j++) {
    const is = (j - 1) * (ido - 1);
    for (let k = 0; k < l1; k++) {
      let idij = is;
      for (let i = 1; i <= ido - 2; i += 2) {
        const t1 = ch[CH(i, k, j)], t2 = ch[CH(i + 1, k, j)];
        ch[CH(i, k, j)] = S(M(wa![idij], t1), M(wa![idij + 1], t2));
        ch[CH(i + 1, k, j)] = A(M(wa![idij], t2), M(wa![idij + 1], t1));
        idij += 2;
      }
    }
  }
}

export function makeRfftp(n: number): Rfftp {
  const fact = factors(n, true);
  const tw = new SinCos(n);
  const out: RFactor[] = [];
  let l1 = 1, bytes = tw.v1.byteLength + tw.v2.byteLength;
  for (let k = 0; k < fact.length; k++) {
    const ip = fact[k], ido = n / (l1 * ip);
    let t: Float64Array | null = null, s: Float64Array | null = null;
    if (k < fact.length - 1) {
      t = new Float64Array((ip - 1) * (ido - 1));
      for (let j = 1; j < ip; j++) {
        for (let i = 1; i <= (ido - 1) >> 1; i++) {
          tw.at(j * l1 * i);
          t[(j - 1) * (ido - 1) + 2 * i - 2] = tw.r;
          t[(j - 1) * (ido - 1) + 2 * i - 1] = tw.i;
        }
      }
    }
    if (ip > 5) {
      s = new Float64Array(2 * ip);
      s[0] = 1;
      s[1] = 0;
      for (let i = 2, ic = 2 * ip - 2; i <= ic; i += 2, ic -= 2) {
        tw.at((i / 2) * (n / ip));
        s[i] = tw.r;
        s[i + 1] = tw.i;
        s[ic] = tw.r;
        s[ic + 1] = -tw.i;
      }
    }
    out.push({ ip, tw: t, tws: s });
    bytes += (t ? t.byteLength : 0) + (s ? s.byteLength : 0);
    l1 *= ip;
  }
  return { n, fact: out, bytes };
}

/** c (n reals) transformed in place: forward to FFTPACK's half-complex order (r0, r1, i1, r2, i2 ...), or back. */
export function execRfftp(p: Rfftp, c: Float64Array, ch: Float64Array, fct: number, r2hc: boolean): void {
  const n = p.n;
  if (n === 1) {
    c[0] = M(c[0], fct);
    return;
  }
  const nf = p.fact.length;
  let p1 = c, p2 = ch;
  if (r2hc) {
    for (let k1 = 0, l1 = n; k1 < nf; k1++) {
      const f = p.fact[nf - k1 - 1], ip = f.ip, ido = n / l1;
      l1 /= ip;
      if (ip === 4) radf4(ido, l1, p1, p2, f.tw);
      else if (ip === 2) radf2(ido, l1, p1, p2, f.tw);
      else if (ip === 3) radf3(ido, l1, p1, p2, f.tw);
      else if (ip === 5) radf5(ido, l1, p1, p2, f.tw);
      else {
        radfg(ido, ip, l1, p1, p2, f.tw, f.tws!);
        [p1, p2] = [p2, p1];
      }
      [p1, p2] = [p2, p1];
    }
  } else {
    for (let k = 0, l1 = 1; k < nf; k++) {
      const f = p.fact[k], ip = f.ip, ido = n / (ip * l1);
      if (ip === 4) radb4(ido, l1, p1, p2, f.tw);
      else if (ip === 2) radb2(ido, l1, p1, p2, f.tw);
      else if (ip === 3) radb3(ido, l1, p1, p2, f.tw);
      else if (ip === 5) radb5(ido, l1, p1, p2, f.tw);
      else radbg(ido, ip, l1, p1, p2, f.tw, f.tws!);
      [p1, p2] = [p2, p1];
      l1 *= ip;
    }
  }
  if (p1 !== c) {
    if (fct !== 1) for (let i = 0; i < n; i++) c[i] = M(fct, p1[i]);
    else c.set(p1.subarray(0, n));
  } else if (fct !== 1) for (let i = 0; i < n; i++) c[i] = M(c[i], fct);
}

// ---- Bluestein's algorithm (fftblue) ----

export interface Blue {
  n: number;
  n2: number; // the length of its complex FFTs (their plan, cfftp(n2), is kept apart: the caller passes it)
  bk: Float64Array; // n complex
  bkf: Float64Array; // n2/2 + 1 complex
  bytes: number;
}

export function blueLength(n: number): number {
  return goodSizeCmplx(2 * n - 1);
}

/** fftblue's tables for length n, given the plan of length blueLength(n). */
export function makeBlue(n: number, plan: Cfftp): Blue {
  const n2 = plan.n;
  const bk = new Float64Array(2 * n), bkf = new Float64Array(2 * (Math.floor(n2 / 2) + 1));
  const tmp = new SinCos(2 * n);
  bk[0] = 1;
  let coeff = 0;
  for (let m = 1; m < n; m++) {
    coeff += 2 * m - 1;
    if (coeff >= 2 * n) coeff -= 2 * n;
    tmp.at(coeff);
    bk[2 * m] = tmp.r;
    bk[2 * m + 1] = tmp.i;
  }
  const tbkf = new Float64Array(2 * n2), scratch = new Float64Array(2 * n2);
  const xn2 = T(1 / T(n2));
  tbkf[0] = M(bk[0], xn2);
  tbkf[1] = M(bk[1], xn2);
  for (let m = 1; m < n; m++) {
    const r = M(bk[2 * m], xn2), i = M(bk[2 * m + 1], xn2);
    tbkf[2 * m] = tbkf[2 * (n2 - m)] = r;
    tbkf[2 * m + 1] = tbkf[2 * (n2 - m) + 1] = i;
  }
  execCfftp(plan, tbkf, scratch, 1, true);
  bkf.set(tbkf.subarray(0, bkf.length));
  return { n, n2, bk, bkf, bytes: bk.byteLength + bkf.byteLength };
}

/** The float64s makeBlue allocates for length n (its tables and temporaries). */
export function blueBytes(n: number, n2: number): number {
  return 8 * (2 * n + 2 * (Math.floor(n2 / 2) + 1) + 4 * n2) + sinCosBytes(2 * n);
}

/** c (n complex) transformed in place by Bluestein's algorithm; akf and ch are scratch of 2 n2 each. */
function blueFFT(b: Blue, plan: Cfftp, c: Float64Array, akf: Float64Array, ch: Float64Array, fct: number, fwd: boolean): void {
  const { n, n2, bk, bkf } = b;
  for (let m = 0; m < n; m++) {
    smul(c[2 * m], c[2 * m + 1], bk[2 * m], bk[2 * m + 1], fwd);
    akf[2 * m] = SR;
    akf[2 * m + 1] = SI;
  }
  const zr = M(akf[0], 0), zi = M(akf[1], 0);
  for (let m = n; m < n2; m++) {
    akf[2 * m] = zr;
    akf[2 * m + 1] = zi;
  }
  execCfftp(plan, akf, ch, 1, true);
  const conv = (m: number, w: number) => {
    smul(akf[2 * m], akf[2 * m + 1], bkf[2 * w], bkf[2 * w + 1], !fwd);
    akf[2 * m] = SR;
    akf[2 * m + 1] = SI;
  };
  conv(0, 0);
  for (let m = 1; m < (n2 + 1) >> 1; m++) {
    conv(m, m);
    conv(n2 - m, m);
  }
  if ((n2 & 1) === 0) conv(n2 / 2, n2 / 2);
  execCfftp(plan, akf, ch, 1, false);
  for (let m = 0; m < n; m++) {
    smul(akf[2 * m], akf[2 * m + 1], bk[2 * m], bk[2 * m + 1], fwd);
    c[2 * m] = M(SR, fct);
    c[2 * m + 1] = M(SI, fct);
  }
}

/** The scratch, in float64s, of a Bluestein transform of length n (complex, or real with its complex copy). */
export function blueScratch(n: number, n2: number, real: boolean): number {
  return 4 * n2 + (real ? 2 * n : 0);
}

/** fftblue::exec: c (n complex) in place, times fct. */
export function blueC(b: Blue, plan: Cfftp, c: Float64Array, work: Float64Array, fct: number, fwd: boolean): void {
  const n2 = b.n2;
  blueFFT(b, plan, c, work.subarray(0, 2 * n2), work.subarray(2 * n2, 4 * n2), fct, fwd);
}

/** fftblue::exec_r: c (n reals) in place, forward to FFTPACK's half-complex order or back from it. */
export function blueR(b: Blue, plan: Cfftp, c: Float64Array, work: Float64Array, fct: number, fwd: boolean): void {
  const n = b.n, n2 = b.n2;
  const akf = work.subarray(0, 2 * n2), ch = work.subarray(2 * n2, 4 * n2), tmp = work.subarray(4 * n2, 4 * n2 + 2 * n);
  if (fwd) {
    const zero = M(0, c[0]);
    for (let m = 0; m < n; m++) {
      tmp[2 * m] = c[m];
      tmp[2 * m + 1] = zero;
    }
    blueFFT(b, plan, tmp, akf, ch, fct, true);
    c[0] = tmp[0];
    for (let m = 1; m < n; m++) c[m] = tmp[m + 1];
  } else {
    tmp[0] = c[0];
    tmp[1] = M(c[0], 0);
    for (let m = 1; m < n; m++) tmp[m + 1] = c[m];
    if ((n & 1) === 0) tmp[n + 1] = M(0, c[0]);
    for (let m = 1; 2 * m < n; m++) {
      tmp[2 * (n - m)] = tmp[2 * m];
      tmp[2 * (n - m) + 1] = -tmp[2 * m + 1];
    }
    blueFFT(b, plan, tmp, akf, ch, fct, false);
    for (let m = 0; m < n; m++) c[m] = tmp[2 * m];
  }
}

// ---- the tables' sizes, before they are made ----

function sinCosBytes(n: number): number {
  const nval = Math.floor((n + 2) / 2);
  let shift = 1;
  while (2 ** shift * 2 ** shift < nval) ++shift;
  const mask = 2 ** shift - 1;
  return 16 * (mask + 1 + Math.floor((nval + mask) / (mask + 1)));
}
function factors(n: number, real: boolean): number[] {
  const fact: number[] = [];
  let len = n;
  if (n <= 1) return fact;
  if (!real) {
    while (len % 8 === 0) {
      fact.push(8);
      len /= 8;
    }
  }
  while (len % 4 === 0) {
    fact.push(4);
    len /= 4;
  }
  if (len % 2 === 0) {
    len /= 2;
    fact.push(2);
    [fact[0], fact[fact.length - 1]] = [fact[fact.length - 1], fact[0]];
  }
  for (let d = 3; d * d <= len; d += 2) {
    while (len % d === 0) {
      fact.push(d);
      len /= d;
    }
  }
  if (len > 1) fact.push(len);
  return fact;
}
/** The bytes makeCfftp (real: makeRfftp) allocates for length n. */
export function packBytes(n: number, real: boolean): number {
  let l1 = 1, b = sinCosBytes(n);
  const f = factors(n, real);
  f.forEach((ip, k) => {
    const ido = n / (l1 * ip);
    if (real) b += 8 * ((k < f.length - 1 ? (ip - 1) * (ido - 1) : 0) + (ip > 5 ? 2 * ip : 0));
    else b += 16 * ((ip - 1) * (ido - 1) + (ip > 11 ? 2 * ip : 0));
    l1 *= ip;
  });
  return b;
}
