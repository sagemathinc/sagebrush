//! The conventions of MATLAB, NumPy, SciPy and R. Which is documented and which observed is in SPEC.md.
//!
//! Two limits of every function here: the rank is a decision by a rule and **can be too large** (see [`RankRule`]; for the two that take an SVD it is as good as the
//! singular values); and if x is out of range for **one** column of b, the whole call is [`LsError::Overflow`]: solve such columns one by one to keep the others.

use crate::cod::{cod, qr_limited, qr_with_ties, Cod, PivotedQr, RankRule, Solution};
use crate::house::largest;
use crate::scalar::Scalar;
use crate::svdjoin::{lstsq_from_svd, SvdInput, SvdRule, SvdSolution};
use crate::types::{zeros, LsError, Mat};
use std::fmt;

// ---- NumPy and SciPy

/// What `numpy.linalg.lstsq` and `scipy.linalg.lstsq` return.
#[derive(Clone, Debug, PartialEq)]
pub struct Lstsq<T> {
    pub x: Mat<T>,
    /// squared residual norms, a number for each right-hand side, or empty (NumPy's and SciPy's rules differ)
    pub residuals: Vec<f64>,
    pub rank: usize,
    /// the singular values, for the drivers that have them
    pub s: Option<Vec<f64>>,
}

fn squares(v: &[f64]) -> Vec<f64> {
    v.iter().map(|x| x * x).collect()
}

/// `numpy.linalg.lstsq(a, b, rcond)` from a's SVD. `rcond` None: max(m, n) 2^-52. The residuals are empty unless m > n and the rank
/// is n. A column of b with a NaN or an infinity gives a column of NaN in x, and a NaN residual.
pub fn numpy_lstsq<T: Scalar>(d: &SvdInput<T>, b: &Mat<T>, rcond: Option<f64>, cancel: &dyn Fn() -> bool) -> Result<Lstsq<T>, LsError> {
    let (m, n) = (d.u.rows(), d.v.rows());
    let rcond = rcond.unwrap_or(m.max(n) as f64 * f64::EPSILON);
    if b.rows() != m {
        return Err(LsError::Shape);
    }
    let mut clean = zeros::<T>(b.data().len())?;
    clean.copy_from_slice(b.data());
    let mut bad = zeros::<bool>(b.cols())?;
    if m > 0 {
        for (c, bad) in clean.chunks_exact_mut(m).zip(&mut bad) {
            if !largest(c).1 {
                c.fill(T::default());
                *bad = true;
            }
        }
    }
    let SvdSolution { mut x, rank, residual_norms } = lstsq_from_svd(d, &Mat::new(m, b.cols(), clean)?, SvdRule::Gelsd(rcond), cancel)?;
    let mut residuals = if m > n && rank == n { squares(&residual_norms) } else { Vec::new() };
    for (j, _) in bad.iter().enumerate().filter(|(_, b)| **b) {
        x.data_mut()[j * n..(j + 1) * n].fill(T::from_parts(f64::NAN, f64::NAN));
        if let Some(r) = residuals.get_mut(j) {
            *r = f64::NAN;
        }
    }
    Ok(Lstsq { x, residuals, rank, s: Some(d.s.to_vec()) })
}

/// SciPy's `cond` (None: 2^-52); negative is an error, as there, but for an `empty` matrix, as there. A NaN is always one (not there).
fn scipy_cond(cond: Option<f64>, empty: bool) -> Result<f64, LsError> {
    match cond {
        Some(c) if c.is_nan() => Err(LsError::Tolerance),
        _ if empty => Ok(f64::EPSILON),
        None => Ok(f64::EPSILON),
        Some(c) if c >= 0.0 => Ok(c),
        _ => Err(LsError::Tolerance),
    }
}

/// `scipy.linalg.lstsq(a, b, cond, lapack_driver='gelsy')`. The residuals are empty, but for a matrix without columns, where
/// they are the squared norms of b.
pub fn scipy_lstsq_gelsy<T: Scalar>(a: &Mat<T>, b: &Mat<T>, cond: Option<f64>, cancel: &dyn Fn() -> bool) -> Result<Lstsq<T>, LsError> {
    let empty = a.rows() == 0 || a.cols() == 0;
    let c = scipy_cond(cond, empty)?;
    if a.rows() != b.rows() {
        return Err(LsError::Shape);
    }
    let qr = qr_with_ties(a, 0.0, cancel)?;
    let rank = qr.rank_by_condition(c)?;
    let cod = Cod::new(qr, rank, RankRule::Condition(c), cancel)?;
    let Solution { x, residual_norms } = cod.solve(b, cancel)?;
    let residuals = if a.cols() == 0 { squares(&residual_norms) } else { Vec::new() };
    Ok(Lstsq { x, residuals, rank: rank.rank, s: if empty { Some(Vec::new()) } else { None } })
}

