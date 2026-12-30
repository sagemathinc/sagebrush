//! Choosing the number of clusters (engine/algo-choosek-choose-k): the gap statistic and consensus clustering, for
//! lib/_packs/choosek_choose_k.py.
//!
//! The clusterer is the caller's function or k-means from random rows, the best of several starts.  A caller's function
//! is two: the first is told [set, run, k] (set -1: the data themselves, else the number of the reference set; run: the
//! resample's number), the second gets the rows and returns their labels, 0 to k - 1.

use algohost::*;
use choose_k::{Cancel, Error, Frac, Matrix, Rule, Run, Scheme, Status, StopReason};
use std::cell::Cell;

fn code(e: Error) -> i32 {
    match e {
        // (`Clusterer::code` for k-means' own; the others fail only where the host asks to stop)
        Error::Cancelled | Error::Callback(_) => STOPPED,
        Error::TooLarge(_) => MEMORY,
        Error::Length(..) | Error::BadDraw(_) | Error::BadIndex(_) => HOST,
        Error::BadValue(..) => own(0),
        Error::BadParameter(_) | Error::Empty(_) => own(1),
        Error::TooManyClusters(..) => own(2),
        Error::ConflictingLabels(..) => own(3),
        Error::EmptyCurve => own(4),
        Error::NoDefinedPair => own(5),
        Error::NoConvergence => own(6),
    }
}

/// Whoever makes the clusters.
struct Clusterer {
    called: bool,
    starts: usize,
    max_iter: usize,
    /// runs of k-means that were taken though they had not converged
    unfinished: Cell<u32>,
    /// why k-means ended without labels: the crate's callback error is only a text
    failed: Cell<i32>,
}

impl Clusterer {
    fn new(called: f64, starts: f64, max_iter: f64) -> Clusterer {
        Clusterer { called: called != 0.0, starts: starts as usize, max_iter: max_iter as usize, unfinished: Cell::new(0), failed: Cell::new(STOPPED) }
    }

    fn code(&self, e: Error) -> i32 {
        if let Error::Callback(_) = e { self.failed.get() } else { code(e) }
    }

    fn failure(&self, e: Error) -> String {
        self.failed.set(code(e));
        String::new()
    }

    fn labels(&self, set: Option<usize>, run: usize, x: &Matrix, k: usize) -> Result<Vec<u32>, String> {
        if self.called {
            let which = [set.map_or(-1.0, |b| b as f64), run as f64, k as f64];
            let mut out = zeros(x.rows()).map_err(|e| self.failure(e))?;
            callback(0, &which, 1, &mut [0.0]).and_then(|_| callback(1, x.data(), x.rows(), &mut out)).ok_or("stopped")?;
            return Ok(out.iter().map(|&l| l as u32).collect());
        }
        self.kmeans(x, k).map_err(|e| self.failure(e))
    }

    /// The labels of least dispersion, the first on ties.
    fn kmeans(&self, x: &Matrix, k: usize) -> Result<Vec<u32>, Error> {
        let cancel: Cancel = &stop;
        let mut best: Option<(f64, choose_k::KMeans)> = None;
        for _ in 0..self.starts {
            let u: Vec<f64> = (0..k).map(|_| uniform()).collect();
            let found = choose_k::lloyd(x, &choose_k::starts_from_uniforms(x.rows(), &u)?, self.max_iter, cancel)?;
            let w = choose_k::within_dispersion(x, &found.labels, cancel)?.0.ln();
            if best.as_ref().is_none_or(|b| w < b.0) {
                best = Some((w, found));
            }
        }
        let (_, found) = best.ok_or(Error::BadParameter("starts"))?;
        self.unfinished.set(self.unfinished.get() + u32::from(!found.converged));
        Ok(found.labels)
    }
}

fn zeros(n: usize) -> Result<Vec<f64>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::TooLarge("labels"))?;
    v.resize(n, 0.0);
    Ok(v)
}

/// Uniform numbers of the caller's generator, a question to the host before each 2^16.
fn draw(_: usize, u: &mut [f64]) -> Result<(), String> {
    for part in u.chunks_mut(1 << 16) {
        if stop() {
            return Err("stopped".into());
        }
        part.iter_mut().for_each(|v| *v = uniform());
    }
    Ok(())
}

