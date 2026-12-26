//! The functions of one variable, the losses, radian, and sums of exponentials.

use crate::elem::*;
use crate::tables::{ARCSEC, DEG, LN2};
use crate::turns::{sin_half, split};

/// (e^x - 1)/x.
pub fn exprel(x: f64) -> f64 {
    if x == 0.0 {
        return 1.0;
    }
    if x > 700.0 {
        // (e^x may overflow where e^x/x does not)
        if x > 800.0 {
            return INF;
        }
        let (v, k) = exp_parts(x, 0.0);
        return scale(v / x, k);
    }
    expm1(x) / x
}
/// cos x - 1 = -2 sin^2(x/2). NaN at the infinities.
pub fn cosm1(x: f64) -> f64 {
    let x = x.abs();
    if !x.is_finite() {
        return NAN;
    }
    if x < 1e-300 {
        return 0.0;
    }
    let s = sin_half(1.0, x);
    0.0 - (2.0 * s) * s
}
/// log(1 + x) - x. -inf at -1 and at +inf, NaN below -1.
pub fn log1pmx(x: f64) -> f64 {
    if x == 0.0 {
        return 0.0;
    }
    if x == INF {
        return -INF;
    }
    if !(-0.5..=1.0).contains(&x) {
        return log1p(x) - x;
    }
    // with s = x/(2+x), log(1+x) = 2 (s + s^3/3 + ...) and 2 s - x = -s x
    let s = x / (2.0 + x);
    let z = s * s;
    let mut p = 0.0;
    for k in (1..=17).rev() {
        p = p * z + 1.0 / (2 * k + 1) as f64;
    }
    0.0 - s * (x - 2.0 * z * p)
}
/// log(1 - e^x) for x <= 0.
pub fn log1mexp(x: f64) -> f64 {
    if x > 0.0 {
        NAN
    } else if x > -LN2 {
        log(-expm1(x))
    } else {
        log1p(-exp(x))
    }
}
/// log(1 + e^x).
pub fn softplus(x: f64) -> f64 {
    if x > 0.0 { x + log1p(exp(-x)) } else { log1p(exp(x)) }
}
/// log(e^a + e^b).
pub fn logaddexp(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        return NAN;
    }
    if a == b {
        return a + LN2;
    }
    // the smaller less the larger, exactly
    let (m, x) = if a > b { (a, b) } else { (b, a) };
    let (d, e) = two_sum(x, -m);
    above(m, exp_tail(d, e), 0.0)
}
/// m + log(1 + s + r) for s >= 0 and an r that is at most a rounding error of s. The logarithm may be twice
/// as large as the result, so what it loses is kept until the last addition.
fn above(m: f64, s: f64, r: f64) -> f64 {
    if s == 0.0 {
        // (m may be infinite here; + 0 for m = -0, as the sum is above 1)
        return m + 0.0;
    }
    let (u, d) = two_sum(1.0, s);
    let (v, e) = two_sum(m, log(u));
    v + (e + (d + r) / u)
}
/// The terms of `logsumexp` are added up multiplied by 2^SHIFT: next to a largest argument 0 their sum may
/// be a subnormal number, and must then be rounded once, not in every term.
const SHIFT: i32 = 200;
/// log(sum of e^a_i); -inf for an empty list.
pub fn logsumexp(a: &[f64]) -> f64 {
    let mut m = -INF;
    let mut at = 0;
    for (i, &x) in a.iter().enumerate() {
        if i % 4096 == 0 {
            sagebrush_interrupt::check();
        }
        if x.is_nan() {
            return NAN;
        }
        if x > m {
            (m, at) = (x, i);
        }
    }
    if m.is_infinite() {
        return m;
    }
    // the terms other than the largest, relative to it; what each addition loses is added up apart
    // (Algorithm 4.1 of Ogita, Rump, Oishi). Terms below e^-800 = 2^-1154 don't show, 2^64 of them neither.
    let (mut s, mut lost) = (0.0, 0.0);
    for (i, &x) in a.iter().enumerate() {
        if i % 4096 == 0 {
            sagebrush_interrupt::check();
        }
        if i != at {
            let (d, e) = two_sum(x, -m);
            if d >= -800.0 {
                let (v, k) = exp_parts(d, e);
                let (t, e) = two_sum(s, scale(v, k + SHIFT));
                s = t;
                lost += e;
            }
        }
    }
    let (s, r) = two_sum(s, lost);
    above(m, scale(s, -SHIFT), scale(r, -SHIFT))
}
/// x log y, and 0 for x = 0 unless y is NaN.
pub fn xlogy(x: f64, y: f64) -> f64 {
    if x == 0.0 && !y.is_nan() { 0.0 } else { x * log(y) }
}
/// x log(1 + y), and 0 for x = 0 unless y is NaN.
pub fn xlog1py(x: f64, y: f64) -> f64 {
    if x == 0.0 && !y.is_nan() { 0.0 } else { x * log1p(y) }
}
/// The sign of Gamma(x): NaN at -1, -2, ... and -inf, the sign of the zero at 0.
pub fn gammasgn(x: f64) -> f64 {
    if x.is_nan() || x > 0.0 {
        return if x.is_nan() { x } else { 1.0 };
    }
    if x == 0.0 {
        return 1f64.copysign(x);
    }
    let f = x.floor();
    if f == x {
        NAN
    } else if f % 2.0 == 0.0 {
        1.0
    } else {
        -1.0
    }
}
/// The nearest integer, halves to the even one. As in SciPy a negative number that rounds to zero gives +0.
pub fn round(x: f64) -> f64 {
    if x == 0.0 { x } else { x.round_ties_even() + 0.0 }
}
/// Huber's loss: r^2/2 for |r| <= delta, else delta (|r| - delta/2); inf for delta < 0.
pub fn huber(delta: f64, r: f64) -> f64 {
    let a = r.abs();
    if delta < 0.0 {
        INF
    } else if a <= delta {
        (0.5 * a) * a
    } else {
        delta * (a - 0.5 * delta)
    }
}
/// delta^2 (sqrt(1 + (r/delta)^2) - 1); inf for delta < 0, 0 for delta = 0 or r = 0.
pub fn pseudo_huber(delta: f64, r: f64) -> f64 {
    let a = r.abs();
    if delta < 0.0 {
        INF
    } else if delta == 0.0 || a == 0.0 {
        0.0
    } else if a <= delta {
        // r^2/(1 + sqrt(1 + v^2))
        let v = a / delta;
        a * (a / (1.0 + (1.0 + v * v).sqrt()))
    } else {
        // the same with r^2 = (delta r) (r/delta) and the root divided by r/delta
        let w = delta / a;
        delta * (a / (w + (1.0 + w * w).sqrt()))
    }
}

