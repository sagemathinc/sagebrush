//! A number m 2^e with a wide exponent, for factors that leave the range of f64.

use crate::Error;

#[derive(Debug, Clone, Copy, Default)]
/// (`pub` only because the sealed part of `Expansion` uses it; the module is private.)
pub struct Sc {
    m: f64,
    e: i64,
}

/// 2^e for |e| <= 1022.
pub(crate) fn exp2i(e: i64) -> f64 {
    f64::from_bits(((e.clamp(-1022, 1022) + 1023) as u64) << 52)
}

/// x = m 2^e with 1 <= |m| < 2, for finite nonzero x.
fn split(x: f64) -> (f64, i64) {
    if x == 0.0 || !x.is_finite() {
        return (x, 0);
    }
    let (y, d) = if x.abs() < f64::MIN_POSITIVE { (x * exp2i(64), 64) } else { (x, 0) };
    let bits = y.to_bits();
    let e = ((bits >> 52) & 0x7ff) as i64 - 1023;
    (f64::from_bits((bits & !(0x7ff << 52)) | (1023 << 52)), e - d)
}

/// The exponent e with 2^e <= |x| < 2^(e+1); 0 for x = 0.
pub(crate) fn exponent(x: f64) -> i64 {
    split(x).1
}

/// x 2^e with at most one rounding (into the subnormal range or to infinity).
pub(crate) fn ldexp(x: f64, e: i64) -> f64 {
    let (m, k) = split(x);
    if m == 0.0 || !m.is_finite() {
        return x;
    }
    let t = k.saturating_add(e);
    if t > 1023 {
        f64::INFINITY.copysign(x)
    } else if t >= -1022 {
        m * exp2i(t / 2) * exp2i(t - t / 2)
    } else if t >= -1080 {
        m * exp2i(t + 200) * exp2i(-200)
    } else {
        0.0f64.copysign(x)
    }
}

impl Sc {
    pub(crate) const ONE: Sc = Sc { m: 1.0, e: 0 };

    pub(crate) fn new(x: f64) -> Sc {
        let (m, e) = split(x);
        Sc { m, e }
    }

    pub(crate) fn mul(self, o: Sc) -> Sc {
        let r = Sc::new(self.m * o.m);
        Sc { m: r.m, e: if r.m == 0.0 { 0 } else { r.e + self.e + o.e } }
    }

    pub(crate) fn times(self, x: f64) -> Sc {
        self.mul(Sc::new(x))
    }

    /// p 2^(STEP k)
    pub(crate) fn unstepped(p: f64, k: i32) -> Sc {
        let r = Sc::new(p);
        Sc { m: r.m, e: if r.m == 0.0 { 0 } else { r.e + STEP * i64::from(k) } }
    }

    pub(crate) fn add(self, o: Sc) -> Sc {
        if self.m == 0.0 || (o.m != 0.0 && self.e < o.e) {
            return if self.m == 0.0 { o } else { o.add(self) };
        }
        let r = Sc::new(self.m + ldexp(o.m, o.e - self.e));
        Sc { m: r.m, e: if r.m == 0.0 { 0 } else { r.e + self.e } }
    }

    pub(crate) fn recip(self) -> Sc {
        let r = Sc::new(1.0 / self.m);
        Sc { m: r.m, e: r.e - self.e }
    }

    /// This number divided by d, which isn't 0.
    pub(crate) fn over(self, d: f64) -> Sc {
        let r = Sc::new(self.m / d);
        r.shift(self.e)
    }

    /// Whether x is this number, without rounding.
    pub(crate) fn is(self, x: f64) -> bool {
        let x = Sc::new(x);
        x.m == self.m && x.e == self.e
    }

    pub(crate) fn powi(self, mut n: usize) -> Sc {
        let (mut b, mut r) = (self, Sc::ONE);
        while n > 0 {
            if n & 1 == 1 {
                r = r.mul(b);
            }
            b = b.mul(b);
            n >>= 1;
        }
        r
    }

