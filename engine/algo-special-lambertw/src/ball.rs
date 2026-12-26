//! W_k and W_k' over a ball: the value at the centre and a bound for the change (SPEC.md, section 5).

use crate::num::{abs_bounds, above_branch_point, add_error, branch_gap, exact_c, is_zero, min, sign, top};
use crate::elem::{exp, exp_over};
use crate::step::solve;
use crate::target::Target;
use crate::{Error, Stop, MAX_EXPONENT, MAX_PREC, MAX_WP, MIN_PREC};
use sagebrush_ball::{cmp_dyadic, Ball, CBall, Mag};
use sagebrush_bigint::BigInt;
use std::cmp::Ordering;

fn order_to_0((m, e): (BigInt, i64)) -> Ordering {
    cmp_dyadic(&m, e, &BigInt::from(0), 0)
}

/// The arguments checked, and z with parts of at most MAX_WP bits.
pub(crate) fn admit(z: &CBall, prec: u64) -> Result<CBall, Error> {
    if !z.re.is_finite() || !z.im.is_finite() {
        return Err(Error::NotFinite);
    }
    if !(MIN_PREC..=MAX_PREC).contains(&prec) {
        return Err(Error::Precision);
    }
    let part = |b: &Ball| {
        let outside = |t: i64| t.unsigned_abs() > MAX_EXPONENT as u64;
        let (m, e) = b.mid();
        // 2^(t - 1) <= |m 2^e| < 2^t for t = e + bits
        if (sign(b) != 0 && outside(e.saturating_add(m.bits() as i64))) || (!b.is_exact() && outside(top(b.rad()))) {
            return Err(Error::Range);
        }
        Ok(b.rounded(MAX_WP))
    };
    Ok(CBall::new(part(&z.re)?, part(&z.im)?))
}

/// W_k at an exact point, to rising precision: each value starts from the one before.
pub(crate) struct Point {
    /// None for z = 0 and k = 0.
    t: Option<Target>,
    start: Option<(CBall, i64)>,
}

impl Point {
    pub fn new(k: i64, z: &CBall, stop: &mut Stop) -> Result<Point, Error> {
        let zero = is_zero(&z.re) && is_zero(&z.im);
        if zero && k != 0 {
            return Err(Error::Pole);
        }
        let t = if zero { None } else { Some(Target::new(k, z, stop)?) };
        Ok(Point { t, start: None })
    }

    /// The bits that 1 + W will lack, about.
    pub fn loss(&self) -> u64 {
        self.t.as_ref().map_or(0, |t| t.loss())
    }

    pub fn value(&mut self, goal: u64, stop: &mut Stop) -> Result<CBall, Error> {
        let Some(t) = &self.t else { return Ok(CBall::zero()) };
        let v = solve(t, goal, self.start.take(), stop)?;
        self.start = Some(v.clone());
        Ok(t.finish(v.0))
    }
}

fn point(k: i64, z: &CBall, goal: u64, stop: &mut Stop) -> Result<CBall, Error> {
    Point::new(k, z, stop)?.value(goal, stop)
}

/// W_k' at an exact point; each radius is at most 2^-prec times the modulus.
fn point_slope(k: i64, z: &CBall, prec: u64, stop: &mut Stop) -> Result<CBall, Error> {
    let mut p = Point::new(k, z, stop)?;
    let goal = prec + 10 + p.loss();
    slope_from(&mut p, z, prec, goal, stop)
}

/// The same, with a first `goal` that may be too low.
fn slope_from(p: &mut Point, z: &CBall, prec: u64, mut goal: u64, stop: &mut Stop) -> Result<CBall, Error> {
    let one = CBall::real(Ball::one());
    if p.t.is_none() {
        return Ok(one);
    }
    // Each turn raises the goal; beyond MAX_WP `value` answers `PrecisionLimit`.
    loop {
        let w = p.value(goal, stop)?;
        let wp = goal + 16;
        // W / (z (1 + W)), or None if the rectangle of the divisor holds 0
        let d = w.div(&z.mul(&one.add(&w, wp), wp), wp);
        let n = match d {
            Some(d) => match lack(&d, prec, goal) {
                0 => return Ok(d),
                n => n + 8,
            },
            None => goal,
        };
        goal = raised(goal, n, p.loss());
    }
}

