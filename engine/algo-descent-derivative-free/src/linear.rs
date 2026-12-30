//! Linear interpolation models on n + 1 points, for constraints (type of COBYLA) and for sums of
//! squares (Gauss-Newton).  The structure follows the description of COBYLA in T. M. Ragonneau's
//! thesis (arXiv 2210.12018), section 3.2.2, with its Algorithms 4.3 and 5.5 for the penalty
//! parameter, and Cartis, Fiala, Marteau, Roberts (arXiv 1804.00154), section 2, for the residuals.
//! The subproblem solver and the constants of the geometry test are this pack's own (SPEC.md).

use std::cell::Cell;

use crate::eval::{nonnegative, positive, root, sticky, Common, Error, Ev, Kind, Outcome, Problem, Progress, Status, Stop, Watch};
use crate::la::{dist, dot, exponent, norm, project, shifted, Lu};
use crate::quadratic::begin_radius;
use crate::trsbox::{linear_ball_box, next_delta, next_rho, trsbox};

/// Options of [`minimize_constrained`] and [`least_squares`].
#[derive(Debug, Clone, PartialEq)]
pub struct LinearOptions {
    pub common: Common,
    /// First trust-region radius (scaled variables); lowered to half the narrowest bound gap.  For [`minimize_constrained`] take
    /// about a tenth of the size of the feasible set or more: with a much smaller one a linear f can run away from a curved constraint.
    pub rho_begin: f64,
    /// Final lower bound of the radius.
    pub rho_end: f64,
    /// Violations up to this count as zero when the best point is chosen.
    pub ctol: f64,
}

impl Default for LinearOptions {
    fn default() -> Self {
        LinearOptions { common: Common::default(), rho_begin: 1.0, rho_end: 1e-6, ctol: 1e-6 }
    }
}

fn check(o: &LinearOptions, outputs: usize, n: usize) -> Result<(), Error> {
    if !positive(o.rho_begin) {
        return Err(Error::BadOption("rho_begin"));
    }
    if !(positive(o.rho_end) && o.rho_end <= o.rho_begin) {
        return Err(Error::BadOption("rho_end"));
    }
    if !nonnegative(o.ctol) {
        return Err(Error::BadOption("ctol"));
    }
    // (each of the n + 1 points holds its n coordinates and all outputs)
    if outputs.checked_add(n).and_then(|k| k.checked_mul(n + 1)).is_none_or(|v| v > isize::MAX as usize / 8) {
        return Err(Error::TooLarge);
    }
    Ok(())
}

/// Minimise f subject to c_i(x) >= 0 (i < n_ineq), h_j(x) = 0 (j < n_eq) and the bounds.
/// `f` returns the objective and writes the n_ineq + n_eq constraint values to its second argument.
/// The bounds hold at every evaluated point; the other constraints only in the limit.  `Converged` proves neither a minimum nor a
/// feasible point: look at `violation`.  `ctol` is in the units of the constraints: if it is too small for them, points near the
/// minimum count as broken, the result is an older point far away, and the status is `Stalled`.
pub fn minimize_constrained(
    f: &mut dyn FnMut(&[f64], &mut [f64]) -> f64,
    n_ineq: usize,
    n_eq: usize,
    problem: &Problem<'_>,
    options: &LinearOptions,
    cancel: &dyn Fn() -> bool,
) -> Result<Outcome, Error> {
    minimize_constrained_watched(f, n_ineq, n_eq, problem, options, cancel, None)
}

