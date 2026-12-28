//! Fixed and composite quadrature rules: trapezoid, Simpson, their cumulative forms and Romberg for samples; exact
//! Newton-Cotes weights and error constants; Clenshaw-Curtis and Fejer rules; a function with a fixed rule.
//! SPEC.md says what is computed, how exactly, and what is proved.

mod cheb;
mod dd;
mod exact;
mod fixed;
pub mod matlab;
mod sampled;

pub use cheb::{clenshaw_curtis, fejer1, fejer2};
pub use exact::{newton_cotes, newton_cotes_at, weights_on, Interpolatory};
pub use fixed::{fixed_quad, points_on, weighted, Family};
pub use sampled::{cumulative_simpson, cumulative_trapezoid, romb, romb_table, simpson, trapezoid, Repeated, Samples, Spacing};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Error {
    /// lengths that don't fit together, or an axis the array doesn't have
    Shape,
    /// no samples along the axis
    Empty,
    /// a number of samples or nodes, an interval or positions the rule isn't defined for
    Domain,
    /// two points that must differ are equal, in this line (or at this node)
    RepeatedPoints(usize),
    /// the points of this line don't ascend strictly
    NotIncreasing(usize),
    /// a node or a limit is NaN or infinite
    NonFinite,
    /// sizes whose product is beyond `usize`, or no memory
    TooLarge,
    /// a weight is beyond the doubles
    Overflow,
    /// the closure asked to stop
    Cancelled,
    /// the function returned a number of values that isn't a multiple of the number of points
    Values,
}
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{self:?}")
    }
}
impl std::error::Error for Error {}

/// A rule on [-1, 1]: sum w_i f(x_i), nodes ascending
#[derive(Clone, PartialEq, Debug)]
pub struct Rule {
    pub x: Vec<f64>,
    pub w: Vec<f64>,
}

/// n copies of x, or `TooLarge`
fn filled<T: Clone>(x: T, n: usize) -> Result<Vec<T>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::TooLarge)?;
    v.resize(n, x);
    Ok(v)
}
fn ask(cancel: &dyn Fn() -> bool) -> Result<(), Error> {
    if cancel() {
        Err(Error::Cancelled)
    } else {
        Ok(())
    }
}
