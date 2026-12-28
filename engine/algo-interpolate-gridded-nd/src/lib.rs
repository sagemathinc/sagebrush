//! Interpolation on rectilinear grids in N dimensions by tensor products of 1-D methods. SPEC.md has the definitions,
//! the edge cases and the proofs.
mod axis;
mod beyond;
#[allow(dead_code)] // (a shared file, kept as it is)
mod dd;
mod eval;
mod interpolant;
pub mod matlab;
pub mod scipy;
mod steps;

pub use interpolant::{Coefficients, Interpolant, Method};
pub use pwcubic::Step;
pub use steps::step_indices;

/// Most doubles in one array: what an address counts (a `Vec` has at most `isize::MAX` bytes).
pub const MAX_LEN: usize = isize::MAX as usize / 8;
/// Most axes: as many numbers above the largest index are kept for marks (`steps.rs`).
pub const MAX_AXES: usize = 1 << 16;
/// Units of work between two calls of the cancel function.
pub(crate) const CHUNK: usize = 1 << 16;

pub type Cancel<'a> = &'a dyn Fn() -> bool;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// Axis a has too few points for the method.
    TooFew(usize),
    /// Sizes that don't agree, no axes, or `trailing` = 0.
    Length,
    /// Point i of axis a is NaN or infinite.
    NotFinite(usize, usize),
    /// Axis a neither increases nor decreases strictly; i is the first point that breaks the order.
    Unsorted(usize, usize),
    /// The extent of axis a overflows, or its steps differ too much in size for the method.
    Span(usize),
    /// Not-a-knot cubic: an end step of axis a is over 2^40 times its neighbour.
    Spacing(usize),
    /// Convolution needs equal steps; axis a hasn't.
    Unequal(usize),
    /// Data value i (as given) isn't allowed.
    BadValue(usize),
    /// Query, axis: outside the grid. (For a grid of queries: the index in that axis's queries.)
    Outside(usize, usize),
    /// A coefficient isn't a finite double.
    Overflow,
    TooLarge,
    /// The method isn't available here (derivatives, or the number of dimensions).
    Method,
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::TooFew(a) => write!(f, "axis {a} has too few points for the method"),
            Error::Length => write!(f, "sizes don't agree"),
            Error::NotFinite(a, i) => write!(f, "point {i} of axis {a} isn't finite"),
            Error::Unsorted(a, i) => write!(f, "axis {a} isn't strictly increasing or decreasing at point {i}"),
            Error::Span(a) => write!(f, "the steps or the extent of axis {a} are out of range"),
            Error::Spacing(a) => write!(f, "an end step of axis {a} is too large beside its neighbour for a not-a-knot spline"),
            Error::Unequal(a) => write!(f, "axis {a} isn't equally spaced"),
            Error::BadValue(i) => write!(f, "data value {i} isn't allowed"),
            Error::Outside(q, a) => write!(f, "query {q} is outside the grid in axis {a}"),
            Error::Overflow => write!(f, "overflow"),
            Error::TooLarge => write!(f, "too many numbers"),
            Error::Method => write!(f, "not available for this method or number of dimensions"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}
impl std::error::Error for Error {}

pub(crate) fn poll(cancel: Cancel) -> Result<(), Error> {
    if cancel() { Err(Error::Cancelled) } else { Ok(()) }
}

/// The product, if it is at most MAX_LEN.
pub(crate) fn size(dims: impl IntoIterator<Item = usize>) -> Result<usize, Error> {
    let mut p = 1usize;
    let mut zero = false;
    for n in dims {
        // (a zero must not hide sizes that overflow before it)
        if n == 0 { zero = true } else { p = p.checked_mul(n).filter(|&p| p <= MAX_LEN).ok_or(Error::TooLarge)? }
    }
    Ok(if zero { 0 } else { p })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Order {
    /// Row-major; the trailing values of a point are consecutive.
    C,
    /// Column-major; the trailing data sets follow each other.
    F,
}

/// What a NaN in the data does.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NanV {
    Error,
    /// It spoils the queries whose rule reads it.
    Propagate,
}

/// What a query outside the grid gives.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Outside {
    Error,
    Nan,
    Constant(f64),
    /// The coordinate is moved to the nearest end.
    Clamp,
    Extrapolate,
}

