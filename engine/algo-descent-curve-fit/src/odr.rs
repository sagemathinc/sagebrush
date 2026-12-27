//! Orthogonal distance regression: errors in x and y, explicit models y = f(x, b) and implicit ones f(x, b) = 0.
//!
//! The step eliminates the shifts d_i row by row (Boggs, Byrd and Schnabel 1987 use the same structure; the
//! closed form used here is derived in SPEC.md), so that one iteration costs O(n (p^2 + k)).

use crate::dist;
use crate::fit::ROUNDING;
use crate::linalg::{dot, norm, Matrix};
use crate::lm::{factor, within, Certificate, Factored};
use crate::model::{Evaluator, Model, Rows, Step, Steps};
use crate::{Error, Errors, Status};

#[derive(Clone, Copy, Debug)]
pub struct OdrData<'a> {
    /// n rows of k regressors.
    pub x: &'a [f64],
    pub k: usize,
    /// Standard deviations of the entries of x, in the same layout; 0 for an exact entry. All 1 when absent.
    pub sx: Option<&'a [f64]>,
    /// The responses; `None` for an implicit model.
    pub y: Option<&'a [f64]>,
    /// Standard deviations of y, positive; all 1 when absent. Not allowed for an implicit model.
    pub sy: Option<&'a [f64]>,
}

#[derive(Clone)]
pub struct OdrOptions<'a> {
    pub errors: Errors,
    pub fixed: Vec<usize>,
    pub max_iter: usize,
    pub offset_tol: f64,
    pub rank_tol: f64,
    pub stop: &'a dyn Fn() -> bool,
}

impl Default for OdrOptions<'_> {
    fn default() -> Self {
        OdrOptions { errors: Errors::Relative, fixed: vec![], max_iter: 1000, offset_tol: 1e-3, rank_tol: 1e-10, stop: &crate::never }
    }
}

#[derive(Clone, Debug)]
pub struct OdrFit {
    pub status: Status,
    pub params: Vec<f64>,
    /// The shifts d_i, in the layout of x: the fitted point of row i is x_i + d_i.
    pub delta: Vec<f64>,
    /// f(x_i + d_i, b) - y_i (without y for an implicit model).
    pub eps: Vec<f64>,
    /// sum (eps_i/sy_i)^2 + sum (d_ij/sx_ij)^2.
    pub sum: f64,
    /// The part of `sum` that belongs to x.
    pub sum_x: f64,
    pub certificate: Certificate,
    /// Implicit models: the largest distance from a fitted point to the curve, to first order and in units of
    /// sx, divided by the root mean square of the shifts. 0 for explicit models.
    pub infeasibility: f64,
    pub iterations: usize,
    pub rank: usize,
    /// n - rank.
    pub dof: usize,
    /// sqrt(sum / dof).
    pub s: Option<f64>,
    /// Zero for fixed parameters, infinite variance for undetermined ones. `None` without degrees of freedom.
    pub covariance: Option<Matrix>,
    pub std_errors: Option<Vec<f64>>,
    /// Degrees of freedom for limits: `dof`, or infinite for absolute errors.
    pub nu: f64,
}

impl OdrFit {
    /// b_j -+ q se_j at the confidence `level`.
    pub fn limits(&self, level: f64) -> Result<Vec<(f64, f64)>, Error> {
        crate::infer::check_level(level)?;
        let se = self.std_errors.as_ref().ok_or(Error::NotAvailable("this fit has no standard errors"))?;
        let q = dist::t_critical(1.0 - level, self.nu);
        Ok(self.params.iter().zip(se).map(|(b, s)| if *s == 0.0 { (*b, *b) } else { (b - q * s, b + q * s) }).collect())
    }
}

struct State {
    b: Vec<f64>,
    d: Vec<f64>,
    /// f(x + d, b) - y.
    e: Vec<f64>,
}

struct Odr<'a> {
    x: &'a [f64],
    k: usize,
    sx: Vec<f64>,
    y: Vec<f64>,
    /// Variance of e_i; for an implicit model the penalty, or 0.
    vy: Vec<f64>,
    free: Vec<usize>,
    /// Sizes of the columns of x.
    size: Vec<f64>,
    /// 1/sy.
    w: Vec<f64>,
    /// How well df/dx must be known: well below sy/sx.
    slack: Vec<f64>,
}

