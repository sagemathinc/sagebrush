//! Checked input, evaluation with counts and limits, derivatives, the final report.

use crate::la::{all_finite, band_bytes, norm2, Cancel, Jac};
use crate::sparse::{color_columns, Pattern, Plan};
use crate::{Counts, Derivative, Error, EvalError, Method, Options, Problem, Solution, Status, StepKind, TraceRow};
use std::rc::Rc;

/// Why a solver stops before its own end.
#[derive(Debug)]
pub(crate) enum Halt {
    Error(Error),
    Limit,
}

impl From<Error> for Halt {
    fn from(e: Error) -> Self {
        Halt::Error(e)
    }
}

/// A point with F there.
#[derive(Clone, Debug)]
pub(crate) struct Point {
    pub x: Vec<f64>,
    pub f: Vec<f64>,
    /// F / typf
    pub fs: Vec<f64>,
    /// 2-norm and largest absolute value of `fs`
    pub norm: f64,
    pub res: f64,
}

/// A pattern with its order, and groups of columns that share no row.
pub(crate) type Groups = (Rc<(Pattern, Plan)>, Vec<Vec<usize>>);

pub(crate) struct Ctx<'a> {
    pub p: &'a mut dyn Problem,
    pub o: &'a Options,
    pub cancel: Cancel<'a>,
    pub n: usize,
    pub typx: Vec<f64>,
    pub typf: Vec<f64>,
    pub lower: Vec<f64>,
    pub upper: Vec<f64>,
    /// the pattern with its order, and the groups of columns for differences
    pat: Option<Groups>,
    pub cur: Point,
    pub counts: Counts,
    /// trial points that were not finite: F was not evaluated, but they count for `max_evals`
    skipped: usize,
    /// `Problem::accepted` asked to stop
    aborted: bool,
    /// operations since `cancel` was asked
    work: usize,
    pub iterations: usize,
    pub trace: Vec<TraceRow>,
    pub error_estimate: Option<f64>,
    pub condition: Option<f64>,
}

fn scales(t: &[f64], n: usize) -> Result<Vec<f64>, Error> {
    if t.is_empty() {
        return Ok(vec![1.0; n]);
    }
    if t.len() != n {
        return Err(Error::InvalidInput("typx and typf must have n entries"));
    }
    if t.iter().any(|v| !(v.is_normal() && *v > 0.0)) {
        return Err(Error::InvalidInput("typical sizes must be positive and finite"));
    }
    Ok(t.to_vec())
}

fn bound(t: &[f64], n: usize, none: f64) -> Result<Vec<f64>, Error> {
    if t.is_empty() {
        return Ok(vec![none; n]);
    }
    if t.len() != n || t.iter().any(|v| v.is_nan() || *v == -none) {
        return Err(Error::InvalidInput("bounds must have n entries, lower < inf, upper > -inf, no NaN"));
    }
    Ok(t.to_vec())
}

