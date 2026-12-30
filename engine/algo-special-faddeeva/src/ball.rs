//! Enclosures at any precision from 2 to 4096 bits: the functions of a ball are enclosed for every point of it.
use crate::{slow, Error, Func};
use sagebrush_ball::CBall;

/// A midpoint with more bits than this is rounded to it first, the error going into the radius.
pub const MAX_BITS: u64 = 1 << 20;

/// w(z). For an exact z with Im z >= 0 and midpoints of at most 2^20 bits the radius is at most about 2^(4 - prec) |w(z)|. For
/// Im z < 0 it is compared with |2 e^(-z^2)| + |w(-z)|, and up to about 2 log2 |z| bits are lost there: ask for that many more.
pub fn w(z: &CBall, prec: u64) -> Result<CBall, Error> {
    eval(Func::W, z, prec)
}

/// Any function of `Func`. The radius is honest, but not always small beside the value: where e^(-z^2), 1 or 2/sqrt(pi) cancel
/// (erf and Dawson near 0, w' for large z) ask for more bits. `Error::Range`: |Re z^2| over about 2^30 or |2xy| >= 2^65536 where e^(-z^2) is needed, an
/// argument too wide for a finite answer, or one with an exponent beyond about +-2^38 (SPEC.md).
pub fn eval(f: Func, z: &CBall, prec: u64) -> Result<CBall, Error> {
    if !(2..=4096).contains(&prec) {
        return Err(Error::Precision);
    }
    // (the engine multiplies some integers of over about 4 million bits wrongly; and no time is spent on endless digits)
    let z = &CBall::new(z.re.rounded(MAX_BITS), z.im.rounded(MAX_BITS));
    match slow::eval(f, z, prec + 8, false) {
        Some(v) if v.re.is_finite() && v.im.is_finite() => Ok(CBall::new(v.re.rounded(prec + 2), v.im.rounded(prec + 2))),
        _ => Err(Error::Range),
    }
}
