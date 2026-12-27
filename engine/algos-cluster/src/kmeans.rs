//! k-means (engine/algo-kmeans), for lib/sagebrush/kmeans.py.

use algohost::*;
use kmeans::{Algorithm, Options, Points, Values};

fn code(e: kmeans::Error) -> i32 {
    use kmeans::Error::*;
    match e {
        Cancelled => STOPPED,
        OutOfMemory => MEMORY,
        Shape => own(0),
        NotFinite => own(1),
        NoClusters => own(2),
        TooFewPoints => own(3),
        BadWeight => own(4),
        ZeroWeight => own(5),
        WeightRange => own(6),
        BadOption => own(7),
        BadDraw => own(8),
        TooLarge => own(9),
    }
}

/// The points of arrays 0 (values, float64 or float32), 1 and 2 (row starts and column indices, if sparse), given to `f`.
fn with_points<T>(call: &mut Call, rows: f64, columns: f64, f: impl FnOnce(&Points) -> Result<T, kmeans::Error>) -> Result<T, i32> {
    let held = call.array(0);
    let values = match &held {
        Some(Array::F64(v)) => Values::F64(v),
        Some(Array::F32(v)) => Values::F32(v),
        _ => return Err(HOST),
    };
    let (rows, columns) = (rows as usize, columns as usize);
    match (call.u32s_or_none(1)?, call.u32s_or_none(2)?) {
        (Some(starts), Some(indices)) => {
            let starts: Vec<usize> = starts.into_iter().map(|s| s as usize).collect();
            f(&Points::Csr { starts: &starts, indices: &indices, values, columns })
        }
        _ => f(&Points::Dense { values, rows, columns }),
    }
    .map_err(code)
}

/// k-means from given centres, with scikit-learn's stop on equal labels (it centres dense data first: its caller
/// does).  Arrays: the points (0 to 2, above), their weights or None, the centres.  Numbers: rows, columns, centres,
/// 1 for Elkan's algorithm, the most iterations, tol.  Results: labels, centres, [inertia, iterations].
pub const FIT: Kernel = Kernel {
    name: "kmeans",
    what: "k-means",
    // (engine/algo-kmeans/SPEC.md, section 11; the values as float64 besides)
    need: |x, len| {
        let (&[n, d, k, elkan, ..], &[values, _, _, weights, _]) = (x, len) else { return Need::default() };
        let bounds = if elkan == 1.0 { 8.0 * (n * k + n + k * k) } else { 0.0 };
        Need {
            work: 8.0 * (values + weights) + 44.0 * n + 56.0 * k * d + 100.0 * k + 32.0 * d + bounds,
            largest: (8.0 * values).max(8.0 * k * d).max(if elkan == 1.0 { 8.0 * k * n.max(k) } else { 0.0 }).max(8.0 * n),
            results: 8.0 * k * d + 4.0 * n,
        }
    },
    run: |call| {
        let [rows, columns, k, elkan, max_iter, tol] = call.numbers()?;
        let algorithm = if elkan == 1.0 { Algorithm::Elkan } else { Algorithm::Lloyd };
        let options = Options { algorithm, max_iter: max_iter as u32, tol, center_columns: false, stop_on_equal_labels: true };
        let (weights, init) = (call.f64s_or_none(3)?, call.f64s(4)?);
        let fit = with_points(call, rows, columns, |p| kmeans::kmeans(p, weights.as_deref(), &init, k as usize, &options, &mut stop))?;
        call.give(Array::U32(fit.labels), &[rows as usize])?;
        call.give(Array::F64(fit.centers), &[k as usize, columns as usize])?;
        call.give_f64s(vec![fit.inertia, fit.iterations as f64])
    },
};

/// The rows a k-means++ seeding chooses.  Arrays: the points and their weights as above, and the draws, the first
/// centre's first.  Numbers: rows, columns, centres, trials.  Result: the rows' numbers.
pub const SEEDS: Kernel = Kernel {
    name: "seeds",
    what: "k-means++ seeding",
    need: |x, len| {
        let (&[n, d, k, trials], &[values, _, _, weights, _]) = (x, len) else { return Need::default() };
        Need {
            work: 8.0 * (values + weights) + 36.0 * n + 32.0 * d + 20.0 * k + 56.0 * trials,
            largest: (8.0 * values).max(24.0 * trials).max(8.0 * n),
            results: 4.0 * k,
        }
    },
    run: |call| {
        let [rows, columns, k, trials] = call.numbers()?;
        let (weights, draws) = (call.f64s_or_none(3)?, call.f64s(4)?);
        let (&first, draws) = draws.split_first().ok_or(HOST)?;
        let chosen = with_points(call, rows, columns, |p| kmeans::plus_plus(p, weights.as_deref(), k as usize, trials as usize, first, draws, &mut stop))?;
        call.give_u32s(chosen)
    },
};