impl<'a> Ctx<'a> {
    pub(crate) fn new(
        p: &'a mut dyn Problem,
        x0: &[f64],
        o: &'a Options,
        cancel: Cancel<'a>,
    ) -> Result<Ctx<'a>, Error> {
        let bad = |t| Err(Error::InvalidInput(t));
        let n = x0.len();
        if n == 0 || !all_finite(x0) {
            return bad("x0 must have at least one entry, all finite");
        }
        let nonneg = |v: f64| v >= 0.0 && v.is_finite();
        if ![o.tol_f, o.tol_x, o.tol_g].into_iter().all(nonneg) {
            return bad("tolerances must be finite and not negative");
        }
        if !(o.trust_factor > 0.0 && o.trust_factor.is_finite()) {
            return bad("trust_factor must be positive");
        }
        if o.batch == 0 || o.memory == 0 || o.gmres_m == 0 || o.gmres_cycles == 0 {
            return bad("batch, memory, gmres_m and gmres_cycles must be at least 1");
        }
        let forcing = (0.0..1.0).contains(&o.eta0) && (0.0..1.0).contains(&o.eta_max);
        if !forcing || !(0.0..=1.0).contains(&o.ew_gamma) || !(o.ew_alpha > 1.0 && o.ew_alpha <= 2.0) {
            return bad("forcing terms: eta0, eta_max in [0, 1), ew_gamma in [0, 1], ew_alpha in (1, 2]");
        }
        if !(o.deflation_power >= 1.0 && o.deflation_power <= 16.0 && nonneg(o.deflation_shift)) {
            return bad("deflation: power in [1, 16], shift not negative");
        }
        let (typx, typf) = (scales(&o.typx, n)?, scales(&o.typf, n)?);
        let (lower, upper) = (bound(&o.lower, n, f64::NEG_INFINITY)?, bound(&o.upper, n, f64::INFINITY)?);
        if lower.iter().zip(&upper).any(|(l, u)| l > u) {
            return bad("a lower bound is above its upper bound");
        }
        let has_bounds = !(o.lower.is_empty() && o.upper.is_empty());
        if has_bounds && o.method != Method::NewtonLineSearch {
            return Err(Error::Unsupported("bounds need the method NewtonLineSearch"));
        }
        if !o.deflate.is_empty() {
            if has_bounds || o.method != Method::NewtonLineSearch {
                return Err(Error::Unsupported("deflation needs NewtonLineSearch without bounds"));
            }
            if o.deflate.iter().any(|r| r.len() != n || !all_finite(r)) {
                return bad("deflated solutions must have n finite entries");
            }
            if o.deflate.iter().any(|r| r == x0) {
                return bad("the start is one of the deflated solutions");
            }
        }
        let mut c = Ctx {
            p,
            o,
            cancel,
            n,
            typx,
            typf,
            lower,
            upper,
            pat: None,
            cur: Point { x: x0.to_vec(), f: vec![f64::NAN; n], fs: Vec::new(), norm: f64::NAN, res: f64::NAN },
            counts: Counts::default(),
            skipped: 0,
            aborted: false,
            work: 0,
            iterations: 0,
            trace: Vec::new(),
            error_estimate: None,
            condition: None,
        };
        if o.pattern.as_ref().is_some_and(|p| p.n() != n) {
            return bad("the pattern must have n columns");
        }
        c.fits(c.vectors())?;
        if !c.matrix_free() {
            // the matrix-free methods look at the pattern only if they ever need a Jacobian
            if o.pattern.is_some() {
                c.order()?;
            } else {
                c.fits(c.total(&[dense_bytes(n), c.batch_bytes(n)]))?;
            }
        }
        Ok(c)
    }

    /// The pattern's order, and its colours when differences are asked for. Every size is checked before it is allocated.
    fn order(&mut self) -> Result<(), Error> {
        let o = self.o;
        let (Some(pat), None) = (&o.pattern, &self.pat) else { return Ok(()) };
        let n = self.n;
        let own = pattern_bytes(pat);
        self.fits(self.total(&[own]))?;
        let mut plan = Plan::new(pat, self.cancel)?;
        // Broyden's update fills the band: this method keeps dense factors
        plan.banded &= o.method != Method::Broyden;
        // the matrix-free methods factorise J only in `diagnose`, which asks for this room itself
        let work = if self.matrix_free() { Some(0) } else { factor_bytes(n, &plan) };
        self.fits(self.total(&[own, work]))?;
        // the colouring can be the longest part of all this: only when it is used and the size is known to be allowed
        let mut groups = Vec::new();
        if o.derivative != Derivative::User {
            let (color, k) = color_columns(pat, self.cancel)?;
            self.fits(self.total(&[own, work, self.batch_bytes(k)]))?;
            groups = grouped(&color, k);
        }
        self.pat = Some((Rc::new((pat.clone(), plan)), groups));
        Ok(())
    }

    /// The pattern and groups of columns that share no row of it; `None` without a pattern.
    pub(crate) fn column_groups(&mut self) -> Result<Option<Groups>, Error> {
        let Some((p, groups)) = &self.pat else { return Ok(None) };
        if !groups.is_empty() {
            return Ok(Some((p.clone(), groups.clone())));
        }
        let (color, k) = color_columns(&p.0, self.cancel)?;
        Ok(Some((p.clone(), grouped(&color, k))))
    }

    fn matrix_free(&self) -> bool {
        matches!(self.o.method, Method::BroydenLimited | Method::NewtonKrylov)
    }

    fn fits(&self, bytes: Option<usize>) -> Result<(), Error> {
        match bytes {
            Some(b) if b <= self.o.max_memory => Ok(()),
            _ => Err(Error::TooLarge),
        }
    }

    /// Bytes for the vectors that a method keeps, without matrices.
    fn vectors(&self) -> Option<usize> {
        let o = self.o;
        let (count, more) = match o.method {
            Method::BroydenLimited => (o.memory.checked_mul(2)?.checked_add(20)?, 0),
            Method::NewtonKrylov => {
                let m = o.gmres_m.min(self.n);
                (m.checked_add(23)?, m.checked_mul(m)?.checked_mul(16)?)
            }
            _ => (40, 0),
        };
        self.n.checked_mul(count)?.checked_mul(8)?.checked_add(more)
    }

    /// The points handed to `f_columns` and their values, for differences in `columns` groups.
    fn batch_bytes(&self, columns: usize) -> Option<usize> {
        if self.o.derivative == Derivative::User {
            return Some(0);
        }
        self.o.batch.min(columns).checked_mul(16)?.checked_mul(self.n)
    }

    /// The vectors and `parts` together.
    fn total(&self, parts: &[Option<usize>]) -> Option<usize> {
        parts.iter().try_fold(self.vectors()?, |t, p| t.checked_add((*p)?))
    }

    pub(crate) fn bounded(&self) -> bool {
        !(self.o.lower.is_empty() && self.o.upper.is_empty())
    }

    fn may_evaluate(&mut self, k: usize) -> Result<(), Halt> {
        if self.aborted {
            return Err(Error::Aborted.into());
        }
        if (self.cancel)() {
            return Err(Error::Cancelled.into());
        }
        self.work = 0;
        if self.counts.f.saturating_add(self.skipped).saturating_add(k) > self.o.max_evals {
            return Err(Halt::Limit);
        }
        self.counts.f += k;
        Ok(())
    }

    /// To be called in long loops with the operations done: asks `cancel` after every 2^22.
    pub(crate) fn worked(&mut self, operations: usize) -> Result<(), Error> {
        self.work = self.work.saturating_add(operations);
        if self.work >= 1 << 22 {
            self.work = 0;
            if (self.cancel)() {
                return Err(Error::Cancelled);
            }
        }
        Ok(())
    }

    /// F at x; `None` when it, or x, is not finite. `cancel` is asked and the limit holds in both cases.
    pub(crate) fn eval(&mut self, x: Vec<f64>) -> Result<Option<Point>, Halt> {
        self.may_evaluate(1)?;
        if !all_finite(&x) {
            self.counts.f -= 1;
            self.skipped += 1;
            return Ok(None);
        }
        let mut f = vec![f64::NAN; self.n];
        if !callback(self.p.f(&x, &mut f), "f")? || !all_finite(&f) {
            return Ok(None);
        }
        let fs: Vec<f64> = f.iter().zip(&self.typf).map(|(a, t)| a / t).collect();
        let norm = norm2(&fs);
        let res = fs.iter().fold(0.0f64, |m, v| m.max(v.abs()));
        Ok(norm.is_finite().then_some(Point { x, f, fs, norm, res }))
    }

    pub(crate) fn start(&mut self, x0: &[f64]) -> Result<(), Halt> {
        let mut x = x0.to_vec();
        self.project(&mut x);
        self.cur.x = x.clone();
        if let Some(p) = self.eval(x)? {
            self.cur = p;
            self.log(StepKind::Start, 0.0, 0.0);
        }
        Ok(())
    }

    /// False when F was not finite at the start.
    pub(crate) fn started(&self) -> bool {
        self.cur.norm.is_finite()
    }

    pub(crate) fn project(&self, x: &mut [f64]) {
        for ((v, l), u) in x.iter_mut().zip(&self.lower).zip(&self.upper) {
            *v = v.max(*l).min(*u);
        }
    }

    pub(crate) fn log(&mut self, kind: StepKind, step: f64, control: f64) {
        if self.trace.len() < self.o.trace_max {
            let (iteration, residual, evaluations) = (self.iterations, self.cur.res, self.counts.f);
            self.trace.push(TraceRow { iteration, kind, residual, step, control, evaluations });
        }
    }

    /// max |b_i - a_i| / max(|b_i|, typx_i); infinity when b is not finite
    pub(crate) fn rel_step(&self, a: &[f64], b: &[f64]) -> f64 {
        if !all_finite(b) {
            return f64::INFINITY;
        }
        let it = a.iter().zip(b).zip(&self.typx);
        it.fold(0.0f64, |m, ((a, b), t)| m.max((b - a).abs() / b.abs().max(*t)))
    }

    /// Takes the step to `q`. True when the step is not longer than tol_x.
    pub(crate) fn accept(&mut self, q: Point, kind: StepKind, control: f64) -> bool {
        let step = self.rel_step(&self.cur.x, &q.x);
        self.iterations += 1;
        self.cur = q;
        self.log(kind, step, control);
        self.aborted |= self.p.accepted(&self.cur.x, &self.cur.f, control).is_err();
        step <= self.o.tol_x
    }

    /// The unscaled direction typx * s.
    pub(crate) fn unscale(&self, s: &[f64]) -> Vec<f64> {
        s.iter().zip(&self.typx).map(|(a, t)| a * t).collect()
    }

    /// The point x + h for the difference in variable j. It keeps the bounds; h is what subtraction gives.
    fn neighbour(&self, x: f64, j: usize) -> f64 {
        let h = f64::EPSILON.sqrt() * x.abs().max(self.typx[j]);
        let h = if x < 0.0 { -h } else { h };
        let (l, u) = (self.lower[j].max(-f64::MAX), self.upper[j].min(f64::MAX));
        let inside = |y: &f64| *y >= l && *y <= u;
        let nearest = if u - x >= x - l { u } else { l };
        [x + h, x - h].into_iter().find(inside).unwrap_or(nearest)
    }

    /// The scaled Jacobian at `at`; `None` when it is not finite.
    pub(crate) fn jac(&mut self, at: &Point) -> Result<Option<Jac>, Halt> {
        Ok(self.raw_jac(at)?.and_then(|mut j| {
            j.scale(&self.typf, &self.typx);
            j.finite().then_some(j)
        }))
    }

    fn raw_jac(&mut self, at: &Point) -> Result<Option<Jac>, Halt> {
        self.order()?;
        self.counts.jacobians += 1;
        let n = self.n;
        let (mut j, groups) = match &self.pat {
            Some((pat, g)) => (Jac::Sparse { pat: pat.clone(), val: vec![0.0; pat.0.len()] }, g.clone()),
            None => (Jac::Dense { n, a: vec![0.0; n * n] }, Vec::new()),
        };
        let pat = self.pat.as_ref().map(|p| p.0.clone());
        let colors = if pat.is_some() { groups.len() } else { n };
        let ok = match self.o.derivative {
            Derivative::User => {
                if (self.cancel)() {
                    return Err(Error::Cancelled.into());
                }
                let out = match &mut j {
                    Jac::Dense { a, .. } => a,
                    Jac::Sparse { val, .. } => val,
                };
                callback(self.p.jacobian(&at.x, out), "jacobian")?
            }
            _ => {
                self.counts.colors = colors;
                let member = |g: usize| if pat.is_some() { groups[g].clone() } else { vec![g] };
                let mut ok = true;
                let mut g = 0;
                while g < colors && ok {
                    let k = self.o.batch.min(colors - g);
                    let sets: Vec<Vec<usize>> = (g..g + k).map(member).collect();
                    ok = self.differences(at, &sets, &mut j, pat.as_ref().map(|p| &p.0))?;
                    g += k;
                }
                ok
            }
        };
        Ok((ok && j.finite()).then_some(j))
    }

    /// The local-minimum test of the matrix-free methods: forms J once.
    pub(crate) fn diagnose(&mut self) -> Result<bool, Halt> {
        let n = self.n;
        if n > self.o.diagnose_max_n {
            return Ok(false);
        }
        // without the room for J, its factors, the pattern and the differences the test is left out
        match self.order() {
            Err(Error::TooLarge) => return Ok(false),
            r => r?,
        }
        let parts = match (&self.pat, &self.o.pattern) {
            (Some((p, groups)), Some(pat)) => [pattern_bytes(pat), factor_bytes(n, &p.1), self.batch_bytes(groups.len())],
            _ => [Some(0), dense_bytes(n), self.batch_bytes(n)],
        };
        if self.fits(self.total(&parts)).is_err() {
            return Ok(false);
        }
        let at = self.cur.clone();
        let j = self.jac(&at)?;
        let Some(j) = j else { return Ok(false) };
        let g = crate::newton::gradient(self, &j);
        crate::newton::minimum(self, &j, &g)
    }

    fn count_jac(&mut self, k: usize) -> Result<(), Halt> {
        self.may_evaluate(k)?;
        self.counts.f_for_jacobian += k;
        Ok(())
    }

    /// Fills the columns in `sets` (one evaluation per set). False: not finite.
    fn differences(
        &mut self,
        at: &Point,
        sets: &[Vec<usize>],
        out: &mut Jac,
        pat: Option<&Pattern>,
    ) -> Result<bool, Halt> {
        let n = self.n;
        let mut store = |js: &[usize], d: &dyn Fn(usize, usize) -> f64| {
            for &j in js {
                let c = out.column_mut(j);
                match pat {
                    None => c.iter_mut().enumerate().for_each(|(i, v)| *v = d(i, j)),
                    Some(p) => c.iter_mut().zip(&p.rows()[p.range(j)]).for_each(|(v, &i)| *v = d(i, j)),
                }
            }
        };
        if self.o.derivative == Derivative::Complex {
            let (mut re, mut im) = (vec![0.0; n], vec![0.0; n]);
            for js in sets {
                self.count_jac(1)?;
                let mut dir = vec![0.0; n];
                js.iter().for_each(|&j| dir[j] = at.x[j].abs().max(self.typx[j]) * 2f64.powi(-66));
                re.fill(f64::NAN);
                im.fill(f64::NAN);
                if !callback(self.p.f_complex(&at.x, &dir, &mut re, &mut im), "f_complex")? {
                    return Ok(false);
                }
                store(js, &|i, j| im[i] / dir[j]);
            }
            return Ok(true);
        }
        let k = sets.len();
        let mut xs = at.x.repeat(k);
        let mut h = vec![0.0; n];
        for (js, x) in sets.iter().zip(xs.chunks_exact_mut(n)) {
            for &j in js {
                x[j] = self.neighbour(at.x[j], j);
                h[j] = x[j] - at.x[j];
            }
        }
        let mut fx = vec![f64::NAN; n * k];
        self.count_jac(k)?;
        if !callback(self.p.f_columns(&xs, k, &mut fx), "f_columns")? {
            fx.fill(f64::NAN);
        }
        // a variable with l = u cannot move: its column is unknown and set to 0
        let quotient = |fx: &[f64], h: &[f64], i: usize, j: usize| if h[j] == 0.0 { 0.0 } else { (fx[i] - at.f[i]) / h[j] };
        for ((js, x), fx) in sets.iter().zip(xs.chunks_exact_mut(n)).zip(fx.chunks_exact_mut(n)) {
            if !all_finite(fx) {
                // the other side for the variables whose rows are not finite; the rest of the group stays
                let mut side = h.clone();
                let first = x.to_vec();
                let turn = |j: usize| match pat {
                    Some(p) if js.len() > 1 => p.rows()[p.range(j)].iter().any(|&i| !fx[i].is_finite()),
                    _ => true,
                };
                let turned: Vec<usize> = js.iter().copied().filter(|&j| turn(j)).collect();
                if !(self.turn(at, &turned, x, &mut side) && self.again(x, fx)?) {
                    if js.len() == 1 {
                        return Ok(false);
                    }
                    // one variable at a time, each with the side it needs
                    for &j in js {
                        let mut x = at.x.clone();
                        x[j] = first[j];
                        side[j] = h[j];
                        if !self.again(&x, fx)? && !(self.turn(at, &[j], &mut x, &mut side) && self.again(&x, fx)?) {
                            return Ok(false);
                        }
                        store(&[j], &|i, j| quotient(fx, &side, i, j));
                    }
                    continue;
                }
                store(js, &|i, j| quotient(fx, &side, i, j));
                continue;
            }
            store(js, &|i, j| quotient(fx, &h, i, j));
        }
        Ok(true)
    }

    /// Moves the variables `js` of the point `x` to the other side of `at`. False: a bound or the largest double is in the way.
    fn turn(&self, at: &Point, js: &[usize], x: &mut [f64], h: &mut [f64]) -> bool {
        for &j in js {
            let y = at.x[j] - h[j];
            if y < self.lower[j] || y > self.upper[j] || !y.is_finite() {
                return false;
            }
            h[j] = y - at.x[j];
            x[j] = y;
        }
        true
    }

    /// One more evaluation for a difference. False: not finite.
    fn again(&mut self, x: &[f64], fx: &mut [f64]) -> Result<bool, Halt> {
        self.count_jac(1)?;
        fx.fill(f64::NAN);
        Ok(callback(self.p.f(x, fx), "f")? && all_finite(fx))
    }

    /// Some column of a difference Jacobian is unknown because its variable has l = u (as doubles).
    fn stuck(&self) -> bool {
        self.o.derivative == Derivative::Forward && self.lower.iter().zip(&self.upper).any(|(l, u)| l.max(-f64::MAX) == u.min(f64::MAX))
    }

    pub(crate) fn full_jacobian(&mut self, x: &[f64]) -> Result<(Option<Vec<f64>>, Counts), Error> {
        let n = self.n;
        if x.iter().zip(&self.lower).zip(&self.upper).any(|((x, l), u)| x < l || x > u) {
            return Err(Error::InvalidInput("x is outside the bounds"));
        }
        if self.stuck() {
            return Err(Error::InvalidInput("no difference is possible for a variable with equal bounds"));
        }
        self.fits(self.total(&[n.checked_mul(n).and_then(|t| t.checked_mul(24)), self.batch_bytes(n)]))?;
        let mut run = || -> Result<Option<Vec<f64>>, Halt> {
            let Some(at) = self.eval(x.to_vec())? else { return Ok(None) };
            let Some(j) = self.raw_jac(&at)? else { return Ok(None) };
            let mut out = vec![0.0; n * n];
            match j {
                Jac::Dense { a, .. } => out = a,
                Jac::Sparse { pat, val } => {
                    for (k, c) in out.chunks_exact_mut(n).enumerate() {
                        pat.0.range(k).for_each(|t| c[pat.0.rows()[t]] = val[t]);
                    }
                }
            }
            Ok(Some(out))
        };
        match run() {
            Ok(j) => Ok((j, self.counts)),
            Err(Halt::Error(e)) => Err(e),
            Err(Halt::Limit) => Err(Error::InvalidInput("max_evals is too small for one Jacobian")),
        }
    }

    /// max_i |(J^-1 F)_i| in the units of x and the condition estimate, from J at the current point.
    pub(crate) fn estimate(&mut self, j: &Jac) -> Result<(), Halt> {
        let q = j.factor(None, self.cancel)?;
        let c = q.condition(self.n, j.norm1());
        self.condition = Some(c);
        self.error_estimate = if singular(c, self.n) {
            None
        } else {
            q.solve(&self.cur.fs).map(|s| self.unscale(&s).iter().fold(0.0, |m, v| v.abs().max(m)))
        };
        Ok(())
    }

    pub(crate) fn finish(mut self, run: Result<Status, Halt>) -> Result<Solution, Error> {
        if self.aborted {
            return Err(Error::Aborted);
        }
        let mut limit = false;
        let status = match run {
            Ok(s) => s,
            Err(Halt::Error(e)) => return Err(e),
            Err(Halt::Limit) => {
                limit = true;
                Status::EvaluationLimit
            }
        };
        if self.started() && self.o.final_jacobian && !self.matrix_free() && !limit {
            let at = self.cur.clone();
            self.error_estimate = None;
            self.condition = None;
            let r = match self.jac(&at) {
                Ok(Some(j)) => self.estimate(&j),
                r => r.map(|_| ()),
            };
            if let Err(Halt::Error(e)) = r {
                return Err(e);
            }
        }
        if self.stuck() {
            // J has an unknown column
            self.error_estimate = None;
            self.condition = None;
        }
        let Point { x, f, res, .. } = self.cur;
        let at_bound = x.iter().zip(&self.lower).zip(&self.upper).any(|((x, l), u)| x == l || x == u);
        Ok(Solution {
            x,
            f,
            residual: res,
            status,
            at_bound,
            error_estimate: self.error_estimate,
            condition: self.condition,
            iterations: self.iterations,
            counts: self.counts,
            trace: self.trace,
        })
    }
}

