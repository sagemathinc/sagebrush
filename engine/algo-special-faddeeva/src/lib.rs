//! The Faddeeva function w(z) = e^(-z^2) erfc(-iz) and its family in the complex plane, with an error bound for each real and
//! imaginary part. See SPEC.md.
mod db;
#[allow(dead_code)]
mod dd;
mod fast;
mod slow;
mod tables;
pub mod ball;
pub mod users;
mod voigt;

pub use voigt::{voigt, voigt_partials, Voigt, VoigtPartials};

use db::{pow2, Db, S};
use fast::C;
use sagebrush_ball::{Ball, CBall};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct C64 {
    pub re: f64,
    pub im: f64,
}
impl C64 {
    pub const fn new(re: f64, im: f64) -> C64 {
        C64 { re, im }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Func {
    /// w(z) = e^(-z^2) erfc(-iz)
    W,
    /// w'(z) = -2 z w(z) + 2i/sqrt(pi)
    WPrime,
    Erf,
    Erfc,
    /// e^(z^2) erfc(z)
    Erfcx,
    /// -i erf(iz)
    Erfi,
    /// e^(-z^2) int_0^z e^(t^2) dt
    Dawson,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// The bounds hold and are at most 0.502 units in the last place of each part (for a subnormal one the error is, but the bound is 2^-1074).
    Ok,
    /// At least one part is beyond the largest double and given as the infinity of its sign (its bound is infinite); or the
    /// argument is infinite and so is the limit.
    Overflow,
    /// NaN in the argument, or an infinite argument where there is no limit: at least one part is NaN.
    Undefined,
    /// A part has a larger bound, because its sign or its digits were not found with 10000 bits. No such argument is known.
    Uncertain,
}

/// A real number and a bound for its absolute error.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Real {
    pub value: f64,
    pub err: f64,
    pub status: Status,
}
/// A complex number, with a bound for the absolute error of each part.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Complex {
    pub value: C64,
    pub err: C64,
    pub status: Status,
}

/// An error of an argument.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// A negative width.
    Negative,
    /// Both widths are 0.
    BothZero,
    Nan,
    /// The precision is outside 2..=4096.
    Precision,
    /// No enclosure was found: the ball is too wide, or e^(-z^2) is needed with |Re z^2| > 2^30 or |2xy| >= 2^65536 (SPEC.md).
    Range,
}

/// Is s known well enough: to 2^-62 of itself, or certainly an infinity or a zero in doubles, of a known sign?
fn known(s: S) -> bool {
    let a = s.m.m.hi.abs();
    s.is_zero() || s.m.r <= a * 2.1684043449710089e-19 || s.sign() != 0 && s.m.r <= a * 0.5 && (s.e > 1030 || s.e < -1090)
}

/// The nearest double and the bound for its error.
fn round(s: S) -> Real {
    if s.is_zero() {
        return Real { value: 0.0, err: 0.0, status: Status::Ok };
    }
    let Db { m, r } = s.m;
    if !(r <= f64::MAX) {
        return Real { value: f64::NAN, err: f64::INFINITY, status: Status::Uncertain };
    }
    let status = if known(s) { Status::Ok } else { Status::Uncertain };
    // |m.hi| < 2 or so
    if s.e < -1090 {
        let e = pow2((s.e + 3).max(-1074));
        return Real { value: 0f64.copysign(m.hi), err: e, status };
    }
    let k = s.e.min(1100);
    // (in two steps, of which only the last can round or overflow)
    let half = k / 2;
    let value = m.hi * pow2(half) * pow2(k - half);
    if value.is_infinite() {
        return Real { value, err: f64::INFINITY, status: if status == Status::Ok { Status::Overflow } else { status } };
    }
    // v 2^k over 2^-1074, exactly, for |v| 2^k <= 2^-1021 (large factors first, so that nothing underflows on the way)
    let unit = |v: f64| v * pow2(600) * pow2(half) * pow2(474) * pow2(k - half);
    if value.abs() <= f64::MIN_POSITIVE {
        // rounded once, from the pair, to a multiple of 2^-1074; |hi| <= 2^52 in that unit
        let hi = unit(m.hi);
        let near = hi.round_ties_even();
        let rest = (hi - near) + unit(m.lo);
        let step = if rest > 0.5 { 1.0 } else if rest < -0.5 { -1.0 } else { 0.0 };
        let value = ((near + step) * pow2(-1074)).copysign(m.hi);
        let err = if rest == 0.0 && r == 0.0 { 0.0 } else { pow2(-1074) };
        return Real { value, err, status };
    }
    let e = (m.lo.abs() + r) * (1.0 + 1e-14);
    let mut err = e * pow2(half) * pow2(k - half) * (1.0 + 1e-14);
    if e > 0.0 && err < f64::MIN_POSITIVE {
        err = unit(e).ceil() * pow2(-1074); // rounded up, once
    }
    Real { value, err, status }
}

