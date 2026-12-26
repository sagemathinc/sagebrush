//! Noise level of a computed function from a difference table (More and Wild, "Estimating
//! computational noise", section 3).

/// The result of [`estimate_noise`].
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct NoiseEstimate {
    /// Estimate of the standard deviation of one value.
    pub level: f64,
    /// The order of the differences it was taken from.
    pub order: usize,
}

/// Estimate the noise level from values at equally spaced points.
///
/// sigma_k^2 = (k!)^2/(2k)! * mean of the squared k-th differences.  The smallest k is taken for which
/// sigma_k, sigma_{k+1}, sigma_{k+2} are within a factor 4 of each other and the k-th differences
/// have both signs; k is at most 28.  None: fewer than 5 values, a value that is not finite, no k
/// passes (the spacing is too large, or the differences leave the range of a double), or the estimate is 0.
pub fn estimate_noise(values: &[f64]) -> Option<NoiseEstimate> {
    let count = values.len();
    if count < 5 || values.iter().any(|v| !v.is_finite()) {
        return None;
    }
    let kmax = (count - 1).min(30);
    let mut t = values.to_vec();
    let mut gamma = 1.0f64;
    let mut sigma = Vec::with_capacity(kmax);
    let mut signs = Vec::with_capacity(kmax);
    for k in 1..=kmax {
        t = t.windows(2).map(|w| w[1] - w[0]).collect();
        // gamma_k = gamma_{k-1} * k^2 / ((2k)(2k-1))
        gamma *= k as f64 / (2.0 * (2 * k - 1) as f64);
        let big = t.iter().fold(0.0f64, |m, v| m.max(v.abs()));
        let mean = if big > 0.0 { t.iter().map(|v| (v / big) * (v / big)).sum::<f64>() / t.len() as f64 } else { 0.0 };
        sigma.push(big * (gamma * mean).sqrt());
        signs.push(t.iter().any(|v| *v > 0.0) && t.iter().any(|v| *v < 0.0));
    }
    for k in 0..kmax.saturating_sub(2) {
        let w = &sigma[k..k + 3];
        let hi = w.iter().fold(0.0f64, |m, v| m.max(*v));
        let lo = w.iter().fold(f64::INFINITY, |m, v| m.min(*v));
        if signs[k] && hi <= 4.0 * lo && sigma[k] > 0.0 && sigma[k].is_finite() {
            return Some(NoiseEstimate { level: sigma[k], order: k + 1 });
        }
    }
    None
}
