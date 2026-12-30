//! B-spline basis kernel. Definitions, error cases and proofs: SPEC.md.
//!
//! `Knots::fill` is adapted from `_deBoor_D` of SciPy 1.18.0 (BSD 3-clause, LICENSE-SCIPY.txt). tests/data/scipy.txt holds it to
//! SciPy's bits, so the order of its operations matters.

mod gauss_table;
mod solve;

use gauss_table::GAUSS;
pub use solve::{Band, BandChol, BandLu, SymBand};
use std::fmt;

/// Largest k-m for which `gram` has a quadrature rule.
pub const MAX_GRAM: usize = 20;
/// 2^900 and 2^-900: a value step whose knot difference is outside these bounds divides first.
const WIDE: f64 = f64::from_bits((1023 + 900) << 52);
const NARROW: f64 = f64::from_bits((1023 - 900) << 52);
/// Units of work (SPEC.md, "Cancelling") between two questions to the cancel callback.
const POLL: usize = 1 << 16;

/// Called now and then; `true` stops the computation with `Error::Cancelled`.
pub type Cancel<'a> = &'a mut dyn FnMut() -> bool;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    Degree,
    TooLarge,
    KnotCount,
    KnotNotFinite(usize),
    KnotDecreasing(usize),
    KnotSpan,
    PointNaN(usize),
    PointOutside(usize),
    Unsorted(usize),
    Order(usize),
    Length,
    NotFinite(usize),
    Overflow(usize),
    SchoenbergWhitney(usize),
    Singular(usize),
    NotPositiveDefinite(usize),
    Cancelled,
}

impl Error {
    /// The name of the error and its index (0 when it has none).
    pub fn parts(self) -> (&'static str, usize) {
        match self {
            Error::Degree => ("Degree", 0),
            Error::TooLarge => ("TooLarge", 0),
            Error::KnotCount => ("KnotCount", 0),
            Error::KnotNotFinite(i) => ("KnotNotFinite", i),
            Error::KnotDecreasing(i) => ("KnotDecreasing", i),
            Error::KnotSpan => ("KnotSpan", 0),
            Error::PointNaN(i) => ("PointNaN", i),
            Error::PointOutside(i) => ("PointOutside", i),
            Error::Unsorted(i) => ("Unsorted", i),
            Error::Order(i) => ("Order", i),
            Error::Length => ("Length", 0),
            Error::NotFinite(i) => ("NotFinite", i),
            Error::Overflow(i) => ("Overflow", i),
            Error::SchoenbergWhitney(i) => ("SchoenbergWhitney", i),
            Error::Singular(i) => ("Singular", i),
            Error::NotPositiveDefinite(i) => ("NotPositiveDefinite", i),
            Error::Cancelled => ("Cancelled", 0),
        }
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let (name, i) = self.parts();
        write!(f, "{name}({i})")
    }
}

impl std::error::Error for Error {}

pub(crate) struct Ticker<'a> {
    cancel: Cancel<'a>,
    spent: usize,
}

impl<'a> Ticker<'a> {
    pub(crate) fn new(cancel: Cancel<'a>) -> Result<Self, Error> {
        if cancel() {
            return Err(Error::Cancelled);
        }
        Ok(Ticker { cancel, spent: 0 })
    }

    pub(crate) fn tick(&mut self, units: usize) -> Result<(), Error> {
        self.spent = self.spent.saturating_add(units);
        if self.spent >= POLL {
            self.spent = 0;
            if (self.cancel)() {
                return Err(Error::Cancelled);
            }
        }
        Ok(())
    }
}

/// a*b, if it is a number of doubles that an address space can hold; whether there is memory for them, `zeros` finds out.
pub(crate) fn cells(a: usize, b: usize) -> Result<usize, Error> {
    match a.checked_mul(b) {
        Some(c) if c <= isize::MAX as usize / 8 => Ok(c),
        _ => Err(Error::TooLarge),
    }
}

