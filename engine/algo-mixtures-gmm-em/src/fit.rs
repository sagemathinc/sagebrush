//! The EM loop.

use crate::linalg::{append, copied, check_factors, from_precisions, power, precision_factor, precision_roots, scale, split, Sum, Tick};
use crate::{admit, check_means, check_nonnegative, check_sum, check_weights, estep, mstep};
use crate::{Cancel, Data, Error, Kind, Model, MASS_FLOOR, MAX_ABS, PART};

/// Where EM starts. See SPEC.md: parameters given here replace those computed from `resp`; without `resp` all three are needed.
/// To go on from an earlier fit, give its weights, means, `precision_factors` and `lower_bound`: the iterations are the same as without the break.
#[derive(Clone, Copy, Debug, Default)]
pub struct Init<'a> {
    pub resp: Option<&'a [f64]>,
    pub weights: Option<&'a [f64]>,
    pub means: Option<&'a [f64]>,
    pub precisions: Option<&'a [f64]>,
    /// Instead of the precisions, without `resp`, and only if there is an iteration to come.
    pub factors: Option<&'a [f64]>,
    /// What the first iteration's bound is compared with; none: the first iteration never stops.
    pub last: Option<f64>,
}

#[derive(Clone, Debug)]
pub struct Options<'a> {
    pub kind: Kind,
    /// Added to every variance.
    pub reg: f64,
    pub tol: f64,
    pub max_iter: u32,
    /// Added to every component's mass; 0 gives EM as in the papers.
    pub mass_floor: f64,
    /// Refuse covariances that are singular up to rounding, not only those with a pivot <= 0.
    pub strict_singular: bool,
    pub sample_weight: Option<&'a [f64]>,
}

impl Default for Options<'_> {
    fn default() -> Self {
        Options { kind: Kind::Full, reg: 1e-6, tol: 1e-3, max_iter: 100, mass_floor: MASS_FLOOR, strict_singular: true, sample_weight: None }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Fit {
    pub model: Model,
    /// Entry t: the mean log-likelihood of the parameters before the M-step of iteration t + 1.
    pub history: Vec<f64>,
    /// The last entry of `history` (scikit-learn's `lower_bound_`), -inf if there is none.
    pub lower_bound: f64,
    /// The mean log-likelihood of `model`.
    pub final_bound: f64,
    /// n, or the sum of the sample weights: `final_bound * total_weight` is the total log-likelihood.
    pub total_weight: f64,
    pub n_iter: u32,
    pub converged: bool,
    pub labels: Vec<usize>,
}

struct Problem<'a> {
    data: Data<'a>,
    k: usize,
    options: &'a Options<'a>,
    /// Two factors that bring the largest sample weight to [1, 2), and the sum of the weights after that.
    unit: (f64, f64),
    scaled_total: f64,
}

impl Problem<'_> {
    fn m_step(&self, resp: &mut [f64], tick: &mut Tick) -> Result<mstep::Moments, Error> {
        mstep::run(&self.data, self.k, self.options.kind, self.options.reg, self.options.mass_floor, resp, self.options.sample_weight, tick)
    }

    fn factors(&self, m: &mstep::Moments, tick: &mut Tick) -> Result<Vec<f64>, Error> {
        let (k, d) = (self.k, self.data.d);
        let strict = self.options.strict_singular;
        // The rounding error to expect in a coordinate; irrelevant once reg is added.
        let on = if self.options.reg > 0.0 { 0.0 } else { 1.0 };
        // The floor alone moves the mean by floor / N_k of its size, and leaves the square of that as a variance.
        let size = |c: usize, j: usize| on * m.means[c * d + j].abs() * (2.0 * f64::EPSILON + m.floor_share[c]);
        let square = |c: usize, j: usize| size(c, j) * size(c, j);
        let cov = &m.cov[..];
        match self.options.kind {
            Kind::Full => {
                let mut out = Vec::with_capacity(k * d * d);
                for (c, s) in cov.chunks_exact(d * d).enumerate() {
                    append(&mut out, &precision_factor(s, d, strict, &|j| size(c, j), Some(c), tick)?, tick)?;
                }
                Ok(out)
            }
            Kind::Tied => {
                let mut noise = Vec::with_capacity(d);
                for j in 0..d {
                    tick.work(4 * k)?;
                    noise.push((0..k).map(|c| m.weights[c] * square(c, j)).sum::<f64>().sqrt());
                }
                precision_factor(cov, d, strict, &|j| noise[j], None, tick)
            }
            Kind::Diag => precision_roots(cov, strict, &|i| size(i / d, i % d), &|i| (i / d, i % d), tick),
            Kind::Spherical => {
                let mut noise = Vec::with_capacity(k);
                for c in 0..k {
                    let mut s = 0.0;
                    for from in (0..d).step_by(PART) {
                        let to = d.min(from + PART);
                        tick.work(4 * (to - from))?;
                        s = (from..to).fold(s, |s, j| s + square(c, j));
                    }
                    noise.push((s / d as f64).sqrt());
                }
                precision_roots(cov, strict, &|c| noise[c], &|c| (c, 0), tick)
            }
        }
    }

    /// The mean, finite whenever its terms are: they are scaled by 2^-64 before they are added.
    fn mean_log(&self, log_prob: &[f64], tick: &mut Tick) -> Result<f64, Error> {
        let mut s = Sum::default();
        let small = 2f64.powi(-64);
        for (part, v) in log_prob.chunks(PART).enumerate() {
            tick.work(4 * v.len())?;
            match self.options.sample_weight {
                None => v.iter().for_each(|&v| s.add(v * small)),
                Some(w) => v.iter().zip(&w[part * PART..]).filter(|(_, &w)| w > 0.0).for_each(|(&v, &w)| s.add(v * small * (w * self.unit.0 * self.unit.1))),
            }
        }
        Ok(s.value() / self.scaled_total / small)
    }
}

