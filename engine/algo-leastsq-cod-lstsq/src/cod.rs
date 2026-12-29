//! The factorizations as values: [`PivotedQr`] and [`Cod`], and the solutions they give.

use crate::house::{apply_q, largest, Reflectors};
use crate::rank::{abs, estimate, Estimate};
use crate::scalar::{amax1, ask, exponent, greater, ldexp, nrm2, scale2, Ctx, Scalar};
use crate::types::{size, zeros, LsError, Mat};
use crate::tz::{solve_lower, solve_upper, tzrzf, Rz};

/// How the numerical rank is decided from R. A zero diagonal entry always ends the count, so T is never singular.
///
/// **The rank can be too large.** R's diagonal and the condition estimate can both miss that R is nearly singular (Kahan's matrix); under
/// `Condition` it is never too small. A rank is a decision by the rule named, not a fact about A.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum RankRule {
    /// the largest k for which the condition number of the leading k x k part of R, as estimated by incremental condition
    /// estimation (LAPACK's xGELSY), is at most 1 / tau; 0 <= tau < 1
    Condition(f64),
    /// the leading k with |R_kk| > tau |R_11|; 0 <= tau < 1
    Diagonal(f64),
    /// the leading k with |R_kk| > tol; tol >= 0
    Absolute(f64),
    /// this rank, if the diagonal has no zero before it
    Fixed(usize),
}
impl RankRule {
    /// `Condition(max(m, n) 2^-52)`
    pub fn default_for(m: usize, n: usize) -> RankRule {
        RankRule::Condition((m.max(n) as f64 * f64::EPSILON).min(0.5))
    }
}

/// A rank, and what it rests on.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rank {
    pub rank: usize,
    /// ICE's estimates of the largest and the least singular value of the leading rank x rank part of R, as measured for
    /// `Condition`; for the other rules the largest and the least |R_kk| kept. In A's units (they may overflow or underflow there).
    pub smax: f64,
    pub smin: f64,
}

/// A P = Q R with column pivoting.
#[derive(Clone, Debug)]
pub struct PivotedQr<T> {
    m: usize,
    n: usize,
    /// the factorization of A with column perm[j] divided by 2^e[j]: the same Q, and R's column j divided by it
    a: Vec<T>,
    tau: Vec<T>,
    /// Q is the product of the first `kept` reflectors: all, or for R's own factorization as many as its rank
    kept: usize,
    perm: Vec<usize>,
    /// empty: all 0
    e: Vec<i32>,
}

/// The power of two to take out of numbers of which the largest is `big`: none unless it is under 2^-700, or 2^1001 or more. Large ones
/// go down no further than needed, so that small entries beside them keep their bits.
fn exponent_out(big: f64) -> i32 {
    match if big == 0.0 { 0 } else { exponent(big) } {
        x if x < -700 => x,
        x if x > 1000 => x - 960,
        _ => 0,
    }
}

/// How many entries a plain pass over a matrix takes between two questions to `cancel`.
const PIECE: usize = 1 << 22;

/// A, each column divided by its own power of two, 2^e with e by [`exponent_out`], or for `every` column so that its largest part is in [1, 2); e is
/// empty if there are none.
fn scaled<T: Scalar>(a: &Mat<T>, every: bool, cancel: &dyn Fn() -> bool) -> Result<(Vec<T>, Vec<i32>), LsError> {
    let (m, n) = (a.rows(), a.cols());
    // (in pieces: at the largest sizes a pass over all of A takes a good part of a second)
    ask(cancel, 0, 0)?;
    for (i, c) in a.data().chunks(PIECE).enumerate() {
        ask(cancel, i, PIECE)?;
        if !largest(c).1 {
            return Err(LsError::NotFinite);
        }
    }
    let mut w = zeros::<T>(size(m, n)?)?;
    for (i, (w, a)) in w.chunks_mut(PIECE).zip(a.data().chunks(PIECE)).enumerate() {
        ask(cancel, i, PIECE)?;
        w.copy_from_slice(a);
    }
    let mut e = Vec::new();
    for (j, c) in w.chunks_exact_mut(m.max(1)).enumerate() {
        ask(cancel, j, m)?;
        let big = largest(c).0;
        let x = if every && big > 0.0 { exponent(big) } else { exponent_out(big) };
        if x != 0 {
            if e.is_empty() {
                e = zeros::<i32>(n)?;
            }
            e[j] = x;
            c.iter_mut().for_each(|v| *v = scale2(*v, -x));
        }
    }
    Ok((w, e))
}
/// e in the order of the columns of A P
fn permuted(e: Vec<i32>, perm: &[usize]) -> Vec<i32> {
    if e.is_empty() {
        e
    } else {
        perm.iter().map(|p| e[*p]).collect()
    }
}

