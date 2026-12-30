//! From an approximate optimal pair of a linear program to an optimal basis (engine/algo-linprog-crossover), for
//! lib/_packs/linprog_crossover.py.

use crate::ipm::{over, LATE};
use algohost::*;
use lp_crossover::{crossover, Crossover, Error, Options, Problem, Reason, Status};
use std::cell::Cell;

/// The basis needs more numbers than the call allowed for: the Python file asks again with room for more.
const MORE: i32 = own(0);
/// More rows than the factorisation takes.
const ROWS: i32 = own(1);
/// A sum of the pair given, or of every basis tried, is beyond the doubles.
const RANGE: i32 = own(2);

/// The numbers HiGHS gives a basis' statuses.
fn number(s: &Status) -> u8 {
    match s {
        Status::Lower => 0,
        Status::Basic => 1,
        Status::Upper => 2,
        Status::Free => 3,
    }
}

/// The crossover.  Arrays: the matrix by columns (starts and rows as uint32, values), the costs, the rows' lower and upper
/// bounds, the columns', and the pair x, y.  Numbers: rows, columns, tol, the clean-up's most pivots (negative: no limit), far_share, the most numbers of a basis or its factors, 1 if there is a function that
/// says whether the caller's time is over (it gives one number).  Results: the statuses of columns and rows, x, Ax, y,
/// c - A'y, and [0 or why there is no optimal basis (1 to 4), c'x, c'x of the pair, the violations of primal and dual, the
/// share of the clean-up, primal pushes and pivots, dual pushes and pivots, pivots of the clean-up].
pub const CROSSOVER: Kernel = Kernel {
    name: "crossover",
    what: "The crossover to a basis",
    // With z entries in A, E the most numbers of the factors and B <= min(E, z + m) those of a basis, in bytes (usize has 4):
    // * the program, copied (12 z), and scaled, by columns and by rows (24 z); while it is made, lists that double (36 z);
    // * a column or a row has 13 numbers of 8 bytes in the working state, 34 bytes in each of two results, and up to 100 in
    //   lists for sorting: 300;
    // * factors in use: a basis and U are held twice, by columns and by rows, 12 bytes an entry, in arenas that may be 4
    //   times what lives in them, in a vector twice as long: 192 (B + U); L 24, the updates' rows 36, and 32 for an arena
    //   that moves: 224 E;
    // * or factors in the making, which is less: 48 B, and 200 E for the lists of the elimination, U and L held once more
    //   and an earlier attempt.  The old factors are given back before;
    // * for each row 12 lists' heads, two lists of the elimination with room for 16 entries more than they have, the second
    //   look's 7 and the solves' 10 vectors, and an entering column: 1500.
    need: |x, len| {
        let (&[m, n, _, _, _, e, _], &[_, z, ..]) = (x, len) else { return Need::default() };
        let basis = e.min(z + m);
        Need {
            work: 76.0 * z + 304.0 * n + 1500.0 * m + 192.0 * basis + 224.0 * e,
            largest: (16.0 * z).max(64.0 * (e + m)).max(16.0 * (n + m)),
            results: 17.0 * (n + m) + 88.0,
        }
    },
    run: |call| {
        let [rows, columns, tol, most, far_share, entries, timed] = call.numbers()?;
        let (m, n) = (rows as usize, columns as usize);
        let problem = {
            let sizes = |v: Vec<u32>| v.into_iter().map(|i| i as usize).collect::<Vec<usize>>();
            let (ptr, row, val) = (sizes(call.u32s(0)?), sizes(call.u32s(1)?), call.f64s(2)?);
            let (c, rl, ru, l, u) = (call.f64s(3)?, call.f64s(4)?, call.f64s(5)?, call.f64s(6)?, call.f64s(7)?);
            if stop() {
                return Err(STOPPED);
            }
            Problem::new(m, n, &ptr, &row, &val, &c, &rl, &ru, &l, &u).map_err(|e| match e {
                Error::TooLarge { .. } => ROWS,
                _ => HOST,
            })?
        };
        let (x, y) = (call.f64s(8)?, call.f64s(9)?);
        let options = Options { tol, max_cleanup: (most >= 0.0).then_some(most as usize), far_share, max_entries: entries as usize };
        let late = Cell::new(false);
        let (why, r): (f64, Box<Crossover>) = match crossover(&problem, &x, &y, &options, &|| over(timed, &late)) {
            Ok(r) => (0.0, Box::new(r)),
            Err(Error::NotOptimal { reason, best }) => (
                match reason {
                    Reason::LooksInfeasible => 1.0,
                    Reason::LooksUnbounded => 2.0,
                    Reason::PivotLimit => 3.0,
                    Reason::Numerical => 4.0,
                },
                best,
            ),
            Err(Error::Cancelled) => return Err(if late.get() { LATE } else { STOPPED }),
            Err(Error::TooLarge { .. }) => return Err(MORE),
            Err(Error::Overflow) => return Err(RANGE),
            Err(_) => return Err(HOST),
        };
        drop(problem);
        let r = *r;
        for s in [&r.cols, &r.rows] {
            call.give(Array::U8(s.iter().map(number).collect()), &[s.len()])?;
        }
        for v in [r.x, r.activity, r.y, r.z] {
            call.give_f64s(v)?;
        }
        let counts = [r.primal_pushes, r.primal_pivots, r.dual_pushes, r.dual_pivots, r.cleanup_pivots].map(|k| k as f64);
        call.give_f64s([&[why, r.objective, r.input_objective, r.primal_violation, r.dual_violation, r.cleanup_share], &counts[..]].concat())
    },
};
