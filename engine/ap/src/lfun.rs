//! L(E, s) of an elliptic curve over Q at any complex s, with derivatives,
//! on balls (sagebrush-ball): Dokchitser's method for one gamma factor.
//!
//! With A = sqrt(N) / (2 pi) and Lambda(s) = A^s Gamma(s) L(E, s), so that
//! Lambda(s) = eps Lambda(2 - s), splitting the Mellin integral of
//! theta(y) = sum a_n e^(-n y / A) at any t > 0 gives
//!
//!   Lambda(s) = sum_n a_n [ (A/n)^s Gamma(s, n t / A)
//!                           + eps (A/n)^(2-s) Gamma(2 - s, n / (t A)) ],
//!
//! the same value for every t (Dokchitser 2004; the check below).
//! Everything is a truncated power series ("jet") in e, s = s0 + e, so
//! L^(k)(E, s0) = k! [e^k] L.  Every coefficient is enclosed: the
//! arithmetic by the balls, each truncation by a bound added to the
//! radius, the bounds on the circle |e| = 1/2 turned into coefficient
//! bounds by Cauchy's estimate.
//!
//! * Gamma(s) and 1/Gamma(s): Stirling's series for log Gamma(s + m),
//!   Re(s + m) large, the remainder bounded by the first neglected term
//!   times sec^(2K)(arg z / 2) <= 2^K (DLMF 5.11(ii)), then the recurrence.
//! * Gamma(s, x) = Gamma(s) - gamma(s, x), gamma(s, x) = sum_k (-1)^k
//!   x^(s+k) / (k! (s+k)) (DLMF 8.7.1); at s0 a pole -m0 of Gamma the two
//!   poles cancel and the regular parts are taken (`GammaJet::pole`).
//! * The n sum's tail: |a_n| <= d(n) sqrt(n) <= 2n, |Gamma(s, x)| <=
//!   Gamma(Re s, x) <= 2 x^(Re s - 1) e^(-x) for x >= 2 max(Re s - 1, 1),
//!   and a sum of a decreasing function bounded by its integral.

use num_traits::{One, ToPrimitive, Zero};
use sagebrush_ball::{bernoulli, pi, Ball, CBall, Mag};
use sagebrush_bigint::BigInt;

use crate::fball::{p2, up_mul, FBall, FBall3, FNum, FC};

/// A truncated power series in e: coefficients of e^0 .. e^(len-1).
pub type Jet = Vec<CBall>;

/// The radius of the circle |e| = RHO on which truncation bounds are taken.
const RHO_LOG2: i64 = -1;

fn one() -> CBall {
    CBall::real(Ball::one())
}

fn zeros(n: usize) -> Jet {
    vec![CBall::zero(); n]
}

fn jadd(a: &Jet, b: &Jet, wp: u64) -> Jet {
    a.iter().zip(b).map(|(x, y)| x.add(y, wp)).collect()
}

fn jsub(a: &Jet, b: &Jet, wp: u64) -> Jet {
    a.iter().zip(b).map(|(x, y)| x.sub(y, wp)).collect()
}

fn jscale(a: &Jet, z: &CBall, wp: u64) -> Jet {
    a.iter().map(|x| x.mul(z, wp)).collect()
}

fn jscale_real(a: &Jet, z: &Ball, wp: u64) -> Jet {
    a.iter().map(|x| x.scale(z, wp)).collect()
}

fn jmul(a: &Jet, b: &Jet, wp: u64) -> Jet {
    let n = a.len();
    let mut c = zeros(n);
    for i in 0..n {
        for j in 0..n - i {
            c[i + j] = c[i + j].add(&a[i].mul(&b[j], wp), wp);
        }
    }
    c
}

/// exp(g): f' = g' f, so f_k = (1/k) sum_(j=1..k) j g_j f_(k-j).
fn jexp(g: &Jet, wp: u64) -> Option<Jet> {
    let n = g.len();
    let mut f = zeros(n);
    f[0] = g[0].exp(wp)?;
    for k in 1..n {
        let mut s = CBall::zero();
        for j in 1..=k {
            s = s.add(&g[j].mul(&f[k - j], wp).scale(&Ball::from_i64(j as i64), wp), wp);
        }
        f[k] = s.div_i64(k as i64, wp);
    }
    Some(f)
}

/// 1/a (None if a_0 may be 0).
fn jrecip(a: &Jet, wp: u64) -> Option<Jet> {
    let n = a.len();
    let mut b = zeros(n);
    b[0] = a[0].recip(wp)?;
    for k in 1..n {
        let mut s = CBall::zero();
        for j in 1..=k {
            s = s.add(&a[j].mul(&b[k - j], wp), wp);
        }
        b[k] = s.mul(&b[0], wp).neg();
    }
    Some(b)
}

/// The jet of the linear function c + e.
fn linear(c: &CBall, n: usize) -> Jet {
    let mut j = zeros(n);
    j[0] = c.clone();
    if n > 1 {
        j[1] = one();
    }
    j
}

/// [e^j] exp(l e) = l^j / j!, for a real l.
fn exp_lin(l: &Ball, n: usize, wp: u64) -> Jet {
    let mut j = zeros(n);
    let mut p = Ball::one();
    for (k, c) in j.iter_mut().enumerate() {
        if k > 0 {
            p = p.mul(l, wp).div_i64(k as i64, wp);
        }
        *c = CBall::real(p.clone());
    }
    j
}

/// Adds err / RHO^j to coefficient j: the Cauchy estimate of a function
/// bounded by err on |e| = RHO.
fn add_cauchy(a: &mut Jet, err: Mag) {
    for (j, c) in a.iter_mut().enumerate() {
        *c = c.add_error(err.mul_2exp(-RHO_LOG2 * j as i64));
    }
}

/// The jet with each coefficient j multiplied by (-1)^j: f(-e) from f(e).
fn reflect(a: &Jet) -> Jet {
    a.iter().enumerate().map(|(j, c)| if j % 2 == 1 { c.neg() } else { c.clone() }).collect()
}

fn half() -> Ball {
    Ball::exact(BigInt::one(), -1)
}

/// x^e for real balls x > 0: exp(e log x) (None if x may be <= 0).
fn rpow(x: &Ball, e: &Ball, wp: u64) -> Option<Ball> {
    x.log(wp)?.mul(e, wp).exp(wp)
}

/// log Gamma(z0 + e) by Stirling's series, for Re z0 large (z0 - RHO
/// at least wp/2 or so: None if the terms do not get small enough).
fn stirling_jet(z0: &CBall, n: usize, wp: u64) -> Option<Jet> {
    let zr = z0.recip(wp)?;
    // log(z0 + e) = log z0 + sum_(j>=1) (-1)^(j+1) e^j / (j z0^j);
    // 1/(z0 + e) = sum_j (-1)^j e^j / z0^(j+1)
    let mut lz = zeros(n);
    let mut zinv = zeros(n);
    lz[0] = z0.log(wp)?;
    let mut p = one(); // zr^j
    for j in 0..n {
        if j >= 1 {
            let v = p.div_i64(j as i64, wp);
            lz[j] = if j % 2 == 1 { v } else { v.neg() };
        }
        p = p.mul(&zr, wp);
        zinv[j] = if j % 2 == 1 { p.neg() } else { p.clone() };
    }
    let z = linear(z0, n);
    let mut zh = z.clone();
    zh[0] = zh[0].sub(&CBall::real(half()), wp);
    let half_log_2pi = pi(wp).mul_2exp(1).log(wp)?.mul_2exp(-1);
    let mut sum = jsub(&jmul(&zh, &lz, wp), &z, wp);
    sum[0] = sum[0].add(&CBall::real(half_log_2pi), wp);
    // the remainder after k - 1 terms is at most |B_2k| / (2k (2k-1)
    // |z|^(2k-1)) 2^k on the circle, where |z| >= Re z0 - RHO
    let zmin = {
        let lo = z0.re.sub(&Ball::exact(BigInt::one(), RHO_LOG2), wp);
        if !lo.is_positive() {
            return None;
        }
        lo.lower_abs()
    };
    let zinv2 = jmul(&zinv, &zinv, wp);
    let mut pw = zinv; // (z0 + e)^-(2k-1)
    let goal = Mag::pow2(-(wp as i64));
    let mut zpow = zmin; // zmin^(2k-1)
    let zmin2 = zmin.mul_down(zmin);
    let kmax = wp as usize / 2 + 64;
    let bern = bernoulli(2 * kmax);
    let mut k = 1usize;
    loop {
        if k > kmax {
            return None;
        }
        let b = &bern[2 * k];
        let bb = Ball::from_rational(b.numer(), b.denom(), wp).div_i64((2 * k * (2 * k - 1)) as i64, wp);
        let bound = bb.upper_abs().div(zpow).mul_2exp(k as i64);
        if bound <= goal {
            add_cauchy(&mut sum, bound);
            return Some(sum);
        }
        sum = jadd(&sum, &jscale_real(&pw, &bb, wp), wp);
        pw = jmul(&pw, &zinv2, wp);
        zpow = zpow.mul_down(zmin2);
        k += 1;
    }
}

/// Gamma(s0 + e) and 1/Gamma(s0 + e) as jets of length n.  At a pole
/// s0 = -m0, `gamma` holds the regular part Gamma(s) - c/e with
/// c = (-1)^m0 / m0!, and `pole` is Some(m0).
pub struct GammaJet {
    pub gamma: Jet,
    pub rgamma: Jet,
    pub pole: Option<usize>,
}

/// s0 as -m0 if it is exactly a non-positive integer.
fn pole_index(s0: &CBall) -> Option<usize> {
    if !s0.re.is_exact() || !s0.im.is_exact() || !s0.im.mid().0.is_zero() {
        return None;
    }
    let (m, e) = s0.re.mid();
    if m.is_zero() {
        return Some(0);
    }
    if m > BigInt::zero() {
        return None;
    }
    let v = if e >= 0 {
        m << e as u64
    } else {
        let sh = (-e) as u64;
        let q = &m >> sh;
        if (&q << sh) != m {
            return None;
        }
        q
    };
    (-v).to_usize()
}