pub(crate) fn zeros(len: usize) -> Result<Vec<f64>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(len).map_err(|_| Error::TooLarge)?;
    v.resize(len, 0.0);
    Ok(v)
}

/// What `design` does with a point outside [t_k, t_n].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outside {
    Error,
    Extrapolate,
    Nan,
    Zero,
}

/// A validated knot sequence with its degree.
#[derive(Clone, Debug)]
pub struct Knots {
    t: Vec<f64>,
    k: usize,
    /// First and last non-degenerate interval of the base interval.
    lo: usize,
    hi: usize,
}

/// Rows of k+1 numbers; row i belongs to the functions offset[i] .. offset[i]+k.
#[derive(Clone, Debug, PartialEq)]
pub struct Design {
    pub offset: Vec<usize>,
    pub data: Vec<f64>,
    /// k+1
    pub width: usize,
    /// Number of basis functions, n.
    pub ncols: usize,
}

impl Knots {
    pub fn new(t: &[f64], k: usize) -> Result<Knots, Error> {
        if t.len() / 2 <= k {
            return Err(Error::KnotCount);
        }
        for (i, &v) in t.iter().enumerate() {
            if !v.is_finite() {
                return Err(Error::KnotNotFinite(i));
            }
            if i > 0 && v < t[i - 1] {
                return Err(Error::KnotDecreasing(i));
            }
        }
        let n = t.len() - k - 1;
        if t[k] == t[n] {
            return Err(Error::KnotSpan);
        }
        let mut own = Vec::new();
        own.try_reserve_exact(t.len()).map_err(|_| Error::TooLarge)?;
        own.extend_from_slice(t);
        let lo = own.partition_point(|&v| v <= own[k]) - 1;
        let hi = own.partition_point(|&v| v < own[n]) - 1;
        Ok(Knots { t: own, k, lo, hi })
    }

    pub fn knots(&self) -> &[f64] {
        &self.t
    }

    pub fn degree(&self) -> usize {
        self.k
    }

    /// Number of basis functions.
    pub fn count(&self) -> usize {
        self.t.len() - self.k - 1
    }

    /// The non-degenerate interval that serves x.
    pub fn find(&self, x: f64, extrapolate: bool) -> Result<usize, Error> {
        if x.is_nan() {
            return Err(Error::PointNaN(0));
        }
        if !extrapolate && (x < self.t[self.k] || x > self.t[self.count()]) {
            return Err(Error::PointOutside(0));
        }
        let below = self.t.partition_point(|&v| v <= x);
        Ok(below.saturating_sub(1).clamp(self.lo, self.hi))
    }

    /// `find`, trying the interval `near` and the one after it first; `near` must be in lo..=hi.
    fn find_near(&self, x: f64, extrapolate: bool, near: usize) -> Result<usize, Error> {
        let t = &self.t;
        if t[near] <= x {
            if x < t[near + 1] {
                return Ok(near);
            }
            if near < self.hi && x < t[near + 2] {
                return Ok(near + 1);
            }
        }
        self.find(x, extrapolate)
    }

    /// D^m of the k+1 functions of interval `ell` at x into h[0..=k]; `hh` is scratch of the same length.
    fn fill(&self, x: f64, ell: usize, m: usize, h: &mut [f64], hh: &mut [f64], ticker: &mut Ticker) -> Result<(), Error> {
        let k = self.k;
        if m > k {
            h[..=k].fill(0.0);
            return ticker.tick(k + 1);
        }
        h[0] = 1.0;
        ticker.tick(1)?;
        for j in 1..=k {
            // (so (k+1)^2 for a row)
            ticker.tick(2 * j + 1)?;
            hh[..j].copy_from_slice(&h[..j]);
            h[0] = 0.0;
            let tb = &self.t[ell + 1..=ell + j];
            let ta = &self.t[ell + 1 - j..=ell];
            if j <= k - m {
                for i in 0..j {
                    let (xb, xa) = (tb[i], ta[i]);
                    let d = xb - xa;
                    let w = hh[i] / d;
                    if (NARROW..=WIDE).contains(&d) && w.is_finite() {
                        h[i] += w * (xb - x);
                        h[i + 1] = w * (x - xa);
                    } else {
                        let c = if d > WIDE { 0.5 } else { 1.0 };
                        let d = xb * c - xa * c;
                        h[i] += hh[i] * ((xb * c - x * c) / d);
                        h[i + 1] = hh[i] * ((x * c - xa * c) / d);
                    }
                }
            } else {
                for i in 0..j {
                    let w = difference(j, hh[i], tb[i], ta[i]);
                    h[i] -= w;
                    h[i + 1] = w;
                }
            }
        }
        Ok(())
    }

