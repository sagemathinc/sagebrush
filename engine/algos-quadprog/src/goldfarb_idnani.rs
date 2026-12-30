//! Strictly convex quadratic programs (engine/algo-quadprog-goldfarb-idnani), for lib/_packs/quadprog_goldfarb_idnani.py.

use algohost::*;
use goldfarb_idnani::{solve, Columns, Hessian, Options, Problem, Status};

fn code(e: goldfarb_idnani::Error) -> i32 {
    use goldfarb_idnani::Error::*;
    match e {
        Cancelled => STOPPED,
        Dimension | Sparse => HOST,
        NotFinite => own(0),
        Range => own(1),
        NotSymmetric { .. } => own(2),
        NotPositiveDefinite { .. } => own(3),
        TooLarge => own(4),
        _ => HOST, // (the enum may grow)
    }
}

/// Minimise x'Gx / 2 - a'x with c_i'x = b_i for the first `me` constraints and c_i'x >= b_i for the others.
/// Arrays: G (n x n), a, the values of C, one constraint after the other, their column starts and row numbers (None: C is
/// dense), b.  Numbers: n, me, the most constraints to add or drop (below 0: the pack's default).  Results: x, one
/// multiplier per constraint, the working set, the equations left out, w of an infeasible problem (else empty), and
/// [status, objective, added, dropped, violation, stationarity, gap, gap_ratio, sensitivity, radius].
///
/// `need`, with n unknowns, m constraints, z stored entries and k = min(n, m), the most a working set has, in bytes:
/// - n^2: while G is factored L and J0, 16 n^2; after that J0 and J, 16 n^2.  R: at most k columns, each made with at most
///   n entries, 8 k n.
/// - z: the row numbers as usize, 4 z (and the starts, 4 m).
/// - m, held through the call: six vectors of f64 (three norms, `across`, b, the sides), 48; three of flags, 3; the lists of constraints
///   put aside and of dependent equations grow by doubling, the old one beside the new and its predecessors' holes: 16 each.
///   Beside these one of: the candidates of a pricing, 16 each, by doubling, 64; the rows that failed the final check with
///   two copies, 24; the multipliers twice and w, 24.
/// - n: vectors of f64, pairs of words and accumulators (32 bytes), below 100 numbers for each unknown.
pub const SOLVE: Kernel = Kernel {
    name: "goldfarb-idnani",
    what: "a quadratic program",
    need: |x, len| {
        let (&[n, ..], &[_, _, z, starts, _, m]) = (x, len) else { return Need::default() };
        let k = n.min(m);
        Need {
            work: 16.0 * n * n + 8.0 * k * n + if starts > 0.0 { 4.0 * z } else { 0.0 } + 152.0 * m + 800.0 * n,
            largest: (8.0 * n * n).max(32.0 * m),
            results: 16.0 * n + 24.0 * m + 80.0,
        }
    },
    run: |call| {
        let [n, me, most] = call.numbers()?;
        let (n, me) = (n as usize, me as usize);
        let (g, a, values) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?);
        let usizes = |v: Vec<u32>| v.into_iter().map(|i| i as usize).collect::<Vec<_>>();
        let (starts, rows, b) = (call.u32s_or_none(3)?.map(usizes), call.u32s_or_none(4)?.map(usizes), call.f64s(5)?);
        let c = match (&starts, &rows) {
            (Some(colptr), Some(rowind)) => Columns::Csc { colptr, rowind, values: &values },
            _ => Columns::Dense(&values),
        };
        // (a number beyond usize becomes its largest)
        let options = Options { max_changes: (most >= 0.0).then_some(most as usize), cancel: Some(&stop) };
        let s = solve(n, Hessian::Matrix(&g), &Problem { a: &a, c, b: &b, me }, &options).map_err(code)?;
        let status = match s.status {
            Status::Optimal => 0.0,
            Status::Tolerable => 1.0,
            Status::Infeasible => 2.0,
            Status::Inaccurate => 3.0,
            Status::Limit => 4.0,
        };
        let (w, radius) = s.certificate.map_or((Vec::new(), 0.0), |c| (c.w, c.radius));
        call.give_f64s(s.x)?;
        call.give_f64s(s.u)?;
        call.give_u32s(s.active)?;
        call.give_u32s(s.dependent)?;
        call.give_f64s(w)?;
        call.give_f64s(vec![status, s.objective, s.added as f64, s.dropped as f64, s.violation, s.stationarity, s.gap, s.gap_ratio, s.sensitivity, radius])
    },
};
