//! Complex balls as rectangles: a real ball for each part.

use crate::ball::Ball;
use crate::mag::Mag;

#[derive(Clone, Debug)]
pub struct CBall {
    pub re: Ball,
    pub im: Ball,
}

impl CBall {
    pub fn zero() -> CBall {
        CBall { re: Ball::zero(), im: Ball::zero() }
    }

    pub fn real(re: Ball) -> CBall {
        CBall { re, im: Ball::zero() }
    }

    pub fn new(re: Ball, im: Ball) -> CBall {
        CBall { re, im }
    }

    pub fn add(&self, o: &CBall, prec: u64) -> CBall {
        CBall { re: self.re.add(&o.re, prec), im: self.im.add(&o.im, prec) }
    }

    pub fn sub(&self, o: &CBall, prec: u64) -> CBall {
        CBall { re: self.re.sub(&o.re, prec), im: self.im.sub(&o.im, prec) }
    }

    pub fn neg(&self) -> CBall {
        CBall { re: self.re.neg(), im: self.im.neg() }
    }

    /// (a + bi)(c + di) = (ac - bd) + (ad + bc) i, each part a ball
    /// expression (so each part encloses its real function of the four).
    pub fn mul(&self, o: &CBall, prec: u64) -> CBall {
        let (a, b, c, d) = (&self.re, &self.im, &o.re, &o.im);
        CBall { re: a.mul(c, prec).sub(&b.mul(d, prec), prec), im: a.mul(d, prec).add(&b.mul(c, prec), prec) }
    }

    pub fn sqr(&self, prec: u64) -> CBall {
        self.mul(self, prec)
    }

    /// times a real ball.
    pub fn scale(&self, k: &Ball, prec: u64) -> CBall {
        CBall { re: self.re.mul(k, prec), im: self.im.mul(k, prec) }
    }

    pub fn div_i64(&self, k: i64, prec: u64) -> CBall {
        CBall { re: self.re.div_i64(k, prec), im: self.im.div_i64(k, prec) }
    }

    pub fn mul_2exp(&self, k: i64) -> CBall {
        CBall { re: self.re.mul_2exp(k), im: self.im.mul_2exp(k) }
    }

    /// An error of modulus at most err: added to both parts.
    pub fn add_error(&self, err: Mag) -> CBall {
        CBall { re: self.re.add_error(err), im: self.im.add_error(err) }
    }

    /// An upper bound for |z| over the rectangle.
    pub fn upper_abs(&self) -> Mag {
        let (a, b) = (self.re.upper_abs(), self.im.upper_abs());
        a.mul(a).add(b.mul(b)).sqrt()
    }

    /// 1/z (None if the rectangle may contain 0): conj(z) / |z|^2.
    pub fn recip(&self, prec: u64) -> Option<CBall> {
        // (capped first: BALL-F10)
        let prec = crate::funcs::cap(prec);
        let wp = prec + 8;
        let n = self.re.sqr(wp).add(&self.im.sqr(wp), wp);
        Some(CBall { re: self.re.div(&n, prec)?, im: self.im.neg().div(&n, prec)? })
    }

    pub fn div(&self, o: &CBall, prec: u64) -> Option<CBall> {
        let prec = crate::funcs::cap(prec);
        Some(self.mul(&o.recip(prec + 8)?, prec))
    }

    /// exp(x + iy) = exp(x) (cos y + i sin y). Each real function
    /// propagates its input radius. Each product adds |a|s + |b|r + rs
    /// for factors a +/- r and b +/- s, plus midpoint rounding. None
    /// propagates the real functions' range restrictions.
    pub fn exp(&self, prec: u64) -> Option<CBall> {
        let prec = crate::funcs::cap(prec);
        let wp = prec + 16;
        let scale = self.re.exp(wp)?;
        Some(CBall::new(self.im.cos(wp)?, self.im.sin(wp)?).scale(&scale, prec))
    }