/// Scattered queries.
#[derive(Clone, Copy, Debug)]
pub enum Points<'a> {
    /// d coordinates for each query, one query after the other.
    Rows(&'a [f64]),
    /// One slice for each axis.
    Columns(&'a [&'a [f64]]),
}

impl Points<'_> {
    /// The number of queries.
    pub(crate) fn count(&self, d: usize) -> Result<usize, Error> {
        let n = match self {
            Points::Rows(v) => {
                if d == 0 || v.len() % d != 0 {
                    return Err(Error::Length);
                }
                v.len() / d
            }
            Points::Columns(c) => {
                let n = c.first().map_or(0, |c| c.len());
                if c.len() != d || c.iter().any(|v| v.len() != n) {
                    return Err(Error::Length);
                }
                n
            }
        };
        if n > MAX_LEN { Err(Error::TooLarge) } else { Ok(n) }
    }
    /// Coordinate a of queries from..to, added to `out`.
    pub(crate) fn coordinate(&self, a: usize, d: usize, from: usize, to: usize, out: &mut Vec<f64>) {
        match self {
            Points::Rows(v) => out.extend(v[from * d..to * d].iter().skip(a).step_by(d)),
            Points::Columns(c) => out.extend_from_slice(&c[a][from..to]),
        }
    }
}

/// A checked grid: axes increasing, data row-major with the trailing values last.
#[derive(Clone, Debug)]
pub struct Grid {
    pub(crate) x: Vec<Vec<f64>>,
    pub(crate) v: Vec<f64>,
    pub(crate) r: usize,
    pub(crate) order: Order,
    /// Axes that were decreasing.
    pub(crate) flip: Vec<bool>,
}

/// The axis, increasing, and whether it was reversed.
pub(crate) fn check_axis(x: &[f64], a: usize) -> Result<bool, Error> {
    if x.is_empty() {
        return Err(Error::TooFew(a));
    }
    if let Some(i) = x.iter().position(|v| !v.is_finite()) {
        return Err(Error::NotFinite(a, i));
    }
    let down = x.len() > 1 && x[1] < x[0];
    let bad = x.windows(2).position(|w| if down { w[1] >= w[0] } else { w[1] <= w[0] });
    if let Some(i) = bad {
        return Err(Error::Unsorted(a, i + 1));
    }
    if !(x[x.len() - 1] - x[0]).is_finite() {
        return Err(Error::Span(a));
    }
    Ok(down)
}

/// Copies `src` so that the last index of `dims` runs fastest; index a moves `step[a]` in src, from `start`.
pub(crate) fn permute(src: &[f64], dims: &[usize], step: &[isize], start: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let total: usize = dims.iter().product();
    let mut out = Vec::with_capacity(total);
    if total == 0 {
        return Ok(out);
    }
    // (axes with one point don't move)
    let ax: Vec<(usize, isize)> = dims.iter().zip(step).filter(|(&n, _)| n > 1).map(|(&n, &s)| (n, s)).collect();
    let Some((&(n, s), outer)) = ax.split_last() else {
        out.push(src[start]);
        return Ok(out);
    };
    let mut at = start as isize;
    let mut i = vec![0; outer.len()];
    let mut work = 0;
    loop {
        if s == 1 {
            out.extend_from_slice(&src[at as usize..][..n]);
        } else {
            out.extend((0..n as isize).map(|j| src[(at + j * s) as usize]));
        }
        work += n;
        if work >= CHUNK {
            work = 0;
            poll(cancel)?;
        }
        let mut a = outer.len();
        loop {
            if a == 0 {
                return Ok(out);
            }
            a -= 1;
            i[a] += 1;
            at += outer[a].1;
            if i[a] < outer[a].0 {
                break;
            }
            at -= outer[a].1 * outer[a].0 as isize;
            i[a] = 0;
        }
    }
}

