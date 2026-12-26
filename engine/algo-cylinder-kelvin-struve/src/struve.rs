//! H_nu(x), L_nu(x) for x > 0 and |nu| <= 2^30, and the integrals of H_0, L_0. The regions are in SPEC.md, "Method".
use crate::complex::*;
use crate::elem::*;
use crate::tables::*;
use crate::wide;
use spf_bessel_complex as bessel;

/// The asymptotic expansions are tried from here on, if also x^2 >= 4 `FROM` |nu|
const FROM: f64 = 30.0;
/// Below this order the terms of the series beyond n = -nu, where 1/Gamma(n + nu + 3/2) changes to positive arguments, are far too small
/// to matter, if also x^2 < 400 |nu| (SPEC.md, Derivations 2)
const ONE_SIGN: f64 = -1000.0;
/// Do the terms of the series that count have n < -nu?
pub fn stops_early(nu: f64, x: f64) -> bool {
    nu < ONE_SIGN && x * x < -400.0 * nu
}
/// The largest loss of the series in D that is accepted: 2^36
const LOSS: f64 = 68719476736.0;

/// ln x for any x > 0
fn log(x: f64) -> D {
    let (m, e) = frexp1(x);
    ln(D(m, 0.0)) + d(LN2).mulf(e as f64)
}
/// 1/Gamma(z) = m e^l as (m, l), m = 0 for z = 0, -1, ..; |z| < 2^31
fn rgamma(z: D) -> (D, D) {
    // (z = 1/2 itself must not come here: 1 - z would be the same again)
    if z.0 < 0.5 {
        // Gamma(z) Gamma(1 - z) = pi/sin(pi z) (DLMF 5.5.3)
        let (m, l) = rgamma((-z).addf(1.0));
        let (q, f) = split_quarters(z.scale(2.0));
        let s = sincos_quarter(q, f).0;
        return ((s * d(TWO_PI_INV).scale(0.5)).div(m), -l);
    }
    let (mut z, mut m) = (z, D::ONE);
    while z.0 < 25.0 {
        m = m * z;
        z = z.addf(1.0);
    }
    // Stirling's series, DLMF 5.11.1; the first term left out is below 2^-104 for z >= 25
    let r = z.recip();
    let l = z - z.addf(-0.5) * ln(z) - d(LN_SQRT_2PI) - horner(&STIRLING[..12], r.sqr()) * r;
    (m, l)
}
/// (x/2)^a/Gamma(b)
fn front(x: f64, a: D, b: D) -> X {
    let (m, l) = rgamma(b);
    if m.0 == 0.0 {
        return X::ZERO;
    }
    X::new(m, 0).mul_exp((log(x) - d(LN2)) * a + l)
}

/// (sum t_n, t_0 = 1; the sum of the late terms is in f64) or None if the largest term is beyond LOSS |sum|.
/// `ratio(n)` is t_(n+1)/t_n; `done(n)`: |t_(m+1)/t_m| < 1/2 from m = n on
fn series(ratio: impl Fn(f64) -> D, done: impl Fn(f64) -> bool) -> Option<D> {
    let (mut s, mut t, mut top, mut n) = (D::ONE, D::ONE, 1.0f64, 0.0);
    while n < 3000.0 {
        t = t * ratio(n);
        s = s + t;
        n += 1.0;
        top = top.max(t.0.abs());
        if t.0.abs() < 1e-22 * s.0.abs() && done(n) {
            return if top <= LOSS * s.0.abs() { Some(s) } else { None };
        }
    }
    None
}

/// The power series DLMF 11.2.1 (sign = -1), 11.2.2 (sign = 1)
fn ascending(nu: f64, x: f64, sign: f64) -> Option<X> {
    let q = if x < 1e-100 { D::ZERO } else { D::prod(x, x).scale(0.25 * sign) };
    let a = D::sum(nu, 1.5);
    let early = stops_early(nu, x);
    let s = series(
        |n| q.div(a.addf(n).mulf(n + 1.5)),
        |n| {
            let m = n + 1.5;
            (m > -nu || early) && q.0.abs() < 0.5 * (m * (m + nu)).abs()
        },
    );
    let s = match s {
        Some(s) => s,
        None => wide::struve_sum(nu, x, sign)?,
    };
    // 1/Gamma(3/2) = 2/sqrt(pi)
    Some(front(x, D::sum(nu, 1.0), a).mul(d(SQRT_1_PI).scale(2.0) * s))
}