fn scheme(x: f64) -> Scheme {
    if x == 0.0 { Scheme::Ranges } else { Scheme::PrincipalAxes }
}

// What a call needs, in bytes (usize has 4 here).  A list that doubles counts three times: the old and the new one.

/// Clustering m rows into k, with the dispersion.  k-means: the shifted data, 24 for each column's range, three times the
/// centres, and for each row labels three times, the shuffled rows, distances and compacted labels (28).  A function's
/// labels: 12 a row, and 12 more for the dispersion.
fn clustering(m: f64, p: f64, k: f64, called: f64) -> f64 {
    (if called == 0.0 { 8.0 * m * p } else { 0.0 }) + 28.0 * m + 24.0 * p + 24.0 * k * p + 48.0 * k + 4096.0
}

/// The reference box: for the principal axes the blocks of rows the triangular factor is made of, and the axes.
fn reference(n: f64, p: f64, scheme: f64) -> f64 {
    if scheme == 0.0 { 32.0 * p } else { factor(n, p) + 8.0 * n.min(p) * p + 64.0 * (p + n.min(p)) }
}
fn factor(n: f64, p: f64) -> f64 {
    8.0 * n.min(p.max(256.0) + p) * p
}

/// How many different values the matrix can have.
fn values(pairs: f64, runs: f64) -> f64 {
    pairs.min(runs * (runs + 3.0) / 2.0)
}

/// The consensus matrix of n items and its distribution, from runs of `total` items together and `m` at most, with k
/// labels: the runs' items and labels (8 each) and lists (76); the checks of a run (8 n, 66 m); a bit for each run and
/// plane; two counts a pair; the table of these counts or, for more than 2047 runs, the hash map; the values.
fn matrix(n: f64, runs: f64, total: f64, m: f64, k: f64) -> f64 {
    let (pairs, v) = (n * (n - 1.0) / 2.0, values(n * (n - 1.0) / 2.0, runs));
    8.0 * total + 76.0 * runs + 8.0 * n + 66.0 * m + planes(n, runs, k) + counts(runs) * pairs + table(v, runs) + 96.0 * v + 8192.0
}
fn planes(n: f64, runs: f64, k: f64) -> f64 {
    8.0 * n * (runs / 64.0).ceil() * (1.0 + k.max(1.0).log2().ceil())
}
fn counts(runs: f64) -> f64 {
    if runs < 65536.0 { 4.0 } else { 8.0 }
}
fn table(values: f64, runs: f64) -> f64 {
    if runs < 2048.0 { 8.0 * (runs + 1.0) * (runs + 1.0) } else { (60.0 * values).max(8.0 * 2048.0 * 2048.0) }
}

/// The gap statistic for 1 to K clusters.  Array: the data, n x p.  Numbers: n, p, K, the number of reference sets, 0 for a
/// box along the columns or 1 along the principal axes, k-means' starts and most iterations.  Functions: none, or the
/// clusterer's two.  It draws, for each reference set, a uniform number for each entry, by rows, and for each start of
/// k-means k numbers: the data's first, then set by set.
/// Results: W for each k up to the first 0, its logarithm, the numbers of labels used; then for the k of the curve the gap, s, sd, the
/// mean of the references' ln W, how many references used fewer than k labels; ln W of each reference set (rows);
/// [the k where W = 0, or 0; whose W: 0 the data's, else 1 + the reference set; runs of k-means that did not converge].
pub const GAP: Kernel = Kernel {
    name: "choose-k-gap",
    what: "The gap statistic",
    // (besides: two arrays like the data, for a reference set and its draws; the curve's lists; the logarithms, in a list for
    // each set and once more in the result)
    need: |x, _| {
        let &[n, p, k, b, scheme, _, _, called] = x else { return Need::default() };
        let logs = b * (40.0 + 24.0 * k.max(4.0));
        Need {
            work: reference(n, p, scheme) + 16.0 * n * p + 4.0 * n + clustering(n, p, k, called) + 320.0 * k + logs + 8.0 * b * k,
            largest: (8.0 * n * p).max(if scheme == 0.0 { 0.0 } else { factor(n, p) }).max(8.0 * k * p).max(8.0 * n).max(8.0 * b * k).max(36.0 * b),
            results: (56.0 * k + 8.0 * b * k + 64.0).max(called * 8.0 * n * (p + 1.0)),
        }
    },
    run: |call| {
        let [n, p, k, b, box_, starts, max_iter, called] = call.numbers()?;
        let x = Matrix::new(n as usize, p as usize, call.f64s(0)?).map_err(code)?;
        let who = Clusterer::new(called, starts, max_iter);
        let r = choose_k::gap_statistic(&x, k as usize, b as usize, scheme(box_), &mut |set, x, k| who.labels(set, 0, x, k), &mut draw, &stop).map_err(|e| who.code(e))?;
        let (c, size) = (r.curve, [b as usize, r.short_refs.len()]);
        let (at, whose) = c.stop.map_or((0, 0), |s| (s.k, if let StopReason::ReferenceZero(b) = s.reason { b + 1 } else { 0 }));
        call.give_f64s(r.w.iter().map(|w| w.value()).collect())?;
        call.give_f64s(r.w.iter().map(|w| w.ln()).collect())?;
        call.give_u32s(r.clusters_used)?;
        for v in [c.gap, c.s, c.sd, c.mean_ref] {
            call.give_f64s(v)?;
        }
        call.give_u32s(r.short_refs)?;
        call.give(Array::F64(r.ln_w_ref.concat()), &size)?;
        call.give_f64s(vec![at as f64, whose as f64, who.unfinished.get() as f64])
    },
};

