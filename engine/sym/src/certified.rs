//! Constant expressions over complex rectangles. A failed enclosure of a
//! supported operation asks for refinement, never a point estimate.

use crate::expr::{self, Const, Expr, Fun, Kind};
use crate::num::{Num, Q};
use num_traits::One;
use sagebrush_ball::{pi, Ball, CBall, Mag};
use sagebrush_poly::{Budget, FactorLimit};

enum Miss {
    Base,
    Undefined,
    Retry,
}
use Miss::{Base, Retry};

fn zero(x: &Ball) -> bool {
    x.is_exact() && x.contains_zero()
}

// Only an exact zero imaginary part selects the upper lip of the cut.
// A rectangle straddling it may shrink to either side on the next pass.
fn on_cut(z: &CBall) -> bool {
    zero(&z.im) && z.re.is_negative()
}

fn log(z: &CBall, p: u64) -> Option<CBall> {
    if on_cut(z) {
        Some(CBall::new(z.re.neg().log(p)?, pi(p)))
    } else {
        z.log(p)
    }
}

fn asin(x: &Ball, p: u64) -> Option<CBall> {
    let d = Ball::one().sub(&x.sqr(p), p);
    if d.is_negative() {
        let a = x.abs().add(&d.neg().sqrt(p)?, p).log(p)?;
        let z = CBall::new(pi(p).mul_2exp(-1), a.neg());
        return Some(if x.is_negative() { z.neg() } else { z });
    }
    if zero(&d) {
        let a = pi(p).mul_2exp(-1);
        return Some(CBall::real(if x.is_negative() { a.neg() } else { a }));
    }
    Some(CBall::real(x.div(&d.sqrt(p)?, p)?.atan(p)))
}

fn atanh(x: &Ball, p: u64) -> Option<CBall> {
    let a = if x.is_negative() { x.neg() } else { x.clone() };
    let one = Ball::one();
    // For |x| <= 1/2, |atanh(x)-x| <= |x|^3/(3(1-x^2)) <= |x|^3.
    // This also covers arguments too tiny for 1+x at any working precision.
    let m = a.upper_abs();
    if m <= Mag::pow2(-1) && m.mul(m) <= Mag::pow2(-(p as i64)) {
        return Some(CBall::real(x.add_error(m.mul(m).mul(m))));
    }
    let d = one.sub(&a, p);
    if d.contains_zero() {
        return None;
    }
    let re = one.add(&a, p).div(&d.abs(), p)?.log(p)?.mul_2exp(-1);
    let im = if d.is_negative() { pi(p).mul_2exp(-1) } else { Ball::zero() };
    let z = CBall::new(re, im);
    Some(if x.is_negative() { z.neg() } else { z })
}

// Check the entire tree before attempting any enclosures. An undecided
// denominator in an earlier sibling must not hide a special function.
// Domain restrictions (e.g. complex gamma) are checked in unary.
fn needs_base(e: &Expr) -> bool {
    sagebrush_interrupt::check_coarse();
    match &e.kind {
        Kind::Add(v) | Kind::Mul(v) => v.iter().any(needs_base),
        Kind::Pow(b, n) => needs_base(b) || needs_base(n),
        Kind::Fun(f, a) => a.len() != 1 || !matches!(f,
            Fun::Conjugate | Fun::RealPart | Fun::ImagPart | Fun::Abs | Fun::Log |
            Fun::Sin | Fun::Cos | Fun::Tan | Fun::Cot | Fun::Sec | Fun::Csc |
            Fun::Sinh | Fun::Cosh | Fun::Tanh | Fun::Coth | Fun::Sech | Fun::Csch |
            Fun::Asin | Fun::Acos | Fun::Atan | Fun::Asinh | Fun::Acosh | Fun::Atanh |
            Fun::Gamma | Fun::LogGamma | Fun::Psi
        ) || needs_base(&a[0]),
        _ => false,
    }
}

fn asinh(x: &CBall, p: u64) -> Option<CBall> {
    if zero(&x.re) {
        // i asin(y) also selects opposite lips at +/-iy for y > 1.
        let a = asin(&x.im, p)?;
        return Some(CBall::new(a.im.neg(), a.re));
    }
    // Use oddness to avoid cancellation in the left half-plane.
    let neg = x.re.is_negative();
    let z = if neg { x.neg() } else { x.clone() };
    let root = z.sqr(p).add(&CBall::real(Ball::one()), p).sqrt(p)?;
    let a = z.add(&root, p).log(p)?;
    Some(if neg { a.neg() } else { a })
}

