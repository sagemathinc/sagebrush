//! Checks a value of zeta(s), zeta(s) - 1, zeta(s, q) or Li_s(z) against an enclosure of the true one.
//!
//! The method is not the pack's (which has Euler and Maclaurin's formula, Hurwitz's formula, the
//! series in log z and inversion). Everything is computed in ball arithmetic (the engine's
//! `sagebrush-ball`, which `src/` does not use) from one accelerated series. For s > 0 and a > 0,
//! (k+a)^-s is the k-th moment of a positive measure on [0, 1] (substitute x = e^-t in
//! (k+a)^-s = 1/Gamma(s) int_0^oo t^(s-1) e^(-(k+a)t) dt). So for z outside [1, oo) and any
//! polynomial P of degree n with |P| <= 1 on [0, 1] and y = 1/z,
//!   S = sum_k z^k (k+a)^-s = int dm(x)/(1 - z x)
//!     = 1/P(y) int (P(y) - P(x))/(1 - z x) dm(x) + 1/P(y) int P(x)/(1 - z x) dm(x),
//! where the first integrand is a polynomial in x, so that part is a finite sum of the (k+a)^-s, and the
//! second is at most a^-s/(|P(y)| min |1 - z x|). P is Chebyshev's T_n(1 - 2x), which is large at y.
//! (The idea is P. Borwein's for zeta and L. Vepstas's for Li_s, Numer. Algorithms 47 (2008), with
//! other polynomials; the formulas with this P are derived here.) For a = 1 and s < 0 put m = floor(-s) + 1:
//! (k+1)^-s is (k+1)^m times the k-th moment of the measure of s + m > 0, and (k+1)^m x^k = (d/dx x)^m x^k,
//! so the same finite sum has the error 1/P(y) int (d/dx x)^m (P(x)/(1 - z x)) dm(x). With
//! (d/dx x)^m h = sum over j of S(m+1, j+1) x^j h^(j) (Stirling numbers of the second kind) and
//! |P^(i)| <= (2 n^2)^i on [0, 1] (T_n'(cos u) = n sin(n u)/sin u = n sum over j < n of cos((n-1-2j) u): n^2 values of
//! Chebyshev polynomials, none above 1, and so on for each derivative; the 2 is from x -> 1 - 2x), |h^(j)| <= B^j/min|1 - z x| for B = 2 n^2 + m |z|/min|1 - z x|, and
//! sum S(m+1, j+1) B^j <= (B + m)^m (place the m+1 elements one by one: each opens a block, with weight B,
//! or joins one of at most m). From this:
//! - Li_s(z), s >= -60, unless z is so close to the cut that n would pass 700; for |z| <= 0.7 the plain
//!   series with a geometric bound;
//! - Lerch's Phi(z, s, a), s > 0, which is S itself;
//! - zeta(s) = (sum of (-1)^k (k+1)^-s)/(1 - 2^(1-s)), -60 <= s <= 80;
//! - zeta(s, q), s > 0: with e(q) = sum (-1)^k (k+q)^-s, zeta(s, q) = 2^(s-1) (e(2q) + zeta(s, 2q)), used J times;
//!   zeta(s, Q) for the last Q = 2^J q is Q^(1-s)/(s-1) + Q^-s/2 + d, 0 <= d <= s Q^(-s-1)/12 (the
//!   summand is convex, with an increasing second derivative of constant sign);
//! For zeta(s, q) with s < 0 `relation` tests three values against 2^s zeta(s, 2q) = zeta(s, q) +
//! zeta(s, q + 1/2).
//!
//! A part is accepted within 2^-51 of itself (2 to 4 ulps) + 2^-60 |f| + 2^-1073.

use sagebrush_ball::{Ball, CBall};
use std::cmp::Ordering;

/// Working precision, bits, beyond what the coefficients of P cost.
const P: u64 = 400;
/// The largest degree.
const DEGREE: usize = 700;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// The value is wrong.
    Wrong,
    /// The argument is outside what this check covers.
    NotCovered,
    /// The enclosure is too wide to decide.
    Undecided,
}
use Refusal::*;

