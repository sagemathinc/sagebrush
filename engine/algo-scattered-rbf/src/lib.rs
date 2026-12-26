//! Radial basis function interpolation and smoothing of scattered data in d dimensions: SPEC.md says exactly what.
//!
//! [`Rbf`] uses all points at once; [`LocalRbf`] solves a small system on the q nearest points of each evaluation
//! point. Nothing here panics on any input: every refusal is an [`Error`].
#![allow(clippy::neg_cmp_op_on_partial_ord, clippy::needless_range_loop)]

mod dense;
mod eft;
mod kernels;
mod poly;
mod system;
mod tree;

pub use kernels::Kernel;

use dense::Work;
use poly::Basis;
use std::collections::BinaryHeap;
use system::{ldexp, Eval, Function, Solved};

/// The most points: their numbers are u32s. (What fits in memory is far less for one system: 8 n^2 bytes.)
pub const MAX_POINTS: usize = u32::MAX as usize;
/// A condition estimate above this is refused.
pub const MAX_CONDITION: f64 = 1e15;
/// An answer whose residual can't be shown to be at most this, relative to max |y|, is refused.
pub const MAX_RESIDUAL: f64 = 1e-6;
/// Coordinates above 2^1000 are refused.
const MAX_COORDINATE: f64 = f64::from_bits((1000 + 1023) << 52);

/// Asked again and again in long loops: `true` means stop, and the call returns [`Error::Cancelled`].
pub type Cancel<'a> = &'a dyn Fn() -> bool;

pub(crate) fn check(cancel: Cancel) -> Result<(), Error> {
    if cancel() {
        Err(Error::Cancelled)
    } else {
        Ok(())
    }
}

/// `len` zeros, or `Error::Memory`.
pub(crate) fn zeros(len: usize) -> Result<Vec<f64>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(len).map_err(|_| Error::Memory)?;
    v.resize(len, 0.0);
    Ok(v)
}

/// Which argument an error is about.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Input {
    Points,
    Values,
    Smoothing,
    Evaluation,
}

/// Why there is no answer.
#[derive(Clone, Debug, PartialEq)]
pub enum Error {
    /// d = 0
    Dimension,
    /// the argument's length doesn't fit n and d
    Length(Input),
    /// e is not a finite positive number
    Shape,
    /// m < -1
    Degree,
    /// q = 0
    Neighbours,
    /// no value columns
    NoValues,
    TooManyPoints { most: usize },
    /// NaN or infinity at this position of the argument
    NonFinite(Input, usize),
    NegativeSmoothing(usize),
    DegreeTooSmall { smallest: i32 },
    /// Wendland's C2 function with d > 3
    KernelDimension,
    /// fewer points than monomials (`needed` is None if that number exceeds the limit on points), or none at all
    TooFewPoints { needed: Option<usize> },
    /// x_i = x_j, both without smoothing (in the local form: both among the neighbours of an evaluation point)
    EqualPoints(usize, usize),
    /// P has numerically only this rank
    RankDeficient { rank: usize, columns: usize },
    /// status "ill-conditioned": the condition estimate (infinity if the Cholesky factorization failed), and
    /// [`Report::bound`] if that was the reason
    IllConditioned { condition: f64, bound: Option<f64> },
    /// the numbers leave the safe range of f64
    Range,
    /// the gradient of the linear kernel at its centre
    NotDifferentiable { centre: usize },
    Memory,
    Cancelled,
    /// the local form's system for this evaluation point; indices in `cause` count within its neighbours
    AtPoint { point: usize, cause: Box<Error> },
    /// a size inside the pack was wrong: a bug, not an input error
    Internal,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Dimension => f.write_str("the points need at least one coordinate"),
            Error::Length(i) => write!(f, "the length of the {i:?} argument doesn't match the other sizes"),
            Error::Shape => f.write_str("the shape parameter must be positive and finite"),
            Error::Degree => f.write_str("the polynomial degree must be at least -1"),
            Error::Neighbours => f.write_str("the number of neighbours must be at least 1"),
            Error::NoValues => f.write_str("at least one value per point is needed"),
            Error::TooManyPoints { most } => write!(f, "at most {most} points are allowed"),
            Error::NonFinite(i, at) => write!(f, "NaN or infinity in the {i:?} argument at position {at}"),
            Error::NegativeSmoothing(i) => write!(f, "the smoothing at position {i} is negative"),
            Error::DegreeTooSmall { smallest } => write!(f, "this kernel needs polynomial degree {smallest} at least"),
            Error::KernelDimension => f.write_str("this kernel is positive definite only for dimension 3 at most"),
            Error::TooFewPoints { needed: Some(m) } => write!(f, "at least {m} points are needed"),
            Error::TooFewPoints { needed: None } => f.write_str("the polynomial part has more terms than there may be points"),
            Error::EqualPoints(i, j) => write!(f, "points {i} and {j} are equal and have no smoothing"),
            Error::RankDeficient { rank, columns } => write!(f, "the polynomials are not independent on the points: rank {rank} of {columns}"),
            Error::IllConditioned { condition, bound: None } => write!(f, "ill-conditioned (condition estimate {condition:e})"),
            Error::IllConditioned { condition, bound: Some(b) } => {
                write!(f, "ill-conditioned: rounding may leave a relative residual of {b:e} (condition estimate {condition:e})")
            }
            Error::Range => f.write_str("the numbers leave the range of f64"),
            Error::NotDifferentiable { centre } => write!(f, "not differentiable at data point {centre}"),
            Error::Memory => f.write_str("not enough memory"),
            Error::Cancelled => f.write_str("cancelled"),
            Error::AtPoint { point, cause } => write!(f, "at evaluation point {point}: {cause}"),
            Error::Internal => f.write_str("internal size error"),
        }
    }
}

