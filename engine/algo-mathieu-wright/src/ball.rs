//! Balls that are proved to contain the value (SPEC.md, section 5).

use crate::{arguments, Error};
use lambertw::{exp_f64, lambertw};
use sagebrush_ball::{lgamma, ln2, pi, Ball, CBall, Mag, GAMMA_PREC_MAX};
use sagebrush_bigint::BigInt;
use std::cell::Cell;
use std::cmp::Ordering;

/// The precisions that can be asked for, in bits: for Phi what the engine's `lgamma` allows, for omega what Lambert W does.
pub const MIN_PREC: u64 = 53;
pub const MAX_PREC: u64 = GAMMA_PREC_MAX - 32;
pub const MAX_PREC_OMEGA: u64 = lambertw::MAX_PREC - 8;
/// The engine's exp, sin and cos are used up to this many bits: they can't be stopped, and take half a minute for 100000.
const UNSTOPPED: u64 = 4096;
/// Above this P the index of the largest term is no longer a whole number that u64 holds with room for its neighbours.
const P_MAX: f64 = (1u64 << 62) as f64;

/// Computes what the engine and Lambert W keep in this thread, unless that has been done: pi, log 2 and the Bernoulli numbers
/// for as many bits as the functions of doubles need (`laplace` 3000, `refine` 448 where log Phi is not below 2^-300).
/// For a caller to whom it matters where in memory they come to lie; some 20 ms.
pub fn keep_constants() {
    thread_local!(static DONE: Cell<bool> = const { Cell::new(false) });
    if !DONE.replace(true) {
        pi(3100);
        ln2(3100);
        lgamma(&int(3), 500);
        let _ = wright_omega_ball(1.0, 1.0, 600, &mut || false);
    }
}

fn ball(x: f64) -> Ball {
    Ball::from_f64_exact(x).unwrap_or_else(Ball::indeterminate)
}

fn int(k: u64) -> Ball {
    Ball::from_int(&BigInt::from(k))
}

/// The double nearest m 2^e (ties to even), subnormal numbers included.
fn round_dyadic(m: &BigInt, e: i64) -> f64 {
    let zero = BigInt::from(0);
    let neg = *m < zero;
    let a = if neg { -m } else { m.clone() };
    let top = e.saturating_add(a.bits() as i64);
    if a == zero || top < -1075 {
        return if neg { -0.0 } else { 0.0 };
    }
    if top > 1025 {
        return if neg { f64::NEG_INFINITY } else { f64::INFINITY };
    }
    // the unit in the last place of the result
    let unit = (top - 53).max(-1074);
    let v = if e >= unit {
        u64::try_from(&(a << (e - unit) as u64)).unwrap_or(0)
    } else {
        let s = (unit - e) as u64;
        let q = &a >> s;
        let half = a.bit(s - 1);
        let exact = a.trailing_zeros().unwrap_or(0) >= s - 1;
        let q = u64::try_from(&q).unwrap_or(0);
        q + u64::from(half && (!exact || q % 2 == 1))
    };
    let r = crate::dd::ldexp(v as f64, unit);
    if neg {
        -r
    } else {
        r
    }
}

/// The double nearest every number of the ball, or None.
fn nearest(b: &Ball) -> Option<f64> {
    if !b.is_finite() {
        return None;
    }
    let ((lm, le), (um, ue)) = (b.lower(), b.upper());
    let (l, u) = (round_dyadic(&lm, le), round_dyadic(&um, ue));
    (l == u).then_some(l)
}

/// The radius is at most 2^-prec |midpoint - radius|.
fn tight(rad: Mag, low: Mag, prec: u64) -> bool {
    rad <= low.mul_2exp(-(prec as i64))
}

/// ceil((y - pi)/(2 pi)) for |y| < 2^62: never on the edge, as pi is irrational.
fn unwinding(y: f64) -> Result<i64, Error> {
    let mut wp = 256;
    while wp <= 4096 {
        let p = pi(wp);
        let t = ball(y).sub(&p, wp).div(&p.mul_2exp(1), wp).ok_or(Error::Range)?;
        let floor = |(m, e): (BigInt, i64)| if e >= 0 { m << e as u64 } else { m >> (-e) as u64 };
        let (l, u) = (floor(t.lower()), floor(t.upper()));
        if l == u {
            return i64::try_from(&l).map(|k| k + 1).map_err(|_| Error::Range);
        }
        wp *= 2;
    }
    Err(Error::Limit)
}