fn b(x: f64) -> Option<Ball> {
    Ball::from_f64_exact(x)
}
/// x^-s, x > 0.
fn power(x: &Ball, s: &Ball, p: u64) -> Option<Ball> {
    s.neg().mul(&x.log(p)?, p).exp(p)
}
/// sum over k >= 0 of z^k (k+a)^-s, a > 0, s > 0 or a = 1, z not on [1, oo) and not 0.
fn accelerated(z: &CBall, s: &Ball, a: &Ball) -> Option<CBall> {
    let (x, y) = (z.re.to_f64_approx(), z.im.to_f64_approx());
    let m = x.hypot(y);
    // min over 0 <= t <= 1 of |1 - z t|, and the growth of T_n(1 - 2/z): |w + sqrt(w^2 - 1)|
    let near = if x <= 0.0 { 1.0 } else if m * m > x { y.abs() / m } else { (1.0 - x).hypot(y) };
    if near < 1e-9 {
        return None;
    }
    let (u, v) = (1.0 - 2.0 * x / (m * m), 2.0 * y / (m * m));
    let (d, e) = ((u - 1.0).hypot(v), (u + 1.0).hypot(v));
    // (sum of the distances to the foci = r + 1/r)
    let h = 0.5 * (d + e);
    let growth = (h + (h * h - 1.0).max(0.0).sqrt()).log2();
    let sf = s.to_f64_approx();
    let m0 = if sf > 0.0 { 0 } else { (-sf).floor() as i64 + 1 };
    let factor = |n: f64| 2.0 * n * n + m0 as f64 * (m / near + 1.0) + 1.0;
    let mut n = 4.0f64;
    loop {
        let bits = if m0 > 0 { 150.0 + m0 as f64 * factor(n).log2() } else { 170.0 };
        let k = ((bits - near.log2()) / growth).ceil() + 2.0;
        if !(k <= DEGREE as f64) {
            return None;
        }
        if k <= n {
            break;
        }
        n = k;
    }
    let grow = b(factor(n) * 1.0001)?.pow_i64(m0, 64)?.upper_abs();
    let n = n as usize;
    let p = P + 6 * n as u64 + 10 * m0 as u64;
    let y = z.recip(p)?;
    // p_0 = 1, p_(j+1) = -4 p_j (n^2 - j^2)/((2j+1)(2j+2)): the series 2F1(-n, n; 1/2; x)
    let mut c = vec![Ball::one()];
    for j in 0..n as i64 {
        let nn = n as i64 * n as i64 - j * j;
        let t = c[j as usize].mul_i64(-4 * nn, p + 3000).div_i64((2 * j + 1) * (2 * j + 2), p + 3000);
        c.push(t);
    }
    // c_i = sum over j > i of p_j y^(j-i)
    let mut q = y.scale(&c[n], p);
    let mut sum = CBall::zero();
    for i in (0..n).rev() {
        let t = power(&a.add(&Ball::from_i64(i as i64), p), s, p)?;
        sum = sum.add(&q.scale(&t, p), p);
        if i > 0 {
            q = q.add(&CBall::real(c[i].clone()), p).mul(&y, p);
        }
    }
    let py = q.add(&CBall::real(c[0].clone()), p);
    // (P(y) = p_0 + c_0)
    let r = py.recip(p)?;
    let err = r.upper_abs().mul((if m0 > 0 { Ball::one() } else { power(a, s, 64)? }).upper_abs()).mul(b(1.0001 / near)?.upper_abs()).mul(grow);
    Some(sum.mul(&r, p).add_error(err))
}

