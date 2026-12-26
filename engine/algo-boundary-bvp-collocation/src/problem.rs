//! The user's side: the problem, the options and the errors.

use crate::linalg::Stopped;

/// Points of one region at which the right-hand side is wanted.
pub struct Points<'a> {
    /// The points, in mesh order.
    pub x: &'a [f64],
    /// The states, n values per point, point after point.
    pub y: &'a [f64],
    /// The unknown parameters.
    pub p: &'a [f64],
    /// The region, from 0.
    pub region: usize,
}

/// A boundary-value problem y' = f(x, y, p), g = 0. The singular term, if any, is an option and not part of f.
pub trait Bvp {
    type Error;
    /// Writes f at every point (n values per point) into `f`.
    fn rhs(&mut self, at: &Points<'_>, f: &mut [f64]) -> Result<(), Self::Error>;
    /// Writes the nK + k boundary residuals. `ya` and `yb` hold n values per region: at its first and last point.
    fn bc(&mut self, ya: &[f64], yb: &[f64], p: &[f64], g: &mut [f64]) -> Result<(), Self::Error>;
    /// df_i/dy_j at point q into `dfdy[q n n + i + n j]`, df_i/dp_j into `dfdp[q n k + i + n j]`; return true if done.
    fn rhs_jac(&mut self, _at: &Points<'_>, _dfdy: &mut [f64], _dfdp: &mut [f64]) -> Result<bool, Self::Error> {
        Ok(false)
    }
    /// The derivatives of g by ya, yb and p, by columns of nK + k values each; return true if done.
    fn bc_jac(&mut self, _ya: &[f64], _yb: &[f64], _p: &[f64], _da: &mut [f64], _db: &mut [f64], _dp: &mut [f64]) -> Result<bool, Self::Error> {
        Ok(false)
    }
}

type Rhs<'a, E> = Box<dyn FnMut(f64, &[f64], &[f64], usize, &mut [f64]) -> Result<(), E> + 'a>;
type Bc<'a, E> = Box<dyn FnMut(&[f64], &[f64], &[f64], &mut [f64]) -> Result<(), E> + 'a>;
type RhsJac<'a, E> = Box<dyn FnMut(f64, &[f64], &[f64], usize, &mut [f64], &mut [f64]) -> Result<(), E> + 'a>;
type BcJac<'a, E> = Box<dyn FnMut(&[f64], &[f64], &[f64], &mut [f64], &mut [f64], &mut [f64]) -> Result<(), E> + 'a>;

/// A problem given by closures that take one point at a time.
pub struct FnProblem<'a, E> {
    rhs: Rhs<'a, E>,
    bc: Bc<'a, E>,
    rhs_jac: Option<RhsJac<'a, E>>,
    bc_jac: Option<BcJac<'a, E>>,
}

impl<'a, E> FnProblem<'a, E> {
    /// `rhs(x, y, p, region, f)` and `bc(ya, yb, p, g)`.
    pub fn new(
        rhs: impl FnMut(f64, &[f64], &[f64], usize, &mut [f64]) -> Result<(), E> + 'a,
        bc: impl FnMut(&[f64], &[f64], &[f64], &mut [f64]) -> Result<(), E> + 'a,
    ) -> Self {
        FnProblem { rhs: Box::new(rhs), bc: Box::new(bc), rhs_jac: None, bc_jac: None }
    }
    /// `jac(x, y, p, region, dfdy, dfdp)` at one point, by columns.
    pub fn with_rhs_jac(mut self, jac: impl FnMut(f64, &[f64], &[f64], usize, &mut [f64], &mut [f64]) -> Result<(), E> + 'a) -> Self {
        self.rhs_jac = Some(Box::new(jac));
        self
    }
    /// `jac(ya, yb, p, da, db, dp)`, by columns.
    pub fn with_bc_jac(mut self, jac: impl FnMut(&[f64], &[f64], &[f64], &mut [f64], &mut [f64], &mut [f64]) -> Result<(), E> + 'a) -> Self {
        self.bc_jac = Some(Box::new(jac));
        self
    }
}

