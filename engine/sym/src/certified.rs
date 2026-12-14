//! Constant expressions over complex rectangles. A failed enclosure of a
//! supported operation asks for refinement, never a point estimate.

use crate::expr::{Const, Expr, Fun, Kind};
use crate::num::{Num, Q};
use num_traits::One;
use sagebrush_ball::{Ball, CBall};
use sagebrush_poly::{Budget, FactorLimit};

enum Miss {
    Unsupported,
    Retry,
}
use Miss::{Retry, Unsupported};

fn zero(x: &Ball) -> bool {
    x.is_exact() && x.contains_zero()
}

// Only a proven point on the cut can use the old principal-value path.
// A box merely straddling it may shrink to either side on the next pass.
fn slit(z: &CBall) -> Miss {
    if zero(&z.im) && z.re.is_negative() { Unsupported } else { Retry }
}

fn refuse(e: FactorLimit) -> ! {
    let msg = format!("constant enclosure: {} needs {}, {} remaining", e.what, e.need, e.remaining);
    if e.what.starts_with("memory") {
        crate::err::memory_error(msg);
    }
    crate::err::not_implemented(msg)
}

fn rational(q: &Q, p: u64) -> Ball {
    if q.denom().is_one() {
        Ball::from_int(q.numer()).rounded(p)
    } else {
        Ball::from_rational(q.numer(), q.denom(), p)
    }
}

fn eval(e: &Expr, p: u64, budget: &Budget) -> Result<CBall, Miss> {
    sagebrush_interrupt::check_coarse();
    // Charge limb products, including a precision's worth of series
    // terms for elementary functions. Each live frame holds at most two
    // operands and a result. Fold sums/products as we go.
    let bits = match &e.kind {
        Kind::Num(Num::Exact(a, b)) => p.max(a.numer().bits()).max(a.denom().bits()).max(b.numer().bits()).max(b.denom().bits()),
        _ => p,
    };
    let limbs = bits.div_ceil(64);
    let terms = match &e.kind {
        Kind::Fun(..) | Kind::Const(..) | Kind::Pow(..) => p,
        _ => 1,
    };
    budget.debit(limbs.checked_mul(limbs).and_then(|n| n.checked_mul(terms))).unwrap_or_else(|e| refuse(e));
    let _held = budget.reserve(Some(6 * (64 + 8 * limbs))).unwrap_or_else(|e| refuse(e));
    let child = |x| eval(x, p, budget);
    let z = match &e.kind {
        Kind::Num(Num::Exact(a, b)) => CBall::new(rational(a, p), rational(b, p)),
        Kind::Const(Const::Pi) => CBall::real(sagebrush_ball::pi(p)),
        Kind::Const(Const::EulerGamma) => CBall::real(sagebrush_ball::euler_gamma(p)),
        Kind::Const(Const::E) => CBall::real(Ball::one().exp(p).ok_or(Retry)?),
        Kind::Add(v) | Kind::Mul(v) => {
            let mut it = v.iter();
            let mut acc = child(it.next().ok_or(Unsupported)?)?;
            for t in it {
                let x = child(t)?;
                acc = if matches!(e.kind, Kind::Add(_)) { acc.add(&x, p) } else { acc.mul(&x, p) };
            }
            acc
        }
        // exp and sqrt are powers in the canonical tree. Division is
        // multiplication by a negative power.
        Kind::Pow(b, n) if b.is_const(Const::E) => child(n)?.exp(p).ok_or(Retry)?,
        Kind::Pow(b, n) => {
            let x = child(b)?;
            if let Some(k) = n.as_i64() {
                x.pow_i64(k, p).ok_or(Retry)?
            } else if n.as_rat().is_some_and(|q| q.numer().is_one() && *q.denom() == 2.into()) {
                x.sqrt(p).ok_or_else(|| slit(&x))?
            } else {
                x.pow(&child(n)?, p).ok_or_else(|| slit(&x))?
            }
        }
        Kind::Fun(f, args) if args.len() == 1 => match f {
            Fun::Log => {
                let x = child(&args[0])?;
                x.log(p).ok_or_else(|| slit(&x))?
            }
            Fun::Sin => child(&args[0])?.sin(p).ok_or(Retry)?,
            Fun::Cos => child(&args[0])?.cos(p).ok_or(Retry)?,
            Fun::Tan => child(&args[0])?.tan(p).ok_or(Retry)?,
            Fun::Atan => {
                let x = child(&args[0])?;
                // On the real axis the two logarithms in complex atan
                // cancel exactly in the imaginary part.
                if zero(&x.im) {
                    CBall::real(x.re.atan(p))
                } else {
                    x.atan(p).ok_or_else(|| {
                        if zero(&x.re) && x.im.abs().sub(&Ball::one(), p).is_positive() { Unsupported } else { Retry }
                    })?
                }
            }
            _ => return Err(Unsupported),
        },
        _ => return Err(Unsupported),
    };
    if z.re.is_finite() && z.im.is_finite() { Ok(z) } else { Err(Retry) }
}

/// Empty for unsupported expressions, "retry" if undecided. Otherwise
/// four exact m * 2^e endpoints, real then imaginary. Hex avoids decimal
/// conversion limits and any intervening floating-point rounding.
pub(crate) fn bounds(e: &Expr, prec: i64) -> Vec<String> {
    if prec < 1 {
        crate::err::value_error("working precision outside the ball arithmetic range");
    }
    let budget = Budget::default();
    let p = (prec as u64).min(sagebrush_ball::PREC_MAX);
    // Shared scratch for the elementary functions and the endpoint wire.
    let _scratch = budget.reserve(Some(128 * (64 + p.div_ceil(8)))).unwrap_or_else(|e| refuse(e));
    match eval(e, p, &budget) {
        Ok(z) => {
            let mut out = Vec::with_capacity(8);
            let mut wire = Vec::with_capacity(2);
            for x in [z.re, z.im] {
                // A tiny error on a large midpoint (or vice versa) can
                // make an exact endpoint much wider than p. Reserve for
                // that gap before aligning the two dyadics and writing hex.
                let (m, e) = x.mid();
                let gap = if m.bits() == 0 || x.is_exact() { 0 } else { e.abs_diff(x.rad().top()) };
                wire.push(budget.reserve(Some(gap)).unwrap_or_else(|e| refuse(e)));
                for (m, e) in [x.lower(), x.upper()] {
                    out.push(m.to_str_radix(16));
                    out.push(e.to_string());
                }
            }
            out
        }
        Err(Unsupported) => vec![],
        Err(Retry) => vec!["retry".into()],
    }
}
