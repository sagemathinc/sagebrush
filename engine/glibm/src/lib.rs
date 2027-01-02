//! log and pow of Arm's Optimized Routines v26.07 (math/log.c and math/pow.c,
//! MIT OR Apache-2.0 WITH LLVM-exception, Copyright (c) 2018-2025 and
//! 2018-2026 Arm Limited), ported operation for operation as
//! src/runtime/libm.ts's glibcLog/glibcPow (their F64 twin, design/mpmath-core.md §5.3), with the
//! fused multiply-adds of a GCC 15.2 -O2 -mfma build of those files: the same
//! bits as that build on 3*10^7 arguments of log and 7*10^7 of pow (NaN
//! results compared as NaN; signaling NaNs aren't told from quiet ones).
//! CPython on the reference machine calls a build of the same source.  mpmath
//! chooses some of its algorithms' parameters with float arithmetic (x ** 0.5,
//! x ** -0.5, math.log, prec ** 0.35), so these must give CPython's bits for
//! the core to give mpmath's results; the core has this one copy for every
//! target (the coordinator's ruling: no platform libm).
//!
//! Its own crate (moved unchanged from engine/mp, which re-exports it as
//! `glibm`), so that every wasm module that needs these bits links this one
//! copy: the multiprecision core, and the decision-tree kernel's entropy.  Not
//! no_std: `f64::mul_add` needs std on the pinned toolchain.

mod tables;
use tables::*;

#[inline]
fn d(bits: u64) -> f64 {
    f64::from_bits(bits)
}

#[inline]
fn fma(a: f64, b: f64, c: f64) -> f64 {
    a.mul_add(b, c)
}

/// math.log(x) (Arm's log).
pub fn log(x: f64) -> f64 {
    let b = |i: usize| d(LOG_POLY1[i]);
    if (0.9375..1.064697265625).contains(&x) {
        if x == 1.0 {
            return 0.0;
        }
        let r = x - 1.0;
        let r2 = r * r;
        let r3 = r * r2;
        let mut w = r * 134217728.0;
        let rhi = r + w - w;
        let rlo = r - rhi;
        w = rhi * rhi * b(0);
        let hi = r + w;
        let lo = r - hi + w;
        let p3 = fma(r3, b(10), fma(r2, b(9), fma(r, b(8), b(7))));
        let p2 = fma(r3, p3, fma(r2, b(6), fma(r, b(5), b(4))));
        let p = fma(r3, p2, fma(r2, b(3), fma(r, b(2), b(1))));
        let lo = fma(b(0) * rlo, rhi + r, lo);
        return fma(r3, p, lo) + hi;
    }
    let mut ix = x.to_bits();
    let top = (ix >> 48) as u32;
    if top.wrapping_sub(0x0010) >= 0x7ff0 - 0x0010 {
        if x == 0.0 {
            return f64::NEG_INFINITY;
        }
        if x == f64::INFINITY {
            return x;
        }
        if !(x > 0.0) {
            return f64::NAN;
        }
        // subnormal: normalized
        ix = (x * 4503599627370496.0).to_bits().wrapping_sub(52u64 << 52);
    }
    let tmp = ix.wrapping_sub(0x3fe6000000000000);
    let i = ((tmp >> 45) % 128) as usize;
    let k = (tmp as i64) >> 52;
    let iz = ix.wrapping_sub(tmp & (0xfffu64 << 52));
    let invc = d(LOG_TAB[2 * i]);
    let logc = d(LOG_TAB[2 * i + 1]);
    let z = f64::from_bits(iz);
    let r = fma(z, invc, -1.0);
    let kd = k as f64;
    let w = kd * d(LOG_LN2[0]) + logc;
    let hi = w + r;
    let lo0 = w - hi + r;
    let r2 = r * r;
    let a = |i: usize| d(LOG_POLY[i]);
    // (near a rounding boundary every product is fused into its sum, as in the build: glibcLog in the TS)
    let s = lo0 + kd * d(LOG_LN2[1]) + r2 * a(0) + r * r2 * (a(1) + r * a(2) + r2 * (a(3) + r * a(4)));
    if s - LOG_SLACK + hi == s + LOG_SLACK + hi {
        return s + hi;
    }
    let p = fma(r2, fma(r, a(4), a(3)), fma(r, a(2), a(1)));
    fma(r * r2, p, fma(r2, a(0), fma(kd, d(LOG_LN2[1]), lo0))) + hi
}
/// 2^-64, above the difference between log's fused and unfused sums
const LOG_SLACK: f64 = 1.0 / 18446744073709551616.0;

