//! The user's problem, its derivatives (given or by differences), scaling, slacks and fixed variables.

use crate::{Error, HessianMode, Hooks, Options};

/// Values of the objective.
pub type ScalarFn<'a, E> = Box<dyn FnMut(&[f64]) -> Result<f64, E> + 'a>;
/// Writes a vector (a gradient, constraint values, or Jacobian entries) into the slice.
pub type VecFn<'a, E> = Box<dyn FnMut(&[f64], &mut [f64]) -> Result<(), E> + 'a>;
/// `(x, sigma, w, out)`: writes sigma * hess f(x) + sum_i w_i * hess c_i(x), one triangle, in the pattern's order.
pub type HessFn<'a, E> = Box<dyn FnMut(&[f64], f64, &[f64], &mut [f64]) -> Result<(), E> + 'a>;

/// Positions of the entries of a sparse matrix. A position given twice is summed.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Pattern {
    pub rows: Vec<usize>,
    pub cols: Vec<usize>,
}

impl Pattern {
    pub fn new(rows: Vec<usize>, cols: Vec<usize>) -> Pattern {
        Pattern { rows, cols }
    }
}

/// minimise f(x) subject to cl <= c(x) <= cu, xl <= x <= xu. Infinite sides are allowed, equal sides are
/// equations (for x: the variable is fixed).
pub struct Problem<'a, E> {
    pub xl: Vec<f64>,
    pub xu: Vec<f64>,
    pub cl: Vec<f64>,
    pub cu: Vec<f64>,
    pub f: ScalarFn<'a, E>,
    /// Gradient of f; without it, central differences.
    pub grad: Option<VecFn<'a, E>>,
    /// Constraint values; needed if `cl` is not empty.
    pub c: Option<VecFn<'a, E>>,
    /// Jacobian entries, in the order of `jac_pattern` (none: dense, row by row); without it, central differences.
    pub jac: Option<VecFn<'a, E>>,
    pub jac_pattern: Option<Pattern>,
    /// Hessian of the Lagrangian; without it see [`Options::hessian`].
    pub hess: Option<HessFn<'a, E>>,
    /// One triangle, each pair once (none: dense lower triangle, row by row).
    pub hess_pattern: Option<Pattern>,
    /// Jacobian entries known to be constant (number in the pattern, value): used instead of differences.
    pub jac_known: Vec<(usize, f64)>,
    /// Inequality constraints that hold, strictly, at every iterate; f is called nowhere else but for its differences
    /// (empty: none). Their sides are never relaxed, and the start must be strictly inside them and the bounds.
    pub kept: Vec<bool>,
}