/// The two of SciPy's drivers that use an SVD.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SvdDriver {
    Gelsd,
    Gelss,
}

/// `scipy.linalg.lstsq` with 'gelsd' (its default) or 'gelss', from a's SVD. The residuals: empty for m <= n (but the squared norms of b
/// for n = 0), NaN for m > n and rank < n.
pub fn scipy_lstsq_svd<T: Scalar>(d: &SvdInput<T>, b: &Mat<T>, cond: Option<f64>, driver: SvdDriver, cancel: &dyn Fn() -> bool) -> Result<Lstsq<T>, LsError> {
    let (m, n) = (d.u.rows(), d.v.rows());
    let c = scipy_cond(cond, m == 0 || n == 0)?;
    let rule = if driver == SvdDriver::Gelsd { SvdRule::Gelsd(c) } else { SvdRule::Gelss(c) };
    let r = lstsq_from_svd(d, b, rule, cancel)?;
    let residuals = if n == 0 || (m > n && r.rank == n) {
        squares(&r.residual_norms)
    } else if m > n {
        vec![f64::NAN; b.cols()]
    } else {
        Vec::new()
    };
    Ok(Lstsq { x: r.x, residuals, rank: r.rank, s: Some(d.s.to_vec()) })
}

/// Q, R and P of `scipy.linalg.qr(a, mode=..., pivoting=True)` and of MATLAB's `[Q, R, p] = qr(A, ...)`.
#[derive(Clone, Debug, PartialEq)]
pub struct QrFactors<T> {
    /// m x m, or m x min(m, n)
    pub q: Mat<T>,
    /// m x n, or min(m, n) x n
    pub r: Mat<T>,
    /// column j of A P is column p[j] of A, from 0 (MATLAB: add 1)
    pub p: Vec<usize>,
}

fn factors<T: Scalar>(f: &PivotedQr<T>, economy: bool, cancel: &dyn Fn() -> bool) -> Result<QrFactors<T>, LsError> {
    let k = if economy { f.rows().min(f.cols()) } else { f.rows() };
    Ok(QrFactors { q: f.q(k, cancel)?, r: f.r(k)?, p: f.perm().to_vec() })
}

/// `scipy.linalg.qr(a, mode='full' or 'economic', pivoting=True)`; its 'r' is `r` of 'full'.
pub fn scipy_qr<T: Scalar>(a: &Mat<T>, economic: bool, cancel: &dyn Fn() -> bool) -> Result<QrFactors<T>, LsError> {
    factors(&qr_with_ties(a, 0.0, cancel)?, economic, cancel)
}

// ---- MATLAB

/// Remaining column norms this near to each other are a tie, and the first column wins: in exact arithmetic they are
/// often equal (magic(8)), and rounding must not decide.
const TIE: f64 = 1e-12;

/// `[Q, R, p] = qr(A, "econ" or not, "vector")`.
pub fn matlab_qr<T: Scalar>(a: &Mat<T>, economy: bool, cancel: &dyn Fn() -> bool) -> Result<QrFactors<T>, LsError> {
    factors(&qr_with_ties(a, TIE, cancel)?, economy, cancel)
}

/// MATLAB's warning when the rank is below min(m, n); `Display` gives its text.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RankDeficient {
    pub rank: usize,
    pub tol: f64,
}
impl fmt::Display for RankDeficient {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        // (C's %e: at least two digits of exponent, with a sign)
        let s = format!("{:.6e}", self.tol);
        let (a, e) = s.split_once('e').unwrap_or((&s, "0"));
        let (sign, d) = e.strip_prefix('-').map_or(('+', e), |d| ('-', d));
        write!(f, "Rank deficient, rank = {}, tol =  {a}e{sign}{d:0>2}.", self.rank)
    }
}

/// `decomposition(A, 'qr')` or `decomposition(A, 'cod')`.
#[derive(Clone, Debug)]
pub enum MatlabDecomposition<T> {
    /// A\b is the basic solution, at most `rank` nonzeros
    Qr { qr: PivotedQr<T>, rank: usize, tol: f64 },
    /// A\b is the solution of least norm
    Cod { cod: Cod<T>, tol: f64 },
}

/// The kind of [`matlab_decomposition`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MatlabKind {
    Qr,
    Cod,
}

