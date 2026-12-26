//! Consensus clustering for several k with a clustering callback, and the same on reference data.

use crate::consensus::check_thresholds;
use crate::{filled, poll, Cancel, ConsensusMatrix, Distribution, Error, Frac, Matrix, Reference, Run, Scheme};

/// `cluster(run, rows, k)`: labels for the resampled rows, in the order of the index set.
pub type RunClusterer<'a> = &'a mut dyn FnMut(usize, &Matrix, usize) -> Result<Vec<u32>, String>;

#[derive(Debug, Clone, PartialEq)]
pub struct KSummary {
    pub k: usize,
    pub distribution: Distribution,
    /// Pairs with u1 < M <= u2, and defined pairs.
    pub pac: (u64, u64),
    pub area_printed: f64,
    pub area_step: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Calibration {
    pub k: usize,
    pub observed: (u64, u64),
    /// Per reference set; pairs as in `observed`.
    pub null: Vec<(u64, u64)>,
    pub null_mean: f64,
    /// Number of reference sets with an ambiguity <= the observed one.
    pub at_most_observed: usize,
}

/// Clusters every resample into k clusters and builds the consensus matrix.
pub fn consensus_for_k(x: &Matrix, k: usize, resamples: &[Vec<u32>], cluster: RunClusterer, cancel: Cancel) -> Result<ConsensusMatrix, Error> {
    if k == 0 || resamples.iter().any(|r| r.len() < k) {
        return Err(Error::BadParameter("k must be between 1 and the size of every resample"));
    }
    let mut labels = Vec::new();
    for (h, r) in resamples.iter().enumerate() {
        poll(cancel)?;
        if r.is_empty() {
            return Err(Error::Empty("a run"));
        }
        let l = cluster(h, &x.select(r)?, k).map_err(Error::Callback)?;
        if l.len() != r.len() {
            return Err(Error::Length("labels of a run", r.len(), l.len()));
        }
        let used = crate::data::compact(&l)?.1;
        if used > k {
            return Err(Error::TooManyClusters(k, used));
        }
        labels.push(l);
    }
    let runs: Vec<Run> = resamples.iter().zip(&labels).map(|(i, l)| Run { items: i, labels: l }).collect();
    ConsensusMatrix::build(x.rows(), &runs, cancel)
}

/// The summaries for each k in `ks`.
pub fn consensus_sweep(x: &Matrix, ks: &[usize], resamples: &[Vec<u32>], u1: Frac, u2: Frac, cluster: RunClusterer, cancel: Cancel) -> Result<Vec<KSummary>, Error> {
    if ks.is_empty() {
        return Err(Error::Empty("list of k"));
    }
    check_thresholds(u1, u2)?;
    let mut out = Vec::new();
    for &k in ks {
        let d = consensus_for_k(x, k, resamples, cluster, cancel)?.distribution(cancel)?;
        out.push(KSummary { k, pac: d.ambiguous(u1, u2)?, area_printed: d.area_printed(), area_step: d.area_step(), distribution: d });
    }
    Ok(out)
}

/// The ambiguity for each k on the data and on `b` reference data sets, with the same index sets.
/// `cluster(set, run, rows, k)`; `set` is `None` for the data. No p-value is claimed.
#[allow(clippy::too_many_arguments)]
pub fn calibrate(
    x: &Matrix,
    ks: &[usize],
    resamples: &[Vec<u32>],
    (u1, u2): (Frac, Frac),
    b: usize,
    scheme: Scheme,
    cluster: &mut dyn FnMut(Option<usize>, usize, &Matrix, usize) -> Result<Vec<u32>, String>,
    draws: &mut dyn FnMut(usize, &mut [f64]) -> Result<(), String>,
    cancel: Cancel,
) -> Result<Vec<Calibration>, Error> {
    if b == 0 {
        return Err(Error::BadParameter("B must be at least 1"));
    }
    let seen = consensus_sweep(x, ks, resamples, u1, u2, &mut |h, m, k| cluster(None, h, m, k), cancel)?;
    let mut out: Vec<Calibration> = seen.iter().map(|s| Calibration { k: s.k, observed: s.pac, null: vec![], null_mean: 0.0, at_most_observed: 0 }).collect();
    let reference = Reference::new(x, scheme, cancel)?;
    let mut u = filled(x.data().len(), 0f64, "uniforms")?;
    for set in 0..b {
        draws(set, &mut u).map_err(Error::Callback)?;
        let z = reference.sample(&u, set, cancel)?;
        let null = consensus_sweep(&z, ks, resamples, u1, u2, &mut |h, m, k| cluster(Some(set), h, m, k), cancel)?;
        for (o, s) in out.iter_mut().zip(null) {
            o.at_most_observed += usize::from(s.pac.0 as u128 * o.observed.1 as u128 <= o.observed.0 as u128 * s.pac.1 as u128);
            o.null_mean += s.pac.0 as f64 / s.pac.1 as f64 / b as f64;
            o.null.push(s.pac);
        }
    }
    Ok(out)
}
