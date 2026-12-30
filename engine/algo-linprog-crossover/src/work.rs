//! The working program A x + s = 0 with one variable per column and per row, scaled by powers of two, with its basis.
//! Variable j < n is column j; variable n + i is s_i = -(Ax)_i with column e_i, bounds [-ru_i, -rl_i] and cost 0.

use crate::certify::Acc;
use crate::{Error, Options, Problem};
use lp_basis_lu::{BasisLu, ColMatrix, Entering, Error as LuError};

pub(crate) const NONE: u32 = u32::MAX;
/// A pivot must be larger than this, and than this times the largest entry of its row or column.
pub(crate) const PIVOT: f64 = 1e-7;
/// The rounding allowance of the final test.
pub(crate) const ROUND: f64 = 1.0 / (1u64 << 44) as f64;

/// Why a step wasn't made.
pub(crate) enum Fault {
    /// Ends the whole call.
    Stop(Error),
    /// Rounding: the basis is as it was before the step.
    Trouble,
}

pub(crate) type Step<T> = Result<T, Fault>;

impl From<Error> for Fault {
    fn from(e: Error) -> Self {
        Fault::Stop(e)
    }
}

impl From<LuError> for Fault {
    fn from(e: LuError) -> Self {
        match e {
            LuError::Cancelled | LuError::TooLarge { .. } => Fault::Stop(e.into()),
            _ => Fault::Trouble,
        }
    }
}

/// A vector with a list of the places that may be nonzero.
#[derive(Default)]
pub(crate) struct Sparse {
    pub val: Vec<f64>,
    pub idx: Vec<u32>,
    seen: Vec<bool>,
}

impl Sparse {
    fn new(len: usize) -> Self {
        Sparse { val: vec![0.0; len], idx: Vec::new(), seen: vec![false; len] }
    }
    fn clear(&mut self) {
        for &j in &self.idx {
            self.val[j as usize] = 0.0;
            self.seen[j as usize] = false;
        }
        self.idx.clear();
    }
    fn add(&mut self, j: usize, v: f64) {
        if !self.seen[j] {
            self.seen[j] = true;
            self.idx.push(j as u32);
        }
        self.val[j] += v;
    }
}

pub(crate) struct Work<'a> {
    pub p: &'a Problem,
    pub opts: &'a Options,
    pub cancel: &'a dyn Fn() -> bool,
    pub m: usize,
    pub n: usize,
    pub a: ColMatrix,
    /// The scaled matrix by rows.
    rptr: Vec<usize>,
    rcol: Vec<u32>,
    rval: Vec<f64>,
    slack: Vec<u32>,
    /// Working value = original value / scale; working reduced cost = original one * scale.
    pub scale: Vec<f64>,
    pub lo: Vec<f64>,
    pub up: Vec<f64>,
    pub cost: Vec<f64>,
    /// The costs with the shifts of the dual simplex method.
    pub cwork: Vec<f64>,
    pub ptol: Vec<f64>,
    pub dtol: Vec<f64>,
    pub x: Vec<f64>,
    pub z: Vec<f64>,
    /// The variable of each slot, and the slot of each variable or `NONE`.
    pub basis: Vec<u32>,
    pub slot: Vec<u32>,
    pub lu: Option<BasisLu>,
    /// The pivot row over the nonbasic variables.
    pub row: Sparse,
    /// Zeros, one per slot.
    pub scratch: Vec<f64>,
    pub primal_pushes: usize,
    pub primal_pivots: usize,
    pub dual_pushes: usize,
    pub dual_pivots: usize,
    pub cleanup: usize,
}

/// The power of two next to v > 0, between 2^-40 and 2^40.
fn power(v: f64) -> f64 {
    let e = v.log2().round();
    if e.is_finite() { 2f64.powi(e.clamp(-40.0, 40.0) as i32) } else { 1.0 }
}

