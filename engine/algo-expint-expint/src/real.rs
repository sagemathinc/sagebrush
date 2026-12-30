//! The real functions, by piecewise polynomials (src/tables.rs) in f64 with the leading terms as pairs.
use crate::dd::*;
use crate::tables::{self as T, Piece};

const GAMMA: Dd = dd(T::GAMMA);
const NAN: f64 = f64::NAN;
const INF: f64 = f64::INFINITY;

#[inline(always)]
fn poly(p: &[f64], t: f64) -> f64 {
    p.iter().rev().fold(0.0, |r, &c| r * t + c)
}
/// The piece of [2^e0, ...) with 2^k parts an octave that holds x; at x + xl.
#[inline(always)]
fn piece(ps: &[Piece], q: &[f64], e0: i32, k: u32, x: f64, xl: f64) -> Dd {
    let i = (x.to_bits() >> (52 - k)) as usize - (((e0 + 1023) as usize) << k);
    let p = &ps[i.min(ps.len() - 1)];
    // (x - c is exact, or c.h is 0 ulps from a zero of the function and it still is)
    let t = (x - p.c.0) + (xl - p.c.1);
    let r = t * poly(&q[p.at..p.at + p.n], t);
    let (s, e) = two_sum(p.a.0, r);
    Dd { h: s, l: e + p.a.1 }
}
/// a / x for any x up to the largest (the exact product overflows above 2^995)
fn over_big(a: Dd, x: f64) -> Dd {
    if x > 1e290 { a.div_f(x * pow2(-100)).scale(-100) } else { a.div_f(x) }
}
/// 1 + s u poly(u), u = 1/x
#[inline(always)]
fn tail(p: &[f64], x: f64, s: f64) -> Dd {
    let u = 1.0 / x;
    let r = s * u * poly(p, u);
    let (a, b) = two_sum(1.0, r);
    Dd { h: a, l: b }
}
/// gamma + log(x + xl) + r
#[inline(always)]
fn log_part(x: f64, xl: f64, r: f64) -> Dd {
    GAMMA + log_fast(x) + Dd { h: r, l: xl / x }
}

/// E1(x + xl) for 0 < x < 2
fn e1_low(x: f64, xl: f64) -> Dd {
    if x < 0.25 { -log_part(x, xl, -x * poly(&T::E1_0, x)) } else { piece(&T::E1_LOW, &T::E1_LOW_Q, -2, 3, x, xl) }
}
/// x e^x E1(x) at x + xl, x >= 2
fn e1_high(x: f64, xl: f64) -> Dd {
    if x < 64.0 { piece(&T::E1_MID, &T::E1_MID_Q, 1, 2, x, xl) } else { tail(&T::E1_INF, x, -1.0) }
}
/// Ei(x + xl) for 0 < x < 4
fn ei_low(x: f64, xl: f64) -> Dd {
    if x < 0.25 { log_part(x, xl, x * poly(&T::EI_0, x)) } else { piece(&T::EI_LOW, &T::EI_LOW_Q, -2, 3, x, xl) }
}
/// x e^-x Ei(x) at x + xl, x >= 4
fn ei_high(x: f64, xl: f64) -> Dd {
    if x < 64.0 { piece(&T::EI_MID, &T::EI_MID_Q, 2, 3, x, xl) } else { tail(&T::EI_INF, x, 1.0) }
}
/// Ei(x) = v 2^k, x > 0; from 20000 on only as an overflow of the right sign
fn ei_pos(x: f64) -> (Dd, i32) {
    if x > 20000.0 {
        return (Dd::new(1.0 / x), 60000);
    }
    if x < 4.0 {
        return (ei_low(x, 0.0), 0);
    }
    let (e, k) = exp_fast(x, 0.0);
    ((e * ei_high(x, 0.0)).div_f(x), k)
}
/// E1(x) = v 2^k, x > 0; from 20000 on only as an underflow
fn e1_pos(x: f64) -> (Dd, i32) {
    if x > 20000.0 {
        return (Dd::new(1.0 / x), -60000);
    }
    if x < 2.0 {
        return (e1_low(x, 0.0), 0);
    }
    let (e, k) = exp_fast(-x, 0.0);
    ((e * e1_high(x, 0.0)).div_f(x), k)
}
/// (E1(x), Ei(x)) as pairs scaled by 2^-k, for the complex functions next to the real axis; x > 0
pub(crate) fn e1_pair(x: f64) -> (Dd, i32) {
    e1_pos(x)
}
pub(crate) fn ei_pair(x: f64) -> (Dd, i32) {
    ei_pos(x)
}

