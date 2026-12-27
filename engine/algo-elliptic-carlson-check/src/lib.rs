//! Checks claimed values of RF, RC, RJ, RD, RG and of Legendre's F, E, Pi. The method is not the pack's:
//! no duplication, no series, no Carlson form of Legendre's integrals.
//!
//! **Carlson's integrals: the trapezoidal rule with a proved bound.** With t = e^z the integral is
//! int w(z) dz, w = t g(t), over the real line, or over the line Im z = phi if no singularity lies between.
//! Give each argument x its angle alpha(x) (a pole -q on the path, for a principal value, has alpha = +pi
//! or -pi). For t = r e^(i b), |b - alpha| < pi: r + |x| >= |t + x| >= (r + |x|) cos((b - alpha)/2). So w is
//! analytic in the strip |Im z - phi| < pi - spread/2, phi the middle of the angles, and on a line at
//! distance <= a from phi, |w| <= C w0, with C = cos((a + spread/2)/2)^-deg and w0 the integrand of the
//! moduli. L. N. Trefethen and J. A. C. Weideman, SIAM Review 56 (2014) 385-458, Theorem 5.1: the
//! trapezoidal sum with step h differs from the integral by at most 2 C W/(e^(2 pi a/h) - 1), W = int w0.
//! w0 <= |w| on the line used, so W is bounded by the sum of moduli. The sum is cut where t is below a
//! quarter of the least or above 4 times the largest modulus: there w0 r^(+-1/2) varies by less than
//! (5/4)^2.5 < 1.75, and the rest is a geometric series. A principal value is the mean of alpha = +pi
//! and -pi. Arithmetic: the engine's `sagebrush-mp`, which the pack does not use, with 40 guard bits; each term
//! has fewer than 40 operations, and its error is counted as 2^(20 - precision) times the moduli's sum.
//!
//! **Legendre's integrals: tanh-sinh quadrature** in theta over quarter periods, the step halved until two
//! results agree to 2^-100; not proved. No principal values.

use sagebrush_mp::elefun::{mpc_sqrt, mpf_cos_sin, mpf_exp};
use sagebrush_mp::exp::Exp;
use sagebrush_mp::mpc::{mpc_add, mpc_div, mpc_mul, mpf_shift, Mpc};
use sagebrush_mp::mpf::{fone, from_man_exp, fzero, mpf_add, mpf_div, mpf_mul, mpf_neg, mpf_sign, mpf_sqrt, Mpf, Rnd};
use sagebrush_mp::nat::Nat;
use std::f64::consts::PI;

const N: Rnd = Rnd::Nearest;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Fun {
    Rf,
    Rc,
    Rj,
    Rd,
    Rg,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// The exact value is outside the claimed bound.
    Wrong,
    /// Arguments this check does not cover.
    NotCovered,
    /// The bound of the check is too wide to decide.
    Undecided,
}

/// An exact dyadic number.
#[derive(Clone, Debug)]
pub struct Num(Mpf);

impl Num {
    /// (-1)^neg digits 2^e, the digits little endian.
    pub fn new(neg: bool, digits: &[u64], e: i64) -> Num {
        let n = Nat::from_limbs(digits);
        let p = n.bits().max(1);
        Num(from_man_exp(neg as u32, n, Exp::from(e), p, N))
    }
    pub fn from_f64(x: f64) -> Option<Num> {
        if !x.is_finite() {
            return None;
        }
        let (ex, fr) = ((x.to_bits() >> 52 & 0x7ff) as i64, x.to_bits() & ((1 << 52) - 1));
        let (m, e) = if ex == 0 { (fr, -1074) } else { (fr | 1 << 52, ex - 1075) };
        Some(Num::new(x < 0.0, &[m], e))
    }
}

/// value re + i im, each within its bound.
#[derive(Clone, Debug)]
pub struct Claim {
    pub re: Num,
    pub im: Num,
    pub err_re: Num,
    pub err_im: Num,
}

impl Claim {
    pub fn real(v: f64, err: f64) -> Option<Claim> {
        Claim::complex((v, 0.0), (err, 0.0))
    }
    pub fn complex(v: (f64, f64), err: (f64, f64)) -> Option<Claim> {
        Some(Claim { re: Num::from_f64(v.0)?, im: Num::from_f64(v.1)?, err_re: Num::from_f64(err.0)?, err_im: Num::from_f64(err.1)? })
    }
}

