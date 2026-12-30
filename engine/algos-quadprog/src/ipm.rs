//! Convex quadratic programs by an interior point method (engine/algo-quadprog-ipm), for lib/_packs/quadprog_ipm.py.
//!
//! Minimize x'Px/2 + q'x with rl <= Ax <= ru and l <= x <= u.  How much memory the factorisation takes depends on the
//! pattern of P and A, not only on how many entries they have.  So there are two kernels: `ipm-needs` counts it, in memory
//! proportional to the entries, and `ipm` solves the problem and is told that count.

use algohost::*;
use qp_ipm::{Certificate, Csc, Error, Options, Problem, Status};

fn code(e: Error) -> i32 {
    use Error::*;
    match e {
        TooLarge(_) => MEMORY,
        Range(_) => own(0),
        NotFinite(_) => own(1),
        BadRow(_) => own(2),
        BadColumn(_) => own(3),
        Size(_) | Structure(_) | Duplicate { .. } | NotSymmetric { .. } | BadOption(_) => HOST,
    }
}

/// Arrays 0 to 10: the upper triangle of P and then A by compressed columns (values, column starts, row indices), q, rl, ru, l, u.
fn problem(call: &mut Call) -> Result<Problem, i32> {
    let mut matrix = |i: usize| {
        let whole = |v: Vec<u32>| v.into_iter().map(|k| k as usize).collect::<Vec<usize>>();
        Ok::<Csc, i32>(Csc { nrows: 0, ncols: 0, values: call.f64s(i)?, colptr: whole(call.u32s(i + 1)?), rowind: whole(call.u32s(i + 2)?) })
    };
    let (p, a) = (matrix(0)?, matrix(3)?);
    let [q, rl, ru, l, u] = [call.f64s(6)?, call.f64s(7)?, call.f64s(8)?, call.f64s(9)?, call.f64s(10)?];
    let (n, m) = (q.len(), rl.len());
    Ok(Problem { p: Csc { nrows: n, ncols: n, ..p }, a: Csc { nrows: m, ncols: n, ..a }, q, rl, ru, l, u })
}

/// The bytes beside the factor, from the arrays' lengths: `each` for each pivot and `entry` for each entry of the program that is
/// worked on, the largest of three: the problem itself, and the two auxiliary ones that look for a proof that there is no optimum
/// (engine/algo-quadprog-ipm/src/ipm.rs: `elastic` has 2 m columns more with an entry each, `steepest` has the rows of P besides).
fn linear(len: &[f64], each: f64, entry: f64) -> f64 {
    let &[p, _, _, a, _, _, n, m, _, _, _] = len else { return 0.0 };
    let main = each * (n + m) + entry * (p + a);
    let elastic = each * (n + 3.0 * m) + (entry + 24.0) * (a + 2.0 * m);
    let steepest = each * (2.0 * n + m) + (entry + 24.0) * (a + 2.0 * p);
    // the checked copy of the data (its lists double: 24 for an entry), the units and the first run's answer
    24.0 * (p + a) + 200.0 * (n + m) + main.max(elastic).max(steepest) + 600e3
}

/// What the factorisations take.  Arrays: the problem.  Number: tol.  Result: numbers and row indices for the problem
/// itself, and the same for the auxiliary programs too.
pub const NEEDS: Kernel = Kernel {
    name: "ipm-needs",
    what: "Quadratic programming",
    // An entry (80): the reduced problem, the entry's position in K, its two neighbours, and the quotient graph of the ordering,
    // whose three kinds of lists hold no more than those neighbours together, but double.  A pivot (400): the reduced problem's
    // vectors, the ends of those lists and the ordering's own.  Not all of it is held at once: of some 5000 random problems of
    // every shape none used more than 0.6 of this.
    need: |_, len| Need { work: linear(len, 400.0, 80.0), largest: 16.0 * len.iter().fold(0.0, |a, &b| b.max(a)), results: 32.0 },
    run: |call| {
        let [tol] = call.numbers()?;
        let pr = problem(call)?;
        match qp_ipm::needs(&pr, &Options { tol, cancel: Some(&stop), ..Options::default() }).map_err(code)? {
            None => Err(STOPPED),
            Some(k) => call.give_f64s([k.numbers, k.rows, k.all_numbers, k.all_rows].map(|v| v as f64).to_vec()),
        }
    },
};

/// Solve a problem.  Arrays: the problem.  Numbers: tol, the most iterations of a run, and from `ipm-needs` the numbers that
/// a factorisation may hold and the row indices of all.  Results: x, y, z (y >= 0 at a row's lower side, <= 0 at its upper
/// one, z likewise for the bounds), [status, objective, gap, largest violation of a row, largest entry of Px + q - A'y - z,
/// iterations, and of the proof: its margin, defect or value, and its radius], the proof's vectors (y and z, or a direction and
/// nothing, or nothing twice).
pub const SOLVE: Kernel = Kernel {
    name: "ipm",
    what: "Quadratic programming",
    // An entry (80): the ordering's (above), given back before the values of K and their places (20) are made.  A pivot (600): the
    // iterates, four directions, their residuals and the 14 vectors of a GMRES cycle.  Then the factor and the stack of updates (the
    // count); the fronts' rows, whose lists double, and their places in the parent's (12 an index); the packed block of the
    // dense kernel, 48 columns of the largest front, no more than the factor, which doubles.  Of the same random problems none
    // used more than 0.91 of this.
    need: |x, len| {
        let (&[_, _, numbers, rows], &[_, _, _, _, _, _, n, m, ..]) = (x, len) else { return Need::default() };
        let pack = 3.0 * (8.0 * numbers).min(384.0 * (2.0 * n + 3.0 * m));
        Need {
            work: linear(len, 600.0, 80.0) + 8.0 * numbers + 12.0 * rows + pack,
            largest: (8.0 * numbers).max(16.0 * len.iter().fold(0.0, |a, &b| b.max(a))),
            results: 8.0 * (3.0 * n + 2.0 * m) + 64.0,
        }
    },
    run: |call| {
        let [tol, max_iter, numbers, _] = call.numbers()?;
        let pr = problem(call)?;
        let options = Options { tol, max_iter: max_iter as usize, max_factor_entries: numbers as usize, cancel: Some(&stop) };
        let s = qp_ipm::solve(&pr, &options).map_err(code)?;
        let status = match s.status {
            Status::Optimal => 0.0,
            Status::PrimalInfeasible => 1.0,
            Status::InfeasibleWithin => 2.0,
            Status::DualInfeasible => 3.0,
            Status::NearUnbounded => 4.0,
            Status::NotConvex => 5.0,
            Status::IterationLimit => 6.0,
            Status::Numerical => 7.0,
            Status::Cancelled => return Err(STOPPED),
        };
        let (value, radius, first, second) = match s.certificate {
            Certificate::None => (f64::NAN, f64::NAN, Vec::new(), Vec::new()),
            Certificate::Farkas { y, z, margin, radius } => (margin, radius, y, z),
            Certificate::Ray { d, defect } => (defect, f64::NAN, d, Vec::new()),
            Certificate::Negative { v, value } => (value, f64::NAN, v, Vec::new()),
        };
        call.give_f64s(s.x)?;
        call.give_f64s(s.y)?;
        call.give_f64s(s.z)?;
        call.give_f64s(vec![status, s.objective, s.gap, s.primal_residual, s.dual_residual, s.iterations as f64, value, radius])?;
        call.give_f64s(first)?;
        call.give_f64s(second)
    },
};