/// [`minimize_constrained`], and `watch` is called after each iteration.
pub fn minimize_constrained_watched(
    f: &mut dyn FnMut(&[f64], &mut [f64]) -> f64,
    n_ineq: usize,
    n_eq: usize,
    problem: &Problem<'_>,
    options: &LinearOptions,
    cancel: &dyn Fn() -> bool,
    watch: Option<Watch<'_>>,
) -> Result<Outcome, Error> {
    let k = n_ineq.checked_add(n_eq).ok_or(Error::TooLarge)?;
    check(options, k.saturating_add(1), problem.x0.len())?;
    let mut raw = |x: &[f64], out: &mut [f64]| {
        let v = f(x, &mut out[1..]);
        out[0] = v;
    };
    // (as a function of this one's: the borrows of `ev` are shorter than the caller's)
    let mut tell = watch.map(|w| move |now: &Progress<'_>| w(now));
    let hit = Cell::new(false);
    let cancel = &sticky(cancel, &hit);
    let kind = Kind::Constrained { ineq: n_ineq, ctol: options.ctol };
    let mut ev = Ev::new(&mut raw, cancel, kind, k + 1, problem, &options.common)?;
    ev.watch = tell.as_mut().map(|t| t as Watch<'_>);
    drive(ev, options, Goal::Constrained { ineq: n_ineq })
}

/// Minimise the sum of squares of the `m` residuals that `r` writes to its second argument.
pub fn least_squares(
    r: &mut dyn FnMut(&[f64], &mut [f64]),
    m: usize,
    problem: &Problem<'_>,
    options: &LinearOptions,
    cancel: &dyn Fn() -> bool,
) -> Result<Outcome, Error> {
    if m == 0 {
        return Err(Error::Dimension);
    }
    check(options, m, problem.x0.len())?;
    let hit = Cell::new(false);
    let cancel = &sticky(cancel, &hit);
    let mut raw = |x: &[f64], out: &mut [f64]| r(x, out);
    let ev = Ev::new(&mut raw, cancel, Kind::Residuals, m, problem, &options.common)?;
    drive(ev, options, Goal::Squares)
}

#[derive(Clone, Copy, PartialEq)]
enum Goal {
    Constrained { ineq: usize },
    Squares,
}

fn drive(mut ev: Ev<'_>, o: &LinearOptions, goal: Goal) -> Result<Outcome, Error> {
    let n = ev.n();
    let rho = begin_radius(&ev, o.rho_begin);
    if !(rho > 0.0) {
        return Err(Error::BadBounds);
    }
    let mut x = ev.start.clone();
    let status = match ev.begin(&mut x)? {
        Err(s) => s,
        Ok(_) if n == 0 => Status::Converged,
        Ok(f0) => {
            // `begin` may have sampled the noise after the start; its outputs are kept in `out`.
            let first = Point { x, f: f0, v: ev.out.clone() };
            Simplex { n, goal, p: vec![first], mu: 0.0, inv: Vec::new() }
                .run(&mut ev, rho, o.rho_end.min(rho))
                .and_then(|s| ev.watched().map(|_| s))
                .unwrap_or_else(|s| s)
        }
    };
    Ok(ev.finish(status))
}

struct Point {
    x: Vec<f64>,
    f: f64,
    /// All outputs: f and constraints, or residuals.
    v: Vec<f64>,
}

struct Simplex {
    n: usize,
    goal: Goal,
    p: Vec<Point>,
    /// Penalty parameter.
    mu: f64,
    /// inv[j - 1] is the gradient of the j-th linear Lagrange function (value 1 at p[j], 0 at the others).
    inv: Vec<Vec<f64>>,
}

/// A trust-region step and the predicted decrease of the merit function.
struct Move {
    d: Vec<f64>,
    gain: f64,
    /// Predicted decrease of the violation, and the violation that the models leave after the step.
    less_v: f64,
    left: f64,
    /// The models of f and the penalty parameter give no preference: `gain` is the decrease of the violation.
    flat: bool,
    /// False if a projection failed, so that d may be far from the best step.
    sound: bool,
}

fn violation(ineq: usize, c: &[f64]) -> f64 {
    c.iter().enumerate().fold(0.0f64, |m, (i, &v)| m.max(if i < ineq { -v } else { v.abs() }))
}

impl Simplex {
    /// Merit f + mu * violation at a, less that at b.  Values of f enter as differences only, so that a constant added to f
    /// changes nothing: the sum f + mu * violation would be rounded in a way that depends on the constant.
    fn rise(&self, a: &Point, b: &Point) -> f64 {
        match self.goal {
            Goal::Constrained { ineq } if self.mu > 0.0 => {
                (a.f - b.f) + self.mu * (violation(ineq, &a.v[1..]) - violation(ineq, &b.v[1..]))
            }
            _ => a.f - b.f,
        }
    }

    /// Order by merit, then by violation.
    fn less(&self, a: &Point, b: &Point) -> bool {
        let rise = self.rise(a, b);
        if rise != 0.0 {
            return rise < 0.0;
        }
        match self.goal {
            Goal::Constrained { ineq } => violation(ineq, &a.v[1..]) < violation(ineq, &b.v[1..]),
            Goal::Squares => false,
        }
    }

    /// Put the best point first.  True if it changed.
    fn select(&mut self) -> bool {
        let mut b = 0;
        for j in 1..self.p.len() {
            if self.less(&self.p[j], &self.p[b]) {
                b = j;
            }
        }
        self.p.swap(0, b);
        b != 0
    }

    fn evaluate(&self, ev: &mut Ev<'_>, mut x: Vec<f64>) -> Result<Option<Point>, Stop> {
        let f = ev.at(&mut x)?;
        Ok(if f.is_finite() && ev.out.iter().all(|v| v.is_finite()) { Some(Point { x, f, v: ev.out.clone() }) } else { None })
    }

    /// n new points around p[0] at the given distance; shorter steps where f is not finite.
    fn build(&mut self, ev: &mut Ev<'_>, rho: f64) -> Result<bool, Stop> {
        self.p.truncate(1);
        for i in 0..self.n {
            let x0 = self.p[0].x.clone();
            let (up, down) = (ev.hi[i] - x0[i], x0[i] - ev.lo[i]);
            let t = if up >= rho || up >= down { rho.min(up) } else { -rho.min(down) };
            let mut done = false;
            'tries: for k in 0..20 {
                for s in [t, -t] {
                    let mut x = x0.clone();
                    x[i] += s * 0.5f64.powi(k);
                    ev.clip(&mut x);
                    if x[i] == x0[i] {
                        continue;
                    }
                    if let Some(q) = self.evaluate(ev, x)? {
                        self.p.push(q);
                        done = true;
                        break 'tries;
                    }
                }
            }
            if !done {
                return Ok(false);
            }
        }
        Ok(true)
    }

    /// Gradients of the Lagrange functions; false if the points are (numerically) in a hyperplane.
    fn invert(&mut self, cancel: &dyn Fn() -> bool) -> bool {
        let x0 = &self.p[0].x;
        let mut rows = Vec::with_capacity(self.n);
        let mut lens = Vec::with_capacity(self.n);
        for q in &self.p[1..] {
            let e: Vec<f64> = q.x.iter().zip(x0).map(|(a, b)| a - b).collect();
            let l = norm(&e);
            if !(l > 0.0) || !l.is_finite() {
                return false;
            }
            rows.push(e.iter().map(|v| v / l).collect::<Vec<f64>>());
            lens.push(l);
        }
        let Some(inv) = Lu::new(rows, cancel).and_then(|lu| lu.inverse_columns(cancel)) else { return false };
        self.inv = inv;
        for (r, l) in self.inv.iter_mut().zip(&lens) {
            for v in r.iter_mut() {
                *v /= l;
            }
        }
        self.inv.iter().zip(&lens).all(|(r, l)| {
            let h = norm(r) * l;
            h.is_finite() && h < 1e12
        })
    }

    /// Gradient of the linear interpolant of output k in the variables d / 2^unit.  With 2^unit near the size of the
    /// simplex it is of the size of the differences of the values, while the plain gradient can leave the range of a double.
    fn gradient(&self, k: usize, unit: i32) -> Vec<f64> {
        let mut g = vec![0.0; self.n];
        for (q, l) in self.p[1..].iter().zip(&self.inv) {
            let c = q.v[k] - self.p[0].v[k];
            for (a, b) in g.iter_mut().zip(l) {
                *a += c * shifted(*b, unit);
            }
        }
        g
    }

    fn box_around(&self, ev: &Ev<'_>) -> (Vec<f64>, Vec<f64>) {
        let x = &self.p[0].x;
        (
            ev.lo.iter().zip(x).map(|(a, b)| (a - b).min(0.0)).collect(),
            ev.hi.iter().zip(x).map(|(a, b)| (a - b).max(0.0)).collect(),
        )
    }

    /// The step, after raising the penalty parameter if the step needs it (Algorithm 4.3 with the
    /// constants 3/2 and 2).  None: the raise made another point the best one.
    fn step(&mut self, ev: &Ev<'_>, delta: f64) -> Result<Option<Move>, Stop> {
        // Steps are measured in units of 2^unit <= delta: powers of two, so nothing is rounded.
        let unit = exponent(&[delta]);
        let scaled = |v: Vec<f64>, k: i32| v.iter().map(|a| shifted(*a, k)).collect::<Vec<f64>>();
        let (lo, hi) = self.box_around(ev);
        let (sl, su, delta) = (scaled(lo.clone(), -unit), scaled(hi.clone(), -unit), shifted(delta, -unit));
        let back = |d: &[f64]| d.iter().zip(lo.iter().zip(&hi)).map(|(a, (l, u))| shifted(*a, unit).max(*l).min(*u)).collect();
        let mut grads: Vec<Vec<f64>> = Vec::with_capacity(self.p[0].v.len());
        for k in 0..self.p[0].v.len() {
            if (ev.cancel)() {
                return Err(Status::Cancelled);
            }
            grads.push(self.gradient(k, unit));
        }
        let v0 = self.p[0].v.clone();
        match self.goal {
            Goal::Squares => {
                // The columns of J here are of the size of differences of residuals, so J^T J is in range when f is.
                let mut g = vec![0.0; self.n];
                for (r, j) in v0.iter().zip(&grads) {
                    for (a, b) in g.iter_mut().zip(j) {
                        *a += 2.0 * r * b;
                    }
                }
                let hv = |v: &[f64]| {
                    let mut out = vec![0.0; v.len()];
                    for j in &grads {
                        let c = 2.0 * dot(j, v);
                        for (a, b) in out.iter_mut().zip(j) {
                            *a += c * b;
                        }
                    }
                    out
                };
                let s = trsbox(&g, &sl, &su, delta, &hv, ev.cancel)?;
                Ok(Some(Move { gain: -s.change, less_v: 0.0, left: 0.0, flat: false, d: back(&s.d), sound: true }))
            }
            Goal::Constrained { ineq } => {
                // A cancelled projection finds no point; without this the step would be 0 and count as finished.
                let hit = Cell::new(false);
                let ask = || {
                    hit.set(hit.get() || (ev.cancel)());
                    hit.get()
                };
                let (d, sound) = constrained_step(&grads, &v0, ineq, &sl, &su, delta, &ask);
                if hit.get() {
                    return Err(Status::Cancelled);
                }
                let after: Vec<f64> = (1..v0.len()).map(|k| v0[k] + dot(&grads[k], &d)).collect();
                let less_f = -dot(&grads[0], &d);
                let left = violation(ineq, &after);
                let less_v = violation(ineq, &v0[1..]) - left;
                if less_v > 0.0 && less_f < 0.0 {
                    let need = -less_f / less_v;
                    if self.mu < 1.5 * need && need.is_finite() {
                        self.mu = 2.0 * need;
                        if self.select() {
                            return Ok(None);
                        }
                    }
                }
                // f + mu * violation with mu = 0 and a flat model of f would call the step useless while a constraint is broken.
                let flat = self.mu == 0.0 && less_f == 0.0 && less_v > 0.0;
                let gain = if flat { less_v } else { less_f + self.mu * less_v };
                Ok(Some(Move { gain, less_v, left, flat, d: back(&d), sound }))
            }
        }
    }

    /// Decrease of the violation from p[0] to q.
    fn drop(&self, q: &Point) -> f64 {
        match self.goal {
            Goal::Constrained { ineq } => violation(ineq, &self.p[0].v[1..]) - violation(ineq, &q.v[1..]),
            Goal::Squares => 0.0,
        }
    }

    /// The step to q brings a broken constraint closer, as predicted, but f rose by so much that q is not better.  The model
    /// of f did not show this, so the penalty parameter is raised from the values themselves.  None: this is not the case;
    /// else whether q is better now (not if the parameter needed is beyond the range).
    fn insist(&mut self, q: &Point, mv: &Move) -> Option<bool> {
        let drop = self.drop(q);
        if !(mv.left > 1e-3 * mv.less_v && drop >= 0.1 * mv.less_v && drop > 0.0) {
            return None;
        }
        let mu = 2.0 * ((q.f - self.p[0].f) / drop);
        if !mu.is_finite() {
            return Some(false);
        }
        self.mu = self.mu.max(mu);
        Some(self.less(q, &self.p[0]))
    }

    /// The step d to q lowers the merit, but the violation rose, by more than a fifth of the most that the model of the constraint
    /// now broken worst can change over the length of d.  The models never ask for this, so they are wrong at this length (a curved
    /// constraint) and f alone must not decide: the penalty parameter is raised to twice the ratio of the two changes, which
    /// makes q worse than p[0].  Smaller rises are normal along a curved boundary; raising it for them spoils the search.
    fn overshoot(&mut self, q: &Point, d: &[f64]) {
        let Goal::Constrained { ineq } = self.goal else { return };
        let rise = -self.drop(q);
        if !(rise > 0.0 && self.less(q, &self.p[0])) {
            return;
        }
        let worst = violation(ineq, &q.v[1..]);
        let Some(k) = (1..q.v.len()).find(|&k| q.v[k].abs() == worst && (k > ineq || q.v[k] < 0.0)) else { return };
        let unit = exponent(d);
        let mu = 2.0 * ((self.p[0].f - q.f) / rise);
        if rise > 0.2 * norm(&self.gradient(k, unit)) * shifted(norm(d), -unit) && mu.is_finite() {
            self.mu = self.mu.max(mu);
        }
    }

    /// Algorithm 5.5: lower the penalty parameter when the radius is lowered.
    fn relax(&mut self) {
        let Goal::Constrained { ineq } = self.goal else { return };
        let range = |k: usize, s: f64| {
            self.p.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), q| (a.min(s * q.v[k]), b.max(s * q.v[k])))
        };
        let mut least = f64::INFINITY;
        for k in 1..self.p[0].v.len() {
            // In the form c <= 0; an equation counts as two inequalities.
            let signs: &[f64] = if k <= ineq { &[-1.0] } else { &[-1.0, 1.0] };
            for &s in signs {
                let (lo, hi) = range(k, s);
                if lo < 2.0 * hi {
                    least = least.min(hi - lo.min(0.0));
                }
            }
        }
        if least == f64::INFINITY {
            self.mu = 0.0;
        } else if least > 0.0 {
            let (lo, hi) = range(0, 1.0);
            self.mu = self.mu.min((hi - lo) / least);
        }
    }

    /// The point to replace to improve the geometry, if any: one that is too far away, or one whose
    /// height over the opposite face is small.
    fn weak(&self, delta: f64) -> Option<usize> {
        let mut far = (0, 2.1 * delta);
        let mut flat = (0, 0.25 * delta / (self.n as f64).sqrt());
        for j in 1..=self.n {
            let d = dist(&self.p[j].x, &self.p[0].x);
            if d > far.1 {
                far = (j, d);
            }
            let h = 1.0 / norm(&self.inv[j - 1]);
            if h < flat.1 {
                flat = (j, h);
            }
        }
        if far.0 > 0 {
            Some(far.0)
        } else if flat.0 > 0 {
            Some(flat.0)
        } else {
            None
        }
    }

    /// Replace p[j] by a point at distance <= delta where its Lagrange function is as large as the
    /// box allows.  False if f is not finite at all points tried.
    fn improve(&mut self, ev: &mut Ev<'_>, j: usize, delta: f64) -> Result<bool, Stop> {
        let (sl, su) = self.box_around(ev);
        let l = self.inv[j - 1].clone();
        let m: Vec<f64> = l.iter().map(|v| -v).collect();
        let (a, b) = (linear_ball_box(&m, &sl, &su, delta), linear_ball_box(&l, &sl, &su, delta));
        let (va, vb) = (dot(&l, &a), -dot(&l, &b));
        let tries = if va > vb || (va == vb && self.promising(&a, &b, ev.cancel)) { [a, b] } else { [b, a] };
        for k in 0..20 {
            for d in &tries {
                let t = 0.5f64.powi(k);
                let x: Vec<f64> = self.p[0].x.iter().zip(d).map(|(p, q)| p + t * q).collect();
                if x == self.p[0].x {
                    continue;
                }
                if let Some(q) = self.evaluate(ev, x)? {
                    self.p[j] = q;
                    return Ok(true);
                }
            }
        }
        Ok(false)
    }

    /// Is the model lower at a than at b?
    fn promising(&self, a: &[f64], b: &[f64], cancel: &dyn Fn() -> bool) -> bool {
        match self.goal {
            Goal::Constrained { .. } => {
                let g = self.gradient(0, exponent(a).max(exponent(b)));
                dot(&g, a) <= dot(&g, b)
            }
            Goal::Squares => {
                let mut g = vec![0.0; self.n];
                for k in 0..self.p[0].v.len() {
                    if cancel() {
                        break;
                    }
                    let c = self.p[0].v[k];
                    for (p, q) in g.iter_mut().zip(self.gradient(k, 0)) {
                        *p += c * q;
                    }
                }
                dot(&g, a) <= dot(&g, b)
            }
        }
    }

    /// Take the new point into the simplex if that keeps it well shaped or if the point is better.
    fn insert(&mut self, q: Point, d: &[f64], delta: f64, better: bool) {
        let lam: Vec<f64> = self.inv.iter().map(|l| dot(l, d)).collect();
        let first = 1.0 - lam.iter().sum::<f64>();
        let mut best = (usize::MAX, 0.0, 0.0);
        for j in 0..=self.n {
            if j == 0 && !better {
                continue;
            }
            let l = if j == 0 { first } else { lam[j - 1] };
            let far = dist(&self.p[j].x, if better { &q.x } else { &self.p[0].x }) / delta;
            let score = l.abs() * (far * far).max(1.0);
            if score > best.1 {
                best = (j, score, l.abs());
            }
        }
        if best.0 != usize::MAX && (better || best.2 >= 0.5) {
            self.p[best.0] = q;
        }
    }

    fn run(&mut self, ev: &mut Ev<'_>, rho0: f64, end: f64) -> Result<Status, Stop> {
        let (mut rho, mut delta) = (rho0, rho0);
        ev.radius = rho;
        if !self.build(ev, rho)? {
            return Ok(Status::Stalled);
        }
        let mut polish = 0;
        loop {
            if ev.iters > 0 {
                ev.watched()?;
            }
            ev.next_iter()?;
            ev.radius = rho;
            self.select();
            let values: Vec<f64> = self.p.iter().map(|q| q.f).collect();
            if ev.is_noise(&values) {
                return Ok(Status::NoiseLevel);
            }
            if !self.invert(ev.cancel) {
                if (ev.cancel)() {
                    return Err(Status::Cancelled);
                }
                ev.restarts += 1;
                if ev.restarts > 20 || !self.build(ev, delta)? {
                    return Ok(Status::Stalled);
                }
                continue;
            }
            let Some(mv) = self.step(ev, delta)? else { continue };
            // In exact arithmetic |d| <= delta.  A length above it by rounding would never count as a step of length rho: the work for
            // this rho would not end, and the same point would be evaluated for ever.
            let len = norm(&mv.d).min(delta);
            if !len.is_finite() || !mv.gain.is_finite() {
                return Ok(Status::Stalled);
            }
            let weak = if polish < 2 * self.n + 2 { self.weak(delta) } else { None };
            let mut finished = false;
            let mut repair = false;
            // The models have a full step, which can only be towards a lower violation if it has no gain, but it was not taken:
            // the penalty parameter needed is beyond the range.
            let mut open = false;
            if len < 0.5 * rho || !(mv.gain > 0.0) {
                delta = if 0.5 * delta <= 1.5 * rho { rho } else { 0.5 * delta };
                repair = weak.is_some();
                finished = !repair && delta <= rho;
                open = len >= 0.5 * rho;
            } else {
                let x: Vec<f64> = self.p[0].x.iter().zip(&mv.d).map(|(a, b)| a + b).collect();
                match self.evaluate(ev, x)? {
                    None => {
                        // Not finite: outside the domain, so only the radius changes.
                        let short = (0.5 * delta).min(0.5 * len);
                        delta = if short <= 1.5 * rho { rho } else { short };
                        repair = weak.is_some();
                        finished = !repair && len <= rho;
                    }
                    Some(q) => {
                        self.overshoot(&q, &mv.d);
                        let gain = match self.rise(&self.p[0], &q) {
                            // Only the sign of a change of f can be compared with a gain in the violation.
                            g if mv.flat && g < 0.0 => -mv.gain,
                            _ if mv.flat => self.drop(&q),
                            g => g,
                        };
                        let ratio = gain / mv.gain;
                        let old = delta;
                        delta = next_delta(ratio, delta, len, rho);
                        let mut better = self.less(&q, &self.p[0]);
                        if !better && ratio < 0.1 && weak.is_none() && len.max(delta) <= rho {
                            if let Some(b) = self.insist(&q, &mv) {
                                (better, open) = (b, !b);
                            }
                        }
                        if better {
                            polish = 0;
                        }
                        self.insert(q, &mv.d, old, better);
                        if ratio < 0.1 {
                            repair = weak.is_some();
                            finished = !repair && !better && len.max(delta) <= rho;
                        }
                    }
                }
            }
            if repair {
                self.select();
                if self.invert(ev.cancel) {
                    if let Some(j) = self.weak(delta) {
                        polish += 1;
                        if !self.improve(ev, j, delta)? {
                            return Ok(Status::Stalled);
                        }
                    }
                }
            }
            if finished {
                if rho <= end {
                    if len < 0.5 * rho && len > 0.0 {
                        let mut x: Vec<f64> = self.p[0].x.iter().zip(&mv.d).map(|(a, b)| a + b).collect();
                        ev.at(&mut x)?;
                    }
                    let left = match self.goal {
                        Goal::Constrained { ineq } => violation(ineq, &self.p[0].v[1..]),
                        Goal::Squares => 0.0,
                    };
                    open |= ev.strays(&self.p[0].x, left, rho);
                    return Ok(if mv.sound && !open && ev.resolved(&self.p[0].x, rho) { Status::Converged } else { Status::Stalled });
                }
                let next = next_rho(rho, end);
                delta = (0.5 * rho).max(next);
                rho = next;
                polish = 0;
                self.relax();
            }
        }
    }
}

