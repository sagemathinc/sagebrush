//! The linear part L of u' = L u + N(t, u): diagonal, dense, sparse, or with a solver of the caller.

use crate::cx::{all_finite, axpy, c64, check_size, norm2, C64, Cancel, Error, Scalar};
use crate::krylov::{phi_action, KrylovOptions};
use crate::phi::{phi, phi_pair, Matrix};
use crate::tableau::{ExpTableau, Node, Row, Term};
use sagebrush_nd::gemm::{Kernel, Mat};
use sagebrush_nd::lu::{getrf, getrf_work_len, getrs, getrs_work_len};

/// What a stepper asks of L. `weights`, `combine` and `solve` answer `BadInput` to tables, rows, weights and lengths that
/// don't fit L or each other.
pub trait LinearPart<S: Scalar> {
    /// the coefficients of one method for one step size
    type Weights;
    /// a factorization of I - g L
    type Factor;
    fn dim(&self) -> usize;
    fn weights(&self, tab: &ExpTableau, h: f64, cancel: Cancel) -> Result<Self::Weights, Error>;
    /// out = phi_0(c h L) u + h sum_j a_j(h L) n_j for row `r` of the tableau; returns the products with L it used
    #[allow(clippy::too_many_arguments)]
    fn combine(&self, w: &Self::Weights, tab: &ExpTableau, r: usize, h: f64, u: &[S], n: &[Vec<S>], out: &mut [S], cancel: Cancel) -> Result<u64, Error>;
    fn factor(&self, g: f64, cancel: Cancel) -> Result<Self::Factor, Error>;
    /// b := (I - g L)^-1 b
    fn solve(&self, f: &Self::Factor, b: &mut [S]) -> Result<(), Error>;
    /// out = L u; NaN if a length isn't the order of L
    fn apply(&self, u: &[S], out: &mut [S]);
}

const LENGTH: Error = Error::BadInput("a vector has another length than the order of L");
const WEIGHTS: Error = Error::BadInput("the weights belong to another table or another L");

/// Row `r` of the table, if it fits the stages `n`, and all vectors have the length `dim`.
fn fitting<'t, S>(tab: &'t ExpTableau, r: usize, dim: usize, u: &[S], n: &[Vec<S>], out: &[S]) -> Result<&'t Row, Error> {
    if u.len() != dim || out.len() != dim || n.iter().any(|v| v.len() != dim) {
        return Err(LENGTH);
    }
    tab.row(r, n.len())
}

/// Whether stored coefficients (stage, value) are those of a row's stages.
fn same_stages<T>(a: &[(usize, T)], row: &Row) -> bool {
    a.iter().map(|x| x.0).eq(row.a.iter().map(|x| x.0))
}

// ---- diagonal

/// Number types that a diagonal entry can multiply.
pub trait DiagScalar: Scalar {
    fn to_c(self) -> C64;
    fn from_c(z: C64) -> Self;
    fn product(self, o: Self) -> Self;
}
impl DiagScalar for f64 {
    fn to_c(self) -> C64 {
        c64(self, 0.0)
    }
    fn from_c(z: C64) -> f64 {
        z.re
    }
    #[inline]
    fn product(self, o: f64) -> f64 {
        self * o
    }
}
impl DiagScalar for C64 {
    fn to_c(self) -> C64 {
        self
    }
    fn from_c(z: C64) -> C64 {
        z
    }
    #[inline]
    fn product(self, o: C64) -> C64 {
        self * o
    }
}

/// L = diag(d), real or complex.
#[derive(Clone, Debug)]
pub struct Diagonal<S> {
    d: Vec<S>,
}

impl<S: DiagScalar> Diagonal<S> {
    pub fn new(d: Vec<S>) -> Result<Self, Error> {
        check_size(&[d.len(), 2])?;
        if d.is_empty() || !all_finite(&d) {
            return Err(Error::BadInput("a diagonal needs at least one entry, all finite"));
        }
        Ok(Diagonal { d })
    }
}

/// The coefficients of one row, evaluated.
pub struct RowWeights<S> {
    lead: Vec<S>,
    a: Vec<(usize, Vec<S>)>,
}

