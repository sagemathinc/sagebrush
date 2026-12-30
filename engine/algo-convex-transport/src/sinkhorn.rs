//! Entropic transport (SPEC.md, section 4).

use crate::grid::check_weights;
use crate::{all_finite, cells, dist_pow, exponent, fin, points, sum, Cancel, Error, Sum};

/// How to run the entropic solvers.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SinkhornOptions {
    /// The strength e > 0 of the entropy.
    pub epsilon: f64,
    /// Stop when the l1 marginal error is <= tol times the mass (unbalanced: see SPEC.md).
    pub tol: f64,
    pub max_iter: usize,
    /// Go down to `epsilon` in steps.
    pub scaling: bool,
}

impl SinkhornOptions {
    /// tol = 1e-9, max_iter = 10000, with scaling.
    pub fn new(epsilon: f64) -> Self {
        SinkhornOptions { epsilon, tol: 1e-9, max_iter: 10_000, scaling: true }
    }
    pub(crate) fn check(&self, top: f64) -> Result<(), Error> {
        let e = self.epsilon;
        if !(e.is_finite() && e >= f64::MIN_POSITIVE && e >= 1e-290 * top) {
            return Err(Error::BadParameter("epsilon"));
        }
        if !(self.tol.is_finite() && self.tol >= 0.0) {
            return Err(Error::BadParameter("tol"));
        }
        if self.max_iter == 0 {
            return Err(Error::BadParameter("max_iter"));
        }
        Ok(())
    }
    /// The values of e, largest first.
    pub(crate) fn stages(&self, range: f64) -> Vec<f64> {
        let mut out = Vec::new();
        let mut e = range;
        // (the ratio is at most 1e291, so there are fewer than 500 stages)
        while self.scaling && e > 2.0 * self.epsilon {
            out.push(e);
            e /= 4.0;
        }
        out.push(self.epsilon);
        out
    }
}

/// [`sinkhorn`]
#[derive(Debug, Clone)]
pub struct EntropicPlan {
    /// Potentials: P_ij = exp((f_i + g_j - C_ij)/e); minus infinity where the weight is 0.
    pub f: Vec<f64>,
    pub g: Vec<f64>,
    /// l1 error of the marginals of that P.
    pub marginal_error: f64,
    pub iterations: usize,
    pub converged: bool,
    /// P rounded to a plan with the right marginals, n x m ([`sinkhorn_points`]: none).
    pub plan: Option<Vec<f64>>,
    /// <plan, C>, an upper bound for the unregularised optimum
    pub cost: f64,
    /// <plan, C> + e sum plan (ln plan - 1), an upper bound for the regularised optimum
    pub objective: f64,
    /// A lower bound for the regularised optimum.
    pub dual_objective: f64,
    /// A lower bound for the unregularised optimum.
    pub lower_bound: f64,
}

/// [`sinkhorn_divergence`]
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SinkhornDivergence {
    /// L(a,b) - (L(a,a) + L(b,b))/2
    pub value: f64,
    pub ab: f64,
    pub aa: f64,
    pub bb: f64,
    pub converged: bool,
}

/// [`sinkhorn_unbalanced`]
#[derive(Debug, Clone)]
pub struct UnbalancedPlan {
    pub plan: Vec<f64>,
    pub f: Vec<f64>,
    pub g: Vec<f64>,
    /// <P, C>
    pub transport_cost: f64,
    /// All terms, at P.
    pub objective: f64,
    /// A lower bound for the minimum.
    pub dual_objective: f64,
    /// sum P
    pub mass: f64,
    pub iterations: usize,
    pub converged: bool,
}

/// Where the costs come from.
#[derive(Clone, Copy)]
pub(crate) enum Source<'a> {
    Matrix(&'a [f64], usize),
    Points { x: &'a [f64], y: &'a [f64], d: usize, p: f64 },
}