/// x with at most MAX_WP bits, rounded towards minus infinity.
fn cut_down((m, e): (BigInt, i64)) -> Ball {
    let s = m.bits().saturating_sub(MAX_WP);
    Ball::exact(m >> s, e + s as i64)
}

/// The ends of a ball, rounded outwards.
fn ends(b: &Ball) -> (Ball, Ball) {
    (cut_down(b.lower()), cut_down(b.neg().lower()).neg())
}

/// The ends of a real ball if W_k is real on all of it.
fn real_ends(k: i64, z: &CBall, stop: &mut Stop) -> Result<Option<(CBall, CBall)>, Error> {
    if !is_zero(&z.im) || (k != 0 && k != -1) {
        return Ok(None);
    }
    let (low, high) = ends(&z.re);
    if (k == -1 && sign(&high) >= 0) || !above_branch_point(&low, stop)? {
        return Ok(None);
    }
    Ok(Some((CBall::real(low), CBall::real(high))))
}

/// Where the ball lies: `Undetermined` unless W_k is analytic on it, or on its part above the real axis with the
/// limit from above on the axis. Returns whether the ball reaches the real axis or lies above it.
fn place(k: i64, z: &CBall, stop: &mut Stop) -> Result<bool, Error> {
    if order_to_0(z.im.upper()) == Ordering::Less {
        return Ok(false);
    }
    let low = order_to_0(z.im.lower());
    if low == Ordering::Greater {
        return Ok(true);
    }
    // the ball meets the real axis, in the interval of its real part
    let left = |x: (BigInt, i64), stop: &mut Stop| above_branch_point(&Ball::exact(x.0, x.1), stop).map(|above| !above);
    let below = low == Ordering::Less;
    let ok = if k == 0 {
        // the cut and the branch point are left of the ball, or -1/e is not in it and nothing lies below the axis
        !left(z.re.lower(), stop)? || (!below && left(z.re.upper(), stop)?)
    } else {
        order_to_0(z.re.lower()) == Ordering::Greater
            || (!below
                && order_to_0(z.re.upper()) == Ordering::Less
                && (k != -1 || !left(z.re.lower(), stop)? || left(z.re.upper(), stop)?))
    };
    if ok {
        Ok(true)
    } else {
        Err(Error::Undetermined)
    }
}

/// An upper bound for 1/m, m > 0 given by a lower bound.
fn inverse(m: Mag) -> Mag {
    Mag::from_u64(1).div(m)
}

/// An upper bound of |W_k'| on the ball, which `place` has accepted.
fn slope(k: i64, z: &CBall, above: bool, stop: &mut Stop) -> Result<Mag, Error> {
    let one = Mag::from_u64(1);
    let (low, high) = abs_bounds(z);
    if k == 0 && high.le_pow2(-2) {
        // T = |W_0(-|z|)| <= 1.44 |z| and |W_0'| <= 1/(1 - T)^2
        let t = high.mul(Mag::from_u64(369)).mul_2exp(-8);
        let d = Ball::one().sub(&Ball::zero().add_error(t), 64).lower_abs();
        return Ok(inverse(d.mul_down(d)));
    }
    // a lower bound of min(1, |1 + W|); far: Im W > pi/2 on the whole ball or its conjugate (for k = 1 a ball that
    // reaches below the axis lies right of 0)
    let far = k.unsigned_abs() >= 2 || (k == 1 && above) || (k == -1 && !above);
    let m = if far {
        one
    } else {
        let root = match branch_gap(z, stop)?.to_dyadic() {
            Some((m, e)) => Ball::exact(m, e).sqrt(64).map_or(Mag::ZERO, |r| r.lower_abs()),
            None => one,
        };
        min(one, root)
    };
    let bound = one.add(inverse(m)).div(low);
    Ok(if k == 0 { min(bound, e_up().div(m)) } else { bound })
}