impl<E> Bvp for FnProblem<'_, E> {
    type Error = E;
    fn rhs(&mut self, at: &Points<'_>, f: &mut [f64]) -> Result<(), E> {
        let n = at.y.len() / at.x.len().max(1);
        for (q, ((x, y), o)) in at.x.iter().zip(at.y.chunks_exact(n.max(1))).zip(f.chunks_exact_mut(n.max(1))).enumerate() {
            if q % 1024 == 0 {
                sagebrush_interrupt::check();
            }
            (self.rhs)(*x, y, at.p, at.region, o)?;
        }
        Ok(())
    }
    fn bc(&mut self, ya: &[f64], yb: &[f64], p: &[f64], g: &mut [f64]) -> Result<(), E> {
        (self.bc)(ya, yb, p, g)
    }
    fn rhs_jac(&mut self, at: &Points<'_>, dfdy: &mut [f64], dfdp: &mut [f64]) -> Result<bool, E> {
        let Some(jac) = self.rhs_jac.as_mut() else { return Ok(false) };
        let (n, k) = (at.y.len() / at.x.len().max(1), at.p.len());
        for (q, (x, y)) in at.x.iter().zip(at.y.chunks_exact(n.max(1))).enumerate() {
            let (Some(dy), Some(dp)) = (dfdy.get_mut(q * n * n..(q + 1) * n * n), dfdp.get_mut(q * n * k..(q + 1) * n * k)) else {
                return Ok(false);
            };
            jac(*x, y, at.p, at.region, dy, dp)?;
        }
        Ok(true)
    }
    fn bc_jac(&mut self, ya: &[f64], yb: &[f64], p: &[f64], da: &mut [f64], db: &mut [f64], dp: &mut [f64]) -> Result<bool, E> {
        match self.bc_jac.as_mut() {
            Some(jac) => jac(ya, yb, p, da, db, dp).map(|()| true),
            None => Ok(false),
        }
    }
}

/// Boundary conditions of a two-point problem from fixed end values, None where the end value is free (R's `yini`
/// and `yend` with NA). `k` is the number of unknown parameters. Refused unless `start` and `end` both have n entries
/// and exactly n + k values are fixed. Used with a problem of another size, all conditions are NaN, so `solve` refuses.
pub fn fixed_ends<E>(start: Vec<Option<f64>>, end: Vec<Option<f64>>, k: usize) -> Result<impl FnMut(&[f64], &[f64], &[f64], &mut [f64]) -> Result<(), E>, &'static str> {
    if start.is_empty() || start.len() != end.len() {
        return Err("both ends need one entry per component");
    }
    let count = start.iter().chain(&end).flatten().count();
    if Some(count) != start.len().checked_add(k) {
        return Err("the number of fixed end values must be the number of components plus the number of unknown parameters");
    }
    if start.iter().chain(&end).flatten().any(|v| !v.is_finite()) {
        return Err("a fixed end value is not finite");
    }
    Ok(move |ya: &[f64], yb: &[f64], _p: &[f64], g: &mut [f64]| {
        if ya.len() != start.len() || yb.len() != end.len() || g.len() != count {
            g.fill(f64::NAN);
            return Ok(());
        }
        let left = ya.iter().zip(&start).filter_map(|(y, v)| v.map(|v| y - v));
        let right = yb.iter().zip(&end).filter_map(|(y, v)| v.map(|v| y - v));
        for (o, r) in g.iter_mut().zip(left.chain(right)) {
            *o = r;
        }
        Ok(())
    })
}

/// The weight of a residual component (SPEC.md, "The scaled residual").
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Weight {
    /// max(|f_j|, atol_j/rtol): the `bvpset` page.
    Max,
    /// 1 + |f_j|: the `solve_bvp` page.
    OnePlus,
}