impl<'a, E> Problem<'a, E> {
    /// Only bounds: minimise f(x) subject to xl <= x <= xu.
    pub fn new(xl: Vec<f64>, xu: Vec<f64>, f: ScalarFn<'a, E>) -> Problem<'a, E> {
        Problem { xl, xu, cl: vec![], cu: vec![], f, grad: None, c: None, jac: None, jac_pattern: None, hess: None, hess_pattern: None, jac_known: vec![], kept: vec![] }
    }
    /// Without bounds on x.
    pub fn free(n: usize, f: ScalarFn<'a, E>) -> Problem<'a, E> {
        Problem::new(vec![f64::NEG_INFINITY; n], vec![f64::INFINITY; n], f)
    }
    pub fn grad(mut self, g: VecFn<'a, E>) -> Self {
        self.grad = Some(g);
        self
    }
    pub fn constraints(mut self, cl: Vec<f64>, cu: Vec<f64>, c: VecFn<'a, E>) -> Self {
        self.cl = cl;
        self.cu = cu;
        self.c = Some(c);
        self
    }
    pub fn jac(mut self, pattern: Option<Pattern>, j: VecFn<'a, E>) -> Self {
        self.jac_pattern = pattern;
        self.jac = Some(j);
        self
    }
    pub fn hess(mut self, pattern: Option<Pattern>, h: HessFn<'a, E>) -> Self {
        self.hess_pattern = pattern;
        self.hess = Some(h);
        self
    }
}

/// How often the user's functions were called (calls made for differences included).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Counts {
    pub iterations: usize,
    /// Iterations of these spent in the restoration phase.
    pub restoration_iterations: usize,
    pub f: usize,
    pub grad: usize,
    pub c: usize,
    pub jac: usize,
    pub hess: usize,
    /// Factorisations of the KKT matrix, and solves with them.
    pub factor: usize,
    pub solve: usize,
}

/// Why a run ended early, inside.
pub(crate) enum Halt<E> {
    User(E),
    Cancelled,
    TooLarge,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Hm {
    Exact,
    Fd,
    Dense,
    Limited(usize),
}

/// Pairs of the limited memory form: where more stop saving iterations (measured, RESULTS.md "Limited memory").
pub(crate) const PAIRS: usize = 10;

/// What the interior point method sees: minimise f(w) subject to g(w) = 0, lo <= w <= hi.
pub(crate) trait Inner<E> {
    fn n(&self) -> usize;
    fn m(&self) -> usize;
    fn lo(&self) -> &[f64];
    fn hi(&self) -> &[f64];
    fn jac_pat(&self) -> (Vec<usize>, Vec<usize>);
    /// The Hessian's exactly known part.
    fn hess_pat(&self) -> (Vec<usize>, Vec<usize>);
    /// Leading variables that a quasi-Newton matrix is needed for, and its kind (None: dense).
    fn qn(&self) -> Option<(usize, Option<usize>)>;
    /// Whether the objective's gradient takes part in the quasi-Newton update.
    fn qn_grad(&self) -> bool;
    fn mu_dependent(&self) -> bool;
    fn eval(&mut self, w: &[f64], mu: f64, g: &mut [f64]) -> Result<f64, Halt<E>>;
    fn derivs(&mut self, w: &[f64], mu: f64, grad: &mut [f64], jac: &mut [f64]) -> Result<(), Halt<E>>;
    fn hess(&mut self, w: &[f64], sigma: f64, lam: &[f64], mu: f64, vals: &mut [f64]) -> Result<(), Halt<E>>;
    /// The kept constraints, each with the number of its slack among the variables.
    fn kept(&self) -> &[(usize, usize)] {
        &[]
    }
    /// Make the slack of each kept constraint its value at the point where `eval` was last: the residual is then 0 (that of the
    /// restoration problem q - p).
    fn settle(&mut self, _w: &mut [f64], _g: &mut [f64]) {}
    fn counts(&mut self) -> &mut Counts;
    /// The regular problem's objective and constraints.
    fn regular_f(&mut self, w: &[f64], g: &mut [f64]) -> Result<f64, Halt<E>>;
    fn user_x(&mut self, w: &[f64]) -> Vec<f64>;
    /// The largest |x_j| of the variables that aren't fixed (w has slacks too).
    fn largest_x(&self, w: &[f64]) -> f64;
    /// The test on the values that would be returned.
    /// The largest ratio of a tested quantity to its tolerance: at most 1 if the test is passed.
    fn last_test(&mut self, _w: &[f64], _lam: &[f64], _zl: &[f64], _zu: &[f64], _opts: &Options) -> Result<f64, Halt<E>> {
        Ok(0.0)
    }
    /// The multipliers and derivatives of the user's problem at this point.
    fn state(&mut self, _w: &[f64], _lam: &[f64], _zl: &[f64], _zu: &[f64], _opts: &Options) -> Result<Option<crate::State>, Halt<E>> {
        Ok(None)
    }
    /// Whether scale factors made at the present point would be at least ten times larger somewhere.
    fn scaled_too_small(&self, _opts: &Options) -> bool {
        false
    }
    /// Keep the best feasible point; true if f has passed the objective limit there.
    fn note_point(&mut self, _w: &[f64], _opts: &Options) -> bool {
        false
    }
}

pub(crate) struct Base<'p, 'a, E> {
    pub prob: &'p mut Problem<'a, E>,
    pub nx: usize,
    pub m: usize,
    pub free: Vec<usize>,
    pub ineq: Vec<usize>,
    pub df: f64,
    pub dc: Vec<f64>,
    lo: Vec<f64>,
    hi: Vec<f64>,
    /// Bounds the user's functions see.
    blo: Vec<f64>,
    bhi: Vec<f64>,
    x_fixed: Vec<f64>,
    /// The kept constraints, each with the number of its slack among the variables.
    kept: Vec<(usize, usize)>,
    pub jr: Vec<usize>,
    pub jc: Vec<usize>,
    jkeep: Vec<(usize, usize)>,
    pub hr: Vec<usize>,
    pub hc: Vec<usize>,
    hkeep: Vec<usize>,
    pub hm: Hm,
    /// (groups of free variables whose columns don't meet, entries of each column)
    jgroups: Vec<Vec<usize>>,
    jcols: Vec<Vec<usize>>,
    hgroups: Vec<Vec<usize>>,
    /// For each user variable: (row, entry number) of the Hessian's column, both triangles.
    hcols: Vec<Vec<(usize, usize)>>,
    pub cnt: Counts,
    pub best: Option<crate::BestFeasible>,
    // the last point's values
    fx: Vec<f64>,
    pub fval: f64,
    pub cval: Vec<f64>,
    dx: Vec<f64>,
    pub gval: Vec<f64>,
    pub jval: Vec<f64>,
}

/// The larger of two numbers, NaN if either is (`f64::max` would drop it, and a failed test would pass).
pub(crate) fn top(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else {
        a.max(b)
    }
}

/// How far v is outside [l, u] (0 inside, NaN for a NaN).
pub(crate) fn outside(v: f64, l: f64, u: f64) -> f64 {
    if v.is_nan() {
        f64::NAN
    } else {
        (l - v).max(v - u).max(0.0)
    }
}

/// Both sides so close that they are one.
pub(crate) fn fixed(l: f64, u: f64) -> bool {
    l == u || (l.is_finite() && u.is_finite() && u - l <= 1e-12 * l.abs().max(1.0))
}

/// A bound's shift for `relax`, never more than half the tolerance on the violation.
pub(crate) fn shift(relax: f64, b: f64, opts: &Options) -> f64 {
    (relax * b.abs().max(1.0)).min(0.5 * opts.viol_tol)
}

/// Section 3.6: into the interior, by `k` (at most 1e-2) of a side's size or of the way to the other one.
pub(crate) fn push(x: f64, l: f64, u: f64, k: f64) -> f64 {
    let (k1, k2) = (k.min(1e-2), k.min(1e-2));
    match (l.is_finite(), u.is_finite()) {
        (true, true) => {
            let w = u - l;
            let pl = (k1 * l.abs().max(1.0)).min(k2 * w);
            let pu = (k1 * u.abs().max(1.0)).min(k2 * w);
            x.max(l + pl).min(u - pu)
        }
        (true, false) => x.max(l + k1 * l.abs().max(1.0)),
        (false, true) => x.min(u - k1 * u.abs().max(1.0)),
        _ => x,
    }
}

/// Columns grouped greedily so that no two in a group share a row (Curtis, Powell and Reid).
/// None: cancelled. A dense pattern takes n^2 / 2 steps per row, so the check is asked every million steps or so.
fn groups(cols: &[Vec<usize>], nrows: usize, cancelled: &mut dyn FnMut() -> bool) -> Option<Vec<Vec<usize>>> {
    let mut out: Vec<Vec<usize>> = Vec::new();
    // for each row the groups that use it
    let mut used: Vec<Vec<usize>> = vec![Vec::new(); nrows];
    let mut stamp: Vec<usize> = Vec::new();
    let mut steps = 0usize;
    for (j, rows) in cols.iter().enumerate() {
        for &r in rows {
            steps += 1 + used[r].len();
            if steps > 1 << 20 {
                steps = 0;
                if cancelled() {
                    return None;
                }
            }
            for &g in &used[r] {
                stamp[g] = j;
            }
        }
        let g = match stamp.iter().position(|&s| s != j) {
            Some(g) => g,
            None => {
                out.push(Vec::new());
                stamp.push(usize::MAX);
                out.len() - 1
            }
        };
        out[g].push(j);
        for &r in rows {
            if used[r].last() != Some(&g) {
                used[r].push(g);
            }
        }
    }
    Some(out)
}

/// The two points of a three-point difference at x, inside [l, u] exactly: x + (u - x) may round past u.
fn points(x: f64, l: f64, u: f64, h: f64) -> (f64, f64) {
    let (a, b) = if x - h >= l && x + h <= u {
        (-h, h)
    } else {
        let (up, down) = (u - x, x - l);
        let (s, room) = if up >= down { (1.0, up) } else { (-1.0, down) };
        let hh = h.min(room / 2.0);
        (s * hh, 2.0 * s * hh)
    };
    ((x + a).max(l).min(u), (x + b).max(l).min(u))
}

/// The derivative at 0 of the parabola through (0, f0), (o1, f1), (o2, f2). NaN if the points aren't different.
fn slope(f0: f64, o1: f64, f1: f64, o2: f64, f2: f64) -> f64 {
    if o1 == 0.0 || o2 == 0.0 || o1 == o2 {
        return f64::NAN;
    }
    (o2 / o1 * (f1 - f0) - o1 / o2 * (f2 - f0)) / (o2 - o1)
}

impl<'p, 'a, E> Base<'p, 'a, E> {
    pub fn new(prob: &'p mut Problem<'a, E>, x0: &[f64], opts: &Options, hooks: &mut dyn Hooks) -> Result<(Base<'p, 'a, E>, Vec<f64>), Error<E>> {
        let nx = prob.xl.len();
        let m = prob.cl.len();
        let bad = |s: &'static str| Err(Error::BadInput(s));
        if prob.xu.len() != nx || x0.len() != nx {
            return bad("xl, xu and the start have different lengths");
        }
        if prob.cu.len() != m {
            return bad("cl and cu have different lengths");
        }
        if m > 0 && prob.c.is_none() {
            return bad("constraints without a function for them");
        }
        if x0.iter().any(|v| !v.is_finite()) {
            return bad("the start has a NaN or an infinity");
        }
        if !prob.kept.is_empty() && prob.kept.len() != m {
            return bad("kept and cl have different lengths");
        }
        for (l, u) in prob.xl.iter().zip(&prob.xu).chain(prob.cl.iter().zip(&prob.cu)) {
            if l.is_nan() || u.is_nan() || *l == f64::INFINITY || *u == f64::NEG_INFINITY {
                return bad("a bound is NaN, or an infinity of the wrong sign");
            }
            if l > u {
                return bad("a lower bound is above its upper bound");
            }
            if (l.is_finite() && l.abs() > 1e150) || (u.is_finite() && u.abs() > 1e150) {
                return bad("a finite bound larger than 1e150");
            }
        }
        if prob.jac_pattern.is_none() && m > 0 {
            let k = nx.checked_mul(m).ok_or(Error::TooLarge)?;
            let (mut r, mut c) = (Vec::with_capacity(k), Vec::with_capacity(k));
            for i in 0..m {
                for j in 0..nx {
                    r.push(i);
                    c.push(j);
                }
            }
            prob.jac_pattern = Some(Pattern::new(r, c));
        }
        let jp = prob.jac_pattern.clone().unwrap_or_default();
        if jp.rows.len() != jp.cols.len() || jp.rows.iter().any(|&i| i >= m) || jp.cols.iter().any(|&j| j >= nx) {
            return bad("the Jacobian's pattern has an index out of range");
        }
        if prob.jac_known.iter().any(|&(k, v)| k >= jp.rows.len() || !v.is_finite()) {
            return bad("a known Jacobian entry is out of range or not finite");
        }
        if prob.jac.is_none() && m > 0 {
            // (differences give the whole entry: a position may be named once only)
            let mut t: Vec<(usize, usize)> = jp.rows.iter().copied().zip(jp.cols.iter().copied()).collect();
            t.sort_unstable();
            if t.windows(2).any(|w| w[0] == w[1]) {
                return bad("a Jacobian position given twice, with no function for the Jacobian");
            }
        }
        // ---- variables
        let mut free = Vec::new();
        let mut x_fixed = vec![0.0; nx];
        let mut where_ = vec![usize::MAX; nx];
        for j in 0..nx {
            if fixed(prob.xl[j], prob.xu[j]) {
                x_fixed[j] = (prob.xl[j] + 0.5 * (prob.xu[j] - prob.xl[j])).clamp(prob.xl[j], prob.xu[j]);
            } else {
                where_[j] = free.len();
                free.push(j);
            }
        }
        let nf = free.len();
        let blo: Vec<f64> = prob.xl.iter().map(|&b| if b.is_finite() { b - shift(opts.relax_x, b, opts) } else { b }).collect();
        let bhi: Vec<f64> = prob.xu.iter().map(|&b| if b.is_finite() { b + shift(opts.relax_x, b, opts) } else { b }).collect();
        // ---- the Hessian
        let hm = match (opts.hessian, prob.hess.is_some()) {
            (HessianMode::Auto, true) => Hm::Exact,
            (HessianMode::Auto, false) | (HessianMode::Bfgs, _) => {
                if nf <= 200 || (opts.hessian == HessianMode::Bfgs && nf <= 500) {
                    Hm::Dense
                } else {
                    Hm::Limited(PAIRS)
                }
            }
            (HessianMode::LimitedBfgs(k), _) => Hm::Limited(k.max(1)),
            (HessianMode::Differences, _) => {
                if prob.grad.is_none() || (m > 0 && prob.jac.is_none()) {
                    return bad("a Hessian by differences needs the gradient and the Jacobian");
                }
                Hm::Fd
            }
        };
        let (mut hr, mut hc, mut hkeep, mut hgroups, mut hcols) = (vec![], vec![], vec![], vec![], vec![]);
        if matches!(hm, Hm::Exact | Hm::Fd) {
            if prob.hess_pattern.is_none() {
                let k = nx.checked_mul(nx + 1).ok_or(Error::TooLarge)? / 2;
                let (mut r, mut c) = (Vec::with_capacity(k), Vec::with_capacity(k));
                for i in 0..nx {
                    for j in 0..=i {
                        r.push(i);
                        c.push(j);
                    }
                }
                prob.hess_pattern = Some(Pattern::new(r, c));
            }
            let hp = prob.hess_pattern.clone().unwrap_or_default();
            if hp.rows.len() != hp.cols.len() || hp.rows.iter().chain(&hp.cols).any(|&i| i >= nx) {
                return bad("the Hessian's pattern has an index out of range");
            }
            let mut t: Vec<(usize, usize)> = hp.rows.iter().zip(&hp.cols).map(|(&i, &j)| (i.max(j), i.min(j))).collect();
            t.sort_unstable();
            let twice = t.windows(2).any(|w| w[0] == w[1]);
            if hm == Hm::Fd {
                if twice {
                    return bad("a Hessian position given twice, with the Hessian by differences");
                }
                hcols = vec![Vec::new(); nx];
                for (k, (&i, &j)) in hp.rows.iter().zip(&hp.cols).enumerate() {
                    hcols[j].push((i, k));
                    if i != j {
                        hcols[i].push((j, k));
                    }
                }
                let cols: Vec<Vec<usize>> = free.iter().map(|&j| hcols[j].iter().map(|e| e.0).collect()).collect();
                hgroups = groups(&cols, nx, &mut || hooks.cancelled()).ok_or(Error::Cancelled)?;
            }
            for (k, (&i, &j)) in hp.rows.iter().zip(&hp.cols).enumerate() {
                if where_[i] != usize::MAX && where_[j] != usize::MAX {
                    hr.push(where_[i]);
                    hc.push(where_[j]);
                    hkeep.push(k);
                }
            }
        }
        // ---- constraints, slacks
        let ineq: Vec<usize> = (0..m).filter(|&i| !fixed(prob.cl[i], prob.cu[i])).collect();
        let kept: Vec<(usize, usize)> = ineq.iter().enumerate().filter(|(_, &i)| prob.kept.get(i) == Some(&true)).map(|(s, &i)| (i, nf + s)).collect();
        let (mut jr, mut jc, mut jkeep) = (vec![], vec![], vec![]);
        for (k, (&i, &j)) in jp.rows.iter().zip(&jp.cols).enumerate() {
            if where_[j] != usize::MAX {
                jr.push(i);
                jc.push(where_[j]);
                jkeep.push((k, i));
            }
        }
        for (s, &i) in ineq.iter().enumerate() {
            jr.push(i);
            jc.push(nf + s);
        }
        let mut known = vec![false; jp.rows.len()];
        for &(k, _) in &prob.jac_known {
            known[k] = true;
        }
        let mut jcols: Vec<Vec<usize>> = vec![Vec::new(); nf];
        let mut jgroups = vec![];
        if prob.jac.is_none() {
            for &(k, _) in &jkeep {
                if !known[k] {
                    jcols[where_[jp.cols[k]]].push(k);
                }
            }
            let cols: Vec<Vec<usize>> = jcols.iter().map(|c| c.iter().map(|&k| jp.rows[k]).collect()).collect();
            jgroups = groups(&cols, m, &mut || hooks.cancelled()).ok_or(Error::Cancelled)?;
            for g in jgroups.iter_mut() {
                g.retain(|&j| !jcols[j].is_empty());
            }
            jgroups.retain(|g| !g.is_empty());
        }
        let nnz = jp.rows.len();
        let mut b = Base {
            prob,
            nx,
            m,
            free,
            ineq,
            df: 1.0,
            dc: vec![1.0; m],
            lo: vec![],
            hi: vec![],
            blo,
            bhi,
            x_fixed,
            kept,
            jr,
            jc,
            jkeep,
            hr,
            hc,
            hkeep,
            hm,
            jgroups,
            jcols,
            hgroups,
            hcols,
            cnt: Counts::default(),
            best: None,
            fx: vec![],
            fval: f64::NAN,
            cval: vec![0.0; m],
            dx: vec![],
            gval: vec![0.0; nx],
            jval: vec![0.0; nnz],
        };
        // ---- the start, then scaling at it (Section 3.8), then slacks
        // (with kept constraints the caller's start is the one strictly inside, and moving it could leave them)
        let own = !b.kept.is_empty();
        if own && b.free.iter().any(|&j| !(b.blo[j] < x0[j] && x0[j] < b.bhi[j])) {
            return bad("a start that isn't strictly inside the bounds");
        }
        let mut w: Vec<f64> = b.free.iter().map(|&j| if own { x0[j] } else { push(x0[j], b.blo[j], b.bhi[j], opts.push) }).collect();
        let x = b.x_of(&w);
        b.values(&x).map_err(Error::User)?;
        if !b.inside() {
            return bad("a start that isn't strictly inside a kept constraint");
        }
        if !b.fval.is_finite() {
            return Err(Error::NonFiniteStart("the objective"));
        }
        if b.cval.iter().any(|v| !v.is_finite()) {
            return Err(Error::NonFiniteStart("a constraint"));
        }
        b.first(&x).map_err(Error::User)?;
        // (by differences the entries of fixed variables are NaN: not known)
        let given = (b.prob.grad.is_some(), b.prob.jac.is_some());
        let known = |j: usize, given: bool| given || !fixed(b.prob.xl[j], b.prob.xu[j]);
        if b.gval.iter().enumerate().any(|(j, v)| !v.is_finite() && known(j, given.0)) {
            return Err(Error::NonFiniteStart("the gradient"));
        }
        if b.jval.iter().zip(&jp.cols).any(|(v, &j)| !v.is_finite() && known(j, given.1)) {
            return Err(Error::NonFiniteStart("the Jacobian"));
        }
        let known = b.scales_here(opts);
        (b.df, b.dc) = known;
        b.set_sides(opts);
        for (s, &i) in b.ineq.iter().enumerate() {
            let nf = b.free.len();
            let c = b.cval[i] * b.dc[i];
            w.push(if b.kept.contains(&(i, nf + s)) { c } else { push(c, b.lo[nf + s], b.hi[nf + s], opts.push) });
        }
        Ok((b, w))
    }