    /// The offset ell-k and the k+1 values D^m B_{ell-k}(x), ..., D^m B_ell(x).
    pub fn basis(&self, x: f64, m: usize, extrapolate: bool) -> Result<(usize, Vec<f64>), Error> {
        let ell = self.find(x, extrapolate)?;
        let mut h = vec![0.0; self.k + 1];
        let mut hh = vec![0.0; self.k + 1];
        self.fill(x, ell, m, &mut h, &mut hh, &mut Ticker::new(&mut || false)?)?;
        if !h.iter().all(|v| v.is_finite()) {
            return Err(Error::Overflow(0));
        }
        Ok((ell - self.k, h))
    }

    /// The offset and the derivatives of orders 0..=m, one row of k+1 numbers per order.
    pub fn basis_all(&self, x: f64, m: usize, extrapolate: bool) -> Result<(usize, Vec<f64>), Error> {
        let w = self.k + 1;
        let len = m.checked_add(1).ok_or(Error::TooLarge).and_then(|r| cells(r, w))?;
        let ell = self.find(x, extrapolate)?;
        let mut out = zeros(len)?;
        let mut hh = vec![0.0; w];
        for (order, row) in out.chunks_exact_mut(w).enumerate().take(w) {
            self.fill(x, ell, order, row, &mut hh, &mut Ticker::new(&mut || false)?)?;
        }
        if !out.iter().all(|v| v.is_finite()) {
            return Err(Error::Overflow(0));
        }
        Ok((ell - self.k, out))
    }

    /// D^m of the basis at many points.
    pub fn design(&self, xs: &[f64], m: usize, outside: Outside, cancel: Cancel) -> Result<Design, Error> {
        let w = self.k + 1;
        let len = cells(xs.len(), w)?;
        let mut ticker = Ticker::new(cancel)?;
        let mut data = zeros(len)?;
        let mut offset = Vec::new();
        offset.try_reserve_exact(xs.len()).map_err(|_| Error::TooLarge)?;
        let mut hh = vec![0.0; w];
        let mut near = self.lo;
        for (i, (&x, row)) in xs.iter().zip(data.chunks_exact_mut(w)).enumerate() {
            ticker.tick(1)?;
            match self.find_near(x, outside == Outside::Extrapolate, near) {
                Ok(ell) => {
                    near = ell;
                    self.fill(x, ell, m, row, &mut hh, &mut ticker)?;
                    if !row.iter().all(|v| v.is_finite()) {
                        return Err(Error::Overflow(i));
                    }
                    offset.push(ell - self.k);
                }
                Err(e) => {
                    if outside == Outside::Error {
                        return Err(at(e, i));
                    }
                    if x.is_nan() || outside == Outside::Nan {
                        row.fill(f64::NAN);
                    }
                    offset.push(0);
                }
            }
        }
        Ok(Design { offset, data, width: w, ncols: self.count() })
    }

