//! The same functions in ball arithmetic (`sagebrush-ball`) at any precision: SPEC.md, "Ball path".
use crate::db::{Db, S};
use crate::dd::Dw;
use crate::fast::C;
use crate::Func;
use num_traits::{Signed, ToPrimitive};
use sagebrush_ball::{pi, Ball, CBall, Mag};

/// beyond e^(+-2^30) the exponent is held (`gauss`)
const HOLD: i64 = 30;
/// Largest working precision.
pub const MAX_PREC: u64 = 10000;
/// Most nodes of the trapezoidal rule. It is only needed for |z|^2 < 2^13 (`upper_point`), so l <= 8 there, and with a precision of
/// MAX_PREC the count is at most 2212. More would mean that a quantity on the way had left the engine's range.
const MAX_NODES: i64 = 2500;

/// floor(log2 |z|) + 1 of the larger part, at most one less than for |z| itself; None for 0
fn top(z: &CBall) -> Option<i64> {
    let t = |b: &Ball| { let m = b.upper_abs(); if m.is_zero() { None } else { Some(m.top()) } };
    t(&z.re).max(t(&z.im))
}
/// 2^k as a bound, from a real exponent rounded up
fn bound(log2: f64) -> Mag {
    if !log2.is_finite() {
        return Mag::INF; // (a NaN must not become the smallest bound)
    }
    Mag::pow2(log2.ceil().max(-1e15) as i64)
}
fn i_times(z: &CBall) -> CBall {
    CBall::new(z.im.neg(), z.re.clone())
}
fn rsqrtpi(p: u64) -> Option<Ball> {
    pi(p + 4).sqrt(p + 4)?.recip(p)
}

/// e^(-z^2). `hold`: where |Re z^2| >= 2^30 the modulus is taken as e^(+-2^30), which gives the right signs, infinities and
/// zeros in doubles; else None there.
fn gauss(z: &CBall, p: u64, hold: bool) -> Option<CBall> {
    let a = z.im.sub(&z.re, p).mul(&z.im.add(&z.re, p), p);
    let t = z.re.mul(&z.im, p).mul_2exp(1);
    let m = if a.upper_abs().le_pow2(HOLD) {
        a.exp(p)?
    } else if !hold {
        return None;
    } else {
        Ball::from_i64(if a.is_positive() { 1 << HOLD } else if a.is_negative() { -(1 << HOLD) } else { return None }).exp(p)?
    };
    Some(CBall::new(t.cos(p)?, t.sin(p)?.neg()).scale(&m, p))
}

/// sum over m < n of (1/2)_m v2^m
fn asymptotic_sum(v2: &CBall, n: u64, wp: u64) -> CBall {
    let mut s = CBall::real(Ball::one());
    for m in (1..n).rev() {
        sagebrush_interrupt::check();
        // 1 + (m - 1/2) v^2 (1 + (m + 1/2) v^2 (...))
        s = s.mul(v2, wp).scale(&Ball::from_i64(2 * m as i64 - 1), wp).mul_2exp(-1);
        s.re = s.re.add(&Ball::one(), wp);
    }
    s
}

/// sum of e^(-t^2)/(z2 - t^2) over the first n nodes t = (k + 1/2) h (`mid`) or k h, the node 0 halved
fn node_sum(z2: &CBall, h2: &Ball, n: i64, mid: bool, wp: u64) -> Option<CBall> {
    // e^(-t^2) by two recurrences: t = (k + a) h, quotient of successive ones e^(-(2k + 1 + 2a) h^2)
    let two = h2.mul_2exp(1).neg().exp(wp)?;
    let one = h2.neg().exp(wp)?;
    let mut e = if mid { h2.mul_2exp(-2).neg().exp(wp)? } else { Ball::one() };
    let mut r = if mid { two.clone() } else { one };
    let mut sum = CBall::zero();
    for k in 0..n {
        sagebrush_interrupt::check();
        if k == 0 && !mid {
            // half of the node 0
            sum = z2.recip(wp)?.mul_2exp(-1);
        } else {
            let t2 = if mid { h2.mul_i64((2 * k + 1) * (2 * k + 1), wp).mul_2exp(-2) } else { h2.mul_i64(k * k, wp) };
            let d = CBall::new(z2.re.sub(&t2, wp), z2.im.clone());
            sum = sum.add(&d.recip(wp)?.scale(&e, wp), wp);
        }
        e = e.mul(&r, wp);
        r = r.mul(&two, wp);
    }
    Some(sum)
}