    /// The scale factors of Section 3.8 from the derivatives at the last point.
    fn scales_here(&self, opts: &Options) -> (f64, Vec<f64>) {
        if opts.scale_max <= 0.0 {
            return (1.0, vec![1.0; self.m]);
        }
        let factor = |g: f64| (opts.scale_max / g.max(opts.scale_max)).max(1e-300);
        let g = self.free.iter().fold(0.0f64, |a, &j| top(a, self.gval[j].abs()));
        let mut r = vec![0.0f64; self.m];
        for &(k, i) in &self.jkeep {
            r[i] = top(r[i], self.jval[k].abs());
        }
        (factor(g), r.into_iter().map(factor).collect())
    }

    /// The internal bounds: relaxed, and for the slacks scaled.
    fn set_sides(&mut self, opts: &Options) {
        self.lo.clear();
        self.hi.clear();
        for &j in &self.free {
            self.lo.push(self.blo[j]);
            self.hi.push(self.bhi[j]);
        }
        for &i in &self.ineq {
            let (l, u) = (self.prob.cl[i], self.prob.cu[i]);
            let relax = self.relax(i, opts);
            let l = if l.is_finite() { l - shift(relax, l, opts) } else { l };
            let u = if u.is_finite() { u + shift(relax, u, opts) } else { u };
            self.lo.push(l * self.dc[i]);
            self.hi.push(u * self.dc[i]);
        }
    }