/// Row-major [dims][r] to column-major [r][dims reversed].
pub(crate) fn to_columns(v: Vec<f64>, dims: &[usize], r: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
    if v.is_empty() || (r == 1 && dims.iter().filter(|&&n| n > 1).count() <= 1) {
        return Ok(v);
    }
    let mut step = vec![r as isize; dims.len()];
    for a in (1..dims.len()).rev() {
        step[a - 1] = step[a] * dims[a] as isize;
    }
    let (mut d, mut s) = (vec![r], vec![1]);
    d.extend(dims.iter().rev());
    s.extend(step.iter().rev());
    permute(&v, &d, &s, 0, cancel)
}

impl Grid {
    pub fn new(axes: &[&[f64]], values: &[f64], trailing: usize, order: Order, cancel: Cancel) -> Result<Grid, Error> {
        if values.len() > MAX_LEN {
            return Err(Error::TooLarge);
        }
        let g = Grid::frame(axes, trailing, order, MAX_LEN, cancel)?;
        if size(axes.iter().map(|x| x.len()).chain([trailing]))? != values.len() {
            return Err(Error::Length);
        }
        poll(cancel)?;
        let (step, start) = g.steps();
        let mut dims: Vec<usize> = axes.iter().map(|x| x.len()).collect();
        dims.push(trailing);
        let v = permute(values, &dims, &step, start, cancel)?;
        Ok(Grid { v, ..g })
    }

    /// The checked axes, without data; the data would be at most `most` numbers.
    pub(crate) fn frame(axes: &[&[f64]], trailing: usize, order: Order, most: usize, cancel: Cancel) -> Result<Grid, Error> {
        if axes.len() > MAX_AXES || axes.iter().any(|x| x.len() > MAX_LEN) {
            return Err(Error::TooLarge);
        }
        if axes.is_empty() || trailing == 0 {
            return Err(Error::Length);
        }
        poll(cancel)?;
        let mut flip = Vec::with_capacity(axes.len());
        for (a, x) in axes.iter().enumerate() {
            flip.push(check_axis(x, a)?);
            poll(cancel)?;
        }
        axes.iter().map(|x| x.len()).chain([trailing]).try_fold(1usize, |p, n| p.checked_mul(n).filter(|&p| p <= most)).ok_or(Error::TooLarge)?;
        let x = axes.iter().zip(&flip).map(|(x, &f)| if f { x.iter().rev().copied().collect() } else { x.to_vec() }).collect();
        poll(cancel)?;
        Ok(Grid { x, v: Vec::new(), r: trailing, order, flip })
    }

    /// The step in the caller's array for each index of the internal one (trailing last), and where index 0 is.
    pub(crate) fn steps(&self) -> (Vec<isize>, usize) {
        let d = self.x.len();
        let mut step = vec![1isize; d + 1];
        match self.order {
            Order::C => {
                step[d - 1] = self.r as isize;
                for a in (1..d).rev() {
                    step[a - 1] = step[a] * self.x[a].len() as isize;
                }
            }
            Order::F => {
                for a in 0..d {
                    step[a + 1] = step[a] * self.x[a].len() as isize;
                }
            }
        }
        let mut start = 0;
        for a in 0..d {
            if self.flip[a] {
                start += step[a] as usize * (self.x[a].len() - 1);
                step[a] = -step[a];
            }
        }
        (step, start)
    }

    /// The caller's index of the internal index i.
    pub(crate) fn callers(&self, i: usize) -> usize {
        let (step, start) = self.steps();
        let mut at = start as isize + (i % self.r) as isize * step[self.x.len()];
        let mut i = i / self.r;
        for a in (0..self.x.len()).rev() {
            let n = self.x[a].len();
            at += (i % n) as isize * step[a];
            i /= n;
        }
        at as usize
    }

    pub fn dims(&self) -> usize {
        self.x.len()
    }
    pub fn trailing(&self) -> usize {
        self.r
    }
    /// Axis a, increasing.
    pub fn axis(&self, a: usize) -> Option<&[f64]> {
        self.x.get(a).map(|x| &x[..])
    }
}

/// The rule of `itp.piecewise-cubic`; x monotonic, either way.
pub(crate) fn equally_spaced(x: &[f64]) -> bool {
    if x.len() < 3 || x[0] <= x[x.len() - 1] {
        return pwcubic::equally_spaced(x);
    }
    let up: Vec<f64> = x.iter().rev().copied().collect();
    pwcubic::equally_spaced(&up)
}