/// E1(x); inf at 0, NaN for x < 0.
pub fn e1(x: f64) -> f64 {
    if x > 0.0 {
        if x > 750.0 {
            return 0.0;
        }
        let (v, k) = e1_pos(x);
        return round_scaled(v, k);
    }
    if x == 0.0 { INF } else { NAN }
}
/// e^x E1(x); inf at 0, NaN for x < 0.
pub fn e1_scaled(x: f64) -> f64 {
    if x >= 2.0 {
        return if x > 1e17 { 1.0 / x } else { e1_high(x, 0.0).div_f(x).f64() };
    }
    if x > 0.0 {
        let (e, k) = exp_fast(x, 0.0);
        return round_scaled(e * e1_low(x, 0.0), k);
    }
    if x == 0.0 { INF } else { NAN }
}
/// Ei(x), the principal value for x > 0; -inf at 0.
pub fn ei(x: f64) -> f64 {
    if x < 0.0 {
        return -e1(-x);
    }
    if x > 0.0 {
        if x > 720.0 {
            return INF;
        }
        let (v, k) = ei_pos(x);
        return round_scaled(v, k);
    }
    if x == 0.0 { -INF } else { NAN }
}
/// e^-x Ei(x); -inf at 0.
pub fn ei_scaled(x: f64) -> f64 {
    if x < 0.0 {
        return -e1_scaled(-x);
    }
    if x >= 4.0 {
        return if x > 1e17 { 1.0 / x } else { ei_high(x, 0.0).div_f(x).f64() };
    }
    if x > 0.0 {
        let (e, k) = exp_fast(-x, 0.0);
        return round_scaled(e * ei_low(x, 0.0), k);
    }
    if x == 0.0 { -INF } else { NAN }
}
/// li(x) = Ei(log x): 0 at 0, -inf at 1, NaN for x < 0.
pub fn li(x: f64) -> f64 {
    if x == 0.0 || x == INF || x.is_nan() || x < 0.0 {
        return if x < 0.0 { NAN } else { x.abs() };
    }
    if x == 1.0 {
        return -INF;
    }
    // (e^L is x itself, so nothing is lost to the size of L)
    let l = log_fast(x);
    if l.h > 0.0 {
        if (l.h - 0.372507).abs() < 1e-3 {
            // (next to the zero of Ei the last bits of the logarithm count)
            let l = log(x);
            return ei_low(l.h, l.l).f64();
        }
        return if l.h < 4.0 { ei_low(l.h, l.l).f64() } else { mul_div(ei_high(l.h, l.l), x, l) };
    }
    let l = -l;
    if l.h < 2.0 { -e1_low(l.h, l.l).f64() } else { -mul_div(e1_high(l.h, l.l), x, l) }
}
fn mul_div(g: Dd, x: f64, l: Dd) -> f64 {
    let q = g / l;
    let (m, k) = frexp(x);
    round_scaled(q.mul_f(m), k)
}

