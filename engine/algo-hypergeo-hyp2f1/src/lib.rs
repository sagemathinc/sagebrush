//! The Gauss hypergeometric function 2F1(a, b; c; z), real a, b, c, real or
//! complex z, as the double nearest to it (nearly always: within 0.51 ulp),
//! with a proved error bound, or a status saying why not. See SPEC.md.
//!
//! ```
//! use spf_hyp2f1::{real, Status};
//! let v = real(0.5, 0.5, 1.0, 0.5); // 2 K(m = 1/2) / pi
//! assert_eq!((v.value, v.status), (1.1803405990160963, Status::Ok));
//! ```

mod dd;
mod kernel;
mod num;
mod par;
/// The shared double-word module, copied unchanged (its hash is in PROVENANCE.md).
#[path = "shared/dd.rs"]
#[allow(dead_code)]
mod shared_dd;
mod tables;

use dd::Dd;
use kernel::{exact_zero, gauss, log, run, step, Abc, Pt, Way, Work, FACTOR_BITS, TERMS};
use num::{lg, Cx, Fld, Re};
use par::Par;
use sagebrush_ball::Ball;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// Every part is within 0.51 ulp of the exact value.
    Ok,
    /// Complex only: the error is at most 2^-60 of the modulus, but one part,
    /// much smaller than the other, is not known to 0.51 ulp of itself.
    OkModulus,
    /// The accuracy was NOT met within the limits of `Options`, or within those
    /// of the arithmetic (SPEC.md, "Limits"): `err` still bounds the error
    /// (infinite, with a NaN, when nothing is known).
    NotMet,
    /// The exact value is finite but beyond the largest double: +-infinity.
    Overflow,
    /// No finite value: c is a nonpositive integer and the series does not end
    /// before the division by 0 (the value +infinity), or z is 1 or infinite
    /// and F diverges there (infinity with the sign of the real limit).
    Pole,
    /// `real` only: z > 1, where F is complex (NaN; use `complex`).
    OnCut,
    /// NaN among the arguments, or an infinite one without a limit: NaN.
    Undefined,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Real {
    pub value: f64,
    /// |value - F| <= err.
    pub err: f64,
    pub status: Status,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Complex {
    pub re: f64,
    pub im: f64,
    /// |re - Re F| <= err_re, |im - Im F| <= err_im.
    pub err_re: f64,
    pub err_im: f64,
    pub status: Status,
}

/// Which value on the cut z > 1.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Side {
    /// The sign of the zero imaginary part: +0 above, -0 below (SciPy).
    SignOfZero,
    /// F(x + i0)
    Above,
    /// F(x - i0): the value with ph(1-z) = pi, MATLAB, mpmath
    Below,
}

#[derive(Clone, Copy, Debug)]
pub struct Options {
    pub side: Side,
    /// a = c (or b = c) a nonpositive integer: true cancels them,
    /// F = (1-z)^-b (MATLAB); false ends the series at the term z^-c (SciPy).
    pub cancel_equal: bool,
    /// The most terms of one series (at most 2^53, where the index ends).
    pub max_terms: u64,
    /// The highest precision, in bits (taken into 64 ..= 2^24, the engine's
    /// largest).
    pub max_bits: u64,
    /// The most work over the whole call: a term costs 300 + bits, or 30 in
    /// double-double, three times that when complex.
    pub max_work: u64,
}

/// The engine's largest precision (`sagebrush_ball`, `PREC_MAX`).
const MOST_BITS: u64 = 1 << 24;

impl Options {
    /// The limits of a call's pass k = 0, 1, ...: each pass may do 8 times as
    /// much as the one before. A pass that a limit ended is followed by the
    /// next one. So the cheapest way is found first, and a call has no limit
    /// but those of the arithmetic.
    pub fn pass(k: u32) -> Options {
        let grown = |x: u64| x.saturating_mul(8u64.saturating_pow(k));
        Options { side: Side::SignOfZero, cancel_equal: false, max_terms: grown(200_000).min(TERMS), max_bits: grown(32_768).min(MOST_BITS), max_work: grown(120_000_000) }
    }
}