/// Row and column factors: two rounds of dividing by the geometric mean of the least and the largest entry.
fn factors(a: &ColMatrix) -> (Vec<f64>, Vec<f64>) {
    let (m, n) = (a.rows(), a.cols());
    let (mut r, mut c) = (vec![1.0f64; m], vec![1.0f64; n]);
    let entries = |j: usize| {
        let (idx, val) = a.column(j).unwrap_or((&[], &[]));
        idx.iter().map(|&i| i as usize).zip(val.iter().map(|v| v.abs())).filter(|e| e.1 != 0.0)
    };
    if (0..n).all(|j| entries(j).all(|(_, v)| (0.0625..=16.0).contains(&v))) {
        return (r, c);
    }
    for _ in 0..2 {
        let (mut least, mut most) = (vec![f64::INFINITY; m], vec![0.0f64; m]);
        for (j, cj) in c.iter().enumerate() {
            for (i, v) in entries(j) {
                least[i] = least[i].min(v * cj);
                most[i] = most[i].max(v * cj);
            }
        }
        for i in 0..m {
            r[i] = if most[i] > 0.0 { power(1.0 / (least[i].sqrt() * most[i].sqrt())) } else { 1.0 };
        }
        for (j, cj) in c.iter_mut().enumerate() {
            let (mut least, mut most) = (f64::INFINITY, 0.0f64);
            for (i, v) in entries(j) {
                least = least.min(v * r[i]);
                most = most.max(v * r[i]);
            }
            *cj = if most > 0.0 { power(1.0 / (least.sqrt() * most.sqrt())) } else { 1.0 };
        }
    }
    (r, c)
}