/// Fits K components to the points.
pub fn fit(data: &Data, k: usize, init: &Init, options: &Options, cancel: Cancel) -> Result<Fit, Error> {
    let (n, d, kind) = (data.n, data.d, options.kind);
    admit(kind, n, k, d)?;
    if k > n {
        return Err(Error::Shape("K must not exceed n"));
    }
    if !(options.reg >= 0.0 && options.reg <= MAX_ABS) {
        return Err(Error::Option("reg must be in [0, 1e140]"));
    }
    if !(options.tol >= 0.0 && options.tol.is_finite()) {
        return Err(Error::Option("tol must be finite and >= 0"));
    }
    if !(options.mass_floor >= 0.0 && options.mass_floor <= 1.0) {
        return Err(Error::Option("mass_floor must be in [0, 1]"));
    }
    if init.factors.is_some() && (init.resp.is_some() || init.precisions.is_some() || options.max_iter == 0) {
        return Err(Error::Option("factors go without responsibilities and precisions, and with max_iter > 0"));
    }
    if init.last.is_some_and(f64::is_nan) {
        return Err(Error::Option("the last bound must be a number"));
    }
    let tick = &mut Tick::new(cancel);
    let mut total = n as f64;
    let (mut unit, mut scaled_total) = ((1.0, 1.0), total);
    if let Some(w) = options.sample_weight {
        if w.len() != n {
            return Err(Error::Shape("sample weights must have n entries"));
        }
        check_nonnegative("sample weights", w, 1e100, tick)?;
        let mut top = 0.0f64;
        for w in w.chunks(PART) {
            tick.work(w.len())?;
            top = w.iter().fold(top, |t, &v| t.max(v));
        }
        if top == 0.0 {
            return Err(Error::Sum { what: "sample weights", row: 0, sum: 0.0 });
        }
        let e = split(top).1;
        unit = power(-e);
        let mut s = Sum::default();
        for w in w.chunks(PART) {
            tick.work(2 * w.len())?;
            w.iter().for_each(|&v| s.add(v * unit.0 * unit.1));
        }
        scaled_total = s.value();
        total = scale(scaled_total, e);
    }
    let problem = Problem { data: *data, k, options, unit, scaled_total };

    if let Some(w) = init.weights {
        check_weights(w, k, tick)?;
    }
    if let Some(m) = init.means {
        check_means(m, k, d, tick)?;
    }
    let precisions = init.precisions.map(|p| from_precisions(kind, k, d, p, tick)).transpose()?;
    // (the covariances are not needed: the first M-step makes new ones)
    let precisions = match init.factors {
        Some(p) => {
            check_factors(kind, k, d, p, tick)?;
            Some((Vec::new(), copied(p, tick)?))
        }
        None => precisions,
    };
    let mut resp;
    let mut model = match (init.resp, init.weights, init.means, precisions) {
        (None, Some(w), Some(m), Some((cov, chol))) => {
            resp = vec![0.0; n * k];
            Model { kind, k, d, weights: copied(w, tick)?, means: copied(m, tick)?, cov, chol }
        }
        (None, ..) => return Err(Error::Shape("without responsibilities the weights, means and precisions are all needed")),
        (Some(r), weights, means, precisions) => {
            if n.checked_mul(k) != Some(r.len()) {
                return Err(Error::Shape("responsibilities must have n * K entries"));
            }
            check_nonnegative("responsibilities", r, 2.0, tick)?;
            for (i, row) in r.chunks_exact(k).enumerate() {
                check_sum("responsibilities", i, row, tick)?;
            }
            resp = copied(r, tick)?;
            // As scikit-learn: the covariances belong to the means computed from R, also when other means are given.
            let m = problem.m_step(&mut resp, tick)?;
            let (cov, chol) = match precisions {
                Some(p) => p,
                None => {
                    let chol = problem.factors(&m, tick)?;
                    (m.cov, chol)
                }
            };
            let weights = weights.map(|w| copied(w, tick)).transpose()?.unwrap_or(m.weights);
            let means = means.map(|m| copied(m, tick)).transpose()?.unwrap_or(m.means);
            Model { kind, k, d, weights, means, cov, chol }
        }
    };

    let mut log_prob = vec![0.0; n];
    let mut history = Vec::new();
    let mut converged = false;
    let mut last = init.last.unwrap_or(f64::NEG_INFINITY);
    while !converged && (history.len() as u32) < options.max_iter {
        estep::run(&model, data, options.sample_weight, Some(&mut resp), &mut log_prob, None, tick)?;
        let bound = problem.mean_log(&log_prob, tick)?;
        let m = problem.m_step(&mut resp, tick)?;
        model.chol = problem.factors(&m, tick)?;
        (model.weights, model.means, model.cov) = (m.weights, m.means, m.cov);
        history.push(bound);
        converged = (bound - last).abs() < options.tol;
        last = bound;
    }
    let mut labels = vec![0; n];
    estep::run(&model, data, options.sample_weight, None, &mut log_prob, Some(&mut labels), tick)?;
    let final_bound = problem.mean_log(&log_prob, tick)?;
    Ok(Fit { model, n_iter: history.len() as u32, history, lower_bound: last, final_bound, total_weight: total, converged, labels })
}
