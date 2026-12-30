//! Semidefinite programs (engine/algo-cones-sdp-ipm), for lib/_packs/cones_sdp_ipm.py.

use algohost::*;
use nu_cone_sdp_ipm::{solve, Block, Certificate, Entry, Error, Options, Problem, Status};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::OutOfMemory => MEMORY,
        Error::Empty => own(0),
        Error::BadIndex { .. } => own(1),
        Error::NotFinite { .. } => own(2),
        Error::OutOfRange { .. } => own(3),
        Error::Unsymmetric { .. } => own(4),
        Error::Duplicate { .. } => own(5),
        Error::BadArgument(_) => own(6),
        // (no cap is set, so this is a block above MAX_BLOCK)
        Error::Memory { .. } => own(7),
        // (a result of its own, below)
        Error::Dependent { .. } | Error::Syntax { .. } | Error::Internal => own(8),
    }
}

/// Minimise <C, X> with <A_i, X> = b_i and X psd, and maximise b'y with S = C - sum y_i A_i psd.
/// Arrays: the orders of the blocks, 1 for each block that is diagonal (both uint32), b, and of each element its matrix (0 for C,
/// i for A_i), block, row, column (uint32) and value, an element off the diagonal once.  Sorted by matrix,
/// block, column and row, the one step that isn't polled, sorting them, is a single pass.  Numbers: how many b_i, the numbers in one of the block
/// matrices (n n for a block, n for a diagonal one), in the largest block, the tolerance, the most iterations (negative: no limit).
/// Results: [status (0 optimal, 1 not confirmed, 2 no X exists, 3 no y exists, 4 stalled, 5 most iterations), <C, X>, b'y,
/// the largest of the errors, iterations, 1 if status 2 is proved], y, X, S (block after block, by columns), and a y
/// proved to be strictly feasible or nothing.  Or, if A_i is a combination of those before it, [6, i, distance] alone.
pub const SOLVE: Kernel = Kernel {
    name: "sdp-ipm",
    what: "Semidefinite programming",
    // At most 24 block matrices are alive at once, in a step: C, X, S and their factors, the best iterate and the one to go back
    // to (2 each), an interior X, the residual, S^-1, X R, the predictor and its correction (3) make 16; the corrector has six
    // more in `direction`; a step has the new X and S with factors (4) after it, and a trial and its factor.  Beside them
    // six of the largest block: the Schur complement's four pieces, or the verified bound's six.
    // Two m x m matrices: the Gram matrix's factor, and the Schur complement or what the test for dependence keeps.
    // An element: first 24 bytes as an Entry, 32 checked, and 32 to sort them or up to 72 in a list that grows; later at most 48 and
    // 24 in the two copies of the data, 100 for its part of the Schur complement and 48 in a list that grows there, 48 for the bound.
    // A constraint: some fifty numbers, and its lists; a block: thirty vectors with what the allocator adds to each.
    // The product's scratch space: 2^18 numbers at most.
    need: |x, len| {
        let (&[m, cells, largest, ..], &[blocks, _, _, elements, ..]) = (x, len) else { return Need::default() };
        Need {
            work: 8.0 * (2.0 * m * m + 24.0 * cells + 6.0 * largest) + 300.0 * elements + 1200.0 * (m + blocks) + 2097152.0,
            largest: 8.0 * (m * m).max(2.0 * largest).max(cells).max(6.0 * elements),
            results: 16.0 * (cells + m) + 64.0,
        }
    },
    run: |call| {
        let [m, cells, largest, tolerance, most] = call.numbers()?;
        let (sizes, diagonal, b) = (call.u32s(0)?, call.u32s(1)?, call.f64s(2)?);
        if sizes.len() != diagonal.len() || b.len() as f64 != m {
            return Err(HOST);
        }
        let blocks: Vec<Block> = sizes.iter().zip(&diagonal).map(|(&n, &d)| if d != 0 { Block::Diag(n as usize) } else { Block::Dense(n as usize) }).collect();
        // (what `need` was told)
        let held = |k: &Block| if let Block::Dense(n) = *k { n as f64 * n as f64 } else { k.size() as f64 };
        if blocks.iter().map(held).sum::<f64>() != cells || blocks.iter().map(held).fold(0.0, f64::max) != largest {
            return Err(HOST);
        }
        let problem = {
            let [mat, block, row, col] = [call.u32s(3)?, call.u32s(4)?, call.u32s(5)?, call.u32s(6)?];
            let values = call.f64s(7)?;
            if [&mat, &block, &row, &col].iter().any(|v| v.len() != values.len()) {
                return Err(HOST);
            }
            let entries: Vec<Entry> = (0..values.len())
                .map(|i| Entry { mat: mat[i] as usize, block: block[i] as usize, row: row[i] as usize, col: col[i] as usize, value: values[i] })
                .collect();
            Problem::new(&blocks, &b, &entries).map_err(code)?
        };
        let options = Options { tolerance, max_iterations: if most < 0.0 { usize::MAX } else { most as usize }, ..Options::default() };
        let s = match solve(&problem, &options, &stop) {
            Err(Error::Dependent { index, distance }) => return call.give_f64s(vec![6.0, index as f64, distance]),
            other => other.map_err(code)?,
        };
        drop(problem);
        let status = match s.status {
            Status::Optimal => 0.0,
            Status::IllPosed => 1.0,
            Status::PrimalInfeasible => 2.0,
            Status::DualInfeasible => 3.0,
            Status::Stalled => 4.0,
            Status::IterationLimit => 5.0,
        };
        let e = &s.measures;
        let errors = [e.dimacs[0], e.dimacs[2], e.dimacs[4].abs(), e.dimacs[5].abs(), e.primal_residual, e.dual_residual];
        // (a NaN must not get lost in a maximum)
        let worst = errors.iter().fold(0.0f64, |w, &v| if v.is_nan() { f64::INFINITY } else { w.max(v) });
        let proved = matches!(s.certificate, Some(Certificate::Primal { proved: true, .. })) as u32 as f64;
        call.give_f64s(vec![status, s.primal_objective, s.dual_objective, worst, s.iterations as f64, proved])?;
        call.give_f64s(s.y)?;
        call.give_f64s(s.x.concat())?;
        call.give_f64s(s.s.concat())?;
        call.give_f64s(s.dual_interior.unwrap_or_default())
    },
};
