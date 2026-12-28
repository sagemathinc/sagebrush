//! The problem, the options and the result.

use std::fmt;

/// Minimise c'x subject to rl <= Ax <= ru, l <= x <= u. A is m x n by columns: the entries of column j are
/// `rowind[colptr[j]..colptr[j + 1]]` with `values` alongside, in any order, without repetition.
#[derive(Clone, Debug, Default)]
pub struct Problem {
    pub m: usize,
    pub n: usize,
    pub colptr: Vec<usize>,
    pub rowind: Vec<usize>,
    pub values: Vec<f64>,
    pub c: Vec<f64>,
    pub rl: Vec<f64>,
    pub ru: Vec<f64>,
    pub l: Vec<f64>,
    pub u: Vec<f64>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum LpError {
    /// The lengths of the arrays disagree with m and n, or m or n exceeds 2^30.
    Size(&'static str),
    /// colptr does not start at 0, decreases, or does not end at the number of entries.
    ColPtr(usize),
    /// A row index is out of range (position in `rowind`).
    RowIndex(usize),
    /// The same row twice in this column.
    Duplicate { row: usize, col: usize },
    /// A matrix entry or a cost that is NaN or infinite (array and position).
    NotFinite(&'static str, usize),
    /// A bound that is NaN, a lower bound +inf or an upper bound -inf (array and position).
    Bound(&'static str, usize),
    /// The starting basis has the wrong size or not exactly m basic members.
    Basis,
    /// A tolerance that is not in [1e-10, 1e-3].
    Tolerance,
    /// The factors of a basis need more than `Options::room`.
    Room,
    /// The cancel check asked to stop in a pass over all the data, where there is no answer to give back.
    Stopped,
}

impl fmt::Display for LpError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            LpError::Size(s) => write!(f, "the length of {s} does not agree with the size of the problem"),
            LpError::ColPtr(j) => write!(f, "the column pointers are not valid at column {j}"),
            LpError::RowIndex(k) => write!(f, "the row index of entry {k} is out of range"),
            LpError::Duplicate { row, col } => write!(f, "row {row} appears twice in column {col}"),
            LpError::NotFinite(s, k) => write!(f, "{s}[{k}] is not finite"),
            LpError::Bound(s, k) => write!(f, "{s}[{k}] is not a valid bound"),
            LpError::Basis => write!(f, "the starting basis does not fit the problem"),
            LpError::Tolerance => write!(f, "a tolerance is outside [1e-10, 1e-3]"),
            LpError::Room => write!(f, "the factors of a basis need more memory than they may have"),
            LpError::Stopped => write!(f, "stopped"),
        }
    }
}

impl std::error::Error for LpError {}

/// Where a column or a row stands in a basis.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum VarStatus {
    Basic,
    AtLower,
    AtUpper,
    /// Nonbasic without a finite bound, at the value 0.
    Free,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Basis {
    pub cols: Vec<VarStatus>,
    pub rows: Vec<VarStatus>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    Optimal,
    /// Proved: no feasible point.
    Infeasible,
    /// Weaker: no feasible x with |x_j| <= `radius` on the columns whose z_j meets an infinite bound.
    InfeasibleWithin,
    /// A point that is feasible within the tolerance and an exact ray.
    Unbounded,
    /// Weaker, no proof that the problem is unbounded: a point that is feasible within the tolerance and a direction
    /// that leaves the recession cone by a `defect` > 0.
    NearUnbounded,
    /// The iteration limit was reached.
    Limit,
    /// The cancel check asked to stop.
    Cancelled,
    /// No basis was found whose answer passes the checks on the given data.
    Numerical,
}

/// What comes with INFEASIBLE or UNBOUNDED and their weaker forms.
#[derive(Clone, Debug, PartialEq)]
pub enum Proof {
    None,
    /// The lower bound of this row (or column) exceeds its upper bound.
    CrossedRow(usize),
    CrossedCol(usize),
    /// y with z = -A'y: sum(y+ rl - y- ru) + sum(z+ l - z- u) >= margin > 0. If `radius` is infinite no multiplier
    /// that is not exactly 0 meets an infinite bound; otherwise z has rounding dust on some columns without the bound
    /// it needs, and the proof covers all x with |x_j| <= radius on those columns. A radius beyond the range of f64 is
    /// given as `f64::MAX`.
    Farkas { y: Vec<f64>, z: Vec<f64>, margin: f64, radius: f64 },
    /// A direction d with c'd < 0; `defect` is the largest amount by which d or Ad leaves the recession cone of the
    /// bounds, relative to max |d_j|. It is 0 when the ray is exact, and only then is the ray a proof.
    Ray { d: Vec<f64>, cost: f64, defect: f64 },
}

/// All three are infinite when x, y, z or an activity overflowed, or bounds are crossed; x, y, z and the objective mean
/// nothing then.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Residuals {
    /// Largest violation of l <= x <= u and rl <= Ax <= ru, or distance of a nonbasic row from its bound.
    pub primal: f64,
    /// Largest wrong-signed (or, off its bounds, nonzero) z_j or y_i.
    pub dual: f64,
    /// |c'x - dual objective|, where wrong-signed multipliers on infinite bounds count as 0. Infinite when a sum on the
    /// way overflows.
    pub gap: f64,
}