pub fn gamma_jet(s0: &CBall, n: usize, wp: u64) -> Option<GammaJet> {
    // shift to Re z >= wp/2 + 4 (a heuristic choice: the bounds are rigorous)
    let re = s0.re.to_f64_approx();
    let target = (wp / 2 + 4) as f64;
    let m = if re >= target { 0 } else { (target - re).ceil() as usize };
    let pole = pole_index(s0);
    // one more coefficient for the regular part at a pole
    let nn = if pole.is_some() { n + 1 } else { n };
    let z0 = s0.add(&CBall::real(Ball::from_i64(m as i64)), wp);
    let lg = stirling_jet(&z0, nn, wp)?;
    // P = s (s + 1) ... (s + m - 1); at a pole, Q = P / e
    let mut p = zeros(nn);
    p[0] = one();
    let mut q = p.clone();
    for j in 0..m {
        let f = linear(&s0.add(&CBall::real(Ball::from_i64(j as i64)), wp), nn);
        p = jmul(&p, &f, wp);
        if pole != Some(j) {
            q = jmul(&q, &f, wp);
        }
    }
    let neg_lg: Jet = lg.iter().map(|c| c.neg()).collect();
    let rgamma: Jet = jmul(&p, &jexp(&neg_lg, wp)?, wp).into_iter().take(n).collect();
    let g = jexp(&lg, wp)?;
    let gamma = match pole {
        None => jmul(&g, &jrecip(&p, wp)?, wp),
        Some(_) => {
            let h = jmul(&g, &jrecip(&q, wp)?, wp);
            h[1..].to_vec()
        }
    };
    Some(GammaJet { gamma, rgamma, pole })
}

/// Gamma(s0 + e, x) for a real x > 0 (gam = gamma_jet(s0)).  The series
/// sum_k (-1)^k x^(s+k) / (k! (s+k)) is summed until k >= 2x,
/// k >= 2(|s0| + RHO) + 2 and the tail bound is below 2^-wp; terms from K
/// on are at most x^k/k! * 2/k on the circle, a geometric series of ratio
/// at most 1/2, times sup |x^s| = x^Re(s0) max(x^RHO, x^-RHO).
pub fn inc_gamma_jet(s0: &CBall, gam: &GammaJet, x: &Ball, wp: u64) -> Option<Jet> {
    let n = gam.gamma.len();
    let lx = x.log(wp)?;
    let xs0 = s0.scale(&lx, wp).exp(wp)?;
    let xe = exp_lin(&lx, n, wp);
    let mut s = zeros(n);
    let mut c = Ball::one(); // (-x)^k / k!
    let s0abs = s0.upper_abs().mul_2exp(1).add(Mag::pow2(RHO_LOG2 + 1)).add(Mag::pow2(1));
    let xb = x.upper_abs().mul_2exp(1);
    let goal = Mag::pow2(-(wp as i64));
    let rsq = x.sqrt(wp)?;
    let xsup_f = rsq.upper_abs().max(rsq.recip(wp)?.upper_abs());
    let xs0abs = xs0.upper_abs();
    let mut k = 0usize;
    loop {
        if k > 0 {
            c = c.mul(x, wp).div_i64(-(k as i64), wp);
        }
        if k >= 1 && Mag::from_u64(k as u64) >= xb && Mag::from_u64(k as u64) >= s0abs {
            // tail from k on: 2 |c_k| 2/k
            let tail = c.upper_abs().mul_2exp(2).div(Mag::from_u64(k as u64)).mul(xs0abs).mul(xsup_f);
            if tail <= goal {
                let mut g = jmul(&xe, &s, wp);
                g = jscale(&g, &xs0, wp);
                add_cauchy(&mut g, tail);
                if let Some(m0) = gam.pole {
                    // + (-1)^m0 / m0! (x^e - 1) / e: coefficients (log x)^(j+1) / (j+1)!
                    let mut f = Ball::one();
                    for i in 1..=m0 {
                        f = f.div_i64(i as i64, wp);
                    }
                    if m0 % 2 == 1 {
                        f = f.neg();
                    }
                    let e1 = exp_lin(&lx, n + 1, wp);
                    for j in 0..n {
                        g[j] = g[j].add(&e1[j + 1].scale(&f, wp), wp);
                    }
                }
                return Some(jsub(&gam.gamma, &g, wp));
            }
        }
        if k > 64 * wp as usize + 1000 {
            return None;
        }
        sagebrush_interrupt::check();
        if gam.pole != Some(k) {
            // c / (s0 + k + e): coefficients c (-1)^j / (s0 + k)^(j+1)
            let r = s0.add(&CBall::real(Ball::from_i64(k as i64)), wp).recip(wp)?;
            let mut p = r.scale(&c, wp);
            for (j, sj) in s.iter_mut().enumerate() {
                *sj = if j % 2 == 1 { sj.sub(&p, wp) } else { sj.add(&p, wp) };
                p = p.mul(&r, wp);
            }
        }
        k += 1;
    }
}

/// The bound for sum_(n>M) of the circle-supremum of the first kind of
/// term: 4 t^(a-1) A^(1-2 rho) * 2 M^(2 rho) e^(-b M) / b with a =
/// sigma + rho, b = t/A; None unless M >= A, b M >= 2 max(a - 1, 1) and
/// b M >= 4 rho (the conditions of the estimates).
fn tail_bound(sigma: &Ball, t: &Ball, a_: &Ball, m: u64, wp: u64) -> Option<Mag> {
    let mb = Ball::from_i64(m as i64);
    let a = sigma.add(&half(), wp);
    let b = t.div(a_, wp)?;
    let bm = b.mul(&mb, wp);
    let two = Ball::from_i64(2);
    let need = a.sub(&Ball::one(), wp).mul_2exp(1);
    if mb.sub(a_, wp).is_negative() || !bm.sub(&two, wp).is_positive() || !bm.sub(&need, wp).is_positive() {
        return None;
    }
    // (2 rho = 1: M^(2 rho) = M, A^(1 - 2 rho) = 1)
    let v = rpow(t, &a.sub(&Ball::one(), wp), wp)?.mul_i64(8, wp).mul(&mb, wp).mul(&bm.neg().exp(wp)?, wp).div(&b, wp)?;
    Some(v.upper_abs())
}

/// The number of a_n the sums at s0 with this t need (an estimate; the
/// enclosure does not depend on it).
pub fn terms_needed(n: u64, s0_re: f64, t: f64, wp: u64) -> u64 {
    let a = (n as f64).sqrt() / (2.0 * std::f64::consts::PI);
    let b = (t / a).min(1.0 / (t * a));
    let sig = s0_re.abs() + 2.0;
    let target = wp as f64 * std::f64::consts::LN_2 + 8.0;
    // e^(-b M) (b M)^sig ~ 2^-wp: solve for x = b M
    let mut x = target.max(2.0 * sig + 2.0);
    for _ in 0..50 {
        x = target + sig * x.ln() + (8.0 * a).ln().max(0.0);
    }
    ((x / b).ceil() as u64).max(a.ceil() as u64 + 1)
}

/// About log2 |1/Gamma(s0)| for a large |Im s0| (e^(pi |Im s0| / 2): under
/// 2.3 |Im s0| bits), which L(E, s) loses from Lambda(s).
fn gamma_loss(s0: &CBall) -> u64 {
    (2.3 * s0.im.to_f64_approx().abs()) as u64
}

/// terms_needed for L(E, s0) at working precision wp: the tail left out is
/// multiplied by 1/Gamma(s0) in the end, so it has to be smaller by that much
/// (terms_needed's own 8 bits to spare cover the first of them).
fn terms_at(n: u64, s0: &CBall, t: f64, wp: u64) -> u64 {
    terms_needed(n, s0.re.to_f64_approx(), t, wp.saturating_add(gamma_loss(s0).saturating_sub(8)))
}

/// Lambda(s0 + e) as a jet of length k+1, for the curve with coefficients
/// an = [_, a_1, ..., a_M], conductor n and root number eps, splitting at
/// t (an exact positive ball; s0 exact too: None otherwise).  Err(M) if
/// more a_n are needed.
pub fn lambda_jet(an: &[i64], n: u64, eps: i32, s0: &CBall, k: usize, t: &Ball, wp: u64) -> Result<Option<Jet>, u64> {
    Ok(lambda_parts(an, n, s0, k, t, wp)?.map(|(p, q)| if eps == 1 { jadd(&p, &q, wp) } else { jsub(&p, &q, wp) }))
}

