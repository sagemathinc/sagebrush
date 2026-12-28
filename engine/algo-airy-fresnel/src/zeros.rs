//! Zeros of C, S and C + iS: SPEC.md, "Zeros".
use crate::sector::{cs, Arg, EXACT};
use crate::{join, to_real, Complex, Error};
use sagebrush_ball::{pi, Ball, CBall, Mag};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    C,
    S,
    /// C + iS; its zeros are given in the fourth quadrant. Their conjugates are the zeros of C - iS.
    Sum,
}
/// The largest number of a zero.
pub const MAX_INDEX: u64 = 1 << 52;

/// Working precision, and that of the first steps.
const P: u64 = 160;
const FIRST: u64 = 70;

/// 4n - c
fn center(kind: Kind, n: u64) -> Ball {
    let twice = 8 * n as i64 - match kind { Kind::C => 2, Kind::S => 0, Kind::Sum => 1 };
    Ball::from_i64(twice).mul_2exp(-1)
}
/// the midpoint, to p bits
fn middle(z: &CBall, p: u64) -> CBall {
    let f = |b: &Ball| { let (m, e) = b.rounded(p).mid(); Ball::exact(m, e) };
    CBall::new(f(&z.re), f(&z.im))
}

/// C, S or C - iS at an exact z in the sector
fn value(kind: Kind, z: &CBall, p: u64) -> Option<CBall> {
    let (c, s) = cs(&Arg::plain(z.re.clone(), z.im.clone()), p + 8)?;
    Some(match kind {
        Kind::C => c,
        Kind::S => s,
        Kind::Sum => CBall::new(c.re.add(&s.im, p), c.im.sub(&s.re, p)),
    })
}
/// its derivative cos, sin or e^(-i theta), theta = pi z^2/2, on a ball
fn slope(kind: Kind, z: &CBall, p: u64) -> Option<CBall> {
    let q = p + 64;
    let t = z.sqr(q).scale(&pi(q).mul_2exp(-1), q);
    match kind {
        Kind::C => t.cos(p),
        Kind::S => t.sin(p),
        Kind::Sum => CBall::new(t.im, t.re.neg()).exp(p),
    }
}

/// The zero number n with 0 < Im z < Re z of C, S or C - iS, enclosed.
fn enclose(kind: Kind, n: u64) -> Option<CBall> {
    let (p, m) = (FIRST, center(kind, n));
    let pi = pi(p);
    // z^2 = 4n - c + (2i/pi) log(pi z/k), nearly
    let k2 = if kind == Kind::Sum { 2 } else { 1 };
    let scale = pi.sqr(p).div_i64(k2, p); // (pi/k)^2
    let mut z2 = CBall::real(m.clone());
    for _ in 0..3 {
        // (2i/pi) log(pi z/k) = (i/pi) log((pi/k)^2 z^2)
        let l = z2.scale(&scale, p).log(p)?;
        z2 = middle(&CBall::new(m.sub(&l.im.div(&pi, p)?, p), l.re.div(&pi, p)?), p);
    }
    let mut z = middle(&z2.sqrt(p)?, p);
    let mut p = FIRST;
    for _ in 0..15 {
        let y = middle(&slope(kind, &z, p)?.recip(p)?, p);
        let d = value(kind, &z, p)?.mul(&y, p);
        let size = d.upper_abs();
        if p < P || !size.le_pow2(-100) {
            z = middle(&z.sub(&d, P), P);
            if size.le_pow2(-24) {
                p = P;
            }
            continue;
        }
        return certify(kind, &m, &z, size, &y);
    }
    None
}

/// The zero next to an exact z, enclosed, if there is one there and only one, and if it has the number of m = 4n - c. y is about
/// 1/F'(z), and size a bound for |y F(z)|.
fn certify(kind: Kind, m: &Ball, z: &CBall, size: Mag, y: &CBall) -> Option<CBall> {
    // Krawczyk: |z - y F(z) + (1 - y F'(Z))(Z - z) - z| < r on the square Z of half width r
    let r = size.mul_2exp(2).add(Mag::pow2(-140));
    let f = slope(kind, &z.add_error(r), P)?.mul(y, P);
    let rest = CBall::real(Ball::one()).sub(&f, P).upper_abs();
    let r2 = size.add(rest.mul(r).mul_2exp(1));
    if r2 >= r {
        return None;
    }
    // the number: Re z^2 is near 4n - c
    let re = z.re.sub(&z.im, EXACT).mul(&z.re.add(&z.im, EXACT), EXACT).sub(m, P);
    if !(re.add(&Ball::one(), P).is_positive() && re.sub(&Ball::one(), P).is_negative() && z.im.is_positive()) {
        return None;
    }
    Some(z.add_error(r2))
}

/// The zero number n >= 1, in order of the modulus.
pub fn zero(kind: Kind, n: u64) -> Result<Complex, Error> {
    if n == 0 || n > MAX_INDEX {
        return Err(Error::Index);
    }
    let z = enclose(kind, n).ok_or(Error::Uncertain)?;
    let im = if kind == Kind::Sum { z.im.neg() } else { z.im };
    match (to_real(&z.re, false), to_real(&im, false)) {
        (Some(a), Some(b)) => Ok(join(a, b)),
        _ => Err(Error::Uncertain),
    }
}

/// The zeros number `first` to `first + count - 1`. `stop` is asked before each one.
pub fn zeros(kind: Kind, first: u64, count: usize, stop: &mut dyn FnMut() -> bool) -> Result<Vec<Complex>, Error> {
    if first == 0 || first > MAX_INDEX || count as u64 > MAX_INDEX - first + 1 {
        return Err(Error::Index);
    }
    let mut out = Vec::new();
    for n in first..first + count as u64 {
        if stop() {
            return Err(Error::Stopped);
        }
        out.push(zero(kind, n)?);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    /// A point where the certificate can't hold, and a zero with another number, are refused.
    #[test]
    fn certificates() {
        let z = middle(&enclose(Kind::C, 3).unwrap(), P);
        let y = slope(Kind::C, &z, P).unwrap().recip(P).unwrap();
        let ask = |n: u64, z: &CBall, size: i64| certify(Kind::C, &center(Kind::C, n), z, Mag::pow2(size), &y);
        assert!(ask(3, &z, -120).is_some());
        assert!(ask(2, &z, -120).is_none() && ask(4, &z, -120).is_none() && ask(3, &CBall::new(z.re.clone(), z.im.neg()), -120).is_none());
        // from a point 2^-100 beside it the enclosure still holds the zero
        let far = CBall::new(z.re.add(&Ball::one().mul_2exp(-100), P + 40), z.im.clone());
        assert!(ask(3, &far, -99).is_some_and(|b| b.contains(&z)));
        // the slope changes by more than itself over a square this large
        assert!(ask(3, &z, -4).is_none());
        // with 3/8 of y, |1 - y F'| is 5/8: r/4 + (5/8) r is below r, but the corners of the square are r sqrt 2 away
        let short = y.scale(&Ball::from_i64(3).mul_2exp(-3), P);
        assert!(certify(Kind::C, &center(Kind::C, 3), &z, Mag::pow2(-120), &short).is_none());
    }
}