struct Move {
    s: Vec<f64>,
    t: Vec<f64>,
    /// |J (s, t)|^2 of the extended problem, and the predicted decrease of the sum.
    moved2: f64,
    predicted: f64,
}

impl Odr<'_> {
    fn n(&self) -> usize {
        self.y.len()
    }

    fn values(&self, ev: &mut Evaluator, b: &[f64], d: &[f64]) -> Result<Option<Vec<f64>>, Error> {
        let at: Vec<f64> = self.x.iter().zip(d).map(|(x, d)| x + d).collect();
        let mut f = vec![0.0; self.n()];
        let rows = Rows::new(&at, self.n(), self.k).ok_or(Error::Shape("x"))?;
        if !ev.eval(rows, b, &mut f)? {
            return Ok(None);
        }
        for (f, y) in f.iter_mut().zip(&self.y) {
            *f -= y;
        }
        Ok(f.iter().all(|v| v.is_finite()).then_some(f))
    }

    /// (df/db in the free parameters, df/dx) at the state.
    fn jacobians(&self, ev: &mut Evaluator, z: &State, steps: &mut [Step], mode: Steps) -> Result<Option<(Matrix, Matrix)>, Error> {
        let at: Vec<f64> = self.x.iter().zip(&z.d).map(|(x, d)| x + d).collect();
        let rows = Rows::new(&at, self.n(), self.k).ok_or(Error::Shape("x"))?;
        let mut f = vec![0.0; self.n()];
        if !ev.eval(rows, &z.b, &mut f)? {
            return Ok(None);
        }
        let Some(g) = ev.jac_b(rows, &z.b, &f, &self.w, &self.free, steps, mode, None)? else { return Ok(None) };
        let Some(h) = ev.jac_x(rows, &z.b, &f, &self.size, &self.slack, mode == Steps::Search)? else { return Ok(None) };
        Ok(Some((g, h)))
    }

    fn sum(&self, z: &State) -> (f64, f64) {
        let e: f64 = z.e.iter().zip(&self.vy).map(|(e, v)| if *v > 0.0 { e * e / v } else { 0.0 }).sum();
        let d: f64 = z.d.iter().zip(&self.sx).map(|(d, s)| if *s > 0.0 { (d / s) * (d / s) } else { 0.0 }).sum();
        (e, d)
    }

    /// The rows g_i/sqrt(v_i + w_i), a_i/sqrt(v_i + w_i) left when the shifts are eliminated, with
    /// w_i = sum_c h_ic^2 sx_ic^2/(1 + lambda) and a_i = e_i - h_i . d_i/(1 + lambda).
    fn reduced(&self, z: &State, g: &Matrix, h: &Matrix, lambda: f64) -> Option<(Matrix, Vec<f64>, Vec<f64>)> {
        let (n, k) = (self.n(), self.k);
        let mut a = z.e.clone();
        let mut v = self.vy.clone();
        for i in 0..n {
            for c in 0..k {
                let (hc, s) = (h.get(i, c), self.sx[i * k + c]);
                a[i] -= hc * z.d[i * k + c] / (1.0 + lambda);
                v[i] += (hc * s) * (hc * s) / (1.0 + lambda);
            }
            if !(v[i] > 0.0 && v[i].is_finite()) {
                return None;
            }
        }
        let mut m = g.clone();
        for c in 0..m.cols {
            for (x, v) in m.col_mut(c).iter_mut().zip(&v) {
                *x /= v.sqrt();
            }
        }
        let r: Vec<f64> = a.iter().zip(&v).map(|(a, v)| a / v.sqrt()).collect();
        (m.data.iter().chain(&r).all(|x| x.is_finite())).then_some((m, r, v))
    }

    /// The damped step: the minimum of the linearised sum plus lambda (|D s|^2 + sum (t/sx)^2).
    fn step(&self, z: &State, g: &Matrix, h: &Matrix, lambda: f64, stop: &dyn Fn() -> bool) -> Result<Option<(Move, Factored, Vec<f64>)>, Error> {
        let (n, k) = (self.n(), self.k);
        let Some((m, r, v)) = self.reduced(z, g, h, lambda) else { return Ok(None) };
        let fac = factor(m, &r, stop)?;
        let p = fac.size.len();
        let cut = fac.svd.s.first().map_or(0.0, |s| s * 1e-14);
        let mut s = vec![0.0; p];
        for q in 0..p {
            let sv = fac.svd.s[q];
            if sv > cut {
                let w = -fac.projection(q) * sv / (sv * sv + lambda);
                for c in 0..p {
                    s[c] += w * fac.svd.v.get(c, q) / fac.size[c];
                }
            }
        }
        let mut t = vec![0.0; n * k];
        let (mut moved2, mut predicted) = (0.0, 0.0);
        let mut mult = vec![0.0; n];
        for i in 0..n {
            let gs: f64 = (0..p).map(|c| g.get(i, c) * s[c]).sum();
            // the reduced residual after the step, divided by its variance: the multiplier of this row
            let mu = (r[i] * v[i].sqrt() + gs) / v[i];
            mult[i] = mu;
            let mut je = gs;
            for c in 0..k {
                let (hc, sx) = (h.get(i, c), self.sx[i * k + c]);
                if sx > 0.0 {
                    let d = z.d[i * k + c];
                    let tc = -(d + sx * sx * hc * mu) / (1.0 + lambda);
                    t[i * k + c] = tc;
                    je += hc * tc;
                    moved2 += (tc / sx) * (tc / sx);
                    predicted -= (tc / sx) * ((2.0 * d + tc) / sx);
                }
            }
            if self.vy[i] > 0.0 {
                moved2 += je * je / self.vy[i];
                predicted -= je * (2.0 * z.e[i] + je) / self.vy[i];
            }
        }
        Ok(Some((Move { s, t, moved2, predicted }, fac, mult)))
    }

    fn moved(&self, ev: &mut Evaluator, z: &State, m: &Move) -> Result<Option<State>, Error> {
        let mut b = z.b.clone();
        for (&j, s) in self.free.iter().zip(&m.s) {
            b[j] += s;
        }
        let d: Vec<f64> = z.d.iter().zip(&m.t).map(|(d, t)| d + t).collect();
        if !b.iter().chain(&d).all(|v| v.is_finite()) {
            return Ok(None);
        }
        Ok(self.values(ev, &b, &d)?.map(|e| State { b, d, e }))
    }

    /// Levenberg-Marquardt with all vy > 0. Returns the iterations used.
    fn descend(&self, ev: &mut Evaluator, z: &mut State, steps: &mut [Step], limit: usize, tol: f64) -> Result<usize, Error> {
        let mut lambda = 1e-3;
        let mut before = f64::INFINITY;
        for it in 0..limit {
            let Some((g, h)) = self.jacobians(ev, z, steps, Steps::Learn)? else { return Ok(it) };
            let now = { let (a, b) = self.sum(z); a + b };
            // the undamped step measures how far there is to go
            let Some((gn, _, _)) = self.step(z, &g, &h, 0.0, ev.stop)? else { return Ok(it) };
            if gn.moved2.sqrt() <= tol * now.sqrt() || now == 0.0 {
                return Ok(it);
            }
            // errors of the sum: those of the values, by rounding or as the difference steps show them, and its own
            let lost: f64 = (0..self.n()).map(|i| ROUNDING * (self.y[i].abs() + z.e[i].abs()) * z.e[i].abs() / self.vy[i]).sum();
            let lost = (lost + ev.grain * now.sqrt()).min(1e-6 * now);
            if gn.moved2 <= 1e-13 * now + 0.1 * lost {
                // the decrease is lost in the rounding errors of the sum: plain steps, while they get shorter
                if gn.moved2.sqrt() >= 0.9 * before {
                    return Ok(it);
                }
                before = gn.moved2.sqrt();
                match self.moved(ev, z, &gn)? {
                    Some(next) if { let (a, b) = self.sum(&next); a + b <= now * (1.0 + 1e-12) + 2.0 * lost } => *z = next,
                    _ => return Ok(it),
                }
                continue;
            }
            let mut done = true;
            for _ in 0..60 {
                let Some((m, _, _)) = self.step(z, &g, &h, lambda, ev.stop)? else { break };
                if let Some(next) = self.moved(ev, z, &m)? {
                    let (a, b) = self.sum(&next);
                    let ratio = if m.predicted > 0.0 { (now - a - b) / m.predicted } else { -1.0 };
                    if ratio > 1e-4 {
                        *z = next;
                        if ratio > 0.75 {
                            lambda *= 0.1;
                        } else if ratio < 0.25 {
                            lambda *= 4.0;
                        }
                        lambda = lambda.max(1e-15);
                        done = false;
                        break;
                    }
                }
                lambda = (lambda * 8.0).max(1e-6);
                if lambda > 1e16 {
                    break;
                }
            }
            if done {
                return Ok(it + 1);
            }
        }
        Ok(limit)
    }

    /// The largest |e_i| in units of the shift that would remove it.
    fn infeasibility(&self, z: &State, h: &Matrix) -> f64 {
        (0..self.n())
            .map(|i| {
                let w: Vec<f64> = (0..self.k).map(|c| h.get(i, c) * self.sx[i * self.k + c]).collect();
                if z.e[i] == 0.0 { 0.0 } else { z.e[i].abs() / norm(&w) }
            })
            .fold(0.0, f64::max)
    }
}