/// `decomposition(A, kind, 'RankTolerance', tol)`. The rank is the number of |R_kk| > tol; None: max(m, n) 2^-52 |R_11|.
pub fn matlab_decomposition<T: Scalar>(a: &Mat<T>, kind: MatlabKind, tol: Option<f64>, cancel: &dyn Fn() -> bool) -> Result<MatlabDecomposition<T>, LsError> {
    let qr = qr_with_ties(a, TIE, cancel)?;
    // (the default is decided as a ratio, which no scale of A can push out of range)
    let c = a.rows().max(a.cols()) as f64 * f64::EPSILON;
    let rule = tol.map_or(RankRule::Diagonal(c), RankRule::Absolute);
    let rank = qr.rank(rule)?;
    let tol = tol.unwrap_or(qr.first_diagonal_times(c));
    Ok(match kind {
        MatlabKind::Qr => MatlabDecomposition::Qr { qr, rank: rank.rank, tol },
        MatlabKind::Cod => MatlabDecomposition::Cod { cod: Cod::new(qr, rank, rule, cancel)?, tol },
    })
}

impl<T: Scalar> MatlabDecomposition<T> {
    fn qr(&self) -> &PivotedQr<T> {
        match self {
            MatlabDecomposition::Qr { qr, .. } => qr,
            MatlabDecomposition::Cod { cod, .. } => cod.qr(),
        }
    }
    pub fn rank(&self) -> usize {
        match self {
            MatlabDecomposition::Qr { rank, .. } => *rank,
            MatlabDecomposition::Cod { cod, .. } => cod.rank().rank,
        }
    }
    /// The warning a solve prints, if there is one.
    pub fn warning(&self) -> Option<RankDeficient> {
        let (MatlabDecomposition::Qr { tol, .. } | MatlabDecomposition::Cod { tol, .. }) = self;
        let rank = self.rank();
        (rank < self.qr().rows().min(self.qr().cols())).then_some(RankDeficient { rank, tol: *tol })
    }
    /// dA\B
    pub fn solve(&self, b: &Mat<T>, cancel: &dyn Fn() -> bool) -> Result<Mat<T>, LsError> {
        Ok(match self {
            MatlabDecomposition::Qr { qr, rank, .. } => qr.solve_basic(*rank, b, cancel)?.x,
            MatlabDecomposition::Cod { cod, .. } => cod.solve(b, cancel)?.x,
        })
    }
    /// dA'\B (and B/dA from it), for 'cod' alone, as documented: None for 'qr'.
    pub fn solve_adjoint(&self, b: &Mat<T>, cancel: &dyn Fn() -> bool) -> Option<Result<Mat<T>, LsError>> {
        match self {
            MatlabDecomposition::Qr { .. } => None,
            MatlabDecomposition::Cod { cod, .. } => Some(cod.solve_adjoint(b, cancel).map(|s| s.x)),
        }
    }
}

/// A\B for a rectangular A: the basic solution, and the warning. As everywhere in this module: the rank can be too large ([`RankRule`]), and if x is out of
/// range for one column of B the whole call is [`LsError::Overflow`].
pub fn matlab_mldivide<T: Scalar>(a: &Mat<T>, b: &Mat<T>, cancel: &dyn Fn() -> bool) -> Result<(Mat<T>, Option<RankDeficient>), LsError> {
    matlab_solve(a, b, MatlabKind::Qr, None, cancel)
}

/// `lsqminnorm(A, B, tol)`: the solution of least norm. The warning is printed only for the option "warn".
pub fn matlab_lsqminnorm<T: Scalar>(a: &Mat<T>, b: &Mat<T>, tol: Option<f64>, cancel: &dyn Fn() -> bool) -> Result<(Mat<T>, Option<RankDeficient>), LsError> {
    matlab_solve(a, b, MatlabKind::Cod, tol, cancel)
}

fn matlab_solve<T: Scalar>(a: &Mat<T>, b: &Mat<T>, kind: MatlabKind, tol: Option<f64>, cancel: &dyn Fn() -> bool) -> Result<(Mat<T>, Option<RankDeficient>), LsError> {
    if a.rows() != b.rows() {
        return Err(LsError::Shape);
    }
    let d = matlab_decomposition(a, kind, tol, cancel)?;
    Ok((d.solve(b, cancel)?, d.warning()))
}

/// numpy.linalg.pinv's and MATLAB pinv's cheaper relative: the pseudoinverse at the default rank of [`RankRule`].
pub fn pinv_cod<T: Scalar>(a: &Mat<T>, cancel: &dyn Fn() -> bool) -> Result<(Mat<T>, usize), LsError> {
    let c = cod(a, RankRule::default_for(a.rows(), a.cols()), cancel)?;
    Ok((c.pinv(cancel)?, c.rank().rank))
}

// ---- R

/// `qr(x, tol)` of a real matrix (LAPACK = FALSE). For a complex matrix, or LAPACK = TRUE, R's qr is
/// [`crate::qr_pivoted`], with the rank always min(n, p).
#[derive(Clone, Debug)]
pub struct RQr {
    qr: PivotedQr<f64>,
    rank: usize,
}

