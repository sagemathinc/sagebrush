//! k-medoids (engine/algo-medoids-kmedoids), for lib/_packs/medoids_kmedoids.py.

use algohost::*;
use kmedoids::{Clustering, Error, Metric, Problem, Start, Status, Values};

fn code(e: Error) -> i32 {
    use Error::*;
    match e {
        Cancelled => STOPPED,
        OutOfMemory => MEMORY,
        BadShape => own(0),
        BadK => own(1),
        NotFinite => own(2),
        Negative => own(3),
        Diagonal => own(4),
        BadIndex => own(5),
        Repeated => own(6),
        BadSample => own(7),
        TooLarge => own(8),
        Overflow => own(9),
        NodeLimit => own(10),
    }
}

fn indices(call: &mut Call, i: usize) -> Result<Option<Vec<usize>>, i32> {
    Ok(call.u32s_or_none(i)?.map(|v| v.into_iter().map(|x| x as usize).collect()))
}

/// The problem of arrays 0 (the matrix, or with d > 0 points of d coordinates) and 1 (weights or None), given to `f`.
fn with_problem<T>(call: &mut Call, n: f64, d: f64, metric: f64, f: impl FnOnce(&Problem) -> Result<T, Error>) -> Result<T, i32> {
    let mut matrix = call.f64s(0)?;
    if d > 0.0 {
        let metric = *[Metric::Euclidean, Metric::SquaredEuclidean, Metric::Manhattan, Metric::Chebyshev].get(metric as usize).ok_or(HOST)?;
        matrix = kmedoids::distances(&matrix, d as usize, metric, &mut stop).map_err(code)?;
    }
    let weights = call.f64s_or_none(1)?;
    // (a list of the swaps would have no bound on its memory; their number is what the caller gets)
    let p = Problem::new(Values::Float(&matrix), n as usize, weights.as_deref().map(Values::Float), &mut stop).map_err(code)?.list_swaps(0);
    f(&p).map_err(code)
}

/// The results of a clustering: labels, medoids, [cost, status, swaps, passes, `more`].
fn give(call: &mut Call, c: Clustering, more: f64) -> Result<(), i32> {
    let status = match c.status {
        Status::Evaluated => 0.0,
        Status::SwapOptimal => 1.0,
        Status::Stable => 2.0,
        Status::Optimal => 3.0,
        Status::Limit => 4.0,
    };
    let n = c.labels.len();
    call.give(Array::U32(c.labels), &[n])?;
    call.give_u32s(c.medoids)?;
    call.give_f64s(vec![c.td, status, c.swapped as f64, c.passes as f64, more])
}

/// A sum's bytes where the data are not known: the widest (68 words of 64 bits).
const SUM: f64 = 544.0;

/// The heap grows by whole pages, and by an array's size even where part of it is free already: a page for each array that
/// a call may grow by.
const ROUNDING: f64 = 24.0 * 65536.0;

/// What the pack holds for n points and k medoids beside the matrix (engine/algo-medoids-kmedoids/src/matrix.rs; usize has 4
/// bytes here).  Weights: 16 n.  BUILD: marks n, distances 8 n, a sum for each
/// point, medoids 4 k.  The state: medoids 4 k, marks n, two positions and two distances 24 n, two sums for each point
/// and one for each medoid.  The changes: a sum for each medoid.  Columns of a matrix that isn't symmetric: 16 of 8 n.  The
/// results: labels 4 n, medoids 4 k and 4 k again as uint32.  All of it as if held at once.
fn held(n: f64, k: f64) -> f64 {
    SUM * (3.0 * n + 2.0 * k) + 182.0 * n + 16.0 * k
}

/// The matrix the kernel makes itself, of points.
fn made(n: f64, d: f64) -> f64 {
    if d > 0.0 { 8.0 * n * n } else { 0.0 }
}

