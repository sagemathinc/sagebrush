// exp, log, pow and their relatives, the same bits in every engine.  V8's
// Math.log and Math.exp differ in the last bit from the logarithm and
// exponential NumPy's random distributions call for several percent of
// inputs, so the streams need these.

// log: Arm's Optimized Routines, math/log.c (MIT OR Apache-2.0 WITH
// LLVM-exception, Copyright (c) 2018-2025 Arm Limited), ported line by line.
// The same bits as v26.07's file built by GCC 15.2 -O2 -mfma on 6*10^7
// arguments; with `fma` false, as its plain -O2 build on 10^7.
import { LN2HI, LN2LO, POLY1 as B, POLY as A, TAB, TAB2 } from "./log_data";
// bit access through aliased typed arrays (little-endian: [1] is the high word)
const gf = new Float64Array(1), gu = new Uint32Array(gf.buffer);
const POW2L = new Float64Array(2200); // 2^(j - 1100)
for (let j = 0; j < 2200; j++) POW2L[j] = 2 ** (j - 1100);
export function glibcLog(x: number, fma = true): number {
  const fmaE = fmaExact;
  if (x >= 0.9375 && x < 1.064697265625) {
    if (x === 1) return 0;
    const r = x - 1.0, r2 = r * r, r3 = r * r2;
    let w = r * 134217728;
    const rhi = r + w - w, rlo = r - rhi;
    w = rhi * rhi * B[0];
    const hi = r + w;
    let lo = r - hi + w;
    if (!fma) {
      let y = r3 * (B[1] + r * B[2] + r2 * B[3] + r3 * (B[4] + r * B[5] + r2 * B[6] + r3 * (B[7] + r * B[8] + r2 * B[9] + r3 * B[10])));
      lo += B[0] * rlo * (rhi + r);
      y += lo;
      y += hi;
      return y;
    }
    // with FMA, GCC fuses every product whose only uses are additions,
    // across statements: the polynomial, lo += B0 rlo (rhi + r), and
    // y = r3 P + lo
    const p3 = fmaE(r3, B[10], fmaE(r2, B[9], fmaE(r, B[8], B[7])));
    const p2 = fmaE(r3, p3, fmaE(r2, B[6], fmaE(r, B[5], B[4])));
    const P = fmaE(r3, p2, fmaE(r2, B[3], fmaE(r, B[2], B[1])));
    lo = fmaE(B[0] * rlo, rhi + r, lo);
    return fmaE(r3, P, lo) + hi;
  }
  gf[0] = x;
  let hiw = gu[1];
  const top = hiw >>> 16;
  let kAdj = 0;
  if (top - 0x0010 >= 0x7ff0 - 0x0010 || top < 0x0010) {
    if (x === 0) return -Infinity;
    if (x === Infinity) return x;
    if (!(x > 0)) return NaN;
    gf[0] = x * 4503599627370496; // subnormal: scale by 2^52
    hiw = gu[1];
    kAdj = -52;
  }
  const tmpHi = (hiw - 0x3fe60000) | 0;
  const i = (tmpHi >>> 13) & 127;
  const k = (tmpHi >> 20) + kAdj;
  const z = (kAdj ? x * 4503599627370496 : x) * POW2L[1100 - k + kAdj]; // x / 2^k, exactly
  const invc = TAB[2 * i], logc = TAB[2 * i + 1];
  let r: number;
  if (fma) {
    // fma(z, invc, -1.0): z*invc - 1 rounded once (z*invc - 1 is exact up to the product's error)
    const p = z * invc;
    const ca = 134217729 * z, ah = ca - (ca - z), al = z - ah;
    const cb = 134217729 * invc, bh = cb - (cb - invc), bl = invc - bh;
    const e = ah * bh - p + ah * bl + al * bh + al * bl;
    r = p - 1.0 + e;
  } else r = (z - TAB2[2 * i] - TAB2[2 * i + 1]) * invc;
  const kd = k;
  const w = kd * LN2HI + logc;
  const hi = w + r;
  const lo0 = w - hi + r, lo = lo0 + kd * LN2LO;
  const r2 = r * r;
  const t = lo + r2 * A[0] + r * r2 * (A[1] + r * A[2] + r2 * (A[3] + r * A[4])), y = t + hi;
  // With FMA these products are fused into their sums too, as in Arm's log.c (v26.07) built by GCC 15.2.0 with -O2
  // -mfma: the same bits (first found by comparing with the output of glibc 2.39's log on 2 10^8 inputs).  That moves t
  // by less than 2^-64 and changes the rounded result for about one input in 10^7, so the fused form is computed only
  // near a rounding boundary.
  if (!fma || (t - 2 ** -64 + hi === y && t + 2 ** -64 + hi === y)) return y;
  const p = fmaE(r2, fmaE(r, A[4], A[3]), fmaE(r, A[2], A[1]));
  return fmaE(r * r2, p, fmaE(r2, A[0], fmaE(kd, LN2LO, lo0))) + hi;
}

// exp: Arm's Optimized Routines, math/exp.c (MIT OR Apache-2.0 WITH
// LLVM-exception, Copyright (c) 2018-2025 Arm Limited), ported line by line.
// GCC contracts a*b+c into fused multiply-adds with -mfma (the polynomial and
// the final scale + scale*tmp, but not in specialcase for k < 0); fma() below
// reproduces that (exactly in all but vanishingly rare double-rounding
// cases).  glibcExp takes the plain steps, which decide the result for all but
// about 4% of arguments: those where the fused steps could choose another
// table entry (nearestK) or cross a rounding boundary go to glibcExpSlow.
// The same bits as v26.07's file built by GCC 15.2 -O2 -mfma on 10^7
// arguments, and on 10^7 midway between two table entries.
function fma(a: number, b: number, c: number): number {
  const p = a * b;
  const ca = 134217729 * a, ah = ca - (ca - a), al = a - ah;
  const cb = 134217729 * b, bh = cb - (cb - b), bl = b - bh;
  const e = ah * bh - p + ah * bl + al * bh + al * bl;
  const s = p + c, bb = s - p, t = p - (s - bb) + (c - bb);
  return s + (t + e);
}
export const fmaExact = fma;
import { EXP_POLY, EXP_TAB } from "./exp_data";
const INVLN2N = 1.4426950408889634 * 128, NEGLN2HIN = -0.005415212348111709, NEGLN2LON = -1.2864023111638346e-14;
const SHIFT = 6755399441055744; // 0x1.8p52
const [C2, C3, C4, C5] = EXP_POLY;
const ef = new Float64Array(1), eu = new Uint32Array(ef.buffer);
function bitsToDouble(hi: number, lo: number): number {
  eu[1] = hi;
  eu[0] = lo;
  return ef[0];
}

