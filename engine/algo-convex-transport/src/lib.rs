//! Optimal transport between finite measures.
//!
//! Exact plans with dual certificates ([`transport`], [`assignment`]), closed forms on the line and the circle
//! ([`wasserstein_1d`], [`circular_w1`]), entropic transport ([`sinkhorn`]), Gaussians ([`gaussian_w2`]),
//! barycentres, partial transport and Gromov-Wasserstein.  Definitions, proofs and limits: SPEC.md.
//!
//! `cost` and `value` are always a sum <P, C>; `distance` is always (cost / mass)^(1/p).

mod bary;
mod exact;
mod gauss;
mod grid;
mod gromov;
mod line;
mod num;
mod partial;
mod sinkhorn;

pub use bary::{barycenter_fixed, barycenter_free, FixedBarycenter, FreeBarycenter};
pub use exact::{
    assignment, certify, cost_matrix, transport, transport_int, transport_points, Assignment, Certificate, Entry,
    IntPlan, Plan, PointPlan,
};
pub use gauss::{gaussian_barycenter, gaussian_w2, GaussianBarycenter, GaussianDistance};
pub use gromov::{gromov_wasserstein, GromovPlan};
pub use line::{
    barycenter_1d, circular_w1, distance_by_shares, energy_distance, quantile_coupling, sliced, wasserstein1_cdf, wasserstein_1d,
    CircularDistance, Coupling, EnergyDistance, LineBarycenter, LineDistance, SlicedDistance,
};
pub use partial::{partial_transport, PartialPlan};
pub use sinkhorn::{
    sinkhorn, sinkhorn_divergence, sinkhorn_divergence_points, sinkhorn_points, sinkhorn_unbalanced, EntropicPlan,
    SinkhornDivergence, SinkhornOptions, UnbalancedPlan,
};

/// Most rows of an exact matrix problem: with a mass below 2^102 the perturbed masses, (2 n + 1) times as large, stay
/// below 2^127.
pub const MAX_ROWS: usize = (1 << 24) - 1;
/// Most lines on the shorter side of an exact matrix problem: a potential is a sum of at most twice as many costs, and the
/// integers leave 23 bits for a reduced cost.
pub const MAX_SHORT: usize = (1 << 21) - 1;
/// Most points of one measure on the line: they are numbered in 32 bits.
pub const MAX_LEN: usize = u32::MAX as usize;

/// What can go wrong; SPEC.md, section 1.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    /// A length does not fit the others.
    Shape,
    /// No points, or no measures.
    Empty,
    /// NaN or an infinity in the input.
    NotFinite,
    /// A negative weight.
    Negative,
    /// All weights are zero.
    ZeroMass,
    /// The total masses differ by more than 1e-9, relatively.
    Unbalanced,
    /// A parameter is out of its range.
    BadParameter(&'static str),
    /// Larger than the integers of this crate can hold.
    TooLarge,
    /// A covariance that is not symmetric positive semidefinite (for a barycentre: none is definite to working precision).
    NotPsd,
    /// A result leaves the range of f64.
    Overflow,
    /// The caller's hook asked to stop.
    Cancelled,
    /// A [`Cancel::lean`] call met one of the rare cases that take more memory.
    Room,
}

use grid::{ldexp, log2_floor};
use std::cmp::Ordering;

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Shape => f.write_str("lengths do not match"),
            Error::Empty => f.write_str("empty input"),
            Error::NotFinite => f.write_str("input is not finite"),
            Error::Negative => f.write_str("negative weight"),
            Error::ZeroMass => f.write_str("total mass is zero"),
            Error::Unbalanced => f.write_str("total masses differ"),
            Error::BadParameter(p) => write!(f, "parameter {p} is out of range"),
            Error::TooLarge => f.write_str("problem is too large"),
            Error::NotPsd => f.write_str("covariance is not symmetric positive (semi)definite to working precision"),
            Error::Overflow => f.write_str("result leaves the floating-point range"),
            Error::Cancelled => f.write_str("cancelled"),
            Error::Room => f.write_str("this problem needs copies of its costs or wider integers"),
        }
    }
}

impl std::error::Error for Error {}

