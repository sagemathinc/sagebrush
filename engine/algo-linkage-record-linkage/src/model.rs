use crate::compare::check_levels;
use crate::{tick, Cancel, Error, PatternCounts, Sum};

/// Probabilities of the levels of one field, lowest level first.
#[derive(Debug, Clone, PartialEq)]
pub struct FieldModel {
    /// Given a match.
    pub m: Vec<f64>,
    /// Given a non-match.
    pub u: Vec<f64>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Model {
    /// Share of matches.
    pub p: f64,
    pub fields: Vec<FieldModel>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Score {
    /// log2 of the likelihood ratio.
    pub weight: f64,
    /// Probability of a match.
    pub posterior: f64,
}

/// log(m/u) with the conventions of SPEC.md section 4.
fn log_ratio(m: f64, u: f64) -> f64 {
    if m == 0.0 && u == 0.0 {
        0.0
    } else {
        m.log2() - u.log2()
    }
}

impl Model {
    /// The start values of the EM algorithm.
    pub fn start(levels: &[usize]) -> Result<Model, Error> {
        check_levels(levels)?;
        let fields = levels
            .iter()
            .map(|&n| {
                let raw: Vec<f64> = (0..n).map(|l| 9f64.powi(l as i32 + 1 - n as i32)).collect();
                let s: f64 = raw.iter().sum();
                let m: Vec<f64> = raw.iter().map(|x| x / s).collect();
                let u = m.iter().rev().copied().collect();
                FieldModel { m, u }
            })
            .collect();
        Ok(Model { p: 0.1, fields })
    }

    pub fn levels(&self) -> Vec<usize> {
        self.fields.iter().map(|f| f.m.len()).collect()
    }

    /// Probabilities in [0, 1], sums 1 to 1e-9.
    pub fn check(&self) -> Result<(), Error> {
        let unit = |x: &f64| (0.0..=1.0).contains(x);
        let dist = |v: &[f64]| v.iter().all(unit) && (v.iter().sum::<f64>() - 1.0).abs() <= 1e-9;
        if self.fields.iter().any(|f| f.m.len() != f.u.len()) {
            return Err(Error::Shape("levels of the model"));
        }
        check_levels(&self.levels())?;
        if !unit(&self.p) || self.fields.iter().any(|f| !dist(&f.m) || !dist(&f.u)) {
            return Err(Error::Range("probabilities of the model"));
        }
        Ok(())
    }

    /// (1 - e) x + e / levels for each distribution; p stays.
    pub fn smoothed(&self, e: f64) -> Result<Model, Error> {
        self.check()?;
        if !(0.0..=1.0).contains(&e) {
            return Err(Error::Range("smoothing must be in [0, 1]"));
        }
        let mix = |v: &[f64]| v.iter().map(|x| (1.0 - e) * x + e / v.len() as f64).collect();
        Ok(Model { p: self.p, fields: self.fields.iter().map(|f| FieldModel { m: mix(&f.m), u: mix(&f.u) }).collect() })
    }

    /// log2(m/u) of each level of each field.
    pub fn level_weights(&self) -> Vec<Vec<f64>> {
        self.fields.iter().map(|f| f.m.iter().zip(&f.u).map(|(m, u)| log_ratio(*m, *u)).collect()).collect()
    }

    /// Weight and posterior of a comparison vector; `None` is missing.
    pub fn score(&self, vector: &[Option<u8>]) -> Result<Score, Error> {
        self.check()?;
        let code = PatternCounts::encode(&self.levels(), vector)?;
        let mut w = 0.0;
        for (f, v) in self.fields.iter().zip(vector) {
            if let Some(l) = v {
                w += log_ratio(f.m[*l as usize], f.u[*l as usize]);
            }
        }
        if w.is_nan() {
            return Err(Error::ImpossiblePattern(code));
        }
        Ok(Score { weight: w, posterior: self.posterior(w) })
    }

    /// p 2^w / (p 2^w + 1 - p); for p = 0 it is 0 and for p = 1 it is 1, whatever w is.
    pub fn posterior(&self, weight: f64) -> f64 {
        share(self.p, 1.0 - self.p, weight)
    }

    /// 1 - posterior, computed without cancellation.
    pub fn complement(&self, weight: f64) -> f64 {
        share(1.0 - self.p, self.p, -weight)
    }
}

/// p 2^w / (p 2^w + q) for p + q = 1.
fn share(p: f64, q: f64, w: f64) -> f64 {
    if p <= 0.0 {
        0.0
    } else if q <= 0.0 {
        1.0
    } else if w <= 0.0 {
        // the smaller power is computed, so nothing overflows
        let x = p * w.exp2();
        x / (x + q)
    } else {
        p / (p + q * (-w).exp2())
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct EmOptions {
    /// Largest change of a parameter in the last step.
    pub tol: f64,
    pub max_iter: usize,
    /// Start values; needed if something is held fixed.
    pub start: Option<Model>,
    pub fix_p: bool,
    /// Fields whose u stays as in `start`; empty for none.
    pub fix_u: Vec<bool>,
    /// Whether `EmResult::path` is kept; it grows by a number at each step.
    pub keep_path: bool,
}

impl Default for EmOptions {
    fn default() -> Self {
        EmOptions { tol: 1e-8, max_iter: 10_000, start: None, fix_p: false, fix_u: Vec::new(), keep_path: true }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Warning {
    /// Other models have the same likelihood; so many fields show two levels or more.
    NotIdentifiable(usize),
    /// One class explains the counts as well as two.
    DegenerateClass,
    LabelSwitching(usize),
    UnobservedField(usize),
}

#[derive(Debug, Clone, PartialEq)]
pub struct EmResult {
    pub model: Model,
    /// Natural logarithm of the likelihood of `model`.
    pub log_likelihood: f64,
    /// The likelihood at the start and after each step; empty if it wasn't wanted.
    pub path: Vec<f64>,
    pub iterations: usize,
    pub converged: bool,
    /// Largest change of a parameter in the last step.
    pub change: f64,
    pub warnings: Vec<Warning>,
}

/// Patterns with positive count: levels per field (None missing) and count.
type Rows = Vec<(Vec<Option<u8>>, f64)>;

/// Log likelihood; the posterior and its complement of each row go to `post`.
fn e_step(model: &Model, rows: &Rows, post: &mut Vec<(f64, f64)>, levels: &[usize], cancel: Cancel) -> Result<f64, Error> {
    let logs: Vec<Vec<(f64, f64)>> = model.fields.iter().map(|f| f.m.iter().zip(&f.u).map(|(m, u)| (m.ln(), u.ln())).collect()).collect();
    let (lp, lq) = (model.p.ln(), (-model.p).ln_1p());
    let mut sum = Sum::default();
    post.clear();
    for (k, (v, c)) in rows.iter().enumerate() {
        tick(k, cancel)?;
        let (mut a, mut b) = (lp, lq);
        for (f, l) in logs.iter().zip(v) {
            if let Some(l) = l {
                a += f[*l as usize].0;
                b += f[*l as usize].1;
            }
        }
        let top = a.max(b);
        if top == f64::NEG_INFINITY {
            return Err(Error::ImpossiblePattern(PatternCounts::encode(levels, v)?));
        }
        let (ea, eb) = ((a - top).exp(), (b - top).exp());
        sum.add(c * (top + (a.min(b) - top).exp().ln_1p()));
        post.push((ea / (ea + eb), eb / (ea + eb)));
    }
    Ok(sum.get())
}

/// Is there a direction in which no probability of a pattern seen changes?
/// Tried are p and, for each field, m and u along m - u (SPEC.md section 4).
fn flat(model: &Model, rows: &Rows, fix_p: bool, fixed: &dyn Fn(usize) -> bool, cancel: Cancel) -> Result<bool, Error> {
    let gap: Vec<Vec<f64>> = model.fields.iter().map(|f| f.m.iter().zip(&f.u).map(|(m, u)| m - u).collect()).collect();
    let live: Vec<usize> = (0..gap.len()).filter(|k| gap[*k].iter().any(|x| *x != 0.0)).collect();
    // columns: p, m of the live fields, u of the live fields that are free
    let free: Vec<usize> = live.iter().copied().filter(|k| !fixed(*k)).collect();
    let n = !fix_p as usize + live.len() + free.len();
    let mut g = vec![vec![0.0; n]; n];
    let mut x: Vec<f64> = Vec::new();
    // e^230 is near 1e100: squares stay in the f64 range
    let quotient = |a: f64, b: f64| (a - b).min(230.0).exp();
    for (r, (v, c)) in rows.iter().enumerate() {
        if r % 1024 == 0 && cancel() {
            return Err(Error::Cancelled);
        }
        // ln of the product of m or u without field `out`
        let product = |out: usize, of_m: bool| -> f64 {
            let factor = |(k, l): (usize, &Option<u8>)| {
                let f = &model.fields[k];
                l.filter(|_| k != out).map(|l| (if of_m { &f.m } else { &f.u })[l as usize].ln())
            };
            v.iter().enumerate().filter_map(factor).sum()
        };
        let (lp, lq) = (model.p.ln(), (-model.p).ln_1p());
        let (a, b) = (product(usize::MAX, true), product(usize::MAX, false));
        let top = (lp + a).max(lq + b);
        let f = top + ((lp + a).min(lq + b) - top).exp().ln_1p();
        x.clear();
        if !fix_p {
            x.push(quotient(a, f) - quotient(b, f));
        }
        x.extend(live.iter().map(|k| v[*k].map_or(0.0, |l| quotient(lp + product(*k, true), f) * gap[*k][l as usize])));
        x.extend(free.iter().map(|k| v[*k].map_or(0.0, |l| quotient(lq + product(*k, false), f) * gap[*k][l as usize])));
        for (i, row) in g.iter_mut().enumerate() {
            row.iter_mut().zip(&x).for_each(|(o, y)| *o += c * x[i] * y);
        }
    }
    let size: Vec<f64> = (0..n).map(|i| g[i][i].sqrt()).collect();
    if size.iter().any(|s| !(*s > 0.0)) {
        return Ok(true);
    }
    // Cholesky's method on (matrix of cosines) - FLAT: works if all eigenvalues pass FLAT
    for i in 0..n {
        for j in 0..=i {
            let s: f64 = (0..j).map(|k| g[i][k] * g[j][k]).sum();
            if i == j {
                let d = 1.0 - FLAT - s;
                if !(d > 0.0) {
                    return Ok(true);
                }
                g[i][i] = d.sqrt();
            } else {
                g[i][j] = (g[i][j] / size[i] / size[j] - s) / g[j][j];
            }
        }
    }
    Ok(false)
}

/// Least eigenvalue of the matrix of cosines that counts as not flat.
const FLAT: f64 = 1e-4;

/// Maximum likelihood by the EM algorithm.
pub fn em(counts: &PatternCounts, opt: &EmOptions, cancel: Cancel) -> Result<EmResult, Error> {
    let levels = counts.levels();
    if !(opt.tol >= 0.0) {
        return Err(Error::Range("tolerance"));
    }
    let any_u = opt.fix_u.iter().any(|x| *x);
    if (opt.fix_p || any_u) && opt.start.is_none() {
        return Err(Error::Shape("fixed parameters need start values"));
    }
    if !opt.fix_u.is_empty() && opt.fix_u.len() != levels.len() {
        return Err(Error::Shape("fix_u needs one entry per field"));
    }
    let fixed = |k: usize| opt.fix_u.get(k).copied().unwrap_or(false);
    let mut model = match &opt.start {
        Some(m) => m.clone(),
        None => Model::start(levels)?,
    };
    model.check()?;
    if model.levels() != levels {
        return Err(Error::Shape("start values and counts have different levels"));
    }
    // `check` allows sums that are 1 only to 1e-9, as in a rounded model
    for (k, f) in model.fields.iter_mut().enumerate() {
        for v in std::iter::once(&mut f.m).chain((!fixed(k)).then_some(&mut f.u)) {
            let s: f64 = v.iter().sum();
            v.iter_mut().for_each(|x| *x /= s);
        }
    }
    let mut rows: Rows = Vec::new();
    for (code, c) in counts.items() {
        if *c > 0.0 {
            rows.push((PatternCounts::decode(levels, *code)?, *c));
        }
    }
    let pairs: f64 = rows.iter().map(|r| r.1).sum();
    if pairs <= 0.0 {
        return Err(Error::Shape("no pairs"));
    }
    // a power of two brings the sum near 1, so that no product leaves the f64 range
    let unit = 2f64.powi((-pairs.log2().floor()).clamp(-1000.0, 1000.0) as i32);
    rows.iter_mut().for_each(|r| r.1 *= unit);
    if rows.iter().any(|r| r.1 == 0.0) {
        return Err(Error::Range("counts too far apart"));
    }
    let total: f64 = rows.iter().map(|r| r.1).sum();

    // levels that occur, per field
    let mut seen: Vec<Vec<bool>> = levels.iter().map(|n| vec![false; *n]).collect();
    for (v, _) in &rows {
        for (s, l) in seen.iter_mut().zip(v) {
            if let Some(l) = l {
                s[*l as usize] = true;
            }
        }
    }
    let mut warnings = Vec::new();
    let informative = seen.iter().filter(|s| s.iter().filter(|x| **x).count() >= 2).count();
    let all_u = (0..levels.len()).all(fixed);
    // SPEC.md 9.3; the other cases are left to `flat`
    let few = !opt.fix_p && !all_u && informative < 3;
    for (k, s) in seen.iter().enumerate() {
        if !s.contains(&true) {
            warnings.push(Warning::UnobservedField(k));
            let f = &mut model.fields[k];
            if !fixed(k) {
                f.u = vec![1.0 / levels[k] as f64; levels[k]];
            }
            f.m = f.u.clone();
        }
    }

    let mut post = Vec::new();
    let mut ll = e_step(&model, &rows, &mut post, levels, cancel)?;
    // (the likelihood does not fall, so it is farthest from 0 here)
    let first = ll;
    let mut path = if opt.keep_path { vec![ll] } else { Vec::new() };
    let (mut iterations, mut converged, mut change) = (0, false, f64::INFINITY);
    while iterations < opt.max_iter && !converged {
        if cancel() {
            return Err(Error::Cancelled);
        }
        change = 0.0;
        let mut set = |old: &mut f64, new: f64| {
            change = change.max((*old - new).abs());
            *old = new;
        };
        if !opt.fix_p {
            let mut s = Sum::default();
            rows.iter().zip(&post).for_each(|((_, c), x)| s.add(c * x.0));
            set(&mut model.p, (s.get() / total).clamp(0.0, 1.0));
        }
        for (k, f) in model.fields.iter_mut().enumerate() {
            let mut acc = vec![(Sum::default(), Sum::default()); f.m.len()];
            for ((v, c), x) in rows.iter().zip(&post) {
                if let Some(l) = v[k] {
                    acc[l as usize].0.add(c * x.0);
                    acc[l as usize].1.add(c * x.1);
                }
            }
            // a class without mass keeps its parameters
            let sm: f64 = acc.iter().map(|a| a.0.get()).sum();
            if sm > 0.0 {
                f.m.iter_mut().zip(&acc).for_each(|(o, a)| set(o, a.0.get() / sm));
            }
            let su: f64 = acc.iter().map(|a| a.1.get()).sum();
            if su > 0.0 && !fixed(k) {
                f.u.iter_mut().zip(&acc).for_each(|(o, a)| set(o, a.1.get() / su));
            }
        }
        let next = e_step(&model, &rows, &mut post, levels, cancel)?;
        // negated so that a NaN is caught
        if !(next >= ll - 1e-11 * (ll.abs() + total)) {
            return Err(Error::Numerical("the likelihood fell"));
        }
        ll = next;
        if opt.keep_path {
            path.try_reserve(1).map_err(|_| Error::Memory)?;
            path.push(ll);
        }
        iterations += 1;
        converged = change <= opt.tol;
    }

    let one = model.p >= 1.0 || {
        // one class: if p is free, p = 1 and the shares of the levels as m; else m = u
        let (mut best, mut more) = (Sum::default(), !opt.fix_p as usize);
        for (k, s) in seen.iter().enumerate() {
            let mut n = vec![Sum::default(); s.len()];
            rows.iter().for_each(|(v, c)| v[k].into_iter().for_each(|l| n[l as usize].add(*c)));
            let all: f64 = n.iter().map(|x| x.get()).sum();
            for (x, u) in n.iter().map(|x| x.get()).zip(&model.fields[k].u).filter(|x| x.0 > 0.0) {
                let q = if opt.fix_p && fixed(k) { *u } else { x / all };
                best.add(x * q.ln());
            }
            if opt.fix_p || !fixed(k) {
                more += s.iter().filter(|x| **x).count().saturating_sub(1);
            }
        }
        let gain = (ll - best.get()) / unit;
        // a single field with free p says nothing about classes
        (informative >= 2 || opt.fix_p) && gain <= (more as f64 / 2.0 * pairs.ln()).max(1e-12 * (ll.abs() + total) / unit)
    };
    if few || (!one && flat(&model, &rows, opt.fix_p, &fixed, cancel)?) {
        warnings.insert(0, Warning::NotIdentifiable(informative));
    }
    if one {
        warnings.push(Warning::DegenerateClass);
    }
    for (k, (f, s)) in model.fields.iter().zip(&seen).enumerate() {
        if let Some(l) = s.iter().rposition(|x| *x) {
            if f.m[l] <= f.u[l] {
                warnings.push(Warning::LabelSwitching(k));
            }
        }
    }
    path.iter_mut().for_each(|x| *x /= unit);
    if [first, ll].iter().any(|x| !(x / unit).is_finite()) {
        return Err(Error::Range("the likelihood passes the f64 range"));
    }
    Ok(EmResult { model, log_likelihood: ll / unit, path, iterations, converged, change, warnings })
}
