//! Piecewise cubic interpolation: PCHIP, Akima, makima, not-a-knot spline, cubic convolution, given slopes, and the
//! methods of MATLAB's interp1. SPEC.md has the definitions, the edge cases and the proofs.
#[allow(dead_code)] // (a shared file, kept as it is)
mod dd;
mod interp;
mod num;
mod pp;
mod roots;
mod slopes;

pub use interp::{interp1, step_index, Method, Step};
pub use pp::{NanY, Outside, Pp};
pub use roots::Root;
pub use slopes::{equally_spaced, slopes, Slopes, AKIMA_TIE};

/// Most doubles an array can have: what an address reaches, no choice of ours.
pub const MAX_LEN: usize = isize::MAX as usize / 8;
/// Units of work between two calls of the cancel function.
pub(crate) const CHUNK: usize = 1 << 16;

pub type Cancel<'a> = &'a dyn Fn() -> bool;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// Fewer than two points are left.
    TooFew,
    /// Lengths that don't agree, or no columns.
    Length,
    /// x[i] is NaN or infinite.
    NotFiniteX(usize),
    /// x[i] repeats an earlier value.
    DuplicateX(usize),
    /// x[i] < x[i-1] where increasing order is required.
    Unsorted(usize),
    /// A value (or given slope, or coefficient) that isn't allowed: column, index. From `interp1` the caller's index, else that of the sorted samples.
    BadY(usize, usize),
    /// Finite data, but a slope, coefficient or result can't be held by a double: column, index among the points in use.
    Overflow(usize, usize),
    /// More numbers than an address reaches (`MAX_LEN`).
    TooLarge,
    /// Spline of 5 or more points: the first or last step is over 2^40 times its neighbour.
    Spacing,
    /// The polynomial degree isn't supported.
    Degree,
    /// `tie` outside [0, 1), an infinite limit of integration, a NaN level, or no such column.
    Param,
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::TooFew => write!(f, "at least two points are needed"),
            Error::Length => write!(f, "lengths don't agree"),
            Error::NotFiniteX(i) => write!(f, "x[{i}] isn't finite"),
            Error::DuplicateX(i) => write!(f, "x[{i}] repeats another sample point"),
            Error::Unsorted(i) => write!(f, "x[{i}] is smaller than the point before it"),
            Error::BadY(c, i) => write!(f, "value {i} of column {c} isn't allowed"),
            Error::Overflow(c, i) => write!(f, "overflow at index {i} of column {c}"),
            Error::TooLarge => write!(f, "too many numbers"),
            Error::Spacing => write!(f, "the first or last step is too large beside its neighbour for a not-a-knot spline"),
            Error::Degree => write!(f, "polynomial degree not supported"),
            Error::Param => write!(f, "parameter out of range"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}
impl std::error::Error for Error {}

pub(crate) fn poll(cancel: Cancel) -> Result<(), Error> {
    if cancel() { Err(Error::Cancelled) } else { Ok(()) }
}

/// a*b, if that is at most MAX_LEN.
pub(crate) fn size(a: usize, b: usize) -> Result<usize, Error> {
    a.checked_mul(b).filter(|&n| n <= MAX_LEN).ok_or(Error::TooLarge)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum XOrder {
    /// x must increase.
    Strict,
    /// x is sorted, and the values with it.
    Sort,
}

/// Validated samples: x finite and strictly increasing, k >= 1 columns of n >= 2 values each (any doubles).
#[derive(Clone, Debug)]
pub struct Samples {
    pub(crate) x: Vec<f64>,
    pub(crate) y: Vec<f64>,
    pub(crate) k: usize,
}

/// Checks x. Returns the sorting permutation, or None if x increases already.
pub(crate) fn order(x: &[f64], how: XOrder, cancel: Cancel) -> Result<Option<Vec<usize>>, Error> {
    if x.len() > MAX_LEN {
        return Err(Error::TooLarge);
    }
    poll(cancel)?;
    if x.len() < 2 {
        return Err(Error::TooFew);
    }
    if let Some(i) = x.iter().position(|v| !v.is_finite()) {
        return Err(Error::NotFiniteX(i));
    }
    let bad = x.windows(2).position(|w| w[0] >= w[1]);
    let Some(b) = bad else { return Ok(None) };
    if how == XOrder::Strict {
        return Err(if x[b] == x[b + 1] { Error::DuplicateX(b + 1) } else { Error::Unsorted(b + 1) });
    }
    poll(cancel)?;
    let mut p: Vec<usize> = (0..x.len()).collect();
    // (the index breaks ties, so the later of two equal points comes second; -0 == 0 here)
    p.sort_unstable_by(|&i, &j| x[i].partial_cmp(&x[j]).unwrap_or(std::cmp::Ordering::Equal).then(i.cmp(&j)));
    poll(cancel)?;
    match p.windows(2).filter(|w| x[w[0]] == x[w[1]]).map(|w| w[1]).min() {
        Some(i) => Err(Error::DuplicateX(i)),
        None => Ok(Some(p)),
    }
}

impl Samples {
    /// y holds k columns of x.len() values, one column after the other.
    pub fn new(x: &[f64], y: &[f64], k: usize, how: XOrder, cancel: Cancel) -> Result<Samples, Error> {
        if k == 0 || size(x.len(), k)? != y.len() {
            return Err(Error::Length);
        }
        let p = order(x, how, cancel)?;
        let (x, y) = match p {
            None => (x.to_vec(), y.to_vec()),
            Some(p) => {
                let mut v = Vec::with_capacity(y.len());
                for c in y.chunks_exact(x.len()) {
                    poll(cancel)?;
                    v.extend(p.iter().map(|&i| c[i]));
                }
                (p.iter().map(|&i| x[i]).collect(), v)
            }
        };
        Ok(Samples { x, y, k })
    }
    /// The knots, increasing.
    pub fn x(&self) -> &[f64] {
        &self.x
    }
    /// The values, in the order of `x()`.
    pub fn y(&self) -> &[f64] {
        &self.y
    }
    pub fn columns(&self) -> usize {
        self.k
    }
    /// Without the points where any column is NaN.
    pub(crate) fn omit_nan(&self) -> Result<Samples, Error> {
        let n = self.x.len();
        let mut keep = vec![true; n];
        for c in self.y.chunks_exact(n) {
            for (k, v) in keep.iter_mut().zip(c) {
                *k &= !v.is_nan();
            }
        }
        let pick = |c: &[f64]| c.iter().zip(&keep).filter(|(_, &k)| k).map(|(&v, _)| v).collect::<Vec<f64>>();
        let x = pick(&self.x);
        if x.len() < 2 {
            return Err(Error::TooFew);
        }
        let y = self.y.chunks_exact(n).flat_map(pick).collect();
        Ok(Samples { x, y, k: self.k })
    }
}

/// The piece of q: the i <= n-2 with x[i] <= q < x[i+1], or the first or last one if q is outside. q isn't NaN.
/// `hint` is tried first, with its successor.
#[inline]
pub(crate) fn locate(x: &[f64], q: f64, hint: usize) -> usize {
    let last = x.len() - 2;
    if hint <= last && x[hint] <= q {
        if q < x[hint + 1] || hint == last {
            return hint;
        }
        if hint + 1 == last || q < x[hint + 2] {
            return hint + 1;
        }
    }
    // (lo is right if it is in lo..lo+size; no branch on the comparison, which can't be predicted)
    let mut lo = 0;
    let mut size = last + 1;
    while size > 1 {
        let half = size / 2;
        lo += half * (x[lo + half] <= q) as usize;
        size -= half;
    }
    lo
}