fn join(re: Real, im: Real) -> Complex {
    let worst = |a: Status, b: Status| {
        for s in [Status::Undefined, Status::Uncertain, Status::Overflow] {
            if a == s || b == s {
                return s;
            }
        }
        Status::Ok
    };
    Complex { value: C64::new(re.value, im.value), err: C64::new(re.err, im.err), status: worst(re.status, im.status) }
}

/// Precisions of the ball path, from about 192 bits on (`shift` more for a large argument of the sine, or for known cancellation).
fn precisions(shift: i64) -> impl Iterator<Item = u64> {
    let mut p = 192 + shift.clamp(0, 9600) as u64;
    std::iter::from_fn(move || {
        let q = p;
        p *= 2;
        (q <= slow::MAX_PREC).then_some(q)
    })
}

fn exponent(x: f64) -> i64 {
    ((x.to_bits() >> 52) & 0x7ff) as i64 - 1022
}

/// Which parts are exactly zero (by symmetry): their sign, from the limit.
fn zero_parts(f: Func, z: C64) -> (Option<f64>, Option<f64>) {
    let (x, y) = (z.re, z.im);
    let on = |c: bool, v: f64| if c { Some(0f64.copysign(v)) } else { None };
    match f {
        // Im w(x + iy) = x (positive) next to x = 0
        Func::W => (None, on(x == 0.0, x)),
        // Re w'(x + iy) = x Re w''(iy), and w''(iy) < 0
        Func::WPrime => (on(x == 0.0, -x), None),
        // w(iz): Im = -y (positive) next to y = 0
        Func::Erfcx => (None, on(y == 0.0, -y)),
        Func::Erf | Func::Erfi => (on(x == 0.0, x), on(y == 0.0, y)),
        Func::Erfc => (None, on(y == 0.0, -y)),
        // Im D(x + iy) = y D'(x), and D' = 1 - 2 x D(x) changes its sign at 0.924138873004591767..., just above the double here
        Func::Dawson => (on(x == 0.0, x), on(y == 0.0, if x.abs() <= 0.9241388730045917 { y } else { -y })),
    }
}

fn fast_eval(f: Func, z: C64) -> C {
    let (x, y) = (S::f(z.re.abs()), S::f(z.im.abs()));
    let (nx, ny) = (z.re < 0.0, z.im < 0.0);
    let signs = |(a, b): C, na: bool, nb: bool| (if na { a.neg() } else { a }, if nb { b.neg() } else { b });
    match f {
        // w(-conj z) = conj w(z)
        Func::W => signs(fast::w(x, y, ny), false, nx),
        // w(iz), iz = -y + ix
        Func::Erfcx => signs(fast::w(y, x, nx), false, !ny),
        // w'(-conj z) = -conj w'(z)
        Func::WPrime => signs(fast::deriv(x, y, ny), nx, false),
        Func::Erf => signs(fast::erf(x, y), nx, ny),
        // erfi(x + iy) = b + ia, a + ib = erf(y + ix)
        Func::Erfi => {
            let (a, b) = fast::erf(y, x);
            signs((b, a), nx, ny)
        }
        Func::Erfc => signs(fast::erfc(x, y, nx), false, ny),
        Func::Dawson => signs(fast::dawson(x, y), nx, ny),
    }
}

