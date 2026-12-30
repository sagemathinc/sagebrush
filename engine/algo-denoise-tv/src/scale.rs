//! Doubles as integers times one power of two, and quotients of integers as doubles.
use crate::{Clock, Error};

/// What the data is taken as.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Step {
    /// As given; `Error::Range` when the sums can need too many bits.
    Exact,
    /// Each sample and penalty is first rounded to the nearest multiple of 2^e (a tie goes up), -1074 <= e <= 971.
    Power(i32),
    /// As given if the bits suffice, else rounded to a power of two that is certain to do.
    Fit,
}

/// x = m 2^e with m odd, or m = 0.
fn split(x: f64) -> (i64, i32) {
    let bits = x.to_bits();
    let (field, low) = ((bits >> 52 & 2047) as i32, (bits & ((1 << 52) - 1)) as i64);
    let (m, e) = if field == 0 { (low, -1074) } else { (low | 1 << 52, field - 1075) };
    if m == 0 {
        return (0, 0);
    }
    let z = m.trailing_zeros();
    (if x < 0.0 { -(m >> z) } else { m >> z }, e + z as i32)
}

/// 2^e for -1074 <= e <= 1023.
pub(crate) fn power(e: i32) -> f64 {
    f64::from_bits(if e >= -1022 { ((e + 1023) as u64) << 52 } else { 1 << (e + 1074) })
}

/// The integer nearest to x / 2^e, a tie going up, and |x - that integer times 2^e|, exact. The integer has at most 126 bits, or None.
pub(crate) fn whole(x: f64, e: i32) -> Option<(i128, f64)> {
    let (m, k) = split(x);
    let up = k.saturating_sub(e);
    if m == 0 || up >= 0 {
        let used = 64 - m.unsigned_abs().leading_zeros() as i32;
        return (m == 0 || up <= 126 - used).then(|| (if m == 0 { 0 } else { (m as i128) << up }, 0.0));
    }
    let down = -up;
    if down >= 60 {
        return Some((0, x.abs())); // |m| < 2^53, so x is less than half a step
    }
    let q = (m + (1 << (down - 1))) >> down;
    Some((q as i128, (m - (q << down)).unsigned_abs() as f64 * power(k)))
}

/// Largest and smallest exponents in some data: every number is a multiple of 2^low and less than 2^high in size.
#[derive(Clone, Copy)]
pub(crate) struct Span {
    pub low: i32,
    pub high: i32,
}
impl Span {
    pub(crate) const NONE: Span = Span { low: i32::MAX, high: i32::MIN };
    pub(crate) fn see(&mut self, x: f64) {
        let (m, k) = split(x);
        if m != 0 {
            self.low = self.low.min(k);
            self.high = self.high.max(k + 64 - m.unsigned_abs().leading_zeros() as i32);
        }
    }
    /// The exponent for `step`. `spare`: the sums of numbers below 2^h stay in range when h <= 126 - spare. `fits` says whether the
    /// exact data does.
    pub(crate) fn exponent(&self, step: Step, spare: i32, fits: impl FnOnce(i32) -> Result<bool, Error>) -> Result<i32, Error> {
        let low = if self.low == i32::MAX { 0 } else { self.low };
        match step {
            Step::Exact => Ok(low),
            Step::Power(e) if (-1074..=971).contains(&e) => Ok(e),
            Step::Power(_) => Err(Error::Range),
            Step::Fit => Ok(if fits(low)? { low } else { low.max(self.high + 1 + spare - 126).min(971) }),
        }
    }
}

/// Refuses NaN and infinities, then (penalties) numbers below zero.
pub(crate) fn finite(x: &[f64], penalty: bool, clock: &mut Clock) -> Result<(), Error> {
    for v in x {
        clock.tick()?;
        if !v.is_finite() {
            return Err(Error::NotFinite);
        }
        if penalty && *v < 0.0 {
            return Err(Error::Negative);
        }
    }
    Ok(())
}

