//! What the iteration needs of a number: real balls and complex rectangles.

use sagebrush_ball::{Ball, CBall, Mag};

/// A ball, real or complex.
pub(crate) trait Num: Clone {
    fn from_ball(b: Ball) -> Self;
    fn add(&self, o: &Self, p: u64) -> Self;
    fn sub(&self, o: &Self, p: u64) -> Self;
    fn mul(&self, o: &Self, p: u64) -> Self;
    fn div(&self, o: &Self, p: u64) -> Option<Self>;
    /// Principal square root; `None` if the enclosure meets the cut (an exact 0 has the root 0).
    fn sqrt(&self, p: u64) -> Option<Self>;
    fn shift(&self, k: i64) -> Self;
    fn mul_small(&self, k: i64, p: u64) -> Self;
    fn div_small(&self, k: i64, p: u64) -> Self;
    /// An error of modulus at most e whose imaginary part is at most im.
    fn add_errors(&self, e: Mag, im: Mag) -> Self;
    /// Upper bound of the imaginary part's modulus.
    fn im_upper(&self) -> Mag;
    /// The value, known to be real, without the noise in its imaginary part.
    fn known_real(self) -> Self;
    /// Upper bound of the modulus.
    fn upper(&self) -> Mag;
    /// Whether the closed disc of radius rho |z| about every z of the ball misses (-oo, 0].
    fn disc_off_cut(&self, rho: Mag) -> bool;
    /// Certainly Re z > 0.
    fn right(&self) -> bool;
    fn finite(&self) -> bool;
    /// Lower bound of |z| over the ball.
    fn low(&self) -> Mag;
    fn is_zero(&self) -> bool;
    /// 1 or -1 if the three roots are certainly in the open upper or lower right quadrant and their sum is nearer to the
    /// imaginary axis than to the real one, else 0.
    fn beside_cut(_: &[&Self; 3]) -> i64 {
        0
    }
    /// i^k times the number. (A real one is never turned.)
    fn quarters(self, _: i64) -> Self {
        self
    }

    fn one() -> Self {
        Self::from_ball(Ball::one())
    }
    fn sqr(&self, p: u64) -> Self {
        self.mul(self, p)
    }
}

pub(crate) fn ball_is_zero(b: &Ball) -> bool {
    b.is_exact() && b.upper_abs().is_zero()
}

impl Num for Ball {
    fn from_ball(b: Ball) -> Ball {
        b
    }
    fn add(&self, o: &Ball, p: u64) -> Ball {
        Ball::add(self, o, p)
    }
    fn sub(&self, o: &Ball, p: u64) -> Ball {
        Ball::sub(self, o, p)
    }
    fn mul(&self, o: &Ball, p: u64) -> Ball {
        Ball::mul(self, o, p)
    }
    fn div(&self, o: &Ball, p: u64) -> Option<Ball> {
        Ball::div(self, o, p)
    }
    fn sqrt(&self, p: u64) -> Option<Ball> {
        if ball_is_zero(self) || self.is_positive() {
            Ball::sqrt(self, p)
        } else {
            None
        }
    }
    fn shift(&self, k: i64) -> Ball {
        self.mul_2exp(k)
    }
    fn mul_small(&self, k: i64, p: u64) -> Ball {
        self.mul_i64(k, p)
    }
    fn div_small(&self, k: i64, p: u64) -> Ball {
        self.div_i64(k, p)
    }
    fn add_errors(&self, e: Mag, _: Mag) -> Ball {
        self.add_error(e)
    }
    fn im_upper(&self) -> Mag {
        Mag::ZERO
    }
    fn known_real(self) -> Ball {
        self
    }
    fn upper(&self) -> Mag {
        self.upper_abs()
    }
    fn disc_off_cut(&self, rho: Mag) -> bool {
        self.is_positive() && rho < Mag::pow2(0)
    }
    fn right(&self) -> bool {
        self.is_positive()
    }
    fn low(&self) -> Mag {
        self.lower_abs()
    }
    fn finite(&self) -> bool {
        self.is_finite()
    }
    fn is_zero(&self) -> bool {
        ball_is_zero(self)
    }
}

/// A ball from an exact nonnegative bound.
fn of_mag(m: Mag) -> Ball {
    match m.to_dyadic() {
        Some((m, e)) => Ball::exact(m, e),
        None => Ball::indeterminate(),
    }
}

fn centre(b: &Ball) -> Ball {
    let (m, e) = b.mid();
    Ball::exact(m, e)
}

