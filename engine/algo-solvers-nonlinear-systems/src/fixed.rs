//! Fixed points x = G(x): Anderson acceleration; Steffensen's and Wegstein's methods for one variable.

use crate::ctx::{Ctx, Halt, Point};
use crate::la::{axpy, condition2, dot, givens, norm2, Worked};
use crate::newton::Seen;
use crate::{Counts, Error, EvalError, Options, Problem, Solution, Status, StepKind, TraceRow};
use std::collections::VecDeque;

#[derive(Clone, Debug)]
pub struct FixedPointOptions {
    /// Number of differences kept, never more than there are variables; 0: the plain iteration.
    pub memory: usize,
    /// Mixing: x+ = (1 - beta) x_mean + beta G_mean, 0 < beta <= 1.
    pub beta: f64,
    /// Forget the history after this many steps; 0: never.
    pub restart: usize,
    /// Drop the oldest difference while the condition number of the least-squares matrix is above this.
    pub max_condition: f64,
    /// Refuse an accelerated point whose residual norm is above this times the last one.
    pub growth: f64,
    /// Plain steps before the acceleration starts.
    pub delay: usize,
    /// Stop when max |G(x)_i - x_i| / typx_i <= tol_f.
    pub tol_f: f64,
    pub tol_x: f64,
    pub max_iter: usize,
    pub max_evals: usize,
    /// Typical sizes of x; empty: all 1.
    pub typx: Vec<f64>,
    pub trace_max: usize,
    pub max_memory: usize,
}

impl Default for FixedPointOptions {
    fn default() -> Self {
        FixedPointOptions {
            memory: 5,
            beta: 1.0,
            restart: 0,
            max_condition: 1e10,
            growth: 10.0,
            delay: 0,
            tol_f: 1e-10,
            tol_x: 1e-16,
            max_iter: 1000,
            max_evals: 1_000_000,
            typx: Vec::new(),
            trace_max: 1000,
            max_memory: usize::MAX,
        }
    }
}

/// G(x) - x as a problem.
struct Residual<'a>(&'a mut dyn Problem);

impl Problem for Residual<'_> {
    fn f(&mut self, x: &[f64], out: &mut [f64]) -> Result<(), EvalError> {
        self.0.f(x, out)?;
        out.iter_mut().zip(x).for_each(|(o, x)| *o -= x);
        Ok(())
    }
    fn accepted(&mut self, x: &[f64], f: &[f64], control: f64) -> Result<(), EvalError> {
        self.0.accepted(x, f, control)
    }
}

/// The least-squares problem min |f - F g|, F = Q R by columns, with the columns of X + F beside it.
#[derive(Default)]
struct History {
    q: VecDeque<Vec<f64>>,
    /// column j of R has j + 1 entries
    r: VecDeque<Vec<f64>>,
    /// differences of G
    g: VecDeque<Vec<f64>>,
}

