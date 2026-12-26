//! Many starts from a box, and parameters shared between data sets.

use crate::fit::{Fit, Problem, Status};
use crate::linalg::Matrix;
use crate::model::{Model, Rows};
use crate::Error;

/// Point `i` (from 1) of the Halton sequence in [0, 1)^dim: the radical inverses of i in the first primes.
pub fn halton(i: u64, dim: usize) -> Result<Vec<f64>, Error> {
    let mut primes: Vec<u64> = Vec::with_capacity(dim);
    let mut q = 2u64;
    while primes.len() < dim {
        if primes.iter().take_while(|p| **p * **p <= q).all(|p| q % p != 0) {
            primes.push(q);
        }
        q += 1;
    }
    Ok(primes
        .iter()
        .map(|&b| {
            let (mut n, mut v, mut f) = (i, 0.0, 1.0);
            while n > 0 {
                f /= b as f64;
                v += f * (n % b) as f64;
                n /= b;
            }
            // rounding of the sum must not reach 1
            v.min(1.0 - 0.5 * f64::EPSILON)
        })
        .collect())
}

/// One local minimum found.
#[derive(Clone, Debug)]
pub struct Minimum {
    pub params: Vec<f64>,
    /// The minimised objective.
    pub cost: f64,
    /// How many starts led here.
    pub hits: usize,
}

#[derive(Clone, Debug)]
pub struct MultiStart {
    /// The fit with the smallest objective.
    pub best: Fit,
    /// The distinct minima, by increasing objective. Each is the first hit; `best` has the least objective of all, so that
    /// `minima[0].cost` can be larger than `best.cost` in the last digits.
    pub minima: Vec<Minimum>,
    /// Starts that did not lead to a certified point (model not finite, stalled, limit reached).
    pub failed: usize,
}

/// How far two results may differ and still be the same minimum: in the objective, and in each parameter.
struct Slack {
    cost: f64,
    params: Vec<f64>,
}

impl Slack {
    /// The absolute parts: rounding errors (1e-11 of the data) and, for a parameter, a hundredth of its standard error by the
    /// residuals. In an undetermined direction every value is the same.
    fn of(fit: &Fit) -> Slack {
        let noise: Vec<f64> = fit.size.iter().map(|s| 1e-11 * s).collect();
        // what errors of these sizes in the rows can do to every parameter
        let mut reach = vec![0.0; fit.params.len()];
        let fa = &fit.factor;
        let inverse: Vec<Vec<f64>> = (0..fa.free.len()).map(|k| fa.solution_row(&fit.jac, k)).collect();
        for (&k, row) in fa.free.iter().zip(&inverse) {
            reach[k] = row.iter().zip(&noise).map(|(a, u)| a.abs() * u).sum();
        }
        let mut e = vec![0.0; fit.params.len()];
        let params = (0..e.len())
            .map(|k| {
                if !fit.factor.free.contains(&k) {
                    return 0.0;
                }
                e[k] = 1.0;
                let l = fit.factor.error(0.01 * fit.s.unwrap_or(0.0), &e);
                e[k] = 0.0;
                l + reach[k]
            })
            .collect();
        Slack { cost: noise.iter().map(|u| u * u).sum(), params }
    }
}

