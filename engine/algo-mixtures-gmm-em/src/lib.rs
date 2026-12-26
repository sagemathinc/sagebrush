//! Gaussian mixture models fitted by EM, with full, tied, diagonal or spherical covariances. See SPEC.md.

mod estep;
mod fit;
mod linalg;
mod mstep;

pub use fit::{fit, Fit, Init, Options};

use linalg::Tick;

/// Largest admitted |x| and |mean|.
pub const MAX_ABS: f64 = 1e140;
/// Variances and Cholesky pivots below this count as 0.
pub const MIN_VARIANCE: f64 = 1e-280;
/// scikit-learn's addition to every component's mass: 10 machine epsilons.
pub const MASS_FLOOR: f64 = 10.0 * f64::EPSILON;

/// Long loops are cut into parts of this many numbers.
pub(crate) const PART: usize = 1 << 12;

/// Returns true to stop the computation.
pub type Cancel<'a> = &'a mut dyn FnMut() -> bool;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Full,
    Tied,
    Diag,
    Spherical,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Error {
    /// A slice does not have the length that the sizes ask for, or a size is 0, or K > n.
    Shape(&'static str),
    NotFinite { what: &'static str, index: usize },
    OutOfRange { what: &'static str, index: usize },
    Negative { what: &'static str, index: usize },
    /// Row `row` of the responsibilities, or the weights, do not sum to 1; or the sample weights sum to 0.
    Sum { what: &'static str, row: usize, sum: f64 },
    Asymmetric { component: Option<usize>, row: usize, col: usize },
    /// The covariance (or a given precision) is not numerically positive definite. `component` is `None` for the tied matrix.
    Singular { component: Option<usize>, pivot: usize },
    /// A component without mass, only with `mass_floor = 0`.
    Empty { component: usize },
    /// The density of this point underflows in every component even as a logarithm.
    FarPoint { row: usize },
    Option(&'static str),
    TooLarge(&'static str),
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let of = |c: &Option<usize>| c.map_or("the tied matrix".to_string(), |k| format!("component {k}"));
        match self {
            Error::Shape(s) => write!(f, "wrong size: {s}"),
            Error::NotFinite { what, index } => write!(f, "{what}[{index}] is not finite"),
            Error::OutOfRange { what, index } => write!(f, "{what}[{index}] is out of range"),
            Error::Negative { what, index } => write!(f, "{what}[{index}] is negative"),
            Error::Sum { what, row, sum } => write!(f, "{what}, row {row}: the sum is {sum}"),
            Error::Asymmetric { component, row, col } => write!(f, "{}: entries ({row}, {col}) and ({col}, {row}) differ", of(component)),
            Error::Singular { component, pivot } => {
                write!(f, "{}: covariance not positive definite at coordinate {pivot}; use fewer components, a larger reg, or scaled data", of(component))
            }
            Error::Empty { component } => write!(f, "component {component} has no mass"),
            Error::FarPoint { row } => write!(f, "point {row} is too far from every component"),
            Error::Option(s) => write!(f, "bad option: {s}"),
            Error::TooLarge(s) => write!(f, "too large: {s}"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}

impl std::error::Error for Error {}

/// Points, row major, `n * d` numbers.
#[derive(Clone, Copy, Debug)]
pub struct Data<'a> {
    pub(crate) x: &'a [f64],
    pub(crate) n: usize,
    pub(crate) d: usize,
}

impl<'a> Data<'a> {
    pub fn new(x: &'a [f64], n: usize, d: usize) -> Result<Self, Error> {
        if n == 0 || d == 0 {
            return Err(Error::Shape("n and d must be positive"));
        }
        if n.checked_mul(d) != Some(x.len()) {
            return Err(Error::Shape("x must have n * d entries"));
        }
        check_values("x", x, MAX_ABS, &mut Tick::new(&mut || false))?;
        Ok(Data { x, n, d })
    }
}

/// A mixture. The fields are read-only so that covariances and precision factors stay consistent.
#[derive(Clone, Debug, PartialEq)]
pub struct Model {
    pub(crate) kind: Kind,
    pub(crate) k: usize,
    pub(crate) d: usize,
    pub(crate) weights: Vec<f64>,
    pub(crate) means: Vec<f64>,
    pub(crate) cov: Vec<f64>,
    pub(crate) chol: Vec<f64>,
}

impl Model {
    /// A model from its weights, means and precisions (inverse covariances), in the shapes of SPEC.md.
    pub fn new(kind: Kind, k: usize, d: usize, weights: &[f64], means: &[f64], precisions: &[f64], cancel: Cancel) -> Result<Model, Error> {
        admit(kind, 1, k, d)?;
        let tick = &mut Tick::new(cancel);
        check_weights(weights, k, tick)?;
        check_means(means, k, d, tick)?;
        let (cov, chol) = linalg::from_precisions(kind, k, d, precisions, tick)?;
        Ok(Model { kind, k, d, weights: linalg::copied(weights, tick)?, means: linalg::copied(means, tick)?, cov, chol })
    }
    /// A model for `score_samples` and `posterior` from the factors that a fit returned (`precision_factors`), so that it gives the
    /// same digits as the fit. The weights need not sum to 1. `covariances` is empty.
    pub fn from_factors(kind: Kind, k: usize, d: usize, weights: &[f64], means: &[f64], factors: &[f64], cancel: Cancel) -> Result<Model, Error> {
        admit(kind, 1, k, d)?;
        let tick = &mut Tick::new(cancel);
        if weights.len() != k {
            return Err(Error::Shape("weights must have K entries"));
        }
        check_nonnegative("weights", weights, MAX_ABS, tick)?;
        check_means(means, k, d, tick)?;
        linalg::check_factors(kind, k, d, factors, tick)?;
        Ok(Model { kind, k, d, weights: linalg::copied(weights, tick)?, means: linalg::copied(means, tick)?, cov: Vec::new(), chol: linalg::copied(factors, tick)? })
    }
    pub fn kind(&self) -> Kind {
        self.kind
    }
    pub fn components(&self) -> usize {
        self.k
    }
    pub fn dim(&self) -> usize {
        self.d
    }
    pub fn weights(&self) -> &[f64] {
        &self.weights
    }
    /// K x d.
    pub fn means(&self) -> &[f64] {
        &self.means
    }
    pub fn covariances(&self) -> &[f64] {
        &self.cov
    }
    /// The upper triangular factors P with P P^T = S^-1 (1/sqrt of the variances for the diagonal kinds).
    pub fn precision_factors(&self) -> &[f64] {
        &self.chol
    }
    /// The number of free parameters.
    pub fn n_parameters(&self) -> u64 {
        let (k, d) = (self.k as u64, self.d as u64);
        let c = match self.kind {
            Kind::Full => k * (d * (d + 1) / 2),
            Kind::Tied => d * (d + 1) / 2,
            Kind::Diag => k * d,
            Kind::Spherical => k,
        };
        c + k * d + k - 1
    }
    /// Akaike's criterion for a total log-likelihood.
    pub fn aic(&self, total: f64) -> f64 {
        -2.0 * total + 2.0 * self.n_parameters() as f64
    }
    /// The Bayesian criterion for a total log-likelihood of n points (or total sample weight n).
    pub fn bic(&self, total: f64, n: f64) -> f64 {
        -2.0 * total + self.n_parameters() as f64 * n.ln()
    }
    /// ln p(x) for every point.
    pub fn score_samples(&self, data: &Data, cancel: Cancel) -> Result<Vec<f64>, Error> {
        self.admit(data)?;
        let mut out = vec![0.0; data.n];
        estep::run(self, data, None, None, &mut out, None, &mut Tick::new(cancel))?;
        Ok(out)
    }
    /// Posterior probabilities of the components, ln p(x) and the label of every point.
    pub fn posterior(&self, data: &Data, cancel: Cancel) -> Result<Posterior, Error> {
        self.admit(data)?;
        let mut p = Posterior { resp: vec![0.0; data.n * self.k], log_prob: vec![0.0; data.n], labels: vec![0; data.n] };
        estep::run(self, data, None, Some(&mut p.resp), &mut p.log_prob, Some(&mut p.labels), &mut Tick::new(cancel))?;
        Ok(p)
    }
    fn admit(&self, data: &Data) -> Result<(), Error> {
        if data.d != self.d {
            return Err(Error::Shape("the points have another dimension than the model"));
        }
        admit(self.kind, data.n, self.k, self.d)
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Posterior {
    /// n x K.
    pub resp: Vec<f64>,
    pub log_prob: Vec<f64>,
    pub labels: Vec<usize>,
}

/// Admits the sizes: each array (n d, n K, K d^2 numbers, K d sums of two) has fewer bytes than an address space can give one.
pub(crate) fn admit(kind: Kind, n: usize, k: usize, d: usize) -> Result<(), Error> {
    if k == 0 || d == 0 {
        return Err(Error::Shape("K and d must be positive"));
    }
    let (n, k, d) = (n as u128, k as u128, d as u128);
    // Each factor is below 2^64, so products of two are exact and the third factor saturates.
    let diagonal = matches!(kind, Kind::Diag | Kind::Spherical);
    let kdd = if diagonal { k * d } else { (k * d).saturating_mul(d) };
    let cells = (isize::MAX / 8) as u128;
    if n * d > cells || n * k > cells || kdd > cells || k * d > cells / 2 {
        return Err(Error::TooLarge("n d, n K or K d^2"));
    }
    Ok(())
}

pub(crate) fn check_values(what: &'static str, x: &[f64], max: f64, tick: &mut Tick) -> Result<(), Error> {
    for (part, y) in x.chunks(PART).enumerate() {
        tick.work(y.len())?;
        if let Some(i) = y.iter().position(|v| !(v.abs() <= max)) {
            let index = part * PART + i;
            return Err(if y[i].is_finite() { Error::OutOfRange { what, index } } else { Error::NotFinite { what, index } });
        }
    }
    Ok(())
}

pub(crate) fn check_nonnegative(what: &'static str, x: &[f64], max: f64, tick: &mut Tick) -> Result<(), Error> {
    check_values(what, x, max, tick)?;
    for (part, y) in x.chunks(PART).enumerate() {
        tick.work(y.len())?;
        if let Some(i) = y.iter().position(|&v| v < 0.0) {
            return Err(Error::Negative { what, index: part * PART + i });
        }
    }
    Ok(())
}

pub(crate) fn check_weights(w: &[f64], k: usize, tick: &mut Tick) -> Result<(), Error> {
    if w.len() != k {
        return Err(Error::Shape("weights must have K entries"));
    }
    check_nonnegative("weights", w, 1.0, tick)?;
    check_sum("weights", 0, w, tick)
}

pub(crate) fn check_sum(what: &'static str, row: usize, w: &[f64], tick: &mut Tick) -> Result<(), Error> {
    let mut sum = 0.0;
    for w in w.chunks(PART) {
        tick.work(w.len())?;
        sum = w.iter().fold(sum, |s, v| s + v);
    }
    if (sum - 1.0).abs() > 1e-8 {
        return Err(Error::Sum { what, row, sum });
    }
    Ok(())
}

pub(crate) fn check_means(m: &[f64], k: usize, d: usize, tick: &mut Tick) -> Result<(), Error> {
    if m.len() != k * d {
        return Err(Error::Shape("means must have K * d entries"));
    }
    check_values("means", m, MAX_ABS, tick)
}