impl Source<'_> {
    pub(crate) fn row(&self, i: usize, cols: &[usize], out: &mut [f64]) {
        match *self {
            Source::Matrix(c, m) => {
                let c = &c[i * m..(i + 1) * m];
                if cols.len() == m {
                    out.copy_from_slice(c);
                } else {
                    out.iter_mut().zip(cols).for_each(|(o, &j)| *o = c[j]);
                }
            }
            Source::Points { x, y, d, p } => {
                let x = &x[i * d..(i + 1) * d];
                out.iter_mut().zip(cols).for_each(|(o, &j)| *o = dist_pow(x, &y[j * d..(j + 1) * d], p));
            }
        }
    }
}

/// ln sum exp of t, and minus infinity for no terms.
pub(crate) fn lse(t: &[f64]) -> f64 {
    let top = t.iter().fold(f64::NEG_INFINITY, |a: f64, &b| if b > a { b } else { a });
    if top == f64::NEG_INFINITY {
        return top;
    }
    let mut s = [0.0; 8];
    let c = t.chunks_exact(8);
    let rest: f64 = c.remainder().iter().map(|x| (x - top).exp()).sum();
    for c in c {
        for k in 0..8 {
            s[k] += (c[k] - top).exp();
        }
    }
    top + (s.iter().sum::<f64>() + rest).ln()
}

/// ln sum exp for every column, fed row by row.
pub(crate) struct ColumnLse {
    top: Vec<f64>,
    s: Vec<f64>,
}

impl ColumnLse {
    pub(crate) fn new(m: usize) -> Self {
        ColumnLse { top: vec![f64::NEG_INFINITY; m], s: vec![0.0; m] }
    }
    /// One term for every column.
    pub(crate) fn add(&mut self, t: &[f64]) {
        for ((top, s), &t) in self.top.iter_mut().zip(self.s.iter_mut()).zip(t) {
            let d = t - *top;
            let e = (-d.abs()).exp();
            *s = if d > 0.0 { *s * e + 1.0 } else { *s + e };
            *top = if d > 0.0 { t } else { *top };
        }
    }
    pub(crate) fn get(&self) -> Vec<f64> {
        self.top.iter().zip(&self.s).map(|(t, s)| t + s.ln()).collect()
    }
}

/// The problem without its empty lines.
struct Problem<'a> {
    src: Source<'a>,
    rows: Vec<usize>,
    cols: Vec<usize>,
    a: Vec<f64>,
    b: Vec<f64>,
    la: Vec<f64>,
    lb: Vec<f64>,
    mass: f64,
    range: f64,
}

/// b, whose sum is sb, gets the sum sa.
fn rescale(b: &mut [f64], sa: f64, sb: f64) {
    if sa != sb {
        let r = (sa - sb) / sb;
        b.iter_mut().for_each(|w| *w += *w * r);
    }
}

fn problem<'a>(
    a: &[f64],
    b: &[f64],
    src: Source<'a>,
    opts: &SinkhornOptions,
    balance: bool,
    cancel: Cancel,
) -> Result<Problem<'a>, Error> {
    check_weights(a)?;
    check_weights(b)?;
    let pick = |w: &[f64]| (0..w.len()).filter(|&i| w[i] > 0.0).collect::<Vec<_>>();
    let (rows, cols) = (pick(a), pick(b));
    let a: Vec<f64> = rows.iter().map(|&i| a[i]).collect();
    let mut b: Vec<f64> = cols.iter().map(|&j| b[j]).collect();
    let (sa, sb) = (fin(sum(a.iter().copied()))?, fin(sum(b.iter().copied()))?);
    if balance {
        if (sa - sb).abs() > 1e-9 * sa.max(sb) {
            return Err(Error::Unbalanced);
        }
        rescale(&mut b, sa, sb);
    }
    let mut buf = vec![0.0; cols.len()];
    let (mut low, mut high) = (f64::INFINITY, f64::NEG_INFINITY);
    for (k, &i) in rows.iter().enumerate() {
        cancel.row(k, cols.len())?;
        src.row(i, &cols, &mut buf);
        for &c in &buf {
            fin(c)?;
            low = low.min(c);
            high = high.max(c);
        }
    }
    let range = fin(high - low)?;
    opts.check(low.abs().max(high.abs()))?;
    let log = |w: &[f64]| w.iter().map(|x| x.ln()).collect::<Vec<f64>>();
    Ok(Problem { src, la: log(&a), lb: log(&b), rows, cols, a, b, mass: sa, range })
}