/// f(z) with a bound for each part.
pub fn eval(f: Func, z: C64) -> Complex {
    if !z.re.is_finite() || !z.im.is_finite() {
        return at_infinity(f, z);
    }
    let (mut zr, zi) = zero_parts(f, z);
    if f == Func::Erfc && z.re == 0.0 {
        zr = Some(1.0); // Re erfc(iy) = 1
    }
    let ok = |v: &C| (zr.is_some() || known(v.0)) && (zi.is_some() || known(v.1));
    let mut v = fast_eval(f, z);
    if !ok(&v) {
        if let (Some(a), Some(b)) = (Ball::from_f64_exact(z.re), Ball::from_f64_exact(z.im)) {
            let zb = CBall::new(a, b);
            for p in precisions(exponent(z.re) + exponent(z.im)) {
                if let Some(b) = slow::eval(f, &zb, p, true) {
                    v = slow::to_c(&b);
                    if ok(&v) {
                        break;
                    }
                }
            }
        }
    }
    let part = |z: Option<f64>, s: S| match z {
        Some(value) => Real { value, err: 0.0, status: Status::Ok },
        None => round(s),
    };
    join(part(zr, v.0), part(zi, v.1))
}

/// Limits at infinity, where they exist; NaN.
fn at_infinity(f: Func, z: C64) -> Complex {
    let (x, y) = (z.re, z.im);
    let ex = |value: f64| {
        let status = if value.is_nan() { Status::Undefined } else if value.is_infinite() { Status::Overflow } else { Status::Ok };
        Real { value, err: if value.is_finite() { 0.0 } else { f64::INFINITY }, status }
    };
    let zero = |s: f64| 0f64.copysign(s);
    let nan = f64::NAN;
    let swap = |c: Complex| Complex { value: C64::new(c.value.im, c.value.re), err: C64::new(c.err.im, c.err.re), status: c.status };
    if x.is_nan() || y.is_nan() {
        // a part that is 0 by symmetry stays; Re erfc(iy) = 1
        let (a, b) = zero_parts(f, z);
        let a = if f == Func::Erfc && x == 0.0 { Some(1.0) } else { a };
        // (Im D(x) = 0 has no known sign for x = NaN: it comes out as -y)
        return join(ex(a.unwrap_or(nan)), ex(b.unwrap_or(nan)));
    }
    let (r, i) = match f {
        Func::W => {
            if y == f64::NEG_INFINITY {
                if x == 0.0 { (f64::INFINITY, zero(x)) } else { (nan, nan) }
            } else {
                // w ~ i/(sqrt(pi) z) = (y + ix)/(sqrt(pi) |z|^2)
                (if y == 0.0 { 0.0 } else { zero(y) }, zero(x))
            }
        }
        Func::WPrime => {
            if y == f64::NEG_INFINITY {
                if x == 0.0 { (zero(-x), f64::INFINITY) } else { (nan, nan) }
            } else {
                // w' ~ -i/(sqrt(pi) z^2) = (-2xy + i(y^2 - x^2))/(sqrt(pi) |z|^4)
                (zero(-x) * if y < 0.0 { -1.0 } else { 1.0 }, if y.is_infinite() { 0.0 } else { -0.0 })
            }
        }
        // w(-y + ix)
        Func::Erfcx => {
            let c = at_infinity(Func::W, C64::new(-y, x));
            (c.value.re, c.value.im)
        }
        Func::Erf | Func::Erfc => {
            if y.is_infinite() && (x != 0.0) {
                (nan, nan)
            } else if y.is_infinite() {
                if f == Func::Erf { (x, y) } else { (1.0, -y) }
            } else if f == Func::Erf {
                (1f64.copysign(x), zero(y))
            } else {
                (if x > 0.0 { 0.0 } else { 2.0 }, zero(-y))
            }
        }
        // b + ia, a + ib = erf(y + ix)
        Func::Erfi => return swap(at_infinity(Func::Erf, C64::new(y, x))),
        Func::Dawson => {
            if y.is_infinite() {
                if x == 0.0 { (x, y) } else { (nan, nan) }
            } else {
                // D ~ 1/(2z)
                (zero(x), zero(-y))
            }
        }
    };
    join(ex(r), ex(i))
}