/// The limits of the first pass.
impl Default for Options {
    fn default() -> Options {
        Options::pass(0)
    }
}

/// The call was asked to stop.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Cancelled;

/// One pass of a call, F(a, b; c; re + i im): the value within the limits of
/// `o`, and whether, with `NotMet`, it was one of those limits that ended it.
/// `real`: a real z, of which im is not read, with the statuses of `real`.
/// `stop` is asked in every loop.
pub fn one_pass(a: f64, b: f64, c: f64, z: (f64, f64), real: bool, o: &Options, stop: &mut dyn FnMut() -> bool) -> Result<(Complex, bool), Cancelled> {
    let mut w = Work { left: o.max_work, max_terms: o.max_terms.min(TERMS), limited: false, too_long: false, stop, stopped: false };
    let v = eval(a, b, c, if real { (z.0, 0.0) } else { z }, !real, o, &mut w);
    if w.stopped { Err(Cancelled) } else { Ok((v, w.limited && v.status == Status::NotMet)) }
}

/// Passes with growing limits until none of them matters.
fn all_passes(a: f64, b: f64, c: f64, z: (f64, f64), real: bool, side: Side, cancel_equal: bool) -> Complex {
    let mut k = 0;
    loop {
        let o = Options { side, cancel_equal, ..Options::pass(k) };
        // (never cancelled: nobody asks)
        let Ok((v, more)) = one_pass(a, b, c, z, real, &o, &mut || false) else { return special(NAN, Status::NotMet) };
        if !more {
            return v;
        }
        k += 1;
    }
}

/// F(a, b; c; x) for real x, however long it takes.
pub fn real(a: f64, b: f64, c: f64, x: f64) -> Real {
    real_of(all_passes(a, b, c, (x, 0.0), true, Side::SignOfZero, false))
}

/// The same within the limits of `o`.
pub fn real_with(a: f64, b: f64, c: f64, x: f64, o: &Options) -> Real {
    real_of(within(a, b, c, (x, 0.0), true, o))
}

/// F(a, b; c; re + i im), however long it takes.
pub fn complex(a: f64, b: f64, c: f64, re: f64, im: f64) -> Complex {
    all_passes(a, b, c, (re, im), false, Side::SignOfZero, false)
}

/// The same within the limits of `o`.
pub fn complex_with(a: f64, b: f64, c: f64, re: f64, im: f64, o: &Options) -> Complex {
    within(a, b, c, (re, im), false, o)
}

fn within(a: f64, b: f64, c: f64, z: (f64, f64), real: bool, o: &Options) -> Complex {
    one_pass(a, b, c, z, real, o, &mut || false).map_or(special(NAN, Status::NotMet), |(v, _)| v)
}

fn real_of(v: Complex) -> Real {
    Real { value: v.re, err: v.err_re, status: v.status }
}

/// `scipy.special.hyp2f1` for real arguments: the value a caller of SciPy
/// expects, or NaN where the accuracy was not met. `scipy_real_status` says
/// which; SPEC.md, "The wrappers", has every status.
pub fn scipy_real(a: f64, b: f64, c: f64, x: f64) -> f64 {
    scipy_real_status(a, b, c, x).value
}

/// The same with the status and bound: +infinity for `Pole` (whatever the
/// sign of the limit) and `OnCut`, NaN for `NotMet`.
pub fn scipy_real_status(a: f64, b: f64, c: f64, x: f64) -> Real {
    let v = real(a, b, c, x);
    real_of(as_scipy(Complex { re: v.value, im: 0.0, err_re: v.err, err_im: 0.0, status: v.status }))
}

/// A value of `one_pass` with SciPy's conventions (the wrappers' table in SPEC.md).
pub fn as_scipy(v: Complex) -> Complex {
    match v.status {
        Status::Pole | Status::OnCut => Complex { re: INF, im: 0.0, ..v },
        _ => no_value(v),
    }
}

/// `scipy.special.hyp2f1` for a complex argument: (re, im), both NaN where the
/// accuracy was not met.
pub fn scipy_complex(a: f64, b: f64, c: f64, re: f64, im: f64) -> (f64, f64) {
    let v = scipy_complex_status(a, b, c, re, im);
    (v.re, v.im)
}

