//! Large quadratic programs with bounds:
//!
//!   minimise q(x) = (1/2) x'Hx + g'x   subject to   l <= x <= u,   H symmetric.
//!
//! Gradient projection chooses a face of the box, conjugate gradients explore it (Moré and Toraldo). See SPEC.md for what each status claims.

mod acc;
mod matrix;
mod measure;
mod poll;
mod solver;

pub use matrix::Csc;

/// Asked regularly; `true` stops the work.
pub type Stop<'a> = &'a dyn Fn() -> bool;

/// H as a function.
#[derive(Clone, Copy)]
pub struct Product<'a> {
    /// `apply(v, out)` writes Hv to `out`: every entry must be set (`out` comes filled with NaN). It must be symmetric and give the same
    /// values for the same v. `cancel` is asked before the result is looked at, so an `apply` that sees the same signal may return at once.
    pub apply: &'a dyn Fn(&[f64], &mut [f64]),
    /// The diagonal of H, if known: it speeds up the iteration, and the test of the projected gradient is made in its units too. **Give it if
    /// the variables have different units:** without it columns in small units may stay unresolved, and a strictly convex problem can be `NearlyUnbounded`, or `Converged` far from its solution.
    pub diagonal: Option<&'a [f64]>,
    /// A promise: every entry of the computed product is within error * max |v_j| of the true one; Some(0.0): nothing is rounded.
    /// None: `pg_norm` and the gap are those of the values returned; for curvature, rays and symmetry 1e-10 times the size of H is
    /// assumed, and as that proves nothing, no answer is `Unbounded`, only `NearlyUnbounded`. In single precision give it.
    pub error: Option<f64>,
}

#[derive(Clone, Copy)]
pub enum Hessian<'a> {
    /// The upper triangle, or all entries. **A matrix without an entry below the diagonal is read as the upper triangle:** [1 5; 0 1] means
    /// [1 5; 5 1] and is not refused as not symmetric.
    Sparse(&'a Csc),
    /// All n * n entries.
    Dense(&'a [f64]),
    Product(Product<'a>),
}

#[derive(Clone, Copy)]
pub struct Problem<'a> {
    pub h: Hessian<'a>,
    pub g: &'a [f64],
    /// -infinity and infinity for a missing bound.
    pub l: &'a [f64],
    pub u: &'a [f64],
    /// Projected onto the box first. None: 0.
    pub x0: Option<&'a [f64]>,
}

#[derive(Clone, Copy)]
pub struct Options<'a> {
    /// The projected gradient may be this times `Solution::reference`, and `scaled_pg_norm` this times `scaled_reference`; between 0 and 0.1.
    pub tol: f64,
    /// ... or the projected gradient may be this, in the units of g.
    pub tol_abs: f64,
    /// `Optimal` asks for gap <= gap_rel * (|x'Hx| / 2 + sum |g_j x_j|) + gap_abs.
    pub gap_rel: f64,
    pub gap_abs: f64,
    /// A promise by the caller: H - c I is positive semidefinite, c >= 0. Some(0.0) says that q is convex. It isn't checked, but for a
    /// matrix c is cut to the least h_jj, and a direction of negative curvature that is met overrides it; none is looked for then.
    /// If you know that H is convex, say so: a finite gap must then be small too.
    pub curvature: Option<f64>,
    /// Products with H, at least 1. At most 20 more are made to finish: the last point is always measured.
    pub max_products: usize,
    pub cancel: Option<Stop<'a>>,
}

