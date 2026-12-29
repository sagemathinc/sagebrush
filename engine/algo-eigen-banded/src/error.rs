/// The largest number of entries of one array this crate allocates.
pub const MAX_ELEMENTS: usize = 1 << 31;

/// Asked now and then by long loops; `true` means stop.
pub type Cancel<'a> = &'a dyn Fn() -> bool;

/// A cancel check that never stops.
pub fn no_cancel() -> bool {
    false
}

pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Error {
    /// A NaN or an infinity in the input, at this position of the array it was found in
    /// (for a `MatView`: row + column * rows, whatever the strides).
    NonFinite { index: usize },
    /// Lengths or dimensions that don't fit together.
    Shape(&'static str),
    /// More than [`MAX_ELEMENTS`] entries, or no memory.
    TooLarge,
    /// A conversion found a nonzero number where the layout has no matrix entry.
    UnusedNonzero { row: usize, col: usize },
    /// The pivot in this column is exactly zero: the matrix is singular (to working precision).
    ZeroPivot { index: usize },
    NotPositiveDefinite { index: usize },
    /// Neither dominant by rows, nor by columns, nor positive definite; the first row that isn't dominant.
    NotDominant { row: usize },
    /// The reciprocal condition number is at rounding level.
    IllConditioned { rcond: f64 },
    /// The small matrix of a bordered system is singular to working precision; a good system with a bad band part can give this too.
    SmallMatrix { rcond: f64 },
    /// More tiny pivots in the band part than the border can repair.
    TooManyTinyPivots,
    /// Block LU: this diagonal block became singular.
    SingularBlock { block: usize },
    /// Block elimination lost too much. `BlockTriLu`: the growth, between or inside the blocks, is above 2^26. Bordered and block-cyclic solves: the
    /// backward error, here in units of 2^-52, stayed above 2^-40. Use the band LU, `Folded`, or another order.
    Growth { growth: f64 },
    /// Almost block diagonal, singular by its shape: up to this block there are fewer equations than columns that end
    /// there, or more equations than columns.
    Structure { block: usize },
    /// A result doesn't fit into a double.
    Overflow,
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::NonFinite { index } => write!(f, "NaN or infinity at position {index} of the input"),
            Error::Shape(s) => write!(f, "{s}"),
            Error::TooLarge => write!(f, "too large"),
            Error::UnusedNonzero { row, col } => {
                write!(f, "nonzero number at [{row}, {col}], a place the layout doesn't use: shifted diagonal?")
            }
            Error::ZeroPivot { index } => write!(f, "singular matrix: pivot {index} is zero"),
            Error::NotPositiveDefinite { index } => write!(f, "not positive definite: pivot {index}"),
            Error::NotDominant { row } => {
                write!(f, "elimination without pivoting refused: row {row} isn't diagonally dominant")
            }
            Error::IllConditioned { rcond } => write!(f, "singular to working precision, rcond = {rcond:e}"),
            Error::SmallMatrix { rcond } => write!(f, "the bordered system is singular, or its band part too close to it: small matrix rcond = {rcond:e}"),
            Error::TooManyTinyPivots => write!(f, "the band part has more tiny pivots than border columns"),
            Error::SingularBlock { block } => write!(f, "diagonal block {block} became singular"),
            Error::Growth { growth } => write!(f, "block elimination is unstable here, growth {growth:e}"),
            Error::Structure { block } => write!(f, "too few or too many equations up to block {block}"),
            Error::Overflow => write!(f, "the result doesn't fit into a double"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}

impl std::error::Error for Error {}

/// a*b, at most [`MAX_ELEMENTS`].
pub(crate) fn size(a: usize, b: usize) -> Result<usize> {
    match a.checked_mul(b) {
        Some(s) if s <= MAX_ELEMENTS => Ok(s),
        _ => Err(Error::TooLarge),
    }
}

pub(crate) fn filled<T: Clone>(len: usize, v: T) -> Result<Vec<T>> {
    if len > MAX_ELEMENTS {
        return Err(Error::TooLarge);
    }
    let mut x = Vec::new();
    x.try_reserve_exact(len).map_err(|_| Error::TooLarge)?;
    x.resize(len, v);
    Ok(x)
}

pub(crate) fn zeros(len: usize) -> Result<Vec<f64>> {
    filled(len, 0.0)
}

pub(crate) fn copied(x: &[f64]) -> Result<Vec<f64>> {
    if x.len() > MAX_ELEMENTS {
        return Err(Error::TooLarge);
    }
    let mut y = Vec::new();
    y.try_reserve_exact(x.len()).map_err(|_| Error::TooLarge)?;
    y.extend_from_slice(x);
    Ok(y)
}

pub(crate) fn all_finite(x: &[f64]) -> Result<()> {
    match x.iter().position(|v| !v.is_finite()) {
        None => Ok(()),
        Some(index) => Err(Error::NonFinite { index }),
    }
}

/// For results.
pub(crate) fn fits(x: &[f64]) -> Result<()> {
    if x.iter().all(|v| v.is_finite()) {
        Ok(())
    } else {
        Err(Error::Overflow)
    }
}

/// What an exactly zero pivot means: singular, unless a number on the way (`done`: the numbers it came from) overflowed.
/// Infinities and NaN stay in the factors, so looking for them here costs the elimination nothing.
pub(crate) fn zero_pivot(done: &[f64], index: usize) -> Error {
    if fits(done).is_ok() {
        Error::ZeroPivot { index }
    } else {
        Error::Overflow
    }
}

pub(crate) const CHUNK: usize = 1 << 16;

/// Asks the caller every so many units of work.
pub(crate) struct Ticker<'a> {
    cancel: Cancel<'a>,
    left: usize,
}

impl<'a> Ticker<'a> {
    pub fn new(cancel: Cancel<'a>) -> Self {
        Ticker { cancel, left: 0 }
    }
    #[inline]
    pub fn tick(&mut self, work: usize) -> Result<()> {
        if self.left > work {
            self.left -= work;
            return Ok(());
        }
        self.left = CHUNK;
        if (self.cancel)() {
            Err(Error::Cancelled)
        } else {
            Ok(())
        }
    }
}
