//! Quantiles by linear interpolation between order statistics, the k-th of n values at (k - 1/2)/n.

use crate::{sort_by, Cancel, Error};

pub(crate) fn sorted(x: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
    let mut s: Vec<f64> = x.iter().copied().filter(|v| !v.is_nan()).collect();
    sort_by(&mut s, cancel, f64::total_cmp)?;
    Ok(s)
}

/// The quantile p of sorted values without NaN.
pub(crate) fn of_sorted(s: &[f64], p: f64) -> f64 {
    let n = s.len();
    if n == 0 {
        return f64::NAN;
    }
    let nf = n as f64;
    // (the 1-based position)
    let h = nf * p + 0.5;
    if h <= 1.0 {
        return s[0];
    }
    if h >= nf {
        return s[n - 1];
    }
    let k = h.floor();
    let f = h - k;
    let i = k as usize;
    let (a, b) = (s[i - 1], s[i]);
    if f == 0.0 || a == b {
        return a;
    }
    let r = a + f * (b - a);
    if r.is_finite() {
        r.clamp(a, b)
    } else {
        (1.0 - f) * a + f * b
    }
}