impl<'a> Work<'a> {
    pub fn new(p: &'a Problem, x: &[f64], y: &[f64], opts: &'a Options, cancel: &'a dyn Fn() -> bool) -> Result<Self, Error> {
        let (m, n) = (p.rows(), p.cols());
        let total = n + m;
        // the point and the reduced costs in the original units
        let mut acts = vec![Acc::default(); m];
        let mut x0 = vec![0.0; total];
        let mut z0 = vec![0.0; total];
        for j in 0..n {
            let (idx, val) = p.a.column(j).unwrap_or((&[], &[]));
            x0[j] = x[j].max(p.l[j]).min(p.u[j]);
            let mut d = Acc::from(p.c[j]);
            for (&i, &v) in idx.iter().zip(val) {
                acts[i as usize].add(v, x0[j]);
                d.add(-v, y[i as usize]);
            }
            z0[j] = d.value();
        }
        for i in 0..m {
            x0[n + i] = -acts[i].value();
            z0[n + i] = -y[i];
        }
        if x0.iter().chain(&z0).any(|v| !v.is_finite()) {
            return Err(Error::Overflow);
        }
        let mut lo: Vec<f64> = p.l.iter().copied().chain(p.ru.iter().map(|v| -v)).collect();
        let mut up: Vec<f64> = p.u.iter().copied().chain(p.rl.iter().map(|v| -v)).collect();
        let mut cost = p.c.clone();
        cost.resize(total, 0.0);
        // each variable goes to a bound or its reduced cost goes to 0, whichever is nearer
        let near = 0.01 * opts.tol;
        for j in 0..total {
            let v = x0[j].max(lo[j]).min(up[j]);
            let (below, above) = (v - lo[j], up[j] - v);
            if lo[j] == up[j] {
                x0[j] = lo[j];
                if z0[j].abs() <= near * (1.0 + cost[j].abs()) {
                    z0[j] = 0.0;
                }
            } else if z0[j] > near * (1.0 + cost[j].abs()) && below <= z0[j] {
                x0[j] = lo[j];
            } else if z0[j] < -near * (1.0 + cost[j].abs()) && above <= -z0[j] {
                x0[j] = up[j];
            } else {
                z0[j] = 0.0;
                x0[j] = if below.is_finite() && below <= above && below <= near * (1.0 + lo[j].abs()) {
                    lo[j]
                } else if above.is_finite() && above <= near * (1.0 + up[j].abs()) {
                    up[j]
                } else {
                    v
                };
            }
        }
        // scaling, unless it isn't exact
        let (mut r, mut c) = factors(&p.a);
        let exact = |v: f64, f: f64| v * f / f == v && (v == 0.0 || v.is_infinite() || (v * f).is_normal());
        let good = (0..n).all(|j| {
            let (idx, val) = p.a.column(j).unwrap_or((&[], &[]));
            exact(p.c[j], c[j]) && exact(lo[j], 1.0 / c[j]) && exact(up[j], 1.0 / c[j]) && exact(x0[j], 1.0 / c[j])
                && idx.iter().zip(val).all(|(&i, &v)| exact(v, r[i as usize]) && exact(v * r[i as usize], c[j]))
        }) && (0..m).all(|i| [lo[n + i], up[n + i], x0[n + i]].iter().all(|&v| exact(v, r[i])));
        if !good {
            r.fill(1.0);
            c.fill(1.0);
        }
        let mut count = vec![0usize; m + 1];
        let (mut ptr, mut row, mut val) = (vec![0usize], Vec::new(), Vec::new());
        for (j, cj) in c.iter().enumerate() {
            let (idx, v) = p.a.column(j).unwrap_or((&[], &[]));
            for (&i, &v) in idx.iter().zip(v).filter(|e| *e.1 != 0.0) {
                row.push(i as usize);
                val.push(v * r[i as usize] * cj);
                count[i as usize + 1] += 1;
            }
            ptr.push(row.len());
        }
        for i in 0..m {
            count[i + 1] += count[i];
        }
        let (mut rcol, mut rval, mut next) = (vec![0u32; row.len()], vec![0.0; row.len()], count.clone());
        for j in 0..n {
            for k in ptr[j]..ptr[j + 1] {
                let at = next[row[k]];
                (rcol[at], rval[at]) = (j as u32, val[k]);
                next[row[k]] += 1;
            }
        }
        let a = ColMatrix::new(m, n, &ptr, &row, &val)?;
        let scale: Vec<f64> = c.iter().copied().chain(r.iter().map(|v| 1.0 / v)).collect();
        let (mut ptol, mut dtol) = (vec![0.0; total], vec![0.0; total]);
        for j in 0..total {
            let s = scale[j];
            let size = |b: f64| if b.is_finite() { b.abs() } else { 0.0 };
            ptol[j] = 0.5 * (opts.tol + ROUND * size(lo[j]).min(size(up[j]))) / s;
            dtol[j] = 0.5 * (opts.tol + ROUND * cost[j].abs()) * s;
            lo[j] /= s;
            up[j] /= s;
            x0[j] /= s;
            cost[j] *= s;
            z0[j] *= s;
        }
        Ok(Work {
            p, opts, cancel, m, n, a,
            rptr: count, rcol, rval,
            slack: (0..m as u32).collect(),
            scale, lo, up,
            cwork: cost.clone(),
            cost, ptol, dtol,
            x: x0,
            z: z0,
            basis: (n..total).map(|j| j as u32).collect(),
            slot: std::iter::repeat_n(NONE, n).chain(0..m as u32).collect(),
            lu: None,
            row: Sparse::new(total),
            scratch: vec![0.0; m],
            primal_pushes: 0, primal_pivots: 0, dual_pushes: 0, dual_pivots: 0, cleanup: 0,
        })
    }