#[derive(Clone, Debug)]
pub struct Solution {
    pub status: Status,
    pub x: Vec<f64>,
    pub y: Vec<f64>,
    pub z: Vec<f64>,
    pub objective: f64,
    pub basis: Basis,
    /// Basis changes of all phases and strategies, and bound flips of the primal clean-up.
    pub iterations: usize,
    pub residuals: Residuals,
    pub proof: Proof,
}

#[derive(Clone, Debug)]
pub struct Options {
    pub max_iterations: usize,
    /// Bound on the violations of an OPTIMAL answer, on the data as given.
    pub primal_tol: f64,
    /// The same for the multipliers; it is multiplied by the largest cost when that is below 1 and not 0.
    pub dual_tol: f64,
    pub scale: bool,
    pub perturb: bool,
    /// Seed of the cost perturbation and of the order of ties: the same input and seed give the same run.
    pub seed: u64,
    /// The bytes that the factors of a basis may take, `LpError::Room` beyond. How many they need is known only
    /// from the run. The allocator may need twice as much for them.
    pub room: usize,
}

impl Default for Options {
    fn default() -> Options {
        Options { max_iterations: usize::MAX, primal_tol: 1e-7, dual_tol: 1e-7, scale: true, perturb: true, seed: 1, room: usize::MAX }
    }
}

impl Problem {
    /// Checks everything the solver relies on. Crossed bounds are not an error here: the problem is infeasible.
    pub fn validate(&self) -> Result<(), LpError> {
        const MAX: usize = 1 << 30;
        let (m, n) = (self.m, self.n);
        if m > MAX || n > MAX {
            return Err(LpError::Size("m or n"));
        }
        if self.colptr.len() != n + 1 {
            return Err(LpError::Size("colptr"));
        }
        if self.rowind.len() != self.values.len() || self.rowind.len() > (1 << 31) {
            return Err(LpError::Size("values"));
        }
        for (v, len, s) in
            [(&self.c, n, "c"), (&self.l, n, "l"), (&self.u, n, "u"), (&self.rl, m, "rl"), (&self.ru, m, "ru")]
        {
            if v.len() != len {
                return Err(LpError::Size(s));
            }
        }
        if self.colptr[0] != 0 {
            return Err(LpError::ColPtr(0));
        }
        for j in 0..n {
            if self.colptr[j + 1] < self.colptr[j] || self.colptr[j + 1] > self.rowind.len() {
                return Err(LpError::ColPtr(j));
            }
        }
        if self.colptr[n] != self.rowind.len() {
            return Err(LpError::ColPtr(n));
        }
        let mut seen = vec![usize::MAX; m];
        for j in 0..n {
            for k in self.colptr[j]..self.colptr[j + 1] {
                let i = self.rowind[k];
                if i >= m {
                    return Err(LpError::RowIndex(k));
                }
                if seen[i] == j {
                    return Err(LpError::Duplicate { row: i, col: j });
                }
                seen[i] = j;
                if !self.values[k].is_finite() {
                    return Err(LpError::NotFinite("values", k));
                }
            }
        }
        if let Some(j) = self.c.iter().position(|v| !v.is_finite()) {
            return Err(LpError::NotFinite("c", j));
        }
        for (v, s) in [(&self.l, "l"), (&self.rl, "rl")] {
            if let Some(j) = v.iter().position(|v| v.is_nan() || *v == f64::INFINITY) {
                return Err(LpError::Bound(s, j));
            }
        }
        for (v, s) in [(&self.u, "u"), (&self.ru, "ru")] {
            if let Some(j) = v.iter().position(|v| v.is_nan() || *v == f64::NEG_INFINITY) {
                return Err(LpError::Bound(s, j));
            }
        }
        Ok(())
    }
}
