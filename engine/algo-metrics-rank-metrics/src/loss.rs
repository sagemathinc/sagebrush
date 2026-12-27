//! Log loss and Brier score.
use crate::num::{Dd, Mean};
use crate::{all, shape, weighed, Error, Poll};

/// The type the probabilities came in; its spacing at 1 is the distance kept from 0 and 1.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Precision {
    Double,
    Single,
}

impl Precision {
    fn eps(self) -> f64 {
        match self {
            Precision::Double => f64::EPSILON,
            Precision::Single => f32::EPSILON.into(),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Halve {
    /// For two classes only.
    Auto,
    Yes,
    No,
}

/// Weighted mean and weighted sum over the rows.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Loss {
    pub mean: f64,
    pub sum: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LogLoss {
    pub mean: f64,
    pub sum: f64,
    /// Rows of positive weight whose probabilities do not add up to 1.
    pub off: usize,
}

fn mean(rows: usize, weights: Option<&[f64]>, cost: usize, poll: &mut Poll, mut at: impl FnMut(usize) -> Dd) -> Result<Loss, Error> {
    let mut m = Mean::default();
    for i in 0..rows {
        let w = weights.map_or(1.0, |w| w[i]);
        if w > 0.0 {
            m.add(w, at(i));
        }
        poll.tick(cost)?;
    }
    Ok(Loss { mean: m.get(), sum: m.sum() })
}

fn check(rows: usize, cols: usize, p: &[f64], weights: Option<&[f64]>, poll: &mut Poll) -> Result<(), Error> {
    shape(rows, cols, &[p.len()], weights)?;
    all(p, |p| (0.0..=1.0).contains(p), Error::Probability, poll)?;
    weighed(rows, weights, poll)
}

fn check_classes(y: &[usize], p: &[f64], classes: usize, weights: Option<&[f64]>, poll: &mut Poll) -> Result<(), Error> {
    if classes < 2 {
        return Err(Error::Classes);
    }
    check(y.len(), classes, p, weights, poll)?;
    all(y, |&c| c < classes, Error::Class, poll)
}

/// Whether a row's probabilities do not add up to 1: further from it than the root of `eps`.
fn astray(row: &[f64], eps: f64) -> bool {
    row.iter().fold(Dd::ZERO, |s, &v| s.plus(v)).plus(-1.0).0.abs() > eps.sqrt()
}

/// How many rows of positive weight have probabilities that do not add up to 1 (`LogLoss::off`, for the Brier score).
pub fn rows_off(
    p: &[f64],
    classes: usize,
    weights: Option<&[f64]>,
    precision: Precision,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<usize, Error> {
    let poll = &mut Poll::new(cancel);
    if classes < 2 {
        return Err(Error::Classes);
    }
    let rows = p.len() / classes;
    check(rows, classes, p, weights, poll)?;
    let (eps, mut off) = (precision.eps(), 0);
    for (i, row) in p.chunks_exact(classes).enumerate() {
        off += usize::from(weights.is_none_or(|w| w[i] > 0.0) && astray(row, eps));
        poll.tick(classes)?;
    }
    Ok(off)
}

/// `y` has class numbers, `p` one column per class.
pub fn log_loss(
    y: &[usize],
    p: &[f64],
    classes: usize,
    weights: Option<&[f64]>,
    precision: Precision,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<LogLoss, Error> {
    let poll = &mut Poll::new(cancel);
    check_classes(y, p, classes, weights, poll)?;
    let (eps, mut off) = (precision.eps(), 0);
    let l = mean(y.len(), weights, classes, poll, |i| {
        let row = &p[i * classes..(i + 1) * classes];
        off += usize::from(astray(row, eps));
        Dd(-row[y[i]].clamp(eps, 1.0 - eps).ln(), 0.0)
    })?;
    Ok(LogLoss { mean: l.mean, sum: l.sum, off })
}

/// `p` is the probability of `true`.
pub fn binary_log_loss(
    y: &[bool],
    p: &[f64],
    weights: Option<&[f64]>,
    precision: Precision,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Loss, Error> {
    let poll = &mut Poll::new(cancel);
    check(y.len(), 1, p, weights, poll)?;
    let eps = precision.eps();
    mean(y.len(), weights, 1, poll, |i| {
        let q = p[i].clamp(eps, 1.0 - eps);
        Dd(if y[i] { -q.ln() } else { -(-q).ln_1p() }, 0.0)
    })
}

/// Square of `p - 1` or of `p`.
fn square(p: f64, hit: bool) -> Dd {
    // Below 2^-300 a square is lost against 2^-600, far under any other rounding, but the product must not underflow.
    if hit {
        let d = Dd(p, 0.0).plus(-1.0);
        d.mul(d)
    } else if p < 2f64.powi(-300) {
        Dd(p * p, 0.0)
    } else {
        Dd::prod(p, p)
    }
}

/// Mean of `(p - y)^2`, `p` the probability of `true`.
pub fn binary_brier(y: &[bool], p: &[f64], weights: Option<&[f64]>, cancel: &mut dyn FnMut() -> bool) -> Result<Loss, Error> {
    let poll = &mut Poll::new(cancel);
    check(y.len(), 1, p, weights, poll)?;
    mean(y.len(), weights, 1, poll, |i| square(p[i], y[i]))
}

/// Mean of the sum over the classes of `(p_c - [c = y])^2`, or half of it.
pub fn brier(
    y: &[usize],
    p: &[f64],
    classes: usize,
    weights: Option<&[f64]>,
    halve: Halve,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Loss, Error> {
    let poll = &mut Poll::new(cancel);
    check_classes(y, p, classes, weights, poll)?;
    let l = mean(y.len(), weights, classes, poll, |i| {
        let row = &p[i * classes..(i + 1) * classes];
        row.iter().enumerate().fold(Dd::ZERO, |s, (c, &v)| s.add(square(v, c == y[i])))
    })?;
    let f = if halve == Halve::Yes || (halve == Halve::Auto && classes == 2) { 0.5 } else { 1.0 };
    Ok(Loss { mean: f * l.mean, sum: f * l.sum })
}