/// The part of the sum that belongs to row i.
fn sum_row(o: &Odr, z: &State, i: usize) -> f64 {
    let e = if o.vy[i] > 0.0 { z.e[i] * z.e[i] / o.vy[i] } else { 0.0 };
    e + (0..o.k).map(|c| (z.d[i * o.k + c], o.sx[i * o.k + c])).map(|(d, s)| if s > 0.0 { (d / s) * (d / s) } else { 0.0 }).sum::<f64>()
}

/// Fit with errors in both variables, from the start `b0` and shifts 0. When the data meet the curve to rounding errors the status can
/// be `Stalled` although the point is right. A [`crate::GlobalModel`] is refused (`Error::Model`).
pub fn fit_odr(model: &dyn Model, data: OdrData, b0: &[f64], options: &OdrOptions) -> Result<OdrFit, Error> {
    let (o, k, p) = (options, data.k, b0.len());
    if p == 0 {
        return Err(Error::Empty("there are no parameters"));
    }
    if k == 0 || data.x.is_empty() {
        return Err(Error::Empty("there are no data"));
    }
    let n = data.x.len() / k;
    if n * k != data.x.len() {
        return Err(Error::Shape("the length of x must be a multiple of the number of its columns"));
    }
    if data.y.is_some_and(|y| y.len() != n) || data.sy.is_some_and(|s| s.len() != n) {
        return Err(Error::Shape("y and sy must have one entry for every row of x"));
    }
    if data.sx.is_some_and(|s| s.len() != n * k) {
        return Err(Error::Shape("sx must have the shape of x"));
    }
    crate::entries(n, p.max(k))?;
    let implicit = data.y.is_none();
    if implicit && data.sy.is_some() {
        return Err(Error::Option("an implicit model has no response, and so no sy"));
    }
    if o.errors == Errors::Absolute && (data.sx.is_none() || (data.sy.is_none() && !implicit)) {
        return Err(Error::MissingErrors);
    }
    if !(o.offset_tol > 0.0 && o.offset_tol.is_finite()) || !(o.rank_tol >= 0.0 && o.rank_tol < 1.0) || o.max_iter == 0 {
        return Err(Error::Option("offset_tol, rank_tol or max_iter is out of range"));
    }
    if b0.iter().any(|v| !v.is_finite()) {
        return Err(Error::Option("the start values must be finite"));
    }
    if o.fixed.iter().any(|&j| j >= p) {
        return Err(Error::Empty("there is no parameter with this number"));
    }
    let bad = |v: &f64| !v.is_finite();
    if let Some(i) = data.x.iter().position(bad) {
        return Err(Error::BadData { row: i / k });
    }
    if let Some(i) = data.y.and_then(|y| y.iter().position(bad)) {
        return Err(Error::BadData { row: i });
    }
    let sx = data.sx.map_or(vec![1.0; n * k], |s| s.to_vec());
    let sy = data.sy.map_or(vec![1.0; n], |s| s.to_vec());
    // squares of the standard deviations and of their inverses must stay inside the range of doubles
    let usable = |v: f64| (1e-140..=1e140).contains(&v);
    if let Some(i) = sx.iter().position(|v| !(*v == 0.0 || usable(*v))) {
        return Err(Error::BadSigma { row: i / k });
    }
    if let Some(i) = sy.iter().position(|v| !usable(*v)) {
        return Err(Error::BadSigma { row: i });
    }
    if implicit {
        if let Some(i) = (0..n).find(|i| sx[i * k..(i + 1) * k].iter().all(|s| *s == 0.0)) {
            return Err(Error::BadSigma { row: i });
        }
    }
    let size: Vec<f64> = (0..k)
        .map(|c| {
            let top = (0..n).map(|i| data.x[i * k + c].abs()).fold(0.0, f64::max);
            if top > 0.0 { top } else { (0..n).map(|i| sx[i * k + c]).fold(0.0, f64::max).max(if top == 0.0 { 1e-300 } else { 0.0 }) }
        })
        .collect();
    let slack = (0..n * k).map(|e| if implicit && sx[e] > 0.0 { 0.0 } else { 1e-8 * sy[e / k] / sx[e] }).collect();
    let mut odr = Odr {
        x: data.x,
        k,
        sx,
        y: data.y.map_or(vec![0.0; n], |y| y.to_vec()),
        vy: sy.iter().map(|s| s * s).collect(),
        free: (0..p).filter(|j| !o.fixed.contains(j)).collect(),
        size,
        w: sy.iter().map(|s| 1.0 / s).collect(),
        slack,
    };
    // a sum of squares of numbers this small has no digits left in doubles
    let tiny = |top: f64| top > 0.0 && top < 1e-130;
    let largest = |v: &mut dyn Iterator<Item = f64>| v.fold(0.0, f64::max);
    let of_x = |c: usize| largest(&mut (0..n).map(|i| (data.x[i * k + c].abs(), odr.sx[i * k + c])).map(|(x, s)| if s > 0.0 { x / s } else { 0.0 }));
    let small = Error::Option("the data are so small, in units of sx and sy, that their squares underflow");
    if (0..k).any(|c| tiny(of_x(c))) {
        return Err(small);
    }
    let mut ev = Evaluator::new(model, o.stop);
    let mut steps = vec![Step::default(); p];
    let e = odr.values(&mut ev, b0, &vec![0.0; n * k])?.ok_or(Error::NonFiniteStart)?;
    let mut z = State { b: b0.to_vec(), d: vec![0.0; n * k], e };
    if odr.jacobians(&mut ev, &z, &mut steps, Steps::Learn)?.is_none() {
        return Err(Error::NonFiniteStart);
    }
    if !(odr.sum(&z).0.is_finite() && odr.vy.iter().zip(&z.e).all(|(v, e)| (e * e / v).is_finite())) {
        return Err(Error::Option("the squares of the residuals at the start overflow"));
    }
    let mut iterations = 0;
    if implicit {
        // quadratic penalty, tightened in steps (ODRPACK guide, 1.B), then steps on the constraints themselves
        for level in [1.0, 1e-1, 1e-2, 1e-3, 1e-4, 1e-5] {
            let Some((_, h)) = odr.jacobians(&mut ev, &z, &mut steps, Steps::Learn)? else { break };
            let mut v: Vec<f64> = (0..n)
                .map(|i| (0..k).map(|c| (h.get(i, c) * odr.sx[i * k + c]).powi(2)).sum::<f64>() * level * level)
                .collect();
            let top = v.iter().copied().fold(0.0, f64::max);
            if !(top > 0.0 && top.is_finite()) {
                break;
            }
            for v in &mut v {
                *v = v.max(1e-6 * top);
            }
            odr.vy = v;
            iterations += odr.descend(&mut ev, &mut z, &mut steps, o.max_iter.saturating_sub(iterations), 1e-6)?;
        }
        odr.vy = vec![0.0; n];
        let mut last = f64::INFINITY;
        let mut slow = 0;
        while iterations < o.max_iter {
            let Some((g, h)) = odr.jacobians(&mut ev, &z, &mut steps, Steps::Learn)? else { break };
            let Some((m, _, _)) = odr.step(&z, &g, &h, 0.0, o.stop)? else { break };
            let len = m.moved2.sqrt() + odr.infeasibility(&z, &h);
            // the steps must keep shrinking; a few times they need not
            if len >= 0.9 * last {
                slow += 1;
            }
            if slow > 6 || len == 0.0 {
                break;
            }
            let Some(next) = odr.moved(&mut ev, &z, &m)? else { break };
            iterations += 1;
            z = next;
            last = last.min(len);
            if len <= 1e-14 * odr.sum(&z).1.sqrt() {
                break;
            }
        }
    } else {
        iterations = odr.descend(&mut ev, &mut z, &mut steps, o.max_iter, 1e-11)?;
    }

    // the numbers may be small in y or inside the model
    if !implicit && tiny(largest(&mut z.e.iter().zip(&odr.y).zip(&odr.w).map(|((e, y), w)| (e + y).abs().max(y.abs()) * w))) {
        return Err(small);
    }
    // the conclusion, from the undamped step at the end
    let (g, h) = odr.jacobians(&mut ev, &z, &mut steps, Steps::Search)?.ok_or(Error::NonFiniteStart)?;
    let rough = ev.rough;
    let of_b = std::mem::take(&mut ev.errors);
    let (m, fac, _) = odr.step(&z, &g, &h, 0.0, o.stop)?.ok_or(Error::NotAvailable("the model does not depend on x at one of the fitted points"))?;
    let (sum_y, sum_x) = odr.sum(&z);
    let sum = sum_y + sum_x;
    let tangent = m.moved2.sqrt();
    let normal = (sum - m.moved2).max(0.0).sqrt();
    let infeasibility = if implicit {
        let gap = odr.infeasibility(&z, &h);
        if gap == 0.0 { 0.0 } else { gap / (sum_x / n as f64).sqrt() }
    } else {
        0.0
    };
    // the rounding errors of the values and of the shifted points, row by row and in the units of the values
    let noise: Vec<f64> = (0..n)
        .map(|i| {
            let terms = (0..k).map(|c| (data.x[i * k + c] * h.get(i, c)).abs()).sum::<f64>() + odr.free.iter().enumerate().map(|(c, &j)| (z.b[j] * g.get(i, c)).abs()).sum::<f64>();
            ROUNDING * (odr.y[i].abs() + z.e[i].abs() + terms)
        })
        .collect();
    // sum (h sx)^2 and the variance of the reduced row
    let along: Vec<f64> = (0..n).map(|i| (0..k).map(|c| (h.get(i, c) * odr.sx[i * k + c]).powi(2)).sum()).collect();
    let spread: Vec<f64> = along.iter().zip(&odr.vy).map(|(w, v)| (w + v).sqrt()).collect();
    // the errors of the columns of the reduced problem: row i has the weight 1/spread instead of 1/sy
    let ratio = spread.iter().zip(&odr.w).map(|(s, w)| 1.0 / (s * w)).fold(0.0, f64::max);
    let errors: Vec<f64> = of_b.iter().enumerate().map(|(c, e)| e * norm(&g.col(c).iter().zip(&odr.w).map(|(g, w)| g * w).collect::<Vec<_>>()) * ratio).collect();
    let rank = fac.rank(o.rank_tol, &errors);
    let dof = n.saturating_sub(rank);
    // explained by rounding errors: the reduced problem, and in every row the shift that is still missing for these b
    let at_rounding_level = {
        let u: Vec<f64> = noise.iter().zip(&spread).map(|(u, s)| u / s).collect();
        let (r, whole): (Vec<f64>, Vec<f64>) = (0..n)
            .map(|i| {
                let hd: f64 = (0..k).map(|c| h.get(i, c) * z.d[i * k + c]).sum();
                ((z.e[i] - hd) / spread[i], sum_row(&odr, &z, i).sqrt())
            })
            .unzip();
        let missing: Vec<f64> = (0..n)
            .map(|i| {
                let mu = r[i] / spread[i];
                let mut left = 0.0;
                for c in 0..k {
                    let s = odr.sx[i * k + c];
                    if s > 0.0 {
                        left += ((z.d[i * k + c] + s * s * h.get(i, c) * mu) / s).powi(2);
                    }
                }
                left.sqrt()
            })
            .collect();
        // an error u of the value moves the shift by u sqrt(w)/(v + w) in units of sx
        let small: Vec<f64> = (0..n).map(|i| u[i] * along[i].sqrt() / spread[i] + (0..k).map(|c| if odr.sx[i * k + c] > 0.0 { ROUNDING * z.d[i * k + c].abs() / odr.sx[i * k + c] } else { 0.0 }).sum::<f64>()).collect();
        if rank == 0 && !odr.free.is_empty() { within(&whole, &u) } else { fac.explained(&u, rank, o.stop)? && within(&missing, &small) }
    };
    // the errors of df/dx count by what they do to the variance of the reduced row
    let rough = (0..n * k).filter(|e| odr.sx[*e] > 0.0).map(|e| if ev.ex[e] == 0.0 { 0.0 } else { ev.ex[e] * odr.sx[e] / spread[e / k] }).fold(rough, f64::max);
    let pf = odr.free.len();
    let relative_offset = if rank == 0 && pf > 0 {
        f64::NAN // as in `Factored::certificate`
    } else if tangent == 0.0 {
        0.0
    } else if dof > 0 {
        (tangent / (rank.max(1) as f64).sqrt()) / (normal / (dof as f64).sqrt())
    } else {
        f64::NAN
    };
    let over = |t: f64| if t == 0.0 { 0.0 } else { t / sum.sqrt() };
    // gradient of the sum in the scaled variables b (columns of the extended Jacobian) and d/sx
    let mut grad = 0.0f64;
    if !implicit {
        for c in 0..pf {
            let (mut a, mut w) = (0.0, 0.0);
            for i in 0..n {
                a += g.get(i, c) * z.e[i] / odr.vy[i];
                w += g.get(i, c) * g.get(i, c) / odr.vy[i];
            }
            if w > 0.0 {
                grad = grad.max(a.abs() / w.sqrt());
            }
        }
        for i in 0..n {
            for c in 0..k {
                let s = odr.sx[i * k + c];
                if s > 0.0 {
                    let hs = h.get(i, c) * s;
                    let a = hs * z.e[i] / odr.vy[i] + z.d[i * k + c] / s;
                    grad = grad.max(a.abs() / (1.0 + hs * hs / odr.vy[i]).sqrt());
                }
            }
        }
    } else {
        grad = tangent;
    }
    let certificate = Certificate {
        relative_offset,
        cos_angle: if relative_offset.is_nan() && rank == 0 { f64::NAN } else { over(tangent) },
        scaled_gradient: over(grad),
        at_rounding_level,
    };
    let feasible = !implicit || infeasibility <= o.offset_tol || (0..n).all(|i| z.e[i].abs() <= noise[i]);
    let status = if certificate.passes(o.offset_tol) && feasible && rough <= crate::fit::ROUGH {
        if n <= pf { Status::Interpolates } else { Status::Converged }
    } else if iterations >= o.max_iter {
        Status::IterationLimit
    } else {
        Status::Stalled
    };
    let s = (dof > 0).then(|| (sum / dof as f64).sqrt());
    let sigma = if n < pf {
        None
    } else if o.errors == Errors::Absolute {
        Some(1.0)
    } else {
        s
    };
    let shape = crate::fit::Factor { free: odr.free.clone(), size: fac.size, s: fac.svd.s, v: fac.svd.v, rank };
    let (mut covariance, mut std_errors) = (None, None);
    if let Some(s) = sigma {
        let mut cov = Matrix::zeros(p, p)?;
        let mut se = vec![0.0; p];
        let mut e = vec![0.0; p];
        for (a, &ka) in odr.free.iter().enumerate() {
            e[ka] = 1.0;
            se[ka] = shape.error(s, &e);
            e[ka] = 0.0;
            for (c, &kc) in odr.free.iter().enumerate() {
                cov.set(ka, kc, shape.entry(s, a, c));
            }
        }
        covariance = Some(cov);
        std_errors = Some(se);
    }
    debug_assert!(dot(&z.d, &z.d) >= 0.0);
    Ok(OdrFit {
        status,
        params: z.b,
        delta: z.d,
        eps: z.e,
        sum,
        sum_x,
        certificate,
        infeasibility,
        iterations,
        rank,
        dof,
        s,
        covariance,
        std_errors,
        nu: if o.errors == Errors::Absolute { f64::INFINITY } else { dof as f64 },
    })
}