    /// The interpolation matrix: derivatives of orders `left` at xs[0], values at xs, derivatives of orders `right` at the last site.
    pub fn collocation(&self, xs: &[f64], left: &[usize], right: &[usize], cancel: Cancel) -> Result<Band, Error> {
        let (k, n) = (self.k, self.count());
        let ld = 3 * k + 1;
        let len = cells(n, ld)?;
        let rows = xs.len().saturating_add(left.len()).saturating_add(right.len());
        if xs.is_empty() || rows != n {
            return Err(Error::Length);
        }
        for (list, base) in [(left, 0), (right, left.len())] {
            let mut seen = vec![false; k + 1];
            for (i, &m) in list.iter().enumerate() {
                if m > k || seen[m] {
                    return Err(Error::Order(base + i));
                }
                seen[m] = true;
            }
        }
        let mut ticker = Ticker::new(cancel)?;
        let mut ab = zeros(len)?;
        let mut h = vec![0.0; k + 1];
        let mut hh = vec![0.0; k + 1];
        let mut ells = Vec::new();
        ells.try_reserve_exact(xs.len()).map_err(|_| Error::TooLarge)?;
        let mut near = self.lo;
        for (i, &x) in xs.iter().enumerate() {
            ticker.tick(1)?;
            near = self.find_near(x, false, near).map_err(|e| at(e, i))?;
            ells.push(near);
            if i > 0 && x <= xs[i - 1] {
                return Err(Error::Unsorted(i));
            }
        }
        let plain = left.is_empty() && right.is_empty();
        for r in 0..n {
            let (i, m) = if r < left.len() {
                (0, left[r])
            } else if r - left.len() < xs.len() {
                (r - left.len(), 0)
            } else {
                (xs.len() - 1, right[r - left.len() - xs.len()])
            };
            let (x, ell) = (xs[i], ells[i]);
            if ell < r || ell > r + k || (plain && self.vanishes(r, x)) {
                return Err(Error::SchoenbergWhitney(r));
            }
            self.fill(x, ell, m, &mut h, &mut hh, &mut ticker)?;
            if !h.iter().all(|v| v.is_finite()) {
                return Err(Error::Overflow(i));
            }
            for (a, &v) in h.iter().enumerate() {
                let c = ell - k + a;
                ab[(2 * k + r - c) + c * ld] = v;
            }
        }
        Ok(Band::raw(n, k, k, ab))
    }

    /// Is the diagonal entry B_i(x) of a matrix without derivative rows exactly zero, when i is one of the k+1 functions of x's interval? Decided from the knots alone.
    fn vanishes(&self, i: usize, x: f64) -> bool {
        // From the right, B_i(t_i) is non-zero only if t_i is a knot of multiplicity k+1 from i on. At x = t_n only the last row,
        // i = n-1 = ell, comes here, and B_{n-1} is positive there: t_{n-1} < t_n, and x < t_{n+k} or t_n = ... = t_{n+k}.
        x == self.t[i] && self.t[i + self.k] > x
    }

    /// The integrals of D^m B_i D^m B_j over [t_k, t_n].
    pub fn gram(&self, m: usize, cancel: Cancel) -> Result<SymBand, Error> {
        let (k, n, t) = (self.k, self.count(), &self.t);
        let w = k + 1;
        if m <= k && k - m > MAX_GRAM {
            return Err(Error::Degree);
        }
        let len = cells(n, w)?;
        let mut ticker = Ticker::new(cancel)?;
        let mut ab = zeros(len)?;
        if m > k {
            return Ok(SymBand::raw(n, k, ab));
        }
        if !(t[t.len() - 1] - t[0]).is_finite() {
            return Err(Error::Overflow(0));
        }
        let q = k - m + 1;
        let rule = &GAUSS[q * (q - 1) / 2..q * (q + 1) / 2];
        let (mut h, mut hh) = (vec![0.0; w], vec![0.0; w]);
        for ell in self.lo..=self.hi {
            let (a, b) = (t[ell], t[ell + 1]);
            if a == b {
                ticker.tick(1)?;
                continue;
            }
            let span = b - a;
            for g in 0..q {
                let below = span * rule[g].0;
                let above = span * rule[q - 1 - g].0;
                h[0] = 1.0;
                ticker.tick(1)?;
                for j in 1..=k {
                    ticker.tick(2 * j + 1)?;
                    hh[..j].copy_from_slice(&h[..j]);
                    h[0] = 0.0;
                    for i in 0..j {
                        let (xb, xa) = (t[ell + 1 + i], t[ell + 1 + i - j]);
                        if j <= k - m {
                            let d = xb - xa;
                            h[i] += hh[i] * (((xb - b) + above) / d);
                            h[i + 1] = hh[i] * (((a - xa) + below) / d);
                        } else {
                            let v = difference(j, hh[i], xb, xa);
                            h[i] -= v;
                            h[i + 1] = v;
                        }
                    }
                }
                let c = span * rule[g].1;
                for s in 0..w {
                    ticker.tick(2 * (w - s) - 1)?;
                    let v = c * h[s];
                    let col = (ell - k + s) * w;
                    for r in s..w {
                        ab[col + r - s] += v * h[r];
                    }
                }
            }
        }
        finite(&ab, &mut ticker)?;
        Ok(SymBand::raw(n, k, ab))
    }
}