/// e < 2.7183
fn e_up() -> Mag {
    Mag::from_u64(178_147).mul_2exp(-16)
}

/// A bound of the change of W_k along a segment of length r in the ball, `low` <= |z|: finite however near -1/e is
/// (SPEC.md, section 5).
fn change_by_root(k: i64, r: Mag, low: Mag) -> Mag {
    // 2 sqrt(2/e) < 1.71563
    let root = r.sqrt().mul(Mag::from_u64(112_436).mul_2exp(-16));
    let bound = r.mul_2exp(1).add(root).div(low);
    if k == 0 { min(bound, r.add(root).mul(e_up())) } else { bound }
}

/// The bits of accuracy worth computing for a ball: its own, and those that log z + 2 pi i k gains by its size.
fn worth(k: i64, z: &CBall, radius: Mag, prec: u64) -> u64 {
    let own = top(z.upper_abs()) - top(radius);
    let size = 64 - (top(z.upper_abs()).unsigned_abs().saturating_add(k.unsigned_abs())).leading_zeros() as i64;
    (own.max(0) + size + 12).clamp(24, prec as i64) as u64
}

/// The distance of the centre from the corners of the rectangle.
fn radius(z: &CBall) -> Mag {
    let (r, s) = (z.re.rad(), z.im.rad());
    r.mul(r).add(s.mul(s)).sqrt()
}

/// The value over an admitted ball.
pub(crate) fn over(k: i64, z: &CBall, prec: u64, stop: &mut Stop) -> Result<CBall, Error> {
    if z.re.is_exact() && z.im.is_exact() {
        return point(k, z, prec, stop);
    }
    let r = radius(z);
    let goal = worth(k, z, r, prec);
    if let Some((a, b)) = real_ends(k, z, stop)? {
        // monotone: the values at the ends bound the others
        let (a, b) = (point(k, &a, goal, stop)?, point(k, &b, goal, stop)?);
        return Ok(CBall::real(Ball::hull(&a.re, &b.re)));
    }
    let above = place(k, z, stop)?;
    let (low, _) = abs_bounds(z);
    let mut change = min(r.mul(slope(k, z, above, stop)?), change_by_root(k, r, low));
    let w = point(k, &exact_c(z), goal, stop)?;
    let mut v = add_error(&w, change, false);
    // |W'| = |W / (z (1 + W))|, with W in the enclosure just found
    for _ in 0..3 {
        let (_, up) = abs_bounds(&v);
        let (near, _) = abs_bounds(&CBall::real(Ball::one()).add(&v, 64));
        let better = r.mul(up.div(low.mul_down(near)));
        if better >= change {
            break;
        }
        change = better;
        v = add_error(&w, change, false);
    }
    Ok(v)
}

/// The derivative over an admitted ball that is not exact (SPEC.md, section 6).
fn slope_over(k: i64, z: &CBall, prec: u64, stop: &mut Stop) -> Result<CBall, Error> {
    let r = radius(z);
    let one = CBall::real(Ball::one());
    let ends = real_ends(k, z, stop)?;
    let real = ends.is_some();
    let w = over(k, z, prec, stop)?;
    let wp = worth(k, z, r, prec) + 16;
    let w1 = one.add(&w, wp);
    let mut found = vec![add_error(&CBall::zero(), slope(k, z, place(k, z, stop)?, stop)?, real)];
    found.extend(w.div(&z.mul(&w1, wp), wp));
    let e = exp_over(&w, wp, stop);
    stop.check()?;
    found.extend(e.and_then(|e| e.mul(&w1, wp).recip(wp)));
    // W'' = -W'^2 (2 + W) / (1 + W): W' changes by at most `change` times its largest modulus
    let most = found.iter().map(|d| d.upper_abs()).reduce(min).unwrap_or(Mag::INF);
    let change = r.mul(most).mul(one.add(&w1, 64).upper_abs().div(abs_bounds(&w1).0));
    // the exact values need that many bits and some more: neither |z| / r nor the bits of W tell (z near 0, W near -2)
    let goal = (12 - top(change)).clamp(24, prec as i64) as u64;
    let at = ends.map_or_else(|| vec![exact_c(z)], |(a, b)| vec![a, b]);
    let mut exact = vec![];
    for x in &at {
        exact.push(point_slope(k, x, goal, stop)?);
    }
    match &exact[..] {
        [a, b] => {
            let d = Ball::hull(&a.re, &b.re);
            // W_-1' rises until W_-1 = -2, where it is -e^2, and falls from there
            if k == 0 || !w.re.contains(&Ball::from_i64(-2)) {
                found.push(CBall::real(d));
            } else {
                let turn = exp(&CBall::real(Ball::from_i64(2)), goal, stop);
                stop.check()?;
                found.extend(turn.map(|t| CBall::real(Ball::hull(&d, &t.re.neg()))));
            }
        }
        [c] if !real => found.push(add_error(c, change.mul(most), false)),
        _ => {}
    }
    let size = |d: &CBall| d.re.rad().max(d.im.rad());
    Ok(found.into_iter().reduce(|a, b| if size(&b) < size(&a) { b } else { a }).unwrap_or_else(CBall::zero))
}