/**
 * sqrt(x^2 + y^2), the length of the complex number x + iy: C. F. Borges,
 * "An Improved Algorithm for hypot(a,b)", arXiv:1904.09481, the algorithm
 * "Corrected (Fused)".  h = sqrt(a^2 + b^2) from a sum rounded once is off by
 * up to an ulp; e = h^2 - a^2 - b^2, computed with the rounding errors of
 * h^2 and a^2, corrects it to first order: sqrt(h^2 - e) ~ h - e/(2h).
 * Correctly rounded in all of 1.3*10^8 random pairs compared (normal
 * results), not always next to a rounding boundary or below 2^-1022.
 * As the paper: an infinite operand gives Infinity (also with a NaN), and
 * b <= a sqrt(eps/2) gives a.  Ours: a NaN operand (without an infinite one)
 * gives x + y; the scaling, by 2^-600 above 2^500 and by 2^600 when the
 * smaller operand is below 2^-400 (so that no square overflows and no error
 * term is lost to underflow); and the fma without hardware.
 */
export function complexLength(x: number, y: number): number {
  let a = Math.abs(x), b = Math.abs(y);
  if (a === Infinity || b === Infinity) return Infinity;
  if (a !== a || b !== b) return x + y;
  if (b > a) { const t = a; a = b; b = t; }
  if (b <= a * 1.0536712127723509e-8) return a; // sqrt(2^-53)
  let back = 1;
  if (a > 2 ** 500) { a *= 2 ** -600; b *= 2 ** -600; back = 2 ** 600; }
  else if (b < 2 ** -400) { a *= 2 ** 600; b *= 2 ** 600; back = 2 ** -600; }
  const h = Math.sqrt(fma(a, a, b * b)), hh = h * h, aa = a * a;
  const e = fma(-b, b, hh - aa) + fma(h, h, -hh) - fma(a, a, -aa);
  return (h - e / (2 * h)) * back;
}

// The tables as doubles: tail[i], and base[i] = 2^(i/128), so that glibc's
// scale = asdouble(T[2i+1] + (k << 45)) is base[i] * 2^((k - i) / 128),
// an exact product while in the normal range (no bit manipulation needed).
const TAIL = new Float64Array(128), BASE = new Float64Array(128);
for (let i = 0; i < 128; i++) {
  TAIL[i] = bitsToDouble(EXP_TAB[4 * i], EXP_TAB[4 * i + 1]);
  BASE[i] = bitsToDouble((EXP_TAB[4 * i + 2] + (i << 13)) >>> 0, EXP_TAB[4 * i + 3]);
}
const POW2 = new Float64Array(2200); // 2^(j - 1100)
for (let j = 0; j < 2200; j++) POW2[j] = 2 ** (j - 1100);

/**
 * fma(INVLN2N, x, SHIFT) - SHIFT, the whole number nearest the exact INVLN2N x, for z = INVLN2N * x and kd = z + SHIFT -
 * SHIFT with |z - kd| = 0.5.  Everywhere else it is kd: a half is a double, so rounding the product cannot carry it past
 * one, only onto one.  There the product's error says on which side it was (0: a tie, to even, as kd).
 */
function nearestK(x: number, z: number, kd: number): number {
  const e = prodErr(INVLN2N, x, z);
  return e === 0 ? kd : e > 0 ? z + 0.5 : z - 0.5;
}

export function glibcExp(x: number): number {
  const ax = Math.abs(x);
  if (!(ax >= 5.551115123125783e-17 && ax < 512)) return glibcExpSlow(x);
  const z = INVLN2N * x;
  const kd = z + SHIFT - SHIFT; // round to integer
  if (Math.abs(z - kd) === 0.5) return glibcExpSlow(x);
  const r = x + kd * NEGLN2HIN + kd * NEGLN2LON;
  const i = kd & 127;
  const scale = BASE[i] * POW2[(kd - i) / 128 + 1100];
  const r2 = r * r;
  const tmp = TAIL[i] + r + r2 * (C2 + r * C3) + r2 * r2 * (C4 + r * C5);
  // scale + scale tmp, the product exactly (Dekker).  |r| and |tmp| are below 2^-8, so the plain steps leave r within
  // 2^-61 of the fused one and tmp within 2^-58 (a few roundings of 2^-62); near a rounding boundary, the fused steps
  // decide (glibcExpSlow).
  const p = scale * tmp;
  const ca = 134217729 * scale, ah = ca - (ca - scale), al = scale - ah;
  const cb = 134217729 * tmp, bh = cb - (cb - tmp), bl = tmp - bh;
  const sum = scale + p, e = scale - sum + p + (ah * bh - p + ah * bl + al * bh + al * bl), d = scale * 2 ** -58;
  const y = sum + (e - d);
  return y === sum + (e + d) ? y : glibcExpSlow(x);
}

// every step fused that the build fuses, for every x
function glibcExpSlow(x: number): number {
  ef[0] = x;
  const hiw = eu[1];
  let abstop = (hiw >>> 20) & 0x7ff;
  if (((abstop - 0x3c9) >>> 0) >= 0x408 - 0x3c9) {
    if (((abstop - 0x3c9) | 0) < 0) return 1.0 + x; // tiny x (and 0)
    if (abstop >= 0x409) {
      if (x === -Infinity) return 0.0;
      if (abstop >= 0x7ff) return 1.0 + x;
      return x < 0 ? 0 : Infinity;
    }
    abstop = 0; // large |x|: handled by specialcase
  }
  const z = INVLN2N * x;
  let k = z + SHIFT - SHIFT; // an integer
  if (Math.abs(z - k) === 0.5) k = nearestK(x, z, k);
  const r = fma(k, NEGLN2LON, x + k * NEGLN2HIN);
  const i = k & 127;
  const tail = bitsToDouble(EXP_TAB[4 * i], EXP_TAB[4 * i + 1]);
  // sbits = T[idx + 1] + (ki << 45): only the high word changes
  const sHi = (EXP_TAB[4 * i + 2] + (k << 13)) >>> 0, sLo = EXP_TAB[4 * i + 3];
  const r2 = r * r;
  const tmp = fma(r2 * r2, fma(r, C5, C4), fma(r2, fma(r, C3, C2), tail + r));
  if (abstop === 0) {
    // specialcase: the exponent of scale may have overflowed or underflowed
    if ((k & 0x80000000) === 0 && k >= 0) {
      const scale = bitsToDouble((sHi - (1009 << 20)) >>> 0, sLo);
      return 2 ** 1009 * fma(scale, tmp, scale);
    }
    const scale = bitsToDouble((sHi + (1022 << 20)) >>> 0, sLo);
    let y = scale + scale * tmp;
    if (y < 1.0) {
      let lo = scale - y + scale * tmp;
      const hi = 1.0 + y;
      lo = 1.0 - hi + y + lo;
      y = hi + lo - 1.0;
      if (y === 0) y = 0;
    }
    return 2 ** -1022 * y;
  }
  const scale = bitsToDouble(sHi, sLo);
  return fma(scale, tmp, scale);
}