/// Each column of B by its own power of two, 2^-e, with e by [`exponent_out`].
fn scaled_rhs<T: Scalar>(b: &Mat<T>, rows: usize, cancel: &dyn Fn() -> bool) -> Result<(Vec<T>, Vec<i32>), LsError> {
    let (m, s) = (b.rows(), b.cols());
    let mut w = zeros::<T>(size(rows, s)?)?;
    let mut e = zeros::<i32>(s)?;
    for j in 0..s {
        ask(cancel, j, m)?;
        let c = &b.data()[j * m..(j + 1) * m];
        let (big, finite) = largest(c);
        if !finite {
            return Err(LsError::NotFinite);
        }
        e[j] = exponent_out(big);
        w[j * rows..].iter_mut().zip(c).for_each(|(w, c)| *w = scale2(*c, -e[j]));
    }
    Ok((w, e))
}

fn finite<T: Scalar>(c: &[T]) -> bool {
    c.iter().all(|x| x.re().is_finite() && x.im().is_finite())
}

/// (The norm of a column with entries near the largest double can be over it.)
pub(crate) fn in_range<T: Scalar>(a: Mat<T>) -> Result<Mat<T>, LsError> {
    if finite(a.data()) {
        Ok(a)
    } else {
        Err(LsError::Overflow)
    }
}

/// A right-hand side whose solution overflows on the way goes this much lower, again and again, until its largest part is about 2^LOWEST.
/// (In small steps: too low, and the parts of x that matter could underflow. At the lowest 74 bits are left: what underflows in b is less than its
/// rounding errors.)
const STEP: i32 = 300;
const LOWEST: i32 = -1000;

/// Runs `solve`, which takes any number of columns of B to x's (n rows) and residual norms. If a column's x overflows on the way (T as near
/// to singular as a rule with tolerance 0 allows), that column **alone** is solved again, 2^300 lower each time; no
/// other column is touched. x gets back its scale.
pub(crate) fn with_range<T: Scalar>(b: &Mat<T>, rows: usize, n: usize, cancel: &dyn Fn() -> bool, mut solve: impl FnMut(Vec<T>, usize) -> Result<(Vec<T>, Vec<f64>), LsError>) -> Result<(Mat<T>, Vec<f64>), LsError> {
    let s = b.cols();
    let (w, eb) = scaled_rhs(b, rows, cancel)?;
    let (mut x, mut res) = solve(w, s)?;
    // (the residual norms come from Q^H b, which doesn't overflow: they stay)
    res.iter_mut().zip(&eb).for_each(|(r, e)| *r = ldexp(*r, *e));
    let mut bad = Vec::new();
    for j in 0..s {
        ask(cancel, j, n)?;
        let c = &mut x[j * n..(j + 1) * n];
        if !finite(c) {
            bad.push(j);
        } else if eb[j] != 0 {
            c.iter_mut().for_each(|x| *x = scale2(*x, eb[j]));
        }
    }
    let mut low = 1024;
    while !bad.is_empty() {
        if low <= LOWEST {
            return Err(LsError::Overflow);
        }
        low -= STEP;
        let mut w = zeros::<T>(size(rows, bad.len())?)?;
        let mut e = zeros::<i32>(bad.len())?;
        for (i, j) in bad.iter().enumerate() {
            let c = &b.data()[j * rows..(j + 1) * rows];
            // (from where it was, and no lower than LOWEST)
            let x = exponent(largest(c).0);
            e[i] = x - (x - eb[*j] + low - 1024).max(LOWEST);
            w[i * rows..].iter_mut().zip(c).for_each(|(w, c)| *w = scale2(*c, -e[i]));
        }
        let (y, _) = solve(w, bad.len())?;
        let mut left = Vec::new();
        for (i, j) in bad.iter().enumerate() {
            let c = &y[i * n..(i + 1) * n];
            if finite(c) {
                x[j * n..(j + 1) * n].iter_mut().zip(c).for_each(|(x, y)| *x = scale2(*y, e[i]));
            } else {
                left.push(*j);
            }
        }
        bad = left;
    }
    // (an entry over the largest double in B's and A's units is an error too)
    Ok((in_range(Mat::new(n, s, x)?)?, res))
}

/// x = P [y; 0], for y with n rows
fn unpermute<T: Scalar>(perm: &[usize], y: &mut [T], cancel: &dyn Fn() -> bool) -> Result<(), LsError> {
    let n = perm.len();
    if n == 0 {
        return Ok(());
    }
    let mut t = zeros::<T>(n)?;
    for (j, c) in y.chunks_exact_mut(n).enumerate() {
        ask(cancel, j, n)?;
        for (p, v) in perm.iter().zip(c.iter()) {
            t[*p] = *v;
        }
        c.copy_from_slice(&t);
    }
    Ok(())
}

/// Divides the first rows of columns of length n by 2^e.
fn down<T: Scalar>(y: &mut [T], n: usize, e: &[i32]) {
    if e.is_empty() {
        return;
    }
    for c in y.chunks_exact_mut(n) {
        c.iter_mut().zip(e).for_each(|(c, e)| *c = scale2(*c, -e));
    }
}
/// Columns of m rows back from [`scaled_rhs`]
fn unscaled<T: Scalar>(mut w: Vec<T>, m: usize, e: &[i32]) -> Result<Mat<T>, LsError> {
    for (c, e) in w.chunks_exact_mut(m.max(1)).zip(e).filter(|(_, e)| **e != 0) {
        c.iter_mut().for_each(|x| *x = scale2(*x, *e));
    }
    in_range(Mat::new(m, e.len(), w)?)
}

