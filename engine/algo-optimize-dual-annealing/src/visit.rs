//! The formulas of generalized simulated annealing.

use std::f64::consts::{LN_2, PI};

/// ln Gamma(x) for x > 0, by Stirling's series after moving x above 12.
fn ln_gamma(x: f64) -> f64 {
    let (mut z, mut product) = (x, 1.0);
    while z < 12.0 {
        product *= z;
        z += 1.0;
    }
    let w = 1.0 / (z * z);
    // B_2k / (2k (2k - 1))
    let series = (((((-691.0 / 360360.0 * w + 1.0 / 1188.0) * w - 1.0 / 1680.0) * w + 1.0 / 1260.0) * w - 1.0 / 360.0) * w + 1.0 / 12.0) / z;
    (z - 0.5) * z.ln() - z + 0.5 * (2.0 * PI).ln() + series - product.ln()
}

/// The temperature of iteration `step` (from 0 after a restart): initial (2^(q-1) - 1) / ((step + 2)^(q-1) - 1), 1 < q < 3.
pub fn temperature(initial: f64, q: f64, step: u64) -> f64 {
    let m = q - 1.0;
    let (first, now) = ((m * LN_2).exp_m1(), (m * (step as f64 + 2.0).ln()).exp_m1());
    let product = initial * first;
    // the product can leave the range of f64 where the temperature doesn't
    if product.is_normal() { product / now } else { initial * (first / now) }
}

/// The scale and the exponent of the visiting steps.
#[derive(Clone, Copy)]
pub(crate) struct Visiting {
    ln_sigma: f64,
    power: f64,
}

impl Visiting {
    pub(crate) fn new(q: f64, temperature: f64) -> Visiting {
        let (m, r) = (q - 1.0, 3.0 - q);
        // SciPy's factors 2, 3, 4 and 6 in logarithms; factor 6 is Gamma(1/m - 1/2)
        let ln4 = 0.5 * PI.ln() + (4.0 - q) * m.ln() - (2.0 - q) * LN_2 / m - r.ln() + temperature.ln() / m;
        Visiting { ln_sigma: -m / r * (ln_gamma(r / (2.0 * m)) - ln4), power: m / r }
    }

    pub(crate) fn step(&self, g1: f64, g2: f64) -> f64 {
        let ln_factor = self.ln_sigma - self.power * g2.abs().ln();
        let factor = ln_factor.exp();
        // the factor can leave the range of f64 where the step doesn't
        let step = if factor.is_normal() { g1 * factor } else { (ln_factor + g1.abs().ln()).exp().copysign(g1) };
        // g1 = g2 = 0
        if step.is_nan() { 0.0 } else { step }
    }
}

/// The visiting step sigma(T) g1 / |g2|^((q-1)/(3-q)) for standard normal g1 and g2, 1 < q < 3, temperature > 0; it is
/// infinite where it is beyond the largest f64. NaN for other parameters.
pub fn visiting_step(q: f64, temperature: f64, g1: f64, g2: f64) -> f64 {
    if !(q > 1.0 && q < 3.0 && temperature > 0.0 && temperature.is_finite()) {
        return f64::NAN;
    }
    Visiting::new(q, temperature).step(g1, g2)
}

/// The probability of accepting a rise of `delta` >= 0 at temperature `t`: [1 - (1 - q) delta / t]^(1 / (1 - q)) for q < 1, and
/// 0 where the bracket isn't positive.
pub fn acceptance(q: f64, delta: f64, t: f64) -> f64 {
    let bracket = 1.0 - (1.0 - q) * delta / t;
    if bracket > 0.0 {
        (bracket.ln() / (1.0 - q)).exp()
    } else {
        0.0
    }
}