pub(crate) fn rounded(w: &CBall, p: u64) -> CBall {
    CBall::new(w.re.rounded(p), w.im.rounded(p))
}

/// The goal with n bits more; before one that is too high for MAX_WP, the highest that `solve` can reach is tried.
pub(crate) fn raised(goal: u64, n: u64, loss: u64) -> u64 {
    let last = MAX_WP - 64 - loss.min(MAX_WP / 2);
    if goal < last { (goal + n).min(last) } else { goal + n }
}

/// 0 if both radii are at most 2^-prec times the modulus, else about the number of bits that lack; `goal`, the bits
/// asked for so far, if the ball doesn't tell.
pub(crate) fn lack(w: &CBall, prec: u64, goal: u64) -> u64 {
    let (r, low) = (w.re.rad().max(w.im.rad()), abs_bounds(w).0);
    if r <= low.mul_2exp(-(prec as i64)) {
        0
    } else if low.is_zero() {
        goal
    } else {
        (top(r) - top(low) + prec as i64).max(1) as u64
    }
}

/// A ball that contains W_k(z) for every z in the ball given. For an exact z each radius is at most 2^-prec |W_k(z)|,
/// and a real value has an exact 0 as its imaginary part. On a cut the value is the limit from above.
pub fn lambertw(k: i64, z: &CBall, prec: u64, cancel: &mut dyn FnMut() -> bool) -> Result<CBall, Error> {
    let stop = &mut Stop::new(cancel);
    let z = admit(z, prec)?;
    Ok(rounded(&over(k, &z, prec + 2, stop)?, prec + 6))
}