    /// On the slit plane, enclose a function from its point values.
    /// Each component of log and sqrt is monotone along any horizontal
    /// or vertical segment in one closed quadrant (see below). Splitting
    /// at the axes therefore puts every extremum at a grid vertex.
    /// Ball::hull includes both endpoint radii and rounds outwards.
    fn on_slit_plane(&self, prec: u64, f: fn(&Ball, &Ball, u64) -> Option<CBall>) -> Option<CBall> {
        if !self.re.is_finite() || !self.im.is_finite()
            || (self.im.contains_zero() && !self.re.is_positive())
        {
            return None;
        }
        let prec = crate::funcs::cap(prec);
        if self.re.is_exact() && self.im.is_exact() {
            return f(&self.re, &self.im, prec);
        }

        fn nodes(b: &Ball) -> impl Iterator<Item = Ball> {
            let point = |(m, e)| Ball::exact(m, e);
            std::iter::once(point(b.lower()))
                .chain((!b.is_exact()).then(|| point(b.upper())))
                .chain((!b.is_exact() && b.contains_zero()).then(Ball::zero))
        }

        let mut range: Option<CBall> = None;
        for x in nodes(&self.re) {
            for y in nodes(&self.im) {
                if !x.is_finite() || !y.is_finite() {
                    return None;
                }
                let v = f(&x, &y, prec + 8)?;
                range = Some(match range {
                    None => v,
                    Some(r) => CBall::new(Ball::hull(&r.re, &v.re), Ball::hull(&r.im, &v.im)),
                });
            }
        }
        Some(range?.rounded(prec))
    }

    fn rounded(&self, prec: u64) -> CBall {
        CBall::new(self.re.rounded(prec), self.im.rounded(prec))
    }

    /// Principal log. None if the rectangle meets the closed negative
    /// real axis (including zero) or the real operations cannot certify it.
    /// The gradients of log |z| and arg z are (x,y)/|z|^2 and (-y,x)/|z|^2,
    /// so each partial derivative has fixed sign in a quadrant.
    pub fn log(&self, prec: u64) -> Option<CBall> {
        self.on_slit_plane(prec, |x, y, prec| {
            let wp = prec + 16;
            // All rounding in x^2 + y^2 is carried through log. Halving
            // is exact. Divide by the larger component for atan, adding
            // the radius of the signed pi or pi/2 correction if needed.
            let re = x.sqr(wp).add(&y.sqr(wp), wp).log(wp)?.mul_2exp(-1);
            let signed_pi = || if y.is_negative() { crate::pi(wp).neg() } else { crate::pi(wp) };
            let im = if x.upper_abs() >= y.upper_abs() {
                let a = y.div(x, wp)?.atan(wp);
                if x.is_negative() { signed_pi().add(&a, wp) } else { a }
            } else {
                signed_pi().mul_2exp(-1).sub(&x.div(y, wp)?.atan(wp), wp)
            };
            Some(CBall::new(re, im).rounded(prec))
        })
    }

    /// Principal square root, with the same cut refusal as log.
    /// For sqrt(z) = u + iv, the gradients are (u,v)/(2|z|) and
    /// (-v,u)/(2|z|), with u > 0 and sign(v) = sign(y).
    pub fn sqrt(&self, prec: u64) -> Option<CBall> {
        self.on_slit_plane(prec, |x, y, prec| {
            let wp = prec + 16;
            // u^2 + v^2 = |z|, u^2 - v^2 = x. Compute the larger
            // magnitude without subtraction. Both real square roots
            // include propagated and rounding error. For the smaller
            // component use 2uv = y, with Ball::div certifying a
            // nonzero denominator and propagating its whole radius.
            let r = x.sqr(wp).add(&y.sqr(wp), wp).sqrt(wp)?;
            let a = r.add(&x.abs(), wp).mul_2exp(-1).sqrt(wp)?;
            let b = y.div(&a, wp)?.mul_2exp(-1);
            let root = if x.is_negative() {
                CBall::new(b.abs(), if y.is_negative() { a.neg() } else { a })
            } else {
                CBall::new(a, b)
            };
            Some(root.rounded(prec))
        })
    }