/// A rule for k on a curve.  Arrays: the gaps and s, for k = 1, 2 ...  Number: the rule (0 Tibshirani's, 1 the largest gap, 2 the
/// first maximum, 3 and 4 the smallest k within s of these).  Result: [k, 0 or 1 if no k qualified or 2 if the maximum is at the end].
pub const RULE: Kernel = Kernel {
    name: "choose-k-rule",
    what: "Choosing the number of clusters",
    need: |_, _| Need { work: 64.0, largest: 16.0, results: 16.0 },
    run: |call| {
        let [rule] = call.numbers()?;
        let rules = [Rule::Tibshirani, Rule::GlobalMax, Rule::FirstMax, Rule::GlobalSe, Rule::FirstSe];
        let c = choose_k::choose(&call.f64s(0)?, &call.f64s(1)?, *rules.get(rule as usize).ok_or(HOST)?).map_err(code)?;
        let status = match c.status {
            Status::Qualified => 0.0,
            Status::NoneQualified => 1.0,
            Status::MaxAtEnd => 2.0,
        };
        call.give_f64s(vec![c.k as f64, status])
    },
};

/// The parts of a list that begin at `starts` (one more than there are parts).
fn parts<'a>(all: &'a [u32], starts: &[u32]) -> Result<Vec<&'a [u32]>, i32> {
    starts.windows(2).map(|s| all.get(s[0] as usize..s[1] as usize).ok_or(HOST)).collect()
}

fn nan(m: &Option<choose_k::MeanOver>) -> f64 {
    m.map_or(f64::NAN, |m| m.mean)
}