/// Fit from `starts` points of the Halton sequence in the box and keep the best. Two results are the same
/// minimum if their objectives agree to 1e-6 (relative) and every parameter to 1e-4 of its size or a hundredth of its
/// standard error, both up to rounding errors.
pub fn multi_start(problem: &Problem, region: &[(f64, f64)], starts: usize) -> Result<MultiStart, Error> {
    if region.is_empty() {
        return Err(Error::Empty("there are no parameters"));
    }
    if starts == 0 {
        return Err(Error::Option("there must be at least one start"));
    }
    if region.iter().any(|(a, b)| !(a <= b && a.is_finite() && b.is_finite() && (b - a).is_finite())) {
        return Err(Error::Option("the region for the starts must be a finite box"));
    }
    let mut best: Option<Fit> = None;
    let mut minima: Vec<Minimum> = vec![];
    let mut slacks: Vec<Slack> = vec![];
    let mut failed = 0;
    for i in 1..=starts as u64 {
        let u = halton(i, region.len())?;
        let mut b: Vec<f64> = region.iter().zip(&u).map(|((lo, hi), u)| (lo + (hi - lo) * u).clamp(*lo, *hi)).collect();
        if let Some(w) = &problem.options.bounds {
            for (v, w) in b.iter_mut().zip(w) {
                *v = v.max(w.0).min(w.1);
            }
        }
        let fit = match problem.fit(&b) {
            Ok(fit) => fit,
            Err(Error::NonFiniteStart | Error::ZeroScale) => {
                failed += 1;
                continue;
            }
            Err(e) => return Err(e),
        };
        if !matches!(fit.status, Status::Converged | Status::Interpolates) {
            failed += 1;
            continue;
        }
        let slack = Slack::of(&fit);
        let same = |m: &Minimum, s: &Slack| {
            (m.cost - fit.cost).abs() <= 1e-6 * m.cost.max(fit.cost) + s.cost.max(slack.cost)
                && (0..m.params.len()).all(|k| {
                    let (a, b) = (m.params[k], fit.params[k]);
                    (a - b).abs() <= 1e-4 * a.abs().max(b.abs()) + s.params[k].max(slack.params[k])
                })
        };
        match minima.iter_mut().zip(&slacks).find(|(m, s)| same(m, s)) {
            Some((m, _)) => m.hits += 1,
            None => {
                minima.push(Minimum { params: fit.params.clone(), cost: fit.cost, hits: 1 });
                slacks.push(slack);
            }
        }
        if best.as_ref().is_none_or(|b| fit.cost < b.cost) {
            best = Some(fit);
        }
    }
    minima.sort_by(|a, b| a.cost.total_cmp(&b.cost));
    let best = best.ok_or(Error::NotAvailable("no start led to a certified fit"))?;
    Ok(MultiStart { best, minima, failed })
}

/// One data set of a global fit.
pub struct DataSet<'a> {
    pub model: &'a dyn Model,
    /// n rows of k regressors.
    pub x: &'a [f64],
    pub k: usize,
    pub y: &'a [f64],
    pub sy: Option<&'a [f64]>,
    /// `map[j]` is the number of this set's parameter j among the global parameters.
    pub map: Vec<usize>,
}

/// Several data sets as one model: the first column of x is the number of the set. Not for [`crate::fit_odr`], which varies every
/// column of x by differences: that is an error here.
pub struct GlobalModel<'a> {
    sets: Vec<(&'a dyn Model, usize, Vec<usize>)>,
    pub x: Vec<f64>,
    /// Columns of `x`.
    pub k: usize,
    pub y: Vec<f64>,
    /// Present if any set has errors; sets without have 1.
    pub sy: Option<Vec<f64>>,
}

impl<'a> GlobalModel<'a> {
    pub fn new(sets: Vec<DataSet<'a>>) -> Result<Self, Error> {
        if sets.is_empty() {
            return Err(Error::Empty("there are no data sets"));
        }
        let wide = sets.iter().map(|s| s.k).max().unwrap_or(0);
        let k = wide.checked_add(1).ok_or(Error::TooLarge)?;
        let n = sets.iter().try_fold(0usize, |n, s| n.checked_add(s.y.len())).ok_or(Error::TooLarge)?;
        crate::entries(n, k)?;
        let mut out = GlobalModel { sets: vec![], x: Vec::with_capacity(n * k), k, y: Vec::with_capacity(n), sy: None };
        let any = sets.iter().any(|s| s.sy.is_some());
        let mut sy = vec![];
        for (m, s) in sets.into_iter().enumerate() {
            if s.y.len().checked_mul(s.k) != Some(s.x.len()) || s.sy.is_some_and(|e| e.len() != s.y.len()) {
                return Err(Error::Shape("x, y and sy of a data set do not fit together"));
            }
            for i in 0..s.y.len() {
                out.x.push(m as f64);
                out.x.extend_from_slice(&s.x[i * s.k..(i + 1) * s.k]);
                out.x.extend(std::iter::repeat_n(0.0, wide - s.k));
                sy.push(s.sy.map_or(1.0, |e| e[i]));
            }
            out.y.extend_from_slice(s.y);
            out.sets.push((s.model, s.k, s.map));
        }
        out.sy = any.then_some(sy);
        Ok(out)
    }

