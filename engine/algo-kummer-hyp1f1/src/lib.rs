//! Confluent hypergeometric functions: Kummer's M(a, b, z) = 1F1(a; b; z), Tricomi's U(a, b, z) and
//! 0F1(b; z), for double parameters a, b and a real or complex double z.
//!
//! Every value comes with a bound for its error, computed with the value (enclosures: num.rs), and a
//! status; a value is `Ok` only if the bound is below 0.51 units in the last place (complex: 1.1 x
//! 2^-53 of the absolute value, for the two parts together).  See SPEC.md.

mod consts;
mod methods;
mod num;
mod pair;

use methods::*;
use num::*;
use sagebrush_ball::Ball;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// accurate to the stated bound
    Ok,
    /// the double is +-infinity, certainly; mant and exp are as good as mant_err says
    Overflow,
    /// the double is subnormal or 0, and right to within err; mant and exp are as good as mant_err says
    Underflow,
    /// a pole or an infinite limit: b = 0, -1, ... for M and 0F1, z = 0 for U
    Pole,
    /// not defined there (NaN, an infinite parameter, U on the cut asked as a real number)
    Domain,
    /// the best value found, whose bound `err` is larger than asked
    Inaccurate,
    /// no value within the budget: NaN
    Failed,
    /// `Options.stop` asked to stop: NaN
    Stopped,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Method {
    /// a special value or a limit
    Special,
    /// the power series
    Series,
    /// e^z times the power series at -z (Kummer's transformation)
    Kummer,
    /// expansions for large z
    Large,
    /// the trapezoidal rule on an integral
    Quadrature,
    /// U from two power series
    Connection,
    /// U as a finite sum
    Finite,
}

/// Limits on the work of one call, the caller's: a refusal that larger ones may cure says so (`limited`).
#[derive(Clone, Copy, Debug)]
pub struct Options {
    /// steps (terms, nodes) of one attempt in multiple precision; the work of all attempts together is held to 3000 times that,
    /// in bits of series terms
    pub max_steps: u64,
    /// the largest precision in bits (at least 128)
    pub max_bits: u64,
    /// mant and exp accurate too when the double overflows or underflows, if the budget allows; else work stops
    /// once that is certain, and mant_err says how good they are.  A run with one setting can be refused where
    /// the other is not (rare): after a refusal ask with the other one too.
    pub scaled: bool,
    /// asked every so often, at least every few milliseconds: true ends the call with `Status::Stopped`
    pub stop: Option<fn() -> bool>,
}
impl Default for Options {
    fn default() -> Self {
        Options { max_steps: 200_000, max_bits: 12_000, scaled: false, stop: None }
    }
}

/// A real result: value = mant 2^exp rounded once.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Eval {
    pub value: f64,
    /// |value - f| <= err (infinite when there is no finite bound, so for every infinite value)
    pub err: f64,
    pub status: Status,
    /// the value without overflow or underflow: mant 2^exp, 1/2 <= |mant| <= 1, or 0 (infinite if only the overflow is known)
    pub mant: f64,
    pub exp: i64,
    /// |mant 2^exp - f| <= mant_err 2^exp
    pub mant_err: f64,
    pub method: Method,
    /// bits of the arithmetic used: 100 (double-double) or the ball precision; 0 for special values
    pub bits: u64,
    /// terms and nodes used in all attempts
    pub steps: u64,
    /// refused, but larger `max_steps` and `max_bits` may give the value
    pub limited: bool,
}

/// A complex result: (re + i im) = (mant.0 + i mant.1) 2^exp.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EvalC {
    pub re: f64,
    pub im: f64,
    /// |re - Re f| <= err.0, |im - Im f| <= err.1.  In an `Overflow` a part of which only mant is known has the
    /// value NaN and the bound inf
    pub err: (f64, f64),
    pub status: Status,
    pub mant: (f64, f64),
    pub exp: i64,
    /// |mant.0 2^exp - Re f| <= mant_err.0 2^exp, |mant.1 2^exp - Im f| <= mant_err.1 2^exp
    pub mant_err: (f64, f64),
    pub method: Method,
    pub bits: u64,
    pub steps: u64,
    pub limited: bool,
}

