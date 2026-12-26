//! Plain numbers as `scipy.special` returns them; the table in SPEC.md, "SciPy", says where they differ.
//! A calculation that gave up is NaN.

use crate::{Error, C64};
use std::f64::consts::FRAC_PI_2;

const NAN: C64 = C64::new(f64::NAN, f64::NAN);

/// (the poles of RC and RJ are NaN there, RD's infinite)
fn real(r: Result<crate::Val, Error>) -> f64 {
    match r {
        Ok(v) => v.value,
        Err(Error::TwoZeros | Error::Divergent) => f64::INFINITY,
        Err(_) => f64::NAN,
    }
}
fn complex(r: Result<crate::CVal, Error>) -> C64 {
    match r {
        Ok(v) => v.value,
        Err(Error::TwoZeros) => C64::new(f64::INFINITY, 0.0),
        Err(_) => NAN,
    }
}

pub fn elliprf(x: f64, y: f64, z: f64) -> f64 {
    if [x, y, z].iter().all(|t| *t >= 0.0) && [x, y, z].contains(&f64::INFINITY) {
        return 0.0;
    }
    real(crate::rf(x, y, z))
}
pub fn elliprc(x: f64, y: f64) -> f64 {
    real(crate::rc(x, y))
}
pub fn elliprd(x: f64, y: f64, z: f64) -> f64 {
    if x == 0.0 && y == 0.0 && z == f64::INFINITY {
        return 0.0;
    }
    match crate::rd(x, y, z) {
        Err(Error::Pole) => f64::INFINITY,
        r => real(r),
    }
}
pub fn elliprj(x: f64, y: f64, z: f64, p: f64) -> f64 {
    if p == 0.0 {
        // (an infinite argument first)
        let v = [x, y, z];
        let zero = v.iter().all(|t| *t >= 0.0) && v.contains(&f64::INFINITY);
        return if zero { 0.0 } else { f64::NAN };
    }
    real(crate::rj(x, y, z, p))
}
pub fn elliprg(x: f64, y: f64, z: f64) -> f64 {
    real(crate::rg(x, y, z))
}
pub fn elliprf_c(x: C64, y: C64, z: C64) -> C64 {
    complex(crate::rf_c(x, y, z))
}
pub fn elliprc_c(x: C64, y: C64) -> C64 {
    complex(crate::rc_c(x, y))
}
pub fn elliprd_c(x: C64, y: C64, z: C64) -> C64 {
    match crate::rd_c(x, y, z) {
        Err(Error::Pole) => C64::new(f64::INFINITY, 0.0),
        r => complex(r),
    }
}
pub fn elliprj_c(x: C64, y: C64, z: C64, p: C64) -> C64 {
    if p.re == 0.0 && p.im == 0.0 {
        return NAN;
    }
    complex(crate::rj_c(x, y, z, p))
}
pub fn elliprg_c(x: C64, y: C64, z: C64) -> C64 {
    complex(crate::rg_c(x, y, z))
}

/// F(phi | m).
pub fn ellipkinc(phi: f64, m: f64) -> f64 {
    legendre(phi, m, true)
}
/// E(phi | m).
pub fn ellipeinc(phi: f64, m: f64) -> f64 {
    legendre(phi, m, false)
}

fn legendre(phi: f64, m: f64, first: bool) -> f64 {
    if phi.is_nan() || m.is_nan() {
        return f64::NAN;
    }
    if phi == 0.0 && m.is_finite() {
        return 0.0;
    }
    if m == f64::NEG_INFINITY {
        // the limits: F -> 0, E -> -inf or inf
        return if !first { f64::INFINITY.copysign(phi) } else if phi.is_infinite() { f64::NAN } else { 0.0 };
    }
    if phi.is_infinite() {
        return if m <= 1.0 { phi } else { f64::NAN };
    }
    let r = if first { crate::ellip_f(phi, m) } else { crate::ellip_e(phi, m) };
    match r {
        Err(Error::Divergent) if phi.abs() > FRAC_PI_2 => f64::INFINITY.copysign(phi),
        r => real(r),
    }
}