/// The consensus of clusterings of resamples into k clusters.  Arrays: the data, n x p, or None; the resamples' items one
/// after the other; where each begins, and the end; the labels of these items, or None: then the data's rows are clustered.
/// Numbers: n, p, k, the ambiguity's two thresholds (each a numerator and a denominator), 1 for the matrix and the final clusters too,
/// the largest resample, k-means' starts and most iterations, 1 for the clusterer's two functions.
/// Results: [ambiguous pairs, defined, undefined, the two areas, runs of k-means that did not converge]; the matrix'
/// different values as numerators, denominators and numbers of pairs; and, if asked: how often each pair i < j was together, and in one
/// resample; the final labels; the merges and their heights; each cluster's consensus; each item's with each cluster; [merges without
/// a defined pair, 1 if heights were compared exactly].
pub const CONSENSUS: Kernel = Kernel {
    name: "choose-k-consensus",
    what: "Consensus clustering",
    // (besides: the resample's rows.  With the clusters: average linkage, 12 a pair and 116 an item; the items' consensus, 40 a
    // cell; the results)
    need: |x, len| {
        let (&[n, p, k, _, _, _, _, whole, m, _, _, called], &[_, total, starts, labels]) = (x, len) else { return Need::default() };
        let (pairs, runs, by) = (n * (n - 1.0) / 2.0, starts - 1.0, if labels > 0.0 { 0.0 } else { 1.0 });
        let v = values(pairs, runs);
        let results = 16.0 * v + 64.0 + whole * (8.0 * pairs + 20.0 * n + 8.0 * k + 8.0 * n * k);
        Need {
            work: matrix(n, runs, total, m, k) + by * (8.0 * m * p + clustering(m, p, k, called)) + whole * (12.0 * pairs + 140.0 * n + 48.0 * k + 40.0 * n * k) + results,
            largest: (by * 8.0 * m * p).max(by * 8.0 * k * p).max(8.0 * total).max(planes(n, runs, k)).max(counts(runs) / 2.0 * pairs).max(whole * 8.0 * pairs).max(whole * 24.0 * n * k)
                .max(table(v, runs)).max(48.0 * v).max(48.0 * n.max(runs)),
            results: results.max(called * 8.0 * m * (p + 1.0)),
        }
    },
    run: |call| {
        let [n, p, k, a, b, c, d, whole, _, starts, max_iter, called] = call.numbers()?;
        let (n, k, x) = (n as usize, k as usize, call.f64s_or_none(0)?);
        let (items, begin, labels) = (call.u32s(1)?, call.u32s(2)?, call.u32s_or_none(3)?);
        let who = Clusterer::new(called, starts, max_iter);
        let sets = parts(&items, &begin)?;
        let m = match labels {
            Some(l) => {
                let runs: Vec<Run> = sets.into_iter().zip(parts(&l, &begin)?).map(|(items, labels)| Run { items, labels }).collect();
                choose_k::ConsensusMatrix::build(n, &runs, &stop)
            }
            None => {
                let x = Matrix::new(n, p as usize, x.ok_or(HOST)?).map_err(code)?;
                let sets: Vec<Vec<u32>> = sets.into_iter().map(<[u32]>::to_vec).collect();
                choose_k::consensus_for_k(&x, k, &sets, &mut |run, x, k| who.labels(None, run, x, k), &stop)
            }
        }
        .map_err(|e| who.code(e))?;
        drop((items, begin));
        let spread = m.distribution(&stop).map_err(code)?;
        let (among, defined) = spread.ambiguous(Frac::new(a as u32, b as u32), Frac::new(c as u32, d as u32)).map_err(code)?;
        call.give_f64s(vec![among as f64, defined as f64, spread.undefined() as f64, spread.area_printed(), spread.area_step(), who.unfinished.get() as f64])?;
        call.give_u32s(spread.values().iter().map(|v| v.0.num as usize).collect())?;
        call.give_u32s(spread.values().iter().map(|v| v.0.den as usize).collect())?;
        call.give_f64s(spread.values().iter().map(|v| v.1 as f64).collect())?;
        drop(spread);
        if whole == 0.0 {
            return Ok(());
        }
        let end = choose_k::average_linkage(&m, k, &stop).map_err(code)?;
        let (clusters, each) = m.cluster_item(&end.labels, &stop).map_err(code)?;
        let (mut together, mut sampled) = (Vec::with_capacity(n * (n - 1) / 2), Vec::with_capacity(n * (n - 1) / 2));
        for i in 0..n {
            if stop() {
                return Err(STOPPED);
            }
            for j in i + 1..n {
                let (t, s) = m.get(i, j).unwrap_or((0, 0));
                together.push(t);
                sampled.push(s);
            }
        }
        for v in [together, sampled, end.labels] {
            let size = v.len();
            call.give(Array::U32(v), &[size])?;
        }
        call.give(Array::U32(end.merges.iter().flat_map(|m| [m.a as u32, m.b as u32]).collect()), &[end.merges.len(), 2])?;
        call.give_f64s(end.merges.iter().map(|m| m.height.unwrap_or(f64::NAN)).collect())?;
        call.give_f64s(clusters.iter().map(nan).collect())?;
        let mut all = Vec::with_capacity(n * k);
        all.extend(each.iter().flatten().map(nan));
        call.give(Array::F64(all), &[n, k])?;
        call.give_f64s(vec![end.undefined_merges as f64, u32::from(end.exact) as f64])
    },
};