// exp2: Arm's Optimized Routines, math/exp2.c (MIT OR Apache-2.0 WITH
// LLVM-exception, Copyright (c) 2018-2025 Arm Limited), over exp's tables:
// x = k/128 + r, 2^x = 2^(k/128) 2^r.  Python's math.exp2 calls it.  The same
// bits as v26.07's file built by GCC 15.2 -O2 (without -mfma) on 10^7 arguments.
const EXP2_POLY = [0.6931471805599453, 0.24022650695909065, 0.0555041086686087, 0.009618131975721055, 0.0013332074570119598]; // (0x1.62e42fefa39efp-1, 0x1.ebfbdff82c424p-3, 0x1.c6b08d70cf4b5p-5, 0x1.3b2abd24650ccp-7, 0x1.5d7e09b4e3a84p-10)
const EXP2_SHIFT = 6755399441055744 / 128; // 0x1.8p52 / N
export function glibcExp2(x: number): number {
  ef[0] = x;
  let abstop = (eu[1] >>> 20) & 0x7ff;
  if (((abstop - 0x3c9) >>> 0) >= 0x408 - 0x3c9) { // |x| < 2^-54 or |x| >= 512, or nan
    if (((abstop - 0x3c9) | 0) < 0) return 1.0 + x;
    if (abstop >= 0x409) { // |x| >= 1024
      if (x === -Infinity) return 0.0;
      if (abstop >= 0x7ff) return 1.0 + x;
      if (x > 0) return Infinity;
      if (x <= -1075) return 0.0;
    }
    if (Math.abs(x) > 928) abstop = 0; // (2 asuint64(x) > 2 asuint64(928.0): large |x| is special-cased below)
  }
  const kd0 = x + EXP2_SHIFT;
  ef[0] = kd0;
  const k = eu[0] | 0; // the low word of kd0's bits: k (a signed 32-bit integer here)
  const kd = kd0 - EXP2_SHIFT;
  const r = x - kd;
  const i = k & 127;
  const tail = bitsToDouble(EXP_TAB[4 * i], EXP_TAB[4 * i + 1]);
  // (sbits = T[2i+1] + (k << 45): the table holds 2^(i/128) less i << 45; only the high word changes)
  const sHi = (EXP_TAB[4 * i + 2] + (k << 13)) >>> 0, sLo = EXP_TAB[4 * i + 3];
  const [C1, C2e, C3e, C4e, C5e] = EXP2_POLY;
  const r2 = r * r;
  // (the plain build: no contraction here)
  const tmp = tail + r * C1 + r2 * (C2e + r * C3e) + r2 * r2 * (C4e + r * C5e);
  if (abstop === 0) {
    if (k >= 0) {
      // (k > 0: the exponent may overflow; glibc scales by 2^-1 and back, here
      // by 2^-1009 so that nothing overflows; the scalings are exact)
      const scale = bitsToDouble((sHi - (1009 << 20)) >>> 0, sLo);
      return 2 ** 1009 * (scale + scale * tmp);
    }
    const scale = bitsToDouble((sHi + (1022 << 20)) >>> 0, sLo);
    let y = scale + scale * tmp;
    if (y < 1.0) {
      let lo = scale - y + scale * tmp;
      const hi = 1.0 + y;
      lo = 1.0 - hi + y + lo;
      y = hi + lo - 1.0;
      if (y === 0) y = 0;
    }
    return 2 ** -1022 * y;
  }
  const scale = bitsToDouble(sHi, sLo);
  return scale + scale * tmp;
}

// The tables of glibcExp and glibcLog, packed for the WebAssembly kernels
// (kernels/src/libm.rs): exp: tail[128], base[128], c2..c5, tbits[128]
// (doubles whose bits are glibc's T[2i+1]); log: (invc, logc)[128], A[5],
// B[11], ln2hi, ln2lo.
const TBITS = Float64Array.from({ length: 128 }, (_, i) => bitsToDouble(EXP_TAB[4 * i + 2], EXP_TAB[4 * i + 3]));
export const EXP_TABLES = Float64Array.from([...TAIL, ...BASE, C2, C3, C4, C5, ...TBITS]);
export const LOG_TABLES = Float64Array.from([...TAB, ...A, ...B, LN2HI, LN2LO]);

// log1p: Sun's fdlibm 5.3, s_log1p.c 1.3 95/01/18 (https://www.netlib.org/fdlibm/s_log1p.c):
//   Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
//   Developed at SunSoft, a Sun Microsystems, Inc. business.
//   Permission to use, copy, modify, and distribute this software is freely
//   granted, provided that this notice is preserved.
// Each fma() is a step that GCC 15.2 -O2 -mfma fuses in that file.  (It fuses four more, the products with ln2_hi
// and with 0.5: these are exact, so the plain operations give the same bits.)
const L1P_LN2HI = 6.93147180369123816490e-01, L1P_LN2LO = 1.90821492927058770002e-10;
const LP1 = 6.666666666666735130e-01, LP2 = 3.999999999940941908e-01, LP3 = 2.857142874366239149e-01, LP4 = 2.222219843214978396e-01,
  LP5 = 1.818357216161805012e-01, LP6 = 1.531383769920937332e-01, LP7 = 1.479819860511658591e-01;
export function log1p(x: number): number {
  ef[0] = x;
  const hx = eu[1] | 0, ax = hx & 0x7fffffff;
  let k = 1, f = 0, hu = 1, c = 0;
  if (hx < 0x3fda827a) { // x < 0.41422
    if (ax >= 0x3ff00000) return x === -1 ? -Infinity : x !== x ? x + x : NaN; // x <= -1 (or a NaN with its sign set)
    if (ax < 0x3e200000) return ax < 0x3c900000 ? x : x - x * x * 0.5; // |x| < 2^-29; < 2^-54
    if (hx > 0 || hx <= (0xbfd2bec3 | 0)) { k = 0; f = x; } // -0.2929 < x < 0.41422
  }
  if (hx >= 0x7ff00000) return x + x;
  if (k !== 0) {
    // 1 + x = 2^k (1 + f), and c/u for the rounding error of u = 1 + x
    let u: number;
    if (hx < 0x43400000) {
      u = 1.0 + x;
      ef[0] = u;
      hu = eu[1];
      k = (hu >> 20) - 1023;
      c = (k > 0 ? 1.0 - (u - x) : x - (u - 1.0)) / u;
    } else {
      ef[0] = u = x;
      hu = hx;
      k = (hu >> 20) - 1023;
    }
    hu &= 0x000fffff;
    if (hu < 0x6a09e) eu[1] = hu | 0x3ff00000; // u
    else {
      k += 1;
      eu[1] = hu | 0x3fe00000; // u/2
      hu = (0x00100000 - hu) >> 2;
    }
    f = ef[0] - 1.0;
  }
  const hfsq = 0.5 * f * f;
  if (hu === 0) { // |f| < 2^-20
    if (f === 0) return k === 0 ? 0 : k * L1P_LN2HI + fma(k, L1P_LN2LO, c);
    const R = hfsq * fma(-0.66666666666666666, f, 1.0);
    return k === 0 ? f - R : k * L1P_LN2HI - (R - fma(k, L1P_LN2LO, c) - f);
  }
  const s = f / (2.0 + f), z = s * s;
  const p = fma(z, fma(z, fma(z, fma(z, fma(z, fma(z, LP7, LP6), LP5), LP4), LP3), LP2), LP1);
  const sr = s * fma(z, p, hfsq); // s (hfsq + R), R = z p
  return k === 0 ? f - (hfsq - sr) : k * L1P_LN2HI - (hfsq - (sr + fma(k, L1P_LN2LO, c)) - f);
}

