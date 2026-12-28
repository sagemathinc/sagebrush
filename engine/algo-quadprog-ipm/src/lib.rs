//! Interior point method for sparse convex quadratic programs
//!
//!   minimise (1/2) x'Px + q'x   subject to   rl <= Ax <= ru,  l <= x <= u.
//!
//! See SPEC.md for what each status claims.

mod acc;
mod certs;
mod convex;
mod ipm;
mod kernel;
mod ldl;
mod order;
mod poll;
mod scale;
mod sparse;

pub use sparse::Csc;

/// Asked regularly; `true` stops the work.
pub type Stop<'a> = &'a dyn Fn() -> bool;

#[derive(Clone, Debug)]
pub struct Problem {
    /// Upper triangle (or all) of the symmetric n x n matrix P.
    pub p: Csc,
    pub q: Vec<f64>,
    /// m x n.
    pub a: Csc,
    pub rl: Vec<f64>,
    pub ru: Vec<f64>,
    pub l: Vec<f64>,
    pub u: Vec<f64>,
}

#[derive(Clone, Copy)]
pub struct Options<'a> {
    /// Relative tolerance, between 1e-12 and 1e-2.
    pub tol: f64,
    /// For each of the at most four runs: the first, a more careful one, and two auxiliary programs that look for proofs.
    pub max_iter: usize,
    /// Largest number of f64 held at once by one factorisation. The default is what the address space holds; `needs` says what a
    /// problem takes.
    pub max_factor_entries: usize,
    pub cancel: Option<Stop<'a>>,
}