/// A hook that long loops ask; `true` stops them with [`Error::Cancelled`].
#[derive(Clone, Copy, Default)]
pub struct Cancel<'a> {
    hook: Option<&'a dyn Fn() -> bool>,
    lean: bool,
}

impl<'a> Cancel<'a> {
    /// Never stop.
    pub fn never() -> Self {
        Cancel { hook: None, lean: false }
    }
    /// Stop when `hook` answers true.
    pub fn new(hook: &'a dyn Fn() -> bool) -> Self {
        Cancel { hook: Some(hook), lean: false }
    }
    /// The same, and [`Error::Room`] instead of the rare cases in which the exact solver copies the costs or widens its
    /// integers.  Without them its memory is in proportion to n + m (SPEC.md, section 1, "Memory").
    pub fn lean(self) -> Self {
        Cancel { lean: true, ..self }
    }
    /// Asked before each of those cases.
    pub(crate) fn room(&self) -> Result<(), Error> {
        if self.lean {
            Err(Error::Room)
        } else {
            Ok(())
        }
    }
    pub(crate) fn check(&self) -> Result<(), Error> {
        match self.hook {
            Some(h) if h() => Err(Error::Cancelled),
            _ => Ok(()),
        }
    }
    /// Ask before row i of a loop over rows of m cells: about once in 2^14 cells.
    #[inline]
    pub(crate) fn row(&self, i: usize, m: usize) -> Result<(), Error> {
        if i % ((1 << 14) / m.max(1)).max(1) == 0 {
            self.check()?;
        }
        Ok(())
    }
}

/// Neumaier's compensated sum.
#[derive(Clone, Copy, Default)]
pub(crate) struct Sum {
    s: f64,
    c: f64,
}

impl Sum {
    pub fn add(&mut self, x: f64) {
        let t = self.s + x;
        self.c += if self.s.abs() >= x.abs() { (self.s - t) + x } else { (x - t) + self.s };
        self.s = t;
    }
    pub fn get(&self) -> f64 {
        // (an overflow leaves c = NaN: hand out the sum itself)
        if self.c.is_finite() {
            self.s + self.c
        } else {
            self.s
        }
    }
}

pub(crate) fn sum(it: impl IntoIterator<Item = f64>) -> f64 {
    let mut s = Sum::default();
    for x in it {
        s.add(x);
    }
    s.get()
}

/// `x` if it is finite, else [`Error::Overflow`].
pub(crate) fn fin(x: f64) -> Result<f64, Error> {
    if x.is_finite() {
        Ok(x)
    } else {
        Err(Error::Overflow)
    }
}

pub(crate) fn all_finite(x: &[f64]) -> Result<(), Error> {
    if x.iter().all(|v| v.is_finite()) {
        Ok(())
    } else {
        Err(Error::NotFinite)
    }
}

/// n*m
pub(crate) fn cells(n: usize, m: usize) -> Result<usize, Error> {
    if n == 0 || m == 0 {
        return Err(Error::Empty);
    }
    n.checked_mul(m).ok_or(Error::TooLarge)
}

/// n*m, if the integers of the exact solver hold a problem of this shape.
pub(crate) fn exact_cells(n: usize, m: usize) -> Result<usize, Error> {
    // (its nodes are numbered in 32 bits, the last number means none)
    if n > MAX_ROWS || n.min(m) > MAX_SHORT || n.checked_add(m).map_or(true, |s| s >= u32::MAX as usize) {
        return Err(Error::TooLarge);
    }
    cells(n, m)
}

/// `v` in the order of `cmp`, equal ones as they were; asks the hook between pieces.
pub(crate) fn sorted<T: Copy>(mut v: Vec<T>, cmp: impl Fn(&T, &T) -> Ordering, cancel: Cancel) -> Result<Vec<T>, Error> {
    const RUN: usize = 1 << 15;
    for run in v.chunks_mut(RUN) {
        cancel.check()?;
        run.sort_by(&cmp);
    }
    let (mut size, mut to) = (RUN, Vec::new());
    while size < v.len() {
        to.clear();
        to.reserve_exact(v.len());
        for pair in v.chunks(2 * size) {
            let (a, b) = pair.split_at(size.min(pair.len()));
            let (mut i, mut j) = (0, 0);
            while i < a.len() && j < b.len() {
                if (i + j) % RUN == 0 {
                    cancel.check()?;
                }
                // (never both, and no branch on the numbers)
                let second = cmp(&b[j], &a[i]) == Ordering::Less;
                to.push(if second { b[j] } else { a[i] });
                i += usize::from(!second);
                j += usize::from(second);
            }
            to.extend_from_slice(&a[i..]);
            to.extend_from_slice(&b[j..]);
        }
        std::mem::swap(&mut v, &mut to);
        size = size.saturating_mul(2);
    }
    Ok(v)
}