    pub fn column(&self, j: usize) -> (&[u32], &[f64]) {
        match self.a.column(j) {
            Some(c) => c,
            None => (&self.slack[j - self.n..j - self.n + 1], &[1.0]),
        }
    }
    pub fn row_len(&self, i: usize) -> usize {
        self.rptr[i + 1] - self.rptr[i]
    }
    pub fn is_basic(&self, j: usize) -> bool {
        self.slot[j] != NONE
    }
    pub fn is_free(&self, j: usize) -> bool {
        self.lo[j] == f64::NEG_INFINITY && self.up[j] == f64::INFINITY
    }
    /// Nonbasic variables should be at a bound; a free one at 0.
    pub fn at_bound(&self, j: usize) -> bool {
        self.x[j] == self.lo[j] || self.x[j] == self.up[j]
    }
    /// The bound nearest to x_j, or 0.
    pub fn nearest(&self, j: usize) -> f64 {
        if self.is_free(j) {
            0.0
        } else if self.x[j] - self.lo[j] <= self.up[j] - self.x[j] {
            self.lo[j]
        } else {
            self.up[j]
        }
    }
    /// How far x_j is outside its bounds.
    pub fn outside(&self, j: usize) -> f64 {
        (self.lo[j] - self.x[j]).max(self.x[j] - self.up[j]).max(0.0)
    }
    /// How far z_j is from the signs allowed for a nonbasic variable at x_j.
    pub fn wrong_sign(&self, j: usize) -> f64 {
        if self.lo[j] == self.up[j] {
            0.0
        } else if self.x[j] == self.lo[j] {
            (-self.z[j]).max(0.0)
        } else if self.x[j] == self.up[j] {
            self.z[j].max(0.0)
        } else {
            self.z[j].abs()
        }
    }
    pub fn poll(&self) -> Step<()> {
        if (self.cancel)() { Err(Fault::Stop(Error::Cancelled)) } else { Ok(()) }
    }

    pub fn set_basis(&mut self, basis: Vec<u32>) {
        self.slot.fill(NONE);
        for (p, &j) in basis.iter().enumerate() {
            self.slot[j as usize] = p as u32;
        }
        self.basis = basis;
        self.lu = None;
    }

    /// Factors the basis afresh. Dependent columns are replaced by slacks; the variables that leave keep their values.
    /// Returns whether the basis has changed.
    pub fn refactor(&mut self) -> Result<bool, Error> {
        let lu_opts = lp_basis_lu::Options { max_entries: self.opts.max_entries, ..Default::default() };
        let mut changed = false;
        // (none of the paths below goes back to the old factors: they would only take memory beside the new ones)
        self.lu = None;
        for _ in 0..4 {
            let list: Vec<usize> = self.basis.iter().map(|&j| j as usize).collect();
            let lu = match BasisLu::factor(&self.a, &list, lu_opts, self.cancel) {
                Ok(lu) => lu,
                Err(e @ (LuError::Cancelled | LuError::TooLarge { .. })) => return Err(e.into()),
                Err(_) => break,
            };
            if lu.rank() == self.m {
                self.lu = Some(lu);
                return Ok(changed);
            }
            changed = true;
            let mut basis = self.basis.clone();
            for (p, i) in lu.slack_repair() {
                basis[p] = (self.n + i) as u32;
            }
            let mut sorted = basis.clone();
            sorted.sort_unstable();
            if sorted.windows(2).any(|w| w[0] == w[1]) {
                break;
            }
            self.set_basis(basis);
        }
        // the slacks alone always do
        self.set_basis((self.n..self.n + self.m).map(|j| j as u32).collect());
        let list: Vec<usize> = (self.n..self.n + self.m).collect();
        self.lu = Some(BasisLu::factor(&self.a, &list, lu_opts, self.cancel)?);
        Ok(true)
    }

    /// B^-1 times column q, by slots.
    pub fn enter(&mut self, q: usize) -> Step<Entering> {
        let Some(lu) = self.lu.as_mut() else { return Err(Fault::Trouble) };
        let one = [1.0];
        let (idx, val) = match self.a.column(q) {
            Some(c) => c,
            None => (&self.slack[q - self.n..q - self.n + 1], &one[..]),
        };
        Ok(lu.prepare(idx, val, self.cancel)?)
    }