fn dot(a: &[f64], b: &[f64]) -> f64 {
    let mut s = [0.0; 8];
    let (x, y) = (a.chunks_exact(8), b.chunks_exact(8));
    let rest: f64 = x.remainder().iter().zip(y.remainder()).map(|(a, b)| a * b).sum();
    for (x, y) in x.zip(y) {
        for k in 0..8 {
            s[k] += x[k] * y[k];
        }
    }
    s.iter().sum::<f64>() + rest
}

/// The relative marginal error to accept: not less than what adding up n + m sums in f64 leaves.
fn floor(tol: f64) -> f64 {
    tol.max(4.0 * f64::EPSILON)
}

struct Potentials {
    f: Vec<f64>,
    g: Vec<f64>,
    iterations: usize,
}

impl Problem<'_> {
    /// The marginal error to accept.
    fn goal(&self, tol: f64) -> f64 {
        floor(tol) * self.mass
    }

    /// f = e ln a - e ln K exp(g/e)
    fn rows_step(&self, g: &[f64], e: f64, cancel: Cancel) -> Result<Vec<f64>, Error> {
        let mut c = vec![0.0; self.cols.len()];
        let mut f = Vec::with_capacity(self.rows.len());
        for (k, &i) in self.rows.iter().enumerate() {
            cancel.row(k, self.cols.len())?;
            self.src.row(i, &self.cols, &mut c);
            c.iter_mut().zip(g).for_each(|(c, g)| *c = (g - *c) / e);
            f.push(e * (self.la[k] - lse(&c)));
        }
        Ok(f)
    }

    fn cols_step(&self, f: &[f64], e: f64, cancel: Cancel) -> Result<Vec<f64>, Error> {
        let mut c = vec![0.0; self.cols.len()];
        let mut s = ColumnLse::new(self.cols.len());
        for (k, &i) in self.rows.iter().enumerate() {
            cancel.row(k, self.cols.len())?;
            self.src.row(i, &self.cols, &mut c);
            c.iter_mut().for_each(|c| *c = (f[k] - *c) / e);
            s.add(&c);
        }
        Ok(s.get().iter().zip(&self.lb).map(|(s, l)| e * (l - s)).collect())
    }

    /// Multiplicative iterations on exp((f + g - C)/e); moves g.  Returns the iterations and whether it got anywhere.
    fn kernel(&self, f: &[f64], g: &mut [f64], e: f64, goal: f64, most: usize, cancel: Cancel) -> Result<(usize, bool), Error> {
        let (n, m) = (self.rows.len(), self.cols.len());
        let mut k = vec![0.0; n * m];
        for ((row, &i), &fi) in k.chunks_exact_mut(m).zip(&self.rows).zip(f) {
            cancel.check()?;
            self.src.row(i, &self.cols, row);
            for (c, g) in row.iter_mut().zip(g.iter()) {
                let t = (fi - *c + g) / e;
                // (far below anything that counts here, and denormals are slow)
                *c = if t < -460.0 { 0.0 } else { t.exp() };
            }
        }
        const FAR: f64 = 1e43;
        let mut v = vec![1.0; m];
        let mut done = 0;
        while done < most {
            cancel.check()?;
            let mut s = vec![0.0; m];
            let mut far = false;
            for (i, (row, a)) in k.chunks_exact(m).zip(&self.a).enumerate() {
                cancel.row(i, m)?;
                let u = a / dot(row, &v);
                if !(u.is_finite() && u > 0.0) {
                    return Ok((done, false));
                }
                far |= !(1.0 / FAR..FAR).contains(&u);
                s.iter_mut().zip(row).for_each(|(s, k)| *s += k * u);
            }
            let err: f64 = s.iter().zip(&v).zip(&self.b).map(|((s, v), b)| (s * v - b).abs()).sum();
            if err <= goal {
                break;
            }
            let next: Vec<f64> = self.b.iter().zip(&s).map(|(b, s)| b / s).collect();
            if !next.iter().all(|x| x.is_finite() && *x > 0.0) {
                break;
            }
            far |= next.iter().any(|x| !(1.0 / FAR..FAR).contains(x));
            v = next;
            done += 1;
            if far {
                break;
            }
        }
        g.iter_mut().zip(&v).for_each(|(g, v)| *g += e * v.ln());
        Ok((done, done > 0))
    }

    fn solve(&self, opts: &SinkhornOptions, cancel: Cancel) -> Result<Potentials, Error> {
        let stages = opts.stages(self.range);
        let mut g = vec![0.0; self.cols.len()];
        let mut iterations = 0;
        // (the kernel drops entries below 1e-200: with a tiny mass those are entries that count, so logarithms only)
        let matrix = matches!(self.src, Source::Matrix(..)) && self.mass >= 1e-100;
        'stages: for (q, &e) in stages.iter().enumerate() {
            let last = q + 1 == stages.len();
            let goal = self.goal(if last { opts.tol } else { opts.tol.max(1e-2) });
            // (rounds in logarithms to do before the kernel is tried again)
            let (mut wait, mut pause) = (0usize, 1usize);
            loop {
                if !last && iterations + 1 >= opts.max_iter {
                    // the last round belongs to the e that was asked for
                    continue 'stages;
                }
                let f = self.rows_step(&g, e, cancel)?;
                let next = self.cols_step(&f, e, cancel)?;
                iterations += 1;
                let err: f64 =
                    g.iter().zip(&next).zip(&self.b).map(|((g, h), b)| b * ((g - h) / e).exp_m1().abs()).sum();
                if err <= goal {
                    if last {
                        return Ok(Potentials { f, g, iterations });
                    }
                    break;
                }
                if iterations >= opts.max_iter {
                    return Ok(Potentials { f, g, iterations });
                }
                g = next;
                // (one round is kept for the test in logarithms)
                let most = opts.max_iter - iterations - 1;
                if matrix && wait == 0 && most > 0 {
                    let (n, good) = self.kernel(&f, &mut g, e, 0.9 * goal, most, cancel)?;
                    iterations += n;
                    if !good {
                        wait = pause;
                        pause = pause.saturating_mul(2);
                    }
                } else {
                    wait = wait.saturating_sub(1);
                }
            }
        }
        // (not reached: the last stage returns)
        Err(Error::BadParameter("epsilon"))
    }

    /// For a = b and a symmetric matrix, f = g: f <- (f + step(f))/2 (Feydy et al., formula 25).
    fn solve_symmetric(&self, opts: &SinkhornOptions, cancel: Cancel) -> Result<Potentials, Error> {
        let stages = opts.stages(self.range);
        let mut f = vec![0.0; self.rows.len()];
        let mut iterations = 0;
        'stages: for (q, &e) in stages.iter().enumerate() {
            let last = q + 1 == stages.len();
            let goal = self.goal(if last { opts.tol } else { opts.tol.max(1e-2) });
            loop {
                if !last && iterations + 1 >= opts.max_iter {
                    continue 'stages;
                }
                let t = self.rows_step(&f, e, cancel)?;
                iterations += 1;
                // the row sums of exp((f + f - C)/e) are a exp((f - t)/e), the column sums the same
                let err: f64 =
                    f.iter().zip(&t).zip(&self.a).map(|((f, t), a)| 2.0 * a * ((f - t) / e).exp_m1().abs()).sum();
                let done = err <= goal;
                if last && (done || iterations >= opts.max_iter) {
                    return Ok(Potentials { g: f.clone(), f, iterations });
                }
                if done {
                    break;
                }
                f.iter_mut().zip(&t).for_each(|(f, t)| *f = 0.5 * *f + 0.5 * t);
            }
        }
        // (not reached: the last stage returns)
        Err(Error::BadParameter("epsilon"))
    }

    /// Rounding, values and bounds; the kernel is computed anew in every pass, so nothing of size nm is stored.
    fn finish(
        &self,
        s: Potentials,
        opts: &SinkhornOptions,
        keep: bool,
        full: (usize, usize),
        cancel: Cancel,
    ) -> Result<EntropicPlan, Error> {
        let (e, tol) = (opts.epsilon, opts.tol);
        let (n, m) = (self.rows.len(), self.cols.len());
        let (f, g) = (&s.f, &s.g);
        let mut c = vec![0.0; m];
        let each = |i: usize, c: &mut [f64]| -> Result<(), Error> {
            cancel.row(i, m)?;
            self.src.row(self.rows[i], &self.cols, c);
            Ok(())
        };
        let at = |i: usize, j: usize, c: f64| ((f[i] - c + g[j]) / e).exp();
        // x: factors of the rows, then y: factors of the columns
        let mut x = Vec::with_capacity(n);
        let mut raw = vec![0.0; m];
        let mut scaled = vec![0.0; m];
        let (mut total, mut marginal_error) = (Sum::default(), 0.0);
        let mut low = Vec::with_capacity(n);
        for i in 0..n {
            each(i, &mut c)?;
            low.push(c.iter().zip(g).fold(f64::INFINITY, |t: f64, (c, g)| t.min(c - g)));
            c.iter_mut().enumerate().for_each(|(j, c)| *c = at(i, j, *c));
            let r: f64 = c.iter().sum();
            total.add(r);
            marginal_error += (r - self.a[i]).abs();
            let t = if r > self.a[i] { self.a[i] / r } else { 1.0 };
            x.push(t);
            for j in 0..m {
                raw[j] += c[j];
                scaled[j] += t * c[j];
            }
        }
        marginal_error += raw.iter().zip(&self.b).map(|(r, b)| (r - b).abs()).sum::<f64>();
        let y: Vec<f64> = scaled.iter().zip(&self.b).map(|(r, b)| if r > b { b / r } else { 1.0 }).collect();
        let mut ea = Vec::with_capacity(n);
        let mut eb = vec![0.0; m];
        let mut lift = vec![f64::INFINITY; m];
        for i in 0..n {
            each(i, &mut c)?;
            let mut r = 0.0;
            for j in 0..m {
                lift[j] = lift[j].min(c[j] - low[i]);
                let p = x[i] * at(i, j, c[j]) * y[j];
                r += p;
                eb[j] += p;
            }
            ea.push((self.a[i] - r).max(0.0));
        }
        eb.iter_mut().zip(&self.b).for_each(|(r, b)| *r = (b - *r).max(0.0));
        let rest = 0.5 * (ea.iter().sum::<f64>() + eb.iter().sum::<f64>());
        let mut plan = keep.then(|| vec![0.0; full.0 * full.1]);
        let (mut cost, mut ent) = (Sum::default(), Sum::default());
        for i in 0..n {
            each(i, &mut c)?;
            let (mut t, mut h) = (0.0, 0.0);
            for j in 0..m {
                let mut p = x[i] * at(i, j, c[j]) * y[j];
                if rest > 0.0 {
                    p += ea[i] / rest * eb[j];
                }
                if p > 0.0 {
                    t += p * c[j];
                    h += p * (p.ln() - 1.0);
                }
                if let Some(plan) = plan.as_mut() {
                    plan[self.rows[i] * full.1 + self.cols[j]] = p;
                }
            }
            cost.add(t);
            ent.add(h);
        }
        let pay = |f: &[f64], g: &[f64]| sum(f.iter().zip(&self.a).chain(g.iter().zip(&self.b)).map(|(f, a)| f * a));
        let spread = |f: &[f64], at: &[usize], n: usize| {
            let mut o = vec![f64::NEG_INFINITY; n];
            at.iter().zip(f).for_each(|(&i, &f)| o[i] = f);
            o
        };
        let cost = fin(cost.get())?;
        Ok(EntropicPlan {
            objective: fin(cost + e * ent.get())?,
            dual_objective: fin(pay(f, g) - e * total.get())?,
            lower_bound: fin(pay(&low, &lift))?,
            f: spread(f, &self.rows, full.0),
            g: spread(g, &self.cols, full.1),
            iterations: s.iterations,
            // (for tiny e the rounding of f + g - C alone can spoil the marginals: what counts is what was measured)
            converged: marginal_error <= self.goal(tol),
            marginal_error: fin(marginal_error)?,
            plan,
            cost,
        })
    }
}

