//! Checks one value of a function of the pack against an enclosure of the true one.
//!
//! The enclosure comes from the function's definition as SPEC.md states it, evaluated naively in ball
//! arithmetic (the engine's `sagebrush-ball`, which `src/` does not use) with the precision doubled
//! until it decides: none of the rearrangements that `src/` uses against cancellation is used here.
//! Owen's T comes from the everywhere convergent series
//!   2 pi T(h, a) = sum_k (-h^2/2)^k/k! J_{k-1},  J_k = integral from 0 to a of (1+x^2)^k dx,
//!   J_{-1} = atan a,  (2k+1) J_k = a (1+a^2)^k + 2k J_{k-1}  (by parts),
//! or, when h^2 (1+a^2)/2 > 1700 and a > 1, from Q(h)/2, which differs from it by less than e^-1700;
//! for abs h > 40 from 0 < T < e^(-h^2/2)/4 < 2^-1150.
//!
//! Powers of e beyond 2^20 in size are not evaluated: a small one is 0 with a radius, a large one is
//! `Huge`, and every double, infinities apart, is wrong for it. Poles and exact limits are decided from
//! the exact argument.
//!
//! A value is accepted if it is within 4 * 2^-52 of the scale + 2^-1074; the scale is the true value,
//! and for `Logaddexp` and `Logsumexp` the larger of it and the largest argument. An infinity is accepted
//! with the right sign at a pole and where the true value is above the largest double less 4 * 2^-52 of it;
//! only at the poles of `Tandg` and `Cotdg` is either sign accepted, as the wrappers differ there.
//!
//! The sign of a zero is checked only where the enclosure that decides excludes 0, and never for `Cosm1`,
//! `Log1pmx`, `Logaddexp` and `Logsumexp`. Often it contains 0 when the true value is below 2^-1074, so a zero
//! of the wrong sign is then accepted: `Softplus` at -746 with -0, `Log1mexp` at -746 with +0, and for
//! abs h > 40 `OwensT` with -0 for a > 0 and with +0 for a < 0.
//!
//! A value whose error is almost exactly the tolerance can be `Undecided`: `Cosm1` at 1e-323 with 5e-324.
//!
//! `NotCovered`: arguments that are infinite or NaN, arguments outside the domain or at its end where the
//! value is a convention (`Boxcox` at x = 0, `Powm1` at x = 0, `Log1pmx` and `Boxcox1p` at -1,
//! `Log1mexp` at 0), delta < 0, and `Gammasgn` below -10000.

use sagebrush_ball::{pi, Ball, Mag};
use std::cmp::Ordering;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Fun {
    Exprel, Powm1, Cosm1, Log1pmx, Log1mexp, Softplus, Logaddexp, Logsumexp, Xlogy, Xlog1py,
    Boxcox, Boxcox1p, InvBoxcox, InvBoxcox1p, Huber, PseudoHuber, Radian, Round, Gammasgn,
    Sindg, Cosdg, Tandg, Cotdg, Sinc, Diric, OwensT,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// The value is wrong.
    Wrong,
    /// The argument is outside the domain, not finite, or beyond what this check covers.
    NotCovered,
    /// The enclosure is too wide at the largest precision.
    Undecided,
}
use Refusal::*;

