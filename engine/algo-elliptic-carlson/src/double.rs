//! The double versions: the double-double path where it applies, ball arithmetic otherwise.

use crate::ball::{self, adapt};
use crate::{dw, CVal, Error, Val, C64};
use sagebrush_ball::{Ball, CBall, Mag};
use sagebrush_bigint::Sign;

type R<T> = Result<T, Error>;

/// 2^k, -1074 <= k <= 1023.
pub(crate) fn pow2(k: i64) -> f64 {
    if k >= -1022 { f64::from_bits(((k + 1023) as u64) << 52) } else { f64::from_bits(1u64 << (k + 1074)) }
}

/// The midpoint rounded to nearest, ties to even, once; beyond the largest double: infinite.
fn nearest(b: &Ball) -> f64 {
    let (m, e) = b.mid();
    let (sign, d) = m.to_u64_digits();
    let bits = m.bits() as i64;
    if bits == 0 {
        return 0.0;
    }
    let neg = sign == Sign::Minus;
    let top = e.saturating_add(bits);
    let v = if top > 1024 {
        f64::INFINITY
    } else if top < -1074 {
        0.0
    } else {
        // units of 2^lsb
        let lsb = (top - 53).max(-1074);
        let s = lsb - e;
        let bit = |i: i64| i >= 0 && d.get((i / 64) as usize).is_some_and(|w| w >> (i % 64) & 1 == 1);
        let mut q = 0u64;
        for i in (s.max(0)..bits).rev() {
            q = q << 1 | bit(i) as u64;
        }
        if s < 0 {
            q <<= -s;
        } else if bit(s - 1) && (q & 1 == 1 || m.trailing_zeros().unwrap_or(0) < (s - 1) as u64) {
            q += 1;
        }
        // q <= 2^53: both factors and the product are exact, or the product is infinite
        q as f64 * pow2(lsb)
    };
    if neg { -v } else { v }
}

/// A bound as a double, rounded up.
fn up(m: Mag) -> f64 {
    let Some((k, e)) = m.to_dyadic() else { return f64::INFINITY };
    if m.is_zero() {
        return 0.0;
    }
    if m.top() > 1023 {
        return f64::INFINITY;
    }
    if m.top() < -1040 {
        return pow2((m.top()).max(-1074));
    }
    // (32 bits from 2^-1072 on: exact)
    let k = k.to_u64_digits().1.first().copied().unwrap_or(0);
    k as f64 * pow2(e)
}

fn to_val(b: &Ball) -> Val {
    let value = nearest(b);
    if value.is_infinite() {
        return Val { value, err: f64::INFINITY };
    }
    let err = match Ball::from_f64_exact(value) {
        Some(v) => up(b.sub(&v, 64).upper_abs()),
        None => f64::INFINITY,
    };
    Val { value, err }
}

/// Good bits asked for before the one rounding.
const WANT: u64 = 75;
const CAP: u64 = 12288;
/// Precision asked of the public ball functions; they go up to twice that and 8192 bits more.
const PREC: u64 = 80;

fn real(f: &dyn Fn(u64) -> R<Ball>) -> R<Val> {
    let b = adapt(WANT, 96, CAP, f)?;
    if b.rel_accuracy_bits() < WANT as i64 {
        return Err(Error::Undetermined);
    }
    Ok(to_val(&b))
}

/// For the public ball functions, which raise the precision themselves.
fn real_once(b: R<Ball>) -> R<Val> {
    real(&|_| b.clone())
}

fn complex(b: R<CBall>) -> R<CVal> {
    let b = b?;
    if b.re.rel_accuracy_bits().min(b.im.rel_accuracy_bits()) < WANT as i64 {
        return Err(Error::Undetermined);
    }
    let (re, im) = (to_val(&b.re), to_val(&b.im));
    Ok(CVal { value: C64::new(re.value, im.value), err_re: re.err, err_im: im.err })
}

fn b(x: f64) -> R<Ball> {
    Ball::from_f64_exact(x).ok_or(Error::NotFinite)
}
fn cb(z: C64) -> R<CBall> {
    Ok(CBall::new(b(z.re)?, b(z.im)?))
}