/// omega(re + i im) as a ball of relative radius at most 2^-prec: W_K(z)(e^z) by the pack nu.sf-lambertw.
/// |re| <= 2^35 and |im| <= 2^61, else `Range`.
pub fn wright_omega_ball(re: f64, im: f64, prec: u64, cancel: &mut dyn FnMut() -> bool) -> Result<CBall, Error> {
    if !re.is_finite() || !im.is_finite() {
        return Err(Error::NotFinite);
    }
    if !(MIN_PREC..=MAX_PREC_OMEGA).contains(&prec) {
        return Err(Error::Precision);
    }
    if re.abs() > 2f64.powi(35) || im.abs() > 2f64.powi(61) {
        return Err(Error::Range);
    }
    let k = unwinding(im)?;
    let mut wp = prec + 64;
    while wp <= (4 * prec).max(32_000) {
        if cancel() {
            return Err(Error::Cancelled);
        }
        let r = |wp| ball(re).exp(wp).ok_or(Error::Range);
        let q = if wp > UNSTOPPED {
            match exp_f64(re, im, wp, cancel) {
                Ok(q) => q,
                Err(lambertw::Error::Cancelled) => return Err(Error::Cancelled),
                Err(_) => return Err(Error::Range),
            }
        } else if im == 0.0 {
            CBall::real(r(wp)?)
        } else {
            let r = r(wp)?;
            let y = ball(im);
            let (s, c) = (y.sin(wp + 1100).ok_or(Error::Range)?, y.cos(wp + 1100).ok_or(Error::Range)?);
            CBall::new(r.mul(&c, wp), r.mul(&s, wp))
        };
        match lambertw(k, &q, (prec + 8).max(MIN_PREC), cancel) {
            Ok(w) => {
                let rad = w.re.rad().max(w.im.rad());
                if tight(rad, w.re.lower_abs().max(w.im.lower_abs()), prec) {
                    return Ok(w);
                }
            }
            Err(lambertw::Error::Cancelled) => return Err(Error::Cancelled),
            // the ball meets a cut or the branch point: more bits
            Err(lambertw::Error::Undetermined) => {}
            Err(lambertw::Error::Range) => return Err(Error::Range),
            Err(_) => return Err(Error::Limit),
        }
        wp *= 2;
    }
    Err(Error::Limit)
}

/// omega in doubles from balls, for y > 0.
pub(crate) fn omega_f64(re: f64, im: f64) -> Result<(f64, f64), Error> {
    for prec in [80, 200, 600, 1500] {
        let w = wright_omega_ball(re, im, prec, &mut || false)?;
        if let (Some(u), Some(v)) = (nearest(&w.re), nearest(&w.im)) {
            return Ok((u, v));
        }
    }
    Err(Error::Limit)
}

