//! pi, log 2, exp, cos and sin for long precisions, with a cancel question in every loop. The engine's own need
//! seconds for the constants at 10^5 bits and can't be stopped. Except for the two constants, whose error is counted
//! by hand, every operation is a ball operation: the results enclose the values whatever the guard bits do.

use crate::num::{add_error, ball, exact_c, is_zero, sign, top};
use crate::{Error, Stop};
use sagebrush_ball::{Ball, CBall, Mag};
use sagebrush_bigint::BigInt;
use std::cell::RefCell;

thread_local! {
    /// pi and log 2, each with its precision: the longest computed so far in this thread.
    static KEPT: RefCell<[Option<(u64, Ball)>; 2]> = const { RefCell::new([None, None]) };
}

/// sum_j s^j / ((2j+1) q^(2j+1)), s = -1 (atan 1/q) or 1 (atanh 1/q), 3 <= q <= 239, error below 2^-g (3n + 6) for
/// n terms: in units of 2^-g a power is wrong by at most 1 + 1/9 + ..., a term by less than 1 + 9/8, and what is left
/// out once the power is 0 by at most 9/8 (1 + 1/9 + ...) < 2.
fn inverse_series(q: i64, g: u64, alternating: bool, stop: &mut Stop) -> Option<Ball> {
    let mut power = (BigInt::from(1) << g) / BigInt::from(q);
    let q2 = BigInt::from(q * q);
    let mut sum = power.clone();
    let mut j = 0i64;
    while power.bits() > 0 {
        if j % 64 == 0 && stop.ask() {
            return None;
        }
        j += 1;
        power = power / &q2;
        let term = &power / BigInt::from(2 * j + 1);
        sum = if alternating && j % 2 == 1 { sum - term } else { sum + term };
    }
    let g = g as i64;
    Some(Ball::with_radius(sum, -g, Mag::from_u64(3 * j as u64 + 6).mul_2exp(-g)))
}

fn constant(which: usize, p: u64, stop: &mut Stop) -> Option<Ball> {
    let kept = KEPT.with(|k| k.borrow()[which].as_ref().filter(|(q, _)| *q >= p).map(|(_, b)| b.rounded(p)));
    if kept.is_some() {
        return kept;
    }
    let q = p + p / 8 + 64;
    let g = q + 32;
    let b = if which == 0 {
        // Machin: pi = 16 atan(1/5) - 4 atan(1/239)
        inverse_series(5, g, true, stop)?.mul_2exp(4).sub(&inverse_series(239, g, true, stop)?.mul_2exp(2), g)
    } else {
        // log 2 = 2 atanh(1/3)
        inverse_series(3, g, false, stop)?.mul_2exp(1)
    };
    let b = b.rounded(q);
    KEPT.with(|k| k.borrow_mut()[which] = Some((q, b.clone())));
    Some(b.rounded(p))
}

pub(crate) fn pi(p: u64, stop: &mut Stop) -> Option<Ball> {
    constant(0, p, stop)
}

fn ln2(p: u64, stop: &mut Stop) -> Option<Ball> {
    constant(1, p, stop)
}

/// The number of halvings before a series: about 1.3 wp^(1/3).
fn halvings(wp: u64) -> i64 {
    let mut c = 1u64;
    while c * c * c < 2 * wp {
        c += 1;
    }
    c as i64 + 2
}

/// sum_(j >= 0) t^j / (d(1) ... d(j)) for |t| <= 1/2 and increasing d >= 2, by about 2 sqrt(n) long products
/// (powers up to t^m, then Horner's rule in t^m). |t^j / (d(1) ... d(j))| falls by 4 at least with each j: what is
/// left out is below twice the first term left out.
fn series(t: &Ball, d: fn(i64) -> i64, g: u64, stop: &mut Stop) -> Option<Ball> {
    let bound = t.upper_abs();
    if !bound.le_pow2(-1) {
        return None;
    }
    let mut size = Mag::from_u64(1);
    let mut n = 0i64;
    while !size.le_pow2(-(g as i64)) {
        n += 1;
        size = size.mul(bound).div_u64(d(n) as u64);
    }
    let mut m = 1;
    while m * m < n {
        m += 1;
    }
    let mut powers = vec![Ball::one()];
    for j in 1..=m as usize {
        if stop.ask() {
            return None;
        }
        powers.push(powers[j - 1].mul(t, g));
    }
    let mut s = Ball::zero();
    for j in (0..n).rev() {
        if stop.ask() {
            return None;
        }
        s = s.add(&powers[(j % m) as usize], g);
        if j > 0 {
            s = s.div_i64(d(j), g);
            if j % m == 0 {
                s = s.mul(&powers[m as usize], g);
            }
        }
    }
    Some(s.add_error(size.mul_2exp(1)))
}