/// The auxiliary functions f(x), g(x) for x >= 32 (DLMF 6.2.17, 6.2.18)
fn fg(x: f64) -> (Dd, Dd) {
    let u = 1.0 / x;
    let v = u * u;
    let (a, b) = two_sum(1.0, -v * poly(&T::F_INF, v));
    let (c, d) = two_sum(1.0, -v * poly(&T::G_INF, v));
    let g = Dd { h: c, l: d }.div_f(x).div_f(x);
    (Dd { h: a, l: b }.div_f(x), g)
}
fn si_pos(x: f64) -> Dd {
    if x < 0.5 {
        let v = x * x;
        return Dd { h: x, l: x * v * poly(&T::SI_0, v) };
    }
    if x < 32.0 {
        return dd(T::PI_2) + ssi_mid(x);
    }
    dd(T::PI_2) + ssi_big(x)
}
/// Si(x) - pi/2, 1/2 <= x < 32, relatively accurate at its zeros
fn ssi_mid(x: f64) -> Dd {
    piece(&T::SSI, &T::SSI_Q, -1, 4, x, 0.0)
}
/// Si(x) - pi/2, x >= 32
fn ssi_big(x: f64) -> Dd {
    if x > 1e100 {
        return if x == INF { ZERO } else { -over_big(sincos_fast(x).1, x) };
    }
    let ((s, c), (f, g)) = (sincos_fast(x), fg(x));
    let v = -(f * c + g * s);
    // (next to a zero, one x in 1500: in pairs throughout, to keep the relative accuracy)
    if v.h.abs() * x < 1e-3 {
        let (v, _, k) = crate::complex::sici_axis(x);
        return v.scale(k);
    }
    v
}
fn ci_pos(x: f64) -> Dd {
    if x < 0.5 {
        let v = x * x;
        return log_part(x, 0.0, v * poly(&T::CI_0, v));
    }
    if x < 32.0 {
        return piece(&T::CI, &T::CI_Q, -1, 4, x, 0.0);
    }
    if x > 1e100 {
        return if x == INF { ZERO } else { over_big(sincos_fast(x).0, x) };
    }
    let ((s, c), (f, g)) = (sincos_fast(x), fg(x));
    let v = f * s - g * c;
    if v.h.abs() * x < 1e-3 {
        let (_, v, k) = crate::complex::sici_axis(x);
        return v.scale(k);
    }
    v
}
pub(crate) fn sici_pair(x: f64) -> (Dd, Dd) {
    (si_pos(x), ci_pos(x))
}
/// Si(x), odd; +-pi/2 at +-inf.
pub fn si(x: f64) -> f64 {
    if x.is_nan() {
        return NAN;
    }
    si_pos(x.abs()).f64().copysign(x)
}
/// Ci(x), and for x < 0 its real part Ci(-x); -inf at 0, 0 at +-inf.
pub fn ci(x: f64) -> f64 {
    if x.is_nan() {
        return NAN;
    }
    if x == 0.0 { -INF } else { ci_pos(x.abs()).f64() }
}
pub fn sici(x: f64) -> (f64, f64) {
    (si(x), ci(x))
}
/// Si(x) - pi/2 without the cancellation for large x > 0.
pub fn ssi(x: f64) -> f64 {
    if x.is_nan() {
        NAN
    } else if x >= 32.0 {
        ssi_big(x).f64()
    } else if x >= 0.5 {
        ssi_mid(x).f64()
    } else if x >= 0.0 {
        (si_pos(x) - dd(T::PI_2)).f64()
    } else {
        (-si_pos(-x) - dd(T::PI_2)).f64()
    }
}

/// (Shi(x), Chi(x)) = (v, w) 2^k, x > 0
pub(crate) fn shichi_pair(x: f64) -> (Dd, Dd, i32) {
    if x < 0.5 {
        let v = x * x;
        return (Dd { h: x, l: x * v * poly(&T::SHI_0, v) }, log_part(x, 0.0, v * poly(&T::CHI_0, v)), 0);
    }
    if x < 1.0 {
        return (piece(&T::SHI, &T::SHI_Q, -1, 3, x, 0.0), piece(&T::CHI, &T::CHI_Q, -1, 3, x, 0.0), 0);
    }
    let (a, k) = ei_pos(x);
    if x > 40.0 {
        return (a, a, k - 1);
    }
    let (b, j) = e1_pos(x);
    let b = b.scale(j - k);
    (a + b, a - b, k - 1)
}
/// Shi(x), odd.
pub fn shi(x: f64) -> f64 {
    shichi(x).0
}
/// Chi(x), and for x < 0 its real part Chi(-x); -inf at 0.
pub fn chi(x: f64) -> f64 {
    shichi(x).1
}
pub fn shichi(x: f64) -> (f64, f64) {
    let a = x.abs();
    if a.is_nan() {
        return (NAN, NAN);
    }
    if a == 0.0 {
        return (x, -INF);
    }
    if a > 720.0 {
        return (INF.copysign(x), INF);
    }
    let (s, c, k) = shichi_pair(a);
    (round_scaled(s, k).copysign(x), round_scaled(c, k))
}
/// e^-x E_2(-x), real part, x >= 64: 1 - x e^-x Ei(x) without the cancellation
pub(crate) fn e2_scaled_far(x: f64) -> f64 {
    let u = 1.0 / x;
    -u * poly(&T::EI_INF, u)
}