/// k-medoids.  Arrays: the matrix of costs (row: point, column: medoid) or the points; their weights or None; the first
/// medoids (uint32) or None for BUILD; for CLARA the samples one after the other and their lengths (uint32), else None.  Numbers: n; coordinates of a point, 0 for a matrix; metric (0
/// Euclidean, 1 its square, 2 Manhattan, 3 Chebyshev); method (0 FasterPAM, 1 FastPAM1, 2 alternation, 3 exact, 4 CLARA, 5 the
/// given medoids as they are); k; the most swaps, rounds or nodes (negative: no limit); the largest sample's length.
/// Results: as `give` says, `more` is CLARA's sample.
pub const FIT: Kernel = Kernel {
    name: "kmedoids",
    what: "k-medoids",
    // `held`, and by method.  Alternation: 4 n + 4 n + 4 (k + 1), marks n and a sum for each point.  The exact search:
    // 8 n (n + 1) and 8 n (k + 1), the set found and the current one.  CLARA: the samples again as lists (4 bytes each, and
    // 32 for a list), a matrix for the largest sample, its indices and weights, its own run (twice: the arrays of a larger
    // sample don't fit where those of a smaller one were), and the best clustering so far beside the current one.
    need: |x, len| {
        let (&[n, d, _, method, k, _, m], &[_, _, _, samples, lists]) = (x, len) else { return Need::default() };
        let matrix = made(n, d);
        let (more, one) = match method as u32 {
            2 => (SUM * n + 9.0 * n + 4.0 * (k + 1.0), 0.0),
            3 => (8.0 * n * (n + k + 2.0) + 8.0 * k, 8.0 * n * (n + 1.0)),
            4 => (8.0 * m * m + 40.0 * m + 2.0 * held(m, k) + 4.0 * (n + k) + 8.0 * samples + 40.0 * lists, 8.0 * m * m),
            _ => (0.0, 0.0),
        };
        Need {
            work: matrix + held(n, k) + more + 4.0 * k + ROUNDING,
            largest: matrix.max(one).max(SUM * n),
            results: 4.0 * (n + k) + 40.0,
        }
    },
    run: |call| {
        let [n, d, metric, method, k, max, _] = call.numbers()?;
        let max = if max < 0.0 { u64::MAX } else { max as u64 };
        let (first, samples, lengths) = (indices(call, 2)?, indices(call, 3)?, indices(call, 4)?);
        let start = first.as_deref().map_or(Start::Build(k as usize), Start::Given);
        let mut lists = Vec::new();
        if let (Some(all), Some(lengths)) = (&samples, lengths) {
            let mut rest = all.as_slice();
            for m in lengths {
                let (list, after) = rest.split_at_checked(m).ok_or(HOST)?;
                lists.push(list.to_vec());
                rest = after;
            }
        }
        let (sample, c) = with_problem(call, n, d, metric, |p| {
            Ok(match method as u32 {
                0 => (0, p.faster_pam(start, max, &mut stop)?),
                1 => (0, p.fast_pam1(start, max, &mut stop)?),
                2 => (0, p.alternate(start, max, &mut stop)?),
                3 => (0, p.exact(k as usize, max, &mut stop)?),
                4 => p.clara(k as usize, &lists, max, &mut stop)?,
                _ => (0, p.evaluate(first.as_deref().unwrap_or(&[]), &mut stop)?),
            })
        })?;
        give(call, c, sample as f64)
    },
};

/// The medoid gap 1 - d1/d2 of each point.  Arrays: the matrix or the points, the weights or None, the medoids.  Numbers: n,
/// coordinates, metric.  Results: the gaps, [their weighted mean, or NaN if all weights are 0].
pub const GAP: Kernel = Kernel {
    name: "kmedoids_gap",
    what: "The medoid gap",
    // `held`, and the gaps
    need: |x, len| {
        let (&[n, d, _], &[_, _, k]) = (x, len) else { return Need::default() };
        let matrix = made(n, d);
        Need { work: matrix + held(n, k) + 8.0 * n + ROUNDING, largest: matrix.max(SUM * n), results: 8.0 * n + 8.0 }
    },
    run: |call| {
        let [n, d, metric] = call.numbers()?;
        let medoids = indices(call, 2)?.ok_or(HOST)?;
        let g = with_problem(call, n, d, metric, |p| p.gap(&medoids, &mut stop))?;
        call.give_f64s(g.values)?;
        call.give_f64s(vec![g.mean.unwrap_or(f64::NAN)])
    },
};

/// The optimum for points on a line.  Arrays: the points and their weights or None.
/// Numbers: n, k, and the bits of the widest product of a distance and a weight, at least (it decides the bytes of a sum).
/// Results: as `give` says.
pub const LINE: Kernel = Kernel {
    name: "kmedoids_line",
    what: "k-medoids on a line",
    // (engine/algo-medoids-kmedoids/src/line.rs, and `limbs` in num.rs: 128, 384 or 4352 bits.)  Weights 16 n;
    // the order 4 n, and 4 n to merge; positions, two prefix sums and two rows of costs, a sum for each of n + 1
    // points; the table of cuts 4 k n; the runs that wait 16 * 66; the medoids 4 k twice, and with their places twice a sum and
    // 16 bytes; labels 4 n.
    need: |x, _| {
        let &[n, k, bits] = x else { return Need::default() };
        let bits = bits + (n + 1.0).log2().ceil() + 4.0;
        let sum = if bits <= 128.0 { 16.0 } else if bits <= 384.0 { 48.0 } else { SUM };
        Need {
            work: 32.0 * n + 5.0 * sum * (n + 1.0) + 4.0 * k * n + 2.0 * k * (sum + 16.0) + 12.0 * k + 2048.0 + ROUNDING,
            largest: (4.0 * k * n).max(sum * (n + 1.0)).max(16.0 * n).max((sum + 16.0) * k),
            results: 4.0 * (n + k) + 40.0,
        }
    },
    run: |call| {
        let [_, k, _] = call.numbers()?;
        let (x, weights) = (call.f64s(0)?, call.f64s_or_none(1)?);
        let c = kmedoids::line(Values::Float(&x), weights.as_deref().map(Values::Float), k as usize, &mut stop).map_err(code)?;
        give(call, c, 0.0)
    },
};
