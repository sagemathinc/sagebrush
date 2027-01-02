//! 2F1 at a real z < 1 (or terminating, or z = 1) and 1F1, in ball
//! arithmetic with proved tails, and in double-double arithmetic with an error bound.  Parameters are exact.
//!
//! Tails.  For a series with |t_(j+1)/t_j| <= r_j, r_j decreasing, once
//! r_k <= 0.74 the terms from t_(k+1) on add up to at most 4 |t_(k+1)|, and
//! sum j |t_j| to at most (k+1) 4 |t_(k+1)| + 16 |t_(k+1)| (sum_i i q^i <= q/(1-q)^2 < 16).
use crate::dd::{two_sum, Dd};
use crate::num::*;
use crate::poll::{stopping, stride};
use sagebrush_ball::{Ball, Mag};

pub enum Val {
    Fin(Ball),
    /// infinite, with this sign
    Inf(i32),
    Complex,
    TooLong,
    /// a precision failure: try again with more
    Again,
}

/// What an attempt may cost that has a slower way behind it: terms, each counted 1 + bits/512 times (about 1 us each).
pub const TRY: f64 = 1.25e5;
/// The work still allowed (infinite where there is no other way).
pub type Left = std::cell::Cell<f64>;
fn spend(w: &Left, terms: f64, bits: u64) -> bool {
    w.set(w.get() - terms * (1.0 + bits as f64 / 512.0));
    w.get() > 0.0
}

fn f(b: &Ball) -> f64 {
    b.to_f64_approx()
}

/// sum (a)_k (b)_k / ((c)_k k!) z^k and z times its derivative.  b = None: 1F1.
/// Converges for |z| <= 1/2 or b = None; otherwise a or b must be a nonpositive integer.
fn series(a: &Ball, b: Option<&Ball>, c: &Ball, z: &Ball, p: u64, w: &Left) -> Option<(Ball, Ball)> {
    let wp = p + 32;
    let (fa, fb, fc, fz) = (f(a), b.map_or(0.0, f), f(c), z.upper_abs());
    let fz = fz.to_dyadic().map_or(f64::INFINITY, |(m, e)| Ball::exact(m, e).to_f64_approx() * (1.0 + 1e-12));
    // Terms are counted up to 2^53.  The bound r of two terms' ratio, below, falls with j: if it isn't small enough there, no
    // count is, unless the series ends.
    let ratio = |j: f64| {
        let r = fz * (1.0 + (fa - fc).abs() / (j + fc)) * (1.0 + 1e-9);
        r * if b.is_some() { 1.0 + (fb - 1.0).abs() / (j + 1.0) } else { 1.0 / (j + 1.0) }
    };
    let last = 9007199254740992.0;
    if !(last + fc > 1.0 && ratio(last) < 0.74) && !is_nonpos_int(a) && !b.is_some_and(is_nonpos_int) {
        return None;
    }
    let ask = stride(wp, 256) as i64;
    let mut t = Ball::one();
    let mut s = Ball::one();
    let mut d = Ball::zero();
    for k in 0.. {
        if k % ask == 0 {
            if stopping() || !spend(w, ask as f64, wp) {
                return None;
            }
        }
        let mut n = addi(a, k).mul(z, wp);
        if let Some(b) = b {
            n = n.mul(&addi(b, k), wp);
        }
        t = t.mul(&n, wp).div(&addi(c, k).mul_i64(k + 1, wp), wp)?;
        if is_zero(&t) {
            return Some((s, d)); // (terminating)
        }
        s = s.add(&t, wp);
        d = d.add(&t.mul_i64(k + 1, wp), wp);
        // (a+j)/(c+j) and (b+j)/(j+1), j > k, bounded by decreasing functions of j
        let j = (k + 1) as f64;
        if j + fc > 1.0 {
            if ratio(j) < 0.74 {
                let u = t.upper_abs();
                // the terms after t: r |t| (1 + r + ...) <= 4 |t|
                let small = u.mul_u64(4 * (k as u64 + 1) + 16);
                if small.le_pow2(-(wp as i64)) || small.mul_2exp(wp as i64) <= s.lower_abs() && small.mul_2exp(wp as i64) <= d.lower_abs() {
                    return Some((s.add_error(u.mul_u64(4)), d.add_error(small)));
                }
            }
        }
    }
    None
}

