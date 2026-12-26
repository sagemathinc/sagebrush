//! Initial guesses (bvpinit, bvpxtend) and the solution with its evaluator (deval, PPoly).

use crate::problem::IntervalNorm;

/// The most f64s one array can have.
const MOST: usize = isize::MAX as usize / 8;

/// The mesh with values on it. An interior point that appears twice separates two regions.
#[derive(Debug, Clone, PartialEq)]
pub struct Guess {
    pub(crate) n: usize,
    pub(crate) x: Vec<f64>,
    pub(crate) y: Vec<f64>,
    pub(crate) p: Vec<f64>,
    /// First node of every region, and the number of nodes.
    pub(crate) cuts: Vec<usize>,
}

/// How [`Guess::extend`] continues a solution.
#[derive(Debug, Clone, PartialEq)]
pub enum Extend {
    /// The end value.
    Constant,
    /// The tangent at the end.
    Linear,
    /// The end cubic of the solution.
    Solution,
    /// These n values.
    Value(Vec<f64>),
}

/// What [`Solution::eval`] does with a point outside [a, b].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outside {
    Refuse,
    Extrapolate,
}

pub(crate) fn regions(x: &[f64]) -> Result<Vec<usize>, &'static str> {
    if x.len() < 2 {
        return Err("the mesh needs at least two points");
    }
    if x.iter().any(|t| !t.is_finite()) || !(x[x.len() - 1] - x[0]).is_finite() {
        return Err("the mesh is not finite");
    }
    let up = x[x.len() - 1] > x[0];
    let mut cuts = vec![0];
    for (i, w) in x.windows(2).enumerate() {
        if w[0] == w[1] {
            if i == *cuts.last().unwrap_or(&0) || i + 2 == x.len() {
                return Err("a mesh point is repeated at an end or more than twice");
            }
            cuts.push(i + 1);
        } else if (w[1] > w[0]) != up {
            return Err("the mesh is not monotone");
        }
    }
    cuts.push(x.len());
    Ok(cuts)
}

impl Guess {
    /// `y` holds n values per mesh point, point after point.
    pub fn new(x: Vec<f64>, y: Vec<f64>, p: Vec<f64>) -> Result<Guess, &'static str> {
        let cuts = regions(&x)?;
        if y.is_empty() || y.len() % x.len() != 0 {
            return Err("y needs the same number (at least 1) of values at every mesh point");
        }
        if y.iter().chain(&p).any(|t| !t.is_finite()) {
            return Err("the guess is not finite");
        }
        Ok(Guess { n: y.len() / x.len(), x, y, p, cuts })
    }
    /// The same values at every mesh point.
    pub fn constant(x: Vec<f64>, y: &[f64], p: Vec<f64>) -> Result<Guess, &'static str> {
        if x.len().checked_mul(y.len()).map_or(true, |t| t > MOST) {
            return Err("the guess is too large");
        }
        let all = y.repeat(x.len());
        Guess::new(x, all, p)
    }
    /// Values from a function of the point and the region (from 0) that writes n values.
    pub fn from_fn(x: Vec<f64>, n: usize, mut f: impl FnMut(f64, usize, &mut [f64]), p: Vec<f64>) -> Result<Guess, &'static str> {
        let cuts = regions(&x)?;
        if n == 0 || x.len().checked_mul(n).map_or(true, |t| t > MOST) {
            return Err("n is zero or the guess is too large");
        }
        let mut y = vec![0.0; n * x.len()];
        for (r, w) in cuts.windows(2).enumerate() {
            for i in w[0]..w[1] {
                f(x[i], r, &mut y[i * n..(i + 1) * n]);
            }
        }
        Guess::new(x, y, p)
    }
    /// The guess on another mesh with the same regions, by linear interpolation (constant beyond the ends).
    pub fn resample(&self, x: Vec<f64>) -> Result<Guess, &'static str> {
        let cuts = regions(&x)?;
        if cuts.len() != self.cuts.len() {
            return Err("the new mesh has a different number of regions");
        }
        let n = self.n;
        let up = self.x[self.x.len() - 1] > self.x[0];
        Guess::from_fn(
            x,
            n,
            |t, r, out| {
                let (lo, hi) = (self.cuts[r], self.cuts[r + 1]);
                let j = self.x[lo..hi].partition_point(|v| if up { *v <= t } else { *v >= t }).clamp(1, hi - lo - 1) + lo;
                let w = ((t - self.x[j - 1]) / (self.x[j] - self.x[j - 1])).clamp(0.0, 1.0);
                for (c, o) in out.iter_mut().enumerate() {
                    *o = (1.0 - w) * self.y[(j - 1) * n + c] + w * self.y[j * n + c];
                }
            },
            self.p.clone(),
        )
    }
    /// A guess on the larger interval [a, b] from a solution on a smaller one; an end that stays gets no new point.
    /// `extend` applies to every new end. `p`: None keeps the parameters of the solution.
    pub fn extend(sol: &Solution, a: f64, b: f64, extend: &Extend, p: Option<Vec<f64>>) -> Result<Guess, &'static str> {
        let (n, x) = (sol.n, &sol.x);
        let (first, last) = (x[0], x[x.len() - 1]);
        let dir = (last - first).signum();
        if !(a.is_finite() && b.is_finite() && (first - a) * dir >= 0.0 && (b - last) * dir >= 0.0) {
            return Err("the new interval must contain the old one");
        }
        let value = |t: f64, i: usize| -> Result<Vec<f64>, &'static str> {
            let (y, yp) = (&sol.y[i * n..(i + 1) * n], &sol.yp[i * n..(i + 1) * n]);
            Ok(match extend {
                Extend::Constant => y.to_vec(),
                Extend::Linear => y.iter().zip(yp).map(|(y, d)| y + (t - x[i]) * d).collect(),
                Extend::Solution => sol.eval(t, Outside::Extrapolate).map(|v| v.0).ok_or("the solution has no value there")?,
                Extend::Value(v) if v.len() == n => v.clone(),
                Extend::Value(_) => return Err("the end value needs n numbers"),
            })
        };
        let (mut nx, mut ny) = (Vec::new(), Vec::new());
        if a != first {
            nx.push(a);
            ny.extend(value(a, 0)?);
        }
        nx.extend(x);
        ny.extend(&sol.y);
        if b != last {
            nx.push(b);
            ny.extend(value(b, x.len() - 1)?);
        }
        Guess::new(nx, ny, p.unwrap_or_else(|| sol.p.clone()))
    }
    pub fn x(&self) -> &[f64] {
        &self.x
    }
    pub fn y(&self) -> &[f64] {
        &self.y
    }
    pub fn p(&self) -> &[f64] {
        &self.p
    }
}