/// The two parts of Lambda(s0 + e) = P + eps Q at this t: P from the
/// Gamma(s, n t / A) terms, Q from the Gamma(2 - s, n / (t A)) terms,
/// each with its own tail bound.
/// (the direct version: the series for each n; kept as the second method
/// the tests compare with)
pub fn lambda_parts_direct(an: &[i64], n: u64, s0: &CBall, k: usize, t: &Ball, wp: u64) -> Result<Option<(Jet, Jet)>, u64> {
    let len = k + 1;
    // (t and s0 must be exact: the series cancel from about e^x, which
    // would blow an input radius up by as much)
    if !t.is_exact() || !t.is_positive() || !s0.re.is_exact() || !s0.im.is_exact() {
        return Ok(None);
    }
    let tf = t.to_f64_approx();
    let m = terms_needed(n, s0.re.to_f64_approx(), tf, wp);
    if (an.len() as u64) <= m {
        return Err(m);
    }
    // working precision: the series for gamma(s, x) cancel down from
    // about e^x (x up to b M), and Gamma(s) shrinks like e^(-pi |Im s| / 2)
    let af = (n as f64).sqrt() / (2.0 * std::f64::consts::PI);
    let xmax = m as f64 * tf.max(1.0 / tf) / af;
    let wp = wp + (xmax * std::f64::consts::LOG2_E) as u64 + (2.3 * s0.im.to_f64_approx().abs()) as u64 + 32;
    Ok((|| {
        let a_ = Ball::from_i64(n as i64).sqrt(wp)?.div(&pi(wp).mul_2exp(1), wp)?;
        let s1 = s0.clone();
        let s2 = CBall::real(Ball::from_i64(2)).sub(s0, wp);
        let g1 = gamma_jet(&s1, len, wp)?;
        let g2 = gamma_jet(&s2, len, wp)?;
        let tinv = t.recip(wp)?;
        let mut accp = zeros(len);
        let mut accq = zeros(len);
        for (i, &a) in an.iter().enumerate().take(m as usize + 1).skip(1) {
            if a == 0 {
                continue;
            }
            sagebrush_interrupt::check();
            let nb = Ball::from_i64(i as i64);
            let an_over = a_.div(&nb, wp)?; // A/n
            let lan = an_over.log(wp)?;
            // (A/n)^(s1 + e) Gamma(s1 + e, n t / A)
            let y1 = jscale(&exp_lin(&lan, len, wp), &s1.scale(&lan, wp).exp(wp)?, wp);
            let x1 = nb.mul(t, wp).div(&a_, wp)?;
            let p1 = jmul(&y1, &inc_gamma_jet(&s1, &g1, &x1, wp)?, wp);
            // (A/n)^(s2 + d) Gamma(s2 + d, n / (t A)), d = -e
            let y2 = jscale(&exp_lin(&lan, len, wp), &s2.scale(&lan, wp).exp(wp)?, wp);
            let x2 = nb.mul(&tinv, wp).div(&a_, wp)?;
            let p2 = reflect(&jmul(&y2, &inc_gamma_jet(&s2, &g2, &x2, wp)?, wp));
            let ab = Ball::from_i64(a);
            accp = jadd(&accp, &jscale_real(&p1, &ab, wp), wp);
            accq = jadd(&accq, &jscale_real(&p2, &ab, wp), wp);
        }
        add_cauchy(&mut accp, tail_bound(&s1.re, t, &a_, m, 64)?);
        add_cauchy(&mut accq, tail_bound(&s2.re, &tinv, &a_, m, 64)?);
        Some((accp, accq))
    })())
}

/// The integral of u^(s-1) e^(-u) over [x, x + h] as a jet in e
/// (s = s0 + e), for x >= 4h > 0, given pref = x^(s-1) e^(-x) as a jet:
/// pref sum_m c_m h^(m+1)/(m+1), where (1 + d/x)^(s-1) e^(-d) =
/// sum_m c_m d^m satisfies (x + d) f' = (s - 1 - x - d) f, so
///   c_(m+1) = ((s - 1 - x - m) c_m - c_(m-1)) / (x (m+1)).
/// Truncation: on |d| = R = x/2 and |e| = RHO, |(1 + d/x)^(s-1)| <=
/// 2^(|Re s0 - 1| + RHO) e^((pi/6)(|Im s0| + RHO)) (|log|1 + w|| <= log 2
/// and |arg(1 + w)| <= pi/6 for |w| <= 1/2) and |e^(-d)| <= e^R, so
/// |c_m| <= B / R^m and the terms from m = Mt on sum to at most
/// 2 B h (h/R)^Mt (h/R <= 1/2).  pref itself is at most
/// |pref_0| max(x^RHO, x^-RHO) on the circle.
fn step_integral(s0: &CBall, x: &Ball, h: &Ball, pref: &Jet, bconst: &Ball, wp: u64) -> Option<Jet> {
    let len = pref.len();
    let r = x.mul_2exp(-1);
    let ratio = h.div(&r, wp)?.upper_abs();
    // B = bconst e^R, sup |pref| on the circle
    let b = bconst.mul(&r.exp(wp)?, wp).upper_abs();
    let rsq = x.sqrt(wp)?;
    let prefsup = pref[0].upper_abs().mul(rsq.upper_abs().max(rsq.recip(wp)?.upper_abs()));
    let scale = b.mul(h.upper_abs()).mul_2exp(1).mul(prefsup);
    let goal = Mag::pow2(-(wp as i64));
    let xinv = x.recip(wp)?;
    let base = s0.sub(&CBall::real(Ball::one().add(x, wp)), wp); // s0 - 1 - x
    let mut cm1 = zeros(len); // c_(m-1)
    let mut c = zeros(len); // c_m
    c[0] = one();
    let mut hp = h.clone(); // h^(m+1)
    let mut sum = zeros(len);
    let mut tail = scale; // 2 B h (h/R)^m |pref|
    let mut m = 0usize;
    loop {
        // + c_m h^(m+1) / (m+1)
        let w = hp.div_i64(m as i64 + 1, wp);
        sum = jadd(&sum, &jscale_real(&c, &w, wp), wp);
        tail = tail.mul(ratio);
        if tail <= goal {
            let mut out = jmul(pref, &sum, wp);
            add_cauchy(&mut out, tail);
            return Some(out);
        }
        if m > 16 * wp as usize {
            return None;
        }
        // c_(m+1) = ((base - m + e) c_m - c_(m-1)) / (x (m+1))
        let al = base.sub(&CBall::real(Ball::from_i64(m as i64)), wp);
        let mut nx = zeros(len);
        for j in 0..len {
            let mut v = al.mul(&c[j], wp).sub(&cm1[j], wp);
            if j > 0 {
                v = v.add(&c[j - 1], wp);
            }
            nx[j] = v.scale(&xinv, wp).div_i64(m as i64 + 1, wp);
        }
        cm1 = c;
        c = nx;
        hp = hp.mul(h, wp);
        m += 1;
    }
}

/// n -> (log n, n^s) for n <= m, made from the primes' values
/// multiplicatively (one complex exp per prime).
fn power_table(s: &CBall, m: usize, wp: u64) -> Option<(Vec<Ball>, Vec<CBall>)> {
    let mut spf = vec![0usize; m + 1];
    for i in 2..=m {
        if spf[i] == 0 {
            let mut j = i;
            while j <= m {
                if spf[j] == 0 {
                    spf[j] = i;
                }
                j += i;
            }
        }
    }
    let mut lg = vec![Ball::zero(); m + 1];
    let mut pw = vec![one(); m + 1];
    for i in 2..=m {
        let p = spf[i];
        if p == i {
            lg[i] = Ball::from_i64(i as i64).log(wp)?;
            pw[i] = s.scale(&lg[i], wp).exp(wp)?;
        } else {
            lg[i] = lg[p].add(&lg[i / p], wp);
            pw[i] = pw[p].mul(&pw[i / p], wp);
        }
    }
    Some((lg, pw))
}

/// sum_(n<=M) a_n (A/n)^(s+e) Gamma(s+e, n b) as a jet (one of the two
/// parts of Lambda), with Gamma(s, nb) for n <= 4 from the series and then
/// stepped: Gamma(s, (n+1) b) = Gamma(s, nb) - int_(nb)^((n+1)b) (x >= 4h).
fn part_sum(an: &[i64], m: usize, s: &CBall, la: &Ball, b: &Ball, len: usize, wp: u64) -> Option<Jet> {
    let g = gamma_jet(s, len, wp)?;
    let (lg, pw) = power_table(s, m, wp)?;
    let lb = b.log(wp)?;
    let bs1 = s.sub(&one(), wp).scale(&lb, wp).exp(wp)?; // b^(s-1)
    let as_ = s.scale(la, wp).exp(wp)?; // A^s
    let eb = b.neg().exp(wp)?;
    // B's constant part: 2^(|Re s - 1| + RHO) e^((53/100)(|Im s| + RHO)), as a ball
    let ln2 = sagebrush_ball::ln2(wp);
    let sre = s.re.sub(&Ball::one(), wp).abs().add(&half(), wp);
    let sim = s.im.abs().add(&half(), wp);
    let bconst = ln2.mul(&sre, wp).add(&sim.mul_i64(53, wp).div_i64(100, wp), wp).exp(wp)?;
    let mut acc = zeros(len);
    let mut gam = zeros(len);
    let mut emx = Ball::one(); // e^(-n b)
    for i in 1..=m {
        sagebrush_interrupt::check();
        let nb = Ball::from_i64(i as i64);
        let x = nb.mul(b, wp);
        emx = emx.mul(&eb, wp);
        if i <= 4 {
            gam = inc_gamma_jet(s, &g, &x, wp)?;
        }
        let a = an[i];
        if a != 0 {
            // (A/n)^(s+e) = A^s n^-s exp(e (log A - log n))
            let y = jscale(&exp_lin(&la.sub(&lg[i], wp), len, wp), &as_.mul(&pw[i].recip(wp)?, wp), wp);
            acc = jadd(&acc, &jscale_real(&jmul(&y, &gam, wp), &Ball::from_i64(a), wp), wp);
        }
        if i >= 4 && i < m {
            // x^(s-1+e) e^(-x) = n^(s-1) b^(s-1) e^(-x) exp(e log x)
            let lx = lg[i].add(&lb, wp);
            let p0 = pw[i].mul(&bs1, wp).scale(&emx, wp).div_i64(i as i64, wp);
            let pref = jscale(&exp_lin(&lx, len, wp), &p0, wp);
            gam = jsub(&gam, &step_integral(s, &x, b, &pref, &bconst, wp)?, wp);
        }
    }
    Some(acc)
}

// ------------------------------------------------------------ the fast path
// part_sum with the inner loops on fixed-width balls (fball.rs): the same
// sums and bounds, for working precisions up to FBall3::MAX_WP (two limbs up to FBall::MAX_WP).

type FJet<T> = Vec<FC<T>>;

fn fzeros<T: FNum>(n: usize) -> FJet<T> {
    vec![FC::zero(); n]
}