/// The same with the status and bounds: +infinity + 0i for `Pole`, NaN for `NotMet`.
pub fn scipy_complex_status(a: f64, b: f64, c: f64, re: f64, im: f64) -> Complex {
    as_scipy(complex(a, b, c, re, im))
}

/// MATLAB's `hypergeom([a b], c, z)`: equal parameters cancel, and z > 1 has
/// the value below the cut. (re, im), both NaN where the accuracy was not met.
pub fn matlab(a: f64, b: f64, c: f64, re: f64, im: f64) -> (f64, f64) {
    let v = matlab_status(a, b, c, re, im);
    (v.re, v.im)
}

/// The same with the status and bounds; `Pole` keeps the sign of the limit.
pub fn matlab_status(a: f64, b: f64, c: f64, re: f64, im: f64) -> Complex {
    no_value(all_passes(a, b, c, (re, im), false, Side::Below, true))
}

/// `NotMet`: NaN for the midpoint, which may have no right digit.
fn no_value(v: Complex) -> Complex {
    if v.status == Status::NotMet { Complex { re: NAN, im: NAN, ..v } } else { v }
}

/// Half an ulp of 1: enough bits that rounding adds at most 0.51 ulp.
const GOAL: f64 = 60.0;
/// lgamma's precision limit in the engine (4096), less what is added to p.
const GAMMA_BITS: u64 = 2800;

/// The distance from |v| to the next double up.
fn ulp(v: f64) -> f64 {
    let v = v.abs();
    if v < f64::MAX { f64::from_bits(v.to_bits() + 1) - v } else { 0.0 }
}

fn special(re: f64, status: Status) -> Complex {
    let err = match status {
        Status::Ok => 0.0,
        _ => f64::INFINITY,
    };
    let im = if status == Status::Ok || status == Status::Pole { 0.0 } else { re - re };
    Complex { re, im, err_re: err, err_im: if im == 0.0 && status == Status::Ok { 0.0 } else { err }, status }
}
const NAN: f64 = f64::NAN;
const INF: f64 = f64::INFINITY;

/// The sign of Gamma(x), x not a nonpositive integer.
fn gamma_sign(x: &Par) -> f64 {
    let (odd, d) = x.near_int();
    // floor(x) = m, or m - 1 when x < m
    if x.f() > 0.0 || (odd == (d.f() < 0.0)) { 1.0 } else { -1.0 }
}

