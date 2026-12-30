//! Powers of 2, exponents and neighbours of doubles.

/// 2^e, 0 or infinity outside the range
pub(crate) fn pow2(e: i32) -> f64 {
    if e > 1023 {
        f64::INFINITY
    } else if e >= -1022 {
        f64::from_bits(((e + 1023) as u64) << 52)
    } else if e >= -1074 {
        f64::from_bits(1u64 << (e + 1074))
    } else {
        0.0
    }
}
/// x 2^e in steps, rounded once at most (twice only when the result is subnormal)
pub(crate) fn ldexp(mut x: f64, mut e: i64) -> f64 {
    while e > 1000 && x != 0.0 && x.is_finite() {
        x *= pow2(1000);
        e -= 1000;
    }
    while e < -900 && x != 0.0 {
        x *= pow2(-900);
        e += 900;
    }
    if x == 0.0 || !x.is_finite() {
        return x;
    }
    x * pow2(e as i32)
}
/// floor(log2 |x|) for finite x != 0; -1074 for 0
pub(crate) fn exponent(x: f64) -> i32 {
    let b = ((x.to_bits() >> 52) & 0x7ff) as i32;
    if b != 0 {
        b - 1023
    } else {
        let m = x.to_bits() & ((1 << 52) - 1);
        if m == 0 {
            -1074
        } else {
            -1011 - m.leading_zeros() as i32
        }
    }
}
/// the distance to the next double above |x|
pub(crate) fn ulp(x: f64) -> f64 {
    pow2((exponent(x) - 52).max(-1074))
}
/// the last bit that is set in x (finite, not 0): x is an odd multiple of it
pub(crate) fn last_bit(x: f64) -> f64 {
    let bits = x.to_bits() & 0x000f_ffff_ffff_ffff;
    let whole = if x.abs() < f64::MIN_POSITIVE { bits } else { bits | 1 << 52 };
    pow2((exponent(x) - 52).max(-1074) + whole.trailing_zeros() as i32)
}
/// the next double above a non-negative x (infinity and NaN stay)
pub(crate) fn next_up(x: f64) -> f64 {
    if x.is_finite() {
        f64::from_bits(x.abs().to_bits() + 1)
    } else {
        x
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exponents() {
        for (x, e) in [(1.0, 0), (1.99, 0), (2.0, 1), (0.5, -1), (5e-324, -1074), (f64::MIN_POSITIVE, -1022), (f64::MIN_POSITIVE / 2.0, -1023), (f64::MAX, 1023), (0.0, -1074)] {
            assert_eq!(exponent(x), e, "{x}");
        }
        assert_eq!(ulp(1.0), f64::EPSILON);
        assert_eq!(ldexp(1.0, -1074), 5e-324);
        assert_eq!(ldexp(5e-324, 2097), pow2(1023));
        assert_eq!(ldexp(1.0, 5000), f64::INFINITY);
        assert_eq!(ldexp(1.0, -5000), 0.0);
    }
}