const INVLN2N: f64 = 1.4426950408889634 * 128.0;
const NEGLN2HIN: f64 = -0.005415212348111709;
const NEGLN2LON: f64 = -1.2864023111638346e-14;
const SHIFT: f64 = 6755399441055744.0; // 0x1.8p52

/// a b - p for p = a b rounded, exactly (Dekker: without a hardware fma, as in
/// WebAssembly, much faster than mul_add)
#[inline(always)]
fn prod_err(a: f64, b: f64, p: f64) -> f64 {
    let ca = 134217729.0 * a;
    let ah = ca - (ca - a);
    let al = a - ah;
    let cb = 134217729.0 * b;
    let bh = cb - (cb - b);
    let bl = b - bh;
    ah * bh - p + ah * bl + al * bh + al * bl
}
/// a b + c, with one rounding where FUSED
#[inline(always)]
fn madd<const FUSED: bool>(a: f64, b: f64, c: f64) -> f64 {
    if FUSED {
        fma(a, b, c)
    } else {
        a * b + c
    }
}
const TWO_M50: f64 = 1.0 / (1u64 << 50) as f64;
const TWO_M58: f64 = 1.0 / (1u64 << 58) as f64;
const TWO_M83: f64 = TWO_M50 / (1u64 << 33) as f64;

/// (log(x) hi, tail, err) for pow, x > 0 finite: the sum is within err of
/// the one with every step fused (FUSED: that one, err 0).  Those steps move q
/// (0.66..0.68) by at most 2^-52, lo by three roundings of its size (below |ar3| +
/// 2^-33): the product ar3 q and the sum it enters, and the fused sum's one; and
/// lo1 by less than 2^-83.
#[inline(always)]
fn pow_log<const FUSED: bool>(x: f64) -> (f64, f64, f64) {
    let mut ix = x.to_bits();
    if x < 2.2250738585072014e-308 {
        ix = (x * 4503599627370496.0).to_bits().wrapping_sub(52u64 << 52);
    }
    let tmp = ix.wrapping_sub(0x3fe6955500000000);
    let i = ((tmp >> 45) % 128) as usize;
    let k = (tmp as i64) >> 52;
    let iz = ix.wrapping_sub(tmp & (0xfffu64 << 52));
    let z = f64::from_bits(iz);
    let kd = k as f64;
    let (invc, logc, logctail) = (d(POW_INVC[i]), d(POW_LOGC[i]), d(POW_LOGCTAIL[i]));
    let a = |i: usize| d(POW_A[i]);
    let zc = z * invc;
    let r = zc - 1.0 + prod_err(z, invc, zc); // exact
    let t1 = kd * d(POW_LN2[0]) + logc;
    let t2 = t1 + r;
    let lo1 = madd::<FUSED>(kd, d(POW_LN2[1]), logctail);
    let lo2 = t1 - t2 + r;
    let ar = a(0) * r;
    let ar2 = r * ar;
    let ar3 = r * ar2;
    let hi = t2 + ar2;
    let lo3 = prod_err(ar, r, ar2);
    let lo4 = t2 - hi + ar2;
    let q2 = madd::<FUSED>(ar2, madd::<FUSED>(r, a(6), a(5)), madd::<FUSED>(r, a(4), a(3)));
    let q = madd::<FUSED>(ar2, q2, madd::<FUSED>(r, a(2), a(1)));
    let lo = madd::<FUSED>(ar3, q, lo1 + lo2 + lo3 + lo4);
    let y = hi + lo;
    let err = if FUSED { 0.0 } else { ar3.abs() * TWO_M50 + TWO_M83 };
    (y, hi - y + lo, err)
}