fn eval(a: f64, b: f64, c: f64, z: (f64, f64), cx: bool, o: &Options, w: &mut Work) -> Complex {
    let o = &Options { max_bits: o.max_bits.clamp(64, MOST_BITS), ..*o };
    if [a, b, c, z.0, z.1].iter().any(|x| x.is_nan()) {
        return special(NAN, Status::Undefined);
    }
    let zfin = z.0.is_finite() && z.1.is_finite();
    if !(a.is_finite() && b.is_finite() && c.is_finite()) {
        // c -> +infinity: every term but the first goes to 0
        let limit = c == INF && a.is_finite() && b.is_finite() && zfin && (z.1 != 0.0 || z.0 < 1.0);
        return if limit { special(1.0, Status::Ok) } else { special(NAN, Status::Undefined) };
    }
    let q = Abc { a: Par::new(a), b: Par::new(b), c: Par::new(c) };
    let cneg = q.c.neg_int();
    let cancel = o.cancel_equal && cneg.is_some() && (a == c || b == c);
    if ((a == 0.0 || b == 0.0) && !cancel) || (z.0 == 0.0 && z.1 == 0.0) {
        return special(1.0, Status::Ok);
    }
    if a.abs().max(b.abs()).max(c.abs()) > 1e300 {
        return special(NAN, Status::NotMet);
    }
    let degree = if cancel { None } else { q.degree() };
    if let (Some(m), false) = (cneg, cancel) {
        if degree.map_or(true, |n| n > m) {
            return special(INF, Status::Pole);
        }
    }
    let s = q.euler().a.sub(&q.b);
    let euler = if cancel { Some(0) } else { q.euler().degree() };
    // a polynomial, or a polynomial times an integer power of 1 - z
    let rational = degree.is_some() || (euler.is_some() && s.is_int());
    if !zfin {
        return at_infinity(&q, z, degree, cancel, cx, rational);
    }
    if z == (1.0, 0.0) && degree.is_none() {
        // F(1): Gauss, or no finite limit
        if cancel {
            let e = if a == c { b } else { a };
            return if e == 0.0 { special(1.0, Status::Ok) } else if e < 0.0 { special(0.0, Status::Ok) } else { special(INF, Status::Pole) };
        }
        if s.f() <= 0.0 {
            return special(INF * gamma_sign(&q.c) * gamma_sign(&q.a) * gamma_sign(&q.b), Status::Pole);
        }
        return at_one(&q, w);
    }
    let on_real = z.1 == 0.0;
    let cut = on_real && z.0 > 1.0;
    if cut && !rational && !cx {
        return special(NAN, Status::OnCut);
    }
    let side = match o.side {
        Side::Above => 1.0,
        Side::Below => -1.0,
        Side::SignOfZero => if z.1.is_sign_negative() { -1.0 } else { 1.0 },
    };
    let ways = plan(&q, z, on_real && (z.0 <= 1.0 || rational), degree, euler);
    let zero = |n: u32, w: &mut Work| match (n, degree, euler) {
        (0, Some(d), _) if d <= 300 => exact_zero(&q, z, d, w),
        (0, None, Some(d)) if d <= 300 && on_real && rational => exact_zero(&q.euler(), z, d, w),
        _ => None,
    };
    if on_real && (z.0 < 1.0 || rational) {
        solve(&q, &ways, w, o, zero, &RealAt(z.0))
    } else {
        solve(&q, &ways, w, o, zero, &CxAt(z, side))
    }
}

fn at_one(q: &Abc, w: &mut Work) -> Complex {
    if q.euler().degree().is_some() {
        return special(0.0, Status::Ok); // (1/Gamma(c-a) = 0)
    }
    let mut best = Best::new();
    for p in [106u64, 192, 800, GAMMA_BITS] {
        let hit = if p == 106 { gauss::<Dd>(q, p, w).map(|v| best.offer::<Dd, Dd>(&v)) } else { gauss::<Ball>(q, p, w).map(|v| best.offer::<Ball, Ball>(&v)) };
        if hit == Some(true) {
            break;
        }
    }
    best.v
}

/// The limit as z goes to infinity: along the real axis for z = -infinity
/// (and +infinity when F ends there), in any direction when it is 0.
fn at_infinity(q: &Abc, z: (f64, f64), degree: Option<u64>, cancel: bool, cx: bool, rational: bool) -> Complex {
    let (a, b) = if q.a.f() <= q.b.f() { (q.a, q.b) } else { (q.b, q.a) };
    if let Some(n) = degree {
        if z.1 != 0.0 {
            return special(NAN, Status::Undefined);
        }
        // the sign of (a)_n (b)_n / ((c)_n n!) z^n
        let mut sg = if z.0 < 0.0 && n % 2 == 1 { -1.0 } else { 1.0 };
        for x in [&q.a, &q.b, &q.c] {
            // (the number of negative factors x, x+1, ... below 0)
            let neg = (-x.f()).max(0.0).ceil().min(n as f64) as u64;
            if neg % 2 == 1 {
                sg = -sg;
            }
        }
        return special(INF * sg, Status::Pole);
    }
    if z == (INF, 0.0) && !cx && !rational {
        return special(NAN, Status::OnCut);
    }
    if cancel {
        // (1-z)^-e, e the parameter that is not c
        let e = if q.a.f() == q.c.f() { q.b } else { q.a };
        return if e.f() == 0.0 { special(1.0, Status::Ok) } else if e.f() > 0.0 { special(0.0, Status::Ok) } else if z == (-INF, 0.0) {
            special(INF, Status::Pole)
        } else if z == (INF, 0.0) && e.is_int() {
            special(if e.near_int().0 { -INF } else { INF }, Status::Pole)
        } else {
            special(NAN, Status::Undefined) };
    }
    let ends = |x: &Par| q.c.sub(x).neg_int();
    // |z|^-a, or |z|^-b when Gamma(c-a) has a pole
    let lead = if ends(&a).is_some() { b } else { a };
    if lead.f() > 0.0 {
        return special(0.0, Status::Ok);
    }
    if z != (-INF, z.1) || z.1 != 0.0 {
        return special(NAN, Status::Undefined);
    }
    let g = |x: &Par| gamma_sign(x);
    let sg = match (ends(&a), ends(&b)) {
        // (1-z)^(c-a-b) times a polynomial of degree k with the leading sign
        // of (-k)_k (c-b)_k / (c)_k, c + k = a
        (Some(k), Some(_)) => g(&q.c) * g(&a) * if k % 2 == 1 { -1.0 } else { 1.0 },
        (Some(_), None) => g(&q.c) * g(&a.sub(&b)) * g(&a) * g(&q.c.sub(&b)),
        // G(c) G(b-a) / (G(b) G(c-a)); for a = b the factor of log(-z), without G(b-a)
        (None, _) => g(&q.c) * g(&b) * g(&q.c.sub(&a)),
    };
    special(INF * sg, Status::Pole)
}