    /// exp(w log z), with log's cut refusal. Complex multiplication
    /// sums the two real product bounds per part, then exp propagates
    /// both resulting radii, including uncertainty in w.
    pub fn pow(&self, w: &CBall, prec: u64) -> Option<CBall> {
        let prec = crate::funcs::cap(prec);
        let wp = prec + 24;
        w.mul(&self.log(wp)?, wp).exp(prec)
    }

    /// Integer powers have no cut. For n < 0 first enclose 1/z (None
    /// if undecided). Each product encloses all pairs, hence also the
    /// diagonal pairs in each squaring. As for Ball, z^0 = 1.
    pub fn pow_i64(&self, n: i64, prec: u64) -> Option<CBall> {
        let prec = crate::funcs::cap(prec);
        let mut k = n.unsigned_abs();
        let wp = prec + 2 * (64 - k.leading_zeros() as u64) + 8;
        let mut r = CBall::real(Ball::one());
        let mut b = if n < 0 { self.recip(wp)? } else { self.clone() };
        while k > 0 {
            if k & 1 == 1 {
                r = r.mul(&b, wp);
            }
            k >>= 1;
            if k > 0 {
                b = b.sqr(wp);
            }
        }
        Some(r.rounded(prec))
    }

    // sin(x+iy) = sin x cosh y + i cos x sinh y
    // cos(x+iy) = cos x cosh y - i sin x sinh y.
    // Each hyperbolic radius is half the sum of both exponential
    // radii and the addition/subtraction error. Real products then
    // propagate both factors' errors as in exp.
    fn sin_cos(&self, prec: u64) -> Option<(CBall, CBall)> {
        let prec = crate::funcs::cap(prec);
        let wp = prec + 16;
        let (s, c) = (self.re.sin(wp)?, self.re.cos(wp)?);
        let (p, m) = (self.im.exp(wp)?, self.im.neg().exp(wp)?);
        let ch = p.add(&m, wp).mul_2exp(-1);
        let sh = p.sub(&m, wp).mul_2exp(-1);
        Some((
            CBall::new(s.mul(&ch, prec), c.mul(&sh, prec)),
            CBall::new(c.mul(&ch, prec), s.mul(&sh, prec).neg()),
        ))
    }

    pub fn sin(&self, prec: u64) -> Option<CBall> {
        Some(self.sin_cos(prec)?.0)
    }

    pub fn cos(&self, prec: u64) -> Option<CBall> {
        Some(self.sin_cos(prec)?.1)
    }

    /// sin z / cos z. div propagates both rectangles, refusing a
    /// possible pole when it cannot certify the reciprocal.
    pub fn tan(&self, prec: u64) -> Option<CBall> {
        let prec = crate::funcs::cap(prec);
        let (s, c) = self.sin_cos(prec + 16)?;
        s.div(&c, prec)
    }

    /// Principal atan = (log(1+iz) - log(1-iz))/(2i). The two logs
    /// reject the rays from +/-i out along the imaginary axis. Their
    /// radii add on subtraction, then rotate and halve exactly.
    pub fn atan(&self, prec: u64) -> Option<CBall> {
        let prec = crate::funcs::cap(prec);
        let wp = prec + 24;
        let one = CBall::real(Ball::one());
        let iz = CBall::new(self.im.neg(), self.re.clone());
        let a = one.add(&iz, wp).log(wp)?;
        let b = one.sub(&iz, wp).log(wp)?;
        let d = a.sub(&b, prec);
        Some(CBall::new(d.im, d.re.neg()).mul_2exp(-1))
    }

    pub fn contains(&self, o: &CBall) -> bool {
        self.re.contains(&o.re) && self.im.contains(&o.im)
    }

    pub fn overlaps(&self, o: &CBall) -> bool {
        self.re.overlaps(&o.re) && self.im.overlaps(&o.im)
    }
}

impl std::fmt::Display for CBall {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{} + {} i", self.re, self.im)
    }
}