    /// How far constraint i's sides are relaxed.
    pub fn relax(&self, i: usize, opts: &Options) -> f64 {
        if self.prob.kept.get(i) == Some(&true) { 0.0 } else { opts.relax_c }
    }

    /// Whether the last point is strictly inside the kept constraints.
    fn inside(&self) -> bool {
        self.kept.iter().all(|&(i, _)| self.prob.cl[i] < self.cval[i] && self.cval[i] < self.prob.cu[i])
    }

    /// Scale again with the derivatives at the point where the run ended (SPEC.md, "Scaling again"), and turn the
    /// iterate into the new units. Returns the factor that mu gets.
    pub fn rescale(&mut self, w: &mut [f64], zl: &mut [f64], zu: &mut [f64], opts: &Options) -> f64 {
        let (df, dc) = self.scales_here(opts);
        let t = df.max(self.df) / self.df;
        let ratio: Vec<f64> = dc.iter().zip(&self.dc).map(|(a, b)| a.max(*b) / b).collect();
        self.df *= t;
        self.dc.iter_mut().zip(&ratio).for_each(|(d, r)| *d *= r);
        self.set_sides(opts);
        let nf = self.free.len();
        for q in 0..w.len() {
            let c = if q < nf { 1.0 } else { ratio[self.ineq[q - nf]] };
            w[q] *= c;
            zl[q] *= t / c;
            zu[q] *= t / c;
            // (the side has moved by rounding: stay inside)
            let (l, u) = (self.lo[q], self.hi[q]);
            if !self.kept.is_empty() && l < w[q] && w[q] < u {
                continue; // (a point moved could break a kept constraint)
            }
            let gap = |b: f64| (1e-8 * b.abs().max(1.0)).min(1e-2 * (u - l));
            if l.is_finite() {
                w[q] = w[q].max(l + gap(l));
            }
            if u.is_finite() {
                w[q] = w[q].min(u - gap(u));
            }
        }
        t
    }