/// w(z) for an exact z with Im z >= 0: an error of about 2^-p |w|.
fn upper_point(z: &CBall, p: u64, hold: bool) -> Option<CBall> {
    let Some(l) = top(z) else { return Some(CBall::real(Ball::one())) };
    let l = l.max(0) + 1; // 1/|w| <= 1 + sqrt(pi) |z| < 2^(l + 2)
    if l > 3 {
        // the asymptotic series: |R_n| <= 7.39 sqrt(n + 1) (1/2)_n |z|^(-2n); here |z| >= 2^(top - 1)
        let m = z.re.sqr(80).add(&z.im.sqr(80), 80).lower_abs();
        // (0 means that |z|^2 is beyond the engine's exponents, 2^(2^40), and says nothing about z)
        if m.is_zero() {
            return None;
        }
        // (|z|^2 rounded down)
        let lz = m.to_dyadic().map(|(a, e)| a.to_f64().unwrap_or(1.0).log2() + e as f64)? - 1e-6;
        let goal = -((p as i64 + l + 4) as f64);
        let (mut lb, mut n, mut best) = (0.0, 0u64, None);
        while n < 6000 && ((n as f64) + 1.0).log2() < lz {
            n += 1;
            lb += (n as f64 - 0.5).log2() - lz;
            let b = 2.89 + 0.5 * ((n + 1) as f64).log2() + lb + 1e-6;
            if b < goal {
                best = Some((n, b));
                break;
            }
        }
        if let Some((n, b)) = best {
            let wp = p + 24 + 2 * (64 - n.leading_zeros() as u64);
            let v = z.recip(wp + 8)?;
            let v2 = v.sqr(wp);
            let s = asymptotic_sum(&v2, n, wp);
            return Some(i_times(&s.mul(&v, wp)).scale(&rsqrtpi(wp)?, wp).add_error(bound(b)));
        }
    }
    // the trapezoidal rule with n = N + 1 nodes, h = sqrt(pi/n) to 20 bits
    let q = p as i64 + l + 8;
    let (x, y) = (z.re.to_f64_approx(), z.im.to_f64_approx());
    let n = (q as f64 * 0.6931472 / 3.1415926).ceil() as i64 + 2;
    if n > MAX_NODES || !x.is_finite() || !y.is_finite() {
        return None;
    }
    let hi = ((3.1415926535 / n as f64).sqrt() * (1u64 << 20) as f64).round() as i64;
    let (h, hf) = (Ball::from_i64(hi).mul_2exp(-20), hi as f64 / (1u64 << 20) as f64);
    let ph = 3.141592653589793 / hf;
    let poles = y < ph;
    let j = (x / hf).round();
    let mid = !poles || (x - j * hf).abs() <= hf / 4.0;
    let s0 = (n as f64 + if mid { 0.5 } else { 0.0 }) * hf;
    // the bounds of SPEC.md, "Ball path", with a margin for f64: 2.95 e^(-(pi/h)^2) and (8/pi) e^(-s^2)/(1 - e^(-2 s h))
    let err = bound(1.57 - ph * ph * 1.442695).add(bound(1.36 - s0 * s0 * 1.442695 - (1.0 - (-2.0 * s0 * hf).exp()).log2()));
    let wp = q as u64 + 24 + 3 * (64 - (n as u64).leading_zeros() as u64);
    let h2 = h.sqr(wp);
    let z2 = z.sqr(wp);
    let sum = node_sum(&z2, &h2, n, mid, wp)?;
    let pi = pi(wp);
    let mut w = i_times(&sum.mul(z, wp)).scale(&h.mul_2exp(1).div(&pi, wp)?, wp);
    if poles {
        // 2 e^(-z^2)/(1 +- e^(-2 pi i z/h))
        let f = CBall::new(z.im.clone(), z.re.neg()).scale(&pi.mul_2exp(1).div(&h, wp)?, wp).exp(wp)?;
        let mut d = if mid { f } else { f.neg() };
        d.re = d.re.add(&Ball::one(), wp);
        w = w.add(&gauss(z, wp, hold)?.mul_2exp(1).div(&d, wp)?, wp);
    }
    Some(w.add_error(err))
}

