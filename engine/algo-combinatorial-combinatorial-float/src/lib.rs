//! Binomial coefficients, permutations, multifactorials, Stirling numbers of the second kind, Bernoulli
//! and Euler numbers: exact integers (`*_exact`), and doubles rounded once from an exact
//! value or from 128 bits. SPEC.md has the definitions, the claims and the differences from SciPy,
//! MATLAB and R. The functions here follow SciPy; [`matlab`] and [`r`] have those languages' rules.

mod elem;
mod exact;
mod flavours;
mod ints;
mod real;
mod scipy;
mod seq;
mod tables;
mod x;

pub use exact::{
    comb_exact, comb_repetition_exact, factorial2_exact, factorial_exact, factorialk_exact, perm_exact, stirling2_exact,
};
pub use flavours::{matlab, r};
pub use scipy::{
    binom, comb, comb_repetition, factorial, factorial2, factorial2_extended, factorial_extended, factorialk,
    factorialk_extended, perm, stirling2,
};
pub use seq::{bernoulli, euler};

/// The most factors (or, for `stirling2_exact`, n - k) of an exact result: a longer list has no index.
pub const MAX_FACTORS: u64 = isize::MAX as u64 / 32;
/// `factorialk_extended` takes orders k from here on.
pub const MIN_ORDER: f64 = 1.0 / 1_048_576.0;

/// Why there is no value.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// An argument that must be an integer is not.
    NotInteger,
    /// An argument is negative (or, for MATLAB's nchoosek, k > n).
    Domain,
    /// The order of a multifactorial is not positive, or below [`MIN_ORDER`].
    Order,
    /// An exact result has more than [`MAX_FACTORS`] factors.
    TooLarge,
}
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Error::NotInteger => "the argument must be an integer",
            Error::Domain => "the argument is outside the domain",
            Error::Order => "the order of the multifactorial must be positive (and not tiny)",
            Error::TooLarge => "the result is too large",
        })
    }
}
impl std::error::Error for Error {}