/// What `qr.coef` returns: NaN where R has NA, which `aliased` marks.
#[derive(Clone, Debug, PartialEq)]
pub struct RCoef {
    pub coef: Mat<f64>,
    /// the columns of x without a coefficient
    pub aliased: Vec<bool>,
}

/// `lm.fit`'s value, for the parts that come from the factorization.
#[derive(Clone, Debug)]
pub struct LmFit {
    pub coefficients: RCoef,
    pub residuals: Mat<f64>,
    pub fitted: Mat<f64>,
    /// `qr.qty(qr, y)`: past the rank, what the first `rank` reflectors leave of y
    pub effects: Mat<f64>,
    pub rank: usize,
    pub df_residual: usize,
    pub qr: RQr,
}

/// `qr(x, tol)`; R's default is 1e-7. A tolerance of 0 or less keeps every column; NaN and infinities are errors, as in R.
pub fn r_qr(x: &Mat<f64>, tol: f64, cancel: &dyn Fn() -> bool) -> Result<RQr, LsError> {
    if !tol.is_finite() {
        return Err(LsError::Tolerance);
    }
    let (qr, rank) = qr_limited(x, tol, cancel)?;
    Ok(RQr { qr, rank })
}

impl RQr {
    pub fn rank(&self) -> usize {
        self.rank
    }
    /// `$pivot` less 1: the columns kept, in their order, then the others.
    pub fn pivot(&self) -> &[usize] {
        self.qr.perm()
    }
    /// The factorization, for `qr.Q`, `qr.R`, `qr.qy` and `qr.qty`. As in R, Q is made of the first `rank` reflectors alone, but `qr.R` is
    /// triangular in the dependent columns too; so there Q R isn't x's column, but differs from it by up to 2 tol times it.
    /// [`PivotedQr::solve_basic`] and [`PivotedQr::rank`] are about x and R, also past R's rank.
    pub fn factorization(&self) -> &PivotedQr<f64> {
        &self.qr
    }
    /// `qr.coef(qr, y)`
    pub fn coef(&self, y: &Mat<f64>, cancel: &dyn Fn() -> bool) -> Result<RCoef, LsError> {
        let mut x = self.qr.solve_basic(self.rank, y, cancel)?.x;
        let p = self.qr.cols();
        let mut aliased = zeros::<bool>(p)?;
        self.pivot()[self.rank..].iter().for_each(|j| aliased[*j] = true);
        for j in 0..y.cols() {
            for i in (0..p).filter(|i| aliased[*i]) {
                x.data_mut()[i + j * p] = f64::NAN;
            }
        }
        Ok(RCoef { coef: x, aliased })
    }
    /// `qr.solve(a, b)`: the coefficients with 0 for NA; an error if the rank is below min(n, p).
    pub fn solve(&self, b: &Mat<f64>, cancel: &dyn Fn() -> bool) -> Result<Mat<f64>, LsError> {
        if b.rows() != self.qr.rows() {
            return Err(LsError::Shape);
        }
        if self.rank < self.qr.rows().min(self.qr.cols()) {
            return Err(LsError::Singular);
        }
        Ok(self.qr.solve_basic(self.rank, b, cancel)?.x)
    }
    /// `qr.resid(qr, y)`
    pub fn resid(&self, y: &Mat<f64>, cancel: &dyn Fn() -> bool) -> Result<Mat<f64>, LsError> {
        let [_, _, r] = self.qr.split(self.rank, y, cancel)?;
        r
    }
    /// `qr.fitted(qr, y)`
    pub fn fitted(&self, y: &Mat<f64>, cancel: &dyn Fn() -> bool) -> Result<Mat<f64>, LsError> {
        let [_, f, _] = self.qr.split(self.rank, y, cancel)?;
        f
    }
}

/// `lm.fit(x, y, tol = tol, singular.ok = singular_ok)`; R's default is 1e-7, TRUE.
pub fn r_lm_fit(x: &Mat<f64>, y: &Mat<f64>, tol: f64, singular_ok: bool, cancel: &dyn Fn() -> bool) -> Result<LmFit, LsError> {
    if x.rows() != y.rows() {
        return Err(LsError::Shape);
    }
    if x.rows() == 0 {
        return Err(LsError::Empty);
    }
    let qr = r_qr(x, tol, cancel)?;
    if !singular_ok && qr.rank < x.cols() {
        return Err(LsError::Singular);
    }
    let coefficients = qr.coef(y, cancel)?;
    let [effects, fitted, residuals] = qr.qr.split(qr.rank, y, cancel)?;
    Ok(LmFit { coefficients, residuals: residuals?, fitted: fitted?, effects: effects?, rank: qr.rank, df_residual: x.rows() - qr.rank, qr })
}