    pub fn x_of(&self, w: &[f64]) -> Vec<f64> {
        let mut x = self.x_fixed.clone();
        for (&j, &v) in self.free.iter().zip(w) {
            x[j] = v.max(self.blo[j]).min(self.bhi[j]);
        }
        x
    }

    fn call_c(&mut self, x: &[f64], out: &mut [f64]) -> Result<(), E> {
        if let Some(c) = self.prob.c.as_mut() {
            if self.m > 0 {
                self.cnt.c += 1;
                return c(x, out);
            }
        }
        Ok(())
    }

    /// f and c at x, kept in fval and cval.
    pub fn values(&mut self, x: &[f64]) -> Result<(), E> {
        if self.fx == x && !x.is_empty() {
            return Ok(());
        }
        self.fx = vec![];
        let first = self.kept.is_empty();
        if first {
            self.cnt.f += 1;
            self.fval = (self.prob.f)(x)?;
        }
        let mut c = vec![0.0; self.m];
        self.call_c(x, &mut c)?;
        self.cval = c;
        if !first {
            // (outside a kept constraint f isn't asked, and NaN makes the step shorter)
            self.fval = f64::NAN;
            if self.inside() {
                self.cnt.f += 1;
                self.fval = (self.prob.f)(x)?;
            }
        }
        self.fx = x.to_vec();
        Ok(())
    }

    /// Gradient and Jacobian at x, kept in gval and jval.
    pub fn first(&mut self, x: &[f64]) -> Result<(), E> {
        if self.dx == x && !x.is_empty() {
            return Ok(());
        }
        self.dx = vec![];
        let h0 = f64::EPSILON.cbrt();
        if let Some(g) = self.prob.grad.as_mut() {
            self.cnt.grad += 1;
            g(x, &mut self.gval)?;
        } else {
            self.values(x)?;
            let f0 = self.fval;
            let mut y = x.to_vec();
            for j in 0..self.nx {
                if fixed(self.prob.xl[j], self.prob.xu[j]) {
                    self.gval[j] = f64::NAN; // (not known: a difference would leave the bounds, SPEC.md)
                    continue;
                }
                let mut h = h0 * x[j].abs().max(1.0);
                let mut d = f64::NAN;
                let mut near = None; // Some(false): a step failed; Some(true): the last, shorter one
                for _ in 0..5 {
                    let (p1, p2) = points(x[j], self.blo[j], self.bhi[j], h);
                    y[j] = p1;
                    let f1 = (self.prob.f)(&y)?;
                    y[j] = p2;
                    let f2 = (self.prob.f)(&y)?;
                    self.cnt.f += 2;
                    let e = slope(f0, p1 - x[j], f1, p2 - x[j], f2);
                    if e.is_finite() {
                        d = e;
                        if near != Some(false) {
                            break;
                        }
                        // (a step that had to be shrunk ends next to a singularity: once more, SPEC.md)
                        near = Some(true);
                        h *= 0.1;
                    } else if near == Some(true) {
                        break;
                    } else {
                        near = Some(false);
                        h *= 1e-2;
                    }
                }
                y[j] = x[j];
                self.gval[j] = d;
            }
        }
        if self.m > 0 {
            if let Some(jf) = self.prob.jac.as_mut() {
                self.cnt.jac += 1;
                jf(x, &mut self.jval)?;
            } else {
                self.values(x)?;
                self.jval.fill(f64::NAN); // (what stays so belongs to fixed variables)
                let c0 = self.cval.clone();
                let rows = self.prob.jac_pattern.as_ref().map(|p| p.rows.clone()).unwrap_or_default();
                let gr = std::mem::take(&mut self.jgroups);
                let r = self.jac_differences(x, &c0, &rows, &gr, h0);
                self.jgroups = gr;
                r?;
            }
            for &(k, v) in &self.prob.jac_known {
                self.jval[k] = v;
            }
        }
        self.dx = x.to_vec();
        Ok(())
    }