fn run(a: &[f64], b: &[f64], src: Source, opts: &SinkhornOptions, cancel: Cancel) -> Result<EntropicPlan, Error> {
    let p = problem(a, b, src, opts, true, cancel)?;
    let s = p.solve(opts, cancel)?;
    p.finish(s, opts, matches!(src, Source::Matrix(..)), (a.len(), b.len()), cancel)
}

/// (dual objective, converged) of a with itself, for a symmetric cost.
fn alone(a: &[f64], src: Source, opts: &SinkhornOptions, cancel: Cancel) -> Result<(f64, bool), Error> {
    let p = problem(a, a, src, opts, true, cancel)?;
    let s = p.solve_symmetric(opts, cancel)?;
    let r = p.finish(s, opts, false, (a.len(), a.len()), cancel)?;
    Ok((r.dual_objective, r.converged))
}

fn matrix<'a>(n: usize, m: usize, c: &'a [f64]) -> Result<Source<'a>, Error> {
    if cells(n, m)? != c.len() {
        return Err(Error::Shape);
    }
    all_finite(c)?;
    Ok(Source::Matrix(c, m))
}

fn cloud<'a>(x: &'a [f64], n: usize, y: &'a [f64], m: usize, d: usize, p: f64) -> Result<Source<'a>, Error> {
    exponent(p)?;
    if points(x, d)? != n || points(y, d)? != m {
        return Err(Error::Shape);
    }
    Ok(Source::Points { x, y, d, p })
}