fn abs(x: &Mpf) -> Mpf {
    if mpf_sign(x) < 0 { mpf_neg(x) } else { x.clone() }
}
fn le(a: &Mpf, b: &Mpf) -> bool {
    mpf_sign(&mpf_add(b, a, 64, N, true)) >= 0
}
fn small(x: f64) -> Mpf {
    Num::from_f64(x).map_or_else(fone, |n| n.0)
}
fn modulus(z: &Mpc) -> Mpf {
    // (|re| + |im|, at most sqrt 2 too large)
    mpf_add(&abs(&z.0), &abs(&z.1), 64, N, false)
}

struct Problem {
    /// half powers: (value, angle), and simple poles
    roots: Vec<((f64, f64), f64)>,
    poles: Vec<((f64, f64), f64)>,
    /// RG's numerator
    g: bool,
    /// times 1/4
    quarters: i64,
}

fn log2_abs(z: (f64, f64)) -> f64 {
    let m = z.0.abs().max(z.1.abs());
    let l = |x: f64| if x < 1e-300 { (x * 2f64.powi(200)).log2() - 200.0 } else { x.log2() };
    l(m) + (1.0 + ((z.0 / m).powi(2) + (z.1 / m).powi(2) - 1.0)).log2() / 2.0
}

/// (value, bound of each part's error) to about `bits` bits of the moduli's integral.
fn trapezoid(pr: &Problem, bits: u64) -> Result<(Mpc, Mpf), Refusal> {
    let all: Vec<_> = pr.roots.iter().chain(&pr.poles).filter(|(z, _)| *z != (0.0, 0.0)).collect();
    if all.is_empty() {
        return Err(Refusal::NotCovered);
    }
    let hi = all.iter().map(|x| x.1).fold(0.0f64, f64::max);
    let lo = all.iter().map(|x| x.1).fold(0.0f64, f64::min);
    let (phi, spread) = ((hi + lo) / 2.0, hi - lo);
    let room = PI - spread / 2.0;
    if room < 0.02 {
        return Err(Refusal::NotCovered);
    }
    let a = 0.6 * room;
    let deg = 0.5 * pr.roots.len() as f64 + pr.poles.len() as f64 + pr.g as u8 as f64;
    // ln C, with a margin for the angles' rounding
    let ln_c = -deg * ((a + spread / 2.0) / 2.0).cos().ln() + 1e-6;
    let need = (bits as f64 + 2.0) * std::f64::consts::LN_2 + ln_c;
    let h = 2.0 * PI * a / need;
    let j = (std::f64::consts::LN_2 / h).ceil() as i64 + 1;
    let wp = bits + 40;

    let logs: Vec<f64> = all.iter().map(|x| log2_abs(x.0)).collect();
    let bottom = logs.iter().cloned().fold(f64::INFINITY, f64::min) - 2.1;
    let top = logs.iter().cloned().fold(f64::NEG_INFINITY, f64::max) + 2.1;

    let c = |z: (f64, f64)| -> Mpc { (small(z.0), small(z.1)) };
    let roots: Vec<Mpc> = pr.roots.iter().map(|x| c(x.0)).collect();
    let poles: Vec<Mpc> = pr.poles.iter().map(|x| c(x.0)).collect();
    // the line: any direction with the angle phi to 1e-15; exactly real if phi = 0
    let real = spread == 0.0 && all.iter().all(|(z, _)| z.1 == 0.0 && z.0 > 0.0);
    let u: Mpc = (small(if real { 1.0 } else { phi.cos() }), small(if real { 0.0 } else { phi.sin() }));
    // 2^(i/j)
    let ln2j = mpf_div(&from_man_exp(0, sagebrush_mp::consts::ln2_fixed(wp as i64 + 20), Exp::from(-(wp as i64 + 20)), wp + 20, N), &small(j as f64), wp + 20, N);
    let table: Vec<Mpc> = (0..j)
        .map(|i| {
            let r = mpf_exp(&mpf_mul(&ln2j, &small(i as f64), wp + 20, N), wp + 10, N);
            (mpf_mul(&r, &u.0, wp, N), mpf_mul(&r, &u.1, wp, N))
        })
        .collect();
    let term = |k: i64| -> (Mpc, Mpf) {
        let t0 = &table[k.rem_euclid(j) as usize];
        let e = k.div_euclid(j);
        let t: Mpc = (mpf_shift(&t0.0, e), mpf_shift(&t0.1, e));
        let mut num = t.clone();
        let mut size = None;
        let mut den: Mpc = (fone(), fzero());
        let mut under = fone();
        if pr.g {
            let mut s: Mpc = (fzero(), fzero());
            let mut m = fzero();
            for x in &roots {
                let q = mpc_div(x, &mpc_add(&t, x, wp, N), wp, N);
                m = mpf_add(&m, &modulus(&q), 64, N, false);
                s = mpc_add(&s, &q, wp, N);
            }
            num = mpc_mul(&mpc_mul(&num, &t, wp, N), &s, wp, N);
            size = Some(mpf_mul(&mpf_mul(&modulus(&t), &modulus(&t), 64, N), &m, 64, N));
        }
        for x in &roots {
            let s = mpc_add(&t, x, wp, N);
            if real {
                under = mpf_mul(&under, &s.0, wp, N);
            } else {
                den = mpc_mul(&den, &mpc_sqrt(&s, wp, N), wp, N);
            }
        }
        if real {
            den.0 = mpf_sqrt(&under, wp, N);
        }
        for x in &poles {
            den = mpc_mul(&den, &mpc_add(&t, x, wp, N), wp, N);
        }
        let v = if real { (mpf_div(&num.0, &den.0, wp, N), fzero()) } else { mpc_div(&num, &den, wp, N) };
        // (an upper bound of the integrand of the moduli in RG's numerator; |den| >= (|re|+|im|)/sqrt 2)
        let m = match size {
            Some(s) => mpf_mul(&small(1.5), &mpf_div(&s, &modulus(&den), 64, N), 64, N),
            None => modulus(&v),
        };
        (v, m)
    };

    let mut sum: Mpc = (fzero(), fzero());
    let mut size = fzero();
    let mut tail = fzero();
    // 1.75 C / (1 - 2^(-1/(2j))) with a margin
    let geo = small(2.0 * ln_c.exp() / (1.0 - (-0.5 * std::f64::consts::LN_2 / j as f64).exp()));
    let start = ((bottom + top) / 2.0 * j as f64) as i64;
    let tiny = -(bits as i64) - 2;
    for (dir, first) in [(1i64, start), (-1, start - 1)] {
        let mut k = first;
        loop {
            let (v, m) = term(k);
            sum = mpc_add(&sum, &v, wp, N);
            size = mpf_add(&size, &m, 64, N, false);
            let l = k as f64 / j as f64;
            if (dir > 0 && l > top) || (dir < 0 && l < bottom) {
                let rest = mpf_mul(&m, &geo, 64, N);
                if le(&rest, &mpf_shift(&size, tiny)) {
                    tail = mpf_add(&tail, &rest, 64, N, false);
                    break;
                }
            }
            k += dir;
            if (k - first).abs() > 4_000_000 {
                return Err(Refusal::Undecided);
            }
        }
    }
    let scale = mpf_mul(&mpf_mul(&ln2j, &small(pr.quarters as f64), wp, N), &small(0.25), wp, N);
    let value: Mpc = (mpf_mul(&sum.0, &scale, wp, N), mpf_mul(&sum.1, &scale, wp, N));
    // the rule's error, relative to the moduli's sum: need was chosen for 2^-bits; then the arithmetic
    let ratio = 2.02 * (ln_c - 2.0 * PI * a * j as f64 / std::f64::consts::LN_2).exp() * 1.001;
    let e = mpf_add(&mpf_mul(&size, &small(ratio.max(1e-300)), 64, N), &mpf_shift(&size, 20 - wp as i64), 64, N, false);
    let e = mpf_mul(&mpf_add(&e, &tail, 64, N, false), &scale, 64, N);
    Ok((value, mpf_mul(&e, &small(1.001), 64, N)))
}