/// The ambiguity for several k on the data and on reference data without clusters, with the same resamples.  Arrays: the
/// data, the resamples' items and where each begins (as above), the list of k.  Numbers: n, p, the largest k, the thresholds (four),
/// the number of reference sets, their box (as above), the largest resample, k-means' starts and most iterations, 1 for
/// the clusterer's two functions.  It draws as the gap statistic does: k-means' numbers for the data, by k and resample, then for each
/// set its entries and k-means' numbers.
/// Results: for each k the ambiguous pairs; those of the reference sets, a row for each k; how many of these are at most the
/// data's; [defined pairs, runs of k-means that did not converge].
pub const CALIBRATE: Kernel = Kernel {
    name: "choose-k-calibrate",
    what: "Consensus clustering of reference data",
    // (besides: the resample's rows, two arrays like the data, the summaries of every k twice, and 24 for each k and set, in lists that
    // double)
    need: |x, len| {
        let (&[n, p, k, _, _, _, _, b, scheme, m, _, _, called], &[_, total, starts, ks]) = (x, len) else { return Need::default() };
        let (pairs, runs) = (n * (n - 1.0) / 2.0, starts - 1.0);
        let v = values(pairs, runs);
        let results = 8.0 * ks * (b + 2.0) + 64.0;
        Need {
            work: matrix(n, runs, total, m, k) + reference(n, p, scheme) + 16.0 * n * p + 8.0 * m * p + clustering(m, p, k, called) + ks * (2.0 * 48.0 * v + 512.0 + 48.0 * (b + 4.0)) + results,
            largest: (8.0 * p * n.max(m)).max(if scheme == 0.0 { 0.0 } else { factor(n, p) }).max(8.0 * k * p).max(8.0 * total).max(planes(n, runs, k)).max(counts(runs) / 2.0 * pairs)
                .max(table(v, runs)).max(48.0 * v).max(48.0 * n.max(runs)).max(32.0 * b.max(4.0)).max(256.0 * ks).max(results),
            results: results.max(called * 8.0 * m * (p + 1.0)),
        }
    },
    run: |call| {
        let [n, p, _, a, b, c, d, sets, box_, _, starts, max_iter, called] = call.numbers()?;
        let x = Matrix::new(n as usize, p as usize, call.f64s(0)?).map_err(code)?;
        let (items, begin) = (call.u32s(1)?, call.u32s(2)?);
        let resamples: Vec<Vec<u32>> = parts(&items, &begin)?.into_iter().map(<[u32]>::to_vec).collect();
        drop((items, begin));
        let ks: Vec<usize> = call.u32s(3)?.iter().map(|&k| k as usize).collect();
        let who = Clusterer::new(called, starts, max_iter);
        let limits = (Frac::new(a as u32, b as u32), Frac::new(c as u32, d as u32));
        let mut cluster = |set: Option<usize>, run: usize, x: &Matrix, k: usize| who.labels(set, run, x, k);
        let all = choose_k::calibrate(&x, &ks, &resamples, limits, sets as usize, scheme(box_), &mut cluster, &mut draw, &stop).map_err(|e| who.code(e))?;
        call.give_f64s(all.iter().map(|c| c.observed.0 as f64).collect())?;
        call.give(Array::F64(all.iter().flat_map(|c| c.null.iter().map(|v| v.0 as f64)).collect()), &[ks.len(), sets as usize])?;
        call.give_u32s(all.iter().map(|c| c.at_most_observed).collect())?;
        call.give_f64s(vec![all.first().map_or(0.0, |c| c.observed.1 as f64), who.unfinished.get() as f64])
    },
};

/// The paper's Delta(k), from the areas for k = 2, 3 ...  Array: the areas.  Numbers: 1 for the change from k - 1 to k (0: from k to
/// k + 1, as printed), 1 for the largest area so far in place of the last.  Result: NaN where there is none.
pub const DELTA: Kernel = Kernel {
    name: "choose-k-delta",
    what: "The change of the consensus areas",
    need: |_, len| {
        let n: f64 = len.iter().sum();
        Need { work: 32.0 * n + 64.0, largest: 16.0 * n, results: 8.0 * n }
    },
    run: |call| {
        let [shifted, running] = call.numbers()?;
        let index = if shifted != 0.0 { choose_k::DeltaIndex::Shifted } else { choose_k::DeltaIndex::AsPrinted };
        let areas = call.f64s(0)?;
        call.give_f64s(choose_k::delta(&areas, index, running != 0.0).iter().map(|d| d.unwrap_or(f64::NAN)).collect())
    },
};
