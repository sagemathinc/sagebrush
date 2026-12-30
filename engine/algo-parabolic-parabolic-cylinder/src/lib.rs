//! Parabolic cylinder functions of real order and argument: U(a, x), V(a, x), D_v(x) = U(-v - 1/2, x),
//! V_v(x) = V(-v - 1/2, x), W(a, x), each with its derivative in x, and sequences over orders.
//!
//! Every value comes with a bound for its error, computed with the value, and a status; a value is `Ok` only
//! if the bound is below 0.51 units in the last place.  See SPEC.md.


mod chain;
mod consts;
mod expand;
mod num;
mod pair;
mod seq;
mod tables;

use chain::*;
use expand::Pt;
use num::*;
use sagebrush_ball::Ball;

pub use seq::{pcfd_int_c, pcfd_int_c_into, pcfd_seq, pcfd_seq_into, pcfd_seq_with, pcfvv_seq, pcfvv_seq_into, pcfvv_seq_with, CEval, CPair, Halt};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// accurate to within 0.51 ulp
    Ok,
    /// |f| is above the largest double; the sign is certain
    Overflow,
    /// |f| is below 2^-1022: the value is subnormal or 0, and right to within err
    Underflow,
    /// not defined, or outside the range of SPEC.md: NaN
    Domain,
    /// the best value found, whose bound is larger than asked
    Inaccurate,
    /// no value within the budget: NaN
    Failed,
}

/// Limits on the work of one call.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Options {
    /// terms of all Taylor steps of one attempt (at most 10^8)
    pub max_steps: u64,
    /// the largest precision in bits (at least 128, at most 4000)
    pub max_bits: u64,
    /// mant and exp accurate too when the double overflows or underflows (`Inaccurate` if they are not); else work
    /// stops once that is certain
    pub scaled: bool,
}
impl Default for Options {
    fn default() -> Self {
        Options { max_steps: 1_000_000, max_bits: 4000, scaled: false }
    }
}

/// A result: value = mant 2^exp rounded once.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Eval {
    pub value: f64,
    /// |value - f| <= err (infinite for every infinite value)
    pub err: f64,
    pub status: Status,
    /// the value without overflow or underflow: mant 2^exp, 1/2 <= |mant| <= 1, or 0 (NaN for a NaN; for U, V, D
    /// and V_v at |x| > 10^9 only 0 or an infinity: SPEC.md, "Far out")
    pub mant: f64,
    pub exp: i64,
    /// |mant 2^exp - f| <= mant_err 2^exp
    pub mant_err: f64,
}

/// A function and its derivative in x.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pair {
    pub f: Eval,
    pub d: Eval,
    /// bits of the arithmetic used: 100 (double-double) or the balls' precision; 0 for special values
    pub bits: u64,
    /// terms used in all attempts
    pub steps: u64,
}

/// v = m 2^e, 1/2 <= |m| < 1
fn split(v: f64) -> (f64, i64) {
    if v == 0.0 || !v.is_finite() {
        return (v, 0);
    }
    let (w, b) = if v.abs() < f64::MIN_POSITIVE { (v * 18014398509481984.0, -54) } else { (v, 0) };
    let e = ((w.to_bits() >> 52) & 0x7ff) as i64 - 1022;
    (f64::from_bits((w.to_bits() & !(0x7ff << 52)) | (1022 << 52)), e + b)
}

/// m 2^e, known to r 2^e: (the double, a bound for its error, the mantissa in [1/2, 1), its exponent, its
/// bound).  Every bound is rounded up, also where it is subnormal; an infinite double has an infinite one.
/// An m more than 2^1000 times smaller than r is taken as 0: r in units of m would overflow.
fn finish(m: f64, e: i64, r: f64) -> (f64, f64, f64, i64, f64) {
    let (m, r) = if m != 0.0 && lg(r) - lg(m.abs()) > 1000.0 { (0.0, r * (1.0 + 1e-15)) } else { (m, r) };
    let (q, k) = split(m);
    let ke = k.saturating_add(e);
    let v = ldexp(q, ke);
    let mr = if r == 0.0 { 0.0 } else { ldexp_up(r, -k) * (1.0 + 1e-15) };
    // (what the rounding to a subnormal double, or to 0, adds)
    let lost = if v.abs() < f64::MIN_POSITIVE && ldexp(v, ke.saturating_neg()) != q { 5e-324 } else { 0.0 };
    let err = if v.is_infinite() { f64::INFINITY } else { ldexp_up(mr, ke) + lost };
    (v, err, q, ke, mr)
}