/// F(a, b; c; z), c not a nonpositive integer.
pub fn f21(a: &Ball, b: &Ball, c: &Ball, z: &Ball, p: u64, w: &Left) -> Val {
    let wrap = |x: Option<(Ball, Ball)>| x.map_or(Val::TooLong, |v| Val::Fin(v.0));
    if is_zero(z) {
        return Val::Fin(Ball::one());
    }
    let half = Ball::one().mul_2exp(-1);
    if is_nonpos_int(a) || is_nonpos_int(b) {
        return wrap(series(a, Some(b), c, z, p, w));
    }
    if z.is_negative() {
        if addx(z, &half).lower().0 >= sagebrush_bigint::BigInt::from(0) {
            return wrap(series(a, Some(b), c, z, p, w));
        }
        // F(a,b;c;z) = (1-z)^-a F(a, c-b; c; z/(z-1)) (DLMF 15.8.1)
        let y = subx(&Ball::one(), z);
        let Some(pw) = pow(&y, &a.neg(), p) else { return Val::Again };
        let cb = subx(c, b);
        // (1 - zz = 1/y is what the steps below need exactly small)
        let (Some(zz), Some(v)) = (z.neg().div(&y, p + 1100), y.recip(p + 1100)) else { return Val::Again };
        let r = if is_nonpos_int(&cb) { wrap(series(a, Some(&cb), c, &zz, p, w)) } else { inside(a, &cb, c, &zz, &v, p, w) };
        return match r {
            Val::Fin(v) => Val::Fin(v.mul(&pw, p)),
            o => o,
        };
    }
    let v = subx(&Ball::one(), z);
    if v.is_negative() {
        // Euler: (1-z)^(c-a-b) F(c-a, c-b; c; z) (DLMF 15.8.1), real when that ends and the power is a whole one
        let (ca, cb, e) = (subx(c, a), subx(c, b), subx(&subx(c, a), b));
        return match to_i64(&e) {
            Some(e) if is_nonpos_int(&ca) || is_nonpos_int(&cb) => match (series(&ca, Some(&cb), c, z, p, w), v.pow_i64(e, p)) {
                (None, _) => Val::TooLong,
                (Some(s), Some(y)) => Val::Fin(s.0.mul(&y, p)),
                _ => Val::Again,
            },
            _ => Val::Complex,
        };
    }
    if is_zero(&v) {
        let d = subx(&subx(c, a), b);
        if d.is_positive() {
            // DLMF 15.4.20
            return match gamma_ratio(&[c.clone(), d], &[subx(c, a), subx(c, b)], &Ball::zero(), p) {
                GammaRatio::Value(v) => Val::Fin(v),
                GammaRatio::Zero => Val::Fin(Ball::zero()),
                _ => Val::TooLong,
            };
        }
        // DLMF 15.4.21, 15.4.23: the sign of Gamma(c)/(Gamma(a) Gamma(b))
        let mut s = 1;
        for x in [a, b, c] {
            match lgam(x, 64) {
                Some((t, _)) => s *= t,
                None => return Val::TooLong,
            }
        }
        return Val::Inf(s);
    }
    inside(a, b, c, z, &v, p, w)
}