impl History {
    fn len(&self) -> usize {
        self.q.len()
    }
    fn clear(&mut self) {
        *self = History::default();
    }
    fn push(&mut self, mut df: Vec<f64>, dg: Vec<f64>, worked: Worked) -> Result<(), Error> {
        let before = norm2(&df);
        let mut col = vec![0.0; self.len()];
        for _ in 0..2 {
            for (r, q) in col.iter_mut().zip(&self.q) {
                worked(4 * df.len())?;
                let t = dot(q, &df);
                *r += t;
                axpy(-t, q, &mut df);
            }
        }
        let size = norm2(&df);
        if !(size > 1e-15 * before) {
            return Ok(());
        }
        df.iter_mut().for_each(|v| *v /= size);
        col.push(size);
        self.q.push_back(df);
        self.r.push_back(col);
        self.g.push_back(dg);
        Ok(())
    }
    /// Removes the oldest column.
    fn drop_first(&mut self, worked: Worked) -> Result<(), Error> {
        self.g.pop_front();
        self.r.pop_front();
        for i in 0..self.r.len() {
            worked(6 * (self.q[i].len() + self.r.len()))?;
            let (c, s, d) = givens(self.r[i][i], self.r[i][i + 1]);
            for col in self.r.iter_mut().skip(i + 1) {
                (col[i], col[i + 1]) = (c * col[i] + s * col[i + 1], c * col[i + 1] - s * col[i]);
            }
            self.r[i][i] = d;
            self.r[i].truncate(i + 1);
            let (a, b) = (std::mem::take(&mut self.q[i]), &mut self.q[i + 1]);
            let mut a = a;
            for (x, y) in a.iter_mut().zip(b.iter_mut()) {
                (*x, *y) = (c * *x + s * *y, c * *y - s * *x);
            }
            self.q[i] = a;
        }
        self.q.pop_back();
        Ok(())
    }
    fn condition(&self, worked: Worked) -> Result<f64, Error> {
        let k = self.len();
        let mut a = vec![0.0; k * k];
        for (j, r) in self.r.iter().enumerate() {
            a[j * k..j * k + j + 1].copy_from_slice(r);
        }
        condition2(a, k, worked)
    }
    /// The least-squares coefficients for `f`, and Q Q^T f.
    fn solve(&self, f: &[f64], worked: Worked) -> Result<(Vec<f64>, Vec<f64>), Error> {
        let mut y = Vec::with_capacity(self.len());
        for q in &self.q {
            worked(6 * f.len())?;
            y.push(dot(q, f));
        }
        let mut fit = vec![0.0; f.len()];
        self.q.iter().zip(&y).for_each(|(q, t)| axpy(*t, q, &mut fit));
        for j in (0..y.len()).rev() {
            y[j] /= self.r[j][j];
            let yj = y[j];
            axpy(-yj, &self.r[j][..j], &mut y[..j]);
        }
        Ok((y, fit))
    }
}