/// The norm of the weighted residual over an interval of length h.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IntervalNorm {
    /// Square root of the integral of the square.
    L2,
    /// Square root of the mean of the square: L2 / sqrt(h).
    Rms,
}

#[derive(Debug, Clone)]
pub struct Options {
    pub weight: Weight,
    pub norm: IntervalNorm,
    /// Tolerance for the scaled residual of every interval. Values below 100 eps are raised to it.
    pub rtol: f64,
    /// One value or n values, all positive; used by [`Weight::Max`] only.
    pub atol: Vec<f64>,
    /// Absolute tolerance for every boundary residual; None: rtol.
    pub bc_tol: Option<f64>,
    /// Refinement stops when the next mesh would have more nodes.
    pub max_nodes: usize,
    /// Largest number of meshes tried.
    pub max_meshes: usize,
    /// The n x n matrix S of the singular term S y/(x - a), by columns.
    pub singular_term: Option<Vec<f64>>,
    /// Remove nodes where the residual is far below the tolerance.
    pub remove_nodes: bool,
    /// Sizes for difference steps: one value or n values, positive.
    pub typical_y: Vec<f64>,
    /// The same for the parameters: one value or k values.
    pub typical_p: Vec<f64>,
    /// Components 2j, 2j+1 are the parts of a complex number, weighted by its modulus.
    pub complex_pairs: bool,
}

impl Options {
    /// The documented defaults and residual definition of `bvpset` for n equations.
    ///
    /// Warning: with these defaults (RelTol 1e-3, AbsTol 1e-6) the three samples per interval often miss the largest
    /// weighted residual, where a component of f changes sign. In our tests most converged results had a residual above
    /// RelTol, by a factor of about 5 in the median, though the solutions themselves were accurate. If the residual
    /// matters, lower RelTol towards AbsTol. SPEC.md, "What R controls, and what it misses", has the numbers.
    pub fn bvp4c(n: usize) -> Options {
        Options {
            weight: Weight::Max,
            norm: IntervalNorm::L2,
            rtol: 1e-3,
            atol: vec![1e-6],
            bc_tol: None,
            max_nodes: 1000 / n.max(1),
            max_meshes: 100,
            singular_term: None,
            remove_nodes: true,
            typical_y: vec![1.0],
            typical_p: vec![1.0],
            complex_pairs: false,
        }
    }
    /// The documented defaults and residual definition of SciPy's `solve_bvp`.
    pub fn solve_bvp() -> Options {
        Options { weight: Weight::OnePlus, norm: IntervalNorm::Rms, max_nodes: 1000, remove_nodes: false, ..Options::bvp4c(1) }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Error<E> {
    /// A shape, mesh, tolerance or option that makes no sense.
    Invalid(&'static str),
    /// The bytes the problem needs can't be counted: over isize::MAX (2^31 - 1 in wasm32), the bound of any array.
    TooLarge,
    /// f, g or the discrete equations are not finite at the initial guess. `x` is None for g.
    NonFinite { x: Option<f64> },
    /// The user's own error.
    User(E),
    /// The caller's `stop` said so.
    Stopped,
}

impl<E> From<Stopped> for Error<E> {
    fn from(_: Stopped) -> Self {
        Error::Stopped
    }
}

impl<E: std::fmt::Display> std::fmt::Display for Error<E> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Invalid(m) => f.write_str(m),
            Error::TooLarge => f.write_str("the problem is too large"),
            Error::NonFinite { x: Some(x) } => write!(f, "the right-hand side is not finite at x = {x} for the initial guess"),
            Error::NonFinite { x: None } => f.write_str("the boundary conditions are not finite for the initial guess"),
            Error::User(e) => e.fmt(f),
            Error::Stopped => f.write_str("stopped"),
        }
    }
}
impl<E: std::fmt::Display + std::fmt::Debug> std::error::Error for Error<E> {}