fn special(v: f64, status: Status) -> Eval {
    let (m, e) = split(v);
    let err = if v.is_finite() && status == Status::Ok { 0.0 } else { f64::INFINITY };
    Eval { value: v, err, status, mant: m, exp: e, mant_err: err, method: Method::Special, bits: 0, steps: 0, limited: false }
}
fn nan() -> Eval {
    special(f64::NAN, Status::Domain)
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
fn cx(e: Eval) -> EvalC {
    let im = if e.value.is_nan() { f64::NAN } else { 0.0 };
    EvalC { re: e.value, im, err: (e.err, if e.value.is_nan() { f64::INFINITY } else { 0.0 }), status: e.status, mant: (e.mant, im), exp: e.exp, mant_err: (e.mant_err, if e.value.is_nan() { f64::INFINITY } else { 0.0 }), method: e.method, bits: e.bits, steps: e.steps, limited: e.limited }
}
fn conj(mut e: EvalC) -> EvalC {
    e.im = -e.im;
    e.mant.1 = -e.mant.1;
    e
}

/// the integer value of a - b (+ 1), if it is one: exactly
fn int_diff(a: f64, b: f64, plus: f64) -> Option<f64> {
    let s = a - b;
    let t = s - a;
    let e = (a - (s - t)) + (-b - t);
    if s.fract() == 0.0 && e.fract() == 0.0 { Some(s + e + plus) } else { None }
}
/// x = -m for an integer m >= 0
fn neg_int(x: f64) -> Option<u64> {
    (x <= 0.0 && x.fract() == 0.0).then(|| (-x).min(1e18) as u64)
}
/// the sign of Gamma(b - a) with the exact difference, not a pole
fn sgn_gamma_diff(b: f64, a: f64) -> f64 {
    // b - a = s + e, e below half a unit of s: an integer s decides nothing without e
    let s = b - a;
    let t = s - b;
    let e = (b - (s - t)) + (-a - t);
    if s > 0.0 || s == 0.0 && e > 0.0 {
        return 1.0;
    }
    let f = if s.fract() == 0.0 && e < 0.0 { s - 1.0 } else { s.floor() };
    if f % 2.0 == 0.0 { 1.0 } else { -1.0 }
}
/// the sign of Gamma(x), x not a pole
fn sgn_gamma(x: f64) -> f64 {
    if x > 0.0 || x.floor() % 2.0 == 0.0 { 1.0 } else { -1.0 }
}

/// bits wanted (the value then rounds to within 0.51 ulp)
const WANT: f64 = 60.0;
/// Bits of a factor that multiplies a finished sum.  More would not make the product better than WANT asks, and an exponential
/// of 24000 bits takes a second, in which nobody asks whether to stop.
const FACTOR_BITS: u64 = 256;

/// with the feature `trace`: every attempt, on stderr
#[allow(unused_variables)]
fn trace(m: Method, p: u64, bits: f64, steps: u64) {
    #[cfg(feature = "trace")]
    eprintln!("{m:?} at {p} bits: {bits:.1} accurate, {steps} steps");
}

/// The expansions for large z are worth no more terms than this; a node of a quadrature in balls costs 0.1 ms
/// and more, so its number shrinks with the precision.
/// (In proportion to max_steps: these are choices of what to try first, no bounds of the methods.)
fn cap(m: Method, p: u64, max_steps: u64) -> u64 {
    match m {
        Method::Large => (max_steps / 10).max(20_000),
        Method::Quadrature if p > 100 => max_steps.max(200_000).saturating_mul(25) / 2 / p,
        _ => u64::MAX,
    }
}

/// What a call has used, and why it ended.
#[derive(Clone, Copy, Default)]
struct Spent {
    steps: u64,
    /// a method was left out, or cut short, by the limits of `Options`
    limited: bool,
    stopped: bool,
}

struct Best<V> {
    v: Option<Sc<V>>,
    bits: f64,
    method: Method,
    prec: u64,
}

/// Is the double certainly +-infinity (more than 2^1030) or 0 (less than 2^-1100)?
fn settled<V: Val>(r: &Sc<V>, bits: f64) -> bool {
    let l = r.v.size().lg() + r.e as f64;
    r.v.ok() && (l < -1110.0 || !V::PARTS && bits >= 3.0 && l > 1032.0)
}

/// An exponent past 10^9: not worth the bits even when `scaled` asks for them.
fn remote<V: Val>(r: &Sc<V>) -> bool {
    (r.v.size().lg() + r.e as f64).abs() > 1e9
}

/// Runs the methods in order in double-double, then in balls at growing precision; returns the first
/// result with WANT bits, else the most accurate one; None if `zero`, asked once when 128 bits were not
/// enough, finds that the value is exactly 0.
fn drive<V: Val, W: Val>(
    methods: &[Method],
    o: &Options,
    n: &mut Spent,
    zero: impl Fn(&mut Work) -> bool,
    fast: impl Fn(Method, u64, u64, &mut Work) -> Option<Sc<V>>,
    slow: impl Fn(Method, u64, u64, &mut Work) -> Option<Sc<W>>,
) -> Option<(Best<V>, Best<W>)> {
    let mut f = Best { v: None, bits: f64::NEG_INFINITY, method: Method::Special, prec: 100 };
    let mut s = Best { v: None, bits: f64::NEG_INFINITY, method: Method::Special, prec: 0 };
    // one call's work in balls, in bits of series terms (a few ns each)
    let all = o.max_steps.saturating_mul(3000);
    for &m in methods {
        let mut w = Work::new(o.max_steps.min(100_000).min(cap(m, 100, o.max_steps)), all, 100, o.stop);
        let mut r = fast(m, 100, 74, &mut w);
        // (quadrature that lost a little to cancellation: once more with a finer step)
        if m == Method::Quadrature && r.as_ref().is_some_and(|r| r.v.bits() < WANT && r.v.bits() > WANT - 22.0) {
            r = fast(m, 100, 94, &mut w);
        }
        n.steps += w.used;
        if w.stopped {
            n.stopped = true;
            return Some((f, s));
        }
        if let Some(r) = r {
            let b = r.v.bits();
            trace(m, 100, b, w.used);
            if b > f.bits || f.v.is_none() {
                f = Best { v: Some(r), bits: b, method: m, prec: 100 };
            }
            if b >= WANT || f.v.as_ref().is_some_and(|v| settled(v, f.bits) && (!o.scaled || remote(v))) {
                return Some((f, s));
            }
        }
    }
    // (the arithmetic's own bound, with room for its guard bits)
    let top = o.max_bits.clamp(128, sagebrush_ball::PREC_MAX / 4);
    let max_steps = o.max_steps;
    let mut live: Vec<(Method, f64)> = methods.iter().map(|&m| (m, f64::NEG_INFINITY)).collect();
    let mut left = all;
    let mut p = 128u64;
    while !live.is_empty() {
        let mut next = u64::MAX;
        let mut keep = Vec::new();
        for (m, before) in live {
            // (steps times bits: the work of one attempt is bounded too)
            let weight = if m == Method::Quadrature { p * if W::PARTS { 2160 } else { 216 } } else { (p + 1600) * if W::PARTS { 2 } else { 1 } };
            // (nodes are dear: when power series can do it too, a quadrature gets half of what is left)
            let share = if m == Method::Quadrature && methods.contains(&Method::Connection) { 2 } else { 1 };
            let mut w = Work::new(max_steps.min(max_steps.saturating_mul(1200) / p).min(cap(m, p, max_steps)).min(left / weight / share), all, p, o.stop);
            let r = slow(m, p, p - 48, &mut w);
            left = left.saturating_sub(w.used.saturating_mul(weight)).saturating_sub(w.light);
            n.steps += w.used;
            n.limited |= w.limited;
            if w.stopped {
                n.stopped = true;
                return Some((f, s));
            }
            let Some(r) = r else {
                // (given up for lack of bits: again with twice as many)
                if w.short && p < GAMMA_BITS {
                    next = next.min(2 * p);
                    keep.push((m, before));
                }
                continue;
            };
            let b = r.v.bits();
            trace(m, p, b, w.used);
            if b > s.bits || s.v.is_none() {
                s = Best { v: Some(r), bits: b, method: m, prec: p };
            }
            if b >= WANT || s.v.as_ref().is_some_and(|v| settled(v, s.bits) && (!o.scaled || remote(v))) {
                return Some((f, s));
            }
            // (no bound at all, at a precision that would hold any two doubles' sum)
            if b == f64::NEG_INFINITY && p > 2300 {
                continue;
            }
            // an expansion that more bits did not help is at its limit (not before some bits are right:
            // 1/Gamma beside a pole needs its bits first)
            if m == Method::Large && b > 8.0 && before > f64::NEG_INFINITY && b < before + 8.0 {
                continue;
            }
            let lack = if b > 8.0 { ((WANT - b) as u64 + 24).max(p / 4) } else { p };
            next = next.min(p + lack);
            keep.push((m, b));
        }
        if p == 128 {
            let mut w = Work::new(max_steps, all, u64::MAX, o.stop);
            let is = zero(&mut w);
            n.limited |= w.limited;
            n.stopped |= w.stopped;
            if is {
                return None;
            }
            if n.stopped {
                return Some((f, s));
            }
        }
        // (once one method is known to get there, the hopeless ones are left out; an expansion may stop short, and
        // a quadrature may become too dear where the cheap series in Connection would only need more bits)
        let sure = keep.iter().any(|k| k.1 > 8.0 && k.0 != Method::Large);
        keep.retain(|k| !sure || k.1 > 8.0 || k.0 == Method::Connection);
        live = keep;
        if p >= top {
            n.limited |= !live.is_empty() && top < sagebrush_ball::PREC_MAX / 4;
            break;
        }
        // (one rung just below the end of log Gamma's range)
        let next = if p < GAMMA_BITS - 100 && next > GAMMA_BITS && next != u64::MAX { GAMMA_BITS - 100 } else { next };
        p = next.min(top).max(p + 1);
        if next == u64::MAX {
            break;
        }
    }
    Some((f, s))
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

fn pack(f: Best<E>, s: Best<Ball>, n: Spent) -> Eval {
    let e = pack_any(f, s, n.steps);
    let refused = matches!(e.status, Status::Inaccurate | Status::Failed);
    if n.stopped { Eval { steps: n.steps, ..special(f64::NAN, Status::Stopped) } } else { Eval { limited: refused && n.limited, ..e } }
}
fn pack_any(f: Best<E>, s: Best<Ball>, steps: u64) -> Eval {
    let (x, method, bits, prec) = if s.bits > f.bits || f.v.is_none() {
        match s.v {
            Some(v) => ((v.v.out(), v.e), s.method, s.bits, s.prec),
            None => return Eval { steps, ..special(f64::NAN, Status::Failed) },
        }
    } else {
        let v = f.v.unwrap_or(Sc { v: E::bad(), e: 0 });
        ((v.v.out(), v.e), f.method, f.bits, f.prec)
    };
    let ((m, k, r), e) = x;
    let (value, err, mant, exp, mant_err) = finish(m, k.saturating_add(e), r);
    if !err.is_finite() && !(value.is_infinite() && bits >= 3.0) || !mant_err.is_finite() || value.is_nan() {
        return Eval { steps, ..special(f64::NAN, Status::Failed) };
    }
    let l = lg(mant.abs() + mant_err) + exp as f64;
    let status = if l < -1100.0 && mant_err > 0.0 {
        Status::Underflow
    } else if bits >= 3.0 && l > 1032.0 {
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
    Eval { value, err, status, mant, exp, mant_err, method, bits: prec, steps, limited: false }
}

fn pack_c(f: Best<C<E>>, s: Best<C<Ball>>, n: Spent) -> EvalC {
    let e = pack_c_any(f, s, n.steps);
    let refused = matches!(e.status, Status::Inaccurate | Status::Failed);
    if n.stopped { cx(Eval { steps: n.steps, ..special(f64::NAN, Status::Stopped) }) } else { EvalC { limited: refused && n.limited, ..e } }
}
fn pack_c_any(f: Best<C<E>>, s: Best<C<Ball>>, steps: u64) -> EvalC {
    let failed = EvalC { steps, ..cx(special(f64::NAN, Status::Failed)) };
    let (re, im, e, method, bits, prec) = if s.bits > f.bits || f.v.is_none() {
        match s.v {
            Some(v) => (v.v.re.out(), v.v.im.out(), v.e, s.method, s.bits, s.prec),
            None => return failed,
        }
    } else {
        match f.v {
            Some(v) => (v.v.re.out(), v.v.im.out(), v.e, f.method, f.bits, f.prec),
            None => return failed,
        }
    };
    let (vr, er, mr, kr, qr) = finish(re.0, re.1.saturating_add(e), re.2);
    let (vi, ei, mi, ki, qi) = finish(im.0, im.1.saturating_add(e), im.2);
    if !(qr.is_finite() && qi.is_finite()) || vr.is_nan() || vi.is_nan() || !(er.is_finite() && ei.is_finite()) && !((vr.is_infinite() || vi.is_infinite()) && bits >= 3.0) {
        return failed;
    }
    // (one exponent for both parts: the larger; a part that is only a bound has the bound's)
    let top = |m: f64, k: i64, q: f64| if m != 0.0 { k } else if q > 0.0 { k.saturating_add(lg(q).ceil() as i64) } else { i64::MIN };
    let exp = match top(mr, kr, qr).max(top(mi, ki, qi)) { i64::MIN => 0, e => e };
    let part = |m: f64, k: i64, q: f64| {
        let d = k.saturating_sub(exp);
        let v = ldexp(m, d);
        (v, ldexp_up(q, d) + if ldexp(v, d.saturating_neg()) != m { 5e-324 } else { 0.0 })
    };
    let ((mr, qr), (mi, qi)) = (part(mr, kr, qr), part(mi, ki, qi));
    let mant = (mr, mi);
    // (an infinity must be certain: the part's bound leaves its sign, and its size but for 10^-12 of it; with no
    // finite bound and no certain infinity nothing is known of the double, and it is NaN)
    let infinite = vr.is_infinite() || vi.is_infinite();
    let sure = |v: f64, err: f64, m: f64, q: f64| {
        if err.is_finite() || v.is_infinite() && ldexp((m.abs() - q) * (1.0 + 1e-12), exp).is_infinite() && m.abs() > q { v } else { f64::NAN }
    };
    let (vr, vi) = (sure(vr, er, mr, qr), sure(vi, ei, mi, qi));
    let l = lg(mr.abs() + mi.abs() + qr + qi) + exp as f64;
    let status = if l < -1100.0 && qr.max(qi) > 0.0 {
        Status::Underflow
    } else if bits < WANT {
        Status::Inaccurate
    } else if infinite {
        Status::Overflow
    } else if vr.abs().max(vi.abs()) < f64::MIN_POSITIVE && (mr != 0.0 || mi != 0.0) {
        Status::Underflow
    } else {
        Status::Ok
    };
    EvalC { re: vr, im: vi, err: (er, ei), status, mant, exp, mant_err: (qr, qi), method, bits: prec, steps, limited: false }
}

/// A finite sum of doubles' products that came out as an enclosure of 0: is it 0 exactly?
/// sum over k <= n of (a)_k (c)_k z^k / ((b)_k k!), all over the common denominator, in exact arithmetic.
/// (a or c may be absent; `flip`: the sum over (a)_k (c)_k (-1/z)^k / k! instead.)
fn exactly_zero<V: Val<R = Ball>>(a: &Ball, c: Option<&Ball>, b: Option<&Ball>, z: &V, n: u64, flip: bool, w: &mut Work) -> bool {
    // (a term has some 160 n bits, so the sum costs like the cube of n: a small share of the steps)
    if n > (w.max / 2000).max(100) {
        w.limited |= n < 100_000; // (more bits than those the arithmetic has)
        return false;
    }
    let p = sagebrush_ball::PREC_MAX - 64;
    let one = V::from_re(Ball::one());
    let (mut t, mut s) = (one.clone(), one.clone());
    for k in 0..n {
        if w.poll().is_none() {
            return false;
        }
        let kb = Ball::from_i64(k as i64);
        let mut num = Ball::add(a, &kb, p);
        if let Some(c) = c {
            num = Ball::mul(&num, &Ball::add(c, &kb, p), p);
        }
        let mut den = Ball::from_i64(k as i64 + 1);
        if let Some(b) = b {
            den = Ball::mul(&den, &Ball::add(b, &kb, p), p);
        }
        let mut den = V::from_re(den);
        t = t.scale(&num, p);
        if flip {
            t = t.neg();
            den = den.mul(z, p);
        } else {
            t = t.mul(z, p);
        }
        s = s.mul(&den, p).add(&t, p);
    }
    s.ok() && s.bits() >= 1e9 && s.size().lg() == f64::NEG_INFINITY
}
fn exact_zero(steps: u64, method: Method) -> Eval {
    Eval { method, steps, ..special(0.0, Status::Ok) }
}
fn exact_diff(x: &[f64]) -> Ball {
    x.iter().fold(Ball::zero(), |s, &y| Ball::add(&s, &Ball::from_f64_exact(y).unwrap_or_else(Ball::zero), sagebrush_ball::PREC_MAX - 64))
}

// ------------------------------------------------------------------------------------------ M

fn m_real<R: Re + Val<R = R>>(m: Method, a: f64, b: f64, x: f64, p: u64, q: u64, w: &mut Work) -> Option<Sc<R>>
where
    Pos: Phase<R, R>,
{
    let kummer = |s: Sc<R>| s.mul(&R::f(x).exp(p.min(FACTOR_BITS)), p);
    match m {
        Method::Series => Some(taylor(Some(&R::f(a)), &R::f(b), &R::f(x), neg_int(a), p, w, true)?.trim()),
        Method::Kummer => {
            let d: R = sum(&[b, -a], p);
            let last = int_diff(b, a, 0.0).and_then(neg_int);
            Some(kummer(taylor(Some(&d), &R::f(b), &R::f(-x), last, p, w, true)?.trim()))
        }
        Method::Large if x > 0.0 => m_large(MPar::Ab(a, b), &R::f(x), &Pos(x), p, w),
        Method::Large => m_large(MPar::Swapped(a, b), &R::f(-x), &Pos(-x), p, w),
        Method::Quadrature => m_quad(a, b, x, p, q, w),
        _ => None,
    }
}
fn m_cx<R: Re>(m: Method, a: f64, b: f64, x: f64, y: f64, p: u64, w: &mut Work) -> Option<Sc<C<R>>> {
    let z = C { re: R::f(x), im: R::f(y) };
    let kummer = |s: Sc<C<R>>| s.mul(&z.exp(p.min(FACTOR_BITS)), p);
    match m {
        Method::Series => Some(taylor(Some(&R::f(a)), &R::f(b), &z, neg_int(a), p, w, true)?.trim()),
        Method::Kummer => {
            let d: R = sum(&[b, -a], p);
            let last = int_diff(b, a, 0.0).and_then(neg_int);
            Some(kummer(taylor(Some(&d), &R::f(b), &z.neg(), last, p, w, true)?.trim()))
        }
        Method::Large if x >= 0.0 => m_large(MPar::Ab(a, b), &z, &Cx(x, y), p, w),
        Method::Large => {
            // -z has a negative imaginary part: through the conjugate
            let s = m_large(MPar::Swapped(a, b), &C { re: R::f(-x), im: R::f(y) }, &Cx(-x, y), p, w)?;
            Some(Sc { v: s.v.conj(), e: s.e })
        }
        _ => None,
    }
}

/// |x + iy|, roughly for decisions, without overflow or underflow
fn size(x: f64, y: f64) -> f64 {
    let m = x.abs().max(y.abs());
    if m == 0.0 { 0.0 } else { m * ((x / m) * (x / m) + (y / m) * (y / m)).sqrt() }
}

/// The number of terms the power series needs, roughly (an estimate from above).
fn terms(a: f64, b: f64, r: f64) -> f64 {
    let b = b.max(-0.5 * r) + 1.0;
    2.0 * r + 2.0 * (r * (a - b).abs() / (1.0 + (b.max(0.0) + r) / ((a - b).abs() + 1.0))).sqrt() + 50.0
}
fn m_methods(a: f64, b: f64, x: f64, y: f64, o: &Options, n: &mut Spent) -> Vec<Method> {
    use Method::*;
    let r = size(x, y);
    let ta = neg_int(a).is_some();
    let td = int_diff(b, a, 0.0).and_then(neg_int).is_some();
    if neg_int(b).is_some() {
        return vec![Series];
    }
    let mut v = Vec::new();
    let sc = (a.abs() + 1.0) * ((a - b).abs() + 1.0);
    let large = !(ta && td) && r > 25.0;
    if large && r > 45.0 && sc < 4.0 * r * r {
        v.push(Large);
    }
    let ser = if ta && !td {
        [Series, Kummer]
    } else if td && !ta {
        [Kummer, Series]
    } else if x < 0.0 && !(a < 0.0 && b > 0.0) || x > 0.0 && b > 0.0 && b - a < 0.0 && a < 0.0 {
        [Kummer, Series]
    } else {
        [Series, Kummer]
    };
    // (a finite sum counts only if it is short)
    let fits = |a: f64, m: Option<u64>, steps: f64| m.is_some_and(|m| (m as f64) < steps) || terms(a, b, r) * 0.25 < steps;
    let quad = y == 0.0 && a >= 0.05 && b - a >= 0.05;
    if quad && terms(a, b, r) > 3000.0 {
        v.push(Quadrature);
    }
    for m in ser {
        let (a, last) = if m == Series { (a, neg_int(a)) } else { (b - a, int_diff(b, a, 0.0).and_then(neg_int)) };
        if fits(a, last, o.max_steps as f64) {
            v.push(m);
        } else {
            n.limited |= fits(a, last, STEPS_MAX);
        }
    }
    if large && !v.contains(&Large) {
        v.push(Large);
    }
    if quad && !v.contains(&Quadrature) {
        v.push(Quadrature);
    }
    v
}

/// Values and limits that need no computation; None when there is one to do.
fn m_special(a: f64, b: f64, x: f64) -> Option<Eval> {
    if a.is_nan() || b.is_nan() || x.is_nan() || a.is_infinite() || b.is_infinite() {
        return Some(nan());
    }
    if let Some(n) = neg_int(b) {
        // the finite sum stops before the zero denominator only for a = -m, m <= n
        if !neg_int(a).is_some_and(|m| m <= n) {
            return Some(special(f64::INFINITY, Status::Pole));
        }
    }
    if a == 0.0 || x == 0.0 {
        return Some(special(1.0, Status::Ok));
    }
    if x.is_infinite() {
        let v = if let Some(m) = neg_int(a) {
            // the leading term (-m)_m x^m / ((b)_m m!)
            let below = if b < 0.0 { (-b).ceil().min(m as f64) } else { 0.0 };
            let flips = if x > 0.0 { m as f64 + below } else { below };
            if flips % 2.0 == 0.0 { f64::INFINITY } else { f64::NEG_INFINITY }
        } else if x > 0.0 {
            sgn_gamma(a) * sgn_gamma(b) * f64::INFINITY
        } else {
            if a > 0.0 || int_diff(b, a, 0.0).and_then(neg_int).is_some() { 0.0 } else { sgn_gamma(b) * sgn_gamma_diff(b, a) * f64::INFINITY }
        };
        return Some(if v == 0.0 { special(0.0, Status::Ok) } else { special(v, Status::Overflow) });
    }
    if x > 1e18 && neg_int(a).is_none() && (a.abs() + 1.0) * ((a - b).abs() + 1.0) < 0.1 * x && a.abs().max(b.abs()) < 1e14 {
        // e^x x^(a-b) Gamma(b)/Gamma(a) (1 + ...): beyond every exponent (SPEC.md)
        return Some(special(sgn_gamma(a) * sgn_gamma(b) * f64::INFINITY, Status::Overflow));
    }
    None
}

/// Re z < -10^18 and b - a = -n: |M| = |e^z M(-n, b, -z)| < 2^(-10^18) (SPEC.md).
fn m_vanishes(a: f64, b: f64, x: f64) -> bool {
    x < -1e18 && a.abs().max(b.abs()) < 1e14 && neg_int(b).is_none() && int_diff(b, a, 0.0).and_then(neg_int).is_some()
}
fn vanished() -> Eval {
    Eval { err: 5e-324, mant: 0.0, exp: -1_000_000_000_000_000_000, mant_err: 1.0, ..special(0.0, Status::Underflow) }
}

/// M(a, b, x) = 1F1(a; b; x) for real x.
pub fn hyp1f1(a: f64, b: f64, x: f64) -> Eval {
    hyp1f1_with(a, b, x, &Options::default())
}
pub fn hyp1f1_with(a: f64, b: f64, x: f64, o: &Options) -> Eval {
    if let Some(v) = m_special(a, b, x) {
        return v;
    }
    if m_vanishes(a, b, x) {
        return vanished();
    }
    let mut n = Spent::default();
    let ms = m_methods(a, b, x, 0.0, o, &mut n);
    let zero = |w: &mut Work| {
        let (rb, rx) = (exact_diff(&[b]), exact_diff(&[x]));
        neg_int(a).is_some_and(|m| exactly_zero(&exact_diff(&[a]), None, Some(&rb), &rx, m, false, w))
            || neg_int(b).is_none() && int_diff(b, a, 0.0).and_then(neg_int).is_some_and(|m| exactly_zero(&exact_diff(&[b, -a]), None, Some(&rb), &Ball::neg(&rx), m, false, w))
    };
    match drive(&ms, o, &mut n, zero, |m, p, q, w| m_real::<E>(m, a, b, x, p, q, w), |m, p, q, w| m_real::<Ball>(m, a, b, x, p, q, w)) {
        Some((f, s)) => pack(f, s, n),
        None => exact_zero(n.steps, Method::Series),
    }
}

/// M(a, b, x + iy).
pub fn hyp1f1_c(a: f64, b: f64, x: f64, y: f64) -> EvalC {
    hyp1f1_c_with(a, b, x, y, &Options::default())
}
pub fn hyp1f1_c_with(a: f64, b: f64, x: f64, y: f64, o: &Options) -> EvalC {
    if y == 0.0 {
        return cx(hyp1f1_with(a, b, x, o));
    }
    if !(x.is_finite() && y.is_finite()) {
        return cx(nan());
    }
    if let Some(v) = m_special(a, b, 1.0) {
        return cx(v);
    }
    if m_vanishes(a, b, x) {
        let v = vanished();
        return EvalC { im: 0.0, err: (v.err, v.err), mant_err: (v.mant_err, v.mant_err), ..cx(v) };
    }
    if y < 0.0 {
        return conj(hyp1f1_c_with(a, b, x, -y, o));
    }
    let mut n = Spent::default();
    let ms = m_methods(a, b, x, y, o, &mut n);
    let zero = |w: &mut Work| {
        let (rb, z) = (exact_diff(&[b]), C { re: exact_diff(&[x]), im: exact_diff(&[y]) });
        neg_int(a).is_some_and(|m| exactly_zero(&exact_diff(&[a]), None, Some(&rb), &z, m, false, w))
            || neg_int(b).is_none() && int_diff(b, a, 0.0).and_then(neg_int).is_some_and(|m| exactly_zero(&exact_diff(&[b, -a]), None, Some(&rb), &z.neg(), m, false, w))
    };
    match drive(&ms, o, &mut n, zero, |m, p, _, w| m_cx::<E>(m, a, b, x, y, p, w), |m, p, _, w| m_cx::<Ball>(m, a, b, x, y, p, w)) {
        Some((f, s)) => pack_c(f, s, n),
        None => cx(exact_zero(n.steps, Method::Series)),
    }
}

// ------------------------------------------------------------------------------------------ U

/// the number of the last term of the finite sum for U, when a or a - b + 1 is 0, -1, ...
fn u_last(a: f64, b: f64) -> Option<u64> {
    match (neg_int(a), int_diff(a, b, 1.0).and_then(neg_int)) {
        (Some(m), Some(n)) => Some(m.min(n)),
        (m, n) => m.or(n),
    }
}
fn u_methods(a: f64, b: f64, r: f64, complex: bool, o: &Options, spent: &mut Spent) -> Vec<Method> {
    use Method::*;
    let mut v = Vec::new();
    let sc = (a.abs() + 1.0) * ((a - b).abs() + 1.0);
    if u_last(a, b).is_some_and(|n| n <= (o.max_steps / 100).max(3000)) {
        v.push(Finite);
    }
    if r > 35.0 && sc < 4.0 * r * r {
        v.push(Large);
    }
    // (13.2.42, or 13.2.9 for an integer b, whose finite sum has |b| terms; not if a finite sum gives U)
    let int = b.fract() == 0.0;
    let conn = !(int && u_last(a, b).is_some()) && terms(a, b, r) * 0.25 < o.max_steps as f64;
    // (all that is left out below for the length of a sum)
    let few = |t: f64| t >= 0.5 * o.max_steps as f64 && t < STEPS_MAX;
    spent.limited |= u_last(a, b).is_some_and(|n| !v.contains(&Finite) && (n as f64) < STEPS_MAX) || !(int && u_last(a, b).is_some()) && few(terms(a, b, r));
    if conn && !(int && b.abs() > 2000.0) && (r < 3.0 || (r < 12.0 && a < -8.0) || complex && terms(a, b, r) < 1000.0) {
        v.push(Connection);
    }
    v.push(Quadrature);
    if conn && !v.contains(&Connection) && terms(a, b, r) < 0.5 * o.max_steps.max(200_000) as f64 {
        v.push(Connection);
    }
    if r > 20.0 && !v.contains(&Large) {
        v.push(Large);
    }
    v
}
fn u_real<R: Re + Val<R = R>>(m: Method, a: f64, b: f64, x: f64, p: u64, q: u64, w: &mut Work) -> Option<Sc<R>>
where
    Pos: Phase<R, R>,
{
    let (z, zc) = (R::f(x), Pos(x.abs()));
    let last = u_last(a, b);
    match m {
        Method::Finite | Method::Large => {
            if m == Method::Finite && last.is_none() || m == Method::Large && x < 0.0 {
                return None;
            }
            let c: R = sum(&[a, -b, 1.0], p);
            let s = tricomi_series(&R::f(a), &c, &z, x, 0.0, last, p, w)?;
            // x < 0: only for an integer a, where x^-a is real
            let s = if x < 0.0 && a % 2.0 != 0.0 { s.neg() } else { s };
            Some(Sc::new(s).trim().mul(&zc.exp_pow(&R::f(0.0), &R::f(-a), p), p))
        }
        Method::Connection if x > 0.0 => if b.fract() == 0.0 { u_int(a, b, &z, &zc, p, w) } else { u_small(a, b, &z, &zc, p, w) },
        Method::Quadrature if x > 0.0 => u_quad(a, b, x, p, q, w),
        _ => None,
    }
}
fn u_cx<R: Re>(m: Method, a: f64, b: f64, x: f64, y: f64, p: u64, q: u64, w: &mut Work) -> Option<Sc<C<R>>> {
    let (z, zc) = (C { re: R::f(x), im: R::f(y) }, Cx(x, y));
    let last = u_last(a, b);
    match m {
        Method::Finite | Method::Large => {
            if m == Method::Finite && last.is_none() {
                return None;
            }
            let c: R = sum(&[a, -b, 1.0], p);
            let s = tricomi_series(&R::f(a), &c, &z, x, y, last, p, w)?;
            Some(Sc::new(s).trim().mul(&zc.exp_pow(&R::f(0.0), &R::f(-a), p), p))
        }
        Method::Connection => if b.fract() == 0.0 { u_int(a, b, &z, &zc, p, w) } else { u_small(a, b, &z, &zc, p, w) },
        Method::Quadrature => u_quad_c(a, b, x, y, p, q, w),
        _ => None,
    }
}

/// U(a, b, 0): the limit from the right.
fn u_zero(a: f64, b: f64, o: &Options) -> Eval {
    if let Some(m) = neg_int(a) {
        // (-1)^m (b)_m (DLMF 13.2.14)
        if neg_int(b).is_some_and(|n| n < m) {
            return exact_zero(0, Method::Special);
        }
        let none = Best { v: None, bits: f64::NEG_INFINITY, method: Method::Special, prec: 0 };
        let mut w = Work::new(o.max_steps, 0, 200, o.stop);
        let mut v = Sc::new(Ball::one());
        for k in 0..m {
            if w.step().is_none() {
                let n = Spent { steps: w.used, limited: w.limited, stopped: w.stopped };
                return pack(none, Best { v: None, bits: f64::NEG_INFINITY, method: Method::Special, prec: 0 }, n);
            }
            v = v.scale(&Sc::new(Ball::neg(&exact_diff(&[b, k as f64]))), 200);
        }
        let b = Best { bits: v.v.bits(), v: Some(v), method: Method::Special, prec: 200 };
        return pack(none, b, Spent { steps: m, ..Spent::default() });
    }
    if b >= 1.0 {
        // Gamma(b - 1) / Gamma(a) z^(1-b), or -log z / Gamma(a) (13.2.16 - 13.2.19)
        return special(sgn_gamma(a) * f64::INFINITY, Status::Pole);
    }
    if int_diff(a, b, 1.0).and_then(neg_int).is_some() {
        return exact_zero(0, Method::Special);
    }
    // Gamma(1 - b) / Gamma(a - b + 1) (13.2.20 - 13.2.22)
    let mut n = Spent::default();
    fn g<R: Re>(a: f64, b: f64, p: u64) -> Option<Sc<R>> {
        let (n, d) = (sum::<R>(&[1.0, -b], p).rgamma(p), sum::<R>(&[a, -b, 1.0], p).rgamma(p));
        Some(Sc { v: d.v.div(&n.v, p), e: d.e - n.e })
    }
    let Some((f, s)) = drive(&[Method::Special], o, &mut n, |_| false, |_, p, _, _| g::<E>(a, b, p), |_, p, _, _| g::<Ball>(a, b, p)) else { return exact_zero(n.steps, Method::Special) };
    pack(f, s, n)
}

/// U(a, b, x) for real x >= 0 (at 0 the limit from the right), and for x < 0 where it is real by a finite
/// sum: a an integer, and a or a - b + 1 one of 0, -1, -2, ...
pub fn hyperu(a: f64, b: f64, x: f64) -> Eval {
    hyperu_with(a, b, x, &Options::default())
}
pub fn hyperu_with(a: f64, b: f64, x: f64, o: &Options) -> Eval {
    if a.is_nan() || b.is_nan() || x.is_nan() || a.is_infinite() || b.is_infinite() {
        return nan();
    }
    if a == 0.0 {
        return special(1.0, Status::Ok);
    }
    if x == 0.0 {
        return u_zero(a, b, o);
    }
    if x == f64::INFINITY {
        return if a > 0.0 { special(0.0, Status::Ok) } else { special(x, Status::Overflow) };
    }
    let mut n = Spent::default();
    let ms = if x > 0.0 {
        u_methods(a, b, x, false, o, &mut n)
    } else if a.fract() == 0.0 && u_last(a, b).is_some() {
        if x.is_infinite() {
            return if a > 0.0 { special(0.0, Status::Ok) } else { special(if a % 2.0 == 0.0 { f64::INFINITY } else { x }, Status::Overflow) };
        }
        vec![Method::Finite]
    } else {
        return nan();
    };
    let zero = |w: &mut Work| u_last(a, b).is_some_and(|m| exactly_zero(&exact_diff(&[a]), Some(&exact_diff(&[a, -b, 1.0])), None, &exact_diff(&[x]), m, true, w));
    match drive(&ms, o, &mut n, zero, |m, p, q, w| u_real::<E>(m, a, b, x, p, q, w), |m, p, q, w| u_real::<Ball>(m, a, b, x, p, q, w)) {
        Some((f, s)) => pack(f, s, n),
        None => exact_zero(n.steps, Method::Finite),
    }
}

/// U(a, b, x + iy), the principal branch, arg z in (-pi, pi].  On the cut x < 0 the sign of the zero y
/// chooses the side: +0 is arg z = pi (the DLMF's principal value), -0 is arg z = -pi.
pub fn hyperu_c(a: f64, b: f64, x: f64, y: f64) -> EvalC {
    hyperu_c_with(a, b, x, y, &Options::default())
}
pub fn hyperu_c_with(a: f64, b: f64, x: f64, y: f64, o: &Options) -> EvalC {
    if y == 0.0 && !(x < 0.0 && x.is_finite()) {
        return cx(hyperu_with(a, b, x, o));
    }
    if ![a, b, x, y].iter().all(|v| v.is_finite()) {
        return cx(nan());
    }
    if y == 0.0 && a.fract() == 0.0 && u_last(a, b).is_some() {
        return cx(hyperu_with(a, b, x, o));
    }
    if a == 0.0 {
        return cx(special(1.0, Status::Ok));
    }
    if y.is_sign_negative() {
        return conj(hyperu_c_with(a, b, x, -y, o));
    }
    let mut n = Spent::default();
    let ms = u_methods(a, b, size(x, y), true, o, &mut n);
    let zero = |w: &mut Work| {
        let z = C { re: exact_diff(&[x]), im: exact_diff(&[y]) };
        u_last(a, b).is_some_and(|m| exactly_zero(&exact_diff(&[a]), Some(&exact_diff(&[a, -b, 1.0])), None, &z, m, true, w))
    };
    match drive(&ms, o, &mut n, zero, |m, p, q, w| u_cx::<E>(m, a, b, x, y, p, q + 12, w), |m, p, q, w| u_cx::<Ball>(m, a, b, x, y, p, q, w)) {
        Some((f, s)) => pack_c(f, s, n),
        None => cx(exact_zero(n.steps, Method::Finite)),
    }
}

// ------------------------------------------------------------------------------------------ 0F1

fn f_special(b: f64, x: f64) -> Option<Eval> {
    if b.is_nan() || x.is_nan() || b.is_infinite() {
        return Some(nan());
    }
    if neg_int(b).is_some() {
        return Some(special(f64::NAN, Status::Pole));
    }
    if x == 0.0 {
        return Some(special(1.0, Status::Ok));
    }
    if x > 1e36 && b.abs() < 1e8 || x.is_infinite() {
        // (e^(2 sqrt x) x^(1/4 - b/2) Gamma(b) / (2 sqrt pi) (1 + ...): SPEC.md)
        return Some(if x > 0.0 {
            special(sgn_gamma(b) * f64::INFINITY, Status::Overflow)
        } else if b > 0.5 {
            special(0.0, Status::Ok)
        } else {
            nan()
        });
    }
    None
}
fn f_methods(b: f64, r: f64, o: &Options, spent: &mut Spent) -> Vec<Method> {
    use Method::*;
    let rt = r.sqrt();
    let large = r > 60.0;
    let mut v = vec![Series];
    if large && r > 140.0 && (b.abs() + 1.0) * (b.abs() + 1.0) < 60.0 * rt {
        v = vec![Large, Series]
    } else if large {
        v = vec![Series, Large]
    }
    // k (k + b) > 2 |z| ends the series
    let n = if b >= 0.0 { r / (0.5 * b.max((8.0 * r).sqrt())) } else { -b + (2.0 * r).sqrt() };
    if n.is_nan() || n > o.max_steps as f64 {
        spent.limited |= n < STEPS_MAX;
        v.retain(|&m| m != Series);
    }
    v
}
/// 0F1(b; x) for real x.
pub fn hyp0f1(b: f64, x: f64) -> Eval {
    hyp0f1_with(b, x, &Options::default())
}
pub fn hyp0f1_with(b: f64, x: f64, o: &Options) -> Eval {
    if let Some(v) = f_special(b, x) {
        return v;
    }
    fn go<R: Re + Val<R = R>>(m: Method, b: f64, x: f64, p: u64, w: &mut Work) -> Option<Sc<R>> {
        match m {
            Method::Series => Some(taylor(None, &R::f(b), &R::f(x), None, p, w, true)?.trim()),
            _ => f01_large_real(b, x, p, w),
        }
    }
    let mut n = Spent::default();
    let ms = f_methods(b, x.abs(), o, &mut n);
    let Some((f, s)) = drive(&ms, o, &mut n, |_| false, |m, p, _, w| go::<E>(m, b, x, p, w), |m, p, _, w| go::<Ball>(m, b, x, p, w)) else { return exact_zero(n.steps, Method::Special) };
    pack(f, s, n)
}
/// 0F1(b; x + iy).
pub fn hyp0f1_c(b: f64, x: f64, y: f64) -> EvalC {
    hyp0f1_c_with(b, x, y, &Options::default())
}
pub fn hyp0f1_c_with(b: f64, x: f64, y: f64, o: &Options) -> EvalC {
    if y == 0.0 {
        return cx(hyp0f1_with(b, x, o));
    }
    if !(x.is_finite() && y.is_finite()) {
        return cx(nan());
    }
    if let Some(v) = f_special(b, 1.0) {
        return cx(v);
    }
    if y < 0.0 {
        return conj(hyp0f1_c_with(b, x, -y, o));
    }
    fn go<R: Re>(m: Method, b: f64, x: f64, y: f64, p: u64, w: &mut Work) -> Option<Sc<C<R>>> {
        match m {
            Method::Series => Some(taylor(None, &R::f(b), &C { re: R::f(x), im: R::f(y) }, None, p, w, true)?.trim()),
            _ => f01_large_complex(b, x, y, p, w),
        }
    }
    let r = size(x, y);
    let mut n = Spent::default();
    let ms = f_methods(b, r, o, &mut n);
    let Some((f, s)) = drive(&ms, o, &mut n, |_| false, |m, p, _, w| go::<E>(m, b, x, y, p, w), |m, p, _, w| go::<Ball>(m, b, x, y, p, w)) else { return cx(exact_zero(n.steps, Method::Special)) };
    pack_c(f, s, n)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A mantissa up to 2^2000 times smaller than its bound: the value is that small number or 0, with a finite bound.
    #[test]
    fn a_mantissa_far_below_its_bound() {
        for (m, r) in [(5e-324, 1.0), (-5e-324, 1e300), (1e-300, 1e10), (-1e-290, 1e-3), (0.0, 1.0)] {
            for e in [0, -3, 20] {
                let (v, err, q, k, mr) = finish(m, e, r);
                let b = ldexp(r, e);
                assert!(v.abs() <= ldexp(m.abs(), e) && err >= b - v.abs() && err <= b * (1.0 + 1e-14), "{m} {r} {e}: {v} {err}");
                assert!(mr.is_finite() && ldexp(mr, k) >= b && q.abs() <= 1.0, "{m} {r} {e}: {q} {k} {mr}");
            }
        }
    }
    /// A double that is subnormal: err holds the rounding to it as well.  (Everything in units of 2^-1074, exactly.)
    #[test]
    fn err_holds_the_rounding_to_a_subnormal_double() {
        for (m, r) in [(1.4, 0.9), (1.4, 0.0), (0.4, 0.0), (0.4, 0.09), (-1000.3, 0.25), (-2.45, 1.0)] {
            let (v, err, ..) = finish(m, -1074, r);
            let units = |x: f64| ldexp(x, 1074);
            assert!(units(err) >= (units(v) - m).abs() + r && units(err) <= r + 2.0, "{m} {r}: {v} {err}");
        }
    }
    /// Of the reasons to give the expansion up only one is cured by more bits.
    #[test]
    fn only_a_lack_of_bits_is_tried_again() {
        let go = |a: f64, c: f64, x: f64, max: u64| {
            let mut w = Work::new(max, u64::MAX, 128, None);
            let r = tricomi_series(&<Ball as Re>::f(a), &<Ball as Re>::f(c), &<Ball as Re>::f(x), x, 0.0, None, 128, &mut w);
            (r.is_some(), w.short)
        };
        assert_eq!(go(-900.5, 901.5, 1e4, 100_000), (false, true)); // terms up to 2^60 and more
        assert_eq!(go(-9000.5, 1.5, 1e3, 100_000), (false, false)); // too many terms before the bound holds
        assert_eq!(go(0.5, 0.25, 1e9, 1), (false, false)); // no steps left
        assert_eq!(go(0.5, 0.25, 1e3, 100_000), (true, false));
    }
    /// The sum of (-m)_k (c)_k / ((c)_k k!) is (1 - 1)^m: a longer sum is decided when the caller allows more steps.
    #[test]
    fn exact_zeros_have_no_limit_of_their_own() {
        let (a, c, one) = (Ball::from_i64(-150), Ball::from_i64(3), Ball::one());
        for (max, zero) in [(200_000, false), (400_000, true)] {
            let mut w = Work::new(max, 0, 128, None);
            assert_eq!((exactly_zero(&a, Some(&c), Some(&c), &one, 150, false, &mut w), w.limited), (zero, !zero));
            assert!(!exactly_zero(&a, Some(&c), Some(&c), &Ball::from_i64(2), 150, false, &mut w));
        }
    }
    /// The quadratures asked for few bits only (q), so that the error of the rule and of the tails is seen: it lies within the
    /// bound, and the bound is not far above 2^-q.  (Values: mpmath, as in tests/fields.txt.)
    #[test]
    fn quadratures_with_few_bits_keep_their_bounds() {
        let mut largest = 0f64;
        for q in [6, 8, 10, 14, 20, 30] {
            let mut w = Work::new(100_000, u64::MAX, 128, None);
            let mut see = |v: E, e: i64, (r, k): (f64, i64), size: f64| {
                let (d, b) = ((ldexp(v.h, e - k) - r).abs(), ldexp(v.r, e - k));
                assert!(d <= b + 2e-16 && b < size * ldexp(1.0, 6 - q as i64), "{q}: {d} {b}");
                largest = largest.max(d * ldexp(1.0, q as i64));
            };
            for (a, b, x, r) in [(0.3, 1.2, 7.0, (0.5556013462074014, 0)), (0.3, -1.5, 7.0, (0.5068441899639251, 0)), (40.5, 12.0, 90.0, (0.8015746991871587, -277))] {
                let s = u_quad::<E>(a, b, x, 100, q, &mut w).unwrap();
                see(s.v, s.e, r, 1.0);
            }
            let s = m_quad::<E>(1500.5, 4000.25, 3500.0, 100, q, &mut w).unwrap();
            see(s.v, s.e, (0.8598796130207592, 2440), 1.0);
            for (a, b, x, y, r, i) in [(3.25, 1.5, 6.0, 20.0, (-0.566417787953322, -14), (0.8658704529180655, -15)), (3.25, -8.5, 9.0, 20.0, (-0.8870346497177413, -16), (-0.6496579178578618, -16)),
                (5.5, 2.25, -30.0, 0.0, (-0.8452233141994567, -35), (0.6855192265590168, -25))] {
                let s = u_quad_c::<E>(a, b, x, y, 100, q, &mut w).unwrap();
                see(s.v.re, s.e, r, 1e9);
                see(s.v.im, s.e, i, 1e9);
            }
        }
        assert!(largest > 1e-3, "{largest}"); // (the rule's error does show)
    }
}