/// The integer nearest x / c, or one beside it.
fn nearest(x: &Ball, c: &Ball, up: u64) -> Option<BigInt> {
    Some(x.rounded(up + 32).div(&c.rounded(up + 32), up + 32)?.to_fixed(0)?.0)
}

/// e^x of an exact x with |x| < 2^41.
pub(crate) fn exp_real(x: &Ball, wp: u64, stop: &mut Stop) -> Option<Ball> {
    if is_zero(x) {
        return Some(Ball::one());
    }
    let size = top(x.upper_abs());
    if size > 41 {
        return None;
    }
    let up = size.max(0) as u64;
    let (g, h) = (wp + 24, halvings(wp));
    let log2 = ln2(g + up, stop)?;
    let n = nearest(x, &log2, up)?;
    let r = x.sub(&log2.mul(&Ball::from_int(&n), g + up), g);
    let t = r.mul_2exp(-h);
    // e = e^t - 1, then e^2t - 1 = e (2 + e)
    let mut e = t.mul(&series(&t, |j| j + 1, g, stop)?, g);
    let two = Ball::from_i64(2);
    for _ in 0..h {
        if stop.ask() {
            return None;
        }
        e = e.mul(&two.add(&e, g), g);
    }
    Some(e.add(&Ball::one(), wp).mul_2exp(i64::try_from(&n).ok()?))
}

/// cos x and sin x of an exact x with |x| < 2^4096.
pub(crate) fn cos_sin(x: &Ball, wp: u64, stop: &mut Stop) -> Option<(Ball, Ball)> {
    if is_zero(x) {
        return Some((Ball::one(), Ball::zero()));
    }
    let size = top(x.upper_abs());
    if size > 4096 {
        return None;
    }
    let up = size.max(0) as u64;
    let (g, h) = (wp + 24, halvings(wp));
    let half_pi = pi(g + up, stop)?.mul_2exp(-1);
    let n = nearest(x, &half_pi, up)?;
    let r = x.sub(&half_pi.mul(&Ball::from_int(&n), g + up), g);
    // c = 1 - cos t = t^2/2 (1 - t^2/(3 4) (1 - t^2/(5 6) (...))), then 1 - cos 2t = 2 c (2 - c)
    let t2 = r.mul_2exp(-h).sqr(g);
    let mut c = t2.mul(&series(&t2.neg(), |j| (2 * j + 1) * (2 * j + 2), g, stop)?, g).mul_2exp(-1);
    let two = Ball::from_i64(2);
    for _ in 0..h {
        if stop.ask() {
            return None;
        }
        c = c.mul(&two.sub(&c, g), g).mul_2exp(1);
    }
    // sin^2 r = c (2 - c), and sin r has the sign of r, as |r| < pi
    if !r.upper_abs().le_pow2(1) {
        return None;
    }
    let s2 = c.mul(&two.sub(&c, g), g);
    let s = if r.contains_zero() || s2.contains_zero() {
        Ball::zero().add_error(s2.upper_abs().sqrt())
    } else {
        let s = s2.sqrt(wp)?;
        if sign(&r) < 0 { s.neg() } else { s }
    };
    let c = Ball::one().sub(&c, wp);
    Some(match quadrant(&n) {
        0 => (c, s),
        1 => (s.neg(), c),
        2 => (c.neg(), s.neg()),
        _ => (s, c.neg()),
    })
}

/// n mod 4.
fn quadrant(n: &BigInt) -> i64 {
    let q: BigInt = n.clone() >> 2u64;
    i64::try_from(&(n - &(q << 2u64))).unwrap_or(0).rem_euclid(4)
}