fn problem(f: Fun, x: &[(f64, f64)], side: f64) -> Result<Problem, Refusal> {
    let nan = |z: &(f64, f64)| !(z.0.is_finite() && z.1.is_finite());
    let n = match f {
        Fun::Rc => 2,
        Fun::Rj => 4,
        _ => 3,
    };
    if x.len() != n || x.iter().any(nan) {
        return Err(Refusal::NotCovered);
    }
    let angle = |z: (f64, f64)| -> Result<((f64, f64), f64), Refusal> {
        if z.1 == 0.0 && z.0 < 0.0 { Err(Refusal::NotCovered) } else { Ok((z, if z.1 == 0.0 { 0.0 } else { z.1.atan2(z.0) })) }
    };
    let pole = |z: (f64, f64)| -> Result<((f64, f64), f64), Refusal> {
        if z == (0.0, 0.0) {
            Err(Refusal::NotCovered)
        } else if z.1 == 0.0 && z.0 < 0.0 {
            Ok((z, side * PI))
        } else {
            angle(z)
        }
    };
    let roots = |v: &[(f64, f64)]| v.iter().map(|z| angle(*z)).collect::<Result<Vec<_>, _>>();
    let zeros = |v: &[(f64, f64)]| v.iter().filter(|z| **z == (0.0, 0.0)).count();
    let k = if f == Fun::Rc { 1 } else { 3 };
    if zeros(&x[..k]) > if f == Fun::Rg { 2 } else { 1 } {
        return Err(Refusal::NotCovered);
    }
    let r = roots(&x[..k])?;
    Ok(match f {
        Fun::Rf => Problem { roots: r, poles: vec![], g: false, quarters: 2 },
        Fun::Rg => Problem { roots: r, poles: vec![], g: true, quarters: 1 },
        Fun::Rc => Problem { roots: r, poles: vec![pole(x[1])?], g: false, quarters: 2 },
        Fun::Rd => Problem { roots: r, poles: vec![angle(x[2])?], g: false, quarters: 6 },
        Fun::Rj => Problem { roots: r, poles: vec![pole(x[3])?], g: false, quarters: 6 },
    })
}