impl std::error::Error for Error {}

/// The kernel, its shape e and the polynomial degree m (None: the smallest allowed).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Options {
    pub kernel: Kernel,
    pub shape: f64,
    pub degree: Option<i32>,
}

impl Options {
    pub fn new(kernel: Kernel) -> Options {
        Options { kernel, shape: 1.0, degree: None }
    }
}

/// Smoothing: one number for all points, or one for each.
#[derive(Clone, Copy, Debug)]
pub enum Smoothing<'a> {
    Same(f64),
    Each(&'a [f64]),
}

/// What was measured while solving.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Report {
    pub points: usize,
    pub monomials: usize,
    /// the larger of the 1-norm condition estimates of the reduced matrix as computed and of the R of P (1 for an empty
    /// matrix). It doesn't see digits lost when the reduced matrix was formed; `bound` does
    pub condition: f64,
    /// the largest over the value columns of max |y - (K+L)a - Pb| / 2^floor(log2 max|y|), K and P rounded to f64.
    /// It contains that rounding, so for Linear, Cubic and Quintic it can be above `bound`, and above [`MAX_RESIDUAL`]
    pub residual: f64,
    /// an upper bound for the same with the exact K and P; at most [`MAX_RESIDUAL`]
    pub bound: f64,
    /// the largest of |(P^T a)_j| / sum |a|
    pub moment: f64,
    pub steps: usize,
}

/// The checked input: n, k, the degree and the monomials.
struct Problem {
    n: usize,
    k: usize,
    degree: i32,
    smoothing: Vec<f64>,
}

fn finite(v: &[f64], what: Input) -> Result<(), Error> {
    match v.iter().position(|x| !x.is_finite()) {
        Some(i) => Err(Error::NonFinite(what, i)),
        None => Ok(()),
    }
}

fn coordinates(v: &[f64], d: usize, what: Input) -> Result<usize, Error> {
    if v.len() % d != 0 {
        return Err(Error::Length(what));
    }
    finite(v, what)?;
    if v.iter().any(|x| x.abs() > MAX_COORDINATE) {
        return Err(Error::Range);
    }
    Ok(v.len() / d)
}

/// Every check that doesn't need the matrices.
fn validate(points: &[f64], d: usize, values: &[f64], smoothing: Smoothing, o: &Options) -> Result<Problem, Error> {
    if d == 0 {
        return Err(Error::Dimension);
    }
    if !(o.shape > 0.0 && o.shape.is_finite()) {
        return Err(Error::Shape);
    }
    if o.kernel == Kernel::WendlandC2 && d > 3 {
        return Err(Error::KernelDimension);
    }
    let smallest = o.kernel.min_degree();
    let degree = o.degree.unwrap_or(smallest);
    if degree < -1 {
        return Err(Error::Degree);
    }
    if degree < smallest {
        return Err(Error::DegreeTooSmall { smallest });
    }
    if points.len() % d != 0 {
        return Err(Error::Length(Input::Points));
    }
    let n = points.len() / d;
    if n > MAX_POINTS {
        return Err(Error::TooManyPoints { most: MAX_POINTS });
    }
    if n == 0 {
        return Err(Error::TooFewPoints { needed: Some(1) });
    }
    if values.is_empty() {
        return Err(Error::NoValues);
    }
    if values.len() % n != 0 {
        return Err(Error::Length(Input::Values));
    }
    coordinates(points, d, Input::Points)?;
    finite(values, Input::Values)?;
    let mut l = zeros(n)?;
    match smoothing {
        Smoothing::Same(v) => l.fill(v),
        Smoothing::Each(v) if v.len() == n => l.copy_from_slice(v),
        Smoothing::Each(_) => return Err(Error::Length(Input::Smoothing)),
    }
    finite(&l, Input::Smoothing)?;
    if let Some(i) = l.iter().position(|&v| v < 0.0) {
        return Err(Error::NegativeSmoothing(i));
    }
    Ok(Problem { n, k: values.len() / n, degree, smoothing: l })
}

