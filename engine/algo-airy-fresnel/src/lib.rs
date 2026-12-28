//! Fresnel integrals C and S in the complex plane, the auxiliary functions f and g, the modified Fresnel integrals F+-, K+-, and
//! the zeros of C, S and C + iS, each real and imaginary part with an error bound. See SPEC.md.
mod sector;
pub mod users;
mod zeros;

pub use crate::zeros::{zero, zeros, Kind, MAX_INDEX};
pub use sf_faddeeva::{Complex, Real, Status, C64};

use crate::sector::{one, parts, pow2, up, Arg, Parts, EXACT};
use num_traits::{Signed, ToPrimitive, Zero};
use sagebrush_ball::{pi, Ball};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// The number of a zero is 0, or above `MAX_INDEX`.
    Index,
    /// No zeros asked for in `users::scipy::fresnel_zeros`.
    Count,
    /// `stop` said so.
    Stopped,
    /// A zero was not certified. No such case is known.
    Uncertain,
}

/// Working precisions, tried in this order.
const PRECISIONS: [u64; 6] = [80, 160, 320, 640, 1280, 2560];

/// The double next to a ball, with a bound; None if the ball is wider than 2^-63 of itself, or its sign is unknown for a result
/// that underflows or overflows. `force`: an answer with whatever bound there is.
fn to_real(b: &Ball, force: bool) -> Option<Real> {
    if !b.is_finite() {
        return force.then_some(Real { value: f64::NAN, err: f64::INFINITY, status: Status::Uncertain });
    }
    let (m, e) = b.mid();
    if m.is_zero() && b.is_exact() {
        return Some(Real { value: 0.0, err: 0.0, status: Status::Ok });
    }
    let sign = if m.is_negative() { -1.0 } else { 1.0 };
    if !b.contains_zero() {
        if b.upper_abs().le_pow2(-1080) {
            return Some(Real { value: 0.0 * sign, err: pow2(-1074), status: Status::Ok });
        }
        if !b.lower_abs().le_pow2(1025) {
            return Some(Real { value: f64::INFINITY * sign, err: f64::INFINITY, status: Status::Overflow });
        }
    }
    let known = b.rel_accuracy_bits() >= 64;
    if !known && !force {
        return None;
    }
    let status = if known { Status::Ok } else { Status::Uncertain };
    // the nearest multiple q 2^k of the last place, ties to even
    let bits = m.bits() as i64;
    let k = (e + bits - 53).max(-1074);
    let a = m.abs();
    let q = if k <= e {
        a << (e - k) as u64
    } else {
        let s = (k - e) as u64;
        let q = &a >> s;
        let (half, rest) = (a.bit(s - 1), a.trailing_zeros().unwrap_or(0) < s - 1);
        if half && (rest || q.bit(0)) { q + 1u32 } else { q }
    };
    let value = q.to_u64().unwrap_or(0) as f64 * pow2(k.clamp(-1074, 1000) / 2) * pow2(k.min(1000) - k.clamp(-1074, 1000) / 2) * sign;
    if value.is_infinite() {
        // (without the digits it need not be infinite)
        return Some(if known { Real { value, err: f64::INFINITY, status: Status::Overflow } } else { Real { value: f64::NAN, err: f64::INFINITY, status } });
    }
    let q = if m.is_negative() { -q } else { q };
    let err = up(Ball::exact(q, k).sub(&Ball::exact(m, e), EXACT).upper_abs().add(b.rad()));
    Some(Real { value, err, status })
}

/// The parts of a result, each kept from the first precision that settles it.
fn settle<const N: usize>(mut f: impl FnMut(u64) -> Option<[Ball; N]>) -> [Real; N] {
    let mut out = [None; N];
    let mut last = None;
    for p in PRECISIONS {
        if let Some(b) = f(p) {
            for (o, b) in out.iter_mut().zip(&b) {
                *o = o.or_else(|| to_real(b, false));
            }
            last = Some(b);
        }
        if out.iter().all(Option::is_some) {
            break;
        }
    }
    let nothing = Real { value: f64::NAN, err: f64::INFINITY, status: Status::Uncertain };
    std::array::from_fn(|i| out[i].or_else(|| to_real(&last.as_ref()?[i], true)).unwrap_or(nothing))
}