fn no_nan(v: &[f64]) -> R<()> {
    if v.iter().any(|x| x.is_nan()) { Err(Error::NotFinite) } else { Ok(()) }
}
/// x, y, z >= 0; at most one 0.
fn domain(v: &[f64]) -> R<()> {
    if v.iter().any(|x| *x < 0.0) {
        Err(Error::OnCut)
    } else if v.iter().filter(|x| **x == 0.0).count() > 1 {
        Err(Error::TwoZeros)
    } else {
        Ok(())
    }
}
fn infinite(v: &[f64]) -> bool {
    v.iter().any(|x| x.is_infinite())
}
const ZERO: Val = Val { value: 0.0, err: 0.0 };

/// RF(x, y, z).
pub fn rf(x: f64, y: f64, z: f64) -> R<Val> {
    no_nan(&[x, y, z])?;
    domain(&[x, y, z])?;
    if infinite(&[x, y, z]) {
        return Ok(ZERO);
    }
    if let Some(v) = dw::rf_f64(x, y, z) {
        return Ok(v);
    }
    let v = [b(x)?, b(y)?, b(z)?];
    real(&|p| ball::rf_at([&v[0], &v[1], &v[2]], p))
}

/// RC(x, y); y < 0: the principal value.
pub fn rc(x: f64, y: f64) -> R<Val> {
    no_nan(&[x, y])?;
    if y == 0.0 {
        return Err(Error::Pole);
    }
    domain(&[x])?;
    if infinite(&[x, y]) || (y < 0.0 && x == 0.0) {
        return Ok(ZERO);
    }
    if let Some(v) = dw::rc_f64(x, y) {
        return Ok(v);
    }
    let v = [b(x)?, b(y)?];
    real_once(ball::rc(&v[0], &v[1], PREC))
}

/// RD(x, y, z) = RJ(x, y, z, z).
pub fn rd(x: f64, y: f64, z: f64) -> R<Val> {
    no_nan(&[x, y, z])?;
    domain(&[x, y, z])?;
    if z == 0.0 {
        return Err(Error::Pole);
    }
    if infinite(&[x, y, z]) {
        return Ok(ZERO);
    }
    if let Some(v) = dw::rd_f64(x, y, z) {
        return Ok(v);
    }
    let v = [b(x)?, b(y)?, b(z)?];
    real(&|p| ball::rd_at([&v[0], &v[1], &v[2]], p))
}

/// RJ(x, y, z, p); p < 0: the principal value.
pub fn rj(x: f64, y: f64, z: f64, p: f64) -> R<Val> {
    no_nan(&[x, y, z, p])?;
    domain(&[x, y, z])?;
    if p == 0.0 {
        return Err(Error::Pole);
    }
    if infinite(&[x, y, z, p]) {
        return Ok(ZERO);
    }
    if let Some(v) = dw::rj_f64(x, y, z, p) {
        return Ok(v);
    }
    let v = [b(x)?, b(y)?, b(z)?];
    if p > 0.0 {
        let q = b(p)?;
        real(&|w| ball::rj_at([&v[0], &v[1], &v[2]], &q, w))
    } else {
        let q = b(-p)?;
        real(&|w| ball::rj_pv_at(&v[0], &v[1], &v[2], &q, w))
    }
}

/// RG(x, y, z).
pub fn rg(x: f64, y: f64, z: f64) -> R<Val> {
    no_nan(&[x, y, z])?;
    match domain(&[x, y, z]) {
        Ok(()) | Err(Error::TwoZeros) => {}
        Err(e) => return Err(e),
    }
    if infinite(&[x, y, z]) {
        return Ok(Val { value: f64::INFINITY, err: f64::INFINITY });
    }
    if x == 0.0 && y == 0.0 && z == 0.0 {
        return Ok(ZERO);
    }
    if let Some(v) = dw::rg_f64(x, y, z) {
        return Ok(v);
    }
    let v = [b(x)?, b(y)?, b(z)?];
    real_once(ball::rg(&v[0], &v[1], &v[2], PREC))
}