/// min <P, C> + e sum P (ln P - 1) over the plans from a to b; `c` is n x m, row by row.
pub fn sinkhorn(a: &[f64], b: &[f64], c: &[f64], opts: &SinkhornOptions, cancel: Cancel) -> Result<EntropicPlan, Error> {
    run(a, b, matrix(a.len(), b.len(), c)?, opts, cancel)
}

/// [`sinkhorn`] with the costs |x_i - y_j|^p, never stored; no plan is returned.
#[allow(clippy::too_many_arguments)]
pub fn sinkhorn_points(
    x: &[f64],
    y: &[f64],
    d: usize,
    p: f64,
    a: &[f64],
    b: &[f64],
    opts: &SinkhornOptions,
    cancel: Cancel,
) -> Result<EntropicPlan, Error> {
    run(a, b, cloud(x, a.len(), y, b.len(), d, p)?, opts, cancel)
}

fn debias(ab: (f64, bool), aa: (f64, bool), bb: (f64, bool)) -> Result<SinkhornDivergence, Error> {
    Ok(SinkhornDivergence {
        value: fin((ab.0 - aa.0) / 2.0 + (ab.0 - bb.0) / 2.0)?,
        ab: ab.0,
        aa: aa.0,
        bb: bb.0,
        converged: ab.1 && aa.1 && bb.1,
    })
}