/// The rectangle's root from the value at its centre and the bounds of SPEC.md, "Rounding, balls".
fn sqrt_rect(z: &CBall, p: u64) -> Option<CBall> {
    let v = CBall::new(centre(&z.re), centre(&z.im)).sqrt(p)?;
    let (rx, ry) = (z.re.rad(), z.im.rad());
    if rx.is_zero() && ry.is_zero() {
        return Some(v);
    }
    let r = rx.add(ry);
    // |z0| = u^2 + v^2; L = |z0| - (rx + ry), rounded down
    let l = v.re.sqr(48).add(&v.im.sqr(48), 48).add_error(r).lower_abs();
    if l.is_zero() {
        return None;
    }
    let root_l = Ball::sqrt(&of_mag(l), 48)?.lower_abs();
    let grow = r.div(root_l).mul_2exp(-1);
    let (mut u, mut w) = (v.re.upper_abs().add(grow), v.im.upper_abs().add(grow));
    // u v = y/2 and the larger of |u|, |v| is at least sqrt(|z|/2): the smaller is at most |y|/sqrt(2 L)
    let least = z.im.upper_abs().div(root_l).mul(Mag::from_u64(3).mul_2exp(-2));
    if z.re.is_positive() {
        w = Ord::min(w, least);
    } else if z.re.is_negative() {
        u = Ord::min(u, least);
    }
    let du = u.mul(rx).add(w.mul(ry)).div(l).mul_2exp(-1);
    let dv = w.mul(rx).add(u.mul(ry)).div(l).mul_2exp(-1);
    Some(CBall::new(v.re.add_error(du), v.im.add_error(dv)))
}

impl Num for CBall {
    fn from_ball(b: Ball) -> CBall {
        CBall::real(b)
    }
    fn add(&self, o: &CBall, p: u64) -> CBall {
        CBall::add(self, o, p)
    }
    fn sub(&self, o: &CBall, p: u64) -> CBall {
        CBall::sub(self, o, p)
    }
    fn mul(&self, o: &CBall, p: u64) -> CBall {
        CBall::mul(self, o, p)
    }
    fn div(&self, o: &CBall, p: u64) -> Option<CBall> {
        CBall::div(self, o, p)
    }
    fn sqrt(&self, p: u64) -> Option<CBall> {
        if !self.finite() {
            return None;
        }
        if ball_is_zero(&self.im) && (ball_is_zero(&self.re) || self.re.is_positive()) {
            return Some(CBall::real(Ball::sqrt(&self.re, p)?));
        }
        if !self.re.is_positive() && !self.im.is_nonzero() {
            return None;
        }
        sqrt_rect(self, p).or_else(|| CBall::sqrt(self, p))
    }
    fn shift(&self, k: i64) -> CBall {
        self.mul_2exp(k)
    }
    fn mul_small(&self, k: i64, p: u64) -> CBall {
        self.scale(&Ball::from_i64(k), p)
    }
    fn div_small(&self, k: i64, p: u64) -> CBall {
        self.div_i64(k, p)
    }
    fn add_errors(&self, e: Mag, im: Mag) -> CBall {
        CBall::new(self.re.add_error(e), self.im.add_error(Ord::min(e, im)))
    }
    fn im_upper(&self) -> Mag {
        self.im.upper_abs()
    }
    fn known_real(self) -> CBall {
        CBall::real(self.re)
    }
    fn upper(&self) -> Mag {
        self.upper_abs()
    }
    fn disc_off_cut(&self, rho: Mag) -> bool {
        let r = rho.mul(self.upper_abs());
        rho < Mag::pow2(0) && ((self.re.is_positive() && self.re.lower_abs() > r) || self.im.lower_abs() > r)
    }
    fn right(&self) -> bool {
        self.re.is_positive()
    }
    fn low(&self) -> Mag {
        self.re.lower_abs().max(self.im.lower_abs())
    }
    fn finite(&self) -> bool {
        self.re.is_finite() && self.im.is_finite()
    }
    fn is_zero(&self) -> bool {
        ball_is_zero(&self.re) && ball_is_zero(&self.im)
    }
    fn beside_cut(v: &[&CBall; 3]) -> i64 {
        let side = |f: &dyn Fn(&Ball) -> bool| v.iter().all(|z| z.re.is_positive() && f(&z.im));
        let k = if side(&|y| y.is_positive()) {
            1
        } else if side(&|y| y.is_negative()) {
            -1
        } else {
            return 0;
        };
        let sum = |f: &dyn Fn(&CBall) -> &Ball| f(v[0]).add(f(v[1]), 64).add(f(v[2]), 64);
        if sum(&|z| &z.im).lower_abs() > sum(&|z| &z.re).upper_abs() { k } else { 0 }
    }
    fn quarters(self, k: i64) -> CBall {
        match k.rem_euclid(4) {
            0 => self,
            1 => CBall::new(self.im.neg(), self.re),
            2 => self.neg(),
            _ => CBall::new(self.im, self.re.neg()),
        }
    }
}