/// Looks for x = G(x), G given by `Problem::f`, by Anderson acceleration. In the result `f` is G(x) - x;
/// `error_estimate` is the size of the next accelerated step, and `condition` that of the last least-squares matrix.
pub fn fixed_point(
    p: &mut dyn Problem,
    x0: &[f64],
    o: &FixedPointOptions,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Solution, Error> {
    if !(o.beta > 0.0 && o.beta <= 1.0) || !(o.max_condition >= 1.0) || !(o.growth >= 1.0) {
        return Err(Error::InvalidInput("beta in (0, 1], max_condition and growth at least 1"));
    }
    let so = Options {
        method: crate::Method::BroydenLimited,
        memory: o.memory.min(x0.len()).max(1),
        tol_f: o.tol_f,
        tol_x: o.tol_x,
        max_iter: o.max_iter,
        max_evals: o.max_evals,
        typx: o.typx.clone(),
        typf: o.typx.clone(),
        trace_max: o.trace_max,
        max_memory: o.max_memory,
        ..Options::default()
    };
    let mut r = Residual(p);
    let mut c = Ctx::new(&mut r, x0, &so, cancel)?;
    let run = c.start(x0).and_then(|()| anderson(&mut c, o));
    c.finish(run)
}

/// G at a point: x + f.
fn image(p: &Point) -> Vec<f64> {
    p.x.iter().zip(&p.f).map(|(x, f)| x + f).collect()
}

fn anderson(c: &mut Ctx, o: &FixedPointOptions) -> Result<Status, Halt> {
    if !c.started() {
        return Ok(Status::NonFinite);
    }
    let m = o.memory.min(c.n);
    let mut h = History::default();
    let mut age = 0;
    loop {
        let at = c.cur.clone();
        let g = image(&at);
        let mut kind = StepKind::Plain;
        let mut x: Vec<f64> = at.x.iter().zip(&at.f).map(|(x, f)| x + o.beta * f).collect();
        c.error_estimate = None;
        if h.len() > 0 {
            let (y, fit) = h.solve(&at.fs, &mut |w| c.worked(w))?;
            let mut z = g.clone();
            y.iter().zip(&h.g).for_each(|(t, d)| axpy(-t, d, &mut z));
            c.error_estimate = Some(z.iter().zip(&at.x).fold(0.0f64, |m, (a, b)| m.max((a - b).abs())));
            if o.beta != 1.0 {
                for i in 0..c.n {
                    z[i] -= (1.0 - o.beta) * ((at.fs[i] - fit[i]) * c.typf[i]);
                }
            }
            if crate::la::all_finite(&z) {
                (x, kind) = (z, StepKind::Accelerated);
            }
        }
        if c.converged() {
            return Ok(Status::Converged);
        }
        if c.iterations >= o.max_iter {
            return Ok(Status::IterationLimit);
        }
        let mut control = o.beta;
        let mut seen = Seen::default();
        let mut next = None;
        if c.rel_step(&at.x, &x) > 0.0 {
            next = c.eval(x)?;
            seen.note(&next);
        }
        if kind == StepKind::Accelerated && !next.as_ref().is_some_and(|q| q.norm <= o.growth * at.norm) {
            h.clear();
            c.counts.restarts += 1;
            age = 0;
            kind = StepKind::Plain;
            next = None;
        } else if kind == StepKind::Plain && next.is_none() {
            control *= 0.5;
        }
        // the plain step, shorter while G is not finite
        while next.is_none() && control > 1e-12 * o.beta {
            let x: Vec<f64> = at.x.iter().zip(&at.f).map(|(x, f)| x + control * f).collect();
            if c.rel_step(&at.x, &x) == 0.0 {
                break;
            }
            next = c.eval(x)?;
            seen.note(&next);
            if next.is_none() {
                control *= 0.5;
            }
        }
        let Some(q) = next else { return Ok(seen.status(false)) };
        let gq = image(&q);
        let df: Vec<f64> = q.fs.iter().zip(&at.fs).map(|(a, b)| a - b).collect();
        let dg: Vec<f64> = gq.iter().zip(&g).map(|(a, b)| a - b).collect();
        if c.accept(q, kind, control) && !c.converged() {
            return Ok(Status::StepTooSmall);
        }
        age += 1;
        if m == 0 || c.iterations <= o.delay {
            continue;
        }
        if o.restart > 0 && age >= o.restart {
            h.clear();
            c.counts.restarts += 1;
            age = 0;
            continue;
        }
        if h.len() == m {
            h.drop_first(&mut |w| c.worked(w))?;
        }
        h.push(df, dg, &mut |w| c.worked(w))?;
        let mut k = h.condition(&mut |w| c.worked(w))?;
        while k > o.max_condition && h.len() > 1 {
            h.drop_first(&mut |w| c.worked(w))?;
            k = h.condition(&mut |w| c.worked(w))?;
        }
        c.condition = Some(k);
    }
}

#[derive(Clone, Debug)]
pub struct ScalarOptions {
    /// Stop when |g(x) - x| / typx <= tol_f.
    pub tol_f: f64,
    pub tol_x: f64,
    pub max_iter: usize,
    pub typx: f64,
    /// Wegstein's q = s / (s - 1), s the secant slope of g, is moved into this interval.
    pub q_min: f64,
    pub q_max: f64,
    pub trace_max: usize,
}

impl Default for ScalarOptions {
    fn default() -> Self {
        ScalarOptions {
            tol_f: 1e-12,
            tol_x: 1e-16,
            max_iter: 200,
            typx: 1.0,
            q_min: f64::NEG_INFINITY,
            q_max: f64::INFINITY,
            trace_max: 1000,
        }
    }
}

struct Scalar<'a> {
    g: &'a mut dyn FnMut(f64) -> f64,
    cancel: &'a mut dyn FnMut() -> bool,
    o: &'a ScalarOptions,
    s: Solution,
}