impl<S: DiagScalar> LinearPart<S> for Diagonal<S> {
    type Weights = Vec<RowWeights<S>>;
    type Factor = Vec<S>;
    fn dim(&self) -> usize {
        self.d.len()
    }
    fn weights(&self, tab: &ExpTableau, h: f64, cancel: Cancel) -> Result<Self::Weights, Error> {
        let n = self.d.len();
        tab.check()?;
        let mut w: Self::Weights = tab
            .rows
            .iter()
            .map(|r| RowWeights { lead: Vec::with_capacity(n), a: r.a.iter().map(|(j, _)| (*j, Vec::with_capacity(n))).collect() })
            .collect();
        let zero = phi(c64(0.0, 0.0))?;
        for (i, &d) in self.d.iter().enumerate() {
            if i % 4096 == 0 {
                crate::cx::poll(cancel)?;
            }
            let z = d.to_c().times(h);
            if !z.is_finite() {
                return Err(Error::Overflow);
            }
            let (half, one) = (phi(z.times(0.5))?, phi(z)?);
            let at = |c: Node| match c {
                Node::Zero => &zero,
                Node::Half => &half,
                Node::One => &one,
            };
            for (r, o) in tab.rows.iter().zip(w.iter_mut()) {
                o.lead.push(S::from_c(at(r.c)[0]));
                for ((_, terms), (_, v)) in r.a.iter().zip(o.a.iter_mut()) {
                    let s = terms.iter().fold(C64::ZERO, |s, t| s + at(t.c)[t.k].times(t.coef));
                    if !s.is_finite() {
                        return Err(Error::Overflow);
                    }
                    v.push(S::from_c(s));
                }
            }
        }
        Ok(w)
    }
    fn combine(&self, w: &Self::Weights, tab: &ExpTableau, r: usize, h: f64, u: &[S], n: &[Vec<S>], out: &mut [S], _: Cancel) -> Result<u64, Error> {
        let row = fitting(tab, r, self.d.len(), u, n, out)?;
        let w = w.get(r).filter(|w| w.lead.len() == u.len() && same_stages(&w.a, row)).ok_or(WEIGHTS)?;
        out.iter_mut().for_each(|o| *o = S::ZERO);
        for (j, v) in &w.a {
            for ((o, &a), &x) in out.iter_mut().zip(v).zip(&n[*j]) {
                *o = *o + a.product(x);
            }
        }
        for ((o, &a), &x) in out.iter_mut().zip(&w.lead).zip(u) {
            *o = a.product(x) + o.times(h);
        }
        Ok(0)
    }
    fn factor(&self, g: f64, _: Cancel) -> Result<Vec<S>, Error> {
        let one = c64(1.0, 0.0);
        self.d
            .iter()
            .map(|d| {
                let z = d.to_c().times(g);
                let p = one - z;
                if p == C64::ZERO {
                    Err(Error::Singular)
                } else if !p.is_finite() {
                    Err(Error::Overflow)
                } else {
                    Ok(S::from_c(one.div(p)))
                }
            })
            .collect()
    }
    fn solve(&self, f: &Vec<S>, b: &mut [S]) -> Result<(), Error> {
        if f.len() != self.d.len() || b.len() != f.len() {
            return Err(LENGTH);
        }
        for (x, &p) in b.iter_mut().zip(f) {
            *x = x.product(p);
        }
        Ok(())
    }
    fn apply(&self, u: &[S], out: &mut [S]) {
        if u.len() != self.d.len() || out.len() != u.len() {
            return out.fill(S::from_c(c64(f64::NAN, f64::NAN)));
        }
        for ((o, &d), &x) in out.iter_mut().zip(&self.d).zip(u) {
            *o = d.product(x);
        }
    }
}

// ---- dense

/// The coefficients of a dense L: real matrices.
pub struct DenseWeights {
    lead: Vec<Matrix>,
    a: Vec<Vec<(usize, Matrix)>>,
}

/// LU factors of I - g L.
pub struct DenseFactor {
    lu: Vec<f64>,
    piv: Vec<usize>,
}

fn sum_terms(terms: &[Term], half: &[Matrix], full: &[Matrix]) -> Matrix {
    let n = full[0].n;
    let mut m = Matrix { n, a: vec![0.0; n * n] };
    for t in terms {
        match t.c {
            Node::Half => axpy(t.coef, &half[t.k].a, &mut m.a),
            Node::One => axpy(t.coef, &full[t.k].a, &mut m.a),
            Node::Zero => m.a.iter_mut().step_by(n + 1).for_each(|v| *v += t.coef * crate::phi::INV_FACT[t.k]),
        }
    }
    m
}