/// Lower bound of cos^2(arg(z)/2) = (|z| + Re z)/(2 |z|); at Re z < 0 it is (Im z)^2/((|z| - Re z) 2 |z|) >= (Im z)^2/(4 |z|^2).
pub(crate) fn half_cos2(z: &CBall) -> Mag {
    if ball_is_zero(&z.re) || z.re.is_positive() {
        return Mag::pow2(-1);
    }
    let (y, r) = (z.im.lower_abs(), z.upper_abs());
    y.mul_down(y).div_down(r.mul(r)).mul_2exp(-2)
}

/// Bits known of a ball beside its size (the error's place below the value's); exact: all.
pub(crate) fn good_bits(b: &Ball) -> i64 {
    b.rel_accuracy_bits()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn b(x: f64) -> Ball {
        Ball::from_f64_exact(x).unwrap()
    }

    #[test]
    fn half_cos2_is_a_lower_bound() {
        for t in [0.0f64, 0.7, 1.5, 1.6, 2.5, 3.0, 3.14159, -0.3, -2.0, -3.1] {
            let z = CBall::new(b(3.0 * t.cos()), b(3.0 * t.sin()));
            let (w, c) = (half_cos2(&z), (t / 2.0).cos().powi(2));
            let w = Ball::zero().add_error(w).rad_f64_approx();
            assert!(w <= c * (1.0 + 1e-9) && w > c * 0.2, "{t} {w} {c}");
        }
    }

    /// Turned only if that is certain: all on one side, the sum past pi/4.
    #[test]
    fn turning() {
        let c = |x: f64, y: f64| CBall::new(b(x), b(y));
        let k = |v: [CBall; 3]| CBall::beside_cut(&v.each_ref());
        assert_eq!(k([c(1.0, 9.0), c(1.0, 2.0), c(1.0, 0.5)]), 1);
        assert_eq!(k([c(1.0, -9.0), c(1.0, -2.0), c(1.0, -0.5)]), -1);
        assert_eq!(k([c(1.0, 9.0), c(1.0, 2.0), c(1.0, -0.5)]), 0);
        assert_eq!(k([c(1.0, 9.0), c(1.0, 2.0), c(0.0, 0.5)]), 0);
        assert_eq!(k([c(3.0, 1.0), c(1.0, 2.0), c(1.0, 1.0)]), 0);
        assert_eq!(k([c(1.0, 9.0), c(1.0, 2.0), CBall::new(b(1.0), b(0.5).add_error(Mag::pow2(-1)))]), 0);
        let z = c(3.0, 5.0);
        for (q, w) in [(0, c(3.0, 5.0)), (1, c(-5.0, 3.0)), (2, c(-3.0, -5.0)), (3, c(5.0, -3.0)), (-1, c(5.0, -3.0))] {
            let d = z.clone().quarters(q).sub(&w, 60);
            assert!(Num::is_zero(&d), "{q}");
        }
    }

    /// The four corners' roots are inside, for flat, tall and square rectangles, also beside the cut.
    #[test]
    fn root_of_a_rectangle() {
        for (x, y) in [(2.0, 1.0), (-2.0, 0.5), (-2.0, 1e-6), (2.0, 1e-6), (-2.0, -1e-30), (1e-20, 3.0), (-1e-20, 3.0), (0.3, -2.0)] {
            for (rx, ry) in [(0.1, 0.0), (0.0, 0.4), (0.1, 0.4), (0.01, 0.01), (1e-9, 1e-3)] {
                let (rx, ry) = (rx * f64::abs(x), ry * f64::abs(y));
                let z = CBall::new(b(x).add_error(b(rx).upper_abs()), b(y).add_error(b(ry).upper_abs()));
                let w = sqrt_rect(&z, 200).unwrap();
                for (s, t) in [(1.0, 1.0), (1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0), (0.0, 1.0), (1.0, 0.0)] {
                    let corner = CBall::new(b(x).add(&b(s * rx), 2000), b(y).add(&b(t * ry), 2000));
                    assert!(w.contains(&Num::sqrt(&corner, 300).unwrap()), "{x} {y} {rx} {ry} {s} {t}");
                }
                // the small part keeps a relative radius of the order of the argument's
                let small = if w.re.rad() < w.im.rad() { &w.re } else { &w.im };
                assert!(small.rel_accuracy_bits() >= 0, "{x} {y} {rx} {ry}: {small}");
            }
        }
    }
}