/// The product of numbers >= 0, with the powers of 2 kept apart: over- or underflow only if the result does.
pub(crate) fn product(f: &[f64]) -> f64 {
    if f.contains(&0.0) || f.contains(&f64::INFINITY) {
        return if f.contains(&0.0) { 0.0 } else { f64::INFINITY };
    }
    let (mut m, mut e) = (1.0, 0);
    for &x in f {
        let k = log2_floor(x);
        m *= ldexp(x, -k);
        e += k;
    }
    ldexp(m, e)
}

/// The number of points in a row-major slice of dimension d.
pub(crate) fn points(x: &[f64], d: usize) -> Result<usize, Error> {
    if x.is_empty() {
        return Err(Error::Empty);
    }
    if d == 0 || x.len() % d != 0 {
        return Err(Error::Shape);
    }
    all_finite(x)?;
    Ok(x.len() / d)
}

/// lambda >= 0, not all zero, scaled to sum 1.
pub(crate) fn mix(lambda: &[f64], n: usize) -> Result<Vec<f64>, Error> {
    if n == 0 {
        return Err(Error::Empty);
    }
    if lambda.len() != n {
        return Err(Error::Shape);
    }
    all_finite(lambda)?;
    if lambda.iter().any(|&l| l < 0.0) {
        return Err(Error::Negative);
    }
    let top = lambda.iter().fold(0.0, |t: f64, &l| t.max(l));
    if top == 0.0 {
        return Err(Error::ZeroMass);
    }
    let w: Vec<f64> = lambda.iter().map(|&l| l / top).collect();
    let s = sum(w.iter().copied());
    Ok(w.iter().map(|&l| l / s).collect())
}

/// p finite and >= 1.
pub(crate) fn exponent(p: f64) -> Result<(), Error> {
    if p.is_finite() && p >= 1.0 {
        Ok(())
    } else {
        Err(Error::BadParameter("p"))
    }
}

/// t^p for t >= 0.
pub(crate) fn power(t: f64, p: f64) -> f64 {
    if p == 1.0 {
        t
    } else if p == 2.0 {
        t * t
    } else {
        t.powf(p)
    }
}

/// t^(1/p) for t >= 0.
pub(crate) fn root(t: f64, p: f64) -> f64 {
    if p == 1.0 {
        t
    } else if p == 2.0 {
        t.sqrt()
    } else {
        t.powf(1.0 / p)
    }
}

/// w z t^p for w, z, t >= 0, right wherever the result is in the range of f64, also if t^p is not.
pub(crate) fn times_power(w: f64, z: f64, t: f64, p: f64) -> f64 {
    if p == 1.0 {
        product(&[w, z, t])
    } else if p == 2.0 {
        product(&[w, z, t, t])
    } else {
        // (if the result is in the range, t^p is between 1e-640 and 1e640)
        let q = t.powf(p / 4.0);
        product(&[w, z, q, q, q, q])
    }
}

/// |x - y|^p in the Euclidean norm.
pub(crate) fn dist_pow(x: &[f64], y: &[f64], p: f64) -> f64 {
    if let ([a], [b]) = (x, y) {
        return power((a - b).abs(), p);
    }
    let s: f64 = x.iter().zip(y).map(|(a, b)| (a - b) * (a - b)).sum();
    if (1e-280..1e300).contains(&s) {
        return if p == 2.0 { s } else { power(s.sqrt(), p) };
    }
    let top = x.iter().zip(y).fold(0.0, |t: f64, (a, b)| t.max((a - b).abs()));
    if top == 0.0 || !top.is_finite() {
        return top;
    }
    let s: f64 = x.iter().zip(y).map(|(a, b)| ((a - b) / top) * ((a - b) / top)).sum();
    power(top * s.sqrt(), p)
}