/// Refuses two equal points without smoothing. (Sorting the points with l = 0 brings equal ones together.)
fn equal_points(points: &[f64], d: usize, l: &[f64], cancel: Cancel) -> Result<(), Error> {
    let mut order: Vec<u32> = Vec::new();
    order.try_reserve_exact(l.len()).map_err(|_| Error::Memory)?;
    order.extend((0..l.len() as u32).filter(|&i| l[i as usize] == 0.0));
    let row = |i: u32| &points[i as usize * d..(i as usize + 1) * d];
    check(cancel)?;
    // (finite numbers; -0 = 0 as in ==)
    order.sort_unstable_by(|&a, &b| row(a).partial_cmp(row(b)).unwrap_or(std::cmp::Ordering::Equal).then(a.cmp(&b)));
    check(cancel)?;
    match order.windows(2).filter(|w| row(w[0]) == row(w[1])).map(|w| (w[0], w[1])).min() {
        Some((i, j)) => Err(Error::EqualPoints(i as usize, j as usize)),
        None => Ok(()),
    }
}

fn basis(d: usize, degree: i32, available: usize) -> Result<Basis, Error> {
    match poly::count(d, degree, MAX_POINTS) {
        Some(m) if m <= available => Basis::new(d, degree, m),
        needed => Err(Error::TooFewPoints { needed }),
    }
}

/// The interpolant or smoother on all points.
#[derive(Clone, Debug)]
pub struct Rbf {
    s: Solved,
    d: usize,
    a: Vec<f64>,
    b: Vec<f64>,
}

impl Rbf {
    /// `points`: n x d row by row; `values`: n x k row by row.
    pub fn fit(points: &[f64], d: usize, values: &[f64], smoothing: Smoothing, options: &Options, cancel: Cancel) -> Result<Rbf, Error> {
        let p = validate(points, d, values, smoothing, options)?;
        equal_points(points, d, &p.smoothing, cancel)?;
        let basis = basis(d, p.degree, p.n)?;
        let mut cols = zeros(points.len())?;
        let mut y = zeros(values.len())?;
        transpose(points, p.n, d, &mut cols);
        transpose(values, p.n, p.k, &mut y);
        let mut s = system::solve(options.kernel, options.shape, &basis, p.degree, cols, p.n, y, p.k, &p.smoothing, &mut Work::new()?, cancel)?;
        let (a, b) = (unscaled(&s.f.a, p.n, &s.f)?, unscaled(&s.f.b, basis.len(), &s.f)?);
        account_underflow(&mut s, &a, &b, &p.smoothing)?;
        Ok(Rbf { s, d, a, b })
    }

    pub fn report(&self) -> Report {
        self.s.report
    }

    /// a, n x k row by row.
    pub fn kernel_coefficients(&self) -> &[f64] {
        &self.a
    }

    /// b, M x k row by row, in the order of [`Rbf::exponents`].
    pub fn polynomial_coefficients(&self) -> &[f64] {
        &self.b
    }

    /// The exponents of the monomials, M x d row by row.
    pub fn exponents(&self) -> &[u32] {
        &self.s.f.basis.exponents
    }

    /// c and h: the monomials are formed in (x_t - c_t) / h_t.
    pub fn shift_scale(&self) -> (&[f64], &[f64]) {
        (&self.s.f.shift, &self.s.f.scale)
    }

    /// f at the rows of `x`: one row of k values each.
    pub fn eval(&self, x: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
        self.run(x, self.s.f.k, cancel, |row, e, o| self.s.f.value(row, e, o))
    }

    /// The gradients at the rows of `x`: k rows of d each.
    pub fn gradient(&self, x: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
        let width = self.s.f.k.checked_mul(self.d).ok_or(Error::Memory)?;
        self.run(x, width, cancel, |row, e, o| self.s.f.gradient(row, e, o))
    }