/// One way to the value, the base point of a Taylor step, and the bits lost
/// to a nearly integer difference of parameters.
#[derive(Clone, Copy, Debug)]
struct Route {
    way: Way,
    base: Option<(f64, f64)>,
    near: f64,
    cost: f64,
}

/// The ways that converge, cheapest first (a guess at the cost, no claim).
fn plan(q: &Abc, z: (f64, f64), real: bool, degree: Option<u64>, euler: Option<u64>) -> Vec<Route> {
    let hyp = |x: f64, y: f64| {
        let (x, y) = (x.abs().max(y.abs()), x.abs().min(y.abs()));
        if x == 0.0 || x.is_infinite() { x } else { x * (1.0 + (y / x) * (y / x)).sqrt() }
    };
    let rz = hyp(z.0, z.1);
    let rx = hyp(1.0 - z.0, z.1);
    // terms for 106 bits at the ratio r (log2 r from below: lg is within 0.09)
    let n = |r: f64| if r < 0.98 { 106.0 / -(log2(r)).min(-0.02) } else { INF };
    let near1 = q.near_bits();
    let neari = q.pfaff().near_bits();
    let mut v: Vec<Route> = Vec::new();
    let mut put = |way, base, near, cost: f64| {
        if cost < 1e17 {
            v.push(Route { way, base, near, cost });
        }
    };
    if degree.is_some() || euler.is_some() {
        let d = degree.or(euler).unwrap_or(0) as f64;
        // the factor that ends the series stays in it under Pfaff
        let first = if degree.is_some() { q.a.neg_int().is_some_and(|k| k as f64 == d) } else { q.euler().b.neg_int().is_some_and(|k| k as f64 == d) };
        put(if degree.is_some() { Way::Direct } else { Way::Euler }, None, 0.0, n(rz).min(d));
        if !real || z.0 < 1.0 {
            put(if first { Way::PfaffA } else { Way::PfaffB }, None, 0.0, n(rz / rx).min(d) + 15.0);
        }
    } else {
        let f = if real { 1.0 } else { 2.5 };
        put(Way::Direct, None, 0.0, f * n(rz));
        put(Way::PfaffA, None, 0.0, f * n(rz / rx) + 15.0);
        put(Way::PfaffB, None, 0.0, f * n(rz / rx) + 16.0);
        put(Way::AtOne, None, near1, 2.0 * f * n(rx) + 150.0);
        put(Way::AtInf, None, neari, 2.0 * f * n(1.0 / rx) + 160.0);
        if !real {
            if rz > 0.62 && rz < 2.0 {
                let c = (0.6 * z.0 / rz, 0.6 * z.1 / rz);
                let u = hyp(z.0 - c.0, z.1 - c.1) / hyp(1.0 - c.0, c.1).min(0.6);
                put(Way::StepOut, Some(c), 0.0, 2.0 * f * n(0.6) + 3.0 * f * n(u) + 40.0);
            }
            if rx > 0.5 && rx < 1.65 {
                let k = 1.7 / rx;
                let c = (1.0 + k * (z.0 - 1.0), k * z.1);
                let u = hyp(z.0 - c.0, z.1 - c.1) / hyp(c.0, c.1).min(1.7);
                put(Way::StepIn, Some(c), neari, 4.0 * f * n(0.6) + 3.0 * f * n(u) + 360.0);
            }
        }
    }
    v.sort_by(|x, y| x.cost.total_cmp(&y.cost));
    v
}