/// Why the solver stopped.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    /// Every scaled residual, as measured by three samples per interval, and every boundary residual of the returned
    /// values is within its tolerance. The residual between the samples can be larger: SPEC.md, "What R controls".
    /// This says nothing about the error, and it does not prove that the problem has a solution: y' = 1/(x - 0.3)^2 on
    /// [0, 1], y(0) = 0, has none and is `Converged` with the defaults of `Options::bvp4c`. If y is very large, or
    /// changes much at a smaller rtol, distrust it: SPEC.md, "Not claimed".
    Converged,
    /// The next mesh would have more than `max_nodes` nodes, or an interval is too short to be divided.
    MeshLimit,
    /// `max_meshes` meshes were tried.
    IterationLimit,
    /// The matrix of the discrete equations is numerically singular.
    SingularJacobian,
    /// The differential equation is solved to the tolerance, the boundary conditions are not.
    BoundaryTolerance,
    /// f, g or a derivative is not finite where it is needed to go on.
    NonFinite,
}

/// Work done.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Counters {
    /// Meshes on which Newton's method was run.
    pub meshes: usize,
    /// Calls of `rhs`, and points in them (differences included).
    pub rhs_calls: usize,
    pub rhs_points: usize,
    pub bc_calls: usize,
    /// Jacobian matrices of f supplied by the user, in points.
    pub jac_points: usize,
    pub factorizations: usize,
    pub solves: usize,
}

/// The piecewise cubic s with what is known about it.
#[derive(Debug, Clone)]
pub struct Solution {
    pub(crate) n: usize,
    pub(crate) x: Vec<f64>,
    pub(crate) y: Vec<f64>,
    pub(crate) yp: Vec<f64>,
    pub(crate) p: Vec<f64>,
    pub(crate) cuts: Vec<usize>,
    pub(crate) residuals: Vec<f64>,
    pub(crate) norm: IntervalNorm,
    pub status: Status,
    /// Largest boundary residual in absolute value.
    pub max_bc: f64,
    /// Whether the values solve the discrete equations of the mesh: SPEC.md, "Newton's stopping test".
    pub newton_converged: bool,
    /// The tolerance actually used.
    pub rtol_used: f64,
    pub counters: Counters,
}

/// Value and slope of the cubic with ends (y0, d0), (y1, d1) at x0 + t h.
#[inline]
pub(crate) fn hermite(t: f64, h: f64, y0: f64, d0: f64, y1: f64, d1: f64) -> (f64, f64) {
    let e = (y1 - y0) / h;
    let c2 = 3.0 * e - 2.0 * d0 - d1;
    let c3 = d0 + d1 - 2.0 * e;
    (y0 + t * h * (d0 + t * (c2 + t * c3)), d0 + t * (2.0 * c2 + 3.0 * t * c3))
}

