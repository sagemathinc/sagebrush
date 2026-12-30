//! Linear programs by an interior point method (engine/algo-linprog-ipm), for lib/_packs/linprog_ipm.py.
//!
//! Both kernels take the program min c'x, rl <= A x <= ru, l <= x <= u as the arrays 0 to 7: A by columns (their starts and
//! the row numbers, uint32; the values), c, rl, ru, l, u; and first the numbers m and n.

use algohost::*;
use sagebrush_lp_ipm as lp;
use std::cell::Cell;

fn code(e: lp::Error) -> i32 {
    use lp::Error::*;
    match e {
        Cancelled => STOPPED,
        TooLarge => own(0),
        Shape(_) => own(1),
        NotFinite(_) => own(2),
        Bounds(..) => own(3),
        Option(_) => own(4),
    }
}

/// The caller's time is over.
pub(crate) const LATE: i32 = own(5);

fn program(call: &mut Call, m: f64, n: f64) -> Result<lp::Lp, i32> {
    let whole = |v: Vec<u32>| -> Vec<usize> { v.into_iter().map(|i| i as usize).collect() };
    let (ptr, row) = (whole(call.u32s(0)?), whole(call.u32s(1)?));
    let [val, c, rl, ru, l, u] = [call.f64s(2)?, call.f64s(3)?, call.f64s(4)?, call.f64s(5)?, call.f64s(6)?, call.f64s(7)?];
    Ok(lp::Lp { m: m as usize, n: n as usize, ptr, row, val, c, rl, ru, l, u })
}

/// Whether to stop: the host asks, or (`timed`) the caller's function 0 says that their time is over, which `late` keeps.
pub(crate) fn over(timed: f64, late: &Cell<bool>) -> bool {
    if stop() {
        return true;
    }
    let mut now = [0.0];
    if timed != 0.0 {
        if callback(0, &[0.0], 1, &mut now).is_none() {
            return true;
        }
        late.set(now[0] != 0.0);
    }
    late.get()
}

/// What `solve` and `cost` take beside the arrays and what `Options::memory` counts, in bytes (a usize has 4).
///
/// The largest program they work on is the auxiliary one of SPEC.md, "Method", 10, with its slacks: Z = nnz + 3 m entries in
/// N = n + 3 m columns.  An array that grows by pushing has up to twice its length.
/// - All the time: the caller's program 12 Z + 28 N + 16 m, the first run's answer 24 N + 16 m, the auxiliary program
///   24 Z + 56 N + 16 m, its scaled form 24 Z + 68 N + 20 m.
/// - In the analysis: the sparse columns 24 Z + 8 N; and first the ordering, 12 Z + 45 N + 110 m, then the star graph and
///   A renumbered, 32 Z + 12 N + 60 m.
/// - In an iteration: A renumbered 24 Z + 4 N; five vectors of N numbers in each of three points, twelve in a step and three
///   in a linear system, 240 N; two iterates in the caller's units and what measuring one takes, 40 N; 270 m.
///
/// Together at most 116 Z in the analysis, and 84 Z + 460 N + 340 m in an iteration.  A tenth more, and four
/// pages, are for the heap's own.
fn linear(m: f64, n: f64, nnz: f64) -> f64 {
    let (cols, entries) = (n + 3.0 * m, nnz + 3.0 * m);
    1.1 * (116.0 * entries + 460.0 * cols + 340.0 * m) + 262144.0
}

/// What `solve` would take.  Result: [bytes for its factor, multiplications of one factorisation].
pub const COST: Kernel = Kernel {
    name: "ipm-cost",
    what: "a linear program",
    need: |x, len| {
        let (&[m, n], &[_, nnz, ..]) = (x, len) else { return Need::default() };
        Need { work: linear(m, n, nnz), largest: 16.0 * (n + nnz + 3.0 * m) + 65536.0, results: 16.0 }
    },
    run: |call| {
        let [m, n] = call.numbers()?;
        let p = program(call, m, n)?;
        let (bytes, work) = lp::cost(&p, &stop).map_err(code)?;
        call.give_f64s(vec![bytes as f64, work])
    },
};

/// Solve.  The factor counts twice: what a first run gives back is in pieces that hold the small arrays of the next one, so
/// the next factor may not fit there.
///
/// Numbers: m, n, eps, the most iterations of a run, the bytes for the factor (from `ipm-cost`; 0: as for a full
/// one), 1 if there is a function that says whether the caller's time is over (it gives one number).  Results: [status (0
/// optimal, 1 infeasible, 2 the dual is, 3 none), iterations, the largest relative residual, and if
/// it is infeasible the size up to which no x is feasible], x, y (of an infeasible program the multipliers that prove it), z.
pub const SOLVE: Kernel = Kernel {
    name: "ipm",
    what: "a linear program",
    need: |x, len| {
        let (&[m, n, _, _, bytes, _], &[_, nnz, ..]) = (x, len) else { return Need::default() };
        let factor = if bytes > 0.0 { bytes } else { lp::full_memory(m as usize) as f64 };
        Need { work: linear(m, n, nnz) + 2.0 * factor, largest: factor.max(16.0 * (n + nnz + 3.0 * m)) + 65536.0, results: 16.0 * n + 8.0 * m + 32.0 }
    },
    run: |call| {
        let [m, n, eps, max_iter, bytes, timed] = call.numbers()?;
        let p = program(call, m, n)?;
        let memory = if bytes > 0.0 { bytes as usize } else { lp::full_memory(p.m) };
        let late = Cell::new(false);
        let cancel = || over(timed, &late);
        let s = lp::solve(&p, &lp::Options { eps, max_iter: max_iter as usize, memory }, &cancel).map_err(|e| if late.get() { LATE } else { code(e) })?;
        let (status, radius, y) = match s.status {
            lp::Status::Optimal => (0.0, 0.0, s.y),
            lp::Status::PrimalInfeasible => {
                let sure = lp::farkas(&p, &s.certificate);
                (1.0, sure.value / sure.residual, s.certificate)
            }
            lp::Status::DualInfeasible => (2.0, 0.0, s.y),
            lp::Status::Numerical => (3.0, 0.0, s.y),
        };
        drop(p);
        call.give_f64s(vec![status, s.iterations as f64, s.measures.worst(), radius])?;
        call.give_f64s(s.x)?;
        call.give_f64s(y)?;
        call.give_f64s(s.z)
    },
};
