//! The mean, the median and the spreads of one vector.

use crate::dd::{exponent, ldexp, max_abs, midpoint, Acc};

/// -1/(sqrt(2) erfcinv(3/2)): it makes the median absolute deviation of normal data the standard deviation.
pub const MAD_SCALE: f64 = 1.4826022185056018;

/// The mean of values without NaN, between the smallest and the largest.
fn mean_of(v: &[f64]) -> f64 {
    if v.is_empty() {
        return f64::NAN;
    }
    let top = max_abs(v);
    if !top.is_finite() {
        // (the finite values don't matter, nor whether their sum overflows)
        return v.iter().filter(|a| a.is_infinite()).sum();
    }
    let k = if top > 1e270 { exponent(top) } else { 0 };
    let mut s = Acc::default();
    v.iter().for_each(|&a| s.add(if k == 0 { a } else { ldexp(a, -k) }));
    let m = s.over(v.len() as f64);
    let (lo, hi) = v.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(l, h), &a| (l.min(a), h.max(a)));
    ldexp(m, k).clamp(lo, hi)
}

/// The median of values without NaN, which it reorders.
pub(crate) fn median_of(v: &mut [f64]) -> f64 {
    let n = v.len();
    if n == 0 {
        return f64::NAN;
    }
    let (below, m, _) = v.select_nth_unstable_by(n / 2, f64::total_cmp);
    let m = *m;
    if n % 2 == 1 {
        return m;
    }
    midpoint(below.iter().copied().fold(f64::NEG_INFINITY, f64::max), m)
}

/// median(|v - m|) for v without NaN, which it overwrites; NaN when m isn't finite.
pub(crate) fn mad_about(v: &mut [f64], m: f64) -> f64 {
    if !m.is_finite() {
        return f64::NAN;
    }
    v.iter_mut().for_each(|a| *a = (*a - m).abs());
    median_of(v)
}

/// A standard deviation and the mean it is taken about.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Spread {
    pub std: f64,
    pub mean: f64,
}

/// The spread of values without NaN, over n - 1.
pub(crate) fn spread_of(v: &[f64]) -> Spread {
    let mean = mean_of(v);
    let top = max_abs(v);
    if v.is_empty() || !top.is_finite() {
        return Spread { std: f64::NAN, mean };
    }
    let k = exponent(top);
    let m = ldexp(mean, -k);
    // (the corrected two-pass formula: the sum of the deviations stands for the mean's rounding)
    let (mut ss, mut sd) = (Acc::default(), Acc::default());
    for &a in v {
        let d = ldexp(a, -k) - m;
        ss.add(d * d);
        sd.add(d);
    }
    let (d, n) = (sd.value(), v.len() as f64);
    ss.add(-(d * (d / n)));
    let r = ss.over((n - 1.0).max(1.0)).max(0.0);
    Spread { std: ldexp(r.sqrt(), k), mean }
}

#[cfg(test)]
mod tests {
    use super::spread_of;

    /// Values a few spacings of the numbers apart, where the rounding of the mean must be put back: with d = 8 (x - 10^15) =
    /// 1, 2, 4, 5, 9 the sum of squares about their mean 4.2 is 127 - 5 4.2^2 = 38.8, so the variance is 38.8/64/4.
    #[test]
    fn close_values() {
        let x = [1.0, 2.0, 4.0, 5.0, 9.0].map(|d| 1e15 + d / 8.0);
        let want = (38.8f64 / 256.0).sqrt();
        assert!((spread_of(&x).std - want).abs() <= 1e-15 * want);
        assert_eq!(spread_of(&[7.0, 7.0]).std, 0.0);
    }
}