    fn run(&self, x: &[f64], width: usize, cancel: Cancel, f: impl Fn(&[f64], &mut Eval, &mut [f64]) -> Result<(), Error>) -> Result<Vec<f64>, Error> {
        let count = coordinates(x, self.d, Input::Evaluation)?;
        let mut out = zeros(count.checked_mul(width).ok_or(Error::Memory)?)?;
        let mut e = Eval::new(self.s.f.n, self.s.f.basis.len(), self.d)?;
        for (i, (row, o)) in x.chunks_exact(self.d).zip(out.chunks_exact_mut(width)).enumerate() {
            check(cancel)?;
            f(row, &mut e, o).map_err(|c| at_point(i, c))?;
        }
        Ok(out)
    }
}

/// f at the rows of `x`, from the coefficients of an earlier [`Rbf::fit`] (all as its methods give them): the same values, bit for bit,
/// as [`Rbf::eval`] (unless coefficients of one column lie more than 2^1000 apart). `options` are the ones of the fit.
#[allow(clippy::too_many_arguments)]
pub fn evaluate(points: &[f64], d: usize, a: &[f64], b: &[f64], shift: &[f64], scale: &[f64], options: &Options, x: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
    if d == 0 {
        return Err(Error::Dimension);
    }
    let n = coordinates(points, d, Input::Points)?;
    if n == 0 {
        return Err(Error::TooFewPoints { needed: Some(1) });
    }
    if a.is_empty() {
        return Err(Error::NoValues);
    }
    let basis = basis(d, options.degree.unwrap_or(options.kernel.min_degree()), n)?;
    let (m, k) = (basis.len(), a.len() / n);
    if a.len() % n != 0 || b.len() != m * k || shift.len() != d || scale.len() != d {
        return Err(Error::Length(Input::Values));
    }
    let (mut cols, mut sa, mut sb) = (zeros(points.len())?, zeros(a.len())?, zeros(b.len())?);
    transpose(points, n, d, &mut cols);
    transpose(a, n, k, &mut sa);
    transpose(b, m, k, &mut sb);
    let mut exponents: Vec<i32> = Vec::new();
    exponents.try_reserve_exact(k).map_err(|_| Error::Memory)?;
    for c in 0..k {
        // each column to a largest coefficient in [1, 2), so that no product with it leaves the range
        let (ca, cb) = (&mut sa[c * n..(c + 1) * n], &mut sb[c * m..(c + 1) * m]);
        let top = system::max_abs(ca).max(system::max_abs(cb));
        let e = if top > 0.0 && top.is_finite() { system::exponent(top) } else { 0 };
        ca.iter_mut().chain(cb).for_each(|v| *v = ldexp(*v, -e));
        exponents.push(e);
    }
    let (mut s, mut t) = (zeros(d)?, zeros(d)?);
    s.copy_from_slice(shift);
    t.copy_from_slice(scale);
    let count = coordinates(x, d, Input::Evaluation)?;
    let mut out = zeros(count.checked_mul(k).ok_or(Error::Memory)?)?;
    let mut buffers = Eval::new(n, m, d)?;
    let f = Function { n, k, kernel: options.kernel, e: options.shape, cols, basis, shift: s, scale: t, a: sa, b: sb, exponent: exponents };
    for (i, (row, o)) in x.chunks_exact(d).zip(out.chunks_exact_mut(k)).enumerate() {
        check(cancel)?;
        f.value(row, &mut buffers, o).map_err(|c| at_point(i, c))?;
    }
    Ok(out)
}

fn at_point(point: usize, cause: Error) -> Error {
    match cause {
        Error::Cancelled | Error::Memory => cause,
        _ => Error::AtPoint { point, cause: Box::new(cause) },
    }
}

/// out (rows x columns, column by column) := v (row by row)
fn transpose(v: &[f64], rows: usize, columns: usize, out: &mut [f64]) {
    for (i, row) in v.chunks_exact(columns).enumerate() {
        for (j, &x) in row.iter().enumerate() {
            out[j * rows + i] = x;
        }
    }
}

/// The coefficients in the units of y, row by row.
fn unscaled(v: &[f64], rows: usize, s: &Function) -> Result<Vec<f64>, Error> {
    let mut out = zeros(v.len())?;
    for c in 0..s.k {
        for i in 0..rows {
            let x = ldexp(v[c * rows + i], s.exponent[c]);
            if !x.is_finite() {
                return Err(Error::Range);
            }
            out[i * s.k + c] = x;
        }
    }
    Ok(out)
}