/// The columns of a panel of [`lu_factor`], and of what it updates between two polls.
const PANEL: usize = 64;

/// PA = LU in place, and the interchanges. A matrix of up to 4 panels in one call of the engine's factorization; a
/// larger one panel by panel, so that `cancel` is asked in between.
fn lu_factor(a: &mut [f64], n: usize, cancel: Cancel) -> Result<Vec<usize>, Error> {
    let kern = Kernel::selected();
    let nb = if n <= 4 * PANEL { n } else { PANEL };
    let mut piv = vec![0usize; n];
    let mut work = vec![0.0; getrf_work_len(n, nb).ok_or(Error::TooLarge)?];
    let mut singular = false;
    let mut k = 0;
    while k < n {
        crate::cx::poll(cancel)?;
        let (w, rows) = (nb.min(n - k), n - k);
        let (left, right) = a.split_at_mut((k + w) * n);
        let (before, panel) = left.split_at_mut(k * n);
        // the panel holds L11 and L21, from its entry (k, 0) on
        let panel = &mut panel[k..];
        match getrf(kern, panel, rows, w, n, &mut piv[k..k + w], &mut work) {
            Ok(info) => singular |= info.is_some(),
            Err(_) => return Err(Error::TooLarge),
        }
        for col in before.chunks_exact_mut(n).chain(right.chunks_exact_mut(n)) {
            for (i, &p) in piv[k..k + w].iter().enumerate() {
                col.swap(k + i, k + p);
            }
        }
        for part in right.chunks_mut(PANEL * n) {
            crate::cx::poll(cancel)?;
            let cols = part.len() / n;
            // U12 = L11^-1 A12, also copied out for the update A22 - L21 U12
            let mut top = vec![0.0; w * cols];
            for (col, t) in part.chunks_exact_mut(n).zip(top.chunks_exact_mut(w)) {
                let x = &mut col[k..k + w];
                for j in 0..w {
                    let v = x[j];
                    for i in j + 1..w {
                        x[i] -= v * panel[i + j * n];
                    }
                }
                t.copy_from_slice(x);
            }
            if rows > w {
                let (l, u) = (Mat::new(&panel[w..], rows - w, w, n), Mat::new(&top, w, cols, w));
                let (Some(l), Some(u)) = (l, u) else { return Err(Error::TooLarge) };
                if !kern.gemm_update(&l, &u, &mut part[k + w..], n, &mut work) {
                    return Err(Error::TooLarge);
                }
            }
        }
        for p in &mut piv[k..k + w] {
            *p += k;
        }
        k += w;
    }
    if singular { Err(Error::Singular) } else { Ok(piv) }
}

impl LinearPart<f64> for Matrix {
    type Weights = DenseWeights;
    type Factor = DenseFactor;
    fn dim(&self) -> usize {
        self.n
    }
    fn weights(&self, tab: &ExpTableau, h: f64, cancel: Cancel) -> Result<DenseWeights, Error> {
        tab.check()?;
        let z = self.scaled(h);
        let p = tab.rows.iter().flat_map(|r| &r.a).flat_map(|(_, t)| t).map(|t| t.k).max().unwrap_or(0);
        let f = phi_pair(&z, p, cancel)?;
        let mut w = DenseWeights { lead: Vec::new(), a: Vec::new() };
        for r in &tab.rows {
            crate::cx::poll(cancel)?;
            w.lead.push(sum_terms(&[Term { coef: 1.0, k: 0, c: r.c }], &f.half, &f.full));
            w.a.push(r.a.iter().map(|(j, t)| (*j, sum_terms(t, &f.half, &f.full))).collect());
        }
        Ok(w)
    }
    fn combine(&self, w: &DenseWeights, tab: &ExpTableau, r: usize, h: f64, u: &[f64], n: &[Vec<f64>], out: &mut [f64], _: Cancel) -> Result<u64, Error> {
        let row = fitting(tab, r, self.n, u, n, out)?;
        let (Some(lead), Some(a)) = (w.lead.get(r), w.a.get(r)) else {
            return Err(WEIGHTS);
        };
        if lead.n != self.n || !same_stages(a, row) {
            return Err(WEIGHTS);
        }
        out.iter_mut().for_each(|o| *o = 0.0);
        lead.gemv(1.0, u, out);
        for (j, m) in a {
            m.gemv(h, &n[*j], out);
        }
        Ok(0)
    }
    fn factor(&self, g: f64, cancel: Cancel) -> Result<DenseFactor, Error> {
        let n = self.n;
        let mut lu: Vec<f64> = self.a.iter().map(|v| -g * v).collect();
        lu.iter_mut().step_by(n + 1).for_each(|v| *v += 1.0);
        if !all_finite(&lu) {
            return Err(Error::Overflow);
        }
        let piv = lu_factor(&mut lu, n, cancel)?;
        Ok(DenseFactor { lu, piv })
    }
    fn solve(&self, f: &DenseFactor, b: &mut [f64]) -> Result<(), Error> {
        let n = self.n;
        if f.piv.len() != n || b.len() != n {
            return Err(LENGTH);
        }
        let mut work = vec![0.0; getrs_work_len(n, 1).ok_or(Error::TooLarge)?];
        getrs(Kernel::selected(), &f.lu, n, n, &f.piv, b, 1, n, &mut work).map_err(|_| Error::TooLarge)
    }
    fn apply(&self, u: &[f64], out: &mut [f64]) {
        if u.len() != self.n || out.len() != self.n {
            return out.fill(f64::NAN);
        }
        out.iter_mut().for_each(|o| *o = 0.0);
        self.gemv(1.0, u, out);
    }
}

