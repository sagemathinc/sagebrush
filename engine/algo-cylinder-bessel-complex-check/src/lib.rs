//! An independent check of J, Y, I, K, H1, H2 of real order and complex argument. The true values are enclosed in ball arithmetic
//! (`engine/ball`: rigorous rounding): by the ascending series with a bound of the tail, or, for large |z|, by Hankel's expansion with
//! the proved error bounds DLMF 10.17.14-15 and 10.40.11-12. No code, table or arithmetic of the pack. The integer orders of Y and K
//! follow the check of the pack spf.bessel-int, for complex z.
use sagebrush_ball::{euler_gamma, lgamma, pi, Ball, CBall, Mag, GAMMA_PREC_MAX};
use std::cmp::Ordering;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum F {
    J,
    Y,
    I,
    K,
    H1,
    H2,
}
/// In the order J, Y, I, K, H1, H2
pub const ALL: [F; 6] = [F::J, F::Y, F::I, F::K, F::H1, F::H2];
pub type Z = (f64, f64);

fn b(x: f64) -> Option<Ball> {
    Ball::from_f64_exact(x)
}
fn cb(z: Z) -> Option<CBall> {
    Some(CBall::new(b(z.0)?, b(z.1)?))
}
fn times_i(z: &CBall) -> CBall {
    CBall::new(z.im.neg(), z.re.clone())
}
fn size(z: Z) -> f64 {
    let (a, b) = (z.0.abs(), z.1.abs());
    let m = a.max(b);
    if m == 0.0 { 0.0 } else { m * ((a / m) * (a / m) + (b / m) * (b / m)).sqrt() }
}
/// ln|z| + i arg z, -pi < arg z <= pi, z not 0; arg = pi on the negative axis, whatever the sign of the zero
fn log(z: Z, p: u64) -> Option<CBall> {
    let (x, y) = (b(z.0)?, b(z.1)?);
    let re = x.sqr(2 * p).add(&y.sqr(2 * p), 2 * p).log(p)?.mul_2exp(-1);
    let half = pi(p).mul_2exp(-1);
    let im = if z.1 == 0.0 {
        if z.0 > 0.0 { Ball::zero() } else { pi(p) }
    } else if z.0 > z.1.abs() {
        y.div(&x, p)?.atan(p)
    } else {
        // (pi/2 - atan(x/y) above the real axis, -pi/2 - atan(x/y) below)
        (if z.1 > 0.0 { half } else { half.neg() }).sub(&x.div(&y, p)?.atan(p), p)
    };
    Some(CBall::new(re, im))
}
/// e^(i pi a), exact zeros where a is a multiple of 1/2
fn unit(a: f64, p: u64) -> Option<CBall> {
    let r = a % 2.0;
    let (one, zero) = (Ball::one(), Ball::zero());
    Some(match r.abs() * 2.0 {
        0.0 => CBall::new(one, zero),
        2.0 => CBall::new(one.neg(), zero),
        v if v == 1.0 || v == 3.0 => CBall::new(zero, if (v == 1.0) == (r > 0.0) { one } else { one.neg() }),
        _ => {
            let t = pi(p + 8).mul(&b(r)?, p + 8);
            CBall::new(t.cos(p)?, t.sin(p)?)
        }
    })
}
fn conj(z: &CBall) -> CBall {
    CBall::new(z.re.clone(), z.im.neg())
}
fn negligible(t: Mag, s: Mag, p: u64) -> bool {
    t.le_pow2(s.top() - p as i64 - 20)
}
/// sum_k q^k/(k! (1 + a)_k), a not a negative integer
fn sum(a: f64, q: &CBall, qm: f64, p: u64) -> Option<CBall> {
    let ab = b(a)?;
    let one = CBall::real(Ball::one());
    let (mut s, mut t) = (one.clone(), one);
    let mut big = Mag::pow2(0);
    for k in 1..60000i64 {
        let r = ab.add(&Ball::from_i64(k), p).mul_i64(k, p).recip(p)?;
        t = t.mul(q, p).scale(&r, p);
        s = s.add(&t, p);
        let m = t.upper_abs();
        big = big.max(m);
        // (from here on every ratio is below 1/2 in modulus: the rest is at most |t|)
        if k as f64 + a > 0.0 && (k as f64) * (k as f64 + a) > 2.1 * qm + 1.0 && negligible(m, big, p) {
            return Some(s.add_error(m));
        }
    }
    None
}
/// 1/Gamma(1 + a)
fn rgamma(a: f64, p: u64) -> Option<Ball> {
    if a >= 0.0 {
        return lgamma(&b(a)?.add(&Ball::one(), p), p)?.neg().exp(p);
    }
    // 1/Gamma(1 - c) = Gamma(c) sin(pi c)/pi
    lgamma(&b(-a)?, p)?.exp(p)?.mul(&unit(-a, p)?.im, p).div(&pi(p), p)
}
/// (z/2)^a/Gamma(1 + a) times the sum: J_a (q = -z^2/4) or I_a (z^2/4)
fn first(a: f64, l: &CBall, q: &CBall, qm: f64, p: u64) -> Option<CBall> {
    Some(l.scale(&b(a)?, p).exp(p)?.scale(&rgamma(a, p)?, p).mul(&sum(a, q, qm, p)?, p))
}
/// Y_n or K_n for an integer n >= 0: DLMF 10.8.1, 10.31.1
fn integer(n: i64, z: Z, y: bool, p: u64) -> Option<CBall> {
    let h = cb(z)?.mul_2exp(-1);
    let q = h.sqr(p);
    let hn = h.pow_i64(n, p)?;
    let qm = size(z) * size(z) / 4.0;
    let mut fin = CBall::zero();
    if n > 0 {
        let mut t = CBall::real(Ball::one());
        for k in 1..n {
            t = t.scale(&Ball::from_i64(k), p);
        }
        for k in 0..n {
            fin = fin.add(&t, p);
            if k + 1 < n {
                t = t.mul(&q, p).div_i64((k + 1) * (n - k - 1), p);
                if !y {
                    t = t.neg();
                }
            }
        }
        fin = fin.div(&hn, p)?;
    }
    let mut psi = euler_gamma(p).mul_2exp(1).neg();
    let mut t = hn;
    for k in 1..=n {
        psi = psi.add(&Ball::one().div_i64(k, p), p);
        t = t.div_i64(k, p);
    }
    let l = log(z, p)?;
    let l = CBall::new(l.re.sub(&sagebrush_ball::ln2(p), p), l.im);
    let (mut inf, mut j, mut big) = (CBall::zero(), CBall::zero(), Mag::pow2(-1 << 40));
    for k in 0..60000i64 {
        let u = t.scale(&psi, p);
        inf = inf.add(&u, p);
        j = j.add(&t, p);
        let m = u.upper_abs();
        big = big.max(m);
        // (|psi| grows by a factor below 3/2 a step here, t falls by 1/4 or more: the rest is below |u|; and that of t below |t|)
        if (k * (k + n)) as f64 > 4.0 * qm + 4.0 && negligible(m.max(t.upper_abs()), big, p) {
            inf = inf.add_error(m.mul_u64(2));
            j = j.add_error(t.upper_abs());
            let l = l.mul(&j, p);
            return Some(if y {
                l.mul_2exp(1).sub(&fin, p).sub(&inf, p).scale(&pi(p).recip(p)?, p)
            } else {
                let r = inf.mul_2exp(-1).sub(&l, p);
                fin.mul_2exp(-1).add(&if n % 2 == 0 { r } else { r.neg() }, p)
            });
        }
        psi = psi.add(&Ball::one().div_i64(k + 1, p), p).add(&Ball::one().div_i64(n + k + 1, p), p);
        t = t.mul(&q, p).div_i64((k + 1) * (n + k + 1), p);
        if y {
            t = t.neg();
        }
    }
    None
}
/// [J, Y, I, K, H1, H2](nu, z), then [J_|nu|(z), I_|nu|(z), K_|nu|(-z)] for the sizes S
type Nine = ([CBall; 6], [CBall; 3]);
/// By the series
fn by_series(nu: f64, z: Z, p: u64) -> Option<Nine> {
    let a = nu.abs();
    let q = cb(z)?.sqr(2 * p.max(128)).mul_2exp(-2);
    let qm = size(z) * size(z) / 4.0;
    let l = log(z, p)?;
    let l = CBall::new(l.re.sub(&sagebrush_ball::ln2(p), p), l.im);
    // -z = z e^(-pi i) above the real axis and on the cut, z e^(pi i) below it and for z > 0
    let up = z.1 > 0.0 || z.1 == 0.0 && z.0 < 0.0;
    let pi_i = CBall::new(Ball::zero(), pi(p));
    let (j, y, i, k, ja, ia, km) = if a == a.trunc() {
        let n = a as i64;
        let odd = nu < 0.0 && n % 2 == 1;
        let sg = |v: CBall| if odd { v.neg() } else { v };
        let (j, i, k) = (first(a, &l, &q.neg(), qm, p)?, first(a, &l, &q, qm, p)?, integer(n, z, false, p)?);
        // K_n(z e^(-+pi i)) = (-1)^n K_n(z) +- pi i I_n(z) (DLMF 10.34.5)
        let (s, t) = (if n % 2 == 0 { k.clone() } else { k.neg() }, i.mul(&pi_i, p));
        let km = if up { s.add(&t, p) } else { s.sub(&t, p) };
        (sg(j.clone()), sg(integer(n, z, true, p)?), i.clone(), k, j, i, km)
    } else {
        let u = unit(nu, p)?;
        let rs = u.im.recip(p)?;
        let (j, jm) = (first(nu, &l, &q.neg(), qm, p)?, first(-nu, &l, &q.neg(), qm, p)?);
        let (i, im) = (first(nu, &l, &q, qm, p)?, first(-nu, &l, &q, qm, p)?);
        let y = j.scale(&u.re, p).sub(&jm, p).scale(&rs, p);
        let half = rs.mul(&pi(p), p).mul_2exp(-1);
        let k = im.sub(&i, p).scale(&half, p);
        // I_nu(z e^(-+pi i)) = e^(-+nu pi i) I_nu(z)
        let turn = if up { conj(&u) } else { u.clone() };
        let km = im.mul(&conj(&turn), p).sub(&i.mul(&turn, p), p).scale(&half, p);
        let (ja, ia) = if nu > 0.0 { (j.clone(), i.clone()) } else { (jm.clone(), im.clone()) };
        (j, y, i, k, ja, ia, km)
    };
    let iy = times_i(&y);
    let (h1, h2) = (j.add(&iy, p), j.sub(&iy, p));
    Some(([j, y, i, k, h1, h2], [ja, ia, km]))
}
/// K_a(z) for |arg z| <= pi, |z| large (DLMF 10.40.10-12), in p bits, the sum to 2^-goal; None if the bound isn't good enough
fn k_far(a: f64, z: Z, (p, goal): (u64, i64)) -> Option<CBall> {
    let r = size(z);
    let w = cb(z)?.recip(p)?;
    let four = b(a)?.sqr(p).mul_2exp(2);
    let (mut s, mut t) = (CBall::real(Ball::one()), CBall::real(Ball::one()));
    for k in 1..20000i64 {
        let o = 2 * k - 1;
        let f = four.sub(&Ball::from_i64(o * o), p).div_i64(8 * k, p);
        t = t.mul(&w, p).scale(&f, p);
        let m = t.upper_abs();
        // 2 |a_k| chi(k) |z|^-k exp(|nu^2 - 1/4| chi(1)/|z|), chi(1) = pi/2, chi(k) <= (pi/2) k (it is about sqrt(pi k/2))
        let grow = Ball::from_f64_exact(((a * a - 0.25).abs() * 1.6 / r).ceil())?.exp(64)?.upper_abs();
        let bound = m.mul_u64(4 * k as u64).mul(grow);
        if bound.le_pow2(-goal) {
            // (k = 1, .. : the term k itself is in the bound, so it is not added)
            let s = s.add_error(bound);
            let l = log(z, p)?.mul_2exp(-1);
            let e = cb(z)?.neg().sub(&l, p).exp(p)?;
            return Some(s.mul(&e, p).scale(&pi(p).mul_2exp(-1).sqrt(p)?, p));
        }
        s = s.add(&t, p);
        if o as f64 > 2.0 * a + 4.0 * r {
            return None;
        }
    }
    None
}
/// The same six by Hankel's expansion, (p, goal) as in k_far
fn far(nu: f64, z: Z, bits: (u64, i64)) -> Option<Nine> {
    let p = bits.0;
    let a = nu.abs();
    // H1_a = (2/(pi i)) e^(-i pi a/2) K_a(-iz) for -pi/2 < arg z <= pi, H2_a = -(2/(pi i)) e^(i pi a/2) K_a(iz) for -pi < arg z <= pi/2
    // (DLMF 10.27.8)
    let c = pi(p).recip(p)?.mul_2exp(1);
    let up = unit(a / 2.0, p)?;
    let h1_near = |z: Z| Some(times_i(&k_far(a, (z.1, -z.0), bits)?.scale(&c, p).mul(&conj(&up), p)).neg());
    let h2_near = |z: Z| Some(times_i(&k_far(a, (-z.1, z.0), bits)?.scale(&c, p).mul(&up, p)));
    // the other quadrant by DLMF 10.11.3-4 with m = -1, m = 1: H1(z e^(-pi i)) = 2 cos(pi a) H1(z) + e^(-pi a i) H2(z) and
    // H2(z e^(pi i)) = e^(pi a i) H1(z) + 2 cos(pi a) H2(z)
    let u = unit(a, p)?;
    let pairs = |z: Z| -> Option<(CBall, CBall)> {
        let (left, low) = (z.0 < 0.0, z.1 < 0.0);
        let m = (0.0 - z.0, 0.0 - z.1);
        let h1 = if (left || z.0 == 0.0) && low { h1_near(m)?.scale(&u.re, p).mul_2exp(1).add(&h2_near(m)?.mul(&conj(&u), p), p) } else { h1_near(z)? };
        let h2 = if left && !low { h1_near(m)?.mul(&u, p).add(&h2_near(m)?.scale(&u.re, p).mul_2exp(1), p) } else { h2_near(z)? };
        Some((h1, h2))
    };
    let (mut h1, mut h2) = pairs(z)?;
    // I_a(z) = e^(-+ pi a i/2) J_a(z e^(+- pi i/2)): the turn that stays inside (-pi, pi]
    let low = z.1 < 0.0;
    let turned = if low || (z.1 == 0.0 && z.0 > 0.0) { (-z.1, z.0) } else { (z.1, -z.0) };
    let (g1, g2) = pairs((turned.0 + 0.0, turned.1 + 0.0))?;
    let mut i = g1.add(&g2, p).mul_2exp(-1).mul(&if low || (z.1 == 0.0 && z.0 > 0.0) { conj(&up) } else { up.clone() }, p);
    let k = k_far(a, z, bits)?;
    let (ja, ia, km) = (h1.add(&h2, p).mul_2exp(-1), i.clone(), k_far(a, (0.0 - z.0, 0.0 - z.1), bits)?);
    if nu < 0.0 {
        h1 = h1.mul(&u, p);
        h2 = h2.mul(&conj(&u), p);
        i = i.add(&k.scale(&u.im, p).scale(&c, p), p);
    }
    let j = h1.add(&h2, p).mul_2exp(-1);
    let y = times_i(&h2.sub(&h1, p)).mul_2exp(-1);
    Some(([j, y, i, k, h1, h2], [ja, ia, km]))
}
fn good(v: &CBall, bits: i64) -> bool {
    let (a, r) = (v.upper_abs().top(), Mag::from_u64(0).max(v.re.rad()).max(v.im.rad()));
    r.is_zero() || !r.is_inf() && a - r.top() >= bits
}
/// J, Y, I, K, H1, H2 at (nu, z), each with an error of modulus below 2^-90 of it, and the three others to 2^-10. None: too large for
/// this check, in the gap 1300 < |nu|, 0.75 |nu| < |z| < 1.45 |nu| (often, not always), or z = 0
pub fn enclose(nu: f64, z: Z) -> Option<Nine> {
    let r = size(z);
    if !(r > 0.0 && r <= 1.1e6 && nu.abs() <= 4000.0) {
        return None;
    }
    let ok = |v: &Nine| v.0.iter().all(|t| good(t, 90)) && v.1.iter().all(|t| good(t, 10));
    let a = nu.abs();
    let h = (a * a + r * r).sqrt();
    let near = (nu - nu.round()).abs();
    let extra = if near == 0.0 { 0.0 } else { -near.log2() };
    // a guess of what cancels (the enclosure tells whether it was enough): the largest term of the sums, and what is recessive
    let sum = h - a - if a > 0.0 { a * ((a + h) / (2.0 * a)).ln() } else { 0.0 };
    let rest = if r > 0.6 * a { z.0.abs().max(z.1.abs()).min(1.5 * sum + 20.0) } else { 0.0 };
    let bits = 135 + extra as u64 + (1.45 * (sum + rest)) as u64;
    // Hankel's expansion: its bound has the factor e^grow, its least term is about e^-least, and what it is multiplied by can cancel down to
    // about e^(-grow/3). (Estimates only: the enclosure tells whether it was enough)
    let grow = 1.6 * a * a / r;
    let least = 2.0 * (h - a * (a / r).asinh());
    if (r > 60.0 + a * a / 20.0 || bits > 1500) && least > 1.1 * grow + 60.0 {
        for more in [0.0, 100.0, 340.0] {
            if let Some(v) = far(nu, z, ((160.0 + more + 1.45 * grow) as u64, (150.0 + more + 0.48 * grow) as i64)) {
                if ok(&v) {
                    return Some(v);
                }
            }
        }
    }
    // (lgamma of engine/ball gives nothing above GAMMA_PREC_MAX bits)
    let mut p = bits.min(GAMMA_PREC_MAX);
    loop {
        if let Some(v) = by_series(nu, z, p) {
            if ok(&v) {
                return Some(v);
            }
        }
        if p == GAMMA_PREC_MAX {
            return None;
        }
        p = (p + p / 4 + 32).min(GAMMA_PREC_MAX);
    }
}
/// The size S of what is computed for f_nu(z) (SPEC.md, "Claimed"), given the enclosures
fn scale_of(f: F, nu: f64, z: Z, (v, [ja, ia, km]): &Nine, p: u64) -> Option<Ball> {
    let abs = |v: &CBall| v.re.sqr(p).add(&v.im.sqr(p), p).sqrt(p);
    let own = |i: usize| abs(&v[i]);
    let add = |a: Ball, b: Ball| a.add(&b, p);
    let least = |a: Ball, b: Ball| if a.cmp(&b) == Some(Ordering::Greater) { b } else { a };
    let plain = nu >= 0.0 || nu == nu.trunc();
    // beyond |z| = |nu| the values oscillate, and next to a zero the error is one of the size of the oscillation: the smaller of |H1|, |H2|
    // for J and Y, K on the side of z for I. For every order: Y_-(n + 1/2) = +-J_(n + 1/2) and J_-|nu| next to an integer vanish with J_|nu|
    let out = size(z) > nu.abs();
    let wave = |s: Ball| Some(if out { add(s, least(own(4)?, own(5)?)) } else { s });
    let wave_i = |s: Ball| Some(if out { add(s, if z.0 < 0.0 { abs(km)? } else { own(3)? }) } else { s });
    Some(match f {
        F::J => wave(if plain { own(0)? } else { add(own(0)?, abs(ja)?) })?,
        F::Y => wave(add(own(1)?, abs(ja)?))?,
        F::H1 | F::H2 => {
            let i = if f == F::H1 { 4 } else { 5 };
            if (f == F::H1) == (z.1 >= 0.0) || z.1 == 0.0 && z.0 > 0.0 { own(i)? } else { add(own(i)?, own(9 - i)?) }
        }
        F::I => wave_i(if plain { own(2)? } else { add(own(2)?, abs(ia)?) })?,
        F::K if z.0 < 0.0 => add(own(3)?, abs(km)?),
        F::K => own(3)?,
    })
}
/// The true values and their sizes S, scaled as asked, for comparing
pub struct Truth {
    pub v: [CBall; 6],
    pub s: [Ball; 6],
}
/// The factor that a scaled form of f has: e^(-|Im z|), e^(-|Re z|), e^z, e^(-iz), e^(iz)
fn factor(f: F, z: Z, p: u64) -> Option<CBall> {
    let t = match f {
        F::J | F::Y => (-z.1.abs(), 0.0),
        F::I => (-z.0.abs(), 0.0),
        F::K => z,
        F::H1 => (z.1, -z.0),
        F::H2 => (-z.1, z.0),
    };
    cb(t)?.exp(p)
}
/// Which part of f_nu(z) is 0 by the formulas (the enclosures only hold 0)? On the real axis the imaginary one of J, Y, I, K for z > 0 and of
/// J_n, I_n, the real one of J, Y, I, K of the orders n + 1/2 for z < 0; on the imaginary axis one of J_n, I_n, and of H1_n above 0, H2_n
/// below (DLMF 10.2.2, 10.11.1-2, 10.25.2, 10.27.8, 10.34.1-2). (Not here: e^(-iz) H1, e^(iz) H2 of the orders +-1/2 on the real axis)
fn exact(f: F, nu: f64, (x, y): Z) -> (bool, bool) {
    let (whole, half) = (nu == nu.trunc(), nu != nu.trunc() && 2.0 * nu == (2.0 * nu).trunc());
    let first = f == F::J || f == F::I;
    let hankel = f == F::H1 || f == F::H2;
    if y == 0.0 && hankel {
        (false, false)
    } else if y == 0.0 {
        (x < 0.0 && half, x > 0.0 || first && whole)
    } else {
        let on = x == 0.0 && whole && (first || f == F::H1 && y > 0.0 || f == F::H2 && y < 0.0);
        let odd = (nu % 2.0 != 0.0) != hankel;
        (on && odd, on && !odd)
    }
}
pub fn truth(nu: f64, z: Z, scaled: bool) -> Option<Truth> {
    let p = 160;
    let all = enclose(nu, z)?;
    let mut s = Vec::new();
    for f in ALL {
        s.push(scale_of(f, nu, z, &all, p)?);
    }
    let mut v = all.0;
    if scaled {
        for (k, f) in ALL.iter().enumerate() {
            let e = factor(*f, z, p)?;
            v[k] = v[k].mul(&e, p);
            s[k] = s[k].mul(&e.re.sqr(p).add(&e.im.sqr(p), p).sqrt(p)?, p);
        }
    }
    for (k, f) in ALL.iter().enumerate() {
        let (re, im) = exact(*f, nu, z);
        for (zero, part) in [(re, &mut v[k].re), (im, &mut v[k].im)] {
            if zero {
                assert!(part.contains_zero(), "{f:?} {nu} {z:?}: the formulas say 0");
                *part = Ball::zero();
            }
        }
    }
    Some(Truth { v, s: s.try_into().ok()? })
}
fn ulp(v: f64) -> f64 {
    let v = v.abs().max(f64::MIN_POSITIVE);
    if v == f64::MAX { v - f64::from_bits(v.to_bits() - 1) } else { f64::from_bits(v.to_bits() + 1) - v }
}
/// Is the part `x` the true one `t` to within `ulps` units in its last place or `tol`? A part that is 0 by definition must be 0. An infinity
/// stands for everything that rounds to it, from 2^1024 less half a unit on: it is right if such a number is within reach of `t`.
/// All of this is asked of the whole ball `t`, never of its midpoint alone: beside an overflow a part near 0 has a midpoint of pure noise
fn part(x: f64, t: &Ball, ulps: f64, tol: &Ball) -> bool {
    let p = 200;
    if t.upper_abs().is_zero() {
        return x == 0.0;
    }
    let Some(ulps) = b(ulps) else { return false };
    let top = Ball::one().mul_2exp(971); // (the unit of the largest doubles)
    if x.is_infinite() {
        let t = if x > 0.0 { t.clone() } else { t.neg() };
        let reach = t.add(&if tol.cmp(&ulps.mul(&top, p)) == Some(Ordering::Greater) { tol.clone() } else { ulps.mul(&top, p) }, p);
        return matches!(reach.cmp(&Ball::one().mul_2exp(1024)), Some(Ordering::Greater | Ordering::Equal));
    }
    let Some(w) = b(x) else { return false };
    let off = w.sub(t, p).abs();
    let within = |tol: &Ball| matches!(off.cmp(tol), Some(Ordering::Less | Ordering::Equal));
    let a = t.to_f64_approx();
    let unit = if a.is_infinite() { Some(top) } else { b(ulp(a)) };
    within(tol) || unit.is_some_and(|u| within(&u.mul(&ulps, p)))
}
/// A part of the truth in words
fn show(t: &Ball) -> String {
    let (a, top) = (t.to_f64_approx(), t.upper_abs().top());
    if t.upper_abs().is_zero() {
        "0".into()
    } else if t.contains_zero() {
        format!("0 to within 2^{top}")
    } else if a.is_infinite() || a.abs() < f64::MIN_POSITIVE {
        format!("{}2^{top} in size", if t.is_negative() { "-" } else { "+" })
    } else {
        format!("{a:e}")
    }
}
/// Is `value` f_nu(z) (scaled if asked)? Each part to within `ulps` units in its last place, or 2^-`bits` S
pub fn check(f: F, nu: f64, z: Z, scaled: bool, value: Z, ulps: f64, bits: i64) -> Result<(), String> {
    let t = truth(nu, z, scaled).ok_or("outside this check's range")?;
    compare(&t, ALL.iter().position(|g| *g == f).ok_or("no such function")?, value, ulps, bits)
}
/// The same for the function number k of ALL, the truth given
pub fn compare(t: &Truth, k: usize, value: Z, ulps: f64, bits: i64) -> Result<(), String> {
    let (re, im, tol) = (&t.v[k].re, &t.v[k].im, t.s[k].mul_2exp(-bits));
    if part(value.0, re, ulps, &tol) && part(value.1, im, ulps, &tol) {
        return Ok(());
    }
    Err(format!("{value:?}, the true value is ({}, {})", show(re), show(im)))
}
/// What the status of a value should be, from the value and the truth: "Overflow" with an infinite part, else "Underflow" where a part is
/// returned as 0 or subnormal that isn't 0, else "Ok". None where the enclosure of such a part holds 0, so that it can't tell
pub fn status(t: &Truth, k: usize, value: Z) -> Option<&'static str> {
    let small = |x: f64| x.abs() < f64::MIN_POSITIVE;
    let parts = [(value.0, &t.v[k].re), (value.1, &t.v[k].im)];
    if parts.iter().any(|(x, b)| small(*x) && b.contains_zero() && !b.upper_abs().is_zero()) {
        return None;
    }
    Some(if value.0.is_infinite() || value.1.is_infinite() {
        "Overflow"
    } else if parts.iter().any(|(x, b)| small(*x) && b.is_nonzero()) {
        "Underflow"
    } else {
        "Ok"
    })
}
/// How far off is a finite value? (|error|/S and |error|/|true value|, in units of 2^-52; the worst part's error less half its unit in
/// the last place, over S). None where the true value is out of the range of the doubles, or has a part below 1e-290 that isn't 0
pub fn errors(t: &Truth, k: usize, value: Z) -> Option<(f64, f64, f64)> {
    let p = 160;
    let (re, im) = (t.v[k].re.to_f64_approx(), t.v[k].im.to_f64_approx());
    let bad = |x: f64, b: &Ball| x.abs() > 1e300 || x.abs() < 1e-290 && !b.upper_abs().is_zero();
    if bad(re, &t.v[k].re) || bad(im, &t.v[k].im) {
        return None;
    }
    let (Some(a), Some(c)) = (b(value.0), b(value.1)) else { return Some((f64::INFINITY, f64::INFINITY, f64::INFINITY)) };
    let (da, dc) = (a.sub(&t.v[k].re, p), c.sub(&t.v[k].im, p));
    let q = |x: &Ball, s: &Ball| x.div(s, 64).map_or(f64::INFINITY, |v| v.to_f64_approx());
    let own = t.v[k].re.sqr(p).add(&t.v[k].im.sqr(p), p).sqrt(p)?;
    let e = da.sqr(p).add(&dc.sqr(p), p).sqrt(p)?;
    let s = &t.s[k];
    let half = |d: &Ball, x: f64| d.abs().sub(&b(ulp(x) / 2.0).unwrap_or_else(Ball::zero), p);
    let d = q(&half(&da, re), s).max(q(&half(&dc, im), s));
    Some((q(&e, s) * 4503599627370496.0, q(&e, &own) * 4503599627370496.0, d))
}
/// J_(nu+1) Y_nu - J_nu Y_(nu+1) = 2/(pi z) (DLMF 10.5.2) and its form for H1, J: the error relative to the size of the terms.
/// At any size. An error that can't be told is infinite
pub fn wronskian(z: Z, a: [Z; 2], c: [Z; 2], right: Z) -> f64 {
    let mul = |a: Z, b: Z| (a.0 * b.0 - a.1 * b.1, a.0 * b.1 + a.1 * b.0);
    let (p, q) = (mul(mul(a[1], c[0]), z), mul(mul(a[0], c[1]), z));
    let e = size((p.0 - q.0 - right.0, p.1 - q.1 - right.1)) / (size(p) + size(q) + size(right));
    if e.is_nan() { f64::INFINITY } else { e }
}
/// The six functions by the series and by Hankel's expansion, where |z| is large enough for that
pub fn both_ways(nu: f64, z: Z) -> Option<([CBall; 6], [CBall; 6])> {
    Some((by_series(nu, z, 200 + (4.0 * size(z)) as u64)?.0, far(nu, z, (100, 90))?.0))
}