/// One pass of the series with wp bits: a ball that contains Phi. Each tail left out is below 2^-cut of the sum.
fn pass([a, b, x]: [&Ball; 3], near: u64, wp: u64, cut: u64, cancel: &mut dyn FnMut() -> bool) -> Result<Ball, Error> {
    let lx = x.log(wp).ok_or(Error::Range)?;
    let first = if b.contains_zero() { 1 } else { 0 };
    // log near!, and k!/near! by multiplication
    let mut near = near.max(first);
    let base = lgamma(&int(near + 1), wp).ok_or(Error::Limit)?;
    let (start, mut at, mut ratio) = (near, near, Ball::one());
    // log of the first term asked for, and a bound of the terms far below it
    let mut head: Option<(Ball, Mag)> = None;
    let mut term = |k: u64, cancel: &mut dyn FnMut() -> bool| {
        if cancel() {
            return Err(Error::Cancelled);
        }
        // a k + b exactly
        let z = a.mul(&int(k), u64::MAX).add(b, u64::MAX);
        let g = lgamma(&z, wp).ok_or(Error::Limit)?.add(&base, wp);
        while at < k {
            at += 1;
            ratio = ratio.mul(&int(at), wp);
        }
        while at > k {
            ratio = ratio.div(&int(at), wp).ok_or(Error::Limit)?;
            at -= 1;
        }
        let e = lx.mul(&int(k), wp).sub(&g, wp);
        if let Some((first, bound)) = &head {
            // far below the first term, 2^-(144 10^9) of it: 0 is near enough, and the exponents stay within the
            // engine's 2^40 (ratio >= 1 as k > start)
            if k > start && e.sub(first, 64).cmp(&Ball::from_i64(-100_000_000_000)) == Some(Ordering::Less) {
                return Ok(Ball::zero().add_error(*bound));
            }
        }
        let t = e.exp(wp).filter(Ball::is_finite).ok_or(Error::Range)?;
        if head.is_none() {
            head = Some((e, t.upper_abs().mul_2exp(-144_000_000_000)));
        }
        t.div(&ratio, wp).ok_or(Error::Limit)
    };
    // two neighbours; the quotient of terms falls with k
    let (mut t0, mut t1) = (term(near, cancel)?, term(near + 1, cancel)?);
    let mut sum = t0.add(&t1, wp);
    let done = |t: &Ball, before: &Ball, sum: &Ball| -> Option<Mag> {
        // tail <= t q/(1 - q), q >= t/before
        let q = t.div(before, 64)?;
        let r = q.div(&Ball::one().sub(&q, 64), 64)?;
        let one = Ball::one().sub(&q, 64);
        if !one.is_positive() {
            return None;
        }
        let tail = t.mul(&r, 64).upper_abs();
        (tail <= sum.lower_abs().mul_2exp(-(cut as i64))).then_some(tail)
    };
    let (bottom0, bottom1) = (t0.clone(), t1.clone());
    let mut k = near + 1;
    loop {
        if let Some(tail) = done(&t1, &t0, &sum) {
            sum = sum.add_error(tail);
            break;
        }
        k += 1;
        let t = term(k, cancel)?;
        sum = sum.add(&t, wp);
        (t0, t1) = (t1, t);
    }
    (t0, t1) = (bottom1, bottom0);
    while near > first {
        if let Some(tail) = done(&t1, &t0, &sum) {
            sum = sum.add_error(tail);
            break;
        }
        near -= 1;
        let t = term(near, cancel)?;
        sum = sum.add(&t, wp);
        (t0, t1) = (t1, t);
    }
    Ok(sum)
}