/// The integral itself with about `bits` bits: (re, im, bound of each part's error).
pub fn integral(f: Fun, x: &[(f64, f64)], bits: u64) -> Result<(Num, Num, Num), Refusal> {
    let last = x.last().copied().unwrap_or((0.0, 0.0));
    let pv = matches!(f, Fun::Rc | Fun::Rj) && last.1 == 0.0 && last.0 < 0.0;
    let (mut v, mut e) = trapezoid(&problem(f, x, 1.0)?, bits)?;
    if pv {
        let (w, d) = trapezoid(&problem(f, x, -1.0)?, bits)?;
        let s = mpc_add(&v, &w, bits + 40, N);
        v = (mpf_shift(&s.0, -1), mpf_shift(&s.1, -1));
        e = mpf_add(&e, &d, 64, N, false);
    }
    Ok((Num(v.0), Num(v.1), Num(e)))
}

fn judge(v: &Mpf, claim: &Num, err: &Num, e: &Mpf) -> Result<(), Refusal> {
    let d = abs(&mpf_add(&claim.0, v, 20000, N, true));
    if !le(&d, &mpf_add(&err.0, e, 20000, N, false)) {
        return Err(Refusal::Wrong);
    }
    // (a bound of 0 claims an exact value: only disproved)
    if mpf_sign(&err.0) != 0 && !le(&mpf_shift(e, 3), &err.0) {
        return Err(Refusal::Undecided);
    }
    Ok(())
}

/// Whether the claim holds: Ok only if the exact value is within 9/8 of the claimed bound.
pub fn verify(f: Fun, x: &[(f64, f64)], claim: &Claim) -> Result<(), Refusal> {
    let mut bits = 100;
    loop {
        let (re, im, e) = integral(f, x, bits)?;
        let r = judge(&re.0, &claim.re, &claim.err_re, &e.0).and(judge(&im.0, &claim.im, &claim.err_im, &e.0));
        // (Wrong in one part decides, whatever the other)
        let wrong = judge(&im.0, &claim.im, &claim.err_im, &e.0) == Err(Refusal::Wrong);
        match r {
            _ if wrong => return Err(Refusal::Wrong),
            Err(Refusal::Undecided) if bits < 1600 => bits *= 2,
            r => return r,
        }
    }
}

// ------------------------------------------------------------------ Legendre

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Leg {
    F,
    E,
    /// the characteristic, factor 1 - n sin^2
    Pi(f64),
}

const WP: u64 = 400;

fn add(a: &Mpf, b: &Mpf) -> Mpf {
    mpf_add(a, b, WP, N, false)
}
fn sub(a: &Mpf, b: &Mpf) -> Mpf {
    mpf_add(a, b, WP, N, true)
}
fn mul(a: &Mpf, b: &Mpf) -> Mpf {
    mpf_mul(a, b, WP, N)
}
fn div(a: &Mpf, b: &Mpf) -> Mpf {
    mpf_div(a, b, WP, N)
}

fn integrand(f: Leg, m: &Mpf, theta: &Mpf) -> Result<Mpf, Refusal> {
    let (_, s) = mpf_cos_sin(theta, WP, N, 0);
    let s2 = mul(&s, &s);
    let y = sub(&fone(), &mul(m, &s2));
    if mpf_sign(&y) <= 0 {
        return Err(Refusal::NotCovered);
    }
    let r = mpf_sqrt(&y, WP, N);
    Ok(match f {
        Leg::F => div(&fone(), &r),
        Leg::E => r,
        Leg::Pi(n) => {
            let q = sub(&fone(), &mul(&small(n), &s2));
            if mpf_sign(&q) <= 0 {
                return Err(Refusal::NotCovered);
            }
            div(&fone(), &mul(&q, &r))
        }
    })
}