/// The first r rows of columns of length m, as columns of length n, zeros below.
fn head<T: Scalar>(b: &[T], m: usize, r: usize, n: usize, s: usize) -> Result<Vec<T>, LsError> {
    let mut y = zeros::<T>(size(n, s)?)?;
    for j in 0..s {
        y[j * n..j * n + r].copy_from_slice(&b[j * m..j * m + r]);
    }
    Ok(y)
}
fn tails<T: Scalar>(b: &[T], m: usize, r: usize, s: usize) -> Result<Vec<f64>, LsError> {
    let mut t = zeros::<f64>(s)?;
    t.iter_mut().enumerate().for_each(|(j, t)| *t = nrm2(&b[j * m + r..(j + 1) * m]));
    Ok(t)
}

/// x = z 2^e with z's larger part in [1, 2), or z = 0
fn apart<T: Scalar>(x: T, e: i32) -> (T, i32) {
    let k = exponent(amax1(x));
    if x == T::default() { (x, i32::MIN / 2) } else { (scale2(x, -k), e + k) }
}
fn highest<T: Scalar>(v: &[(T, i32)]) -> i32 {
    v.iter().map(|(_, e)| *e).max().unwrap_or(0)
}
/// The 2-norm, as a number and an exponent
fn together<T: Scalar>(v: &[(T, i32)]) -> (f64, i32) {
    let top = highest(v);
    let w: Vec<T> = v.iter().map(|(z, e)| scale2(*z, e - top)).collect();
    (nrm2(&w), top)
}

/// Least-squares solutions, a column for each right-hand side.
#[derive(Clone, Debug, PartialEq)]
pub struct Solution<T> {
    pub x: Mat<T>,
    /// ||(Q^H b)(r+1:m)||: the norm of b - A' x for the matrix A' of rank r that was solved with
    /// (A' = A when nothing was dropped). It is right to c u (||A|| ||x|| + ||b||), for c see SPEC.md, not to u times itself.
    pub residual_norms: Vec<f64>,
}

/// The factorization A P = Q R with column pivoting (Businger and Golub).
pub fn qr_pivoted<T: Scalar>(a: &Mat<T>, cancel: &dyn Fn() -> bool) -> Result<PivotedQr<T>, LsError> {
    qr_with_ties(a, 0.0, cancel)
}

/// [`qr_pivoted`], with columns whose remaining norms are within a relative `tie` (at most 1e-6) of the largest taken as equal.
pub(crate) fn qr_with_ties<T: Scalar>(a: &Mat<T>, tie: f64, cancel: &dyn Fn() -> bool) -> Result<PivotedQr<T>, LsError> {
    let (m, n) = (a.rows(), a.cols());
    let (mut w, e) = scaled(a, false, cancel)?;
    let (tau, perm) = crate::qrcp::geqp3(&mut Ctx::new(cancel), &mut w, m, n, &e, tie)?;
    let e = permuted(e, &perm);
    Ok(PivotedQr { m, n, a: w, kept: tau.len(), tau, perm, e })
}

/// The factorization with dependent columns last, as R's `qr` has it; also the rank. Q is the product of the first `rank` reflectors, as in R: see SPEC.md.
pub(crate) fn qr_limited(a: &Mat<f64>, tol: f64, cancel: &dyn Fn() -> bool) -> Result<(PivotedQr<f64>, usize), LsError> {
    let (m, n) = (a.rows(), a.cols());
    // Every column at its own size: a huge column can come after a small one here, and then y_j = c_j / R_jj must not underflow, since R_ij y_j is as large as c.
    // (With column pivoting R_jj is no smaller than what follows it, and |R_ij| <= |R_ii|: what y_j loses is nothing to y_i.)
    let (mut w, e) = scaled(a, true, cancel)?;
    // (the rule compares norms within a column: the columns' factors don't matter to it)
    let (tau, perm, r) = crate::limited::qr_dependent_last(&mut Ctx::new(cancel), &mut w, m, n, tol)?;
    let e = permuted(e, &perm);
    Ok((PivotedQr { m, n, a: w, tau, kept: r, perm, e }, r))
}