fn exactly(value: f64) -> Real {
    let status = if value.is_nan() { Status::Undefined } else { Status::Ok };
    Real { value, err: if value.is_nan() { f64::INFINITY } else { 0.0 }, status }
}
fn negated(r: Real) -> Real {
    Real { value: -r.value, ..r }
}
fn signed(r: Real, s: f64) -> Real {
    if s.is_sign_negative() { negated(r) } else { r }
}
fn join(re: Real, im: Real) -> Complex {
    let rank = |s| [Status::Ok, Status::Overflow, Status::Uncertain, Status::Undefined].iter().position(|&t| t == s);
    let status = if rank(re.status) > rank(im.status) { re.status } else { im.status };
    Complex { value: C64::new(re.value, im.value), err: C64::new(re.err, im.err), status }
}

/// C(z) and S(z).
pub fn fresnel(z: C64) -> (Complex, Complex) {
    let (x, y) = (z.re, z.im);
    // C(iz) = i C(z) and S(iz) = -i S(z), with C(conj z) = conj C(z): the parts for x + iy from those for y + ix
    if y.abs() > x.abs() || y.is_infinite() && !x.is_infinite() {
        let (c, s) = fresnel(C64::new(y, x));
        let swap = |v: Complex| Complex { value: C64::new(v.value.im, v.value.re), err: C64::new(v.err.im, v.err.re), status: v.status };
        let (c, mut s) = (swap(c), swap(s));
        s.value = C64::new(-s.value.re, -s.value.im);
        return (c, s);
    }
    if y == 0.0 && !x.is_nan() {
        return on_axis(x, y);
    }
    let (Some(a), Some(b)) = (Ball::from_f64_exact(x.abs()), Ball::from_f64_exact(y.abs())) else {
        let nan = join(exactly(f64::NAN), exactly(f64::NAN));
        return (nan, nan);
    };
    let a = Arg::plain(a, b);
    let [c1, c2, s1, s2] = settle(|p| sector::cs(&a, p).map(|(c, s)| [c.re, c.im, s.re, s.im]));
    (join(signed(c1, x), signed(c2, y)), join(signed(s1, x), signed(s2, y)))
}

/// y = +-0: real values, and imaginary zeros with the sign of y cos(pi x^2/2) and y sin(pi x^2/2).
fn on_axis(x: f64, y: f64) -> (Complex, Complex) {
    let (c, s) = sf_faddeeva::fresnel(x);
    let (mut nc, mut ns) = (false, false);
    if let Some(b) = Ball::from_f64_exact(x) {
        let (k, r) = sector::quarters(&b.sqr(EXACT));
        // x^2 = k + r mod 4, |r| <= 1/2
        let (zero, neg) = (r.contains_zero(), r.is_negative());
        // where the cosine or the sine is 0 the next term of the Taylor series decides (SPEC.md)
        nc = k == 2 || k == 1 && !zero && !neg || k == 3 && neg;
        ns = k == 3 || k == 0 && (zero || neg) || k == 2 && !zero && !neg;
    }
    let im = |n: bool| exactly(if n { -y } else { y });
    (join(c, im(nc)), join(s, im(ns)))
}

/// f(x) and g(x), DLMF 7.2.10 and 7.2.11.
pub fn auxiliary(x: f64) -> (Real, Real) {
    if x.is_infinite() && x > 0.0 {
        return (exactly(0.0), exactly(0.0));
    }
    let Some(b) = Ball::from_f64_exact(x.abs()) else { return (exactly(f64::NAN), exactly(f64::NAN)) };
    if x == 0.0 {
        return (exactly(0.5), exactly(0.5));
    }
    let a = Arg::plain(b, Ball::zero());
    let [f, g] = settle(|p| {
        let Parts { c, s, f, g, .. } = parts(&a, p)?;
        // f(-x) = cos - sin - f(x), g(-x) = cos + sin - g(x)
        Some(if x > 0.0 { [f, g] } else { [c.sub(&s, p).sub(&f, p), c.add(&s, p).sub(&g, p)] })
    });
    (f, g)
}

/// F(x) = int_x^inf e^(i t^2) dt and K(x) = e^(-i(x^2 + pi/4)) F(x)/sqrt(pi).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Modified {
    pub f: Complex,
    pub k: Complex,
}