fn fjmul<T: FNum>(a: &FJet<T>, b: &FJet<T>) -> FJet<T> {
    let n = a.len();
    let mut c = fzeros(n);
    for i in 0..n {
        for j in 0..n - i {
            c[i + j] = c[i + j].add(&a[i].mul(&b[j]));
        }
    }
    c
}

/// [e^j] exp(l e) times z: z l^j / j!.
fn fexp_lin<T: FNum>(l: &T, z: &FC<T>, n: usize) -> FJet<T> {
    let mut out = fzeros(n);
    let mut p = *z;
    for (j, c) in out.iter_mut().enumerate() {
        if j > 0 {
            p = p.scale(l).div_i64(j as i64);
        }
        *c = p;
    }
    out
}

fn fadd_cauchy<T: FNum>(a: &mut FJet<T>, err: f64) {
    for (j, c) in a.iter_mut().enumerate() {
        *c = c.add_error(up_mul(err, p2(-RHO_LOG2 * j as i64)));
    }
}

/// step_integral on fixed-width balls: x = n b, 1/x = binv / n, R = x/2,
/// h/R = 2/n, e^R = ehalf^n given, and sup max(x^RHO, x^-RHO) <=
/// max(x, 1/x) (a looser bound, no square root).
#[allow(clippy::too_many_arguments)]
fn fstep<T: FNum>(s0: &FC<T>, x: &T, xinv: &T, h: &T, n: u64, pref: &FJet<T>, bconst_er: &T, goal: f64, inv: &[T]) -> Option<FJet<T>> {
    let len = pref.len();
    // (all bounds rounded up: up_mul, up_add, next_up)
    let ratio = (2.0 / n as f64).next_up();
    let b = bconst_er.upper_abs();
    let xm = x.upper_abs().max(xinv.upper_abs());
    let prefsup = up_mul(pref[0].upper_abs(), xm);
    let mut tail = up_mul(up_mul(up_mul(b, h.upper_abs()), 2.0), prefsup);
    let base = s0.sub(&FC::real(T::one().add(x)));
    let mut cm1 = fzeros(len);
    let mut c = fzeros(len);
    c[0] = FC::one();
    let mut hp = *h;
    let mut sum = fzeros(len);
    let mut m = 0usize;
    loop {
        if m + 1 >= inv.len() {
            return None;
        }
        // (1/(m+1) from the table: a product, not a division)
        let w = hp.mul(&inv[m + 1]);
        for j in 0..len {
            sum[j] = sum[j].add(&c[j].scale(&w));
        }
        tail = up_mul(tail, ratio);
        if tail <= goal {
            let mut out = fjmul(pref, &sum);
            fadd_cauchy(&mut out, tail);
            return Some(out);
        }
        if m > 4000 {
            return None;
        }
        let al = base.sub(&FC::real(T::from_i64(m as i64)));
        let f = xinv.mul(&inv[m + 1]);
        let mut nx = fzeros(len);
        for j in 0..len {
            let mut v = al.mul(&c[j]).sub(&cm1[j]);
            if j > 0 {
                v = v.add(&c[j - 1]);
            }
            nx[j] = v.scale(&f);
        }
        cm1 = c;
        c = nx;
        hp = hp.mul(h);
        m += 1;
    }
}

/// log n, n^s0 and n^-s0 for n <= m: the primes on BigInt balls, the rest
/// by products.  Kept per thread for the last s0 (the table does not depend
/// on the curve, the splitting point or which half of the sum it serves).
struct Powers<T: FNum> {
    key: (String, String),
    wp: u64,
    lg: Vec<T>,
    pw: Vec<FC<T>>,
    pwi: Vec<FC<T>>,
}

thread_local! {
    static POWERS: std::cell::RefCell<Vec<std::rc::Rc<dyn std::any::Any>>> = const { std::cell::RefCell::new(Vec::new()) };
}

fn powers<T: FNum>(s0: &CBall, m: usize, wp: u64) -> Option<std::rc::Rc<Powers<T>>> {
    let key = (format!("{:?}", s0.re.mid()), format!("{:?}", s0.im.mid()));
    // (one table per width, for the last s0 used with it)
    let found = POWERS.with(|c| c.borrow().iter().find_map(|a| a.clone().downcast::<Powers<T>>().ok()));
    if let Some(p) = found {
        if p.key == key && p.wp >= wp && p.lg.len() > m {
            return Some(p);
        }
    }
    let mut spf = vec![0usize; m + 1];
    for i in 2..=m {
        if spf[i] == 0 {
            let mut j = i;
            while j <= m {
                if spf[j] == 0 {
                    spf[j] = i;
                }
                j += i;
            }
        }
    }
    let real = s0.im.is_exact() && s0.im.mid().0.is_zero();
    let mut lg = vec![T::zero(); m + 1];
    let mut pw = vec![FC::<T>::one(); m + 1];
    let mut pwi = vec![FC::<T>::one(); m + 1];
    for i in 2..=m {
        let p = spf[i];
        if p == i {
            let l = Ball::from_i64(i as i64).log(wp)?;
            if real {
                // (real s: one real exponential and a real reciprocal)
                let z = s0.re.mul(&l, wp).exp(wp)?;
                pwi[i] = FC::real(T::from_ball(&z.recip(wp)?));
                pw[i] = FC::real(T::from_ball(&z));
            } else {
                let z = s0.scale(&l, wp).exp(wp)?;
                pwi[i] = FC::from_cball(&z.recip(wp)?);
                pw[i] = FC::from_cball(&z);
            }
            lg[i] = T::from_ball(&l);
        } else {
            lg[i] = lg[p].add(&lg[i / p]);
            pw[i] = pw[p].mul(&pw[i / p]);
            pwi[i] = pwi[p].mul(&pwi[i / p]);
        }
    }
    let t = std::rc::Rc::new(Powers { key, wp, lg, pw, pwi });
    POWERS.with(|c| {
        let mut v = c.borrow_mut();
        v.retain(|a| !a.is::<Powers<T>>());
        v.push(t.clone() as std::rc::Rc<dyn std::any::Any>);
    });
    Some(t)
}

/// part_sum on fixed-width balls for s = s0 (second false) or s = 2 - s0
/// (second true: n^(2-s0) = n^2 n^-s0 and n^-(2-s0) = n^s0 / n^2).
#[allow(clippy::too_many_arguments)]
fn part_sum_fast<T: FNum>(an: &[i64], m: usize, s0: &CBall, second: bool, la: &Ball, b: &Ball, len: usize, wp: u64) -> Option<Jet> {
    let s = &if second { CBall::real(Ball::from_i64(2)).sub(s0, wp) } else { s0.clone() };
    if m as u64 >= 3_000_000_000 {
        return None;
    }
    let g = gamma_jet(s, len, wp)?;
    let tab = powers::<T>(s0, m, wp)?;
    // for real s every value here is real: the imaginary enclosures (around
    // 0) are dropped, so the products skip them (FBall's exact zeros)
    let real = s0.im.is_exact() && s0.im.mid().0.is_zero();
    let fc = |z: &CBall| if real { FC::real(T::from_ball(&z.re)) } else { FC::from_cball(z) };
    let fre = |z: FC<T>| if real { FC::real(z.re) } else { z };
    let lg = &tab.lg;
    let pw_at = |i: usize| fre(if second { tab.pwi[i].scale(&T::from_i64((i as i64) * (i as i64))) } else { tab.pw[i] });
    let pwi_at = |i: usize| fre(if second { tab.pw[i].div_i64((i as i64) * (i as i64)) } else { tab.pwi[i] });
    let lb = b.log(wp)?;
    let flb = T::from_ball(&lb);
    let fla = T::from_ball(la);
    let bs1 = fc(&s.sub(&one(), wp).scale(&lb, wp).exp(wp)?);
    let as_ = fc(&s.scale(la, wp).exp(wp)?);
    let eb = T::from_ball(&b.neg().exp(wp)?);
    let ehalf = T::from_ball(&b.mul_2exp(-1).exp(wp)?);
    let fb = T::from_ball(b);
    let binv = T::from_ball(&b.recip(wp)?);
    let ln2 = sagebrush_ball::ln2(wp);
    let sre = s.re.sub(&Ball::one(), wp).abs().add(&half(), wp);
    let sim = s.im.abs().add(&half(), wp);
    let bconst = T::from_ball(&ln2.mul(&sre, wp).add(&sim.mul_i64(53, wp).div_i64(100, wp), wp).exp(wp)?);
    let fs = fc(s);
    let goal = p2(-(wp as i64));
    // 1/k for the stepping's terms (enclosed: one division each, once)
    let inv: Vec<T> = (0..=4 * wp as i64 + 64).map(|k| if k == 0 { T::zero() } else { T::one().div_i64(k) }).collect();
    let mut acc = fzeros::<T>(len);
    let mut gam = fzeros::<T>(len);
    let mut emx = T::one();
    let mut er = T::one(); // e^(n b / 2)
    for i in 1..=m {
        sagebrush_interrupt::check();
        let x = fb.mul_i64(i as i64);
        emx = emx.mul(&eb);
        er = er.mul(&ehalf);
        if i <= 4 {
            let xb = Ball::from_i64(i as i64).mul(b, wp);
            gam = inc_gamma_jet(s, &g, &xb, wp)?.iter().map(fc).collect();
        }
        let a = an[i];
        if a != 0 {
            let y = fexp_lin(&fla.sub(&lg[i]), &as_.mul(&pwi_at(i)), len);
            let t = fjmul(&y, &gam);
            let fa = T::from_i64(a);
            for j in 0..len {
                acc[j] = acc[j].add(&t[j].scale(&fa));
            }
        }
        if i >= 4 && i < m {
            let lx = lg[i].add(&flb);
            let p0 = pw_at(i).mul(&bs1).scale(&emx).div_i64(i as i64);
            let pref = fexp_lin(&lx, &p0, len);
            let xinv = binv.div_i64(i as i64);
            let st = fstep(&fs, &x, &xinv, &fb, i as u64, &pref, &bconst.mul(&er), goal, &inv)?;
            for j in 0..len {
                gam[j] = gam[j].sub(&st[j]);
            }
        }
    }
    Some(acc.iter().map(FC::to_cball).collect())
}