/// K_nu = H_nu - Y_nu (sign = 1) or L_nu - I_|nu| (sign = -1) by DLMF 11.6.1-2. `other` is |Y| or I: the terms have to fall below
/// 2^-60 of the larger of the two parts, otherwise None. For H and nu <= x the terms do not grow before there are nu - 1/2 of them, and
/// from there on the remainder is below the first term left out (DLMF 11.6(i)). In the other cases up to |nu| terms of the size of the
/// smallest may be missing: 2^-60/(1 + |nu|)
fn descending(nu: f64, x: f64, sign: f64, other: f64) -> Option<X> {
    let p = front(x, D::sum(nu, -1.0), D::sum(nu, 0.5));
    if p.m.0 == 0.0 {
        return Some(X::ZERO);
    }
    // other/p
    let o = if other == 0.0 { X::ZERO } else { X::of(other.min(f64::MAX), D::ONE) };
    let o = if other == 0.0 { 0.0 } else { (X { m: o.m.div(p.m), e: o.e - p.e }).to_f64().abs() };
    let proved = sign > 0.0 && nu <= x;
    let limit = if proved { 8.7e-19 } else { 8.7e-19 / (1.0 + nu.abs()) };
    let (mut s, mut t, mut k) = (D::ONE, D::ONE, 0.0);
    while k < 3000.0 {
        let c = 2.0 * k + 1.0;
        if sign > 0.0 && nu > x && c > nu {
            // the terms are small only beyond k = nu/2: then this is the full expansion, which needs Y (SPEC.md, Derivations 1)
            return None;
        }
        let old = t;
        t = (t * D::sum(2.0 * nu, -c)).divf(x).mulf(sign * c).divf(x);
        let size = s.0.abs().max(o);
        // (for nu = x or just below it, nu at or near an odd integer, the ratio of two terms is 1, or rounds to it, at k = (nu - 1)/2, and
        // they fall again after that: no reason to stop)
        let plateau = proved && k + 1.0 < nu - 0.5;
        if t.0.abs() >= old.0.abs() && t.0 != 0.0 && !plateau {
            if old.0.abs() > limit * size {
                return None;
            }
            break;
        }
        s = s + t;
        k += 1.0;
        if t.0.abs() <= 1e-22 * size && t.0.abs() <= limit * 1e-3 * size {
            break;
        }
    }
    Some(p.mul(s * d(SQRT_1_PI).scale(sign)))
}

fn real(x: f64) -> bessel::Complex {
    bessel::Complex::new(x, 0.0)
}
/// -nu - 1/2 = 0, 1, ..
fn half_odd(nu: f64) -> Option<f64> {
    let n = -nu - 0.5;
    if n >= 0.0 && n == n.trunc() { Some(n) } else { None }
}
/// The real part of J, Y or I at x > 0. There a 0 is always one that underflowed (Y of the orders -1/2, -3/2, .. is not asked for): it
/// stays a number that is not 0, with its sign, far below the doubles, so that `finish` in src/lib.rs sees it
fn single(v: bessel::Value) -> X {
    let x = v.value.re;
    let sign = D(1f64.copysign(x), 0.0);
    if x != 0.0 {
        X::of(x.abs(), sign)
    } else {
        X { m: sign, e: -5000 }
    }
}

/// From this |nu| on `i_large` is used
const LARGE: f64 = 5000.0;
/// I_p(x) for p > `LARGE`, 0 < x < p, also where it is no double: DLMF 10.41.3 with the terms U_1, U_2, U_3 of 10.41.10. The next one,
/// U_4/p^4, is below 4e-17 there (U_4 of 10.41.9; its largest value for x < p is 0.0202)
fn i_large(p: f64, x: f64) -> X {
    let r = (D::prod(p, p) + D::prod(x, x)).sqrt();
    // u = t/p with t = p/r
    let (u, t) = (1.0 / r.0, p / r.0);
    let w = t * t;
    let u3 = (30375.0 + w * (-369603.0 + w * (765765.0 - w * 425425.0))) / 414720.0;
    let s = u * ((3.0 - 5.0 * w) / 24.0 + u * ((81.0 + w * (-462.0 + w * 385.0)) / 1152.0 + u * u3));
    let eta = r + ln(D(x, 0.0).div(r.addf(p))).mulf(p);
    X::new((d(SQRT_2_PI).scale(0.5) * D::ONE.addf(s)).div(r.sqrt()), 0).mul_exp(eta)
}