// pow: Arm's Optimized Routines v26.07, math/pow.c (MIT OR Apache-2.0 WITH
// LLVM-exception, Copyright (c) 2018-2026 Arm Limited), step for step, with
// the fused multiply-adds of its build by GCC 15.2 -O2 -mfma.  powLog and
// powExp fuse only the last step, with a bound on what the others could move.
// Where that could cross a rounding boundary (about 3% of arguments), powFused
// computes the result again with every step fused that the build fuses.
// The same bits as that build on 7*10^7 arguments (NaN results compared as NaN;
// signaling NaNs aren't told from quiet ones, as Arm's file does).
// V8's Math.pow calls the platform's, so it differs between operating
// systems; this does not.
import { POW_LN2HI, POW_LN2LO, POW_A, POW_INVC, POW_LOGC, POW_LOGCTAIL } from "./pow_data";
const phi = (x: number): number => ((ef[0] = x), eu[1]);
const plo = (x: number): number => ((ef[0] = x), eu[0]);
let POW_TAIL = 0, POW_ERR = 0;
// a*b - p for p = a*b rounded, exactly (Dekker)
export function prodErr(a: number, b: number, p: number): number {
  const ca = 134217729 * a, ah = ca - (ca - a), al = a - ah;
  const cb = 134217729 * b, bh = cb - (cb - b), bl = b - bh;
  return ah * bh - p + ah * bl + al * bh + al * bl;
}
// log(x) = y + POW_TAIL, with about 15 bits more than y (x > 0 finite); it is within POW_ERR of the fused steps' sum: they
// move q (0.66..0.68) by at most 2^-52, lo by three roundings of its size (below |ar3| + 2^-33): the product ar3 q and the
// sum it enters, and the fused sum's one; and lo1 by less than 2^-83
function powLog(x: number): number {
  let k0 = 0;
  if (x < 2.2250738585072014e-308) {
    x *= 4503599627370496; // subnormal: normalized (2^52), the exponent adjusted below
    k0 = -52;
  }
  const hx = phi(x), lx = plo(x);
  const tmp = (hx - 0x3fe69555) | 0; // ix - OFF (OFF's low word is 0)
  const i = (tmp >>> 13) & 127;
  const kd = (tmp >> 20) + k0;
  const z = bitsToDouble((hx - (tmp & 0xfff00000)) >>> 0, lx);
  const invc = POW_INVC[i], logc = POW_LOGC[i], logctail = POW_LOGCTAIL[i];
  const p = z * invc, r = p - 1.0 + prodErr(z, invc, p); // exact
  const t1 = kd * POW_LN2HI + logc; // exact
  const t2 = t1 + r;
  const lo1 = kd * POW_LN2LO + logctail;
  const lo2 = t1 - t2 + r;
  const ar = POW_A[0] * r, ar2 = r * ar, ar3 = r * ar2;
  const hi = t2 + ar2;
  const lo3 = prodErr(ar, r, ar2);
  const lo4 = t2 - hi + ar2;
  const q = POW_A[1] + r * POW_A[2] + ar2 * (POW_A[3] + r * POW_A[4] + ar2 * (POW_A[5] + r * POW_A[6]));
  const lo = ar3 * q + (lo1 + lo2 + lo3 + lo4);
  const y = hi + lo;
  POW_TAIL = hi - y + lo;
  POW_ERR = Math.abs(ar3) * 2 ** -50 + 2 ** -83;
  return y;
}
/** powLog for others (cpow in complex.ts): log(x) = h + l, x > 0 finite */
export function logPair(x: number): [number, number] {
  const h = powLog(x);
  return [h, POW_TAIL];
}
// sign * exp(x + xtail), or NaN where the fused steps have to answer: err bounds what they could move x + xtail by
function powExp(x: number, xtail: number, neg: boolean, err: number): number {
  const abstop = (phi(x) >>> 20) & 0x7ff;
  // (tiny x, or a result near or past the ends of the range)
  if (abstop < 0x3c9 || !(Math.abs(x) < 700)) return NaN;
  const z = INVLN2N * x;
  const kd = z + SHIFT - SHIFT;
  if (Math.abs(z - kd) > 0.4999) return NaN; // (the fused steps may round z the other way)
  const r = x + kd * NEGLN2HIN + kd * NEGLN2LON + xtail;
  const i = kd & 127;
  const tail = TAIL[i];
  const r2 = r * r;
  const tmp = tail + r + r2 * (C2 + r * C3) + r2 * r2 * (C4 + r * C5);
  // sbits = T[2i+1] + ((k + sign_bias) << 45): the high word changes
  const scale = bitsToDouble((EXP_TAB[4 * i + 2] + (kd << 13) + (neg ? 0x80000000 : 0)) >>> 0, EXP_TAB[4 * i + 3]);
  // tmp is within d of the fused steps' (r and tmp are below 2^-8: a few roundings of 2^-61, below 2^-58)
  const m = scale * tmp, s = scale + m, e = scale - s + m + prodErr(scale, tmp, m), d = scale * (2 ** -58 + err);
  const low = s + (e - d);
  return low === s + (e + d) ? low : NaN;
}
// sign * x ** y (x > 0) with every step fused that GCC 15.2 -O2 -mfma fuses in Arm's log_inline, pow, exp_inline and
// specialcase, but for the exact products (kd ln2hi, kd negln2hi), where the plain operation gives the same bits
function powFused(x: number, y: number, neg: boolean): number {
  let k0 = 0;
  if (x < 2.2250738585072014e-308) {
    x *= 4503599627370496;
    k0 = -52;
  }
  const hx = phi(x), lx = plo(x), t = (hx - 0x3fe69555) | 0, j = (t >>> 13) & 127, k = (t >> 20) + k0;
  const rl = fma(bitsToDouble((hx - (t & 0xfff00000)) >>> 0, lx), POW_INVC[j], -1.0);
  const t1 = k * POW_LN2HI + POW_LOGC[j], t2 = t1 + rl;
  const lo1 = fma(k, POW_LN2LO, POW_LOGCTAIL[j]), lo2 = t1 - t2 + rl;
  const ar = POW_A[0] * rl, ar2 = rl * ar, ar3 = rl * ar2, h = t2 + ar2;
  const lo3 = fma(ar, rl, -ar2), lo4 = t2 - h + ar2;
  const q = fma(ar2, fma(ar2, fma(rl, POW_A[6], POW_A[5]), fma(rl, POW_A[4], POW_A[3])), fma(rl, POW_A[2], POW_A[1]));
  const l = fma(ar3, q, lo1 + lo2 + lo3 + lo4), lh = h + l, ll = h - lh + l;
  const ehi = y * lh, elo = fma(y, ll, fma(y, lh, -ehi));
  const abstop = (phi(ehi) >>> 20) & 0x7ff;
  if (abstop < 0x3c9) return neg ? -(1.0 + ehi) : 1.0 + ehi;
  if (abstop >= 0x409) return ehi < 0 ? (neg ? -0 : 0) : neg ? -Infinity : Infinity;
  const z = INVLN2N * ehi, k1 = z + SHIFT - SHIFT, kd = Math.abs(z - k1) === 0.5 ? nearestK(ehi, z, k1) : k1, i = kd & 127;
  const r = fma(kd, NEGLN2LON, ehi + kd * NEGLN2HIN) + elo, r2 = r * r;
  const tmp = fma(r2 * r2, fma(r, C5, C4), fma(r2, fma(r, C3, C2), TAIL[i] + r));
  // sbits = T[2i+1] + ((k + sign_bias) << 45): the high word changes
  const sHi = (EXP_TAB[4 * i + 2] + (kd << 13) + (neg ? 0x80000000 : 0)) >>> 0, sLo = EXP_TAB[4 * i + 3];
  if (abstop >= 0x408) { // specialcase
    if (kd > 0) {
      const scale = bitsToDouble((sHi - (1009 << 20)) >>> 0, sLo);
      return 2 ** 1009 * fma(scale, tmp, scale);
    }
    const scale = bitsToDouble((sHi + (1022 << 20)) >>> 0, sLo);
    let y = scale + scale * tmp;
    if (Math.abs(y) < 1.0) {
      const one = y < 0 ? -1.0 : 1.0;
      let lo = scale - y + scale * tmp;
      const hi = one + y;
      lo = one - hi + y + lo;
      y = hi + lo - one;
      if (y === 0) y = neg ? -0 : 0;
    }
    return 2 ** -1022 * y;
  }
  const scale = bitsToDouble(sHi, sLo);
  return fma(scale, tmp, scale);
}
// 0: y is not an integer, 1: odd, 2: even
function checkint(y: number): number {
  if (!Number.isFinite(y) || Math.trunc(y) !== y) return 0;
  if (Math.abs(y) >= 9007199254740992) return 2;
  return y % 2 !== 0 ? 1 : 2;
}
// x ** n for n = 2, 3, ..., 16, or 0 where Arm's own steps have to answer. The power is found to about twice the digits
// of a float (each product with its error, split by hand), so the distance e of the nearest float r from the exact value
// is known. Arm's result is off by at most 0.54 units in the last place (its source gives this bound), and every float but
// r by at least one unit less e. So where e is at most 0.45 of a unit, r is its result too. (Just below a power of two the
// units above and below r differ in size; the whole exponents there were tried one by one against Arm's build, without a
// counterexample.)
function wholePow(x: number, n: number): number {
  const size = Math.abs(x);
  if (!(size > 1e-135 && size < 1e135)) return 0;
  if (n === 2) {
    const p = x * x, c = 134217729 * x, a = c - (c - x), b = x - a, err = b * b - (p - a * a - 2 * a * b);
    return Math.abs(err) <= 0.45 * (p + p * 1.1102230246251568e-16 - p) ? p : 0;
  }
  let h = 1, l = 0, bh = x, bl = 0;
  for (;;) {
    if (n & 1) {
      if (h === 1 && l === 0) { h = bh; l = bl; } else {
        const p = h * bh, c = 134217729 * h, a = c - (c - h), b = h - a, d = 134217729 * bh, e = d - (d - bh), f = bh - e;
        const err = b * f - (p - a * e - b * e - a * f) + (h * bl + l * bh);
        h = p + err;
        l = err - (h - p);
      }
    }
    n >>= 1;
    if (n === 0) break;
    const p = bh * bh, c = 134217729 * bh, a = c - (c - bh), b = bh - a;
    // (past this range a product's error is not a float)
    if (!(p > 1e-140 && p < 1e140)) return 0;
    const err = b * b - (p - a * a - 2 * a * b) + 2 * bh * bl;
    bh = p + err;
    bl = err - (bh - p);
  }
  const r = Math.abs(h);
  if (!(r > 1e-270 && r < 1e270)) return 0;
  const unit = r + r * 1.1102230246251568e-16 - r;
  return Math.abs(l) <= 0.45 * unit ? h : 0;
}