fn unary(f: &Fun, x: CBall, p: u64) -> Result<CBall, Miss> {
    let real = zero(&x.im);
    let z = match f {
        Fun::Conjugate => CBall::new(x.re, x.im.neg()),
        Fun::RealPart => CBall::real(x.re),
        Fun::ImagPart => CBall::real(x.im),
        Fun::Abs => CBall::real(x.re.sqr(p).add(&x.im.sqr(p), p).sqrt(p).ok_or(Retry)?),
        Fun::Log => log(&x, p).ok_or(Retry)?,
        Fun::Sin => x.sin(p).ok_or(Retry)?,
        Fun::Cos => x.cos(p).ok_or(Retry)?,
        Fun::Tan => x.tan(p).ok_or(Retry)?,
        Fun::Sec => x.cos(p).and_then(|c| c.recip(p)).ok_or(Retry)?,
        Fun::Csc => x.sin(p).and_then(|s| s.recip(p)).ok_or(Retry)?,
        Fun::Cot => x.cos(p).ok_or(Retry)?.div(&x.sin(p).ok_or(Retry)?, p).ok_or(Retry)?,
        Fun::Sinh | Fun::Cosh | Fun::Tanh | Fun::Coth | Fun::Sech | Fun::Csch => {
            // cosh(z) = cos(iz), sinh(z) = -i sin(iz). In particular
            // these keep exact zero components on the imaginary axis.
            let iz = CBall::new(x.im.neg(), x.re);
            let cosh = || iz.cos(p).ok_or(Retry);
            let sinh = || iz.sin(p).map(|s| CBall::new(s.im, s.re.neg())).ok_or(Retry);
            match f {
                Fun::Sinh => sinh()?,
                Fun::Cosh => cosh()?,
                Fun::Tanh => sinh()?.div(&cosh()?, p).ok_or(Retry)?,
                Fun::Coth => cosh()?.div(&sinh()?, p).ok_or(Retry)?,
                Fun::Sech => cosh()?.recip(p).ok_or(Retry)?,
                _ => sinh()?.recip(p).ok_or(Retry)?,
            }
        }
        Fun::Asin | Fun::Acos if real => {
            let a = asin(&x.re, p).ok_or(Retry)?;
            if *f == Fun::Asin {
                a
            } else if x.re.sub(&Ball::one(), p).is_positive() {
                // asin(x) has real part exactly pi/2 on this ray.
                CBall::new(Ball::zero(), a.im.neg())
            } else {
                CBall::real(pi(p).mul_2exp(-1)).sub(&a, p)
            }
        }
        Fun::Atan if real => CBall::real(x.re.atan(p)),
        Fun::Atan if zero(&x.re) => {
            // On the axis the log difference gives an imaginary part
            // log(|(1+y)/(1-y)|)/2 and real part sign(y)*pi/2 past ±i.
            let a = atanh(&x.im, p).ok_or(Retry)?;
            CBall::new(a.im, a.re)
        }
        Fun::Atan => x.atan(p).ok_or(Retry)?,
        Fun::Asinh => asinh(&x, p).ok_or(Retry)?,
        Fun::Atanh if real => atanh(&x.re, p).ok_or(Retry)?,
        Fun::Atanh if zero(&x.re) => CBall::new(Ball::zero(), x.im.atan(p)),
        Fun::Atanh => {
            let one = CBall::real(Ball::one());
            let a = one.add(&x, p).log(p).ok_or(Retry)?;
            let b = one.sub(&x, p).log(p).ok_or(Retry)?;
            a.sub(&b, p).mul_2exp(-1)
        }
        Fun::Acosh if real => {
            let d = x.re.sqr(p).sub(&Ball::one(), p);
            if d.is_negative() {
                CBall::new(Ball::zero(), pi(p).mul_2exp(-1).sub(&asin(&x.re, p).ok_or(Retry)?.re, p))
            } else if d.contains_zero() && !zero(&d) {
                return Err(Retry);
            } else {
                let a = x.re.abs().add(&d.sqrt(p).ok_or(Retry)?, p).log(p).ok_or(Retry)?;
                if x.re.is_negative() { CBall::new(a.neg(), pi(p)) } else { CBall::real(a) }
            }
        }
        Fun::Acosh => {
            // Separate roots preserve the argument on both sides of the cut.
            let one = CBall::real(Ball::one());
            let a = x.add(&one, p).sqrt(p).ok_or(Retry)?;
            let b = x.sub(&one, p).sqrt(p).ok_or(Retry)?;
            x.add(&a.mul(&b, p), p).log(p).ok_or(Retry)?
        }
        Fun::Gamma | Fun::LogGamma if real && x.re.is_positive() => {
            let a = sagebrush_ball::lgamma(&x.re, p).ok_or(Retry)?;
            CBall::real(if *f == Fun::Gamma { a.exp(p).ok_or(Retry)? } else { a })
        }
        Fun::Psi if real && x.re.is_positive() => CBall::real(sagebrush_ball::digamma(&x.re, p).ok_or(Retry)?),
        // A real argument whose enclosure straddles zero (cancellation, as
        // in 1 - cos(10^-12)) is not yet known to be a pole: refine. A
        // later enclosure that proves it positive takes the arms above.
        Fun::Gamma | Fun::LogGamma | Fun::Psi if real && x.re.contains_zero() && !zero(&x.re) => return Err(Retry),
        _ => return Err(Base),
    };
    Ok(z)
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
        Kind::Num(Num::Mp(x)) => p.max(x.m.bits()),
        Kind::Num(Num::Mpc(z)) => p.max(z.re.m.bits()).max(z.im.m.bits()),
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
        Kind::Num(Num::Float(a, b, _)) if a.is_finite() && b.is_finite() =>
            CBall::new(Ball::from_f64_exact(*a).ok_or(Retry)?, Ball::from_f64_exact(*b).ok_or(Retry)?),
        Kind::Num(Num::Mp(a)) if a.sp == crate::mpnum::Sp::Fin => CBall::real(Ball::exact(a.m.clone(), a.e)),
        Kind::Num(Num::Mpc(z)) if z.re.sp == crate::mpnum::Sp::Fin && z.im.sp == crate::mpnum::Sp::Fin =>
            CBall::new(Ball::exact(z.re.m.clone(), z.re.e), Ball::exact(z.im.m.clone(), z.im.e)),
        Kind::Const(Const::Pi) => CBall::real(sagebrush_ball::pi(p)),
        Kind::Const(Const::EulerGamma) => CBall::real(sagebrush_ball::euler_gamma(p)),
        Kind::Const(Const::Log2) => CBall::real(sagebrush_ball::ln2(p)),
        Kind::Const(Const::E) => CBall::real(Ball::one().exp(p).ok_or(Retry)?),
        Kind::Add(v) | Kind::Mul(v) => {
            let mut it = v.iter();
            let mut acc = child(it.next().ok_or(Retry)?)?;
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
                if on_cut(&x) {
                    CBall::new(Ball::zero(), x.re.neg().sqrt(p).ok_or(Retry)?)
                } else {
                    x.sqrt(p).ok_or(Retry)?
                }
            } else if on_cut(&x) {
                child(n)?.mul(&log(&x, p).ok_or(Retry)?, p).exp(p).ok_or(Retry)?
            } else {
                x.pow(&child(n)?, p).ok_or(Retry)?
            }
        }
        Kind::Fun(Fun::Sin | Fun::Cos | Fun::Tan, args) if args.len() == 1 && args[0].is_infinite() =>
            return Err(Miss::Undefined),
        Kind::Fun(Fun::Atanh, args) if args.len() == 1 && matches!(args[0].kind, Kind::Const(Const::Infinity | Const::MinusInfinity)) =>
            CBall::new(Ball::zero(), if args[0].is_const(Const::Infinity) { pi(p).neg() } else { pi(p) }.mul_2exp(-1)),
        Kind::Fun(f, args) if args.len() == 1 => {
            // Check the inverse domain before using the exact composition.
            if let Kind::Fun(g, a) = &args[0].kind {
                if a.len() == 1 && matches!((f, g), (Fun::Tanh, Fun::Atanh) | (Fun::Cosh, Fun::Acosh)) {
                    let x = child(&a[0])?;
                    unary(g, x.clone(), p)?;
                    return Ok(x);
                }
            }
            // At a shift by k*i*pi/2 of a real argument, sinh and cosh
            // are both real for even k and both imaginary for odd k.
            // Their quotient is real in either case. The sum is evaluated
            // here, each term once: twice at every level would take 2^n
            // steps for tanh(1 + tanh(1 + ...)).
            let hyperbolic = matches!(f, Fun::Sinh | Fun::Cosh | Fun::Tanh | Fun::Sech | Fun::Csch | Fun::Coth);
            let (x, odd) = match &args[0].kind {
                Kind::Add(terms) if hyperbolic && !terms.is_empty() => {
                    let (mut sum, mut odd) = (None::<CBall>, Some(false));
                    for t in terms {
                        let x = child(t)?;
                        odd = odd.and_then(|odd| match crate::func::ipi_multiple(t) {
                            Some(q) if q.denom().is_one() => Some(odd),
                            Some(q) => (*q.denom() == 2.into()).then_some(!odd),
                            None => zero(&x.im).then_some(odd),
                        });
                        sum = Some(match sum {
                            Some(s) => s.add(&x, p),
                            None => x,
                        });
                    }
                    let x = sum.ok_or(Retry)?;
                    if !(x.re.is_finite() && x.im.is_finite()) {
                        return Err(Retry);
                    }
                    (x, odd)
                }
                _ => (child(&args[0])?, None),
            };
            let mut value = unary(f, x, p)?;
            // (proved only after the rectangle has excluded any denominator pole)
            if value.re.contains_zero() || value.im.contains_zero() {
                match odd {
                    Some(true) if !matches!(f, Fun::Tanh | Fun::Coth) => value.re = Ball::zero(),
                    Some(_) => value.im = Ball::zero(),
                    None => {}
                }
            }
            value
        }
        _ => return Err(Base),
    };
    if z.re.is_finite() && z.im.is_finite() { Ok(z) } else { Err(Retry) }
}