/// H_nu(x)
pub fn h(nu: f64, x: f64) -> Option<X> {
    if let Some(n) = half_odd(nu) {
        // (-1)^n J_(n + 1/2), DLMF 11.4.3
        let v = single(bessel::j(-nu, real(x)));
        return Some(if n % 2.0 == 0.0 { v } else { v.neg() });
    }
    if x >= FROM && x * x >= 4.0 * FROM * nu.abs() {
        // for 0 < x < nu the exact remainder of the expansion takes Y with it (SPEC.md, Derivations 1)
        let y = if nu > x { None } else { Some(bessel::y(nu, real(x))) };
        let (size, y) = y.map_or((0.0, X::ZERO), |y| (y.value.re.abs(), single(y)));
        if size.is_infinite() {
            // here x < -nu, and K has the other sign: up to 1e-14 of Y, so that H may still be a finite double. Then the neighbour
            // Y_(nu+1), several times smaller, is finite, and the series decides (SPEC.md, Derivations 4)
            if nu < ONE_SIGN && !stops_early(nu, x) || bessel::y(nu + 1.0, real(x)).value.re.is_infinite() {
                return Some(y);
            }
        } else if let Some(k) = descending(nu, x, 1.0, size) {
            return Some(k.add(y));
        }
    }
    ascending(nu, x, -1.0)
}

/// L_nu(x)
pub fn l(nu: f64, x: f64) -> Option<X> {
    if half_odd(nu).is_some() {
        return Some(single(bessel::i(-nu, real(x))));
    }
    if x >= FROM && x * x >= 4.0 * FROM * nu.abs() {
        let v = bessel::i(nu.abs(), real(x));
        let (size, i) = (v.value.re, single(v));
        // (0 < L_nu < I_nu for nu > 0, DLMF 11.5.4: L is 0 as a double where I is)
        if size == 0.0 && nu > 0.0 {
            return Some(i);
        }
        // beyond the doubles M_nu = L_nu - I_|nu| may still be the larger part, of either sign, if x < -nu; else it is below 2^-200 I
        // (SPEC.md, Derivations 4)
        let i = if !size.is_infinite() {
            i
        } else if nu < -LARGE && x < -nu {
            i_large(-nu, x)
        } else {
            return Some(i);
        };
        if let Some(m) = descending(nu, x, -1.0, size) {
            return Some(m.add(i));
        }
    }
    ascending(nu, x, 1.0)
}

/// (sin, cos) of x - pi/4, x >= 0
fn wave(x: f64) -> (D, D) {
    let (q, f) = quarter_turns(x);
    let w = turn(f.addf(q as f64 - 0.5));
    (w.im, w.re)
}
/// The imaginary part of sqrt(2/(pi x)) e^(i (x - pi/4)) (-i) sum_k i^k c_k/x^k with c_0 = 1, c_k = a_k(0) - (k + s) c_(k-1), a_k of
/// DLMF 10.17.1. s = -1/2: int_0^x Y_0; s = 1/2: -x int_x^oo Y_0(t)/t dt (SPEC.md, Derivations 3). None if the terms stay above 2^-60
fn y0_integral(x: f64, s: f64) -> Option<D> {
    let r = D::ONE.divf(x);
    // (both with the factor x^-k)
    let (mut a, mut c, mut p, mut k) = (D::ONE, D::ONE, [D::ONE, D::ZERO], 1usize);
    let mut last = 1.0;
    while k < 200 {
        let o = (2 * k - 1) as f64;
        a = (a * r).mulf(-o * o).divf(8.0 * k as f64);
        c = a - (c * r).mulf(k as f64 + s);
        let m = c.0.abs();
        if m >= last {
            if last > 8.7e-19 {
                return None;
            }
            break;
        }
        last = m;
        p[k & 1] = p[k & 1] + if k & 2 == 0 { c } else { -c };
        if m < 1e-22 {
            break;
        }
        k += 1;
    }
    let (sn, cs) = wave(x);
    Some((sn * p[1] - cs * p[0]) * (d(TWO_PI_INV) * r).sqrt())
}