/// b with the total mass of a, as [`problem`] takes it: the three terms of the divergence are about equal masses.
fn like(a: &[f64], b: &[f64]) -> Result<Vec<f64>, Error> {
    check_weights(a)?;
    check_weights(b)?;
    let (sa, sb) = (fin(sum(a.iter().copied()))?, fin(sum(b.iter().copied()))?);
    if (sa - sb).abs() > 1e-9 * sa.max(sb) {
        return Err(Error::Unbalanced);
    }
    let mut b = b.to_vec();
    rescale(&mut b, sa, sb);
    Ok(b)
}

/// S = L(a,b) - (L(a,a) + L(b,b))/2 from three cost matrices; `c_aa` and `c_bb` must be symmetric.
pub fn sinkhorn_divergence(
    a: &[f64],
    b: &[f64],
    c_ab: &[f64],
    c_aa: &[f64],
    c_bb: &[f64],
    opts: &SinkhornOptions,
    cancel: Cancel,
) -> Result<SinkhornDivergence, Error> {
    let own = |a: &[f64], c: &[f64]| {
        let n = a.len();
        let src = matrix(n, n, c)?;
        for i in 0..n {
            cancel.row(i, n)?;
            if (0..i).any(|j| c[i * n + j] != c[j * n + i]) {
                return Err(Error::BadParameter("c_aa or c_bb"));
            }
        }
        alone(a, src, opts, cancel)
    };
    let b = &like(a, b)?[..];
    let (aa, bb) = (own(a, c_aa)?, own(b, c_bb)?);
    if a == b && c_ab == c_aa && c_aa == c_bb {
        return debias(aa, aa, bb);
    }
    let ab = sinkhorn(a, b, c_ab, opts, cancel)?;
    debias((ab.dual_objective, ab.converged), aa, bb)
}