impl<'a> Scalar<'a> {
    fn new(
        g: &'a mut dyn FnMut(f64) -> f64,
        x0: f64,
        o: &'a ScalarOptions,
        cancel: &'a mut dyn FnMut() -> bool,
    ) -> Result<Self, Error> {
        let good = |v: f64| v >= 0.0 && v.is_finite();
        if !x0.is_finite() || !good(o.tol_f) || !good(o.tol_x) || !(o.typx.is_normal() && o.typx > 0.0) {
            return Err(Error::InvalidInput("x0 finite, tolerances not negative, typx positive"));
        }
        if !(o.q_min <= o.q_max) || o.q_min == f64::INFINITY || o.q_max == f64::NEG_INFINITY {
            return Err(Error::InvalidInput("q_min must be at most q_max"));
        }
        let s = Solution {
            x: vec![x0],
            f: vec![f64::NAN],
            residual: f64::NAN,
            status: Status::NonFinite,
            at_bound: false,
            error_estimate: None,
            condition: None,
            iterations: 0,
            counts: Counts::default(),
            trace: Vec::new(),
        };
        Ok(Scalar { g, cancel, o, s })
    }
    fn eval(&mut self, x: f64) -> Result<Option<f64>, Error> {
        if !x.is_finite() {
            return Ok(None);
        }
        if (self.cancel)() {
            return Err(Error::Cancelled);
        }
        self.s.counts.f += 1;
        let f = (self.g)(x) - x;
        Ok(f.is_finite().then_some(f))
    }
    fn set(&mut self, x: f64, f: f64, kind: StepKind, control: f64) -> f64 {
        let old = self.s.x[0];
        let step = if kind == StepKind::Start { 0.0 } else { (x - old).abs() / x.abs().max(self.o.typx) };
        self.s.iterations += usize::from(kind != StepKind::Start);
        (self.s.x, self.s.f, self.s.residual) = (vec![x], vec![f], f.abs() / self.o.typx);
        if self.s.trace.len() < self.o.trace_max {
            let (iteration, residual, evaluations) = (self.s.iterations, self.s.residual, self.s.counts.f);
            self.s.trace.push(TraceRow { iteration, kind, residual, step, control, evaluations });
        }
        step
    }
    fn end(mut self, s: Status) -> Solution {
        self.s.status = s;
        self.s
    }
    /// The common loop: `next` proposes a point and its q from the current one, the last point and a second value.
    fn run(mut self, wegstein: bool) -> Result<Solution, Error> {
        let x0 = self.s.x[0];
        let Some(f) = self.eval(x0)? else { return Ok(self.end(Status::NonFinite)) };
        self.set(x0, f, StepKind::Start, 0.0);
        let mut last: Option<(f64, f64)> = None;
        loop {
            let (x, f) = (self.s.x[0], self.s.f[0]);
            if self.s.residual <= self.o.tol_f {
                if let (Some((xl, fl)), true) = (last, self.s.error_estimate.is_none()) {
                    self.estimate(f, (fl - f) / (xl - x));
                }
                return Ok(self.end(Status::Converged));
            }
            if self.s.iterations >= self.o.max_iter {
                return Ok(self.end(Status::IterationLimit));
            }
            // a second point: the last one (Wegstein) or G(x) (Steffensen)
            let plain = x + f;
            let mut at_plain = None;
            if !wegstein {
                at_plain = self.eval(plain)?;
                last = at_plain.map(|f2| (plain, f2));
            }
            // slope of g(x) - x, and 1 - q = -1 / slope
            let slope = last.map(|(xl, fl)| (fl - f) / (xl - x)).filter(|s| s.is_finite() && *s != 0.0);
            self.s.error_estimate = None;
            let mut taken = None;
            let mut finite = false;
            if let Some(d) = slope {
                let q = 1.0 + 1.0 / d;
                let q = if wegstein { q.max(self.o.q_min).min(self.o.q_max) } else { q };
                let y = x + (1.0 - q) * f;
                if y != x {
                    if let Some(fy) = self.eval(y)? {
                        finite = true;
                        if fy.abs() <= f.abs() {
                            taken = Some((y, fy, StepKind::Accelerated, q));
                        }
                    }
                }
            }
            let (y, fy, kind, q) = match taken {
                Some(t) => t,
                None if plain == x => return Ok(self.end(Status::StepTooSmall)),
                None => {
                    // g(x), or a shorter step while g is not finite there
                    let (mut t, mut y) = (1.0, plain);
                    let mut fy = if wegstein { self.eval(plain)? } else { at_plain };
                    while fy.is_none() {
                        t *= 0.5;
                        y = x + t * f;
                        if y == x || t <= 1e-12 {
                            return Ok(self.end(if finite { Status::StepTooSmall } else { Status::NonFinite }));
                        }
                        fy = self.eval(y)?;
                    }
                    (y, fy.unwrap_or(f64::NAN), StepKind::Plain, 1.0 - t)
                }
            };
            last = Some((x, f));
            let step = self.set(y, fy, kind, q);
            if step <= self.o.tol_x && self.s.residual > self.o.tol_f {
                return Ok(self.end(Status::StepTooSmall));
            }
        }
    }
    fn estimate(&mut self, f: f64, slope: f64) {
        self.s.error_estimate = Some((f / slope).abs()).filter(|v| v.is_finite());
    }
}