/// The value alone; NaN in a part whose bound could not be met.
pub(crate) fn plain(c: Complex) -> C64 {
    if c.status != Status::Uncertain {
        return c.value;
    }
    let one = |v: f64, e: f64| if e <= v.abs() * 2.3e-16 { v } else { f64::NAN };
    C64::new(one(c.value.re, c.err.re), one(c.value.im, c.err.im))
}

pub fn w(z: C64) -> C64 {
    plain(eval(Func::W, z))
}
pub fn w_prime(z: C64) -> C64 {
    plain(eval(Func::WPrime, z))
}
pub fn erf(z: C64) -> C64 {
    plain(eval(Func::Erf, z))
}
pub fn erfc(z: C64) -> C64 {
    plain(eval(Func::Erfc, z))
}
pub fn erfcx(z: C64) -> C64 {
    plain(eval(Func::Erfcx, z))
}
pub fn erfi(z: C64) -> C64 {
    plain(eval(Func::Erfi, z))
}
pub fn dawson(z: C64) -> C64 {
    plain(eval(Func::Dawson, z))
}

/// f(x) for real x and f one of Erf, Erfc, Erfcx, Erfi, Dawson; for W and WPrime the real part.
pub fn eval_real(f: Func, x: f64) -> Real {
    let c = eval(f, C64::new(x, 0.0));
    Real { value: c.value.re, err: c.err.re, status: if c.value.re.is_infinite() { Status::Overflow } else if c.value.re.is_nan() { Status::Undefined } else { match c.status { Status::Uncertain => Status::Uncertain, _ => Status::Ok } } }
}

/// Fresnel's integrals C(x) = int_0^x cos(pi t^2/2) dt and S(x) = int_0^x sin(pi t^2/2) dt.
pub fn fresnel(x: f64) -> (Real, Real) {
    if x.is_nan() {
        let n = Real { value: x, err: f64::INFINITY, status: Status::Undefined };
        return (n, n);
    }
    if x.is_infinite() || x == 0.0 {
        let r = Real { value: if x == 0.0 { x } else { 0.5f64.copysign(x) }, err: 0.0, status: Status::Ok };
        return (r, r);
    }
    let (c, s) = fast::fresnel(x.abs());
    let f = |v: S| round(if x < 0.0 { v.neg() } else { v });
    (f(c), f(s))
}

#[cfg(test)]
mod tests {
    use super::*;
    use sagebrush_ball::Mag;

    /// The size of a set of points: `full` with FULL=1 in the environment, else `small`.
    fn part(full: usize, small: usize) -> usize {
        if std::env::var("FULL").is_ok() { full } else { small }
    }

    fn to_ball(s: S) -> (Ball, f64) {
        let f = |x: f64| Ball::from_f64_exact(x).unwrap();
        (f(s.m.m.hi).add(&f(s.m.m.lo), 4000).mul_2exp(s.e), s.m.r)
    }