/// log2, close enough for `plan`.
fn log2(x: f64) -> f64 {
    let l = lg(x);
    let m = l - l.floor();
    // log2(1+m) - m <= 0.0861, about 0.344 m (1-m)
    l + 0.344 * m * (1.0 - m)
}

/// The point in each number type, over the reals or the complex numbers.
trait At {
    type K<T: Re>: Fld<T>;
    fn go<T: Re>(&self, r: &Route, q: &Abc, p: u64, w: &mut Work) -> Option<Self::K<T>>;
}
struct RealAt(f64);
struct CxAt((f64, f64), f64);

impl At for RealAt {
    type K<T: Re> = T;
    fn go<T: Re>(&self, r: &Route, q: &Abc, p: u64, w: &mut Work) -> Option<T> {
        let z = T::num(self.0);
        let x = T::num(1.0).sub(&z, p);
        // (x < 0: log |x|, for rational functions only: see `pow`)
        let few = p.min(FACTOR_BITS);
        let lx = match r.way {
            Way::Direct => T::num(0.0),
            _ if self.0 > 1.0 => x.neg().ln(few)?,
            _ => x.ln(few)?,
        };
        run::<T, T>(r.way, q, &Pt { z, x, lx }, p, w)
    }
}
impl At for CxAt {
    type K<T: Re> = Cx<T>;
    fn go<T: Re>(&self, r: &Route, q: &Abc, p: u64, w: &mut Work) -> Option<Cx<T>> {
        let z = Cx { re: T::num(self.0 .0), im: T::num(self.0 .1) };
        if let Some(c) = r.base {
            let way = match r.way {
                Way::StepIn => Way::AtInf,
                // |c| = 0.6: directly, or by Pfaff on the left (whose power is
                // a term of the sum here, so it would need all the bits)
                _ if c.0 < 0.3 && p <= FACTOR_BITS => Way::PfaffA,
                _ => Way::Direct,
            };
            return step(way, q, &z, c, self.1, p, w);
        }
        let x = Cx { re: T::num(1.0).sub(&z.re, p), im: z.im.neg() };
        let lx = if r.way == Way::Direct { Cx::real(T::num(0.0)) } else { log(&x, self.1, p)? };
        run::<T, Cx<T>>(r.way, q, &Pt { z, x, lx }, p, w)
    }
}

