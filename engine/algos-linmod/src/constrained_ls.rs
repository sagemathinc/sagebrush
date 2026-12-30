//! Least squares with linear constraints and bounds (engine/algo-linmod-constrained-ls), for lib/_packs/linmod_constrained_ls.py.

use algohost::*;
use sm_constrained_ls::{solve, Active, Error, Multipliers, Options, Problem, Reason, Status, Unique};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::TooLarge(_) => MEMORY,
        Error::Shape(_) | Error::Weight(_) => HOST,
        Error::NotFinite(..) => own(0),
        Error::Range => own(1),
        Error::Internal => own(2),
    }
}

/// What a call takes in bytes beside its arrays, by the code of the pack, for n rows of A, p unknowns, e rows of E, g rows of G:
/// (all of it, the largest array).
///
/// Of size n p, at most four at once: the scaled A; its factor, kept for the corrections; and, where columns nearly depend on each
/// other, the factor of A on a basis (`Thin::main`) and the images of the hidden directions (`Thin::f`). While A is factored there
/// are two, and two blocks of min(p, 32) columns. Vectors of length n: 16, in `dual_point` and `look`.
///
/// Of size p p, at most 19: the triangular factor and the solved equalities (`Null`, twice where variables are fixed) 3; the inverse
/// and the basis in both orders 3; three working sets of 2 each, one more in the making 5, its hidden directions 2 (`judge`).
/// With a shifted problem beside them the others are fewer (12 with `factor`, 15 with `judge`).
/// Rows of E: scaled 1, shifted 1, two factors with their blocks 4. Rows of G: scaled 1, shifted 1, in the basis 1.
///
/// Then lists with an entry for each row and bound (multipliers, gaps, the dual method's rows and its sort), the scratch of a matrix
/// product (1.3 MB), the copy of 8192 rows of 128 columns in it, and blocks of 32, 128 or 256 vectors of length p.
fn bytes(n: f64, p: f64, e: f64, g: f64) -> (f64, f64) {
    let copy = 8.0 * n.max(2.0 * p).min(8192.0) * p.min(128.0);
    let all = 8.0 * (4.0 * n * p + 16.0 * n + 19.0 * p * p + (6.0 * e + 3.0 * g) * p) + 8000.0 * p + 400.0 * (e + g + 2.0 * p) + copy + 2_000_000.0;
    (all, (8.0 * p * n.max(2.0 * p + 2.0).max(e).max(g)).max(64.0 * (e + g + 2.0 * p)).max(16.0 * n).max(copy).max(1_300_000.0))
}

/// Minimize |A x - b|^2 / 2 subject to E x = f, G x >= h, l <= x <= u.  Arrays: A, b, E, f, G, h, l, u, the matrices by rows,
/// None where there is none.  Numbers: the unknowns, the most changes of the active set (negative: no limit).
/// Results: [status (0 optimal, 1 infeasible, 2 stopped at the limit, 3 the best point found isn't good enough), the objective, the changes,
/// 1 if x is the only solution, the largest of the four ratios]; x (empty if there is no point); b - A x; the multipliers of E, of G, of the lower and
/// the upper bounds in one row (of the proof, if infeasible; else empty without a point); which rows of G, lower and upper bounds hold with equality.
pub const SOLVE: Kernel = Kernel {
    name: "constrained_ls",
    what: "Constrained least squares",
    need: |x, len| {
        let (&[p, _], &[_, n, _, e, _, g, _, _]) = (x, len) else { return Need::default() };
        let (work, largest) = bytes(n, p, e, g);
        Need { work, largest, results: 8.0 * (3.0 * p + n + e + g + 5.0) + g + 2.0 * p }
    },
    run: |call| {
        let [p, limit] = call.numbers()?;
        let mut take = |i| call.f64s_or_none(i).map(Option::unwrap_or_default);
        let (a, b, e, f, g, h, l, u) = (take(0)?, take(1)?, take(2)?, take(3)?, take(4)?, take(5)?, take(6)?, take(7)?);
        let p = p as usize;
        let problem = Problem { p, a: &a, b: &b, w: &[], e: &e, f: &f, g: &g, h: &h, l: &l, u: &u };
        let options = Options { stats: false, max_changes: (limit >= 0.0).then_some(limit as usize) };
        let s = solve(&problem, &options, &stop).map_err(code)?;
        let status = match s.status {
            Status::Optimal => 0.0,
            Status::Infeasible => 1.0,
            Status::NotConverged(Reason::Cap) => 2.0,
            Status::NotConverged(Reason::Tolerance) => 3.0,
        };
        call.give_f64s(vec![status, s.objective, s.iterations as f64, f64::from(u8::from(s.unique == Unique::Unique)), s.ratios.max()])?;
        call.give_f64s(s.x)?;
        call.give_f64s(s.residuals)?;
        let Multipliers { m, v, lower, upper } = s.certificate.map_or(s.multipliers, |c| c.multipliers);
        call.give_f64s([m, v, lower, upper].concat())?;
        let mut held = vec![0u8; h.len() + 2 * p];
        for a in s.active {
            held[match a {
                Active::Row(i) => i,
                Active::Lower(j) => h.len() + j,
                Active::Upper(j) => h.len() + p + j,
            }] = 1;
        }
        let rows = held.len();
        call.give(Array::U8(held), &[rows])
    },
};