// Upper bound on the number of terms before collecting like terms.
// Allow only polynomial operations and kernels which commute with
// conjugation. In particular a square root needs a positive real base.
// Count sin and cos twice for the Pythagorean rewrite in simplify_full.
fn expansion(e: &Expr, p: u64, budget: &Budget) -> Option<u64> {
    let cost = |t| expansion(t, p, budget);
    match &e.kind {
        Kind::Num(Num::Exact(a, b)) => {
            let bits = a.numer().bits().max(a.denom().bits()).max(b.numer().bits()).max(b.denom().bits());
            Some(bits.div_ceil(64))
        }
        Kind::Const(_) => Some(1),
        Kind::Add(v) => v.iter().try_fold(0u64, |n, t| n.checked_add(cost(t)?)),
        Kind::Mul(v) => v.iter().try_fold(1u64, |n, t| n.checked_mul(cost(t)?)),
        Kind::Pow(b, n) if b.is_const(Const::E) => cost(n),
        Kind::Pow(b, n) if *n == expr::half() => {
            let terms = cost(b)?;
            let z = eval(b, p, budget).ok()?;
            (zero(&z.im) && z.re.is_positive()).then_some(())?;
            Some(terms)
        }
        Kind::Pow(b, n) => cost(b)?.max(2).checked_pow(n.as_i64()?.try_into().ok()?),
        Kind::Fun(Fun::Sin | Fun::Cos, a) => cost(&a[0])?.checked_mul(2),
        Kind::Fun(Fun::Conjugate, a) => cost(&a[0]),
        _ => None,
    }
}