/// Steffensen's method for x = g(x): x+ = x - (g(x) - x)^2 / (g(g(x)) - 2 g(x) + x); a step that does not
/// reduce |g(x) - x| is replaced by the plain one, x+ = g(x), which is halved while g is not finite there. Where g is very steep digits are
/// lost: from a slope of g of about 1e16 on the accelerated step is rounded away and only plain steps are left (SPEC.md).
pub fn steffensen(
    g: &mut dyn FnMut(f64) -> f64,
    x0: f64,
    o: &ScalarOptions,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Solution, Error> {
    Scalar::new(g, x0, o, cancel)?.run(false)
}

/// Wegstein's method for x = g(x): x+ = q x + (1 - q) g(x), q = s / (s - 1), s the slope of g through the last two
/// points, q moved into [q_min, q_max]; plain steps as in [`steffensen`].
pub fn wegstein(
    g: &mut dyn FnMut(f64) -> f64,
    x0: f64,
    o: &ScalarOptions,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Solution, Error> {
    Scalar::new(g, x0, o, cancel)?.run(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dropping_the_oldest_column() {
        // the same columns without the first give the same least-squares coefficients and fit
        let cols: Vec<Vec<f64>> = [[2.0, 1.0, 0.0, 1.0, 3.0], [1.0, -1.0, 4.0, 0.0, 1.0], [0.0, 2.0, 1.0, -3.0, 1.0], [1.0, 1.0, 1.0, 2.0, -5.0]]
            .iter()
            .map(|c| c.to_vec())
            .collect();
        let f = [1.0, 2.0, 3.0, 4.0, 5.0];
        for drops in 1..3 {
            let (mut a, mut b) = (History::default(), History::default());
            cols.iter().for_each(|c| a.push(c.clone(), c.clone(), &mut |_| Ok(())).unwrap());
            cols[drops..].iter().for_each(|c| b.push(c.clone(), c.clone(), &mut |_| Ok(())).unwrap());
            (0..drops).for_each(|_| a.drop_first(&mut |_| Ok(())).unwrap());
            let ((x, u), (y, v)) = (a.solve(&f, &mut |_| Ok(())).unwrap(), b.solve(&f, &mut |_| Ok(())).unwrap());
            assert!(a.len() == 4 - drops && a.g == b.g && (a.condition(&mut |_| Ok(())).unwrap() / b.condition(&mut |_| Ok(())).unwrap() - 1.0).abs() < 1e-12);
            assert!(x.iter().zip(&y).chain(u.iter().zip(&v)).all(|(p, q)| (p - q).abs() < 1e-12), "{x:?} {y:?}");
        }
    }
}