/// The double nearest to num / den * 2^e (a tie goes to the even one); infinite when that is beyond the largest double.
/// NaN for den = 0.
pub fn quotient(num: i128, den: u64, e: i32) -> f64 {
    if num == 0 || den == 0 {
        return if den == 0 { f64::NAN } else { 0.0 };
    }
    let a = num.unsigned_abs();
    let z = a.leading_zeros();
    let q = (a << z) / den as u128;
    let rest = q * den as u128 != a << z;
    // |value| = (q + something in [0, 1)) 2^k, and q has at least 63 bits
    let (k, bits) = (e as i64 - z as i64, 128 - q.leading_zeros() as i64);
    let last = (bits + k - 53).max(-1074);
    let drop = last - k;
    let size = if drop > bits {
        0.0
    } else {
        let keep = q.checked_shr(drop as u32).unwrap_or(0);
        let (left, half) = (q - keep.checked_shl(drop as u32).unwrap_or(0), 1u128 << (drop - 1));
        let keep = keep as u64 + (left > half || left == half && (rest || keep & 1 == 1)) as u64;
        // a carry out of the 53 bits moves into the field of the exponent, as it should
        if last > 971 {
            f64::INFINITY
        } else if last == -1074 {
            f64::from_bits(keep)
        } else {
            f64::from_bits((((last + 1075) as u64) << 52) + (keep - (1 << 52)))
        }
    };
    if num < 0 { -size } else { size }
}

/// max |x' - x| after samples moved by at most dy and penalties by at most dl, `degree` edges at a sample; never too small.
pub(crate) fn moved(dy: f64, dl: f64, degree: u32) -> f64 {
    if dl == 0.0 { dy } else { (dy + (degree as f64 * dl).next_up()).next_up() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn integers() {
        assert_eq!(split(-6.0), (-3, 1));
        assert_eq!(split(5e-324), (1, -1074));
        assert_eq!(split(f64::MAX), ((1 << 53) - 1, 971));
        assert_eq!(whole(2.5, 0), Some((3, 0.5)));
        assert_eq!(whole(-2.5, 0), Some((-2, 0.5)));
        assert_eq!(whole(-2.75, 0), Some((-3, 0.25)));
        assert_eq!(whole(0.3, 0), Some((0, 0.3)));
        assert_eq!(whole(1e-300, 5), Some((0, 1e-300)));
        assert_eq!(whole(1.0, -125), Some((1 << 125, 0.0)));
        assert_eq!(whole(1.0, -126), None);
        assert_eq!(whole(0.0, 1023), Some((0, 0.0)));
        assert_eq!(whole(1e308, -1074), None);
    }

    #[test]
    fn quotients() {
        for x in [1.0, 0.1, 5e-324, 1e-310, 2.2250738585072014e-308, f64::MAX, 123456.789] {
            let (m, e) = split(x);
            for d in [1u64, 3, 7, 1 << 40, 4294967291] {
                assert_eq!(quotient(m as i128 * d as i128, d, e), x);
                assert_eq!(quotient(-(m as i128) * d as i128, d, e), -x);
            }
        }
        assert_eq!(quotient(1, 3, 0), 1.0 / 3.0);
        assert_eq!(quotient(2, 3, -1074), 5e-324);
        assert_eq!(quotient(1, 2, -1074), 0.0); // a tie, to even
        assert_eq!(quotient(3, 2, -1074), 1e-323); // a tie, to even
        assert_eq!(quotient(1, 3, -1074), 0.0);
        assert_eq!(quotient(1, 1, 1024), f64::INFINITY);
        assert_eq!(quotient((1 << 53) + 1, 1, 0), (1u64 << 53) as f64); // a tie, to even
        assert_eq!(quotient(3 * ((1 << 53) + 1) + 1, 3, 0), ((1u64 << 53) + 2) as f64);
        assert_eq!(quotient((1 << 54) - 1, 1, 970), f64::INFINITY);
        assert_eq!(quotient(3, 2, 1024), f64::INFINITY);
        // just above a tie, by less than the bits of the quotient show
        let d = (1u64 << 63) - 1;
        assert_eq!(quotient(d as i128 * ((1 << 53) + 1) + 1, d, 0), ((1u64 << 53) + 2) as f64);
        assert_eq!(quotient(i128::MIN, 1, 0), -(2f64.powi(127)));
        assert!(quotient(1, 0, 0).is_nan());
    }
}