/// F(a, b; c; z) for 0 < z < 1, v = 1 - z: the series at 0 up to z = 1/2,
/// then Taylor series at z0 = 1/2, 3/4, 7/8, ..., of
///   z(1-z) F'' + (c - (a+b+1) z) F' - a b F = 0 (DLMF 15.10.1).
/// With F(z0 + h) = sum u_k, u_k = c_k h^k, rho = h/(1-z0) <= 1/2 and Q = c - (a+b+1) z0,
///   u_(k+2) = [-(k+1) rho (k (1-2 z0) + Q) u_(k+1) + rho h (k+a)(k+b) u_k] / ((k+2)(k+1) z0),
/// so |u_(k+2)| <= A_k |u_(k+1)| + B_k |u_k| with
///   A_k = rho ((2 z0 - 1) + |Q|/(k+2)) / z0,  B_k = rho h (1+|a|/k)(1+|b|/k) / z0,
/// both decreasing in k.  Once A_K/q + B_K/q^2 <= 1 with q = 3/4,
/// |u_j| <= M q^(j-K) for j >= K, M = max(|u_K|, |u_(K+1)|/q), by induction, and
/// the terms from u_K on give at most 4 M in F and (4 K + 12) M in h F'.
/// (As z0 >= 1/2 and rho <= 1/2: A -> at most 1/2, B -> at most rho^2 (1-z0)/z0 <= 1/4 there,
/// and A/q + B/q^2 stays below 1 in the limit for every z0 = 1 - 2^-j, so K exists.)
fn inside(a: &Ball, b: &Ball, c: &Ball, z: &Ball, v: &Ball, p: u64, w: &Left) -> Val {
    let wp = p + 32;
    let half = Ball::one().mul_2exp(-1);
    if subx(z, &half).upper().0 <= sagebrush_bigint::BigInt::from(0) {
        return series(a, Some(b), c, z, p, w).map_or(Val::TooLong, |v| Val::Fin(v.0));
    }
    let Some((mut y, d)) = series(a, Some(b), c, &half, wp, w) else { return Val::TooLong };
    let mut dy = d.mul_2exp(1); // F'(1/2)
    let (fa, fb) = (f(a).abs(), f(b).abs());
    let ab1 = addi(&addx(a, b), 1);
    let mut j = 1i64; // 1 - z0 = 2^-j
    loop {
        let gapw = Ball::one().mul_2exp(-j);
        let z0 = subx(&Ball::one(), &gapw);
        // the last step when v >= 2^-j / 2
        let gap = subx(v, &gapw.mul_2exp(-1));
        let last = !gap.is_negative();
        let h = if last { gapw.sub(v, EXACT) } else { gapw.mul_2exp(-1) };
        let rho = h.mul_2exp(j);
        let q = subx(c, &ab1.mul(&z0, EXACT));
        let m = subx(&Ball::one(), &z0.mul_2exp(1)); // 1 - 2 z0
        let (fr, fz0, fq, fh) = (f(&rho).min(0.5) * (1.0 + 1e-9), f(&z0), f(&q).abs(), f(&h));
        let mut u0 = y.clone();
        let mut u1 = dy.mul(&h, wp);
        let (mut s, mut t) = (Ball::zero(), Ball::zero());
        let falls = |k: f64| {
            let ca = fr * ((2.0 * fz0 - 1.0) + fq / (k + 2.0)) / fz0;
            let cb = fr * fh * (1.0 + fa / k) * (1.0 + fb / k) / fz0;
            ca / 0.75 + cb / 0.5625 < 0.999
        };
        // (up to there (k+1)(k+2) is a 64-bit number)
        if !falls(2147483648.0) {
            return Val::TooLong;
        }
        let ask = stride(wp, 1024).div_ceil(16) as i64;
        let mut k = 0i64;
        loop {
            // u0 = u_k, u1 = u_(k+1)
            if k >= 1 && falls(k as f64) {
                let mm = u0.upper_abs().max(u1.upper_abs().mul_u64(2));
                let tail = mm.mul_u64(4 * k as u64 + 12);
                let goal = s.lower_abs().max(t.lower_abs()).max(Mag::pow2(-1100));
                if tail.mul_2exp(wp as i64) <= goal {
                    s = s.add_error(mm.mul_u64(4));
                    t = t.add_error(tail);
                    break;
                }
            }
            if k % ask == 0 {
                if stopping() || !spend(w, 2.0 * ask as f64, wp) {
                    return Val::TooLong;
                }
            }
            s = s.add(&u0, wp);
            t = t.add(&u0.mul_i64(k, wp), wp);
            let e1 = m.mul_i64(k, EXACT).add(&q, EXACT).mul(&rho, wp).mul(&u1, wp).mul_i64(k + 1, wp);
            let e0 = addi(a, k).mul(&addi(b, k), wp).mul(&rho, wp).mul(&h, wp).mul(&u0, wp);
            let Some(u2) = e0.sub(&e1, wp).div(&z0.mul_i64((k + 2) * (k + 1), EXACT), wp) else { return Val::Again };
            u0 = std::mem::replace(&mut u1, u2);
            k += 1;
        }
        y = s;
        if last {
            return Val::Fin(y);
        }
        let Some(n) = t.div(&h, wp) else { return Val::Again };
        dy = n;
        j += 1;
        if j > 4000 {
            return Val::TooLong;
        }
    }
}

