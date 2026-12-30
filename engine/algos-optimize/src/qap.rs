//! Quadratic assignment (engine/algo-optimize-qap), for lib/_packs/optimize_qap.py.

use algohost::*;
use qap::{FaqOptions, Start, TwoOptOptions};

fn code(e: qap::Error) -> i32 {
    use qap::Error::*;
    match e {
        Cancelled => STOPPED,
        Memory => MEMORY,
        Shape => own(0),
        NotFinite => own(1),
        TooLarge => own(2),
        PartialMatch => own(3),
        PartialGuess => own(4),
        Order => own(5),
        Start => own(6),
        NotBalanced => own(7),
        Option => own(8),
        Overflow => own(9),
    }
}

/// The pairs whose rows are array i and whose columns are the next one.
fn pairs(call: &mut Call, i: usize) -> Result<Vec<(usize, usize)>, i32> {
    let (rows, columns) = (call.u32s(i)?, call.u32s(i + 1)?);
    if rows.len() != columns.len() {
        return Err(HOST);
    }
    Ok(rows.into_iter().zip(columns).map(|(r, c)| (r as usize, c as usize)).collect())
}

fn order(call: &mut Call, i: usize) -> Result<Option<Vec<usize>>, i32> {
    Ok(call.u32s_or_none(i)?.map(|o| o.into_iter().map(|k| k as usize).collect()))
}

fn give(call: &mut Call, p: Vec<usize>, fun: f64, nit: f64) -> Result<(), i32> {
    call.give_u32s(p)?;
    call.give_f64s(vec![fun, nit])
}

/// The FAQ method.  Arrays: A and B, n x n; the matched rows and their columns (uint32); the start (the matrix, or uniform
/// numbers) or None; an order of the free columns (uint32) or None.  Numbers: n, 1 to maximize, the kind of start (0
/// barycenter, 1 the matrix, 2 uniforms to be balanced), the most iterations, tol.  Results: each row's column, [fun, nit].
pub const FAQ: Kernel = Kernel {
    name: "faq",
    what: "Quadratic assignment",
    // With m free rows, s matched, in float64 numbers.  While the free parts are cut out of the scaled A and B: those two
    // (2 n^2), the start, the four parts, the fixed part of the gradient (6 m^2) and two strips (2 s m).  Then A and B go, and
    // there come A P B', A' P B, the same for the corner, the gradient and a product (6 m^2).  These needn't fit where
    // A and B were, so all is counted.  Rows and columns: lists of indices, the balancing's and the assignment's vectors.
    need: |x, len| {
        let (&[n, ..], &[_, _, s, ..]) = (x, len) else { return Need::default() };
        let m = (n - s).max(0.0);
        Need { work: 8.0 * (2.0 * n * n + 12.0 * m * m + 2.0 * s * m) + 256.0 * n + 4096.0, largest: 8.0 * n * n + 16.0, results: 4.0 * n + 16.0 }
    },
    run: |call| {
        let [n, maximize, kind, max_iter, tol] = call.numbers()?;
        let (a, b, matched) = (call.f64s(0)?, call.f64s(1)?, pairs(call, 2)?);
        let (start, shuffle) = (call.f64s_or_none(4)?, order(call, 5)?);
        let options = FaqOptions {
            maximize: maximize != 0.0,
            partial_match: &matched,
            start: match (kind as u32, &start) {
                (0, None) => Start::Barycenter,
                (1, Some(p)) => Start::Given(p),
                (2, Some(u)) => Start::Uniforms(u),
                _ => return Err(HOST),
            },
            shuffle: shuffle.as_deref(),
            max_iter: max_iter as usize,
            tol,
        };
        let r = qap::faq(n as usize, &a, &b, &options, &mut stop).map_err(code)?;
        give(call, r.col_ind, r.fun, r.nit as f64)
    },
};

/// Local search by exchanges of two columns.  Arrays: A and B, n x n; the matched rows and their columns, the guessed rows and
/// theirs, the order in which the other rows take the columns left (uint32).  Numbers: n, 1 to maximize.  Results as above.
pub const TWO_OPT: Kernel = Kernel {
    name: "two_opt",
    what: "Quadratic assignment",
    // A, B(p, p) and their transposes, and once the scaled B beside them; lists of indices.
    need: |x, _| {
        let &[n, ..] = x else { return Need::default() };
        Need { work: 40.0 * n * n + 256.0 * n + 4096.0, largest: 8.0 * n * n + 16.0, results: 4.0 * n + 16.0 }
    },
    run: |call| {
        let [n, maximize] = call.numbers()?;
        let (a, b, matched, guess) = (call.f64s(0)?, call.f64s(1)?, pairs(call, 2)?, pairs(call, 4)?);
        let fill = order(call, 6)?;
        let options = TwoOptOptions {
            maximize: maximize != 0.0,
            partial_match: &matched,
            partial_guess: &guess,
            fill: fill.as_deref(),
            max_tests: None,
        };
        let r = qap::two_opt(n as usize, &a, &b, &options, &mut stop).map_err(code)?;
        give(call, r.col_ind, r.fun, r.nit as f64)
    },
};