/// A ball that contains W_k'(z) for every z in the ball given (on a cut, the limit from above); for an exact z each
/// radius is at most 2^-prec |W_k'(z)|. W_0'(0) = 1.
pub fn derivative(k: i64, z: &CBall, prec: u64, cancel: &mut dyn FnMut() -> bool) -> Result<CBall, Error> {
    let stop = &mut Stop::new(cancel);
    let z = admit(z, prec)?;
    let exact = z.re.is_exact() && z.im.is_exact();
    let d = if exact { point_slope(k, &z, prec + 2, stop)? } else { slope_over(k, &z, prec + 2, stop)? };
    Ok(rounded(&d, prec + 6))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The first goal is usually enough; the promise has to hold when it isn't.
    #[test]
    fn a_derivative_from_too_few_bits() {
        let mut never = || false;
        let stop = &mut Stop::new(&mut never);
        for (re, im) in [(1i64, 0i64), (-3, 1), (-754, 0), (-753, 0)] {
            let z = CBall::new(Ball::exact(BigInt::from(re), -11), Ball::exact(BigInt::from(im), -11));
            for k in [-1, 0, 5] {
                for goal in 20..140 {
                    let d = slope_from(&mut Point::new(k, &z, stop).unwrap(), &z, 120, goal, stop).unwrap();
                    let low = abs_bounds(&d).0.mul_2exp(-120);
                    assert!(d.re.rad() <= low && d.im.rad() <= low, "{k} {re} {im} from {goal}: {d}");
                }
            }
        }
    }

    /// Next to -1/e a goal that is thousands of bits too low is made good in a few turns: the questions show the work.
    #[test]
    fn missing_bits_are_made_good_at_once() {
        let x = Ball::from_i64(-1).exp(9000).unwrap().rounded(8500).neg().add(&Ball::exact(BigInt::from(1), -8000), 20_000);
        let z = exact_c(&CBall::real(x));
        let work = |goal: Option<u64>| {
            let mut n = 0u64;
            let mut count = || {
                n += 1;
                false
            };
            let stop = &mut Stop::new(&mut count);
            let mut p = Point::new(0, &z, stop).unwrap();
            let goal = goal.unwrap_or(2010 + p.loss());
            slope_from(&mut p, &z, 2000, goal, stop).unwrap();
            n
        };
        work(None);
        let (one, more) = (work(None), work(Some(2100)));
        assert!(more <= 3 * one, "{one} {more}");
    }

    /// The bound itself: in the balls its first term is hidden by the second.
    #[test]
    fn the_change_by_a_root() {
        let f = |b: Mag| b.to_dyadic().map(|(m, e)| Ball::exact(m, e).to_f64_approx()).unwrap();
        let c = 2.0 * (2.0 / std::f64::consts::E).sqrt();
        for r in -20..20 {
            for low in -3..3 {
                let (x, z) = (2f64.powi(r), 2f64.powi(low));
                let near = |b: Mag, v: f64| f(b) >= v && f(b) <= 1.0002 * v;
                let bound = |k| change_by_root(k, Mag::pow2(r as i64), Mag::pow2(low as i64));
                let all = (2.0 * x + c * x.sqrt()) / z;
                assert!(near(bound(1), all) && near(bound(-7), all), "{r} {low}");
                assert!(near(bound(0), all.min(std::f64::consts::E * (x + c * x.sqrt()))), "{r} {low}");
            }
        }
    }

    /// Numbers of more than MAX_WP bits: cut at entry, and the ends of a real ball outwards.
    #[test]
    fn long_numbers_are_cut_outwards() {
        let odd = (BigInt::from(1) << 3_000_000u64) + BigInt::from(1);
        for m in [odd.clone(), -odd.clone(), &odd * BigInt::from(3) - BigInt::from(2), BigInt::from(2) - &odd * BigInt::from(3)] {
            let b = Ball::exact(m, -3_000_000);
            let z = admit(&CBall::new(b.clone(), b.clone()), 60).unwrap();
            for part in [&z.re, &z.im] {
                assert!(part.mid().0.bits() <= MAX_WP && part.contains(&b));
            }
            let (low, high) = ends(&b);
            assert!(low.mid().0.bits() <= MAX_WP && high.mid().0.bits() <= MAX_WP && low.is_exact() && high.is_exact());
            assert!(low.cmp(&b) == Some(Ordering::Less) && high.cmp(&b) == Some(Ordering::Greater));
            assert!(high.sub(&low, 100).upper_abs().le_pow2(3 - MAX_WP as i64));
        }
    }
    /// The highest goal tried leaves room for the bits that 1 + W loses next to -1/e; without that the last try fails
    /// and the answer is `PrecisionLimit` though the value can be had.
    #[test]
    fn a_goal_is_raised_up_to_the_last_one() {
        assert_eq!(raised(1000, 8, 10), 1008);
        assert_eq!(raised(1_000_000, 100_000, 0), 1_040_000 - 64);
        assert_eq!(raised(1_000_000, 100_000, 1000), 1_040_000 - 64 - 1000);
        assert_eq!(raised(500_000, 90_000, 900_000), 520_000 - 64);
        // beyond it: `value` refuses
        assert_eq!(raised(1_039_936, 7, 0), 1_039_943);
        assert_eq!(raised(1_038_936, 7, 1000), 1_038_943);
    }
}