/// w' = -2 z w + 2i/sqrt(pi)
fn deriv_of(z: &CBall, w: &CBall, p: u64) -> Option<CBall> {
    let mut d = z.mul(w, p).mul_2exp(1).neg();
    d.im = d.im.add(&rsqrtpi(p)?.mul_2exp(1), p);
    Some(d)
}

/// w(z) for any ball z; for Im z < 0 by reflection.
pub fn w(z: &CBall, p: u64, hold: bool) -> Option<CBall> {
    if !z.re.is_finite() || !z.im.is_finite() {
        return None;
    }
    let (mr, mi) = (z.re.mid(), z.im.mid());
    if mi.0.is_negative() {
        let v = w(&z.neg(), p, hold)?;
        return Some(gauss(z, p + 8, hold)?.mul_2exp(1).sub(&v, p + 8));
    }
    let m = CBall::new(Ball::exact(mr.0, mr.1), Ball::exact(mi.0, mi.1));
    let v = upper_point(&m, p, hold)?;
    if z.re.is_exact() && z.im.is_exact() {
        return Some(v);
    }
    let r = z.re.rad().add(z.im.rad());
    if !r.le_pow2(-2) {
        // |w| <= 1 for Im z >= 0
        return if z.im.lower().0.is_negative() { None } else { Some(CBall::zero().add_error(Mag::pow2(0))) };
    }
    // r |w'(m)| + r^2 sup |w''|/2, the last at most 3.64 for Im >= -1/4
    let d = deriv_of(&m, &v, p + 8)?.upper_abs();
    Some(v.add_error(r.mul(d).add(r.mul(r).mul_2exp(2))))
}

/// The functions of `Func` by their definitions through w; an enclosure, wide where they cancel.
pub fn eval(f: Func, z: &CBall, p: u64, hold: bool) -> Option<CBall> {
    // e^(-z^2) w(iz)
    let erfc = |z: &CBall| -> Option<CBall> { Some(gauss(z, p + 8, hold)?.mul(&w(&i_times(z), p, hold)?, p + 8)) };
    let erf = |z: &CBall| -> Option<CBall> {
        let neg = z.re.mid().0.is_negative();
        let mut v = erfc(&if neg { z.neg() } else { z.clone() })?.neg();
        v.re = v.re.add(&Ball::one(), p + 8);
        Some(if neg { v.neg() } else { v })
    };
    match f {
        Func::W => w(z, p, hold),
        Func::WPrime => deriv_of(z, &w(z, p, hold)?, p + 8),
        Func::Erfcx => w(&i_times(z), p, hold),
        Func::Erf => erf(z),
        Func::Erfc => {
            if z.re.mid().0.is_negative() {
                let mut v = erfc(&z.neg())?.neg();
                v.re = v.re.add(&Ball::from_i64(2), p + 8);
                Some(v)
            } else {
                erfc(z)
            }
        }
        // -i erf(iz)
        Func::Erfi => Some(i_times(&erf(&i_times(z))?).neg()),
        Func::Dawson => {
            // (i sqrt(pi)/2) (e^(-z^2) - w(z)), odd
            let neg = z.im.mid().0.is_negative();
            let u = if neg { z.neg() } else { z.clone() };
            let t = gauss(&u, p + 8, hold)?.sub(&w(&u, p, hold)?, p + 8);
            let v = i_times(&t).scale(&pi(p + 8).sqrt(p + 8)?, p + 8).mul_2exp(-1);
            Some(if neg { v.neg() } else { v })
        }
    }
}