/// Whether F(a, b; c; z) is real for z > 1: it ends, or Euler's transformation (in f21) does with a whole power.
pub fn real_beyond_1(a: &Ball, b: &Ball, c: &Ball) -> bool {
    let (ca, cb) = (subx(c, a), subx(c, b));
    is_nonpos_int(a) || is_nonpos_int(b) || (is_nonpos_int(&ca) || is_nonpos_int(&cb)) && is_int(&subx(&ca, b))
}

/// 1F1(a; c; x), c not a nonpositive integer; Kummer's transformation for x < 0.
pub fn f11(a: &Ball, c: &Ball, x: &Ball, p: u64, w: &Left) -> Val {
    let r = if x.is_negative() && !is_nonpos_int(a) {
        let Some(e) = x.exp(p) else { return Val::Again };
        series(&subx(c, a), None, c, &x.neg(), p, w).map(|v| v.0.mul(&e, p))
    } else {
        series(a, None, c, x, p, w).map(|v| v.0)
    };
    r.map_or(Val::TooLong, Val::Fin)
}

// ---------------------------------------------------------------- double-double versions
//
// The same series with a running bound of the error, itself in ordinary
// doubles: EPS bounds the relative error of one term's few operations (each
// is below 2^-102).  Tails are cut below 2^-108 of the sum and counted in the
// error.  A value whose error isn't small enough is left to the ball versions.

/// 2^-99
const EPS: f64 = 1.5777218104420236e-30;
/// 2^-108
const CUT: f64 = 3.0814879110195774e-33;

/// sum (a)_k (b)_k / ((c)_k k!) z^k, z times its derivative, and bounds of their errors.
pub fn series_dd(a: Dd, b: Option<Dd>, c: Dd, z: Dd) -> Option<(Dd, Dd, f64, f64)> {
    let (mut t, mut s, mut d) = (Dd::ONE, Dd::ONE, Dd::ZERO);
    // (bounds of sum k |t_k| and sum k^2 |t_k|)
    let (mut es, mut ed) = (1.0f64, 0.0f64);
    let fz = z.hi.abs();
    for k in 0..400u32 {
        let kd = Dd::new(k as f64);
        let j = k as f64 + 1.0;
        let mut n = a.add(kd).mul(z);
        if let Some(b) = b {
            n = n.mul(b.add(kd));
        }
        t = t.mul(n).div(c.add(kd).mul(Dd::new(j)));
        if t.is_zero() {
            return Some((s, d, es * EPS, ed * EPS));
        }
        s = s.add(t);
        d = d.add(t.mul(Dd::new(j)));
        let u = t.hi.abs();
        es += (j + 1.0) * u;
        ed += (j + 1.0) * j * u;
        if j + c.hi > 1.0 {
            let mut r = fz * (1.0 + (a.hi - c.hi).abs() / (j + c.hi));
            r *= if let Some(b) = b { 1.0 + (b.hi - 1.0).abs() / (j + 1.0) } else { 1.0 / (j + 1.0) };
            let tail = u * (4.0 * j + 16.0);
            if r < 0.74 && tail <= CUT * s.hi.abs().min(d.hi.abs()) {
                return Some((s, d, es * EPS + 4.0 * u, ed * EPS + tail));
            }
        }
        if !u.is_finite() {
            return None;
        }
    }
    None
}