/// Li_s(z) for Im z >= 0, z not on the cut.
fn polylog(s: f64, x: f64, y: f64) -> Result<CBall, Refusal> {
    let z = CBall::new(b(x).ok_or(NotCovered)?, b(y).ok_or(NotCovered)?);
    let m = x.hypot(y);
    if !(m > 1e-280 && m < 1e280) || s.abs() > 1000.0 {
        return Err(NotCovered);
    }
    let sb = b(s).ok_or(NotCovered)?;
    if m <= 0.7 && s >= -100.0 {
        // terms until the ratio is below 0.8 and the term below 2^-300 of the first
        let mut sum = CBall::zero();
        let mut zk = z.clone();
        for k in 1..4000i64 {
            let t = zk.scale(&power(&Ball::from_i64(k), &sb, P).ok_or(Undecided)?, P);
            let ratio = m * (1.0 + 1.0 / k as f64).powf(-s.min(0.0));
            sum = sum.add(&t, P);
            if ratio < 0.8 && (t.upper_abs().top() as f64) < m.log2() - 300.0 {
                return Ok(sum.add_error(t.upper_abs().mul_u64(5)));
            }
            zk = zk.mul(&z, P);
        }
        return Err(Undecided);
    }
    if s < -60.0 {
        return Err(NotCovered);
    }
    accelerated(&z, &sb, &Ball::one()).map(|v| v.mul(&z, P)).ok_or(NotCovered)
}

/// zeta(s, q), s > 0, s != 1, q > 0.
fn hurwitz(s: f64, q: f64) -> Result<Ball, Refusal> {
    if !(s > 0.0 && s <= 300.0 && s != 1.0 && q > 1e-100 && q < 1e100) {
        return Err(NotCovered);
    }
    let f = || {
        let (sb, qb) = (b(s)?, b(q)?);
        let p = P + 200;
        let minus = CBall::real(Ball::from_i64(-1));
        let s1 = sb.sub(&Ball::one(), p);
        let step = s1.mul(&sagebrush_ball::ln2(p), p).exp(p)?;
        let (mut f, mut sum, mut a) = (Ball::one(), Ball::zero(), qb);
        // (until d is below 2^-90 of the whole)
        while a.to_f64_approx() < 1.3e14 * s.max(1.0) {
            a = a.mul_2exp(1);
            f = f.mul(&step, p);
            let e = accelerated(&minus, &sb, &a)?.re;
            sum = sum.add(&e.mul(&f, p), p);
        }
        let t = power(&a, &sb, p)?;
        let d = t.mul(&sb, p).div(&a, p)?.div_i64(12, p);
        let last = t.mul(&a, p).div(&s1, p)?.add(&t.mul_2exp(-1), p).add_error(d.upper_abs());
        Some(sum.add(&last.mul(&f, p), p))
    };
    f().ok_or(Undecided)
}
/// zeta(s): sum of (-1)^k (k+1)^-s over 1 - 2^(1-s).
fn riemann(s: f64) -> Option<Ball> {
    let sb = b(s)?;
    let e = accelerated(&CBall::real(Ball::from_i64(-1)), &sb, &Ball::one())?.re;
    let c = Ball::one().sub(&sagebrush_ball::ln2(1200).mul(&Ball::one().sub(&sb, 1200), 1200).exp(1200)?, 1200);
    e.div(&c, P)
}

fn decide(e: &CBall, v: (f64, f64)) -> Result<(), Refusal> {
    let size = e.re.abs().add(&e.im.abs(), 100).mul_2exp(-60).add(&Ball::one().mul_2exp(-1073), 100);
    for (part, w) in [(&e.re, v.0), (&e.im, v.1)] {
        if w.is_nan() {
            return Err(Wrong);
        }
        if w.is_infinite() {
            // the true part must round to it: at least 2^1024 - 2^970, of that sign
            let edge = Ball::one().mul_2exp(1024).sub(&Ball::one().mul_2exp(970), 100);
            let t = if w > 0.0 { part.clone() } else { part.neg() };
            match t.cmp(&edge) {
                Some(Ordering::Less) => return Err(Wrong),
                Some(_) => continue,
                None => return Err(Undecided),
            }
        }
        let tol = part.abs().mul_2exp(-51).add(&size, 100);
        match part.sub(&b(w).ok_or(Wrong)?, 4000).abs().cmp(&tol) {
            Some(Ordering::Greater) => return Err(Wrong),
            Some(_) => {}
            None => return Err(Undecided),
        }
    }
    Ok(())
}

