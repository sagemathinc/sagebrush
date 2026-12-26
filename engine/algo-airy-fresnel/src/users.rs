//! The functions with the arguments and the order of results of SciPy and MATLAB. A part without its bound is NaN.
use crate::{fresnel as both, zeros, Complex, Error, Kind, Status, C64};

/// The value; a part whose bound was not met is NaN.
fn plain(v: Complex) -> C64 {
    if v.status != Status::Uncertain {
        return v.value;
    }
    // (one of the parts is not known; the other one is kept if it is infinite, or meets 0.502 units of the last place)
    let one = |v: f64, e: f64| {
        let unit = crate::sector::pow2(((v.abs().to_bits() >> 52) as i64 - 1075).max(-1074));
        if v.is_infinite() || 2.0 * e <= 1.004 * unit { v } else { f64::NAN }
    };
    C64::new(one(v.value.re, v.err.re), one(v.value.im, v.err.im))
}

/// `scipy.special`
pub mod scipy {
    use super::*;
    /// (S, C)
    pub fn fresnel(x: f64) -> (f64, f64) {
        sf_faddeeva::users::scipy::fresnel(x)
    }
    /// (S, C)
    pub fn fresnel_c(z: C64) -> (C64, C64) {
        let (c, s) = both(z);
        (plain(s), plain(c))
    }
    /// (F+, K+)
    pub fn modfresnelp(x: f64) -> (C64, C64) {
        let m = crate::modified_plus(x);
        (plain(m.f), plain(m.k))
    }
    /// (F-, K-)
    pub fn modfresnelm(x: f64) -> (C64, C64) {
        let m = crate::modified_minus(x);
        (plain(m.f), plain(m.k))
    }
    /// (zeros of S, zeros of C), the first nt of each in the first quadrant. nt = 0 is an error, as there.
    pub fn fresnel_zeros(nt: usize, stop: &mut dyn FnMut() -> bool) -> Result<(Vec<C64>, Vec<C64>), Error> {
        if nt == 0 {
            return Err(Error::Count);
        }
        let mut f = |k| zeros(k, 1, nt, stop).map(|v| v.into_iter().map(|z| z.value).collect());
        Ok((f(Kind::S)?, f(Kind::C)?))
    }
}

/// Symbolic Math Toolbox at double input
pub mod matlab {
    use super::*;
    pub fn fresnelc(z: C64) -> C64 {
        plain(both(z).0)
    }
    pub fn fresnels(z: C64) -> C64 {
        plain(both(z).1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// The part without its bound is NaN, the other one stays; without `Uncertain` nothing is changed.
    #[test]
    fn unproved_parts_are_nan() {
        let v = |re: f64, im: f64, a: f64, b: f64, status| plain(Complex { value: C64::new(re, im), err: C64::new(a, b), status });
        let (ulp, inf) = (f64::EPSILON, f64::INFINITY);
        let a = v(1.0, 2.0, 0.6 * ulp, ulp, Status::Uncertain);
        assert!(a.re.is_nan() && a.im == 2.0);
        let a = v(-inf, 1.9, inf, 0.6 * ulp, Status::Uncertain);
        assert!(a.re == -inf && a.im.is_nan());
        let a = v(0.0, f64::NAN, 0.0, inf, Status::Uncertain);
        assert!(a.re == 0.0 && a.im.is_nan());
        // a tiny part beside an unknown one is not kept, right or not
        assert!(v(5e-324, 1.0, 5e-324, 0.1, Status::Uncertain).re.is_nan() && v(0.0, 1.0, 5e-324, 0.1, Status::Uncertain).re.is_nan());
        assert_eq!(v(5e-324, 1.0, 5e-324, 0.5 * ulp, Status::Ok), C64::new(5e-324, 1.0));
        assert_eq!(v(inf, 1.0, inf, 0.5 * ulp, Status::Overflow), C64::new(inf, 1.0));
    }
}