/** x^y as Arm's pow (C semantics: pow(0, -1) = inf, pow(-8, 1/3) = NaN) */
export function glibcPow(x: number, y: number): number {
  if (y >= 2 && y <= 16 && y === Math.floor(y)) {
    const r = wholePow(x, y);
    if (r !== 0) return r;
  }
  return longPow(x, y);
}
/** By Arm's own steps, for every x and y. */
export function longPow(x: number, y: number): number {
  let neg = false;
  const topx = phi(x) >>> 20, topy = phi(y) >>> 20;
  if (((topx - 0x001) >>> 0) >= 0x7ff - 0x001 || (((topy & 0x7ff) - 0x3be) >>> 0) >= 0x43e - 0x3be) {
    // x < 2^-1022 or inf or nan, or |y| < 2^-65 or |y| >= 2^63 or nan
    if (y === 0 || !Number.isFinite(y)) {
      if (y === 0) return 1.0;
      if (x === 1) return 1.0;
      // (x + y of NaNs: x86's and ARM's addition returns the first NaN; V8
      // may commute it, so the operand is chosen here)
      if (x !== x || y !== y) return x !== x ? x : y;
      if (Math.abs(x) === 1) return 1.0;
      if ((Math.abs(x) < 1) === (y > 0)) return 0.0; // |x|<1 && y==inf or |x|>1 && y==-inf
      return y * y;
    }
    if (x === 0 || !Number.isFinite(x)) {
      let x2 = x * x;
      if (phi(x) >>> 31 && checkint(y) === 1) x2 = -x2; // (the sign bit: a NaN's too)
      return y < 0 ? 1 / x2 : x2;
    }
    // x and y are non-zero finite
    if (x < 0) {
      const yint = checkint(y);
      // (glibc's __math_invalid: the NaN of 0 / 0, whose sign is the
      // hardware's, negative on x86, as NumPy's)
      if (yint === 0) return (x - x) / (x - x);
      if (yint === 1) neg = true;
      x = -x;
    }
    const ty = topy & 0x7ff;
    if (((ty - 0x3be) >>> 0) >= 0x43e - 0x3be) {
      if (x === 1) return neg ? -1.0 : 1.0;
      if (ty < 0x3be) return x > 1 ? 1.0 + y : 1.0 - y; // |y| < 2^-65: x^y ~= 1 + y log(x)
      return (x > 1) === (y > 0) ? Infinity : 0;
    }
  }
  const hi = powLog(x), lo = POW_TAIL;
  const ehi = y * hi;
  const elo = y * lo + prodErr(y, hi, ehi);
  const r = powExp(ehi, elo, neg, Math.abs(y) * POW_ERR);
  return r === r ? r : powFused(x, y, neg);
}