/// Singular to working precision: the condition number is above 0.1 / (n eps), but never below 4.5e12, the value for n = 100.
/// A plain second difference has the condition number n^2 / 2, which is above 0.1 / (n eps) from n = 97 000 on.
pub(crate) fn singular(condition: f64, n: usize) -> bool {
    !(condition <= 0.1 / (n.min(100) as f64 * f64::EPSILON))
}

/// Copies of the pattern and its transpose, or values of J beside the copy; the orders.
fn pattern_bytes(p: &Pattern) -> Option<usize> {
    p.len().checked_mul(32)?.checked_add(p.n().checked_mul(120)?)
}

/// The factors for the order `plan`.
fn factor_bytes(n: usize, plan: &Plan) -> Option<usize> {
    if plan.banded {
        band_bytes(n, plan.kl, plan.ku)
    } else {
        dense_bytes(n)
    }
}

/// J, its stacked copy, Q and R, and blocks.
fn dense_bytes(n: usize) -> Option<usize> {
    n.checked_mul(n)?.checked_mul(80)
}

/// The columns of each of k colours.
fn grouped(color: &[usize], k: usize) -> Vec<Vec<usize>> {
    let mut groups = vec![Vec::new(); k];
    color.iter().enumerate().for_each(|(j, &g)| groups[g].push(j));
    groups
}