/// RF of complex arguments.
pub fn rf_c(x: C64, y: C64, z: C64) -> R<CVal> {
    let v = [cb(x)?, cb(y)?, cb(z)?];
    complex(ball::rf_c(&v[0], &v[1], &v[2], PREC))
}

/// RC of complex arguments; y real and negative: the principal value.
pub fn rc_c(x: C64, y: C64) -> R<CVal> {
    let v = [cb(x)?, cb(y)?];
    complex(ball::rc_c(&v[0], &v[1], PREC))
}

/// RD of complex arguments.
pub fn rd_c(x: C64, y: C64, z: C64) -> R<CVal> {
    let v = [cb(x)?, cb(y)?, cb(z)?];
    complex(ball::rd_c(&v[0], &v[1], &v[2], PREC))
}

/// RJ of complex arguments, on the domain of SPEC.md.
pub fn rj_c(x: C64, y: C64, z: C64, p: C64) -> R<CVal> {
    let v = [cb(x)?, cb(y)?, cb(z)?, cb(p)?];
    complex(ball::rj_c(&v[0], &v[1], &v[2], &v[3], PREC))
}

/// RG of complex arguments.
pub fn rg_c(x: C64, y: C64, z: C64) -> R<CVal> {
    let v = [cb(x)?, cb(y)?, cb(z)?];
    complex(ball::rg_c(&v[0], &v[1], &v[2], PREC))
}

/// F(phi | m), parameter m = k^2.
pub fn ellip_f(phi: f64, m: f64) -> R<Val> {
    let v = [b(phi)?, b(m)?];
    real_once(ball::ellip_f(&v[0], &v[1], PREC))
}

/// E(phi | m).
pub fn ellip_e(phi: f64, m: f64) -> R<Val> {
    let v = [b(phi)?, b(m)?];
    real_once(ball::ellip_e(&v[0], &v[1], PREC))
}

/// Pi(n; phi | m) = int_0^phi dt/((1 - n sin^2 t) sqrt(1 - m sin^2 t)).
pub fn ellip_pi(n: f64, phi: f64, m: f64) -> R<Val> {
    let v = [b(n)?, b(phi)?, b(m)?];
    real_once(ball::ellip_pi(&v[0], &v[1], &v[2], PREC))
}

/// The other convention: the factor 1 + n sin^2 t (Carlson 1995, eq. 61).
pub fn ellip_pi_plus(n: f64, phi: f64, m: f64) -> R<Val> {
    ellip_pi(-n, phi, m)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounding_to_nearest_even() {
        let e = |k: i64| Ball::one().mul_2exp(k);
        let n = |v: &[(i64, i64)]| nearest(&v.iter().fold(Ball::zero(), |s, (m, k)| s.add(&e(*k).mul_i64(*m, 64), 5000)));
        let eps = f64::EPSILON;
        assert_eq!(n(&[(1, 0), (1, -53)]), 1.0);
        assert_eq!(n(&[(1, 0), (3, -53)]), 1.0 + 2.0 * eps);
        assert_eq!(n(&[(1, 0), (1, -53), (1, -300)]), 1.0 + eps);
        assert_eq!(n(&[(1, 0), (1, -53), (-1, -300)]), 1.0);
        assert_eq!(n(&[(-1, 0), (-3, -53), (1, -300)]), -1.0 - eps);
        // subnormal: ties at multiples of 2^-1075
        assert_eq!(n(&[(1, -1075)]), 0.0);
        assert_eq!(n(&[(3, -1075)]), 1e-323);
        assert_eq!(n(&[(1, -1075), (1, -1200)]), 5e-324);
        assert_eq!(n(&[(5, -1075)]), 1e-323);
        assert_eq!(n(&[(1, 1024), (-1, 970)]), f64::INFINITY);
        assert_eq!(n(&[(1, 1024), (-1, 970), (-1, 0)]), f64::MAX);
        assert_eq!(n(&[(3, 5)]), 96.0);
    }
}