    /// How much of its radius the double path uses: |midpoint - value|/radius, the larger part; None where a part has no radius or
    /// is not known to 2^-62. The value comes from the ball path with 400 bits more than the smaller part needs.
    fn used(f: Func, x: f64, y: f64) -> Option<f64> {
        let v = fast_eval(f, C64::new(x, y));
        let small = [x, y].iter().map(|t| if *t == 0.0 { 0 } else { -exponent(*t) }).max()?.max(0) as u64;
        let b = slow::eval(f, &CBall::new(Ball::from_f64_exact(x)?, Ball::from_f64_exact(y)?), 2000 + 3 * small, true)?;
        let mut worst: f64 = 0.0;
        for (s, b) in [(v.0, &b.re), (v.1, &b.im)] {
            if s.m.r == 0.0 || !known(s) || s.e.abs() > 1100 {
                continue;
            }
            let (m, r) = to_ball(s);
            let d = m.sub(b, 4000).mul_2exp(-s.e);
            assert!(d.rad() < Mag::pow2(-200), "{f:?} {x:e} {y:e}");
            worst = worst.max(d.to_f64_approx().abs() / r);
        }
        Some(worst)
    }

    fn rng(seed: &mut u64) -> f64 {
        *seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (*seed >> 11) as f64 / 9007199254740992.0
    }
    fn exact(x: f64) -> Ball {
        Ball::from_f64_exact(x).unwrap()
    }
    fn within(s: Db, t: &Ball) -> bool {
        let m = exact(s.m.hi).add(&exact(s.m.lo), 4000).sub(t, 4000);
        let r = exact(s.r);
        [r.sub(&m, 4000), r.add(&m, 4000)].iter().all(|d| !num_traits::Signed::is_negative(&d.lower().0))
    }

    /// The reduction by pi/2 over its whole range: |r| <= pi/4 + 2^-48, r + k pi/2 = 2xy, the sine and the cosine.
    #[test]
    fn reduction_holds() {
        let mut seed = 3;
        let hp = sagebrush_ball::pi(400).mul_2exp(-1);
        let (mut moved, mut most) = (0, 0.0f64);
        for i in 0..part(60_000, 15_000) as i64 {
            // half of the points in the last binades
            let e = if i % 2 == 0 { 49 - (i / 2) % 3 } else { 10 + (i / 2) % 40 };
            let (mut a, b) = (1.0 + rng(&mut seed), 1.0 + rng(&mut seed));
            if i % 5 == 0 {
                // next to an odd multiple of pi/4
                let q = (a * b * pow2(e + 1) / dd_pio2()).floor() + 0.5;
                a = (q * dd_pio2() / pow2(e + 1) / b).clamp(1.0, 2.0 - 1e-15);
            }
            let p = dd::Dw::from_product(a * pow2(e + 1), b);
            let (r, k) = db::reduce_large(p);
            assert!(r.m.hi.abs() <= std::f64::consts::FRAC_PI_4 + 3.6e-15 && k == k.trunc(), "{a:e} {b:e} {e}: {r:?}");
            assert!(r.r >= 2.5e-32 && r.r < 4e-31, "{r:?}"); // (2^-160 k and the last low part, for which there is no other trace)
            let t = exact(a).mul(&exact(b), 400).mul_2exp(e + 1);
            assert!(within(r, &t.sub(&hp.mul(&exact(k), 400), 400)), "{a:e} {b:e} {e}: {r:?}");
            most = most.max(r.m.hi.abs());
            moved += (k != (p.hi / tables::PIO2.hi).round()) as i32;
            if i % 6 == 0 {
                let (c, s) = db::cos_sin_large(S::f(a).shl(e), S::f(b)).unwrap();
                assert!(within(c.db(), &t.cos(300).unwrap()) && within(s.db(), &t.sin(300).unwrap()), "{a:e} {b:e} {e}");
            }
        }
        assert!(moved > 250 && most > 0.785, "{moved} {most}"); // the correction was needed, and the end of the interval reached
        // whatever isn't reduced is refused
        let one = Db::f(1.0);
        assert!(db::reduced(one, S::d(one), 0.0).is_none() && db::reduced(Db::f(0.7853), S::d(Db::f(0.7853)), 0.0).is_some());
        assert!(db::cos_sin(S { m: Db { m: dd::Dw::from_f64(1.0), r: 0.002 }, e: 0 }).is_none());
    }
    fn dd_pio2() -> f64 {
        std::f64::consts::FRAC_PI_2
    }