/// The step for linear models of f and of the constraints: first the least violation t* that can be
/// reached inside the box and the ball, then the least f among the points of violation t*.  False with it: a
/// projection failed and the second stage is missing.
fn constrained_step(
    grads: &[Vec<f64>],
    v0: &[f64],
    ineq: usize,
    sl: &[f64],
    su: &[f64],
    delta: f64,
    cancel: &dyn Fn() -> bool,
) -> (Vec<f64>, bool) {
    let n = sl.len();
    // Rows a.d <= b + t w with unit a; w = 0 for the bounds, which are never relaxed.
    let (mut a, mut b, mut w): (Vec<Vec<f64>>, Vec<f64>, Vec<f64>) = (Vec::new(), Vec::new(), Vec::new());
    let mut top = 0.0f64;
    let mut push = |g: &[f64], s: f64, c: f64| {
        // s (c + g.d) >= 0
        let l = norm(g);
        top = top.max(-s * c);
        if l > 0.0 && l.is_finite() {
            a.push(g.iter().map(|x| -s * x / l).collect());
            b.push(s * c / l);
            w.push(1.0 / l);
        }
    };
    for k in 1..v0.len() {
        push(&grads[k], 1.0, v0[k]);
        if k > ineq {
            push(&grads[k], -1.0, v0[k]);
        }
    }
    for i in 0..n {
        for (lim, s) in [(su[i], 1.0), (-sl[i], -1.0)] {
            if lim < delta {
                let mut e = vec![0.0; n];
                e[i] = s;
                a.push(e);
                b.push(lim);
                w.push(0.0);
            }
        }
    }
    let zero = vec![0.0; n];
    let near = |p: &[f64], t: f64| {
        let rhs: Vec<f64> = b.iter().zip(&w).map(|(b, w)| b + t * w).collect();
        project(p, &a, &rhs, cancel)
    };
    // The shortest point of violation <= t gets shorter as t grows; find t with length delta.
    let mut t = 0.0;
    let mut base = near(&zero, 0.0);
    if base.as_ref().is_none_or(|d| norm(d) > delta) {
        let far = 1e3 * delta;
        let g0 = base.as_ref().map_or(far, |d| norm(d)) - delta;
        let mut g = |t: f64| Some(near(&zero, t).map_or(far, |d| norm(&d)) - delta);
        t = root(0.0, g0, top, -delta, 1e-9 * delta, &mut g).unwrap_or(top);
        base = near(&zero, t);
    }
    let base = base.unwrap_or(zero);
    let g = &grads[0];
    let gg = norm(g);
    if !(gg > 0.0) || !gg.is_finite() {
        return (base, true);
    }
    // The point nearest to -s g among the points of violation <= t minimises f for its own length.
    let t = t * (1.0 + 1e-12);
    let at = |s: f64| {
        let p: Vec<f64> = g.iter().map(|x| -s * x / gg).collect();
        near(&p, t)
    };
    let mut s = (delta - norm(&base)).max(0.0);
    if s <= 1e-9 * delta {
        return (base, true);
    }
    let Some(mut d) = at(s) else { return (base, false) };
    // Its length is at most |base| + s; more than rounding above delta means the projection failed.
    if norm(&d) > delta * (1.0 + 1e-9) {
        return (base, false);
    }
    for _ in 0..40 {
        let next = 4.0 * s;
        let Some(e) = at(next) else { break };
        let len = norm(&e);
        if len > delta {
            // |d| <= |base| + s = delta but for rounding.  With a value above 0 at both ends `root` would return the far one.
            let mut h = |q: f64| at(q).map(|e| norm(&e) - delta);
            if let Some(r) = root(s, (norm(&d) - delta).min(0.0), next, len - delta, 1e-9 * delta, &mut h) {
                if let Some(e) = at(r) {
                    d = e;
                }
            }
            break;
        }
        let same = dist(&d, &e) <= 1e-12 * delta;
        d = e;
        s = next;
        if same {
            break;
        }
    }
    (d, true)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// c = 1 + d_1 >= 0 leaves (-1, 0) as the best step for f = d_1 in the ball of radius 2; without projections
    /// (here cancelled) the step is 0 and must be marked.
    #[test]
    fn a_failed_projection_is_marked() {
        let (g, far) = ([vec![1.0, 0.0], vec![1.0, 0.0]], [9.0, 9.0]);
        let (d, sound) = constrained_step(&g, &[5.0, 1.0], 1, &[-9.0, -9.0], &far, 2.0, &|| false);
        assert!(sound && (d[0] + 1.0).abs() < 1e-9 && d[1].abs() < 1e-9);
        let (_, sound) = constrained_step(&g, &[5.0, -1.0], 1, &[-9.0, -9.0], &far, 2.0, &|| true);
        assert!(!sound);
    }
}