impl Default for Options<'_> {
    fn default() -> Self {
        Options { tol: 1e-8, tol_abs: 0.0, gap_rel: 1e-8, gap_abs: 0.0, curvature: None, max_products: 100_000, cancel: None }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// q is convex (proved or promised, see `Solution::convexity`), the projected gradient is small, and no point of the box has a value
    /// below `objective - gap`, where the gap is within its tolerance. This limits the error of the value, not that of x.
    Optimal,
    /// Only the projected gradient is small. **Neither the value nor x need be near the best one**: see `gap` (infinite if nothing is
    /// known) and `convexity`. If H is nearly singular the error of both can be large; if H isn't convex this may not even be a local minimum.
    /// `tol` is relative to all variables together that are neither fixed nor held at a bound: one of them with very large numbers hides the
    /// others. Of the held ones only the rounding of their terms counts, 1e-15 of them.
    /// For convex H and finite bounds `curvature: Some(0.0)` helps, because the gap must be small too.
    Converged,
    /// The projected gradient is small, and H is known to be indefinite: never a claim about the least value.
    KktPoint,
    /// q falls without end from x along `Solution::ray`: there is no least value. For a function only if its `error` is given.
    Unbounded,
    /// The same for a matrix that differs from the given one by the ray's defect, of the size of rounding errors; or for a function
    /// without `error`, if it is as accurate as assumed. **For a function this can be wrong for a strictly convex problem** whose variables have
    /// very different units: give `Product::diagonal`. With `error` it can still happen, also with the diagonal, where a curvature is within that error.
    NearlyUnbounded,
    /// `max_products` are used up. x is feasible, nothing else is claimed.
    IterationLimit,
    /// Rounding prevents further progress before the tolerance is met. x is feasible, nothing else is claimed.
    Stalled,
    /// A product or a sum was not a finite number.
    NotFinite,
    Cancelled,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Convexity {
    /// H is diagonally dominant with a diagonal >= 0, so it is positive semidefinite: a proof of that. The gap can still rest on a promised
    /// `Options::curvature`, whichever bound is smaller, and is then only as true as the promise.
    Proved,
    /// `Options::curvature`; not checked.
    Promised,
    /// No direction of negative curvature was met. That is not a proof.
    Unknown,
    /// v'Hv = value < 0, beyond the error (for a function the given or assumed one).
    Negative { v: Vec<f64>, value: f64 },
}

/// q(x + t d) = q(x) + t slope + t^2 curvature / 2 falls without end, and x + t d stays in the box for all t >= 0: d_j > 0 only where u_j
/// is infinite, d_j < 0 only where l_j is. x is `Solution::x`.
#[derive(Clone, Debug, PartialEq)]
pub struct Ray {
    pub d: Vec<f64>,
    /// d'Hd: below 0, or exactly 0, or (with a defect) of the size of rounding.
    pub curvature: f64,
    /// d'(Hx + g): below 0 unless the curvature is.
    pub slope: f64,
    /// 0: a proof. Otherwise |d'Hd| <= defect * sum |d_i h_ij d_j| for a matrix; for a product the sum is replaced by
    /// sum |d_i| * max |d_j| * (the largest ratio |Hv| / |v| seen, in the largest entries). For a function without `error` always 1e-10.
    pub defect: f64,
}

#[derive(Clone, Debug)]
pub struct Solution {
    pub status: Status,
    pub convexity: Convexity,
    /// Within the bounds exactly, whatever the status.
    pub x: Vec<f64>,
    /// The projected gradient; empty if x was not measured (`Cancelled`, `NotFinite`), and the numbers down to `gap` are NaN then.
    pub projected_gradient: Vec<f64>,
    /// q(x), summed in twice the working precision. If H is a function, this is the value with the product that it returned: with a
    /// promised `Product::error` e, q(x) for the true H can differ by e / 2 * sum |x_j| * max |x_j|.
    pub objective: f64,
    /// The same at the projected start: `objective` is never above it. For a function that is no claim about the true H.
    pub start_objective: f64,
    /// An upper bound for the 2-norm of the projected gradient, rounding included, and the same at the projected start.
    pub pg_norm: f64,
    pub start_pg_norm: f64,
    /// What `tol` is relative to: the size of the problem that is left when the variables that are fixed or held at a bound are substituted,
    /// without their load on the others, but at least 1e-15 / tol of the terms of the gradient (rounding);
    /// or that of the whole problem if it is smaller. SPEC.md, The gradient test.
    pub reference: f64,
    /// The same two numbers in units of the variables in which every h_jj = 1: each entry divided by sqrt(h_jj), or by the root
    /// of the largest |h_ij| of the column if h_jj <= 0 (a column of zeros is left out). The test is made in both units.
    /// For a product: only variables with a given h_jj > 0.
    pub scaled_pg_norm: f64,
    pub scaled_reference: f64,
    /// No point of the box has a value below q(x) - gap, for the true H (`objective` is q(x) up to its own error, see there). Infinite if nothing is known, always so if convexity is `Unknown` or `Negative`.
    pub gap: f64,
    /// The gap rests on `Options::curvature`, not on a proof.
    pub gap_promised: bool,
    pub ray: Option<Ray>,
    /// Products with H, those in twice the precision included; for a function exactly the number of its calls.
    pub products: usize,
    pub gradient_steps: usize,
    pub cg_steps: usize,
    /// Rounds of gradient projection followed by conjugate gradients.
    pub rounds: usize,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    /// The named argument has the wrong length or shape.
    Size(&'static str),
    /// H is not a valid CSC matrix.
    Structure,
    Duplicate { row: usize, col: usize },
    NotFinite(&'static str),
    /// A number of H or g other than 0 is smaller than 1e-150 or larger than 1e150 in magnitude.
    Range(&'static str),
    /// l_j above u_j, NaN, or infinite the wrong way.
    BadBounds(usize),
    NotSymmetric { row: usize, col: usize },
    /// For two test vectors a'(Hb) and b'(Ha) differ by more than 1e-10 of the terms and the given `error`.
    ProductNotSymmetric,
    BadOption(&'static str),
    /// 2^32 - 1 variables or more, or (on 32 bits) more than 2^27 entries of H in both triangles.
    TooLarge,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Size(s) => write!(f, "{s} has the wrong size"),
            Error::Structure => write!(f, "H is not a valid CSC matrix"),
            Error::Duplicate { row, col } => write!(f, "H has two entries at ({row}, {col})"),
            Error::NotFinite(s) => write!(f, "{s} has an entry that is not a finite number"),
            Error::Range(s) => write!(f, "{s} has a number below 1e-150 or above 1e150 in magnitude: rescale the problem"),
            Error::BadBounds(j) => write!(f, "the bounds of variable {j} are crossed or not valid"),
            Error::NotSymmetric { row, col } => write!(f, "H is not symmetric at ({row}, {col})"),
            Error::ProductNotSymmetric => write!(f, "the product is not that of a symmetric matrix"),
            Error::BadOption(s) => write!(f, "option {s} is out of range"),
            Error::TooLarge => write!(f, "too many variables"),
        }
    }
}

impl std::error::Error for Error {}

fn check_vector(v: &[f64], n: usize, name: &'static str) -> Result<(), Error> {
    if v.len() != n {
        return Err(Error::Size(name));
    }
    check_values(v, name)
}

pub(crate) fn check_values(v: &[f64], name: &'static str) -> Result<(), Error> {
    if v.iter().any(|t| !t.is_finite()) {
        return Err(Error::NotFinite(name));
    }
    if v.iter().any(|t| *t != 0.0 && !(1e-150..=1e150).contains(&t.abs())) {
        return Err(Error::Range(name));
    }
    Ok(())
}

fn check(p: &Problem, o: &Options) -> Result<(), Error> {
    let n = p.g.len();
    if n >= u32::MAX as usize {
        return Err(Error::TooLarge);
    }
    check_vector(p.g, n, "g")?;
    if p.l.len() != n {
        return Err(Error::Size("l"));
    }
    if p.u.len() != n {
        return Err(Error::Size("u"));
    }
    for (j, (&a, &b)) in p.l.iter().zip(p.u).enumerate() {
        // written so that NaN fails too
        if !(a <= b) || a == f64::INFINITY || b == f64::NEG_INFINITY {
            return Err(Error::BadBounds(j));
        }
    }
    if let Some(x) = p.x0 {
        if x.len() != n {
            return Err(Error::Size("x0"));
        }
        if x.iter().zip(p.l.iter().zip(p.u)).any(|(x, (l, u))| !x.max(*l).min(*u).is_finite() || x.is_nan()) {
            return Err(Error::NotFinite("x0"));
        }
    }
    let at_least = |v: f64, name| if v >= 0.0 && v < f64::INFINITY { Ok(()) } else { Err(Error::BadOption(name)) };
    at_least(o.tol, "tol")?;
    at_least(o.tol_abs, "tol_abs")?;
    at_least(o.gap_rel, "gap_rel")?;
    at_least(o.gap_abs, "gap_abs")?;
    at_least(o.curvature.unwrap_or(0.0), "curvature")?;
    if o.tol > 0.1 {
        return Err(Error::BadOption("tol"));
    }
    if o.max_products == 0 {
        return Err(Error::BadOption("max_products"));
    }
    if let Hessian::Product(h) = &p.h {
        at_least(h.error.unwrap_or(0.0), "error")?;
        if let Some(d) = h.diagonal {
            check_vector(d, n, "diagonal")?;
        }
    }
    Ok(())
}

/// An `Err` means that the input was refused; everything else is a `Solution` with its status.
pub fn solve(problem: &Problem, options: &Options) -> Result<Solution, Error> {
    check(problem, options)?;
    let never = || false;
    let stop = poll::Poll::new(options.cancel.unwrap_or(&never));
    let h = matrix::Matrix::new(&problem.h, problem.g.len(), &stop)?;
    solver::run(problem, options, &h, &stop)
}
