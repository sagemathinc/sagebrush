//! Least squares with bounds on the variables (engine/algo-bounded-nnls-bvls), for lib/_packs/bounded_nnls_bvls.py.

use algohost::*;
use nnls_bvls::{Matrix, Options, Prepared, State, Status};

fn code(e: nnls_bvls::Error) -> i32 {
    use nnls_bvls::Error::*;
    match e {
        Cancelled => STOPPED,
        Dimension | Sparse => HOST,
        NotFinite => own(0),
        Bounds(_) => own(1),
        TooLarge => own(2),
        Range => own(3),
    }
}

/// The x that minimises ||A x - b|| with l <= x <= u.  Arrays: A's values by columns, its column starts and row numbers if
/// it is sparse, b, l, u (None and None: x >= 0).  Numbers: rows, columns, the most variables to be freed (-1: no limit), the
/// most that may be free at once (their orthogonal factor has that many columns, also for a sparse A).  Results: x, b - A x,
/// the gradient A'(A x - b), where each x_j is (0 inside, 1 at l, 2 at u, 3 where they are equal), how far each may be from
/// the minimiser, [||b - A x||, status, variables freed, 1 if there is shown to be one minimiser].
/// Status: 0 and 1 optimal, 2 not shown to be, 3 the limit, 4 more would have to be free at once.
pub const BVLS: Kernel = Kernel {
    name: "nnls-bvls",
    what: "least squares with bounds",
    // k columns may be free at once.  Beside the arrays given: the scaled copy of A (`Scaled`: values, and for a sparse A row numbers
    // and column starts, these also as usize) and what tells its duplicates (4 m); the orthogonal factor, all its room
    // reserved at once, and one copy of it of up to 12.5e6 numbers (`Direct::keep`); its triangle, whose columns may each
    // have room for k numbers, and two exact copies of that (`keep`, `unique`), a list of three words and the heap's own for each
    // column.  Vectors of m doubles: at most 27 at once, in the second certificate of `run` (the point there and the residuals of
    // both certificates, w as a pair four times, and the solver's four of its own); 32 are counted.  Of n: at most 75, in
    // `unique` (with lists that grow by doubling, three times each).
    need: |x, len| {
        let (&[m, n, _, free], &[values, starts, rows, ..]) = (x, len) else { return Need::default() };
        let k = free.min(m).min(n);
        let sparse = if starts > 0.0 { 8.0 * (rows + starts) } else { 0.0 };
        let (factor, triangle) = (8.0 * m * k, k * k);
        Need {
            work: 8.0 * values + sparse + factor + factor.min(1e8) + 16.0 * triangle + 160.0 * k + 256.0 * m + 600.0 * n + 4096.0,
            largest: factor.max(8.0 * values).max(16.0 * m).max(48.0 * n),
            results: 16.0 * m + 25.0 * n,
        }
    },
    run: |call| {
        let [rows, columns, most, free] = call.numbers()?;
        let (m, n) = (rows as usize, columns as usize);
        let values = call.f64s(0)?;
        let whole = |v: Vec<u32>| -> Vec<usize> { v.into_iter().map(|i| i as usize).collect() };
        let (starts, indices) = (call.u32s_or_none(1)?.map(whole), call.u32s_or_none(2)?.map(whole));
        let matrix = match (&starts, &indices) {
            (Some(colptr), Some(rowind)) => Matrix::Csc { rows: m, cols: n, colptr, rowind, values: &values },
            _ => Matrix::Dense { rows: m, cols: n, values: &values },
        };
        let prepared = Prepared::with(&matrix, Some(&stop)).map_err(code)?;
        drop((values, starts, indices));
        let b = call.f64s(3)?;
        let l = call.f64s_or_none(4)?.unwrap_or_else(|| vec![0.0; n]);
        let u = call.f64s_or_none(5)?.unwrap_or_else(|| vec![f64::INFINITY; n]);
        let options = Options {
            max_changes: (most >= 0.0).then_some(most as usize),
            cancel: Some(&stop),
            max_storage: (free < rows.min(columns)).then_some((free as usize).saturating_mul(m)),
        };
        let s = prepared.solve(&b, &l, &u, &options).map_err(code)?;
        let status = match s.status {
            Status::Optimal => 0.0,
            Status::OptimalBackward => 1.0,
            Status::Stalled => 2.0,
            Status::Limit => 3.0,
            Status::Storage => 4.0,
        };
        let place = |s: &State| match s {
            State::Free => 0,
            State::AtLower => 1,
            State::AtUpper => 2,
            State::Fixed => 3,
        };
        let places = s.state.iter().map(place).collect();
        call.give_f64s(s.x)?;
        call.give_f64s(s.residual)?;
        call.give_f64s(s.gradient)?;
        call.give(Array::U8(places), &[n])?;
        call.give_f64s(s.uncertainty)?;
        call.give_f64s(vec![s.residual_norm, status, s.iterations as f64, s.unique_shown as u8 as f64])
    },
};