fn exp_tab(i: usize) -> (f64, u64) {
    let tail = (EXP_TAB[4 * i] as u64) << 32 | EXP_TAB[4 * i + 1] as u64;
    let sbits = (EXP_TAB[4 * i + 2] as u64) << 32 | EXP_TAB[4 * i + 3] as u64;
    (f64::from_bits(tail), sbits)
}

/// sign * exp(x + xtail), for pow; None where the fused steps have to answer
/// (never if FUSED): err bounds what they could move x + xtail by.
#[inline(always)]
fn pow_exp<const FUSED: bool>(x: f64, xtail: f64, neg: bool, err: f64) -> Option<f64> {
    let abstop = ((x.to_bits() >> 52) & 0x7ff) as u32;
    // (tiny x, or a result near or past the ends of the range)
    if !FUSED && (abstop < 0x3c9 || !(x.abs() < 700.0)) {
        return None;
    }
    let mut big = false;
    if !(0x3c9..0x408).contains(&abstop) {
        if abstop < 0x3c9 {
            let one = 1.0 + x;
            return Some(if neg { -one } else { one });
        }
        if abstop >= 0x409 {
            return Some(if x < 0.0 {
                if neg {
                    -0.0
                } else {
                    0.0
                }
            } else if neg {
                f64::NEG_INFINITY
            } else {
                f64::INFINITY
            });
        }
        big = FUSED; // (specialcase; below 700 the scale is a normal number)
    }
    let kd0 = madd::<FUSED>(INVLN2N, x, SHIFT);
    let ki = kd0.to_bits();
    let kd = kd0 - SHIFT;
    if !FUSED && (INVLN2N * x - kd).abs() > 0.4999 {
        return None; // (the fused steps may round it the other way)
    }
    let r = madd::<FUSED>(kd, NEGLN2LON, x + kd * NEGLN2HIN) + xtail;
    let (tail, tbits) = exp_tab((ki % 128) as usize);
    let sign_bias: u64 = if neg { 0x800 << 7 } else { 0 };
    let top = ki.wrapping_add(sign_bias) << 45;
    let sbits = tbits.wrapping_add(top);
    let c = |i: usize| d(EXP_POLY[i]);
    let r2 = r * r;
    let t2 = madd::<FUSED>(r2, madd::<FUSED>(r, c(1), c(0)), tail + r);
    let tmp = madd::<FUSED>(r2 * r2, madd::<FUSED>(r, c(3), c(2)), t2);
    if big {
        if ki & 0x80000000 == 0 {
            let scale = f64::from_bits(sbits.wrapping_sub(1009u64 << 52));
            return Some(2f64.powi(1009) * fma(scale, tmp, scale));
        }
        let sbits = sbits.wrapping_add(1022u64 << 52);
        let scale = f64::from_bits(sbits);
        let mut y = scale + scale * tmp;
        if y.abs() < 1.0 {
            let one = if y < 0.0 { -1.0 } else { 1.0 };
            let mut lo = scale - y + scale * tmp;
            let hi = one + y;
            lo = one - hi + y + lo;
            y = hi + lo - one;
            if y == 0.0 {
                y = f64::from_bits(sbits & 0x8000000000000000);
            }
        }
        return Some(f64::from_bits(1u64 << 52) * y); // 0x1p-1022
    }
    let scale = f64::from_bits(sbits);
    if FUSED {
        return Some(fma(scale, tmp, scale));
    }
    // tmp is within dd of the fused steps' (r and tmp are below 2^-8: a few roundings of 2^-61, below 2^-58)
    let dd = scale * (TWO_M58 + err);
    let m = scale * tmp;
    let s = scale + m;
    let e = scale - s + m + prod_err(scale, tmp, m);
    let low = s + (e - dd);
    if low == s + (e + dd) {
        Some(low)
    } else {
        None
    }
}

/// sign * x ** y, x > 0, with every step fused that the build fuses, but for
/// the exact products (kd ln2hi, kd negln2hi).
#[cold]
#[inline(never)]
fn pow_fused(x: f64, y: f64, neg: bool) -> f64 {
    let (hi, lo, _) = pow_log::<true>(x);
    let ehi = y * hi;
    let elo = fma(y, lo, fma(y, hi, -ehi));
    pow_exp::<true>(ehi, elo, neg, 0.0).unwrap_or(f64::NAN)
}

