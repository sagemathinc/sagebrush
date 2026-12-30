//! Small tools on the engine's balls: signs, conversions, bounds, 1 + e z.

use crate::elem::exp_real;
use crate::{Error, Stop, MAX_WP};
use sagebrush_ball::{cmp_dyadic, Ball, CBall, Mag};
use sagebrush_bigint::BigInt;
use std::cmp::Ordering;

pub(crate) fn int(x: i64) -> BigInt {
    BigInt::from(x)
}

pub(crate) fn exact(b: &Ball) -> Ball {
    let (m, e) = b.mid();
    Ball::exact(m, e)
}

pub(crate) fn exact_c(w: &CBall) -> CBall {
    CBall::new(exact(&w.re), exact(&w.im))
}

/// The sign of a midpoint.
pub(crate) fn sign(b: &Ball) -> i32 {
    let (m, e) = b.mid();
    match cmp_dyadic(&m, e, &int(0), 0) {
        Ordering::Less => -1,
        Ordering::Equal => 0,
        Ordering::Greater => 1,
    }
}

pub(crate) fn is_zero(b: &Ball) -> bool {
    b.is_exact() && sign(b) == 0
}

/// The midpoint as f 2^t with 1/2 <= |f| <= 1 (0 for 0), relative error below 2^-52.
pub(crate) fn split(b: &Ball) -> (f64, i64) {
    let (m, e) = b.mid();
    let n = m.bits();
    if n == 0 {
        return (0.0, 0);
    }
    let s = n.saturating_sub(62);
    // (a shift of a negative integer rounds towards minus infinity: one unit in 2^61)
    let q = i64::try_from(&(m >> s)).unwrap_or(0);
    (q as f64 / (1u64 << (n - s)) as f64, e.saturating_add(n as i64))
}

/// f 2^t for trial values: 0 or infinity outside the range of doubles.
pub(crate) fn ldexp(f: f64, t: i64) -> f64 {
    let half = |t: i64| f64::from_bits(((t + 1023) as u64) << 52);
    let t = t.clamp(-2000, 2000);
    let a = t / 3;
    f * half(a) * half(a) * half(t - 2 * a)
}

pub(crate) fn to_f64(b: &Ball) -> f64 {
    let (f, t) = split(b);
    ldexp(f, t)
}

/// A finite double as an exact ball (0 for the others, which no caller passes on).
pub(crate) fn ball(x: f64) -> Ball {
    Ball::from_f64_exact(x).unwrap_or_else(Ball::zero)
}

/// The position of the top bit of an upper bound; i64::MIN / 4 for 0.
pub(crate) fn top(m: Mag) -> i64 {
    if m.is_zero() {
        i64::MIN / 4
    } else if m.is_inf() {
        i64::MAX / 4
    } else {
        m.top()
    }
}

pub(crate) fn min(a: Mag, b: Mag) -> Mag {
    if a < b {
        a
    } else {
        b
    }
}

fn from_mag(m: Mag) -> Ball {
    m.to_dyadic().map_or_else(Ball::indeterminate, |(m, e)| Ball::exact(m, e))
}

/// A lower bound of sqrt(a^2 + b^2) for lower bounds a and b. The larger is scaled to about 1 before it is squared
/// (the engine's exponents end at 2^40); a much smaller one is left out.
pub(crate) fn hypot_down(a: Mag, b: Mag) -> Mag {
    let (big, small) = if a < b { (b, a) } else { (a, b) };
    let t = top(big);
    if small.is_zero() || t - top(small) > 40 {
        return big;
    }
    let part = |m: Mag| from_mag(m.mul_2exp(-t)).sqr(64);
    part(big).add(&part(small), 64).sqrt(64).map_or(big, |n| n.lower_abs().mul_2exp(t))
}

/// Lower and upper bounds of |w| over the rectangle.
pub(crate) fn abs_bounds(w: &CBall) -> (Mag, Mag) {
    (hypot_down(w.re.lower_abs(), w.im.lower_abs()), w.upper_abs())
}

pub(crate) fn add_error(w: &CBall, err: Mag, real: bool) -> CBall {
    CBall::new(w.re.add_error(err), if real { w.im.clone() } else { w.im.add_error(err) })
}

pub(crate) fn finite(w: &CBall) -> bool {
    w.re.is_finite() && w.im.is_finite()
}