/// Coefficients in the units of y can fall below f64's normal range and lose digits, or become 0. Adds what that
/// changes in (1) to the report, and refuses it where it matters.
fn account_underflow(s: &mut Solved, a: &[f64], b: &[f64], l: &[f64]) -> Result<(), Error> {
    let (n, m, k) = (s.f.n, s.f.basis.len(), s.f.k);
    let mut report = s.report;
    for c in 0..k {
        // (scaling back is exact: up from a subnormal number)
        let lost = |scaled: f64, v: f64| (scaled - ldexp(v, -s.f.exponent[c])).abs();
        let (mut sum, mut lost_a, mut lost_l, mut lost_b) = (0.0f64, 0.0f64, 0.0f64, 0.0f64);
        for i in 0..n {
            let e = lost(s.f.a[c * n + i], a[i * k + c]);
            sum += s.f.a[c * n + i].abs();
            lost_a += e;
            lost_l = lost_l.max(l[i] * e);
        }
        for j in 0..m {
            lost_b += lost(s.f.b[c * m + j], b[j * k + c]);
        }
        if lost_a + lost_b > 0.0 {
            let extra = s.phi_size * lost_a + lost_l + s.p_size * lost_b;
            report.residual = report.residual.max(s.report.residual + extra);
            report.bound = report.bound.max(s.report.bound + extra);
            if m > 0 && lost_a > 0.0 {
                report.moment = report.moment.max(s.report.moment + s.p_size * lost_a / sum);
            }
        }
    }
    if !(report.bound <= MAX_RESIDUAL) {
        return Err(Error::Range);
    }
    s.report = report;
    Ok(())
}

/// The local form: each evaluation point uses its q nearest data points.
pub struct LocalRbf {
    n: usize,
    d: usize,
    k: usize,
    q: usize,
    degree: i32,
    options: Options,
    basis: Basis,
    points: Vec<f64>,
    values: Vec<f64>,
    smoothing: Vec<f64>,
    tree: tree::Tree,
}

/// Evaluation points handled together: those with the same neighbours share one system.
const BLOCK: usize = 16_384;

impl LocalRbf {
    /// As [`Rbf::fit`], with the number of neighbours q (at most n are used). Nothing is solved yet.
    #[allow(clippy::too_many_arguments)]
    pub fn new(points: &[f64], d: usize, values: &[f64], smoothing: Smoothing, q: usize, options: &Options, cancel: Cancel) -> Result<LocalRbf, Error> {
        let p = validate(points, d, values, smoothing, options)?;
        let q = q.min(p.n);
        if q == 0 {
            return Err(Error::Neighbours);
        }
        let basis = basis(d, p.degree, q)?;
        let copy = |v: &[f64]| {
            let mut c = zeros(v.len())?;
            c.copy_from_slice(v);
            Ok::<_, Error>(c)
        };
        Ok(LocalRbf {
            n: p.n,
            d,
            k: p.k,
            q,
            degree: p.degree,
            options: *options,
            basis,
            points: copy(points)?,
            values: copy(values)?,
            smoothing: p.smoothing,
            tree: tree::Tree::new(points, p.n, d, cancel)?,
        })
    }

    /// The number of data points.
    pub fn points(&self) -> usize {
        self.n
    }

    /// The indices of the neighbours used at each row of `x`, ascending: one row of min(q, n) each.
    /// All rows come at once, 4 min(q, n) bytes each: the caller bounds their number (eval and gradient work in blocks).
    pub fn neighbours(&self, x: &[f64], cancel: Cancel) -> Result<Vec<u32>, Error> {
        match self.search(x, cancel)? {
            (_, Some(e)) => Err(e),
            (near, None) => Ok(near),
        }
    }

    /// The neighbours up to the first row of `x` where they can't be told apart, and that row's error.
    fn search(&self, x: &[f64], cancel: Cancel) -> Result<(Vec<u32>, Option<Error>), Error> {
        let count = coordinates(x, self.d, Input::Evaluation)?;
        let mut out: Vec<u32> = Vec::new();
        let len = count.checked_mul(self.q).ok_or(Error::Memory)?;
        out.try_reserve_exact(len).map_err(|_| Error::Memory)?;
        out.resize(len, 0);
        let (mut heap, mut todo) = (BinaryHeap::new(), Vec::new());
        heap.try_reserve(self.q).map_err(|_| Error::Memory)?;
        for (i, (row, o)) in x.chunks_exact(self.d).zip(out.chunks_exact_mut(self.q)).enumerate() {
            check(cancel)?;
            if let Err(e) = self.tree.nearest(row, &mut heap, &mut todo, o) {
                out.truncate(i * self.q);
                return Ok((out, Some(at_point(i, e))));
            }
        }
        Ok((out, None))
    }

