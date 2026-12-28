//! Options, errors, the result and the tree.

use lp_dual::LpError;
use std::fmt;
use std::time::Duration;

#[derive(Clone, Debug)]
pub struct Options {
    /// Stop when incumbent - bound <= gap_rel * max(1e-10, |incumbent|). In [0, 1). Values below 1e-9 count as they are only
    /// when the objective can take none but multiples of a number (SPEC.md, "Statuses"); otherwise as 1e-9 * |incumbent|.
    pub gap_rel: f64,
    /// Or when incumbent - bound <= gap_abs. At least 0, finite.
    pub gap_abs: f64,
    /// Only bounds that are theorems count (SPEC.md, "Bounds").
    pub safe: bool,
    /// Return the branching tree with its vectors.
    pub tree: bool,
    /// A point to start from; entries on integer variables are rounded.
    pub start: Option<Vec<f64>>,
    /// The largest number of nodes whose LP is solved.
    pub node_limit: usize,
    /// Wall time. An error on wasm32-unknown-unknown, which has no clock.
    pub time_limit: Option<Duration>,
    /// Bytes for the tree and the open nodes, as counted by the solver.
    pub memory_limit: usize,
    /// Strong branching is used on a variable until each side was tried this often; 0: pseudocosts only.
    pub reliability: usize,
    /// Dual simplex pivots for each side in strong branching.
    pub strong_pivots: usize,
    /// Strong branching stops after this many candidates in a row without a better score.
    pub lookahead: usize,
}

impl Default for Options {
    fn default() -> Options {
        Options {
            gap_rel: 1e-4,
            gap_abs: 0.0,
            safe: false,
            tree: false,
            start: None,
            node_limit: usize::MAX,
            time_limit: None,
            memory_limit: 1 << 30,
            reliability: 8,
            strong_pivots: 100,
            lookahead: 8,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum MipError {
    /// The arrays of the problem are not valid.
    Lp(LpError),
    /// `integer` or the start point has the wrong length.
    Size(&'static str),
    /// l > u in this column.
    CrossedCol(usize),
    /// rl > ru in this row.
    CrossedRow(usize),
    /// No integer between the bounds of this integer variable.
    NoInteger(usize),
    /// The start point has an entry that is NaN or infinite.
    Start(usize),
    /// gap_rel is not in [0, 1) or gap_abs is negative, infinite or NaN.
    Gap,
    /// A time limit on a target without a clock (wasm32-unknown-unknown).
    NoClock,
}

impl fmt::Display for MipError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            MipError::Lp(e) => write!(f, "{e}"),
            MipError::Size(s) => write!(f, "the length of {s} is not the number of columns"),
            MipError::CrossedCol(j) => write!(f, "the lower bound of column {j} exceeds its upper bound"),
            MipError::CrossedRow(i) => write!(f, "the lower bound of row {i} exceeds its upper bound"),
            MipError::NoInteger(j) => write!(f, "there is no integer between the bounds of integer column {j}"),
            MipError::Start(j) => write!(f, "entry {j} of the start point is not finite"),
            MipError::Gap => write!(f, "a gap target is out of range"),
            MipError::NoClock => write!(f, "this target has no clock for a time limit; use the cancel check"),
        }
    }
}

impl std::error::Error for MipError {}

impl From<LpError> for MipError {
    fn from(e: LpError) -> MipError {
        MipError::Lp(e)
    }
}

/// Why a search stopped early.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stop {
    Nodes,
    Time,
    Memory,
    Cancelled,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// incumbent - bound is within a gap target, as `Options` describes them.
    Optimal,
    /// Every leaf of the tree is infeasible; a theorem when `proved`.
    Infeasible,
    /// The relaxation has an exact ray; `ray` has it.
    UnboundedRelaxation,
    /// The relaxation has a direction that is a ray up to a small defect. Nothing is proved.
    NearUnbounded,
    /// Stopped early; incumbent (if any) and bound hold.
    Limit(Stop),
    /// The search ended without reaching a gap target: no incumbent was found where the LP has a solution or no verdict, or
    /// some leaf has too weak a bound. Incumbent (if any) and bound hold.
    Unproved,
}

/// x_var <= at (upper) or x_var >= at.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Cut {
    pub var: usize,
    pub upper: bool,
    pub at: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Body {
    /// Child `down` has x_var <= at, child `up` has x_var >= at + 1.
    Split { var: usize, at: f64, down: usize, up: usize },
    /// No point of the node has an objective below `bound`: by the multipliers `vectors[y]`. If `infeasible`, the vector
    /// is a Farkas vector and `bound` is infinite. `y` is None when there is no proof (`bound` is then the value of the
    /// LP, or minus infinity).
    Leaf { y: Option<usize>, infeasible: bool, bound: f64 },
}

/// Bounds of a node that were tightened by reduced costs: the part cut off by each has no objective below the global
/// bound, by the multipliers `vectors[y]` on the node as it was before.
#[derive(Clone, Debug, PartialEq)]
pub struct Fixing {
    pub y: usize,
    pub cuts: Vec<Cut>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TreeNode {
    pub fixing: Option<Fixing>,
    pub body: Body,
}

/// Node 0 is the root.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Tree {
    pub nodes: Vec<TreeNode>,
    pub vectors: Vec<Vec<f64>>,
}

#[derive(Clone, Debug)]
pub struct Solution {
    pub status: Status,
    /// The incumbent: integers on I, feasible to 1e-7.
    pub x: Option<Vec<f64>>,
    /// c'x with an error below one unit in the last place; infinite without incumbent.
    pub objective: f64,
    /// The largest violation of a bound or row by x (exact sums); 0 means that x is exactly feasible.
    pub violation: f64,
    /// No feasible point has an objective below this; a theorem when `proved`, else up to the tolerances of the LP.
    pub bound: f64,
    /// (objective - bound) / max(1e-10, |objective|); infinite without incumbent.
    pub gap: f64,
    /// `bound` follows from the vectors of the tree by exact arithmetic.
    pub proved: bool,
    /// Nodes whose LP was solved.
    pub nodes: usize,
    /// Simplex iterations, those of strong branching included.
    pub iterations: usize,
    /// For the two unbounded statuses: direction d, c'd, and how far d leaves the recession cone.
    pub ray: Option<(Vec<f64>, f64, f64)>,
    pub tree: Option<Tree>,
}