/// j*hh/(xb-xa); halves the knots if their difference is not finite.
fn difference(j: usize, hh: f64, xb: f64, xa: f64) -> f64 {
    let d = xb - xa;
    if d.is_finite() {
        j as f64 * hh / d
    } else {
        j as f64 * hh / (xb * 0.5 - xa * 0.5) * 0.5
    }
}

fn at(e: Error, i: usize) -> Error {
    match e {
        Error::PointNaN(_) => Error::PointNaN(i),
        Error::PointOutside(_) => Error::PointOutside(i),
        e => e,
    }
}

/// Entries of a plain pass over an array between two questions to the cancel callback.
const PASS: usize = 1 << 22;

/// The first entry that isn't finite; a short array is passed without a question.
pub(crate) fn not_finite(v: &[f64], ticker: &mut Ticker) -> Result<Option<usize>, Error> {
    for (i, part) in v.chunks(PASS).enumerate() {
        if i > 0 {
            ticker.tick(POLL)?;
        }
        if let Some(j) = part.iter().position(|v| !v.is_finite()) {
            return Ok(Some(i * PASS + j));
        }
    }
    Ok(None)
}

pub(crate) fn finite(v: &[f64], ticker: &mut Ticker) -> Result<(), Error> {
    not_finite(v, ticker)?.map_or(Ok(()), |i| Err(Error::Overflow(i)))
}

impl Design {
    /// The normal matrix with entries sum_i w_i^2 A(i,r) A(i,s); all w_i = 1 if `weights` is None.
    pub fn normal(&self, weights: Option<&[f64]>, cancel: Cancel) -> Result<SymBand, Error> {
        let (w, n) = (self.width, self.ncols);
        let rows = self.offset.len();
        if w == 0 || n < w || self.data.len() != cells(rows, w)? || self.offset.iter().any(|&o| o > n - w) {
            return Err(Error::Length);
        }
        if let Some(v) = weights {
            if v.len() != rows {
                return Err(Error::Length);
            }
            if let Some(i) = v.iter().position(|v| !v.is_finite()) {
                return Err(Error::NotFinite(i));
            }
        }
        let len = cells(n, w)?;
        let mut ticker = Ticker::new(cancel)?;
        let mut ab = zeros(len)?;
        for (i, row) in self.data.chunks_exact(w).enumerate() {
            let wt = weights.map_or(1.0, |v| v[i]);
            let ww = wt * wt;
            for r in 0..w {
                ticker.tick(2 * r + 1)?;
                for s in 0..=r {
                    ab[(self.offset[i] + s) * w + r - s] += row[r] * row[s] * ww;
                }
            }
        }
        finite(&ab, &mut ticker)?;
        Ok(SymBand::raw(n, w - 1, ab))
    }
}