/// The two parts of Lambda(s0 + e) = P + eps Q at this t: P from the
/// Gamma(s, n t / A) terms, Q from the Gamma(2 - s, n / (t A)) terms,
/// each with its own tail bound (part_sum: Gamma stepped in x).
pub fn lambda_parts(an: &[i64], n: u64, s0: &CBall, k: usize, t: &Ball, wp: u64) -> Result<Option<(Jet, Jet)>, u64> {
    lambda_parts_m(an, n, s0, k, t, wp, 0)
}

/// The arithmetic for the sums at s0 with this t and target precision wp:
/// 0 two limbs (i128), 1 three limbs, 2 BigInt balls (many times slower), and
/// the working precision there: m terms each add an error of its size, the
/// first series cancel from e^(4b), and Gamma(s) shrinks like
/// e^(-pi |Im s| / 2).  m is the number of terms above 2^-wp: the ones summed
/// besides, for gamma_loss or for the check, are smaller, and so are their
/// rounding errors.
fn arithmetic(n: u64, s0: &CBall, t: f64, wp: u64) -> (u32, u64) {
    let af = (n as f64).sqrt() / (2.0 * std::f64::consts::PI);
    let b4 = 4.0 * t.max(1.0 / t) / af;
    let extra = (b4 * std::f64::consts::LOG2_E) as u64 + gamma_loss(s0);
    let mbits = 64 - terms_needed(n, s0.re.to_f64_approx(), t, wp).leading_zeros() as u64;
    // the fixed-width path: its arithmetic is 120 bits whatever wp is, and
    // needs the target, the terms' rounding and the cancellation
    let arith = wp + mbits + extra + 16;
    if arith <= FBall::MAX_WP {
        (0, arith)
    } else if arith <= FBall3::MAX_WP {
        (1, arith)
    } else {
        (2, wp + 2 * mbits + extra + 32)
    }
}

/// lambda_parts summing at least m_min terms (the check uses as many a_n as
/// the evaluation it certifies).
pub fn lambda_parts_m(an: &[i64], n: u64, s0: &CBall, k: usize, t: &Ball, wp: u64, m_min: u64) -> Result<Option<(Jet, Jet)>, u64> {
    let len = k + 1;
    if !t.is_exact() || !t.is_positive() || !s0.re.is_exact() || !s0.im.is_exact() {
        return Ok(None);
    }
    let tf = t.to_f64_approx();
    let m = terms_at(n, s0, tf, wp).max(m_min);
    if (an.len() as u64) <= m {
        return Err(m);
    }
    let (width, wp) = arithmetic(n, s0, tf, wp);
    Ok((|| {
        let a_ = Ball::from_i64(n as i64).sqrt(wp)?.div(&pi(wp).mul_2exp(1), wp)?;
        let la = a_.log(wp)?;
        let s2 = CBall::real(Ball::from_i64(2)).sub(s0, wp);
        let tinv = t.recip(wp)?;
        let (bp, bq) = (t.div(&a_, wp)?, tinv.div(&a_, wp)?);
        let (mut p, mut q) = if width == 0 {
            (part_sum_fast::<FBall>(an, m as usize, s0, false, &la, &bp, len, wp)?, reflect(&part_sum_fast::<FBall>(an, m as usize, s0, true, &la, &bq, len, wp)?))
        } else if width == 1 {
            (part_sum_fast::<FBall3>(an, m as usize, s0, false, &la, &bp, len, wp)?, reflect(&part_sum_fast::<FBall3>(an, m as usize, s0, true, &la, &bq, len, wp)?))
        } else {
            (part_sum(an, m as usize, s0, &la, &bp, len, wp)?, reflect(&part_sum(an, m as usize, &s2, &la, &bq, len, wp)?))
        };
        add_cauchy(&mut p, tail_bound(&s0.re, t, &a_, m, 64)?);
        add_cauchy(&mut q, tail_bound(&s2.re, &tinv, &a_, m, 64)?);
        Some((p, q))
    })())
}

/// L(E, s0 + e) as a jet: Lambda A^(-s) / Gamma(s).
pub fn l_jet(an: &[i64], n: u64, eps: i32, s0: &CBall, k: usize, t: &Ball, wp: u64) -> Result<Option<Jet>, u64> {
    let lam = match lambda_jet(an, n, eps, s0, k, t, wp)? {
        Some(l) => l,
        None => return Ok(None),
    };
    Ok((|| {
        let len = k + 1;
        let a_ = Ball::from_i64(n as i64).sqrt(wp)?.div(&pi(wp).mul_2exp(1), wp)?;
        let la = a_.log(wp)?;
        let ainv = jscale(&exp_lin(&la.neg(), len, wp), &s0.scale(&la.neg(), wp).exp(wp)?, wp);
        let g = gamma_jet(s0, len, wp)?;
        Some(jmul(&jmul(&lam, &ainv, wp), &g.rgamma, wp))
    })())
}

/// Why an evaluation stopped.
#[derive(Clone, Debug, PartialEq)]
pub enum LfunError {
    /// a_n up to this M are needed.
    NeedTerms(u64),
    /// Lambda at the two splitting points does not agree for the given
    /// root number (or for either, when none is given): wrong conductor,
    /// coefficients or root number.
    CheckFailed,
    /// Neither root number could be excluded at this s (give it).
    RootNumberUndecided,
    /// The enclosures did not reach the precision asked for.
    Imprecise,
    /// An input the method does not take (s inexact, a ball operation
    /// undecided).
    Unsupported,
}

/// L^(j)(E, s0) for j = 0..=k, enclosed, the root number used, and the
/// working precision that reached the target.
#[derive(Clone, Debug)]
pub struct LValues {
    pub eps: i32,
    pub derivs: Vec<CBall>,
    pub wp: u64,
    /// An upper bound for |Lambda_t1(s0) - Lambda_t2(s0)| when Dokchitser's
    /// check ran in this call (0 in exact arithmetic); 0 when it was skipped
    /// (check false) or reused for data that already passed it.
    pub check: Mag,
}

fn agree(a: &Jet, b: &Jet) -> bool {
    a.iter().zip(b).all(|(x, y)| x.overlaps(y))
}

fn tight(v: &[CBall], prec: u64) -> bool {
    v.iter().all(|z| {
        let scale = z.upper_abs().max(Mag::pow2(0));
        let rad = z.re.rad().add(z.im.rad());
        rad <= scale.mul_2exp(-(prec as i64))
    })
}

/// The point at which Dokchitser's check runs: 3/4 + i/4, in the critical
/// strip's neighbourhood (Lambda moderate, no pole of Gamma(s) or
/// Gamma(2 - s), complex so that real-valued data errors cannot cancel).
fn s_check() -> CBall {
    CBall::new(Ball::exact(BigInt::from(3), -2), Ball::exact(BigInt::from(1), -2))
}

thread_local! {
    /// Data that passed Dokchitser's check in this thread: (conductor, M,
    /// fingerprint of a_1..a_M, root number, working precision), the last 64.
    static VERIFIED: std::cell::RefCell<Vec<(u64, usize, u64, i32, u64)>> = const { std::cell::RefCell::new(Vec::new()) };
}

/// A 64-bit fingerprint of (n, a_1..a_m) (SipHash: only to recognize the
/// same data again; the check's guarantee rests on the data it ran on).
fn fingerprint(an: &[i64], n: u64, m: usize) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    n.hash(&mut h);
    an[1..=m].hash(&mut h);
    h.finish()
}

/// L^(j)(E, s0), j <= k, to about prec bits (relative to max(1, |value|)),
/// with Dokchitser's check: Lambda is computed with the splitting points
/// t = 1 and t = 9/8, and the two must agree for the root number used.
/// eps None: the root number is the one of +1 and -1 that passes the check
/// (RootNumberUndecided if both keep passing).  The working precision
/// rises until the target is met (three rungs).
///
/// l_values_checked's Check::Skip (with eps given): only t = 1 is
/// evaluated, the caller vouching for the data; Check::Always repeats the
/// check even for data that passed it.
pub fn l_values(an: &[i64], n: u64, eps: Option<i32>, s0: &CBall, k: usize, prec: u64) -> Result<LValues, LfunError> {
    l_values_checked(an, n, eps, s0, k, prec, Check::Once)
}

/// When Dokchitser's check runs.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Check {
    /// Not at all (with the root number given): the caller vouches for the data.
    Skip,
    /// Once per data in this thread (the default).
    Once,
    /// On every evaluation.
    Always,
}