    fn jac_differences(&mut self, x: &[f64], c0: &[f64], rows: &[usize], gr: &[Vec<usize>], h0: f64) -> Result<(), E> {
        let (mut c1, mut c2) = (vec![0.0; self.m], vec![0.0; self.m]);
        for g in gr {
            let mut scale = 1.0;
            let mut near = None;
            for _ in 0..5 {
                let (mut y1, mut y2) = (x.to_vec(), x.to_vec());
                let mut off = Vec::with_capacity(g.len());
                for &q in g {
                    let j = self.free[q];
                    (y1[j], y2[j]) = points(x[j], self.blo[j], self.bhi[j], scale * h0 * x[j].abs().max(1.0));
                    off.push((y1[j] - x[j], y2[j] - x[j]));
                }
                self.call_c(&y1, &mut c1)?;
                self.call_c(&y2, &mut c2)?;
                let mut fine = true;
                let mut new = Vec::new();
                for (&q, &(o1, o2)) in g.iter().zip(&off) {
                    for &k in &self.jcols[q] {
                        let i = rows[k];
                        let d = slope(c0[i], o1, c1[i], o2, c2[i]);
                        fine &= d.is_finite();
                        new.push((k, d));
                    }
                }
                if fine || near != Some(true) {
                    for (k, d) in new {
                        self.jval[k] = d;
                    }
                }
                match (fine, near) {
                    (true, Some(false)) => (near, scale) = (Some(true), 0.1 * scale),
                    (false, None | Some(false)) => (near, scale) = (Some(false), 1e-2 * scale),
                    _ => break,
                }
            }
        }
        Ok(())
    }

    /// User-sign Hessian sigma*hess f + sum w_i hess c_i in the user's pattern.
    fn hess_user(&mut self, x: &[f64], sigma: f64, wt: &[f64], out: &mut [f64]) -> Result<(), E> {
        if self.hm == Hm::Exact {
            if let Some(h) = self.prob.hess.as_mut() {
                self.cnt.hess += 1;
                return h(x, sigma, wt, out);
            }
            return Ok(());
        }
        // differences of the gradients of f and of each constraint, then their sum: in the difference of two sums with a
        // multiplier of 1e9 the rounding errors of the large terms would hide the small ones
        self.first(x)?;
        let (rows, cols) = self.prob.jac_pattern.as_ref().map(|p| (p.rows.clone(), p.cols.clone())).unwrap_or_default();
        let (g0, j0) = (self.gval.clone(), self.jval.clone());
        let change = |g: &[f64], j: &[f64]| -> Vec<f64> {
            let mut v: Vec<f64> = g.iter().zip(&g0).map(|(a, b)| sigma * (a - b)).collect();
            for (((&r, &c), a), b) in rows.iter().zip(&cols).zip(j).zip(&j0) {
                v[c] += wt[r] * (a - b);
            }
            v
        };
        // an entry off the diagonal has two quotients, d1 / o1 and d2 / o2, weighted by their steps |o|: with rounding errors
        // of at most e in d1 and d2 that leaves 2 e / (|o1| + |o2|). (The plain mean is half of the entry where one
        // variable is 1e10 and the step of the other is lost beside it.)
        let mut sums = vec![(0.0f64, 0.0f64); out.len()];
        let gr = std::mem::take(&mut self.hgroups);
        let (mut g1, mut j1) = (vec![0.0; self.nx], vec![0.0; self.jval.len()]);
        let mut res = Ok(());
        'all: for g in &gr {
            let mut y = x.to_vec();
            let mut off = Vec::new();
            for &q in g {
                let j = self.free[q];
                let h = 1.5e-8 * x[j].abs().max(1.0);
                let (up, down) = (self.bhi[j] - x[j], x[j] - self.blo[j]);
                let o = if up >= h || up >= down { h.min(up) } else { -h.min(down) };
                y[j] = (x[j] + o).max(self.blo[j]).min(self.bhi[j]);
                off.push(y[j] - x[j]);
            }
            if let Some(gf) = self.prob.grad.as_mut() {
                self.cnt.grad += 1;
                if let Err(e) = gf(&y, &mut g1) {
                    res = Err(e);
                    break 'all;
                }
            }
            if self.m > 0 {
                if let Some(jf) = self.prob.jac.as_mut() {
                    self.cnt.jac += 1;
                    if let Err(e) = jf(&y, &mut j1) {
                        res = Err(e);
                        break 'all;
                    }
                }
                for &(k, v) in &self.prob.jac_known {
                    j1[k] = v;
                }
            }
            let d = change(&g1, &j1);
            for (&q, &o) in g.iter().zip(&off) {
                if o != 0.0 {
                    for &(i, k) in &self.hcols[self.free[q]] {
                        sums[k].0 += d[i] * o.signum();
                        sums[k].1 += o.abs();
                    }
                }
            }
        }
        self.hgroups = gr;
        for (o, (s, c)) in out.iter_mut().zip(sums) {
            *o = if c == 0.0 { f64::NAN } else { s / c }; // (none: both variables are fixed)
        }
        res
    }