/// [`sinkhorn_divergence`] with the costs |x - y|^p, never stored.
#[allow(clippy::too_many_arguments)]
pub fn sinkhorn_divergence_points(
    x: &[f64],
    y: &[f64],
    d: usize,
    p: f64,
    a: &[f64],
    b: &[f64],
    opts: &SinkhornOptions,
    cancel: Cancel,
) -> Result<SinkhornDivergence, Error> {
    let own = |x: &[f64], a: &[f64]| alone(a, cloud(x, a.len(), x, a.len(), d, p)?, opts, cancel);
    let b = &like(a, b)?[..];
    let aa = own(x, a)?;
    if a == b && x == y {
        return debias(aa, aa, aa);
    }
    let bb = own(y, b)?;
    let ab = sinkhorn_points(x, y, d, p, a, b, opts, cancel)?;
    debias((ab.dual_objective, ab.converged), aa, bb)
}

/// (1 + d) ln(1 + d) - d for small |d|: the sum of (-d)^k / (k (k - 1)) over k >= 2
fn near_kl(d: f64) -> f64 {
    (2..=18).rev().fold(0.0, |s, k| 1.0 / (k * (k - 1)) as f64 - d * s) * d * d
}

/// sum p ln(p/q) - p + q
fn kl(p: &[f64], q: &[f64]) -> f64 {
    // (the quotient may leave the range of f64 where its logarithm does not)
    let log = |p: f64, q: f64| if (p / q).is_normal() { (p / q).ln() } else { p.ln() - q.ln() };
    sum(p.iter().zip(q).map(|(&p, &q)| {
        let d = (p - q) / q;
        if d.abs() < 0.1 {
            // (the three terms would cancel)
            q * near_kl(d)
        } else if p > 0.0 {
            p * log(p, q) - p + q
        } else {
            q
        }
    }))
}