    /// The square root of a number >= 0.
    pub(crate) fn sqrt(self) -> Sc {
        let odd = self.e.rem_euclid(2);
        let r = Sc::new((self.m * exp2i(odd)).sqrt());
        Sc { m: r.m, e: if r.m == 0.0 { 0 } else { r.e + (self.e - odd) / 2 } }
    }

    /// This number times 2^e.
    pub(crate) fn shift(self, e: i64) -> Sc {
        Sc { m: self.m, e: if self.m == 0.0 { 0 } else { self.e + e } }
    }

    /// The exponent e with 2^e <= |x| < 2^(e+1); `None` for 0.
    pub(crate) fn exponent(self) -> Option<i64> {
        (self.m != 0.0).then_some(self.e)
    }

    /// This number in units of 2^e, rounded to f64 (0 or infinity when out of range).
    pub(crate) fn at(self, e: i64) -> f64 {
        ldexp(self.m, self.e - e)
    }

    /// This number as f64; an error if it is too large. Below 2^-1022 it is rounded to a multiple of 2^-1074.
    pub(crate) fn finite(self) -> Result<f64, Error> {
        let y = self.at(0);
        if y.is_finite() {
            Ok(y)
        } else {
            Err(Error::Range)
        }
    }

    /// x times this number, rounded to f64 (0 or infinity when out of range).
    pub(crate) fn apply(self, x: f64) -> f64 {
        let r = self.times(x);
        ldexp(r.m, r.e)
    }

    /// A number >= 0 as p 2^(STEP k) with k <= 0 and |p| <= 1, or k = 0 (the number must be below 2^1000).
    pub(crate) fn stepped(self) -> (f64, i32) {
        if self.m == 0.0 {
            return (0.0, 0);
        }
        // the smallest number of steps that lifts the number to at least 2^-STEP
        let k = if self.e >= -STEP { 0 } else { (-self.e - 1) / STEP };
        (ldexp(self.m, self.e + STEP * k), -(k as i32))
    }
}

/// The exponent step of the rescaled recursions.
pub(crate) const STEP: i64 = 512;
/// 2^-STEP
pub(crate) const DOWN: f64 = f64::from_bits(((1023 - STEP) as u64) << 52);

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parts() {
        assert_eq!(DOWN, 2f64.powi(-512));
        for x in [1.0, -3.5, 1e300, 5e-324, 2.2e-308, 0.0] {
            assert_eq!(ldexp(ldexp(x, -3), 3).abs() <= x.abs() * 1.6, true);
            assert_eq!(ldexp(x, 0), x);
        }
        assert_eq!(ldexp(1.0, -1074), 5e-324);
        assert_eq!(ldexp(1.0, 1024), f64::INFINITY);
        assert_eq!(ldexp(1.0, -2000), 0.0);
        let p = Sc::new(0.1).powi(1000);
        assert!((p.mul(Sc::new(10.0).powi(1000)).apply(1.0) - 1.0).abs() < 1e-12);
        let (v, k) = p.stepped();
        assert!(k < 0 && v <= 1.0 && v >= DOWN);
        assert_eq!(Sc::new(4.0).recip().apply(8.0), 2.0);
        assert_eq!(Sc::unstepped(1.5, -1).add(Sc::new(-0.5).mul(Sc::unstepped(1.0, -1))).mul(Sc::unstepped(1.0, 1)).apply(1.0), 1.0);
        let r = Sc::new(-3.0).shift(4001).mul(Sc::new(-6.0).shift(-2000)).sqrt();
        assert_eq!((r.at(1000), r.exponent(), r.finite(), r.shift(-1000).finite()), (6.0, Some(1002), Ok(6.0 * exp2i(1000)), Ok(6.0)));
        assert_eq!((Sc::new(1.5).shift(-3).sqrt().at(0), Sc::new(0.0).shift(9).sqrt().exponent()), (0.1875f64.sqrt(), None));
        assert_eq!(Sc::ONE.shift(1024).finite(), Err(Error::Range));
        assert_eq!(Sc::new(3.0).add(Sc::new(-3.0)).add(Sc::new(-0.25)).apply(1.0), -0.25);
    }
}