// ---- sparse

/// A square sparse matrix in compressed rows.
#[derive(Clone, Debug)]
pub struct Csr {
    n: usize,
    start: Vec<usize>,
    col: Vec<usize>,
    val: Vec<f64>,
}

impl Csr {
    /// Row i holds the entries `start[i]..start[i + 1]` of `col` and `val`. Repeated columns add up.
    pub fn new(n: usize, start: Vec<usize>, col: Vec<usize>, val: Vec<f64>) -> Result<Csr, Error> {
        check_size(&[n])?;
        check_size(&[val.len()])?;
        let ok = n > 0
            && n.checked_add(1) == Some(start.len())
            && start[0] == 0
            && start[n] == val.len()
            && start.windows(2).all(|w| w[0] <= w[1])
            && col.len() == val.len()
            && col.iter().all(|&j| j < n)
            && all_finite(&val);
        if ok {
            Ok(Csr { n, start, col, val })
        } else {
            Err(Error::BadInput("malformed compressed rows"))
        }
    }
    /// out = A u; NaN if a length isn't n
    pub fn mul(&self, u: &[f64], out: &mut [f64]) {
        if u.len() != self.n || out.len() != self.n {
            return out.fill(f64::NAN);
        }
        for (o, w) in out.iter_mut().zip(self.start.windows(2)) {
            *o = self.col[w[0]..w[1]].iter().zip(&self.val[w[0]..w[1]]).map(|(&j, &v)| v * u[j]).sum();
        }
    }
}

/// A sparse L whose phi functions act through Krylov spaces. `rel_tol` bounds the estimated 2-norm error of each
/// action relative to |u| + h max |N_j|, not the error of the solution. The estimate contains an allowance for rounding,
/// about 1e-15 |h L| times the growth of e^{s h L} that the Krylov spaces show; where that alone exceeds the tolerance,
/// [`crate::integrate`] answers [`Error::Krylov`]. It is no bound: later steps can amplify an error, above all where L
/// couples unknowns of very different sizes (scale them, or use [`Matrix`]).
#[derive(Clone, Debug)]
pub struct Sparse {
    pub matrix: Csr,
    pub rel_tol: f64,
    pub krylov: KrylovOptions,
}