// For the zeta sums (zeta.ts): v^y to about 0.02 ulp as the returned
// double plus zetaLow[0], v > 0. pow's extended logarithm and exp's table
// and polynomial, with products split by hand where glibcPow emulates an
// fma. yh is y's high part (Veltkamp), found once per sum. Both results
// are scaled by 2^up, which keeps a sum of tiny terms clear of the
// subnormals.
export const zetaLow = new Float64Array(1);
const logLow = new Float64Array(1);
function zetaLog(v: number): number {
  ef[0] = v;
  const tmp = (eu[1] - 0x3fe69555) | 0;
  const i = (tmp >>> 13) & 127, kd = tmp >> 20;
  const z = v * POW2[1100 - kd];
  // POW_INVC has 9 bits, so both products and r are exact.
  const zh = z + 1572864 - 1572864, invc = POW_INVC[i];
  const r = zh * invc - 1 + (z - zh) * invc;
  const a = kd * POW_LN2HI + POW_LOGC[i]; // exact
  const hi = a + r, r2 = r * r;
  logLow[0] = a - hi + r + (kd * POW_LN2LO + POW_LOGCTAIL[i] + r2 * (-0.5 + r * (LA1 + r * LA2 + r2 * (LA3 + r * LA4 + r2 * (LA5 + r * LA6)))));
  return hi;
}
// (powLog's polynomial, there in powers of r and ar = -r/2, in powers of r)
const LA1 = POW_A[1] * -0.5, LA2 = POW_A[2] * -0.5, LA3 = POW_A[3] * 0.25, LA4 = POW_A[4] * 0.25, LA5 = POW_A[5] * -0.125, LA6 = POW_A[6] * -0.125;

export function zetaPow(v: number, y: number, yh: number, up: number): number {
  const h = zetaLog(v), e = y * h;
  // (a subnormal v, or a result near the ends of the range)
  if (!(e < 700 && e > -700 - up) || v < 1e-300) {
    zetaLow[0] = 0;
    return glibcPow(v, y);
  }
  const c = 134217729 * h, hh = c - (c - h), hl = h - hh, yl = y - yh;
  const low = yh * hh - e + yh * hl + yl * hh + yl * hl + y * logLow[0];
  const k = INVLN2N * (e + low) + SHIFT - SHIFT, j = k | 0, i = j & 127;
  const r = e + k * NEGLN2HIN + (k * NEGLN2LON + low), r2 = r * r;
  const scale = BASE[i] * POW2[(j >> 7) + 1100 + up];
  zetaLow[0] = scale * (TAIL[i] + r + r2 * (C2 + r * C3 + r2 * (C4 + r * C5)));
  return scale;
}

// v^-m (1/m + 1/(2v) + t) likewise, for v >= 1, m > 0 and 0 <= t: the
// tail of the sum, with im = 1/m and iv = 1/v. Both quotients keep their
// residuals.
export function zetaTail(v: number, m: number, im: number, iv: number, t: number, up: number): number {
  const h = zetaLog(v), e = -m * h;
  zetaLow[0] = 0;
  if (e < -750) return 0;
  let c = 134217729 * h;
  const hh = c - (c - h), hl = h - hh;
  c = 134217729 * m;
  const mh = c - (c - m), ml = m - mh;
  if (v > 1e300) v = 1e300, iv = 1e-300; // 1/(2v) is as negligible, and the split finite
  c = 134217729 * v;
  const vh = c - (c - v), vl = v - vh;
  const low = -(mh * hh + e + mh * hl + ml * hh + ml * hl + m * logLow[0]);
  const k = INVLN2N * (e + low) + SHIFT - SHIFT, j = k | 0, i = j & 127;
  const r = e + k * NEGLN2HIN + (k * NEGLN2LON + low), r2 = r * r;
  const p = TAIL[i] + r + r2 * (C2 + r * C3 + r2 * (C4 + r * C5));
  const base = BASE[i], a = base * im, b = 0.5 * base * iv;
  c = 134217729 * a;
  const ah = c - (c - a), al = a - ah;
  c = 134217729 * b;
  const bh = c - (c - b), bl = b - bh;
  const errors = (base - ah * mh - ah * ml - al * mh - al * ml) * im + (0.5 * base - bh * vh - bh * vl - bl * vh - bl * vl) * iv;
  const s = a + b, d = s - a, f = base * t;
  const w = a - (s - d) + (b - d) + (errors + f + (s + f) * p);
  const sum = s + w, power = POW2[(j >> 7) + 1100 + up];
  zetaLow[0] = (s - sum + w) * power;
  return sum * power;
}

