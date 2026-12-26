//! Fixed-point numbers x / 2^256: 77 decimal places.
use sagebrush_bigint::BigInt;

const BITS: usize = 256;

#[derive(Clone, Debug, PartialEq)]
pub struct Fx(BigInt);

impl Fx {
    pub fn zero() -> Fx {
        Fx(BigInt::from(0))
    }
    pub fn one() -> Fx {
        Fx(BigInt::from(1) << BITS)
    }
    /// Exact for 0 and 2^-203 <= |x| < 2^900; smaller numbers lose bits below 2^-256. x must be finite.
    pub fn from_f64(x: f64) -> Fx {
        let bits = x.abs().to_bits();
        let (e, m) = ((bits >> 52) as i64, bits & ((1 << 52) - 1));
        let (e, m) = if e == 0 { (1, m) } else { (e, m | 1 << 52) };
        let shift = e - 1075 + BITS as i64;
        let v = if shift >= 0 { BigInt::from(m) << shift as usize } else { BigInt::from(m) >> (-shift) as usize };
        Fx(if x < 0.0 { -v } else { v })
    }
    pub fn add(&self, o: &Fx) -> Fx {
        Fx(&self.0 + &o.0)
    }
    pub fn sub(&self, o: &Fx) -> Fx {
        Fx(&self.0 - &o.0)
    }
    pub fn mul(&self, o: &Fx) -> Fx {
        Fx((&self.0 * &o.0) >> BITS)
    }
    pub fn div_int(&self, k: i64) -> Fx {
        Fx(&self.0 / BigInt::from(k))
    }
    /// To about 15 digits, through the decimal digits.
    pub fn to_f64(&self) -> f64 {
        // value = integer / 2^256; the leading 60 bits are enough
        let s = self.0.to_string();
        let digits = s.trim_start_matches('-');
        let lead: f64 = digits[..digits.len().min(18)].parse().unwrap_or(f64::NAN);
        let ten = digits.len().saturating_sub(18) as i32;
        let v = lead * 10f64.powi(ten) / 2f64.powi(BITS as i32);
        if s.starts_with('-') { -v } else { v }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn arithmetic() {
        for x in [0.0, 1.0, -0.1, 147.12150275711716, 1e-15, -7.5e10, 3e-50] {
            assert!((Fx::from_f64(x).to_f64() - x).abs() <= 1e-15 * x.abs());
        }
        let (a, b) = (Fx::from_f64(0.1), Fx::from_f64(-3.0));
        assert!((a.mul(&b).to_f64() + 0.3).abs() < 1e-16);
        assert_eq!(a.mul(&b).sub(&a.mul(&b)), Fx::zero());
        assert_eq!(Fx::one().div_int(4), Fx::from_f64(0.25));
        assert_eq!(Fx::from_f64(0.75).add(&Fx::from_f64(0.25)), Fx::one());
    }
}
