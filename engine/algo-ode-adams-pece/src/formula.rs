//! Coefficients on the true mesh, and the polynomial of a step: SPEC.md,
//! "Formulas" and "Between the steps".

/// Highest order k of the predictor; the solution is advanced with order k + 1.
pub const MAX_ORDER: usize = 12;
const M: usize = MAX_ORDER + 1;

/// Gauss-Legendre on [0, 1] with 7 points, exact for degree 13 (tools/gauss.py): (node, weight)
#[allow(clippy::excessive_precision)]
const GAUSS: [(f64, f64); 7] = [
    (0.025446043828620737737, 0.064742483084434846635),
    (0.12923440720030278007, 0.13985269574463833395),
    (0.29707742431130141655, 0.19091502525255947248),
    (0.5, 0.20897959183673469388),
    (0.70292257568869858345, 0.19091502525255947248),
    (0.87076559279969721993, 0.13985269574463833395),
    (0.97455395617137926226, 0.064742483084434846635),
];

/// MOULTON\[i\] = |int_{-1}^0 s (s + 1) ... (s + i - 1) / i! ds|: the constants of the error estimates
/// for equal steps, by sum_{m <= i} gamma_m / (i + 1 - m) = 0, gamma_0 = 1.
pub(crate) const MOULTON: [f64; MAX_ORDER + 2] = {
    let mut g = [0.0; MAX_ORDER + 2];
    g[0] = 1.0;
    let mut i = 1;
    while i < g.len() {
        let mut m = 0;
        while m < i {
            // (gamma_m < 0 for m >= 1; kept as absolute values)
            let term = g[m] / (i + 1 - m) as f64;
            g[i] += if m == 0 { term } else { -term };
            m += 1;
        }
        i += 1;
    }
    g
};

/// Coefficients of one step of size h and order k; index i - 1 holds what SPEC.md calls number i.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Coefficients {
    /// i = 1..=k + 1; beta_(k+1) is 0 if there are only k points
    pub beta: [f64; M],
    /// i = 1..=k + 1
    pub g: [f64; M],
    /// i = 1..=k + 1
    pub sigma: [f64; M],
    /// g_k - g_(k+1) > 0
    pub gap: f64,
}

/// `back[j]` = t_n - t_(n-j), j = 0..k (one more gives beta_(k+1)). None unless 1 <= k <= 12, there are k
/// points, h is not 0 and back is 0 and then strictly monotonic with the sign of h.
pub fn coefficients(h: f64, back: &[f64], k: usize) -> Option<Coefficients> {
    let s = h.signum();
    let fine = (1..=MAX_ORDER).contains(&k)
        && back.len() >= k
        && h.is_finite()
        && h != 0.0
        && back[0] == 0.0
        && back.iter().all(|b| b.is_finite())
        && back.windows(2).all(|w| s * w[1] > s * w[0]);
    fine.then(|| step_coefficients(h, back, k))
}

pub(crate) fn step_coefficients(h: f64, back: &[f64], k: usize) -> Coefficients {
    let mut c = Coefficients { beta: [0.0; M], g: [0.0; M], sigma: [0.0; M], gap: 0.0 };
    (c.beta[0], c.sigma[0]) = (1.0, 1.0);
    for i in 1..=k {
        let ahead = h + back[i - 1];
        c.beta[i] = back.get(i).map_or(0.0, |b| c.beta[i - 1] * (ahead / b));
        c.sigma[i] = i as f64 * (h / ahead) * c.sigma[i - 1];
    }
    // every term is positive: nothing cancels
    for (s, w) in GAUSS {
        let mut v = w;
        for i in 0..=k {
            c.g[i] += v;
            if i + 1 == k {
                c.gap += v * ((1.0 - s) * (h / (h + back[i])));
            }
            if i < k {
                v *= (s * h + back[i]) / (h + back[i]);
            }
        }
    }
    c
}

/// The polynomial of one step from x\[1\] to x\[0\]: SPEC.md, "Between the steps".
#[derive(Clone, Debug, PartialEq)]
pub struct Piece {
    /// x_0 = the end of the step, x_1 = its start, ..., x_k
    pub(crate) x: Vec<f64>,
    /// phi_1, ..., phi_(k+1) at x_0, n numbers each
    phi: Vec<f64>,
    pub(crate) y0: Vec<f64>,
    pub(crate) y1: Vec<f64>,
    /// y0 - (y1 - int_{x_1}^{x_0} P)
    miss: Vec<f64>,
    /// int_{x_1}^{x_0} of the last product
    whole: f64,
}

/// c_1, ..., c_(k+2) at x_0 - v
fn products(x: &[f64], v: f64, out: &mut [f64; M + 1]) {
    let k = x.len() - 1;
    out[0] = 1.0;
    for i in 1..=k + 1 {
        out[i] = out[i - 1] * (((x[0] - x[i - 1]) - v) / (x[0] - x[i.min(k)]));
    }
}

/// their integrals from x_0 - r to x_0
fn integrals(x: &[f64], r: f64) -> [f64; M + 1] {
    let (mut sum, mut c) = ([0.0; M + 1], [0.0; M + 1]);
    for (s, w) in GAUSS {
        products(x, s * r, &mut c);
        for (a, b) in sum.iter_mut().zip(c) {
            *a += w * b;
        }
    }
    sum.map(|a| a * r)
}