/// The best enclosure so far, rounded.
struct Best {
    v: Complex,
    /// lost: bits missing at the last offer (None: not even a leading bit)
    lost: Option<f64>,
}
impl Best {
    fn new() -> Best {
        Best { v: special(NAN, Status::NotMet), lost: None }
    }
    /// True when every part is as accurate as wanted.
    fn offer<T: Re, K: Fld<T>>(&mut self, x: &K) -> bool {
        let (re, im) = (x.re(), x.im());
        // (lg is within 1 of the logarithm, so 62 of its bits are 60)
        let miss = |x: &T| match x.lg_err() {
            // (exact, or known to 2^-10 of the least double)
            e if e < -1085.0 => f64::NEG_INFINITY,
            e if e < INF => e - x.lg() + GOAL + 2.0,
            _ => INF, // (an infinite or NaN bound)
        };
        let (mr, mi) = (miss(re), im.map_or(f64::NEG_INFINITY, miss));
        let (vr, er) = re.round();
        let (vi, ei) = im.map_or((0.0, 0.0), |y| y.round());
        let worst = mr.max(mi);
        self.lost = worst.is_finite().then_some(worst);
        let ok = worst <= 0.0;
        let top = re.lg().max(im.map_or(f64::NEG_INFINITY, |y| y.lg()));
        let modulus = re.lg_err().max(im.map_or(f64::NEG_INFINITY, |y| y.lg_err())) + GOAL + 3.0 <= top;
        let over = vr.is_infinite() || vi.is_infinite();
        let status = match (ok, modulus) {
            (true, _) if over => Status::Overflow,
            (true, _) => Status::Ok,
            (_, true) if er < INF && ei < INF => Status::OkModulus,
            _ => Status::NotMet,
        };
        let better = !(self.v.err_re.max(self.v.err_im) <= er.max(ei)) || self.v.re.is_nan();
        if status == Status::Overflow || status == Status::Ok || better {
            let nan = |v: f64, e: f64| if e == INF && status != Status::Overflow { NAN } else { v };
            self.v = Complex { re: nan(vr, er), im: nan(vi, ei), err_re: er, err_im: ei, status };
        }
        ok
    }
}

fn solve<A: At>(q: &Abc, ways: &[Route], w: &mut Work, o: &Options, zero: impl Fn(u32, &mut Work) -> Option<(bool, bool)>, at: &A) -> Complex {
    let mut best = Best::new();
    // double-double first
    for r in ways.iter().filter(|r| r.near < 30.0).take(3) {
        // (the tails at 2^-78 first; at 2^-106 when that was nearly enough)
        for p in [78, 106] {
            let Some(v) = at.go::<Dd>(r, q, p, w) else { break };
            if best.offer(&v) {
                return best.v;
            }
            if !best.lost.is_some_and(|l| l < 27.0) || w.stopped {
                break;
            }
        }
    }
    // then balls, with as many bits as it takes
    let mut tries = 0;
    for r in ways {
        let gamma = matches!(r.way, Way::AtOne | Way::AtInf | Way::StepIn);
        let top = if gamma { o.max_bits.min(GAMMA_BITS) } else { o.max_bits };
        let mut p = (128 + r.near as u64).min(top);
        loop {
            if r.way != Way::Direct {
                // the logarithm, exponential and angle
                let few = p.min(FACTOR_BITS);
                let price = (300 + few) * (32 + few / 4);
                if w.pay(price).is_none() {
                    break;
                }
            }
            w.too_long = false;
            let v = at.go::<Ball>(r, q, p, w);
            if w.stopped {
                return best.v;
            }
            if v.as_ref().is_some_and(|v| best.offer(v)) {
                return best.v;
            }
            if v.is_some() && p >= 256 {
                // a part that stays around 0 may be 0
                if let Some((zr, zi)) = zero(tries, w) {
                    if zr {
                        (best.v.re, best.v.err_re) = (0.0, 0.0);
                    }
                    if zi {
                        (best.v.im, best.v.err_im) = (0.0, 0.0);
                    }
                    let rel = |v: f64, e: f64| e <= 0.51 * ulp(v);
                    if (zr || zi) && rel(best.v.re, best.v.err_re) && rel(best.v.im, best.v.err_im) {
                        best.v.status = Status::Ok;
                        return best.v;
                    }
                }
                tries += 1;
            }
            // (a part below 2^-2300 of the other is 0 as a double, or the other overflows)
            if (best.v.status == Status::OkModulus && p >= 2400) || w.too_long {
                break;
            }
            if p >= top || w.left < 64 * (300 + p) {
                // (the precision of the gamma function doesn't grow)
                w.limited |= w.left < 64 * (300 + p) || (!gamma && top < MOST_BITS);
                break;
            }
            p = match (v, best.lost) {
                // (with not a bit known, how many are missing isn't known either)
                (Some(_), Some(l)) if l < GOAL - 4.0 => p + l.max(0.0) as u64 + 24,
                _ => 2 * p,
            }
            .min(top);
        }
        if best.v.status == Status::OkModulus {
            break;
        }
    }
    best.v
}