// powf: Arm's Optimized Routines, math/powf.c (MIT OR Apache-2.0 WITH
// LLVM-exception, Copyright (c) 2017-2026 Arm Limited), the path its
// x86-64 build takes (no TOINT_INTRINSICS: POWF_SCALE 1, exp2's k by the
// 0x1.8p52 / N shift; WANT_ROUNDING and WANT_ERRNO_UFLOW), ported line by
// line: log2 x in double from a 16-entry table and a degree-5 polynomial,
// y log2 x, then 2^(y log2 x) from a 32-entry table and a cubic, rounded to
// float once.  It is not correctly rounded (0.82 ulp), so it is ported, not
// replaced: NumPy's float32 power calls it.  The same bits as v26.07's file
// built by GCC 15.2 -O2 -mfma on 10^7 pairs (signaling NaNs apart).  That build
// fuses r and every polynomial step; the plain steps move y log2 x by less
// than 2^-39, so they decide the float except near a rounding boundary, near
// the middle between two table entries, or near the ends of the range, where
// the fused ones run (glibcPowf).  The tables: math/powf_log2_data.c, math/exp2f_data.c.
const POWF_TAB = new Float64Array([ // invc, logc
  1.398907162146528, -0.48430022186289673,
  1.3403141896637998, -0.42257122959194704,
  1.286432210124115, -0.3633754347673556,
  1.2367150214269895, -0.30651309567405577,
  1.1906977166711752, -0.25180720160537634,
  1.1479821020556429, -0.19910014943794563,
  1.1082251448272158, -0.14825100623281615,
  1.0711297413057381, -0.09913323807318392,
  1.036437278977283, -0.051632812977629436,
  1.0, 0.0,
  0.9492859795739057, 0.07508531937943004,
  0.8951049428609004, 0.15987125980713107,
  0.8476821620351103, 0.2384046664317681,
  0.8050314851692001, 0.31288288605863257,
  0.7664671008843108, 0.38370422656453185,
  0.731428603316328, 0.451211048935815,
]);
const [PA0, PA1, PA2, PA3, PA4] = [0.288457581109214, -0.36092606229713164, 0.480898481472577, -0.7213474675006291, 1.4426950408774342];
// 2^(i/32) as the words of tab[i] = bits(2^(i/32)) - (i << 47), high then low
const EXP2F_TAB = new Uint32Array([0x3ff00000, 0x00000000, 0x3fefd9b0, 0xd3158574, 0x3fefb558, 0x6cf9890f, 0x3fef9301, 0xd0125b51, 0x3fef72b8, 0x3c7d517b, 0x3fef5487, 0x3168b9aa, 0x3fef387a, 0x6e756238, 0x3fef1e9d, 0xf51fdee1, 0x3fef06fe, 0x0a31b715, 0x3feef1a7, 0x373aa9cb, 0x3feedea6, 0x4c123422, 0x3feece08, 0x6061892d, 0x3feebfda, 0xd5362a27, 0x3feeb42b, 0x569d4f82, 0x3feeab07, 0xdd485429, 0x3feea47e, 0xb03a5585, 0x3feea09e, 0x667f3bcd, 0x3fee9f75, 0xe8ec5f74, 0x3feea114, 0x73eb0187, 0x3feea589, 0x994cce13, 0x3feeace5, 0x422aa0db, 0x3feeb737, 0xb0cdc5e5, 0x3feec491, 0x82a3f090, 0x3feed503, 0xb23e255d, 0x3feee89f, 0x995ad3ad, 0x3feeff76, 0xf2fb5e47, 0x3fef199b, 0xdd85529c, 0x3fef3720, 0xdcef9069, 0x3fef5818, 0xdcfba487, 0x3fef7c97, 0x337b9b5f, 0x3fefa4af, 0xa2a490da, 0x3fefd076, 0x5b6e4540]);
const [EC0, EC1, EC2] = [0.05550361559341535, 0.2402284522445722, 0.6931471806916203];
const EXP2F_SHIFT = 211106232532992.0;
const ff = new Float32Array(1), fu = new Uint32Array(ff.buffer);
const f32bits = (x: number): number => ((ff[0] = x), fu[0]);
const f32of = (u: number): number => ((fu[0] = u), ff[0]);
const fround = Math.fround;
const zeroinfnanf = (i: number): boolean => ((((2 * i) >>> 0) - 1) >>> 0) >= 0xfeffffff;
// 0: y is not an integer, 1: odd, 2: even
function checkintf(iy: number): number {
  const e = (iy >>> 23) & 0xff;
  if (e < 0x7f) return 0;
  if (e > 0x7f + 23) return 2;
  if (iy & ((1 << (0x7f + 23 - e)) - 1)) return 0;
  if (iy & (1 << (0x7f + 23 - e))) return 1;
  return 2;
}
function powfLog2(ix: number, fused: boolean): number {
  const tmp = (ix - 0x3f330000) | 0;
  const i = (tmp >>> 19) & 15;
  const z = f32of(ix - (tmp & 0xff800000));
  const invc = POWF_TAB[2 * i], y0 = POWF_TAB[2 * i + 1] + (tmp >> 23);
  if (fused) {
    const r = fma(z, invc, -1), r2 = r * r;
    const q = fma(fma(PA2, r, PA3), r2, fma(PA4, r, y0));
    return fma(fma(PA0, r, PA1), r2 * r2, q);
  }
  const r = z * invc - 1, r2 = r * r;
  return (PA0 * r + PA1) * (r2 * r2) + ((PA2 * r + PA3) * r2 + (PA4 * r + y0));
}
// 2^xd (its sign that of signBias) before the rounding to float
function powfExp2(xd: number, signBias: number, fused: boolean): number {
  const kd0 = xd + EXP2F_SHIFT, ki = plo(kd0); // (its low bits are k)
  const r = xd - (kd0 - EXP2F_SHIFT), r2 = r * r;
  // t = tab[ki % 32] + ((ki + sign_bias) << 47): only the high word changes
  const j = ki & 31;
  const s = bitsToDouble((EXP2F_TAB[2 * j] + ((ki + signBias) << 15)) >>> 0, EXP2F_TAB[2 * j + 1]);
  if (fused) return fma(fma(EC0, r, EC1), r2, fma(EC2, r, 1)) * s;
  return ((EC0 * r + EC1) * r2 + (EC2 * r + 1)) * s;
}
/** e^x in float (Arm's Optimized Routines, math/expf.c: the table and polynomial above), for finite x with |x| < 88; the
 * same bits as v26.07's file built by GCC 15.2 -O2 (without -mfma) at every such float32 */
export const glibcExpf = (x: number): number => fround(powfExp2(x * 1.4426950408889634, 0, false));

// log1p in float: s_log1pf.c as NetBSD's, OpenBSD's and newlib's libm have it, fdlibm's log1p (its notice is above
// log1p) converted to float by Ian Lance Taylor, Cygnus Support; every operation rounded to float.  For -1 < x <= 0 only, where numpy.random calls it.  The same bits as NetBSD's
// file (rev. 1.9) built by GCC 15.2 -O2 (without -mfma) at every such float32.
const LPF = [6.6666668653e-01, 4.0000000596e-01, 2.8571429849e-01, 2.2222198546e-01, 1.8183572590e-01, 1.5313838422e-01,
  1.4798198640e-01].map(fround);
const LN2_HIF = fround(6.9313812256e-01), LN2_LOF = fround(9.0580006145e-06), TWO_THIRDSF = fround(0.66666666666666666);
export function glibcLog1pf(x: number): number {
  const hx = f32bits(x) | 0, ax = hx & 0x7fffffff;
  if (ax < 0x31000000) return ax < 0x24800000 ? x : fround(x - fround(fround(x * x) * 0.5));
  let k = 0, f = x, c = 0, hu = 1;
  if (hx > (0xbe95f61f | 0)) {
    let u = fround(1 + x);
    hu = f32bits(u);
    k = (hu >> 23) - 127;
    c = fround(fround(x - fround(u - 1)) / u);
    hu &= 0x7fffff;
    if (hu < 0x3504f7) u = f32of(hu | 0x3f800000);
    else {
      k++;
      u = f32of(hu | 0x3f000000);
      hu = (0x800000 - hu) >> 2;
    }
    f = fround(u - 1);
  }
  const hfsq = fround(fround(0.5 * f) * f), hi = fround(k * LN2_HIF), lo = fround(fround(k * LN2_LOF) + c);
  if (hu === 0) {
    if (f === 0) return k === 0 ? 0 : fround(hi + fround(c + fround(k * LN2_LOF)));
    const R = fround(hfsq * fround(1 - fround(TWO_THIRDSF * f)));
    return k === 0 ? fround(f - R) : fround(hi - fround(fround(R - lo) - f));
  }
  const s = fround(f / fround(2 + f)), z = fround(s * s);
  let R = LPF[6];
  for (let i = 5; i >= 0; i--) R = fround(LPF[i] + fround(z * R));
  const t = fround(s * fround(hfsq + fround(z * R)));
  return k === 0 ? fround(f - fround(hfsq - t)) : fround(hi - fround(fround(hfsq - fround(t + lo)) - f));
}