impl Solution {
    pub fn converged(&self) -> bool {
        self.status == Status::Converged
    }
    /// Number of equations.
    pub fn n(&self) -> usize {
        self.n
    }
    pub fn x(&self) -> &[f64] {
        &self.x
    }
    /// n values per node, node after node.
    pub fn y(&self) -> &[f64] {
        &self.y
    }
    /// y' at the nodes: f, with the singular term.
    pub fn yp(&self) -> &[f64] {
        &self.yp
    }
    pub fn p(&self) -> &[f64] {
        &self.p
    }
    /// The scaled residual of every interval, as measured by three samples in it, region after region.
    pub fn residuals(&self) -> &[f64] {
        &self.residuals
    }
    /// The norm in which they are measured.
    pub fn norm(&self) -> IntervalNorm {
        self.norm
    }
    pub fn max_residual(&self) -> f64 {
        self.residuals.iter().fold(0.0, |a, b| a.max(*b))
    }
    pub fn regions(&self) -> usize {
        self.cuts.len() - 1
    }
    /// The mesh and values as a guess for another run (continuation).
    pub fn to_guess(&self) -> Guess {
        Guess { n: self.n, x: self.x.clone(), y: self.y.clone(), p: self.p.clone(), cuts: self.cuts.clone() }
    }
    fn piece(&self, i: usize, x: f64) -> (Vec<f64>, Vec<f64>) {
        let n = self.n;
        let h = self.x[i + 1] - self.x[i];
        let j = if (x - self.x[i]).abs() <= (x - self.x[i + 1]).abs() { i } else { i + 1 };
        if x == self.x[j] {
            return (self.y[j * n..(j + 1) * n].to_vec(), self.yp[j * n..(j + 1) * n].to_vec());
        }
        let t = (x - self.x[i]) / h;
        (0..n).map(|c| hermite(t, h, self.y[i * n + c], self.yp[i * n + c], self.y[(i + 1) * n + c], self.yp[(i + 1) * n + c])).unzip()
    }
    /// s and s' at x from the cubics of one region (from 0), continued beyond the region if x lies outside it.
    pub fn eval_region(&self, x: f64, region: usize) -> Option<(Vec<f64>, Vec<f64>)> {
        if x.is_nan() || region >= self.regions() {
            return None;
        }
        let (lo, hi) = (self.cuts[region], self.cuts[region + 1]);
        let up = self.x[hi - 1] > self.x[lo];
        let j = self.x[lo..hi].partition_point(|v| if up { *v <= x } else { *v >= x });
        Some(self.piece(lo + j.clamp(1, hi - lo - 1) - 1, x))
    }
    /// s and s' at x; the mean of both limits at an interface.
    pub fn eval(&self, x: f64, outside: Outside) -> Option<(Vec<f64>, Vec<f64>)> {
        if x.is_nan() {
            return None;
        }
        let (a, b) = (self.x[0], self.x[self.x.len() - 1]);
        let up = b > a;
        if outside == Outside::Refuse && !(a.min(b) <= x && x <= a.max(b)) {
            return None;
        }
        let inner = &self.cuts[1..self.cuts.len() - 1];
        let region = inner.partition_point(|c| if up { self.x[*c] <= x } else { self.x[*c] >= x });
        let mut out = self.eval_region(x, region)?;
        if region > 0 && self.x[self.cuts[region]] == x {
            let left = self.eval_region(x, region - 1)?;
            for (o, l) in out.0.iter_mut().chain(out.1.iter_mut()).zip(left.0.iter().chain(&left.1)) {
                *o = 0.5 * *o + 0.5 * l;
            }
        }
        Some(out)
    }
    /// Coefficients c[power index][interval][component], highest power first, in powers of (x - x_i):
    /// the order of SciPy's `PPoly.c`. Index `(m * (intervals) + i) * n + component`, m = 0..4.
    pub fn piecewise_cubic(&self) -> Vec<f64> {
        let n = self.n;
        let starts: Vec<usize> = self.cuts.windows(2).flat_map(|w| w[0]..w[1] - 1).collect();
        let len = starts.len();
        let mut c = vec![0.0; 4 * len * n];
        for (q, &i) in starts.iter().enumerate() {
            let h = self.x[i + 1] - self.x[i];
            for j in 0..n {
                let (y0, y1, d0, d1) = (self.y[i * n + j], self.y[(i + 1) * n + j], self.yp[i * n + j], self.yp[(i + 1) * n + j]);
                let e = (y1 - y0) / h;
                c[q * n + j] = (d0 + d1 - 2.0 * e) / h / h;
                c[(len + q) * n + j] = (3.0 * e - 2.0 * d0 - d1) / h;
                c[(2 * len + q) * n + j] = d0;
                c[(3 * len + q) * n + j] = y0;
            }
        }
        c
    }
}