    /// Row p of B^-1 A over the nonbasic variables, into `self.row`; returns row p of B^-1.
    pub fn pivot_row(&mut self, p: usize) -> Step<lp_basis_lu::SparseSolution> {
        let Some(lu) = self.lu.as_mut() else { return Err(Fault::Trouble) };
        let rho = lu.btran_sparse(&[p as u32], &[1.0], self.cancel)?;
        self.row.clear();
        for (&i, &r) in rho.idx.iter().zip(&rho.val) {
            let i = i as usize;
            if self.slot[self.n + i] == NONE {
                self.row.add(self.n + i, r);
            }
            for k in self.rptr[i]..self.rptr[i + 1] {
                let j = self.rcol[k] as usize;
                if self.slot[j] == NONE {
                    self.row.add(j, r * self.rval[k]);
                }
            }
        }
        if self.row.idx.iter().any(|&j| !self.row.val[j as usize].is_finite()) {
            return Err(Fault::Trouble);
        }
        Ok(rho)
    }

    /// Variable q takes slot p. Returns whether the factors should be made afresh.
    pub fn replace(&mut self, p: usize, q: usize, e: &Entering) -> Step<bool> {
        let Some(lu) = self.lu.as_mut() else { return Err(Fault::Trouble) };
        let info = lu.replace(p, e, self.cancel)?;
        self.slot[self.basis[p] as usize] = NONE;
        self.basis[p] = q as u32;
        self.slot[q] = p as u32;
        Ok(info.refactor())
    }

    /// -(Ax + s) by rows, for the present x.
    fn residual(&self) -> Step<Vec<f64>> {
        let mut rhs = vec![Acc::default(); self.m];
        for j in 0..self.n + self.m {
            if self.x[j] != 0.0 {
                let (idx, val) = self.column(j);
                for (&i, &v) in idx.iter().zip(val) {
                    rhs[i as usize].add(-v, self.x[j]);
                }
            }
        }
        let rhs: Vec<f64> = rhs.iter().map(Acc::value).collect();
        if rhs.iter().any(|v| !v.is_finite()) { Err(Fault::Trouble) } else { Ok(rhs) }
    }

    /// The basic variables from the nonbasic ones, with one step of refinement: the residual is a sum in twice the working precision.
    pub fn solve_primal(&mut self) -> Step<()> {
        for &j in &self.basis {
            self.x[j as usize] = 0.0;
        }
        for _ in 0..2 {
            let rhs = self.residual()?;
            let Some(lu) = self.lu.as_mut() else { return Err(Fault::Trouble) };
            let s = lu.ftran(&rhs, self.cancel)?;
            for (&j, v) in self.basis.iter().zip(s.x) {
                self.x[j as usize] += v;
            }
        }
        Ok(())
    }

    /// The reduced cost of variable j for the dual y and the costs `cwork`.
    fn price(&self, j: usize, y: &[f64]) -> f64 {
        let (idx, val) = self.column(j);
        let mut d = Acc::from(self.cwork[j]);
        idx.iter().zip(val).for_each(|(&i, &v)| d.add(-v, y[i as usize]));
        d.value()
    }

    /// The dual and the reduced costs of the costs `cwork`, with a step of refinement as in `solve_primal`; returns the dual, 0 in basic rows.
    pub fn solve_dual(&mut self) -> Step<Vec<f64>> {
        let mut y = vec![0.0; self.m];
        for _ in 0..2 {
            let cb: Vec<f64> = self.basis.iter().map(|&j| self.price(j as usize, &y)).collect();
            if cb.iter().any(|v| !v.is_finite()) {
                return Err(Fault::Trouble);
            }
            let Some(lu) = self.lu.as_mut() else { return Err(Fault::Trouble) };
            let by = lu.btran(&cb, self.cancel)?.x;
            y.iter_mut().zip(by).for_each(|(v, d)| *v += d);
        }
        for (i, v) in y.iter_mut().enumerate() {
            if self.slot[self.n + i] != NONE && self.cwork[self.n + i] == 0.0 {
                *v = 0.0;
            }
        }
        for j in 0..self.n + self.m {
            let z = if self.is_basic(j) {
                0.0
            } else {
                self.price(j, &y)
            };
            if !z.is_finite() {
                return Err(Fault::Trouble);
            }
            self.z[j] = z;
        }
        Ok(y)
    }
}