/// min over P >= 0 of <P, C> + e sum P (ln P - 1) + tau1 KL(P1 | a) + tau2 KL(P^T 1 | b).
pub fn sinkhorn_unbalanced(
    a: &[f64],
    b: &[f64],
    c: &[f64],
    tau1: f64,
    tau2: f64,
    opts: &SinkhornOptions,
    cancel: Cancel,
) -> Result<UnbalancedPlan, Error> {
    let src = matrix(a.len(), b.len(), c)?;
    for (t, name) in [(tau1, "tau1"), (tau2, "tau2")] {
        if !(t.is_finite() && t > 0.0) {
            return Err(Error::BadParameter(name));
        }
    }
    let q = problem(a, b, src, opts, false, cancel)?;
    let e = opts.epsilon;
    let (k1, k2) = (1.0 / (1.0 + e / tau1), 1.0 / (1.0 + e / tau2));
    // 1 - k1 k2, without cancellation
    let gap = (1.0 - k1).max(e / (tau1 + e)) + k1 * (e / (tau2 + e));
    let shrink = |f: Vec<f64>, k: f64| f.iter().map(|f| k * f).collect::<Vec<f64>>();
    let size = |x: &[f64]| x.iter().fold(0.0, |t: f64, x| t.max(x.abs()));
    // how far rounding can move g in one round (SPEC.md, section 4, "Unbalanced")
    let counts = 4.0 * (size(&q.la) + size(&q.lb)) + 2.0 * (q.rows.len() + q.cols.len()) as f64 + 20.0;
    let whole = |x: &[f64], k: f64| if k > 0.0 { size(x) / k } else { 0.0 };
    let blur = |f: &[f64], g: &[f64]| f64::EPSILON * (4.0 * (whole(f, k1) + whole(g, k2)) + e * counts);
    let mut g = vec![0.0; q.cols.len()];
    let mut iterations = 0;
    let (f, converged) = loop {
        let f = shrink(q.rows_step(&g, e, cancel)?, k1);
        let next = shrink(q.cols_step(&f, e, cancel)?, k2);
        iterations += 1;
        let step = g.iter().zip(&next).fold(0.0, |t: f64, (x, y)| t.max((x - y).abs()));
        let off = blur(&f, &g).max(blur(&f, &next));
        g = next;
        let done = (k1 * k2 * step + off) / gap <= opts.tol * e;
        // (nothing moved: every further round would give the same numbers)
        if done || step == 0.0 || iterations >= opts.max_iter {
            break (f, done);
        }
    };
    let (n, m) = (a.len(), b.len());
    let mut plan = vec![0.0; n * m];
    let mut row = vec![Sum::default(); q.rows.len()];
    let mut col = vec![Sum::default(); q.cols.len()];
    let (mut cost, mut ent) = (Sum::default(), Sum::default());
    for (k, &i) in q.rows.iter().enumerate() {
        cancel.row(k, q.cols.len())?;
        for (l, &j) in q.cols.iter().enumerate() {
            let t = (f[k] - c[i * m + j] + g[l]) / e;
            let p = t.exp();
            plan[i * m + j] = p;
            row[k].add(p);
            col[l].add(p);
            cost.add(p * c[i * m + j]);
            if p > 0.0 {
                ent.add(p * (t - 1.0));
            }
        }
    }
    let of = |s: &[Sum]| s.iter().map(|s| s.get()).collect::<Vec<f64>>();
    let (row, col) = (of(&row), of(&col));
    let mass = fin(sum(row.iter().copied()))?;
    let transport_cost = fin(cost.get())?;
    // a (e^x - 1): the power may leave the range of f64 where the product does not
    let grown = |a: f64, x: f64| if x > 700.0 { (x + a.ln()).exp() - a } else { a * x.exp_m1() };
    let lost = |a: &[f64], f: &[f64], t: f64| -t * sum(a.iter().zip(f).map(|(&a, f)| grown(a, -f / t)));
    let spread = |f: &[f64], at: &[usize], n: usize| {
        let mut o = vec![f64::NEG_INFINITY; n];
        at.iter().zip(f).for_each(|(&i, &f)| o[i] = f);
        o
    };
    Ok(UnbalancedPlan {
        plan,
        transport_cost,
        objective: fin(transport_cost + e * ent.get() + tau1 * kl(&row, &q.a) + tau2 * kl(&col, &q.b))?,
        dual_objective: fin(lost(&q.a, &f, tau1) + lost(&q.b, &g, tau2) - e * mass)?,
        mass,
        f: spread(&f, &q.rows, n),
        g: spread(&g, &q.cols, m),
        iterations,
        converged,
    })
}