    /// The Hessian of f - y'c at x in the user's pattern (exact or by differences).
    pub fn hess_at(&mut self, x: &[f64], y: &[f64]) -> Result<Option<Vec<f64>>, E> {
        if !matches!(self.hm, Hm::Exact | Hm::Fd) {
            return Ok(None);
        }
        let k = self.prob.hess_pattern.as_ref().map_or(0, |p| p.rows.len());
        let mut out = vec![0.0; k];
        let w: Vec<f64> = y.iter().map(|v| -v).collect();
        self.hess_user(x, 1.0, &w, &mut out)?;
        Ok(Some(out))
    }
}

impl<E> Inner<E> for Base<'_, '_, E> {
    fn n(&self) -> usize {
        self.lo.len()
    }
    fn m(&self) -> usize {
        self.m
    }
    fn lo(&self) -> &[f64] {
        &self.lo
    }
    fn hi(&self) -> &[f64] {
        &self.hi
    }
    fn jac_pat(&self) -> (Vec<usize>, Vec<usize>) {
        (self.jr.clone(), self.jc.clone())
    }
    fn hess_pat(&self) -> (Vec<usize>, Vec<usize>) {
        (self.hr.clone(), self.hc.clone())
    }
    fn qn(&self) -> Option<(usize, Option<usize>)> {
        match self.hm {
            Hm::Dense => Some((self.free.len(), None)),
            Hm::Limited(k) => Some((self.free.len(), Some(k))),
            _ => None,
        }
    }
    fn qn_grad(&self) -> bool {
        true
    }
    fn mu_dependent(&self) -> bool {
        false
    }
    fn eval(&mut self, w: &[f64], _mu: f64, g: &mut [f64]) -> Result<f64, Halt<E>> {
        let x = self.x_of(w);
        self.values(&x).map_err(Halt::User)?;
        let mut s = self.free.len();
        for i in 0..self.m {
            let c = self.cval[i] * self.dc[i];
            g[i] = if self.ineq.get(s - self.free.len()) == Some(&i) {
                s += 1;
                c - w[s - 1]
            } else {
                let (l, u) = (self.prob.cl[i], self.prob.cu[i]);
                c - (l + 0.5 * (u - l)) * self.dc[i]
            };
        }
        Ok(self.fval * self.df)
    }
    fn kept(&self) -> &[(usize, usize)] {
        &self.kept
    }
    fn settle(&mut self, w: &mut [f64], g: &mut [f64]) {
        for &(i, q) in &self.kept {
            (w[q], g[i]) = (self.cval[i] * self.dc[i], 0.0);
        }
    }
    fn derivs(&mut self, w: &[f64], _mu: f64, grad: &mut [f64], jac: &mut [f64]) -> Result<(), Halt<E>> {
        let x = self.x_of(w);
        self.first(&x).map_err(Halt::User)?;
        grad.fill(0.0);
        for (g, &j) in grad.iter_mut().zip(&self.free) {
            *g = self.gval[j] * self.df;
        }
        let k = self.jkeep.len();
        for (o, &(e, i)) in jac.iter_mut().zip(&self.jkeep) {
            *o = self.jval[e] * self.dc[i];
        }
        jac[k..].fill(-1.0);
        Ok(())
    }
    fn hess(&mut self, w: &[f64], sigma: f64, lam: &[f64], _mu: f64, vals: &mut [f64]) -> Result<(), Halt<E>> {
        if !matches!(self.hm, Hm::Exact | Hm::Fd) {
            return Ok(());
        }
        let x = self.x_of(w);
        let wt: Vec<f64> = lam.iter().zip(&self.dc).map(|(l, d)| l * d).collect();
        let k = self.prob.hess_pattern.as_ref().map_or(0, |p| p.rows.len());
        let mut out = vec![0.0; k];
        self.hess_user(&x, sigma * self.df, &wt, &mut out).map_err(Halt::User)?;
        for (v, &e) in vals.iter_mut().zip(&self.hkeep) {
            *v = out[e];
        }
        Ok(())
    }
    fn regular_f(&mut self, w: &[f64], g: &mut [f64]) -> Result<f64, Halt<E>> {
        self.eval(w, 0.0, g)
    }
    fn counts(&mut self) -> &mut Counts {
        &mut self.cnt
    }
    fn user_x(&mut self, w: &[f64]) -> Vec<f64> {
        self.x_of(w)
    }
    fn largest_x(&self, w: &[f64]) -> f64 {
        w[..self.free.len()].iter().fold(0.0, |a, v| a.max(v.abs()))
    }
    fn last_test(&mut self, w: &[f64], lam: &[f64], zl: &[f64], zu: &[f64], opts: &Options) -> Result<f64, Halt<E>> {
        let r = crate::ipm::report(self, w, lam, zl, zu, opts).map_err(Halt::User)?;
        Ok(crate::ipm::over_tol(&r.3, opts))
    }
    fn state(&mut self, w: &[f64], lam: &[f64], zl: &[f64], zu: &[f64], opts: &Options) -> Result<Option<crate::State>, Halt<E>> {
        let (_, y, z, _) = crate::ipm::report(self, w, lam, zl, zu, opts).map_err(Halt::User)?;
        Ok(Some(crate::State { y, z, grad: self.gval.clone(), jac: self.jval.clone() }))
    }
    fn scaled_too_small(&self, opts: &Options) -> bool {
        let (df, dc) = self.scales_here(opts);
        df >= 10.0 * self.df || dc.iter().zip(&self.dc).any(|(a, b)| *a >= 10.0 * b)
    }
    fn note_point(&mut self, w: &[f64], opts: &Options) -> bool {
        let x = self.x_of(w);
        if self.fx != x {
            return false;
        }
        let mut v = 0.0f64;
        for (c, (l, u)) in self.cval.iter().zip(self.prob.cl.iter().zip(&self.prob.cu)) {
            v = top(v, outside(*c, *l, *u));
        }
        for (c, (l, u)) in x.iter().zip(self.prob.xl.iter().zip(&self.prob.xu)) {
            v = top(v, outside(*c, *l, *u));
        }
        if !(v <= opts.viol_tol) {
            return false;
        }
        if self.best.as_ref().is_none_or(|b| self.fval < b.f) {
            self.best = Some(crate::BestFeasible { x, f: self.fval, violation: v });
        }
        self.fval <= opts.objective_limit
    }
}

/// Section 3.3.1: minimise rho * sum(p + q) + zeta/2 |D (x - xr)|^2 subject to g(x) - p + q = 0, p, q >= 0,
/// with zeta = sqrt(mu).
pub(crate) struct Resto<'b, E> {
    pub inner: &'b mut dyn Inner<E>,
    pub xr: Vec<f64>,
    d2: Vec<f64>,
    lo: Vec<f64>,
    hi: Vec<f64>,
    nh: usize,
    nj: usize,
}