/// Phi or log Phi with a relative radius of at most 2^-prec, where that is asked for by `ok`.
fn refine(
    (a, b, x): (f64, f64, f64),
    log: bool,
    prec: u64,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Ball, Error> {
    let near = crate::quad::saddle_and_p(a, b, x).1;
    if a > 0.0 && x > 0.0 && near > P_MAX {
        return Err(Error::Limit);
    }
    let (ba, bb, bx) = (ball(a), ball(b), ball(x));
    let mut wp = prec + 32;
    loop {
        if cancel() {
            return Err(Error::Cancelled);
        }
        wp = wp.min(GAMMA_PREC_MAX);
        let v = if x == 0.0 || a == 0.0 {
            // e^x/Gamma(b)
            let l = bx.sub(&lgamma(&bb, wp).ok_or(Error::Limit)?, wp);
            if log { Some(l) } else { Some(l.exp(wp).ok_or(Error::Range)?) }
        } else {
            let s = pass([&ba, &bb, &bx], near as u64, wp, wp, cancel)?;
            if log { s.log(wp) } else { Some(s) }
        };
        if let Some(v) = v {
            if v.is_finite() && (tight(v.rad(), v.lower_abs(), prec) || v.is_exact()) {
                return Ok(v);
            }
        }
        if wp == GAMMA_PREC_MAX {
            return Err(Error::Limit);
        }
        wp *= 2;
    }
}

fn checked(a: f64, b: f64, x: f64, prec: u64) -> Result<(f64, f64, f64), Error> {
    let t = arguments(a, b, x)?;
    if !(MIN_PREC..=MAX_PREC).contains(&prec) {
        return Err(Error::Precision);
    }
    Ok(t)
}

/// Phi(a, b; x) as a ball of relative radius at most 2^-prec.
pub fn wright_bessel_ball(a: f64, b: f64, x: f64, prec: u64, cancel: &mut dyn FnMut() -> bool) -> Result<Ball, Error> {
    let t = checked(a, b, x, prec)?;
    if t.1 == 0.0 && (t.0 == 0.0 || t.2 == 0.0) {
        return Ok(Ball::zero());
    }
    refine(t, false, prec, cancel)
}

/// log Phi(a, b; x) as a ball of relative radius at most 2^-prec; `Range` where Phi = 0.
pub fn log_wright_bessel_ball(
    a: f64,
    b: f64,
    x: f64,
    prec: u64,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Ball, Error> {
    let t = checked(a, b, x, prec)?;
    if t.1 == 0.0 && (t.0 == 0.0 || t.2 == 0.0) {
        return Err(Error::Range);
    }
    if t.2 == 0.0 && (t.1 == 1.0 || t.1 == 2.0) {
        return Ok(Ball::zero()); // log 1
    }
    refine(t, true, prec, cancel)
}

pub(crate) fn wright_bessel_f64(a: f64, b: f64, x: f64, cancel: &mut dyn FnMut() -> bool) -> Result<f64, Error> {
    let v = refine((a, b, x), false, 80, cancel)?;
    let (m, e) = v.mid();
    Ok(round_dyadic(&m, e))
}

pub(crate) fn log_wright_bessel_f64(a: f64, b: f64, x: f64, cancel: &mut dyn FnMut() -> bool) -> Result<f64, Error> {
    let v = refine((a, b, x), true, 80, cancel)?;
    let (m, e) = v.mid();
    Ok(round_dyadic(&m, e))
}

/// P = x s^-a, and f = s + P - b log s.
fn saddle_parts(a: &Ball, b: &Ball, lx: &Ball, s: &Ball, wp: u64) -> Option<(Ball, Ball)> {
    let ls = s.log(wp)?;
    let e = lx.sub(&a.mul(&ls, wp), wp);
    let p = if e.cmp(&Ball::from_i64(-100_000)) == Some(Ordering::Less) { Ball::zero() } else { e.exp(wp)? };
    let f = s.add(&p, wp).sub(&b.mul(&ls, wp), wp);
    Some((p, f))
}

/// The midpoint in double-double (an infinity if it is above the doubles).
fn to_dd(v: &Ball, wp: u64) -> Option<crate::dd::Dd> {
    if !v.is_finite() {
        return None;
    }
    let (m, e) = v.mid();
    let hi = round_dyadic(&m, e);
    if hi.is_infinite() {
        return Some(hi.into());
    }
    let (m, e) = v.sub(&ball(hi), wp).mid();
    Some(crate::dd::dd(hi, round_dyadic(&m, e)))
}

/// Laplace's estimate f(s) + log(s^2/(2 pi K))/2 of log Phi, K = s + a^2 P, at the saddle s itself (SPEC.md, (9)); its
/// own error, but not that of the estimate, is below 2^-62 min(1, |value|). s0 > 0 is a double near the saddle.
/// A double isn't near enough: at a distance d from the saddle f is too large by K (d/s)^2/2, which is without bound.
pub(crate) fn laplace(a: f64, b: f64, x: f64, s0: f64) -> Option<crate::dd::Dd> {
    let (a, b) = (ball(a), ball(b));
    let a2 = a.sqr(u64::MAX);
    // the distance is squared by each step
    for (wp, steps) in [(400, 2), (1400, 4), (3000, 5)] {
        let lx = ball(x).log(wp)?;
        let curvature = |s: &Ball, p: &Ball| s.add(&a2.mul(p, wp), wp);
        let slope = |s: &Ball, p: &Ball| s.sub(&b, wp).sub(&a.mul(p, wp), wp);
        let mut s = ball(s0);
        for _ in 0..steps {
            // Newton's method in log s; any point will do for the next, so its error is dropped
            let (p, _) = saddle_parts(&a, &b, &lx, &s, wp)?;
            let (m, e) = s.sub(&s.mul(&slope(&s, &p).div(&curvature(&s, &p), wp)?, wp), wp).mid();
            s = Ball::exact(m, e);
        }
        let (p, f) = saddle_parts(&a, &b, &lx, &s, wp)?;
        let (k, rho) = (curvature(&s, &p), slope(&s, &p));
        let c = s.sqr(wp).div(&k.mul(&pi(wp).mul_2exp(1), wp), wp)?.log(wp)?.mul_2exp(-1);
        // what the distance still left does to f and c
        let left = rho.sqr(64).div(&k, 64)?.upper_abs().add(rho.div(&k, 64)?.upper_abs().mul_2exp(8));
        let v = f.add(&c, wp).add_error(left);
        if v.is_finite() && v.rad() <= v.lower_abs().mul_2exp(-62) && v.rad().le_pow2(-62) {
            return to_dd(&v, wp);
        }
    }
    None
}

/// f0 = s0 + P - b log s0, P = x s0^-a and rho = s0 - b - a P at the double s0 <= 2^80, in double-double, for parts of
/// any size.
pub(crate) fn saddle_value(a: f64, b: f64, x: f64, s0: f64) -> Option<[crate::dd::Dd; 3]> {
    let wp = 400;
    let (a, b, s) = (ball(a), ball(b), ball(s0));
    let (p, f) = saddle_parts(&a, &b, &ball(x).log(wp)?, &s, wp)?;
    let rho = s.sub(&b, wp).sub(&a.mul(&p, wp), wp);
    Some([to_dd(&f, wp)?, to_dd(&p, wp)?, to_dd(&rho, wp)?])
}

#[cfg(test)]
mod tests {
    use super::*;

    /// m 2^e to the nearest double, ties to even: numbers whose nearest double is plain from their bits.
    #[test]
    fn midpoints_are_rounded_once() {
        let two53 = 1u64 << 53;
        let r = |m: u64, e: i64| round_dyadic(&BigInt::from(m), e);
        assert_eq!(r(two53 - 1, 0), 9007199254740991.0);
        // 2^54 + 0, 1, 2, 3, 5, 6, 7 with a unit of 4
        for (d, t) in [(0, 0.0), (1, 0.0), (2, 0.0), (3, 4.0), (5, 4.0), (6, 8.0), (7, 8.0)] {
            assert_eq!(r(2 * two53 + d, 0) - 2.0 * two53 as f64, t, "{d}");
            assert_eq!(round_dyadic(&-BigInt::from(2 * two53 + d), 0), -r(2 * two53 + d, 0));
        }
        // units of 2^-1074
        for (m, e, t) in [(1, -1074, 1), (1, -1075, 0), (3, -1076, 1), (3, -1075, 2), (5, -1075, 2), (7, -1075, 4), (1, -1080, 0)] {
            assert_eq!(r(m, e), f64::from_bits(t), "{m} {e}");
        }
        assert_eq!(r(1, 1024), f64::INFINITY);
        assert_eq!(r(two53 - 1, 971), f64::MAX);
    }

    /// The tails left out are in the radius. With 300 bits and a cut at 2^-20 they are far above all rounding.
    #[test]
    fn the_tails_are_in_the_radius() {
        let sum = |near, cut| {
            let v = [&ball(0.5), &ball(1.5), &ball(30.0)];
            pass(v, near, 300, cut, &mut || false).unwrap()
        };
        let exact = sum(10, 300);
        // from k = 0 upwards only; and from far above the top, where the tail upwards is small beside the one downwards
        for near in [0, 60] {
            let v = sum(near, 20);
            assert!(v.overlaps(&exact), "{near}");
            assert!(v.rad() <= v.lower_abs().mul_2exp(-19) && v.rad() > v.lower_abs().mul_2exp(-60), "{near}");
        }
    }
}