// (glibc's __math_xflowf: (sign ? -y : y) * y, in float)
const xflowf = (sign: number, y: number): number => fround((sign ? -y : y) * y);
/** x^y as Arm's powf (x and y float32 values; the float32 result) */
export function glibcPowf(x: number, y: number): number {
  let signBias = 0;
  let ix = f32bits(x);
  const iy = f32bits(y);
  if (((ix - 0x00800000) >>> 0) >= 0x7f800000 - 0x00800000 || zeroinfnanf(iy)) {
    // x < 0x1p-126 or inf or nan, or y is 0 or inf or nan
    if (zeroinfnanf(iy)) {
      if (((2 * iy) >>> 0) === 0) return 1;
      if (ix === 0x3f800000) return 1;
      if (((2 * ix) >>> 0) > 2 * 0x7f800000 || ((2 * iy) >>> 0) > 2 * 0x7f800000) return x !== x ? x : y; // (x + y of NaNs: the first)
      if (((2 * ix) >>> 0) === 2 * 0x3f800000) return 1;
      if ((((2 * ix) >>> 0) < 2 * 0x3f800000) === !(iy & 0x80000000)) return 0; // |x| < 1 && y == inf or |x| > 1 && y == -inf
      return fround(y * y);
    }
    if (zeroinfnanf(ix)) {
      let x2 = fround(x * x);
      if (ix & 0x80000000 && checkintf(iy) === 1) x2 = -x2;
      return iy & 0x80000000 ? fround(1 / x2) : x2;
    }
    // x and y are non-zero finite
    if (ix & 0x80000000) {
      // finite x < 0
      const yint = checkintf(iy);
      if (yint === 0) return (x - x) / (x - x); // (glibc's __math_invalidf: 0 / 0, the hardware's NaN)
      if (yint === 1) signBias = 1 << (5 + 11);
      ix = (ix & 0x7fffffff) >>> 0;
    }
    if (ix < 0x00800000) {
      // subnormal x: normalized so its exponent becomes negative
      ix = (f32bits(fround(f32of(ix) * 8388608)) & 0x7fffffff) >>> 0;
      ix = (ix - (23 << 23)) >>> 0;
    }
  }
  // The plain steps first.  They and the fused ones give log2 x with a relative error below 2^-46 (z invc rounds by up to 2^-53, and
  // |log2 x| > 0.028 where invc is not 1), so y log2 x within 2^-39 and the double result within 2^-39 of itself; they
  // choose another table entry only where y log2 x is within 2^-39 of the middle between two.
  const t = y * powfLog2(ix, false);
  if (Math.abs(t) < 125.9) {
    const v = powfExp2(t, signBias, false), d = v * 2 ** -38, f = fround(v - d);
    if (f === fround(v + d) && Math.abs(t - (t + EXP2F_SHIFT - EXP2F_SHIFT)) < 0.015624) return f; // (the middle: 1/64)
  }
  const ylogx = Math.abs(t) > 151 ? t : y * powfLog2(ix, true); // (beyond 151 only its sign matters)
  // |y log2 x| >= 126
  if (((phi(ylogx) >>> 15) & 0xffff) >= (phi(126) >>> 15)) {
    if (ylogx <= -150) return xflowf(signBias, 2.524354896707238e-29);
    if (ylogx < -149) return xflowf(signBias, 3.3087224502121107e-23);
    if (ylogx > 127.99999991400867) {
      if (ylogx > 127.99999995700433) return xflowf(signBias, 1.5845632502852868e+29);
      // (round to nearest: 1 + 2^-25 is 1, so the largest float)
      return signBias ? -3.4028234663852886e38 : 3.4028234663852886e38;
    }
  }
  return fround(powfExp2(ylogx, signBias, true));
}

// NumPy's float32 log (simd_log_FLOAT in numpy/_core/src/umath/loops_exponent_log.dispatch.c.src, its AVX2/FMA3
// lanes, the loop NumPy runs for every float32 log on x86-64 with AVX2; Copyright (c) 2005-2025, NumPy Developers,
// BSD-3-Clause, see NOTICE.md), step for step: not correctly rounded (log(2.3333366f) is 0.8472992f, not 0.8472993f),
// and a Bartlett statistic of nearly equal float32 samples cancels to 0 or a tiny negative as NumPy's log rounds.
const F32_FMA = new Float64Array(1), F32_FMA_W = new Uint32Array(F32_FMA.buffer);
/** a*b + c rounded once to float32 (a, b, c float32 values): a*b is exact in a double; the double sum is rounded to
 * odd (moved one ulp toward the exact sum when inexact and even), which fround then rounds as a single rounding */
function fmaf(a: number, b: number, c: number): number {
  const p = a * b, s = p + c;
  const bb = s - p, e = p - (s - bb) + (c - bb);
  if (e === 0 || !Number.isFinite(s)) return fround(s);
  F32_FMA[0] = s;
  if ((F32_FMA_W[0] & 1) !== 0) return fround(s);
  // (an even low word is at most 2^32 - 2: one up carries nothing; one down from 0 borrows from the high word)
  if (e > 0 === s > 0) F32_FMA_W[0]++;
  else if (F32_FMA_W[0]-- === 0) F32_FMA_W[1]--;
  return fround(F32_FMA[0]);
}
const LOGF_P = [9.999999999999998702752e-01, 2.112677543073053063722e+00, 1.480000633576506585156e+00,
  3.808837741388407920751e-01, 2.589979117907922693523e-02].map(fround);
const LOGF_Q = [1, 2.612677543073109236779e+00, 2.453006071784736363091e+00, 9.864942958519418960339e-01,
  1.546476374983906719538e-01, 5.875095403124574342950e-03].map(fround);
const LOGF_LN2 = fround(0.693147180559945309417232121458176568), LOGF_SQRT1_2 = fround(0.707106781186547524400844362104849039);
const LOGF_F = new Float32Array(1), LOGF_W = new Uint32Array(LOGF_F.buffer);
const NEG_NAN = (() => {
  const f = new Float64Array(1), w = new Uint32Array(f.buffer);
  w[1] = 0xfff80000;
  return f[0];
})();
/** NumPy's float32 log of a float32 value x (NaN: NaN; x < 0: -NaN; 0: -inf) */
export function numpyLogf(x: number): number {
  if (x !== x) return NaN;
  if (x < 0) return NEG_NAN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;
  // (the exponent and mantissa in [0.5, 1); a subnormal scaled by 2^100 first)
  let ex = 0;
  if (x < 1.1754943508222875e-38) {
    x *= 2 ** 100;
    ex = -100;
  }
  LOGF_F[0] = x;
  ex += (LOGF_W[0] >>> 23) - 126;
  LOGF_W[0] = (LOGF_W[0] & 0x7fffff) | (126 << 23);
  x = LOGF_F[0];
  if (x <= LOGF_SQRT1_2) {
    x = x + x;
    ex -= 1;
  }
  x = fround(x - 1);
  const P = LOGF_P, Q = LOGF_Q;
  const num = fmaf(fmaf(fmaf(fmaf(fmaf(P[4], x, P[3]), x, P[2]), x, P[1]), x, P[0]), x, 0);
  const den = fmaf(fmaf(fmaf(fmaf(fmaf(Q[5], x, Q[4]), x, Q[3]), x, Q[2]), x, Q[1]), x, Q[0]);
  return fmaf(ex, LOGF_LN2, fround(num / den));
}
