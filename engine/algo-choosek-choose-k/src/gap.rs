//! The gap statistic from logarithms of W, from labels, or with a clustering callback.

use crate::data::{within_dispersion, Dispersion};
use crate::{filled, poll, Cancel, Error, Matrix, Reference, Scheme};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StopReason {
    /// W_k of the data is 0: every cluster is one repeated point.
    DataZero,
    /// W_k of this reference set is 0.
    ReferenceZero(usize),
}

/// The curve ends at k - 1, because of a zero at k.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Stop {
    pub k: usize,
    pub reason: StopReason,
}

/// Entry k - 1 of each vector belongs to k clusters.
#[derive(Debug, Clone, PartialEq)]
pub struct GapCurve {
    pub mean_ref: Vec<f64>,
    pub gap: Vec<f64>,
    /// Standard deviation with divisor B.
    pub sd: Vec<f64>,
    /// sd * sqrt(1 + 1/B).
    pub s: Vec<f64>,
    pub b: usize,
    pub stop: Option<Stop>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct GapResult {
    pub curve: GapCurve,
    /// W_k of the data, k = 1, 2, ..., up to K_max or the first 0.
    pub w: Vec<Dispersion>,
    /// Number of different labels used in the data clusterings.
    pub clusters_used: Vec<usize>,
    /// Row b, column k - 1: ln W*_kb; K columns, K the end of the curve.
    pub ln_w_ref: Vec<Vec<f64>>,
    /// For each k, how many reference clusterings used fewer than k labels.
    pub short_refs: Vec<usize>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Rule {
    /// Smallest k with Gap(k) >= Gap(k+1) - s(k+1).
    Tibshirani,
    GlobalMax,
    /// Smallest k with Gap(k) >= Gap(k+1).
    FirstMax,
    /// Smallest k with Gap(k) >= Gap(k*) - s(k*), k* the global maximum.
    GlobalSe,
    /// The same with k* the first maximum.
    FirstSe,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    Qualified,
    /// Tibshirani's rule: no k qualified, the end of the curve is returned.
    NoneQualified,
    /// The maximum the rule refers to is at the end of the curve.
    MaxAtEnd,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Choice {
    pub k: usize,
    pub status: Status,
}

/// Applies a rule to Gap(1..=K) and s(1..=K).
pub fn choose(gap: &[f64], s: &[f64], rule: Rule) -> Result<Choice, Error> {
    let kk = gap.len();
    if s.len() != kk {
        return Err(Error::Length("standard errors", kk, s.len()));
    }
    if kk == 0 {
        return Err(Error::EmptyCurve);
    }
    if !gap.iter().all(|g| g.is_finite()) || !s.iter().all(|v| v.is_finite() && *v >= 0.0) {
        return Err(Error::BadParameter("gap and s must be finite, s >= 0"));
    }
    // Positions from 0; `None` when no k qualifies.
    let first_max = (0..kk - 1).find(|&i| gap[i] >= gap[i + 1]).unwrap_or(kk - 1);
    let global_max = (0..kk).fold(0, |m, i| if gap[i] > gap[m] { i } else { m });
    let within = |m: usize| (0..=m).find(|&i| gap[i] >= gap[m] - s[m]).unwrap_or(m);
    let end = |m: usize| if m == kk - 1 { Status::MaxAtEnd } else { Status::Qualified };
    let (i, status) = match rule {
        Rule::Tibshirani => match (0..kk - 1).find(|&i| gap[i] >= gap[i + 1] - s[i + 1]) {
            Some(i) => (i, Status::Qualified),
            None => (kk - 1, Status::NoneQualified),
        },
        Rule::GlobalMax => (global_max, end(global_max)),
        Rule::FirstMax => (first_max, end(first_max)),
        Rule::GlobalSe => (within(global_max), end(global_max)),
        Rule::FirstSe => (within(first_max), end(first_max)),
    };
    Ok(Choice { k: i + 1, status })
}

/// Gap, sd and s from ln W_k (k = 1..) and, for each reference set, ln W*_kb. Minus infinity (W = 0) ends the curve.
pub fn gap_from_ln_w(ln_w: &[f64], ln_w_ref: &[Vec<f64>]) -> Result<GapCurve, Error> {
    let kk = ln_w.len();
    let b = ln_w_ref.len();
    if kk == 0 {
        return Err(Error::Empty("ln W"));
    }
    if b == 0 {
        return Err(Error::BadParameter("B must be at least 1"));
    }
    if let Some(r) = ln_w_ref.iter().find(|r| r.len() != kk) {
        return Err(Error::Length("reference ln W", kk, r.len()));
    }
    if ln_w.iter().chain(ln_w_ref.iter().flatten()).any(|v| v.is_nan() || *v == f64::INFINITY) {
        return Err(Error::BadParameter("ln W must be finite or minus infinity"));
    }
    let mut c = GapCurve { mean_ref: vec![], gap: vec![], sd: vec![], s: vec![], b, stop: None };
    for k in 0..kk {
        let reason = if ln_w[k] == f64::NEG_INFINITY {
            Some(StopReason::DataZero)
        } else {
            ln_w_ref.iter().position(|r| r[k] == f64::NEG_INFINITY).map(StopReason::ReferenceZero)
        };
        if let Some(reason) = reason {
            c.stop = Some(Stop { k: k + 1, reason });
            break;
        }
        let l0 = ln_w_ref[0][k];
        let mean = l0 + ln_w_ref.iter().map(|r| r[k] - l0).sum::<f64>() / b as f64;
        let sd = (ln_w_ref.iter().map(|r| (r[k] - mean).powi(2)).sum::<f64>() / b as f64).sqrt();
        let gap = mean - ln_w[k];
        let s = sd * (1.0 + 1.0 / b as f64).sqrt();
        if !gap.is_finite() || !s.is_finite() {
            return Err(Error::BadParameter("ln W too large: the gap is not finite"));
        }
        c.mean_ref.push(mean);
        c.gap.push(gap);
        c.sd.push(sd);
        c.s.push(s);
    }
    Ok(c)
}

fn check_sizes(n: usize, k_max: usize, b: usize) -> Result<(), Error> {
    if k_max == 0 || k_max > n {
        return Err(Error::BadParameter("K_max must be 1..=n"));
    }
    if b == 0 {
        return Err(Error::BadParameter("B must be at least 1"));
    }
    Ok(())
}

fn dispersion(x: &Matrix, k: usize, labels: &[u32], cancel: Cancel) -> Result<(Dispersion, usize), Error> {
    let (w, used) = within_dispersion(x, labels, cancel)?;
    if used > k {
        return Err(Error::TooManyClusters(k, used));
    }
    Ok((w, used))
}

/// The curve from labels that exist already: `labels[k-1]` for the data, `refs[b]` = (reference data, its labels by k).
pub fn gap_from_labels(x: &Matrix, labels: &[Vec<u32>], refs: &[(Matrix, Vec<Vec<u32>>)], cancel: Cancel) -> Result<GapResult, Error> {
    check_sizes(x.rows(), labels.len(), refs.len())?;
    // All lengths first: vectors for k past the end of the curve are not used below.
    if let Some(v) = labels.iter().chain(refs.iter().flat_map(|r| &r.1)).find(|v| v.len() != x.rows()) {
        return Err(Error::Length("labels", x.rows(), v.len()));
    }
    for (m, l) in refs {
        if (m.rows(), m.cols()) != (x.rows(), x.cols()) {
            return Err(Error::Length("reference data", x.data().len(), m.data().len()));
        }
        if l.len() != labels.len() {
            return Err(Error::Length("reference labels", labels.len(), l.len()));
        }
    }
    run(
        x,
        labels.len(),
        refs.len(),
        &mut |set, k| match set {
            None => dispersion(x, k, &labels[k - 1], cancel),
            Some(b) => dispersion(&refs[b].0, k, &refs[b].1[k - 1], cancel),
        },
        &mut |_| Ok(()),
    )
}

/// `w_of(None, k)` is W_k of the data, `w_of(Some(b), k)` of reference set b; `next(b)` is called before set b.
fn run(
    x: &Matrix,
    k_max: usize,
    b: usize,
    w_of: &mut dyn FnMut(Option<usize>, usize) -> Result<(Dispersion, usize), Error>,
    next: &mut dyn FnMut(usize) -> Result<(), Error>,
) -> Result<GapResult, Error> {
    check_sizes(x.rows(), k_max, b)?;
    let (mut w, mut used) = (Vec::new(), Vec::new());
    let mut stop = None;
    let mut kk = k_max;
    for k in 1..=k_max {
        let (d, u) = w_of(None, k)?;
        w.push(d);
        used.push(u);
        if d.is_zero() {
            stop = Some(Stop { k, reason: StopReason::DataZero });
            kk = k - 1;
            break;
        }
    }
    let mut short = filled(kk, 0usize, "curve")?;
    let mut rows: Vec<Vec<f64>> = Vec::new();
    if kk > 0 {
        // Logarithms relative to a power of two taken from the data: scaling X by 2^j then changes no bit of the curve.
        let e0 = w[0].exp2;
        for b in 0..b {
            next(b)?;
            let mut r = Vec::new();
            for k in 1..=kk {
                let (d, u) = w_of(Some(b), k)?;
                if d.is_zero() {
                    stop = Some(Stop { k, reason: StopReason::ReferenceZero(b) });
                    kk = k - 1;
                    break;
                }
                short[k - 1] += usize::from(u < k);
                r.push(d.ln_rel(e0));
            }
            rows.push(r);
        }
        rows.iter_mut().for_each(|r| r.truncate(kk));
        short.truncate(kk);
    }
    let mut curve = GapCurve { mean_ref: vec![], gap: vec![], sd: vec![], s: vec![], b, stop: None };
    if kk > 0 {
        let e0 = w[0].exp2;
        let ln: Vec<f64> = w[..kk].iter().map(|d| d.ln_rel(e0)).collect();
        curve = gap_from_ln_w(&ln, &rows)?;
        let shift = e0 as f64 * std::f64::consts::LN_2;
        curve.mean_ref.iter_mut().for_each(|v| *v += shift);
        rows.iter_mut().flatten().for_each(|v| *v += shift);
    }
    curve.stop = stop;
    Ok(GapResult { curve, w, clusters_used: used, ln_w_ref: rows, short_refs: short })
}

/// The gap statistic for k = 1..=k_max.
///
/// `cluster(set, data, k)` returns one label per row; `set` is `None` for the data and `Some(b)` for reference set b.
/// It is not called for k = 1. `draws(b, u)` fills the n x p row-major array u with uniforms in [0,1].
pub fn gap_statistic(
    x: &Matrix,
    k_max: usize,
    b: usize,
    scheme: Scheme,
    cluster: &mut dyn FnMut(Option<usize>, &Matrix, usize) -> Result<Vec<u32>, String>,
    draws: &mut dyn FnMut(usize, &mut [f64]) -> Result<(), String>,
    cancel: Cancel,
) -> Result<GapResult, Error> {
    check_sizes(x.rows(), k_max, b)?;
    let reference = Reference::new(x, scheme, cancel)?;
    let one = filled(x.rows(), 0u32, "labels")?;
    // Made at the first reference set: data without a curve need no memory for them.
    let z: std::cell::RefCell<Option<(Matrix, Vec<f64>)>> = std::cell::RefCell::new(None);
    let mut w_of = |set: Option<usize>, k: usize| {
        poll(cancel)?;
        let z = z.borrow();
        let data = match (set, z.as_ref()) {
            (Some(_), Some((m, _))) => m,
            _ => x,
        };
        if k == 1 {
            return dispersion(data, 1, &one, cancel);
        }
        let labels = cluster(set, data, k).map_err(Error::Callback)?;
        dispersion(data, k, &labels, cancel)
    };
    let mut next = |b: usize| {
        let mut z = z.borrow_mut();
        if z.is_none() {
            let cells = x.data().len();
            *z = Some((Matrix::new(x.rows(), x.cols(), filled(cells, 0f64, "reference data")?)?, filled(cells, 0f64, "uniforms")?));
        }
        if let Some((m, u)) = z.as_mut() {
            draws(b, u).map_err(Error::Callback)?;
            reference.sample_into(u, b, m, cancel)?;
        }
        Ok(())
    };
    run(x, k_max, b, &mut w_of, &mut next)
}