impl<T: Scalar> PivotedQr<T> {
    pub fn rows(&self) -> usize {
        self.m
    }
    pub fn cols(&self) -> usize {
        self.n
    }
    /// Column j of A P is column `perm()[j]` of A (from 0).
    pub fn perm(&self) -> &[usize] {
        &self.perm
    }
    /// column j's exponent
    fn ej(&self, j: usize) -> i32 {
        self.e.get(j).copied().unwrap_or(0)
    }
    /// Q's reflectors
    fn refl(&self) -> Reflectors<'_, T> {
        self.first(self.kept)
    }
    /// The first r reflectors that made R. Later ones don't touch the first r rows, nor the norm of the rest: they are all that a solution of rank r needs.
    fn first(&self, r: usize) -> Reflectors<'_, T> {
        Reflectors { a: &self.a, lda: self.m, m: self.m, off: 0, tau: &self.tau[..r] }
    }
    /// R's first `rows` rows (at most m), n columns.
    pub fn r(&self, rows: usize) -> Result<Mat<T>, LsError> {
        if rows > self.m {
            return Err(LsError::Shape);
        }
        let mut r = Mat::zeros(rows, self.n)?;
        for j in 0..if rows == 0 { 0 } else { self.n } {
            for i in 0..rows.min(j + 1) {
                r.data_mut()[i + j * rows] = scale2(self.a[i + j * self.m], self.ej(j));
            }
        }
        in_range(r)
    }
    /// The first `cols` (at most m) columns of the m x m unitary Q.
    pub fn q(&self, cols: usize, cancel: &dyn Fn() -> bool) -> Result<Mat<T>, LsError> {
        self.q_part(0, cols, cancel)
    }
    fn q_part(&self, from: usize, to: usize, cancel: &dyn Fn() -> bool) -> Result<Mat<T>, LsError> {
        if to > self.m || from > to {
            return Err(LsError::Shape);
        }
        ask(cancel, 0, 0)?;
        let mut q = Mat::zeros(self.m, to - from)?;
        ask(cancel, 0, 0)?;
        for j in from..to {
            q.data_mut()[(j - from) * self.m + j] = T::ONE;
        }
        apply_q(&mut Ctx::new(cancel), &self.refl(), false, q.data_mut(), self.m, to - from)?;
        Ok(q)
    }
    /// Q C, or Q^H C (`adjoint`), for a finite C.
    pub fn apply(&self, adjoint: bool, c: &Mat<T>, cancel: &dyn Fn() -> bool) -> Result<Mat<T>, LsError> {
        if c.rows() != self.m {
            return Err(LsError::Shape);
        }
        if self.m == 0 {
            return Mat::zeros(0, c.cols());
        }
        let (mut w, e) = scaled_rhs(c, self.m, cancel)?;
        apply_q(&mut Ctx::new(cancel), &self.refl(), adjoint, &mut w, self.m, c.cols())?;
        unscaled(w, self.m, &e)
    }
    /// Q^H C, and Q times its first r rows, and Q times the others, for a finite C: each is right wherever it is itself in range.
    pub(crate) fn split(&self, r: usize, c: &Mat<T>, cancel: &dyn Fn() -> bool) -> Result<[Result<Mat<T>, LsError>; 3], LsError> {
        let (m, s) = (self.m, c.cols());
        if c.rows() != m {
            return Err(LsError::Shape);
        }
        if m == 0 {
            return Ok([Mat::zeros(0, s), Mat::zeros(0, s), Mat::zeros(0, s)]);
        }
        let cx = &mut Ctx::new(cancel);
        let (mut w, e) = scaled_rhs(c, m, cancel)?;
        apply_q(cx, &self.refl(), true, &mut w, m, s)?;
        let (mut hi, mut lo) = (zeros::<T>(w.len())?, zeros::<T>(w.len())?);
        for j in 0..s {
            hi[j * m..j * m + r].copy_from_slice(&w[j * m..j * m + r]);
            lo[j * m + r..(j + 1) * m].copy_from_slice(&w[j * m + r..(j + 1) * m]);
        }
        apply_q(cx, &self.refl(), false, &mut hi, m, s)?;
        apply_q(cx, &self.refl(), false, &mut lo, m, s)?;
        Ok([unscaled(w, m, &e), unscaled(hi, m, &e), unscaled(lo, m, &e)])
    }
    /// |R_kk|, each divided by 2^e[k]
    fn diag(&self) -> Vec<f64> {
        (0..self.m.min(self.n)).map(|i| abs(self.a[i + i * self.m])).collect()
    }
    /// c |R_11| in A's units, for a small c (|R_11| itself may be out of range); 0 for an empty matrix
    pub(crate) fn first_diagonal_times(&self, c: f64) -> f64 {
        self.a.first().map_or(0.0, |x| ldexp(c * abs(*x), self.ej(0)))
    }
    /// The numerical rank. This is a decision by a rule, not a fact about A: see SPEC.md.
    pub fn rank(&self, rule: RankRule) -> Result<Rank, LsError> {
        let ok = match rule {
            RankRule::Condition(t) | RankRule::Diagonal(t) => (0.0..1.0).contains(&t),
            RankRule::Absolute(t) => t >= 0.0,
            RankRule::Fixed(r) => r <= self.m.min(self.n),
        };
        if !ok {
            return Err(LsError::Tolerance);
        }
        match rule {
            RankRule::Condition(t) => self.rank_by_condition(t),
            RankRule::Diagonal(t) => {
                let d = self.diag();
                // (t |R_11|, with t's exponent apart: neither may leave the range)
                let et = if t > 0.0 { exponent(t) } else { 0 };
                let t = ldexp(t, -et) * d.first().unwrap_or(&0.0);
                Ok(self.count(&d, |i, x| greater(x, self.ej(i), t, et + self.ej(0))))
            }
            // (|R_kk| itself can be over the largest double, but not over infinity)
            RankRule::Absolute(t) if t.is_infinite() => Ok(self.count(&[], |_, _| false)),
            RankRule::Absolute(t) => Ok(self.count(&self.diag(), |i, x| greater(x, self.ej(i), t, 0))),
            RankRule::Fixed(r) => Ok(self.count(&self.diag(), |i, _| i < r)),
        }
    }
    fn count(&self, d: &[f64], keep: impl Fn(usize, f64) -> bool) -> Rank {
        let r = d.iter().enumerate().take_while(|(i, x)| **x > 0.0 && keep(*i, **x)).count();
        let (hi, lo) = d[..r].iter().enumerate().map(|(i, x)| ldexp(*x, self.ej(i))).fold((0.0f64, f64::INFINITY), |(h, l), x| (h.max(x), l.min(x)));
        Rank { rank: r, smax: hi, smin: if r == 0 { 0.0 } else { lo } }
    }
    /// xGELSY's rule for any tau >= 0 (1 and more keep one column).
    pub(crate) fn rank_by_condition(&self, tau: f64) -> Result<Rank, LsError> {
        let zero = T::default();
        // the unit of the estimates: 2^u. |R_11| goes to [1, 2) if it is small, so that the least singular values keep their digits as long as they can, and
        // to at most 2^1000
        let k = self.m.min(self.n);
        let d = if k == 0 { 0.0 } else { abs(self.a[0]) };
        let u = match if d == 0.0 { 0 } else { exponent(d) + self.ej(0) } {
            x if x < -300 => x,
            x => (x - 1000).max(0),
        };
        let up: Vec<i32> = if u == 0 && self.e.is_empty() { Vec::new() } else { (0..k).map(|j| self.ej(j) - u).collect() };
        // hi tau, with the exponent of tau apart
        let et = if tau > 0.0 && tau.is_finite() { exponent(tau) } else { 0 };
        let t = ldexp(tau, -et);
        // (a least singular value may be under the range: with tolerance 0 the diagonal alone decides)
        let Estimate { rank, smax, smin } = estimate(&self.a, self.m, k, &up, |lo, hi, i| !greater(hi * t, et, lo, 0) && (lo > 0.0 || tau == 0.0) && self.a[i + i * self.m] != zero)?;
        Ok(Rank { rank, smax: ldexp(smax, u), smin: ldexp(smin, u) })
    }
    /// The Frobenius norm of the part of R dropped at rank r, R(r+1:, r+1:).
    pub fn dropped(&self, r: usize) -> f64 {
        let k = self.m.min(self.n);
        if r >= k {
            return 0.0;
        }
        // (n numbers, as many as the permutation has)
        let mut c: Vec<f64> = (r..self.n).map(|j| nrm2(&self.a[j * self.m + r..j * self.m + k.min(j + 1)])).collect();
        let top = c.iter().enumerate().filter(|(_, x)| **x > 0.0).map(|(j, x)| exponent(*x) + self.ej(r + j)).max().unwrap_or(0);
        let u = if self.e.is_empty() { 0 } else { top };
        c.iter_mut().enumerate().for_each(|(j, x)| *x = ldexp(*x, self.ej(r + j) - u));
        ldexp(nrm2(&c), u)
    }
    /// The basic solution at rank r (at most min(m, n), and no zero on R's diagonal before it): x = P [R11^{-1} (Q^H b)(1:r); 0], at most r nonzeros. It
    /// makes ||b - A P [:, 1:r] y|| least; its norm is in general not the least. For R's own factorization r may be over R's rank.
    ///
    /// If x is out of range for **one** column of b the whole call is [`LsError::Overflow`]: solve such columns one by one to keep the others.
    pub fn solve_basic(&self, r: usize, b: &Mat<T>, cancel: &dyn Fn() -> bool) -> Result<Solution<T>, LsError> {
        let (m, n) = (self.m, self.n);
        if b.rows() != m || r > m.min(n) {
            return Err(LsError::Shape);
        }
        let zero = T::default();
        if (0..r).any(|i| self.a[i + i * m] == zero) {
            return Err(LsError::Singular);
        }
        let (x, residual_norms) = with_range(b, m, n, cancel, |mut w, s| {
            let cx = &mut Ctx::new(cancel);
            apply_q(cx, &self.first(r), true, &mut w, m, s)?;
            let res = tails(&w, m, r, s)?;
            let mut y = head(&w, m, r, n, s)?;
            solve_upper(cx, &self.a, m, r, &mut y, n, s)?;
            down(&mut y, n, &self.e[..r.min(self.e.len())]);
            unpermute(&self.perm, &mut y, cancel)?;
            Ok((y, res))
        })?;
        Ok(Solution { x, residual_norms })
    }
}