/// An approximation of arg(x + iy) in (-pi, pi], good to 0.0713, made with + - * / alone (SPEC.md, section 4.4).
/// Midpoints only; not both 0.
pub(crate) fn crude_arg(x: &Ball, y: &Ball) -> f64 {
    let ((fx, tx), (fy, ty)) = (split(x), split(y));
    let (sx, sy) = (sign(x), sign(y));
    if sy == 0 {
        return if sx < 0 { std::f64::consts::PI } else { 0.0 };
    }
    let (ax, ay) = (fx.abs(), fy.abs());
    let ratio = |a: f64, b: f64, t: i64| if t < -60 { 0.0 } else { a / b * ldexp(1.0, t) };
    let x_larger = sx != 0 && (tx > ty || (tx == ty && ax >= ay));
    let q = std::f64::consts::FRAC_PI_4;
    let a = if x_larger { q * ratio(ay, ax, ty - tx) } else { 2.0 * q - if sx == 0 { 0.0 } else { q * ratio(ax, ay, tx - ty) } };
    let a = if sx < 0 { 4.0 * q - a } else { a };
    if sy < 0 {
        -a
    } else {
        a
    }
}

/// Whether z is so near -1/e that 1 + e z has to be computed. For a real z that is not near,
/// `z > -0.36788` (in doubles) decides the side: the margin is 0.05.
pub(crate) fn near_branch_point(z: &CBall) -> bool {
    (to_f64(&z.re) + 0.36788).abs() < 0.05 && to_f64(&z.im).abs() < 0.05
}

/// 1 + e z for an exact z, with 60 correct bits in norm; the precision is doubled up to MAX_WP.
pub(crate) fn one_plus_ez(z: &CBall, stop: &mut Stop) -> Result<CBall, Error> {
    let mut wp = 128;
    loop {
        let e = exp_real(&Ball::one(), wp, stop);
        stop.check()?;
        let e = e.ok_or(Error::PrecisionLimit)?;
        let s = CBall::new(z.re.rounded(wp).mul(&e, wp).add(&Ball::one(), wp), z.im.rounded(wp).mul(&e, wp));
        let (low, _) = abs_bounds(&s);
        if s.re.rad().max(s.im.rad()) < low.mul_2exp(-60) {
            return Ok(s);
        }
        if wp == MAX_WP {
            return Err(Error::PrecisionLimit);
        }
        wp = (2 * wp).min(MAX_WP);
    }
}

/// The order of an exact real x and -1/e, which are never equal.
pub(crate) fn above_branch_point(x: &Ball, stop: &mut Stop) -> Result<bool, Error> {
    let z = CBall::real(x.clone());
    if !near_branch_point(&z) {
        return Ok(to_f64(x) > -0.36788);
    }
    Ok(one_plus_ez(&z, stop)?.re.is_positive())
}

/// A lower bound of |1 + e z| over a rectangle that is not exact, from its exact ends (SPEC.md, section 5): not 0
/// unless the rectangle holds -1/e.
pub(crate) fn branch_gap(z: &CBall, stop: &mut Stop) -> Result<Mag, Error> {
    let end = |(m, e): (BigInt, i64)| Ball::exact(m, e);
    let (low, high) = (end(z.re.lower()), end(z.re.upper()));
    let nearest = if above_branch_point(&low, stop)? {
        Some(low)
    } else if !above_branch_point(&high, stop)? {
        Some(high)
    } else {
        None
    };
    let across = match nearest {
        Some(x) => one_plus_ez(&CBall::real(x), stop)?.re.lower_abs(),
        None => Mag::ZERO,
    };
    // e > 2.718
    let up = z.im.lower_abs().mul_down(Mag::from_u64(178_126).mul_2exp(-16));
    Ok(hypot_down(across, up))
}