/// A ball as `S`.
pub fn to_s(b: &Ball) -> S {
    if !b.is_finite() {
        return S::NOTHING;
    }
    let (m, e) = b.mid();
    let n = m.bits() as i64;
    let s = (n - 110).max(0);
    let a = (m.abs() >> s as u64).to_u128().unwrap_or(0);
    // a = high 53 bits and the rest, both exact doubles but for the last bits of the rest
    let k = (n - s - 53).max(0);
    let (hi, lo) = ((a >> k) as f64 * 2f64.powi(k as i32), (a & ((1u128 << k) - 1)) as f64);
    let mut d = Dw::from_sum(hi, lo);
    if m.is_negative() {
        d = d.neg();
    }
    let v = S::d(Db { m: d, r: if k > 53 { a as f64 * 1.5e-32 } else { 0.0 } }).shl(e + s);
    match b.rad().to_dyadic() {
        Some((m, e)) if m.is_positive() => v.widen(S::f(m.to_f64().unwrap_or(f64::INFINITY)).shl(e)),
        Some(_) => v,
        None => S::NOTHING,
    }
}
pub fn to_c(z: &CBall) -> C {
    (to_s(&z.re), to_s(&z.im))
}

/// The parts of w that the Voigt function needs, at (x + iy)/(s sqrt 2), as balls: Re w, Re w', Im w', Re (w + z w').
pub fn voigt(x: f64, s: f64, g: f64, p: u64) -> Option<[S; 4]> {
    let f = Ball::from_f64_exact;
    let d = f(s)?.mul(&Ball::from_i64(2).sqrt(p + 8)?, p + 8);
    let z = CBall::new(f(x)?.div(&d, p + 8)?, f(g)?.div(&d, p + 8)?);
    let v = w(&z, p, true)?;
    let d = deriv_of(&z, &v, p + 8)?;
    let h = v.add(&z.mul(&d, p + 8), p + 8);
    Some([to_s(&v.re), to_s(&d.re), to_s(&d.im), to_s(&h.re)])
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{atomic::{AtomicBool, Ordering::Relaxed}, mpsc, Arc};
    use std::time::Duration;

    /// Stop, asked for from another thread, ends each of the two loops from within: they are given counts that would take hours.
    /// (The flag is that of one thread's session, so that tests running beside this one go on.)
    #[test]
    fn stop_ends_the_loops() {
        let f = |x: f64| Ball::from_f64_exact(x).unwrap();
        for which in 0..2 {
            let flag = Arc::new(AtomicBool::new(false));
            let (send, receive) = mpsc::channel();
            let theirs = flag.clone();
            std::thread::spawn(move || {
                let z2 = CBall::new(f(1.25), f(0.5));
                let r = sagebrush_interrupt::catch(|| {
                    sagebrush_interrupt::with_session_stop(theirs, || match which {
                        0 => drop(node_sum(&z2, &f(0.0625), 1 << 40, true, 200)),
                        _ => drop(asymptotic_sum(&z2, 1 << 40, 200)),
                    })
                });
                send.send(r.is_err())
            });
            assert!(receive.recv_timeout(Duration::from_millis(300)).is_err(), "the loop {which} ended too early");
            flag.store(true, Relaxed);
            assert_eq!(receive.recv_timeout(Duration::from_secs(20)), Ok(true), "the loop {which} did not stop");
        }
    }

    /// The largest number of nodes that a legal call needs is within the cap; an impossible one is refused and not begun.
    #[test]
    fn node_counts() {
        let point = |x: f64, y: f64| CBall::new(Ball::from_f64_exact(x).unwrap(), Ball::from_f64_exact(y).unwrap());
        for (x, y) in [(2.0, 1.0), (89.0, 0.5), (64.0, 63.0), (90.6, 0.0)] {
            let v = upper_point(&point(x, y), MAX_PREC, true).unwrap();
            assert!(v.upper_abs().le_pow2(0) && v.re.rad().add(v.im.rad()).le_pow2(-(MAX_PREC as i64)));
        }
        assert!(upper_point(&point(2.0, 1.0), 1 << 20, true).is_none());
        assert!(bound(f64::NAN).is_inf() && bound(f64::INFINITY).is_inf() && bound(f64::NEG_INFINITY).is_inf());
    }
}