impl Piece {
    pub(crate) fn new(x: &[f64], phi: &[f64], y0: &[f64], y1: &[f64]) -> Piece {
        let mut p = Piece { x: x.to_vec(), phi: phi.to_vec(), y0: y0.to_vec(), y1: y1.to_vec(), miss: vec![], whole: 0.0 };
        let i = integrals(x, x[0] - x[1]);
        p.whole = i[x.len()];
        p.miss = (0..y0.len()).map(|l| (y0[l] - y1[l]) + p.sum(&i, l)).collect();
        p
    }

    fn sum(&self, c: &[f64], l: usize) -> f64 {
        let n = self.y0.len();
        (0..self.x.len()).rev().map(|i| c[i] * self.phi[i * n + l]).sum()
    }

    /// The step's ends, in the direction of integration.
    pub fn range(&self) -> (f64, f64) {
        (self.x[1], self.x[0])
    }

    pub(crate) fn fill(&self, t: f64, y: &mut [f64], mut yp: Option<&mut [f64]>) {
        let k = self.x.len() - 1;
        let r = self.x[0] - t;
        let i = integrals(&self.x, r);
        let theta = i[k + 1] / self.whole;
        let mut c = [0.0; M + 1];
        products(&self.x, r, &mut c);
        for l in 0..y.len() {
            y[l] = self.y1[l] + (theta * self.miss[l] - self.sum(&i, l));
            if let Some(d) = yp.as_deref_mut() {
                d[l] = self.sum(&c, l) - c[k + 1] / self.whole * self.miss[l];
            }
        }
        // (to the bit at the ends)
        if t == self.x[1] {
            y.copy_from_slice(&self.y0);
        }
    }

    /// y(t) and y'(t); None outside the step, or for NaN.
    pub fn eval(&self, t: f64) -> Option<(Vec<f64>, Vec<f64>)> {
        let (a, b) = self.range();
        if !(t >= a.min(b) && t <= a.max(b)) {
            return None;
        }
        let n = self.y0.len();
        let (mut y, mut yp) = (vec![0.0; n], vec![0.0; n]);
        self.fill(t, &mut y, Some(&mut yp));
        Some((y, yp))
    }

    /// For each component the coefficients of 1, s, ..., s^(k+2), s = (t - x_1) / (x_0 - x_1): what an event
    /// locator needs. The sum of a row is y at the end of the step up to rounding.
    pub fn powers(&self) -> Vec<Vec<f64>> {
        let m = self.terms();
        let mut all = vec![0.0; m * self.y0.len()];
        let Ok(()) = self.powers_into(&mut all, || Ok::<(), std::convert::Infallible>(()));
        all.chunks_exact(m).map(<[f64]>::to_vec).collect()
    }

    /// How many coefficients [`Piece::powers`] gives for a component.
    pub fn terms(&self) -> usize {
        self.x.len() + 2
    }

    /// The rows of [`Piece::powers`] one after another in `out`, n times `terms` numbers. With many components `stop` is
    /// asked between the terms; its error ends it, `out` half done.
    pub fn powers_into<E>(&self, out: &mut [f64], mut stop: impl FnMut() -> Result<(), E>) -> Result<(), E> {
        let k = self.x.len() - 1;
        let step = self.x[0] - self.x[1];
        out.fill(0.0);
        for (row, y) in out.chunks_exact_mut(k + 3).zip(&self.y0) {
            row[0] = *y;
        }
        let mut c = vec![0.0; k + 3];
        c[0] = 1.0;
        let n = self.y0.len();
        for i in 0..=k + 1 {
            if n > crate::step::MANY {
                stop()?;
            }
            for (l, row) in out.chunks_exact_mut(k + 3).enumerate() {
                let a = if i <= k { self.phi[i * n + l] * step } else { -self.miss[l] * (step / self.whole) };
                for m in 0..=i {
                    row[m + 1] += a * c[m] / (m + 1) as f64;
                }
            }
            if i <= k {
                // times (x - x_i) / (x_0 - x_min(i+1, k))
                let scale = self.x[0] - self.x[(i + 1).min(k)];
                let (constant, slope) = ((self.x[1] - self.x[i]) / scale, step / scale);
                for m in (0..=i + 1).rev() {
                    c[m] = constant * c[m] + if m > 0 { slope * c[m - 1] } else { 0.0 };
                }
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    /// The constants of the implicit Adams formulas as exact fractions (integrated by check/reference.py).
    #[test]
    fn constants_of_the_error_estimates() {
        let exact = [
            1.0, 1.0 / 2.0, 1.0 / 12.0, 1.0 / 24.0, 19.0 / 720.0, 3.0 / 160.0, 863.0 / 60480.0, 275.0 / 24192.0, 33953.0 / 3628800.0, 8183.0 / 1036800.0,
            3250433.0 / 479001600.0, 4671.0 / 788480.0, 13695779093.0 / 2615348736000.0, 2224234463.0 / 475517952000.0,
        ];
        for (i, e) in exact.iter().enumerate() {
            assert!((super::MOULTON[i] / e - 1.0_f64).abs() < 1e-13, "{i}");
        }
    }
}