pub fn l_values_checked(an: &[i64], n: u64, eps: Option<i32>, s0: &CBall, k: usize, prec: u64, check: Check) -> Result<LValues, LfunError> {
    let always = check == Check::Always;
    let check = check != Check::Skip || eps.is_none();
    let prec = prec.clamp(16, 4096);
    let t1 = Ball::one();
    let t2 = Ball::exact(BigInt::from(9), -3);
    // (the k-th coefficient loses about 3k bits: k! and Cauchy's 2^k)
    let mut wp = prec + 16 + 3 * k as u64;
    for _rung in 0..3 {
        let (p1, q1) = lambda_parts(an, n, s0, k, &t1, wp).map_err(LfunError::NeedTerms)?.ok_or(LfunError::Unsupported)?;
        let lam = |p: &Jet, q: &Jet, e: i32| if e == 1 { jadd(p, q, wp) } else { jsub(p, q, wp) };
        // Dokchitser's check.  It checks the data (conductor, root number and
        // the a_n), which do not depend on s or k, so it runs at a fixed point
        // S_CHECK near the critical strip, where Lambda is of moderate size and
        // the two splitting points' balls are tight (at a large real s they
        // are wide enough to overlap for wrong data), with t = 1 and t = 9/8,
        // on e^0, at this working precision, and with at least the a_n this
        // evaluation uses.  A passed check is recorded only when the whole
        // evaluation succeeds; a later evaluation needing no more a_n and no
        // more precision, with the same a_n, reuses it.
        let m1 = (terms_at(n, s0, 1.0, wp).max(terms_at(n, s0, 1.125, wp)) as usize).min(an.len() - 1);
        let known = VERIFIED.with(|v| v.borrow().iter().find(|x| x.0 == n && x.1 >= m1 && x.4 >= wp && an.len() > x.1 && fingerprint(an, n, x.1) == x.2).map(|x| x.3));
        let check = check && (always || !(known.is_some() && (eps.is_none() || eps == known)));
        let eps = eps.or(known);
        let sc = s_check();
        let (cp1, cq1, cp2, cq2, mc) = if check {
            let mc = (m1 as u64).max(terms_needed(n, sc.re.to_f64_approx(), 1.125, wp));
            let (cp1, cq1) = lambda_parts_m(an, n, &sc, 0, &t1, wp, mc).map_err(LfunError::NeedTerms)?.ok_or(LfunError::Unsupported)?;
            let (cp2, cq2) = lambda_parts_m(an, n, &sc, 0, &t2, wp, mc).map_err(LfunError::NeedTerms)?.ok_or(LfunError::Unsupported)?;
            (cp1, cq1, cp2, cq2, mc as usize)
        } else {
            (zeros(1), zeros(1), zeros(1), zeros(1), 0)
        };
        // (no check: the root number given or reused, nothing to compare)
        let ok = |e: i32| !check || lam(&cp1, &cq1, e)[0].overlaps(&lam(&cp2, &cq2, e)[0]);
        let e = match eps {
            Some(e) if e == 1 || e == -1 => {
                if !ok(e) {
                    return Err(LfunError::CheckFailed);
                }
                e
            }
            Some(_) => return Err(LfunError::Unsupported),
            None => match (ok(1), ok(-1)) {
                (true, false) => 1,
                (false, true) => -1,
                (false, false) => return Err(LfunError::CheckFailed),
                (true, true) => {
                    wp *= 2;
                    continue;
                }
            },
        };
        let gap = if check { lam(&cp1, &cq1, e)[0].sub(&lam(&cp2, &cq2, e)[0], wp).upper_abs() } else { Mag::ZERO };
        let lam = lam(&p1, &q1, e);
        let len = k + 1;
        // The closing factor A^(-s) / Gamma(s) is made once, so it gets more bits
        // than the sums: at the sums' precision 1/Gamma(s) alone lost about 20
        // bits (its shift and exponential, and gamma_loss), more than the 16 to
        // spare, and the sums were done again at twice the precision.
        let cp = wp + 64 + gamma_loss(s0);
        let a_ = Ball::from_i64(n as i64).sqrt(cp).and_then(|r| r.div(&pi(cp).mul_2exp(1), cp)).ok_or(LfunError::Unsupported)?;
        let la = a_.log(cp).ok_or(LfunError::Unsupported)?;
        let ainv = jscale(&exp_lin(&la.neg(), len, cp), &s0.scale(&la.neg(), cp).exp(cp).ok_or(LfunError::Unsupported)?, cp);
        let g = gamma_jet(s0, len, cp).ok_or(LfunError::Unsupported)?;
        let l = jmul(&jmul(&lam, &ainv, cp), &g.rgamma, cp);
        // L^(j) = j! [e^j] L
        let mut f = Ball::one();
        let derivs: Vec<CBall> = l
            .iter()
            .enumerate()
            .map(|(j, c)| {
                if j > 0 {
                    f = f.mul_i64(j as i64, wp);
                }
                c.scale(&f, wp)
            })
            .collect();
        if tight(&derivs, prec) {
            if check {
                // (recorded only now: the evaluation and its check both succeeded)
                let mc = mc.min(an.len() - 1);
                VERIFIED.with(|v| {
                    let mut v = v.borrow_mut();
                    if v.len() >= 64 {
                        v.remove(0);
                    }
                    v.push((n, mc, fingerprint(an, n, mc), e, wp));
                });
            }
            return Ok(LValues { eps: e, derivs, wp, check: gap });
        }
        wp *= 2;
    }
    Err(if eps.is_none() { LfunError::RootNumberUndecided } else { LfunError::Imprecise })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cb(re: f64, im: f64) -> CBall {
        CBall::new(Ball::from_f64_exact(re).unwrap(), Ball::from_f64_exact(im).unwrap())
    }

    fn approx(z: &CBall) -> (f64, f64) {
        (z.re.to_f64_approx(), z.im.to_f64_approx())
    }

    #[test]
    fn gamma_values_and_recurrence() {
        let wp = 128;
        // Gamma(1/2) = sqrt(pi); Gamma(5) = 24; Gamma(1 + e) = 1 - gamma e + ...
        let g = gamma_jet(&cb(0.5, 0.0), 3, wp).unwrap();
        assert!((g.gamma[0].re.to_f64_approx() - std::f64::consts::PI.sqrt()).abs() < 1e-15);
        assert!(g.gamma[0].re.rad_f64_approx() < 1e-30, "{}", g.gamma[0]);
        let g = gamma_jet(&cb(5.0, 0.0), 2, wp).unwrap();
        assert!((g.gamma[0].re.to_f64_approx() - 24.0).abs() < 1e-13);
        let g = gamma_jet(&cb(1.0, 0.0), 2, wp).unwrap();
        assert!((g.gamma[1].re.to_f64_approx() + std::f64::consts::EULER_GAMMA).abs() < 1e-15);
        // Gamma(s + 1) = s Gamma(s) at a complex s, as jets
        let s = cb(0.3, 7.0);
        let a = gamma_jet(&s, 4, wp).unwrap();
        let b = gamma_jet(&s.add(&one(), wp), 4, wp).unwrap();
        let sa = jmul(&linear(&s, 4), &a.gamma, wp);
        for j in 0..4 {
            assert!(sa[j].overlaps(&b.gamma[j]), "{} {} {}", j, sa[j], b.gamma[j]);
            assert!(sa[j].re.rad_f64_approx() < 1e-25);
        }
        // Gamma * rGamma = 1
        let p = jmul(&a.gamma, &a.rgamma, wp);
        assert!(p[0].overlaps(&one()) && p[1].overlaps(&CBall::zero()) && p[3].overlaps(&CBall::zero()));
    }

    #[test]
    fn gamma_at_poles_is_the_regular_part() {
        let wp = 128;
        // Gamma(e) = 1/e - gamma + ...: regular part at 0 starts at -gamma
        let g = gamma_jet(&cb(0.0, 0.0), 2, wp).unwrap();
        assert_eq!(g.pole, Some(0));
        assert!((g.gamma[0].re.to_f64_approx() + std::f64::consts::EULER_GAMMA).abs() < 1e-15);
        // 1/Gamma(e) = e + gamma e^2 + ...
        assert!(g.rgamma[0].overlaps(&CBall::zero()));
        assert!((g.rgamma[1].re.to_f64_approx() - 1.0).abs() < 1e-15);
        // Gamma(-1 + e) = -1/e + (gamma - 1) + ...
        let g = gamma_jet(&cb(-1.0, 0.0), 2, wp).unwrap();
        assert_eq!(g.pole, Some(1));
        assert!((g.gamma[0].re.to_f64_approx() - (std::f64::consts::EULER_GAMMA - 1.0)).abs() < 1e-15);
    }

    #[test]
    fn incomplete_gamma_recurrence_and_e1() {
        let wp = 160;
        // Gamma(0, x) = E_1(x)
        let x = Ball::from_i64(3).div_i64(2, wp);
        let g0 = gamma_jet(&cb(0.0, 0.0), 3, wp).unwrap();
        let v = inc_gamma_jet(&cb(0.0, 0.0), &g0, &x, wp).unwrap();
        let e1 = sagebrush_ball::e1(&x, wp).unwrap();
        assert!(v[0].overlaps(&CBall::real(e1.clone())), "{} {}", v[0], e1);
        assert!(v[0].re.rad_f64_approx() < 1e-30);
        // Gamma(s + 1, x) = s Gamma(s, x) + x^s e^-x, as jets, at a complex s
        for &(re, im, xv) in &[(0.4, 3.0, 0.7), (1.0, 0.0, 5.0), (-0.5, 14.0, 20.0), (2.0, 0.0, 0.05)] {
            let s = cb(re, im);
            let x = Ball::from_f64_exact(xv).unwrap();
            let s1 = s.add(&one(), wp);
            let a = inc_gamma_jet(&s, &gamma_jet(&s, 4, wp).unwrap(), &x, wp).unwrap();
            let b = inc_gamma_jet(&s1, &gamma_jet(&s1, 4, wp).unwrap(), &x, wp).unwrap();
            let lx = x.log(wp).unwrap();
            let xs = jscale(&exp_lin(&lx, 4, wp), &s.scale(&lx, wp).exp(wp).unwrap(), wp);
            let rhs = jadd(&jmul(&linear(&s, 4), &a, wp), &jscale_real(&xs, &x.neg().exp(wp).unwrap(), wp), wp);
            for j in 0..4 {
                assert!(rhs[j].overlaps(&b[j]), "s {} {} x {} j {}: {} {}", re, im, xv, j, rhs[j], b[j]);
                assert!(b[j].re.rad_f64_approx() < 1e-20, "{}", b[j]);
            }
        }
    }

    fn anlist(a: [i64; 5], n: usize, bad: &[(usize, i64)]) -> Vec<i64> {
        let e = crate::EllipticCurve::new(a).unwrap();
        let mut an = vec![0i64; n + 1];
        an[1] = 1;
        let mut ap = std::collections::HashMap::new();
        for (p, v) in crate::aplist(&e, n as u64) {
            ap.insert(p as usize, v);
        }
        for (&p, v) in &ap {
            let (good, a_p) = match v {
                Some(x) => (true, *x),
                None => (false, bad.iter().find(|b| b.0 == p).expect("bad prime listed").1),
            };
            let (mut pk, mut prev, mut cur) = (p, 1i64, a_p);
            while pk <= n {
                an[pk] = cur;
                let next = if good { a_p * cur - p as i64 * prev } else { a_p * cur };
                prev = cur;
                cur = next;
                pk *= p;
            }
        }
        for k in 2..=n {
            let mut m = k;
            let mut p = 2;
            while p * p <= m && m % p != 0 {
                p += 1;
            }
            if p * p > m {
                continue;
            }
            let mut pk = 1;
            while m % p == 0 {
                m /= p;
                pk *= p;
            }
            if m > 1 {
                an[k] = an[pk] * an[m];
            }
        }
        an
    }

    #[test]
    fn l_values_agree_with_lcert_and_do_not_depend_on_t() {
        let wp = 128;
        // 11a1 (w = 1, a_11 = 1), 37a1 (w = -1, a_37 = -1)
        let c11 = anlist([0, -1, 1, -10, -20], 400, &[(11, 1)]);
        let c37 = anlist([0, 0, 1, -1, 0], 800, &[(37, -1)]);
        let one_ = cb(1.0, 0.0);
        let t1 = Ball::one();
        let t2 = Ball::exact(BigInt::from(9), -3);
        let l11 = l_jet(&c11, 11, 1, &one_, 2, &t1, wp).unwrap().unwrap();
        assert!((l11[0].re.to_f64_approx() - 0.253_841_860_855_910_7).abs() < 1e-15, "{}", l11[0]);
        assert!(l11[0].re.rad_f64_approx() < 1e-25, "{}", l11[0]);
        let l37 = l_jet(&c37, 37, -1, &one_, 2, &t1, wp).unwrap().unwrap();
        assert!(l37[0].overlaps(&CBall::zero()));
        assert!((l37[1].re.to_f64_approx() - 0.305_999_773_834_052_3).abs() < 1e-15, "{}", l37[1]);
        // the two-t check at a complex point, and the wrong root number fails it
        let s = cb(0.75, 6.0);
        let a = lambda_jet(&c37, 37, -1, &s, 2, &t1, wp).unwrap().unwrap();
        let b = lambda_jet(&c37, 37, -1, &s, 2, &t2, wp).unwrap().unwrap();
        for j in 0..3 {
            assert!(a[j].overlaps(&b[j]), "{}: {} {}", j, a[j], b[j]);
            assert!(a[j].re.rad_f64_approx() < 1e-30 && b[j].re.rad_f64_approx() < 1e-30, "{}: {} {}", j, a[j], b[j]);
        }
        let a = lambda_jet(&c37, 37, 1, &s, 0, &t1, wp).unwrap().unwrap();
        let b = lambda_jet(&c37, 37, 1, &s, 0, &t2, wp).unwrap().unwrap();
        assert!(!a[0].overlaps(&b[0]), "a wrong root number must fail the check: {} {}", a[0], b[0]);
        eprintln!("L(37a1, 0.75 + 6i) Lambda {:?}", approx(&a[0]));
    }

    #[test]
    fn derivatives_at_1_for_ranks_2_and_3() {
        // 389a1 (rank 2, w = 1, a_389 = 1): L''(E,1) = 1.51863300057685
        let c389 = anlist([0, 1, 1, -2, 0], 3000, &[(389, 1)]);
        let v = l_values(&c389, 389, None, &cb(1.0, 0.0), 3, 64).unwrap();
        assert_eq!(v.eps, 1);
        assert!(v.derivs[0].overlaps(&CBall::zero()) && v.derivs[1].overlaps(&CBall::zero()));
        eprintln!("389a1 L''(1) = {} (wp {})", v.derivs[2], v.wp);
        assert!((v.derivs[2].re.to_f64_approx() - 1.518_633_000_576_85).abs() < 1e-12, "{}", v.derivs[2]);
        // 5077a1 (rank 3, w = -1, a_5077 = -1): L(1) = L'(1) = L''(1) = 0
        // contain 0, L^(3)(1) does not
        let c5077 = anlist([0, 0, 1, -7, 6], 12000, &[(5077, -1)]);
        let v = l_values(&c5077, 5077, None, &cb(1.0, 0.0), 3, 64).unwrap();
        assert_eq!(v.eps, -1);
        assert!(v.derivs[1].overlaps(&CBall::zero()));
        assert!(v.derivs[3].re.is_nonzero());
        eprintln!("5077a1 L'''(1) = {} (wp {})", v.derivs[3], v.wp);
        // a wrong conductor fails the check
        assert!(matches!(l_values(&c389, 388, None, &cb(1.0, 0.0), 0, 64), Err(LfunError::CheckFailed)));
    }

    #[test]
    fn stepping_agrees_with_the_direct_series() {
        let wp = 96;
        let c37 = anlist([0, 0, 1, -1, 0], 800, &[(37, -1)]);
        let c389 = anlist([0, 1, 1, -2, 0], 3000, &[(389, 1)]);
        for (an, n) in [(&c37, 37u64), (&c389, 389)] {
            for s in [cb(1.0, 0.0), cb(2.0, 0.0), cb(0.25, 9.0), cb(-1.0, 0.0)] {
                let t = Ball::exact(BigInt::from(9), -3);
                let (p, q) = lambda_parts(an, n, &s, 3, &t, wp).unwrap().unwrap();
                let (pd, qd) = lambda_parts_direct(an, n, &s, 3, &t, wp).unwrap().unwrap();
                for j in 0..4 {
                    assert!(p[j].overlaps(&pd[j]) && q[j].overlaps(&qd[j]), "N {} s {} j {}: {} {} / {} {}", n, s, j, p[j], pd[j], q[j], qd[j]);
                    assert!(p[j].re.rad_f64_approx() < 1e-25 && q[j].re.rad_f64_approx() < 1e-25, "{} {}", p[j], q[j]);
                }
            }
        }
    }

    #[test]
    fn fixed_width_path_agrees_with_the_bigint_path() {
        let c389 = anlist([0, 1, 1, -2, 0], 3000, &[(389, 1)]);
        let la = Ball::from_i64(389).sqrt(100).unwrap().div(&pi(100).mul_2exp(1), 100).unwrap().log(100).unwrap();
        for s in [cb(1.0, 0.0), cb(0.0, 0.0), cb(0.5, 7.0)] {
            let b = Ball::exact(BigInt::from(9), -3).div(&Ball::from_i64(389).sqrt(100).unwrap().div(&pi(100).mul_2exp(1), 100).unwrap(), 100).unwrap();
            let m = 600;
            let f = part_sum_fast::<FBall>(&c389, m, &s, false, &la, &b, 3, 100).unwrap();
            let g = part_sum(&c389, m, &s, &la, &b, 3, 100).unwrap();
            for j in 0..3 {
                assert!(f[j].overlaps(&g[j]), "s {} j {}: {} {}", s, j, f[j], g[j]);
                assert!(f[j].re.rad_f64_approx() < 1e-20, "{}", f[j]);
            }
            let s2 = CBall::real(Ball::from_i64(2)).sub(&s, 100);
            let f = part_sum_fast::<FBall>(&c389, m, &s, true, &la, &b, 3, 100).unwrap();
            let a200 = Ball::from_i64(389).sqrt(200).unwrap().div(&pi(200).mul_2exp(1), 200).unwrap();
            let (la3, b3) = (a200.log(200).unwrap(), Ball::exact(BigInt::from(9), -3).div(&a200, 200).unwrap());
            let f3 = part_sum_fast::<FBall3>(&c389, m, &s, true, &la3, &b3, 3, 160).unwrap();
            for j in 0..3 {
                assert!(f3[j].overlaps(&f[j]), "three limbs, 2-s, s {} j {}: {} {}", s, j, f3[j], f[j]);
                assert!(f3[j].re.rad_f64_approx() < 1e-40, "{}", f3[j]);
            }
            let g = part_sum(&c389, m, &s2, &la, &b, 3, 100).unwrap();
            for j in 0..3 {
                assert!(f[j].overlaps(&g[j]), "2-s, s {} j {}: {} {}", s, j, f[j], g[j]);
            }
        }
    }

    #[test]
    fn the_check_rejects_wrong_data_and_is_reused_for_the_same_data() {
        let c389 = anlist([0, 1, 1, -2, 0], 3000, &[(389, 1)]);
        let s = cb(0.75, 3.0);
        // right data passes, at 53 and at 128 bits; the second evaluation at
        // the same precision reuses the check (its gap is reported as 0)
        let first = l_values_checked(&c389, 389, Some(1), &s, 1, 53, Check::Once).unwrap();
        assert!(!first.check.is_zero());
        // (a smaller |Re s| needs no more a_n than the first check used)
        let again = l_values_checked(&c389, 389, None, &cb(0.5, 1.0), 1, 53, Check::Once).unwrap();
        assert_eq!(again.eps, 1);
        assert!(again.check.is_zero());
        let forced = l_values_checked(&c389, 389, None, &cb(0.5, 1.0), 1, 53, Check::Always).unwrap();
        // a higher precision runs it again, even where M would be the same
        let higher = l_values_checked(&c389, 389, None, &cb(0.5, 1.0), 1, 60, Check::Once).unwrap();
        assert!(!higher.check.is_zero());
        // the a_n changed after the check (the same slice, mutated): checked again, and caught
        let mut mutated = c389.clone();
        assert!(l_values_checked(&mutated, 389, Some(1), &cb(0.5, 1.0), 0, 53, Check::Once).is_ok());
        mutated[7] -= 2;
        assert_eq!(l_values_checked(&mutated, 389, Some(1), &cb(0.5, 1.0), 0, 53, Check::Once).err(), Some(LfunError::CheckFailed));
        // a_n multiplied by (-1)^(number of prime factors 3 mod 4), a twist-like
        // change: the same conductor given, different data, checked anew
        let mut tw = c389.clone();
        for (i, a) in tw.iter_mut().enumerate().skip(1) {
            let mut m = i;
            let mut sgn = 1i64;
            let mut p = 2usize;
            while m > 1 {
                while m % p == 0 {
                    m /= p;
                    if p % 4 == 3 {
                        sgn = -sgn;
                    }
                }
                p += 1;
            }
            *a *= sgn;
        }
        // (not an L-function of conductor 389: the check must fail, not be reused)
        assert_eq!(l_values_checked(&tw, 389, None, &cb(0.5, 1.0), 0, 53, Check::Once).err(), Some(LfunError::CheckFailed));
        // a larger |Re s| needs more a_n: the check runs again
        let more = l_values_checked(&c389, 389, None, &cb(2.0, 1.0), 1, 53, Check::Once).unwrap();
        assert!(!more.check.is_zero());
        assert!(!forced.check.is_zero());
        assert!(l_values_checked(&c389, 389, Some(1), &s, 1, 128, Check::Once).is_ok());
        // a wrong root number, a wrong conductor, and a wrong coefficient fail it
        assert_eq!(l_values_checked(&c389, 389, Some(-1), &s, 1, 128, Check::Once).err(), Some(LfunError::CheckFailed));
        assert_eq!(l_values_checked(&c389, 391, Some(1), &s, 0, 128, Check::Once).err(), Some(LfunError::CheckFailed));
        let mut bad = c389.clone();
        bad[2] += 1;
        assert!(matches!(l_values_checked(&bad, 389, None, &s, 0, 128, Check::Once), Err(LfunError::CheckFailed)));
        // unchecked, a wrong root number is not noticed (the caller's promise)
        assert!(l_values_checked(&c389, 389, Some(-1), &s, 0, 53, Check::Skip).is_ok());
    }

    #[test]
    fn the_tail_bound_covers_the_actual_tail() {
        // part_sum to M1 and to M2 >> M1 differ by the terms M1 < n <= M2:
        // tail_bound(M1) must be at least that (a bound returning about 0
        // fails here, while every overlap test would still pass)
        let wp = 128;
        let c389 = anlist([0, 1, 1, -2, 0], 3000, &[(389, 1)]);
        let a_ = Ball::from_i64(389).sqrt(wp).unwrap().div(&pi(wp).mul_2exp(1), wp).unwrap();
        let la = a_.log(wp).unwrap();
        for s in [cb(1.0, 0.0), cb(0.5, 3.0), cb(2.0, 0.0)] {
            for t in [Ball::one(), Ball::exact(BigInt::from(9), -3)] {
                let b = t.div(&a_, wp).unwrap();
                let (m1, m2) = (20usize, 1500usize);
                let short = part_sum(&c389, m1, &s, &la, &b, 1, wp).unwrap();
                let long = part_sum(&c389, m2, &s, &la, &b, 1, wp).unwrap();
                let diff = long[0].sub(&short[0], wp);
                let tail = tail_bound(&s.re, &t, &a_, m1 as u64, 64).expect("the bound's conditions hold at M1");
                let d = diff.upper_abs();
                assert!(d > Mag::pow2(-60), "the test needs a visible tail: {}", diff);
                assert!(tail >= d, "s {} t {}: tail bound {:?} below the actual tail {}", s, t, tail, diff);
            }
        }
    }

    /// The first working precision is enough (twice as much took up to 27 times
    /// as long: at 120 bits the sums leave the fixed-width arithmetic).
    #[test]
    fn the_first_precision_reaches_the_target() {
        let an = anlist([0, 1, 1, -2, 0], 4000, &[(389, 1)]);
        for prec in [53u64, 120] {
            for re in [0.5, 1.0, 2.25] {
                for i in 0..=12 {
                    let y = 2.0 * i as f64 + 0.125 * (i % 3) as f64;
                    let r = l_values(&an, 389, Some(1), &cb(re, y), 0, prec).unwrap();
                    assert_eq!(r.wp, prec + 16, "s = {re} + {y}i at {prec} bits");
                }
            }
        }
    }

    /// The terms added for gamma_loss don't push the sums into the slow BigInt
    /// arithmetic: here 527 are summed, 508 of them above 2^-wp (9 bits).
    #[test]
    fn the_added_terms_do_not_change_the_arithmetic() {
        let (n, s, wp) = (735, cb(0.5, 6.25), 136);
        assert_eq!((terms_needed(n, 0.5, 1.0, wp), terms_at(n, &s, 1.0, wp)), (508, 527));
        assert_eq!(arithmetic(n, &s, 1.0, wp), (1, FBall3::MAX_WP));
    }

    /// At an absurd height the number of terms asked for is huge, not wrapped.
    #[test]
    fn the_terms_at_a_huge_height_do_not_wrap() {
        for e in [40, 62, 63, 80] {
            let s = CBall::new(Ball::one(), Ball::exact(BigInt::one(), e));
            for prec in [53, 4096] {
                match l_values(&[0, 1], 11, None, &s, 0, prec) {
                    Err(LfunError::NeedTerms(m)) => assert!(m > 1 << 39, "2^{e}: {m}"),
                    r => panic!("2^{e}: {r:?}"),
                }
            }
        }
    }

    #[test]
    fn a_check_is_not_reused_at_a_higher_precision_with_the_same_m() {
        // two adjacent precisions whose evaluations use the same a_n: the
        // check at the lower one does not cover the higher one
        let c11 = anlist([0, -1, 1, -10, -20], 3000, &[(11, 1)]);
        let s = cb(0.5, 2.0);
        let m_at = |prec: u64| {
            let wp = prec + 16;
            terms_needed(11, 0.5, 1.0, wp).max(terms_needed(11, 0.5, 1.125, wp))
        };
        let p = (40..200).find(|&p| m_at(p) == m_at(p + 1)).expect("two precisions with the same M");
        let first = l_values_checked(&c11, 11, None, &s, 0, p, Check::Once).unwrap();
        assert!(!first.check.is_zero());
        let same = l_values_checked(&c11, 11, None, &s, 0, p, Check::Once).unwrap();
        assert!(same.check.is_zero(), "reused at the same precision");
        let higher = l_values_checked(&c11, 11, None, &s, 0, p + 1, Check::Once).unwrap();
        assert!(!higher.check.is_zero(), "the check ran at {} bits and must not cover {}", p, p + 1);
    }

    #[test]
    fn review_holds_exact_inputs_and_records_only_on_success() {
        // 11a1 with 100 a_n at s = log 5 (the double): PARI's value
        // 0.4391227695675991484 lies in the ball, at 53 and 128 bits
        let c11 = anlist([0, -1, 1, -10, -20], 1000, &[(11, 1)]);
        let log5 = CBall::new(Ball::from_f64_exact(5f64.ln()).unwrap(), Ball::zero());
        let short: Vec<i64> = c11[..=100].to_vec();
        for prec in [53, 128] {
            match l_values_checked(&short, 11, None, &log5, 0, prec, Check::Always) {
                Ok(v) => {
                    // (PARI's 19 digits, as an exact rational, give or take their last unit)
                    let ten19: BigInt = "10000000000000000000".parse().unwrap();
                    let want = Ball::from_rational(&"4391227695675991484".parse().unwrap(), &ten19, 200).add_error(sagebrush_ball::Mag::pow2(-63));
                    assert!(v.derivs[0].re.overlaps(&want), "prec {}: {}", prec, v.derivs[0]);
                }
                Err(LfunError::NeedTerms(_)) => {}
                Err(e) => panic!("prec {}: {:?}", prec, e),
            }
        }
        // s = -0.9999999999999999 exactly (not -1): L is about -1.2976e-17,
        // not 0 (Sage: -1.29760166407439260445e-17)
        let s = CBall::new(Ball::from_f64_exact(-0.999_999_999_999_999_9).unwrap(), Ball::zero());
        assert!(s.re.to_f64_approx() != -1.0);
        let v = l_values_checked(&c11, 11, None, &s, 0, 128, Check::Always).unwrap();
        // (Sage's 21 digits as an exact rational, give or take their last unit)
        let want = Ball::from_rational(&"-129760166407439260445".parse().unwrap(), &"10000000000000000000000000000000000000".parse().unwrap(), 200).add_error(sagebrush_ball::Mag::pow2(-122));
        assert!(v.derivs[0].re.overlaps(&want) && !v.derivs[0].re.contains_zero(), "{}", v.derivs[0]);
        // a failed check leaves nothing: a wrong root number at s = 20, then
        // the valid L(11a1, 1) = 0.25384186085591068434 with root number +1
        let s20 = cb(20.0, 0.0);
        assert!(l_values_checked(&c11, 11, Some(-1), &s20, 0, 53, Check::Once).is_err());
        let v = l_values_checked(&c11, 11, None, &cb(1.0, 0.0), 0, 53, Check::Once).unwrap();
        assert_eq!(v.eps, 1);
        assert!((v.derivs[0].re.to_f64_approx() - 0.253_841_860_855_910_7).abs() < 1e-15, "{}", v.derivs[0]);
        // the check certifies the data even where s is large: at s = 40 a
        // wrong a_2, a wrong root number and conductor 12 all fail it
        let mut bad = c11.clone();
        bad[2] += 1;
        let s40 = cb(40.0, 0.0);
        assert_eq!(l_values_checked(&bad, 11, Some(1), &s40, 0, 53, Check::Always).err(), Some(LfunError::CheckFailed));
        assert_eq!(l_values_checked(&c11, 11, Some(-1), &s40, 0, 53, Check::Always).err(), Some(LfunError::CheckFailed));
        assert_eq!(l_values_checked(&c11, 12, Some(1), &s40, 0, 53, Check::Always).err(), Some(LfunError::CheckFailed));
        assert!(l_values_checked(&c11, 11, Some(1), &s40, 0, 53, Check::Always).is_ok());
    }
}