/// What is known of a true value
enum Size {
    In(Ball),
    /// larger in size than 2^(2^19); the sign
    Huge { negative: bool },
}
use Size::*;
impl Size {
    /// f of the ball; a huge value stays huge under f, which may only change its sign to `negative`
    fn then(self, negative: bool, f: impl FnOnce(Ball) -> Option<Ball>) -> Option<Size> {
        Some(match self {
            In(b) => In(f(b)?),
            Huge { .. } => Huge { negative },
        })
    }
}
/// e^x with x given as a ball: for x < -2^20 it is 0 with the radius 2^(-2^20)
fn exp(x: &Ball, p: u64) -> Option<Size> {
    let limit = Ball::one().mul_2exp(20);
    if x.cmp(&limit) == Some(Ordering::Greater) {
        return Some(Huge { negative: false });
    }
    if x.cmp(&limit.neg()) == Some(Ordering::Less) {
        return Some(In(Ball::zero().add_error(Mag::pow2(-(1 << 20)))));
    }
    if !x.upper_abs().le_pow2(21) {
        return None;
    }
    x.exp(p).map(In)
}
/// the same for x <= 0
fn exp_neg(x: &Ball, p: u64) -> Option<Ball> {
    match exp(x, p)? {
        In(b) => Some(b),
        Huge { .. } => None,
    }
}
fn normal_upper(h: &Ball, p: u64) -> Option<Ball> {
    // 1/2 - (1/sqrt(2 pi)) sum (-1)^n h^(2n+1)/(2^n n! (2n+1)); from n >= h^2 on the terms at least halve
    let z = h.sqr(p).mul_2exp(-1);
    let limit = 2.0 * z.to_f64_approx() + 2.0;
    let mut power = h.clone();
    let mut sum = Ball::zero();
    for n in 0..100_000i64 {
        sum = sum.add(&power.div_i64(2 * n + 1, p), p);
        power = power.mul(&z, p).div_i64(n + 1, p).neg();
        if n as f64 > limit && power.upper_abs().le_pow2(-(p as i64)) {
            let s = sum.add_error(power.upper_abs().mul_2exp(1));
            return Ball::one().mul_2exp(-1).sub(&s.div(&pi(p).mul_2exp(1).sqrt(p)?, p)?, p).into();
        }
    }
    None
}
fn owens(h: f64, a: f64, p: u64) -> Option<Ball> {
    if a == 0.0 {
        return Some(Ball::zero());
    }
    if h.abs() > 40.0 {
        return Some(Ball::zero().add_error(Mag::pow2(-1150)));
    }
    // (h a apart: a^2 may overflow)
    let z = 0.5 * (h * h + (h * a) * (h * a));
    let (hb, ab) = (Ball::from_f64_exact(h.abs())?, Ball::from_f64_exact(a.abs())?);
    // what the alternating terms and the size of T cost
    let p = p + (1.5 * (z.min(1700.0) + 0.5 * h * h) - a.abs().min(1.0).log2()) as u64;
    // (abs h <= 40: beyond 1700 a is above 1)
    let t = if z > 1700.0 {
        normal_upper(&hb, p)?.mul_2exp(-1).add_error(Mag::pow2(-2440))
    } else {
        let w = hb.sqr(p).mul_2exp(-1);
        let r = ab.sqr(p).add(&Ball::one(), p);
        let zb = w.mul(&r, p).upper_abs();
        let (mut j, mut rk) = (ab.atan(p), Ball::one());
        let mut c = Ball::one();
        let mut sum = Ball::zero();
        let mut bound = ab.upper_abs().add(j.upper_abs()); // a z^k/k!, at least term k
        let mut k = 0i64;
        loop {
            sum = sum.add(&c.mul(&j, p), p);
            c = c.mul(&w, p).div_i64(k + 1, p).neg();
            // J_k from J_{k-1}
            j = ab.mul(&rk, p).add(&j.mul_i64(2 * k, p), p).div_i64(2 * k + 1, p);
            rk = rk.mul(&r, p);
            k += 1;
            bound = bound.mul(zb).div_u64(k as u64);
            // from k >= 2 z on the bounds at least halve
            if k as f64 > 2.0 * z + 1.0 && bound.le_pow2(-(p as i64)) {
                break;
            }
            if k > 100_000 {
                return None;
            }
        }
        sum.add_error(bound.mul_2exp(1)).div(&pi(p).mul_2exp(1), p)?
    };
    Some(if a < 0.0 { t.neg() } else { t })
}