/// int_0^x H_0(t) dt, x > 0
pub fn int_h0(x: f64) -> Option<X> {
    if x >= FROM {
        if let Some(y) = y0_integral(x, -0.5) {
            // DLMF 11.6.3: (2/pi) (ln(2x) + gamma + sum), the terms 1/(2 x^2), then times -k (2k + 1)^2/((k + 1) x^2)
            let mut t = D(0.5, 0.0).divf(x).divf(x);
            let (mut s, mut k) = (D::ZERO, 1.0);
            // (y0_integral has taken care of the size of the terms: they are below its own)
            while k < 200.0 && t.0.abs() > 1e-24 {
                s = s + t;
                let o = 2.0 * k + 1.0;
                let n = t.mulf(-k * o * o).divf((k + 1.0) * x).divf(x);
                if n.0.abs() >= t.0.abs() {
                    break;
                }
                t = n;
                k += 1.0;
            }
            return Some(X::new((log(x) + d(LN2) + d(EULER) + s) * d(TWO_PI_INV) + y, 0));
        }
    }
    let q = if x < 1e-100 { D::ZERO } else { D::prod(x, x) };
    let s = series(|n| q.mulf(-(n + 1.0)).divf((2.0 * n + 3.0) * (2.0 * n + 3.0)).divf(n + 2.0), |n| 2.0 * n + 3.0 > 1.5 * x);
    match s {
        Some(s) => Some(X::of(x, D::ONE).mulx(X::of(x, s * d(TWO_PI_INV).scale(0.5)))),
        None => Some(X::new(wide::int_h0(x)?, 0)),
    }
}
/// int_x^oo H_0(t)/t dt, x > 0
pub fn int_h0_over_t(x: f64) -> Option<X> {
    if x >= FROM {
        if let Some(y) = y0_integral(x, 0.5) {
            // (2/(pi x)) sum t_k/(2k + 1), t_k the terms of 11.6.1
            let (mut t, mut s, mut k) = (D::ONE, D::ONE, 0.0);
            while k < 200.0 && t.0.abs() > 1e-24 {
                let o = 2.0 * k + 1.0;
                let n = t.mulf(-o * o).divf(x).divf(x);
                if n.0.abs() >= t.0.abs() {
                    break;
                }
                t = n;
                k += 1.0;
                s = s + t.divf(2.0 * k + 1.0);
            }
            return Some(X::new(s * d(TWO_PI_INV) - y, 0).over(x));
        }
    }
    let q = if x < 1e-100 { D::ZERO } else { D::prod(x, x) };
    let s = series(|n| q.mulf(-(2.0 * n + 1.0)).divf((2.0 * n + 3.0) * (2.0 * n + 3.0)).divf(2.0 * n + 3.0), |n| 2.0 * n + 3.0 > 1.5 * x);
    if let Some(s) = s {
        let v = d(PI_2) - (s * d(TWO_PI_INV)).mulf(x);
        if s.0.abs() * x < LOSS * v.0.abs() {
            return Some(X::new(v, 0));
        }
    }
    Some(X::new(wide::int_h0_over_t(x)?, 0))
}
/// int_0^x L_0(t) dt, 0 < x <= 720: positive terms only (the sum is int_0^x L_0 divided by x^2/pi, below 1e306)
pub fn int_l0(x: f64) -> Option<X> {
    let q = if x < 1e-100 { D::ZERO } else { D::prod(x, x) };
    let s = series(|n| q.mulf(n + 1.0).divf((2.0 * n + 3.0) * (2.0 * n + 3.0)).divf(n + 2.0), |n| 2.0 * n + 3.0 > 1.5 * x)?;
    Some(X::of(x, D::ONE).mulx(X::of(x, s * d(TWO_PI_INV).scale(0.5))))
}
