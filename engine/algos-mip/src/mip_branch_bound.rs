//! Mixed-integer linear programs (engine/algo-mip-mip-branch-bound), for lib/_packs/mip_mip_branch_bound.py.

use algohost::*;
use mip_bb::{MipError, Options, Problem, Status, Stop};

fn code(e: MipError) -> i32 {
    use mip_bb::MipError::*;
    match e {
        // (the Python file has looked at the lengths and the options)
        Size(_) | Gap | NoClock => HOST,
        Start(_) => own(0),
        CrossedCol(_) => own(1),
        CrossedRow(_) => own(2),
        NoInteger(_) => own(3),
        Lp(_) => own(4),
    }
}

/// The most bytes a call takes for a problem of m rows, n columns and z entries, `tree` being the option memory_limit.
///
/// 1. The factors of a basis (engine/algo-linprog-dual-simplex, lu.rs), k = min(m, n) structural columns at most.  In the
///    elimination a list of up to k entries moves to twice its room each time it is full, and what it leaves isn't used
///    again: 4 k + 8 entries a list, k lists of rows and k of columns, 12 bytes an entry.  A growing Vec holds three times
///    its numbers while it moves, and once more in what it moved from before: a factor of 4.  So 2 * 12 * 4 * 4 k^2 = 384 k^2.
///    The entries of L and U as triples of 16 bytes: 64 (k^2 + 2 z).  The dense end: 8 k^2.  L and U by rows and by columns:
///    72 k^2.  Then up to p = min(100 + m / 200, 2000) updates, each a new column of U, entries in its rows and a row eta,
///    in lists that grow in the same way: 48 (9 m p + 2 k^2 + 4 z).
/// 2. The vectors: the problem four times over (as given, the search's, that of `interior`, and scaled by columns and by
///    rows, growing), those of the simplex method (about 60 numbers a column or row, with its lists of candidates of 32
///    bytes), and three arrays of exact sums a row, of up to 64 numbers each.
/// 3. The tree: `tree` counts the nodes and what they own, without the room of the two growing Vecs (a factor of 4) and
///    without the allocator's 8 to 16 bytes a piece, up to 9 pieces a node: less than 8 times the count in all.
fn most(m: f64, n: f64, z: f64, tree: f64) -> f64 {
    let (k, p) = (m.min(n), (100.0 + m / 200.0).min(2000.0));
    let factors = 624.0 * k * k + 432.0 * m * p + 500.0 * z;
    let vectors = 700.0 * (n + m) + 1800.0 * m + 150.0 * z + 65536.0;
    factors + vectors + 8.0 * tree
}

/// Minimize c'x with rl <= Ax <= ru, l <= x <= u and integers where asked.  Arrays: A by columns (where each starts, one
/// more than there are, and the rows, uint32; the numbers), c, rl, ru, l, u, which variables are integers (uint8), a point
/// to start from or None.  Numbers: the gap's relative and absolute target, 1 for bounds that are theorems only, the most
/// nodes (negative: any number), the bytes of the tree (the pack's memory_limit), the most bytes for the whole call
/// (infinite: what `most` says; a number below that is a call which may run out of memory on its way), 1 if the function
/// is called: it answers 1 when the time is over.
/// Results: the best point (empty: none), and [status, objective, violation, bound, proved, nodes, iterations] with the
/// status 0 optimal, 1 infeasible, 2 unbounded relaxation, 3 nearly so, 4 unproved, 5 nodes, 6 time, 7 memory.
pub const SOLVE: Kernel = Kernel {
    name: "mip_branch_bound",
    what: "Integer programming",
    need: |x, len| {
        let (&[_, _, _, _, tree, bound, _], &[_, z, _, n, m, ..]) = (x, len) else { return Need::default() };
        let work = most(m, n, z, tree).min(bound);
        let k = m.min(n);
        // (the numbers of the elimination's rows, or one of the tree's Vecs)
        let largest = (64.0 * k * (k + 2.0) + 16.0 * z).max(2.0 * tree).max(100.0 * (n + m)).min(work);
        Need { work, largest, results: 8.0 * (n + 7.0) }
    },
    run: |call| {
        let [gap_rel, gap_abs, safe, nodes, tree, _, timed] = call.numbers()?;
        let whole = |v: Vec<u32>| -> Vec<usize> { v.into_iter().map(|i| i as usize).collect() };
        let (colptr, rowind, values) = (whole(call.u32s(0)?), whole(call.u32s(1)?), call.f64s(2)?);
        let (c, rl, ru, l, u) = (call.f64s(3)?, call.f64s(4)?, call.f64s(5)?, call.f64s(6)?, call.f64s(7)?);
        let integer: Vec<bool> = call.u8s(8)?.into_iter().map(|i| i != 0).collect();
        let options = Options {
            gap_rel,
            gap_abs,
            safe: safe != 0.0,
            start: call.f64s_or_none(9)?,
            node_limit: if nodes < 0.0 { usize::MAX } else { nodes as usize },
            memory_limit: tree as usize,
            ..Options::default()
        };
        let p = Problem { m: rl.len(), n: c.len(), colptr, rowind, values, c, rl, ru, l, u };
        // (the solver asks in every iteration of the simplex method: for a small problem that is far more often than
        // the time has to be looked at)
        let (every, mut asked, mut late) = (1 + 4096 / (p.m + p.n + 1), 0, false);
        let mut cancel = || {
            if timed != 0.0 && !late {
                if asked % every == 0 {
                    let mut over = [0.0];
                    // (None: Stop, or an exception; the next `stop` or the end of the call says so)
                    late = callback(0, &[], 1, &mut over).is_none() || over[0] != 0.0;
                }
                asked += 1;
            }
            late || stop()
        };
        let s = mip_bb::solve(&p, &integer, &options, &mut cancel).map_err(code)?;
        let status = match s.status {
            Status::Optimal => 0.0,
            Status::Infeasible => 1.0,
            Status::UnboundedRelaxation => 2.0,
            Status::NearUnbounded => 3.0,
            Status::Unproved => 4.0,
            Status::Limit(Stop::Nodes) => 5.0,
            Status::Limit(Stop::Memory) => 7.0,
            Status::Limit(_) if late => 6.0,
            Status::Limit(_) => return Err(STOPPED),
        };
        call.give_f64s(s.x.unwrap_or_default())?;
        call.give_f64s(vec![status, s.objective, s.violation, s.bound, s.proved as u32 as f64, s.nodes as f64, s.iterations as f64])
    },
};