/// The true value, enclosed with p bits, or None if it can't be at this precision.
fn enclosure(f: Fun, a: &[f64], p: u64) -> Option<Size> {
    let one = Ball::one();
    let b: Vec<Ball> = a.iter().map(|&x| Ball::from_f64_exact(x)).collect::<Option<_>>()?;
    let (x, y) = (&b[0], b.get(1).unwrap_or(&one));
    // base^(num/den) through the logarithm, for a positive base
    let power = |base: &Ball, e: &Ball| exp(&base.log(p)?.mul(e, p), p);
    let half_pi = |t: &Ball, d: i64| t.mul(&pi(p), p).div_i64(d, p);
    Some(In(match f {
        Fun::Exprel if a[0] == 0.0 => one,
        Fun::Exprel => return exp(x, p)?.then(false, |v| v.sub(&one, p).div(x, p)),
        Fun::Powm1 => {
            if a[1] == 0.0 {
                return Some(In(Ball::zero()));
            }
            let odd = a[0] < 0.0 && a[1] % 2.0 != 0.0;
            return power(&x.abs(), y)?.then(odd, |v| Some((if odd { v.neg() } else { v }).sub(&one, p)));
        }
        Fun::Cosm1 => x.cos(p)?.sub(&one, p),
        Fun::Log1pmx => one.add(x, p).log(p)?.sub(x, p),
        Fun::Log1mexp => one.sub(&exp_neg(x, p)?, p).log(p)?,
        // (log(1 + e^x) = x + log(1 + e^-x), and the last is below 2^-2000)
        Fun::Softplus if a[0] > 2000.0 => x.add_error(Mag::pow2(-2000)),
        Fun::Softplus => one.add(&exp_neg(x, p)?, p).log(p)?,
        Fun::Logaddexp | Fun::Logsumexp => {
            // relative to the largest argument, so that no exponential is above 1
            let top = b.iter().fold(x, |m, t| if t.cmp(m) == Some(Ordering::Greater) { t } else { m });
            let mut s = Ball::zero();
            for t in &b {
                s = s.add(&exp_neg(&t.sub(top, p), p)?, p);
            }
            s.log(p)?.add(top, p)
        }
        Fun::Xlogy | Fun::Xlog1py if a[0] == 0.0 => Ball::zero(),
        Fun::Xlogy => y.log(p)?.mul(x, p),
        Fun::Xlog1py => one.add(y, p).log(p)?.mul(x, p),
        Fun::Boxcox | Fun::Boxcox1p => {
            let base = if f == Fun::Boxcox { x.clone() } else { one.add(x, p) };
            if a[1] == 0.0 {
                base.log(p)?
            } else {
                return power(&base, y)?.then(a[1] < 0.0, |v| v.sub(&one, p).div(y, p));
            }
        }
        Fun::InvBoxcox | Fun::InvBoxcox1p => {
            let v = if a[1] == 0.0 {
                exp(x, p)?
            } else {
                exp(&one.add(&x.mul(y, p), p).log(p)?.div(y, p)?, p)?
            };
            return v.then(false, |v| Some(if f == Fun::InvBoxcox { v } else { v.sub(&one, p) }));
        }
        // (delta first, then r)
        Fun::Huber if a[1].abs() <= a[0] => y.sqr(p).mul_2exp(-1),
        Fun::Huber => y.abs().sub(&x.mul_2exp(-1), p).mul(x, p),
        Fun::PseudoHuber if a[0] == 0.0 => Ball::zero(),
        Fun::PseudoHuber => x.sqr(p).mul(&one.add(&y.div(x, p)?.sqr(p), p).sqrt(p)?.sub(&one, p), p),
        Fun::Radian => half_pi(&x.mul_i64(3600, p).add(&y.mul_i64(60, p), p).add(&b[2], p), 648000),
        // (the exact zeros, which no enclosure can prove, by the definition of divisibility)
        Fun::Sindg | Fun::Tandg if a[0] % 180.0 == 0.0 => Ball::zero(),
        Fun::Cosdg | Fun::Cotdg if (a[0] % 180.0).abs() == 90.0 => Ball::zero(),
        Fun::Sindg => half_pi(x, 180).sin(p)?,
        Fun::Cosdg => half_pi(x, 180).cos(p)?,
        Fun::Tandg => half_pi(x, 180).tan(p)?,
        Fun::Cotdg => half_pi(x, 180).cos(p)?.div(&half_pi(x, 180).sin(p)?, p)?,
        Fun::Sinc if a[0] == 0.0 => one,
        Fun::Sinc if a[0] % 1.0 == 0.0 => Ball::zero(),
        Fun::Sinc => half_pi(x, 1).sin(p)?.div(&half_pi(x, 1), p)?,
        Fun::Diric if a[0] == 0.0 => one,
        Fun::Diric => {
            let h = x.mul_2exp(-1);
            h.mul(y, p).sin(p)?.div(&h.sin(p)?.mul(y, p), p)?
        }
        Fun::OwensT => owens(a[0], a[1], p)?,
        Fun::Round | Fun::Gammasgn => return None,
    }))
}
/// 1 + lambda y, whose sign and zero are known exactly: at most 2^2049 and a multiple of 2^-2148
fn inverse_base(y: f64, lambda: f64) -> Option<Ordering> {
    let t = Ball::from_f64_exact(y)?.mul(&Ball::from_f64_exact(lambda)?, 5000);
    t.add(&Ball::one(), 5000).cmp(&Ball::zero())
}
fn arity(f: Fun) -> Option<usize> {
    Some(match f {
        Fun::Logsumexp => return None,
        Fun::Radian => 3,
        Fun::Powm1 | Fun::Logaddexp | Fun::Xlogy | Fun::Xlog1py | Fun::Boxcox | Fun::Boxcox1p | Fun::InvBoxcox
        | Fun::InvBoxcox1p | Fun::Huber | Fun::PseudoHuber | Fun::Diric | Fun::OwensT => 2,
        _ => 1,
    })
}
/// Checks that `value` is `f(args)` to 4 * 2^-52 (relative).
pub fn check(f: Fun, args: &[f64], value: f64) -> Result<(), Refusal> {
    if args.is_empty() || arity(f).is_some_and(|n| n != args.len()) || args.iter().any(|x| !x.is_finite()) {
        return Err(NotCovered);
    }
    let x = args[0];
    let domain = match f {
        Fun::Xlogy => x == 0.0 || args[1] >= 0.0,
        Fun::Xlog1py => x == 0.0 || args[1] >= -1.0,
        Fun::Log1mexp => x < 0.0,
        Fun::Log1pmx => x > -1.0,
        Fun::Huber | Fun::PseudoHuber => x >= 0.0,
        Fun::Boxcox => x > 0.0,
        Fun::Boxcox1p => x > -1.0,
        Fun::Powm1 => x > 0.0 || (x < 0.0 && args[1] % 1.0 == 0.0),
        Fun::Diric => args[1] >= 1.0 && args[1] % 1.0 == 0.0,
        _ => true,
    };
    if !domain {
        return Err(NotCovered);
    }
    let decide = |ok: bool| if ok { Ok(()) } else { Err(Wrong) };
    match f {
        // the poles
        Fun::Xlogy | Fun::Xlog1py if x != 0.0 && args[1] == if f == Fun::Xlogy { 0.0 } else { -1.0 } => {
            return decide(value == if x > 0.0 { f64::NEG_INFINITY } else { f64::INFINITY });
        }
        Fun::Tandg if (x % 180.0).abs() == 90.0 => return decide(value.is_infinite()),
        Fun::Cotdg if x % 180.0 == 0.0 => return decide(value.is_infinite()),
        Fun::InvBoxcox | Fun::InvBoxcox1p => match inverse_base(x, args[1]) {
            Some(Ordering::Greater) => {}
            // (1 + lambda y = 0: 0^(1/lambda))
            Some(Ordering::Equal) => {
                let zero = if f == Fun::InvBoxcox { 0.0 } else { -1.0 };
                return decide(value == if args[1] > 0.0 { zero } else { f64::INFINITY });
            }
            _ => return Err(NotCovered),
        },
        // (x - v is exact when |x - v| <= 1/2)
        Fun::Round => return decide(value % 1.0 == 0.0 && ((x - value).abs() < 0.5 || ((x - value).abs() == 0.5 && value % 2.0 == 0.0))),
        Fun::Gammasgn => {
            if x < -10000.0 || (x <= 0.0 && x % 1.0 == 0.0) {
                return Err(NotCovered);
            }
            // Gamma(x) = Gamma(x + n)/(x (x+1) ... (x+n-1))
            let negative = (0..=10000).filter(|&k| x + (k as f64) < 0.0).count();
            return decide(value == if negative % 2 == 0 { 1.0 } else { -1.0 });
        }
        _ => {}
    }
    if value.is_nan() {
        return Err(Wrong);
    }
    // the largest double less 4 * 2^-52 of it: from here on an infinity is accepted
    let edge = Ball::from_f64_exact(f64::from_bits(f64::MAX.to_bits() - 8)).ok_or(Undecided)?;
    let any_zero = matches!(f, Fun::Cosm1 | Fun::Log1pmx | Fun::Logaddexp | Fun::Logsumexp);
    let mut p = 192;
    while p <= 12288 {
        let size = enclosure(f, args, p);
        if let Some(Huge { negative }) = size {
            return decide(value == if negative { f64::NEG_INFINITY } else { f64::INFINITY });
        }
        if let Some(In(t)) = size {
            let against = if value.is_sign_negative() { t.is_positive() } else { t.is_negative() };
            if value.is_infinite() {
                if against {
                    return Err(Wrong);
                }
                // right if the true value rounds to an infinity, give or take the tolerance
                match (if value > 0.0 { t } else { t.neg() }).cmp(&edge) {
                    Some(Ordering::Less) => return Err(Wrong),
                    Some(_) => return Ok(()),
                    None => {}
                }
            } else if value == 0.0 && against && !any_zero {
                return Err(Wrong);
            } else if let Some(v) = Ball::from_f64_exact(value) {
                let d = v.sub(&t, p + 2200);
                let (mut low, mut high) = (t.lower_abs(), t.upper_abs());
                if matches!(f, Fun::Logaddexp | Fun::Logsumexp) {
                    let m = args.iter().fold(f64::NEG_INFINITY, |m, &x| m.max(x));
                    if let Some(m) = Ball::from_f64_exact(m) {
                        (low, high) = (low.max(m.lower_abs()), high.max(m.upper_abs()));
                    }
                }
                let tolerance = |m: Mag| m.mul_2exp(-50).add(Mag::pow2(-1074));
                if tolerance(low) >= d.upper_abs() {
                    return Ok(());
                }
                if d.lower_abs() > tolerance(high) {
                    return Err(Wrong);
                }
            }
        }
        p *= 2;
    }
    Err(Undecided)
}
