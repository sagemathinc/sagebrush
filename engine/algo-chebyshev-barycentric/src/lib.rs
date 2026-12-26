//! Barycentric Lagrange and Hermite interpolation: weights that cannot overflow, first and second form, an error bound for every
//! value, derivatives anywhere, the differentiation matrix, and a lower bound of the Lebesgue constant.
//!
//! Definitions, proofs and limits: SPEC.md. Only +, -, *, / and sqrt of binary64 are used.
mod closed;
#[allow(dead_code)]
mod dd;
mod hermite;
mod lagrange;
mod meter;
mod nodes;
mod num;
mod taylor;

pub use closed::Family;
pub use hermite::{Hermite, HermiteWeights};
pub use lagrange::Lagrange;
pub use nodes::{Lebesgue, Matrix, Nodes, Weights};
pub use num::{Scalar, C64};

/// Asked regularly; `true` means stop.
pub type Cancel<'a> = &'a mut dyn FnMut() -> bool;

/// The largest number of nodes of a closed form (`Nodes::family`): the proof of its bounds needs nodes that aren't closer together
/// (SPEC.md, sections 3 and 4). Nodes given one by one have no limit.
pub const MAX_FAMILY: usize = 1 << 20;

/// Which input an error speaks of.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Input {
    Nodes,
    Multiplicities,
    Values,
    Points,
    /// What `Nodes::save` or `Hermite::save` gave.
    Saved,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    /// No nodes, or no columns.
    Empty,
    /// More than `MAX_FAMILY` nodes of a closed form, or a size that overflows.
    TooLarge,
    /// This input should have `expected` entries and has `got`.
    Length { input: Input, expected: usize, got: usize },
    /// Entry `index` of this input is NaN or infinite.
    NotFinite { input: Input, index: usize },
    /// Nodes `first < second` are equal; `second` is the first node that is equal to an earlier one.
    EqualNodes { first: usize, second: usize },
    /// The multiplicity of this node is 0.
    Multiplicity { node: usize },
    /// Not `a < b`, or an interval too narrow, or too near the ends of the range, for a closed form: see `Nodes::family`.
    Interval,
    /// Nodes from a closed form take no further node: build `Nodes::new` from `points` and the new one.
    ClosedForm,
    /// The weights' exponents run from `smallest` to `largest`: no common power of 2 brings all of them into the normal range.
    WeightRange { smallest: i64, largest: i64 },
    /// This entry of the differentiation matrix is above the largest binary64 number.
    MatrixRange { row: usize, column: usize },
    /// The next array would take the arrays held by this call to `needed` bytes, above the limit.
    MemoryLimit { needed: u64 },
    /// The system refused memory.
    Allocation,
    /// The caller's `cancel` said stop.
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Empty => write!(f, "at least one node and one column are needed"),
            Error::TooLarge => write!(f, "too many nodes, or a size that overflows"),
            Error::Length { input, expected, got } => write!(f, "{input:?}: {expected} entries expected, {got} given"),
            Error::NotFinite { input, index } => write!(f, "{input:?}: entry {index} is NaN or infinite"),
            Error::EqualNodes { first, second } => write!(f, "nodes {first} and {second} are equal"),
            Error::Multiplicity { node } => write!(f, "the multiplicity of node {node} must be at least 1"),
            Error::Interval => write!(f, "the interval is empty, too narrow, or too near the ends of the number range"),
            Error::ClosedForm => write!(f, "nodes from a closed form take no further node"),
            Error::WeightRange { smallest, largest } => write!(f, "the weights run from 2^{smallest} to 2^{largest}: no common power of 2 fits"),
            Error::MatrixRange { row, column } => write!(f, "entry ({row}, {column}) of the differentiation matrix overflows"),
            Error::MemoryLimit { needed } => write!(f, "{needed} bytes needed, above the limit"),
            Error::Allocation => write!(f, "out of memory"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}

impl std::error::Error for Error {}

/// The two barycentric forms.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Form {
    /// l(x) sum_j w_j f_j / (x - x_j): backward stable in f for every set of nodes.
    First,
    /// The quotient of two sums: accurate where the Lebesgue function is moderate. See `Evaluation::suspect`.
    Second,
}

/// Values at `points` points, `columns` numbers for each, row after row.
#[derive(Clone, Debug, PartialEq)]
pub struct Evaluation<T> {
    pub columns: usize,
    pub values: Vec<T>,
    /// |values[i] - p| <= bounds[i], p the exact interpolant of the data. Infinity: nothing is known about this value. It can be
    /// infinite (p, or what cancelling terms leave, is above the largest binary64 number), finite (the bound alone is above it, or too
    /// little is known: a lost denominator, a point too near a closed form's node) or, in the second form, NaN (0 / 0).
    pub bounds: Vec<f64>,
    /// For each point a lower bound of the Lebesgue function sum_j |l_j(x)| there. In the second form it is far too low where the
    /// function is above about 10^14.
    pub lebesgue: Vec<f64>,
    /// The second form's warning: the number of entries of `values` for which the error bound of the denominator adds more than 8 times
    /// what the numerator's does, or for which nothing is known of the denominator. The first form does better there, but for points too
    /// near a closed form's node. 0 for the first form.
    pub suspect: usize,
}

/// Derivatives p, p', ..., p^(order) at some points: entry (point, k, column) is at `(point * (order + 1) + k) * columns + column`.
#[derive(Clone, Debug, PartialEq)]
pub struct Derivatives<T> {
    pub order: usize,
    pub columns: usize,
    pub values: Vec<T>,
    /// |values[i] - exact| <= bounds[i], as in `Evaluation`.
    pub bounds: Vec<f64>,
}

pub(crate) fn check_finite<T: Scalar>(x: &[T], input: Input, m: &mut meter::Meter) -> Result<(), Error> {
    for (k, piece) in x.chunks(meter::PIECE).enumerate() {
        m.work(piece.len())?;
        if let Some(i) = piece.iter().position(|v| !v.finite()) {
            return Err(Error::NotFinite { input, index: k * meter::PIECE + i });
        }
    }
    Ok(())
}