// For a radical y = a/d, bound the field degree D and the bits B of
// d and every conjugate of the algebraic integer a. For sqrt use
// sqrt(a*d)/d. If y != 0, |Norm(a)| >= 1 implies |y| >= 2^(-B*D).
// No roots, minimal polynomials or large integers are constructed.
fn height(e: &Expr) -> Option<(u64, u64)> {
    match &e.kind {
        Kind::Num(n) => {
            let q = n.as_rat()?;
            Some((1, q.numer().bits().max(q.denom().bits())))
        }
        Kind::Add(v) | Kind::Mul(v) => {
            let carry = u64::from(matches!(e.kind, Kind::Add(_)));
            v.iter().try_fold((1u64, 0u64), |(d, b), t| {
                let (degree, bits) = height(t)?;
                Some((d.checked_mul(degree)?, b.checked_add(bits)?.checked_add(carry)?))
            })
        }
        Kind::Pow(x, n) if *n == expr::half() => {
            let (d, b) = height(x)?;
            Some((d.checked_mul(2)?, b))
        }
        _ => None,
    }
}

fn conjugated(e: &Expr, flip: bool) -> Expr {
    match &e.kind {
        Kind::Fun(Fun::Conjugate, a) => conjugated(&a[0], !flip),
        Kind::Num(_) if flip => expr::fun1(Fun::Conjugate, e),
        _ => expr::map(e, &mut |x| conjugated(x, flip)),
    }
}