/// e^w of an exact w; None outside the ranges above.
pub(crate) fn exp(w: &CBall, wp: u64, stop: &mut Stop) -> Option<CBall> {
    let r = exp_real(&w.re, wp, stop)?;
    if is_zero(&w.im) {
        return Some(CBall::real(r));
    }
    let (c, s) = cos_sin(&w.im, wp, stop)?;
    Some(CBall::new(r.mul(&c, wp), r.mul(&s, wp)))
}

/// e^(re + i im) with radii of about 2^-prec |e^re|, for any prec (none is narrower than the engine's 2^-(2^20)), and `cancel` asked
/// as in `lambertw`: for callers that need many bits, as the engine's own functions can't be stopped. |re| < 2^41, else `Range`.
pub fn exp_f64(re: f64, im: f64, prec: u64, cancel: &mut dyn FnMut() -> bool) -> Result<CBall, Error> {
    if !re.is_finite() || !im.is_finite() {
        return Err(Error::NotFinite);
    }
    let stop = &mut Stop::new(cancel);
    let v = exp(&CBall::new(ball(re), ball(im)), prec, stop);
    stop.check()?;
    v.ok_or(Error::Range)
}

/// e^w over a ball with radii whose sum r is at most 1: |e^w - e^m| <= |e^m| (e^r - 1) <= 2 r |e^m| for the centre m.
pub(crate) fn exp_over(w: &CBall, wp: u64, stop: &mut Stop) -> Option<CBall> {
    let r = w.re.rad().add(w.im.rad());
    if !r.le_pow2(0) {
        return None;
    }
    let m = exp(&exact_c(w), wp, stop)?;
    Some(add_error(&m, m.upper_abs().mul(r).mul_2exp(1), is_zero(&w.im)))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Against the engine's functions, which share no code with these: both enclose the value, and ours is tight.
    #[test]
    fn as_the_engine() {
        let mut never = || false;
        let stop = &mut Stop::new(&mut never);
        for p in [53u64, 100, 333, 1000, 4000] {
            let (a, b) = (pi(p, stop).unwrap(), sagebrush_ball::pi(p + 60));
            assert!(a.contains(&b) && a.rel_accuracy_bits() >= p as i64 - 1);
            let (a, b) = (ln2(p, stop).unwrap(), sagebrush_ball::ln2(p + 60));
            assert!(a.contains(&b) && a.rel_accuracy_bits() >= p as i64 - 1);
            for (m, e) in [(1i64, 0i64), (-1, 0), (3, -1), (-7, 3), (355, -1), (884279719003555, -48), (12345678901, -30), (1, -90), (-987654321, -3), (5, 30), (1, -5000)] {
                let x = Ball::exact(BigInt::from(m), e);
                let (a, b) = (exp_real(&x, p, stop).unwrap(), x.exp(p + 60).unwrap());
                assert!(a.overlaps(&b) && a.rel_accuracy_bits() >= p as i64 - 3, "exp {m} {e} {p} {}", a.rel_accuracy_bits());
                let (c, s) = cos_sin(&x, p, stop).unwrap();
                assert!(c.overlaps(&x.cos(p + 80).unwrap()), "cos {m} {e} {p}");
                assert!(s.overlaps(&x.sin(p + 80).unwrap()), "sin {m} {e} {p}");
                assert!(c.rad().max(s.rad()).le_pow2(3 - p as i64), "tight {m} {e} {p}");
            }
        }
        assert!(exp_real(&Ball::exact(BigInt::from(1), 42), 60, stop).is_none());
        assert!(cos_sin(&Ball::exact(BigInt::from(1), 4097), 60, stop).is_none());
    }

    /// Where nothing but the counted errors and the remainder of the series covers the difference.
    #[test]
    fn the_errors_counted_by_hand() {
        let mut never = || false;
        let stop = &mut Stop::new(&mut never);
        for q in [3, 5, 239] {
            for alternating in [false, true] {
                let fine = inverse_series(q, 600, alternating, stop).unwrap();
                for g in 8..200 {
                    let b = inverse_series(q, g, alternating, stop).unwrap();
                    assert!(b.contains(&fine) && b.rad().le_pow2(10 - g as i64), "{q} {g}");
                }
            }
        }
        // (e^t - 1) / t from one or two terms
        for e in 5..60 {
            let t = Ball::exact(BigInt::from(1), -e);
            let v = t.exp(400).unwrap().sub(&Ball::one(), 400).mul_2exp(e);
            for g in [e as u64 - 1, e as u64, 2 * e as u64 + 2] {
                assert!(series(&t, |j| j + 1, g, stop).unwrap().contains(&v), "{e} {g}");
            }
        }
    }

    /// 2^-n / (n + 1)! falls below 2^-1000 between n = 140 and 150: a question for each term and for each power.
    #[test]
    fn questions_in_a_series() {
        let mut n = 0;
        let mut count = || {
            n += 1;
            false
        };
        series(&Ball::exact(BigInt::from(1), -1), |j| j + 1, 1000, &mut Stop::new(&mut count)).unwrap();
        assert!((150..=175).contains(&n), "{n}");
    }

    /// The way in for callers: the engine's values, no number refused that has one, and a stop at any question.
    #[test]
    fn the_exponential_of_two_doubles() {
        let mut never = || false;
        for (x, y) in [(1.0, 1.0), (-0.0, 5e-324), (-34359738368.0, 3.141592653589793), (0.3, -2305843009213693952.0), (2.5, 0.0), (1e-300, -1e300)] {
            for p in [60u64, 1000, 5000] {
                let v = exp_f64(x, y, p, &mut never).unwrap();
                let (r, w) = (ball(x).exp(p + 60).unwrap(), p + 1200);
                let (c, s) = (r.mul(&ball(y).cos(w).unwrap(), w), r.mul(&ball(y).sin(w).unwrap(), w));
                assert!(v.re.overlaps(&c) && v.im.overlaps(&s), "{x} {y} {p}");
                assert!(v.re.rad().max(v.im.rad()) <= r.lower_abs().mul_2exp(3 - p as i64), "{x} {y} {p}");
            }
        }
        assert_eq!(exp_f64(f64::NAN, 1.0, 60, &mut never).unwrap_err(), Error::NotFinite);
        assert_eq!(exp_f64(1.0, f64::INFINITY, 60, &mut never).unwrap_err(), Error::NotFinite);
        assert_eq!(exp_f64(2f64.powi(41), 1.0, 60, &mut never).unwrap_err(), Error::Range);
        let mut all = 0;
        exp_f64(1.0, 1.0, 300, &mut || { all += 1; false }).unwrap();
        for last in 1..=all {
            let mut n = 0;
            assert_eq!(exp_f64(1.0, 1.0, 300, &mut || { n += 1; n == last }).unwrap_err(), Error::Cancelled, "{last}");
            assert_eq!(n, last);
        }
    }

    #[test]
    fn a_stopped_constant_is_not_kept() {
        std::thread::spawn(|| {
            let mut n = 0;
            let mut later = || {
                n += 1;
                n > 5
            };
            let stop = &mut Stop::new(&mut later);
            assert!(pi(2000, stop).is_none());
            assert!(KEPT.with(|k| k.borrow()[0].is_none()));
            let mut never = || false;
            assert!(pi(2000, &mut Stop::new(&mut never)).unwrap().contains(&sagebrush_ball::pi(2100)));
        })
        .join()
        .unwrap();
    }
    /// e^w over a ball: the bound 2 r |e^m| holds e^(m + r) and is not much more, and r > 1 is refused.
    #[test]
    fn an_exponential_over_a_ball() {
        let mut never = || false;
        let stop = &mut Stop::new(&mut never);
        for (r, e) in [(1i64, 0i64), (3, -2), (1, -4), (1, -40)] {
            let r = Ball::exact(BigInt::from(r), e);
            let w = Ball::one().add_error(r.upper_abs());
            let v = exp_over(&CBall::real(w.clone()), 80, stop).unwrap();
            assert!(v.im.is_exact() && v.re.contains(&Ball::one().add(&r, 80).exp(120).unwrap().rounded(100)), "{r}");
            assert!(v.re.rad_f64_approx() <= 2.001 * r.to_f64_approx() * std::f64::consts::E, "{r}");
            assert!(exp_over(&CBall::new(w.clone(), w), 80, stop).is_none() == (e > -4), "{r}");
        }
        let wide = Ball::one().add_error(Mag::from_u64(5).mul_2exp(-2));
        assert!(exp_over(&CBall::real(wide), 80, stop).is_none());
    }
}