impl Default for Options<'_> {
    fn default() -> Self {
        Options { tol: 1e-8, max_iter: 200, max_factor_entries: usize::MAX / 8, cancel: None }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    Optimal,
    /// There is no feasible point: a complete proof.
    PrimalInfeasible,
    /// None was found, and there is none within the radius of the certificate. There may be one farther out.
    InfeasibleWithin,
    /// The objective falls for ever along the certificate's direction, exactly.
    DualInfeasible,
    /// No optimum was found; the direction is one of unlimited descent except for the certificate's defect.
    NearUnbounded,
    NotConvex,
    IterationLimit,
    Cancelled,
    Numerical,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Certificate {
    None,
    /// Every feasible x has sum over J of |x_j - b_j| >= `radius`: J the columns where A'y + z points to an infinite bound, b_j the
    /// finite bound of such a column, or 0. `margin` > 0 is a lower bound of what is left of sum(y+ rl - y- ru) + sum(z+ l - z- u)
    /// after paying for A'y + z at the finite bounds. An infinite radius: there is no feasible point.
    Farkas { y: Vec<f64>, z: Vec<f64>, margin: f64, radius: f64 },
    /// q'd < 0 and d in the recession cone of the bounds. |(Pd)_i| <= defect sum_j |P_ij d_j|, and (Ad)_i leaves the recession
    /// cone of row i by at most defect sum_j |a_ij d_j|: d is a ray for rows whose entries are changed by this, relatively.
    /// Defect 0: a ray.
    Ray { d: Vec<f64>, defect: f64 },
    /// v'Pv = value < 0.
    Negative { v: Vec<f64>, value: f64 },
}

#[derive(Clone, Debug)]
pub struct Solution {
    pub status: Status,
    /// The solution for `Optimal`, a feasible point for `DualInfeasible` and `NearUnbounded`, otherwise the best point found (possibly useless).
    pub x: Vec<f64>,
    pub y: Vec<f64>,
    pub z: Vec<f64>,
    pub objective: f64,
    /// objective - gap. All these numbers are NaN if the work was cancelled before a point was measured.
    pub dual_objective: f64,
    pub gap: f64,
    /// Largest violation of a row.
    pub primal_residual: f64,
    /// Largest |Px + q - A'y - z|.
    pub dual_residual: f64,
    pub iterations: usize,
    pub certificate: Certificate,
    /// Entries of the factor L of the main problem.
    pub factor_nonzeros: usize,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    /// The named argument has the wrong length or shape.
    Size(&'static str),
    /// Bad CSC structure of the named matrix.
    Structure(&'static str),
    Duplicate { matrix: &'static str, row: usize, col: usize },
    NotFinite(&'static str),
    /// A number of the data other than 0 is smaller than 1e-150 or larger than 1e150 in magnitude.
    Range(&'static str),
    /// Lower side above the upper side, or a side infinite the wrong way.
    BadRow(usize),
    BadColumn(usize),
    NotSymmetric { row: usize, col: usize },
    BadOption(&'static str),
    /// The factor needs at least this many numbers, more than `max_factor_entries`.
    TooLarge(usize),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Size(s) => write!(f, "{s} has the wrong size"),
            Error::Structure(s) => write!(f, "{s} is not a valid CSC matrix"),
            Error::Duplicate { matrix, row, col } => write!(f, "{matrix} has two entries at ({row}, {col})"),
            Error::NotFinite(s) => write!(f, "{s} has an entry that is not a finite number"),
            Error::Range(s) => write!(f, "{s} has a number below 1e-150 or above 1e150 in magnitude: rescale the problem, and write infinity for a missing bound"),
            Error::BadRow(i) => write!(f, "row {i}: the sides are crossed or not valid"),
            Error::BadColumn(j) => write!(f, "column {j}: the bounds are crossed or not valid"),
            Error::NotSymmetric { row, col } => write!(f, "P is not symmetric at ({row}, {col})"),
            Error::BadOption(s) => write!(f, "option {s} is out of range"),
            Error::TooLarge(k) => write!(f, "the factorisation needs {k} numbers or more, above the limit"),
        }
    }
}

impl std::error::Error for Error {}

fn check_sides(lo: &[f64], hi: &[f64], bad: impl Fn(usize) -> Error) -> Result<(), Error> {
    for (i, (&a, &b)) in lo.iter().zip(hi).enumerate() {
        // written so that NaN fails too
        if !(a <= b) || a == f64::INFINITY || b == f64::NEG_INFINITY {
            return Err(bad(i));
        }
    }
    Ok(())
}

/// The range of the data.
const LEAST: f64 = 1e-150;
const MOST: f64 = 1e150;

/// Checks the data and puts it in the inner form: sorted columns, no zeros, P as upper triangle.
fn validate(pr: &Problem, stop: &poll::Poll) -> Result<Problem, Error> {
    let n = pr.q.len();
    let m = pr.rl.len();
    if pr.p.nrows != n || pr.p.ncols != n {
        return Err(Error::Size("P"));
    }
    if pr.a.nrows != m || pr.a.ncols != n {
        return Err(Error::Size("A"));
    }
    if pr.ru.len() != m {
        return Err(Error::Size("ru"));
    }
    if pr.l.len() != n {
        return Err(Error::Size("l"));
    }
    if pr.u.len() != n {
        return Err(Error::Size("u"));
    }
    if n.saturating_add(m) >= u32::MAX as usize {
        return Err(Error::TooLarge(usize::MAX));
    }
    if pr.q.iter().any(|v| !v.is_finite()) {
        return Err(Error::NotFinite("q"));
    }
    check_sides(&pr.rl, &pr.ru, Error::BadRow)?;
    check_sides(&pr.l, &pr.u, Error::BadColumn)?;
    let p = pr.p.checked("P", stop)?.upper(stop)?;
    let a = pr.a.checked("A", stop)?;
    // no product or quotient of two numbers of the data can leave the range of f64, or lose digits at its lower end
    let within = |v: &[f64]| v.iter().all(|t| *t == 0.0 || t.is_infinite() || (LEAST..=MOST).contains(&t.abs()));
    for (v, name) in [(&p.values, "P"), (&pr.q, "q"), (&a.values, "A"), (&pr.rl, "rl"), (&pr.ru, "ru"), (&pr.l, "l"), (&pr.u, "u")] {
        if !within(v) {
            return Err(Error::Range(name));
        }
    }
    Ok(Problem { p, q: pr.q.clone(), a, rl: pr.rl.clone(), ru: pr.ru.clone(), l: pr.l.clone(), u: pr.u.clone() })
}

/// What `solve` holds in its largest factorisation: numbers (f64), and the row indices of its fronts (usize).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Needs {
    /// For the test of P and the problem itself. With `max_factor_entries` at `numbers` or above `solve` is not `TooLarge`.
    pub numbers: usize,
    pub rows: usize,
    /// For the auxiliary programs too. Below this, a problem without an optimum, or a doubtful one, can end without a proof.
    pub all_numbers: usize,
    pub all_rows: usize,
}

/// The analysis of the pattern, without the factorisation, in memory proportional to the data. It checks the data as `solve` does.
/// A count above the address space is a lower bound. `None`: cancelled.
pub fn needs(problem: &Problem, options: &Options) -> Result<Option<Needs>, Error> {
    let never = || false;
    let stop = &poll::Poll::new(options.cancel.unwrap_or(&never));
    let pr = validate(problem, stop)?;
    if stop.hit() {
        return Ok(None);
    }
    let cap = usize::MAX / 8;
    let both = convex::needs(&pr.p, cap, stop).and_then(|p| Some((p, ipm::needs(&pr, options.tol, cap, stop)?)));
    Ok(both.filter(|_| !stop.hit()).map(|(p, [main, aux])| {
        let (numbers, rows) = (p.0.max(main.0), p.1.max(main.1));
        Needs { numbers, rows, all_numbers: numbers.max(aux.0), all_rows: rows.max(aux.1) }
    }))
}

/// Solves the problem. An `Err` means that the input was refused; everything else is a `Solution` with its status.
pub fn solve(problem: &Problem, options: &Options) -> Result<Solution, Error> {
    if !(options.tol >= 1e-12 && options.tol <= 1e-2) {
        return Err(Error::BadOption("tol"));
    }
    let never = || false;
    let stop = &poll::Poll::new(options.cancel.unwrap_or(&never));
    let pr = validate(problem, stop)?;
    let n = pr.q.len();
    let (y, z) = (vec![0.0; pr.rl.len()], vec![0.0; n]);
    let early = |status, certificate, measured: bool| {
        let un = if measured { certs::Units::within(&pr, options.tol, true, stop) } else { None };
        let (status, certificate) = if measured && un.is_none() { (Status::Cancelled, Certificate::None) } else { (status, certificate) };
        let x: Vec<f64> = (0..n).map(|j| 0f64.max(pr.l[j]).min(pr.u[j])).collect();
        let ms = un.map_or(certs::Measure::NONE, |un| certs::Measure::new(&pr, &un, &x, &y, &z));
        Ok(certs::solution(status, &ms, x, y.clone(), z.clone(), 0, certificate))
    };
    if stop.hit() {
        return early(Status::Cancelled, Certificate::None, false);
    }
    match convex::test(&pr.p, options.max_factor_entries, stop) {
        convex::Verdict::Convex => {}
        convex::Verdict::Negative { v, value } => return early(Status::NotConvex, Certificate::Negative { v, value }, true),
        convex::Verdict::Unproved => return early(Status::Numerical, Certificate::None, true),
        convex::Verdict::Cancelled => return early(Status::Cancelled, Certificate::None, false),
        convex::Verdict::TooLarge(k) => return Err(Error::TooLarge(k)),
    }
    ipm::drive(&pr, options, stop)
}