pub(crate) const RHO: f64 = 1000.0;

/// Equation (33), by the root formula that does not cancel: the best p, q >= 0 with p - q = c.
pub(crate) fn split(c: f64, mu: f64) -> (f64, f64) {
    let q = |c: f64| {
        let b = mu - RHO * c;
        let s = (b * b + 2.0 * RHO * mu * c).max(0.0).sqrt();
        if b >= 0.0 {
            (b + s) / (2.0 * RHO)
        } else {
            mu * c / (s - b)
        }
    };
    (q(-c).max(1e-300), q(c).max(1e-300))
}

impl<'b, E> Resto<'b, E> {
    pub fn new(inner: &'b mut dyn Inner<E>, xr: &[f64]) -> Resto<'b, E> {
        let m = inner.m();
        let (mut lo, mut hi) = (inner.lo().to_vec(), inner.hi().to_vec());
        lo.extend(std::iter::repeat_n(0.0, 2 * m));
        hi.extend(std::iter::repeat_n(f64::INFINITY, 2 * m));
        let (nh, nj) = (inner.hess_pat().0.len(), inner.jac_pat().0.len());
        Resto { d2: xr.iter().map(|x| (1.0 / x.abs().max(1.0)).powi(2)).collect(), xr: xr.to_vec(), inner, lo, hi, nh, nj }
    }
}

impl<E> Inner<E> for Resto<'_, E> {
    fn n(&self) -> usize {
        self.lo.len()
    }
    fn m(&self) -> usize {
        self.inner.m()
    }
    fn lo(&self) -> &[f64] {
        &self.lo
    }
    fn hi(&self) -> &[f64] {
        &self.hi
    }
    fn jac_pat(&self) -> (Vec<usize>, Vec<usize>) {
        let (mut r, mut c) = self.inner.jac_pat();
        let (n, m) = (self.xr.len(), self.inner.m());
        for i in 0..m {
            r.push(i);
            c.push(n + i);
        }
        for i in 0..m {
            r.push(i);
            c.push(n + m + i);
        }
        (r, c)
    }
    fn hess_pat(&self) -> (Vec<usize>, Vec<usize>) {
        let (mut r, mut c) = self.inner.hess_pat();
        r.extend(0..self.xr.len());
        c.extend(0..self.xr.len());
        (r, c)
    }
    fn qn(&self) -> Option<(usize, Option<usize>)> {
        self.inner.qn()
    }
    fn qn_grad(&self) -> bool {
        false
    }
    fn mu_dependent(&self) -> bool {
        true
    }
    fn eval(&mut self, w: &[f64], mu: f64, g: &mut [f64]) -> Result<f64, Halt<E>> {
        let (n, m) = (self.xr.len(), self.inner.m());
        let f = self.inner.eval(&w[..n], mu, g)?;
        for i in 0..m {
            g[i] += w[n + m + i] - w[n + i];
        }
        if f.is_nan() {
            // (the regular method couldn't go on from here)
            return Ok(f64::NAN);
        }
        let s: f64 = w[n..].iter().sum();
        let q: f64 = w.iter().zip(&self.xr).zip(&self.d2).map(|((a, b), d)| d * (a - b) * (a - b)).sum();
        Ok(RHO * s + 0.5 * mu.sqrt() * q)
    }
    fn derivs(&mut self, w: &[f64], mu: f64, grad: &mut [f64], jac: &mut [f64]) -> Result<(), Halt<E>> {
        let (n, m) = (self.xr.len(), self.inner.m());
        self.inner.derivs(&w[..n], mu, &mut grad[..n], &mut jac[..self.nj])?;
        if grad[..n].iter().any(|v| !v.is_finite()) {
            return Ok(());
        }
        let z = mu.sqrt();
        for i in 0..n {
            grad[i] = z * self.d2[i] * (w[i] - self.xr[i]);
        }
        grad[n..].fill(RHO);
        jac[self.nj..self.nj + m].fill(-1.0);
        jac[self.nj + m..].fill(1.0);
        Ok(())
    }
    fn hess(&mut self, w: &[f64], _sigma: f64, lam: &[f64], mu: f64, vals: &mut [f64]) -> Result<(), Halt<E>> {
        let n = self.xr.len();
        self.inner.hess(&w[..n], 0.0, lam, mu, &mut vals[..self.nh])?;
        for (v, d) in vals[self.nh..].iter_mut().zip(&self.d2) {
            *v = mu.sqrt() * d;
        }
        Ok(())
    }
    fn kept(&self) -> &[(usize, usize)] {
        self.inner.kept()
    }
    fn settle(&mut self, w: &mut [f64], g: &mut [f64]) {
        let (n, m) = (self.xr.len(), self.inner.m());
        self.inner.settle(&mut w[..n], g);
        for &(i, _) in self.inner.kept() {
            g[i] = w[n + m + i] - w[n + i];
        }
    }
    fn regular_f(&mut self, w: &[f64], g: &mut [f64]) -> Result<f64, Halt<E>> {
        self.inner.eval(w, 0.0, g)
    }
    fn counts(&mut self) -> &mut Counts {
        self.inner.counts()
    }
    fn user_x(&mut self, w: &[f64]) -> Vec<f64> {
        let n = self.xr.len();
        self.inner.user_x(&w[..n])
    }
    fn largest_x(&self, w: &[f64]) -> f64 {
        self.inner.largest_x(w)
    }
}