/// m 2^e rounded to the nearest double, ties to even; magnitudes below 2^1000 only.
pub(crate) fn round_f64(m: &BigInt, e: i64) -> f64 {
    let n = m.bits() as i64;
    if n == 0 {
        return 0.0;
    }
    let negative = cmp_dyadic(m, 0, &int(0), 0) == Ordering::Less;
    let a = if negative { -m } else { m.clone() };
    let unit = (e + n - 53).max(-1074);
    let s = unit - e;
    let q = if s <= 0 {
        a << (-s) as u64
    } else if s > n + 1 {
        int(0)
    } else {
        let half = a.bit(s as u64 - 1);
        let more = a.trailing_zeros().unwrap_or(0) < s as u64 - 1;
        let q: BigInt = a >> s as u64;
        let up = half && (more || q.bit(0));
        if up {
            q + int(1)
        } else {
            q
        }
    };
    let q = i64::try_from(&q).unwrap_or(0) as f64;
    // (exact: the result is a double, and so is what lies between)
    let x = if unit < -900 { q * ldexp(1.0, unit + 600) * ldexp(1.0, -600) } else { q * ldexp(1.0, unit) };
    if negative {
        -x
    } else {
        x
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounding_to_doubles() {
        let r = |m: i64, e: i64| round_f64(&int(m), e);
        let p = 1i64 << 53;
        for (m, v) in [(p + 1, p), (p + 3, p + 4), (2 * p + 2, 2 * p), (2 * p + 3, 2 * p + 4), (2 * p - 1, 2 * p), (5, 5), (0, 0)] {
            assert_eq!((r(m, 0), r(-m, 0)), (v as f64, -(v as f64)), "{m}");
            assert_eq!(r(m, 700), v as f64 * 2f64.powi(700));
        }
        // subnormal doubles: units of 2^-1074
        let u = f64::from_bits;
        for (m, e, v) in [(1, -1075, 0), (3, -1075, 2), (5, -1075, 2), (7, -1077, 1), (1, -9000, 0), (2 * p - 1, -1127, 2), (2 * p - 3, -1075, p as u64 - 2)] {
            assert_eq!(r(m, e), u(v), "{m} {e}");
        }
        assert_eq!(r(1, -1022), f64::MIN_POSITIVE);
        assert_eq!(r(p - 1, -1074), u(p as u64 - 1));
    }

    #[test]
    fn the_gap_to_the_branch_point() {
        let mut never = || false;
        let stop = &mut Stop::new(&mut never);
        let e = std::f64::consts::E;
        // the middle and radius of each part in eighths, and the point of the rectangle nearest to -1/e
        for (x, r, y, s, nx, ny) in [(0i64, 8u64, 2i64, 1u64, -1.0 / e, 0.125), (12, 4, -28, 4, 1.0, -3.0), (-12, 4, 28, 4, -1.0, 3.0), (-12, 4, 0, 4, -1.0, 0.0), (0, 1, 1, 1, -0.125, 0.0), (0, 8, 0, 1, -1.0 / e, 0.0)] {
            let part = |m: i64, r: u64| Ball::exact(int(m), -3).add_error(Mag::from_u64(r).mul_2exp(-3));
            let gap = from_mag(branch_gap(&CBall::new(part(x, r), part(y, s)), stop).unwrap()).to_f64_approx();
            let exact = (1.0 + e * nx).hypot(e * ny);
            assert!(gap <= exact + 1e-15 && gap >= 0.9998 * exact - 1e-15, "{x} {y}: {gap} {exact}");
        }
    }

    /// Parts whose squares are outside the engine's exponents.
    #[test]
    fn bounds_of_the_modulus_at_all_scales() {
        let one = Mag::from_u64(1);
        for e in [0, 1 << 38, (1 << 39) + 70, (1 << 40) - 8] {
            for s in [e, -e] {
                for (a, b, up, down) in [(3i64, 4i64, 5.01, 4.99), (-1, 0, 1.01, 0.99), (0, 1, 1.01, 0.99), (1, 1, 1.415, 1.414)] {
                    let w = CBall::new(Ball::exact(int(a), s), Ball::exact(int(b), s));
                    let (l, u) = abs_bounds(&w);
                    let f = |m: Mag| from_mag(m.mul_2exp(-s)).to_f64_approx();
                    assert!(f(l) > down && f(u) < up && l <= u, "{a} {b} {s}");
                }
                // one part far below the other
                let w = CBall::new(Ball::exact(int(1), s), Ball::exact(int(1), -s));
                let (l, u) = abs_bounds(&w);
                assert!(l >= one.mul_2exp(s.abs()) && l <= u);
            }
        }
        let wide = CBall::new(Ball::one().add_error(one), Ball::zero());
        assert!(abs_bounds(&wide).0.is_zero());
    }

    #[test]
    fn a_crude_argument() {
        for i in -400..=400 {
            for (x, y) in [(i as f64, 100.0), (100.0, i as f64), (i as f64, -100.0), (-100.0, i as f64)] {
                let a = crude_arg(&ball(x), &ball(y));
                assert!((a - (y + 0.0).atan2(x)).abs() < 0.0713, "{x} {y} {a}");
            }
        }
    }
    /// 1 + e z next to its zero: 60 correct bits, and the side of -1/e.
    #[test]
    fn sixty_bits_of_one_plus_ez() {
        let mut never = || false;
        let stop = &mut Stop::new(&mut never);
        let c = exact(&Ball::from_i64(-1).exp(2000).unwrap().neg().rounded(1900));
        for m in [20i64, 60, 126, 127, 300, 1000] {
            for right in [true, false] {
                let d = Ball::exact(int(if right { 1 } else { -1 }), -m);
                let x = c.add(&d, 3000);
                assert!(x.is_exact() && above_branch_point(&x, stop) == Ok(right), "{m}");
                let s = one_plus_ez(&CBall::real(x), stop).unwrap().re;
                // 1 + e (-1/e + d) = e d
                assert!(s.overlaps(&Ball::one().exp(200).unwrap().mul(&d, 200)) && s.rel_accuracy_bits() >= 59, "{m}: {s}");
            }
        }
    }
}
