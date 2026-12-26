//! Checks a value of E1, Ei, E_p, Si, Ci, Shi, Chi, li against a rigorous enclosure in ball arithmetic: the power series at the
//! precision its cancellation needs for |z| <= 800, and beyond that the asymptotic series with the error bounds of DLMF 6.12(i) (E1, Ei) and 6.12(ii) (f and g of
//! Si and Ci). E_p by its power series for |z| <= 2000, Re z <= 1200.
//! It shares no code with the pack: other arithmetic, no continued fraction, no tables.
use sagebrush_ball::{euler_gamma, lgamma, digamma, pi, Ball, CBall, Mag};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Verdict {
    /// |v - f| <= tol 2^-52 |f| (or 2^-1074, or the infinity of an overflow)
    Accept,
    Refuse,
    /// The function isn't covered at this point, or the enclosure is too wide to decide
    Unknown,
}
fn b(x: f64) -> Ball {
    Ball::from_f64_exact(x).unwrap_or_else(Ball::indeterminate)
}
fn cb(x: f64, y: f64) -> CBall {
    CBall::new(b(x), b(y))
}
fn times_i(z: &CBall) -> CBall {
    CBall::new(z.im.neg(), z.re.clone())
}
/// log(x + iy), the sign of y = +-0 choosing the side on the negative axis
fn log(x: f64, y: f64, p: u64) -> Option<CBall> {
    if y == 0.0 {
        let im = if x > 0.0 { Ball::zero() } else if y.is_sign_negative() { pi(p).neg() } else { pi(p) };
        return Some(CBall::new(b(x.abs()).log(p)?, im));
    }
    cb(x, y).log(p)
}
fn up2(z: &CBall) -> Mag {
    z.upper_abs()
}
/// sum over k >= 1, k = r mod s, of sign^(..) w^k/(k k!): Ein-like sums. sign: the factor from one kept term to the next.
fn series(w: &CBall, first: u64, step: u64, alternate: bool, p: u64) -> CBall {
    let size = 2 * (up2(w).to_dyadic().map_or(0.0, |(m, e)| m.to_string().parse::<f64>().unwrap_or(0.0) * 2f64.powi(e.clamp(-1000, 1000) as i32)) as u64) + 10;
    let mut t = CBall::real(Ball::one());
    let mut s = CBall::zero();
    let mut neg = false;
    let mut k = 0u64;
    loop {
        k += 1;
        t = t.mul(w, p).div_i64(k as i64, p);
        if k % step == first % step && k >= first {
            let u = t.div_i64(k as i64, p);
            s = if neg { s.sub(&u, p) } else { s.add(&u, p) };
            neg ^= alternate;
        }
        // for k >= 2|w| the rest is below sum_j |t_k| 2^-j = |t_k|
        if k >= size && (up2(&t).le_pow2(-(p as i64)) || k > 100_000) {
            return s.add_error(up2(&t));
        }
    }
}
fn gamma_log(x: f64, y: f64, p: u64) -> Option<CBall> {
    Some(log(x, y, p)?.add(&CBall::real(euler_gamma(p)), p))
}
fn ei_series(x: f64, y: f64, p: u64) -> Option<CBall> {
    let s = gamma_log(x, y, p)?.add(&series(&cb(x, y), 1, 1, false, p), p);
    Some(if y == 0.0 { CBall::real(s.re) } else { s })
}
/// e^z E1(z) z = sum (-1)^k k!/z^k, |z| >= 700, |ph z| <= 2.8 (csc < 3)
fn e1_far(z: &CBall, p: u64) -> Option<CBall> {
    let u = z.recip(p)?;
    let mut t = CBall::real(Ball::one());
    let mut s = CBall::zero();
    for k in 1..600i64 {
        s = s.add(&t, p);
        t = t.mul(&u, p).scale(&Ball::from_i64(-k), p);
        if up2(&t).le_pow2(-200) {
            break;
        }
    }
    let e = up2(&t).mul_u64(3);
    s.add_error(e).mul(&u, p).mul(&z.neg().exp(p)?, p).into()
}
fn e1(x: f64, y: f64, p: u64) -> Option<CBall> {
    if x.hypot(y) <= 800.0 {
        return Some(gamma_log(x, y, p)?.neg().sub(&series(&cb(-x, -y), 1, 1, false, p), p));
    }
    if x < -720.0 { None } else { e1_far(&cb(x, y), p) }
}
fn ei(x: f64, y: f64, p: u64) -> Option<CBall> {
    if x.hypot(y) <= 800.0 {
        return ei_series(x, y, p);
    }
    let v = e1_far(&cb(-x, -y), p).filter(|_| x < 720.0)?.neg();
    if y == 0.0 {
        return Some(CBall::real(v.re));
    }
    let i = if y < 0.0 { pi(p).neg() } else { pi(p) };
    Some(CBall::new(v.re, v.im.add(&i, p)))
}
/// Si, Ci. For |z| > 800 in the right half plane by f and g (|ph z| < 1.13 as |Im z| < 720: csc(2 ph) < 2).
fn sici(x: f64, y: f64, p: u64) -> Option<(CBall, CBall)> {
    if x < 0.0 {
        let (s, c) = sici(-x, -y, p)?;
        let i = if y.is_sign_negative() { pi(p).neg() } else { pi(p) };
        return Some((s.neg(), CBall::new(c.re, c.im.add(&i, p))));
    }
    let z = cb(x, y);
    if x.hypot(y) <= 800.0 {
        let c = gamma_log(x, y, p)?.sub(&series(&z, 2, 2, true, p), p);
        return Some((series(&z, 1, 2, true, p), c));
    }
    if y.abs() > 720.0 {
        return None;
    }
    let v = z.recip(p)?;
    let v2 = v.sqr(p);
    let sum = |mut k: i64| {
        let mut t = CBall::real(Ball::one());
        let mut s = CBall::zero();
        for _ in 0..200 {
            s = s.add(&t, p);
            t = t.mul(&v2, p).scale(&Ball::from_i64(-(k + 1) * (k + 2)), p);
            k += 2;
            if up2(&t).le_pow2(-200) {
                break;
            }
        }
        let e = up2(&t).mul_u64(2);
        s.add_error(e)
    };
    let (f, g) = (sum(0).mul(&v, p), sum(1).mul(&v2, p));
    let (s, c) = (z.sin(p)?, z.cos(p)?);
    let si = CBall::real(pi(p).mul_2exp(-1)).sub(&f.mul(&c, p).add(&g.mul(&s, p), p), p);
    Some((si, f.mul(&s, p).sub(&g.mul(&c, p), p)))
}
fn shichi(x: f64, y: f64, p: u64) -> Option<(CBall, CBall)> {
    if x.hypot(y) <= 800.0 {
        let z = cb(x, y);
        return Some((series(&z, 1, 2, false, p), gamma_log(x, y, p)?.add(&series(&z, 2, 2, false, p), p)));
    }
    // Shi(z) = -i Si(iz), Chi(z) = Ci(iz) - log(iz) + log z
    let (s, c) = sici(-y, x, p)?;
    Some((times_i(&s).neg(), c.sub(&log(-y, x, p)?, p).add(&log(x, y, p)?, p)))
}
/// DLMF 8.19.8 and 8.19.10
fn ep(q: f64, x: f64, y: f64, p: u64) -> Option<CBall> {
    let r = x.hypot(y);
    if r > 2000.0 || q < -20000.0 || q > 4e18 {
        return None;
    }
    let w = cb(-x, -y);
    // (the ball crate's limit for Gamma; for Re z > 1200 or so the enclosure is then too wide)
    let pg = p.min(4096);
    let int = q == q.round() && q >= 1.0;
    let q1 = Ball::one().sub(&b(q), p + 64);
    let mut t = CBall::real(Ball::one());
    let mut s = CBall::zero();
    let mut k = 0i64;
    loop {
        if !(int && k == q as i64 - 1) {
            let d = Ball::from_i64(k).add(&q1, p + 64).recip(p)?;
            s = s.sub(&t.scale(&d, p), p);
        }
        // the rest: |t_k| in all, over |k + 1 - q| >= 2^-60 (q is a double, |q| >= 2^-8 or so near no other integer)
        if k as f64 >= 2.0 * r + 10.0 && up2(&t).le_pow2(-(p as i64)) {
            s = s.add_error(up2(&t).mul_2exp(if q > 0.0 && q < 1e-3 { 1 } else { 60 }));
            break;
        }
        k += 1;
        t = t.mul(&w, p).div_i64(k, p);
    }
    if q > 1e15 {
        // the rest is at most (e r/(q-1))^(q-1) (log's and psi's size, or 1/|sin(pi q)|: q is a multiple of 1/8) < 2^-(30 q)
        return Some(s.add_error(Mag::pow2(-1_000_000)));
    }
    let l = log(x, y, p)?;
    let pw = l.scale(&q1.neg(), p);
    if int {
        let qb = b(q);
        let u = pw.sub(&CBall::real(lgamma(&qb, pg)?), p).exp(p)?.mul(&CBall::real(digamma(&qb, pg)?).sub(&l, p), p);
        s = if q as i64 % 2 == 0 { s.sub(&u, p) } else { s.add(&u, p) };
    } else if q < 1.0 {
        s = s.add(&pw.add(&CBall::real(lgamma(&q1, pg)?), p).exp(p)?, p);
    } else {
        // Gamma(1-q) = pi/(sin(pi q) Gamma(q))
        let si = pi(p).mul(&b(q), p).sin(p)?;
        let u = pw.sub(&CBall::real(lgamma(&b(q), pg)?), p).exp(p)?;
        s = s.add(&u.scale(&pi(p).div(&si, p)?, p), p);
    }
    Some(s)
}
fn enclose(f: &str, a: &[f64], p: u64) -> Option<CBall> {
    let g = |i: usize| a.get(i).copied().unwrap_or(0.0);
    let (x, y) = (g(0), g(1));
    let real = |c: CBall| CBall::real(c.re);
    let half = |c: CBall| c.sub(&CBall::real(pi(p).mul_2exp(-1)), p);
    let exp = |c: CBall, x: f64| Some(c.scale(&b(x).exp(p)?, p));
    Some(match f {
        "e1" => real(e1(x, 0.0, p)?),
        "e1_scaled" => exp(real(e1(x, 0.0, p)?), x)?,
        "ei" => real(ei(x, 0.0, p)?),
        "ei_scaled" => exp(real(ei(x, 0.0, p)?), -x)?,
        "si" => sici(x, 0.0, p)?.0,
        "ssi" => half(sici(x, 0.0, p)?.0),
        "ci" => sici(x.abs(), 0.0, p)?.1,
        "shi" => shichi(x, 0.0, p)?.0,
        "chi" => shichi(x.abs(), 0.0, p)?.1,
        "e1_c" => e1(x, y, p)?,
        "ei_c" => ei(x, y, p)?,
        "si_c" => sici(x, y, p)?.0,
        "ssi_c" => half(sici(x, y, p)?.0),
        "ci_c" => sici(x, y, p)?.1,
        "shi_c" => shichi(x, y, p)?.0,
        "chi_c" => shichi(x, y, p)?.1,
        "li" | "li_c" => {
            let l = log(x, y, p)?;
            let lg = if l.im.is_exact() && l.im.contains_zero() {
                CBall::real(l.re.abs().log(p)?)
            } else {
                l.log(p)?
            };
            lg.add(&CBall::real(euler_gamma(p)), p).add(&series(&l, 1, 1, false, p), p)
        }
        "ep" => real(ep(x, y, 0.0, p)?),
        "ep_scaled" => exp(real(ep(x, y, 0.0, p)?), y)?,
        "ep_c" => ep(x, y, g(2), p)?,
        _ => return None,
    })
}
/// Is v = (re, im) the value of f at a to tol units of 2^-52, relative to |f(a)|? (The comparison itself is good to 2^-30.)
/// Names and arguments as in the pack: x; (x, y); (p, x) for ep, ep_scaled; (p, x, y) for ep_c.
pub fn verify(f: &str, a: &[f64], v: (f64, f64), tol: f64) -> Verdict {
    if v.0.is_nan() || v.1.is_nan() || a.iter().any(|t| !t.is_finite()) {
        return if a.iter().any(|t| !t.is_finite()) { Verdict::Unknown } else { Verdict::Refuse };
    }
    let r = a.iter().fold(0f64, |m, t| m.max(t.abs()));
    let r = if f.starts_with("ep") { a[1..].iter().fold(0f64, |m, t| m.max(t.abs())).min(2000.0) } else { r.min(800.0) };
    let tiny = a.iter().filter(|t| **t != 0.0).fold(0f64, |m, t| m.max(-t.abs().log2()));
    let mut p = 200 + (3.0 * r) as u64 + (2.0 * tiny) as u64;
    for _ in 0..4 {
        let Some(e) = enclose(f, a, p) else { return Verdict::Unknown };
        if !e.re.is_finite() || !e.im.is_finite() {
            return Verdict::Unknown;
        }
        // (an overflowing part is right as that infinity, and is then left out)
        let part = |t: f64, e: &Ball| if t.is_infinite() {
            let s = if t > 0.0 { e.clone() } else { e.neg() };
            (s.is_positive() && s.lower_abs() >= Mag::pow2(1023).mul_2exp(1).mul_down(Mag::from_u64((1 << 31) - 1).mul_2exp(-31))).then(Ball::zero)
        } else {
            Some(b(t).sub(e, p))
        };
        let (Some(dr), Some(di)) = (part(v.0, &e.re), part(v.1, &e.im)) else { return Verdict::Refuse };
        let d = CBall::new(dr, di);
        let sq = |z: &CBall, low: bool| if low { let (a, b) = (z.re.lower_abs(), z.im.lower_abs()); a.mul_down(a).add(b.mul_down(b)) } else { let (a, b) = (z.re.upper_abs(), z.im.upper_abs()); a.mul(a).add(b.mul(b)) };
        let t = Mag::from_u64((tol * tol * 1024.0).ceil() as u64).mul_2exp(-10 - 104);
        let floor = Mag::pow2(-2 * 1074 + 1);
        if sq(&d, false) <= t.mul_down(sq(&e, true)).max(floor) {
            return Verdict::Accept;
        }
        if sq(&d, true) > t.mul(sq(&e, false)).max(floor) {
            return Verdict::Refuse;
        }
        p *= 2;
    }
    Verdict::Unknown
}
