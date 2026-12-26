//! An independent check of values of J, Y, I, K: they are enclosed by the ascending series in ball arithmetic (rigorous
//! rounding, a proved bound of the tail), with a precision raised until the enclosure is tight; no asymptotic expansion,
//! no table, no code of the pack. For larger order or argument, where the series is too long, the Wronskians.
use sagebrush_ball::{euler_gamma, lgamma, pi, Ball};
use std::cmp::Ordering;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum F {
    J,
    Y,
    I,
    K,
}
/// The series is used up to these
pub const MAX_X: f64 = 400.0;
pub const MAX_NU: f64 = 400.0;

fn b(x: f64) -> Option<Ball> {
    Ball::from_f64_exact(x)
}
/// sum_k (+-q)^k/(k! (1 + a)_k), q = x^2/4, a > -1000 not a negative integer
fn sum(a: f64, x: f64, alt: bool, p: u64) -> Option<Ball> {
    let q = b(x)?.sqr(p).mul_2exp(-2);
    let q = if alt { q.neg() } else { q };
    let (a, bound) = (b(a)?, x * x / 4.0 * 2.1 + 1.0);
    let af = a.to_f64_approx();
    let (mut s, mut t) = (Ball::one(), Ball::one());
    for k in 1..20000i64 {
        let d = a.add(&Ball::from_i64(k), p);
        t = t.mul(&q, p).div(&d, p)?.div_i64(k, p);
        s = s.add(&t, p);
        // (from here on every ratio is below 1/2 in modulus, so the rest is at most |t|)
        if k as f64 + af > 0.0 && k as f64 * (k as f64 + af) > bound && t.upper_abs().le_pow2(-(p as i64) - 60 + s.upper_abs().top()) {
            return Some(s.add_error(t.upper_abs()));
        }
    }
    None
}
/// (x/2)^a
fn power(a: f64, x: f64, p: u64) -> Option<Ball> {
    b(x)?.mul_2exp(-1).log(p)?.mul(&b(a)?, p).exp(p)
}
fn sin_cos_pi(a: f64, p: u64) -> Option<(Ball, Ball)> {
    let t = pi(p).mul(&b(a % 2.0)?, p);
    Some((t.sin(p)?, t.cos(p)?))
}
/// J_a, I_a, a >= 0
fn plus(a: f64, x: f64, alt: bool, p: u64) -> Option<Ball> {
    let g = lgamma(&b(a)?.add(&Ball::one(), p), p)?.neg().exp(p)?;
    Some(power(a, x, p)?.mul(&g, p).mul(&sum(a, x, alt, p)?, p))
}
/// J_-a, I_-a, a > 0 not an integer: 1/Gamma(1 - a) = Gamma(a) sin(pi a)/pi
fn minus(a: f64, x: f64, alt: bool, p: u64) -> Option<Ball> {
    let g = lgamma(&b(a)?, p)?.exp(p)?.mul(&sin_cos_pi(a, p)?.0, p).div(&pi(p), p)?;
    Some(power(-a, x, p)?.mul(&g, p).mul(&sum(-a, x, alt, p)?, p))
}
/// Y_n or K_n for an integer n >= 0: DLMF 10.8.1, 10.31.1
fn integer(n: i64, x: f64, y: bool, p: u64) -> Option<Ball> {
    let h = b(x)?.mul_2exp(-1);
    let q = h.sqr(p);
    let hn = h.pow_i64(n, p)?;
    // sum_(k < n) (n-k-1)!/k! (+-q)^k
    let mut fin = Ball::zero();
    if n > 0 {
        let mut t = Ball::one();
        for k in 1..n {
            t = t.mul_i64(k, p);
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
    // sum (psi(k+1) + psi(n+k+1)) (-+q)^k/(k! (n+k)!)
    let mut psi = euler_gamma(p).mul_2exp(1).neg();
    let mut t = hn;
    for k in 1..=n {
        psi = psi.add(&Ball::one().div_i64(k, p), p);
        t = t.div_i64(k, p);
    }
    let (mut inf, mut j) = (Ball::zero(), Ball::zero());
    for k in 0..20000i64 {
        let u = t.mul(&psi, p);
        inf = inf.add(&u, p);
        j = j.add(&t, p);
        if (k * (k + n)) as f64 > x * x + 4.0 && u.upper_abs().le_pow2(-(p as i64) - 60 + inf.upper_abs().top()) {
            // (|psi| grows by a factor below 3/2 a step here, t falls by 1/4 or more: the rest is below |u|)
            inf = inf.add_error(u.upper_abs().mul_u64(2)).add_error(t.upper_abs());
            j = j.add_error(t.upper_abs());
            let l = h.log(p)?.mul(&j, p);
            return Some(if y {
                l.mul_2exp(1).sub(&fin, p).sub(&inf, p).div(&pi(p), p)?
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
fn at(f: F, nu: f64, x: f64, p: u64) -> Option<Ball> {
    let a = nu.abs();
    let int = a == a.trunc();
    let odd = a % 2.0 == 1.0 && nu < 0.0;
    let sg = |v: Ball| if odd && (f == F::J || f == F::Y) { v.neg() } else { v };
    let alt = matches!(f, F::J | F::Y);
    match f {
        F::J | F::I if nu >= 0.0 || int => Some(sg(plus(a, x, alt, p)?)),
        F::J | F::I => minus(a, x, alt, p),
        _ if int => Some(sg(integer(a as i64, x, f == F::Y, p)?)),
        F::Y => {
            // (J_nu cos(pi nu) - J_-nu)/sin(pi nu)
            let (s, c) = sin_cos_pi(a, p)?;
            let (u, v) = (plus(a, x, true, p)?, minus(a, x, true, p)?);
            if nu > 0.0 { u.mul(&c, p).sub(&v, p).div(&s, p) } else { v.mul(&c, p).sub(&u, p).div(&s.neg(), p) }
        }
        F::K => minus(a, x, false, p)?.sub(&plus(a, x, false, p)?, p).mul(&pi(p), p).mul_2exp(-1).div(&sin_cos_pi(a, p)?.0, p),
    }
}
/// f_nu(x) with a relative radius below 2^-70 (near a zero of J or Y: an absolute one below 2^-1200 at worst)
pub fn enclose(f: F, nu: f64, x: f64) -> Option<Ball> {
    if !(x > 0.0 && x <= MAX_X && nu.abs() <= MAX_NU) {
        return None;
    }
    let mut p = 128 + (3.0 * x) as u64;
    while p < 12000 {
        if let Some(v) = at(f, nu, x, p) {
            if v.rel_accuracy_bits() >= 70 {
                return Some(v);
            }
        }
        p *= 2;
    }
    None
}
fn ulp(v: f64) -> f64 {
    // (the largest double has no finite neighbour above it: the one below is as far as those of its binade are apart)
    let v = v.abs().max(f64::MIN_POSITIVE);
    if v == f64::MAX { v - f64::from_bits(v.to_bits() - 1) } else { f64::from_bits(v.to_bits() + 1) - v }
}
/// Is `value` f_nu(x), times e^-x (I) or e^x (K) if `scaled`, to within `ulps` units in its last place, or, where the function has
/// zeros (J and Y for x > |nu| or a negative order that is not an integer, I for such an order), 2^-52 times the size of what is added
/// there: sqrt(J^2 + Y^2), or |I_|nu|| + (2/pi) |sin pi nu| K_|nu|? An Err says how far off it is, or that this check can't tell.
pub fn check(f: F, nu: f64, x: f64, scaled: bool, value: f64, ulps: f64) -> Result<(), String> {
    let mut v = enclose(f, nu, x).ok_or("outside this check's range")?;
    let p = 200;
    if scaled && matches!(f, F::I | F::K) {
        let e = b(if f == F::I { -x } else { x }).and_then(|x| x.exp(p)).ok_or("exp")?;
        v = v.mul(&e, p);
    }
    let t = v.to_f64_approx();
    if t.is_infinite() || t.abs() > f64::MAX {
        return if value == t.signum() * f64::INFINITY { Ok(()) } else { Err(format!("{value:e}: the true value overflows")) };
    }
    let w = b(value).ok_or_else(|| format!("{value} is not finite, the true value is {t:e}"))?;
    // Difference and tolerances are balls, which have no largest number: in doubles the partner of J or Y can be infinite where the
    // value is not, and an infinite tolerance would let everything pass. Accepted is only what is certainly within the tolerance.
    let off = w.sub(&v, p).abs();
    let within = |tol: &Ball| matches!(off.cmp(tol), Some(Ordering::Less | Ordering::Equal));
    let unit = b(ulp(t)).ok_or("ulp")?;
    if within(&b(ulps).ok_or("the tolerance is not finite")?.mul(&unit, p)) {
        return Ok(());
    }
    let reflected = nu < 0.0 && nu != nu.trunc();
    let size = if matches!(f, F::J | F::Y) && (x > nu.abs() || reflected) {
        // (a turn by pi nu takes (J_-nu, Y_-nu) to (J_nu, Y_nu), DLMF 10.2.3 and 10.4.5: the same M)
        let o = enclose(if f == F::J { F::Y } else { F::J }, nu, x).ok_or("outside this check's range")?;
        Some(v.sqr(p).add(&o.sqr(p), p).sqrt(p).ok_or("sqrt")?)
    } else if f == F::I && reflected {
        // the first term u; the second is what is missing to the value (10.27.2)
        let mut u = enclose(f, -nu, x).ok_or("outside this check's range")?;
        if scaled {
            u = u.mul(&b(-x).and_then(|x| x.exp(p)).ok_or("exp")?, p);
        }
        Some(u.abs().add(&v.sub(&u, p).abs(), p))
    } else {
        None
    };
    if size.is_some_and(|s| within(&s.mul_2exp(-52))) {
        return Ok(());
    }
    let n = off.div(&unit, p).map_or(f64::INFINITY, |n| n.to_f64_approx());
    Err(format!("{value:e} is off by {:e}, {n:.3e} ulps, from {t:e}", off.to_f64_approx()))
}

/// Bits for the relations: a product of two doubles is exact in them, a sum rounded to 2^-256 of its size
const REL: u64 = 256;
/// |l|/size as a double: 0 only if l is certainly 0 to 2^-200 of the size. What can't be told is infinite
fn relative(l: &Ball, size: &Ball) -> f64 {
    match l.abs().div(size, REL) {
        Some(e) if e.is_finite() => e.to_f64_approx() + e.rad_f64_approx(),
        _ => f64::INFINITY,
    }
}
fn largest(v: &[Ball]) -> Ball {
    let mut m = Ball::zero();
    for t in v {
        if t.abs().cmp(&m) != Some(Ordering::Less) {
            m = t.abs();
        }
    }
    m
}
// The three relations are formed in balls, which have no largest and no smallest number. In doubles a sum below the line or a product
// could overflow where the difference above it does not, and the error of a wrong relation came out as 0.
/// J_(nu+1) Y_nu - J_nu Y_(nu+1) = 2/(pi x) (DLMF 10.5.2), any nu, x > 0: the error relative to the sum of the moduli of the three
/// terms. Infinite if a number is infinite or NaN or x is not > 0
pub fn wronskian_jy(x: f64, j: [f64; 2], y: [f64; 2]) -> f64 {
    let go = || {
        let w = Ball::from_i64(2).div(&pi(REL).mul(&b(x).filter(|_| x > 0.0)?, REL), REL)?;
        let (s, t) = (b(j[1])?.mul(&b(y[0])?, REL), b(j[0])?.mul(&b(y[1])?, REL));
        Some(relative(&s.sub(&t, REL).sub(&w, REL), &w.add(&s.abs(), REL).add(&t.abs(), REL)))
    };
    go().unwrap_or(f64::INFINITY)
}
/// I_nu K_(nu+1) + I_(nu+1) K_nu = 1/x (DLMF 10.28.2), x > 0; the scaled values do as well: the error relative to the largest of 1/x
/// and the moduli of the two products. Infinite as above
pub fn wronskian_ik(x: f64, i: [f64; 2], k: [f64; 2]) -> f64 {
    let go = || {
        let w = Ball::one().div(&b(x).filter(|_| x > 0.0)?, REL)?;
        let (s, t) = (b(i[0])?.mul(&b(k[1])?, REL), b(i[1])?.mul(&b(k[0])?, REL));
        Some(relative(&s.add(&t, REL).sub(&w, REL), &largest(&[w, s, t])))
    };
    go().unwrap_or(f64::INFINITY)
}
/// c_(nu-1) + c_(nu+1) = (2 nu/x) c_nu for J, Y; I: c_(nu-1) - c_(nu+1); K: c_(nu+1) - c_(nu-1): the error relative to the sum of the
/// moduli of the three terms. Infinite as above, and if all terms are 0
pub fn recurrence(f: F, nu: f64, x: f64, c: [f64; 3]) -> f64 {
    let go = || {
        let m = b(nu)?.mul_2exp(1).mul(&b(c[1])?, REL).div(&b(x).filter(|_| x > 0.0)?, REL)?;
        let (p, q) = (b(c[0])?, b(c[2])?);
        let l = match f {
            F::J | F::Y => p.add(&q, REL),
            F::I => p.sub(&q, REL),
            F::K => q.sub(&p, REL),
        };
        Some(relative(&l.sub(&m, REL), &p.abs().add(&q.abs(), REL).add(&m.abs(), REL)))
    };
    go().unwrap_or(f64::INFINITY)
}