/// d degrees, m minutes and s seconds in radians.
pub fn radian(d: f64, m: f64, s: f64) -> f64 {
    let all = [d, m, s];
    if all.iter().any(|x| !x.is_finite()) {
        return d + m + s;
    }
    let (plus, minus) = (all.iter().any(|&x| x > 0.0), all.iter().any(|&x| x < 0.0));
    if plus && minus {
        return seconds(&[(d, 3600), (m, 60), (s, 1)]);
    }
    if !plus && !minus {
        return d + m + s;
    }
    // no cancellation; the sign apart, as each part may underflow
    let t = d.abs() + (m.abs() + s.abs() / 60.0) / 60.0;
    let v = if t.is_finite() { DEG.0 * t } else { seconds(&[(d.abs(), 3600), (m.abs(), 60), (s.abs(), 1)]) };
    if minus { -v } else { v }
}
const LIMBS: usize = 35;
/// (the sum of k x over the pairs) seconds of arc: the sum is exact, an integer times 2^-1074
fn seconds(terms: &[(f64, u64)]) -> f64 {
    let mut sum = [[0u64; LIMBS]; 2];
    for &(x, k) in terms {
        let (m, e) = split(x.abs());
        let at = (e + 1074) as usize;
        // (below 2^53 * 2^12, and 63 more places)
        let v = (m as u128 * k as u128) << (at % 64);
        let a = &mut sum[usize::from(x < 0.0)];
        let mut carry = v;
        for w in a[at / 64..].iter_mut() {
            if carry == 0 {
                break;
            }
            let t = *w as u128 + (carry as u64) as u128;
            *w = t as u64;
            carry = (carry >> 64) + (t >> 64);
        }
    }
    let [p, n] = sum;
    let negative = p.iter().rev().lt(n.iter().rev());
    let (big, small) = if negative { (n, p) } else { (p, n) };
    let mut r = [0u64; LIMBS];
    let mut borrow = false;
    for i in 0..LIMBS {
        let (t, b1) = big[i].overflowing_sub(small[i]);
        let (t, b2) = t.overflowing_sub(borrow as u64);
        r[i] = t;
        borrow = b1 || b2;
    }
    let Some(top) = r.iter().rposition(|&w| w != 0) else { return 0.0 };
    let s = r[top].leading_zeros();
    let next = if top > 0 { r[top - 1] } else { 0 };
    let head = if s == 0 { r[top] } else { r[top] << s | next >> (64 - s) };
    let v = scale(head as f64 * ARCSEC, 64 * top as i32 - s as i32 - 1074);
    if negative { -v } else { v }
}
