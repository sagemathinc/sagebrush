//! Power-of-two scaling for the rare paths that keep an overflow on finite inputs from becoming a wrong result
//! (LAPACK's way: scale the operands by a power of two, compute, unscale). Multiplying by a power of two is exact
//! while the result stays normal, so a scaled computation rounds as the unscaled one would, except where a value
//! falls below 2^-1022 (far below the error bounds of every use here). The common paths never call these: each
//! caller detects the rare case first (an Inf or NaN out of finite inputs) and only then recomputes.

/// 2^e for -1022 <= e <= 1023 (a normal power of two).
#[inline]
fn pow2(e: i32) -> f64 {
    debug_assert!((-1022..=1023).contains(&e));
    f64::from_bits(((e + 1023) as u64) << 52)
}

/// x 2^e, in steps of normal powers of two (a step past the range gives Inf or 0, as the exact value does).
pub(crate) fn ldexp(mut x: f64, mut e: i32) -> f64 {
    while e > 1023 {
        x *= pow2(1023);
        e -= 1023;
        if !x.is_finite() {
            return x;
        }
    }
    while e < -1022 {
        x *= pow2(-1022);
        e += 1022;
        if x == 0.0 {
            return x;
        }
    }
    x * pow2(e)
}

/// floor(log2 |x|) for a finite nonzero x, subnormals included; `None` for 0, Inf and NaN.
pub(crate) fn ilogb(x: f64) -> Option<i32> {
    if x == 0.0 || !x.is_finite() {
        return None;
    }
    let bits = x.to_bits() & !(1u64 << 63);
    let e = (bits >> 52) as i32;
    Some(if e == 0 { -1011 - bits.leading_zeros() as i32 } else { e - 1023 })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exponents_and_exact_scaling() {
        assert_eq!(ilogb(1.0), Some(0));
        assert_eq!(ilogb(-3.0), Some(1));
        assert_eq!(ilogb(f64::MAX), Some(1023));
        assert_eq!(ilogb(f64::MIN_POSITIVE), Some(-1022));
        assert_eq!(ilogb(5e-324), Some(-1074));
        assert_eq!(ilogb(f64::MIN_POSITIVE / 2.0), Some(-1023));
        assert_eq!((ilogb(0.0), ilogb(f64::INFINITY), ilogb(f64::NAN)), (None, None, None));
        let h = ldexp(1.0, 1023);
        assert_eq!(h, 2f64.powi(1023));
        assert_eq!(ldexp(h, -2046), 2f64.powi(-1023));
        assert_eq!(ldexp(5e-324, 1074), 1.0);
        assert_eq!(ldexp(1.0, -1074), 5e-324);
        assert_eq!(ldexp(1.0, -1076), 0.0);
        assert_eq!(ldexp(1.5, 1023), 1.5 * h);
        assert_eq!(ldexp(2.0, 1023), f64::INFINITY);
        assert_eq!(ldexp(-0.75, 1024), -h * 1.5);
        assert_eq!(ldexp(f64::MAX, -2000), f64::MAX / 2f64.powi(1000) / 2f64.powi(1000));
    }
}