    /// "Nothing known" times 0, times a value about 0 or times itself is not an exact 0.
    #[test]
    fn unknown_stays_unknown() {
        let any = S { m: Db { m: dd::Dw::ZERO, r: 1.0 }, e: 0 };
        for v in [S::ZERO, any, S::NOTHING, S::f(1.0), S::f(-3.0)] {
            for p in [v.mul(S::NOTHING), S::NOTHING.mul(v), S::NOTHING.div(v), v.div(S::NOTHING), v.sub(S::NOTHING.mul(v))] {
                assert!(!p.is_zero() && !known(p) && !(p.m.r <= f64::MAX) && p.sign() == 0, "{v:?} {p:?}");
                assert_eq!(round(p).status, Status::Uncertain);
            }
        }
        assert!(S::ZERO.mul(any).is_zero() && any.mul(any).m.r >= 1.0);
    }

    /// Re (w + z w') on the real axis is (1 - 2x^2) e^(-x^2), here to 300 bits by mpmath. (Every caller has its own formula there, so
    /// no public function shows it.)
    #[test]
    fn heat_on_the_axis() {
        for (x, hi, lo) in [(0.0, 1.0, 0.0), (1.5, -0.36889728596652516, -2.183291529579582e-17)] {
            let v = fast::heat(S::f(x), S::ZERO).db();
            assert!(v.m.hi == hi && (v.m.lo - lo).abs() < 1e-30 && v.r < 1e-29, "{x} {v:?}");
        }
    }

    /// The parts of the bounds that rounding radii hide, one by one: each fails if its part is left out.
    #[test]
    fn single_bounds() {
        let (x, y) = (Db::f(3.0), Db::f(0.5));
        // a bound given for the rule is in the result
        for mid in [true, false] {
            let (a, b) = fast::nodes(x, y, mid, 1e-10);
            assert!(a.db().r >= 1e-10 && b.db().r >= 1e-10);
            // a radius of x or y: the values at its ends are enclosed
            let r = 1e-9;
            for (x1, y1) in [(3.0 + r, 0.5), (3.0 - r, 0.5), (3.0, 0.5 + r), (3.0, 0.5 - r)] {
                let wide = if x1 == 3.0 { fast::nodes(x, y.widen(r), mid, 0.0) } else { fast::nodes(x.widen(r), y, mid, 0.0) };
                let at = fast::nodes(Db::f(x1), Db::f(y1), mid, 0.0);
                for (w, a) in [(wide.0, at.0), (wide.1, at.1)] {
                    assert!((w.db().m.hi - a.db().m.hi).abs() <= w.db().r * 1.0001, "{w:?} {a:?}");
                }
            }
        }
        // EPS_LOW and EPS_HIGH: SPEC.md's formula, once more in doubles
        let (h, pi) = (tables::H, std::f64::consts::PI);
        let tail = 32.0 / (pi * h) * (-(25.0 * h) * (25.0 * h)).exp() / (1.0 - (-50.0 * h * h).exp());
        for (eps, a) in [(tables::EPS_LOW, 10.0f64), (tables::EPS_HIGH, 8.0)] {
            let e = 2.0 * 2.0 * 2.0 / pi.sqrt() * (a * a - 2.0 * pi * a / h).exp() + tail;
            assert!((eps / e - 1.0).abs() < 1e-9, "{eps:e} {e:e}");
        }
        // the asymptotic series: (pi/2) |R'| and (pi/2) |R''| are at least about those of the first term left out
        for (z, n) in [(32.0f64, 18), (1024.0, 8)] {
            let (e1, e2) = fast::asymptotic_bounds(S::f(z), S::f(0.25));
            let first = (1..=n).map(|m| (m as f64 - 0.5) / (z * z)).product::<f64>() * pi / 2.0 / z;
            let (d1, d2) = (first * 2.0 * n as f64, first * 2.0 * n as f64 * (2.0 * n as f64 + 1.0) / z);
            assert!(e1.db().m.hi > d1 && e1.db().m.hi < 1e4 * d1 && e2.db().m.hi > d2, "{e1:?} {d1:e} {e2:?} {d2:e}");
        }
        // the ball path at few bits against itself at many: its own radius, before anything is rounded outward
        let mut seed = 8;
        for i in 0..part(3000, 600) as u64 {
            let (x, y) = (6.0 * rng(&mut seed), 8.0 * rng(&mut seed) * (i % 4 != 0) as i32 as f64);
            let z = CBall::new(exact(x), exact(y));
            let (a, b) = (slow::w(&z, 8 + i % 60, true).unwrap(), slow::w(&z, 400, true).unwrap());
            assert!(a.contains(&b), "{x:e} {y:e} {}", 8 + i % 60);
        }
        // the quadratic term of a wide ball: w(-i/4) from the ball of radius 1/4 about 0, where the linear one is not enough
        let z = CBall::new(Ball::zero(), Ball::zero().add_error(Mag::pow2(-2)));
        let (a, b) = (slow::w(&z, 60, true).unwrap(), slow::w(&CBall::new(Ball::zero(), exact(-0.25)), 200, true).unwrap());
        assert!(a.contains(&b));
        // e^x: the first power left out of 15, at the end of its interval
        assert!((0..15).fold(1.0, |p, k| p * 0.0225 / (k + 1) as f64) * 1.01 < 7.6e-37);
    }