    /// The data for a [`Problem`] with this model.
    pub fn data(&self) -> crate::Data<'_> {
        crate::Data { x: &self.x, k: self.k, y: &self.y, sy: self.sy.as_deref() }
    }

    /// The row of `x` for set `m` with regressors `x`, for bands.
    pub fn row(&self, m: usize, x: &[f64]) -> Vec<f64> {
        std::iter::once(m as f64).chain(x.iter().copied()).chain(std::iter::repeat(0.0)).take(self.k).collect()
    }

    /// Call `f(set, positions, its x, its parameters)` for every set that occurs in the rows.
    fn each(&self, x: Rows, b: &[f64], f: &mut dyn FnMut(usize, &[usize], Rows, &[f64]) -> Result<bool, String>) -> Result<bool, String> {
        let mut at: Vec<Vec<usize>> = vec![vec![]; self.sets.len()];
        for i in 0..x.len() {
            let m = x.row(i).first().copied().unwrap_or(-1.0);
            if !(m >= 0.0 && m < self.sets.len() as f64 && m.fract() == 0.0) {
                return Err("the first column of x must be the number of a data set".into());
            }
            at[m as usize].push(i);
        }
        for (m, rows) in at.iter().enumerate().filter(|(_, r)| !r.is_empty()) {
            let (_, k, map) = &self.sets[m];
            let mut xs = Vec::with_capacity(rows.len() * k);
            for &i in rows {
                xs.extend_from_slice(x.row(i).get(1..1 + k).ok_or("x has too few columns")?);
            }
            let bs: Vec<f64> = map.iter().map(|&g| b.get(g).copied()).collect::<Option<_>>().ok_or("a data set uses a parameter that does not exist")?;
            let xs = Rows::new(&xs, rows.len(), *k).ok_or("shape")?;
            if !f(m, rows, xs, &bs)? {
                return Ok(false);
            }
        }
        Ok(true)
    }

    /// The sum of squares of every set, for a fit of this model (without omitted rows).
    pub fn parts(&self, fit: &Fit) -> Vec<f64> {
        let mut out = vec![0.0; self.sets.len()];
        for (&i, r) in fit.rows.iter().zip(&fit.residuals) {
            if let Some(m) = self.x.get(i.saturating_mul(self.k)).and_then(|m| out.get_mut(*m as usize)) {
                *m += r * r;
            }
        }
        out
    }
}

impl Model for GlobalModel<'_> {
    fn eval(&self, x: Rows, b: &[f64], out: &mut [f64]) -> Result<(), String> {
        if out.len() < x.len() {
            return Err("the array for the values is too short".into());
        }
        self.each(x, b, &mut |m, rows, xs, bs| {
            let mut v = vec![0.0; rows.len()];
            self.sets[m].0.eval(xs, bs, &mut v)?;
            for (&i, v) in rows.iter().zip(v) {
                out[i] = v;
            }
            Ok(true)
        })
        .map(|_| ())
    }
    fn jac_b(&self, x: Rows, b: &[f64], out: &mut [f64]) -> Result<bool, String> {
        let n = x.len();
        if out.len() < n.saturating_mul(b.len()) {
            return Err("the array for the derivative is too short".into());
        }
        out.fill(0.0);
        self.each(x, b, &mut |m, rows, xs, bs| {
            let (model, _, map) = &self.sets[m];
            let mut j = Matrix::zeros(rows.len(), bs.len()).map_err(|e| e.to_string())?;
            if !model.jac_b(xs, bs, &mut j.data)? {
                return Ok(false);
            }
            for (c, &g) in map.iter().enumerate() {
                for (r, &i) in rows.iter().enumerate() {
                    // += : a set may use one global parameter twice
                    out[g * n + i] += j.get(r, c);
                }
            }
            Ok(true)
        })
    }
}
