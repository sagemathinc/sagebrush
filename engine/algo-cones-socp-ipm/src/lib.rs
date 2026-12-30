//! Second-order cone programs by a homogeneous self-dual interior point method. See SPEC.md.
//!
//! minimise c'x subject to Gx + s = h, Ax = b, s in K; maximise -h'z - b'y subject to G'z + A'y + c = 0, z in K.


mod assess;
mod cone;
mod dd;
mod ipm;
mod ldl;
mod order;
mod scale;
mod size;

pub use size::Size;

/// Polled in long loops; `true` stops the computation with [`Error::Cancelled`].
pub type Cancel<'a> = &'a dyn Fn() -> bool;

/// Polls `cancel` by the work done: about every 10 ms.
pub(crate) struct Watch<'a> {
    cancel: Cancel<'a>,
    since: usize,
}

impl<'a> Watch<'a> {
    pub fn new(cancel: Cancel<'a>) -> Watch<'a> {
        Watch { cancel, since: 0 }
    }
    /// `work`: numbers read or written, more for each if they are reached in no order.
    pub fn tick(&mut self, work: usize) -> Result<(), Error> {
        self.since = self.since.saturating_add(work);
        if self.since > 10_000_000 {
            self.since = 0;
            if (self.cancel)() {
                return Err(Error::Cancelled);
            }
        }
        Ok(())
    }
}

/// A sparse matrix by columns. Row indices within a column may come in any order, but not twice.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Csc {
    pub nrows: usize,
    pub ncols: usize,
    /// `ncols + 1` entries, from 0 to the number of stored entries
    pub colptr: Vec<usize>,
    pub rowidx: Vec<usize>,
    pub values: Vec<f64>,
}

impl Csc {
    /// The zero matrix. With more than [`MAX_DIM`] columns, or if there is no memory for `colptr`, that stays empty and
    /// [`solve`] refuses the matrix.
    pub fn zeros(nrows: usize, ncols: usize) -> Csc {
        let len = if ncols <= MAX_DIM && room(bytes::<usize>(ncols + 1)).is_ok() { ncols + 1 } else { 0 };
        Csc { nrows, ncols, colptr: vec![0; len], rowidx: Vec::new(), values: Vec::new() }
    }

    /// From (row, column, value) in any order; repeated positions are added up.
    pub fn from_triplets(nrows: usize, ncols: usize, t: &[(usize, usize, f64)]) -> Result<Csc, Error> {
        if ncols > MAX_DIM || nrows > MAX_DIM {
            return Err(Error::TooLarge("matrix dimensions"));
        }
        if t.iter().any(|e| e.0 >= nrows || e.1 >= ncols) {
            return Err(Error::BadMatrix("index out of range"));
        }
        // a copy, half a copy for sorting, and the matrix
        room(bytes::<usize>(ncols + 1) + 4 * bytes::<(usize, usize, f64)>(t.len()))?;
        let mut s: Vec<_> = t.to_vec();
        s.sort_by_key(|e| (e.1, e.0));
        let mut m = Csc::zeros(nrows, ncols);
        if m.colptr.len() != ncols + 1 {
            return Err(Error::TooLarge("not enough memory"));
        }
        let mut last = None;
        for (i, j, v) in s {
            if last == Some((i, j)) {
                if let Some(x) = m.values.last_mut() {
                    *x += v;
                }
                continue;
            }
            last = Some((i, j));
            m.rowidx.push(i);
            m.values.push(v);
            m.colptr[j + 1] += 1;
        }
        for j in 0..ncols {
            m.colptr[j + 1] += m.colptr[j];
        }
        Ok(m)
    }

    pub(crate) fn col(&self, j: usize) -> impl Iterator<Item = (usize, f64)> + '_ {
        let r = self.colptr[j]..self.colptr[j + 1];
        self.rowidx[r.clone()].iter().copied().zip(self.values[r].iter().copied())
    }

    fn check_size(&self) -> Result<(), Error> {
        if self.nrows > MAX_DIM || self.ncols > MAX_DIM || self.values.len() > MAX_DIM {
            return Err(Error::TooLarge("matrix dimensions"));
        }
        Ok(())
    }

    /// After the lengths are known to match, so that nothing larger than the caller's own data is allocated.
    fn check(&self) -> Result<(), Error> {
        if self.colptr.len() != self.ncols + 1
            || self.colptr.first() != Some(&0)
            || self.colptr.last() != Some(&self.values.len())
            || self.rowidx.len() != self.values.len()
            || self.colptr.windows(2).any(|w| w[0] > w[1])
        {
            return Err(Error::BadMatrix("inconsistent arrays"));
        }
        if self.rowidx.iter().any(|&i| i >= self.nrows) {
            return Err(Error::BadMatrix("index out of range"));
        }
        let mut seen = vec![usize::MAX; self.nrows];
        for j in 0..self.ncols {
            for &i in &self.rowidx[self.colptr[j]..self.colptr[j + 1]] {
                if seen[i] == j {
                    return Err(Error::BadMatrix("repeated entry"));
                }
                seen[i] = j;
            }
        }
        if self.values.iter().any(|v| !v.is_finite()) {
            return Err(Error::NotFinite);
        }
        Ok(())
    }
}

