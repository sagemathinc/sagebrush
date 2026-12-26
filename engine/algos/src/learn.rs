//! The exports of k-means (engine/algo-kmeans), for scikit-learn's KMeans.

use algohost::*;

fn kmeans_code(e: kmeans::Error) -> i32 {
    use kmeans::Error::*;
    match e {
        Cancelled => STOPPED,
        OutOfMemory => MEMORY,
        Shape => OWN,
        NotFinite => OWN - 1,
        NoClusters => OWN - 2,
        TooFewPoints => OWN - 3,
        BadWeight => OWN - 4,
        ZeroWeight => OWN - 5,
        WeightRange => OWN - 6,
        BadOption => OWN - 7,
        BadDraw => OWN - 8,
        TooLarge => OWN - 9,
    }
}

/// The points of slots 0 (values), 1 and 2 (row starts and column indices, if sparse), given to `f`.
fn with_points(rows: usize, columns: usize, f: impl FnOnce(&kmeans::Points) -> i32) -> i32 {
    let held = take(0);
    let values = match &held {
        Some(Slot::F64(v)) => kmeans::Values::F64(v),
        Some(Slot::F32(v)) => kmeans::Values::F32(v),
        _ => return HOST,
    };
    match (usizes(1), u32s(2)) {
        (Some(starts), Some(indices)) => f(&kmeans::Points::Csr { starts: &starts, indices: &indices, values, columns }),
        _ => f(&kmeans::Points::Dense { values, rows, columns }),
    }
}

/// k-means of the points in slots 0 to 2, with the weights of slot 3 if there are any, from the centres in slot 4,
/// with scikit-learn's stop on equal labels (it centres dense data first: its caller does).  Slot 8: labels; slot 9: centres; slot 10: inertia and iterations.
#[no_mangle]
// SAFETY: an export of the kernel's wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_kmeans(rows: u32, columns: u32, k: u32, elkan: u32, max_iter: u32, tol: f64) -> i32 {
    let options = kmeans::Options {
        algorithm: if elkan == 1 { kmeans::Algorithm::Elkan } else { kmeans::Algorithm::Lloyd },
        max_iter,
        tol,
        center_columns: false,
        stop_on_equal_labels: true,
    };
    let weights = f64s(3);
    let Some(init) = f64s(4) else { return HOST };
    with_points(rows as usize, columns as usize, |p| match kmeans::kmeans(p, weights.as_deref(), &init, k as usize, &options, &mut stop) {
        Ok(fit) => {
            put(8, Slot::U32(fit.labels));
            put(9, Slot::F64(fit.centers));
            put(10, Slot::F64(vec![fit.inertia, fit.iterations as f64]));
            0
        }
        Err(e) => kmeans_code(e),
    })
}

/// The rows a k-means++ seeding chooses, in slot 8: slot 5 has the draws, the first centre's first.
#[no_mangle]
// SAFETY: an export of the kernel's wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_seeds(rows: u32, columns: u32, k: u32, trials: u32) -> i32 {
    let weights = f64s(3);
    let Some(draws) = f64s(5) else { return HOST };
    let Some((&first, draws)) = draws.split_first() else { return HOST };
    with_points(rows as usize, columns as usize, |p| match kmeans::plus_plus(p, weights.as_deref(), k as usize, trials as usize, first, draws, &mut stop) {
        Ok(chosen) => {
            put_labels(8, chosen);
            0
        }
        Err(e) => kmeans_code(e),
    })
}