/// out = phi_0(c h L) u + h sum_j a_j(h L) n_j with one Krylov evaluation per argument c that occurs.
#[allow(clippy::too_many_arguments)]
fn krylov_row(mv: &mut dyn FnMut(&[f64], &mut [f64]), row: &Row, h: f64, u: &[f64], n: &[Vec<f64>], tol: f64, opt: &KrylovOptions, out: &mut [f64], cancel: Cancel) -> Result<u64, Error> {
    let dim = u.len();
    let mut used = 0;
    out.iter_mut().for_each(|o| *o = 0.0);
    for c in [Node::Zero, Node::Half, Node::One] {
        // b_k = sum_j h coef n_j over the terms phi_k(c h L); u joins b_0 at the row's own node
        let mut b: Vec<Vec<f64>> = vec![Vec::new(); 5];
        if c == row.c {
            b[0] = u.to_vec();
        }
        for (j, terms) in &row.a {
            for t in terms.iter().filter(|t| t.c == c) {
                if b[t.k].is_empty() {
                    b[t.k] = vec![0.0; dim];
                }
                axpy(h * t.coef, &n[*j], &mut b[t.k]);
            }
        }
        while b.last().is_some_and(|v| v.is_empty()) {
            b.pop();
        }
        if b.is_empty() {
            continue;
        }
        if c == Node::Zero {
            for (k, v) in b.iter().enumerate() {
                axpy(crate::phi::INV_FACT[k], v, out);
            }
            continue;
        }
        let refs: Vec<&[f64]> = b.iter().map(|v| v.as_slice()).collect();
        if !b.iter().all(|v| all_finite(v)) {
            return Err(Error::Overflow);
        }
        let r = phi_action(mv, dim, c.value() * h, &refs, tol, opt, cancel)?;
        // 1e-9: the substeps' shares of tol add up to 1 only up to rounding
        if r.error_estimate > tol * (1.0 + 1e-9) {
            return Err(Error::Krylov);
        }
        used += r.products;
        axpy(1.0, &r.value, out);
    }
    Ok(used)
}

impl LinearPart<f64> for Sparse {
    type Weights = ();
    type Factor = ();
    fn dim(&self) -> usize {
        self.matrix.n
    }
    fn weights(&self, tab: &ExpTableau, _: f64, _: Cancel) -> Result<(), Error> {
        tab.check()?;
        if self.rel_tol > 0.0 && self.rel_tol < 1.0 {
            Ok(())
        } else {
            Err(Error::BadInput("rel_tol lies strictly between 0 and 1"))
        }
    }
    fn combine(&self, _: &(), tab: &ExpTableau, r: usize, h: f64, u: &[f64], n: &[Vec<f64>], out: &mut [f64], cancel: Cancel) -> Result<u64, Error> {
        let row = fitting(tab, r, self.matrix.n, u, n, out)?;
        let size = norm2(u) + h * n.iter().fold(0.0f64, |m, v| m.max(norm2(v)));
        if !size.is_finite() {
            out.iter_mut().for_each(|o| *o = f64::NAN);
            return Ok(0);
        }
        let mut mv = |x: &[f64], y: &mut [f64]| self.matrix.mul(x, y);
        // size may be 0 (u = 0, N = 0), and the product may underflow
        let tol = (self.rel_tol * size).max(f64::MIN_POSITIVE);
        krylov_row(&mut mv, row, h, u, n, tol, &self.krylov, out, cancel)
    }
    fn factor(&self, _: f64, _: Cancel) -> Result<(), Error> {
        Err(Error::NeedSolver)
    }
    fn solve(&self, _: &(), _: &mut [f64]) -> Result<(), Error> {
        Err(Error::NeedSolver)
    }
    fn apply(&self, u: &[f64], out: &mut [f64]) {
        self.matrix.mul(u, out);
    }
}

/// Any linear part, with the caller's own solver: `solver(g, b)` overwrites b by (I - g L)^-1 b, or returns false.
pub struct WithSolver<L, F> {
    pub linear: L,
    pub solver: F,
}

impl<S: Scalar, L: LinearPart<S>, F: Fn(f64, &mut [S]) -> bool> LinearPart<S> for WithSolver<L, F> {
    type Weights = L::Weights;
    type Factor = f64;
    fn dim(&self) -> usize {
        self.linear.dim()
    }
    fn weights(&self, tab: &ExpTableau, h: f64, cancel: Cancel) -> Result<Self::Weights, Error> {
        self.linear.weights(tab, h, cancel)
    }
    fn combine(&self, w: &Self::Weights, tab: &ExpTableau, r: usize, h: f64, u: &[S], n: &[Vec<S>], out: &mut [S], cancel: Cancel) -> Result<u64, Error> {
        self.linear.combine(w, tab, r, h, u, n, out, cancel)
    }
    fn factor(&self, g: f64, _: Cancel) -> Result<f64, Error> {
        Ok(g)
    }
    fn solve(&self, g: &f64, b: &mut [S]) -> Result<(), Error> {
        if b.len() != self.dim() {
            return Err(LENGTH);
        }
        if (self.solver)(*g, b) {
            Ok(())
        } else {
            Err(Error::Singular)
        }
    }
    fn apply(&self, u: &[S], out: &mut [S]) {
        self.linear.apply(u, out);
    }
}
