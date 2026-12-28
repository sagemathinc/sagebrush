//! exp, expm1, log1p, and sine and cosine of small arguments, in plain doubles. Where an argument is
//! known better than one double, it comes as a head and a small tail that is added in the correction term.

pub(crate) use crate::dd::{two_sum, Dw};
use crate::tables::*;
pub(crate) use sagebrush_glibm::{log, pow};

pub(crate) const NAN: f64 = f64::NAN;
pub(crate) const INF: f64 = f64::INFINITY;

/// 2^k for -1022 <= k <= 1023
fn pow2(k: i32) -> f64 {
    f64::from_bits(((1023 + k) as u64) << 52)
}
/// v 2^k, rounded at most once (v an ordinary number or 0)
pub(crate) fn scale(v: f64, k: i32) -> f64 {
    if k > 1000 {
        v * pow2(1000) * pow2((k - 1000).min(1000))
    } else if k < -900 {
        // (the first step stays normal for every k at which the second gives more than 0)
        v * pow2((k + 200).max(-1000)) * pow2(-200)
    } else {
        v * pow2(k)
    }
}
fn horner(x: f64, c: &[f64]) -> f64 {
    c.iter().rev().fold(0.0, |s, &a| s * x + a)
}
/// 1/2!, 1/3!, ..., 1/19!
const FACT: [f64; 18] = {
    let mut f = [0.5; 18];
    let mut n = 2.0;
    let mut i = 1;
    // (19! = 2^16 times a 41-bit number: every n! here is exact, and each entry rounded once)
    while i < 18 {
        n *= (i + 2) as f64;
        f[i] = 1.0 / n;
        i += 1;
    }
    f
};
/// 1/3!, 1/5!, ... and 1/4!, 1/6!, ..., with alternating signs, for sine and cosine
const SIN: [f64; 8] = [-FACT[1], FACT[3], -FACT[5], FACT[7], -FACT[9], FACT[11], -FACT[13], FACT[15]];
const COS: [f64; 8] = [FACT[2], -FACT[4], FACT[6], -FACT[8], FACT[10], -FACT[12], FACT[14], -FACT[16]];

/// e^(x + c) = v 2^k with 0.7 < v < 2.1, for |x| <= 5000 and |c| < 2^-8:
/// x = (64 k + j) log(2)/64 + r, and Taylor's series for e^r - 1
pub(crate) fn exp_parts(x: f64, c: f64) -> (f64, i32) {
    let n = (x * INV_STEP).round_ties_even();
    // (n STEP_HI is exact and close to x, so the first difference is exact)
    let r = (x - n * STEP_HI) - n * STEP_LO + c;
    let p = r + r * r * horner(r, &FACT[..6]);
    let n = n as i32;
    let (hi, lo) = EXP2[(n & 63) as usize];
    (hi + (lo + hi * p), n >> 6)
}
/// e^(x + c), |c| < 2^-8
pub(crate) fn exp_tail(x: f64, c: f64) -> f64 {
    if x.is_nan() {
        return x;
    }
    if x.abs() > 800.0 {
        return if x > 0.0 { INF } else { 0.0 };
    }
    let (v, k) = exp_parts(x, c);
    scale(v, k)
}
pub(crate) fn exp(x: f64) -> f64 {
    exp_tail(x, 0.0)
}
/// e^x - 1: Taylor's series for |x| <= 1/2
pub(crate) fn expm1(x: f64) -> f64 {
    if x.abs() <= 0.5 {
        if x.abs() < 1e-17 {
            return x;
        }
        let x2 = x * x;
        return x + (0.5 * x2 + x * x2 * horner(x, &FACT[1..14]));
    }
    exp(x) - 1.0
}
/// log(1 + x): log(u) + (1 + x - u)/u with u = 1 + x rounded
pub(crate) fn log1p(x: f64) -> f64 {
    if x == 0.0 || x == INF {
        return x;
    }
    let (u, d) = two_sum(1.0, x);
    if u == 0.0 { -INF } else { log(u) + d / u }
}
/// log(1 + p)/p - 1 for |p| <= 2^-20, to about 2^-82 absolutely: -p/2 + p^2/3 - p^3/4
pub(crate) fn log1p_ratio(p: f64) -> f64 {
    p * (-0.5 + p * (1.0 / 3.0 - 0.25 * p))
}
/// sin(t + e) for |t| < 0.8 and a tiny e
pub(crate) fn sin_small(t: f64, e: f64) -> f64 {
    let z = t * t;
    t + (t * z * horner(z, &SIN) + e * (1.0 - 0.5 * z))
}
/// cos(t + e) for |t| < 0.8 and a tiny e
pub(crate) fn cos_small(t: f64, e: f64) -> f64 {
    let z = t * t;
    let h = 0.5 * z;
    let w = 1.0 - h;
    // ((1 - w) - h is what the rounding of w lost)
    w + (((1.0 - w) - h) + (z * z * horner(z, &COS) - t * e))
}
/// a constant of the tables, given as a head and a tail, times d (J Algorithm 7 in dd.rs)
#[inline]
pub(crate) fn times(c: (f64, f64), d: f64) -> (f64, f64) {
    let t = Dw::new(c.0, c.1).mul_f64(d);
    (t.hi, t.lo)
}
