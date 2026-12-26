//! Averages over columns, rows and classes.
use crate::num::{Dd, Mean};
use crate::ranking::{Ranking, Score, Status};
use crate::{all, room, shape, weighed, Error, Poll};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Measure {
    RocAuc,
    /// Standardized area up to this false positive rate.
    PartialAuc(f64),
    AveragePrecision,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Average {
    /// Columns, all alike.
    Macro,
    /// Columns, by the weight of their positive cells.
    Weighted,
    /// All cells as one ranking.
    Micro,
    /// Rows, by their weights.
    Samples,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Scheme {
    /// Each class against the rest.
    Ovr(Average),
    /// Each pair of classes, all pairs alike.
    Ovo,
    /// Each pair of classes, by the weight of the two classes.
    OvoPrevalence,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Averaged {
    pub mean: f64,
    /// One value per column, row or pair (0,1), (0,2), ..., (1,2), ...; a single one for `Micro`.
    pub parts: Vec<f64>,
    pub weights: Vec<f64>,
    /// Number of parts of positive weight that lack one of the two classes.
    pub flagged: usize,
}

impl Averaged {
    fn new(n: usize) -> Result<Self, Error> {
        Ok(Averaged { mean: f64::NAN, parts: room(n)?, weights: room(n)?, flagged: 0 })
    }
    fn push(&mut self, s: Score, w: f64) {
        self.flagged += usize::from(w > 0.0 && s.status != Status::Defined);
        self.parts.push(s.value);
        self.weights.push(w);
    }
    fn finish(mut self, poll: &mut Poll) -> Result<Self, Error> {
        let mut m = Mean::default();
        for (&v, &w) in self.parts.iter().zip(&self.weights) {
            if w > 0.0 {
                m.add(w, Dd(v, 0.0));
            }
            poll.tick(1)?;
        }
        self.mean = m.get();
        Ok(self)
    }
}

fn measure(r: &Ranking, m: Measure, poll: &mut Poll) -> Result<Score, Error> {
    match m {
        Measure::RocAuc => r.auc_with(poll),
        Measure::AveragePrecision => r.average_precision_with(poll),
        Measure::PartialAuc(f) => r.partial_auc_with(f, poll).map(|p| Score { value: p.standardized, status: p.status }),
    }
}

/// A measure averaged over the columns or rows of a label matrix `y` and score matrix `scores`, row-major with `cols` columns.
pub fn average(
    y: &[bool],
    scores: &[f64],
    cols: usize,
    weights: Option<&[f64]>,
    m: Measure,
    how: Average,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Averaged, Error> {
    let rows = y.len().checked_div(cols).ok_or(Error::Length)?;
    shape(rows, cols, &[y.len(), scores.len()], weights)?;
    table(rows, |i, j| y[i * cols + j], scores, cols, weights, m, how, &mut Poll::new(cancel))
}

#[allow(clippy::too_many_arguments)]
fn table(
    rows: usize,
    y: impl Fn(usize, usize) -> bool,
    scores: &[f64],
    cols: usize,
    weights: Option<&[f64]>,
    m: Measure,
    how: Average,
    poll: &mut Poll,
) -> Result<Averaged, Error> {
    all(scores, |s| !s.is_nan(), Error::Nan, poll)?;
    weighed(rows, weights, poll)?;
    let w = |i: usize| weights.map_or(1.0, |w| w[i]);
    let some = weights.is_some();
    match how {
        Average::Micro => {
            let r = Ranking::from_points(rows * cols, |c| (y(c / cols, c % cols), scores[c], w(c / cols)), some, poll)?;
            let mut out = Averaged::new(1)?;
            out.push(measure(&r, m, poll)?, 1.0);
            out.finish(poll)
        }
        Average::Samples => {
            let mut out = Averaged::new(rows)?;
            for i in 0..rows {
                let r = Ranking::from_points(cols, |j| (y(i, j), scores[i * cols + j], 1.0), false, poll)?;
                out.push(measure(&r, m, poll)?, w(i));
            }
            out.finish(poll)
        }
        Average::Macro | Average::Weighted => {
            let mut out = Averaged::new(cols)?;
            for j in 0..cols {
                let r = Ranking::from_points(rows, |i| (y(i, j), scores[i * cols + j], w(i)), some, poll)?;
                out.push(measure(&r, m, poll)?, if how == Average::Macro { 1.0 } else { r.positives().0 });
            }
            out.finish(poll)
        }
    }
}

/// Area under the ROC curve for more than two classes: `y` has class numbers, `scores` one column per class.
pub fn multiclass_auc(
    y: &[usize],
    scores: &[f64],
    classes: usize,
    weights: Option<&[f64]>,
    scheme: Scheme,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Averaged, Error> {
    let (rows, k) = (y.len(), classes);
    if k < 2 {
        return Err(Error::Classes);
    }
    shape(rows, k, &[scores.len()], weights)?;
    let poll = &mut Poll::new(cancel);
    all(y, |&c| c < k, Error::Class, poll)?;
    if let Scheme::Ovr(how) = scheme {
        return table(rows, |i, j| y[i] == j, scores, k, weights, Measure::RocAuc, how, poll);
    }
    all(scores, |s| !s.is_nan(), Error::Nan, poll)?;
    weighed(rows, weights, poll)?;
    // The rows of positive weight of each class.
    let w = |i: usize| weights.map_or(1.0, |w| w[i]);
    let mut members: Vec<Vec<u32>> = room(k)?;
    members.resize_with(k, Vec::new);
    let mut weight = crate::alloc(Dd::ZERO, k)?;
    let mut total = Dd::ZERO;
    for (i, &c) in y.iter().enumerate() {
        poll.tick(1)?;
        if w(i) > 0.0 {
            members[c].try_reserve(1).map_err(|_| Error::Memory)?;
            members[c].push(i as u32);
            weight[c] = weight[c].plus(w(i));
            total = total.plus(w(i));
        }
    }
    // (more pairs than a number of this machine counts: more than its memory too)
    let mut out = Averaged::new(k.checked_mul(k - 1).ok_or(Error::Memory)? / 2)?;
    for a in 0..k {
        for b in a + 1..k {
            poll.tick(1)?;
            let (ma, mb) = (&members[a], &members[b]);
            let share = if scheme == Scheme::Ovo { 1.0 } else { weight[a].add(weight[b]).div(total).0 };
            let status = match (ma.is_empty(), mb.is_empty()) {
                (false, false) => Status::Defined,
                (false, true) => Status::OnlyPositives,
                _ => Status::OnlyNegatives,
            };
            let mut value = f64::NAN;
            if status == Status::Defined {
                let mut side = |c: usize, p: &[u32], n: &[u32]| {
                    let at = |t: usize| {
                        let i = if t < p.len() { p[t] } else { n[t - p.len()] } as usize;
                        (t < p.len(), scores[i * k + c], w(i))
                    };
                    Ranking::from_points(p.len() + n.len(), at, weights.is_some(), poll)?.auc_with(poll)
                };
                value = 0.5 * (side(a, ma, mb)?.value + side(b, mb, ma)?.value);
            }
            out.push(Score { value, status }, share);
        }
    }
    out.finish(poll)
}