/// One factor of K; the number is its dimension.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Cone {
    /// all entries >= 0
    NonNeg(usize),
    /// (t, u): t >= ||u||_2
    Soc(usize),
    /// (u, v, w): 2uv >= ||w||^2, u >= 0, v >= 0
    Rotated(usize),
}

impl Cone {
    pub fn dim(self) -> usize {
        match self {
            Cone::NonNeg(k) | Cone::Soc(k) | Cone::Rotated(k) => k,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Problem {
    pub c: Vec<f64>,
    pub g: Csc,
    pub h: Vec<f64>,
    pub a: Csc,
    pub b: Vec<f64>,
    /// factors of K in the order of the rows of G
    pub cones: Vec<Cone>,
}

/// No dimension and no number of stored entries may exceed this: n + m + p and two more for each cone are then below 2^32, the range of
/// the indices.
pub const MAX_DIM: usize = 1 << 29;

#[derive(Clone, Debug, PartialEq)]
pub struct Options {
    pub max_iter: usize,
    /// tolerance of OPTIMAL and of the certificates, in [1e-12, 1e-2]; below about 1e-10 it is often not reached
    pub tol: f64,
    /// tolerance of the NEARLY statuses, at least `tol`, at most 0.1
    pub nearly_tol: f64,
    /// the caller's limit on the entries of the triangular factor, `usize::MAX` for none; the dense blocks it is kept in hold at
    /// most twice as many numbers (8 bytes each)
    pub max_factor_entries: usize,
}

impl Default for Options {
    fn default() -> Self {
        Options { max_iter: 100, tol: 1e-8, nearly_tol: 1e-5, max_factor_entries: usize::MAX }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    /// lengths of c, h, b and the matrices do not match
    Dimension(&'static str),
    /// a cone of dimension 0 (Soc) or below 2 (Rotated), or dimensions that do not sum to the rows of G
    BadCone(&'static str),
    BadMatrix(&'static str),
    /// NaN or infinity in the data
    NotFinite,
    BadOption(&'static str),
    TooLarge(&'static str),
    Cancelled,
    /// a broken invariant of the code itself
    Internal(&'static str),
}

/// Memory for `len` numbers of type T.
pub(crate) fn bytes<T>(len: usize) -> u64 {
    (len as u64).saturating_mul(std::mem::size_of::<T>() as u64)
}

/// `TooLarge` if this many bytes cannot be had in one piece. Asked before a stage of the work with an upper bound of
/// what all its arrays need together, because a failed allocation inside an ordinary `Vec` ends the program. Not in a WebAssembly
/// module: its host admits a call by the same bound (`Size`), and a memory that has grown for the question would not shrink again.
pub(crate) fn room(bytes: u64) -> Result<(), Error> {
    if cfg!(target_arch = "wasm32") {
        return Ok(());
    }
    let mut v: Vec<u8> = Vec::new();
    let ok = usize::try_from(bytes).is_ok_and(|b| v.try_reserve_exact(b).is_ok());
    // without this the compiler may leave the unused allocation out
    std::hint::black_box(&v);
    if ok { Ok(()) } else { Err(Error::TooLarge("not enough memory")) }
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Dimension(s) => write!(f, "dimensions do not match: {s}"),
            Error::BadCone(s) => write!(f, "bad cone: {s}"),
            Error::BadMatrix(s) => write!(f, "bad sparse matrix: {s}"),
            Error::NotFinite => f.write_str("the data contain NaN or infinity"),
            Error::BadOption(s) => write!(f, "bad option: {s}"),
            Error::TooLarge(s) => write!(f, "too large: {s}"),
            Error::Cancelled => f.write_str("cancelled"),
            Error::Internal(s) => write!(f, "internal error: {s}"),
        }
    }
}

impl std::error::Error for Error {}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    Optimal,
    /// (y, z) is a certificate up to `tol`: it only excludes solutions x of norm below about 1/tol (SPEC.md, Section 5)
    PrimalInfeasible,
    /// (x, s) is a certificate up to `tol`: it only excludes dual solutions (y, z) of norm below about 1/tol
    DualInfeasible,
    /// as the three above, but only to `nearly_tol`
    NearlyOptimal,
    NearlyPrimalInfeasible,
    NearlyDualInfeasible,
    /// No claim. The best iterate, or 0 if there is no usable one, and its measured errors, which may be NaN or infinite
    /// if they overflow; x, s, y and z are finite.
    Stalled,
}

/// Why the iteration ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stop {
    Converged,
    NoProgress,
    IterationLimit,
}

/// All measured quantities are recomputed from the caller's data and the returned vectors.
#[derive(Clone, Debug, PartialEq)]
pub struct Solution {
    pub status: Status,
    pub stop: Stop,
    /// empty for the two primal infeasible statuses
    pub x: Vec<f64>,
    pub s: Vec<f64>,
    /// empty for the two dual infeasible statuses
    pub y: Vec<f64>,
    pub z: Vec<f64>,
    /// c'x; +inf / -inf for primal / dual infeasible
    pub primal_objective: f64,
    /// -h'z - b'y; +inf / -inf for primal / dual infeasible
    pub dual_objective: f64,
    /// s'z; NaN for certificates
    pub gap: f64,
    /// ||(Gx + s - h, Ax - b)||_2; for a dual infeasibility certificate ||(Gx + s, Ax)||_2; NaN if there is no x
    pub primal_residual: f64,
    /// ||G'z + A'y + c||_2; for a primal infeasibility certificate ||G'z + A'y||_2; NaN if there is no z
    pub dual_residual: f64,
    /// h'z + b'y or c'x of a certificate (-1 up to rounding); NaN otherwise
    pub ray_value: f64,
    pub iterations: usize,
    pub factor_entries: usize,
    /// pivots replaced by the dynamic regularisation, summed over all factorisations
    pub replaced_pivots: usize,
}

/// The order of elimination for a problem, and how large the factor is with it.
#[derive(Clone, Debug, PartialEq)]
pub struct Plan {
    pub order: Vec<u32>,
    pub size: Size,
}

/// Solves the pair (P), (D).
pub fn solve(p: &Problem, opt: &Options, cancel: Cancel) -> Result<Solution, Error> {
    check(p, opt)?;
    ipm::run(p, opt, None, cancel)
}

/// The first part of [`solve`]: what it says decides the memory that the second part, [`solve_planned`], needs.
pub fn plan(p: &Problem, opt: &Options, cancel: Cancel) -> Result<Plan, Error> {
    check(p, opt)?;
    ipm::plan(p, opt, cancel)
}

/// [`solve`] with the plan of the same problem: the same result.
pub fn solve_planned(p: &Problem, opt: &Options, plan: &Plan, cancel: Cancel) -> Result<Solution, Error> {
    check(p, opt)?;
    ipm::run(p, opt, Some(plan), cancel)
}

fn check(p: &Problem, opt: &Options) -> Result<(), Error> {
    p.g.check_size()?;
    p.a.check_size()?;
    let n = p.c.len();
    if p.g.ncols != n || p.a.ncols != n {
        return Err(Error::Dimension("columns of G and A, length of c"));
    }
    if p.h.len() != p.g.nrows {
        return Err(Error::Dimension("length of h, rows of G"));
    }
    if p.b.len() != p.a.nrows {
        return Err(Error::Dimension("length of b, rows of A"));
    }
    room(bytes::<usize>(p.g.nrows.max(p.a.nrows)))?;
    p.g.check()?;
    p.a.check()?;
    let mut m = 0usize;
    for k in &p.cones {
        match k {
            Cone::Soc(0) => return Err(Error::BadCone("a second-order cone of dimension 0")),
            Cone::Rotated(0 | 1) => return Err(Error::BadCone("a rotated cone of dimension below 2")),
            _ => {}
        }
        m = m.checked_add(k.dim()).ok_or(Error::BadCone("dimensions do not sum to the rows of G"))?;
    }
    if m != p.g.nrows {
        return Err(Error::BadCone("dimensions do not sum to the rows of G"));
    }
    if p.c.iter().chain(&p.h).chain(&p.b).any(|v| !v.is_finite()) {
        return Err(Error::NotFinite);
    }
    if !(opt.tol >= 1e-12 && opt.tol <= 1e-2) {
        return Err(Error::BadOption("tol must be in [1e-12, 1e-2]"));
    }
    if !(opt.nearly_tol >= opt.tol && opt.nearly_tol <= 0.1) {
        return Err(Error::BadOption("nearly_tol must be in [tol, 0.1]"));
    }
    Ok(())
}