/// The complete orthogonal decomposition A P = Q [[T, 0], [0, 0]] Z + E, T upper triangular, r x r, not singular.
#[derive(Clone, Debug)]
pub struct Cod<T> {
    qr: PivotedQr<T>,
    rank: Rank,
    rule: RankRule,
    /// T^H (lower triangular), column i divided by 2^f[i]
    l: Vec<T>,
    /// empty: all 0
    f: Vec<i32>,
    /// column i of `l` is about 2^up[i] in size; empty: all 0
    up: Vec<i32>,
    /// part of an entry of R was under the range all the same: see [`Cod::solve`]
    lost: bool,
    /// Z^H = U
    u: Rz<T>,
}

/// The complete orthogonal decomposition of A with the rank by `rule`. (The rank can be too large: see [`RankRule`].)
pub fn cod<T: Scalar>(a: &Mat<T>, rule: RankRule, cancel: &dyn Fn() -> bool) -> Result<Cod<T>, LsError> {
    let qr = qr_pivoted(a, cancel)?;
    let rank = qr.rank(rule)?;
    Cod::new(qr, rank, rule, cancel)
}

/// x of least 2-norm among those with ||b - A' x|| least, for A' = A less what the rank decision drops. The rank can be too large (see [`RankRule`]);
/// if x is out of range for **one** column of b the whole call is [`LsError::Overflow`].
pub fn lstsq_min_norm<T: Scalar>(a: &Mat<T>, b: &Mat<T>, rule: RankRule, cancel: &dyn Fn() -> bool) -> Result<(Solution<T>, Rank), LsError> {
    if a.rows() != b.rows() {
        return Err(LsError::Shape);
    }
    let c = cod(a, rule, cancel)?;
    Ok((c.solve(b, cancel)?, c.rank))
}