    /// The radii of the double path hold, also where a search by small steps makes them tightest. `CLIMB=n` for more starts,
    /// `FULL=1` for 4 of them, longer, and every point beside the nodes.
    #[test]
    fn radii_hold() {
        let n: usize = std::env::var("CLIMB").ok().and_then(|s| s.parse().ok()).unwrap_or(part(4, 1));
        // beside the last nodes summed (24.5 h, 24 h) and the first left out, where their terms are largest
        let mut most: f64 = 0.0;
        for k in 92..=108 {
            for d in [-1e-9, 1e-9] {
                for y in &[1e-3, 1e-30, 0.1, 0.5][..part(4, 1)] {
                    most = most.max(used(Func::W, k as f64 * tables::H / 4.0 + d, *y).unwrap_or(0.0));
                }
            }
        }
        assert!(most < 1.0, "beside the last nodes: {most}");
        println!("beside the last nodes: at most {most:.4} of the radius used");
        let mut seed = std::env::var("SEED").ok().and_then(|s| s.parse().ok()).unwrap_or(1u64);
        let mut unit = || {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (seed >> 11) as f64 / 9007199254740992.0
        };
        for f in [Func::W, Func::WPrime, Func::Erf, Func::Erfc, Func::Erfcx, Func::Erfi, Func::Dawson] {
            let mut best = (0.0, 0.0, 0.0);
            for i in 0..3 * n {
                // starts: near the axis, inside, near |z| = 32
                let r = [9.0, 32.0, 32.0 + 0.2 * unit()][i % 3];
                let a = 6.283185307179586 * unit();
                let (mut x, mut y) = (r * a.cos() * if i % 3 == 2 { 1.0 } else { unit() }, r * a.sin() * if i % 2 == 0 { 1.0 } else { unit() * unit() });
                let mut at = used(f, x, y).unwrap_or(0.0);
                let mut step = 0.5;
                for _ in 0..part(25, 10) {
                    let (u, v) = (x + step * (unit() - 0.5), y + step * (unit() - 0.5));
                    let q = used(f, u, v).unwrap_or(0.0);
                    if q > at { (x, y, at) = (u, v, q) } else { step *= 0.8 }
                }
                assert!(at < 1.0, "{f:?} {x:e} {y:e}: {at}");
                if at > best.0 { best = (at, x, y) }
            }
            println!("{f:?}: at most {:.4} of the radius used, at {:e} {:e}", best.0, best.1, best.2);
        }
    }
}
