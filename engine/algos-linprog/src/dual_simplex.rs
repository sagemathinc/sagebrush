//! The dual simplex method (engine/algo-linprog-dual-simplex), for lib/_packs/linprog_dual_simplex.py.

use algohost::*;
use lp_dual::{LpError, Options, Problem, Proof, Status, VarStatus};

/// The time is up, by the caller's clock.
const LATE: i32 = own(9);

fn code(e: LpError) -> i32 {
    use LpError::*;
    match e {
        Size(_) => own(0),
        ColPtr(_) => own(1),
        RowIndex(_) => own(2),
        Duplicate { .. } => own(3),
        NotFinite(..) => own(4),
        Bound(..) => own(5),
        Basis => own(6),
        Tolerance => own(7),
        Room => own(8),
        Stopped => STOPPED,
    }
}

fn wide(v: Vec<u32>) -> Vec<usize> {
    v.into_iter().map(|x| x as usize).collect()
}

/// Minimize c'x subject to rl <= A x <= ru and l <= x <= u.  Arrays: A by columns, the columns' starts and the entries' rows
/// (uint32) and values; c, rl, ru, l, u.  Numbers: the most iterations (negative: none), the primal and the dual tolerance, the bytes the
/// factors of a basis may take, 1 if there is a clock.  Function: the clock, not 0 when the time is up.
/// Results: x, the rows' multipliers y (of an infeasible problem those of its proof), z = c - A'y of the last basis, the places in the basis of the columns, then of the rows (uint8: 0 basic,
/// 1 at the lower bound, 2 at the upper one, 3 free), and [status (0 optimal, 1 infeasible, 2 infeasible within, 3 unbounded, 4 near unbounded, 5 iteration limit,
/// 6 numerical trouble), the objective, the iterations, the largest violation of a bound or row, the largest wrong multiplier, the
/// radius or the defect of the proof].
pub const SOLVE: Kernel = Kernel {
    name: "dual-simplex",
    what: "Linear programming",
    // In bytes, with 4 for a usize, for m rows, n columns, t = m + n and e entries.
    // Problem: the columns' starts and the entries' rows once more                                       4 n + 4 e
    // Scaled: A by columns and by rows (24 e + 4 n + 8 m), costs and bounds with the vector they come from (40 t), and
    //   while it is made the factors of rows and columns twice and the extremes of each                   40 t
    // Core: costs, bounds, x, d, tolerances, a ray, alpha, the bounds kept by `primal`, by `phase_one` and its point, Devex
    //   weights, states and ranks (190 t); the candidates of a ratio test and a group's picks, 32 bytes each, in vectors that
    //   grow by doubling (each up to twice its length, and the piece before it)                           190 t + 160 t
    //   by row: y, a proof, weights, infeasibilities, lists, six sparse vectors with their indices        220 m
    // Lu beside its lists: six times three arrays, orders, the search's stacks; while factoring its counts, places, buckets, maxima   260 m
    // Lu's lists: at most twice what they may take (`Room` in lu.rs)                                       2 room
    // the dense end of a factorisation: at most 3000 rows of as many numbers                               8 d (d + 4), d = min(m, 3000)
    // two answers and a proof in two forms, x, y, z, d each                                               64 t
    // exact sums, one for each row: 24 bytes and a vector of at most 40 parts, and never more than twice its products plus one;
    //   4 numbers at first, then doubled                                                                  80 m + min(64 e, 1100 m)
    need: |x, len| {
        let (&[_, _, _, room, _], &[_, e, _, n, m, ..]) = (x, len) else { return Need::default() };
        let (t, d) = (m + n, m.min(3000.0));
        Need {
            work: 494.0 * t + 4.0 * n + 28.0 * e + 570.0 * m + (64.0 * e).min(1100.0 * m) + 8.0 * d * (d + 4.0) + 2.0 * room,
            largest: (8.0 * e).max(64.0 * t).max(room),
            results: 17.0 * n + 9.0 * m,
        }
    },
    run: |call| {
        let [limit, primal_tol, dual_tol, room, clock] = call.numbers()?;
        let (colptr, rowind) = (wide(call.u32s(0)?), wide(call.u32s(1)?));
        let (values, c) = (call.f64s(2)?, call.f64s(3)?);
        let (rl, ru, l, u) = (call.f64s(4)?, call.f64s(5)?, call.f64s(6)?, call.f64s(7)?);
        let problem = Problem { m: rl.len(), n: c.len(), colptr, rowind, values, c, rl, ru, l, u };
        let options = Options {
            max_iterations: if limit < 0.0 { usize::MAX } else { limit as usize },
            primal_tol,
            dual_tol,
            room: room as usize,
            ..Options::default()
        };
        // (0, or the code of the reason to stop: once there is one it stays)
        let (mut why, mut polls) = (0, 0u32);
        let mut cancel = || {
            if why == 0 && stop() {
                why = STOPPED;
            }
            // (the clock is a call into Python: asked for at the first poll and then at each sixteenth)
            if why == 0 && clock != 0.0 && polls % 16 == 0 {
                let mut late = [0.0];
                if callback(0, &[0.0], 1, &mut late).is_none() {
                    why = STOPPED;
                } else if late[0] != 0.0 {
                    why = LATE;
                }
            }
            polls = polls.wrapping_add(1);
            why != 0
        };
        let solved = lp_dual::solve(&problem, &options, None, &mut cancel);
        let s = match solved {
            // (a stop in the last clean-up leaves the optimum found before it: an answer to a time limit, not to Stop)
            Ok(s) if why == 0 || (why == LATE && s.status == Status::Optimal) => s,
            _ if why != 0 => return Err(why),
            Ok(s) => s,
            Err(e) => return Err(code(e)),
        };
        let status = match s.status {
            Status::Optimal => 0.0,
            Status::Infeasible => 1.0,
            Status::InfeasibleWithin => 2.0,
            Status::Unbounded => 3.0,
            Status::NearUnbounded => 4.0,
            Status::Limit => 5.0,
            Status::Numerical => 6.0,
            Status::Cancelled => return Err(STOPPED),
        };
        let (proof, y) = match s.proof {
            Proof::Farkas { radius, y, .. } => (radius, y),
            Proof::Ray { defect, .. } => (defect, s.y),
            _ => (f64::INFINITY, s.y),
        };
        let place = |v: &VarStatus| match v {
            VarStatus::Basic => 0,
            VarStatus::AtLower => 1,
            VarStatus::AtUpper => 2,
            VarStatus::Free => 3,
        };
        let places: Vec<u8> = s.basis.cols.iter().chain(&s.basis.rows).map(place).collect();
        call.give_f64s(s.x)?;
        call.give_f64s(y)?;
        call.give_f64s(s.z)?;
        call.give(Array::U8(places), &[problem.n + problem.m])?;
        call.give_f64s(vec![status, s.objective, s.iterations as f64, s.residuals.primal, s.residuals.dual, proof])
    },
};