/// As `inside`: F(a, b; c; z) and a bound of its error, 0 < z < 1, v = 1 - z.
pub fn inside_dd(a: Dd, b: Dd, c: Dd, z: Dd, v: Dd) -> Option<(Dd, f64)> {
    if z.hi <= 0.5 {
        return series_dd(a, Some(b), c, z).map(|r| (r.0, r.2));
    }
    let (mut y, d, mut ey, ed) = series_dd(a, Some(b), c, Dd::new(0.5))?;
    let (mut dy, mut edy) = (d.scale(2.0), 2.0 * ed);
    let ab1 = a.add(b).add(Dd::ONE);
    let mut w = 0.5f64; // 1 - z0
    for _ in 0..60 {
        // (both exact as double-doubles; from w = 2^-54 on not as doubles)
        let z0 = two_sum(1.0, -w);
        let last = v.hi >= 0.5 * w;
        let h = if last { Dd::new(w).sub(v) } else { Dd::new(0.5 * w) };
        let rho = h.scale(1.0 / w);
        let q = c.sub(ab1.mul(z0));
        let m = two_sum(2.0 * w, -1.0); // 1 - 2 z0
        let (mut u0, mut u1) = (y, dy.mul(h));
        let (mut e0, mut e1) = (ey, edy * h.hi + u1.hi.abs() * EPS);
        let (mut s, mut t, mut es, mut et) = (Dd::ZERO, Dd::ZERO, 0.0f64, 0.0f64);
        let rh = rho.mul(h);
        let mut k = 0.0f64;
        loop {
            let kf = k.max(1.0);
            let ca = 0.5 * ((2.0 * z0.hi - 1.0) + q.hi.abs() / (kf + 2.0)) / z0.hi;
            let cb = 0.5 * h.hi * (1.0 + a.hi.abs() / kf) * (1.0 + b.hi.abs() / kf) / z0.hi;
            if k >= 1.0 && ca / 0.75 + cb / 0.5625 < 0.999 {
                let mm = u0.hi.abs().max(2.0 * u1.hi.abs());
                let tail = mm * (4.0 * k + 12.0);
                if tail <= CUT * s.hi.abs().max(t.hi.abs()) {
                    // (the errors of the terms left out follow the same recurrence)
                    let em = e0.max(2.0 * e1);
                    es += 4.0 * (mm + em);
                    et += tail + em * (4.0 * k + 12.0);
                    break;
                }
            }
            if k > 400.0 || !u0.hi.is_finite() {
                return None;
            }
            let kd = Dd::new(k);
            s = s.add(u0);
            t = t.add(u0.mul(kd));
            es += e0 + (u0.hi.abs() + s.hi.abs()) * EPS;
            et += k * (e0 + u0.hi.abs() * EPS) + t.hi.abs() * EPS;
            let den = Dd::new((k + 2.0) * (k + 1.0)).mul(z0);
            let c1 = q.add(m.mul(kd)).mul(rho).mul(Dd::new(k + 1.0)).div(den);
            let c0 = a.add(kd).mul(b.add(kd)).mul(rh).div(den);
            let u2 = c0.mul(u0).sub(c1.mul(u1));
            // (q + m k can cancel: its error is relative to its terms)
            let g = (q.hi.abs() + (m.hi * k).abs() + c.hi.abs() + ab1.hi.abs()) * rho.hi * (k + 1.0) / den.hi;
            let e2 = c0.hi.abs() * e0 + c1.hi.abs() * e1 + (c0.hi.abs() * u0.hi.abs() + g * u1.hi.abs()) * EPS;
            (u0, u1) = (u1, u2);
            (e0, e1) = (e1, e2);
            k += 1.0;
        }
        (y, ey) = (s, es);
        if last {
            return Some((y, ey));
        }
        dy = t.div(h);
        edy = et / h.hi + dy.hi.abs() * EPS;
        w *= 0.5;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A factor (a)_k next to 0 makes one term tiny while the later ones grow again: the tail counts only once the ratio is below 0.74.
    /// 1F1(-3 - 2^-300; 1; 600), the series summed at 700 digits.  (With doubles: tests/values.txt, sh_jacobi with q = 229.04, where c is far below 0.)
    #[test]
    fn a_tiny_term_does_not_end_the_series() {
        let a = subx(&int(-3), &Ball::one().mul_2exp(-300));
        let Some((s, _)) = series(&a, None, &int(1), &int(600), 128, &Left::new(f64::INFINITY)) else { panic!("no sum") };
        assert_eq!(decide(&s), Some(8.808579802738212e+159));
    }
}