impl<T: Scalar> Cod<T> {
    pub(crate) fn new(qr: PivotedQr<T>, rank: Rank, rule: RankRule, cancel: &dyn Fn() -> bool) -> Result<Cod<T>, LsError> {
        // R's row i is about as large as R_ii: it goes to size 1. But an entry of a much smaller column j counts as much, since x_j is that much
        // larger. So where the row has entries under 2^-960 of R_ii it goes higher, as far as those need and at most to 2^960.
        let (mut f, mut up, mut lost) = (Vec::new(), Vec::new(), false);
        if !qr.e.is_empty() {
            (f, up) = (zeros::<i32>(rank.rank)?, zeros::<i32>(rank.rank)?);
            for i in 0..rank.rank {
                ask(cancel, i, qr.n)?;
                let x = exponent(abs(qr.a[i + i * qr.m])) + qr.e[i];
                let least = (i..qr.n).filter(|j| amax1(qr.a[i + j * qr.m]) > 0.0).map(|j| exponent(amax1(qr.a[i + j * qr.m])) + qr.e[j] - x).min().unwrap_or(0);
                up[i] = (-960 - least).clamp(0, 960);
                f[i] = x - up[i];
                lost |= least + up[i] < -1022;
            }
            if up.iter().all(|u| *u == 0) {
                up = Vec::new();
            }
        }
        let (l, u) = tzrzf(&mut Ctx::new(cancel), &qr.a, qr.m, rank.rank, qr.n, &qr.e, &f)?;
        Ok(Cod { qr, rank, rule, l, f, up, lost, u })
    }
    pub fn rank(&self) -> Rank {
        self.rank
    }
    /// The rule that decided the rank.
    pub fn rule(&self) -> RankRule {
        self.rule
    }
    /// The factorization with column pivoting this one was made from: P, Q and R.
    pub fn qr(&self) -> &PivotedQr<T> {
        &self.qr
    }
    /// ||E||_F, what the rank decision dropped.
    pub fn dropped(&self) -> f64 {
        self.qr.dropped(self.rank.rank)
    }
    /// T, r x r; its diagonal is real.
    pub fn t(&self) -> Result<Mat<T>, LsError> {
        let r = self.rank.rank;
        let mut t = Mat::zeros(r, r)?;
        for j in 0..r {
            for i in 0..=j {
                t.data_mut()[i + j * r] = scale2(self.l[j + i * r].conj(), self.f.get(i).copied().unwrap_or(0));
            }
        }
        in_range(t)
    }
    /// Columns from..to of Z^H, before (`plain`) or after P.
    fn zh(&self, from: usize, to: usize, plain: bool, cancel: &dyn Fn() -> bool) -> Result<Mat<T>, LsError> {
        let n = self.qr.n;
        ask(cancel, 0, 0)?;
        let mut z = Mat::zeros(n, to - from)?;
        ask(cancel, 0, 0)?;
        for j in from..to {
            z.data_mut()[(j - from) * n + j] = T::ONE;
        }
        self.u.apply(&mut Ctx::new(cancel), false, z.data_mut(), to - from)?;
        if !plain {
            unpermute(&self.qr.perm, z.data_mut(), cancel)?;
        }
        Ok(z)
    }
    /// The n x n unitary Z.
    pub fn z(&self, cancel: &dyn Fn() -> bool) -> Result<Mat<T>, LsError> {
        let n = self.qr.n;
        let h = self.zh(0, n, true, cancel)?;
        let mut z = Mat::zeros(n, n)?;
        for j in 0..n {
            ask(cancel, j, n)?;
            for i in 0..n {
                z.data_mut()[i + j * n] = h.data()[j + i * n].conj();
            }
        }
        Ok(z)
    }
    /// An orthonormal basis of the range (Q's first r columns).
    pub fn range(&self, cancel: &dyn Fn() -> bool) -> Result<Mat<T>, LsError> {
        self.qr.q_part(0, self.rank.rank, cancel)
    }
    /// An orthonormal basis of the orthogonal complement of the range, the null space of A^H.
    pub fn left_null_space(&self, cancel: &dyn Fn() -> bool) -> Result<Mat<T>, LsError> {
        self.qr.q_part(self.rank.rank, self.qr.m, cancel)
    }
    /// An orthonormal basis of the null space (the last n - r columns of P Z^H).
    pub fn null_space(&self, cancel: &dyn Fn() -> bool) -> Result<Mat<T>, LsError> {
        self.zh(self.rank.rank, self.qr.n, false, cancel)
    }
    /// An orthonormal basis of the row space (the first r columns of P Z^H).
    pub fn row_space(&self, cancel: &dyn Fn() -> bool) -> Result<Mat<T>, LsError> {
        self.zh(0, self.rank.rank, false, cancel)
    }
    /// The least-squares solution of least 2-norm, for every column of b.
    ///
    /// If x is out of range for **one** column of b the whole call is [`LsError::Overflow`]: solve such columns one by one to keep the others.
    ///
    /// At full column rank this is [`PivotedQr::solve_basic`], and each column of A counts at its own size. Below it x is right for the norms of A and x only:
    /// an entry of x far smaller than others can be wrong. If columns of A are over 2^1900 apart, parts of T can be out of range, and x may not solve the
    /// problem; where that matters the residual norm is ||b - A' x|| computed from the x returned.
    pub fn solve(&self, b: &Mat<T>, cancel: &dyn Fn() -> bool) -> Result<Solution<T>, LsError> {
        let (q, r) = (&self.qr, self.rank.rank);
        if b.rows() != q.m {
            return Err(LsError::Shape);
        }
        if r == q.n {
            // (one solution only: no need for T)
            return q.solve_basic(r, b, cancel);
        }
        // (T by columns: a triangular solve with L^H would go through L by rows)
        let t = self.upper(cancel)?;
        let (x, mut residual_norms) = with_range(b, q.m, q.n, cancel, |mut w, s| {
            let cx = &mut Ctx::new(cancel);
            apply_q(cx, &q.first(r), true, &mut w, q.m, s)?;
            let res = tails(&w, q.m, r, s)?;
            let mut y = head(&w, q.m, r, q.n, s)?;
            down(&mut y, q.n, &self.f);
            solve_upper(cx, &t, r, r, &mut y, q.n, s)?;
            self.u.apply(cx, false, &mut y, s)?;
            unpermute(&q.perm, &mut y, cancel)?;
            Ok((y, res))
        })?;
        if self.lost {
            self.true_norms(&x, b, &mut residual_norms, cancel)?;
        }
        Ok(Solution { x, residual_norms })
    }
    /// The first r rows of `start` less M x, for the r x n matrix M with the entries m(i, l) 2^e(l) (l from i on), each product with its exponent apart.
    fn less(&self, m: impl Fn(usize, usize) -> T, start: Option<(&[T], i32)>, x: &[T], rows: &mut Vec<(T, i32)>, terms: &mut [(T, i32)], cancel: &dyn Fn() -> bool) -> Result<(), LsError> {
        let (q, n) = (&self.qr, self.qr.n);
        rows.clear();
        for i in 0..self.rank.rank {
            ask(cancel, i, n)?;
            for l in i..n {
                let ((a, ea), (y, ey)) = (apart(m(i, l), q.ej(l)), apart(x[q.perm[l]], 0));
                terms[l] = apart(-(a * y), ea + ey);
            }
            terms[n] = start.map_or((T::default(), i32::MIN / 2), |(c, e)| apart(c[i], e));
            let top = highest(&terms[i..]);
            rows.push(apart(terms[i..].iter().fold(T::default(), |s, (z, e)| s + scale2(*z, e - top)), top));
        }
        Ok(())
    }
    /// Where the parts of R that T couldn't hold matter to b - A' x: the residual norm of the x returned, computed from it.
    fn true_norms(&self, x: &Mat<T>, b: &Mat<T>, norms: &mut [f64], cancel: &dyn Fn() -> bool) -> Result<(), LsError> {
        let (q, r) = (&self.qr, self.rank.rank);
        let (m, n) = (q.m, q.n);
        let cx = &mut Ctx::new(cancel);
        let mut terms = zeros::<(T, i32)>(n + 1)?;
        let mut rows = Vec::new();
        for (j, norm) in norms.iter_mut().enumerate() {
            cx.check()?;
            let xj = &x.data()[j * n..(j + 1) * n];
            let entry = |i: usize, l: usize| q.a[i + l * m];
            let kept = |i: usize, l: usize| scale2(scale2(entry(i, l), q.ej(l) - self.f[i]), self.f[i] - q.ej(l));
            self.less(|i, l| entry(i, l) - kept(i, l), None, xj, &mut rows, &mut terms, cancel)?;
            let (lost, e) = together(&rows);
            let (mut w, eb) = scaled_rhs(&Mat::new(m, 1, b.data()[j * m..(j + 1) * m].to_vec())?, m, cancel)?;
            if lost == 0.0 || !greater(lost, e, nrm2(&w) * f64::EPSILON, eb[0]) {
                continue;
            }
            apply_q(cx, &q.first(r), true, &mut w, m, 1)?;
            self.less(entry, Some((&w, eb[0])), xj, &mut rows, &mut terms, cancel)?;
            rows.push(apart(T::from_re(nrm2(&w[r..])), eb[0]));
            let (z, e) = together(&rows);
            *norm = ldexp(z, e);
        }
        Ok(())
    }
    fn upper(&self, cancel: &dyn Fn() -> bool) -> Result<Vec<T>, LsError> {
        let r = self.rank.rank;
        let mut t = zeros::<T>(size(r, r)?)?;
        for j in 0..r {
            ask(cancel, j, r)?;
            for i in 0..=j {
                t[i + j * r] = self.l[j + i * r].conj();
            }
        }
        Ok(t)
    }
    /// The same for A^H x = c: c has n rows, x has m. (Also [`LsError::Overflow`] as a whole if **one** column's x is out of range.)
    pub fn solve_adjoint(&self, c: &Mat<T>, cancel: &dyn Fn() -> bool) -> Result<Solution<T>, LsError> {
        let (q, r) = (&self.qr, self.rank.rank);
        let (m, n) = (q.m, q.n);
        if c.rows() != n {
            return Err(LsError::Shape);
        }
        // (here the rows go to size 1 again: what is lost then is under 2^-1074 of c)
        let own: Vec<T>;
        let (mut l, mut f) = (&self.l, self.f.clone());
        if !self.up.is_empty() {
            let mut t = zeros::<T>(self.l.len())?;
            t.copy_from_slice(&self.l);
            for ((t, u), f) in t.chunks_exact_mut(r).zip(&self.up).zip(&mut f) {
                t.iter_mut().for_each(|t| *t = scale2(*t, -u));
                *f += u;
            }
            own = t;
            l = &own;
        }
        let (x, residual_norms) = with_range(c, n, m, cancel, |w, s| {
            let cx = &mut Ctx::new(cancel);
            let mut p = zeros::<T>(w.len())?;
            for j in 0..s {
                cx.ask(j, n)?;
                for i in 0..n {
                    p[j * n + i] = w[j * n + q.perm[i]];
                }
            }
            self.u.apply(cx, true, &mut p, s)?;
            let res = tails(&p, n, r, s)?;
            let mut y = head(&p, n, r, m, s)?;
            solve_lower(cx, l, r, r, &mut y, m, s)?;
            down(&mut y, m, &f);
            apply_q(cx, &q.first(r), false, &mut y, m, s)?;
            Ok((y, res))
        })?;
        Ok(Solution { x, residual_norms })
    }
    /// The pseudoinverse of A less E, n x m: the solutions for the columns of I. [`LsError::Overflow`] if an entry is out of range.
    pub fn pinv(&self, cancel: &dyn Fn() -> bool) -> Result<Mat<T>, LsError> {
        let m = self.qr.m;
        ask(cancel, 0, 0)?;
        if self.rank.rank == 0 {
            return Mat::zeros(self.qr.n, m);
        }
        let mut i = Mat::zeros(m, m)?;
        (0..m).for_each(|j| i.data_mut()[j * m + j] = T::ONE);
        Ok(self.solve(&i, cancel)?.x)
    }
}

#[cfg(test)]
mod tests {
    use super::exponent_out;
    /// From which size numbers are scaled (SPEC.md, "Scale"): whole exponents are compared, so 2^1000 to just under 2^1001 stays as it is.
    #[test]
    fn where_scaling_begins() {
        let two = |e: i32| crate::scalar::ldexp(1.0, e);
        let below = |x: f64| f64::from_bits(x.to_bits() - 1);
        for (big, e) in [(0.0, 0), (1.0, 0), (two(1000), 0), (below(two(1001)), 0), (two(1001), 41), (f64::MAX, 63), (two(-700), 0), (below(two(-700)), -701), (5e-324, -1074)] {
            assert_eq!(exponent_out(big), e, "{big:e}");
        }
    }
}