/// Is v = zeta(s)? -60 <= s <= 80, s not 1.
pub fn check_zeta(s: f64, v: f64) -> Result<(), Refusal> {
    decide(&CBall::real(zeta_ball(s)?), (v, 0.0))
}
/// Is v = zeta(s) - 1?
pub fn check_zetac(s: f64, v: f64) -> Result<(), Refusal> {
    decide(&CBall::real(zeta_ball(s)?.sub(&Ball::one(), 1000)), (v, 0.0))
}
fn zeta_ball(s: f64) -> Result<Ball, Refusal> {
    if !(-60.0..=80.0).contains(&s) || s == 1.0 {
        return Err(NotCovered);
    }
    riemann(s).ok_or(Undecided)
}
/// Is v = zeta(s, q)? 0 < s <= 300, s not 1, 1e-100 < q < 1e100.
pub fn check_hurwitz(s: f64, q: f64, v: f64) -> Result<(), Refusal> {
    decide(&CBall::real(hurwitz(s, q)?), (v, 0.0))
}
/// Is v = Li_s(z)? Arguments and value are (real part, imaginary part).
pub fn check_polylog(s: f64, z: (f64, f64), v: (f64, f64)) -> Result<(), Refusal> {
    if z.1 == 0.0 && z.0 >= 1.0 {
        return Err(NotCovered);
    }
    let v = if z.1 < 0.0 { (v.0, -v.1) } else { v };
    decide(&polylog(s, z.0, z.1.abs())?, v)
}
/// Is v = Phi(z, s, a) (Lerch)? 0 < s <= 300, 1e-100 < a < 1e100, z not on [1, oo) and not 0.
pub fn check_lerch(z: (f64, f64), s: f64, a: f64, v: (f64, f64)) -> Result<(), Refusal> {
    let m = z.0.hypot(z.1);
    if !(s > 0.0 && s <= 300.0 && a > 1e-100 && a < 1e100 && m > 1e-280 && m < 1e280) || z.1 == 0.0 && z.0 >= 1.0 {
        return Err(NotCovered);
    }
    let v = if z.1 < 0.0 { (v.0, -v.1) } else { v };
    let c = CBall::new(b(z.0).ok_or(NotCovered)?, b(z.1.abs()).ok_or(NotCovered)?);
    decide(&accelerated(&c, &b(s).ok_or(NotCovered)?, &b(a).ok_or(NotCovered)?).ok_or(NotCovered)?, v)
}
/// Do u = zeta(s, q), v = zeta(s, q + 1/2) and w = zeta(s, 2q) satisfy 2^s w = u + v to 2^-50 (|u| + |v|)?
/// q + 1/2 must be exact.
pub fn check_relation(s: f64, q: f64, u: f64, v: f64, w: f64) -> Result<(), Refusal> {
    if q + 0.5 - 0.5 != q || !(s.abs() <= 1000.0) || !(q > 0.0) {
        return Err(NotCovered);
    }
    if u.is_nan() || v.is_nan() || w.is_nan() {
        return Err(Wrong);
    }
    let f = || {
        let l = b(s)?.mul(&sagebrush_ball::ln2(P), P).exp(P)?.mul(&b(w)?, P);
        let r = b(u)?.add(&b(v)?, 4000);
        let tol = b(u)?.abs().add(&b(v)?.abs(), 100).mul_2exp(-50);
        l.sub(&r, 4000).abs().cmp(&tol)
    };
    match f() {
        Some(Ordering::Greater) => Err(Wrong),
        Some(_) => Ok(()),
        None => Err(Undecided),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::PI;

    /// Closed forms, and values off by 8 ulps, of the wrong sign, conjugated, NaN or infinite.
    #[test]
    fn closed_forms_and_wrong_values() {
        let e = f64::EPSILON;
        let l2 = 2f64.ln();
        // (Li_-1(z) = z/(1-z)^2, Li_1(i) = -log(1-i))
        let pl: [(f64, (f64, f64), (f64, f64)); 7] = [
            (2.0, (0.5, 0.0), (PI * PI / 12.0 - l2 * l2 / 2.0, 0.0)),
            (2.0, (-1.0, 0.0), (-PI * PI / 12.0, 0.0)),
            (1.0, (0.5, 0.0), (l2, 0.0)),
            (0.0, (0.5, 0.0), (1.0, 0.0)),
            (-1.0, (-3.0, 0.0), (-3.0 / 16.0, 0.0)),
            (1.0, (0.0, 1.0), (-l2 / 2.0, PI / 4.0)),
            (-1.0, (0.0, 2.0), (-8.0 / 25.0, -6.0 / 25.0)),
        ];
        for (s, z, v) in pl {
            assert_eq!(check_polylog(s, z, v), Ok(()), "{s} {z:?}");
            assert_eq!(check_polylog(s, z, (v.0 * (1.0 + 8.0 * e), v.1)), Err(Wrong));
            assert_eq!(check_polylog(s, z, (-v.0, v.1)), Err(Wrong));
            assert_eq!(check_polylog(s, z, (f64::NAN, v.1)), Err(Wrong));
            assert_eq!(check_polylog(s, z, (f64::INFINITY, v.1)), Err(Wrong));
            if v.1 != 0.0 {
                assert_eq!(check_polylog(s, z, (v.0, -v.1)), Err(Wrong));
                assert_eq!(check_polylog(s, (z.0, -z.1), (v.0, -v.1)), Ok(()));
            }
        }
        for (s, v) in [(2.0, PI * PI / 6.0), (4.0, PI.powi(4) / 90.0), (-1.0, -1.0 / 12.0), (-3.0, 1.0 / 120.0), (0.0, -0.5)] {
            assert_eq!(check_zeta(s, v), Ok(()), "{s}");
            assert_eq!(check_zeta(s, v * (1.0 - 8.0 * e)), Err(Wrong), "{s}");
            assert_eq!(check_zetac(s, v), Err(Wrong));
        }
        // zeta(2, 1/2) = pi^2/2, zeta(2, 3/2) = pi^2/2 - 4
        for (q, v) in [(0.5, PI * PI / 2.0), (1.5, PI * PI / 2.0 - 4.0), (1.0, PI * PI / 6.0)] {
            assert_eq!(check_hurwitz(2.0, q, v), Ok(()), "{q}");
            assert_eq!(check_hurwitz(2.0, q, v * (1.0 + 10.0 * e)), Err(Wrong), "{q}");
        }
        // Phi(-1, 1, 1/2) = pi/2, Phi(1/2, 1, 1) = 2 log 2, Phi(i, 1, 1) = pi/4 + i log(2)/2
        for (z, a, v) in [((-1.0, 0.0), 0.5, (PI / 2.0, 0.0)), ((0.5, 0.0), 1.0, (2.0 * l2, 0.0)), ((0.0, 1.0), 1.0, (PI / 4.0, l2 / 2.0))] {
            assert_eq!(check_lerch(z, 1.0, a, v), Ok(()));
            assert_eq!(check_lerch(z, 1.0, a, (v.0 * (1.0 + 10.0 * e), v.1)), Err(Wrong));
            assert_eq!(check_lerch(z, 1.0, a, (v.0, v.1 + 1e-14)), Err(Wrong));
        }
        // zeta(-1, q) = -(q^2 - q + 1/6)/2
        let z = |q: f64| -(q * q - q + 1.0 / 6.0) / 2.0;
        assert_eq!(check_relation(-1.0, 3.25, z(3.25), z(3.75), z(6.5)), Ok(()));
        assert_eq!(check_relation(-1.0, 3.25, z(3.25), z(3.75), z(6.5) * (1.0 + 20.0 * e)), Err(Wrong));
        assert_eq!(check_polylog(2.0, (3.0, 0.0), (0.0, 0.0)), Err(NotCovered));
    }
}