/// F+ and K+.
pub fn modified_plus(x: f64) -> Modified {
    let nan = exactly(f64::NAN);
    if x == f64::INFINITY {
        let zero = join(exactly(0.0), exactly(0.0));
        return Modified { f: zero, k: zero };
    }
    // for x = -inf F is the whole integral, and K has no limit
    let b = match Ball::from_f64_exact(x.abs()) {
        Some(b) => b,
        None if x.is_nan() => return Modified { f: join(nan, nan), k: join(nan, nan) },
        None => {
            let [r] = settle(|p| Some([pi(p + 4).mul_2exp(-1).sqrt(p)?]));
            return Modified { f: join(r, r), k: join(nan, nan) };
        }
    };
    let a = Arg::modified(b);
    let [f1, f2, k1, k2] = settle(|p| {
        let v = parts(&a, p)?;
        let scale = pi(p + 4).mul_2exp(-1).sqrt(p + 4)?;
        let k = (v.f.add(&v.g, p).mul_2exp(-1), v.d.mul_2exp(-1));
        let (hc, hs, k) = if x < 0.0 {
            // F(-x) = sqrt(pi) e^(i pi/4) - F(x), K(-x) = e^(-i x^2) - K(x)
            (one().sub(&v.hc, p), one().sub(&v.hs, p), (v.c.sub(&k.0, p), v.s.add(&k.1, p).neg()))
        } else {
            (v.hc, v.hs, k)
        };
        Some([hc.mul(&scale, p), hs.mul(&scale, p), k.0, k.1])
    });
    // K(+-0) = 1/2 +- 0i
    Modified { f: join(f1, f2), k: join(k1, if x == 0.0 { exactly(x) } else { k2 }) }
}

/// F- and K-, the conjugates.
pub fn modified_minus(x: f64) -> Modified {
    let m = modified_plus(x);
    let conj = |v: Complex| Complex { value: C64::new(v.value.re, -v.value.im), ..v };
    Modified { f: conj(m.f), k: conj(m.k) }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// Rounded once, also to a multiple of 2^-1074; ties to even; the ends of the range.
    #[test]
    fn rounding() {
        let to = |m: i64, e: i64| to_real(&Ball::exact(m.into(), e), false).unwrap();
        let unit = pow2(-1074);
        // 1/2 + 2^-60, 1/2, 3/2 and 5/2 units; 2^-1081 with its sign
        assert_eq!([to((1 << 59) + 1, -1134).value, to(1, -1075).value, to(3, -1075).value, to(5, -1075).value], [unit, 0.0, 2.0 * unit, 2.0 * unit]);
        assert!(to(-1, -1081).value.to_bits() == (-0.0f64).to_bits() && to(-1, -1081).err == unit && to(-1, -1075).value.to_bits() == (-0.0f64).to_bits());
        assert_eq!((to((1 << 53) + 1, 0).value, to((1 << 53) + 3, 0).value, to((1 << 53) + 3, 0).err), (pow2(53), pow2(53) + 4.0, 1.0));
        assert_eq!((to(3, 5).value, to(3, 5).err), (96.0, 0.0));
        // 2^1024 - 2^970 is the first infinite value
        let top = (1 << 54) - 1;
        assert_eq!((to(top, 970).value, to(-top, 970).value, to(top, 970).status), (f64::INFINITY, f64::NEG_INFINITY, Status::Overflow));
        assert_eq!((to(2 * top - 1, 969).value, to(1, 5000).value, to(-1, 5000).value), (f64::MAX, f64::INFINITY, f64::NEG_INFINITY));
        // too wide, or of unknown sign
        let wide = |r: i64| Ball::one().add_error(sagebrush_ball::Mag::pow2(r));
        assert!(to_real(&wide(-65), false).is_some() && to_real(&wide(-60), false).is_none());
        let r = to_real(&wide(-60), true).unwrap();
        assert!(r.value == 1.0 && r.err == pow2(-60) && r.status == Status::Uncertain);
        assert!(to_real(&Ball::zero().add_error(sagebrush_ball::Mag::pow2(-2000)), false).is_none());
        let r = to_real(&Ball::one().add_error(sagebrush_ball::Mag::pow2(-1)).mul_2exp(1024), true).unwrap();
        assert!(r.value.is_nan() && r.err == f64::INFINITY && r.status == Status::Uncertain);
    }
    /// The worse status of two parts is that of the whole, in this order.
    #[test]
    fn statuses() {
        let order = [Status::Ok, Status::Overflow, Status::Uncertain, Status::Undefined];
        for (i, &a) in order.iter().enumerate() {
            for (j, &b) in order.iter().enumerate() {
                let r = |status| Real { value: 1.0, err: 0.0, status };
                assert_eq!(join(r(a), r(b)).status, order[i.max(j)]);
            }
        }
    }
    /// A part that no precision settles comes out as Uncertain with an honest bound, beside one that is settled.
    #[test]
    fn unsettled() {
        let wide = Ball::one().add_error(sagebrush_ball::Mag::pow2(-50));
        let [a, b] = settle(|_| Some([Ball::one(), wide.clone()]));
        assert!(a.status == Status::Ok && b.status == Status::Uncertain && b.value == 1.0 && b.err >= pow2(-50));
        let [c] = settle(|_| None);
        assert!(c.value.is_nan() && c.status == Status::Uncertain);
    }
}