/// 0: y is not an integer, 1: odd, 2: even.
fn checkint(y: f64) -> u32 {
    if !y.is_finite() || y.trunc() != y {
        return 0;
    }
    if y.abs() >= 9007199254740992.0 {
        return 2;
    }
    if y % 2.0 != 0.0 {
        1
    } else {
        2
    }
}

/// x ** y (Arm's pow, C semantics).
pub fn pow(x: f64, y: f64) -> f64 {
    let mut x = x;
    let mut neg = false;
    let topx = (x.to_bits() >> 52) as u32;
    let topy = (y.to_bits() >> 52) as u32;
    if topx.wrapping_sub(0x001) >= 0x7ff - 0x001 || (topy & 0x7ff).wrapping_sub(0x3be) >= 0x43e - 0x3be {
        if y == 0.0 || !y.is_finite() {
            if y == 0.0 {
                return 1.0;
            }
            if x == 1.0 {
                return 1.0;
            }
            if x.is_nan() || y.is_nan() {
                return x + y;
            }
            if x.abs() == 1.0 {
                return 1.0;
            }
            if (x.abs() < 1.0) == (y > 0.0) {
                return 0.0;
            }
            return y * y;
        }
        if x == 0.0 || !x.is_finite() {
            let mut x2 = x * x;
            if x.to_bits() >> 63 != 0 && checkint(y) == 1 {
                x2 = -x2;
            }
            return if y < 0.0 { 1.0 / x2 } else { x2 };
        }
        if x < 0.0 {
            let yint = checkint(y);
            if yint == 0 {
                return f64::NAN;
            }
            if yint == 1 {
                neg = true;
            }
            x = -x;
        }
        let ty = topy & 0x7ff;
        if ty.wrapping_sub(0x3be) >= 0x43e - 0x3be {
            if x == 1.0 {
                return if neg { -1.0 } else { 1.0 };
            }
            if ty < 0x3be {
                return if x > 1.0 { 1.0 + y } else { 1.0 - y };
            }
            return if (x > 1.0) == (y > 0.0) { f64::INFINITY } else { 0.0 };
        }
    }
    let (hi, lo, err) = pow_log::<false>(x);
    let ehi = y * hi;
    let elo = y * lo + prod_err(y, hi, ehi);
    match pow_exp::<false>(ehi, elo, neg, y.abs() * err) {
        Some(r) => r,
        None => pow_fused(x, y, neg),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_cases() {
        assert_eq!(pow(4.0, 0.5), 2.0);
        assert_eq!(pow(2.0, 10.0), 1024.0);
        assert_eq!(pow(9.0, -0.5), 1.0 / 3.0);
        assert_eq!(log(1.0), 0.0);
        assert_eq!(log(std::f64::consts::E), 1.0);
        assert!(pow(-8.0, 1.0 / 3.0).is_nan());
    }

    /// Arguments whose last bit is decided by the steps GCC fuses in Arm's files.
    #[test]
    fn fused_steps() {
        for (x, y, want) in [
            (0x3ff15649f003b498, 0x40b98fc853fd6c9e, 0x6f49d1f9d2437be9u64),
            (0x3fee706bc776de6d, 0x40cac2d35f684aac, 0x0226bc27fe1f5242),
            (0x3fef60f93be77703, 0x40e06c9e0af659b9, 0x0479e2883d4e0a46),
            (0x3ff2b62ec5a0e5ef, 0xc0b07a459385ac96, 0x0462e5f322aaa0f8),
        ] {
            assert_eq!(pow(d(x), d(y)).to_bits(), want);
        }
        for (x, want) in [
            (0x400f985ca7b87d7a, 0x3ff5fa1cb239a92au64),
            (0x40011fd116e14eb2, 0x3fe85a9233f065da),
            (0x40af1c941c720944, 0x402094480a7b3d54),
        ] {
            assert_eq!(log(d(x)).to_bits(), want);
        }
    }
}