    /// f at the rows of `x`: one row of k values each.
    pub fn eval(&self, x: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
        self.run(x, self.k, cancel, |s, row, e, o| s.f.value(row, e, o))
    }

    /// The gradients of the piece used at each row of `x`: k rows of d each.
    pub fn gradient(&self, x: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
        let width = self.k.checked_mul(self.d).ok_or(Error::Memory)?;
        self.run(x, width, cancel, |s, row, e, o| s.f.gradient(row, e, o))
    }

    fn run(&self, x: &[f64], width: usize, cancel: Cancel, f: impl Fn(&Solved, &[f64], &mut Eval, &mut [f64]) -> Result<(), Error>) -> Result<Vec<f64>, Error> {
        let (d, q) = (self.d, self.q);
        let count = coordinates(x, d, Input::Evaluation)?;
        let mut out = zeros(count.checked_mul(width).ok_or(Error::Memory)?)?;
        let mut work = Work::new()?;
        let mut buffers = Eval::new(q, self.basis.len(), d)?;
        // (at most 2^24 neighbour indices at a time)
        let block = BLOCK.min((1 << 24) / q).max(1);
        let mut first = 0;
        while first < count {
            let size = block.min(count - first);
            let rows = &x[first * d..(first + size) * d];
            // (points before one without neighbours may fail as well, and are smaller)
            let (near, no_choice) = self.search(rows, cancel)?;
            let size = near.len() / q;
            let list = |i: u32| &near[i as usize * q..(i as usize + 1) * q];
            let mut order: Vec<u32> = (0..size as u32).collect();
            order.sort_unstable_by(|&a, &b| list(a).cmp(list(b)).then(a.cmp(&b)));
            // the smallest failing point of the block, whatever the order of the groups
            let mut failed: Option<(u32, Error)> = None;
            for group in order.chunk_by(|&a, &b| list(a) == list(b)) {
                check(cancel)?;
                let solved = match self.solve(list(group[0]), &mut work, cancel) {
                    Ok(s) => s,
                    Err(e @ (Error::Cancelled | Error::Memory)) => return Err(e),
                    Err(e) => {
                        if failed.as_ref().is_none_or(|f| group[0] < f.0) {
                            failed = Some((group[0], e));
                        }
                        continue;
                    }
                };
                for &i in group {
                    check(cancel)?;
                    let row = &rows[i as usize * d..(i as usize + 1) * d];
                    let at = first + i as usize;
                    if let Err(e) = f(&solved, row, &mut buffers, &mut out[at * width..(at + 1) * width]) {
                        if failed.as_ref().is_none_or(|f| i < f.0) {
                            failed = Some((i, e));
                        }
                        break;
                    }
                }
            }
            if let Some((i, e)) = failed {
                return Err(at_point(first + i as usize, e));
            }
            if let Some(e) = no_choice {
                return Err(shift_point(e, first));
            }
            first += size;
        }
        Ok(out)
    }

    fn solve(&self, near: &[u32], work: &mut Work, cancel: Cancel) -> Result<Solved, Error> {
        let (q, d, k) = (near.len(), self.d, self.k);
        let (mut cols, mut y, mut l, mut rows) = (zeros(q * d)?, zeros(q * k)?, zeros(q)?, zeros(q * d)?);
        for (r, &i) in near.iter().enumerate() {
            let i = i as usize;
            rows[r * d..(r + 1) * d].copy_from_slice(&self.points[i * d..(i + 1) * d]);
            for c in 0..k {
                y[c * q + r] = self.values[i * k + c];
            }
            l[r] = self.smoothing[i];
        }
        // (here and not once for all points: equal ones that no system holds together do no harm)
        equal_points(&rows, d, &l, cancel)?;
        transpose(&rows, q, d, &mut cols);
        system::solve(self.options.kernel, self.options.shape, &self.basis, self.degree, cols, q, y, k, &l, work, cancel)
    }
}

fn shift_point(e: Error, first: usize) -> Error {
    match e {
        Error::AtPoint { point, cause } => Error::AtPoint { point: point + first, cause },
        e => e,
    }
}