fn power_minus_one(e: &Expr) -> Option<&Expr> {
    let Kind::Add(v) = &e.kind else { return None };
    let [a, b] = v.as_slice() else { return None };
    let power = if a.is_minus_one() { b } else if b.is_minus_one() { a } else { return None };
    let Kind::Pow(base, n) = &power.kind else { return None };
    n.as_i64().map(|_| base)
}

fn prove_zero(e: &Expr, z: &mut CBall, p: u64, budget: &Budget) {
    let real = !zero(&z.re) && z.re.contains_zero();
    let imag = !zero(&z.im) && z.im.contains_zero();
    if !real && !imag {
        return;
    }
    // Budget both projections, including pairwise products of terms.
    // If the whole power is too costly, prove b^n - 1 = 0 from b = 1.
    let reserve = |x| {
        let terms = expansion(x, p, budget)?.checked_mul(2)?;
        // Include the tree itself, even for a long product of monomials.
        let size = terms.checked_add(crate::simplify::size(x) as u64)?;
        let pairs = size.checked_mul(size)?;
        let bytes = pairs.checked_mul(std::mem::size_of::<expr::Node>() as u64)?;
        let held = budget.reserve(Some(bytes)).ok()?;
        budget.debit(Some(pairs)).ok()?;
        Some(held)
    };
    let Some(_held) = reserve(e) else {
        if let Some(base) = power_minus_one(e) {
            if let Some(_held) = reserve(base) {
                if crate::simplify::simplify_full(base).is_one() {
                    *z = CBall::zero();
                }
            }
        }
        return;
    };
    let a = conjugated(e, false);
    let b = conjugated(e, true);
    for (needed, x, is_real) in [(real, &mut z.re, true), (imag, &mut z.im, false)] {
        if !needed {
            continue;
        }
        let twice = if is_real { expr::add2(&a, &b) } else { expr::div(&expr::sub(&a, &b), &expr::i()) };
        let y = crate::simplify::simplify_full(&twice);
        let bits = height(&y).and_then(|(d, b)| d.checked_mul(b));
        let top = x.upper_abs().top() + 1; // |2x| < 2^top
        if y.is_zero() || bits.is_some_and(|k| top < 0 && top.unsigned_abs() >= k) {
            *x = Ball::zero();
        }
    }
}

/// "retry" if undecided, a tag for non-finite values and "base" for
/// expressions outside the certified set. Finite results are four exact m * 2^e
/// endpoints, real then imaginary. Hex avoids decimal
/// conversion limits and any intervening floating-point rounding.
pub(crate) fn bounds(e: &Expr, prec: i64, proof: bool) -> Vec<String> {
    if prec < 1 {
        crate::err::value_error("working precision outside the ball arithmetic range");
    }
    // Non-finite atoms and exact poles have no finite digits to round.
    let pole = |x: &Expr| matches!(&x.kind, Kind::Fun(Fun::Atanh, a) if a.len() == 1 && a[0].is_one());
    let special = match &e.kind {
        Kind::Const(Const::Infinity) => Some("inf"),
        Kind::Const(Const::MinusInfinity) => Some("-inf"),
        Kind::Const(Const::Undefined) => Some("nan"),
        Kind::Num(Num::Float(a, b, _)) if !a.is_finite() && *b == 0.0 =>
            Some(if a.is_nan() { "nan" } else if a.is_sign_negative() { "-inf" } else { "inf" }),
        Kind::Fun(Fun::Acosh, a) if a.len() == 1 && a[0].is_infinite() => Some("inf"),
        Kind::Mul(v) if v.len() == 2 && v[0].is_minus_one() && pole(&v[1]) => Some("-inf"),
        _ if pole(e) => Some("inf"),
        _ => None,
    };
    if let Some(tag) = special {
        return vec![tag.into()];
    }
    if needs_base(e) {
        return vec!["base".into()];
    }
    let budget = Budget::default();
    let p = (prec as u64).min(sagebrush_ball::PREC_MAX);
    // Shared scratch for the elementary functions and the endpoint wire.
    let _scratch = budget.reserve(Some(128 * (64 + p.div_ceil(8)))).unwrap_or_else(|e| refuse(e));
    match eval(e, p, &budget) {
        Ok(mut z) => {
            if proof {
                prove_zero(e, &mut z, p, &budget);
            }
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
        Err(Base) => vec!["base".into()],
        Err(Miss::Undefined) => vec![if matches!(e.kind, Kind::Mul(_)) { "complex_nan" } else { "nan" }.into()],
        Err(Retry) => vec!["retry".into()],
    }
}
