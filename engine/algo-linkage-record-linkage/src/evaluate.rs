use crate::blocking::pair_set;
use crate::resolve::check_pairs;
use crate::{reserve, sort, tick, Cancel, Error, ScoredPair};

/// Predicted pairs (weight >= threshold) against the truth.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Evaluation {
    pub threshold: f64,
    pub true_positives: u64,
    pub false_positives: u64,
    pub false_negatives: u64,
    pub precision: Option<f64>,
    pub recall: Option<f64>,
    pub f_measure: Option<f64>,
}

fn build(threshold: f64, tp: u64, predicted: u64, truth: u64) -> Evaluation {
    let ratio = |a: u64, b: u64| (b > 0).then(|| a as f64 / b as f64);
    Evaluation {
        threshold,
        true_positives: tp,
        false_positives: predicted - tp,
        false_negatives: truth - tp,
        precision: ratio(tp, predicted),
        recall: ratio(tp, truth),
        f_measure: ratio(2 * tp, predicted + truth),
    }
}

/// Precision, recall and F at one threshold. For one table both lists need
/// i < j: a true pair given as (j, i) is another pair and counts as missed.
pub fn evaluate(scored: &[ScoredPair], truth: &[(u32, u32)], threshold: f64, cancel: Cancel) -> Result<Evaluation, Error> {
    if threshold.is_nan() {
        return Err(Error::Range("NaN as threshold"));
    }
    check_pairs(scored, cancel)?;
    let truth = pair_set(truth, None, cancel)?;
    let (mut n, mut tp) = (0, 0);
    for (k, p) in scored.iter().filter(|p| p.weight >= threshold).enumerate() {
        tick(k, cancel)?;
        n += 1;
        tp += truth.binary_search(&(p.i, p.j)).is_ok() as u64;
    }
    Ok(build(threshold, tp, n, truth.len() as u64))
}

/// One evaluation for each distinct weight as threshold, decreasing. The
/// order within a pair matters, as in [`evaluate`].
pub fn sweep(scored: &[ScoredPair], truth: &[(u32, u32)], cancel: Cancel) -> Result<Vec<Evaluation>, Error> {
    let mut out = Vec::new();
    for_each_threshold(scored, truth, cancel, |e| out.push(e))?;
    Ok(out)
}

/// Calls `f` with each evaluation of [`sweep`], in its order; none is stored.
pub fn for_each_threshold(scored: &[ScoredPair], truth: &[(u32, u32)], cancel: Cancel, mut f: impl FnMut(Evaluation)) -> Result<(), Error> {
    check_pairs(scored, cancel)?;
    let truth = pair_set(truth, None, cancel)?;
    let mut v: Vec<(f64, bool)> = reserve(scored.len())?;
    for (k, p) in scored.iter().enumerate() {
        tick(k, cancel)?;
        v.push((p.weight + 0.0, truth.binary_search(&(p.i, p.j)).is_ok()));
    }
    sort(&mut v, &|a, b| b.0.total_cmp(&a.0), cancel)?;
    let (mut n, mut tp) = (0, 0);
    for c in v.chunk_by(|a, b| a.0 == b.0) {
        n += c.len() as u64;
        tp += c.iter().filter(|x| x.1).count() as u64;
        f(build(c[0].0, tp, n, truth.len() as u64));
    }
    Ok(())
}

/// The evaluation of largest F; ties go to the higher threshold.
pub fn best_f(all: &[Evaluation]) -> Option<Evaluation> {
    let key = |e: &Evaluation| e.f_measure.unwrap_or(-1.0);
    all.iter().copied().reduce(|a, b| match key(&b).total_cmp(&key(&a)).then(b.threshold.total_cmp(&a.threshold)) {
        std::cmp::Ordering::Greater => b,
        _ => a,
    })
}