/// int_0^b by x = b/2 (1 + tanh(sinh u)), step halved until two results agree.
fn tanh_sinh(f: Leg, m: &Mpf, b: &Mpf) -> Result<Mpf, Refusal> {
    // the weight at |u| = 5.6 is below 2^-380
    let node = |i: i64, level: u32| -> Result<Mpf, Refusal> {
        let u = mpf_shift(&small(i as f64), -(level as i64));
        let (p, q) = (mpf_exp(&u, WP, N), mpf_exp(&mpf_neg(&u), WP, N));
        let (sh, ch) = (mpf_shift(&sub(&p, &q), -1), mpf_shift(&add(&p, &q), -1));
        // x = b/(1 + e^(-2 sinh u)), dx = b 2 cosh u e^(-2 sinh)/(1 + e^(-2 sinh))^2
        let g = mpf_exp(&mpf_shift(&mpf_neg(&sh), 1), WP, N);
        let d = add(&fone(), &g);
        let x = div(b, &d);
        let w = div(&mul(&mpf_shift(&ch, 1), &mul(b, &g)), &mul(&d, &d));
        Ok(mul(&integrand(f, m, &x)?, &w))
    };
    let mut sum = fzero();
    let mut last: Option<Mpf> = None;
    for level in 2..11u32 {
        let n = (5.6 * (1i64 << level) as f64) as i64;
        for i in -n..=n {
            if level == 2 || i % 2 != 0 {
                sum = add(&sum, &node(i, level)?);
            }
        }
        let v = mpf_shift(&sum, -(level as i64));
        if let Some(l) = &last {
            if le(&abs(&sub(&v, l)), &mpf_shift(&abs(&v), -100)) {
                return Ok(v);
            }
        }
        last = Some(v);
    }
    Err(Refusal::Undecided)
}

/// int_0^phi, parameter m = k^2, |phi| < 10^6.
pub fn legendre(f: Leg, phi: f64, m: f64) -> Result<Num, Refusal> {
    if !(phi.abs() < 1e6 && m.is_finite()) || matches!(f, Leg::Pi(n) if !n.is_finite()) {
        return Err(Refusal::NotCovered);
    }
    let b = WP as i64 + 40;
    let quarter = from_man_exp(0, sagebrush_mp::consts::pi_fixed(b), Exp::from(-b - 1), WP + 30, N);
    let mm = small(m);
    // whole quarter periods, then the rest, measured from the even multiple of pi/2 next to it
    let q = (phi.abs() / std::f64::consts::FRAC_PI_2).floor();
    let mut rest = sub(&small(phi.abs()), &mul(&small(q), &quarter));
    let mut quarters = q;
    if mpf_sign(&rest) < 0 {
        quarters -= 1.0;
        rest = add(&rest, &quarter);
    } else if !le(&rest, &quarter) {
        quarters += 1.0;
        rest = sub(&rest, &quarter);
    }
    let mut total = fzero();
    if quarters > 0.0 {
        total = mul(&small(quarters), &tanh_sinh(f, &mm, &quarter)?);
    }
    if quarters % 2.0 == 0.0 {
        total = add(&total, &tanh_sinh(f, &mm, &rest)?);
    } else {
        // from the pole side: a whole quarter less the part left out
        let left = sub(&quarter, &rest);
        total = add(&total, &sub(&tanh_sinh(f, &mm, &quarter)?, &tanh_sinh(f, &mm, &left)?));
    }
    Ok(Num(if phi < 0.0 { mpf_neg(&total) } else { total }))
}

/// Ok if the claimed value is within its bound (+ 2^-85 of the value) of the quadrature.
pub fn verify_legendre(f: Leg, phi: f64, m: f64, value: f64, err: f64) -> Result<(), Refusal> {
    let v = legendre(f, phi, m)?;
    let (c, e) = (Num::from_f64(value).ok_or(Refusal::NotCovered)?, Num::from_f64(err).ok_or(Refusal::NotCovered)?);
    let slack = mpf_shift(&abs(&v.0), -85);
    if le(&abs(&sub(&c.0, &v.0)), &add(&e.0, &slack)) { Ok(()) } else { Err(Refusal::Wrong) }
}