fn special(v: f64, status: Status) -> Eval {
    let (m, e) = split(v);
    let err = if v.is_finite() && status == Status::Ok { 0.0 } else { f64::INFINITY };
    Eval { value: v, err, status, mant: m, exp: e, mant_err: err }
}
fn both(f: Eval, d: Eval) -> Pair {
    Pair { f, d, bits: 0, steps: 0 }
}
fn nan(status: Status) -> Pair {
    both(special(f64::NAN, status), special(f64::NAN, status))
}

/// bits wanted (the value then rounds to within 0.51 ulp)
const WANT: f64 = 60.0;
/// SPEC.md, "Range"
const MAX_ORDER: f64 = 1e15;
const MAX_X: f64 = 1e9;
const MAX_X_W: f64 = 1e150;

/// Is the double certainly infinite (more than 2^1030), or below 2^-1100?
fn settled<R: Re>(r: &Sc<R>) -> bool {
    let l = r.v.size().lg() + r.e as f64;
    r.v.ok() && (l < -1110.0 || r.v.bits() >= 3.0 && l > 1032.0)
}
fn good<R: Re>(r: &Sc<R>, o: &Options) -> bool {
    r.v.bits() >= WANT || !o.scaled && settled(r)
}

/// `scaled`: a value outside the doubles' range is `Overflow` or `Underflow` only if `mant` is accurate, too.
fn eval<R: Re>(x: &Sc<R>, scaled: bool) -> Eval {
    let bits = x.v.bits();
    let (m, k, r) = x.v.out();
    if !x.v.ok() || !r.is_finite() || !m.is_finite() {
        return special(f64::NAN, Status::Failed);
    }
    let (value, err, mant, exp, mant_err) = finish(m, k.saturating_add(x.e), r);
    let l = lg(mant.abs() + mant_err) + exp as f64;
    // (the double is certainly infinite, whatever is known of `mant`)
    let over = bits >= 3.0 && l > 1032.0;
    let status = if scaled && bits < WANT {
        Status::Inaccurate
    } else if l < -1100.0 && mant_err > 0.0 {
        Status::Underflow
    } else if over {
        Status::Overflow
    } else if bits < WANT {
        Status::Inaccurate
    } else if value.is_infinite() {
        Status::Overflow
    } else if value.abs() < f64::MIN_POSITIVE && mant != 0.0 {
        Status::Underflow
    } else {
        Status::Ok
    };
    if value.is_infinite() && status != Status::Overflow && !over || mant_err.is_infinite() || value.is_nan() {
        return special(f64::NAN, Status::Failed);
    }
    Eval { value, err, status, mant, exp, mant_err }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Fun {
    U,
    V,
    W,
}

/// The function's value and derivative at x, by one route (`second`: by the reflection formula).
fn attempt<R: Re>(f: Fun, par: Par, x: f64, second: bool, p: u64, w: &mut Work) -> Option<(Sc<R>, Sc<R>)> {
    let j = Job::<R>::new(par, if f == Fun::W { -1.0 } else { 1.0 }, p);
    let ax = x.abs();
    if !second {
        if let Some(r) = j.tiny(f as u8, x) {
            return Some(r);
        }
    }
    let r = match (f, x < 0.0, second) {
        (Fun::W, neg, false) => j.w(ax, neg, w),
        (Fun::U, false, false) => j.u(ax, w),
        (Fun::V, false, false) => j.v(ax, w),
        (Fun::U, true, false) => j.u_minus(ax, w),
        (Fun::V, true, false) => j.v_minus(ax, w),
        (Fun::U, true, true) => j.u_reflected(ax, w),
        (Fun::V, true, true) => j.v_reflected(ax, w),
        _ => None,
    }?;
    let r = if x < 0.0 { r.turned() } else { r };
    r.ok().then(|| (r.y(), r.d()))
}

/// Bits that one route gives, the lesser of the two values'.
fn bits_of<R: Re>(r: &(Sc<R>, Sc<R>), o: &Options) -> f64 {
    let b = |s: &Sc<R>| if good(s, o) { 1e9 } else { s.v.bits() };
    b(&r.0).min(b(&r.1))
}

/// The better of the two attempts for each of f and f'.
struct Best {
    f: Eval,
    d: Eval,
    bits: u64,
}
fn better(a: Eval, b: Eval) -> Eval {
    let rank = |e: &Eval| match e.status {
        Status::Ok => 3,
        Status::Overflow | Status::Underflow => 2,
        Status::Inaccurate => 1,
        _ => 0,
    };
    if rank(&b) > rank(&a) || rank(&b) == rank(&a) && b.mant_err / b.mant.abs() < a.mant_err / a.mant.abs() { b } else { a }
}

fn drive(f: Fun, par: Par, x: f64, o: &Options) -> Pair {
    let a = par.about();
    // the reflection formula serves where a solution grows, x < 0
    let routes: &[bool] = if x < 0.0 && f != Fun::W && x * x + 4.0 * a > 0.0 {
        // (the direct way is right unless the growing part has a small coefficient; then the other one is)
        if a < 0.0 && f == Fun::U { &[true, false] } else { &[false, true] }
    } else {
        &[false]
    };
    let max = o.max_steps.min(100_000_000);
    let mut used = 0;
    let mut best: Option<Best> = None;
    let keep = |best: &mut Option<Best>, f: Eval, d: Eval, bits: u64| {
        *best = Some(match best.take() {
            None => Best { f, d, bits },
            Some(b) => Best { f: better(b.f, f), d: better(b.d, d), bits: b.bits.max(bits) },
        });
    };
    let mut done = false;
    for &s in routes {
        let mut w = Work { max, used: 0 };
        let r = attempt::<E>(f, par, x, s, 100, &mut w);
        used += w.used;
        if let Some(r) = r {
            keep(&mut best, eval(&r.0, o.scaled), eval(&r.1, o.scaled), 100);
            if bits_of(&r, o) >= WANT {
                done = true;
                break;
            }
        }
    }
    let top = o.max_bits.clamp(128, 4000);
    let mut p = 128u64;
    let mut zero = false;
    // (work in balls: terms times (bits + 500), over all attempts)
    let mut left = max.saturating_mul(1000);
    while !done {
        let mut lack = f64::INFINITY;
        for &s in routes {
            let mut w = Work { max: max.min(left / (p + 500)), used: 0 };
            let r = attempt::<Ball>(f, par, x, s, p, &mut w);
            used += w.used;
            left = left.saturating_sub(w.used * (p + 500));
            if let Some(r) = r {
                keep(&mut best, eval(&r.0, o.scaled), eval(&r.1, o.scaled), p);
                let b = bits_of(&r, o);
                if b >= WANT {
                    done = true;
                    break;
                }
                if b > 4.0 {
                    lack = lack.min(WANT - b);
                }
            }
        }
        if done || p >= top || left < 100 * (p + 500) {
            break;
        }
        if p == 128 {
            zero = exact_zero(f, par, x);
            // (f' is not 0: it has its bits, or gets them in the next round)
            if zero && best.as_ref().is_some_and(|b| b.d.status == Status::Ok) {
                break;
            }
        }
        p = (p + if lack < 1e9 { (lack as u64 + 24).max(p / 4) } else { p }).min(top);
    }
    let mut r = match best {
        Some(b) => Pair { f: b.f, d: b.d, bits: b.bits, steps: used },
        None => Pair { steps: used, ..nan(Status::Failed) },
    };
    if zero {
        r.f = special(0.0, Status::Ok);
    }
    r
}

/// Is it D_2(+-1) = 0?  The only zero of a D_n or D_n' at an integer x with 0 < |x| <= 100 for n <= 2000
/// (scripts/zeros.py; SPEC.md, "Zeros").
fn exact_zero(f: Fun, par: Par, x: f64) -> bool {
    let (h, l) = pair::two_sum(-par.u, -par.h - 0.5);
    f == Fun::U && l == 0.0 && h == 2.0 && x.abs() == 1.0
}

/// The value 0 for a number below e^-10^17, and an infinity for one above e^(10^17)
fn faint() -> Eval {
    Eval { value: 0.0, err: 5e-324, status: Status::Underflow, mant: 0.0, exp: -100_000_000_000_000_000, mant_err: 1.0 }
}
fn huge(s: f64) -> Eval {
    special(s * f64::INFINITY, Status::Overflow)
}

/// the sign of Gamma(t)^-1 for the exact t = par + c, or 0 at a pole
fn sign_rgamma(par: Par, c: f64) -> f64 {
    let (h, l) = pair::two_sum(par.u, par.h + c);
    if h > 0.0 || h == 0.0 && l > 0.0 {
        return 1.0;
    }
    if h.fract() == 0.0 && l == 0.0 {
        return 0.0;
    }
    let f = if h.fract() == 0.0 && l < 0.0 { h - 1.0 } else { h.floor() };
    if f % 2.0 == 0.0 { 1.0 } else { -1.0 }
}
/// the sign of sin(pi t), 0 at an integer
fn sign_sinpi(par: Par) -> f64 {
    let (h, l) = pair::two_sum(par.u, par.h);
    if h.fract() == 0.0 && l == 0.0 {
        return 0.0;
    }
    let f = if h.fract() == 0.0 && l < 0.0 { h - 1.0 } else { h.floor() };
    if f % 2.0 == 0.0 { 1.0 } else { -1.0 }
}

/// U or V for |x| > 10^9 (SPEC.md, "Far out")
fn far(f: Fun, par: Par, x: f64) -> Pair {
    let up = match (f, x > 0.0) {
        (Fun::U, true) => 0.0,
        (Fun::V, true) => 1.0,
        (Fun::U, false) => sign_rgamma(par, 0.5),
        _ => sign_sinpi(par),
    };
    if up == 0.0 { both(faint(), faint()) } else { both(huge(up), huge(if x > 0.0 { up } else { -up })) }
}

fn run(f: Fun, par: Par, x: f64, o: &Options) -> Pair {
    sagebrush_interrupt::check();
    let a = par.about();
    if a.is_nan() || x.is_nan() || a.abs() > MAX_ORDER {
        return nan(Status::Domain);
    }
    if f == Fun::W {
        if x.is_infinite() {
            // W tends to 0, its derivative has no limit
            return both(special(0.0, Status::Ok), special(f64::NAN, Status::Domain));
        }
        if x.abs() > MAX_X_W {
            return nan(Status::Domain);
        }
    } else if x.abs() > MAX_X {
        return far(f, par, x);
    }
    drive(f, par, x, o)
}

/// U(a, x) and U'(a, x)
pub fn pcfu(a: f64, x: f64) -> Pair {
    pcfu_with(a, x, &Options::default())
}
pub fn pcfu_with(a: f64, x: f64, o: &Options) -> Pair {
    run(Fun::U, Par { u: a, h: 0.0 }, x, o)
}
/// V(a, x) and V'(a, x)
pub fn pcfv(a: f64, x: f64) -> Pair {
    pcfv_with(a, x, &Options::default())
}
pub fn pcfv_with(a: f64, x: f64, o: &Options) -> Pair {
    run(Fun::V, Par { u: a, h: 0.0 }, x, o)
}
/// W(a, x) and W'(a, x)
pub fn pcfw(a: f64, x: f64) -> Pair {
    pcfw_with(a, x, &Options::default())
}
pub fn pcfw_with(a: f64, x: f64, o: &Options) -> Pair {
    run(Fun::W, Par { u: a, h: 0.0 }, x, o)
}
/// D_v(x) = U(-v - 1/2, x) and its derivative: SciPy's pbdv
pub fn pcfd(v: f64, x: f64) -> Pair {
    pcfd_with(v, x, &Options::default())
}
pub fn pcfd_with(v: f64, x: f64, o: &Options) -> Pair {
    run(Fun::U, Par { u: -v, h: -0.5 }, x, o)
}
/// V_v(x) = V(-v - 1/2, x) and its derivative: SciPy's pbvv
pub fn pcfvv(v: f64, x: f64) -> Pair {
    pcfvv_with(v, x, &Options::default())
}
pub fn pcfvv_with(v: f64, x: f64, o: &Options) -> Pair {
    run(Fun::V, Par { u: -v, h: -0.5 }, x, o)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// (value, err, mantissa, exponent, its bound); also where an exact number falls between two subnormal doubles
    #[test]
    fn results_from_mantissas() {
        assert_eq!(finish(0.75, 3, 0.0), (6.0, 0.0, 0.75, 3, 0.0));
        assert_eq!(finish(3.0, -1, 0.0), (1.5, 0.0, 0.75, 1, 0.0));
        let tiny = f64::from_bits(1);
        // 3/4 of the least double is rounded to it, 1/4 to 0
        assert_eq!(finish(0.75, -1074, 0.0), (tiny, tiny, 0.75, -1074, 0.0));
        assert_eq!(finish(0.5, -1075, 0.0), (0.0, tiny, 0.5, -1075, 0.0));
        let (v, err, m, e, r) = finish(-1.25, 10, 1e-20);
        assert_eq!((v, m, e), (-1280.0, -0.625, 11));
        assert!(r >= 0.5e-20 && r < 0.51e-20 && err >= 1.024e-17 && err < 1.03e-17, "{err} {r}");
    }
}