/// Ok(false): not finite.
pub(crate) fn callback(r: Result<(), EvalError>, what: &'static str) -> Result<bool, Halt> {
    match r {
        Ok(()) => Ok(true),
        Err(EvalError::NotFinite) => Ok(false),
        Err(EvalError::Abort) => Err(Error::Aborted.into()),
        Err(EvalError::Unsupported) => Err(Error::Unsupported(match what {
            "f_complex" => "the problem has no f_complex",
            "jacobian" => "the problem has no jacobian",
            "jv" => "the problem has no jv",
            "precondition" => "the problem has no preconditioner",
            _ => "the problem has no f",
        })
        .into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_point_that_is_not_finite_asks_cancel_and_counts() {
        let mut p = crate::from_fn(|_: &[f64], _: &mut [f64]| panic!("not to be called"));
        let o = Options { max_evals: 2, ..Options::default() };
        let mut asked = 0;
        let mut cancel = || {
            asked += 1;
            asked == 4
        };
        let mut c = Ctx::new(&mut p, &[0.0], &o, &mut cancel).unwrap();
        for _ in 0..2 {
            assert!(matches!(c.eval(vec![f64::INFINITY]), Ok(None)));
        }
        assert!(matches!(c.eval(vec![f64::INFINITY]), Err(Halt::Limit)));
        assert_eq!(c.counts.f, 0);
        assert!(matches!(c.eval(vec![f64::NAN]), Err(Halt::Error(Error::Cancelled))));
    }
}
